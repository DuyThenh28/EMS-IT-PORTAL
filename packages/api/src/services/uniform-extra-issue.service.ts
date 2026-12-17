/**
 * CẤP PHÁT SINH — HC nhập thẳng, trừ kho ngay (Thy 20/10/2026).
 *
 * Hai loại:
 *   EVENT  Cấp sự kiện — phát theo sự kiện (team building, khởi công…), không gắn một người; chỉ đơn vị.
 *   EXTRA  Cấp yêu cầu khác — cho MỘT người (áo hỏng do công việc, mất sổ…), kèm lý do + ảnh.
 *
 * KHÔNG tính vào định mức: engine định mức chỉ đọc dòng yêu cầu (uniform_request_lines), phiếu ở đây
 * nằm bảng riêng ⇒ người đã đủ định mức mà được cấp thêm vẫn hiện "Đủ"; phần dư thấy ở trang Cấp phát sinh
 * và sheet "Cấp phát sinh" của báo cáo xuất hàng.
 *
 * Kho: mỗi dòng một giao dịch ISSUE (refType UNIFORM_EXTRA_ISSUE) trong CÙNG transaction với phiếu.
 * Huỷ phiếu ⇒ ghi VOID dương trả lại đúng số đó (không xoá giao dịch cũ — sổ kho giữ dấu vết).
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { fiscalYearOf, fiscalYearsRange } from "../lib/uniform-fiscal-year";
import { STOCK_TRX_TYPE, UNIFORM_REQUEST_CATEGORY, UNIFORM_REQUEST_SOURCE, isSubstituteItem } from "../lib/uniform-constants";
import { claimPendingUpload, commitUploadFinalization, createUploadFinalization } from "../lib/upload-lifecycle";
import { recordTransaction } from "./uniform-stock.service";
import { getProfileByKey, loadAliasMap } from "./uniform-employee.service";

export const EXTRA_KIND = { EVENT: "EVENT", EXTRA: "EXTRA" } as const;
export type ExtraKind = (typeof EXTRA_KIND)[keyof typeof EXTRA_KIND];
export const EXTRA_KIND_LABEL: Record<string, string> = { EVENT: "Cấp sự kiện", EXTRA: "Cấp yêu cầu khác" };

const REF_TYPE = "UNIFORM_EXTRA_ISSUE";

type ExtraLineInput = { itemId: string; sizeId: string | null; quantity: number };

export interface CreateExtraIssueInput {
  kind: ExtraKind;
  eventName?: string | null;
  requestDate: Date;
  requesterName: string;
  place: string;
  /** Cấp sự kiện: nhiều đơn vị tổ chức — có thì thay cho `place`. */
  places?: string[];
  employeeKey?: string | null;
  /** Cấp sự kiện: người nhận kèm món · size của từng người. */
  recipients?: { employeeKey: string; items: ExtraLineInput[] }[];
  issuedAt: Date;
  reason: string;
  /** Món nhập tay ngoài danh sách người nhận (vd áo dự phòng). */
  lines: ExtraLineInput[];
  attachments?: { url: string; type: string; filename: string; mimeType?: string | null; sizeBytes?: number | null }[];
  uploadToken?: string;
  createdById: string;
}

/** PS-YYMMDD-XXXX — cùng cách đặt mã với yêu cầu (DP-…), đuôi lấy từ id nên không đụng nhau. */
function extraCode(at: Date, id: string): string {
  const y = String(at.getFullYear() % 100).padStart(2, "0");
  const m = String(at.getMonth() + 1).padStart(2, "0");
  const d = String(at.getDate()).padStart(2, "0");
  return `PS-${y}${m}${d}-${(id.replace(/[^A-Za-z0-9]/g, "").slice(-4) || "0000").toUpperCase()}`;
}

