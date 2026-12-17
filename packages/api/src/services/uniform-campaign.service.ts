/**
 * CHIẾN DỊCH ĐỒNG PHỤC — nghiệp vụ (Thy 03–04/11/2026).
 *
 * Luồng: HC tạo (DRAFT) → Mở đăng ký (OPEN: chụp danh sách đơn vị, email thư ký) → thư ký chọn
 * form + size từng người, Gửi HC → HC chốt / trả lại từng đơn vị → Khoá sổ (CLOSED: đơn vị chưa gửi
 * thành "Không gửi kịp") → Tổng hợp + dự phòng + 2 file Excel → ghi nhận đặt NCC (ORDERED).
 *
 * ĐƠN VỊ: mỗi thư ký đồng phục (vai trò SECRETARY, kể cả mail nhóm) là MỘT đơn vị, gồm nhân sự trong
 * phạm vi của họ. Nhân sự chưa thư ký nào phụ trách gom thành đơn vị "chưa có thư ký": công trường theo
 * khoá dự án (CTD|…), phòng ban theo đơn vị Workday. Phạm vi chụp lại lúc mở (orgIds / deptNames).
 * Một người nằm trong 2 phạm vi ⇒ ai lưu trước giữ (unique chiến dịch × người × món).
 */
import { Prisma } from "@prisma/client";
import { randomBytes } from "crypto";
import { prisma } from "../lib/prisma";
import { AppError } from "../lib/app-error";
import { loadUniformActor } from "../middleware/uniform-auth";
import { canViewAsHc, isUniformHc, type UniformActor } from "../lib/uniform-authz";
import { UNIFORM_ROLE } from "../lib/uniform-constants";
import { projectKeyOf } from "../lib/uniform-project";
import { transferDateOf } from "../lib/uniform-transfer";
import { regionFromProvinceCode } from "../lib/uniform-region";
import { employmentGroupFrom } from "./uniform-employee.service";
import { canonicalSiteResolver,
  CAMPAIGN_STATUS, UNIT_STATUS, campaignCode, canSecretaryEdit, defaultForm, effectiveDeadline,
  formsOf, isPastDeadline, qtyOf, tally, validateChoice, SIZE_KIND, PRESET_SIZES, docCode,
} from "../lib/uniform-campaign";
import { swapsOf } from "./uniform-campaign-stock.service";
import {
  notifyCampaignOpened, notifyUnitSent, notifyUnitApproved, notifyUnitReturned, notifyRemind,
  notifyDeadlineChanged, notifyCampaignClosed, notifySecretaryAssigned,
} from "../lib/uniform-campaign-notify";
import { unitReviewInfo, workdayLabels } from "./uniform-campaign-review.service";

type Tx = Prisma.TransactionClient;

// ─── Người dùng ──────────────────────────────────────────────────────────────

/** Đọc bằng CÙNG client (tx) — gọi prisma ngoài giao dịch khi pool chỉ 1 kết nối (pgbouncer dev) sẽ chờ nhau tới hết giờ. */
async function actorName(userId: string, db: Tx | typeof prisma = prisma): Promise<string> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { name: true } });
  return u?.name ?? "";
}

async function logEvent(tx: Tx | typeof prisma, campaignId: string, type: string, actor: UniformActor | null, extra: { unitId?: string | null; note?: string | null; data?: unknown } = {}) {
  await tx.uniformCampaignEvent.create({
    data: {
      campaignId, type, unitId: extra.unitId ?? null, note: extra.note ?? null,
      data: (extra.data ?? undefined) as Prisma.InputJsonValue | undefined,
      actorId: actor?.userId ?? null, actorName: actor ? await actorName(actor.userId, tx) : "Hệ thống",
    },
  });
}

/** Đơn vị này có thuộc người đang thao tác không (chính họ hoặc mail nhóm của họ). */
export function ownsUnit(actor: UniformActor, unit: { secretaryUserId: string | null; coSecretaryIds?: string[] }): boolean {
  const owners = [unit.secretaryUserId, ...(unit.coSecretaryIds ?? [])].filter(Boolean) as string[];
  const me = [actor.userId, ...(actor.peerUserIds ?? [])];
  return owners.some((id) => me.includes(id));
}

const isMine = (u: { secretaryUserId: string | null; coSecretaryIds: string[] }, ids: string[]) =>
  (!!u.secretaryUserId && ids.includes(u.secretaryUserId)) || u.coSecretaryIds.some((x) => ids.includes(x));

function requireHcActor(actor: UniformActor) {
  if (!isUniformHc(actor)) throw new AppError("Chỉ Hành chính làm được thao tác này", 403);
}

// ─── Món + kiểm dữ liệu chiến dịch ───────────────────────────────────────────

export interface CampaignItemInput {
  name: string;
  sizeKind: string;
  sizesNam?: string[];
  sizesNu?: string[];
  sizesUni?: string[];
  allowExtra?: boolean;
  maxExtra?: number;
}
export interface CampaignInput {
  name: string;
  note?: string | null;
  deadline: string; // yyyy-mm-dd
  includeSite?: boolean;
  includeOffice?: boolean;
  allowExternal?: boolean;
  /** Ngày đặt hàng NCC dự kiến (yyyy-mm-dd) + cho bổ sung người mới khi rà soát (Thy 20/11/2026). */
  orderDate?: string | null;
  allowNewHires?: boolean;
  chartMode?: string;
  /** Rỗng / không gửi = tất cả đơn vị. */
  unitKeys?: string[];
  /** Tiêu chí lọc (Thy 09/11/2026): cấp quản lý L…, loại nhân viên, ngày vào làm (yyyy-mm-dd). */
  levelMin?: number | null;
  levelMax?: number | null;
  workerTypes?: string[];
  hiredFrom?: string | null;
  hiredTo?: string | null;
  tenureValue?: number | null;
  tenureUnit?: string | null;
  tenureCutoff?: string | null;
  items: CampaignItemInput[];
}

/** Tiêu chí lọc người nhận — lưu trên chiến dịch, áp ở MỌI chỗ tính danh sách (xem trước, mở, trang thư ký). */
export interface Criteria {
  levelMin?: number | null;
  levelMax?: number | null;
  workerTypes?: string[];
  hiredFrom?: Date | null;
  hiredTo?: Date | null;
  tenureValue?: number | null;
  tenureUnit?: string | null;
  tenureCutoff?: Date | null;
}

/** Đọc + kiểm tiêu chí từ input (body tạo/sửa hoặc query xem trước). */
export function parseCriteria(input: { levelMin?: unknown; levelMax?: unknown; workerTypes?: unknown; hiredFrom?: unknown; hiredTo?: unknown; tenureValue?: unknown; tenureUnit?: unknown; tenureCutoff?: unknown }) {
  const lv = (v: unknown, label: string) => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 20) throw new AppError(`${label} không hợp lệ`, 400);
    return n;
  };
  const levelMin = lv(input.levelMin, "Cấp quản lý từ");
  const levelMax = lv(input.levelMax, "Cấp quản lý đến");
  if (levelMin && levelMax && levelMin > levelMax) throw new AppError("Cấp quản lý: “từ” lớn hơn “đến”", 400);
  const hiredFrom = input.hiredFrom ? parseDay(String(input.hiredFrom)) : null;
  const hiredTo = input.hiredTo ? parseDay(String(input.hiredTo)) : null;
  if (hiredFrom && hiredTo && hiredFrom > hiredTo) throw new AppError("Ngày vào làm: “từ ngày” sau “đến ngày”", 400);
  const workerTypes = Array.isArray(input.workerTypes)
    ? [...new Set(input.workerTypes.map((t) => String(t).trim()).filter(Boolean))].slice(0, 20)
    : [];
  // Số tháng làm việc (Thy 19/11/2026): số dương, cho phần lẻ tới 2 chữ số (5.8 = 5 tháng 24 ngày). Không làm tròn.
  let tenureValue: number | null = null;
  let tenureUnit: string | null = null;
  if (input.tenureValue !== null && input.tenureValue !== undefined && input.tenureValue !== "") {
    const n = Number(String(input.tenureValue).replace(",", "."));
    if (!Number.isFinite(n) || n <= 0 || n > 600 || Math.abs(Math.round(n * 100) - n * 100) > 1e-6) throw new AppError("Số tháng làm việc không hợp lệ (vd 6 hoặc 5.8)", 400);
    tenureValue = n;
    tenureUnit = "MONTH";
  }
  const tenureCutoff = input.tenureCutoff ? parseDay(String(input.tenureCutoff)) : null;
  return { levelMin, levelMax, workerTypes, hiredFrom, hiredTo, tenureValue, tenureUnit, tenureCutoff };
}

/** "L5" → 5. */
const levelNum = (s: string | null) => {
  const m = /^L(\d+)$/i.exec(s ?? "");
  return m ? Number(m[1]) : null;
};
/** Nhãn loại nhân viên — trống trên Workday gom thành "(Chưa có)". */
export const NO_TYPE = "(Chưa có)";
const typeOf = (e: { workerType: string | null }) => e.workerType?.trim() || NO_TYPE;
/** Ngày vào làm: ngày vào ĐẦU TIÊN (chuyển công ty không tính là người mới), thiếu thì Hire_Date. */
const hireOf = (e: { originalHireDate: Date | null; dateEmployment: Date | null }) => e.originalHireDate ?? e.dateEmployment;

/**
 * NHÓM NHÂN VIÊN (Thy 18/11/2026): Thử việc · Chính thức · Intern · Cố vấn. Intern / Cố vấn theo loại nhân viên Workday;
 * còn lại theo ngày lên chính thức — cùng cách tính với hồ sơ đồng phục (chuyển công ty ⇒ chính thức).
 */
export const STAFF_GROUPS = ["THU_VIEC", "CHINH_THUC", "INTERN", "CO_VAN"] as const;
export type StaffGroup = (typeof STAFF_GROUPS)[number];
export const TENURE_UNITS = ["WEEK", "MONTH", "YEAR"] as const;
const groupOf = (
  e: { workerType: string | null; officialDate: Date | null; dateEmployment: Date | null; originalHireDate: Date | null },
  now: Date,
): StaffGroup => {
  const t = (e.workerType ?? "").trim().toLowerCase();
  if (t === "intern") return "INTERN";
  if (t === "consultant") return "CO_VAN";
  if (transferDateOf(e)) return "CHINH_THUC";
  return employmentGroupFrom(e.officialDate, now) === "THU_VIEC" ? "THU_VIEC" : "CHINH_THUC";
};
/**
 * Ngày đủ thâm niên: ngày vào làm + N tuần / tháng / năm. Tháng có phần lẻ (Thy 19/11/2026): phần lẻ × 30 ngày,
 * làm tròn lên một ngày — 5.8 tháng = 5 tháng + 24 ngày. Không làm tròn số tháng (5.8 không thành 6).
 */
export function tenureReached(hire: Date, value: number, unit: string): Date {
  const d = new Date(hire);
  if (unit === "WEEK") d.setUTCDate(d.getUTCDate() + Math.ceil(7 * value));
  else if (unit === "YEAR") d.setUTCFullYear(d.getUTCFullYear() + value);
  else {
    const whole = Math.floor(value);
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + whole);
    // Ngày 31 + 1 tháng ⇒ ngày cuối tháng sau (không nhảy sang tháng kế).
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
    const frac = value - whole;
    if (frac > 1e-9) d.setUTCDate(d.getUTCDate() + Math.ceil(Math.round(frac * 100) * 30 / 100));
  }
  return d;
}

const cleanSizes = (xs: unknown): string[] =>
  Array.isArray(xs) ? [...new Set(xs.map((x) => String(x).trim().toUpperCase()).filter(Boolean))].slice(0, 20) : [];

function parseDay(s: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s ?? "")) throw new AppError("Ngày không hợp lệ", 400);
  return new Date(`${s}T00:00:00.000Z`);
}

function normalizeItems(items: CampaignItemInput[]) {
  if (!Array.isArray(items) || items.length === 0) throw new AppError("Cần ít nhất một món", 400);
  if (items.length > 10) throw new AppError("Tối đa 10 món", 400);
  return items.map((it, i) => {
    const name = String(it.name ?? "").trim().slice(0, 120);
    if (!name) throw new AppError(`Món ${i + 1} chưa có tên`, 400);
    const sizeKind = SIZE_KIND.includes(it.sizeKind as never) ? it.sizeKind : "SPLIT";
    const row = {
      name, sizeKind, sortOrder: i,
      sizesNam: sizeKind === "SPLIT" || sizeKind === "MALE" ? cleanSizes(it.sizesNam) : [],
      sizesNu: sizeKind === "SPLIT" || sizeKind === "FEMALE" ? cleanSizes(it.sizesNu) : [],
      sizesUni: sizeKind === "UNISEX" ? cleanSizes(it.sizesUni) : [],
      allowExtra: !!it.allowExtra,
      maxExtra: Math.min(10, Math.max(2, Number(it.maxExtra) || 2)),
    };
    for (const f of formsOf(row)) {
      const list = f === "NAM" ? row.sizesNam : f === "NU" ? row.sizesNu : row.sizesUni;
      if (list.length === 0) throw new AppError(`${name}: chưa bật size nào cho form ${f === "NAM" ? "nam" : f === "NU" ? "nữ" : "unisex"}`, 400);
    }
    return row;
  });
}

function campaignFields(input: CampaignInput) {
  const name = String(input.name ?? "").trim().slice(0, 200);
  if (!name) throw new AppError("Chưa nhập tên kế hoạch", 400);
  if (!input.includeSite && !input.includeOffice) throw new AppError("Chọn ít nhất Công trường hoặc Khối văn phòng", 400);
  return {
    name,
    note: input.note ? String(input.note).trim().slice(0, 2000) : null,
    deadline: parseDay(input.deadline),
    includeSite: input.includeSite !== false,
    includeOffice: input.includeOffice !== false,
    allowExternal: !!input.allowExternal,
    orderDate: input.orderDate ? parseDay(String(input.orderDate)) : null,
    allowNewHires: !!input.allowNewHires,
    // IN_SAMPLE = bảng size nằm chung file mẫu áo (Thy 04/11).
    chartMode: input.chartMode === "SPLIT" || input.chartMode === "IN_SAMPLE" ? input.chartMode : "ONE",
    unitKeys: Array.isArray(input.unitKeys) ? [...new Set(input.unitKeys.map((k) => String(k).trim()).filter(Boolean))].slice(0, 1000) : [],
    ...parseCriteria(input),
  };
}

