/**
 * EMAIL CỦA MODULE ĐỒNG PHỤC — hai mốc HC chốt trong buổi họp 22/09/2026.
 *
 *   1. Thư ký bấm Submit  → TO: Hành chính xử lý (chị Dung)
 *                           CC: chỉ huy trưởng + thư ký (bản sao)
 *   2. HC bấm CẤP         → TO: thư ký chịu trách nhiệm
 *                           CC: chỉ huy trưởng + NGƯỜI NHẬN ÁO trong đợt (HC 02/11/2026)
 *                           kèm NGÀY GỬI HÀNG + MÃ OM
 *
 * ⚠️ Mốc 2 nằm ở bước CẤP, không phải bước chốt số lượng (Thy chốt 23/09/2026).
 *    Chốt chỉ là HC đồng ý cấp bao nhiêu — có thể chốt hôm nay, tuần sau mới gửi.
 *    Chỉ khi hàng thật sự rời kho mới có ngày gửi để báo, và cũng chính lúc đó
 *    đồng hồ nhắc "đã nhận hàng chưa" mới bắt đầu chạy.
 *
 * ── Địa chỉ lấy từ đâu ───────────────────────────────────────────────────────
 * HC 22/09: "mail từ Business email" ⇒ nguồn đúng là `asset_employees.businessEmail`,
 * không phải bảng `User` (nhiều người nhận không có tài khoản trên portal).
 *
 * Cấu hình bằng biến môi trường, nhận CẢ HAI dạng cho mỗi người:
 *   · địa chỉ email viết thẳng      — dùng luôn
 *   · mã nhân viên (MSNV)           — tra `asset_employees` lấy `businessEmail`
 * Dạng MSNV bền hơn: người đổi email thì đồng bộ tự cập nhật, không phải sửa cấu hình.
 *
 *   UNIFORM_MAIL_HC        người Hành chính nhận yêu cầu   (bắt buộc, nếu không thì không gửi được)
 *   Trưởng phòng HC KHÔNG còn được CC ở mốc nào (HC 02/11/2026: "mọi mail CC đầu cuối đều không cần
 *   CC trưởng phòng HC"). UNIFORM_MAIL_HC_HEAD / vai trò HC_HEAD vẫn giữ để xem, không nhận mail.
 *
 * ── CHỈ HUY TRƯỞNG CÔNG TRƯỜNG ─────────────────────────────────────────────
 * Lấy người quản lý Supervisory Organization của công trường
 * (`asset_employees.orgManagerId`). Đối chiếu dữ liệu thật (export 05/08/2026,
 * 140 công trường đang có người): 121 là Chỉ huy trưởng, 18 là GĐ dự án / chỉ huy
 * phó đang đứng đầu công trường không có CHT, 1 công trường trống.
 * HC ghi đè hoặc bổ sung ở bảng `uniform_site_commanders` — bản khai tay luôn thắng.
 * (Ghi chú cũ coi `orgManagerId` là "trưởng khối" — đúng với luồng ticket khối văn
 * phòng, nhưng với khối công trường dữ liệu cho thấy đó là người đứng đầu công trường.)
 *
 * ⚠️ Thiếu cấu hình KHÔNG được làm hỏng nghiệp vụ: yêu cầu vẫn phải lưu và HC vẫn
 *    thấy trên hệ thống. Mọi hàm ở đây trả về kết quả mô tả việc đã gửi hay chưa,
 *    và ném lỗi thì nơi gọi nuốt lại — xem uniform-requests.ts.
 */
