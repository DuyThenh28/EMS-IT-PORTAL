"use client";
/**
 * HÌNH MINH HOẠ TỪNG BƯỚC cho trang Hướng dẫn và khung "Vừa đọc vừa làm" (Thy 29/10/2026).
 *
 * Không dùng ảnh chụp màn hình: vẽ lại bản rút gọn của đúng màn hình đó bằng chính màu / kiểu nút
 * của app, khoanh sáng + đánh dấu con trỏ ở chỗ cần bấm. Lợi: đổi giao diện thì sửa chữ ở đây,
 * không phải chụp lại; theo được chế độ sáng / tối; người không liên quan không lộ tên thật.
 * Tên người, mã yêu cầu trong hình là dữ liệu mẫu.
 */
import type { ReactNode } from "react";
import {
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  FileText,
  Mail,
  MousePointer2,
  Package,
  PackageCheck,
  Plus,
  Repeat,
  Search,
  Trash2,
  Truck,
  UserPlus,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type ShotId =
  | "pick-tick"
  | "pick-go"
  | "size-card"
  | "add-bar"
  | "cart-submit"
  | "confirm-send"
  | "other-btn"
  | "search-emp"
  | "reg-size"
  | "reg-add"
  | "detail-receive"
  | "receive-dialog"
  | "detail-exchange"
  | "exchange-dialog"
  | "email-newhire"
  // Hành chính
  | "hc-approve-all"
  | "hc-approve-dialog"
  | "hc-approve-open"
  | "hc-approve-edit"
  | "hc-approve-btn"
  | "hc-issue-tab"
  | "hc-issue-fields"
  | "hc-issue-btn"
  | "hc-batch-tick"
  | "hc-batch-bar"
  | "hc-exchange-tab"
  | "hc-exchange-panel"
  | "hc-extra-new"
  | "hc-extra-kind"
  | "hc-extra-save"
  | "hc-perm-add"
  | "hc-perm-assign"
  // Chiến dịch đồng phục (16/11/2026)
  | "cd-reg-size"
  | "cd-submit"
  | "cd-receive"
  | "cd-receipt"
  | "cd-hc-approve"
  | "cd-hc-order"
  | "cd-hc-excel"
  | "cd-hc-ship"
  | "cd-hc-mail"
  // Kế hoạch: mở đăng ký → thư ký chọn size (19/11/2026)
  | "cd-hc-new"
  | "cd-hc-audience"
  | "cd-hc-open"
  | "cd-sec-mail"
  | "cd-sec-list"
  | "cd-sec-files";

/** Màn hình mà hình minh hoạ vẽ lại — ghi ở đầu khung để người đọc biết mình phải đang ở đâu. */
const SCREEN: Record<ShotId, string> = {
  "pick-tick": "Yêu cầu đồng phục onboard",
  "pick-go": "Yêu cầu đồng phục onboard",
  "size-card": "Tạo yêu cầu",
  "add-bar": "Tạo yêu cầu",
  "cart-submit": "Tạo yêu cầu",
  "confirm-send": "Tạo yêu cầu · hộp xác nhận",
  "other-btn": "Yêu cầu đồng phục onboard",
  "search-emp": "Tạo yêu cầu",
  "reg-size": "Tạo yêu cầu",
  "reg-add": "Tạo yêu cầu",
  "detail-receive": "Chi tiết yêu cầu",
  "receive-dialog": "Chi tiết yêu cầu · hộp xác nhận",
  "detail-exchange": "Chi tiết yêu cầu",
  "exchange-dialog": "Chi tiết yêu cầu · Yêu cầu đổi size",
  "email-newhire": "Hộp thư Outlook",
  "hc-approve-all": "Yêu cầu đồng phục onboard · Việc cần làm",
  "hc-approve-dialog": "Yêu cầu đồng phục onboard · hộp xác nhận",
  "hc-approve-open": "Yêu cầu đồng phục onboard · Việc cần làm",
  "hc-approve-edit": "Chi tiết yêu cầu",
  "hc-approve-btn": "Chi tiết yêu cầu",
  "hc-issue-tab": "Yêu cầu đồng phục onboard · Việc cần làm",
  "hc-issue-fields": "Chi tiết yêu cầu",
  "hc-issue-btn": "Chi tiết yêu cầu",
  "hc-batch-tick": "Yêu cầu đồng phục onboard · Việc cần làm",
  "hc-batch-bar": "Yêu cầu đồng phục onboard · đáy trang",
  "hc-exchange-tab": "Yêu cầu đồng phục onboard · Việc cần làm",
  "hc-exchange-panel": "Chi tiết yêu cầu · Chờ đổi size",
  "hc-extra-new": "Cấp phát sinh",
  "hc-extra-kind": "Cấp phát sinh · phiếu mới",
  "hc-extra-save": "Cấp phát sinh · phiếu mới",
  "hc-perm-add": "Thiết lập · Phân quyền",
  "hc-perm-assign": "Thiết lập · Phân quyền · Thêm người dùng",
  "cd-reg-size": "Kế hoạch · Đăng ký size",
  "cd-submit": "Kế hoạch · Gửi P.HC",
  "cd-receive": "Kế hoạch · Nhận hàng",
  "cd-receipt": "Kế hoạch · Xác nhận đã nhận hàng",
  "cd-hc-approve": "Kế hoạch · Theo dõi đăng ký",
  "cd-hc-order": "Kế hoạch · Tổng hợp & xuất Excel",
  "cd-hc-excel": "File Đặt hàng NCC (Excel)",
  "cd-hc-ship": "Kế hoạch · Nhận hàng & phân bổ",
  "cd-hc-mail": "Hộp thư Outlook",
  "cd-hc-new": "Kế hoạch đồng phục khác",
  "cd-hc-audience": "Tạo kế hoạch · khung Sẽ gửi tới",
  "cd-hc-open": "Tạo kế hoạch · Mở đăng ký",
  "cd-sec-mail": "Hộp thư Outlook của thư ký",
  "cd-sec-list": "Kế hoạch đồng phục khác (thư ký)",
  "cd-sec-files": "Kế hoạch · Đăng ký size",
};

export function GuideShot({ id, className }: { id: ShotId; className?: string }) {
  return (
    <figure
      role="img"
      aria-label={`Hình minh hoạ màn hình ${SCREEN[id]}`}
      className={cn("select-none overflow-hidden rounded-lg border border-border bg-app text-[11px] leading-snug", className)}
    >
      <figcaption className="flex items-center gap-1.5 border-b border-border px-3 py-1.5 text-[10px] font-medium uppercase tracking-wide text-muted">
        <span className="h-1.5 w-1.5 rounded-full bg-turquoise" aria-hidden />
        {SCREEN[id]}
      </figcaption>
      <div className="p-3" aria-hidden>{SHOTS[id]()}</div>
    </figure>
  );
}

// ─── Mảnh ghép ────────────────────────────────────────────────────────────────

/** Chỗ cần bấm: viền sáng + con trỏ chuột. */
function Hot({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("relative inline-flex rounded-lg ring-2 ring-turquoise ring-offset-2 ring-offset-surface", className)}>
      {children}
      <MousePointer2
        size={18}
        className="absolute -bottom-3 -right-2 z-10 fill-navy text-white drop-shadow dark:fill-white dark:text-navy"
      />
    </span>
  );
}

