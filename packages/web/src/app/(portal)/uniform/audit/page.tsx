"use client";
/**
 * NHẬT KÝ ĐỒNG PHỤC — cho Admin (làm lại Thy 05/11/2026).
 *   · Nhật ký thao tác: MỌI lần bấm ghi dữ liệu của module (yêu cầu, chiến dịch, kho, danh mục, chính sách,
 *     phân quyền…), KỂ CẢ lần bấm bị lỗi — ai (tên + email), lúc nào, làm gì, trên bản ghi nào, kết quả,
 *     trước → sau. Dùng để tra sự cố: "thư ký bấm mà không được", "ai đổi số này". Tải CSV để gửi kèm báo lỗi.
 *   · Đồng bộ Workday: mỗi lần chạy (job 05:00 hoặc bấm tay) — được bao nhiêu, lỗi gì.
 */
import { Fragment, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Download, Search } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { SettingsTabs } from "@/components/uniform/SettingsTabs";
import { UniformAccessGuard } from "@/components/uniform/UniformAccessGuard";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { uniformAuditQuery, useUniformAudit, useUniformSyncRuns } from "@/hooks/useUniform";
import { AUDIT_AREA_LABELS, type UniformAuditLog } from "@/types/uniform";
import { cn } from "@/lib/utils";

const PAGE = 30;