export async function createExtraIssue(input: CreateExtraIssueInput) {
  // HC chọn loại (Thy 22/10/2026): Cấp sự kiện bắt tên sự kiện, không gắn người; Cấp yêu cầu khác bắt người sử dụng.
  const kind = input.kind;
  // Cấp sự kiện chọn được nhiều đơn vị (22/10/2026); Cấp yêu cầu khác một đơn vị. `place` = các đơn vị nối "; ".
  const places = kind === EXTRA_KIND.EVENT && input.places?.length
    ? [...new Set(input.places.map((p) => p.trim()).filter(Boolean))]
    : [input.place.trim()].filter(Boolean);
  if (!places.length) throw new AppError("Chưa nhập phòng ban / site / đơn vị", 400);
  const place = places.join("; ");
  if (kind === EXTRA_KIND.EVENT) {
    if (!input.eventName?.trim()) throw new AppError("Chưa nhập tên sự kiện", 400);
    input = { ...input, employeeKey: null };
  } else {
    if (!input.employeeKey) throw new AppError("Cấp yêu cầu khác phải chọn người sử dụng", 400);
    input = { ...input, recipients: [] };
  }
  const recipientInput = [...new Map((input.recipients ?? []).map((r) => [r.employeeKey, r])).values()];
  if (!input.lines.length && !recipientInput.some((r) => r.items.length)) throw new AppError("Chưa có món nào để cấp", 400);
  if (input.issuedAt.getTime() > Date.now() + 86_400_000) throw new AppError("Ngày cấp không được ở tương lai", 400);
  if (input.requestDate.getTime() > input.issuedAt.getTime() + 86_400_000) throw new AppError("Ngày yêu cầu phải trước ngày cấp", 400);

  // Món phải có size thì bắt chọn size. Size thuộc đúng món, hoặc món cùng loại khác giới (nữ lấy size
  // Thun nam — 20/10/2026) ⇒ dòng ghi theo món THỰC rời kho để kho và báo cáo trừ đúng món.
  // Món của từng người nhận (cấp sự kiện theo người — 22/10/2026) kiểm như dòng nhập tay.
  const allInputLines = [...input.lines, ...recipientInput.flatMap((r) => r.items)];
  const sizeIds = allInputLines.map((l) => l.sizeId).filter((x): x is string => !!x);
  const [items, sizes] = await Promise.all([
    prisma.uniformItem.findMany({
      where: { id: { in: allInputLines.map((l) => l.itemId) } },
      select: { id: true, code: true, name: true, hasSize: true },
    }),
    sizeIds.length
      ? prisma.uniformSize.findMany({ where: { id: { in: sizeIds } }, select: { id: true, itemId: true, item: { select: { code: true } } } })
      : [],
  ]);
  const itemById = new Map(items.map((i) => [i.id, i]));
  const sizeById = new Map(sizes.map((z) => [z.id, z]));
  const resolveLine = (l: ExtraLineInput, who?: string): ExtraLineInput => {
    const item = itemById.get(l.itemId);
    if (!item) throw new AppError("Món không tồn tại", 400);
    const label = who ? `${who} — ${item.name}` : item.name;
    if (item.hasSize && !l.sizeId) throw new AppError(`${label}: chưa chọn size`, 400);
    if (!l.sizeId) return { ...l, sizeId: null };
    const size = sizeById.get(l.sizeId);
    if (!size) throw new AppError(`${label}: size không hợp lệ`, 400);
    if (size.itemId === item.id) return l;
    if (!isSubstituteItem(item.code, size.item.code)) throw new AppError(`${label}: size không hợp lệ`, 400);
    return { ...l, itemId: size.itemId };
  };

  let employee: { key: string; name: string; code: string | null } | null = null;
  if (input.employeeKey) {
    const p = await getProfileByKey(input.employeeKey);
    if (!p) throw new AppError("Không tìm thấy nhân viên", 404);
    employee = { key: p.employeeKey, name: p.fullName, code: p.code };
  }
  const recipients: {
    employeeKey: string; employeeName: string; employeeCode: string | null; employeeDepartment: string | null; items: ExtraLineInput[];
  }[] = [];
  for (const r of recipientInput) {
    const p = await getProfileByKey(r.employeeKey);
    if (!p) throw new AppError("Không tìm thấy nhân viên trong danh sách người sử dụng", 404);
    recipients.push({
      employeeKey: p.employeeKey, employeeName: p.fullName, employeeCode: p.code, employeeDepartment: p.department,
      items: r.items.map((l) => resolveLine(l, p.fullName)),
    });
  }

  // Kho trừ một lần cho mỗi món · size: dòng nhập tay + món của mọi người nhận.
  const merged = new Map<string, ExtraLineInput>();
  for (const l of [...input.lines.map((l) => resolveLine(l)), ...recipients.flatMap((r) => r.items)]) {
    const key = `${l.itemId}|${l.sizeId ?? ""}`;
    const cur = merged.get(key);
    merged.set(key, cur ? { ...cur, quantity: cur.quantity + l.quantity } : { ...l });
  }
  const lines = [...merged.values()];

  const uploadClaim = await claimPendingUpload(input.uploadToken, input.attachments ?? []);
  const created = await prisma.$transaction(async (tx) => {
    // Vỏ Request chỉ để giữ ảnh đính kèm + vòng đời upload (như yêu cầu đồng phục).
    const shell = input.attachments?.length
      ? await tx.request.create({
          data: {
            title: `Cấp phát sinh đồng phục — ${employee?.name ?? input.eventName ?? place}`,
            description: input.reason,
            category: UNIFORM_REQUEST_CATEGORY,
            priority: "LOW",
            status: "CLOSED",
            source: UNIFORM_REQUEST_SOURCE,
            requesterId: input.createdById,
            attachments: {
              create: input.attachments.map((a) => ({
                url: a.url, type: a.type, filename: a.filename, mimeType: a.mimeType ?? null, sizeBytes: a.sizeBytes ?? null,
              })),
            },
          },
        })
      : null;
    if (shell) await createUploadFinalization(tx, uploadClaim, shell.id);

    const head = await tx.uniformExtraIssue.create({
      data: {
        code: `tmp-${Date.now()}-${Math.random()}`,
        kind,
        eventName: input.eventName?.trim() || null,
        fiscalYear: fiscalYearOf(input.issuedAt),
        requestDate: input.requestDate,
        requesterName: input.requesterName.trim(),
        place,
        places,
        employeeKey: employee?.key ?? null,
        employeeName: employee?.name ?? null,
        employeeCode: employee?.code ?? null,
        issuedAt: input.issuedAt,
        reason: input.reason.trim(),
        requestId: shell?.id ?? null,
        createdById: input.createdById,
        recipients: recipients.length ? { create: recipients } : undefined,
      },
    });
    const code = extraCode(input.issuedAt, head.id);
    await tx.uniformExtraIssue.update({ where: { id: head.id }, data: { code } });

    for (const l of lines) {
      const trx = await recordTransaction(tx, {
        itemId: l.itemId,
        sizeId: l.sizeId,
        trxType: STOCK_TRX_TYPE.ISSUE,
        quantity: l.quantity,
        refType: REF_TYPE,
        refId: head.id,
        trxDate: input.issuedAt,
        createdById: input.createdById,
        note: `Cấp phát sinh ${code}`,
      });
      await tx.uniformExtraIssueLine.create({
        data: { extraIssueId: head.id, itemId: l.itemId, sizeId: l.sizeId, quantity: l.quantity, stockTransactionId: trx.id },
      });
    }
    return { id: head.id, code, requestId: shell?.id ?? null };
  }, { timeout: 30_000 });

  if (created.requestId) await commitUploadFinalization(uploadClaim, created.requestId);
  return created;
}

