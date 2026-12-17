import { NextRequest, NextResponse } from "next/server";

const BACKEND_URL    = (process.env.BACKEND_URL    || "http://localhost:3001").replace(/\/$/, "");
const INT_SECRET     = (process.env.INTERNAL_API_SECRET || "").trim();

// POST /api/approvals/decide — server-side proxy for email one-click approve/reject.
// No session required; authentication is via the short-lived JWT in `token`.
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON body required" }, { status: 400 });
  }

  const { token, decision, comment } = (body ?? {}) as Record<string, unknown>;
  if (!token || typeof token !== "string") {
    return NextResponse.json({ error: "token required" }, { status: 400 });
  }
  if (decision !== "approve" && decision !== "reject") {
    return NextResponse.json({ error: "decision phải là 'approve' hoặc 'reject'" }, { status: 400 });
  }

  const upstream = await fetch(`${BACKEND_URL}/api/internal/approvals/decide`, {
    method:  "POST",
    headers: {
      "Content-Type":      "application/json",
      "x-internal-secret": INT_SECRET,
    },
    body: JSON.stringify({ token, decision, comment: comment ?? undefined }),
  });

  const data = await upstream.json().catch(() => ({}));
  return NextResponse.json(data, { status: upstream.status });
}
