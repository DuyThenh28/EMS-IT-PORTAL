import { Router } from "express";
import multer from "multer";
import path from "path";
import crypto from "crypto";
import { requireAuth } from "../middleware/auth";
import { loadBusinessTripPermissions } from "../middleware/bt-permissions.middleware";
import { publicRateLimit } from "../middleware/rate-limit";
import { AppError } from "../lib/app-error";
import { UPLOAD_DIR } from "../lib/upload-dir";
import * as controller from "../controllers/business-trip.controller";
import { getMyBusinessTripPermissions } from "../controllers/business-trip-permissions.controller";

export const businessTripRouter = Router();

const btUploadDir = UPLOAD_DIR;

const ALLOWED_BT_MIME_EXT: Record<string, string> = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.ms-excel": ".xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
};

const ALLOWED_BT_EXTENSIONS = new Set([
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
]);

const btMulter = multer({
  storage: multer.diskStorage({
    destination: btUploadDir,
    filename: (_req, file, cb) => {
      const mimeExt = ALLOWED_BT_MIME_EXT[(file.mimetype || "").toLowerCase()];
      const origExt = path.extname(file.originalname || "").toLowerCase();
      const safeExt = mimeExt || (ALLOWED_BT_EXTENSIONS.has(origExt) ? origExt : ".pdf");
      cb(null, `bt-${Date.now()}-${crypto.randomBytes(8).toString("hex")}${safeExt}`);
    },
  }),
  limits: { fileSize: 20 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    const mime = (file.mimetype || "").toLowerCase();
    const origExt = path.extname(file.originalname || "").toLowerCase();
    if (ALLOWED_BT_MIME_EXT[mime] || ALLOWED_BT_EXTENSIONS.has(origExt)) {
      return cb(null, true);
    }
    return cb(
      new AppError(
        "Định dạng tệp không được hỗ trợ. Chỉ chấp nhận PDF, ảnh (JPG/PNG/WEBP) hoặc tài liệu Word/Excel.",
        400
      ) as any
    );
  },
});

const btForeignFormMulter = multer({
  storage: multer.diskStorage({
    destination: btUploadDir,
    filename: (_req, file, cb) => {
      const mimeExt = ALLOWED_BT_MIME_EXT[(file.mimetype || "").toLowerCase()];
      const origExt = path.extname(file.originalname || "").toLowerCase();
      const safeExt = mimeExt || (ALLOWED_BT_EXTENSIONS.has(origExt) ? origExt : ".pdf");
      cb(null, `bt-form-${Date.now()}-${crypto.randomBytes(8).toString("hex")}${safeExt}`);
    },
  }),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const mime = (file.mimetype || "").toLowerCase();
    const origExt = path.extname(file.originalname || "").toLowerCase();
    if (ALLOWED_BT_MIME_EXT[mime] || ALLOWED_BT_EXTENSIONS.has(origExt)) {
      return cb(null, true);
    }
    return cb(
      new AppError(
        "Định dạng tệp không được hỗ trợ. Chỉ chấp nhận PDF, ảnh (JPG/PNG/WEBP) hoặc tài liệu Word/Excel.",
        400
      ) as any
    );
  },
});

function optionalBtMultipart(req: any, res: any, next: any) {
  const ct = String(req.headers?.["content-type"] || "").toLowerCase();
  if (ct.includes("multipart/form-data")) {
    return btMulter.array("files", 10)(req, res, next);
  }
  return next();
}

// ── Tra cứu nhanh công khai (Quick Track / Mobile Boarding Pass - Không bắt buộc đăng nhập) ──
businessTripRouter.get("/track/:id", publicRateLimit, controller.getTripForTracking);

// Tất cả các route bên dưới yêu cầu người dùng đăng nhập hệ thống
businessTripRouter.use(requireAuth);
// Nạp quyền Business Trip từ DB (UserPermission, cache Redis) cho mọi route đã xác thực.
businessTripRouter.use(loadBusinessTripPermissions);

// ── Quyền Business Trip hiện tại (đã qua middleware DB/cache) ────────────────
businessTripRouter.get("/me/permissions", getMyBusinessTripPermissions);

// ── Master data & Bảng tra cứu (Đặt trước /:id để tránh bị match nhầm) ────────
businessTripRouter.get("/master/official-houses", controller.getOfficialHouses);
businessTripRouter.get("/master/budget-policies", controller.getBudgetPolicies);
businessTripRouter.get("/master/stay-provinces", controller.listStayProvinces);
businessTripRouter.get("/master/employee-by-email", controller.getEmployeeByEmail);
businessTripRouter.get("/employees/by-email", controller.getEmployeeByEmail);
businessTripRouter.get("/employees/:email", controller.getEmployeeByEmail);
businessTripRouter.get("/employee-lookup", controller.getEmployeeByEmail);