/** Huỷ phiếu nhập nhầm: trả hàng về kho (VOID dương), giữ phiếu với dấu "đã huỷ". */
export async function cancelExtraIssue(id: string, actorId: string, reason: string) {
  if (!reason.trim()) throw new AppError("Huỷ phiếu phải ghi lý do", 400);
  return prisma.$transaction(async (tx) => {
    const head = await tx.uniformExtraIssue.findUnique({ where: { id }, include: { lines: true } });
    if (!head) throw new AppError("Không tìm thấy phiếu cấp phát sinh", 404);
    if (head.cancelledAt) throw new AppError("Phiếu đã huỷ trước đó", 409);
    for (const l of head.lines) {
      await recordTransaction(tx, {
        itemId: l.itemId,
        sizeId: l.sizeId,
        trxType: STOCK_TRX_TYPE.VOID,
        quantity: l.quantity,
        refType: REF_TYPE,
        refId: head.id,
        createdById: actorId,
        note: `Huỷ phiếu cấp phát sinh ${head.code}: ${reason.trim()}`,
      });
    }
    return tx.uniformExtraIssue.update({
      where: { id },
      data: { cancelledAt: new Date(), cancelledById: actorId, cancelReason: reason.trim() },
      select: { id: true, code: true },
    });
  });
}

