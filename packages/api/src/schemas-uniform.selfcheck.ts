/**
 * Kiểm thử ràng buộc đầu vào của module đồng phục.
 *
 * Trọng tâm: luồng CẤP PHÁT SINH (xin vượt định mức).
 * HC 21/09/2026: "phát sổ thêm thì tạo request, đính kèm hình ảnh, msg".
 * Hai ràng buộc bắt buộc — thiếu bằng chứng thì HC không có căn cứ để duyệt.
 */
import assert from "node:assert/strict";
import { createExtraIssueSchema, createRequestSchema, employeeSearchSchema, extraIssueAttachmentSchema, uniformAttachmentSchema } from "./schemas-uniform";

const UPLOAD_URL = "/uploads/" + "a".repeat(32);
const IMAGE = { url: UPLOAD_URL, type: "image" as const, filename: "ao-rach.jpg" };

function line(over: Record<string, unknown> = {}) {
  return {
    employeeKey: "PA:000023",
    itemId: "clx0000000000000000000000",
    qtyRequested: 1,
    ...over,
  };
}

function body(over: Record<string, unknown> = {}) {
  return { lines: [line()], ...over };
}

// ─── Đính kèm ────────────────────────────────────────────────────────────────

assert.equal(uniformAttachmentSchema.safeParse(IMAGE).success, true);
// URL phải đúng dạng do tầng upload sinh ra — chặn client tự bịa đường dẫn.
assert.equal(uniformAttachmentSchema.safeParse({ ...IMAGE, url: "/etc/passwd" }).success, false);
assert.equal(uniformAttachmentSchema.safeParse({ ...IMAGE, url: "https://ngoai.com/a.jpg" }).success, false);
// Tên file không được chứa ký tự thoát thư mục hoặc xuống dòng.
for (const bad of ["a/b.jpg", "a\\b.jpg", "a<b.jpg", "a\nb.jpg"]) {
  assert.equal(uniformAttachmentSchema.safeParse({ ...IMAGE, filename: bad }).success, false, `phải chặn: ${bad}`);
}
// Chỉ nhận ảnh/video.
assert.equal(uniformAttachmentSchema.safeParse({ ...IMAGE, type: "document" }).success, false);
assert.equal(uniformAttachmentSchema.safeParse({ ...IMAGE, mimeType: "application/pdf" }).success, false);
assert.equal(uniformAttachmentSchema.safeParse({ ...IMAGE, mimeType: "image/jpeg" }).success, true);
// Phiếu cấp phát sinh HC nhập (22/10/2026): nhận thêm PDF, loại và mime phải khớp nhau.
const PDF = { ...IMAGE, type: "document", mimeType: "application/pdf", filename: "chung-tu.pdf" };
assert.equal(extraIssueAttachmentSchema.safeParse(PDF).success, true, "phiếu cấp phát sinh nhận PDF");
assert.equal(extraIssueAttachmentSchema.safeParse({ ...IMAGE, mimeType: "image/jpeg" }).success, true);
assert.equal(extraIssueAttachmentSchema.safeParse({ ...PDF, mimeType: "image/jpeg" }).success, false, "document phải là PDF");
assert.equal(extraIssueAttachmentSchema.safeParse({ ...IMAGE, mimeType: "application/pdf" }).success, false, "PDF phải khai type document");
assert.equal(extraIssueAttachmentSchema.safeParse({ ...PDF, mimeType: "application/zip" }).success, false);
assert.equal(extraIssueAttachmentSchema.safeParse({ ...PDF, url: "/etc/passwd" }).success, false);

