import { AppError } from "./app-error";

const MAX_COMMENT_BODY_LENGTH = 5000;

export function normalizeCommentBody(body: unknown): string {
  if (typeof body !== "string") throw new AppError("Nội dung bình luận không hợp lệ", 400);
  const normalized = body.trim();
  if (!normalized) throw new AppError("Nội dung bình luận là bắt buộc", 400);
  if (normalized.length > MAX_COMMENT_BODY_LENGTH) throw new AppError("Nội dung bình luận quá dài", 400);
  return normalized;
}