import { prisma } from "./prisma";
import { logger } from "./logger";
import { emailLayout, sendGenericNotification } from "./mailer";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Tách danh sách cấu hình: "MSNV1, a@b.vn" → ["MSNV1", "a@b.vn"]. */
function splitConfig(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Đổi danh sách "mã nhân viên hoặc email" thành danh sách email.
 * Mã không tra được thì bỏ qua kèm cảnh báo — không ném lỗi, vì thiếu một người
 * CC không đáng để chặn cả email.
 */
export async function resolveRecipients(values: string[]): Promise<string[]> {
  if (values.length === 0) return [];

  const direct = values.filter((v) => EMAIL_RE.test(v));
  const codes = values.filter((v) => !EMAIL_RE.test(v));

  let fromCodes: string[] = [];
  if (codes.length > 0) {
    const rows = await prisma.assetEmployee.findMany({
      where: { OR: [{ code: { in: codes } }, { id: { in: codes } }] },
      select: { code: true, id: true, businessEmail: true },
    });
    fromCodes = rows.map((r) => r.businessEmail).filter((e): e is string => !!e && EMAIL_RE.test(e));

    const found = new Set(rows.flatMap((r) => [r.code, r.id].filter(Boolean) as string[]));
    const missing = codes.filter((c) => !found.has(c));
    if (missing.length > 0) {
      logger.warn({ missing }, "[Uniform] không tra được business email cho mã nhân viên trong cấu hình mail");
    }
  }

  return [...new Set([...direct, ...fromCodes])];
}

/**
 * Email NGƯỜI NHẬN ÁO của các dòng có hàng — CC ở mail "Đã gửi hàng" (HC 02/11/2026: request chuyển về
 * thư ký thì tag người nhận áo trong danh sách). Email chụp trên dòng; thiếu thì tra MSNV lấy businessEmail.
 */
async function recipientEmails(lines: { employeeEmail: string | null; employeeCode: string | null }[]): Promise<string[]> {
  const direct = lines.map((l) => l.employeeEmail?.trim() ?? "").filter((e) => EMAIL_RE.test(e));
  const codes = lines.filter((l) => !EMAIL_RE.test(l.employeeEmail?.trim() ?? "") && l.employeeCode).map((l) => l.employeeCode!);
  const fromCodes = codes.length ? await resolveRecipients(codes) : [];
  return [...new Set([...direct, ...fromCodes].map((e) => e.toLowerCase()))];
}

export interface SiteCommander {
  orgId: string;
  email: string | null;
  name: string | null;
  title: string | null;
  /** OVERRIDE = HC khai tay · ORG_MANAGER = tự lấy người quản lý đơn vị · null = không tìm ra. */
  source: "OVERRIDE" | "ORG_MANAGER" | null;
}

/**
 * Chỉ huy trưởng của từng đơn vị. Người quản lý đơn vị lấy theo SỐ ĐÔNG nhân viên
 * đang làm trong đơn vị đó — không lấy theo riêng người nhận, vì chính CHT nhận
 * đồ thì orgManagerId của họ trỏ lên cấp trên.
 */
export async function resolveSiteCommanders(orgIds: string[]): Promise<Map<string, SiteCommander>> {
  const ids = [...new Set(orgIds.filter(Boolean))];
  const result = new Map<string, SiteCommander>();
  if (ids.length === 0) return result;

  const [overrides, managerCounts] = await Promise.all([
    prisma.uniformSiteCommander.findMany({ where: { orgId: { in: ids } } }),
    prisma.assetEmployee.groupBy({
      by: ["orgStructureId", "orgManagerId"],
      where: { orgStructureId: { in: ids }, dateQuit: null, orgManagerId: { not: null } },
      _count: { _all: true },
    }),
  ]);

  const topManager = new Map<string, { id: string; n: number }>();
  for (const row of managerCounts) {
    const cur = topManager.get(row.orgStructureId!);
    if (!cur || row._count._all > cur.n) topManager.set(row.orgStructureId!, { id: row.orgManagerId!, n: row._count._all });
  }
  const managers = await prisma.assetEmployee.findMany({
    where: { id: { in: [...new Set([...topManager.values()].map((m) => m.id))] }, dateQuit: null },
    select: { id: true, name: true, jobTitle: true, businessEmail: true },
  });
  const managerById = new Map(managers.map((m) => [m.id, m]));
  const overrideByOrg = new Map(overrides.map((o) => [o.orgId, o]));

  for (const orgId of ids) {
    const override = overrideByOrg.get(orgId);
    if (override && EMAIL_RE.test(override.email)) {
      result.set(orgId, { orgId, email: override.email, name: override.note, title: null, source: "OVERRIDE" });
      continue;
    }
    const m = managerById.get(topManager.get(orgId)?.id ?? "");
    const email = m?.businessEmail && EMAIL_RE.test(m.businessEmail) ? m.businessEmail : null;
    result.set(orgId, email
      ? { orgId, email, name: m!.name, title: m!.jobTitle, source: "ORG_MANAGER" }
      : { orgId, email: null, name: null, title: null, source: null });
  }
  return result;
}

/** Email chỉ huy trưởng của các đơn vị có người nhận trong danh sách employeeKey. */
export async function resolveCommanderEmails(employeeKeys: string[]): Promise<string[]> {
  const paIds = [...new Set(employeeKeys.filter((k) => k.startsWith("PA:")).map((k) => k.slice(3)).filter(Boolean))];
  if (paIds.length === 0) return [];
  const employees = await prisma.assetEmployee.findMany({
    where: { id: { in: paIds } },
    select: { orgStructureId: true },
  });
  const commanders = await resolveSiteCommanders(employees.map((e) => e.orgStructureId ?? ""));
  return [...new Set([...commanders.values()].map((c) => c.email).filter((e): e is string => !!e))];
}

export interface NotifyOutcome {
  sent: boolean;
  to: string | null;
  cc: string[];
  /** Vì sao không gửi được — hiển thị lại cho người bấm nút, không giấu. */
  reason?: string;
}

function requestUrl(uniformRequestId: string): string {
  const base = (process.env.FRONTEND_URL || "").replace(/\/+$/, "");
  return `${base}/uniform/requests/${uniformRequestId}`;
}

interface RequestSummary {
  id: string;
  code: string;
  note: string | null;
  createdByName: string;
  secretaryName: string | null;
  employeeCount: number;
  totalQty: number;
  places: string[];
  lines: { employeeName: string; itemName: string; sizeCode: string | null; qty: number }[];
}

async function loadSummary(uniformRequestId: string): Promise<RequestSummary | null> {
  const request = await prisma.uniformRequest.findUnique({
    where: { id: uniformRequestId },
    select: {
      id: true, code: true, note: true, createdById: true, secretaryName: true,
      lines: {
        select: {
          employeeKey: true, employeeName: true, qtyRequested: true, qtyApproved: true,
          item: { select: { name: true } },
          size: { select: { code: true } },
        },
      },
    },
  });
  if (!request) return null;

  const creator = await prisma.user.findUnique({
    where: { id: request.createdById },
    select: { name: true },
  });

  const employeeKeys = [...new Set(request.lines.map((l) => l.employeeKey))];
  const paIds = employeeKeys.filter((k) => k.startsWith("PA:")).map((k) => k.slice(3));
  const places = paIds.length
    ? [
        ...new Set(
          (
            await prisma.assetEmployee.findMany({
              where: { id: { in: paIds } },
              select: { department: true },
            })
          )
            .map((e) => e.department)
            .filter((d): d is string => !!d),
        ),
      ]
    : [];

  return {
    id: request.id,
    code: request.code,
    note: request.note,
    createdByName: creator?.name ?? "—",
    secretaryName: request.secretaryName,
    employeeCount: employeeKeys.length,
    totalQty: request.lines.reduce((sum, l) => sum + (l.qtyApproved || l.qtyRequested), 0),
    places,
    lines: request.lines.map((l) => ({
      employeeName: l.employeeName,
      itemName: l.item.name,
      sizeCode: l.size?.code ?? null,
      qty: l.qtyApproved || l.qtyRequested,
    })),
  };
}

function lineTable(summary: RequestSummary): string {
  const rows = summary.lines
    .slice(0, 50)
    .map(
      (l) => `<tr>
        <td style="padding:6px 10px;border-bottom:1px solid #E5E7EB;">${escapeHtml(l.employeeName)}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #E5E7EB;">${escapeHtml(l.itemName)}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #E5E7EB;">${escapeHtml(l.sizeCode ?? "—")}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #E5E7EB;text-align:right;">${l.qty}</td>
      </tr>`,
    )
    .join("");
  const more =
    summary.lines.length > 50
      ? `<p style="margin:8px 0 0;color:#6B7280;font-size:13px;">…và ${summary.lines.length - 50} dòng nữa, xem đầy đủ trên hệ thống.</p>`
      : "";

  return `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 16px;">
    <thead><tr style="background:#F3F4F6;">
      <th style="padding:6px 10px;text-align:left;">Nhân viên</th>
      <th style="padding:6px 10px;text-align:left;">Loại áo</th>
      <th style="padding:6px 10px;text-align:left;">Size</th>
      <th style="padding:6px 10px;text-align:right;">SL</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>${more}`;
}

/**
 * Bảng của mail GỬI HÀNG — gộp luôn phần HC chốt (Thy 06/10/2026: chốt và gửi hàng chỉ MỘT mail,
 * không gửi riêng mail "HC đã chốt"). Thư ký thấy trong cùng một bảng: mình đề xuất bao nhiêu,
 * HC chốt bao nhiêu, đợt này gửi bao nhiêu; size thực cấp khác size đăng ký thì ghi kèm.
 */
/** Size thực cấp để hiện trong mail — cấp thay món khác giới thì kèm tên món ("Thun nam L", 13/10/2026). */
function actualSizeLabel(actual: { code: string; item: { name: string } } | null, itemName: string): string | null {
  if (!actual) return null;
  return actual.item.name !== itemName ? `${actual.item.name} ${actual.code}` : actual.code;
}

interface IssuedRow {
  employeeName: string;
  itemName: string;
  sizeCode: string | null;
  actualSizeCode: string | null;
  requested: number;
  approved: number;
  sent: number;
  code?: string;
}

function issuedTable(rows: IssuedRow[], withCode = false): string {
  const cell = "padding:6px 10px;border-bottom:1px solid #E5E7EB;";
  const body = rows
    .slice(0, 80)
    .map((l) => {
      const size = l.actualSizeCode && l.actualSizeCode !== l.sizeCode
        ? `${escapeHtml(l.actualSizeCode)} <span style="color:#B45309;">(đăng ký ${escapeHtml(l.sizeCode ?? "—")})</span>`
        : escapeHtml(l.actualSizeCode ?? l.sizeCode ?? "—");
      const approved = l.approved < l.requested
        ? `<span style="color:#B45309;font-weight:600;">${l.approved}</span>`
        : `${l.approved}`;
      return `<tr>
        <td style="${cell}">${escapeHtml(l.employeeName)}</td>
        <td style="${cell}">${escapeHtml(l.itemName)}</td>
        <td style="${cell}">${size}</td>
        <td style="${cell}text-align:right;">${l.requested}</td>
        <td style="${cell}text-align:right;">${approved}</td>
        <td style="${cell}text-align:right;"><strong>${l.sent}</strong></td>
        ${withCode ? `<td style="${cell}color:#6B7280;">${escapeHtml(l.code ?? "")}</td>` : ""}
      </tr>`;
    })
    .join("");
  const more = rows.length > 80
    ? `<p style="margin:8px 0 0;color:#6B7280;font-size:13px;">…và ${rows.length - 80} dòng nữa, xem đầy đủ trên hệ thống.</p>`
    : "";
  return `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 16px;">
    <thead><tr style="background:#F3F4F6;">
      <th style="padding:6px 10px;text-align:left;">Nhân viên</th>
      <th style="padding:6px 10px;text-align:left;">Loại áo</th>
      <th style="padding:6px 10px;text-align:left;">Size</th>
      <th style="padding:6px 10px;text-align:right;">Đề xuất</th>
      <th style="padding:6px 10px;text-align:right;">P.HC chốt</th>
      <th style="padding:6px 10px;text-align:right;">Đã gửi</th>
      ${withCode ? `<th style="padding:6px 10px;text-align:left;">Yêu cầu</th>` : ""}
    </tr></thead>
    <tbody>${body}</tbody>
  </table>${more}`;
}

interface ShortageLine {
  employeeName: string;
  itemName: string;
  qtyRequested: number;
  qtyApproved: number;
  qtyIssued: number;
  status: string;
}

/**
 * Còn thiếu so với đề xuất của thư ký — hai loại, xử lý khác nhau:
 *  · HC CHỐT BỚT (qtyApproved < qtyRequested): phần chênh KHÔNG nằm lại trên yêu
 *    cầu này mà trả về định mức ⇒ nhân viên hiện lại ở "Nhân viên cần cấp đồng
 *    phục" ⇒ thư ký tạo yêu cầu mới khi cần.
 *  · CẤP CHƯA ĐỦ số đã chốt (qtyIssued < qtyApproved): HC gửi tiếp ở đợt sau trên
 *    CHÍNH yêu cầu này ⇒ thư ký không phải làm gì.
 * Cùng một quy tắc với giao diện (RequestShortageNotice).
 */
export function shortagesOf(lines: ShortageLine[]) {
  const cut: { employeeName: string; itemName: string; qty: number; approved: number; requested: number }[] = [];
  const later: { employeeName: string; itemName: string; qty: number }[] = [];
  for (const l of lines) {
    if (l.status === "PENDING" || l.status === "CANCELLED") continue;
    if (l.qtyRequested > l.qtyApproved) {
      cut.push({ employeeName: l.employeeName, itemName: l.itemName, qty: l.qtyRequested - l.qtyApproved, approved: l.qtyApproved, requested: l.qtyRequested });
    }
    if (l.status !== "REJECTED" && l.qtyApproved > l.qtyIssued) {
      later.push({ employeeName: l.employeeName, itemName: l.itemName, qty: l.qtyApproved - l.qtyIssued });
    }
  }
  return { cut, later };
}

function shortageHtml(lines: ShortageLine[]): string {
  const { cut, later } = shortagesOf(lines);
  if (cut.length === 0 && later.length === 0) return "";
  const li = (t: string) => `<li style="margin:0 0 4px;">${t}</li>`;
  const cutBlock = cut.length
    ? `<p style="margin:0 0 6px;font-weight:600;">Hành chính chưa cấp đủ số bạn đề xuất:</p>
       <ul style="margin:0 0 8px;padding-left:20px;">${cut
         .map((c) => li(`${escapeHtml(c.employeeName)} — ${escapeHtml(c.itemName)}: còn thiếu <strong>${c.qty}</strong> (P.HC chốt ${c.approved}/${c.requested})`))
         .join("")}</ul>
       <p style="margin:0 0 8px;">Phần thiếu không nằm trên yêu cầu này. Nhân viên sẽ hiện lại ở mục
         <strong>“Nhân viên cần cấp đồng phục”</strong> — tạo yêu cầu mới khi cần cấp.</p>`
    : "";
  const laterBlock = later.length
    ? `<p style="margin:0 0 6px;font-weight:600;">Hành chính sẽ gửi tiếp ở đợt sau (không cần tạo yêu cầu mới):</p>
       <ul style="margin:0 0 8px;padding-left:20px;">${later
         .map((c) => li(`${escapeHtml(c.employeeName)} — ${escapeHtml(c.itemName)}: còn <strong>${c.qty}</strong>`))
         .join("")}</ul>`
    : "";
  return `<div style="margin:0 0 16px;padding:12px 14px;border-radius:8px;background:#FFFBEB;border:1px solid #FDE68A;color:#92400E;font-size:14px;">
    ${cutBlock}${laterBlock}
  </div>`;
}

/** Dòng của các yêu cầu — dạng dùng cho shortageHtml. */
async function loadShortageLines(requestIds: string[]): Promise<ShortageLine[]> {
  const rows = await prisma.uniformRequestLine.findMany({
    where: { uniformRequestId: { in: requestIds } },
    select: {
      employeeName: true, qtyRequested: true, qtyApproved: true, qtyIssued: true, status: true,
      item: { select: { name: true } },
    },
  });
  return rows.map((r) => ({ ...r, itemName: r.item.name }));
}

/** Email thư ký phụ trách theo id yêu cầu — xem secretaryEmailOf. */
async function secretaryEmailById(uniformRequestId: string): Promise<string | null> {
  const request = await prisma.uniformRequest.findUnique({
    where: { id: uniformRequestId },
    select: { secretaryUserId: true, secretaryEmail: true, createdById: true },
  });
  return request ? secretaryEmailOf(request) : null;
}

/**
 * NHÂN VIÊN CÔNG TRƯỜNG soạn nháp giùm (07/10/2026) ⇒ báo THƯ KÝ PHỤ TRÁCH vào kiểm tra và bấm
 * "Gửi cho HC". Chỉ gửi thư ký — HC chưa có gì để làm cho tới khi thư ký gửi.
 */
export async function notifyDraftPrepared(uniformRequestId: string): Promise<NotifyOutcome> {
  const summary = await loadSummary(uniformRequestId);
  if (!summary) return { sent: false, to: null, cc: [], reason: "Không tìm thấy yêu cầu" };
  const to = await secretaryEmailById(uniformRequestId);
  if (!to) return { sent: false, to: null, cc: [], reason: "Yêu cầu không có email thư ký để gửi" };

  const html = emailLayout({
    badge: "NHÁP CHỜ BẠN GỬI",
    badgeStyle: "background:#FEF3C7;color:#92400E;",
    bodyHtml: `
      <p style="margin:0 0 12px;"><strong>${escapeHtml(summary.createdByName)}</strong> đã soạn giùm bạn nháp yêu cầu
        <strong>${escapeHtml(summary.code)}</strong> — ${summary.employeeCount} nhân viên, ${summary.totalQty} món.</p>
      ${summary.note ? `<p style="margin:0 0 12px;">Ghi chú: <em>${escapeHtml(summary.note)}</em></p>` : ""}
      ${lineTable(summary)}
      <div style="margin:0 0 16px;padding:12px 14px;border-radius:8px;background:#F0F9FF;border:1px solid #BAE6FD;color:#0C4A6E;font-size:14px;">
        <p style="margin:0 0 6px;font-weight:600;">Việc của bạn</p>
        <ol style="margin:0;padding-left:20px;">
          <li style="margin:0 0 4px;">Mở nháp, kiểm tra người, loại áo, size, số lượng.</li>
          <li style="margin:0 0 4px;">Đúng thì bấm <strong>“Gửi cho P.HC”</strong>. Sai thì huỷ nháp và tạo lại, hoặc nhắn người soạn sửa.</li>
        </ol>
        <p style="margin:6px 0 0;">Nháp <strong>chưa</strong> tới Hành chính cho tới khi bạn bấm gửi.</p>
      </div>
      <p style="margin:24px 0 0;">
        <a href="${escapeHtml(requestUrl(summary.id))}" style="background:#16315E;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block;">Mở nháp</a>
      </p>
    `,
  });
  await sendGenericNotification({
    to,
    subject: `[Đồng phục] Nháp ${summary.code} do ${summary.createdByName} soạn giùm — chờ bạn gửi Hành chính`,
    html,
    idempotencyKey: `uniform-draft-prepared:${summary.id}`,
    entityType: "UNIFORM_REQUEST",
    entityId: summary.id,
  });
  return { sent: true, to, cc: [] };
}

/** Mốc 1 — thư ký bấm Submit. */
export async function notifyRequestSubmitted(uniformRequestId: string): Promise<NotifyOutcome> {
  const summary = await loadSummary(uniformRequestId);
  if (!summary) return { sent: false, to: null, cc: [], reason: "Không tìm thấy yêu cầu" };

  const employeeKeys = await prisma.uniformRequestLine.findMany({
    where: { uniformRequestId },
    select: { employeeKey: true },
  });

  const [toList, commanders, secretary] = await Promise.all([
    resolveRecipients(splitConfig(process.env.UNIFORM_MAIL_HC)),
    // Chỉ huy trưởng của các đơn vị có người nhận trong yêu cầu.
    resolveCommanderEmails(employeeKeys.map((l) => l.employeeKey)),
    // Thư ký nhận bản sao để biết đã gửi gì (Thy 06/10/2026).
    secretaryEmailById(uniformRequestId),
  ]);

  const to = toList[0] ?? null;
  const cc = [...new Set([...commanders, ...(secretary ? [secretary] : [])])].filter((e) => e !== to);

  if (!to) {
    return {
      sent: false,
      to: null,
      cc,
      reason: "Chưa cấu hình UNIFORM_MAIL_HC (mã nhân viên hoặc email của người Hành chính nhận yêu cầu)",
    };
  }

  const html = emailLayout({
    badge: "YÊU CẦU MỚI",
    badgeStyle: "background:#DBEAFE;color:#1E40AF;",
    bodyHtml: `
      <p style="margin:0 0 16px;">Có một yêu cầu cấp phát đồng phục mới cần Hành chính xử lý.</p>
      <ul style="margin:0 0 16px;padding-left:20px;">
        <li>Mã yêu cầu: <strong>${escapeHtml(summary.code)}</strong></li>
        <li>Thư ký phụ trách: <strong>${escapeHtml(summary.secretaryName ?? summary.createdByName)}</strong>${secretary
          ? ` — <a href="mailto:${escapeHtml(secretary)}" style="color:#16315E;">${escapeHtml(secretary)}</a>`
          : ""}</li>
        ${summary.places.length ? `<li>Đơn vị: ${escapeHtml(summary.places.join(", "))}</li>` : ""}
        <li>Số nhân viên: <strong>${summary.employeeCount}</strong> · Tổng số lượng đề xuất: <strong>${summary.totalQty}</strong></li>
      </ul>
      ${summary.note ? `<p style="margin:0 0 16px;">Ghi chú của thư ký: <em>${escapeHtml(summary.note)}</em></p>` : ""}
      ${lineTable(summary)}
      <p style="margin:24px 0 0;">
        <a href="${escapeHtml(requestUrl(summary.id))}" style="background:#16315E;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block;">Mở yêu cầu</a>
      </p>
    `,
  });

  await sendGenericNotification({
    to,
    cc: cc.length ? cc.join(",") : null,
    subject: `[Đồng phục] Yêu cầu mới ${summary.code} — ${summary.employeeCount} nhân viên`,
    html,
    // Một yêu cầu chỉ báo "đã gửi" đúng một lần, dù thư ký bấm Submit lại.
    idempotencyKey: `uniform-submitted:${summary.id}`,
    entityType: "UNIFORM_REQUEST",
    entityId: summary.id,
  });

  return { sent: true, to, cc };
}

/** Mốc 2 — HC đã cấp hàng, báo về thư ký kèm ngày gửi và mã OM. */
export async function notifyRequestIssued(uniformRequestId: string): Promise<NotifyOutcome> {
  const request = await prisma.uniformRequest.findUnique({
    where: { id: uniformRequestId },
    select: {
      id: true, code: true, secretaryUserId: true, secretaryName: true, secretaryEmail: true,
      createdById: true, deliveryDate: true, omCode: true,
    },
  });
  if (!request) return { sent: false, to: null, cc: [], reason: "Không tìm thấy yêu cầu" };

  const to = await secretaryEmailById(uniformRequestId);

  const lineKeys = await prisma.uniformRequestLine.findMany({
    where: { uniformRequestId },
    select: { employeeKey: true },
  });
  const issuedLines = await prisma.uniformRequestLine.findMany({
    where: { uniformRequestId, status: { not: "CANCELLED" } },
    select: {
      employeeName: true, employeeEmail: true, employeeCode: true, qtyRequested: true, qtyApproved: true, qtyIssued: true,
      item: { select: { name: true } }, size: { select: { code: true } }, actualSize: { select: { code: true, item: { select: { name: true } } } },
    },
  });
  const [commanders, receivers] = await Promise.all([
    resolveCommanderEmails(lineKeys.map((l) => l.employeeKey)),
    recipientEmails(issuedLines.filter((l) => l.qtyIssued > 0)),
  ]);
  const cc = [...new Set([...commanders, ...receivers])].filter((e) => e !== to);
  if (!to) return { sent: false, to: null, cc, reason: "Yêu cầu không có email thư ký để gửi" };

  const issuedRows: IssuedRow[] = issuedLines.map((l) => ({
    employeeName: l.employeeName, itemName: l.item.name, sizeCode: l.size?.code ?? null, actualSizeCode: actualSizeLabel(l.actualSize, l.item.name),
    requested: l.qtyRequested, approved: l.qtyApproved, sent: l.qtyIssued,
  }));
  const html = emailLayout({
    badge: "ĐÃ GỬI HÀNG",
    badgeStyle: "background:#DCFCE7;color:#166534;",
    bodyHtml: `
      <p style="margin:0 0 16px;">Hành chính đã cấp hàng cho yêu cầu
        <strong>${escapeHtml(request.code)}</strong>.</p>
      <ul style="margin:0 0 16px;padding-left:20px;">
        ${request.deliveryDate
          ? `<li>Ngày gửi hàng: <strong>${request.deliveryDate.toLocaleDateString("vi-VN")}</strong></li>`
          : ""}
        ${request.omCode ? `<li>Mã OM: <strong>${escapeHtml(request.omCode)}</strong></li>` : ""}
      </ul>
      ${issuedTable(issuedRows)}
      ${shortageHtml(await loadShortageLines([uniformRequestId]))}
      <p style="margin:0 0 16px;">Khi nhận được hàng, bấm <strong>“Xác nhận đã nhận hàng”</strong> để đóng yêu cầu.</p>
      <p style="margin:24px 0 0;">
        <a href="${escapeHtml(requestUrl(request.id))}" style="background:#16315E;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block;">Xem yêu cầu</a>
      </p>
    `,
  });

  // Lần cấp mới nhất — mỗi đợt cấp là một UniformIssue mới nên khoá theo nó.
  const latestIssue = await prisma.uniformIssue.findFirst({
    where: { requestLine: { uniformRequestId } },
    orderBy: { issuedAt: "desc" },
    select: { id: true },
  });

  await sendGenericNotification({
    to,
    cc: cc.length ? cc.join(",") : null,
    subject: `[Đồng phục] Yêu cầu ${request.code} — Hành chính đã gửi hàng`,
    html,
    // Khoá theo LẦN CẤP mới nhất: mỗi đợt báo đúng một lần. Trước 12/10/2026 khoá theo ngày gửi ⇒
    // cấp đợt 2 cùng ngày gửi thì mail bị coi là trùng, bỏ qua mà màn hình vẫn báo "đã gửi".
    idempotencyKey: `uniform-issued:${request.id}:${latestIssue?.id ?? request.deliveryDate?.toISOString().slice(0, 10) ?? "none"}`,
    entityType: "UNIFORM_REQUEST",
    entityId: request.id,
  });

  return { sent: true, to, cc };
}

/**
 * Mốc 3 — ĐÃ NHẬN HÀNG (HC 12/10/2026). Trước đây thư ký xác nhận xong không ai được báo.
 *   · Thư ký tự xác nhận ⇒ gửi Hành chính (UNIFORM_MAIL_HC).
 *   · Hệ thống TỰ XÁC NHẬN vì quá hạn ⇒ gửi thư ký, CC Hành chính, chỉ huy trưởng.
 */
export async function notifyReceiptConfirmed(
  uniformRequestId: string,
  opts: { receiptId: string; auto?: boolean; dueDate?: Date | null },
): Promise<NotifyOutcome> {
  const request = await prisma.uniformRequest.findUnique({
    where: { id: uniformRequestId },
    select: { id: true, code: true, secretaryName: true, secretaryUserId: true, secretaryEmail: true, createdById: true },
  });
  if (!request) return { sent: false, to: null, cc: [], reason: "Không tìm thấy yêu cầu" };

  const lines = await prisma.uniformRequestLine.findMany({
    where: { uniformRequestId, status: "RECEIVED" },
    select: {
      employeeKey: true, employeeName: true, qtyRequested: true, qtyApproved: true, qtyIssued: true,
      item: { select: { name: true } }, size: { select: { code: true } }, actualSize: { select: { code: true, item: { select: { name: true } } } },
    },
  });
  const [hcList, commanders, secretary] = await Promise.all([
    resolveRecipients(splitConfig(process.env.UNIFORM_MAIL_HC)),
    opts.auto ? resolveCommanderEmails(lines.map((l) => l.employeeKey)) : Promise.resolve([] as string[]),
    secretaryEmailOf(request),
  ]);
  const to = opts.auto ? secretary ?? hcList[0] ?? null : hcList[0] ?? null;
  const cc = [...new Set([
    ...(opts.auto ? hcList : hcList.slice(1)),
    ...commanders,
  ])].filter((e) => e && e !== to);
  if (!to) return { sent: false, to: null, cc, reason: "Chưa cấu hình UNIFORM_MAIL_HC" };

  const rows: IssuedRow[] = lines.map((l) => ({
    employeeName: l.employeeName, itemName: l.item.name, sizeCode: l.size?.code ?? null, actualSizeCode: actualSizeLabel(l.actualSize, l.item.name),
    requested: l.qtyRequested, approved: l.qtyApproved, sent: l.qtyIssued,
  }));
  const who = escapeHtml(request.secretaryName ?? "Thư ký");
  const html = emailLayout({
    badge: opts.auto ? "TỰ ĐỘNG XÁC NHẬN" : "ĐÃ NHẬN HÀNG",
    badgeStyle: opts.auto ? "background:#FEF3C7;color:#92400E;" : "background:#DCFCE7;color:#166534;",
    bodyHtml: `
      <p style="margin:0 0 16px;">${opts.auto
        ? `Yêu cầu <strong>${escapeHtml(request.code)}</strong> đã quá hạn xác nhận nhận hàng${opts.dueDate ? ` (hạn ${opts.dueDate.toLocaleDateString("vi-VN", { timeZone: "UTC" })})` : ""} và đã được nhắc 2 lần. Hệ thống <strong>tự xác nhận đã nhận</strong> thay ${who} và đóng yêu cầu.`
        : `${who} đã xác nhận nhận hàng cho yêu cầu <strong>${escapeHtml(request.code)}</strong>.`}</p>
      ${issuedTable(rows)}
      ${opts.auto ? '<p style="margin:0 0 16px;">Nếu thực tế chưa nhận đủ hàng, thư ký liên hệ Hành chính để xử lý.</p>' : ""}
      <p style="margin:24px 0 0;">
        <a href="${escapeHtml(requestUrl(request.id))}" style="background:#16315E;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block;">Xem yêu cầu</a>
      </p>
    `,
  });
  await sendGenericNotification({
    to,
    cc: cc.length ? cc.join(",") : null,
    subject: opts.auto
      ? `[Đồng phục] Yêu cầu ${request.code} — quá hạn, hệ thống tự xác nhận đã nhận`
      : `[Đồng phục] Yêu cầu ${request.code} — thư ký đã nhận hàng`,
    html,
    idempotencyKey: `uniform-received:${opts.receiptId}`,
    entityType: "UNIFORM_REQUEST",
    entityId: request.id,
  });
  return { sent: true, to, cc };
}

/**
 * Mail QUÁ HẠN xác nhận nhận hàng lần 1 / lần 2 (HC 12/10/2026) — CHỈ gửi thư ký (cả hai lần, không CC HC).
 * Báo trước ngày hệ thống sẽ tự xác nhận.
 */
export async function notifyReceiptOverdue(
  uniformRequestId: string,
  opts: { stage: 1 | 2; dueDate: Date; autoOn: Date; shipKey: string },
): Promise<NotifyOutcome> {
  const request = await prisma.uniformRequest.findUnique({
    where: { id: uniformRequestId },
    select: { id: true, code: true, secretaryName: true, secretaryUserId: true, secretaryEmail: true, createdById: true },
  });
  if (!request) return { sent: false, to: null, cc: [], reason: "Không tìm thấy yêu cầu" };
  const to = await secretaryEmailOf(request);
  if (!to) return { sent: false, to: null, cc: [], reason: "Yêu cầu không có email thư ký" };

  const lines = await prisma.uniformRequestLine.findMany({
    where: { uniformRequestId, status: "FULLY_ISSUED" },
    select: {
      employeeName: true, qtyRequested: true, qtyApproved: true, qtyIssued: true,
      item: { select: { name: true } }, size: { select: { code: true } }, actualSize: { select: { code: true, item: { select: { name: true } } } },
    },
  });
  const rows: IssuedRow[] = lines.map((l) => ({
    employeeName: l.employeeName, itemName: l.item.name, sizeCode: l.size?.code ?? null, actualSizeCode: actualSizeLabel(l.actualSize, l.item.name),
    requested: l.qtyRequested, approved: l.qtyApproved, sent: l.qtyIssued,
  }));
  const d = (x: Date) => x.toLocaleDateString("vi-VN", { timeZone: "UTC" });
  const html = emailLayout({
    badge: `QUÁ HẠN LẦN ${opts.stage}`,
    badgeStyle: opts.stage === 2 ? "background:#FEE2E2;color:#991B1B;" : "background:#FEF3C7;color:#92400E;",
    bodyHtml: `
      <p style="margin:0 0 8px;">Chào ${escapeHtml(request.secretaryName ?? "bạn")},</p>
      <p style="margin:0 0 16px;">Yêu cầu <strong>${escapeHtml(request.code)}</strong> đã được Hành chính gửi hàng, hạn xác nhận
        nhận hàng là <strong>${d(opts.dueDate)}</strong> nhưng hệ thống chưa ghi nhận bạn đã nhận.</p>
      ${issuedTable(rows)}
      <p style="margin:0 0 16px;">Nếu đã nhận, bấm <strong>“Xác nhận đã nhận hàng”</strong>. Nếu chưa nhận được, báo ngay Hành chính.
        Đến ngày <strong>${d(opts.autoOn)}</strong> hệ thống sẽ <strong>tự xác nhận đã nhận</strong> và đóng yêu cầu.</p>
      <p style="margin:24px 0 0;">
        <a href="${escapeHtml(requestUrl(request.id))}" style="background:#16315E;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block;">Xác nhận đã nhận hàng</a>
      </p>
    `,
  });
  await sendGenericNotification({
    to,
    subject: `[Đồng phục] Quá hạn lần ${opts.stage} — yêu cầu ${request.code} chưa xác nhận nhận hàng`,
    html,
    idempotencyKey: `uniform-overdue:${request.id}:${opts.shipKey}:${opts.stage}`,
    entityType: "UNIFORM_REQUEST",
    entityId: request.id,
  });
  return { sent: true, to, cc: [] };
}

/** Email thư ký của một yêu cầu: ghi trên yêu cầu → tài khoản thư ký → người tạo. */
async function secretaryEmailOf(request: { secretaryEmail: string | null; secretaryUserId: string | null; createdById: string }) {
  const direct = request.secretaryEmail?.trim();
  if (direct) return direct;
  const user = await prisma.user.findUnique({
    where: { id: request.secretaryUserId ?? request.createdById },
    select: { email: true },
  });
  return user?.email ?? null;
}

export interface BatchNotifyOutcome {
  /** Số mail đã gửi — MỘT mail cho mỗi thư ký trong đợt. */
  sent: number;
  outcomes: NotifyOutcome[];
}

/**
 * Mốc 2 — CẤP THEO ĐỢT: một phiếu OM phát cho nhiều nhân viên ⇒ mỗi thư ký nhận
 * MỘT mail liệt kê mọi người của mình trong phiếu (không phải mỗi yêu cầu một mail).
 * CC chỉ huy trưởng các công trường có người trong phiếu + người nhận áo của thư ký đó.
 */
export async function notifyBatchIssued(requestIds: string[], omCode: string): Promise<BatchNotifyOutcome> {
  const requests = await prisma.uniformRequest.findMany({
    where: { id: { in: requestIds } },
    select: {
      id: true, code: true, secretaryUserId: true, secretaryName: true, secretaryEmail: true,
      createdById: true, deliveryDate: true,
      lines: {
        select: {
          employeeKey: true, employeeName: true, employeeEmail: true, employeeCode: true, qtyRequested: true, qtyApproved: true,
          item: { select: { name: true } },
          size: { select: { code: true } },
          actualSize: { select: { code: true, item: { select: { name: true } } } },
          issues: { where: { omCode }, select: { quantity: true } },
        },
      },
    },
  });

  const bySecretary = new Map<string, typeof requests>();
  const outcomes: NotifyOutcome[] = [];
  for (const r of requests) {
    const to = await secretaryEmailOf(r);
    if (!to) {
      outcomes.push({ sent: false, to: null, cc: [], reason: `Yêu cầu ${r.code} không có email thư ký để gửi` });
      continue;
    }
    bySecretary.set(to, [...(bySecretary.get(to) ?? []), r]);
  }

  const deliveryDate = requests.find((r) => r.deliveryDate)?.deliveryDate ?? null;
  let sent = 0;

  for (const [to, group] of bySecretary) {
    const lines = group.flatMap((r) =>
      r.lines
        .map((l) => ({ ...l, qty: l.issues.reduce((sum, i) => sum + i.quantity, 0) }))
        .filter((l) => l.qty > 0)
        .map((l) => ({
          code: r.code,
          employeeKey: l.employeeKey,
          employeeName: l.employeeName,
          employeeEmail: l.employeeEmail,
          employeeCode: l.employeeCode,
          itemName: l.item.name,
          sizeCode: l.size?.code ?? null,
          actualSizeCode: actualSizeLabel(l.actualSize, l.item.name),
          requested: l.qtyRequested,
          approved: l.qtyApproved,
          sent: l.qty,
        })),
    );
    const [commanders, receivers] = await Promise.all([
      resolveCommanderEmails(lines.map((l) => l.employeeKey)),
      recipientEmails(lines),
    ]);
    const cc = [...new Set([...commanders, ...receivers])].filter((e) => e !== to);
    const employeeCount = new Set(lines.map((l) => l.employeeKey)).size;

    const links = group
      .map((r) => `<a href="${escapeHtml(requestUrl(r.id))}" style="color:#16315E;">${escapeHtml(r.code)}</a>`)
      .join(" · ");

    const html = emailLayout({
      badge: "ĐÃ GỬI HÀNG",
      badgeStyle: "background:#DCFCE7;color:#166534;",
      bodyHtml: `
      <p style="margin:0 0 16px;">Hành chính đã gửi hàng phiếu <strong>${escapeHtml(omCode)}</strong>
        cho ${employeeCount} nhân viên (${group.length} yêu cầu).</p>
      <ul style="margin:0 0 16px;padding-left:20px;">
        <li>Mã OM: <strong>${escapeHtml(omCode)}</strong></li>
        ${deliveryDate ? `<li>Ngày gửi hàng: <strong>${deliveryDate.toLocaleDateString("vi-VN")}</strong></li>` : ""}
      </ul>
      ${issuedTable(lines, true)}
      ${shortageHtml(await loadShortageLines(group.map((r) => r.id)))}
      <p style="margin:0 0 16px;">Khi nhận được hàng, mở từng yêu cầu và bấm <strong>“Xác nhận đã nhận”</strong>: ${links}</p>
    `,
    });

    await sendGenericNotification({
      to,
      cc: cc.length ? cc.join(",") : null,
      subject: `[Đồng phục] Phiếu ${omCode} — Hành chính đã gửi hàng (${employeeCount} nhân viên)`,
      html,
      // Mỗi phiếu OM báo mỗi thư ký đúng một lần.
      idempotencyKey: `uniform-batch-issued:${omCode}:${to}`,
      entityType: "UNIFORM_REQUEST",
      entityId: group[0].id,
    });
    sent += 1;
    outcomes.push({ sent: true, to, cc });
  }

  return { sent, outcomes };
}

// ─── Đổi size (chốt 30/09/2026) ──────────────────────────────────────────────

/** Thư ký báo đổi size ⇒ báo HC: ai, món gì, size cũ → size mới, lý do. */
export async function notifySizeExchangeRequested(uniformRequestId: string): Promise<NotifyOutcome> {
  const request = await prisma.uniformRequest.findUnique({
    where: { id: uniformRequestId },
    select: { id: true, code: true, secretaryName: true },
  });
  if (!request) return { sent: false, to: null, cc: [], reason: "Không tìm thấy yêu cầu" };
  const toList = await resolveRecipients(splitConfig(process.env.UNIFORM_MAIL_HC));
  const to = toList[0] ?? null;
  if (!to) return { sent: false, to: null, cc: [], reason: "Chưa cấu hình UNIFORM_MAIL_HC" };

  const rows = await exchangeRows(uniformRequestId, "REQUESTED");
  if (rows.length === 0) return { sent: false, to, cc: [], reason: "Không có dòng chờ đổi size" };
  // Email thư ký cạnh tên — HC liên hệ ngay khi cần (Thy 06/10/2026, như mail "Yêu cầu mới").
  const secretary = await secretaryEmailById(uniformRequestId);
  const html = emailLayout({
    badge: "YÊU CẦU ĐỔI SIZE",
    badgeStyle: "background:#FEF3C7;color:#92400E;",
    bodyHtml: `
      <p style="margin:0 0 12px;"><strong>${escapeHtml(request.secretaryName ?? "Thư ký")}</strong>${secretary
        ? ` (<a href="mailto:${escapeHtml(secretary)}" style="color:#16315E;">${escapeHtml(secretary)}</a>)`
        : ""} báo <strong>${rows.length} dòng</strong>
        của yêu cầu <strong>${escapeHtml(request.code)}</strong> mặc thử không vừa, cần đổi size:</p>
      ${exchangeTable(rows)}
      <p style="margin:12px 0 16px;">Nhận lại áo cũ rồi bấm <strong>“Nhận lại áo cũ &amp; gửi size mới”</strong> trên yêu cầu — kho tự cộng size cũ, trừ size mới.</p>
      <p style="margin:24px 0 0;">
        <a href="${escapeHtml(requestUrl(request.id))}" style="background:#16315E;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block;">Xem yêu cầu</a>
      </p>`,
  });
  const cc = toList.slice(1);
  await sendGenericNotification({
    to,
    cc: cc.length ? cc.join(",") : null,
    subject: `[Đồng phục] ${request.code} — ${rows.length} dòng cần đổi size`,
    html,
    idempotencyKey: `uniform-exchange-req:${rows.map((r) => r.id).sort().join(",")}`,
    entityType: "UNIFORM_REQUEST",
    entityId: request.id,
  });
  return { sent: true, to, cc };
}

/** HC đã gửi size mới / không đổi được ⇒ báo thư ký để thử lại và xác nhận. */
export async function notifySizeExchangeResolved(uniformRequestId: string, exchangeId: string): Promise<NotifyOutcome> {
  const request = await prisma.uniformRequest.findUnique({
    where: { id: uniformRequestId },
    select: { id: true, code: true, secretaryUserId: true, secretaryEmail: true, createdById: true },
  });
  if (!request) return { sent: false, to: null, cc: [], reason: "Không tìm thấy yêu cầu" };
  const to = await secretaryEmailOf(request);
  if (!to) return { sent: false, to: null, cc: [], reason: "Yêu cầu không có email thư ký để gửi" };
  const row = (await exchangeRows(uniformRequestId)).find((r) => r.id === exchangeId);
  if (!row) return { sent: false, to, cc: [], reason: "Không tìm thấy dòng đổi size" };

  // Thiết kế lại 07/10/2026 (Thy): mail cũ thiếu ngày gửi, không nói thư ký phải làm gì.
  const done = row.status === "DONE";
  const cell = "padding:6px 10px;border-bottom:1px solid #E5E7EB;";
  const table = `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 16px;">
    <thead><tr style="background:#F3F4F6;">
      <th style="padding:6px 10px;text-align:left;">Nhân viên</th>
      <th style="padding:6px 10px;text-align:left;">Loại áo</th>
      <th style="padding:6px 10px;text-align:right;">SL</th>
      <th style="padding:6px 10px;text-align:left;">Size</th>
      <th style="padding:6px 10px;text-align:left;">Lý do thư ký báo</th>
    </tr></thead>
    <tbody><tr>
      <td style="${cell}">${escapeHtml(row.employeeName)}</td>
      <td style="${cell}">${escapeHtml(row.itemName)}</td>
      <td style="${cell}text-align:right;">${row.quantity}</td>
      <td style="${cell}white-space:nowrap;">${done
        ? `<span style="color:#6B7280;text-decoration:line-through;">${escapeHtml(row.from)}</span> → <strong>${escapeHtml(row.to)}</strong>`
        : `giữ <strong>${escapeHtml(row.from)}</strong> <span style="color:#6B7280;">(xin ${escapeHtml(row.to)})</span>`}</td>
      <td style="${cell}color:#6B7280;">${escapeHtml(row.reason)}</td>
    </tr></tbody>
  </table>`;
  const steps = (items: string[]) =>
    `<div style="margin:0 0 16px;padding:12px 14px;border-radius:8px;background:#F0F9FF;border:1px solid #BAE6FD;color:#0C4A6E;font-size:14px;">
      <p style="margin:0 0 6px;font-weight:600;">Việc của bạn</p>
      <ol style="margin:0;padding-left:20px;">${items.map((t) => `<li style="margin:0 0 4px;">${t}</li>`).join("")}</ol>
    </div>`;
  const html = emailLayout({
    badge: done ? "ĐÃ GỬI SIZE MỚI" : "KHÔNG ĐỔI ĐƯỢC SIZE",
    badgeStyle: done ? "background:#DCFCE7;color:#166534;" : "background:#FEE2E2;color:#991B1B;",
    bodyHtml: (done
      ? `
      <p style="margin:0 0 12px;">Hành chính đã <strong>nhận lại áo cũ</strong> và <strong>gửi áo size mới</strong> cho yêu cầu
        <strong>${escapeHtml(request.code)}</strong>.</p>
      <ul style="margin:0 0 16px;padding-left:20px;">
        <li>Ngày gửi áo mới: <strong>${row.deliveryDate ? row.deliveryDate.toLocaleDateString("vi-VN", { timeZone: "UTC" }) : "—"}</strong></li>
        ${row.omCode ? `<li>Mã OM: <strong>${escapeHtml(row.omCode)}</strong></li>` : ""}
      </ul>
      ${table}
      ${steps([
        "Khi áo tới, cho nhân viên <strong>mặc thử lại</strong>.",
        "Vừa thì mở yêu cầu và bấm <strong>“Xác nhận đã nhận”</strong>.",
        "Vẫn không vừa thì bấm <strong>“Yêu cầu đổi size”</strong> trên yêu cầu và ghi lý do.",
      ])}`
      : `
      <p style="margin:0 0 12px;">Hành chính <strong>không đổi được size</strong> cho yêu cầu <strong>${escapeHtml(request.code)}</strong>.</p>
      <div style="margin:0 0 16px;padding:10px 14px;border-radius:8px;background:#FEF2F2;border:1px solid #FECACA;color:#991B1B;font-size:14px;">
        Lý do: <strong>${escapeHtml(row.rejectReason ?? "—")}</strong>
      </div>
      ${table}
      <p style="margin:0 0 16px;">Nhân viên <strong>giữ áo size ${escapeHtml(row.from)}</strong> đang mặc. Dòng này đã ghi là đã nhận —
        bạn <strong>không cần xác nhận lại</strong>. Cần cấp áo khác thì liên hệ Hành chính.</p>`) + `
      <p style="margin:8px 0 0;">
        <a href="${escapeHtml(requestUrl(request.id))}" style="background:#16315E;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block;">Xem yêu cầu</a>
      </p>`,
  });
  // Tiêu đề kèm nội dung chính để thư ký đọc là biết, không cần mở.
  await sendGenericNotification({
    to,
    subject: done
      ? `[Đồng phục] ${request.code} — đã gửi áo size ${row.to} cho ${row.employeeName}${row.deliveryDate ? ` (ngày ${row.deliveryDate.toLocaleDateString("vi-VN", { timeZone: "UTC" })})` : ""}`
      : `[Đồng phục] ${request.code} — không đổi được size cho ${row.employeeName}`,
    html,
    idempotencyKey: `uniform-exchange-done:${exchangeId}`,
    entityType: "UNIFORM_REQUEST",
    entityId: request.id,
  });
  return { sent: true, to, cc: [] };
}

async function exchangeRows(uniformRequestId: string, status?: string) {
  const rows = await prisma.uniformSizeExchange.findMany({
    where: { requestLine: { uniformRequestId }, ...(status ? { status } : {}) },
    include: { requestLine: { select: { employeeName: true, item: { select: { name: true } } } } },
    orderBy: { requestedAt: "asc" },
  });
  const ids = [...new Set(rows.flatMap((r) => [r.fromSizeId, r.toSizeId]).filter((x): x is string => !!x))];
  const sizes = ids.length ? await prisma.uniformSize.findMany({ where: { id: { in: ids } }, select: { id: true, code: true } }) : [];
  const code = new Map(sizes.map((z) => [z.id, z.code]));
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    employeeName: r.requestLine.employeeName,
    itemName: r.requestLine.item.name,
    quantity: r.quantity,
    from: r.fromSizeId ? code.get(r.fromSizeId) ?? "—" : "—",
    to: code.get(r.toSizeId) ?? "—",
    reason: r.reason,
    rejectReason: r.rejectReason,
    omCode: r.omCode,
    deliveryDate: r.deliveryDate,
  }));
}