export async function createCampaign(input: CampaignInput, actor: UniformActor) {
  requireHcActor(actor);
  const fields = campaignFields(input);
  // Hạn đăng ký không được trước hôm nay (Thy 19/11/2026).
  if (isPastDeadline(fields.deadline, new Date())) throw new AppError("Hạn đăng ký phải từ hôm nay trở đi", 400);
  const items = normalizeItems(input.items);
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const prefix = campaignCode(now, 0).slice(0, 8); // "CD-YYMM-"
    const last = await tx.uniformCampaign.findFirst({ where: { code: { startsWith: prefix } }, orderBy: { code: "desc" }, select: { code: true } });
    const seq = last ? Number(last.code.slice(8)) + 1 : 1;
    const c = await tx.uniformCampaign.create({
      data: { ...fields, code: campaignCode(now, seq), createdById: actor.userId, items: { create: items } },
    });
    await logEvent(tx, c.id, "CREATE", actor);
    return c;
  });
}

/** Sửa chiến dịch. Đang nháp: sửa hết. Đã mở: chỉ tên, ghi chú, thêm size (không đổi món / kiểu size). */
export async function updateCampaign(id: string, input: CampaignInput, actor: UniformActor) {
  requireHcActor(actor);
  const c = await prisma.uniformCampaign.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" } } } });
  if (!c) throw new AppError("Không tìm thấy kế hoạch", 404);
  const fields = campaignFields(input);
  if (c.status === CAMPAIGN_STATUS.DRAFT) {
    // Đổi hạn sang ngày đã qua thì chặn; giữ nguyên hạn cũ (nháp tạo từ trước) vẫn lưu được — tới lúc mở sẽ bị nhắc đổi hạn.
    if (fields.deadline.getTime() !== c.deadline.getTime() && isPastDeadline(fields.deadline, new Date()))
      throw new AppError("Hạn đăng ký phải từ hôm nay trở đi", 400);
    const items = normalizeItems(input.items);
    return prisma.$transaction(async (tx) => {
      await tx.uniformCampaignItem.deleteMany({ where: { campaignId: id } });
      return tx.uniformCampaign.update({ where: { id }, data: { ...fields, items: { create: items } } });
    });
  }
  if (c.status !== CAMPAIGN_STATUS.OPEN) throw new AppError("Kế hoạch đã khoá sổ, không sửa được", 400);
  // Đã mở: giữ món / kiểu size; chỉ cho THÊM size (không bớt — thư ký có thể đã chọn).
  const incoming = normalizeItems(input.items);
  if (incoming.length !== c.items.length) throw new AppError("Sau khi mở không thêm / bớt món được", 400);
  return prisma.$transaction(async (tx) => {
    for (let i = 0; i < c.items.length; i++) {
      const old = c.items[i], nu = incoming[i];
      if (old.sizeKind !== nu.sizeKind) throw new AppError(`${old.name}: sau khi mở không đổi kiểu size được`, 400);
      const merge = (a: string[], b: string[]) => [...new Set([...a, ...b])];
      await tx.uniformCampaignItem.update({
        where: { id: old.id },
        data: { name: nu.name, sizesNam: merge(old.sizesNam, nu.sizesNam), sizesNu: merge(old.sizesNu, nu.sizesNu), sizesUni: merge(old.sizesUni, nu.sizesUni) },
      });
    }
    return tx.uniformCampaign.update({ where: { id }, data: { name: fields.name, note: fields.note, orderDate: fields.orderDate, allowNewHires: fields.allowNewHires } });
  });
}

/**
 * Xoá chiến dịch (Thy 04/11): chỉ khi còn Nháp hoặc Đang đăng ký — đã khoá sổ / đặt NCC thì số liệu đã
 * dùng để đặt hàng, không xoá. Xoá hẳn cả đơn vị, size đã chọn, file (cascade). Không gửi email.
 * Trả tên file trên đĩa để route xoá file.
 */
/**
 * Đổi "Ngày đặt hàng" + "Cho thư ký bổ sung người mới" ở MỌI giai đoạn (Thy 20/11/2026): sếp duyệt cho người mới
 * đăng ký thì HC bật lên rồi mở rà soát — người mới chọn size ngay trong kế hoạch này, không tách kế hoạch thứ hai.
 */
export async function updateNewHireSettings(id: string, input: { allowNewHires?: unknown; orderDate?: unknown }, actor: UniformActor) {
  requireHcActor(actor);
  const c = await prisma.uniformCampaign.findUnique({ where: { id }, select: { status: true, allowNewHires: true, orderDate: true } });
  if (!c) throw new AppError("Không tìm thấy kế hoạch", 404);
  if (c.status === CAMPAIGN_STATUS.CANCELLED) throw new AppError("Kế hoạch đã huỷ", 400);
  const data: { allowNewHires?: boolean; orderDate?: Date | null } = {};
  if (input.allowNewHires !== undefined) data.allowNewHires = !!input.allowNewHires;
  if (input.orderDate !== undefined) data.orderDate = input.orderDate ? parseDay(String(input.orderDate)) : null;
  const updated = await prisma.uniformCampaign.update({ where: { id }, data, select: { allowNewHires: true, orderDate: true } });
  const note = [
    data.allowNewHires === undefined ? "" : data.allowNewHires ? "Cho thư ký bổ sung người mới" : "Không cho bổ sung người mới",
    data.orderDate === undefined ? "" : `Ngày đặt hàng: ${data.orderDate ? data.orderDate.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "bỏ trống"}`,
  ].filter(Boolean).join(" · ");
  await logEvent(prisma, id, "NEW_HIRES", actor, { note });
  return updated;
}

export async function deleteCampaign(id: string, actor: UniformActor) {
  requireHcActor(actor);
  const c = await prisma.uniformCampaign.findUnique({ where: { id }, include: { files: { select: { storedName: true } }, _count: { select: { docs: true } } } });
  if (!c) throw new AppError("Không tìm thấy kế hoạch", 404);
  if (c.status !== CAMPAIGN_STATUS.DRAFT && c.status !== CAMPAIGN_STATUS.OPEN) throw new AppError("Kế hoạch đã khoá sổ — không xoá được", 400);
  if (c._count.docs > 0) throw new AppError("Kế hoạch đã có phiếu nhập / xuất — không xoá được", 400);
  await prisma.uniformCampaign.delete({ where: { id } });
  return { storedNames: c.files.map((f) => f.storedName), code: c.code };
}

/** Số liệu cho hộp xác nhận xoá. */
export async function previewDelete(id: string, actor: UniformActor) {
  requireHcActor(actor);
  const c = await prisma.uniformCampaign.findUnique({ where: { id }, select: { code: true, name: true, status: true } });
  if (!c) throw new AppError("Không tìm thấy kế hoạch", 404);
  const [units, sent, people] = await Promise.all([
    prisma.uniformCampaignUnit.count({ where: { campaignId: id } }),
    prisma.uniformCampaignUnit.count({ where: { campaignId: id, status: { in: [UNIT_STATUS.SENT, UNIT_STATUS.APPROVED] } } }),
    prisma.uniformCampaignEntry.findMany({ where: { campaignId: id }, select: { employeeKey: true }, distinct: ["employeeKey"] }),
  ]);
  return { ...c, units, sent, people: people.length };
}

// ─── Đơn vị ──────────────────────────────────────────────────────────────────

interface ActiveEmployee {
  id: string; code: string | null; name: string; gender: string | null; department: string | null;
  orgStructureId: string | null; businessEmail: string | null; workerType: string | null; dateQuit: Date | null;
  dateEmployment: Date | null; originalHireDate: Date | null; employeeLevel: string | null;
  officialDate: Date | null; workProvinceCode: string | null; workProvince: string | null;
}