// ── Báo cáo Thống kê & Xuất Excel Đối soát (Phase 9) ──────────────────────────
businessTripRouter.get("/analytics", controller.getAnalytics);
businessTripRouter.get("/reports", controller.getAnalytics);
businessTripRouter.get("/export", controller.exportTrips);

// ── Quản lý Change Request (Hủy / Đổi vé) ──────────────────────────────────────
businessTripRouter.post("/change-requests/:changeId/process", controller.processChangeRequest);

// ── Danh sách & Tạo mới chuyến công tác ─────────────────────────────────────────
businessTripRouter.post(
  "/upload-foreign-form",
  btForeignFormMulter.single("file"),
  controller.uploadForeignTripForm
);
businessTripRouter.get("/count", controller.getTabCounts);
businessTripRouter.get("/counts", controller.getTabCounts);
businessTripRouter.get("/", controller.listTrips);
businessTripRouter.post("/", controller.createTrip);

// ── Chi tiết & Cập nhật đơn ───────────────────────────────────────────────────
businessTripRouter.get("/:id", controller.getTripById);
// Xem / tải tệp đính kèm chuyến công tác (Phiếu công tác nước ngoài, Vé máy bay PDF) — yêu cầu auth + kiểm tra quyền
businessTripRouter.get("/:id/files", controller.getTripFile);
businessTripRouter.patch("/:id", controller.updateTrip);
// Phiếu Đăng Ký Công Tác (Nước ngoài) — cập nhật/xóa file từ trang chi tiết
businessTripRouter.patch("/:id/foreign-form", controller.updateForeignForm);
businessTripRouter.post("/:id/resubmit", controller.resubmitTrip);
businessTripRouter.delete("/:id/cancel", controller.cancelTrip);
businessTripRouter.post("/:id/cancel", controller.cancelTrip);

// ── Quy trình Phê duyệt (Approval State Machine) ───────────────────────────────
businessTripRouter.post("/:id/approve", controller.approveTrip);
businessTripRouter.post("/:id/reject", controller.rejectTrip);
businessTripRouter.post("/:id/request-update", controller.requestUpdateTrip);

// ── Bộ phận Hành chính đặt dịch vụ (Administrative Fulfillment) ───────────────
businessTripRouter.post("/:id/provisional-ticket", controller.sendProvisionalTicket);
businessTripRouter.post("/:id/send-provisional-ticket", controller.sendProvisionalTicket);
businessTripRouter.patch("/:id/itineraries/:itineraryId", controller.updateItinerary);
businessTripRouter.patch("/:id/stays/:stayId", controller.updateStay);
businessTripRouter.patch("/:id/cars/:carId", controller.updateCar);
businessTripRouter.post("/:id/fulfill-confirm", controller.fulfillConfirmTrip);

// ── Yêu cầu thay đổi chuyến công tác (Change Requests) ─────────────────────────
businessTripRouter.post("/:id/change-requests", controller.createChangeRequest);

// ── Quản lý Tạm ứng & Quyết toán công tác phí (Phase 8: Expense Claims) ────────
businessTripRouter.get("/:id/expense-claim", controller.getExpenseClaim);
businessTripRouter.post("/:id/expense-claim", controller.upsertExpenseClaim);
businessTripRouter.patch("/:id/expense-claim/status", controller.reviewExpenseClaim);

// ── Bước 4: Administrative Upload — Đính kèm vé & Hoàn tất xuất vé (Phase 10) ─
businessTripRouter.post("/:id/admin-upload", optionalBtMultipart, controller.adminUploadTickets);
businessTripRouter.delete("/:id/admin-upload/:attachmentId", controller.deleteAdminAttachment);

// ── Phase 12: Luồng Phê duyệt Yêu cầu Đổi vé & Hủy chuyến ───────────────────
businessTripRouter.post("/:id/request-cancel", controller.requestCancelTrip);
businessTripRouter.post("/:id/request-reschedule", controller.requestRescheduleTrip);
businessTripRouter.post("/:id/approve-cancel", controller.approveCancelTrip);
businessTripRouter.post("/:id/reject-cancel", controller.rejectCancelTrip);
businessTripRouter.post("/:id/approve-reschedule", controller.approveRescheduleTrip);
businessTripRouter.post("/:id/reject-reschedule", controller.rejectRescheduleTrip);

