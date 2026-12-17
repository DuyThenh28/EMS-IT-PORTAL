import { Request, Response } from "express";
import { AuthRequest } from "../middleware/auth";
import { handleError } from "../lib/handle-error";
import { AppError } from "../lib/app-error";
import * as service from "../services/business-trip.service";
import {
  createBusinessTripSchema,
  updateBusinessTripSchema,
  reviewTripSchema,
  sendProvisionalTicketSchema,
  adminFulfillTicketSchema,
  adminFulfillStaySchema,
  adminFulfillCarSchema,
  createChangeRequestSchema,
  processChangeRequestSchema,
  businessTripQuerySchema,
  requestCancelSchema,
  requestRescheduleSchema,
  reviewCancelRescheduleSchema,
  upsertExpenseClaimSchema,
  reviewExpenseClaimSchema,
  businessTripAnalyticsQuerySchema,
  businessTripExportQuerySchema,
  updateForeignTripFormSchema,
} from "../validations/business-trip.validation";

function getCurrentUser(req: Request): service.CurrentUser {
  const user = (req as AuthRequest).user as (AuthRequest["user"] & { btPermissions?: string[] }) | undefined;
  if (!user?.id) {
    throw new AppError("Chưa xác thực người dùng", 401);
  }
  return {
    id: user.id,
    role: user.role,
    extraRoles: user.extraRoles || [],
    email: user.email,
    name: user.name,
    departmentId: user.departmentId,
    // Giữ undefined khi middleware chưa nạp, để policy phân biệt "chưa nạp" với "không có quyền".
    btPermissions: Array.isArray(user.btPermissions) ? user.btPermissions : undefined,
  };
}

/**
 * GET /api/business-trips/count
 */