function exchangeTable(rows: Awaited<ReturnType<typeof exchangeRows>>): string {
  const td = 'style="padding:6px 10px;border-bottom:1px solid #E5E7EB;"';
  return `<table style="width:100%;border-collapse:collapse;font-size:14px;">
    <thead><tr style="background:#F3F4F6;">
      <th style="padding:6px 10px;text-align:left;">Nhân viên</th><th style="padding:6px 10px;text-align:left;">Loại áo</th>
      <th style="padding:6px 10px;text-align:left;">SL</th><th style="padding:6px 10px;text-align:left;">Size</th>
      <th style="padding:6px 10px;text-align:left;">Lý do</th></tr></thead>
    <tbody>${rows
      .map((r) => `<tr><td ${td}>${escapeHtml(r.employeeName)}</td><td ${td}>${escapeHtml(r.itemName)}</td>
        <td ${td}>${r.quantity}</td><td ${td}>${escapeHtml(r.from)} → <strong>${escapeHtml(r.to)}</strong></td>
        <td ${td}>${escapeHtml(r.reason)}</td></tr>`)
      .join("")}</tbody></table>`;
}

// ─── Trả kho / chuyển người (02/11/2026) ─────────────────────────────────────

async function handbackRows(handbackIds: string[]) {
  const rows = await prisma.uniformHandback.findMany({
    where: { id: { in: handbackIds } },
    include: {
      requestLine: {
        select: {
          uniformRequestId: true,
          employeeKey: true,
          employeeName: true,
          employeeCode: true,
          itemId: true,
          item: { select: { name: true } },
          size: { select: { code: true } },
          actualSize: { select: { code: true, itemId: true, item: { select: { name: true } } } },
        },
      },
    },
    orderBy: { requestedAt: "asc" },
  });
  return rows.map((r) => {
    const l = r.requestLine;
    return {
      id: r.id,
      requestId: l.uniformRequestId,
      kind: r.kind,
      status: r.status,
      employeeName: l.employeeName,
      employeeCode: l.employeeCode,
      itemName: l.actualSize && l.actualSize.itemId !== l.itemId ? l.actualSize.item.name : l.item.name,
      size: l.actualSize?.code ?? l.size?.code ?? "—",
      quantity: r.quantity,
      reason: r.reason,
      employeeKey: l.employeeKey,
      returnOmCode: r.returnOmCode,
      returnShipDate: r.returnShipDate,
      toEmployeeName: r.toEmployeeName,
      toEmployeeCode: r.toEmployeeCode,
      rejectReason: r.rejectReason,
    };
  });
}