function Btn({ children, kind = "primary", className }: { children: ReactNode; kind?: "primary" | "ghost" | "navy"; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1 font-semibold",
        kind === "primary" ? "bg-turquoise text-navy" : kind === "navy" ? "bg-navy text-white" : "border border-border bg-surface text-main",
        className,
      )}
    >
      {children}
    </span>
  );
}

function Box({ checked, hot }: { checked?: boolean; hot?: boolean }) {
  const box = (
    <span className={cn("flex h-3.5 w-3.5 items-center justify-center rounded border", checked ? "border-turquoise bg-turquoise text-navy" : "border-border bg-surface")}>
      {checked && <Check size={10} strokeWidth={3} />}
    </span>
  );
  return hot ? <Hot className="rounded">{box}</Hot> : box;
}

function SizeSelect({ value, missing }: { value?: string; missing?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex w-16 items-center justify-between rounded-md border bg-surface px-1.5 py-0.5",
        missing ? "border-amber-400 text-muted" : "border-border text-main",
      )}
    >
      {value ?? "Size"}
      <ChevronDown size={10} className="text-muted" />
    </span>
  );
}

function Panel({ title, children, tone = "plain" }: { title: string; children: ReactNode; tone?: "plain" | "sky" }) {
  return (
    <div className={cn("rounded-lg border", tone === "sky" ? "border-sky-200 bg-sky-50 dark:border-sky-900 dark:bg-sky-950/40" : "border-border bg-surface")}>
      <p className={cn("border-b px-2.5 py-1.5 font-semibold", tone === "sky" ? "border-sky-200 text-sky-900 dark:border-sky-900 dark:text-sky-200" : "border-border text-main")}>
        {title}
      </p>
      <div className="p-2.5">{children}</div>
    </div>
  );
}

function Dialog({ title, children, footer }: { title: string; children: ReactNode; footer: ReactNode }) {
  return (
    <div className="mx-auto max-w-sm rounded-xl border border-border bg-surface shadow-lg">
      <p className="border-b border-border px-3 py-2 text-xs font-semibold text-main">{title}</p>
      <div className="space-y-2 p-3">{children}</div>
      <div className="flex justify-end gap-2 border-t border-border px-3 py-2">{footer}</div>
    </div>
  );
}

const ITEMS = [
  { name: "Sơ mi nam", size: "L", qty: 3 },
  { name: "Thun nam", size: "L", qty: 2 },
  { name: "Sổ tay", size: "—", qty: 1 },
];

function ItemTable({ withTotal = true, name = "Nguyễn Văn An" }: { withTotal?: boolean; name?: string }) {
  return (
    <table className="w-full overflow-hidden rounded-md border border-border">
      <thead className="bg-app text-muted">
        <tr>
          <th className="px-2 py-1 text-left font-medium">CBNV</th>
          <th className="px-2 py-1 text-left font-medium">Loại áo</th>
          <th className="px-2 py-1 text-left font-medium">Size</th>
          <th className="px-2 py-1 text-center font-medium">SL</th>
        </tr>
      </thead>
      <tbody className="text-main">
        {ITEMS.map((it, i) => (
          <tr key={it.name} className={i === 0 ? "border-t border-border" : ""}>
            <td className="px-2 py-0.5 font-medium">{i === 0 ? name : ""}</td>
            <td className="px-2 py-0.5">{it.name}</td>
            <td className="px-2 py-0.5 text-muted">{it.size}</td>
            <td className="px-2 py-0.5 text-center">{it.qty}</td>
          </tr>
        ))}
      </tbody>
      {withTotal && (
        <tfoot>
          <tr className="border-t border-border bg-app font-medium text-main">
            <td colSpan={3} className="px-2 py-1">Tổng cộng · 1 nhân viên</td>
            <td className="px-2 py-1 text-center">6</td>
          </tr>
        </tfoot>
      )}
    </table>
  );
}

function DetailHeader({ focus }: { focus: "receive" | "exchange" }) {
  return (
    <div className="space-y-2.5 rounded-lg border border-border bg-surface p-2.5">
      <div className="flex items-center gap-2">
        <span className="font-semibold text-main">DP-261028-004</span>
        <span className="rounded-full bg-sky-100 px-2 py-px font-medium text-sky-800 dark:bg-sky-950 dark:text-sky-200">Đang vận chuyển</span>
      </div>
      <div className="flex flex-wrap gap-2 pb-1">
        {focus === "receive" ? <Hot><Btn>Xác nhận đã nhận (3)</Btn></Hot> : <Btn>Xác nhận đã nhận (3)</Btn>}
        {focus === "exchange" ? <Hot><Btn kind="ghost">Yêu cầu đổi size</Btn></Hot> : <Btn kind="ghost">Yêu cầu đổi size</Btn>}
      </div>
    </div>
  );
}

// ─── Mảnh ghép phía Hành chính ────────────────────────────────────────────────

/** Khung "Việc cần làm" với 3 tab — tab đang mở tô đậm. Tên khung đã ghi ở đầu hình nên bỏ cho vừa khung hẹp. */
function WorkPanel({ tab, children }: { tab: "approve" | "issue" | "exchange"; children: ReactNode }) {
  const tabs = [
    { key: "approve", label: "Kiểm tra số lượng", n: 2, tone: "bg-violet-100 text-violet-800" },
    { key: "issue", label: "Cập nhật cấp phát", n: 3, tone: "bg-turquoise/15 text-turquoise-dark" },
    { key: "exchange", label: "Đổi size", n: 1, tone: "bg-amber-100 text-amber-800" },
  ];
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex flex-wrap items-center gap-1 border-b border-border px-2 py-1">
        {tabs.map((t) => (
          <span
            key={t.key}
            className={cn(
              "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5",
              t.key === tab ? "bg-app font-semibold text-main" : "text-muted",
            )}
          >
            {t.label}
            <span className={cn("rounded-full px-1 text-[10px] font-semibold", t.tone)}>{t.n}</span>
          </span>
        ))}
      </div>
      {children}
    </div>
  );
}

