import assert from "node:assert/strict";
import path from "node:path";
import { attachmentUrlsMatch, canonicalAttachmentUrlList, canonicalStoredUploadUrl, isUploadToken, parseUploadLifecycleState, uploadLifecycleReapDelayMs } from "./upload-lifecycle";

assert.equal(isUploadToken("12345678-1234-4234-9234-123456789abc"), true);
assert.equal(isUploadToken("not-a-token"), false);

assert.equal(attachmentUrlsMatch(
  [{ url: "/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }, { url: "/uploads/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" }],
  [{ url: "/uploads/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb?v=1" }, { url: "/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa#preview" }]
), true);

assert.equal(attachmentUrlsMatch(
  [{ url: "/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }],
  [{ url: "/uploads/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" }]
), false);
assert.equal(attachmentUrlsMatch([{ url: "/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }], []), false);

assert.deepEqual(canonicalAttachmentUrlList([
  { url: "/uploads/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb?v=1" },
  { url: "/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa#preview" },
]), ["/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "/uploads/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"]);
assert.equal(canonicalAttachmentUrlList([{ url: "/unsafe/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }]), null);

const uploadPath = path.join(process.cwd(), "uploads", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
assert.equal(parseUploadLifecycleState(JSON.stringify({
  state: "finalizing",
  files: [{ url: "/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", path: uploadPath }],
  createdAt: Date.now(),
  owner: "12345678-1234-4234-9234-123456789abc",
  claimedAt: Date.now(),
}))?.state, "finalizing");

assert.equal(parseUploadLifecycleState(JSON.stringify({
  state: "pending",
  files: [{ url: "/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", path: path.join(process.cwd(), "tmp", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa") }],
  createdAt: Date.now(),
})), null);

assert.equal(parseUploadLifecycleState(JSON.stringify({
  state: "pending",
  files: [{ url: "/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", path: uploadPath }],
  createdAt: Date.now() + 120_000,
})), null);

assert.equal(parseUploadLifecycleState(JSON.stringify({
  state: "pending",
  files: [],
  createdAt: Date.now(),
})), null);

assert.equal(uploadLifecycleReapDelayMs({ state: "pending" }), 45 * 60 * 1000);
assert.equal(uploadLifecycleReapDelayMs({ state: "finalizing" }), 60 * 1000);
assert.equal(uploadLifecycleReapDelayMs({ state: "committed" }), null);

assert.equal(canonicalStoredUploadUrl("/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa?v=1"), "/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
assert.equal(canonicalStoredUploadUrl("/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-extra"), null);