function handbackTable(rows: Awaited<ReturnType<typeof handbackRows>>): string {
  const cell = "padding:6px 10px;border-bottom:1px solid #E5E7EB;";
  const total = rows.reduce((s, r) => s + r.quantity, 0);
  return `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 16px;">
    <thead><tr style="background:#F3F4F6;">
      <th style="padding:6px 10px;text-align:left;">Loại áo / vật phẩm</th>
      <th style="padding:6px 10px;text-align:left;">Size</th>
      <th style="padding:6px 10px;text-align:right;">Số lượng</th>
    </tr></thead>
    <tbody>${rows.map((r) => `<tr>
      <td style="${cell}">${escapeHtml(r.itemName)}</td>
      <td style="${cell}">${escapeHtml(r.size)}</td>
      <td style="${cell}text-align:right;">${r.quantity}</td>
    </tr>`).join("")}
    <tr style="font-weight:600;background:#F9FAFB;"><td style="${cell}" colspan="2">Tổng cộng</td><td style="${cell}text-align:right;">${total}</td></tr>
    </tbody>
  </table>`;
}

const who = (name: string | null, code: string | null) =>
  `<strong>${escapeHtml(name ?? "—")}</strong>${code ? ` <span style="color:#6B7280;">(${escapeHtml(code)})</span>` : ""}`;