/** "POST /:id/units/:id/confirm" ⇒ lời dễ đọc, theo nhóm (cùng đường dẫn ở hai router khác nghĩa). */
const ACTION_LABELS: Record<string, string> = {
  // Danh mục
  "CATALOG POST /items": "Thêm vật phẩm",
  "CATALOG PATCH /items/:id": "Sửa vật phẩm",
  "CATALOG POST /sizes": "Thêm size",
  "CATALOG PATCH /sizes/:id": "Sửa size / bảng số đo",
  "CATALOG DELETE /sizes/:id": "Xoá size",
  "CATALOG POST /upload": "Tải lên chính sách / quy định",
  "CATALOG POST /:id/replace": "Thay file chính sách / quy định",
  "CATALOG POST /:id/remove": "Gỡ chính sách / quy định",
  // Chính sách
  "POLICY POST /": "Tạo chính sách",
  "POLICY POST /drafts": "Tạo phiên bản định mức nháp",
  "POLICY POST /:id/save": "Lưu bản nháp định mức",
  "POLICY POST /:id/delete": "Xoá bản nháp định mức",
  "POLICY POST /:id/activate": "Kích hoạt phiên bản định mức",
  "POLICY POST /:id/archive": "Lưu trữ chính sách",
  "POLICY POST /:id/attachments": "Đính kèm văn bản căn cứ",
  "POLICY POST /:id/attachments/:attId/delete": "Xoá văn bản căn cứ",
  "POLICY POST /adjustments": "Điều chỉnh định mức một người",
  // Kho + cấp phát sinh
  "STOCK POST /receipt": "Nhập kho",
  "STOCK POST /return": "Nhận lại hàng",
  "STOCK POST /adjust": "Điều chỉnh tồn kho",
  "STOCK POST /suppliers": "Thêm nhà cung cấp",
  "STOCK POST /documents": "Lập phiếu kho",
  "STOCK POST /documents/:id/void": "Huỷ phiếu kho",
  "STOCK POST /": "Cấp phát sinh",
  "STOCK POST /:id/cancel": "Huỷ cấp phát sinh",
  // Nhân sự
  "EMPLOYEE POST /workday-pull": "Lấy người mới từ Workday",
  "EMPLOYEE POST /external": "Thêm nhân sự ngoài Workday",
  "EMPLOYEE PATCH /external/:id": "Sửa nhân sự ngoài Workday",
  // Yêu cầu đồng phục
  "REQUEST POST /": "Tạo yêu cầu",
  "REQUEST POST /:id/submit": "Gửi yêu cầu cho P.HC",
  "REQUEST POST /:id/approve": "P.HC chốt yêu cầu",
  "REQUEST POST /:id/issue": "P.HC cập nhật cấp phát",
  "REQUEST POST /:id/receive": "Xác nhận đã nhận",
  "REQUEST POST /:id/exchange": "Xin đổi size",
  "REQUEST POST /:id/handback": "Chuyển giao / trả kho",
  "REQUEST POST /:id/close": "Đóng yêu cầu",
  "REQUEST POST /:id/cancel": "Huỷ yêu cầu",
  "REQUEST POST /issue-batch": "Cấp nhiều yêu cầu một chuyến",
  "REQUEST POST /exchanges/:id/resolve": "P.HC xử lý đổi size",
  "REQUEST POST /handbacks/:id/resolve": "P.HC xử lý trả kho",
  "REQUEST POST /cancel-requests/:id/resolve": "P.HC duyệt / từ chối huỷ",
  "REQUEST POST /cancel-requests/:id/withdraw": "Rút đề nghị huỷ",
  "REQUEST POST /handbacks/resolve": "P.HC xử lý trả kho (nhiều phiếu)",
  "REQUEST POST /site-commanders": "Khai chỉ huy trưởng",
  // Phân quyền
  "PERMISSION POST /roles": "Gán / gỡ vai trò",
  "PERMISSION POST /scopes": "Thêm / bớt phạm vi",
  "PERMISSION POST /mail-groups": "Thêm mail nhóm",
  "PERMISSION POST /mail-groups/:userId/sync": "Đồng bộ thành viên mail nhóm",
  "PERMISSION POST /mail-groups/:userId/remove": "Gỡ mail nhóm",
  // Chiến dịch
  "CAMPAIGN POST /": "Tạo kế hoạch",
  "CAMPAIGN PUT /:id": "Sửa kế hoạch",
  "CAMPAIGN DELETE /:id": "Xoá kế hoạch",
  "CAMPAIGN POST /:id/open": "Mở kế hoạch",
  "CAMPAIGN POST /:id/files": "Tải file mẫu / bảng size",
  "CAMPAIGN POST /:id/remind": "Nhắc thư ký",
  "CAMPAIGN POST /:id/deadline": "Đổi hạn đăng ký",
  "CAMPAIGN POST /:id/close": "Khoá sổ kế hoạch",
  "CAMPAIGN PUT /:id/reserves": "Đặt số dự phòng",
  "CAMPAIGN POST /:id/order": "Gửi đơn đặt NCC",
  "CAMPAIGN POST /:id/eta": "Cập nhật ngày NCC giao",
  "CAMPAIGN POST /:id/receive": "Nhập số thực nhận từ NCC",
  "CAMPAIGN PUT /:id/units/:id/entries": "Lưu đăng ký size",
  "CAMPAIGN POST /:id/units/:id/submit": "Thư ký gửi danh sách size",
  "CAMPAIGN POST /:id/units/:id/withdraw": "Thư ký rút lại danh sách",
  "CAMPAIGN POST /:id/units/:id/approve": "P.HC chốt danh sách đơn vị",
  "CAMPAIGN POST /:id/units/:id/return": "P.HC trả lại danh sách",
  "CAMPAIGN POST /:id/units/:id/assign": "Gán thư ký cho đơn vị",
  "CAMPAIGN POST /:id/units/:id/reopen": "Mở lại cho đơn vị",
  "CAMPAIGN POST /:id/units/:id/ship": "P.HC gửi hàng về đơn vị",
  "CAMPAIGN POST /:id/units/:id/return-slip": "Thư ký gửi phiếu trả",
  "CAMPAIGN POST /:id/stock/in": "Nhập thêm vào tồn",
  "CAMPAIGN POST /:id/stock/out": "Xuất từ tồn",
  "CAMPAIGN POST /:id/docs/:id/receive": "P.HC nhận lại hàng",
  "CAMPAIGN POST /:id/docs/:id/cancel": "Huỷ phiếu",
};

