import { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { AppError } from "./app-error";
import { logger } from "./logger";
import { AuthRequest } from "../middleware/auth";

export function handleError(err: unknown, res: Response, req?: Request): void {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: err.message });
    return;
  }

  // Xử lý lỗi validate Zod schema -> trả về 400 rõ ràng thay vì để rơi vào 500
  if (err instanceof ZodError) {
    const errorMessages = err.issues.map((e) => e.message).filter(Boolean);
    const message = errorMessages.length > 0 ? errorMessages.join("; ") : "Dữ liệu đầu vào không hợp lệ";
    res.status(400).json({ error: message, details: err.issues });
    return;
  }

  // Xử lý lỗi validate từ Prisma (ví dụ: ngày tháng không hợp lệ / ép kiểu sai)
  if (err instanceof Prisma.PrismaClientValidationError) {
    logger.warn({ err: err.message, path: req?.path }, "Prisma validation error");
    res.status(400).json({
      error: "Dữ liệu gửi lên không đúng định dạng của hệ thống. Vui lòng kiểm tra lại ngày tháng hoặc các thông tin bắt buộc.",
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2025") {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (err.code === "P2003") {
      res.status(400).json({ error: "Dữ liệu liên kết không hợp lệ (Tài khoản của bạn hoặc phòng ban không còn tồn tại). Vui lòng đăng xuất và đăng nhập lại hoặc làm mới trang." });
      return;
    }
  }
  const user = (req as AuthRequest | undefined)?.user;
  logger.error({
    err: err instanceof Error ? { message: err.message, stack: err.stack } : String(err),
    method: req?.method,
    path: req?.path,
    userId: user?.id,
  }, "Unhandled error");
  const message = "Internal server error";
  res.status(500).json({ error: message });
}