// Phiếu cấp phát sinh HC: loại do HC chọn bằng radio, bắt buộc gửi (22/10/2026).
const extraIssue = (o: Record<string, unknown> = {}) => ({
  requestDate: "2026-10-20", issuedAt: "2026-10-21", requesterName: "Nguyễn A", place: "Phòng HC", reason: "Team building",
  lines: [{ itemId: "c" + "a".repeat(24), quantity: 2 }], ...o,
});
assert.equal(createExtraIssueSchema.safeParse(extraIssue({ kind: "EVENT", eventName: "Team building Q4" })).success, true);
assert.equal(createExtraIssueSchema.safeParse(extraIssue({ kind: "EXTRA", employeeKey: "E1" })).success, true);
assert.equal(createExtraIssueSchema.safeParse(extraIssue()).success, false, "thiếu loại phát sinh phải bị chặn");
assert.equal(createExtraIssueSchema.safeParse(extraIssue({ kind: "OTHER" })).success, false);
// Cấp sự kiện nhiều đơn vị: `places` thay cho `place`; thiếu cả hai ⇒ chặn.
assert.equal(createExtraIssueSchema.safeParse(extraIssue({ kind: "EVENT", eventName: "YEP", place: undefined, places: ["Phòng HC", "Phòng IT"] })).success, true);
assert.equal(createExtraIssueSchema.safeParse(extraIssue({ kind: "EVENT", eventName: "YEP", place: undefined })).success, false, "thiếu đơn vị phải bị chặn");
assert.equal(createExtraIssueSchema.safeParse(extraIssue({ kind: "EVENT", eventName: "YEP", place: "", places: [] })).success, false);
// Người nhận kèm món · size của từng người; có món theo người thì không cần dòng món nhập tay.
const shirt = { itemId: "c" + "b".repeat(24), sizeId: "c" + "c".repeat(24), quantity: 1 };
assert.equal(createExtraIssueSchema.safeParse(extraIssue({ kind: "EVENT", eventName: "Khởi công", recipients: [{ employeeKey: "E1" }, { employeeKey: "E2" }] })).success, true);
assert.equal(
  createExtraIssueSchema.safeParse(extraIssue({ kind: "EVENT", eventName: "Khởi công", lines: [], recipients: [{ employeeKey: "E1", items: [shirt] }] })).success,
  true,
  "chỉ có món theo người, không dòng nhập tay",
);
assert.equal(
  createExtraIssueSchema.safeParse(extraIssue({ kind: "EVENT", eventName: "Khởi công", lines: [], recipients: [{ employeeKey: "E1" }] })).success,
  false,
  "không có món nào ⇒ chặn",
);
assert.equal(createExtraIssueSchema.safeParse(extraIssue({ kind: "EVENT", eventName: "Khởi công", recipients: [{ employeeKey: "" }] })).success, false);
assert.equal(
  createExtraIssueSchema.safeParse(extraIssue({ kind: "EVENT", eventName: "Khởi công", recipients: Array.from({ length: 301 }, (_, i) => ({ employeeKey: `E${i}` })) })).success,
  false,
  "tối đa 300 người nhận",
);

// Tra nhân viên: gõ ≥ 2 ký tự, HOẶC chọn đơn vị để liệt kê người của đơn vị (cấp sự kiện — 22/10/2026).
assert.equal(employeeSearchSchema.safeParse({ q: "minhnn@coteccons.vn" }).success, true);
assert.equal(employeeSearchSchema.safeParse({ department: "CTD|GLOBAL CITY|CT5" }).success, true);
const multiDept = employeeSearchSchema.safeParse({ department: ["CTD|GLOBAL CITY|CT5", "CTD|GLOBAL CITY|CT 8, CT9"] });
assert.equal(multiDept.success && multiDept.data.department.length, 2, "nhiều đơn vị (lặp tham số), tên có dấu phẩy vẫn nguyên");
assert.equal(employeeSearchSchema.safeParse({ q: "a" }).success, false, "1 ký tự, không đơn vị ⇒ chặn");
assert.equal(employeeSearchSchema.safeParse({}).success, false);

// ─── Yêu cầu thường ──────────────────────────────────────────────────────────

assert.equal(createRequestSchema.safeParse(body()).success, true, "yêu cầu thường không cần ảnh");
assert.equal(createRequestSchema.safeParse({ lines: [] }).success, false, "phải có ít nhất một dòng");
assert.equal(
  createRequestSchema.safeParse(body({ lines: [line({ qtyRequested: 0 })] })).success,
  false,
  "số lượng phải >= 1",
);
assert.equal(
  createRequestSchema.safeParse(body({ lines: [line({ employeeKey: "XX:1" })] })).success,
  false,
  "khoá nhân viên sai định dạng phải bị chặn",
);

// Mặc định không phải cấp phát sinh.
{
  const parsed = createRequestSchema.safeParse(body());
  assert.ok(parsed.success);
  assert.equal(parsed.data.lines[0].isExtraRequest, false);
}

// ─── 🔴 Cấp phát sinh không xin qua yêu cầu nữa (Thy 26/10/2026) ───────────
// HC nhập ở trang Cấp phát sinh — yêu cầu mới gửi cờ phát sinh lên phải bị chặn, kể cả đủ lý do + ảnh.
{
  const parsed = createRequestSchema.safeParse(
    body({ lines: [line({ isExtraRequest: true, extraReason: "Áo rách do va quẹt giàn giáo" })], attachments: [IMAGE] }),
  );
  assert.equal(parsed.success, false, "dòng cấp phát sinh trong yêu cầu phải bị chặn");
  assert.ok(
    !parsed.success && parsed.error.issues.some((i) => i.message.includes("trang Cấp phát sinh")),
    "thông báo phải chỉ sang trang Cấp phát sinh",
  );
}

// Yêu cầu thường KHÔNG bị ép đính kèm.
assert.equal(createRequestSchema.safeParse(body({ lines: [line(), line()] })).success, true);

// Giới hạn 5 ảnh, khớp giới hạn của tầng upload.
assert.equal(
  createRequestSchema.safeParse(body({ attachments: Array(6).fill(IMAGE) })).success,
  false,
  "quá 5 ảnh phải bị chặn",
);

// uploadToken phải là uuid — sai định dạng thì tầng upload không claim được.
assert.equal(
  createRequestSchema.safeParse(body({ attachments: [IMAGE], uploadToken: "khong-phai-uuid" })).success,
  false,
);

console.log("✅ schemas-uniform.selfcheck: tất cả kiểm tra đều đạt");