export interface ListExtraIssuesFilter {
  fiscalYears?: number[];
  kind?: string;
  search?: string;
  includeCancelled?: boolean;
  /** Phạm vi người xem (null = toàn bộ). Phiếu sự kiện thấy khi có người nhận trong phạm vi; không ai ⇒ chỉ người xem toàn bộ thấy. */
  employeeKeys?: string[] | null;
}

const listInclude = {
  lines: {
    include: {
      item: { select: { id: true, name: true, sortOrder: true, hasSize: true } },
      size: { select: { id: true, code: true } },
    },
  },
  request: { select: { attachments: { select: { url: true, type: true, filename: true, mimeType: true } } } },
  recipients: { select: { employeeKey: true, employeeName: true, employeeCode: true, employeeDepartment: true, items: true }, orderBy: { employeeName: "asc" } },
} satisfies Prisma.UniformExtraIssueInclude;

export async function listExtraIssues(filter: ListExtraIssuesFilter = {}) {
  const where: Prisma.UniformExtraIssueWhereInput = {};
  if (filter.fiscalYears?.length) {
    const span = fiscalYearsRange(filter.fiscalYears);
    where.issuedAt = { gte: span.from, lte: span.to };
  }
  if (filter.kind) where.kind = filter.kind;
  if (!filter.includeCancelled) where.cancelledAt = null;
  const and: Prisma.UniformExtraIssueWhereInput[] = [];
  if (filter.employeeKeys) {
    and.push({ OR: [{ employeeKey: { in: filter.employeeKeys } }, { recipients: { some: { employeeKey: { in: filter.employeeKeys } } } }] });
  }
  const q = filter.search?.trim();
  if (q) {
    and.push({ OR: [
      { code: { contains: q, mode: "insensitive" } },
      { eventName: { contains: q, mode: "insensitive" } },
      { employeeName: { contains: q, mode: "insensitive" } },
      { employeeCode: { contains: q, mode: "insensitive" } },
      { place: { contains: q, mode: "insensitive" } },
      { requesterName: { contains: q, mode: "insensitive" } },
      { recipients: { some: { OR: [{ employeeName: { contains: q, mode: "insensitive" } }, { employeeCode: { contains: q, mode: "insensitive" } }] } } },
    ] });
  }
  if (and.length) where.AND = and;
  const rows = await prisma.uniformExtraIssue.findMany({ where, include: listInclude, orderBy: [{ issuedAt: "desc" }, { createdAt: "desc" }], take: 500 });
  const aliasMap = await loadAliasMap(rows.map((r) => r.employeeKey).filter((k): k is string => !!k));
  // Món · size của từng người nhận lưu dạng id ⇒ đổi ra tên món + mã size để màn hình / Excel hiện thẳng.
  const recipientLines = rows.flatMap((r) => r.recipients.flatMap((p) => recipientItemsOf(p.items)));
  const [itemRows, sizeRows] = recipientLines.length
    ? await Promise.all([
        prisma.uniformItem.findMany({ where: { id: { in: recipientLines.map((l) => l.itemId) } }, select: { id: true, name: true, sortOrder: true } }),
        prisma.uniformSize.findMany({ where: { id: { in: recipientLines.map((l) => l.sizeId).filter((x): x is string => !!x) } }, select: { id: true, code: true } }),
      ])
    : [[], []];
  const itemOf = new Map(itemRows.map((i) => [i.id, i]));
  const sizeCodeOf = new Map(sizeRows.map((z) => [z.id, z.code]));
  return rows.map(({ request, ...r }) => ({
    ...r,
    recipients: r.recipients.map(({ items, ...p }) => ({
      ...p,
      items: recipientItemsOf(items)
        .sort((a, b) => (itemOf.get(a.itemId)?.sortOrder ?? 0) - (itemOf.get(b.itemId)?.sortOrder ?? 0))
        .map((l) => ({
          itemName: itemOf.get(l.itemId)?.name ?? "?",
          sizeCode: l.sizeId ? sizeCodeOf.get(l.sizeId) ?? null : null,
          quantity: l.quantity,
        })),
    })),
    employeeOldCode: r.employeeKey ? (aliasMap.get(r.employeeKey) ?? []).filter((c) => c !== r.employeeCode).join(", ") || null : null,
    lines: [...r.lines].sort((a, b) => a.item.sortOrder - b.item.sortOrder),
    attachments: request?.attachments ?? [],
  }));
}

