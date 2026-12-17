import assert from "node:assert/strict";
import { AppError } from "../lib/app-error";
import { normalizeCommentBody } from "../lib/comment-body";

assert.equal(normalizeCommentBody("  hello  "), "hello");

assert.throws(
  () => normalizeCommentBody("   "),
  (err) => err instanceof AppError && err.status === 400,
);
assert.throws(
  () => normalizeCommentBody(null),
  (err) => err instanceof AppError && err.status === 400,
);
assert.throws(
  () => normalizeCommentBody(123),
  (err) => err instanceof AppError && err.status === 400,
);