/**
 * Bảng ĐẦY ĐỦ các món của người trả (Thy 18/11/2026: mail chỉ ghi "trả 2" mà người đó có 3 ⇒ P.HC không biết
 * cái còn lại ở đâu). Mỗi món: đã nhận · trả kho lần này · giữ lại (chưa có người nhận) · còn ở nhân viên.
 */
async function handbackFullTable(requestId: string, employeeKey: string, thisBatch: Set<string>): Promise<{ html: string; held: number; remain: number }> {
  const lines = await prisma.uniformRequestLine.findMany({
    where: { uniformRequestId: requestId, employeeKey },
    select: {
      itemId: true,
      qtyIssued: true,
      item: { select: { name: true } },
      size: { select: { code: true } },
      actualSize: { select: { code: true, itemId: true, item: { select: { name: true } } } },
      handbacks: { select: { id: true, status: true, quantity: true } },
    },
  });
  const rows = lines
    .map((l) => {
      const hb = l.handbacks;
      const returning = hb.filter((h) => thisBatch.has(h.id)).reduce((n, h) => n + h.quantity, 0);
      const pendingOther = hb.filter((h) => h.status === "REQUESTED" && !thisBatch.has(h.id)).reduce((n, h) => n + h.quantity, 0);
      const held = hb.filter((h) => h.status === "HELD").reduce((n, h) => n + h.quantity, 0);
      return {
        item: l.actualSize && l.actualSize.itemId !== l.itemId ? l.actualSize.item.name : l.item.name,
        size: l.actualSize?.code ?? l.size?.code ?? "—",
        received: l.qtyIssued,
        returning: returning + pendingOther,
        held,
        remain: Math.max(l.qtyIssued - returning - pendingOther - held, 0),
      };
    })
    .filter((r) => r.received > 0);
  const cell = "padding:6px 10px;border-bottom:1px solid #E5E7EB;";
  const num = `${cell}text-align:right;`;
  const sum = (k: "received" | "returning" | "held" | "remain") => rows.reduce((n, r) => n + r[k], 0);
  const v = (n: number, strong = false) => (n > 0 ? (strong ? `<strong>${n}</strong>` : String(n)) : "—");
  const html = `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 16px;">
    <thead><tr style="background:#F3F4F6;">
      <th style="padding:6px 10px;text-align:left;">Loại áo / vật phẩm</th>
      <th style="padding:6px 10px;text-align:left;">Size</th>
      <th style="padding:6px 10px;text-align:right;">Đã nhận</th>
      <th style="padding:6px 10px;text-align:right;">Trả kho</th>
      <th style="padding:6px 10px;text-align:right;">Giữ lại</th>
      <th style="padding:6px 10px;text-align:right;">Còn ở NV</th>
    </tr></thead>
    <tbody>${rows.map((r) => `<tr>
      <td style="${cell}">${escapeHtml(r.item)}</td>
      <td style="${cell}">${escapeHtml(r.size)}</td>
      <td style="${num}">${r.received}</td>
      <td style="${num}">${v(r.returning, true)}</td>
      <td style="${num}">${v(r.held)}</td>
      <td style="${num}">${v(r.remain)}</td>
    </tr>`).join("")}
    <tr style="font-weight:600;background:#F9FAFB;"><td style="${cell}" colspan="2">Tổng cộng</td>
      <td style="${num}">${sum("received")}</td><td style="${num}">${sum("returning")}</td>
      <td style="${num}">${sum("held") || "—"}</td><td style="${num}">${sum("remain") || "—"}</td></tr>
    </tbody>
  </table>`;
  return { html, held: sum("held"), remain: sum("remain") };
}

