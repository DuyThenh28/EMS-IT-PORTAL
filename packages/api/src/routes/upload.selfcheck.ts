import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isValidIdempotencyFingerprint, isValidIdempotencyKey, isValidUploadScope, parseClientFileIds, sanitizeDisplayFilename, uploadErrorStatus, uploadScope, verifyMagicBytes } from "./upload";

const uploadDir = path.join(process.cwd(), "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

const validMp4 = path.join(uploadDir, `${crypto.randomBytes(16).toString("hex")}.mp4`);
const validLateFtypMp4 = path.join(uploadDir, `${crypto.randomBytes(16).toString("hex")}.mp4`);
const invalidMp4 = path.join(uploadDir, `${crypto.randomBytes(16).toString("hex")}.mp4`);
const validWebp = path.join(uploadDir, `${crypto.randomBytes(16).toString("hex")}.webp`);
const invalidWebp = path.join(uploadDir, `${crypto.randomBytes(16).toString("hex")}.webp`);
const validPdf = path.join(uploadDir, `${crypto.randomBytes(16).toString("hex")}.pdf`);
const fakePdf = path.join(uploadDir, `${crypto.randomBytes(16).toString("hex")}.pdf`);
const fileIdA = "12345678-1234-4234-9234-123456789abc";
const fileIdB = "12345678-1234-4234-9234-123456789abd";

function box(type: string, payload: Buffer) {
  const out = Buffer.alloc(8 + payload.length);
  out.writeUInt32BE(out.length, 0);
  out.write(type, 4, 4, "ascii");
  payload.copy(out, 8);
  return out;
}

function fakeUploadReq(headers: Record<string, string | undefined>) {
  return { header: (name: string) => headers[name.toLowerCase()] } as any;
}

function fakeUploadRes() {
  const headers = new Map<string, unknown>();
  return {
    getHeader: (name: string) => headers.get(name),
    setHeader: (name: string, value: unknown) => headers.set(name, value),
    headerValue: (name: string) => headers.get(name),
    secure: false,
  } as any;
}

fs.writeFileSync(validMp4, Buffer.concat([
  box("free", Buffer.alloc(5000)),
  box("ftyp", Buffer.from("isom0000", "ascii")),
]));
fs.writeFileSync(validLateFtypMp4, Buffer.concat([
  box("free", Buffer.alloc(1024 * 1024 + 4096)),
  box("ftyp", Buffer.from("isom0000", "ascii")),
]));
fs.writeFileSync(invalidMp4, Buffer.concat([Buffer.alloc(128), Buffer.from("ftypisom")]));
fs.writeFileSync(validWebp, Buffer.from("RIFF0000WEBP", "ascii"));
fs.writeFileSync(invalidWebp, Buffer.from("RIFF0000WAVE", "ascii"));
fs.writeFileSync(validPdf, Buffer.from("%PDF-1.7 minimal header", "ascii"));
fs.writeFileSync(fakePdf, Buffer.from("<html>not a pdf</html>", "ascii"));

async function main() {
  try {
    assert.equal(await verifyMagicBytes(validMp4, "video/mp4"), true);
    assert.equal(await verifyMagicBytes(validLateFtypMp4, "video/mp4"), true);
    assert.equal(await verifyMagicBytes(invalidMp4, "video/mp4"), false);
    assert.equal(await verifyMagicBytes(validWebp, "image/webp"), true);
    assert.equal(await verifyMagicBytes(invalidWebp, "image/webp"), false);
    assert.equal(await verifyMagicBytes(validWebp, "application/octet-stream"), false);
    // PDF cho phiếu cấp phát sinh (22/10/2026): phải đúng chữ ký %PDF-, đổi đuôi không qua được.
    assert.equal(await verifyMagicBytes(validPdf, "application/pdf"), true);
    assert.equal(await verifyMagicBytes(fakePdf, "application/pdf"), false);
    assert.equal(sanitizeDisplayFilename("safe\u202Egnp.exe"), "safegnp.exe");
    assert.equal(sanitizeDisplayFilename("\u0000"), "attachment");
    assert.equal(isValidIdempotencyKey("12345678-1234-4234-9234-123456789abc"), true);
    assert.equal(isValidIdempotencyKey("short"), false);
    assert.equal(isValidIdempotencyFingerprint("a".repeat(64)), true);
    assert.equal(isValidIdempotencyFingerprint("g".repeat(64)), false);
    assert.equal(isValidUploadScope("A".repeat(43)), true);
    assert.equal(isValidUploadScope("bad scope"), false);
    assert.equal(uploadErrorStatus(422), 422);
    assert.equal(uploadErrorStatus({ status: 422 }), 422);
    assert.equal(uploadErrorStatus({ statusCode: 503 }), 503);
    assert.equal(uploadErrorStatus(200), 503);
    assert.equal(uploadErrorStatus(999), 503);
    assert.deepEqual(parseClientFileIds({ fileIds: fileIdA }, 1), [fileIdA]);
    assert.deepEqual(parseClientFileIds({ fileIds: [fileIdA, fileIdB] }, 2), [fileIdA, fileIdB]);
    assert.deepEqual(parseClientFileIds({ "fileIds[]": [fileIdA, fileIdB] }, 2), [fileIdA, fileIdB]);
    assert.equal(parseClientFileIds({ fileIds: [fileIdA], "fileIds[]": [fileIdB] }, 2), null);
    assert.equal(parseClientFileIds({ fileIds: [fileIdA] }, 2), null);
    assert.equal(parseClientFileIds({ fileIds: ["not-a-uuid"] }, 1), null);
    const idempotentRes = fakeUploadRes();
    assert.equal(uploadScope(fakeUploadReq({}), idempotentRes, true), null);
    assert.equal(idempotentRes.headerValue("Set-Cookie"), undefined);
    const nonIdempotentRes = fakeUploadRes();
    assert.match(uploadScope(fakeUploadReq({}), nonIdempotentRes, false) ?? "", /^anon:[0-9a-f]{32}$/);
    assert.ok(nonIdempotentRes.headerValue("Set-Cookie"));
  } finally {
    fs.rmSync(validMp4, { force: true });
    fs.rmSync(validLateFtypMp4, { force: true });
    fs.rmSync(invalidMp4, { force: true });
    fs.rmSync(validWebp, { force: true });
    fs.rmSync(invalidWebp, { force: true });
    fs.rmSync(validPdf, { force: true });
    fs.rmSync(fakePdf, { force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
