"use client";
/**
 * CHIẾN DỊCH ĐỒNG PHỤC — kiểu dữ liệu, hook, nhãn dùng chung (Thy 04/11/2026).
 * API: packages/api/src/routes/uniform-campaigns.ts. Chữ "chốt" (không "duyệt"); "Khoá sổ" = đóng cả chiến dịch.
 */
import useSWR from "swr";
import { fetcher, readResponseBody, responseErrorMessage } from "@/lib/fetcher";
import type { Confirmed } from "@/components/ui/confirm";
import { cn } from "@/lib/utils";

export const API = "/api/uniform/campaigns";

export type Form = "NAM" | "NU" | "UNI";
export interface CampaignItem {
  id: string; name: string; sizeKind: string; sizesNam: string[]; sizesNu: string[]; sizesUni: string[];
  allowExtra: boolean; maxExtra: number; sortOrder: number;
}
export interface CampaignFile { id: string; kind: string; fileName: string; size: number; mimeType: string }
export interface CampaignUnit {
  id: string; key: string; name: string; kind: "SITE" | "BO"; status: string;
  secretaryUserId: string | null; secretaryName: string | null; secretaryEmail: string | null;
  deadline: string | null; effectiveDeadline: string; sentAt: string | null; approvedAt: string | null;
  returnReason: string | null; proxyById: string | null; lastRemindedAt: string | null;
  total: number; done: number; nam: number; nu: number; uni: number;
  shipStatus?: string | null; omCode?: string | null; shippedAt?: string | null; receivedAt?: string | null;
  /** Địa chỉ giao nhận thư ký nhập khi Gửi HC + ảnh chứng từ ký nhận (Thy 09/11/2026). */
  deliveryAddress?: string | null;
  deliveryName?: string | null; deliveryPhone?: string | null; deliveryProvince?: string | null; deliveryWard?: string | null; deliveryStreet?: string | null;
  receipts?: { id: string; fileName: string; mimeType: string; createdAt: string }[];
  /** Rà soát danh sách (Thy 09/11/2026): PENDING | DONE | null. */
  reviewStatus?: string | null; reviewedAt?: string | null; reviewedByName?: string | null;
  /** Đếm nhãn Workday của đơn vị (chưa đổi số). */
  wd?: { quit: number; moved: number } | null;
}
/** Một đợt rà soát danh sách — mở → chốt (Thy 09/11/2026). */
export interface CampaignReview {
  id: string; round: number; deadline: string | null; note: string | null;
  openedAt: string; openedByName: string | null; openStats: { quit?: number; moved?: number; out?: number; restored?: number; units?: number } | null;
  closedAt: string | null; closedByName: string | null; closeStats: { units: number; confirmed: number; quit: number; movedIn: number; out: number; manual: number; added?: number; waitNext?: number } | null;
}
export interface Campaign {
  id: string; code: string; name: string; note: string | null; deadline: string; status: string;
  includeSite: boolean; includeOffice: boolean; allowExternal: boolean; chartMode: string; unitKeys: string[];
  /** Ngày đặt hàng NCC dự kiến + cho thư ký bổ sung người mới khi rà soát (Thy 20/11/2026). */
  orderDate?: string | null; allowNewHires?: boolean;
  /** Tiêu chí lọc người nhận (Thy 09/11/2026). */
  levelMin?: number | null; levelMax?: number | null; workerTypes?: string[]; hiredFrom?: string | null; hiredTo?: string | null;
  tenureValue?: number | null; tenureUnit?: string | null; tenureCutoff?: string | null;
  supplierName: string | null; orderCode?: string | null; poNumber: string | null; etaDate: string | null; orderedAt: string | null;
  openedAt: string | null; closedAt: string | null;
  items: CampaignItem[]; files: CampaignFile[]; units: CampaignUnit[];
  reviews?: CampaignReview[];
}
export interface CampaignListRow {
  id: string; code: string; name: string; status: string; deadline: string; openedAt: string | null; closedAt: string | null;
  /** Năm tài chính của chiến dịch tính theo ngày tạo (Thy 09/11/2026). */
  createdAt?: string;
  items: { id: string; name: string }[]; unitCount: number; sentCount: number;
  /** Cấp đặc biệt đang chờ: P.HC = đề nghị chờ duyệt · thư ký = áo chờ mình xác nhận (Thy 23/11/2026). */
  specialTodo?: number;
  /** Đơn vị HC đã chốt (có hàng) và số đã xác nhận nhận hàng — đủ ⇒ "Hoàn thành". */
  shipUnitCount?: number; receivedCount?: number;
  myUnits: {
    id: string; name: string; status: string; deadline: string;
    shipStatus?: string | null; omCode?: string | null; shippedAt?: string | null; receivedAt?: string | null;
    total?: number | null; done?: number | null; qty?: number | null;
  }[];
}
export interface Choice { form: Form | null; size: string | null; extraQty: number | null; extraReason: string | null; extraDecision: string | null; swappedTo?: string | null; swapCode?: string | null }
export interface SheetPerson {
  employeeKey: string; code: string | null; name: string; gender: "NAM" | "NU" | null; dept: string | null; flags: string[];
  added?: boolean; external?: { type?: string; company?: string; reason?: string } | null;
  lockedBy: string | null; declined: string | null; choices: Record<string, Choice>;
  /** Size áo thun đã cấp lần trước (module đồng phục thường) — chỉ để gợi ý. */
  hint?: { size: string; label: string } | null;
  /** Rà soát: QUIT | MOVED_OUT | MOVED_IN | MANUAL + ghi chú hiện cạnh tên. */
  reviewFlag?: string | null; reviewNote?: string | null;
  /** Người mới vào đơn vị — thư ký chọn size được trong lúc rà soát. */
  reviewNew?: boolean;
  /** Người mới vào sau khi gửi danh sách mà kế hoạch KHÔNG cho bổ sung người mới (20/11/2026) — không cấp đợt này. */
  newBlocked?: boolean;
  /** Nhãn Workday CHỈ ĐỂ BIẾT (chưa đổi số): QUIT | MOVE | OUT. */
  wdLabel?: { kind: string; text: string } | null;
  /** Đã chuyển sang đơn vị khác khi rà soát — vẫn hiện ở danh sách cũ, không tính ở đây. */
  movedTo?: string | null;
  /** Miền theo tỉnh nơi làm việc trên Workday; luân chuyển khác miền ⇒ regionMove (18/11/2026). */
  region?: string | null;
  regionMove?: { from: string; to: string } | null;
  /** Thư ký báo chuyển (chưa có trên Workday) ⇒ đơn vị cũ hoàn tác được. */
  canUndoMove?: boolean;
  /** Chuyển do thư ký báo (không phải theo Workday). */
  manualMove?: boolean;
}
/** Bảng rà soát (Thy 20/11/2026): công trường + thư ký lúc đăng ký so với hiện tại. */
export interface ReviewCompareRow {
  regSite: string; regSecretary: string | null;
  nowSite: string | null; nowDept: string | null; nowSecretary: string | null;
  inPlan: boolean; quit: boolean; siteChanged: boolean;
  /** Diễn biến qua các lần rà soát (cũ → mới); by WD = Workday, TK = thư ký báo. */
  history: { round: number; text: string; by: "WD" | "TK" }[];
  /** Có thay đổi trong lần rà soát đang mở. */
  changedNow: boolean;
}
export interface UnitSheet {
  campaign: { id: string; code: string; name: string; note: string | null; status: string; orderedAt?: string | null; receivedAt?: string | null; orderDate?: string | null; allowNewHires?: boolean; allowExternal: boolean; chartMode: string; items: CampaignItem[]; files: CampaignFile[] };
  unit: CampaignUnit & { pastDeadline: boolean; region?: string | null };
  people: SheetPerson[];
  /** Thông tin giao nhận điền sẵn (đơn vị này hoặc lần trước của cùng thư ký). */
  suggestedDelivery?: { name: string | null; email?: string | null; phone: string | null; province: string | null; ward: string | null; street: string | null } | null;
  review?: { round: number; deadline: string | null; note: string | null } | null;
  lastReview?: { round: number; closedAt: string | null } | null;
  movedOut?: { name: string; toName: string; at: string }[];
  compare?: Record<string, ReviewCompareRow> | null;
  /** Đơn vị khác trong chiến dịch — ô "Chuyển sang" khi báo chuyển. */
  otherUnits?: { id: string; name: string }[];
  canEdit: boolean; canProxy: boolean; canWithdraw: boolean; canDecide: boolean; isOwner: boolean;
}