function SiteRow({ children, tick }: { children?: ReactNode; tick?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-2.5 py-1.5">
      {tick}
      <ChevronRight size={11} className="rotate-90 text-muted" />
      <span className="min-w-0 flex-1 truncate font-medium text-main">Công trường Mẫu A</span>
      <span className="flex items-center gap-1 whitespace-nowrap text-[10px] text-muted"><Clock size={10} /> chờ 2 ngày</span>
      {children}
    </div>
  );
}

function ReqRow({ code, qty, tick, action }: { code: string; qty: string; tick?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 bg-app/60 py-1.5 pl-6 pr-2.5">
      {tick}
      <span className="font-medium text-turquoise-dark">{code}</span>
      <span className="flex-1 truncate text-main">Phạm Thu Hà</span>
      <span className="text-muted">{qty}</span>
      {action}
    </div>
  );
}

/** Thanh trạng thái + nút ở đầu trang chi tiết, phía HC. */
function HcDetailBar({ status, tone, children }: { status: string; tone: string; children: ReactNode }) {
  return (
    <div className="space-y-2 rounded-lg border border-border bg-surface p-2.5">
      <div className="flex items-center gap-2">
        <span className="font-semibold text-main">DP-261028-004</span>
        <span className={cn("rounded-full px-2 py-px font-medium", tone)}>{status}</span>
      </div>
      <div className="flex flex-wrap items-end gap-2 pb-1">{children}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="flex flex-col gap-0.5">
      <span className="text-[9px] font-medium uppercase tracking-wide text-muted">{label}</span>
      {children}
    </span>
  );
}

function Input({ children, icon, className }: { children: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-border bg-app px-1.5 py-0.5 text-main", className)}>
      {icon}
      {children}
    </span>
  );
}

const DATE = <Input icon={<Calendar size={10} className="text-muted" />}>30/10/2026</Input>;
const OM = <Input className="w-24">OM-26-0158</Input>;

const APPROVE_ROWS = [
  { item: "Sơ mi nam", req: 3, size: "L", stock: 142 },
  { item: "Thun nam", req: 2, size: "L", stock: 86 },
];

