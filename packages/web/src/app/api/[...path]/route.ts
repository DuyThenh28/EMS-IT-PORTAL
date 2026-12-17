import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import {
  cleanHeaderValue,
  getAllowedProxyMethods,
  isPublicApiPath,
  isSafeProxyPath,
  isTextLike,
  normalizeIdempotencyKey,
  RESPONSE_HEADER_ALLOWLIST,
  UPSTREAM_TIMEOUT_MS,
  VALID_PROXY_ROLES,
} from "@/lib/api-proxy-policy";

const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:3001";
const INTERNAL_SECRET = (process.env.INTERNAL_API_SECRET || "").trim();
const VALID_REQUEST_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]);
const CONTENT_LENGTH_RE = /^(0|[1-9]\d*)$/;

function allowHeader(methods: ReadonlySet<string>) {
  return Array.from(methods).concat("OPTIONS").join(", ");
}

async function proxy(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  if (!isSafeProxyPath(path)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Block NextAuth routes — handled by /api/auth/[...nextauth]/route.ts
  // Block internal routes — only server-side auth.ts may call these directly
  const root = path[0]?.toLowerCase();
  if (root === "auth" || root === "internal") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const allowedMethods = getAllowedProxyMethods(path);
  if (req.method === "OPTIONS" && allowedMethods.size === 0) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const rawOptionsMethod = req.method === "OPTIONS" ? req.headers.get("access-control-request-method") : null;
  if (req.method === "OPTIONS" && rawOptionsMethod === null) {
    return NextResponse.json({ error: "Access-Control-Request-Method is required" }, { status: 400 });
  }
  const requestedOptionsMethod = req.method === "OPTIONS"
    ? cleanHeaderValue(rawOptionsMethod, 16).toUpperCase()
    : "";
  if (rawOptionsMethod !== null && (!requestedOptionsMethod || !VALID_REQUEST_METHODS.has(requestedOptionsMethod))) {
    return NextResponse.json({ error: "Invalid Access-Control-Request-Method" }, { status: 400 });
  }
  if (req.method === "OPTIONS" && requestedOptionsMethod && !allowedMethods.has(requestedOptionsMethod)) {
    return new NextResponse(null, {
      status: 405,
      headers: { Allow: allowHeader(allowedMethods) },
    });
  }
  const effectiveMethod = req.method === "OPTIONS" ? requestedOptionsMethod : req.method;
  if (req.method !== "OPTIONS" && (!VALID_REQUEST_METHODS.has(req.method) || allowedMethods.size === 0 || !allowedMethods.has(req.method))) {
    return new NextResponse(null, {
      status: allowedMethods.size === 0 ? 404 : 405,
      headers: { Allow: allowHeader(allowedMethods) },
    });
  }
  const isPublicApi = isPublicApiPath(effectiveMethod, path);
  if (!INTERNAL_SECRET && !isPublicApi) {
    return NextResponse.json({ error: "Missing internal API configuration" }, { status: 503 });
  }
  const session = isPublicApi ? null : await getServerSession(authOptions);
  if (!isPublicApi && !session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const userId = cleanHeaderValue(session?.user?.id, 128);
  const userRole = cleanHeaderValue(session?.user?.role, 32).toUpperCase();
  const userEmail = cleanHeaderValue(session?.user?.email, 320);
  if (!isPublicApi && (!userId || !VALID_PROXY_ROLES.has(userRole) || !userEmail)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (req.method === "OPTIONS") {
    return new NextResponse(null, {
      status: 204,
      headers: { Allow: allowHeader(allowedMethods) },
    });
  }

  const targetUrl = `${BACKEND_URL}/api/${path.join("/")}${req.nextUrl.search}`;

  const contentType = req.headers.get("content-type") || "";
  const isMultipart = contentType.includes("multipart/form-data");
  const contentLength = req.headers.get("content-length");
  const transferEncoding = req.headers.get("transfer-encoding");
  let parsedContentLength = 0;
  if (transferEncoding) {
    return NextResponse.json({ error: "Transfer-Encoding is not supported" }, { status: 400 });
  }
  if (contentLength !== null) {
    const values = contentLength.split(",").map((value) => value.trim());
    if (values.length !== 1 || !CONTENT_LENGTH_RE.test(values[0])) {
      return NextResponse.json({ error: "Content-Length không hợp lệ" }, { status: 400 });
    }
    parsedContentLength = Number(values[0]);
    if (!Number.isSafeInteger(parsedContentLength)) {
      return NextResponse.json({ error: "Content-Length không hợp lệ" }, { status: 400 });
    }
  }
  if (parsedContentLength > 0 && !contentType) {
    return NextResponse.json({ error: "Content-Type is required" }, { status: 415 });
  }
  if (isMultipart && !/;\s*boundary=/i.test(contentType)) {
    return NextResponse.json({ error: "Multipart boundary is required" }, { status: 400 });
  }

  // For binary/multipart: use arrayBuffer to avoid corrupting file data.
  // For text/json: use text. Empty body is forwarded as undefined.
  let body: ArrayBuffer | string | undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    const rawBody = isMultipart || !isTextLike(contentType) ? await req.arrayBuffer() : await req.text();
    const actualBodyLength = typeof rawBody === "string" ? new TextEncoder().encode(rawBody).byteLength : rawBody.byteLength;
    if (contentLength !== null && actualBodyLength !== parsedContentLength) {
      return NextResponse.json({ error: "Content-Length không khớp body" }, { status: 400 });
    }
    if (actualBodyLength > 0 && !contentType) {
      return NextResponse.json({ error: "Content-Type is required" }, { status: 415 });
    }
    body = actualBodyLength > 0 ? rawBody : undefined;
  }

  // Build forwarded headers — always forward content-type (multipart needs boundary)
  const headers: Record<string, string> = {};
  if (contentType) headers["content-type"] = contentType;
  if (!isPublicApi && INTERNAL_SECRET) headers["x-internal-secret"] = INTERNAL_SECRET;
  const rawIdempotencyKey = req.headers.get("idempotency-key");
  const idempotencyKey = normalizeIdempotencyKey(rawIdempotencyKey);
  if (rawIdempotencyKey !== null) {
    if (!idempotencyKey) return NextResponse.json({ error: "Idempotency-Key không hợp lệ" }, { status: 400 });
    headers["idempotency-key"] = idempotencyKey;
  }

  if (!isPublicApi && session?.user) {
    headers["x-user-id"] = userId;
    headers["x-user-role"] = userRole;
    headers["x-user-email"] = userEmail;
    const userName = cleanHeaderValue(session.user.name, 200);
    const userDept = cleanHeaderValue(session.user.departmentId, 128);
    if (userName) headers["x-user-name"] = encodeURIComponent(userName);
    if (userDept) headers["x-user-dept"] = userDept;
    const extraRoles = (session.user as any).extraRoles as string[] | undefined;
    if (extraRoles?.length) headers["x-user-extra-roles"] = extraRoles.join(",");
    const accessToken = (session as any).accessToken;
    if (accessToken) headers["authorization"] = `Bearer ${accessToken}`;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(targetUrl, { method: req.method, headers, body, signal: controller.signal, redirect: "manual" });
    } finally {
      clearTimeout(timer);
    }
    const resContentType = res.headers.get("content-type") || "application/json";
    const responseHeaders = new Headers({ "content-type": resContentType });
    for (const header of RESPONSE_HEADER_ALLOWLIST) {
      const value = res.headers.get(header);
      if (value) responseHeaders.set(header, value);
    }
    const response = new NextResponse(req.method === "HEAD" ? null : res.body, {
      status: res.status,
      headers: responseHeaders,
    });
    return response;
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError") {
      return NextResponse.json({ error: "Upstream timeout" }, { status: 504 });
    }
    console.error("[Proxy] Backend unreachable:", err);
    return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  }
}

export const dynamic = "force-dynamic";

export const GET = proxy;
export const HEAD = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
export const OPTIONS = proxy;