const swr = { revalidateOnFocus: true, shouldRetryOnError: (e: { status?: number }) => e?.status !== 401 && e?.status !== 403 && e?.status !== 404 };
export function useCampaigns() {
  const { data, error, isLoading, mutate } = useSWR<{ data: CampaignListRow[] }>(API, fetcher, swr);
  return { rows: data?.data ?? [], error, isLoading, mutate };
}
export function useCampaign(id: string | null) {
  const { data, error, isLoading, mutate } = useSWR<{ data: Campaign }>(id ? `${API}/${id}` : null, fetcher, swr);
  return { campaign: data?.data ?? null, error, isLoading, mutate };
}
export function useUnitSheet(id: string, unitId: string | null) {
  const { data, error, isLoading, mutate } = useSWR<{ data: UnitSheet }>(unitId ? `${API}/${id}/units/${unitId}` : null, fetcher, { ...swr, revalidateOnFocus: false });
  return { sheet: data?.data ?? null, error, isLoading, mutate };
}

/**
 * Gọi API ghi. `ok` = vé xác nhận (confirmTicket) — trừ lưu nháp tự động (AUTOSAVE).
 * Hỗ trợ PUT (uniformMutate chỉ có POST/PATCH/DELETE).
 */
export const AUTOSAVE = Object.freeze({ __confirmed: true as const }) as Confirmed;
export async function campaignCall<T = unknown>(url: string, body: unknown, method: "POST" | "PUT" | "DELETE", ok: Confirmed | null): Promise<T> {
  if (!ok?.__confirmed) throw new Error("Thao tác chưa được xác nhận");
  const res = await fetch(url, { method, credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const parsed = await readResponseBody(res);
  if (!res.ok) throw new Error(responseErrorMessage(parsed, res.status));
  return (parsed as { data?: T }).data ?? (parsed as T);
}

export const CAMPAIGN_STATUS: Record<string, [string, string]> = {
  DRAFT: ["Nháp", "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"],
  OPEN: ["Đang đăng ký", "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300"],
  CLOSED: ["Đã khoá sổ", "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300"],
  ORDERED: ["Đã đặt NCC", "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"],
  CANCELLED: ["Đã huỷ", "bg-slate-100 text-slate-500"],
};
export const UNIT_STATUS: Record<string, [string, string]> = {
  NOREP: ["Chưa có thư ký", "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300"],
  DRAFT: ["Chưa gửi", "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"],
  RETURNED: ["Đã trả lại", "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300"],
  SENT: ["Chờ P.HC chốt", "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300"],
  APPROVED: ["P.HC đã chốt", "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"],
  LATE: ["Không gửi kịp", "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"],
};
export function Pill({ map, k, className }: { map: Record<string, [string, string]>; k: string; className?: string }) {
  const [label, cls] = map[k] ?? [k, "bg-slate-100 text-slate-700"];
  return <span className={cn("inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", cls, className)}>{label}</span>;
}

export const FORM_LABEL: Record<string, string> = { NAM: "Nam", NU: "Nữ", UNI: "Unisex" };
export function formsOf(item: Pick<CampaignItem, "sizeKind">): Form[] {
  switch (item.sizeKind) {
    case "SPLIT": return ["NAM", "NU"];
    case "UNISEX": return ["UNI"];
    case "MALE": return ["NAM"];
    case "FEMALE": return ["NU"];
    default: return [];
  }
}
export const sizesOf = (it: CampaignItem, f: Form | null) => (f === "NAM" ? it.sizesNam : f === "NU" ? it.sizesNu : f === "UNI" ? it.sizesUni : []);
export const defaultForm = (it: CampaignItem, g: "NAM" | "NU" | null): Form | null => {
  const fs = formsOf(it);
  if (!fs.length) return null;
  return g && fs.includes(g) ? g : fs[0];
};
export const dmy = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleDateString("vi-VN", { timeZone: "UTC" }) : "—");
export const pad2 = (n: number) => String(n).padStart(2, "0");
/** Còn N ngày tới hạn (theo ngày VN). */
export function daysLeft(deadline: string) {
  const d = new Date(deadline);
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59) - 7 * 3600_000;
  const left = Math.ceil((end - Date.now()) / 86400_000);
  return left < 0 ? "đã quá hạn" : left === 0 ? "hết hạn hôm nay" : `còn ${left} ngày`;
}