const NAME_TITLE = (s: string) => s.toLowerCase().replace(/(^|\s|\()\p{L}/gu, (m) => m.toUpperCase());

/** Nhân sự đang làm (không gồm thực tập) + bảng đơn vị, lọc theo khối chiến dịch. */
async function loadWorkforce(campaign: { includeSite: boolean; includeOffice: boolean } & Criteria, now = new Date()) {
  const [emps, orgs] = await Promise.all([
    prisma.assetEmployee.findMany({
      // Đọc cả Intern để đếm; chỉ GIỮ khi HC tick nhóm Intern (18/11/2026) — trước đây luôn loại.
      where: { OR: [{ dateQuit: null }, { dateQuit: { gt: now } }] },
      select: { id: true, code: true, name: true, gender: true, department: true, orgStructureId: true, businessEmail: true, workerType: true, dateQuit: true, dateEmployment: true, originalHireDate: true, officialDate: true, employeeLevel: true, workProvinceCode: true, workProvince: true },
    }),
    prisma.assetOrg.findMany({ select: { id: true, name: true, dept: true } }),
  ]);
  const orgById = new Map(orgs.map((o) => [o.id, o]));
  // Phòng ban khối văn phòng = đơn vị Workday cấp cao nhất trong nhánh tên "A|B|C" (giống trang Phân quyền:
  // gán admin phòng ban "A" là gồm luôn tổ con "A|…"). Tổ con chưa có admin gộp về phòng ban gốc.
  const deptByName = new Map(orgs.filter((o) => o.dept).map((o) => [o.name.toUpperCase(), o]));
  const deptRoot = new Map<string, { id: string; name: string }>();
  for (const o of orgs) {
    if (!o.dept) continue;
    const parts = o.name.split("|");
    let root: { id: string; name: string } = o;
    for (let k = 1; k <= parts.length; k++) {
      const hit = deptByName.get(parts.slice(0, k).join("|").toUpperCase());
      if (hit) { root = hit; break; }
    }
    deptRoot.set(o.id, root);
  }
  const inBlock = emps.filter((e) => {
    const org = e.orgStructureId ? orgById.get(e.orgStructureId) : undefined;
    if (!org) return false;
    return org.dept ? campaign.includeOffice : campaign.includeSite;
  });
  // Tiêu chí (Thy 09/11/2026). Có giới hạn mà người đó THIẾU dữ liệu (chưa có cấp / ngày vào làm) ⇒ loại,
  // và đếm riêng để HC biết (facets.noLevel / noHire).
  const { levelMin, levelMax, hiredFrom, hiredTo, tenureValue, tenureUnit, tenureCutoff: cutoff } = campaign;
  // Ngày giới hạn (Thy 19/11/2026): tính thâm niên tới ngày này; trống = hôm nay.
  const tenureCutoff = cutoff ?? null;
  // workerTypes: mã nhóm mới (THU_VIEC…) ⇒ lọc theo nhóm; giá trị cũ (nhãn Workday) ⇒ lọc theo loại như trước.
  const raw = campaign.workerTypes ?? [];
  const groups = new Set(raw.filter((t) => (STAFF_GROUPS as readonly string[]).includes(t)));
  const types = new Set(raw.filter((t) => !(STAFF_GROUPS as readonly string[]).includes(t)));
  // Mỗi tiêu chí một phép thử — để đếm số cạnh từng ô THEO CÁC TIÊU CHÍ CÒN LẠI (Thy 18/11/2026: ô Chính thức ghi 3770
  // trong khi đã chọn L5–L8 làm HC tưởng kết quả là 3770).
  type E = (typeof inBlock)[number];
  const passGroup = (e: E) => { const g = groupOf(e, now); return groups.size ? groups.has(g) : g !== "INTERN"; };
  const passLevel = (e: E) => {
    if (!levelMin && !levelMax) return true;
    const n = levelNum(e.employeeLevel);
    return !(n === null || (levelMin && n < levelMin) || (levelMax && n > levelMax));
  };
  const passOther = (e: E) => {
    if (tenureValue || tenureCutoff) {
      const h = hireOf(e);
      if (!h) return false;
      // Ngày giới hạn tính TRỌN ngày (vào 01/07, giới hạn 31/12 ⇒ đủ 6 tháng): ngày đủ thâm niên ≤ giới hạn + 1 ngày.
      const ref = tenureCutoff ? new Date(tenureCutoff.getTime() + 86_400_000) : now;
      if (tenureValue ? tenureReached(h, tenureValue, tenureUnit ?? "MONTH") > ref : h > (tenureCutoff ?? now)) return false;
    }
    if (types.size && !types.has(typeOf(e))) return false;
    if (hiredFrom || hiredTo) {
      const h = hireOf(e);
      if (!h || (hiredFrom && h < hiredFrom) || (hiredTo && h > hiredTo)) return false;
    }
    return true;
  };
  const keep = inBlock.filter((e) => passGroup(e) && passLevel(e) && passOther(e));
  const count = (list: E[], f: (e: E) => string | null) => {
    const m = new Map<string, number>();
    for (const e of list) { const k = f(e); if (k) m.set(k, (m.get(k) ?? 0) + 1); }
    return Object.fromEntries([...m].sort((a, b) => a[0].localeCompare(b[0], "vi", { numeric: true })));
  };
  // Số cạnh ô Nhóm = áp các tiêu chí KHÁC (cấp, ngày, thâm niên); số cạnh ô Cấp = áp các tiêu chí khác (nhóm, ngày…).
  const forGroups = inBlock.filter((e) => passLevel(e) && passOther(e));
  const forLevels = inBlock.filter((e) => passGroup(e) && passOther(e));
  const facets = {
    total: inBlock.length,
    levels: count(forLevels, (e) => { const n = levelNum(e.employeeLevel); return n ? `L${n}` : null; }),
    noLevel: forLevels.filter((e) => levelNum(e.employeeLevel) === null).length,
    types: count(inBlock, typeOf),
    groups: count(forGroups, (e) => groupOf(e, now)),
    noHire: inBlock.filter((e) => passGroup(e) && passLevel(e) && !hireOf(e)).length,
    /** Kết quả sau mọi tiêu chí (trước khi chọn đơn vị) — hiện ngay dưới khung Tiêu chí. */
    matched: keep.length,
  };
  return { emps: keep as ActiveEmployee[], orgById, deptRoot, facets };
}

const inScope = (e: { orgStructureId: string | null; department: string | null }, s: { orgIds: string[]; deptNames: string[] }) =>
  (!!e.orgStructureId && s.orgIds.includes(e.orgStructureId)) || (!!e.department && s.deptNames.includes(e.department));

/** Tên hiển thị của một nhóm nhân sự: tên dự án (công trường) hoặc tên phòng ban phổ biến nhất. */
function unitNameOf(list: ActiveEmployee[], orgById: Map<string, { name: string; dept: boolean }>, deptRoot: Map<string, { id: string; name: string }>) {
  const count = new Map<string, number>();
  let site = 0;
  for (const e of list) {
    const org = e.orgStructureId ? orgById.get(e.orgStructureId) : undefined;
    if (!org) continue;
    if (!org.dept) site++;
    const pk = !org.dept ? projectKeyOf(org.name) : null;
    const label = pk ? `Dự án ${NAME_TITLE(pk.split("|")[1])}` : org.dept ? (deptRoot.get(e.orgStructureId!)?.name ?? org.name) : (e.department || org.name);
    count.set(label, (count.get(label) ?? 0) + 1);
  }
  const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Đơn vị";
  return { name: best, kind: site * 2 >= list.length ? "SITE" : "BO" };
}

/** Chụp danh sách đơn vị lúc mở đăng ký. */
type Scope = { includeSite: boolean; includeOffice: boolean; unitKeys?: string[] } & Criteria;

/**
 * Đơn vị sẽ tạo khi mở chiến dịch. `all` = mọi đơn vị thuộc khối (cho ô chọn đơn vị),
 * `units` = sau khi lọc theo ô "Đơn vị" (rỗng = tất cả). `people` = số nhân viên từng đơn vị.
 */
async function computeUnitsDetailed(campaign: Scope) {
  const { emps, orgById, deptRoot, facets } = await loadWorkforce(campaign);
  const people = new Map<string, ActiveEmployee[]>();
  const secretaries = await prisma.uniformRoleAssignment.findMany({
    where: { role: UNIFORM_ROLE.SECRETARY },
    select: { user: { select: { id: true, name: true, email: true, role: true } } },
  });
  const units: { key: string; name: string; kind: string; orgIds: string[]; deptNames: string[]; secretaryUserId: string | null; secretaryName: string | null; secretaryEmail: string | null; coSecretaryIds: string[]; coSecretaryEmails: string[]; status: string }[] = [];
  const covered = new Set<string>();
  // Thư ký có CÙNG tập nhân viên (dự án 2 Project Administrator) ⇒ một đơn vị, đồng thư ký (Thy 04/11).
  const bySet = new Map<string, { users: { id: string; name: string | null; email: string }[]; orgIds: string[]; deptNames: string[]; mine: ActiveEmployee[] }>();
  for (const { user } of secretaries) {
    const a = await loadUniformActor(user.id, user.role);
    // Chỉ phạm vi THƯ KÝ. Người kiêm Tuyển dụng được tự cấp cả khối văn phòng (chỉ để làm hồ sơ người thử việc) —
    // dùng phạm vi đó thì một tài khoản nuốt mọi phòng ban (Thy 04/11: khối văn phòng chỉ còn 4 đơn vị).
    const own = a.secretaryScopes ?? a.scopes;
    if (own.some((s) => s.scopeType === "ALL")) continue; // phạm vi toàn công ty — không làm đơn vị
    const orgIds = [...new Set(own.filter((s) => s.scopeType === "ORG").map((s) => s.scopeValue))];
    const deptNames = [...new Set(own.filter((s) => s.scopeType === "DEPT_NAME").map((s) => s.scopeValue))];
    const mine = emps.filter((e) => inScope(e, { orgIds, deptNames }));
    if (mine.length === 0) continue;
    mine.forEach((e) => covered.add(e.id));
    const setKey = mine.map((e) => e.id).sort().join(",");
    const g = bySet.get(setKey);
    if (g) { g.users.push(user); g.orgIds = [...new Set([...g.orgIds, ...orgIds])]; g.deptNames = [...new Set([...g.deptNames, ...deptNames])]; }
    else bySet.set(setKey, { users: [user], orgIds, deptNames, mine });
  }
  // Phạm vi chồng MỘT PHẦN (thư ký cả dự án + thư ký một cụm): mỗi người chỉ thuộc một đơn vị — đơn vị
  // nhỏ hơn (cụ thể hơn) giữ người trước; đơn vị lớn lo phần còn lại. Hết người ⇒ thư ký đó thành đồng thư ký
  // của các đơn vị đã giữ người của họ (vẫn nhận email, vẫn nhập được).
  const secGroups = [...bySet.values()].sort((x, y) => x.mine.length - y.mine.length);
  const claimedBy = new Map<string, (typeof secGroups)[number]>();
  const finalOf = new Map<(typeof secGroups)[number], ActiveEmployee[]>();
  for (const g of secGroups) {
    const left = g.mine.filter((e) => !claimedBy.has(e.id));
    if (left.length === 0) {
      const holders = new Set(g.mine.map((e) => claimedBy.get(e.id)!));
      for (const h of holders) for (const u of g.users) if (!h.users.some((x) => x.id === u.id)) h.users.push(u);
      continue;
    }
    left.forEach((e) => claimedBy.set(e.id, g));
    finalOf.set(g, left);
  }
  for (const [g, mine] of finalOf) {
    const [lead, ...co] = [...g.users].sort((a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email, "vi"));
    people.set(`SEC:${lead.id}`, mine);
    const { name, kind } = unitNameOf(mine, orgById, deptRoot);
    // Mất người cho đơn vị nhỏ hơn ⇒ phạm vi thu về đúng các đơn vị Workday của người còn lại.
    const trimmed = mine.length < g.mine.length;
    units.push({
      key: `SEC:${lead.id}`, name, kind,
      orgIds: trimmed ? [...new Set(mine.map((e) => e.orgStructureId!).filter(Boolean))] : g.orgIds,
      deptNames: trimmed ? [] : g.deptNames,
      secretaryUserId: lead.id, secretaryName: g.users.map((u) => u.name ?? u.email).join(", "), secretaryEmail: lead.email,
      coSecretaryIds: co.map((u) => u.id), coSecretaryEmails: co.map((u) => u.email), status: UNIT_STATUS.DRAFT,
    });
  }
  // Chưa có thư ký: công trường gom theo dự án, văn phòng gom theo phòng ban gốc (gồm tổ con).
  const groups = new Map<string, ActiveEmployee[]>();
  for (const e of emps) {
    if (covered.has(e.id)) continue;
    const org = orgById.get(e.orgStructureId!)!;
    const pk = !org.dept ? projectKeyOf(org.name) : null;
    const key = pk ? `PRJ:${pk}` : `ORG:${org.dept ? (deptRoot.get(org.id)?.id ?? org.id) : org.id}`;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  for (const [key, list] of groups) {
    people.set(key, list);
    const { name, kind } = unitNameOf(list, orgById, deptRoot);
    units.push({ key, name, kind, orgIds: [...new Set(list.map((e) => e.orgStructureId!))], deptNames: [], secretaryUserId: null, secretaryName: null, secretaryEmail: null, coSecretaryIds: [], coSecretaryEmails: [], status: UNIT_STATUS.NOREP });
  }
  const pick = new Set(campaign.unitKeys ?? []);
  return { all: units, units: pick.size ? units.filter((u) => pick.has(u.key)) : units, people, facets };
}

async function computeUnits(campaign: Scope) {
  return (await computeUnitsDetailed(campaign)).units;
}

/** Xem trước khi mở: số đơn vị, số người, đơn vị chưa có thư ký. */
/** Số liệu "Sẽ gửi tới" — dùng cả khi chưa lưu nháp (theo ô Ai được nhận). */
export async function previewAudience(scope: Scope, actor: UniformActor) {
  requireHcActor(actor);
  const { all, units, people, facets } = await computeUnitsDetailed(scope);
  const seen = new Map<string, ActiveEmployee>();
  for (const u of units) for (const e of people.get(u.key) ?? []) seen.set(e.id, e);
  const emps = [...seen.values()];
  const picked = new Set(scope.unitKeys ?? []);
  return {
    /** Mọi đơn vị thuộc khối đã chọn — cho ô "Chọn đơn vị…". */
    options: all.map((u) => {
      const ps = people.get(u.key) ?? [];
      return { key: u.key, name: u.name, kind: u.kind, secretaryName: u.secretaryName, people: ps.length, men: ps.filter((e) => e.gender === "nam").length, women: ps.filter((e) => e.gender === "nu").length };
    })
      .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, "vi") : a.kind === "SITE" ? -1 : 1)),
    /** Khoá đã chọn nhưng không còn đơn vị tương ứng (thư ký đổi phạm vi, hết nhân sự…). */
    missing: [...picked].filter((k) => !all.some((u) => u.key === k)).length,
    units: units.length,
    people: emps.length,
    men: emps.filter((e) => e.gender === "nam").length,
    women: emps.filter((e) => e.gender === "nu").length,
    noRep: units.filter((u) => !u.secretaryUserId).map((u) => u.name),
    secretaries: units.reduce((n, u) => n + (u.secretaryUserId ? 1 + u.coSecretaryIds.length : 0), 0),
    /** Đếm theo cấp / loại trong khối đã chọn (chưa áp tiêu chí) + số người thiếu dữ liệu. */
    facets,
  };
}

/**
 * DANH SÁCH NGƯỜI ĐÃ LỌC (Thy 18/11/2026) — HC chọn tiêu chí là thấy ngay ai được nhận, không chỉ con số.
 * Phân trang 50 dòng, tìm theo tên / MSNV / đơn vị (bỏ dấu).
 */
export async function previewAudiencePeople(scope: Scope, actor: UniformActor, opts: { q?: string | null; offset?: number }) {
  requireHcActor(actor);
  const now = new Date();
  const { units, people } = await computeUnitsDetailed(scope);
  const fold = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
  const needle = opts.q ? fold(opts.q.trim()) : "";
  const seen = new Set<string>();
  // Cột theo HC (Thy 19/11/2026): Họ tên, MSNV, Giới tính, Đơn vị, Location, Nhóm, Cấp, Vào làm, Miền, Thư ký (tên, mail, SĐT).
  type Row = {
    id: string; code: string | null; name: string; gender: string | null; unit: string; location: string | null;
    group: StaffGroup; level: string | null; hireDate: Date | null; region: string | null;
    /** Thư ký chính + đồng thư ký, mỗi người một mục (Thy 19/11/2026 — trước gộp tên mà chỉ có mail người đầu). */
    secretaries: { name: string | null; email: string | null; phone: string | null }[];
  };
  const rows: Row[] = [];
  for (const u of units) {
    for (const e of people.get(u.key) ?? []) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      if (needle && !fold(`${e.name} ${e.code ?? e.id} ${u.name} ${e.department ?? ""} ${u.secretaryName ?? ""}`).includes(needle)) continue;
      rows.push({
        id: e.id, code: e.code ?? e.id, name: e.name, gender: e.gender, unit: e.department ?? u.name, location: e.workProvince,
        group: groupOf(e, now), level: e.employeeLevel, hireDate: hireOf(e), region: regionFromProvinceCode(e.workProvinceCode),
        secretaries: u.secretaryEmail
          ? [u.secretaryEmail, ...u.coSecretaryEmails].map((email) => ({ name: null, email, phone: null }))
          : u.secretaryName ? [{ name: u.secretaryName, email: null, phone: null }] : [],
      });
    }
  }
  rows.sort((a, b) => a.unit.localeCompare(b.unit, "vi") || a.name.localeCompare(b.name, "vi"));
  const offset = Math.max(0, Math.floor(opts.offset ?? 0));
  const page = rows.slice(offset, offset + 50);
  // Tên + SĐT thư ký (chỉ cho trang đang xem) — SĐT xem secretaryPhones; không có số thì chỉ hiện mail.
  const emails = [...new Set(page.flatMap((r) => r.secretaries.map((x) => x.email?.toLowerCase())).filter((x): x is string => !!x))];
  if (emails.length) {
    const [phones, users] = await Promise.all([
      secretaryPhones(emails),
      prisma.user.findMany({ where: { email: { in: emails, mode: "insensitive" } }, select: { email: true, name: true } }),
    ]);
    const nameOf = new Map(users.map((x) => [x.email.toLowerCase(), x.name]));
    for (const r of page) for (const x of r.secretaries) {
      if (!x.email) continue;
      const k = x.email.toLowerCase();
      x.name = nameOf.get(k) ?? null;
      x.phone = phones.get(k) ?? null;
    }
  }
  return { total: rows.length, offset, rows: page };
}

export async function previewOpen(id: string, actor: UniformActor) {
  requireHcActor(actor);
  const c = await prisma.uniformCampaign.findUnique({ where: { id }, include: { files: true } });
  if (!c) throw new AppError("Không tìm thấy kế hoạch", 404);
  return {
    ...(await previewAudience(c, actor)),
    missingChart: c.chartMode === "IN_SAMPLE" ? !c.files.some((f) => f.kind === "SAMPLE") : !c.files.some((f) => f.kind.startsWith("CHART")),
    missingSample: !c.files.some((f) => f.kind === "SAMPLE"),
  };
}

export async function openCampaign(id: string, actor: UniformActor) {
  requireHcActor(actor);
  const c = await prisma.uniformCampaign.findUnique({ where: { id } });
  if (!c) throw new AppError("Không tìm thấy kế hoạch", 404);
  if (c.status !== CAMPAIGN_STATUS.DRAFT) throw new AppError("Kế hoạch đã mở rồi", 400);
  if (isPastDeadline(c.deadline, new Date())) throw new AppError("Hạn đăng ký đã qua — đổi hạn trước khi mở", 400);
  const units = await computeUnits(c);
  if (units.length === 0) throw new AppError(c.unitKeys.length ? "Các đơn vị đã chọn không còn nhân sự — chọn lại ở ô Đơn vị" : "Không có nhân sự nào thuộc khối đã chọn", 400);
  await prisma.$transaction(async (tx) => {
    await tx.uniformCampaignUnit.createMany({ data: units.map((u) => ({ ...u, campaignId: id })) });
    await tx.uniformCampaign.update({ where: { id }, data: { status: CAMPAIGN_STATUS.OPEN, openedAt: new Date() } });
    await logEvent(tx, id, "OPEN", actor, { data: { units: units.length } });
  });
  notifyCampaignOpened(id).catch(() => undefined);
  return { units: units.length };
}

// ─── Danh sách / chi tiết ────────────────────────────────────────────────────

/** HC: mọi chiến dịch. Thư ký: chiến dịch đã mở có đơn vị của mình. */
/**
 * Thẻ "Kế hoạch đồng phục khác" trên trang chính của thư ký chỉ sáng khi có kế hoạch cần thư ký làm (Thy 18/11/2026):
 * đang mở đăng ký, hoặc đã chốt / đặt hàng mà đơn vị của thư ký chưa xác nhận nhận hàng. P.HC luôn sáng.
 */
export async function activeCampaignCount(actor: UniformActor): Promise<number> {
  if (canViewAsHc(actor)) return -1;
  const mineIds = [actor.userId, ...(actor.peerUserIds ?? [])];
  const rows = await prisma.uniformCampaign.findMany({
    where: {
      status: { in: [CAMPAIGN_STATUS.OPEN, CAMPAIGN_STATUS.CLOSED, CAMPAIGN_STATUS.ORDERED] },
      units: { some: { OR: [{ secretaryUserId: { in: mineIds } }, { coSecretaryIds: { hasSome: mineIds } }] } },
    },
    select: { status: true, units: { select: { status: true, receivedAt: true, secretaryUserId: true, coSecretaryIds: true } } },
  });
  return rows.filter((c) =>
    c.status === CAMPAIGN_STATUS.OPEN
    || c.units.some((u) => isMine(u, mineIds) && u.status === UNIT_STATUS.APPROVED && !u.receivedAt),
  ).length;
}

