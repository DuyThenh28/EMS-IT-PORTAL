import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:3001";
const INTERNAL_SECRET = process.env.INTERNAL_API_SECRET || "";
const MAX_FILES = 5;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_UPLOAD_BYTES = MAX_FILES * MAX_FILE_BYTES + 1024 * 1024;
const ID_KEY_RE = /^[A-Za-z0-9_-]{16,80}$/;
const ID_FINGERPRINT_RE = /^[a-f0-9]{64}$/;
const UPLOAD_SCOPE_RE = /^[A-Za-z0-9_-]{32,96}$/;
const SESSION_USER_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;

function cleanFilename(name: string) {
  const clean = name.normalize("NFC").replace(/[\\/\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "").trim();
  return clean.slice(0, 200) || "attachment";
}

function hashScope(value: string) {
  return crypto.createHash("sha256").update(value).digest("base64url");
}

async function readUpstreamJson(res: Response) {
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) return res.json();
  const text = await res.text();
  return { error: text.slice(0, 500) || "Upload thất bại" };
}

// Dedicated upload route — handles multipart natively in Next.js then
// re-forwards to Express as fresh FormData (avoids binary corruption in proxy)
export async function POST(req: NextRequest) {
  try {
    if (!INTERNAL_SECRET) {
      return NextResponse.json({ error: "Thiếu cấu hình upload nội bộ" }, { status: 500 });
    }
    const contentLength = Number(req.headers.get("content-length") ?? 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: "Upload vượt quá dung lượng cho phép" }, { status: 413 });
    }

    const formData = await req.formData();

    const newFd = new FormData();
    const parts = formData.getAll("files");
    if (parts.length === 0) {
      return NextResponse.json({ error: "Không có file được gửi lên" }, { status: 400 });
    }
    if (parts.length > MAX_FILES) {
      return NextResponse.json({ error: `Tối đa ${MAX_FILES} tệp` }, { status: 400 });
    }
    const files: File[] = [];
    for (const file of parts) {
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Tệp upload không hợp lệ" }, { status: 400 });
      }
      if (file.size <= 0) {
        return NextResponse.json({ error: "Tệp upload không được rỗng" }, { status: 400 });
      }
      if (file.size > MAX_FILE_BYTES) {
        return NextResponse.json({ error: "Tệp upload vượt quá dung lượng cho phép" }, { status: 413 });
      }
      files.push(file);
      newFd.append("files", file, cleanFilename(file.name));
    }
    const fileIds = formData.getAll("fileIds");
    if (fileIds.length !== files.length || fileIds.some((id) => typeof id !== "string")) {
      return NextResponse.json({ error: "Metadata file upload không hợp lệ" }, { status: 400 });
    }
    for (const id of fileIds) newFd.append("fileIds", id);

    const forwardedHeaders: Record<string, string> = { "x-internal-secret": INTERNAL_SECRET };
    const idempotencyKey = req.headers.get("idempotency-key")?.trim();
    if (idempotencyKey) {
      if (!ID_KEY_RE.test(idempotencyKey)) {
        return NextResponse.json({ error: "Idempotency-Key không hợp lệ" }, { status: 400 });
      }
      const idempotencyFingerprint = req.headers.get("idempotency-fingerprint")?.trim() ?? "";
      if (!ID_FINGERPRINT_RE.test(idempotencyFingerprint)) {
        return NextResponse.json({ error: "Idempotency-Fingerprint không hợp lệ" }, { status: 400 });
      }
      forwardedHeaders["idempotency-key"] = idempotencyKey;
      forwardedHeaders["idempotency-fingerprint"] = idempotencyFingerprint;
    }

    const session = await getServerSession(authOptions);
    const sessionUserId = session?.user?.id;
    if (typeof sessionUserId === "string" && SESSION_USER_ID_RE.test(sessionUserId)) {
      forwardedHeaders["x-upload-scope"] = hashScope(`user:${sessionUserId}`);
    } else {
      const publicScope = req.headers.get("x-upload-scope")?.trim();
      if (publicScope) {
        if (!UPLOAD_SCOPE_RE.test(publicScope)) {
          return NextResponse.json({ error: "Upload-Scope không hợp lệ" }, { status: 400 });
        }
        forwardedHeaders["x-upload-scope"] = publicScope;
      }
    }

    const res = await fetch(`${BACKEND_URL}/api/upload/files`, {
      method: "POST",
      headers: forwardedHeaders,
      body: newFd, // fetch sets Content-Type + boundary automatically
    });

    const data = await readUpstreamJson(res);
    const response = NextResponse.json(data, { status: res.status });
    const replay = res.headers.get("x-idempotent-replay");
    if (replay === "true" || replay === "false" || replay === "1" || replay === "0") {
      response.headers.set("x-idempotent-replay", replay);
    }
    return response;
  } catch (err) {
    console.error("[Upload] Error:", err);
    return NextResponse.json({ error: "Upload thất bại" }, { status: 500 });
  }
}
