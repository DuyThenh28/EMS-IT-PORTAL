import { NextRequest, NextResponse } from "next/server";

// Azure AD redirects to /auth/callback — bridge to NextAuth handler.
// Use NEXTAUTH_URL (not req.url) so standalone Next.js doesn't expose
// the internal container address (0.0.0.0:3000) in the redirect.
export function GET(req: NextRequest) {
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host;
  const proto = req.headers.get("x-forwarded-proto") || req.nextUrl.protocol.replace(":", "");
  const currentOrigin = `${proto}://${host}`;
  const isLocal = host.includes("localhost") || host.includes("127.0.0.1") || host.startsWith("192.168.") || host.startsWith("10.");
  const base = isLocal ? currentOrigin : (process.env.NEXTAUTH_URL || currentOrigin);
  const search = req.nextUrl.searchParams.toString();
  const target = `${base}/api/auth/callback/azure-ad${search ? `?${search}` : ""}`;
  return NextResponse.redirect(target);
}