export async function listCampaigns(actor: UniformActor) {
  const hc = canViewAsHc(actor);
  const mineIds = [actor.userId, ...(actor.peerUserIds ?? [])];
  const rows = await prisma.uniformCampaign.findMany({
    where: hc ? {} : { status: { not: CAMPAIGN_STATUS.DRAFT }, units: { some: { OR: [{ secretaryUserId: { in: mineIds } }, { coSecretaryIds: { hasSome: mineIds } }] } } },
    orderBy: { createdAt: "desc" },
    include: {
      items: { orderBy: { sortOrder: "asc" }, select: { id: true, name: true } },
      units: { select: { id: true, name: true, status: true, secretaryUserId: true, coSecretaryIds: true, deadline: true, orgIds: true, deptNames: true, shipStatus: true, omCode: true, shippedAt: true, receivedAt: true } },
    },
  });
  // Thư ký: kèm tiến độ "x/y người đã xong" của đơn vị mình (trang Chiến dịch của thư ký, bản thiết kế 03/11).
  const progress = new Map<string, { total: number; done: number; qty: number }>();
  if (!hc) {
    for (const c of rows) {
      const mine = c.units.filter((u) => isMine(u, mineIds));
      if (!mine.length) continue;
      const stats = await unitStats(await loadCampaign(c.id), mine);
      for (const [uid, st] of stats) progress.set(uid, { total: st.total, done: st.done, qty: st.nam + st.nu + st.uni });
    }
  }
  // Cấp đặc biệt đang chờ (Thy 23/11/2026) — danh sách hiện "N đề nghị chờ duyệt" (P.HC) / "N áo chờ bạn xác nhận" (thư ký).
  const specialWhere: Prisma.UniformCampaignSpecialWhereInput = hc
    ? { status: "REQUESTED" }
    : { status: "SENT", delivery: "SITE", secretaryUserId: { in: mineIds } };
  const specialBy = new Map((await prisma.uniformCampaignSpecial.groupBy({ by: ["campaignId"], where: { ...specialWhere, campaignId: { in: rows.map((c) => c.id) } }, _count: { _all: true } }))
    .map((g) => [g.campaignId, g._count._all]));
  return rows.map((c) => ({
    id: c.id, code: c.code, name: c.name, status: c.status, deadline: c.deadline, openedAt: c.openedAt, closedAt: c.closedAt, createdAt: c.createdAt,
    specialTodo: specialBy.get(c.id) ?? 0,
    items: c.items,
    unitCount: c.units.length,
    sentCount: c.units.filter((u) => u.status === UNIT_STATUS.SENT || u.status === UNIT_STATUS.APPROVED).length,
    /** Đơn vị có hàng (đã chốt) và số đã xác nhận nhận — đủ hết ⇒ danh sách hiện "Hoàn thành" (Thy 09/11/2026). */
    shipUnitCount: c.units.filter((u) => u.status === UNIT_STATUS.APPROVED).length,
    receivedCount: c.units.filter((u) => u.status === UNIT_STATUS.APPROVED && !!u.receivedAt).length,
    myUnits: c.units.filter((u) => isMine(u, mineIds))
      .map((u) => ({
        id: u.id, name: u.name, status: u.status, deadline: effectiveDeadline(u.deadline, c.deadline),
        shipStatus: u.shipStatus, omCode: u.omCode, shippedAt: u.shippedAt, receivedAt: u.receivedAt,
        total: progress.get(u.id)?.total ?? null, done: progress.get(u.id)?.done ?? null, qty: progress.get(u.id)?.qty ?? null,
      })),
  }));
}

async function loadCampaign(id: string) {
  const c = await prisma.uniformCampaign.findUnique({
    where: { id },
    include: { items: { orderBy: { sortOrder: "asc" } }, files: { orderBy: { createdAt: "asc" } } },
  });
  if (!c) throw new AppError("Không tìm thấy kế hoạch", 404);
  return c;
}

/** Chi tiết cho HC: thông tin + từng đơn vị (số người, đã chọn size, áo nam / nữ). */
export async function getCampaign(id: string, actor: UniformActor) {
  const c = await loadCampaign(id);
  const hc = canViewAsHc(actor);
  const units = await prisma.uniformCampaignUnit.findMany({ where: { campaignId: id }, orderBy: [{ kind: "desc" }, { name: "asc" }] });
  if (!hc && !units.some((u) => ownsUnit(actor, u))) throw new AppError("Bạn không có đơn vị trong kế hoạch này", 403);
  const visible = hc ? units : units.filter((u) => ownsUnit(actor, u));
  let stats = new Map<string, { total: number; done: number; nam: number; nu: number; uni: number }>();
  if (c.status !== CAMPAIGN_STATUS.DRAFT) stats = await unitStats(c, visible);
  // Nhãn Workday theo đơn vị (Thy 10/11/2026): "2 nghỉ việc · 1 chuyển đi" — chỉ để biết, chưa đổi số.
  const wd = hc && c.status !== CAMPAIGN_STATUS.DRAFT ? (await workdayLabels(id)).byUnit : new Map<string, { quit: number; moved: number }>();
  // Ảnh chứng từ ký nhận của từng đơn vị (cột "Chứng từ" ở Theo dõi đăng ký — Thy 09/11/2026).
  const receipts = await prisma.uniformCampaignFile.findMany({
    where: { campaignId: id, kind: "RECEIPT", unitId: { in: visible.map((u) => u.id) } },
    orderBy: { createdAt: "asc" }, select: { id: true, unitId: true, fileName: true, mimeType: true, createdAt: true },
  });
  return {
    ...c,
    reviews: await prisma.uniformCampaignReview.findMany({ where: { campaignId: id }, orderBy: { round: "desc" } }),
    files: c.files.filter((f) => f.kind !== "RECEIPT"),
    units: visible.map((u) => ({
      ...u, effectiveDeadline: effectiveDeadline(u.deadline, c.deadline), ...(stats.get(u.id) ?? { total: 0, done: 0, nam: 0, nu: 0, uni: 0 }),
      receipts: receipts.filter((r) => r.unitId === u.id).map(({ unitId: _u, ...r }) => r),
      wd: wd.get(u.id) ?? null,
    })),
  };
}

/** Số người, số người đã xong (mọi món đã có size hoặc không nhận), số áo theo form. */
async function unitStats(c: Awaited<ReturnType<typeof loadCampaign>>, units: { id: string; orgIds: string[]; deptNames: string[] }[]) {
  const { emps } = await loadWorkforce(c);
  const entries = await prisma.uniformCampaignEntry.findMany({ where: { campaignId: c.id } });
  const byUnitPerson = new Map<string, Map<string, typeof entries>>();
  for (const e of entries) {
    const m = byUnitPerson.get(e.unitId) ?? new Map();
    m.set(e.employeeKey, [...(m.get(e.employeeKey) ?? []), e]);
    byUnitPerson.set(e.unitId, m);
  }
  const lockedElsewhere = new Map<string, string>(); // employeeKey -> unitId
  for (const e of entries) lockedElsewhere.set(e.employeeKey, e.unitId);
  const sized = c.items.filter((i) => formsOf(i).length > 0);
  const out = new Map<string, { total: number; done: number; nam: number; nu: number; uni: number }>();
  for (const u of units) {
    const people = new Set(emps.filter((e) => inScope(e, u)).map((e) => `PA:${e.id}`).filter((k) => !lockedElsewhere.has(k) || lockedElsewhere.get(k) === u.id));
    const mine = byUnitPerson.get(u.id) ?? new Map();
    for (const k of mine.keys()) people.add(k); // người thêm vào / ngoài Workday
    let done = 0, nam = 0, nu = 0, uni = 0;
    for (const k of people) {
      const rows = mine.get(k) ?? [];
      const declined = rows.some((r: { declined: string | null }) => r.declined);
      const complete = declined || sized.every((it) => rows.some((r: { itemId: string; size: string | null }) => r.itemId === it.id && r.size));
      if (complete) done++;
      for (const r of rows) {
        const q = qtyOf(r, true);
        if (!q || !r.size) continue;
        if (r.form === "NAM") nam += q; else if (r.form === "NU") nu += q; else uni += q;
      }
    }
    out.set(u.id, { total: people.size, done, nam, nu, uni });
  }
  return out;
}

// ─── Danh sách của một đơn vị (màn đăng ký size) ─────────────────────────────

async function loadUnit(campaignId: string, unitId: string) {
  const u = await prisma.uniformCampaignUnit.findFirst({ where: { id: unitId, campaignId } });
  if (!u) throw new AppError("Không tìm thấy đơn vị", 404);
  return u;
}

function assertCanView(actor: UniformActor, unit: { secretaryUserId: string | null; coSecretaryIds?: string[] }) {
  if (canViewAsHc(actor) || ownsUnit(actor, unit)) return;
  throw new AppError("Đơn vị này không thuộc phạm vi của bạn", 403);
}

/**
 * Gợi ý size (bản thiết kế "Gợi ý XL: size áo thun đã cấp"): size áo thun gần nhất đã phát
 * cho người đó ở module đồng phục thường (size thực cấp nếu HC phát khác size đăng ký).
 */
async function pastShirtSizes(keys: string[]) {
  const out = new Map<string, { size: string; label: string }>();
  if (!keys.length) return out;
  const lines = await prisma.uniformRequestLine.findMany({
    where: { employeeKey: { in: keys }, qtyIssued: { gt: 0 }, item: { name: { contains: "thun", mode: "insensitive" } } },
    orderBy: { updatedAt: "desc" },
    select: { employeeKey: true, size: { select: { code: true } }, actualSize: { select: { code: true } } },
  });
  for (const l of lines) {
    const code = l.actualSize?.code ?? l.size?.code;
    if (code && !out.has(l.employeeKey)) out.set(l.employeeKey, { size: code.toUpperCase(), label: "size áo thun đã cấp" });
  }
  return out;
}

/**
 * MIỀN của từng đơn vị trong kế hoạch (Thy 18/11/2026) = miền nhiều người nhất theo tỉnh nơi làm việc trên Workday
 * của người đã đăng ký ở đơn vị đó. Dùng để hiện "Miền Nam → Miền Bắc" khi có người luân chuyển giữa các đơn vị.
 */
async function campaignUnitRegions(campaignId: string): Promise<Map<string, string>> {
  const entries = await prisma.uniformCampaignEntry.findMany({
    where: { campaignId, employeeKey: { startsWith: "PA:" } }, select: { unitId: true, employeeKey: true }, distinct: ["unitId", "employeeKey"],
  });
  const ids = [...new Set(entries.map((e) => e.employeeKey.slice(3)))];
  const prov = new Map((await prisma.assetEmployee.findMany({ where: { id: { in: ids } }, select: { id: true, workProvinceCode: true } })).map((r) => [r.id, r.workProvinceCode]));
  const tally = new Map<string, Map<string, number>>();
  for (const e of entries) {
    const r = regionFromProvinceCode(prov.get(e.employeeKey.slice(3)) ?? null);
    if (!r) continue;
    const m = tally.get(e.unitId) ?? new Map<string, number>();
    m.set(r, (m.get(r) ?? 0) + 1);
    tally.set(e.unitId, m);
  }
  return new Map([...tally].map(([u, m]) => [u, [...m].sort((a, b) => b[1] - a[1])[0][0]]));
}