/** Thư ký báo trả kho / chuyển người ⇒ báo HC mở yêu cầu xử lý. */
export async function notifyHandbackRequested(handbackIds: string[]): Promise<NotifyOutcome> {
  const rows = await handbackRows(handbackIds);
  if (rows.length === 0) return { sent: false, to: null, cc: [], reason: "Không có món chờ trả / chuyển" };
  const request = await prisma.uniformRequest.findUnique({
    where: { id: rows[0].requestId },
    select: { id: true, code: true, secretaryName: true },
  });
  if (!request) return { sent: false, to: null, cc: [], reason: "Không tìm thấy yêu cầu" };
  const toList = await resolveRecipients(splitConfig(process.env.UNIFORM_MAIL_HC));
  const to = toList[0] ?? null;
  if (!to) return { sent: false, to: null, cc: [], reason: "Chưa cấu hình UNIFORM_MAIL_HC" };

  const head = rows[0];
  const transfer = head.kind === "TRANSFER";
  const secretary = await secretaryEmailById(request.id);
  const total = rows.reduce((s, r) => s + r.quantity, 0);
  const full = transfer ? null : await handbackFullTable(request.id, head.employeeKey, new Set(handbackIds));
  const shipDay = head.returnShipDate ? head.returnShipDate.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : null;
  const html = emailLayout({
    badge: transfer ? "XIN DUYỆT CHUYỂN ĐỒ" : "BÁO TRẢ KHO",
    badgeStyle: "background:#CFFAFE;color:#155E75;",
    bodyHtml: `
      <p style="margin:0 0 12px;"><strong>${escapeHtml(request.secretaryName ?? "Thư ký")}</strong>${secretary
        ? ` (<a href="mailto:${escapeHtml(secretary)}" style="color:#16315E;">${escapeHtml(secretary)}</a>)`
        : ""} báo nhân viên ${who(head.employeeName, head.employeeCode)} của yêu cầu <strong>${escapeHtml(request.code)}</strong>
        nghỉ việc / không nhận — ${transfer
          ? `xin <strong>chuyển ${total} món</strong> cho ${who(head.toEmployeeName, head.toEmployeeCode)}:`
          : `<strong>trả ${total} món về kho</strong>:`}</p>
      ${full ? full.html : handbackTable(rows)}
      ${!transfer && (head.returnOmCode || shipDay)
        ? `<p style="margin:0 0 8px;">Gửi hàng về P.HC${shipDay ? ` ngày <strong>${escapeHtml(shipDay)}</strong>` : ""}${head.returnOmCode ? `, mã OM <strong>${escapeHtml(head.returnOmCode)}</strong>` : ""}.</p>`
        : ""}
      ${full && full.held > 0 ? `<p style="margin:0 0 8px;"><strong>Giữ lại</strong>: thư ký đang giữ, chưa có người nhận — hiện ở tab <em>Đồ đang giữ</em>.</p>` : ""}
      ${full && full.remain > 0 ? `<p style="margin:0 0 8px;"><strong>Còn ở NV</strong>: thư ký chưa trả / chưa chuyển — vẫn tính là nhân viên đã nhận.</p>` : ""}
      <p style="margin:0 0 8px;">Lý do: <strong>${escapeHtml(head.reason)}</strong>.</p>
      <p style="margin:0 0 16px;">${transfer
        ? "Mở yêu cầu, xem rồi bấm <strong>“Duyệt chuyển”</strong> — người nhận được tính đã nhận, không bị cấp trùng. Không đồng ý thì bấm “Từ chối” và ghi lý do."
        : "Nhận được hàng, kiểm chưa giặt, còn tag thì bấm <strong>“Đã nhận lại — nhập kho”</strong> trên yêu cầu. Đồ đã dùng thì bấm “Từ chối” và ghi lý do."}</p>
      <p style="margin:24px 0 0;">
        <a href="${escapeHtml(requestUrl(request.id))}#tra-kho" style="background:#16315E;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block;">Xem &amp; xử lý</a>
      </p>`,
  });
  const cc = toList.slice(1);
  await sendGenericNotification({
    to,
    cc: cc.length ? cc.join(",") : null,
    subject: transfer
      ? `[Đồng phục] ${request.code} — xin chuyển ${total} món của ${head.employeeName} cho ${head.toEmployeeName ?? "người khác"}`
      : `[Đồng phục] ${request.code} — ${head.employeeName} nghỉ việc, trả ${total} món về kho`,
    html,
    idempotencyKey: `uniform-handback-req:${[...handbackIds].sort().join(",")}`,
    entityType: "UNIFORM_REQUEST",
    entityId: request.id,
  });
  return { sent: true, to, cc };
}

