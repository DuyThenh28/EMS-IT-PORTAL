"use client";
/**
 * Hook SWR của module đồng phục — theo đúng pattern hooks/useRequests.ts.
 * Mọi lệnh gọi đi qua proxy Next.js `/api/...`, không gọi thẳng backend.
 */
import { useUniformCompany, withCompany } from "@/hooks/useUniformCompany";
import { useCallback, useMemo } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import { fetcher, readResponseBody, responseErrorMessage } from "@/lib/fetcher";
import type { Confirmed } from "@/components/ui/confirm";
import type {
  EmployeeDossier,
  EntitlementView,
  FiscalStockReport,
  IssuanceReport,
  StockBalanceRow,
  StockTransaction,
  TopupCandidate,
  UniformItem,
  UniformPolicy,
  UniformRequest,
  UniformRequestSummary,
  IssueQueueRequest,
  StockDocumentDetail,
  StockDocumentSummary,
  UniformSupplier,
  IssuanceDetailReport,
  ExternalEmployee,
  UniformAuditLog,
  UniformSyncRun,
  PendingSizeExchange,
  PendingHandback,
  PendingCancel,
  HeldItem,
  ExtraIssue,
} from "@/types/uniform";

const swrOptions = {
  revalidateOnFocus: true,
  shouldRetryOnError: (err: { status?: number }) => err?.status !== 401 && err?.status !== 403,
};

/**
 * POST/PATCH tới API qua proxy, trả về body đã parse hoặc ném lỗi có message tiếng Việt.
 * `ok` BẮT BUỘC — vé lấy từ confirmTicket() sau khi người dùng bấm xác nhận (05/10/2026), hoặc
 * CONFIRMED_IN_DIALOG khi chỗ gọi đã có hộp xác nhận riêng.
 */