/** Tên trường hay gặp trong bảng Trước → Sau. Trường lạ thì hiện nguyên văn. */
const FIELD_LABELS: Record<string, string> = {
  name: "Tên", code: "Mã", status: "Trạng thái", size: "Size", qty: "Số lượng", note: "Ghi chú", reason: "Lý do",
  email: "Email", role: "Vai trò", roles: "Vai trò", scopes: "Phạm vi", active: "Đang dùng", price: "Đơn giá",
  deadline: "Hạn", fullName: "Họ tên", gender: "Giới tính", jobTitle: "Chức danh", sortOrder: "Thứ tự",
};

const RANGES = [["1", "Hôm nay"], ["7", "7 ngày"], ["30", "30 ngày"], ["", "Mọi lúc"]] as const;
const fmtTime = (d: string) => new Date(d).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "medium" });
const selectCls = "rounded-lg border border-border bg-app px-2.5 py-1.5 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40";

export default function UniformAuditPage() {
  return (
    <UniformAccessGuard need="ADMIN" title="Nhật ký thay đổi">
      <AuditContent />
    </UniformAccessGuard>
  );
}

function AuditContent() {
  const [tab, setTab] = useState<"changes" | "sync">("changes");
  return (
    <>
      <TopBar title="Thiết lập đồng phục" />
      <SettingsTabs />
      {/* Điện thoại (Thy 05/11/2026): lề p-3, hai tab chia đôi; bộ lọc lưới 2 cột; nhật ký + đồng bộ thành thẻ. */}
      <div className="p-6 space-y-4 max-md:p-3">
        <div className="inline-flex rounded-lg border border-border bg-app p-0.5 text-sm max-md:grid max-md:w-full max-md:grid-cols-2">
          {([
            ["changes", "Nhật ký thao tác"],
            ["sync", "Đồng bộ Workday"],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cn("whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition-colors", tab === key ? "bg-surface text-main shadow-sm" : "text-muted hover:text-main")}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === "changes" ? <ChangeLog /> : <SyncRuns />}
      </div>
    </>
  );
}

function ChangeLog() {
  const { toast } = useToast();
  const [area, setArea] = useState("");
  const [result, setResult] = useState("");
  const [days, setDays] = useState("7");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);
  const filter = { area: area || undefined, result: result || undefined, days: days ? Number(days) : undefined, search };
  const { logs, total, failed, isLoading, error } = useUniformAudit({ ...filter, limit: PAGE, offset: (page - 1) * PAGE });
  const pages = Math.max(Math.ceil(total / PAGE), 1);

  async function downloadCsv() {
    setDownloading(true);
    try {
      const qs = uniformAuditQuery(filter);
      qs.set("format", "csv");
      const res = await fetch(`/api/uniform/audit?${qs.toString()}`, { credentials: "include" });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Không tải được file");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `nhat-ky-dong-phuc-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Không tải được file", "error");
    } finally {
      setDownloading(false);
    }
  }

  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3 max-md:grid max-md:grid-cols-2 max-md:px-4 max-md:[&>select]:h-[34px] max-md:[&>select]:w-full">
        <select value={days} onChange={(e) => reset(setDays)(e.target.value)} className={selectCls} aria-label="Khoảng thời gian">
          {RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={area} onChange={(e) => reset(setArea)(e.target.value)} className={selectCls} aria-label="Nhóm">
          <option value="">Mọi nhóm</option>
          {Object.entries(AUDIT_AREA_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={result} onChange={(e) => reset(setResult)(e.target.value)} className={selectCls} aria-label="Kết quả">
          <option value="">Mọi kết quả</option>
          <option value="ok">Thành công</option>
          <option value="fail">Bị lỗi</option>
        </select>
        <label className="relative max-md:col-span-2 max-md:row-start-1">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tên, email người làm, lời lỗi…"
            className="w-64 rounded-lg border border-border bg-app py-1.5 pl-8 pr-2 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40 max-md:h-[34px] max-md:w-full"
          />
        </label>
        <Button size="sm" variant="secondary" className="ml-auto max-md:ml-0 max-md:h-[34px] max-md:justify-center max-md:whitespace-nowrap" disabled={downloading || total === 0} onClick={downloadCsv} title="Tải các dòng đang lọc (tối đa 5.000) để gửi kèm báo lỗi">
          <Download size={14} className="mr-1 inline" />{downloading ? "Đang tải…" : "Tải CSV"}
        </Button>
      </div>

      {error ? (
        <p className="p-5 text-sm text-red-700">Không tải được nhật ký.</p>
      ) : isLoading && logs.length === 0 ? (
        <div className="py-12 flex justify-center"><Spinner /></div>
      ) : logs.length === 0 ? (
        <EmptyState title="Không có thao tác nào" description="Đổi khoảng thời gian hoặc bộ lọc. Mọi lần bấm ghi dữ liệu của module, kể cả lần bị lỗi, đều hiện ở đây." />
      ) : (
        <>
        <ul className="divide-y divide-border/60 md:hidden">
          {logs.map((log) => {
            const open = openId === log.id;
            const bad = log.statusCode >= 400;
            const changes = diff(log.before, log.after);
            const what = log.target ?? summary(log, changes);
            return (
              <li key={log.id} className={cn(bad && "bg-red-50/60 dark:bg-red-900/10")}>
                <button type="button" onClick={() => setOpenId(open ? null : log.id)} aria-expanded={open} className="flex w-full items-start gap-2 px-4 py-2.5 text-left">
                  <span className="mt-0.5 shrink-0 text-muted">{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0 font-medium text-main">{actionLabel(log)}</span>
                      <span className={cn("shrink-0 text-xs font-medium", bad ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400")}>{bad ? "Lỗi" : "Thành công"}</span>
                    </span>
                    <span className="block text-xs text-muted">
                      {log.actorName ?? "Hệ thống"} · <span className="tabular-nums">{fmtTime(log.createdAt)}</span> · {AUDIT_AREA_LABELS[log.area] ?? log.area}
                    </span>
                    {what && <span className="mt-0.5 block break-words text-xs text-main">{what}</span>}
                    {bad && <span className="mt-0.5 block text-xs text-red-700 dark:text-red-400">{log.error ?? `HTTP ${log.statusCode}`}</span>}
                  </span>
                </button>
                {open && (
                  <div className="border-t border-border/60 bg-app/30 px-4 py-3">
                    <Detail log={log} changes={changes} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <div className="overflow-x-auto max-md:hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-app/50 text-xs text-muted">
                <th className="w-8 px-3 py-2" />
                <th className="px-3 py-2 text-left font-medium">Thời gian</th>
                <th className="px-3 py-2 text-left font-medium">Người làm</th>
                <th className="px-3 py-2 text-left font-medium">Thao tác</th>
                <th className="px-3 py-2 text-left font-medium">Đối tượng</th>
                <th className="px-5 py-2 text-left font-medium">Kết quả</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => {
                const open = openId === log.id;
                const bad = log.statusCode >= 400;
                const changes = diff(log.before, log.after);
                return (
                  <Fragment key={log.id}>
                    <tr className={cn("cursor-pointer border-b border-border/60 align-top hover:bg-app/40", bad && "bg-red-50/60 dark:bg-red-900/10")} onClick={() => setOpenId(open ? null : log.id)}>
                      <td className="px-3 py-2.5 text-muted">{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs tabular-nums text-muted">{fmtTime(log.createdAt)}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-main">{log.actorName ?? "Hệ thống"}</div>
                        {log.actorEmail && <div className="text-xs text-muted">{log.actorEmail}</div>}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="text-main">{actionLabel(log)}</div>
                        <div className="text-xs text-muted">{AUDIT_AREA_LABELS[log.area] ?? log.area}</div>
                      </td>
                      <td className="max-w-[18rem] px-3 py-2.5 text-xs text-main">{log.target ?? <span className="text-muted">{summary(log, changes) || "—"}</span>}</td>
                      <td className="max-w-[24rem] px-5 py-2.5 text-xs">
                        {bad ? (
                          <span className="text-red-700 dark:text-red-400"><b>Lỗi</b> · {log.error ?? `HTTP ${log.statusCode}`}</span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400">Thành công</span>
                        )}
                      </td>
                    </tr>
                    {open && (
                      <tr className="border-b border-border/60 bg-app/30">
                        <td />
                        <td colSpan={5} className="px-3 py-3">
                          <Detail log={log} changes={changes} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}

      {total > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-2.5 text-xs text-muted max-md:px-4">
          <span>Tổng cộng <b className="text-main">{total.toLocaleString("vi-VN")}</b> thao tác{failed > 0 && result !== "ok" ? <>, trong đó <b className="text-red-700">{failed.toLocaleString("vi-VN")}</b> bị lỗi</> : null}</span>
          {pages > 1 && (
            <span className="ml-auto flex items-center gap-2 max-md:w-full max-md:justify-between">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded border border-border px-2 py-1 disabled:opacity-40">Trước</button>
              <span>Trang {page}/{pages}</span>
              <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="rounded border border-border px-2 py-1 disabled:opacity-40">Sau</button>
            </span>
          )}
        </div>
      )}
    </section>
  );
}

function actionLabel(log: UniformAuditLog): string {
  const route = log.action.replace(/^(\w+) /, "$1 ");
  // Một nút, hai việc: xác nhận nhận hàng (không gửi vấn đề) / báo vấn đề.
  if (log.area === "CAMPAIGN" && route === "POST /:id/units/:id/confirm") {
    const n = isObj(log.payload) && Array.isArray(log.payload.issues) ? log.payload.issues.length : 0;
    return n ? `Thư ký báo ${n} vấn đề khi nhận hàng` : "Thư ký xác nhận đã nhận hàng";
  }
  return ACTION_LABELS[`${log.area} ${route}`] ?? log.action;
}

type Change = { field: string; from: unknown; to: unknown };
const IGNORED = new Set(["updatedAt", "createdAt", "id"]);

/** Trường đổi giá trị giữa trước và sau (chỉ so cấp một — đủ cho bản ghi phẳng). */
function diff(before: unknown, after: unknown): Change[] {
  if (!isObj(before) || !isObj(after)) return [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const out: Change[] = [];
  for (const k of keys) {
    if (IGNORED.has(k)) continue;
    const a = (before as Record<string, unknown>)[k];
    const b = (after as Record<string, unknown>)[k];
    if (b === undefined) continue;
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ field: k, from: a, to: b });
  }
  return out;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function short(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "string") return v.length > 60 ? v.slice(0, 60) + "…" : v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return `${v.length} mục`;
  return "{…}";
}

const fieldLabel = (f: string) => FIELD_LABELS[f] ?? f;

function summary(log: UniformAuditLog, changes: Change[]): string {
  if (changes.length > 0) return changes.slice(0, 3).map((c) => `${fieldLabel(c.field)}: ${short(c.from)} → ${short(c.to)}`).join(" · ");
  const p = log.payload;
  if (isObj(p)) {
    const pick = ["name", "code", "fullName", "role", "scopeValue", "email", "reason", "docType", "action"].filter((k) => p[k] !== undefined);
    if (pick.length) return pick.map((k) => `${fieldLabel(k)}: ${short(p[k])}`).join(" · ");
  }
  return "";
}

function Detail({ log, changes }: { log: UniformAuditLog; changes: Change[] }) {
  const bad = log.statusCode >= 400;
  return (
    <div className="space-y-3 text-xs">
      {bad && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800 dark:border-red-900 dark:bg-red-900/20 dark:text-red-300">
          <b>Người dùng thấy lỗi:</b> {log.error ?? "—"} <span className="text-red-600/80">(HTTP {log.statusCode})</span>
        </p>
      )}
      {changes.length > 0 && (
        <table className="w-full max-w-3xl">
          <thead>
            <tr className="text-muted">
              <th className="py-1 pr-3 text-left font-medium">Trường</th>
              <th className="py-1 pr-3 text-left font-medium">Trước</th>
              <th className="py-1 text-left font-medium">Sau</th>
            </tr>
          </thead>
          <tbody>
            {changes.map((c) => (
              <tr key={c.field} className="align-top">
                <td className="py-1 pr-3 font-medium text-main">{fieldLabel(c.field)}</td>
                <td className="py-1 pr-3 text-red-700 break-all">{JSON.stringify(c.from) ?? "—"}</td>
                <td className="py-1 text-emerald-700 break-all">{JSON.stringify(c.to) ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <dl className="grid max-w-3xl grid-cols-[8rem_1fr] gap-x-3 gap-y-1 max-md:grid-cols-[5.5rem_minmax(0,1fr)]">
        <dt className="text-muted">Lúc</dt><dd className="tabular-nums text-main">{fmtTime(log.createdAt)}</dd>
        <dt className="text-muted">Người làm</dt><dd className="text-main">{log.actorName ?? "Hệ thống"}{log.actorEmail ? ` · ${log.actorEmail}` : ""}</dd>
        <dt className="text-muted">Lệnh</dt><dd className="break-all font-mono text-main">{log.action.split(" ")[0]} {log.path ?? log.action.split(" ").slice(1).join(" ")}</dd>
        {log.entityId && <><dt className="text-muted">Mã bản ghi</dt><dd className="break-all font-mono text-main">{log.entityId}</dd></>}
        <dt className="text-muted">Kết quả</dt><dd className="text-main">HTTP {log.statusCode}{log.durationMs !== null ? ` · xử lý ${log.durationMs.toLocaleString("vi-VN")} ms` : ""}</dd>
        {log.ip && <><dt className="text-muted">IP</dt><dd className="font-mono text-main">{log.ip}</dd></>}
      </dl>
      <details>
        <summary className="cursor-pointer text-muted hover:text-main">Dữ liệu đầy đủ (trước · gửi lên · sau)</summary>
        <div className="mt-2 grid gap-2 lg:grid-cols-3">
          {([["Trước", log.before], ["Gửi lên", log.payload], ["Sau", log.after]] as const).map(([label, v]) => (
            <div key={label} className="min-w-0">
              <p className="mb-1 font-medium text-muted">{label}</p>
              <pre className="max-h-64 overflow-auto rounded-lg border border-border bg-surface p-2 text-[11px] text-main">
                {v === null || v === undefined ? "—" : JSON.stringify(v, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

function SyncRuns() {
  const { runs, isLoading, error } = useUniformSyncRuns();
  if (error) return <p className="text-sm text-red-700">Không tải được lịch sử đồng bộ.</p>;
  if (isLoading) return <div className="py-12 flex justify-center"><Spinner /></div>;

  const last = runs.find((r) => r.kind === "EMPLOYEES");
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-5 py-3 text-sm max-md:px-4">
        {last ? (
          <span className={last.ok ? "text-main" : "text-red-700"}>
            Đồng bộ nhân viên gần nhất: <strong>{fmtTime(last.startedAt)}</strong> — {last.ok ? `thành công, ${last.synced} người` : `lỗi: ${last.error ?? "không rõ"}`}
          </span>
        ) : (
          <span className="text-muted">Chưa có lần đồng bộ nào được ghi. Job chạy lúc 05:00 mỗi ngày; ADMIN cũng bấm tay được ở trang Đồng bộ.</span>
        )}
      </div>
      {runs.length > 0 && (
        <>
        <ul className="divide-y divide-border/60 md:hidden">
          {runs.map((r) => {
            const state = !r.finishedAt ? (
              <span className="text-amber-700">Đang chạy / bị ngắt</span>
            ) : r.ok ? (
              <span className="text-emerald-700">Thành công</span>
            ) : (
              <span className="text-red-700">Lỗi</span>
            );
            return (
              <li key={r.id} className="px-4 py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium text-main">{r.kind === "EMPLOYEES" ? "Nhân viên" : "Đơn vị"}</span>
                  <span className="shrink-0 text-xs font-medium">{state}</span>
                </div>
                <p className="text-xs text-muted">
                  <span className="tabular-nums">{fmtTime(r.startedAt)}</span> · {r.trigger === "SCHEDULE" ? "Tự động 05:00" : r.actorName ?? "Bấm tay"}
                </p>
                <div className="mt-1.5 grid grid-cols-4 divide-x divide-border rounded-lg bg-app py-1 text-center text-xs">
                  <span className="px-1">Nhận <b className="tabular-nums text-main">{r.totalReceived}</b></span>
                  <span className="px-1">Cập nhật <b className="tabular-nums text-main">{r.synced}</b></span>
                  <span className="px-1">Bỏ qua <b className="tabular-nums text-main">{r.skipped}</b></span>
                  <span className="px-1">Lỗi <b className={cn("tabular-nums", r.failed > 0 ? "text-red-700" : "text-main")}>{r.failed}</b></span>
                </div>
                {r.finishedAt && !r.ok && r.error && <p className="mt-1 break-words text-xs text-red-700">{r.error}</p>}
                {r.errors && r.errors.length > 0 && (
                  <details className="mt-1 text-xs">
                    <summary className="cursor-pointer text-muted">{r.errors.length} bản ghi lỗi</summary>
                    <ul className="mt-1 space-y-0.5 text-[11px] text-red-700">
                      {r.errors.map((e, i) => <li key={i} className="break-all">{e}</li>)}
                    </ul>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
        <div className="overflow-x-auto max-md:hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-app/50 text-xs text-muted">
                <th className="px-5 py-2 text-left font-medium">Bắt đầu</th>
                <th className="px-3 py-2 text-left font-medium">Loại</th>
                <th className="px-3 py-2 text-left font-medium">Chạy bởi</th>
                <th className="px-3 py-2 text-right font-medium">Nhận về</th>
                <th className="px-3 py-2 text-right font-medium">Cập nhật</th>
                <th className="px-3 py-2 text-right font-medium">Bỏ qua (khoá tay)</th>
                <th className="px-3 py-2 text-right font-medium">Lỗi</th>
                <th className="px-5 py-2 text-left font-medium">Kết quả</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="border-b border-border/60 last:border-0 align-top">
                  <td className="whitespace-nowrap px-5 py-2.5 text-xs tabular-nums text-muted">{fmtTime(r.startedAt)}</td>
                  <td className="px-3 py-2.5 text-main">{r.kind === "EMPLOYEES" ? "Nhân viên" : "Đơn vị"}</td>
                  <td className="px-3 py-2.5 text-muted">{r.trigger === "SCHEDULE" ? "Tự động 05:00" : r.actorName ?? "Bấm tay"}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{r.totalReceived}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{r.synced}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-muted">{r.skipped}</td>
                  <td className={cn("px-3 py-2.5 text-right tabular-nums", r.failed > 0 && "text-red-700 font-medium")}>{r.failed}</td>
                  <td className="px-5 py-2.5 text-xs">
                    {!r.finishedAt ? (
                      <span className="text-amber-700">Đang chạy / bị ngắt</span>
                    ) : r.ok ? (
                      <span className="text-emerald-700">Thành công</span>
                    ) : (
                      <span className="text-red-700">{r.error ?? "Lỗi"}</span>
                    )}
                    {r.errors && r.errors.length > 0 && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-muted">{r.errors.length} bản ghi lỗi</summary>
                        <ul className="mt-1 space-y-0.5 text-[11px] text-red-700">
                          {r.errors.map((e, i) => <li key={i} className="break-all">{e}</li>)}
                        </ul>
                      </details>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </section>
  );
}