/** Miền nhiều người nhất trong một nhóm. */
function majorityRegion(codes: (string | null)[]): string | null {
  const m = new Map<string, number>();
  for (const c of codes) { const r = regionFromProvinceCode(c); if (r) m.set(r, (m.get(r) ?? 0) + 1); }
  return [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export async function getUnitSheet(campaignId: string, unitId: string, actor: UniformActor) {
  const c = await loadCampaign(campaignId);
  const unit = await loadUnit(campaignId, unitId);
  assertCanView(actor, unit);
  const now = new Date();
  const { emps } = await loadWorkforce(c, now);
  const mine = emps.filter((e) => inScope(e, unit));
  const keys = mine.map((e) => `PA:${e.id}`);
  const [entries, others] = await Promise.all([
    prisma.uniformCampaignEntry.findMany({ where: { campaignId, unitId } }),
    prisma.uniformCampaignEntry.findMany({
      where: { campaignId, unitId: { not: unitId }, employeeKey: { in: keys } },
      select: { employeeKey: true, form: true, size: true, unit: { select: { name: true, secretaryName: true } } },
    }),
  ]);
  const lockedBy = new Map(others.map((o) => [o.employeeKey, `${o.unit.secretaryName ?? ""}${o.unit.secretaryName ? " · " : ""}${o.unit.name}`]));
  const hints = await pastShirtSizes(keys);
  const swaps = c.status === CAMPAIGN_STATUS.ORDERED ? await swapsOf(campaignId, [unitId]) : new Map();
  // Người đã thêm vào (Workday ngoài phạm vi / ngoài Workday) — lấy hồ sơ từ dòng đã lưu.
  const extraKeys = [...new Set(entries.map((e) => e.employeeKey))].filter((k) => !keys.includes(k));
  const byKey = new Map<string, typeof entries>();
  for (const e of entries) byKey.set(e.employeeKey, [...(byKey.get(e.employeeKey) ?? []), e]);

  const wd = c.status === CAMPAIGN_STATUS.DRAFT ? { byKey: new Map<string, { kind: string; text: string }>() } : await workdayLabels(campaignId);
  // Đơn vị đã gửi / đã chốt: người có trong đơn vị theo Workday mà chưa có size ⇒ nhãn "Mới vào đơn vị".
  const lockedList = unit.status === UNIT_STATUS.APPROVED || unit.status === UNIT_STATUS.SENT;
  const reviewOpen = unit.reviewStatus === "PENDING" && !unit.shipStatus && ownsUnit(actor, unit)
    && !!(await prisma.uniformCampaignReview.findFirst({ where: { campaignId, closedAt: null }, select: { id: true } }));
  const quitSoon = (d: Date | null) => !!d && d.getTime() > now.getTime();
  const newHire = (d: Date | null) => !!d && now.getTime() - d.getTime() < 30 * 86400_000;
  const row = (k: string, base: { code: string | null; name: string; gender: string | null; dept: string | null; flags: string[]; added?: boolean; external?: unknown }) => {
    const rows = byKey.get(k) ?? [];
    return {
      employeeKey: k, ...base,
      hint: hints.get(k) ?? null,
      lockedBy: lockedBy.get(k) ?? null,
      declined: rows.find((r) => r.declined)?.declined ?? null,
      reviewFlag: rows.find((r) => r.reviewFlag)?.reviewFlag ?? null,
      /** Nhãn Workday chỉ để biết (chưa đổi số) — áp khi HC mở rà soát. */
      wdLabel: wd.byKey.get(`${unitId}|${k}`) ?? null,
      // Người mới (chưa có size ở đâu trong chiến dịch) hoặc người mới đã chọn trong đợt rà soát ⇒ thư ký chọn size được.
      reviewNew: reviewOpen && c.allowNewHires && !lockedBy.get(k) && (rows.length === 0 ? !k.startsWith("EXT:") : rows.every((r) => r.reviewFlag === "NEW" || r.reviewFlag === "NEW_LATE")),
      // Người mới vào sau khi danh sách đã gửi / chốt mà kế hoạch KHÔNG cho bổ sung người mới (Thy 20/11/2026).
      newBlocked: lockedList && !c.allowNewHires && rows.length === 0 && !lockedBy.get(k) && k.startsWith("PA:"),
      reviewNote: rows.find((r) => r.reviewNote)?.reviewNote ?? null,
      choices: Object.fromEntries(rows.map((r) => {
        const sw = swaps.get(`${k}|${r.itemId}`);
        return [r.itemId, { form: r.form, size: r.size, extraQty: r.extraQty, extraReason: r.extraReason, extraDecision: r.extraDecision, swappedTo: sw?.size ?? null, swapCode: sw?.code ?? null }];
      })),
    };
  };
  const g = (s: string | null) => (s === "nam" ? "NAM" : s === "nu" ? "NU" : null);
  // Người đã chuyển đi (Workday hoặc thư ký báo) chỉ có MỘT dòng "Đã chuyển đi" — bỏ dòng theo phạm vi Workday nếu còn.
  const movedRows = await movedOutRows(campaignId, unitId);
  const movedKeys = new Set(movedRows.map((r) => r.employeeKey));
  const people = [
    ...mine.filter((e) => !movedKeys.has(`PA:${e.id}`)).map((e) => row(`PA:${e.id}`, {
      code: e.code, name: e.name, gender: g(e.gender), dept: e.department,
      flags: [
        ...(quitSoon(e.dateQuit) && !wd.byKey.has(`${unitId}|PA:${e.id}`) && !byKey.get(`PA:${e.id}`)?.some((r) => r.reviewFlag) ? [`Nghỉ việc ${e.dateQuit!.toLocaleDateString("vi-VN")}`] : []),
        ...(newHire(e.dateEmployment) ? [`Mới vào ${e.dateEmployment!.toLocaleDateString("vi-VN")}`] : []),
        ...(lockedList && !byKey.has(`PA:${e.id}`) && !lockedBy.has(`PA:${e.id}`) && (!reviewOpen || !c.allowNewHires)
          ? [c.allowNewHires ? "Mới vào đơn vị — chưa có size" : "Mới vào đơn vị — kế hoạch không bổ sung người mới"] : []),
      ],
    })),
    ...extraKeys.map((k) => {
      const r = byKey.get(k)![0];
      return row(k, { code: r.employeeCode, name: r.employeeName, gender: r.gender, dept: null, flags: [], added: true, external: r.external });
    }),
    // GIỮ DANH SÁCH CŨ (Thy 10/11/2026): người đã chuyển sang đơn vị khác khi rà soát vẫn hiện ở đây (dòng mờ,
    // "Đã chuyển sang …", không tính ở đơn vị này) để so được danh sách gửi ban đầu với sau rà soát.
    ...movedRows,
  ];
  // MIỀN (Thy 18/11/2026): miền đơn vị + miền từng người; luân chuyển khác miền ⇒ "Miền A → Miền B".
  const unitRegions = await campaignUnitRegions(campaignId);
  const unitRegion = majorityRegion(mine.map((e) => e.workProvinceCode)) ?? unitRegions.get(unitId) ?? null;
  const provOf = new Map(mine.map((e) => [`PA:${e.id}`, e.workProvinceCode]));
  const outsideIds = people.map((p) => p.employeeKey).filter((k) => k.startsWith("PA:") && !provOf.has(k)).map((k) => k.slice(3));
  for (const r of outsideIds.length ? await prisma.assetEmployee.findMany({ where: { id: { in: outsideIds } }, select: { id: true, workProvinceCode: true } }) : []) {
    provOf.set(`PA:${r.id}`, r.workProvinceCode);
  }
  // Người chuyển ĐẾN đơn vị này: đơn vị cũ lấy từ sự kiện REVIEW_MOVE_OUT.
  const inKeys = people.filter((p) => p.reviewFlag === "MOVED_IN" || p.reviewFlag === "MANUAL_IN").map((p) => p.employeeKey);
  const fromUnit = new Map<string, string>();
  if (inKeys.length) {
    const ev = await prisma.uniformCampaignEvent.findMany({ where: { campaignId, type: "REVIEW_MOVE_OUT", unitId: { not: unitId } }, orderBy: { createdAt: "desc" }, select: { unitId: true, data: true } });
    for (const e of ev) {
      const k = (e.data as { employeeKey?: string } | null)?.employeeKey;
      if (k && inKeys.includes(k) && !fromUnit.has(k) && e.unitId) fromUnit.set(k, e.unitId);
    }
  }
  const movedToId = new Map<string, string>();
  if (movedRows.length) {
    for (const r of await prisma.uniformCampaignEntry.findMany({ where: { campaignId, employeeKey: { in: movedRows.map((m) => m.employeeKey) }, unitId: { not: unitId } }, select: { employeeKey: true, unitId: true } })) {
      movedToId.set(r.employeeKey, r.unitId);
    }
  }
  // Một công trường hai cách viết (dữ liệu cũ / nhập tay vs Workday) ⇒ một nhóm, một tên; người tên viết thường vào
  // nhóm cùng PHÁP NHÂN của chính họ (Thy 23/11/2026).
  const buOf = new Map((await prisma.assetEmployee.findMany({
    where: { id: { in: people.filter((p) => p.employeeKey.startsWith("PA:")).map((p) => p.employeeKey.slice(3)) } }, select: { id: true, businessUnit: true },
  })).map((e) => [`PA:${e.id}`, e.businessUnit]));
  const canon = canonicalSiteResolver(people.map((p) => ({ name: p.dept, company: buOf.get(p.employeeKey) })));
  const withRegion = people.map((p) => {
    const own = regionFromProvinceCode(provOf.get(p.employeeKey) ?? null);
    const toId = movedToId.get(p.employeeKey);
    const fromId = fromUnit.get(p.employeeKey);
    const move = toId ? { from: unitRegion, to: unitRegions.get(toId) ?? own } : fromId ? { from: unitRegions.get(fromId) ?? null, to: unitRegion } : null;
    return { ...p, dept: canon(p.dept, buOf.get(p.employeeKey)) ?? p.dept, region: own, regionMove: move && move.from && move.to && move.from !== move.to ? move : null };
  });
  const deadline = effectiveDeadline(unit.deadline, c.deadline);
  const past = isPastDeadline(deadline, now);
  const hc = isUniformHc(actor);
  return {
    campaign: { id: c.id, code: c.code, name: c.name, note: c.note, status: c.status, orderedAt: c.orderedAt, receivedAt: c.receivedAt, orderDate: c.orderDate, allowNewHires: c.allowNewHires, allowExternal: c.allowExternal, chartMode: c.chartMode, items: c.items, files: c.files },
    unit: { ...unit, effectiveDeadline: deadline, pastDeadline: past, region: unitRegion },
    /** Điền sẵn thông tin giao nhận (người nhận, SĐT, tỉnh, phường, số nhà). */
    suggestedDelivery: await suggestDelivery(unit),
    people: withRegion,
    /** Bảng rà soát (Thy 20/11/2026): công trường + thư ký LÚC ĐĂNG KÝ so với HIỆN TẠI, theo employeeKey. */
    //    Sau khi P.HC chốt rà soát (reviewStatus về null) VẪN giữ bảng này, không quay về danh sách size cũ (Thy 21/11/2026).
    compare: unit.reviewStatus || (await prisma.uniformCampaignReview.count({ where: { campaignId } })) > 0 ? await reviewCompare(campaignId, unit, withRegion) : null,
    /** Rà soát danh sách (Thy 09/11/2026): đợt đang mở + người đã chuyển đi khỏi đơn vị. */
    ...(await unitReviewInfo(campaignId, unitId)),
    /** Đơn vị khác trong chiến dịch (chưa nhận hàng) — cho ô "Chuyển sang" khi thư ký báo chuyển. */
    otherUnits: (await prisma.uniformCampaignUnit.findMany({ where: { campaignId, id: { not: unitId }, shipStatus: null }, orderBy: { name: "asc" }, select: { id: true, name: true } })),
    isOwner: ownsUnit(actor, unit),
    canEdit: canSecretaryEdit(c.status, unit.status, past) && ownsUnit(actor, unit),
    canProxy: hc && c.status === CAMPAIGN_STATUS.OPEN && (unit.status === UNIT_STATUS.NOREP || unit.status === UNIT_STATUS.DRAFT && !!unit.proxyById),
    canWithdraw: ownsUnit(actor, unit) && unit.status === UNIT_STATUS.SENT && c.status === CAMPAIGN_STATUS.OPEN && !past,
    canDecide: hc && unit.status === UNIT_STATUS.SENT,
  };
}

export interface ReviewCompareRow {
  /** Đơn vị (công trường / phòng ban) đã đăng ký size + thư ký phụ trách lúc đó. */
  regSite: string; regSecretary: string | null;
  /** Hiện tại theo Workday: đơn vị trong kế hoạch (inPlan) hoặc phòng ban Workday nếu ngoài kế hoạch. */
  nowSite: string | null; nowDept: string | null; nowSecretary: string | null;
  inPlan: boolean; quit: boolean; siteChanged: boolean;
  /** Diễn biến qua các lần rà soát (cũ → mới). by: WD = theo Workday, TK = thư ký báo. */
  history: { round: number; text: string; by: "WD" | "TK" }[];
  /** Có thay đổi trong lần rà soát đang mở. */
  changedNow: boolean;
}

const HISTORY_TYPES = ["REVIEW_QUIT", "REVIEW_OUT", "REVIEW_MOVE_OUT", "REVIEW_RESTORE", "REVIEW_MARK", "REVIEW_UNMARK", "REVIEW_UNMOVE"];
/** Câu ngắn cho một sự kiện rà soát (bỏ tên người, bỏ đuôi "(Workday)", bỏ "ngoài kế hoạch"). */
function historyText(type: string, note: string | null, d: { name?: string; toName?: string; fromName?: string }, fromUnit: string | null) {
  const body = (note ?? "").replace(/^[^:]*:\s*/, "").replace(/\s*—\s*ngoài kế hoạch/g, "").replace(/\s*\((Workday|thư ký báo)\)\s*$/, "").trim();
  if (type === "REVIEW_MOVE_OUT") return `Chuyển ${fromUnit ? `từ ${fromUnit} ` : ""}sang ${d.toName ?? "đơn vị khác"}`;
  if (type === "REVIEW_RESTORE") return "Về lại đơn vị — cấp lại";
  if (type === "REVIEW_UNMARK") return "Bỏ báo — vẫn cấp";
  if (type === "REVIEW_UNMOVE") return "Hoàn tác chuyển đơn vị";
  return body || "Thay đổi";
}

/**
 * Bảng rà soát (Thy 20/11/2026) — HC muốn so từng người: công trường / thư ký / size LÚC ĐĂNG KÝ và HIỆN TẠI.
 * Lúc đăng ký = đơn vị gửi danh sách (người chuyển đến: đơn vị cũ). Hiện tại = đơn vị trong kế hoạch mà Workday
 * đang xếp người đó vào; ra ngoài kế hoạch thì lấy phòng ban Workday + thư ký có phạm vi phòng ban đó (nếu có).
 */
async function reviewCompare(
  campaignId: string,
  unit: { id: string; name: string; secretaryName: string | null },
  people: { employeeKey: string; movedTo?: string | null; reviewFlag?: string | null }[],
): Promise<Record<string, ReviewCompareRow>> {
  const keys = people.map((p) => p.employeeKey);
  const [units, entries, emps, events, open] = await Promise.all([
    prisma.uniformCampaignUnit.findMany({ where: { campaignId }, select: { id: true, name: true, orgIds: true, deptNames: true, secretaryName: true } }),
    prisma.uniformCampaignEntry.findMany({ where: { campaignId, employeeKey: { in: keys } }, distinct: ["employeeKey"], select: { employeeKey: true, unitId: true } }),
    prisma.assetEmployee.findMany({
      where: { id: { in: keys.filter((k) => k.startsWith("PA:")).map((k) => k.slice(3)) } },
      select: { id: true, department: true, orgStructureId: true, dateQuit: true },
    }),
    prisma.uniformCampaignEvent.findMany({ where: { campaignId, type: { in: HISTORY_TYPES } }, orderBy: { createdAt: "asc" }, select: { type: true, unitId: true, note: true, data: true } }),
    prisma.uniformCampaignReview.findFirst({ where: { campaignId, closedAt: null }, select: { round: true } }),
  ]);
  const unitById = new Map(units.map((u) => [u.id, u]));
  const here = unitById.get(unit.id) ?? { ...unit, orgIds: [] as string[], deptNames: [] as string[] };
  const empOf = new Map(emps.map((e) => [`PA:${e.id}`, e]));
  const entryUnit = new Map(entries.map((e) => [e.employeeKey, e.unitId]));
  const now = new Date();
  const nowUnitOf = (p: (typeof people)[number]) => {
    if (p.movedTo) return unitById.get(entryUnit.get(p.employeeKey) ?? "") ?? null;
    if (p.reviewFlag === "MOVED_IN" || p.reviewFlag === "MANUAL_IN" || !p.employeeKey.startsWith("PA:")) return here;
    const e = empOf.get(p.employeeKey);
    if (!e) return here;
    if (e.dateQuit && e.dateQuit <= now) return null;
    return inScope(e, here) ? here : units.find((u) => inScope(e, u)) ?? null;
  };
  // Ra ngoài kế hoạch: thư ký có phạm vi phòng ban Workday của người đó (đúng đơn vị, không thì đơn vị cha gần nhất).
  const outOrgs = new Set<string>();
  const nowUnits = new Map(people.map((p) => [p.employeeKey, nowUnitOf(p)]));
  for (const p of people) {
    const e = empOf.get(p.employeeKey);
    if (!nowUnits.get(p.employeeKey) && e?.orgStructureId && !(e.dateQuit && e.dateQuit <= now)) outOrgs.add(e.orgStructureId);
  }
  const outSec = new Map<string, string>();
  if (outOrgs.size) {
    const [orgs, scopes] = await Promise.all([
      prisma.assetOrg.findMany({ select: { id: true, name: true } }),
      prisma.uniformSecretaryScope.findMany({ where: { scopeType: "ORG" }, select: { scopeValue: true, user: { select: { name: true, email: true } } } }),
    ]);
    const nameOf = new Map(orgs.map((o) => [o.id, o.name.toLowerCase()]));
    for (const oid of outOrgs) {
      const n = nameOf.get(oid);
      if (!n) continue;
      let best = -1; let who: string[] = [];
      for (const sc of scopes) {
        const sn = nameOf.get(sc.scopeValue);
        if (!sn || !(sn === n || n.startsWith(`${sn}|`))) continue;
        const nm = sc.user.name ?? sc.user.email;
        if (sn.length > best) { best = sn.length; who = [nm]; } else if (sn.length === best && !who.includes(nm)) who.push(nm);
      }
      if (who.length) outSec.set(oid, who.join(", "));
    }
  }
  // Diễn biến từng người + nơi đăng ký ĐẦU TIÊN (lần chuyển đầu tiên — rà soát lần 2, 3 không làm lệch "Lúc đăng ký").
  const want = new Set(keys);
  const history = new Map<string, ReviewCompareRow["history"]>();
  const origin = new Map<string, string>();
  for (const ev of events) {
    const d = (ev.data ?? {}) as { employeeKey?: string; round?: number; manual?: boolean; name?: string; toName?: string };
    if (!d.employeeKey || !want.has(d.employeeKey)) continue;
    if (ev.type === "REVIEW_MOVE_OUT" && ev.unitId && !origin.has(d.employeeKey)) origin.set(d.employeeKey, ev.unitId);
    const text = historyText(ev.type, ev.note, d, ev.unitId ? unitById.get(ev.unitId)?.name ?? null : null);
    history.set(d.employeeKey, [...(history.get(d.employeeKey) ?? []), { round: Number(d.round ?? 0), text, by: d.manual || ev.type === "REVIEW_UNMARK" || ev.type === "REVIEW_UNMOVE" ? "TK" : "WD" }]);
  }
  const out: Record<string, ReviewCompareRow> = {};
  for (const p of people) {
    const reg = unitById.get(origin.get(p.employeeKey) ?? "") ?? here;
    const hist = history.get(p.employeeKey) ?? [];
    const nowU = nowUnits.get(p.employeeKey) ?? null;
    const e = empOf.get(p.employeeKey);
    const quit = !!e?.dateQuit && e.dateQuit <= now;
    out[p.employeeKey] = {
      regSite: reg.name, regSecretary: reg.secretaryName,
      nowSite: nowU?.name ?? (quit ? null : e?.department ?? null),
      nowDept: e?.department ?? null,
      nowSecretary: nowU ? nowU.secretaryName : e?.orgStructureId ? outSec.get(e.orgStructureId) ?? null : null,
      inPlan: !!nowU, quit,
      siteChanged: quit || !nowU || nowU.id !== reg.id,
      history: hist,
      changedNow: !!open && hist.some((h) => h.round === open.round),
    };
  }
  return out;
}

export interface EntryInput {
  employeeKey: string;
  declined?: string | null;
  /** itemId -> lựa chọn */
  choices?: Record<string, { form?: string | null; size?: string | null; extraQty?: number | null; extraReason?: string | null }>;
  /** Thêm người: Workday ngoài phạm vi (PA:) hoặc ngoài Workday (EXT:new) */
  name?: string;
  gender?: string | null;
  code?: string | null;
  external?: { type?: string; company?: string; reason?: string } | null;
  remove?: boolean;
}

/** Lưu nháp (tự lưu). Thư ký đơn vị; HC khi nhập thay. */
export async function saveUnitEntries(campaignId: string, unitId: string, rows: EntryInput[], actor: UniformActor) {
  const c = await loadCampaign(campaignId);
  const unit = await loadUnit(campaignId, unitId);
  const now = new Date();
  const past = isPastDeadline(effectiveDeadline(unit.deadline, c.deadline), now);
  const proxy = isUniformHc(actor) && c.status === CAMPAIGN_STATUS.OPEN && (unit.status === UNIT_STATUS.NOREP || !!unit.proxyById) && unit.status !== UNIT_STATUS.APPROVED;
  const normal = ownsUnit(actor, unit) && canSecretaryEdit(c.status, unit.status, past);
  // RÀ SOÁT (Thy 09/11/2026): thư ký chọn size cho NGƯỜI MỚI vào đơn vị sau khi đã chốt. Chưa đặt NCC ⇒ cộng vào
  // số đặt hàng (NEW); đã đặt NCC ⇒ lấy từ tồn dư của chiến dịch khi gửi hàng (NEW_LATE), không đủ thì chờ đợt sau.
  const reviewing = !proxy && !normal && ownsUnit(actor, unit) && unit.reviewStatus === "PENDING" && !unit.shipStatus
    && !!(await prisma.uniformCampaignReview.findFirst({ where: { campaignId, closedAt: null }, select: { id: true } }));
  if (!proxy && !normal && !reviewing)
    throw new AppError(past ? "Đã quá hạn đăng ký" : "Danh sách đang khoá, không sửa được", 400);
  if (!Array.isArray(rows) || rows.length > 2000) throw new AppError("Dữ liệu không hợp lệ", 400);
  const newFlag = c.status === CAMPAIGN_STATUS.ORDERED ? "NEW_LATE" : "NEW";
  if (reviewing) {
    if (!c.allowNewHires) throw new AppError("Kế hoạch này không cho bổ sung người mới — liên hệ P.HC", 400);
    if (rows.some((r) => r.remove || !String(r.employeeKey ?? "").startsWith("PA:")))
      throw new AppError("Khi rà soát chỉ chọn size cho người mới vào đơn vị", 400);
    const keys = rows.map((r) => String(r.employeeKey));
    const had = await prisma.uniformCampaignEntry.findMany({ where: { campaignId, employeeKey: { in: keys } }, select: { employeeKey: true, employeeName: true, unitId: true, reviewFlag: true } });
    const old = had.find((h) => h.unitId !== unitId || !["NEW", "NEW_LATE", "WAIT_NEXT"].includes(h.reviewFlag ?? ""));
    if (old) throw new AppError(`${old.employeeName} đã có size từ trước — dùng Báo nghỉ / chuyển đi nếu cần`, 400);
    const { emps } = await loadWorkforce(c, now);
    const scope = new Set(emps.filter((e) => inScope(e, unit)).map((e) => `PA:${e.id}`));
    const outside = keys.find((k) => !scope.has(k));
    if (outside) throw new AppError("Người này không thuộc đơn vị theo Workday hiện tại", 400);
  }
  const items = new Map(c.items.map((i) => [i.id, i]));

  // Hồ sơ Workday cho các khoá PA: (thêm người ngoài phạm vi phải là người đang làm).
  const paIds = rows.map((r) => r.employeeKey).filter((k) => k.startsWith("PA:")).map((k) => k.slice(3));
  const profiles = new Map((await prisma.assetEmployee.findMany({ where: { id: { in: paIds } }, select: { id: true, code: true, name: true, gender: true, dateQuit: true } })).map((p) => [`PA:${p.id}`, p]));

  await prisma.$transaction(async (tx) => {
    for (const r of rows) {
      let key = String(r.employeeKey ?? "");
      if (r.remove) {
        await tx.uniformCampaignEntry.deleteMany({ where: { campaignId, unitId, employeeKey: key } });
        continue;
      }
      let profile: { code: string | null; name: string; gender: string | null; external: unknown } | null = null;
      if (key.startsWith("PA:")) {
        const p = profiles.get(key);
        if (!p) throw new AppError("Không tìm thấy nhân viên trên Workday", 400);
        profile = { code: p.code, name: p.name, gender: p.gender === "nam" ? "NAM" : p.gender === "nu" ? "NU" : null, external: null };
      } else if (key === "EXT:new" || key.startsWith("EXT:")) {
        if (!c.allowExternal) throw new AppError("Kế hoạch này không cho thêm người ngoài Workday", 400);
        if (key === "EXT:new") key = `EXT:${cryptoId()}`;
        const name = String(r.name ?? "").trim().slice(0, 120);
        if (!name) throw new AppError("Người ngoài Workday cần họ tên", 400);
        profile = { code: null, name, gender: r.gender === "NU" ? "NU" : r.gender === "NAM" ? "NAM" : null, external: r.external ?? null };
      } else throw new AppError("Mã nhân viên không hợp lệ", 400);

      const lock = await tx.uniformCampaignEntry.findFirst({ where: { campaignId, employeeKey: key, unitId: { not: unitId } }, select: { unit: { select: { name: true } } } });
      if (lock) throw new AppError(`${profile.name} đã có trong danh sách của ${lock.unit.name}`, 400);

      const declined = r.declined ? String(r.declined).trim().slice(0, 120) : null;
      for (const it of c.items) {
        const ch = r.choices?.[it.id] ?? {};
        const form = declined ? null : (ch.form ?? defaultForm(it, profile.gender));
        const size = declined ? null : (ch.size ? String(ch.size).toUpperCase() : null);
        const extraQty = declined || reviewing ? null : (ch.extraQty ?? null);
        const extraReason = extraQty ? String(ch.extraReason ?? "").trim().slice(0, 300) : null;
        const err = declined ? null : validateChoice(items.get(it.id)!, { form, size, extraQty, extraReason });
        if (err) throw new AppError(`${profile.name} · ${it.name}: ${err}`, 400);
        const data = {
          campaignId, unitId, itemId: it.id, employeeKey: key, employeeCode: profile.code, employeeName: profile.name,
          gender: profile.gender, form: formsOf(it).length ? form : null, size, declined, extraQty, extraReason,
          extraDecision: extraQty ? "PENDING" : null, external: (profile.external ?? undefined) as Prisma.InputJsonValue | undefined,
          updatedById: actor.userId,
          ...(reviewing ? { reviewFlag: newFlag, reviewNote: newFlag === "NEW" ? "Mới vào sau khi chốt — cộng vào đơn đặt NCC" : "Mới vào sau khi đặt NCC — lấy từ tồn kế hoạch" } : {}),
        };
        await tx.uniformCampaignEntry.upsert({
          where: { campaignId_employeeKey_itemId: { campaignId, employeeKey: key, itemId: it.id } },
          create: data, update: data,
        });
      }
    }
    if (proxy && !unit.proxyById) await tx.uniformCampaignUnit.update({ where: { id: unitId }, data: { proxyById: actor.userId, status: UNIT_STATUS.DRAFT } });
  });
  return { ok: true };
}

const cryptoId = () => randomBytes(8).toString("hex");

/** Còn ai chưa xong (chưa có size ở món có size, chưa bấm không nhận). */
async function missingCount(campaignId: string, unitId: string) {
  const sheet = await prisma.uniformCampaign.findUnique({ where: { id: campaignId }, include: { items: true } });
  const unit = await prisma.uniformCampaignUnit.findUnique({ where: { id: unitId } });
  const { emps } = await loadWorkforce(sheet!);
  const entries = await prisma.uniformCampaignEntry.findMany({ where: { campaignId } });
  const mineKeys = new Set(entries.filter((e) => e.unitId === unitId).map((e) => e.employeeKey));
  const other = new Set(entries.filter((e) => e.unitId !== unitId).map((e) => e.employeeKey));
  const people = new Set([...emps.filter((e) => inScope(e, unit!)).map((e) => `PA:${e.id}`).filter((k) => !other.has(k)), ...mineKeys]);
  const sized = sheet!.items.filter((i) => formsOf(i).length > 0);
  let miss = 0;
  for (const k of people) {
    const rows = entries.filter((e) => e.unitId === unitId && e.employeeKey === k);
    if (rows.some((r) => r.declined)) continue;
    if (!sized.every((it) => rows.some((r) => r.itemId === it.id && r.size))) miss++;
  }
  return { miss, people: [...people], sheet: sheet! };
}

/** Món không size: người có nhận mà chưa có dòng ⇒ tạo dòng 1 cái. */
async function fillNoSizeItems(tx: Tx, campaignId: string, unitId: string, people: string[], items: { id: string; sizeKind: string }[], actor: UniformActor) {
  const noSize = items.filter((i) => formsOf(i).length === 0);
  if (noSize.length === 0) return;
  const entries = await tx.uniformCampaignEntry.findMany({ where: { campaignId, unitId } });
  const paIds = people.filter((k) => k.startsWith("PA:")).map((k) => k.slice(3));
  const profiles = new Map((await tx.assetEmployee.findMany({ where: { id: { in: paIds } }, select: { id: true, code: true, name: true, gender: true } })).map((p) => [`PA:${p.id}`, p]));
  for (const k of people) {
    const rows = entries.filter((e) => e.employeeKey === k);
    if (rows.some((r) => r.declined)) continue;
    for (const it of noSize) {
      if (rows.some((r) => r.itemId === it.id)) continue;
      const p = profiles.get(k);
      const any = rows[0];
      await tx.uniformCampaignEntry.create({
        data: {
          campaignId, unitId, itemId: it.id, employeeKey: k, employeeCode: p?.code ?? any?.employeeCode ?? null,
          employeeName: p?.name ?? any?.employeeName ?? k, gender: p ? (p.gender === "nam" ? "NAM" : p.gender === "nu" ? "NU" : null) : any?.gender ?? null,
          updatedById: actor.userId,
        },
      });
    }
  }
}

/**
 * Thông tin giao nhận (Thy 10/11/2026): người nhận + SĐT + tỉnh/thành + phường/xã + số nhà/đường, bắt buộc đủ.
 * Trả các cột lưu trên đơn vị, kèm deliveryAddress ghép sẵn để hiện / xuất Excel.
 */
/** Người đã chuyển khỏi đơn vị khi rà soát (sự kiện REVIEW_MOVE_OUT) mà size hiện nằm ở đơn vị khác. */
async function movedOutRows(campaignId: string, unitId: string) {
  const ev = await prisma.uniformCampaignEvent.findMany({ where: { campaignId, unitId, type: "REVIEW_MOVE_OUT" }, orderBy: { createdAt: "desc" }, select: { data: true } });
  const latest = new Map<string, { toName: string }>();
  for (const e of ev) {
    const d = (e.data ?? {}) as { employeeKey?: string; toName?: string };
    if (d.employeeKey && !latest.has(d.employeeKey)) latest.set(d.employeeKey, { toName: d.toName ?? "" });
  }
  if (!latest.size) return [];
  const rows = await prisma.uniformCampaignEntry.findMany({ where: { campaignId, employeeKey: { in: [...latest.keys()] }, unitId: { not: unitId } }, include: { unit: { select: { name: true, shipStatus: true } } } });
  const byKey = new Map<string, typeof rows>();
  for (const r of rows) byKey.set(r.employeeKey, [...(byKey.get(r.employeeKey) ?? []), r]);
  return [...byKey].map(([k, rs]) => ({
    employeeKey: k, code: rs[0].employeeCode, name: rs[0].employeeName, gender: rs[0].gender, dept: null, flags: [] as string[],
    hint: null, lockedBy: null, declined: null, reviewFlag: null, reviewNote: null, reviewNew: false, wdLabel: null,
    movedTo: rs[0].unit.name || latest.get(k)!.toName,
    /** Thư ký báo chuyển (chưa có trên Workday) ⇒ đơn vị cũ hoàn tác được. */
    manualMove: rs.every((r) => r.reviewFlag === "MANUAL_IN"),
    canUndoMove: rs.every((r) => r.reviewFlag === "MANUAL_IN") && !rs[0].unit.shipStatus,
    choices: Object.fromEntries(rs.map((r) => [r.itemId, { form: r.form, size: r.size, extraQty: r.extraQty, extraReason: r.extraReason, extraDecision: r.extraDecision, swappedTo: null, swapCode: null }])),
  }));
}

export function parseDelivery(input: unknown) {
  const d = (input ?? {}) as Record<string, unknown>;
  const t = (k: string, max: number) => String(d[k] ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const name = t("name", 120), province = t("province", 80), ward = t("ward", 80), street = t("street", 200);
  const phone = String(d.phone ?? "").replace(/[\s.()-]/g, "").replace(/^\+84/, "0");
  if (name.length < 2) throw new AppError("Nhập họ tên người nhận hàng", 400);
  if (!/^0\d{9}$/.test(phone)) throw new AppError("Số điện thoại người nhận chưa đúng (10 số, bắt đầu bằng 0)", 400);
  if (!province) throw new AppError("Chọn tỉnh / thành phố giao hàng", 400);
  if (!ward) throw new AppError("Chọn phường / xã giao hàng", 400);
  if (street.length < 2) throw new AppError("Nhập số nhà, tên đường hoặc toà nhà / khu", 400);
  return {
    deliveryName: name, deliveryPhone: phone, deliveryProvince: province, deliveryWard: ward, deliveryStreet: street,
    deliveryAddress: `${street}, ${ward}, ${province}`,
  };
}

/** Điền sẵn: thông tin đơn vị này đã nhập, không có thì lần gần nhất của cùng thư ký / cùng đơn vị; SĐT thư ký từ Workday. */
async function suggestDelivery(unit: Parameters<typeof suggestDeliveryBase>[0]) {
  // Email thư ký luôn kèm theo (Thy 19/11/2026) — chỉ hiển thị trong form, không lưu riêng (đơn vị đã có secretaryEmail).
  return { ...(await suggestDeliveryBase(unit)), email: unit.secretaryEmail };
}

async function suggestDeliveryBase(unit: { id: string; key: string; secretaryUserId: string | null; secretaryName: string | null; secretaryEmail: string | null; deliveryName: string | null; deliveryPhone: string | null; deliveryProvince: string | null; deliveryWard: string | null; deliveryStreet: string | null; deliveryAddress: string | null }) {
  const pick = (u: typeof unit) => ({ name: u.deliveryName, phone: u.deliveryPhone, province: u.deliveryProvince, ward: u.deliveryWard, street: u.deliveryStreet ?? (u.deliveryProvince ? null : u.deliveryAddress) });
  if (unit.deliveryAddress) return pick(unit);
  const prev = await prisma.uniformCampaignUnit.findFirst({
    where: { id: { not: unit.id }, deliveryAddress: { not: null }, OR: [{ key: unit.key }, ...(unit.secretaryUserId ? [{ secretaryUserId: unit.secretaryUserId }] : [])] },
    orderBy: { sentAt: "desc" },
  });
  if (prev) return pick(prev);
  const me = unit.secretaryEmail ? await prisma.assetEmployee.findFirst({ where: { businessEmail: { equals: unit.secretaryEmail, mode: "insensitive" } }, select: { name: true } }) : null;
  const phone = unit.secretaryEmail ? (await secretaryPhones([unit.secretaryEmail])).get(unit.secretaryEmail.toLowerCase()) ?? null : null;
  return { name: me?.name ?? unit.secretaryName?.split(",")[0]?.trim() ?? null, phone, province: null, ward: null, street: null };
}

/**
 * SĐT thư ký theo email công ty (Thy 19/11/2026). Ưu tiên hồ sơ nhân viên (Workday/PA); hồ sơ trống thì lấy
 * số chính thư ký đã gõ ở lần Gửi P.HC gần nhất — chỉ khi người nhận hàng hôm đó là CHÍNH họ (trùng tên),
 * để không lấy nhầm số chỉ huy/thủ kho công trường.
 */
export async function secretaryPhones(emails: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const want = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (!want.length) return out;
  const emps = await prisma.assetEmployee.findMany({
    where: { businessEmail: { in: want, mode: "insensitive" } },
    select: { businessEmail: true, name: true, mobilePhone: true },
  });
  const nameOf = new Map<string, string>();
  for (const e of emps) {
    const k = e.businessEmail!.toLowerCase();
    if (e.mobilePhone?.trim() && !out.has(k)) out.set(k, e.mobilePhone.trim());
    if (e.name && !nameOf.has(k)) nameOf.set(k, e.name);
  }
  const rest = want.filter((k) => !out.has(k));
  if (!rest.length) return out;
  const fold = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").replace(/\s+/g, " ").trim().toLowerCase();
  const units = await prisma.uniformCampaignUnit.findMany({
    where: { secretaryEmail: { in: rest, mode: "insensitive" }, deliveryPhone: { not: null }, deliveryName: { not: null } },
    orderBy: { sentAt: "desc" },
    select: { secretaryEmail: true, secretaryName: true, deliveryName: true, deliveryPhone: true },
  });
  for (const u of units) {
    const k = u.secretaryEmail!.toLowerCase();
    if (out.has(k)) continue;
    const names = [nameOf.get(k), ...(u.secretaryName ?? "").split(",")].filter((x): x is string => !!x?.trim()).map(fold);
    if (names.includes(fold(u.deliveryName!))) out.set(k, u.deliveryPhone!);
  }
  return out;
}

export async function submitUnit(campaignId: string, unitId: string, actor: UniformActor, delivery?: unknown) {
  const c = await loadCampaign(campaignId);
  const unit = await loadUnit(campaignId, unitId);
  if (!ownsUnit(actor, unit)) throw new AppError("Đơn vị này không thuộc phạm vi của bạn", 403);
  // Thông tin giao nhận bắt buộc khi Gửi HC (Thy 09–10/11/2026) — HC gửi hàng về đây.
  const deliveryFields = parseDelivery(delivery);
  if (!canSecretaryEdit(c.status, unit.status, isPastDeadline(effectiveDeadline(unit.deadline, c.deadline), new Date())))
    throw new AppError("Không gửi được: danh sách đang khoá hoặc đã quá hạn", 400);
  const { miss, people, sheet } = await missingCount(campaignId, unitId);
  if (miss > 0) throw new AppError(`Còn ${miss} người chưa chọn size`, 400);
  await prisma.$transaction(async (tx) => {
    await fillNoSizeItems(tx, campaignId, unitId, people, sheet.items, actor);
    await tx.uniformCampaignUnit.update({ where: { id: unitId }, data: { status: UNIT_STATUS.SENT, sentAt: new Date(), ...deliveryFields } });
    await logEvent(tx, campaignId, unit.status === UNIT_STATUS.RETURNED ? "RESEND" : "SEND", actor, { unitId });
  });
  notifyUnitSent(campaignId, unitId).catch(() => undefined);
  return { ok: true };
}

export async function withdrawUnit(campaignId: string, unitId: string, actor: UniformActor) {
  const c = await loadCampaign(campaignId);
  const unit = await loadUnit(campaignId, unitId);
  if (!ownsUnit(actor, unit)) throw new AppError("Đơn vị này không thuộc phạm vi của bạn", 403);
  if (unit.status !== UNIT_STATUS.SENT || c.status !== CAMPAIGN_STATUS.OPEN || isPastDeadline(effectiveDeadline(unit.deadline, c.deadline), new Date()))
    throw new AppError("Chỉ rút lại được khi P.HC chưa chốt và còn hạn", 400);
  await prisma.$transaction(async (tx) => {
    await tx.uniformCampaignUnit.update({ where: { id: unitId }, data: { status: UNIT_STATUS.DRAFT } });
    await logEvent(tx, campaignId, "WITHDRAW", actor, { unitId });
  });
  return { ok: true };
}

/** HC chốt danh sách đơn vị. decisions: entryKey(employeeKey|itemId) -> APPROVED | ONE cho từng người xin thêm. */
export async function approveUnit(campaignId: string, unitId: string, decisions: Record<string, "APPROVED" | "ONE">, actor: UniformActor) {
  requireHcActor(actor);
  const c = await loadCampaign(campaignId);
  const unit = await loadUnit(campaignId, unitId);
  const proxy = !!unit.proxyById && (unit.status === UNIT_STATUS.DRAFT || unit.status === UNIT_STATUS.NOREP);
  if (unit.status !== UNIT_STATUS.SENT && !proxy) throw new AppError("Đơn vị chưa gửi danh sách", 400);
  if (proxy) {
    const { miss, people, sheet } = await missingCount(campaignId, unitId);
    if (miss > 0) throw new AppError(`Còn ${miss} người chưa chọn size`, 400);
    await prisma.$transaction((tx) => fillNoSizeItems(tx, campaignId, unitId, people, sheet.items, actor));
  }
  const pending = await prisma.uniformCampaignEntry.findMany({ where: { unitId, extraQty: { not: null }, declined: null } });
  for (const p of pending) {
    const d = decisions?.[`${p.employeeKey}|${p.itemId}`] ?? (proxy ? "APPROVED" : undefined);
    if (d !== "APPROVED" && d !== "ONE") throw new AppError(`Chưa trả lời phần xin thêm của ${p.employeeName}`, 400);
  }
  await prisma.$transaction(async (tx) => {
    for (const p of pending) {
      const d = decisions?.[`${p.employeeKey}|${p.itemId}`] ?? "APPROVED";
      await tx.uniformCampaignEntry.update({ where: { id: p.id }, data: { extraDecision: d } });
    }
    await tx.uniformCampaignUnit.update({ where: { id: unitId }, data: { status: UNIT_STATUS.APPROVED, approvedAt: new Date(), approvedById: actor.userId } });
    await logEvent(tx, campaignId, proxy ? "PROXY_APPROVE" : "APPROVE", actor, { unitId });
  });
  if (!proxy) notifyUnitApproved(campaignId, unitId).catch(() => undefined);
  void c;
  return { ok: true };
}

export async function returnUnit(campaignId: string, unitId: string, reason: string, actor: UniformActor) {
  requireHcActor(actor);
  const unit = await loadUnit(campaignId, unitId);
  if (unit.status !== UNIT_STATUS.SENT) throw new AppError("Chỉ trả lại được đơn vị đang chờ chốt", 400);
  const why = String(reason ?? "").trim().slice(0, 1000);
  if (!why) throw new AppError("Cần ghi lý do trả lại", 400);
  await prisma.$transaction(async (tx) => {
    await tx.uniformCampaignUnit.update({ where: { id: unitId }, data: { status: UNIT_STATUS.RETURNED, returnedAt: new Date(), returnReason: why } });
    await logEvent(tx, campaignId, "RETURN", actor, { unitId, note: why });
  });
  notifyUnitReturned(campaignId, unitId).catch(() => undefined);
  return { ok: true };
}

// ─── Nhắc, đổi hạn, gán thư ký ───────────────────────────────────────────────

export async function remindUnits(campaignId: string, unitIds: string[] | null, message: string | null, actor: UniformActor) {
  requireHcActor(actor);
  const c = await loadCampaign(campaignId);
  if (c.status !== CAMPAIGN_STATUS.OPEN) throw new AppError("Kế hoạch không còn mở", 400);
  const units = await prisma.uniformCampaignUnit.findMany({
    where: { campaignId, status: { in: [UNIT_STATUS.DRAFT, UNIT_STATUS.RETURNED] }, secretaryEmail: { not: null }, ...(unitIds?.length ? { id: { in: unitIds } } : {}) },
  });
  if (units.length === 0) throw new AppError("Không có đơn vị nào cần nhắc", 400);
  const msg = message ? String(message).trim().slice(0, 500) : null;
  let sent = 0;
  for (const u of units) {
    const r = await notifyRemind(campaignId, u.id, msg).catch(() => ({ sent: false }));
    if (r.sent) sent++;
  }
  await prisma.$transaction(async (tx) => {
    await tx.uniformCampaignUnit.updateMany({ where: { id: { in: units.map((u) => u.id) } }, data: { lastRemindedAt: new Date() } });
    await logEvent(tx, campaignId, "REMIND", actor, { note: msg, data: { units: units.map((u) => u.name) } });
  });
  return { units: units.length, sent };
}

export async function changeDeadline(campaignId: string, date: string, unitIds: string[] | null, reason: string | null, notify: boolean, actor: UniformActor) {
  requireHcActor(actor);
  const c = await loadCampaign(campaignId);
  if (c.status !== CAMPAIGN_STATUS.OPEN && c.status !== CAMPAIGN_STATUS.DRAFT) throw new AppError("Kế hoạch đã khoá sổ", 400);
  const d = parseDay(date);
  if (isPastDeadline(d, new Date())) throw new AppError("Hạn mới phải từ hôm nay trở đi", 400);
  const why = reason ? String(reason).trim().slice(0, 500) : null;
  const some = Array.isArray(unitIds) && unitIds.length > 0;
  await prisma.$transaction(async (tx) => {
    if (some) await tx.uniformCampaignUnit.updateMany({ where: { campaignId, id: { in: unitIds! } }, data: { deadline: d } });
    else await tx.uniformCampaign.update({ where: { id: campaignId }, data: { deadline: d } });
    await logEvent(tx, campaignId, "DEADLINE", actor, { note: why, data: { date, units: some ? unitIds : "ALL" } });
  });
  if (notify && c.status === CAMPAIGN_STATUS.OPEN) notifyDeadlineChanged(campaignId, some ? unitIds! : null, why).catch(() => undefined);
  return { ok: true };
}

/** scope "unit" = thành thư ký đồng phục của đơn vị (cấp vai trò + phạm vi); "camp" = chỉ chiến dịch này. */
export async function assignUnitSecretary(campaignId: string, unitId: string, email: string, scope: "unit" | "camp", actor: UniformActor) {
  requireHcActor(actor);
  const c = await loadCampaign(campaignId);
  if (c.status !== CAMPAIGN_STATUS.OPEN) throw new AppError("Kế hoạch không còn mở", 400);
  const unit = await loadUnit(campaignId, unitId);
  const e = String(email ?? "").trim().toLowerCase();
  if (!e) throw new AppError("Chưa chọn người", 400);
  if (scope === "unit") {
    const { assignSecretaryManually } = await import("./uniform-secretary-suggest.service");
    if (unit.key.startsWith("PRJ:")) await assignSecretaryManually(e, "PROJECT", unit.key.slice(4), actor.userId);
    else for (const org of unit.orgIds) await assignSecretaryManually(e, "ORG", org, actor.userId);
  }
  let user = await prisma.user.findUnique({ where: { email: e }, select: { id: true, name: true, email: true } });
  if (!user) {
    const emp = await prisma.assetEmployee.findFirst({ where: { businessEmail: { equals: e, mode: "insensitive" } }, select: { name: true } });
    if (!emp) throw new AppError("Không tìm thấy nhân viên có email này", 404);
    user = await prisma.user.create({ data: { email: e, name: emp.name }, select: { id: true, name: true, email: true } });
  }
  await prisma.$transaction(async (tx) => {
    await tx.uniformCampaignUnit.update({
      where: { id: unitId },
      data: { secretaryUserId: user!.id, secretaryName: user!.name, secretaryEmail: user!.email, coSecretaryIds: [], coSecretaryEmails: [], status: unit.status === UNIT_STATUS.NOREP ? UNIT_STATUS.DRAFT : unit.status },
    });
    await logEvent(tx, campaignId, "ASSIGN", actor, { unitId, note: `${user!.name} (${scope === "unit" ? "thư ký của đơn vị" : "chỉ kế hoạch này"})` });
  });
  notifySecretaryAssigned(campaignId, unitId).catch(() => undefined);
  return { ok: true };
}

/** Danh sách gợi ý thư ký cho đơn vị chưa có thư ký: Project Administrator trong đơn vị, người từng nhập đồng phục. */
export async function suggestSecretaries(campaignId: string, unitId: string, actor: UniformActor) {
  requireHcActor(actor);
  const unit = await loadUnit(campaignId, unitId);
  const emps = await prisma.assetEmployee.findMany({
    where: { orgStructureId: { in: unit.orgIds }, businessEmail: { not: null }, OR: [{ dateQuit: null }, { dateQuit: { gt: new Date() } }] },
    select: { code: true, name: true, businessEmail: true, jobTitle: true, department: true },
  });
  const users = await prisma.user.findMany({ where: { email: { in: emps.map((e) => e.businessEmail!.toLowerCase()) } }, select: { id: true, email: true } });
  const creators = users.length
    ? await prisma.uniformRequest.groupBy({ by: ["createdById"], _count: { _all: true }, where: { createdById: { in: users.map((u) => u.id) } } })
    : [];
  const reqCount = new Map(users.map((u) => [u.email.toLowerCase(), creators.find((c) => c.createdById === u.id)?._count._all ?? 0]));
  const scored = emps.map((e) => {
    const admin = /administrator|thư ký|thu ky|admin/i.test(e.jobTitle ?? "");
    const n = reqCount.get(e.businessEmail!.toLowerCase()) ?? 0;
    return {
      email: e.businessEmail!, name: e.name, code: e.code, title: e.jobTitle, dept: e.department,
      why: [admin ? "Chức danh Workday là thư ký / admin, cùng đơn vị" : null, n ? `Đã nhập yêu cầu đồng phục ${n} lần` : null].filter(Boolean).join(" · "),
      score: (admin ? 2 : 0) + Math.min(n, 3),
    };
  }).filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, 5);
  return scored;
}

// ─── Khoá sổ ─────────────────────────────────────────────────────────────────

export async function previewClose(campaignId: string, actor: UniformActor) {
  requireHcActor(actor);
  const c = await getCampaign(campaignId, actor);
  const pick = (s: string[]) => c.units.filter((u) => s.includes(u.status));
  return {
    approved: pick([UNIT_STATUS.APPROVED]).map((u) => ({ name: u.name, nam: u.nam, nu: u.nu, uni: u.uni })),
    waiting: pick([UNIT_STATUS.SENT]).map((u) => ({ name: u.name, nam: u.nam, nu: u.nu, uni: u.uni })),
    // Kèm thư ký phụ trách để HC biết nhắc ai (Thy 09/11/2026 — hộp Khoá sổ ở danh sách chiến dịch).
    late: pick([UNIT_STATUS.DRAFT, UNIT_STATUS.NOREP, UNIT_STATUS.RETURNED]).map((u) => ({ name: u.name, status: u.status, hasSecretary: !!u.secretaryEmail, secretaryName: u.secretaryName, secretaryEmail: u.secretaryEmail, done: u.done, total: u.total })),
  };
}

export async function closeCampaign(campaignId: string, notify: boolean, actor: UniformActor) {
  requireHcActor(actor);
  const c = await loadCampaign(campaignId);
  if (c.status !== CAMPAIGN_STATUS.OPEN) throw new AppError("Kế hoạch không ở trạng thái đang mở", 400);
  const late = await prisma.uniformCampaignUnit.findMany({ where: { campaignId, status: { in: [UNIT_STATUS.DRAFT, UNIT_STATUS.NOREP, UNIT_STATUS.RETURNED] } }, select: { id: true } });
  await prisma.$transaction(async (tx) => {
    await tx.uniformCampaignUnit.updateMany({ where: { id: { in: late.map((u) => u.id) } }, data: { status: UNIT_STATUS.LATE } });
    await tx.uniformCampaign.update({ where: { id: campaignId }, data: { status: CAMPAIGN_STATUS.CLOSED, closedAt: new Date() } });
    await logEvent(tx, campaignId, "CLOSE", actor, { data: { late: late.length } });
  });
  if (notify) notifyCampaignClosed(campaignId, late.map((u) => u.id)).catch(() => undefined);
  return { late: late.length };
}

/** Mở lại cho một đơn vị "Không gửi kịp" (sau khoá sổ): cho chọn size, hạn riêng. Chiến dịch vẫn CLOSED với đơn vị khác. */
export async function reopenUnit(campaignId: string, unitId: string, date: string, actor: UniformActor) {
  requireHcActor(actor);
  const c = await loadCampaign(campaignId);
  if (c.status !== CAMPAIGN_STATUS.CLOSED) throw new AppError("Chỉ mở lại được khi đã khoá sổ và chưa đặt NCC", 400);
  const unit = await loadUnit(campaignId, unitId);
  if (unit.status !== UNIT_STATUS.LATE) throw new AppError("Đơn vị này không ở trạng thái Không gửi kịp", 400);
  const d = parseDay(date);
  await prisma.$transaction(async (tx) => {
    // Mở lại chiến dịch cho cả hệ thống nhưng chỉ đơn vị này sửa được (đơn vị khác đã SENT/APPROVED/LATE).
    await tx.uniformCampaign.update({ where: { id: campaignId }, data: { status: CAMPAIGN_STATUS.OPEN } });
    await tx.uniformCampaignUnit.update({ where: { id: unitId }, data: { status: unit.secretaryUserId ? UNIT_STATUS.DRAFT : UNIT_STATUS.NOREP, deadline: d } });
    await logEvent(tx, campaignId, "REOPEN_UNIT", actor, { unitId, data: { date } });
  });
  return { ok: true };
}

// ─── Tổng hợp + dự phòng ─────────────────────────────────────────────────────

export async function getSummary(campaignId: string, actor: UniformActor) {
  if (!canViewAsHc(actor)) throw new AppError("Chỉ Hành chính xem được tổng hợp", 403);
  const c = await loadCampaign(campaignId);
  const counted = await prisma.uniformCampaignUnit.findMany({
    where: { campaignId, status: c.status === CAMPAIGN_STATUS.OPEN ? { in: [UNIT_STATUS.SENT, UNIT_STATUS.APPROVED, UNIT_STATUS.DRAFT, UNIT_STATUS.RETURNED] } : { in: [UNIT_STATUS.SENT, UNIT_STATUS.APPROVED] } },
    select: { id: true, status: true },
  });
  const entries = await prisma.uniformCampaignEntry.findMany({ where: { campaignId, unitId: { in: counted.map((u) => u.id) } } });
  const reg = tally(entries, true);
  const reserves = await prisma.uniformCampaignReserve.findMany({ where: { campaignId } });
  return {
    campaign: { id: c.id, code: c.code, name: c.name, status: c.status, supplierName: c.supplierName, orderCode: c.orderCode, poNumber: c.poNumber, etaDate: c.etaDate, orderedAt: c.orderedAt, closedAt: c.closedAt },
    items: c.items,
    temporary: c.status === CAMPAIGN_STATUS.OPEN,
    registered: Object.fromEntries(reg),
    reserves: Object.fromEntries(reserves.map((r) => [`${r.itemId}|${r.form}|${r.size}`, r.qty])),
    unitsCounted: counted.filter((u) => u.status === UNIT_STATUS.SENT || u.status === UNIT_STATUS.APPROVED).length,
  };
}

export async function saveReserves(campaignId: string, rows: { itemId: string; form: string; size: string; qty: number }[], actor: UniformActor) {
  requireHcActor(actor);
  const c = await loadCampaign(campaignId);
  if (c.status === CAMPAIGN_STATUS.ORDERED) throw new AppError("Đã đặt NCC, số đặt cố định", 400);
  const ids = new Set(c.items.map((i) => i.id));
  await prisma.$transaction(async (tx) => {
    for (const r of rows ?? []) {
      if (!ids.has(r.itemId)) continue;
      const qty = Math.max(0, Math.min(9999, Math.floor(Number(r.qty) || 0)));
      const where = { campaignId_itemId_form_size: { campaignId, itemId: r.itemId, form: String(r.form ?? ""), size: String(r.size ?? "") } };
      if (qty === 0) await tx.uniformCampaignReserve.deleteMany({ where: where.campaignId_itemId_form_size });
      else await tx.uniformCampaignReserve.upsert({ where, create: { ...where.campaignId_itemId_form_size, qty }, update: { qty } });
    }
  });
  return { ok: true };
}

export async function markOrdered(campaignId: string, input: { supplierName: string; poNumber?: string | null; etaDate?: string | null }, actor: UniformActor) {
  requireHcActor(actor);
  const c = await loadCampaign(campaignId);
  if (c.status !== CAMPAIGN_STATUS.CLOSED) throw new AppError("Khoá sổ trước khi ghi nhận đặt NCC", 400);
  const supplierName = String(input.supplierName ?? "").trim().slice(0, 200);
  if (!supplierName) throw new AppError("Chưa nhập nhà cung cấp", 400);
  return prisma.$transaction(async (tx) => {
    // Mã đơn đặt hệ thống tự sinh: CDD-YYMMDD-NNN (cùng họ mã CDN/CDX/CDT của tồn chiến dịch).
    const now = new Date();
    const head = docCode("CDD", now, 0).slice(0, 11); // "CDD-261104-"
    const last = await tx.uniformCampaign.findFirst({ where: { orderCode: { startsWith: head } }, orderBy: { orderCode: "desc" }, select: { orderCode: true } });
    const orderCode = docCode("CDD", now, last?.orderCode ? Number(last.orderCode.slice(head.length)) + 1 : 1);
    await tx.uniformCampaign.update({
      where: { id: campaignId },
      data: { status: CAMPAIGN_STATUS.ORDERED, orderCode, supplierName, poNumber: input.poNumber ? String(input.poNumber).trim().slice(0, 100) : null, etaDate: input.etaDate ? parseDay(input.etaDate) : null, orderedAt: new Date() },
    });
    await logEvent(tx, campaignId, "ORDER", actor, { note: `${orderCode} · ${supplierName}` });
    return { ok: true, orderCode };
  });
}

/**
 * Ngày NCC hẹn giao (Thy 04/11): lúc gửi đơn chưa biết ngày ⇒ HC điền sau ở màn Nhận hàng, khi NCC báo.
 * Không bắt buộc; null = xoá. Chỉ khi đã đặt NCC và chưa nhập hàng.
 */
export async function setEta(campaignId: string, date: string | null, actor: UniformActor) {
  requireHcActor(actor);
  const c = await loadCampaign(campaignId);
  if (c.status !== CAMPAIGN_STATUS.ORDERED) throw new AppError("Chưa ghi nhận gửi đơn cho NCC", 400);
  if (c.receivedAt) throw new AppError("Đã nhập hàng, không đổi ngày hẹn giao", 400);
  const etaDate = date ? parseDay(date) : null;
  await prisma.$transaction(async (tx) => {
    await tx.uniformCampaign.update({ where: { id: campaignId }, data: { etaDate } });
    await logEvent(tx, campaignId, "ETA", actor, { note: date ?? "bỏ ngày hẹn" });
  });
  return { ok: true };
}

export async function listSuppliers() {
  const rows = await prisma.uniformCampaign.findMany({ where: { supplierName: { not: null } }, select: { supplierName: true }, distinct: ["supplierName"] });
  return rows.map((r) => r.supplierName!);
}

/** Dữ liệu cho 2 file Excel: số đặt hàng (món × form × size) và chi tiết từng người. */
export async function exportData(campaignId: string, actor: UniformActor) {
  const s = await getSummary(campaignId, actor);
  const units = await prisma.uniformCampaignUnit.findMany({ where: { campaignId, status: { in: [UNIT_STATUS.SENT, UNIT_STATUS.APPROVED] } }, orderBy: [{ kind: "desc" }, { name: "asc" }] });
  const entries = await prisma.uniformCampaignEntry.findMany({ where: { campaignId, unitId: { in: units.map((u) => u.id) } }, orderBy: [{ employeeName: "asc" }] });
  return { ...s, units, entries };
}

export async function listEvents(campaignId: string, actor: UniformActor) {
  if (!canViewAsHc(actor)) throw new AppError("Chỉ Hành chính xem được nhật ký", 403);
  return prisma.uniformCampaignEvent.findMany({ where: { campaignId }, orderBy: { createdAt: "desc" }, take: 300 });
}

/**
 * Nhắc tự động (worker 08:00 VN): đơn vị chưa gửi / bị trả lại, có thư ký, hạn hiệu lực còn đúng 3 ngày
 * hoặc là hôm nay. Mỗi đơn vị mỗi mốc một mail (idempotency theo ngày).
 */
/** Nhắc thư ký mỗi ngày từ N ngày trước hạn; CC trưởng đơn vị ở M ngày cuối (hôm trước hạn + ngày hết hạn). */
export const CAMPAIGN_REMIND_FROM_DAYS = 5;
export const CAMPAIGN_REMIND_CC_DAYS = 2;
export async function campaignAutoRemind(now = new Date()) {
  const units = await prisma.uniformCampaignUnit.findMany({
    where: { status: { in: [UNIT_STATUS.DRAFT, UNIT_STATUS.RETURNED] }, secretaryEmail: { not: null }, campaign: { status: CAMPAIGN_STATUS.OPEN } },
    include: { campaign: { select: { deadline: true } } },
  });
  const vn = new Date(now.getTime() + 7 * 3600_000);
  const today = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate());
  let sent = 0;
  for (const u of units) {
    const d = effectiveDeadline(u.deadline, u.campaign.deadline);
    const days = Math.round((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - today) / 86400_000);
    // HC 20/11/2026: từ 5 ngày trước hạn nhắc MỖI NGÀY tới ngày hết hạn; 2 ngày cuối CC Trưởng phòng ban / Chỉ huy trưởng.
    if (days < 0 || days > CAMPAIGN_REMIND_FROM_DAYS) continue;
    const cc = days < CAMPAIGN_REMIND_CC_DAYS;
    const r = await notifyRemind(u.campaignId, u.id, days === 0 ? "Hôm nay là hạn cuối gửi danh sách." : `Còn ${days} ngày tới hạn gửi danh sách.`, true, cc).catch(() => ({ sent: false }));
    if (r.sent) {
      sent++;
      await prisma.uniformCampaignUnit.update({ where: { id: u.id }, data: { lastRemindedAt: now } });
      await logEvent(prisma, u.campaignId, "AUTO_REMIND", null, { unitId: u.id, note: days === 0 ? `Ngày hết hạn${cc ? " · CC trưởng đơn vị" : ""}` : `Trước hạn ${days} ngày${cc ? " · CC trưởng đơn vị" : ""}` });
    }
  }
  return sent;
}

export { PRESET_SIZES };
