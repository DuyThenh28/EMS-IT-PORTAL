import { getToken } from "next-auth/jwt";
import { NextRequest, NextResponse } from "next/server";
import { UNIFORM_HOME, isUniformOnlyHost } from "@/lib/uniform-only";

const isItAdmin = (role: string) => role === "IT" || role === "ADMIN";

function safeRedirect(targetUrl: URL) {
  return NextResponse.redirect(targetUrl);
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "localhost:3013";
  const proto = req.headers.get("x-forwarded-proto") || req.nextUrl.protocol?.replace(":", "") || "http";
  const origin = `${proto}://${host}`;

  if (!process.env.NEXTAUTH_SECRET) {
    // Log once but fail-safe: treat as unauthenticated rather than hard-down
    console.error("[middleware] NEXTAUTH_SECRET is not set — redirecting as unauthenticated");
    const loginUrl = new URL("/login", origin);
    const pathWithSearch = `${req.nextUrl.pathname}${req.nextUrl.search}`;
    loginUrl.searchParams.set("callbackUrl", pathWithSearch.length <= 500 ? pathWithSearch : "/dashboard");
    return safeRedirect(loginUrl);
  }

  const isSecure =
    req.cookies.has("__Secure-next-auth.session-token") ||
    req.cookies.has("__Secure-next-auth.session-token.0") ||
    Boolean(process.env.NEXTAUTH_URL?.startsWith("https://"));

  const token =
    (await getToken({
      req,
      secret: process.env.NEXTAUTH_SECRET,
      secureCookie: isSecure,
    })) ||
    (await getToken({
      req,
      secret: process.env.NEXTAUTH_SECRET,
      secureCookie: !isSecure,
    }));

  // Unauthenticated → redirect to login.
  // The matcher only covers page routes, so all unauth requests are browser navigations.
  if (!token) {
    const loginUrl = new URL("/login", origin);
    // Strip any nested callbackUrl from the original query to prevent redirect chains
    const params = new URLSearchParams(req.nextUrl.search);
    params.delete("callbackUrl");
    const filteredSearch = params.size > 0 ? `?${params.toString()}` : "";
    const pathWithSearch = `${req.nextUrl.pathname}${filteredSearch}`;
    const callbackPath = pathWithSearch.length <= 500 ? pathWithSearch : "/dashboard";
    loginUrl.searchParams.set("callbackUrl", callbackPath);
    return safeRedirect(loginUrl);
  }

  // Chế độ "chỉ Đồng phục" (lib/uniform-only.ts): vào bằng IP được đánh dấu ⇒ mọi trang khác về trang Đồng phục.
  if (isUniformOnlyHost(host) && !(pathname === "/uniform" || pathname.startsWith("/uniform/"))) {
    return safeRedirect(new URL(UNIFORM_HOME, origin));
  }

  const role = String(token.role ?? "").trim().toUpperCase();
  const staffHome = "/dashboard";

  // Requesters (USER) can submit/follow their own work. AGENT resolves tickets.
  // IT is admin-level for portal operations, with the IT label kept for clarity.
  const staffOnlyPrefixes = ["/workspaces", "/journeys"];
  if (staffOnlyPrefixes.some((p) => pathname === p || pathname.startsWith(p + "/")) && !isItAdmin(role)) {
    return safeRedirect(new URL(staffHome, origin));
  }

  // Dept-admin routes: require DEPT_ADMIN or ADMIN
  if ((pathname === "/dept-admin" || pathname.startsWith("/dept-admin/")) && role !== "DEPT_ADMIN" && !isItAdmin(role)) {
    return safeRedirect(new URL(staffHome, origin));
  }

  // Admin routes: require ADMIN or IT (IT is admin-level operationally).
  if ((pathname === "/admin" || pathname.startsWith("/admin/")) && !isItAdmin(role)) {
    return safeRedirect(new URL(staffHome, origin));
  }

  // /knowledge and /settings: all authenticated users — no extra guard needed

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/it/:path*",
    "/admin/:path*",
    "/dept-admin/:path*",
    "/assets/:path*",
    "/uniform/:path*",
    "/workspaces/:path*",
    "/knowledge/:path*",
    "/journeys/:path*",
    "/documents/:path*",
    "/approvals/:path*",
    "/stationery/:path*",
    "/stationery",
    "/settings/:path*",
  ],
};
