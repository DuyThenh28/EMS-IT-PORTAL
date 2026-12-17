import jwt from "jsonwebtoken";
import { AppError } from "../lib/app-error";

const APPROVAL_TOKEN_TTL_DAYS = 3;

function getSecret(): string {
  const s = process.env.NEXTAUTH_SECRET;
  if (!s) throw new AppError("Dịch vụ phê duyệt email chưa được cấu hình NEXTAUTH_SECRET", 503);
  return s;
}

export function generateApprovalToken(approvalId: string, approverId: string): string {
  return jwt.sign({ approvalId, approverId }, getSecret(), { expiresIn: `${APPROVAL_TOKEN_TTL_DAYS}d` });
}

export function verifyApprovalToken(token: string): { approvalId: string; approverId: string } {
  const secret = getSecret();
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (
      typeof payload !== "object" || payload === null ||
      typeof (payload as any).approvalId !== "string" ||
      typeof (payload as any).approverId !== "string"
    ) throw new Error("invalid payload");
    return payload as { approvalId: string; approverId: string };
  } catch {
    throw new AppError("Link phê duyệt không hợp lệ hoặc đã hết hạn", 400);
  }
}