/** HC đã nhập kho / duyệt chuyển / từ chối ⇒ báo thư ký phụ trách. */
export async function notifyHandbackResolved(handbackIds: string[]): Promise<NotifyOutcome> {
  const rows = await handbackRows(handbackIds);
  if (rows.length === 0) return { sent: false, to: null, cc: [], reason: "Không có món đã xử lý" };
  const request = await prisma.uniformRequest.findUnique({
    where: { id: rows[0].requestId },
    select: { id: true, code: true, secretaryUserId: true, secretaryEmail: true, createdById: true },
  });
  if (!request) return { sent: false, to: null, cc: [], reason: "Không tìm thấy yêu cầu" };
  const to = await secretaryEmailOf(request);
  if (!to) return { sent: false, to: null, cc: [], reason: "Yêu cầu không có email thư ký để gửi" };

  const head = rows[0];
  const transfer = head.kind === "TRANSFER";
  const done = head.status === "DONE";
  const total = rows.reduce((s, r) => s + r.quantity, 0);
  const badge = !done ? (transfer ? "KHÔNG DUYỆT CHUYỂN" : "KHÔNG NHẬN TRẢ KHO") : transfer ? "ĐÃ DUYỆT CHUYỂN" : "ĐÃ NHẬP LẠI KHO";
  const lead = !done
    ? `Hành chính <strong>không ${transfer ? "duyệt chuyển" : "nhận trả kho"}</strong> ${total} món của ${who(head.employeeName, head.employeeCode)} (yêu cầu <strong>${escapeHtml(request.code)}</strong>).`
    : transfer
      ? `Hành chính đã <strong>duyệt chuyển</strong> ${total} món của ${who(head.employeeName, head.employeeCode)} cho ${who(head.toEmployeeName, head.toEmployeeCode)} (yêu cầu <strong>${escapeHtml(request.code)}</strong>).`
      : `Hành chính đã <strong>nhận lại và nhập kho</strong> ${total} món của ${who(head.employeeName, head.employeeCode)} (yêu cầu <strong>${escapeHtml(request.code)}</strong>).`;
  const after = !done
    ? `Số đã nhận của ${escapeHtml(head.employeeName)} <strong>giữ nguyên</strong>. Cần trao đổi thêm thì liên hệ Hành chính.`
    : transfer
      ? `${escapeHtml(head.toEmployeeName ?? "Người nhận")} đã được tính là đã nhận các món trên — bạn <strong>giao đồ cho người nhận</strong>, không cần tạo yêu cầu mới cho các món này.`
      : `Số đã nhận của ${escapeHtml(head.employeeName)} đã giảm tương ứng. Bạn không cần làm gì thêm.`;
  const html = emailLayout({
    badge,
    badgeStyle: done ? "background:#DCFCE7;color:#166534;" : "background:#FEE2E2;color:#991B1B;",
    bodyHtml: `
      <p style="margin:0 0 12px;">${lead}</p>
      ${!done ? `<div style="margin:0 0 16px;padding:10px 14px;border-radius:8px;background:#FEF2F2;border:1px solid #FECACA;color:#991B1B;font-size:14px;">
        Lý do: <strong>${escapeHtml(head.rejectReason ?? "—")}</strong>
      </div>` : ""}
      ${handbackTable(rows)}
      <p style="margin:0 0 16px;">${after}</p>
      <p style="margin:8px 0 0;">
        <a href="${escapeHtml(requestUrl(request.id))}" style="background:#16315E;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block;">Xem yêu cầu</a>
      </p>`,
  });
  await sendGenericNotification({
    to,
    subject: !done
      ? `[Đồng phục] ${request.code} — Hành chính không ${transfer ? "duyệt chuyển" : "nhận trả kho"} đồ của ${head.employeeName}`
      : transfer
        ? `[Đồng phục] ${request.code} — đã duyệt chuyển ${total} món của ${head.employeeName} cho ${head.toEmployeeName ?? "người nhận"}`
        : `[Đồng phục] ${request.code} — đã nhập lại kho ${total} món của ${head.employeeName}`,
    html,
    idempotencyKey: `uniform-handback-done:${[...handbackIds].sort().join(",")}`,
    entityType: "UNIFORM_REQUEST",
    entityId: request.id,
  });
  return { sent: true, to, cc: [] };
}

// ─── Huỷ yêu cầu / huỷ một nhân viên (17/11/2026) ────────────────────────────

/** Các món của phần bị huỷ — bảng trong mail. */
async function cancelScopeRows(uniformRequestId: string, employeeKey: string | null) {
  return prisma.uniformRequestLine.findMany({
    where: { uniformRequestId, ...(employeeKey ? { employeeKey } : {}) },
    select: {
      employeeName: true, qtyApproved: true, qtyRequested: true, qtyIssued: true, status: true,
      item: { select: { name: true } }, size: { select: { code: true } }, actualSize: { select: { code: true } },
      issues: { select: { quantity: true } },
    },
    orderBy: [{ employeeName: "asc" }, { createdAt: "asc" }],
  });
}

function cancelTable(rows: { employeeName: string; item: string; size: string; qty: number }[], qtyLabel: string): string {
  const cell = "padding:6px 10px;border-bottom:1px solid #E5E7EB;";
  const total = rows.reduce((s, r) => s + r.qty, 0);
  return `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 16px;">
    <thead><tr style="background:#F3F4F6;">
      <th style="padding:6px 10px;text-align:left;">Nhân viên</th>
      <th style="padding:6px 10px;text-align:left;">Loại áo</th>
      <th style="padding:6px 10px;text-align:left;">Size</th>
      <th style="padding:6px 10px;text-align:right;">${qtyLabel}</th>
    </tr></thead>
    <tbody>${rows.map((r) => `<tr>
      <td style="${cell}">${escapeHtml(r.employeeName)}</td>
      <td style="${cell}">${escapeHtml(r.item)}</td>
      <td style="${cell}">${escapeHtml(r.size)}</td>
      <td style="${cell}text-align:right;">${r.qty}</td>
    </tr>`).join("")}
    <tr style="font-weight:600;background:#F9FAFB;"><td style="${cell}" colspan="3">Tổng cộng</td><td style="${cell}text-align:right;">${total}</td></tr>
    </tbody>
  </table>`;
}

