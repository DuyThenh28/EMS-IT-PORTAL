import assert from "node:assert/strict";
import { AppError } from "../lib/app-error";
import { buildArticleListWhere, sanitizeHtmlContent } from "../services/knowledge.service";
import { normalizeArticleWorkflow } from "./knowledge";

assert.throws(
  () => normalizeArticleWorkflow(false, { isPublished: true }),
  (err) => err instanceof AppError && err.status === 403
);

assert.deepEqual(normalizeArticleWorkflow(false, { isPublished: false, isPendingReview: true }), {
  isPublished:     false,
  isPendingReview: true,
});

assert.deepEqual(normalizeArticleWorkflow(true, { isPublished: true, isPendingReview: true }), {
  isPublished:     true,
  isPendingReview: false,
});

const clean = sanitizeHtmlContent('<p>ok</p><script>alert(1)</script><a href="javascript:alert(1)">x</a><embed src="/uploads/doc.pdf" type="application/pdf"></embed>');
assert.equal(clean.includes("<script"), false);
assert.equal(clean.includes("javascript:"), false);
assert.equal(clean.includes('/uploads/doc.pdf'), true);
assert.equal(sanitizeHtmlContent("<h1>Main</h1><h4>Deep</h4>"), "<h2>Main</h2><h2>Deep</h2>");
assert.equal(sanitizeHtmlContent("<table><tr><th>Name</th></tr></table>"), '<table><tr><th scope="col">Name</th></tr></table>');

assert.deepEqual(buildArticleListWhere({ includeUnpublished: false }), {
  AND: [{ isPublished: true, isPendingReview: false }],
});
assert.deepEqual(buildArticleListWhere({ includeUnpublished: true, currentUserId: "user-1", currentUserRole: "IT" }), {
  AND: [{ OR: [{ isPublished: true, isPendingReview: false }, { authorId: "user-1" }] }],
});
assert.deepEqual(buildArticleListWhere({ includeUnpublished: true, currentUserId: "admin-1", currentUserRole: "ADMIN" }), {});