export async function getTabCounts(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const counts = await service.getBusinessTripTabCounts(currentUser);
    res.json(counts);
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * GET /api/business-trips
 */
export async function listTrips(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const parsedQuery = businessTripQuerySchema.parse(req.query);
    const result = await service.listBusinessTrips(parsedQuery, currentUser);
    res.json(result);
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * POST /api/business-trips
 */
export async function createTrip(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const parsedBody = createBusinessTripSchema.parse(req.body);
    const result = await service.createBusinessTrip(parsedBody, currentUser);
    res.status(201).json({ data: result });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * GET /api/business-trips/:id
 */
export async function getTripById(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const result = await service.getBusinessTripById(id, currentUser);
    res.json({ data: result });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * GET /api/business-trips/:id/files?url=/uploads/...&download=0|1
 * Trả file đính kèm (Phiếu công tác nước ngoài / Vé máy bay PDF) sau khi xác thực & kiểm tra phân quyền đơn.
 */
export async function getTripFile(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const fileUrl = typeof req.query.url === "string" ? req.query.url : "";
    const forceDownload = req.query.download === "1" || req.query.download === "true";

    const resolved = await service.resolveAuthorizedTripFile(id, fileUrl, currentUser);

    res.setHeader("Content-Type", resolved.mimeType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Disposition",
      `${forceDownload ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(resolved.fileName)}`
    );
    res.sendFile(resolved.fullPath);
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * GET /api/business-trips/track/:id (Public tracking with sanitized participant data)
 */
export async function getTripForTracking(req: Request, res: Response) {
  try {
    const { id } = req.params;
    const result = await service.getBusinessTripForTracking(id);
    res.json({ data: result });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * PATCH /api/business-trips/:id
 */
export async function updateTrip(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const parsedBody = updateBusinessTripSchema.parse(req.body);
    const result = await service.updateBusinessTrip(id, parsedBody, currentUser);
    res.json({ data: result });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * PATCH /api/business-trips/:id/foreign-form
 * Cập nhật hoặc xóa "Phiếu Đăng Ký Công Tác" của chuyến đi Nước ngoài.
 */
export async function updateForeignForm(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const parsedBody = updateForeignTripFormSchema.parse(req.body);
    const result = await service.updateForeignTripFormUrl(id, parsedBody, currentUser);
    res.json({
      data: result,
      message:
        parsedBody.action === "CLEAR"
          ? "Đã xóa Phiếu Đăng Ký Công Tác"
          : "Đã cập nhật Phiếu Đăng Ký Công Tác",
    });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * POST /api/business-trips/:id/resubmit
 */
export async function resubmitTrip(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const parsedBody = updateBusinessTripSchema.parse(req.body);
    const result = await service.resubmitBusinessTrip(id, parsedBody, currentUser);
    res.json({ data: result, message: "Đã gửi lại phê duyệt chuyến công tác thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * DELETE /api/business-trips/:id/cancel
 */
export async function cancelTrip(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const reason = typeof req.body?.reason === "string" ? req.body.reason : (typeof req.body?.comment === "string" ? req.body.comment : undefined);
    const result = await service.cancelBusinessTrip(id, reason, currentUser);
    res.json({ data: result, message: "Đã hủy chuyến công tác thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * POST /api/business-trips/:id/approve
 */
export async function approveTrip(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const comment = req.body?.comment ?? req.body?.reason ?? undefined;
    const parsed = reviewTripSchema.parse({ action: "APPROVE", comment });
    const result = await service.approveBusinessTrip(id, parsed.comment || undefined, currentUser);
    res.json({ data: result, message: "Phê duyệt chuyến công tác thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * POST /api/business-trips/:id/reject
 */
export async function rejectTrip(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const comment = req.body?.comment ?? req.body?.reason ?? undefined;
    const parsed = reviewTripSchema.parse({ action: "REJECT", comment });
    const result = await service.rejectBusinessTrip(id, parsed.comment!, currentUser);
    res.json({ data: result, message: "Đã từ chối chuyến công tác" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * POST /api/business-trips/:id/request-update
 */
export async function requestUpdateTrip(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const comment = req.body?.comment ?? req.body?.reason ?? undefined;
    const parsed = reviewTripSchema.parse({ action: "REQUEST_UPDATE", comment });
    const result = await service.requestUpdateBusinessTrip(id, parsed.comment!, currentUser);
    res.json({ data: result, message: "Đã gửi yêu cầu chỉnh sửa/bổ sung" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * POST /api/business-trips/:id/provisional-ticket
 */
export async function sendProvisionalTicket(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const parsedBody = sendProvisionalTicketSchema.parse(req.body);
    const result = await service.sendProvisionalTicket(id, parsedBody, currentUser);
    res.json({
      data: result,
      message: "Đã gửi thông tin vé máy bay dự kiến thành công",
    });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * PATCH /api/business-trips/:id/itineraries/:itineraryId
 */
export async function updateItinerary(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id, itineraryId } = req.params;
    const parsedBody = adminFulfillTicketSchema.parse(req.body);
    const result = await service.updateItineraryFulfillment(id, itineraryId, parsedBody, currentUser);
    res.json({ data: result, message: "Cập nhật vé máy bay/tàu xe thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * PATCH /api/business-trips/:id/stays/:stayId
 */
export async function updateStay(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id, stayId } = req.params;
    const parsedBody = adminFulfillStaySchema.parse(req.body);
    const result = await service.updateStayFulfillment(id, stayId, parsedBody, currentUser);
    res.json({ data: result, message: "Cập nhật chỗ ở thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * PATCH /api/business-trips/:id/cars/:carId
 */
export async function updateCar(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id, carId } = req.params;
    const parsedBody = adminFulfillCarSchema.parse(req.body);
    const result = await service.updateCarFulfillment(id, carId, parsedBody, currentUser);
    res.json({ data: result, message: "Cập nhật điều phối xe thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * POST /api/business-trips/:id/fulfill-confirm
 */
export async function fulfillConfirmTrip(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const comment = typeof req.body?.comment === "string" ? req.body.comment : undefined;
    const result = await service.confirmTripFulfillment(id, comment, currentUser);
    res.json({ data: result, message: "Đã hoàn tất xác nhận và phát hành dịch vụ" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * POST /api/business-trips/:id/change-requests
 */
export async function createChangeRequest(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const parsedBody = createChangeRequestSchema.parse(req.body);
    const result = await service.createChangeRequest(id, parsedBody, currentUser);
    res.status(201).json({ data: result, message: "Đã gửi yêu cầu thay đổi lịch trình/hủy chuyến" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * POST /api/business-trips/change-requests/:changeId/process
 */
export async function processChangeRequest(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { changeId } = req.params;
    const parsedBody = processChangeRequestSchema.parse(req.body);
    const result = await service.processChangeRequest(changeId, parsedBody, currentUser);
    res.json({ data: result, message: "Đã xử lý yêu cầu thay đổi thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * GET /api/business-trips/master/official-houses
 */
export async function getOfficialHouses(_req: Request, res: Response) {
  try {
    const result = await service.listOfficialHouses();
    res.json({ data: result });
  } catch (err) {
    handleError(err, res, _req);
  }
}

/**
 * GET /api/business-trips/master/budget-policies
 */
export async function getBudgetPolicies(_req: Request, res: Response) {
  try {
    const result = await service.listBudgetPolicies();
    res.json({ data: result });
  } catch (err) {
    handleError(err, res, _req);
  }
}

// ── Quyết toán công tác phí (Phase 8: Expense Claims) ────────────────────────

/**
 * GET /api/business-trips/:id/expense-claim
 */
export async function getExpenseClaim(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const result = await service.getExpenseClaim(id, currentUser);
    res.json({ data: result });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * POST /api/business-trips/:id/expense-claim
 */
export async function upsertExpenseClaim(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const parsedBody = upsertExpenseClaimSchema.parse(req.body);
    const result = await service.upsertExpenseClaim(id, parsedBody, currentUser);
    res.status(200).json({ data: result, message: "Đã cập nhật bảng kê quyết toán chi phí" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * PATCH /api/business-trips/:id/expense-claim/status
 */
export async function reviewExpenseClaim(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const parsedBody = reviewExpenseClaimSchema.parse(req.body);
    const result = await service.reviewExpenseClaim(id, parsedBody, currentUser);
    res.json({ data: result, message: "Đã xử lý phê duyệt quyết toán thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
}

// ── Thống kê & Xuất Excel Đối soát (Phase 9: Analytics & Export) ────────────

/**
 * GET /api/business-trips/analytics
 */
export async function getAnalytics(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const parsedQuery = businessTripAnalyticsQuerySchema.parse(req.query);
    const result = await service.getBusinessTripAnalytics(parsedQuery, currentUser);
    res.json({ data: result });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * GET /api/business-trips/export
 */
export async function exportTrips(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const parsedQuery = businessTripExportQuerySchema.parse(req.query);
    const { buffer, filename, total } = await service.exportBusinessTripExcel(parsedQuery, currentUser);

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("X-Total-Rows", String(total));
    res.send(buffer);
  } catch (err) {
    handleError(err, res, req);
  }
}

// ── Bước 4: Administrative Upload — Đính kèm vé & Hoàn tất xuất vé (Phase 10) ─

/**
 * POST /api/business-trips/:id/admin-upload
 */
export async function adminUploadTickets(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;

    // Hỗ trợ cả JSON body và multipart/form-data (nếu có req.files từ multer)
    let payload: Record<string, any> = { ...(req.body || {}) };
    if (typeof payload.attachments === "string") {
      try {
        payload.attachments = JSON.parse(payload.attachments);
      } catch {
        payload.attachments = [];
      }
    }
    if (typeof payload.submitComplete === "string") {
      payload.submitComplete = payload.submitComplete === "true";
    }
    if (typeof payload.replaceAll === "string") {
      payload.replaceAll = payload.replaceAll === "true";
    }

    const uploadedFiles = Array.isArray((req as any).files)
      ? ((req as any).files as Array<Express.Multer.File>)
      : (req as any).file
        ? [(req as any).file as Express.Multer.File]
        : [];

    if (uploadedFiles.length > 0) {
      const flightLeg = payload.flightLeg || "GENERAL";
      const itineraryId = payload.itineraryId || null;
      const fromMulter = uploadedFiles.map((f) => ({
        fileName: f.originalname || f.filename,
        fileUrl: `/uploads/${f.filename}`,
        flightLeg,
        itineraryId,
        fileSize: f.size,
        mimeType: f.mimetype,
      }));
      payload.attachments = [
        ...(Array.isArray(payload.attachments) ? payload.attachments : []),
        ...fromMulter,
      ];
    }

    const result = await service.adminUploadTickets(id, payload, currentUser);
    res.json({
      data: result,
      message: payload.submitComplete
        ? "Đã hoàn tất đính kèm vé và gửi thông báo thành công"
        : "Đã tải tệp đính kèm vé lên thành công",
    });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * DELETE /api/business-trips/:id/admin-upload/:attachmentId
 */
export async function deleteAdminAttachment(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id, attachmentId } = req.params;
    const result = await service.deleteAdminAttachment(id, attachmentId, currentUser);
    res.json({ data: result, message: "Đã xóa tệp đính kèm" });
  } catch (err) {
    handleError(err, res, req);
  }
}

// ── Phase 12: Luồng Phê duyệt Yêu cầu Đổi vé & Hủy chuyến ───────────────────

/**
 * POST /api/business-trips/:id/request-cancel
 */
export async function requestCancelTrip(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const parsedBody = requestCancelSchema.parse(req.body);
    const result = await service.requestCancelTrip(id, parsedBody, currentUser);
    res.json({ data: result, message: "Đã gửi yêu cầu hủy chuyến công tác thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * POST /api/business-trips/:id/request-reschedule
 */
export async function requestRescheduleTrip(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const parsedBody = requestRescheduleSchema.parse(req.body);
    const result = await service.requestRescheduleTrip(id, parsedBody, currentUser);
    res.json({ data: result, message: "Đã gửi yêu cầu thay đổi lịch trình thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
}


/**
 * POST /api/business-trips/:id/approve-cancel
 */
export async function approveCancelTrip(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const parsedBody = reviewCancelRescheduleSchema.parse(req.body || {});
    const result = await service.approveCancelTrip(id, parsedBody, currentUser);
    res.json({ data: result, message: "Đã xác nhận hủy chuyến công tác thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * POST /api/business-trips/:id/reject-cancel
 */
export async function rejectCancelTrip(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const parsedBody = reviewCancelRescheduleSchema.parse(req.body || {});
    const result = await service.rejectCancelTrip(id, parsedBody, currentUser);
    res.json({ data: result, message: "Đã từ chối yêu cầu hủy chuyến, giữ nguyên lịch trình" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * POST /api/business-trips/:id/approve-reschedule
 */
export async function approveRescheduleTrip(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const parsedBody = reviewCancelRescheduleSchema.parse(req.body || {});
    const result = await service.approveRescheduleTrip(id, parsedBody, currentUser);
    res.json({ data: result, message: "Đã phê duyệt đổi vé / cập nhật lịch trình thành công" });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * POST /api/business-trips/:id/reject-reschedule
 */
export async function rejectRescheduleTrip(req: Request, res: Response) {
  try {
    const currentUser = getCurrentUser(req);
    const { id } = req.params;
    const parsedBody = reviewCancelRescheduleSchema.parse(req.body || {});
    const result = await service.rejectRescheduleTrip(id, parsedBody, currentUser);
    res.json({ data: result, message: "Đã từ chối yêu cầu đổi vé, giữ nguyên lịch trình cũ" });
  } catch (err) {
    handleError(err, res, req);
  }
}

// ── Post-Demo Part 1: Auto-fill Nhân sự theo Email & Danh mục Tỉnh thành ────

/**
 * GET /api/business-trips/employees/by-email?email=...
 * hoặc GET /api/business-trips/employees/:email
 */
export async function getEmployeeByEmail(req: Request, res: Response) {
  try {
    const rawEmail = (req.query.email as string) || req.params.email || "";
    const result = await service.getEmployeeByEmail(rawEmail);
    res.json({ data: result });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * POST /api/business-trips/upload-foreign-form
 * Tải lên Phiếu Đăng Ký Công Tác (Nước ngoài) với tên bt-form-<timestamp>-<random>.<ext>
 */
export async function uploadForeignTripForm(req: Request, res: Response) {
  try {
    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) {
      res.status(400).json({ error: "Vui lòng chọn tệp Phiếu Đăng Ký Công Tác để tải lên" });
      return;
    }
    const url = `/uploads/${file.filename}`;
    res.status(201).json({
      url,
      data: {
        url,
        fileName: file.originalname,
        mimeType: file.mimetype,
      },
    });
  } catch (err) {
    handleError(err, res, req);
  }
}

/**
 * GET /api/business-trips/master/stay-provinces
 */
export async function listStayProvinces(req: Request, res: Response) {
  try {
    const data = service.listStayProvinces();
    res.json({ data });
  } catch (err) {
    handleError(err, res, req);
  }
}