/** Cột JSON `items` của người nhận ⇒ mảng dòng (bỏ phần tử sai dạng thay vì làm hỏng cả danh sách). */
function recipientItemsOf(raw: Prisma.JsonValue): ExtraLineInput[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => {
    const o = x as Record<string, unknown> | null;
    return o && typeof o.itemId === "string" && typeof o.quantity === "number"
      ? [{ itemId: o.itemId, sizeId: typeof o.sizeId === "string" ? o.sizeId : null, quantity: o.quantity }]
      : [];
  });
}

/** Món theo người ⇒ "Thun nam L, Sổ tay ×2". */
export const recipientItemsText = (items: { itemName: string; sizeCode: string | null; quantity: number }[]) =>
  items.map((l) => `${l.itemName}${l.sizeCode ? ` ${l.sizeCode}` : ""}${l.quantity > 1 ? ` ×${l.quantity}` : ""}`).join(", ");

export type ExtraIssueRow = Awaited<ReturnType<typeof listExtraIssues>>[number];

/**
 * Phiếu cấp phát sinh của MỘT nhân viên — cho hồ sơ nhân viên (Thy 26/10/2026: tra một người phải thấy
 * cả phần cấp thêm ngoài định mức). Cấp yêu cầu khác ⇒ mọi món của phiếu; Cấp sự kiện ⇒ chỉ món của
 * chính người này. Phiếu đã huỷ không hiện. Không tính vào định mức — chỉ để xem.
 */
export async function listExtraIssuesForEmployee(employeeKey: string) {
  const rows = await prisma.uniformExtraIssue.findMany({
    where: { cancelledAt: null, OR: [{ employeeKey }, { recipients: { some: { employeeKey } } }] },
    include: listInclude,
    orderBy: [{ issuedAt: "desc" }, { createdAt: "desc" }],
  });
  const own = rows.flatMap((r) => r.recipients.filter((p) => p.employeeKey === employeeKey).flatMap((p) => recipientItemsOf(p.items)));
  const [itemRows, sizeRows] = own.length
    ? await Promise.all([
        prisma.uniformItem.findMany({ where: { id: { in: own.map((l) => l.itemId) } }, select: { id: true, name: true, sortOrder: true } }),
        prisma.uniformSize.findMany({ where: { id: { in: own.map((l) => l.sizeId).filter((x): x is string => !!x) } }, select: { id: true, code: true } }),
      ])
    : [[], []];
  const itemOf = new Map(itemRows.map((i) => [i.id, i]));
  const sizeCodeOf = new Map(sizeRows.map((z) => [z.id, z.code]));
  return rows.map((r) => {
    const recipient = r.recipients.find((p) => p.employeeKey === employeeKey);
    const items = r.employeeKey === employeeKey
      ? [...r.lines].sort((a, b) => a.item.sortOrder - b.item.sortOrder).map((l) => ({ itemName: l.item.name, sizeCode: l.size?.code ?? null, quantity: l.quantity }))
      : recipientItemsOf(recipient?.items ?? [])
          .sort((a, b) => (itemOf.get(a.itemId)?.sortOrder ?? 0) - (itemOf.get(b.itemId)?.sortOrder ?? 0))
          .map((l) => ({ itemName: itemOf.get(l.itemId)?.name ?? "?", sizeCode: l.sizeId ? sizeCodeOf.get(l.sizeId) ?? null : null, quantity: l.quantity }));
    return {
      id: r.id,
      code: r.code,
      kind: r.kind,
      eventName: r.eventName,
      issuedAt: r.issuedAt,
      requesterName: r.requesterName,
      reason: r.reason,
      items,
      attachments: r.request?.attachments ?? [],
    };
  });
}

export type EmployeeExtraIssue = Awaited<ReturnType<typeof listExtraIssuesForEmployee>>[number];
