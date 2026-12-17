/**
 * HC TỰ QUẢN ĐỊNH MỨC — phiên bản, lưới, Excel mẫu, văn bản căn cứ, AI gợi ý.
 *
 * NGUYÊN TẮC: KHÔNG sửa chính sách đang chạy. Yêu cầu các năm trước đã tính theo nó;
 * sửa đè là lịch sử và báo cáo năm cũ sai theo. Đổi định mức = TẠO PHIÊN BẢN MỚI
 * (sao chép bản đang chạy thành DRAFT) → sửa → KÍCH HOẠT. Kích hoạt tự đóng hiệu lực
 * bản cũ vào ngày trước ngày hiệu lực của bản mới ⇒ năm cũ vẫn tra bản cũ.
 *
 * Nguồn số của bản nháp: lưới trên màn hình · file Excel mẫu · AI đọc văn bản (chỉ
 * GỢI Ý, người vẫn phải kiểm trên lưới rồi mới lưu). Engine định mức không đổi.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { logger } from "../lib/logger";
import { currentFiscalYear, fiscalYearRange } from "../lib/uniform-fiscal-year";
import { EMPLOYMENT_GROUP, GENDER, KHOI, LEGAL_ENTITY, POLICY_MODE, SENIORITY_TIER } from "../lib/uniform-constants";
import type { Sheet, SheetRow } from "../lib/xlsx-lite";

// ─── Kiểu dữ liệu nhóm định mức ──────────────────────────────────────────────

export interface PolicyLineInput {
  itemId: string;
  /** Định mức cả năm (Theo từng món). Ở Trần tổng: bỏ qua. */
  quantity: number;
  /** Trần phụ của món (Trần tổng). null = chỉ bị chặn bởi trần tổng. */
  maxPerItem: number | null;
}

export interface PolicyGroupInput {
  khoi: (typeof KHOI)[number];
  gender: (typeof GENDER)[number];
  employmentGroup: (typeof EMPLOYMENT_GROUP)[number];
  legalEntity: (typeof LEGAL_ENTITY)[number];
  seniorityTier: (typeof SENIORITY_TIER)[number];
  mode: (typeof POLICY_MODE)[number];
  maxTotal: number | null;
  sourceNote: string | null;
  lines: PolicyLineInput[];
}

export const LABELS = {
  khoi: { VP: "Văn phòng", SITE: "Công trường", MAT_BAO: "Mắt Bão" } as Record<string, string>,
  gender: { NAM: "Nam", NU: "Nữ" } as Record<string, string>,
  employmentGroup: { THU_VIEC: "Thử việc", CHINH_THUC: "Chính thức" } as Record<string, string>,
  legalEntity: { "*": "Tất cả", CTD: "CTD", UNC: "UNC" } as Record<string, string>,
  seniorityTier: { "*": "Tất cả", LT_2Y: "Dưới 2 năm", GTE_2Y: "Từ 2 năm" } as Record<string, string>,
  mode: { FIXED_PER_ITEM: "Theo từng món", TOTAL_CAP: "Trần tổng" } as Record<string, string>,
};

const norm = (s: string) => s.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");

/** "Công trường" / "SITE" / "cong truong"… → mã. null = không nhận ra. */
function codeOf(map: Record<string, string>, raw: string, fallback?: string): string | null {
  const v = norm(raw);
  if (!v) return fallback ?? null;
  for (const [code, label] of Object.entries(map)) {
    if (norm(code) === v || norm(label) === v) return code;
  }
  const bare = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d");
  for (const [code, label] of Object.entries(map)) if (bare(norm(label)) === bare(v)) return code;
  return null;
}

const groupKey = (g: Pick<PolicyGroupInput, "khoi" | "gender" | "employmentGroup" | "legalEntity" | "seniorityTier">) =>
  `${g.khoi}|${g.gender}|${g.employmentGroup}|${g.legalEntity}|${g.seniorityTier}`;

export function groupLabel(g: Pick<PolicyGroupInput, "khoi" | "gender" | "employmentGroup" | "legalEntity" | "seniorityTier">): string {
  return [
    LABELS.khoi[g.khoi],
    LABELS.gender[g.gender],
    LABELS.employmentGroup[g.employmentGroup],
    g.legalEntity !== "*" ? LABELS.legalEntity[g.legalEntity] : null,
    g.seniorityTier !== "*" ? LABELS.seniorityTier[g.seniorityTier] : null,
  ].filter(Boolean).join(" · ");
}