function ApproveTable() {
  return (
    <table className="w-full rounded-md border border-border">
      <thead className="bg-app text-muted">
        <tr>
          <th className="px-2 py-1 text-left font-medium">Loại áo</th>
          <th className="px-2 py-1 text-center font-medium">Đề xuất</th>
          <th className="px-2 py-1 text-left font-medium">SL thực cấp</th>
          <th className="px-2 py-1 text-left font-medium">Size thực cấp</th>
        </tr>
      </thead>
      <tbody className="text-main">
        {APPROVE_ROWS.map((r, i) => {
          // Dòng 2: HC chốt bớt 2 → 1 vì tồn thấp.
          const qty = <Input className="w-10 justify-center">{i === 1 ? 1 : r.req}</Input>;
          return (
            <tr key={r.item} className="border-t border-border">
              <td className="px-2 py-1">{r.item}</td>
              <td className="px-2 py-1 text-center">{r.req}</td>
              <td className="px-2 py-1 pb-2">
                {i === 1 ? <Hot className="rounded-md">{qty}</Hot> : qty}
                <span className={cn("block text-[9px]", r.stock < 100 ? "text-red-700" : "text-muted")}>tồn {r.stock}</span>
              </td>
              <td className="px-2 py-1"><SizeSelect value={r.size} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ExtraForm({ focus }: { focus: "kind" | "save" }) {
  const radios = (
    <span className="flex gap-3">
      <span className="flex items-center gap-1">
        <span className="h-3 w-3 rounded-full border-[3px] border-turquoise-dark bg-surface" />
        <span className="font-medium text-main">Cấp sự kiện</span>
      </span>
      <span className="flex items-center gap-1">
        <span className="h-3 w-3 rounded-full border border-border bg-surface" />
        <span className="font-medium text-main">Cấp yêu cầu khác</span>
      </span>
    </span>
  );
  return (
    <div className="space-y-2 rounded-lg border border-border bg-surface p-2.5">
      <Field label="Loại phát sinh">{focus === "kind" ? <Hot className="w-fit px-1 py-0.5">{radios}</Hot> : radios}</Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Tên sự kiện"><Input>Team building Q4</Input></Field>
        <Field label="Đơn vị"><Input>Công trường Mẫu A</Input></Field>
      </div>
      <table className="w-full rounded-md border border-border">
        <thead className="bg-app text-muted">
          <tr>
            <th className="px-2 py-1 text-left font-medium">Người sử dụng</th>
            <th className="px-2 py-1 text-left font-medium">Thun nam</th>
          </tr>
        </thead>
        <tbody className="text-main">
          <tr className="border-t border-border"><td className="px-2 py-0.5">Nguyễn Văn An</td><td className="px-2 py-0.5"><SizeSelect value="L" /></td></tr>
          <tr className="border-t border-border"><td className="px-2 py-0.5">Lê Minh Châu</td><td className="px-2 py-0.5"><SizeSelect value="M" /></td></tr>
        </tbody>
      </table>
      <div className="flex justify-end gap-2 pb-1">
        <Btn kind="ghost">Huỷ</Btn>
        {focus === "save" ? <Hot><Btn>Lưu và trừ kho</Btn></Hot> : <Btn>Lưu và trừ kho</Btn>}
      </div>
    </div>
  );
}

// ─── Từng hình ───────────────────────────────────────────────────────────────

const PEOPLE = [
  { name: "Nguyễn Văn An", meta: "Thử việc · vào 21/10", on: true },
  { name: "Trần Thị Bình", meta: "Thử việc · vào 23/10", on: true },
  { name: "Lê Minh Châu", meta: "Chính thức · 01/10", on: false },
];

function PickPeople({ focus }: { focus: "tick" | "go" }) {
  return (
    <Panel title="Thông tin CBNV cần cấp phát" tone="sky">
      <div className="mb-2 flex justify-end">
        {focus === "go" ? <Hot><Btn>Tạo yêu cầu (2 người đã chọn)</Btn></Hot> : <Btn>Tạo yêu cầu (2 người đã chọn)</Btn>}
      </div>
      <ul className="space-y-1 rounded-md bg-surface p-1.5">
        {PEOPLE.map((p, i) => (
          <li key={p.name} className="flex items-center gap-2 px-1 py-0.5">
            <Box checked={p.on} hot={focus === "tick" && i === 0} />
            <span className="font-medium text-main">{p.name}</span>
            <span className="text-muted">{p.meta}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const SHOTS: Record<ShotId, () => ReactNode> = {
  "pick-tick": () => <PickPeople focus="tick" />,
  "pick-go": () => <PickPeople focus="go" />,

  "size-card": () => (
    <div className="rounded-lg border border-border bg-surface p-2.5">
      <p className="font-semibold text-main">Nguyễn Văn An <span className="font-normal text-muted">· Thử việc</span></p>
      <div className="mt-2 space-y-1.5">
        <div className="flex items-center justify-between"><span className="text-main">Sơ mi nam × 3</span><SizeSelect value="L" /></div>
        <div className="flex items-center justify-between">
          <span className="text-main">Thun nam × 2</span>
          <Hot className="rounded-md"><SizeSelect missing /></Hot>
        </div>
        <div className="flex items-center justify-between"><span className="text-main">Sổ tay × 1</span><Box checked /></div>
      </div>
    </div>
  ),

  "add-bar": () => (
    <div className="space-y-2">
      <div className="h-8 rounded-lg border border-dashed border-border" />
      <div className="flex items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-2 shadow-sm">
        <span className="text-muted"><strong className="text-main">2</strong> người sẵn sàng (6 dòng)</span>
        <Hot className="ml-auto"><Btn><Plus size={11} /> Thêm 2 người vào danh sách</Btn></Hot>
      </div>
    </div>
  ),

  "cart-submit": () => (
    <Panel title="Danh sách yêu cầu">
      <ul className="space-y-1">
        {["Nguyễn Văn An · Sơ mi nam · L × 3", "Nguyễn Văn An · Thun nam · L × 2", "Trần Thị Bình · Sơ mi nữ · M × 3"].map((t) => (
          <li key={t} className="flex items-center justify-between text-main">{t}<Trash2 size={11} className="text-muted" /></li>
        ))}
      </ul>
      <div className="mt-2 h-6 rounded-md border border-border bg-app px-2 py-1 text-muted">Ghi chú cho Hành chính…</div>
      <div className="mt-2.5 flex justify-end gap-2 pb-1">
        <Btn kind="ghost">Lưu nháp</Btn>
        <Hot><Btn>Gửi cho P.HC</Btn></Hot>
      </div>
    </Panel>
  ),

  "confirm-send": () => (
    <Dialog title="Gửi yêu cầu cấp đồng phục cho Hành chính?" footer={<><Btn kind="ghost">Huỷ</Btn><Hot><Btn>Gửi cho P.HC</Btn></Hot></>}>
      <ItemTable />
    </Dialog>
  ),

  "other-btn": () => (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-2.5 pb-3.5">
      <span className="inline-flex flex-1 items-center gap-1.5 rounded-md border border-border bg-app px-2 py-1 text-muted">
        <Search size={11} /> Tra nhân viên: tên, MSNV, email
      </span>
      <Hot><Btn><Plus size={11} /> Tạo yêu cầu khác</Btn></Hot>
    </div>
  ),

  "search-emp": () => (
    <div className="rounded-lg border border-border bg-surface p-2.5">
      <p className="mb-1 font-medium text-main">Tìm nhân viên</p>
      <span className="flex items-center gap-1.5 rounded-md border border-turquoise bg-app px-2 py-1 text-main">
        <Search size={11} className="text-muted" /> nguyen van an
      </span>
      <ul className="mt-1 rounded-md border border-border bg-surface p-1 pb-2.5 shadow-sm">
        <li className="px-1.5 py-1">
          <Hot className="w-full rounded-md">
            <span className="block w-full rounded-md bg-turquoise/10 px-1.5 py-1">
              <span className="font-medium text-main">Nguyễn Văn An</span> <span className="text-muted">· EE26001234 · Phòng Kỹ thuật</span>
            </span>
          </Hot>
        </li>
        <li className="px-3 py-1 text-muted">Nguyễn Văn Ánh · EE25004411 · <span className="text-amber-700">Ngoài phạm vi của bạn</span></li>
      </ul>
    </div>
  ),

  "reg-size": () => <RegTable focus="size" />,
  "reg-add": () => <RegTable focus="add" />,

  "detail-receive": () => <DetailHeader focus="receive" />,

  "receive-dialog": () => (
    <Dialog title="Xác nhận đã nhận hàng" footer={<><Btn kind="ghost">Huỷ</Btn><Hot><Btn>Xác nhận đã nhận 3 dòng</Btn></Hot></>}>
      <ItemTable withTotal={false} />
    </Dialog>
  ),

  "detail-exchange": () => <DetailHeader focus="exchange" />,

  "exchange-dialog": () => (
    <Dialog title="Yêu cầu đổi size" footer={<><Btn kind="ghost">Huỷ</Btn><Btn>Gửi yêu cầu đổi size (1)</Btn></>}>
      <table className="w-full rounded-md border border-border">
        <thead className="bg-app text-muted">
          <tr>
            <th className="w-6 px-2 py-1" />
            <th className="px-2 py-1 text-left font-medium">CBNV · Loại áo</th>
            <th className="px-2 py-1 text-left font-medium">Đã nhận</th>
            <th className="px-2 py-1 text-left font-medium">Đổi sang</th>
          </tr>
        </thead>
        <tbody className="text-main">
          <tr className="border-t border-border">
            <td className="px-2 py-1.5"><Box checked /></td>
            <td className="px-2 py-1.5">Nguyễn Văn An · Sơ mi nam</td>
            <td className="px-2 py-1.5 text-muted">L</td>
            <td className="px-2 py-1.5 pb-3"><Hot className="rounded-md"><SizeSelect value="XL" /></Hot></td>
          </tr>
        </tbody>
      </table>
      <div className="rounded-md border border-border bg-app px-2 py-1 text-muted">Lý do: áo chật</div>
    </Dialog>
  ),

  "email-newhire": () => (
    <div className="rounded-lg border border-border bg-surface">
      <div className="flex items-center gap-2 border-b border-border px-2.5 py-1.5">
        <Mail size={12} className="text-muted" />
        <span className="font-semibold text-main">[Đồng phục] 2 nhân viên mới khối văn phòng cần chuẩn bị đồng phục</span>
        <span className="ml-auto text-muted">07:00</span>
      </div>
      <div className="space-y-1 p-2.5 text-main">
        <p>Nguyễn Văn An · Phòng Kỹ thuật · vào 21/10</p>
        <p>Trần Thị Bình · Phòng Tài chính · vào 03/11 <span className="text-muted">(sắp vào)</span></p>
        <div className="pt-1 pb-1.5"><Hot><Btn kind="navy">Mở danh sách và tạo yêu cầu</Btn></Hot></div>
      </div>
    </div>
  ),

  // ─── Hành chính ───
  "hc-approve-all": () => (
    <WorkPanel tab="approve">
      <SiteRow><Hot><Btn kind="ghost">Chốt tất cả</Btn></Hot></SiteRow>
      <ReqRow code="DP-261028-004" qty="6 món" action={<Btn className="py-0.5">Chốt</Btn>} />
      <ReqRow code="DP-261028-007" qty="8 món" action={<Btn className="py-0.5">Chốt</Btn>} />
    </WorkPanel>
  ),

  "hc-approve-dialog": () => (
    <Dialog title="Chốt tất cả yêu cầu của công trường này?" footer={<><Btn kind="ghost">Huỷ</Btn><Hot><Btn>Chốt 2 yêu cầu</Btn></Hot></>}>
      <p className="text-main"><strong>Công trường Mẫu A</strong> <span className="text-muted">· chốt đúng số thư ký đề xuất, giữ nguyên size.</span></p>
      <ItemTable />
    </Dialog>
  ),

  "hc-approve-open": () => (
    <WorkPanel tab="approve">
      <SiteRow><Btn kind="ghost">Chốt tất cả</Btn></SiteRow>
      <ReqRow code="DP-261028-004" qty="6 món" action={<Hot><Btn className="py-0.5">Chốt</Btn></Hot>} />
      <ReqRow code="DP-261028-007" qty="8 món" action={<Btn className="py-0.5">Chốt</Btn>} />
    </WorkPanel>
  ),

  "hc-approve-edit": () => (
    <div className="space-y-1.5 rounded-lg border border-border bg-surface p-2.5">
      <p className="font-semibold text-main">Nguyễn Văn An <span className="font-normal text-muted">· EE26001234</span></p>
      <ApproveTable />
    </div>
  ),

  "hc-approve-btn": () => (
    <HcDetailBar status="Kiểm tra số lượng" tone="bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200">
      <Hot><Btn><CheckCircle2 size={11} /> Chốt 2 dòng</Btn></Hot>
    </HcDetailBar>
  ),

  "hc-issue-tab": () => (
    <WorkPanel tab="issue">
      <SiteRow tick={<Box />}><span className="text-muted">còn 14 món</span></SiteRow>
      <ReqRow code="DP-261028-004" qty="còn 6 món" tick={<Box />} action={<Hot><Btn className="py-0.5">Cấp</Btn></Hot>} />
      <ReqRow code="DP-261028-007" qty="còn 8 món" tick={<Box />} action={<Btn className="py-0.5">Cấp</Btn>} />
    </WorkPanel>
  ),

  "hc-issue-fields": () => (
    <HcDetailBar status="Cập nhật cấp phát" tone="bg-turquoise/15 text-turquoise-dark">
      <Field label="Ngày gửi hàng"><Hot className="rounded-md">{DATE}</Hot></Field>
      <Field label="Mã OM">{OM}</Field>
      <Btn className="opacity-60"><PackageCheck size={11} /> Cấp phát</Btn>
    </HcDetailBar>
  ),

  "hc-issue-btn": () => (
    <div className="space-y-2">
      <table className="w-full rounded-md border border-border bg-surface">
        <thead className="bg-app text-muted">
          <tr>
            <th className="px-2 py-1 text-left font-medium">Loại áo</th>
            <th className="px-2 py-1 text-center font-medium">Đã chốt</th>
            <th className="px-2 py-1 text-center font-medium">Cấp đợt này</th>
          </tr>
        </thead>
        <tbody className="text-main">
          <tr className="border-t border-border"><td className="px-2 py-0.5">Sơ mi nam · L</td><td className="text-center">3</td><td className="py-0.5 text-center"><Input className="w-9 justify-center">3</Input></td></tr>
          <tr className="border-t border-border"><td className="px-2 py-0.5">Thun nam · L</td><td className="text-center">1</td><td className="py-0.5 text-center"><Input className="w-9 justify-center">1</Input></td></tr>
        </tbody>
      </table>
      <HcDetailBar status="Cập nhật cấp phát" tone="bg-turquoise/15 text-turquoise-dark">
        <Field label="Ngày gửi hàng">{DATE}</Field>
        <Field label="Mã OM">{OM}</Field>
        <Hot><Btn><PackageCheck size={11} /> Cấp phát</Btn></Hot>
      </HcDetailBar>
    </div>
  ),

  "hc-batch-tick": () => (
    <WorkPanel tab="issue">
      <SiteRow tick={<Box checked hot />}><span className="text-muted">còn 14 món</span></SiteRow>
      <ReqRow code="DP-261028-004" qty="còn 6 món" tick={<Box checked />} />
      <ReqRow code="DP-261028-007" qty="còn 8 món" tick={<Box checked />} />
    </WorkPanel>
  ),

  "hc-batch-bar": () => (
    <div className="space-y-2">
      <div className="h-6 rounded-lg border border-dashed border-border" />
      <div className="space-y-2 rounded-lg border border-border bg-surface px-2.5 py-2 pb-3 shadow-sm">
        <p>
          <span className="flex items-center gap-1 font-medium text-main"><Package size={11} /> Cấp theo đợt: 2 yêu cầu · 14 món</span>
          <span className="block text-[10px] text-muted">Đơn vị: Công trường Mẫu A</span>
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Ngày gửi hàng">{DATE}</Field>
          <Field label="Mã OM">{OM}</Field>
          <Hot><Btn><Truck size={11} /> Cấp phát đợt này</Btn></Hot>
        </div>
      </div>
    </div>
  ),

  "hc-exchange-tab": () => (
    <WorkPanel tab="exchange">
      <div className="flex items-center gap-2 px-2.5 py-2 pb-3">
        <span className="font-medium text-turquoise-dark">DP-261020-002</span>
        <span className="min-w-0 flex-1">
          <span className="font-medium text-main">Nguyễn Văn An</span> <span className="text-muted">— Sơ mi nam</span>{" "}
          <span className="rounded bg-surface px-1 font-semibold text-main ring-1 ring-amber-200">L → XL</span>
          <span className="block text-[10px] text-amber-800 dark:text-amber-300">Lý do: áo chật</span>
        </span>
        <Hot><span className="rounded-lg bg-amber-500 px-2.5 py-1 font-semibold text-white">Đổi size →</span></Hot>
      </div>
    </WorkPanel>
  ),

  "hc-exchange-panel": () => (
    <div className="overflow-hidden rounded-lg border border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30">
      <p className="flex items-center gap-1.5 border-b border-amber-200 px-2.5 py-1.5 font-semibold text-amber-900 dark:border-amber-800 dark:text-amber-200">
        <Repeat size={11} /> Chờ đổi size (1)
      </p>
      <div className="space-y-2 p-2.5">
        <p className="text-main">Nguyễn Văn An · Sơ mi nam × 1 · <strong>L → XL</strong></p>
        <div className="flex flex-wrap items-center gap-2 pb-1">
          <Input className="w-24 text-muted">Mã OM (nếu có)</Input>
          {DATE}
          <Hot><Btn>Nhận lại áo cũ &amp; gửi size mới</Btn></Hot>
          <Btn kind="ghost">Không đổi được</Btn>
        </div>
      </div>
    </div>
  ),

  "hc-extra-new": () => (
    <div className="flex items-center gap-2 rounded-lg border border-border bg-surface p-2.5 pb-3.5">
      <span className="inline-flex flex-1 items-center gap-1.5 rounded-md border border-border bg-app px-2 py-1 text-muted">
        <Search size={11} /> Mã phiếu, sự kiện, người, đơn vị…
      </span>
      <Hot><Btn><Plus size={11} /> Tạo mới</Btn></Hot>
    </div>
  ),

  "hc-extra-kind": () => <ExtraForm focus="kind" />,
  "hc-extra-save": () => <ExtraForm focus="save" />,

  "hc-perm-add": () => (
    <div className="flex items-center gap-2 rounded-lg border border-border bg-surface p-2.5 pb-3.5">
      <span className="flex-1">
        <span className="block font-semibold text-main">Thiết lập đồng phục</span>
        <span className="text-[10px] text-muted">Phân quyền — vai trò và phạm vi phụ trách</span>
      </span>
      <Hot><Btn><UserPlus size={11} /> Thêm người dùng</Btn></Hot>
    </div>
  ),

  "hc-perm-assign": () => (
    <Dialog title="Thêm người dùng" footer={<><Btn kind="ghost">Huỷ</Btn><Hot><Btn>Gán vai trò</Btn></Hot></>}>
      <Field label="Người dùng">
        <Input icon={<Search size={10} className="text-muted" />}>Phạm Thu Hà</Input>
      </Field>
      <Field label="Vai trò">
        <span className="flex flex-wrap gap-1">
          {["Thư ký", "Tuyển dụng", "Hành chính", "Trưởng phòng HC"].map((r, i) => (
            <span key={r} className={cn("rounded-md border px-1.5 py-0.5", i === 0 ? "border-turquoise bg-turquoise/10 font-medium text-main" : "border-border text-muted")}>
              {r}
            </span>
          ))}
        </span>
      </Field>
    </Dialog>
  ),

  // ─── Chiến dịch đồng phục (Thy 16/11/2026) ──────────────────────────────────
  "cd-reg-size": () => (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <div className="grid grid-cols-[1fr_auto] items-center gap-2 border-b border-border bg-app/60 px-2.5 py-1 text-muted">
        <span>Nhân viên</span><span>Form · size</span>
      </div>
      {[
        { name: "Nguyễn Văn An", code: "EE26000101", form: "Nam", size: "L", hot: false },
        { name: "Trần Thị Bình", code: "EE26000102", form: "Nữ", size: null, hot: true },
      ].map((p) => (
        <div key={p.code} className="flex flex-wrap items-center gap-2 border-b border-border px-2.5 py-2 last:border-0">
          <span className="min-w-0 flex-1"><span className="block font-medium text-main">{p.name}</span><span className="text-[10px] text-muted">{p.code}</span></span>
          <span className="inline-flex overflow-hidden rounded-md border border-border">
            {["Nam", "Nữ"].map((f) => <span key={f} className={cn("px-1.5 py-0.5", p.form === f ? "bg-app font-semibold text-main" : "text-muted")}>{f}</span>)}
          </span>
          <span className="flex gap-1 pb-1">
            {["S", "M", "L", "XL"].map((s) => {
              const pill = <span className={cn("inline-flex min-w-[26px] justify-center rounded-md border px-1 py-0.5 font-medium", p.size === s ? "border-navy bg-navy text-white" : "border-border text-main")}>{s}</span>;
              return p.hot && s === "M" ? <Hot key={s} className="rounded-md">{pill}</Hot> : <span key={s}>{pill}</span>;
            })}
          </span>
          <Btn kind="ghost" className="text-muted">Không nhận</Btn>
        </div>
      ))}
    </div>
  ),

  "cd-submit": () => (
    <Dialog title="Gửi danh sách cho P.HC?" footer={<><Btn kind="ghost">Huỷ</Btn><Hot><Btn>Gửi P.HC</Btn></Hot></>}>
      <p className="text-main">44 người · Nam 38 · Nữ 4 · 2 không nhận</p>
      <Field label="Người nhận hàng"><Input>Nguyễn Văn An</Input></Field>
      <div className="flex gap-2">
        <Field label="SĐT"><Input>0901 234 567</Input></Field>
        <Field label="Tỉnh / thành"><Input>Khánh Hòa</Input></Field>
      </div>
      <Field label="Số nhà, đường · phường / xã"><Input>35 Trần Phú, Phường Bắc Nha Trang</Input></Field>
      <p className="text-[10px] text-muted">NCC giao áo thẳng về địa chỉ này (công trường).</p>
    </Dialog>
  ),

  "cd-receive": () => (
    <div className="space-y-2 rounded-lg border border-border bg-surface p-2.5">
      <div className="flex items-center gap-2">
        <span className="flex-1 font-semibold text-main">Nhận hàng</span>
        <Btn kind="ghost" className="opacity-50">Báo vấn đề</Btn>
        <Btn kind="ghost" className="opacity-50">Trả hàng về P.HC</Btn>
      </div>
      <div className="rounded-md border-l-4 border-sky-400 bg-sky-50 px-2.5 py-1.5 text-sky-900 dark:bg-sky-950/40 dark:text-sky-100">
        <Truck size={11} className="mr-1 inline" />P.HC đã phân bổ ngày 20/11/2026 · mã OM <strong>OM-2611-001</strong>. NCC giao thẳng đến công trường.
      </div>
      <div className="flex justify-end pb-1"><Hot><Btn><PackageCheck size={11} /> Xác nhận đã nhận hàng</Btn></Hot></div>
    </div>
  ),

  "cd-receipt": () => (
    <Dialog title="Xác nhận đơn vị đã nhận hàng" footer={<><Btn kind="ghost">Huỷ</Btn><Hot><Btn>Xác nhận đã nhận</Btn></Hot></>}>
      <p className="font-medium text-main">Ảnh chứng từ ký nhận <span className="font-normal text-muted">· giấy ký nhận đã có chữ ký</span></p>
      <div className="flex gap-2">
        <Btn kind="navy"><Camera size={11} /> Chụp ảnh</Btn>
        <Btn kind="ghost">Chọn ảnh có sẵn</Btn>
      </div>
      <div className="flex gap-1.5">
        {[1, 2].map((i) => <span key={i} className="flex h-10 w-8 items-center justify-center rounded border border-border bg-app text-[9px] text-muted">ảnh {i}</span>)}
      </div>
      <p className="text-[10px] text-muted">Xác nhận xong, P.HC nhận email báo ngay.</p>
    </Dialog>
  ),

  "cd-hc-approve": () => (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <div className="grid grid-cols-[1fr_auto_auto] gap-3 border-b border-border bg-app/60 px-2.5 py-1 text-muted">
        <span>Đơn vị</span><span>Đã chọn size</span><span>Trạng thái</span>
      </div>
      <div className="grid grid-cols-[1fr_auto_auto] items-center gap-3 border-b border-border px-2.5 py-1.5">
        <span className="min-w-0"><span className="block font-medium text-main">Công trường Mẫu A</span><span className="text-[10px] text-muted">Giao: Nguyễn Văn An · 0901 234 567</span></span>
        <span className="text-main">41/41</span>
        <span className="pb-1"><Hot><Btn kind="ghost">Xem &amp; chốt</Btn></Hot></span>
      </div>
      <div className="grid grid-cols-[1fr_auto_auto] items-center gap-3 px-2.5 py-1.5">
        <span className="font-medium text-main">Phòng Mẫu B <span className="font-normal text-muted">· Văn phòng</span></span>
        <span className="text-main">12/12</span>
        <span className="rounded-full bg-emerald-100 px-2 py-px font-medium text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">P.HC đã chốt</span>
      </div>
    </div>
  ),

  "cd-hc-order": () => (
    <div className="space-y-2 rounded-lg border border-border bg-surface p-2.5">
      <p className="font-semibold text-main">File đặt hàng</p>
      <div className="flex items-start gap-2 rounded-md border border-border px-2 py-1.5">
        <span className="rounded bg-emerald-700 px-1 py-px text-[9px] font-bold text-white">XLSX</span>
        <span className="flex-1"><span className="block font-medium text-main">File đặt hàng gửi NCC</span><span className="text-[10px] text-muted">Tổng theo size · giao hàng · danh sách người nhận</span></span>
      </div>
      <div className="space-y-1.5 rounded-md border border-border bg-app/40 p-2 pb-3">
        <p className="font-semibold text-main">Nơi nhận hàng của P.HC</p>
        <div className="flex gap-1.5"><Input className="flex-1">Người nhận</Input><Input>SĐT</Input></div>
        <Hot className="w-full rounded-md"><Input className="w-full">Địa chỉ nhận hàng</Input></Hot>
      </div>
    </div>
  ),

  "cd-hc-excel": () => (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex gap-px border-b border-border bg-app text-[10px]">
        {["Tổng đặt NCC", "Giao hàng", "Danh sách người nhận"].map((t) => (
          <span key={t} className={cn("px-2 py-1", t === "Giao hàng" ? "bg-surface font-semibold text-main" : "text-muted")}>{t}</span>
        ))}
      </div>
      <table className="w-full text-[10px]">
        <thead className="bg-app/60 text-muted">
          <tr>{["Điểm giao", "Người nhận", "Địa chỉ", "Size", "SL"].map((h) => <th key={h} className="px-1.5 py-0.5 text-left font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="text-main">
          <tr className="border-t border-border"><td className="px-1.5 py-0.5 font-medium">Phòng Hành chính</td><td className="px-1.5">HC</td><td className="px-1.5 text-muted">Văn phòng chính</td><td className="px-1.5">Nam L</td><td className="px-1.5">14</td></tr>
          <tr className="border-t border-border bg-sky-50/70 dark:bg-sky-950/30"><td className="px-1.5 py-0.5 font-medium">Công trường Mẫu A</td><td className="px-1.5">Nguyễn Văn An</td><td className="px-1.5 text-muted">35 Trần Phú…</td><td className="px-1.5">Nam L</td><td className="px-1.5">10</td></tr>
          <tr className="border-t border-border bg-sky-50/70 dark:bg-sky-950/30"><td className="px-1.5 py-0.5 font-medium">Công trường Mẫu A</td><td className="px-1.5">Nguyễn Văn An</td><td className="px-1.5 text-muted">35 Trần Phú…</td><td className="px-1.5">Nam XL</td><td className="px-1.5">19</td></tr>
        </tbody>
      </table>
      <p className="border-t border-border px-2 py-1 text-[10px] text-muted">Công trường: NCC giao thẳng · Văn phòng + dự phòng: giao về P.HC</p>
    </div>
  ),

  "cd-hc-ship": () => (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <p className="border-b border-border px-2.5 py-1.5 font-semibold text-main">2. Phân bổ về đơn vị</p>
      <div className="flex flex-wrap items-center gap-2 px-2.5 py-2 pb-3">
        <span className="min-w-0 flex-1"><span className="block font-medium text-main">Công trường Mẫu A</span><span className="text-[10px] text-muted">Nam L: 10 · Nam XL: 19 · Cộng 29</span></span>
        <Input className="w-24">OM-2611-001</Input>
        <Hot><Btn><Truck size={11} /> Gửi hàng</Btn></Hot>
      </div>
    </div>
  ),

  "cd-hc-mail": () => (
    <div className="space-y-1.5 rounded-lg border border-border bg-surface p-2.5">
      <p className="flex items-center gap-1.5 font-semibold text-main"><Mail size={11} /> [Đăng ký áo] Công trường Mẫu A đã xác nhận nhận hàng</p>
      <p className="text-muted">Nguyễn Văn An (Công trường Mẫu A) đã <strong className="text-main">xác nhận nhận hàng</strong> lúc 09:15 22/11/2026.</p>
      <div className="grid grid-cols-[auto_1fr] gap-x-3 text-[10px]">
        <span className="text-muted">Giao từ</span><span className="text-main">Nhà cung cấp (giao thẳng công trường)</span>
        <span className="text-muted">Mã OM</span><span className="text-main">OM-2611-001</span>
        <span className="text-muted">Ảnh chứng từ</span><span className="text-main">2 ảnh</span>
      </div>
      <div className="pb-1"><Btn kind="navy">Mở Nhận hàng &amp; phân bổ</Btn></div>
    </div>
  ),

  // ─── Kế hoạch: từ lúc P.HC mở đăng ký tới lúc thư ký chọn size (Thy 19/11/2026) ─────────
  "cd-hc-new": () => (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex items-center gap-2 border-b border-border px-2.5 py-2 pb-3">
        <span className="flex-1 font-semibold text-main">Kế hoạch đồng phục khác</span>
        <Hot><Btn><Plus size={11} /> Tạo kế hoạch</Btn></Hot>
      </div>
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3 px-2.5 py-1.5">
        <span className="text-[10px] tabular-nums text-muted">CD-2611-001</span>
        <span className="min-w-0"><span className="block font-medium text-main">Áo kỷ niệm 20 năm</span><span className="text-[10px] text-muted">Áo thun</span></span>
        <span className="rounded-full bg-slate-100 px-2 py-px font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">Nháp</span>
      </div>
    </div>
  ),

  "cd-hc-audience": () => (
    <div className="mx-auto max-w-[240px] space-y-2 rounded-lg border border-border bg-surface p-2.5">
      <p className="font-semibold text-main">Sẽ gửi tới</p>
      <div className="divide-y divide-border">
        {([["Đơn vị", "128"], ["Nhân viên", "3.534"], ["Nhân viên nam", "2.910"], ["Nhân viên nữ", "624"], ["Thư ký / admin phòng ban nhận email", "121"]] as const).map(([t, n]) => (
          <div key={t} className="flex justify-between gap-2 py-1"><span className="text-muted">{t}</span><span className="font-semibold tabular-nums text-main">{n}</span></div>
        ))}
      </div>
      <p className="rounded-md bg-amber-50 p-1.5 text-[10px] text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">7 đơn vị chưa có thư ký: … Sau khi mở, gán thư ký hoặc nhập thay ở trang Theo dõi.</p>
      <div className="space-y-1.5 border-t border-border pt-2 pb-1">
        <Hot className="w-full"><Btn className="w-full justify-center">Mở đăng ký</Btn></Hot>
        <Btn kind="ghost" className="w-full justify-center">Lưu nháp</Btn>
      </div>
    </div>
  ),

  "cd-hc-open": () => (
    <Dialog title="Mở đăng ký kế hoạch?" footer={<><Btn kind="ghost">Huỷ</Btn><Hot><Btn>Mở đăng ký</Btn></Hot></>}>
      <p className="text-main">Gửi email tới <strong>121 thư ký / admin phòng ban</strong>, kèm hạn <strong>30/11/2026</strong>, file mẫu áo và bảng size.</p>
      <p className="text-[10px] text-muted">Sau khi mở không đổi được món và kiểu size. Vẫn thêm được size, đổi hạn và thay file.</p>
    </Dialog>
  ),

  "cd-sec-mail": () => (
    <div className="space-y-1.5 rounded-lg border border-border bg-surface p-2.5">
      <p className="flex items-center gap-1.5 font-semibold text-main"><Mail size={11} /> [Đăng ký áo] Mời đăng ký size: Áo kỷ niệm 20 năm — hạn 30/11/2026</p>
      <p className="text-muted">Hành chính mở kế hoạch <strong className="text-main">Áo kỷ niệm 20 năm</strong> (CD-2611-001).</p>
      <p className="text-muted">Bạn chọn form và size cho nhân sự của <strong className="text-main">Công trường Mẫu A</strong>, rồi bấm Gửi P.HC trước <strong className="text-main">30/11/2026</strong>.</p>
      <div className="pb-1"><Hot><Btn kind="navy">Mở trang đăng ký</Btn></Hot></div>
    </div>
  ),

  "cd-sec-list": () => (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <div className="grid grid-cols-[1fr_auto_auto] gap-3 border-b border-border bg-app/60 px-2.5 py-1 text-muted">
        <span>Tên kế hoạch</span><span>Hạn</span><span />
      </div>
      <div className="grid grid-cols-[1fr_auto_auto] items-center gap-3 px-2.5 py-2 pb-3">
        <span className="min-w-0">
          <span className="block font-medium text-main">Áo kỷ niệm 20 năm</span>
          <span className="flex items-center gap-1.5 text-[10px] text-muted">Công trường Mẫu A
            <span className="rounded-full bg-slate-100 px-1.5 py-px font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">Đang chọn size</span>
          </span>
        </span>
        <span className="text-[10px] text-main">30/11/2026<span className="block text-muted">còn 11 ngày</span></span>
        <Hot><Btn kind="navy">Đăng ký size</Btn></Hot>
      </div>
    </div>
  ),

  "cd-sec-files": () => (
    <div className="mx-auto max-w-[260px] space-y-1.5 rounded-lg border border-border bg-surface p-2.5 pb-3">
      <p className="font-semibold text-main">Mẫu áo và bảng size</p>
      {[["Mẫu áo", "mau-ao-20-nam.pdf", true], ["Bảng size (nam + nữ)", "bang-size.pdf", false]].map(([label, file, hot]) => (
        <div key={String(label)} className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5">
          <FileText size={12} className="shrink-0 text-muted" />
          <span className="min-w-0 flex-1"><span className="block font-medium text-main">{label}</span><span className="text-[10px] text-muted">{file}</span></span>
          {hot ? <Hot className="rounded-md"><Btn kind="ghost"><Eye size={10} /> Xem</Btn></Hot> : <Btn kind="ghost"><Eye size={10} /> Xem</Btn>}
        </div>
      ))}
    </div>
  ),
};

function RegTable({ focus }: { focus: "size" | "add" }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-2.5">
      <p className="mb-1.5 font-semibold text-main">Bảng đăng ký <span className="font-normal text-muted">· Nguyễn Văn An</span></p>
      <table className="w-full">
        <thead className="text-muted">
          <tr>
            <th className="w-6 py-0.5" />
            <th className="py-0.5 text-left font-medium">Loại áo</th>
            <th className="py-0.5 text-center font-medium">Còn được nhận</th>
            <th className="py-0.5 text-left font-medium">Size</th>
          </tr>
        </thead>
        <tbody className="text-main">
          <tr><td className="py-0.5"><Box checked /></td><td>Sơ mi nam</td><td className="text-center">3</td><td className="py-0.5"><SizeSelect value="L" /></td></tr>
          <tr>
            <td className="py-0.5"><Box checked /></td><td>Thun nam</td><td className="text-center">2</td>
            <td className="py-1">{focus === "size" ? <Hot className="rounded-md"><SizeSelect missing /></Hot> : <SizeSelect value="L" />}</td>
          </tr>
          <tr><td className="py-0.5"><Box checked /></td><td>Sổ tay</td><td className="text-center">1</td><td className="text-muted">—</td></tr>
        </tbody>
      </table>
      <div className="mt-2.5 flex justify-end pb-1">
        {focus === "add" ? <Hot><Btn><Plus size={11} /> Thêm 3 dòng vào danh sách</Btn></Hot> : <Btn className="opacity-50"><Plus size={11} /> Thêm vào danh sách</Btn>}
      </div>
    </div>
  );
}