function cancelButton(href: string, label: string): string {
  return `<p style="margin:24px 0 0;"><a href="${escapeHtml(href)}" style="background:#16315E;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block;">${label}</a></p>`;
}

function reasonBox(label: string, text: string, tone: "red" | "gray"): string {
  const style = tone === "red" ? "background:#FEF2F2;border:1px solid #FECACA;color:#991B1B;" : "background:#F9FAFB;border:1px solid #E5E7EB;color:#374151;";
  return `<div style="margin:0 0 16px;padding:10px 14px;border-radius:8px;${style}font-size:14px;">${label}: <strong>${escapeHtml(text)}</strong></div>`;
}

/** Thư ký gửi đề nghị huỷ (P.HC đã cấp hàng) ⇒ báo P.HC duyệt. */
export async function notifyCancelRequested(cancelId: string): Promise<NotifyOutcome> {
  const row = await prisma.uniformCancelRequest.findUnique({
    where: { id: cancelId },
    include: { uniformRequest: { select: { id: true, code: true, secretaryName: true, omCode: true, deliveryDate: true } } },
  });
  if (!row) return { sent: false, to: null, cc: [], reason: "Không tìm thấy đề nghị huỷ" };
  const request = row.uniformRequest;
  const toList = await resolveRecipients(splitConfig(process.env.UNIFORM_MAIL_HC));
  const to = toList[0] ?? null;
  if (!to) return { sent: false, to: null, cc: [], reason: "Chưa cấu hình UNIFORM_MAIL_HC" };
  const rows = (await cancelScopeRows(request.id, row.employeeKey))
    .filter((r) => r.qtyIssued > 0 && r.status !== "RECEIVED")
    .map((r) => ({ employeeName: r.employeeName, item: r.item.name, size: r.actualSize?.code ?? r.size?.code ?? "—", qty: r.qtyIssued }));
  const secretary = await secretaryEmailById(request.id);
  const shipped = [
    request.omCode ? `mã OM <strong>${escapeHtml(request.omCode)}</strong>` : null,
    request.deliveryDate ? `ngày gửi <strong>${request.deliveryDate.toLocaleDateString("vi-VN", { timeZone: "UTC" })}</strong>` : null,
  ].filter(Boolean).join(", ");
  const scope = row.employeeKey ? `phần của <strong>${escapeHtml(row.employeeName ?? "nhân viên")}</strong> trong yêu cầu` : "cả yêu cầu";
  const html = emailLayout({
    badge: "ĐỀ NGHỊ HUỶ",
    badgeStyle: "background:#FEE2E2;color:#991B1B;",
    bodyHtml: `
      <p style="margin:0 0 12px;"><strong>${escapeHtml(request.secretaryName ?? "Thư ký")}</strong>${secretary
        ? ` (<a href="mailto:${escapeHtml(secretary)}" style="color:#16315E;">${escapeHtml(secretary)}</a>)`
        : ""} đề nghị huỷ ${scope} <strong>${escapeHtml(request.code)}</strong>. P.HC đã cấp hàng${shipped ? ` (${shipped})` : ""} nên cần P.HC duyệt:</p>
      ${reasonBox("Lý do", row.reason, "red")}
      ${cancelTable(rows, "Đã cấp")}
      <ul style="margin:0 0 16px;padding-left:20px;font-size:14px;">
        <li><strong>Hàng chưa đi / đã thu về</strong>: bấm <strong>“Duyệt huỷ”</strong> — món đã cấp tự nhập lại kho (có phiếu nhận lại).</li>
        <li><strong>Hàng đã giao</strong>: bấm <strong>“Từ chối”</strong> và ghi lý do — thư ký nhận hàng rồi dùng Trả kho.</li>
      </ul>
      <p style="margin:0;color:#6B7280;font-size:13px;">Trong lúc chờ duyệt, phần này không cấp thêm được.</p>
      ${cancelButton(requestUrl(request.id), "Xem &amp; duyệt")}`,
  });
  const cc = toList.slice(1);
  await sendGenericNotification({
    to,
    cc: cc.length ? cc.join(",") : null,
    subject: `[Đồng phục] ${request.code} — đề nghị huỷ ${row.employeeKey ? row.employeeName ?? "một nhân viên" : "cả yêu cầu"} (đã cấp hàng)`,
    html,
    idempotencyKey: `uniform-cancel-req:${row.id}`,
    entityType: "UNIFORM_REQUEST",
    entityId: request.id,
  });
  return { sent: true, to, cc };
}

/** P.HC duyệt / từ chối đề nghị huỷ ⇒ báo thư ký. */
export async function notifyCancelResolved(cancelId: string): Promise<NotifyOutcome> {
  const row = await prisma.uniformCancelRequest.findUnique({
    where: { id: cancelId },
    include: { uniformRequest: { select: { id: true, code: true, secretaryUserId: true, secretaryEmail: true, createdById: true } } },
  });
  if (!row) return { sent: false, to: null, cc: [], reason: "Không tìm thấy đề nghị huỷ" };
  const request = row.uniformRequest;
  const to = await secretaryEmailOf(request);
  if (!to) return { sent: false, to: null, cc: [], reason: "Yêu cầu không có email thư ký để gửi" };
  const approved = row.status === "APPROVED";
  const scope = row.employeeKey ? `phần của <strong>${escapeHtml(row.employeeName ?? "nhân viên")}</strong> trong yêu cầu` : "yêu cầu";
  const target = row.employeeKey ? row.employeeName ?? "nhân viên" : "yêu cầu";
  const html = emailLayout({
    badge: approved ? "ĐÃ DUYỆT HUỶ" : "KHÔNG DUYỆT HUỶ",
    badgeStyle: approved ? "background:#DCFCE7;color:#166534;" : "background:#FEE2E2;color:#991B1B;",
    bodyHtml: approved
      ? `<p style="margin:0 0 12px;">Hành chính đã <strong>duyệt huỷ</strong> ${scope} <strong>${escapeHtml(request.code)}</strong>.</p>
         ${reasonBox("Lý do bạn đề nghị", row.reason, "gray")}
         <p style="margin:0 0 16px;">Hàng đã cấp được nhập lại kho. Bạn không cần làm gì thêm.</p>
         ${cancelButton(requestUrl(request.id), "Xem yêu cầu")}`
      : `<p style="margin:0 0 12px;">Hành chính <strong>không duyệt huỷ</strong> ${scope} <strong>${escapeHtml(request.code)}</strong>.</p>
         ${reasonBox("Lý do", row.rejectReason ?? "—", "red")}
         <p style="margin:0 0 16px;">Yêu cầu vẫn chạy như bình thường. Hàng tới thì bấm <strong>“Xác nhận đã nhận”</strong>; món không dùng tới thì bấm <strong>“Chuyển giao / trả kho”</strong>.</p>
         ${cancelButton(requestUrl(request.id), "Xem yêu cầu")}`,
  });
  await sendGenericNotification({
    to,
    subject: approved
      ? `[Đồng phục] ${request.code} — đã duyệt huỷ ${target}`
      : `[Đồng phục] ${request.code} — Hành chính không duyệt huỷ ${target}`,
    html,
    idempotencyKey: `uniform-cancel-done:${row.id}`,
    entityType: "UNIFORM_REQUEST",
    entityId: request.id,
  });
  return { sent: true, to, cc: [] };
}

/** Thư ký tự huỷ (P.HC chưa cấp) phần đã gửi P.HC ⇒ báo P.HC khỏi chuẩn bị hàng. */
export async function notifyCancelledBySecretary(
  uniformRequestId: string,
  employeeKey: string | null,
  reason: string,
  /** Món bị huỷ, chụp TRƯỚC khi huỷ — huỷ riêng một người chưa cấp gì thì dòng bị xoá khỏi yêu cầu (18/11/2026). */
  snapshot?: { employeeName: string; item: string; size: string; qty: number }[],
): Promise<NotifyOutcome> {
  const request = await prisma.uniformRequest.findUnique({ where: { id: uniformRequestId }, select: { id: true, code: true, secretaryName: true } });
  if (!request) return { sent: false, to: null, cc: [], reason: "Không tìm thấy yêu cầu" };
  const toList = await resolveRecipients(splitConfig(process.env.UNIFORM_MAIL_HC));
  const to = toList[0] ?? null;
  if (!to) return { sent: false, to: null, cc: [], reason: "Chưa cấu hình UNIFORM_MAIL_HC" };
  const rows = snapshot ?? (await cancelScopeRows(request.id, employeeKey))
    .filter((r) => r.status === "CANCELLED")
    .map((r) => ({ employeeName: r.employeeName, item: r.item.name, size: r.actualSize?.code ?? r.size?.code ?? "—", qty: r.qtyApproved || r.qtyRequested }));
  const name = employeeKey ? rows[0]?.employeeName ?? "một nhân viên" : null;
  const html = emailLayout({
    badge: "THƯ KÝ ĐÃ HUỶ",
    badgeStyle: "background:#F3F4F6;color:#374151;",
    bodyHtml: `
      <p style="margin:0 0 12px;"><strong>${escapeHtml(request.secretaryName ?? "Thư ký")}</strong> đã huỷ ${name ? `phần của <strong>${escapeHtml(name)}</strong> trong ` : ""}yêu cầu <strong>${escapeHtml(request.code)}</strong>. P.HC chưa cấp hàng nên không cần duyệt.</p>
      ${reasonBox("Lý do", reason, "gray")}
      ${cancelTable(rows, "SL")}
      <p style="margin:0 0 16px;">Không cần chuẩn bị hàng cho các món trên.</p>
      ${cancelButton(requestUrl(request.id), "Xem yêu cầu")}`,
  });
  const cc = toList.slice(1);
  await sendGenericNotification({
    to,
    cc: cc.length ? cc.join(",") : null,
    subject: `[Đồng phục] ${request.code} — thư ký đã huỷ ${name ?? "yêu cầu"}`,
    html,
    idempotencyKey: `uniform-cancel-direct:${request.id}:${employeeKey ?? "all"}`,
    entityType: "UNIFORM_REQUEST",
    entityId: request.id,
  });
  return { sent: true, to, cc };
}