/** Kiểm bộ nhóm trước khi lưu. Ném lỗi có tên nhóm để HC sửa đúng chỗ. */
async function validateGroups(groups: PolicyGroupInput[]) {
  const seen = new Set<string>();
  const items = await prisma.uniformItem.findMany({ where: { isActive: true }, select: { id: true } });
  const itemIds = new Set(items.map((i) => i.id));
  for (const g of groups) {
    const label = groupLabel(g);
    const key = groupKey(g);
    if (seen.has(key)) throw new AppError(`Nhóm "${label}" bị lặp`, 400);
    seen.add(key);
    if (g.mode === "TOTAL_CAP" && !(g.maxTotal && g.maxTotal > 0)) throw new AppError(`Nhóm "${label}": chế độ Trần tổng phải có trần tổng > 0`, 400);
    for (const l of g.lines) {
      if (!itemIds.has(l.itemId)) throw new AppError(`Nhóm "${label}": có vật phẩm không tồn tại hoặc đã ngừng dùng`, 400);
      if (!Number.isInteger(l.quantity) || l.quantity < 0 || l.quantity > 99) throw new AppError(`Nhóm "${label}": định mức phải là số nguyên 0–99`, 400);
      if (l.maxPerItem !== null && (!Number.isInteger(l.maxPerItem) || l.maxPerItem < 0 || l.maxPerItem > 99)) {
        throw new AppError(`Nhóm "${label}": trần phụ phải là số nguyên 0–99`, 400);
      }
    }
  }
}

function groupsCreate(groups: PolicyGroupInput[]) {
  return groups.map((g) => ({
    khoi: g.khoi,
    gender: g.gender,
    employmentGroup: g.employmentGroup,
    legalEntity: g.legalEntity,
    seniorityTier: g.seniorityTier,
    mode: g.mode,
    maxTotal: g.mode === "TOTAL_CAP" ? g.maxTotal : null,
    sourceNote: g.sourceNote,
    lines: {
      // Ô trống = không cấp món đó ⇒ không lưu dòng.
      create: g.lines
        .filter((l) => (g.mode === "TOTAL_CAP" ? true : l.quantity > 0))
        .map((l) => ({ itemId: l.itemId, quantity: g.mode === "TOTAL_CAP" ? 0 : l.quantity, maxPerItem: g.mode === "TOTAL_CAP" ? l.maxPerItem : null })),
    },
  }));
}

// ─── Bản nháp ────────────────────────────────────────────────────────────────