/** Ô "Nam M: 02" dùng cho tổng cộng / lịch sử (Thy 04/11). */
export function SizeChip({ label, n }: { label: string; n: number }) {
  return (
    <span className="inline-flex items-baseline gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-xs tabular-nums">
      {label}: <b className="font-semibold">{pad2(n)}</b>
    </span>
  );
}

export const inputCls = "rounded-lg border border-border bg-app px-2.5 py-1.5 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40";
export const fileUrl = (cid: string, f: CampaignFile, download = false) => `${API}/${cid}/files/${f.id}${download ? "?download=1" : ""}`;
export const FILE_KIND: Record<string, string> = { SAMPLE: "Mẫu áo", CHART: "Bảng size (nam + nữ)", CHART_NAM: "Bảng size nam", CHART_NU: "Bảng size nữ" };

/** Các khoá món|form|size theo thứ tự hiển thị. */
export const keysOf = (it: CampaignItem) =>
  formsOf(it).length ? formsOf(it).flatMap((f) => sizesOf(it, f).map((s) => ({ f: f as string, s, k: `${it.id}|${f}|${s}` }))) : [{ f: "", s: "", k: `${it.id}||` }];

/** Số theo size dạng ô "Nam M: 02" + Cộng — dùng cho phân bổ, phiếu. */
export function NeedChips({ items, need }: { items: CampaignItem[]; need: Record<string, number> }) {
  return (
    <div className="space-y-1">
      {items.map((it) => {
        const xs = keysOf(it).filter((x) => need[x.k]);
        if (!xs.length) return null;
        return (
          <div key={it.id} className="flex flex-wrap items-center gap-1">
            {items.length > 1 && <span className="text-xs text-muted">{it.name}:</span>}
            {xs.map((x) => <SizeChip key={x.k} label={x.f ? `${FORM_LABEL[x.f]} ${x.s}` : "Số cái"} n={need[x.k]} />)}
            <span className="text-xs font-semibold">Cộng: {pad2(xs.reduce((a, x) => a + need[x.k], 0))}</span>
          </div>
        );
      })}
    </div>
  );
}
