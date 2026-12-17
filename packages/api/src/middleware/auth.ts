import { Request, Response, NextFunction } from "express";
import { timingSafeEqual } from "crypto";
import { logger } from "../lib/logger";
import { normalizeRole, canManageStationery } from "../lib/roles";

export { normalizeRole, canManageStationery } from "../lib/roles";

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        role: string;
        extraRoles: string[];
        email: string;
        name: string;
        departmentId?: string;
      };
    }
  }
}

const VALID_ROLES = new Set(["USER", "AGENT", "IT", "SECURITY", "DEPT_ADMIN", "ADMIN", "ROOM_APPROVER", "APPROVER"]);
const VALID_EXTRA_ROLES = new Set([
  ...VALID_ROLES,
  "APPROVER:BOOKING",
  "APPROVER:STATIONERY",
  "APPROVER:DOCUMENT",
  "APPROVER:ASSET",
  "APPROVER:REQUEST",
]);
const IDENTITY_HEADERS = ["x-user-id", "x-user-role", "x-user-name", "x-user-email", "x-user-dept", "x-user-extra-roles"];

// Kept for backward compatibility with code that imports this type.
export type AuthRequest = Request;

function headerValue(req: Pick<Request, "headers">, name: string): string | string[] | undefined {
  const direct = req.headers[name];
  if (direct !== undefined) return direct;
  const lowerName = name.toLowerCase();
  const found = Object.entries(req.headers).find(([key]) => key.toLowerCase() === lowerName);
  return found?.[1] as string | string[] | undefined;
}

function firstHeader(req: Request, name: string): string | undefined {
  const v = headerValue(req, name);
  return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
}

/**
 * Extract a raw bearer token (e.g. an Azure AD access token forwarded by the
 * Next.js server from the user's session) from `Authorization: Bearer <token>`.
 * Distinct from `requireAuth`'s x-user-* trust model — this is a passthrough
 * credential for calling a downstream API (Microsoft Graph) on the user's
 * behalf, not something we authenticate our own request against.
 */
export function extractBearerToken(req: Request): string | null {
  const raw = firstHeader(req, "authorization");
  if (!raw) return null;
  const match = /^Bearer\s+(.+)$/i.exec(raw);
  return match?.[1]?.trim() || null;
}

export function hasDuplicateSensitiveAuthHeaders(req: Pick<Request, "headers">): boolean {
  return ["x-internal-secret", ...IDENTITY_HEADERS].some((name) => Array.isArray(headerValue(req, name)));
}

function hasValidInternalSecret(req: Request): boolean {
  if (hasDuplicateSensitiveAuthHeaders(req)) {
    console.warn("[Auth Debug] hasDuplicateSensitiveAuthHeaders=true rejected");
    return false;
  }
  const internalSecret = process.env.INTERNAL_API_SECRET ?? "";
  const raw = headerValue(req, "x-internal-secret");
  const provided = Array.isArray(raw) ? undefined : raw;
  if (!internalSecret || !provided) {
    console.warn(`[Auth Debug] missing secret: hasEnvSecret=${Boolean(internalSecret)}, hasProvided=${Boolean(provided)}`);
    return false;
  }
  try {
    const secretBuf = Buffer.from(internalSecret);
    const providedBuf = Buffer.from(provided);
    const match = secretBuf.length === providedBuf.length && timingSafeEqual(secretBuf, providedBuf);
    if (!match) {
      console.warn(`[Auth Debug] INTERNAL_API_SECRET MISMATCH: envSecretLen=${secretBuf.length}, providedLen=${providedBuf.length}`);
    }
    return match;
  } catch (err) {
    console.error("[Auth Debug] timingSafeEqual error:", err);
    return false;
  }
}

function populateUser(req: Request): boolean {
  if (req.user) return true;
  if (hasDuplicateSensitiveAuthHeaders(req)) return false;
  const userId   = firstHeader(req, "x-user-id");
  const userRole = firstHeader(req, "x-user-role");
  if (!userId || !userRole) return false;
  let name = "";
  try { name = decodeURIComponent(firstHeader(req, "x-user-name") || ""); } catch { name = ""; }
  const role = normalizeRole(userRole);
  if (!VALID_ROLES.has(role)) return false;
  const rawExtra = firstHeader(req, "x-user-extra-roles") || "";
  const extraRoles = rawExtra ? rawExtra.split(",").map((r) => normalizeRole(r)).filter((r) => VALID_EXTRA_ROLES.has(r)) : [];
  req.user = {
    id:           userId,
    role,
    extraRoles,
    email:        firstHeader(req, "x-user-email") || "",
    name,
    departmentId: firstHeader(req, "x-user-dept"),
  };
  return true;
}

export function hasExtraRole(user: NonNullable<Express.Request["user"]>, ...roles: string[]): boolean {
  const normalized = new Set(roles.map(normalizeRole));
  return user.extraRoles.some((r) => normalized.has(r));
}

export function hasAnyRole(user: NonNullable<Express.Request["user"]>, ...roles: string[]): boolean {
  const normalized = new Set(roles.map(normalizeRole));
  return normalized.has(user.role) || user.extraRoles.some((r) => normalized.has(r));
}

export function requireInternalSecret(req: Request, res: Response, next: NextFunction): void {
  if (!hasValidInternalSecret(req)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  next();
}

// Trust model: x-user-* headers are set by Next.js server-side (direct Docker network,
// not through Nginx) after validating the NextAuth session. Nginx strips these headers
// from external client requests (nginx.conf: proxy_set_header X-User-Id ""), so
// spoofing requires compromising the INTERNAL_API_SECRET AND bypassing Nginx.
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!hasValidInternalSecret(req)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  if (!populateUser(req)) {
    logger.warn({ method: req.method, path: req.path, ip: req.ip }, "auth_failed: missing identity headers");
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
}

// Like requireAuth but doesn't fail — attaches user if headers are present
export function tryAuth(req: Request, _res: Response, next: NextFunction): void {
  if (hasValidInternalSecret(req)) populateUser(req);
  next();
}

export function requireRole(...roles: string[]) {
  const normalized = new Set<string>();
  for (const role of roles) {
    const value = normalizeRole(role);
    if (value === "AGENT") {
      normalized.add("AGENT");
      normalized.add("IT");
    } else if (value === "ADMIN") {
      normalized.add("ADMIN");
      normalized.add("IT");
    } else {
      normalized.add(value);
    }
  }
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!hasValidInternalSecret(req)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    if (!populateUser(req)) {
      logger.warn({ method: req.method, path: req.path, ip: req.ip }, "auth_failed: missing identity headers");
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const user = req.user!;
    const allowed = normalized.has(user.role) || user.extraRoles.some((r) => normalized.has(r));
    if (!allowed) {
      logger.warn({ userId: user.id, userRole: user.role, extraRoles: user.extraRoles, requiredRoles: roles, method: req.method, path: req.path }, "authz_denied: insufficient role");
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    next();
  };
}

export function requireStationeryManager(req: Request, res: Response, next: NextFunction): void {
  if (!hasValidInternalSecret(req)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  if (!populateUser(req)) {
    logger.warn({ method: req.method, path: req.path, ip: req.ip }, "auth_failed: missing identity headers");
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const user = req.user!;
  if (!canManageStationery(user)) {
    logger.warn(
      { userId: user.id, userRole: user.role, extraRoles: user.extraRoles, method: req.method, path: req.path },
      "authz_denied: stationery management not allowed"
    );
    res.status(403).json({ error: "Bạn không có quyền quản lý danh mục và kho văn phòng phẩm" });
    return;
  }
  next();
}