/** "Tạo phiên bản mới": sao chép bản đang chạy (hoặc bản chỉ định) thành bản nháp. */
export async function createDraftFrom(sourceId: string | null, actorId: string) {
  const source = sourceId
    ? await prisma.uniformPolicy.findUnique({ where: { id: sourceId }, include: { groups: { include: { lines: true } } } })
    : await prisma.uniformPolicy.findFirst({
        where: { status: "ACTIVE" },
        orderBy: { effectiveFrom: "desc" },
        include: { groups: { include: { lines: true } } },
      });
  const nextFy = currentFiscalYear() + 1;
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  return prisma.uniformPolicy.create({
    data: {
      code: `DRAFT-${stamp}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      name: `Định mức đồng phục từ FY${nextFy}`,
      status: "DRAFT",
      effectiveFrom: fiscalYearRange(nextFy).from,
      sourceDoc: null,
      note: source ? `Sao chép từ "${source.name}"` : null,
      basedOnId: source?.id ?? null,
      createdById: actorId,
      groups: source
        ? {
            create: source.groups.map((g) => ({
              khoi: g.khoi,
              gender: g.gender,
              employmentGroup: g.employmentGroup,
              legalEntity: g.legalEntity,
              seniorityTier: g.seniorityTier,
              mode: g.mode,
              maxTotal: g.maxTotal,
              sourceNote: g.sourceNote,
              lines: { create: g.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity, maxPerItem: l.maxPerItem })) },
            })),
          }
        : undefined,
    },
  });
}

async function mustBeDraft(id: string) {
  const policy = await prisma.uniformPolicy.findUnique({ where: { id } });
  if (!policy) throw new AppError("Không tìm thấy chính sách", 404);
  if (policy.status !== "DRAFT") throw new AppError("Chỉ sửa được bản nháp — muốn đổi định mức hãy tạo phiên bản mới", 409);
  return policy;
}

export async function updateDraft(
  id: string,
  input: { name: string; effectiveFrom: Date; sourceDoc: string | null; note: string | null; groups: PolicyGroupInput[] },
) {
  await mustBeDraft(id);
  await validateGroups(input.groups);
  return prisma.$transaction(async (tx) => {
    await tx.uniformPolicyGroup.deleteMany({ where: { policyId: id } });
    return tx.uniformPolicy.update({
      where: { id },
      data: {
        name: input.name,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: null,
        sourceDoc: input.sourceDoc,
        note: input.note,
        groups: { create: groupsCreate(input.groups) },
      },
    });
  });
}

export async function deleteDraft(id: string) {
  await mustBeDraft(id);
  const atts = await prisma.uniformPolicyAttachment.findMany({ where: { policyId: id } });
  await prisma.uniformPolicy.delete({ where: { id } });
  return atts; // nơi gọi xoá file trên đĩa
}

/**
 * Kích hoạt: bản nháp thành ACTIVE, bản đang chạy trùng thời gian tự đóng vào ngày
 * trước ngày hiệu lực mới. Chặn nếu đã có bản ACTIVE bắt đầu từ/ sau ngày đó (sẽ
 * có hai bản cho cùng một năm).
 */
export async function activateDraft(id: string, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const policy = await tx.uniformPolicy.findUnique({ where: { id }, include: { groups: { include: { lines: true } } } });
    if (!policy) throw new AppError("Không tìm thấy chính sách", 404);
    if (policy.status !== "DRAFT") throw new AppError("Chỉ kích hoạt được bản nháp", 409);
    if (policy.groups.length === 0) throw new AppError("Bản nháp chưa có nhóm định mức nào", 400);
    const empty = policy.groups.find((g) => g.lines.length === 0);
    if (empty) throw new AppError(`Nhóm "${groupLabel(empty as PolicyGroupInput)}" chưa có món nào`, 400);

    const later = await tx.uniformPolicy.findFirst({
      where: { status: "ACTIVE", effectiveFrom: { gte: policy.effectiveFrom } },
      orderBy: { effectiveFrom: "asc" },
    });
    if (later) {
      throw new AppError(
        `Đã có "${later.name}" chạy từ ${later.effectiveFrom.toLocaleDateString("vi-VN", { timeZone: "UTC" })} — ngày hiệu lực của bản mới phải sau ngày đó`,
        409,
      );
    }
    const closeAt = new Date(policy.effectiveFrom.getTime() - 1);
    const closed = await tx.uniformPolicy.updateMany({
      where: { status: "ACTIVE", effectiveFrom: { lt: policy.effectiveFrom }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: policy.effectiveFrom } }] },
      data: { effectiveTo: closeAt },
    });
    const activated = await tx.uniformPolicy.update({
      where: { id },
      data: { status: "ACTIVE", effectiveTo: null, confirmedById: actorId, confirmedAt: new Date() },
    });
    return { policy: activated, closedPrevious: closed.count };
  });
}

// ─── Excel mẫu ───────────────────────────────────────────────────────────────

const FIXED_COLS = ["Khối", "Giới tính", "Nhóm HĐ", "Pháp nhân", "Thâm niên", "Chế độ", "Trần tổng"];

export async function templateSheets(policyId: string | null): Promise<Sheet[]> {
  const items = await prisma.uniformItem.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
  const policy = policyId
    ? await prisma.uniformPolicy.findUnique({ where: { id: policyId }, include: { groups: { include: { lines: true } } } })
    : null;
  const header = [...FIXED_COLS, ...items.map((i) => i.name), "Ghi chú / căn cứ"];
  // Tiêu đề phía trên không ảnh hưởng nhập lại: trình đọc tự tìm dòng bắt đầu bằng "Khối".
  const rows: SheetRow[] = [
    { cells: [], kind: "logo" },
    { cells: [`ĐỊNH MỨC ĐỒNG PHỤC${policy ? ` — ${policy.name.toUpperCase()}` : " — FILE MẪU"}`], kind: "title" },
    { cells: ["Đơn vị: số món cả năm tài chính. Sửa trực tiếp trên bảng rồi tải lên ở trang Định mức → bản nháp → \"Nhập từ Excel\". Xem sheet \"Hướng dẫn\"."], kind: "note" },
    { cells: [] },
    { cells: header, kind: "header" },
  ];
  const groups = policy?.groups ?? [];
  const order = (g: { khoi: string; gender: string; employmentGroup: string }) =>
    `${KHOI.indexOf(g.khoi as never)}${GENDER.indexOf(g.gender as never)}${EMPLOYMENT_GROUP.indexOf(g.employmentGroup as never)}`;
  for (const g of [...groups].sort((a, b) => order(a).localeCompare(order(b)))) {
    const byItem = new Map(g.lines.map((l) => [l.itemId, l]));
    rows.push({
      cells: [
        LABELS.khoi[g.khoi], LABELS.gender[g.gender], LABELS.employmentGroup[g.employmentGroup],
        LABELS.legalEntity[g.legalEntity], LABELS.seniorityTier[g.seniorityTier], LABELS.mode[g.mode],
        g.mode === "TOTAL_CAP" ? g.maxTotal ?? "" : "",
        ...items.map((i) => {
          const l = byItem.get(i.id);
          if (!l) return "";
          if (g.mode === "TOTAL_CAP") return l.maxPerItem ?? "x";
          return l.quantity;
        }),
        g.sourceNote ?? "",
      ],
    });
  }
  const guide: SheetRow[] = [
    { cells: [], kind: "logo" },
    { cells: ["HƯỚNG DẪN ĐIỀN FILE ĐỊNH MỨC ĐỒNG PHỤC"], kind: "title" },
    { cells: ["Mỗi dòng ở sheet \"Định mức\" là một nhóm nhân viên: Khối × Giới tính × Nhóm HĐ (thêm Pháp nhân / Thâm niên nếu văn bản phân biệt)."], kind: "note" },
    { cells: [] },
    { cells: ["Cột", "Giá trị được phép"], kind: "header" },
    { cells: ["Khối", "Văn phòng · Công trường · Mắt Bão"] },
    { cells: ["Giới tính", "Nam · Nữ"] },
    { cells: ["Nhóm HĐ", "Thử việc · Chính thức"] },
    { cells: ["Pháp nhân", "Tất cả · CTD · UNC (để Tất cả nếu không phân biệt)"] },
    { cells: ["Thâm niên", "Tất cả · Dưới 2 năm · Từ 2 năm (để Tất cả nếu không phân biệt)"] },
    { cells: ["Chế độ", "Theo từng món — mỗi món một định mức riêng"] },
    { cells: ["", "Trần tổng — cả năm tối đa N món (cột Trần tổng), mỗi món có thể có trần riêng"] },
    { cells: ["Ô vật phẩm", "Chế độ Theo từng món: số lượng cả năm. Để trống = không cấp món đó."] },
    { cells: ["", "Chế độ Trần tổng: số = trần riêng của món · x = được cấp, không giới hạn riêng · trống = không cấp."] },
    { cells: [] },
    { cells: ["⚠ Không đổi tên cột, không thêm cột vật phẩm lạ. Tải file lên ở trang Định mức → bản nháp → \"Nhập từ Excel\"; hệ thống hiện bản xem trước để kiểm trước khi lưu."], kind: "note" },
  ];
  return [
    { name: "Định mức", rows, colWidths: [14, 10, 12, 10, 12, 14, 10, ...items.map(() => 13), 80], autoFilter: true },
    { name: "Hướng dẫn", rows: guide, colWidths: [16, 90], noFreeze: true },
  ];
}

/** Đọc lưới từ file mẫu. Trả nhóm + lỗi theo từng dòng (dòng Excel thật, 1-based). */
export async function parseTemplateRows(rows: string[][]): Promise<{ groups: PolicyGroupInput[]; errors: string[] }> {
  const items = await prisma.uniformItem.findMany({ where: { isActive: true } });
  const headerIdx = rows.findIndex((r) => norm(r[0] ?? "") === "khối");
  if (headerIdx < 0) return { groups: [], errors: ["Không thấy dòng tiêu đề bắt đầu bằng \"Khối\" — hãy dùng file mẫu tải từ hệ thống"] };
  const header = rows[headerIdx].map((h) => norm(h ?? ""));
  const col = (name: string) => header.indexOf(norm(name));
  const missing = FIXED_COLS.filter((c) => col(c) < 0);
  if (missing.length) return { groups: [], errors: [`Thiếu cột: ${missing.join(", ")}`] };

  const errors: string[] = [];
  const itemCols: { itemId: string; idx: number }[] = [];
  header.forEach((h, idx) => {
    if (idx < FIXED_COLS.length || !h || h.startsWith("ghi chú")) return;
    const item = items.find((i) => norm(i.name) === h || norm(i.code) === h);
    if (item) itemCols.push({ itemId: item.id, idx });
    else errors.push(`Cột "${rows[headerIdx][idx]}" không khớp vật phẩm nào đang dùng`);
  });
  const noteIdx = header.findIndex((h) => h.startsWith("ghi chú"));

  const groups: PolicyGroupInput[] = [];
  rows.slice(headerIdx + 1).forEach((r, i) => {
    const line = headerIdx + i + 2;
    if (!r || r.every((c) => !c?.trim())) return;
    const get = (name: string) => r[col(name)] ?? "";
    const khoi = codeOf(LABELS.khoi, get("Khối"));
    const gender = codeOf(LABELS.gender, get("Giới tính"));
    const emp = codeOf(LABELS.employmentGroup, get("Nhóm HĐ"));
    const legal = codeOf(LABELS.legalEntity, get("Pháp nhân"), "*");
    const tier = codeOf(LABELS.seniorityTier, get("Thâm niên"), "*");
    const mode = codeOf(LABELS.mode, get("Chế độ"), "FIXED_PER_ITEM");
    const bad = [
      !khoi && `Khối "${get("Khối")}"`, !gender && `Giới tính "${get("Giới tính")}"`, !emp && `Nhóm HĐ "${get("Nhóm HĐ")}"`,
      !legal && `Pháp nhân "${get("Pháp nhân")}"`, !tier && `Thâm niên "${get("Thâm niên")}"`, !mode && `Chế độ "${get("Chế độ")}"`,
    ].filter(Boolean);
    if (bad.length) return void errors.push(`Dòng ${line}: không nhận ra ${bad.join(", ")}`);
    const totalRaw = get("Trần tổng").trim();
    const maxTotal = totalRaw ? Number(totalRaw) : null;
    if (mode === "TOTAL_CAP" && !(maxTotal && Number.isInteger(maxTotal) && maxTotal > 0)) return void errors.push(`Dòng ${line}: chế độ Trần tổng phải có số ở cột Trần tổng`);
    const lines: PolicyLineInput[] = [];
    for (const c of itemCols) {
      const v = (r[c.idx] ?? "").trim().toLowerCase();
      if (!v) continue;
      if (mode === "TOTAL_CAP") {
        if (v === "x") lines.push({ itemId: c.itemId, quantity: 0, maxPerItem: null });
        else if (/^\d+$/.test(v)) lines.push({ itemId: c.itemId, quantity: 0, maxPerItem: Number(v) });
        else errors.push(`Dòng ${line}: ô "${rows[headerIdx][c.idx]}" phải là số hoặc x`);
      } else if (/^\d+$/.test(v)) {
        if (Number(v) > 0) lines.push({ itemId: c.itemId, quantity: Number(v), maxPerItem: null });
      } else errors.push(`Dòng ${line}: ô "${rows[headerIdx][c.idx]}" phải là số`);
    }
    groups.push({
      khoi: khoi as PolicyGroupInput["khoi"], gender: gender as PolicyGroupInput["gender"],
      employmentGroup: emp as PolicyGroupInput["employmentGroup"], legalEntity: legal as PolicyGroupInput["legalEntity"],
      seniorityTier: tier as PolicyGroupInput["seniorityTier"], mode: mode as PolicyGroupInput["mode"],
      maxTotal: mode === "TOTAL_CAP" ? maxTotal : null,
      sourceNote: noteIdx >= 0 ? (r[noteIdx] ?? "").trim() || null : null,
      lines,
    });
  });
  const seen = new Set<string>();
  for (const g of groups) {
    const k = groupKey(g);
    if (seen.has(k)) errors.push(`Nhóm "${groupLabel(g)}" xuất hiện hai lần`);
    seen.add(k);
  }
  if (!groups.length && !errors.length) errors.push("File không có dòng định mức nào");
  return { groups, errors };
}

// ─── Văn bản căn cứ → chữ → AI gợi ý ─────────────────────────────────────────

const esmImport = new Function("s", "return import(s)") as (s: string) => Promise<any>;

/** Lấy chữ từ PDF / Word (.docx) / Excel / text — để AI đọc. */
export async function extractText(buf: Buffer, mimeType: string, fileName: string): Promise<string> {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (mimeType === "application/pdf" || ext === "pdf") {
    const { extractText: pdfText, getDocumentProxy } = await esmImport("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await pdfText(pdf, { mergePages: true });
    return String(text);
  }
  if (ext === "docx" || mimeType.includes("wordprocessingml")) {
    const mammoth = require("mammoth");
    const { value } = await mammoth.extractRawText({ buffer: buf });
    return String(value);
  }
  if (ext === "xlsx") {
    const { readXlsxSheet } = await import("../lib/xlsx-lite");
    const { rows } = await readXlsxSheet(buf);
    return rows.map((r) => r.join(" | ")).join("\n");
  }
  if (ext === "txt" || mimeType.startsWith("text/")) return buf.toString("utf8");
  throw new AppError("AI chỉ đọc được PDF, Word (.docx), Excel (.xlsx) hoặc .txt", 400);
}

export function isAiConfigured(): boolean {
  return !!process.env.AI_API_BASE_URL && !!process.env.AI_API_KEY;
}

/**
 * AI đọc văn bản chính sách → GỢI Ý nhóm định mức. Kết quả chỉ để điền sẵn lưới;
 * người vẫn phải kiểm từng ô rồi mới lưu. Số AI trả về đi qua đúng bộ kiểm như Excel.
 */
export async function suggestFromText(text: string): Promise<{ groups: PolicyGroupInput[]; warnings: string[]; excerptChars: number }> {
  if (!isAiConfigured()) throw new AppError("Chưa cấu hình AI (AI_API_BASE_URL / AI_API_KEY) — hãy nhập qua lưới hoặc file Excel mẫu", 503);
  const items = await prisma.uniformItem.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
  const clipped = text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").slice(0, 24000);

  const system = `Bạn đọc văn bản chính sách cấp phát đồng phục của công ty xây dựng và chuyển thành bảng định mức cả năm.
Trả về DUY NHẤT một JSON: {"groups":[...],"warnings":[...]}
Mỗi group: {"khoi":"VP|SITE|MAT_BAO","gender":"NAM|NU","employmentGroup":"THU_VIEC|CHINH_THUC","legalEntity":"*|CTD|UNC","seniorityTier":"*|LT_2Y|GTE_2Y","mode":"FIXED_PER_ITEM|TOTAL_CAP","maxTotal":số hoặc null,"sourceNote":"trích câu gốc ngắn làm căn cứ","lines":[{"item":"tên vật phẩm đúng như danh sách","quantity":số,"maxPerItem":số hoặc null}]}
- VP = khối văn phòng, SITE = công trường, MAT_BAO = nhân sự thuê ngoài Mắt Bão.
- FIXED_PER_ITEM: mỗi món một số lượng cả năm (quantity). TOTAL_CAP: văn bản ghi tổng tối đa N áo cho nhiều loại ⇒ maxTotal = N, maxPerItem = trần riêng từng món nếu có, quantity = 0.
- Chỉ dùng các vật phẩm: ${items.map((i) => i.name).join(", ")}. Món khác trong văn bản bỏ qua và ghi vào warnings.
- Văn bản không nói rõ ⇒ KHÔNG đoán, ghi vào warnings. legalEntity/seniorityTier để "*" nếu văn bản không phân biệt.`;

  const res = await fetch(`${process.env.AI_API_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.AI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.AI_MODEL ?? "claude-haiku-4-5-20251001",
      max_tokens: 4000,
      messages: [{ role: "system", content: system }, { role: "user", content: clipped }],
    }),
    signal: AbortSignal.timeout(90_000),
  }).catch((err) => {
    logger.warn({ err }, "[Uniform] AI đọc văn bản chính sách thất bại");
    throw new AppError("Không gọi được dịch vụ AI — thử lại sau hoặc nhập qua Excel", 502);
  });
  if (!res.ok) throw new AppError(`Dịch vụ AI báo lỗi ${res.status}`, 502);
  const body = (await res.json().catch(() => ({}))) as { choices?: { message?: { content?: string } }[] };
  const raw = body.choices?.[0]?.message?.content ?? "";
  const json = raw.match(/\{[\s\S]*\}/)?.[0];
  let parsed: { groups?: unknown[]; warnings?: unknown[] } = {};
  try {
    parsed = json ? JSON.parse(json) : {};
  } catch {
    throw new AppError("AI trả kết quả không đọc được — thử lại hoặc nhập qua Excel", 502);
  }

  // Ép kết quả AI qua cùng bộ quy tắc như file Excel — giá trị lạ bị loại, ghi cảnh báo.
  const warnings = (parsed.warnings ?? []).map(String).slice(0, 30);
  const groups: PolicyGroupInput[] = [];
  for (const g of (parsed.groups ?? []) as Record<string, unknown>[]) {
    const pick = <T extends readonly string[]>(set: T, v: unknown, fb?: T[number]) => (set.includes(String(v) as T[number]) ? (String(v) as T[number]) : fb);
    const khoi = pick(KHOI, g.khoi), gender = pick(GENDER, g.gender), emp = pick(EMPLOYMENT_GROUP, g.employmentGroup);
    if (!khoi || !gender || !emp) { warnings.push(`Bỏ một nhóm AI trả về vì thiếu khối / giới tính / nhóm HĐ`); continue; }
    const mode = pick(POLICY_MODE, g.mode, "FIXED_PER_ITEM")!;
    const lines: PolicyLineInput[] = [];
    for (const l of (Array.isArray(g.lines) ? g.lines : []) as Record<string, unknown>[]) {
      const item = items.find((i) => norm(i.name) === norm(String(l.item ?? "")));
      if (!item) { warnings.push(`Bỏ vật phẩm "${String(l.item)}" — không có trong danh mục`); continue; }
      const rawQ = Math.round(Number(l.quantity) || 0);
      if (rawQ > 99 || rawQ < 0) warnings.push(`${item.name} (${khoi}/${gender}/${emp}): AI đọc ra ${rawQ} — ngoài khoảng 0–99, đã đặt ${Math.max(0, Math.min(99, rawQ))}, cần kiểm lại`);
      const q = Math.max(0, Math.min(99, rawQ));
      const m = l.maxPerItem === null || l.maxPerItem === undefined ? null : Math.max(0, Math.min(99, Math.round(Number(l.maxPerItem) || 0)));
      lines.push({ itemId: item.id, quantity: mode === "TOTAL_CAP" ? 0 : q, maxPerItem: mode === "TOTAL_CAP" ? m : null });
    }
    const maxTotal = mode === "TOTAL_CAP" ? Math.max(0, Math.min(99, Math.round(Number(g.maxTotal) || 0))) || null : null;
    groups.push({
      khoi, gender, employmentGroup: emp,
      legalEntity: pick(LEGAL_ENTITY, g.legalEntity, "*")!, seniorityTier: pick(SENIORITY_TIER, g.seniorityTier, "*")!,
      mode, maxTotal, sourceNote: g.sourceNote ? String(g.sourceNote).slice(0, 500) : null, lines,
    });
  }
  if (!groups.length) warnings.push("AI không tìm ra nhóm định mức nào trong văn bản");
  return { groups, warnings, excerptChars: clipped.length };
}

export type PolicyWithGroupsForEdit = Prisma.UniformPolicyGetPayload<{ include: { groups: { include: { lines: true } }; attachments: true } }>;