export async function uniformMutate<T = unknown>(
  url: string,
  body: unknown,
  method: "POST" | "PATCH" | "DELETE",
  ok: Confirmed,
): Promise<T> {
  if (!ok?.__confirmed) throw new Error("Thao tác chưa được xác nhận");
  const res = await fetch(url, {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const parsed = await readResponseBody(res);
  if (!res.ok) throw new Error(responseErrorMessage(parsed, res.status));
  return (parsed as { data?: T }).data ?? (parsed as T);
}

// ─── Danh mục ────────────────────────────────────────────────────────────────

export function useUniformItems() {
  const { data, error, isLoading, mutate } = useSWR<{ data: UniformItem[] }>(
    "/api/uniform/catalog/items",
    fetcher,
    swrOptions,
  );
  return { items: data?.data ?? [], error, isLoading, mutate };
}

// ─── Nhân viên & định mức ────────────────────────────────────────────────────

/** Tra nhân viên bằng email / mã nhân viên / họ tên — cả ba (BR-33b). */
/** Thư ký đang phụ trách TẤT CẢ các nhân viên này — người tạo giùm chọn trong danh sách (07/10/2026). */
export function useSecretariesFor(employeeKeys: string[]) {
  const keys = [...new Set(employeeKeys)].sort().join(",");
  const { data, isLoading } = useSWR<{ data: { id: string; name: string; email: string }[] }>(
    keys ? `/api/uniform/requests/secretaries?keys=${encodeURIComponent(keys)}` : null,
    fetcher,
    { ...swrOptions, revalidateOnFocus: false, keepPreviousData: true },
  );
  return { secretaries: keys ? data?.data ?? [] : [], isLoading: !!keys && isLoading };
}

/** Gợi ý thư ký khi "Tạo giùm thư ký khác" — tra toàn công ty theo họ tên / email (≥ 2 ký tự). */
export function useSecretaryLookup(query: string) {
  const trimmed = query.trim();
  const key = trimmed.length >= 2 ? `/api/uniform/employees/secretary-lookup?q=${encodeURIComponent(trimmed)}` : null;
  const { data, isLoading } = useSWR<{ data: { name: string; email: string; department: string | null; isSecretary: boolean }[] }>(key, fetcher, {
    ...swrOptions,
    revalidateOnFocus: false,
    keepPreviousData: true,
  });
  return { people: key ? data?.data ?? [] : [], isLoading: !!key && isLoading };
}

export function useEmployeeSearch(query: string, opts: { includeInactive?: boolean; departments?: string[]; enabled?: boolean } = {}) {
  const trimmed = query.trim();
  // Có đơn vị thì liệt kê người của các đơn vị đó ngay, không cần gõ (cấp sự kiện — 22/10/2026).
  const depts = (opts.departments ?? []).map((d) => d.trim()).filter(Boolean);
  const deptQs = depts.map((d) => `&department=${encodeURIComponent(d)}`).join("");
  const key = opts.enabled !== false && (trimmed.length >= 2 || depts.length)
    ? `/api/uniform/employees/search?q=${encodeURIComponent(trimmed)}${deptQs ? `${deptQs}&limit=100` : ""}${opts.includeInactive ? "&includeInactive=true" : ""}`
    : null;
  const { data, error, isLoading } = useSWR<{ data: EntitlementView["employee"][] }>(key, fetcher, {
    ...swrOptions,
    revalidateOnFocus: false,
    keepPreviousData: true,
  });
  return { results: data?.data ?? [], error, isLoading };
}

export function useEntitlement(employeeKey: string | null, fiscalYear?: number) {
  const params = fiscalYear ? `?fiscalYear=${fiscalYear}` : "";
  const key = employeeKey ? `/api/uniform/employees/${encodeURIComponent(employeeKey)}/entitlement${params}` : null;
  const { data, error, isLoading, mutate } = useSWR<{ data: EntitlementView }>(key, fetcher, swrOptions);
  return { entitlement: data?.data, error, isLoading, mutate };
}

/**
 * Hồ sơ đầy đủ: hiện trạng FY hiện tại + lịch sử gom theo năm tài chính.
 * Nguồn dữ liệu chính của màn hình U-03.
 */
export function useEmployeeDossier(employeeKey: string | null) {
  const key = employeeKey ? `/api/uniform/employees/${encodeURIComponent(employeeKey)}/dossier` : null;
  const { data, error, isLoading, mutate } = useSWR<{ data: EmployeeDossier }>(key, fetcher, swrOptions);
  return { dossier: data?.data, error, isLoading, mutate };
}

/** Size đã lưu của nhân viên theo món (BR-40) — itemId → sizeId, để bảng đăng ký điền sẵn. */
export function useSavedSizes(employeeKey: string | null) {
  const key = employeeKey ? `/api/uniform/employees/${encodeURIComponent(employeeKey)}/sizes` : null;
  const { data, isLoading } = useSWR<{ data: { itemId: string; sizeId: string }[] }>(key, fetcher, swrOptions);
  const sizes = useMemo(() => Object.fromEntries((data?.data ?? []).map((s) => [s.itemId, s.sizeId])), [data]);
  return { sizes, isLoading: !!key && isLoading };
}

export function useEmployeeHistory(employeeKey: string | null) {
  const key = employeeKey ? `/api/uniform/employees/${encodeURIComponent(employeeKey)}/history` : null;
  const { data, error, isLoading } = useSWR<{ data: unknown[] }>(key, fetcher, swrOptions);
  return { history: data?.data ?? [], error, isLoading };
}

// ─── Yêu cầu ─────────────────────────────────────────────────────────────────

interface UseRequestsOptions {
  status?: string;
  /** Một hoặc nhiều năm tài chính (gửi `fiscalYear=2026,2027`). */
  fiscalYear?: number | number[];
  mine?: boolean;
  search?: string;
  /** Đơn vị (công trường / phòng ban) của người nhận. */
  place?: string;
  /** Khối người nhận: VP / SITE / MAT_BAO. */
  khoi?: string;
  staleDays?: number;
  limit?: number;
  offset?: number;
}

export function useUniformRequests(opts: UseRequestsOptions = {}) {
  const params = new URLSearchParams();
  if (opts.status) params.set("status", opts.status);
  const fys = opts.fiscalYear === undefined ? [] : Array.isArray(opts.fiscalYear) ? opts.fiscalYear : [opts.fiscalYear];
  if (fys.length) params.set("fiscalYear", fys.join(","));
  if (opts.mine) params.set("mine", "1");
  if (opts.search) params.set("search", opts.search);
  if (opts.place) params.set("place", opts.place);
  if (opts.khoi) params.set("khoi", opts.khoi);
  if (opts.staleDays) params.set("staleDays", String(opts.staleDays));
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.offset) params.set("offset", String(opts.offset));
  // "Còn N cấp sau" tính chậm (định mức từng người) ⇒ danh sách về trước, nhãn lấy sau (06/10/2026).
  params.set("followUp", "0");
  withCompany(params, useUniformCompany().company);

  const { data, error, isLoading, mutate: mutateList } = useSWR<{
    data: UniformRequestSummary[];
    total: number;
    /** Số yêu cầu theo từng tab: khoá là trạng thái, cộng "ALL" và "OVERDUE". */
    counts?: Record<string, number>;
    /** Đơn vị có yêu cầu trong phạm vi người xem — cho ô lọc Đơn vị. */
    placeOptions?: string[];
    /** Năm tài chính có yêu cầu trong phạm vi người xem, mới nhất trước. */
    fiscalYearOptions?: number[];
    meta?: { currentFiscalYear: number };
  }>(`/api/uniform/requests?${params.toString()}`, fetcher, { ...swrOptions, keepPreviousData: true });

  const ids = (data?.data ?? []).map((r) => r.id).join(",");
  const { data: followUps, mutate: mutateFollowUps } = useSWR<{ data: Record<string, UniformRequestSummary["followUp"]> }>(
    ids ? `/api/uniform/requests/follow-up?ids=${encodeURIComponent(ids)}` : null,
    fetcher,
    { ...swrOptions, keepPreviousData: true },
  );
  const requests = useMemo(
    () => (data?.data ?? []).map((r) => ({ ...r, followUp: followUps?.data?.[r.id] ?? null })),
    [data, followUps],
  );
  const mutate = useCallback(() => Promise.all([mutateList(), mutateFollowUps()]), [mutateList, mutateFollowUps]);

  return {
    requests,
    total: data?.total ?? 0,
    counts: data?.counts ?? {},
    placeOptions: data?.placeOptions ?? [],
    fiscalYearOptions: data?.fiscalYearOptions ?? [],
    currentFiscalYear: data?.meta?.currentFiscalYear,
    error,
    isLoading,
    mutate,
  };
}

/** Vai trò của người đang xem trong module đồng phục. */
export function useUniformMe() {
  const { data, isLoading } = useSWR<{
    data: {
      roles: string[]; isHc: boolean; isSecretary: boolean; canViewReports: boolean; canManageRoles?: boolean;
      /** Trưởng phòng HC (27/10/2026): thấy trang của HC nhưng chỉ xem — ẩn mọi nút thao tác. */
      isHcHead?: boolean;
      /** Chỉ có vai trò Tuyển dụng — trang Hướng dẫn mở đúng phần Tuyển dụng. */
      isRecruiter?: boolean;
      /** Nhân viên công trường: chỉ soạn nháp giùm thư ký dự án mình (07/10/2026). */
      isSiteHelper?: boolean; siteProject?: string | null;
      /** Mail nhóm + bạn cùng nhóm (30/10/2026) — yêu cầu của họ coi như của mình. */
      peerUserIds?: string[];
    };
  }>(
    "/api/uniform/requests/me",
    fetcher,
    swrOptions,
  );
  return { me: data?.data, isLoading };
}

export function useUniformRequest(id: string | null) {
  const { data, error, isLoading, mutate } = useSWR<{ data: UniformRequest }>(
    id ? `/api/uniform/requests/${id}` : null,
    fetcher,
    swrOptions,
  );
  return { request: data?.data, error, isLoading, mutate };
}

export async function refreshUniformRequests() {
  await globalMutate((key: string) => typeof key === "string" && key.startsWith("/api/uniform/requests"));
}

// ─── Kho ─────────────────────────────────────────────────────────────────────

export function useStockBalance(enabled = true) {
  // enabled=false ⇒ không gọi API (thư ký không được xem tồn kho).
  const { data, error, isLoading, mutate } = useSWR<{ data: StockBalanceRow[] }>(
    enabled ? "/api/uniform/stock/balance" : null,
    fetcher,
    swrOptions,
  );
  return { balance: data?.data ?? [], error, isLoading, mutate };
}

export function useStockTransactions(
  limit = 50,
  filter: { itemId?: string; sizeId?: string; trxType?: string; from?: string; to?: string; search?: string; offset?: number } = {},
) {
  const qs = new URLSearchParams({ limit: String(limit) });
  if (filter.offset) qs.set("offset", String(filter.offset));
  if (filter.search?.trim()) qs.set("search", filter.search.trim());
  if (filter.itemId) qs.set("itemId", filter.itemId);
  if (filter.sizeId) qs.set("sizeId", filter.sizeId);
  if (filter.trxType) qs.set("trxType", filter.trxType);
  if (filter.from) qs.set("from", filter.from);
  if (filter.to) qs.set("to", filter.to);
  const { data, error, isLoading, mutate } = useSWR<{ data: StockTransaction[]; total: number }>(
    `/api/uniform/stock/transactions?${qs.toString()}`,
    fetcher,
    { ...swrOptions, keepPreviousData: true },
  );
  return { transactions: data?.data ?? [], total: data?.total ?? 0, error, isLoading, mutate };
}

// ─── Chính sách & báo cáo ────────────────────────────────────────────────────

export function useUniformPolicies() {
  const { data, error, isLoading, mutate } = useSWR<{
    data: UniformPolicy[];
    meta?: { policyStrategy: string; currentFiscalYear: number };
  }>("/api/uniform/policies", fetcher, swrOptions);
  return {
    policies: data?.data ?? [],
    policyStrategy: data?.meta?.policyStrategy,
    currentFiscalYear: data?.meta?.currentFiscalYear,
    error,
    isLoading,
    mutate,
  };
}

/** `fiscalYear=2026,2027` — rỗng/undefined ⇒ không gửi (API tự lấy năm hiện tại). */
function fiscalYearParam(fiscalYear?: number | number[] | null): string {
  const fys = fiscalYear == null ? [] : Array.isArray(fiscalYear) ? fiscalYear : [fiscalYear];
  return [...new Set(fys)].sort((a, b) => a - b).join(",");
}

export function useUniformReport(fiscalYear?: number | number[]) {
  const fy = fiscalYearParam(fiscalYear);
  const key = `/api/uniform/stock/report${fy ? `?fiscalYear=${fy}` : ""}`;
  const { data, error, isLoading } = useSWR<{ data: IssuanceReport }>(key, fetcher, swrOptions);
  return { report: data?.data, error, isLoading };
}

// ─── Tồn kho theo năm tài chính (HC 22/09/2026) ──────────────────────────────

/**
 * Khác `useStockBalance`: cái kia là tồn tích luỹ từ ngày đầu (dùng để biết còn
 * hàng không), cái này là NHẬP / XUẤT / TỒN trong đúng một năm tài chính — đúng
 * bảng HC vẽ, bung được xuống từng size. Nhiều năm ⇒ một kỳ liền (đầu năm sớm
 * nhất → cuối năm muộn nhất).
 */
export function useFiscalStock(fiscalYear?: number | number[]) {
  const fy = fiscalYearParam(fiscalYear);
  const key = `/api/uniform/stock/fy${fy ? `?fiscalYear=${fy}` : ""}`;
  const { data, error, isLoading, mutate } = useSWR<{ data: FiscalStockReport }>(key, fetcher, swrOptions);
  return { report: data?.data, error, isLoading, mutate };
}

// ─── "Vừa pass thử việc — còn áo chưa nhận" (việc 9) ─────────────────────────

export function useTopupCandidates(
  withinDays?: number,
  enabled = true,
  stage: "OFFICIAL" | "PROBATION" = "OFFICIAL",
  /** HC: người mới vào làm CHƯA thư ký nào phụ trách (08/10/2026). */
  uncovered = false,
) {
  // enabled=false ⇒ không gọi API (HC không cần danh sách này).
  // stage=PROBATION ⇒ "nhân viên mới vào làm" (mốc ngày onboard) thay vì "vừa lên chính thức".
  const params = new URLSearchParams();
  if (withinDays) params.set("withinDays", String(withinDays));
  if (stage === "PROBATION") params.set("stage", "PROBATION");
  if (uncovered) params.set("uncovered", "1");
  withCompany(params, useUniformCompany().company);
  const qs = params.toString();
  const key = enabled ? `/api/uniform/employees/topup${qs ? `?${qs}` : ""}` : null;
  const { data, error, isLoading, mutate } = useSWR<{
    data: TopupCandidate[];
    meta: { count: number; totalRemaining: number };
  }>(key, fetcher, swrOptions);
  return {
    candidates: data?.data ?? [],
    count: data?.meta?.count ?? 0,
    totalRemaining: data?.meta?.totalRemaining ?? 0,
    error,
    isLoading,
    mutate,
  };
}

/** Hàng chờ cấp của HC — để gom theo đơn vị và cấp một đợt (một OM). */
export function useIssueQueue(enabled = true) {
  const { company } = useUniformCompany();
  const { data, error, isLoading, mutate } = useSWR<{ data: IssueQueueRequest[] }>(
    enabled ? `/api/uniform/requests/issue-queue${company ? `?company=${company}` : ""}` : null,
    fetcher,
    swrOptions,
  );
  return { queue: data?.data ?? [], error, isLoading, mutate };
}

/** Tab "Cấp bổ sung" của HC (02/11/2026): yêu cầu HC chốt bớt mà người đó còn được nhận. */
export interface PendingFollowUp {
  id: string;
  code: string;
  fiscalYear: number;
  secretaryName: string | null;
  place: string;
  since: string | null;
  quantity: number;
  employees: { key: string; name: string }[];
  items: { name: string; qty: number }[];
}

export function usePendingFollowUps(enabled = true) {
  const { company } = useUniformCompany();
  const { data, error, isLoading, mutate } = useSWR<{ data: PendingFollowUp[] }>(
    enabled ? `/api/uniform/requests/follow-up-pending${company ? `?company=${company}` : ""}` : null,
    fetcher,
    swrOptions,
  );
  return { followUps: data?.data ?? [], error, isLoading, mutate };
}

export interface RecentOmCode {
  omCode: string;
  issueCount: number;
  lastIssuedAt: string | null;
  deliveryDate: string | null;
}

/** Mã OM đã dùng gần đây — gợi ý cho ô "Mã OM" khi HC cấp. */
export function useRecentOmCodes(enabled = true) {
  const { data } = useSWR<{ data: RecentOmCode[] }>(
    enabled ? "/api/uniform/requests/om-codes" : null,
    fetcher,
    swrOptions,
  );
  return { omCodes: data?.data ?? [] };
}

/** Danh mục nhà cung cấp (đang dùng). */
export function useSuppliers(enabled = true) {
  const { data, mutate } = useSWR<{ data: UniformSupplier[] }>(enabled ? "/api/uniform/stock/suppliers" : null, fetcher, swrOptions);
  return { suppliers: data?.data ?? [], mutate };
}

/** Phiếu kho của một năm tài chính, lọc theo loại. */
export function useStockDocuments(fiscalYear: number | null, docType = "") {
  const qs = new URLSearchParams();
  if (fiscalYear) qs.set("fiscalYear", String(fiscalYear));
  if (docType) qs.set("docType", docType);
  const { data, isLoading, mutate } = useSWR<{ data: StockDocumentSummary[] }>(
    fiscalYear ? `/api/uniform/stock/documents?${qs.toString()}` : null,
    fetcher,
    swrOptions,
  );
  return { documents: data?.data ?? [], isLoading, mutate };
}

/** Phiếu kho có một món, trong các năm tài chính đang xem (trang Kho — 09/10/2026). */
export function useStockDocumentsForItem(itemId: string | null, fiscalYears: number[]) {
  const qs = new URLSearchParams();
  if (itemId) qs.set("itemId", itemId);
  if (fiscalYears.length) qs.set("fiscalYears", fiscalYears.join(","));
  const { data, isLoading } = useSWR<{ data: StockDocumentSummary[] }>(
    itemId ? `/api/uniform/stock/documents?${qs.toString()}` : null,
    fetcher,
    swrOptions,
  );
  return { documents: data?.data ?? [], isLoading };
}

export function useStockDocument(id: string | null) {
  const { data, error, isLoading, mutate } = useSWR<{ data: StockDocumentDetail }>(
    id ? `/api/uniform/stock/documents/${id}` : null,
    fetcher,
    swrOptions,
  );
  return { document: data?.data, error, isLoading, mutate };
}

/** Báo cáo xuất hàng của một hoặc nhiều năm tài chính (lọc theo đơn vị). */
export function useIssuanceReport(fiscalYear: number | number[] | null, place = "") {
  const qs = new URLSearchParams();
  const fy = fiscalYearParam(fiscalYear);
  if (fy) qs.set("fiscalYear", fy);
  if (place) qs.set("place", place);
  withCompany(qs, useUniformCompany().company);
  const { data, error, isLoading } = useSWR<{ data: IssuanceDetailReport }>(
    fy ? `/api/uniform/stock/issuance?${qs.toString()}` : null,
    fetcher,
    { ...swrOptions, keepPreviousData: true },
  );
  return { report: data?.data, error, isLoading };
}

export function useUniformPolicy(id: string | null) {
  const { data, error, isLoading, mutate } = useSWR<{ data: UniformPolicy }>(id ? `/api/uniform/policies/${id}` : null, fetcher, swrOptions);
  return { policy: data?.data, error, isLoading, mutate };
}

/**
 * Gửi MỘT file (multipart) — cùng quy tắc lỗi như uniformMutate. `fields` = ô chữ đi kèm
 * (vd tên tài liệu); file null = chỉ gửi ô chữ (thay tên, không thay file).
 */
export async function uniformUpload<T = unknown>(url: string, file: File | null, ok: Confirmed, fields: Record<string, string> = {}): Promise<T> {
  if (!ok?.__confirmed) throw new Error("Thao tác chưa được xác nhận");
  const form = new FormData();
  // Ô chữ đứng TRƯỚC file — multer chỉ có req.body đủ khi chữ tới trước.
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  if (file) form.append("file", file);
  const res = await fetch(url, { method: "POST", credentials: "include", body: form });
  const parsed = await readResponseBody(res);
  if (!res.ok) throw new Error(responseErrorMessage(parsed, res.status));
  return (parsed as { data?: T }).data ?? (parsed as T);
}

/** Tài liệu tham khảo HC tải lên (chính sách cấp phát, bảng size…) — 29/10/2026. */
export interface UniformDocument {
  id: string;
  title: string;
  description: string | null;
  fileName: string;
  mimeType: string;
  size: number;
  updatedAt: string;
}

export function useUniformDocuments(enabled = true) {
  const { data, error, isLoading, mutate } = useSWR<{ data: UniformDocument[] }>(
    enabled ? "/api/uniform/documents" : null,
    fetcher,
    { ...swrOptions, revalidateOnFocus: false },
  );
  return { documents: data?.data ?? [], error, isLoading, mutate };
}

/** Mail nhóm (30/10/2026): thành viên đọc từ Microsoft Graph nhận vai trò Thư ký / Tuyển dụng + phạm vi của nhóm. */
export interface UniformMailGroup {
  userId: string;
  email: string;
  name: string;
  roles: string[];
  displayName: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  members: { email: string; name: string | null }[];
}

export function useUniformMailGroups(enabled = true) {
  const { data, error, isLoading, mutate } = useSWR<{ data: UniformMailGroup[] }>(
    enabled ? "/api/uniform-permissions/mail-groups" : null,
    fetcher,
    { ...swrOptions, revalidateOnFocus: false },
  );
  return { groups: data?.data ?? [], error, isLoading, mutate };
}

/** Danh mục đầy đủ (kể cả món đã ngừng) — cho trang quản lý Danh mục của HC. */
export function useUniformCatalogAll(enabled = true) {
  const { data, error, isLoading, mutate } = useSWR<{ data: UniformItem[] }>(
    enabled ? "/api/uniform/catalog/items?includeInactive=1" : null,
    fetcher,
    swrOptions,
  );
  return { items: data?.data ?? [], error, isLoading, mutate };
}

/** Nhân sự Mắt Bão nhập tay (không có trên Workday). */
export function useExternalEmployees(enabled = true) {
  const { data, error, isLoading, mutate } = useSWR<{ data: ExternalEmployee[] }>(
    enabled ? "/api/uniform/employees/external/list" : null,
    fetcher,
    swrOptions,
  );
  return { employees: data?.data ?? [], error, isLoading, mutate };
}

// ─── Phân quyền (Uniform Permissions) ────────────────────────────────────────

export interface UniformPermissionUser {
  id: string;
  name: string;
  email: string;
  role: string;
  department?: { id: string; displayName: string } | null;
  uniformScopes?: Array<{
    id: string;
    scopeType: "ALL" | "ORG" | "DEPT_NAME";
    scopeValue: string;
    createdAt: string;
    updatedAt: string;
    grantedById?: string | null;
    grantedBy?: { id: string; name: string; email: string } | null;
  }>;
}

/** Hồ sơ Workday kèm theo người được gán quyền (MSNV, chức danh, đơn vị) — 17/10/2026. */
export interface UniformWorkdayBrief {
  employeeId: string;
  jobTitle: string | null;
  department: string | null;
  quit: boolean;
}

export interface UniformRoleAssignmentItem {
  id: string;
  userId: string;
  role: "ADMIN" | "HC" | "HC_HEAD" | "MANAGER" | "SECRETARY" | "RECRUITER";
  /** Công ty phụ trách (theo phạm vi / hồ sơ Workday) — HC, Admin, Quản lý = cả hai. */
  companies?: ("CTD" | "UNC")[];
  grantedById?: string | null;
  createdAt: string;
  updatedAt: string;
  user: UniformPermissionUser;
  /** null = không tìm thấy email này trên Workday. */
  workday?: UniformWorkdayBrief | null;
  grantedBy?: {
    id: string;
    name: string;
    email: string;
  } | null;
}

/** Bản ghi do job Workday tự gán (Project Administrator) — id bắt đầu "wdauto-". */
export const isAutoAssigned = (id: string | null | undefined) => !!id?.startsWith("wdauto-");

/** GET /api/uniform-permissions/explain — "người này có quyền gì, vì sao". */
export interface UniformPermissionExplain {
  email: string;
  user: { id: string; name: string; coreRole: string; linkedSso: boolean } | null;
  workday: {
    employeeId: string;
    name: string;
    jobTitle: string | null;
    department: string | null;
    project: string | null;
    isProjectAdmin: boolean;
  } | null;
  roles: { role: string; auto: boolean; grantedBy: string | null; createdAt: string }[];
  scopes: { scopeType: string; scopeValue: string; auto: boolean }[];
  access: "ADMIN" | "ROLE" | "SITE_HELPER" | "NONE";
  source: "CORE_ADMIN" | "AUTO" | "MANUAL" | "WORKDAY_PROJECT" | null;
  notes: string[];
}

/** `who` = email, hoặc "id:<mã NV>" cho người không có email trên Workday (19/10/2026). */
export function useUniformPermissionExplain(who: string | null) {
  const key = !who
    ? null
    : who.startsWith("id:")
      ? `/api/uniform-permissions/explain?employeeId=${encodeURIComponent(who.slice(3))}`
      : `/api/uniform-permissions/explain?email=${encodeURIComponent(who)}`;
  const { data, error, isLoading } = useSWR<{ data: UniformPermissionExplain }>(key, fetcher, swrOptions);
  return { explain: data?.data ?? null, error, isLoading };
}

export interface UniformExplainSuggestion {
  /** Email, hoặc "id:<mã NV>" khi không có email. */
  key: string;
  email: string | null;
  code: string | null;
  name: string;
  jobTitle: string | null;
  department: string | null;
}

/** Gợi ý người cho ô tra quyền — tên / một phần email, cả người chưa từng đăng nhập EMS. */
export function useUniformExplainSuggest(q: string) {
  const term = q.trim();
  const key = term.length >= 2 ? `/api/uniform-permissions/explain-suggest?q=${encodeURIComponent(term)}` : null;
  const { data, isLoading } = useSWR<{ data: UniformExplainSuggestion[] }>(key, fetcher, { ...swrOptions, keepPreviousData: true });
  return { suggestions: key ? data?.data ?? [] : [], isLoading };
}

export interface UniformOrgOption {
  id: string;
  name: string;
  dept: boolean;
  businessUnit?: string | null;
  /** Dự án Workday của đơn vị (vd "UNC|CHAMPARAMA RESORT & SPA") — null nếu không thuộc dự án nào. */
  projectKey?: string | null;
  /** Nhánh đầy đủ (cụm) của đơn vị, vd "CTD|GLOBAL CITY|CT5" — đếm đơn vị trong một phạm vi cụm. */
  nodeKey?: string | null;
  /** Số nhân viên đang làm ở đơn vị (09/10/2026). */
  employees?: number;
}

/** Số đơn vị nằm trong nhánh `node` (dự án hoặc cụm). */
export function unitsInNode(orgs: UniformOrgOption[], node: string): number {
  return orgsInNode(orgs, node).length;
}

/** Các đơn vị thuộc nhánh (chính nó + đơn vị con). */
export function orgsInNode(orgs: UniformOrgOption[], node: string): UniformOrgOption[] {
  return orgs.filter((o) => o.nodeKey && (o.nodeKey === node || o.nodeKey.startsWith(`${node}|`)));
}

/** Nhãn phạm vi nhánh: 2 tầng = cả dự án, sâu hơn = một cụm của dự án. */
export function nodeScopeLabel(orgs: UniformOrgOption[], node: string): string {
  return `${node.split("|").length > 2 ? "Cụm" : "Cả dự án"} ${node} · ${unitsInNode(orgs, node)} đơn vị`;
}

export function useUniformPermissions() {
  const { company } = useUniformCompany();
  const { data, error, isLoading, mutate } = useSWR<{ data: UniformRoleAssignmentItem[] }>(
    `/api/uniform-permissions${company ? `?company=${company}` : ""}`,
    fetcher,
    swrOptions,
  );
  return { permissions: data?.data ?? [], error, isLoading, mutate };
}

export interface SecretarySuggestion {
  email: string;
  name: string;
  title: string | null;
  orgId: string | null;
  orgName: string | null;
  fromWorkday: boolean;
  excelRequests: number;
  scopeType: "PROJECT" | "ORG" | null;
  scopeValue: string | null;
  otherRole: string | null;
  blocked: string | null;
  /** Thư ký đang phụ trách phạm vi này — rỗng = chưa có thư ký. */
  coveredBy: string[];
  /** Đang làm ở dự án trên Workday ⇒ đã tạo nháp giùm thư ký được, không cần duyệt. */
  canDraft: boolean;
}
export interface SecretarySuggestionReport {
  suggestions: SecretarySuggestion[];
  /** Người trong file Excel HC không đề xuất vì đã nghỉ / không có trên Workday. */
  notSuggested: { quit: number; notOnWorkday: number };
  uncoveredProjects: {
    key: string;
    units: number;
    uncoveredUnits: {
      id: string;
      name: string;
      employees: number;
      /** Người đăng ký đồng phục cho đơn vị này nhiều nhất trong file Excel HC. */
      excelSecretary: { email: string; name: string | null; people: number; active: boolean } | null;
    }[];
    employees: number;
    suggested: number;
  }[];
  /** Phòng ban khối văn phòng chưa có admin, gom theo phòng gốc (Thy 23/11/2026). key = AssetOrg.id phòng gốc. */
  uncoveredOffices?: {
    key: string;
    name: string;
    company: string | null;
    units: number;
    uncoveredUnits: SecretarySuggestionReport["uncoveredProjects"][number]["uncoveredUnits"];
    employees: number;
  }[];
  departed: { userId: string; email: string; name: string; quitDate: string }[];
}

/** Đề xuất thư ký từ Workday + file Excel HC, dự án chưa có thư ký, thư ký đã nghỉ. */
export function useSecretarySuggestions() {
  const { data, error, isLoading, mutate } = useSWR<{ data: SecretarySuggestionReport }>(
    "/api/uniform-permissions/secretary-suggestions",
    fetcher,
    { ...swrOptions, revalidateOnFocus: false },
  );
  return { report: data?.data, error, isLoading, mutate };
}

export function useUniformOrgs() {
  const { data, error, isLoading } = useSWR<{ data: UniformOrgOption[] }>(
    "/api/uniform-permissions/orgs",
    fetcher,
    { ...swrOptions, revalidateOnFocus: false },
  );
  return { orgs: data?.data ?? [], error, isLoading };
}


/** Nhật ký thay đổi dữ liệu của module (BR-02). */
export function uniformAuditQuery(filter: { area?: string; search?: string; result?: string; days?: number; entityId?: string }) {
  const qs = new URLSearchParams();
  if (filter.area) qs.set("area", filter.area);
  if (filter.search?.trim()) qs.set("search", filter.search.trim());
  if (filter.result) qs.set("result", filter.result);
  if (filter.days) qs.set("days", String(filter.days));
  if (filter.entityId) qs.set("entityId", filter.entityId);
  return qs;
}

export function useUniformAudit(filter: { area?: string; search?: string; result?: string; days?: number; entityId?: string; limit?: number; offset?: number } = {}) {
  const qs = uniformAuditQuery(filter);
  qs.set("limit", String(filter.limit ?? 30));
  if (filter.offset) qs.set("offset", String(filter.offset));
  const { data, error, isLoading, mutate } = useSWR<{ data: UniformAuditLog[]; total: number; failed: number }>(
    `/api/uniform/audit?${qs.toString()}`,
    fetcher,
    { ...swrOptions, keepPreviousData: true },
  );
  return { logs: data?.data ?? [], total: data?.total ?? 0, failed: data?.failed ?? 0, error, isLoading, mutate };
}

/** Lịch sử đồng bộ Workday (job 05:00 + bấm tay). */
export function useUniformSyncRuns(enabled = true) {
  const { data, error, isLoading } = useSWR<{ data: UniformSyncRun[] }>(
    enabled ? "/api/uniform/audit/sync-runs" : null,
    fetcher,
    swrOptions,
  );
  return { runs: data?.data ?? [], error, isLoading };
}

/** HC: yêu cầu đổi size đang chờ nhận lại áo cũ + gửi size mới. */
export function usePendingExchanges(enabled = true) {
  const { company } = useUniformCompany();
  const { data, mutate } = useSWR<{ data: PendingSizeExchange[] }>(
    enabled ? `/api/uniform/requests/exchanges${company ? `?company=${company}` : ""}` : null,
    fetcher,
    swrOptions,
  );
  return { exchanges: data?.data ?? [], mutate };
}

/** Trả kho / chuyển người khác đang chờ HC (02/11/2026). */
export function usePendingHandbacks(enabled = true) {
  const { company } = useUniformCompany();
  const { data, mutate } = useSWR<{ data: PendingHandback[] }>(
    enabled ? `/api/uniform/requests/handbacks${company ? `?company=${company}` : ""}` : null,
    fetcher,
    swrOptions,
  );
  return { handbacks: data?.data ?? [], mutate };
}

/** Đồ thư ký đang giữ của người nghỉ (18/11/2026) — thư ký thấy của mình, P.HC thấy hết. */
export function useHeldItems(enabled = true) {
  const { company } = useUniformCompany();
  const { data, mutate } = useSWR<{ data: HeldItem[] }>(
    enabled ? `/api/uniform/requests/handbacks/held${company ? `?company=${company}` : ""}` : null,
    fetcher,
    swrOptions,
  );
  return { held: data?.data ?? [], mutate };
}

/** Đề nghị huỷ chờ P.HC duyệt (17/11/2026). */
export function usePendingCancels(enabled = true) {
  const { company } = useUniformCompany();
  const { data, mutate } = useSWR<{ data: PendingCancel[] }>(
    enabled ? `/api/uniform/requests/cancel-requests${company ? `?company=${company}` : ""}` : null,
    fetcher,
    swrOptions,
  );
  return { cancels: data?.data ?? [], mutate };
}

/** Phiếu cấp phát sinh HC nhập thẳng — Sự kiện / Cấp thêm (20/10/2026). */
export function useExtraIssues(filter: { fiscalYears?: number[]; kind?: string; search?: string; cancelled?: boolean } = {}) {
  const qs = new URLSearchParams();
  if (filter.fiscalYears?.length) qs.set("fiscalYear", filter.fiscalYears.join(","));
  if (filter.kind) qs.set("kind", filter.kind);
  if (filter.search?.trim()) qs.set("search", filter.search.trim());
  if (filter.cancelled) qs.set("cancelled", "1");
  const { data, error, isLoading, mutate } = useSWR<{ data: ExtraIssue[] }>(`/api/uniform/extra-issues?${qs.toString()}`, fetcher, swrOptions);
  return { rows: data?.data ?? [], error, isLoading, mutate };
}

/** Size lần nhận gần nhất của từng người: employeeKey → itemId → size (cấp sự kiện theo người — 22/10/2026). */
export function useLastSizes(employeeKeys: string[]) {
  const sorted = [...new Set(employeeKeys)].sort();
  const key = sorted.length ? `/api/uniform/extra-issues/last-sizes?${sorted.map((k) => `key=${encodeURIComponent(k)}`).join("&")}` : null;
  const { data } = useSWR<{ data: Record<string, Record<string, { sizeId: string; sizeCode: string }>> }>(key, fetcher, {
    ...swrOptions,
    revalidateOnFocus: false,
    keepPreviousData: true,
  });
  return data?.data ?? {};
}
