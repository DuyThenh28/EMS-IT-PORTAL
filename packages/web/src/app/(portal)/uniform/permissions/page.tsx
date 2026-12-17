"use client";

import { useUniformCompany, type UniformCompany } from "@/hooks/useUniformCompany";
import { CompanyBadge, CompanySwitcher } from "@/components/uniform/CompanySwitcher";
import { useState, useEffect, useMemo } from "react";
import {
  UserPlus,
  ShieldAlert,
  Trash2,
  Plus,
  X,
  Search,
  AlertTriangle,
  Layers,
  Check,
  Info,
  Clock,
  User,
  Building2,
  CheckCircle2,
  UserCheck,
  Shield,
  Briefcase,
  HelpCircle,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { SettingsTabs } from "@/components/uniform/SettingsTabs";
import { UniformAccessGuard } from "@/components/uniform/UniformAccessGuard";
import { SecretarySuggestions } from "@/components/uniform/SecretarySuggestions";
import { PermissionGuide } from "@/components/uniform/PermissionGuide";
import { AddByUnit } from "@/components/uniform/AddByUnit";
import { CONFIRMED_IN_DIALOG, confirmTicket } from "@/components/ui/confirm";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import {
  useUniformPermissions,
  useUniformOrgs,
  uniformMutate,
  type UniformRoleAssignmentItem,
  type UniformWorkdayBrief,
  type UniformOrgOption,
  nodeScopeLabel,
  isAutoAssigned,
  orgsInNode,
} from "@/hooks/useUniform";
import { cn, formatDate, getInitials } from "@/lib/utils";

/** Bỏ dấu + chữ thường — gõ "bai dat" vẫn ra "BÃI ĐẤT ĐỎ". */
function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
}

const PERM_PAGE = 15;

/** Thanh phân trang: "Hiển thị 1–15 / 112 người" · ‹ 1 … 4 5 6 … 8 › */
function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
  const pageCount = Math.max(1, Math.ceil(total / PERM_PAGE));
  if (total === 0) return null;
  const nums = [...new Set([1, page - 1, page, page + 1, pageCount])].filter((n) => n >= 1 && n <= pageCount).sort((a, b) => a - b);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-2.5 text-xs text-muted max-md:gap-2 max-md:px-4">
      <span>
        Hiển thị {(page - 1) * PERM_PAGE + 1}–{Math.min(page * PERM_PAGE, total)} / {total} người
      </span>
      {pageCount > 1 && (
        <span className="flex items-center gap-1">
          <button type="button" onClick={() => onPage(page - 1)} disabled={page === 1} aria-label="Trang trước" className="rounded-lg border border-border p-1.5 hover:bg-app disabled:opacity-40">
            <ChevronLeft size={14} />
          </button>
          {nums.map((n, i) => (
            <span key={n} className="flex items-center gap-1">
              {i > 0 && n - nums[i - 1] > 1 && <span className="px-1">…</span>}
              <button
                type="button"
                onClick={() => onPage(n)}
                aria-current={n === page ? "page" : undefined}
                className={cn("min-w-[28px] rounded-lg border px-2 py-1 tabular-nums", n === page ? "border-turquoise bg-turquoise/10 font-semibold text-main" : "border-border hover:bg-app")}
              >
                {n}
              </button>
            </span>
          ))}
          <button type="button" onClick={() => onPage(page + 1)} disabled={page === pageCount} aria-label="Trang sau" className="rounded-lg border border-border p-1.5 hover:bg-app disabled:opacity-40">
            <ChevronRight size={14} />
          </button>
        </span>
      )}
    </div>
  );
}

/** Bỏ dấu + chữ thường để so tìm. */
function foldText(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
}

/** AUTO_OFF = dấu "HC đã gỡ, đừng tự gán lại" — không phải phạm vi, không hiện. */
function visibleScopes<T extends { scopeType: string }>(scopes: T[] | undefined | null): T[] {
  return (scopes ?? []).filter((s) => s.scopeType !== "AUTO_OFF");
}

/** Số đơn vị Workday của từng dự án — để hiện "[Dự án] X · 7 đơn vị". */
function projectUnitCounts(orgs: UniformOrgOption[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of orgs) if (o.projectKey) m.set(o.projectKey, (m.get(o.projectKey) ?? 0) + 1);
  return m;
}

/** Nhãn một phạm vi: Toàn công ty · [Dự án] … · [PB]/[CT] tên đơn vị · giá trị thô. */
function scopeLabel(
  s: { scopeType: string; scopeValue: string },
  orgMap: Map<string, UniformOrgOption>,
  orgs: UniformOrgOption[],
  short = false,
): string {
  if (s.scopeType === "ALL") return "Toàn công ty";
  if (s.scopeType === "PROJECT") return `[${nodeScopeLabel(orgs, s.scopeValue).replace(/^(Cụm|Cả dự án) /, "$1] ")}`;
  const org = orgMap.get(s.scopeValue);
  if (!org) return s.scopeValue;
  return `${org.dept ? (short ? "[PB]" : "[Phòng ban]") : short ? "[CT]" : "[Công trường]"} ${org.name}`;
}

const ROLE_CONFIG: Record<
  string,
  { label: string; desc: string; badgeClass: string; icon: typeof UserCheck }
> = {
  ADMIN: {
    label: "Quản trị viên",
    desc: "Toàn quyền quản trị, phân quyền & cấu hình phân hệ",
    badgeClass: "bg-purple-50 text-purple-700 ring-1 ring-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:ring-purple-800",
    icon: Shield,
  },
  HC: {
    label: "Hành chính",
    desc: "Quản lý kho hàng, nhập/xuất, duyệt & cấp phát",
    badgeClass: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800",
    icon: Building2,
  },
  // Thy 27/10/2026: Trưởng phòng HC xem mọi thứ HC xem nhưng không sửa. HC 02/11/2026: không nhận mail CC nữa.
  HC_HEAD: {
    label: "Trưởng phòng HC",
    desc: "Chỉ xem yêu cầu, kho, báo cáo như Hành chính — không có nút thao tác, không nhận email",
    badgeClass: "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:ring-indigo-800",
    icon: Briefcase,
  },
  MANAGER: {
    label: "Quản lý",
    desc: "Xem và xuất báo cáo thống kê số liệu đồng phục",
    badgeClass: "bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800",
    icon: Briefcase,
  },
  SECRETARY: {
    label: "Thư ký",
    desc: "Tạo và theo dõi yêu cầu cấp phát theo đơn vị được gán",
    badgeClass: "bg-cyan-50 text-cyan-700 ring-1 ring-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:ring-cyan-800",
    icon: UserCheck,
  },
  // HC 12/10/2026: team tuyển dụng tạo yêu cầu đợt thử việc cho người mới khối văn phòng.
  RECRUITER: {
    label: "Tuyển dụng",
    // 30/10/2026: admin phòng ban tạo từ đợt thử việc — Tuyển dụng nhận báo người mới, chỉ tạo thay khi phòng chưa có admin.
    desc: "Nhận email người mới khối văn phòng; tạo đợt thử việc thay cho phòng ban chưa có admin — phạm vi tự động, không cần gán đơn vị",
    badgeClass: "bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-800",
    icon: UserCheck,
  },
};

export default function UniformPermissionsPage() {
  return (
    <UniformAccessGuard need="MANAGE" title="Phân quyền đồng phục">
      <UniformPermissionsContent />
    </UniformAccessGuard>
  );
}

function UniformPermissionsContent() {
  const { toast } = useToast();
  const { permissions, isLoading, error, mutate } = useUniformPermissions();
  const { company } = useUniformCompany();
  useEffect(() => setPage(1), [company]);
  const { orgs, isLoading: loadingOrgs } = useUniformOrgs();

  // Search & Filter state
  const [filterText, setFilterText] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  // Thy 08/10/2026: tách "gán tay" (việc HC thật sự làm) khỏi hơn 100 thư ký tự gán theo Workday.
  const [sourceFilter, setSourceFilter] = useState<"MANUAL" | "AUTO">("MANUAL");

  // Add User Modal State
  const [addUserOpen, setAddUserOpen] = useState(false);

  // Scope Manager Modal State
  const [selectedSecretary, setSelectedSecretary] = useState<UniformRoleAssignmentItem | null>(null);
  // Bấm vào ô phạm vi ⇒ xem các đơn vị trong phạm vi đó (09/10/2026)
  const [unitsOf, setUnitsOf] = useState<{ who: string; scope: { scopeType: string; scopeValue: string } } | null>(null);

  // Confirm Delete Role State
  const [deletingUser, setDeletingUser] = useState<UniformRoleAssignmentItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Map org ID -> Org Option
  const orgMap = useMemo(() => {
    const map = new Map<string, UniformOrgOption>();
    for (const org of orgs) {
      map.set(org.id, org);
    }
    return map;
  }, [orgs]);

  // Keep selectedSecretary synchronized when permissions list mutates
  useEffect(() => {
    if (selectedSecretary) {
      const refreshed = permissions.find((p) => p.userId === selectedSecretary.userId);
      if (refreshed) {
        setSelectedSecretary(refreshed);
      }
    }
  }, [permissions, selectedSecretary]);

  // Thy 05/10/2026: tự gán Project Administrator ⇒ hơn 100 người — chia trang.
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [filterText, roleFilter, sourceFilter]);

  // Lọc theo vai trò + từ khoá (chưa tách nguồn) — để đếm cả số khớp ở nhóm bên kia.
  const matched = useMemo(() => {
    return permissions.filter((item) => {
      if (roleFilter !== "ALL" && item.role !== roleFilter) return false;
      if (!filterText.trim()) return true;
      // Tìm cả theo PHẠM VI (dự án / cụm / tên đơn vị) — gõ "global city", "ct5"… không dấu (05/10/2026).
      const q = foldText(filterText.trim());
      const scopes = visibleScopes(item.user?.uniformScopes)
        .map((sc) => `${sc.scopeValue} ${orgMap.get(sc.scopeValue)?.name ?? ""}`)
        .join(" ");
      const wd = item.workday ? `${item.workday.employeeId} ${item.workday.jobTitle ?? ""} ${item.workday.department ?? ""}` : "";
      return foldText(`${item.user?.name ?? ""} ${item.user?.email ?? ""} ${wd} ${scopes}`).includes(q);
    });
  }, [permissions, roleFilter, filterText, orgMap]);
  const isAutoItem = (item: UniformRoleAssignmentItem) => isAutoAssigned(item.id);
  const filteredList = useMemo(
    () => matched.filter((item) => isAutoItem(item) === (sourceFilter === "AUTO")),
    [matched, sourceFilter],
  );
  const otherSourceCount = matched.length - filteredList.length;
  const autoTotal = useMemo(() => permissions.filter(isAutoItem).length, [permissions]);

  // Metrics
  const stats = useMemo(() => {
    let secretaries = 0;
    let secretariesWithoutScope = 0;
    let hcCount = 0;
    let recruiterCount = 0;

    for (const p of permissions) {
      if (p.role === "SECRETARY") {
        secretaries++;
        if (visibleScopes(p.user?.uniformScopes).length === 0) {
          secretariesWithoutScope++;
        }
      } else if (p.role === "HC") {
        hcCount++;
      } else if (p.role === "RECRUITER") {
        recruiterCount++;
      }
    }

    return {
      total: permissions.length,
      secretaries,
      secretariesWithoutScope,
      hcCount,
      recruiterCount,
    };
  }, [permissions]);

  // Mỗi dòng tính một lần ⇒ dùng chung cho hàng bảng (máy tính) và thẻ (điện thoại, Thy 05/11/2026).
  const pageRows = filteredList.slice((page - 1) * PERM_PAGE, page * PERM_PAGE).map((item) => {
    const isSecretary = item.role === "SECRETARY";
    // Quản lý cũng có phạm vi: giới hạn báo cáo; chưa gán = xem toàn công ty.
    const canScope = isSecretary || item.role === "MANAGER";
    const scopes = visibleScopes(item.user?.uniformScopes);
    const hasNoScope = isSecretary && scopes.length === 0;
    const roleInfo = ROLE_CONFIG[item.role] || {
      label: item.role,
      desc: "",
      badgeClass: "bg-app text-muted ring-1 ring-border",
      icon: User,
    };

    const avatar = (
      <div className="w-9 h-9 rounded-lg bg-[#16315E] dark:bg-turquoise/20 text-white dark:text-turquoise font-bold flex items-center justify-center text-xs flex-shrink-0">
        {getInitials(item.user?.name || item.user?.email || "U")}
      </div>
    );
    const nameLine = (
      <div className="flex items-center gap-1.5 font-semibold text-main leading-tight min-w-0">
        <span className="truncate">{item.user?.name || "Chưa có tên"}</span>
        {/* "Tất cả" ⇒ nhãn công ty của thư ký / tuyển dụng (HC, Admin, Quản lý làm chung — không gắn). */}
        {!company && item.companies?.length === 1 && <CompanyBadge company={item.companies[0]} />}
      </div>
    );
    const roleBadge = (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-1 rounded-badge text-xs font-semibold",
          roleInfo.badgeClass
        )}
      >
        {roleInfo.label}
      </span>
    );
    const scopeContent = canScope ? (
      <div className="space-y-2">
        {hasNoScope ? (
          <div className="inline-flex items-start gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
            <AlertTriangle size={14} className="text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
            <span>⚠️ Thư ký này chưa được gán phạm vi, sẽ không thấy nhân viên nào.</span>
          </div>
        ) : scopes.length === 0 ? (
          <span className="text-xs text-muted italic">
            Xem báo cáo toàn công ty — thêm phạm vi để giới hạn theo đơn vị
          </span>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {scopes.map((s) => {
              const displayName = scopeLabel(s, orgMap, orgs, true);

              return (
                <button
                  type="button"
                  key={s.id}
                  onClick={() => setUnitsOf({ who: item.user?.name || item.user?.email || "", scope: s })}
                  title="Bấm để xem các đơn vị trong phạm vi"
                  className="inline-flex items-start gap-1.5 px-2.5 py-1 rounded text-left text-sm font-medium bg-cyan-50 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800 hover:border-cyan-400 hover:bg-cyan-100 dark:hover:bg-cyan-900/60 transition-colors max-md:text-xs"
                >
                  <Building2 size={13} className="mt-0.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                  {/* Hiện đủ tên cụm / dự án — trước cắt ở 200px nên không đọc được (08/10/2026). */}
                  <span className="break-words">{displayName}</span>
                </button>
              );
            })}
          </div>
        )}

      </div>
    ) : (
      <span className="text-xs text-muted italic">
        {item.role === "RECRUITER"
          ? "Người mới khối văn phòng (tự động) — chỉ đợt thử việc"
          : "Toàn quyền theo vai trò (Không giới hạn đơn vị)"}
      </span>
    );
    const grantedBy = isAutoItem(item) ? (
      <strong className="font-semibold text-main">Tự gán theo Workday</strong>
    ) : (
      <strong className="font-semibold text-main">
        {item.grantedBy?.name || item.grantedBy?.email || "Hệ thống"}
      </strong>
    );
    const actions = (
      <div className="inline-flex items-center gap-1">
        {canScope && (
          <button
            type="button"
            title="Cấu hình phạm vi"
            aria-label="Cấu hình phạm vi"
            onClick={() => setSelectedSecretary(item)}
            className="p-1.5 rounded-lg text-muted hover:text-cyan-700 hover:bg-cyan-50 dark:hover:bg-cyan-950/40 transition-colors"
          >
            <Layers size={15} />
          </button>
        )}
        <button
          type="button"
          title="Gỡ quyền"
          aria-label="Gỡ quyền"
          onClick={() => setDeletingUser(item)}
          className="p-1.5 rounded-lg text-muted hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
        >
          <Trash2 size={15} />
        </button>
      </div>
    );

    const tr = (
      <tr
        key={item.id}
        className={cn(
          // Nền khi rê chuột: quy tắc chung trong globals.css (mọi bảng xanh dương nhạt).
          "transition-colors",
          hasNoScope && "bg-amber-50/40 dark:bg-amber-950/10"
        )}
      >
        {/* 1. Tên & Email */}
        <td className="py-3.5 px-4 align-top">
          <div className="flex items-center gap-3">
            {avatar}
            <div className="min-w-0">
              {nameLine}
              <div className="text-xs text-muted truncate mt-0.5">
                {item.user?.email}
              </div>
              <WorkdayLine wd={item.workday} />
            </div>
          </div>
        </td>

        {/* 2. Vai trò */}
        <td className="py-3.5 px-4 align-top">{roleBadge}</td>

        {/* 3. Phạm vi (Scope) */}
        <td className="py-3.5 px-4 align-top">{scopeContent}</td>

        {/* 4. Thông tin gán quyền */}
        <td className="py-3.5 px-4 align-top text-xs text-muted">
          <div className="space-y-0.5">
            <div>{grantedBy}</div>
            <div className="flex items-center gap-1 whitespace-nowrap text-muted">
              <Clock size={12} className="shrink-0" />
              <span>{formatDate(item.createdAt)}</span>
            </div>
          </div>
        </td>

        {/* 5. Hành động */}
        <td className="py-3.5 px-4 align-top text-right">{actions}</td>
      </tr>
    );

    // Điện thoại: thẻ — tên + vai trò, email + Workday, phạm vi, dòng cuối người gán · ngày + nút.
    const card = (
      <li key={item.id} className={cn("px-4 py-3", hasNoScope && "bg-amber-50/40 dark:bg-amber-950/10")}>
        <div className="flex items-start gap-3">
          {avatar}
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              {nameLine}
              <span className="shrink-0">{roleBadge}</span>
            </div>
            <div className="text-xs text-muted truncate mt-0.5">{item.user?.email}</div>
            <WorkdayLine wd={item.workday} />
          </div>
        </div>
        <div className="mt-2">{scopeContent}</div>
        <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted">
          <span className="min-w-0 truncate">
            {grantedBy} · {formatDate(item.createdAt)}
          </span>
          <span className="-mr-1.5 shrink-0">{actions}</span>
        </div>
      </li>
    );
    return { tr, card };
  });

  // Action: Remove role
  async function handleConfirmDelete() {
    if (!deletingUser) return;
    setIsDeleting(true);
    try {
      await uniformMutate("/api/uniform-permissions/roles", {
        userId: deletingUser.userId,
        role: null,
      }, "POST", CONFIRMED_IN_DIALOG); // nút thùng rác đã mở ConfirmDialog
      toast(`Đã gỡ quyền của ${deletingUser.user?.name || "người dùng"}`, "success");
      setDeletingUser(null);
      await mutate();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không thể gỡ quyền người dùng", "error");
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <>
      <TopBar
        title="Thiết lập đồng phục"
      >
        <CompanySwitcher counts={false} />
        <Button size="sm" onClick={() => setAddUserOpen(true)}>
          <UserPlus size={15} className="mr-1 inline" /> Thêm người dùng
        </Button>
      </TopBar>
      <SettingsTabs />

      {/* Điện thoại (Thy 05/11/2026): lề p-3; thanh lọc — nguồn chia đôi, ô tìm cả hàng, vai trò tự xuống dòng; bảng thành thẻ. */}
      <div className="p-6 space-y-6 max-md:space-y-4 max-md:p-3">
        {/* Part A: Data Table — việc chính lên đầu (Thy 02/11/2026: bỏ 4 thẻ đếm, số người nằm ở nút lọc vai trò;
            tra cứu quyền / thư ký theo Workday xuống dưới bảng). */}
        <div className="rounded-xl border border-border bg-surface overflow-hidden shadow-sm">
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
            {/* Nguồn quyền: gán tay (mặc định) / tự gán theo Workday */}
            <div className="flex rounded-lg border border-border bg-app p-0.5 text-sm max-md:grid max-md:w-full max-md:grid-cols-[auto_minmax(0,1fr)]" role="tablist" aria-label="Nguồn quyền">
              {([
                { id: "MANUAL", label: "Gán tay", count: permissions.length - autoTotal },
                { id: "AUTO", label: "Tự động theo Workday", count: autoTotal },
              ] as const).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={sourceFilter === t.id}
                  onClick={() => setSourceFilter(t.id)}
                  className={cn(
                    "whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition-colors max-md:px-2.5 max-[379px]:text-[13px]",
                    sourceFilter === t.id ? "bg-surface text-main shadow-sm" : "text-muted hover:text-main",
                  )}
                >
                  {t.label} <span className="tabular-nums text-muted">{t.count}</span>
                </button>
              ))}
            </div>
            <div className="relative min-w-[220px] flex-1 max-w-sm max-md:min-w-0 max-md:max-w-none max-md:basis-full">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Tìm tên, email, dự án, đơn vị…"
                className="w-full rounded-lg border border-border bg-app py-1.5 pl-9 pr-8 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40"
              />
              {filterText && (
                <button type="button" onClick={() => setFilterText("")} aria-label="Xoá từ khoá" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted hover:text-main">
                  <X size={14} />
                </button>
              )}
            </div>
            <div className="ml-auto flex items-center gap-1 overflow-x-auto max-md:ml-0 max-md:w-full max-md:flex-wrap max-md:overflow-visible" role="group" aria-label="Lọc vai trò">
              {[
                { id: "ALL", label: "Tất cả", n: permissions.length },
                { id: "SECRETARY", label: "Thư ký", n: stats.secretaries },
                { id: "RECRUITER", label: "Tuyển dụng", n: stats.recruiterCount },
                { id: "HC", label: "Hành chính", n: stats.hcCount },
                { id: "HC_HEAD", label: "Trưởng phòng HC", n: permissions.filter((p) => p.role === "HC_HEAD").length },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRoleFilter(tab.id)}
                  className={cn(
                    "whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                    roleFilter === tab.id
                      ? "bg-[#16315E] font-semibold text-white dark:bg-turquoise dark:text-[#16315E]"
                      : "text-muted hover:bg-muted/10 hover:text-main",
                  )}
                >
                  {tab.label} <span className={cn("tabular-nums", roleFilter === tab.id ? "opacity-80" : "text-muted/80")}>{tab.n}</span>
                </button>
              ))}
            </div>
            {stats.secretariesWithoutScope > 0 && (
              <p className="flex w-full items-center gap-1.5 text-xs text-amber-700">
                <AlertTriangle size={13} className="shrink-0" />
                {stats.secretariesWithoutScope} thư ký chưa có phạm vi — họ chưa thấy nhân viên nào. Bấm biểu tượng phạm vi ở dòng của họ để thêm.
              </p>
            )}
          </div>
          {isLoading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3">
              <Spinner />
              <span className="text-sm text-muted">Đang tải danh sách phân quyền...</span>
            </div>
          ) : error ? (
            <div className="p-8 text-center">
              <ShieldAlert size={36} className="mx-auto text-red-500 mb-2" />
              <p className="text-sm text-red-600 font-medium">Không thể tải danh sách phân quyền</p>
              <p className="text-xs text-muted mt-1">{error.message}</p>
              <Button size="sm" variant="ghost" className="mt-4" onClick={() => mutate()}>
                Thử lại
              </Button>
            </div>
          ) : filteredList.length === 0 ? (
            <div className="p-12 flex flex-col items-center justify-center">
              <EmptyState
                title={filterText || roleFilter !== "ALL" ? "Không tìm thấy kết quả" : "Chưa có người dùng được phân quyền"}
                description={
                  filterText || roleFilter !== "ALL"
                    ? "Thử thay đổi từ khoá tìm kiếm hoặc tiêu chí lọc vai trò."
                    : "Bấm 'Thêm người dùng' để phân quyền quản lý hoặc thư ký đồng phục."
                }
              />
              {otherSourceCount > 0 && (
                <button
                  type="button"
                  onClick={() => setSourceFilter(sourceFilter === "AUTO" ? "MANUAL" : "AUTO")}
                  className="mt-1 text-xs font-medium text-turquoise-dark hover:underline dark:text-turquoise"
                >
                  Có {otherSourceCount} người khớp ở nhóm “{sourceFilter === "AUTO" ? "Gán tay" : "Tự động theo Workday"}” — xem
                </button>
              )}
              <div className="mt-2">
                {filterText || roleFilter !== "ALL" ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setFilterText("");
                      setRoleFilter("ALL");
                    }}
                  >
                    Xoá bộ lọc
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => setAddUserOpen(true)}>
                    <UserPlus size={14} className="mr-1 inline" /> Thêm người dùng
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div>
              <ul className="divide-y divide-border md:hidden">{pageRows.map((r) => r.card)}</ul>
              <div className="overflow-x-auto max-md:hidden">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-border bg-app/50 text-xs font-semibold text-muted uppercase tracking-wider">
                    <th className="py-3.5 px-4 w-[34%]">Người dùng</th>
                    <th className="py-3.5 px-4 w-36">Vai trò</th>
                    <th className="py-3.5 px-4 min-w-[20rem]">Phạm vi phụ trách</th>
                    <th className="py-3.5 px-4 w-52 whitespace-nowrap">Người gán</th>
                    <th className="py-3.5 px-4 text-right w-28"><span className="sr-only">Thao tác</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">{pageRows.map((r) => r.tr)}</tbody>
              </table>
              </div>
              <Pager page={page} total={filteredList.length} onPage={setPage} />
            </div>
          )}
        </div>
        {/* Quyền đến từ đâu + tra cứu một người (08/10/2026) */}
        <PermissionGuide scopeText={(s) => scopeLabel(s, orgMap, orgs, true)} />

        {/* Thư ký theo Workday: đề xuất · dự án chưa có thư ký · thư ký đã nghỉ (03/10/2026) */}
        <SecretarySuggestions orgMap={orgMap} orgs={orgs} onChanged={mutate} />

        {/* Mail nhóm (30/10/2026) đã gỡ khỏi trang 16/11/2026: Tuyển dụng báo mail chung không nhận việc cấp đồng phục,
            mọi việc giao thư ký phòng ban — HC gán thư ký từng người ở bảng trên. Code nhóm (MailGroups, sync Graph) vẫn giữ. */}

      </div>

      {/* Part B: Add User Modal */}
      <AddUserModal
        open={addUserOpen}
        orgs={orgs}
        loadingOrgs={loadingOrgs}
        permissions={permissions}
        company={company}
        onClose={() => setAddUserOpen(false)}
        onSaved={async (createdSecretaryUserId) => {
          await mutate();
          if (createdSecretaryUserId) {
            // Find newly created secretary and open scope manager directly
            const target = permissions.find((p) => p.userId === createdSecretaryUserId);
            if (target) setSelectedSecretary(target);
          }
        }}
      />

      {/* Part C: Scope Manager Modal for Secretary */}
      {selectedSecretary && (
        <ScopeManagerModal
          secretary={selectedSecretary}
          orgs={orgs}
          orgMap={orgMap}
          loadingOrgs={loadingOrgs}
          onClose={() => setSelectedSecretary(null)}
          onChanged={async () => {
            await mutate();
          }}
        />
      )}

      {unitsOf && (
        <ScopeUnitsModal
          who={unitsOf.who}
          scope={unitsOf.scope}
          orgs={orgs}
          orgMap={orgMap}
          onClose={() => setUnitsOf(null)}
        />
      )}

      {/* Confirm Delete Role Dialog */}
      <ConfirmDialog
        open={!!deletingUser}
        title="Gỡ quyền người dùng"
        confirmLabel="Gỡ quyền"
        cancelLabel="Giữ lại"
        tone="danger"
        busy={isDeleting}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingUser(null)}
      >
        <p>
          Bạn có chắc chắn muốn gỡ toàn bộ vai trò và phạm vi trong module Đồng phục của người dùng{" "}
          <strong>{deletingUser?.user?.name || deletingUser?.user?.email}</strong>?
        </p>
        <p className="mt-2 text-xs text-muted">
          Người dùng này sẽ không còn quyền truy cập các tính năng quản lý hoặc lập yêu cầu của phân hệ đồng phục.
        </p>
        {deletingUser && isAutoAssigned(deletingUser.id) && (
          <p className="mt-2 text-xs text-muted">
            Đây là thư ký tự gán theo Workday — sau khi gỡ, hệ thống sẽ <strong>không tự gán lại</strong> người này. Muốn cấp lại thì gán tay.
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// PART B: ADD USER MODAL
// ─────────────────────────────────────────────────────────────────────────────

interface SearchUserResult {
  id: string;
  name: string;
  email: string;
  role: string;
  department?: { id: string; displayName: string } | null;
  uniformRoles?: Array<{ id: string; role: string }>;
  /** Chưa đăng nhập EMS lần nào — tìm từ Workday; gán vai trò sẽ tạo tài khoản theo email. */
  notLoggedIn?: boolean;
  workday?: UniformWorkdayBrief | null;
}

/**
 * Hồ sơ Workday một dòng: MSNV · chức danh · đơn vị (Thy 17/10/2026). Ghi rõ "Workday" — HC từng đọc
 * đơn vị làm việc thành phạm vi thư ký.
 */
function WorkdayLine({ wd }: { wd?: UniformWorkdayBrief | null }) {
  if (!wd) return <div className="mt-0.5 text-[11px] text-muted/70">Không có trên Workday</div>;
  return (
    <div className="mt-0.5 flex max-w-md items-center gap-1 text-[11px] text-muted/80" title={`Workday: ${[wd.employeeId, wd.jobTitle, wd.department].filter(Boolean).join(" · ")}`}>
      <Building2 size={11} className="shrink-0" />
      <span className="truncate">
        <span className="font-medium">Workday</span> · {[wd.employeeId, wd.jobTitle, wd.department].filter(Boolean).join(" · ")}
      </span>
      {wd.quit && (
        <span className="shrink-0 rounded px-1 font-semibold text-red-700 bg-red-50 dark:bg-red-950/40 dark:text-red-300">Đã nghỉ</span>
      )}
    </div>
  );
}

function AddUserModal({
  open,
  orgs,
  loadingOrgs,
  permissions,
  company,
  onClose,
  onSaved,
}: {
  open: boolean;
  orgs: UniformOrgOption[];
  loadingOrgs: boolean;
  permissions: UniformRoleAssignmentItem[];
  company: UniformCompany | null;
  onClose: () => void;
  onSaved: (secretaryUserId?: string) => Promise<void>;
}) {
  const { toast } = useToast();
  // HC 31/10/2026: hai cách chọn người — "Tìm người (tên, email)" đứng trước, mặc định (Thy 31/10/2026);
  // "Chọn theo phòng ban / dự án" (khối → phòng ban / dự án → người) khi HC không nhớ tên admin phòng ban.
  const [tab, setTab] = useState<"unit" | "name">("name");
  const [searchTerm, setSearchTerm] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchUserResult[]>([]);
  const [selectedUser, setSelectedUser] = useState<SearchUserResult | null>(null);
  const [selectedRole, setSelectedRole] = useState<string>("SECRETARY");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Reset form on open/close
  useEffect(() => {
    if (open) {
      setTab("name");
      setSearchTerm("");
      setSearchResults([]);
      setSelectedUser(null);
      setSelectedRole("SECRETARY");
    }
  }, [open]);

  // Debounced search
  useEffect(() => {
    const trimmed = searchTerm.trim();
    if (!trimmed || trimmed.length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/uniform-permissions/search-users?q=${encodeURIComponent(trimmed)}`,
          { credentials: "include" }
        );
        if (res.ok) {
          const json = await res.json();
          setSearchResults(json.data ?? []);
        } else {
          setSearchResults([]);
        }
      } catch {
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [searchTerm]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedUser) {
      toast("Vui lòng chọn một người dùng", "error");
      return;
    }

    const ok = await confirmTicket({
      title: `Gán vai trò ${ROLE_CONFIG[selectedRole]?.label || selectedRole} cho ${selectedUser.name}?`,
      body: `${selectedUser.email}. Vai trò cũ (nếu có) trong module đồng phục sẽ được thay bằng vai trò này.`,
      confirmLabel: "Gán vai trò",
    });
    if (!ok) return;
    setIsSubmitting(true);
    try {
      // Người chưa đăng nhập (id "wd:<email>") ⇒ API tạo tài khoản, trả id thật để mở hộp phạm vi.
      const saved = await uniformMutate<{ user?: { id: string } }>("/api/uniform-permissions/roles", {
        userId: selectedUser.id,
        role: selectedRole,
      }, "POST", ok);

      toast(`Đã gán vai trò ${ROLE_CONFIG[selectedRole]?.label || selectedRole} cho ${selectedUser.name}`, "success");
      const targetUserId = selectedRole === "SECRETARY" ? saved?.user?.id ?? selectedUser.id : undefined;
      onClose();
      await onSaved(targetUserId);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không thể gán quyền người dùng", "error");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={isSubmitting ? () => {} : onClose}
      title="Thêm người dùng vào phân hệ Đồng phục"
      maxWidthClass="w-[min(calc(100vw-2rem),36rem)]"
      centered
    >
      {/* Điện thoại (Thy 05/11/2026): hai cách chọn chia đôi, nhãn ngắn một dòng. */}
      <div className="inline-flex rounded-lg border border-border bg-app p-0.5 text-sm max-md:grid max-md:w-full max-md:grid-cols-2" role="tablist" aria-label="Cách chọn người">
        {([
          ["name", "Tìm người (tên, email)", "Tìm theo tên"],
          ["unit", "Chọn theo phòng ban / dự án", "Theo đơn vị"],
        ] as const).map(([key, label, short]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn("whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition-colors", tab === key ? "bg-surface text-main shadow-sm" : "text-muted hover:text-main")}
          >
            <span className="md:hidden">{short}</span>
            <span className="max-md:hidden">{label}</span>
          </button>
        ))}
      </div>
      <p className="mb-4 mt-2 text-xs text-muted">
        {tab === "name"
          ? "Biết tên người cần gán: gõ tên hoặc email rồi chọn vai trò — dùng cho mọi vai trò (Hành chính, Tuyển dụng, Thư ký…)."
          : "Chưa biết tên: chọn phòng ban (khối văn phòng) hoặc dự án (công trường) để xem người trong đó — gán Thư ký kèm phạm vi luôn."}
      </p>
      {tab === "unit" ? (
        <AddByUnit
          orgs={orgs}
          loadingOrgs={loadingOrgs}
          permissions={permissions}
          company={company}
          onCancel={onClose}
          onSaved={async () => {
            onClose();
            await onSaved();
          }}
        />
      ) : (
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Step 1: User Lookup */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold uppercase tracking-wider text-muted">
            1. Chọn người dùng <span className="text-red-500">*</span>
          </label>

          {selectedUser ? (
            <div className="flex items-center justify-between p-3 rounded-xl border border-turquoise/40 bg-turquoise/5 max-md:flex-wrap max-md:gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[#16315E] text-white font-bold flex items-center justify-center text-xs">
                  {getInitials(selectedUser.name || selectedUser.email)}
                </div>
                <div>
                  <div className="font-semibold text-main text-sm flex items-center gap-2">
                    {selectedUser.name}
                    <CheckCircle2 size={15} className="text-teal-600 dark:text-turquoise" />
                  </div>
                  <div className="text-xs text-muted">{selectedUser.email}</div>
                  <WorkdayLine wd={selectedUser.workday} />
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedUser(null);
                  setSearchTerm("");
                }}
                className="text-xs font-medium text-muted hover:text-red-600 px-2 py-1 rounded hover:bg-muted/10"
              >
                Đổi người khác
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Gõ tên hoặc email để tìm kiếm..."
                  className="w-full pl-9 pr-8 py-2 text-sm rounded-lg border border-border bg-app text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40"
                  autoFocus
                />
                {isSearching && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2">
                    <Spinner />
                  </div>
                )}
              </div>

              {/* Helper text required by prompt */}
              <div className="flex items-center gap-1.5 text-xs text-muted italic">
                <Info size={13} className="shrink-0 text-cyan-600 dark:text-cyan-400" />
                <span>Tìm được cả người chưa đăng nhập Portal (theo Workday) — lần đầu họ đăng nhập Microsoft là có quyền ngay.</span>
              </div>

              {/* Suggestions Dropdown */}
              {searchResults.length > 0 && (
                <div className="max-h-48 overflow-y-auto rounded-lg border border-border bg-surface divide-y divide-border shadow-md">
                  {searchResults.map((u) => {
                    const currentUniformRole = u.uniformRoles?.[0]?.role;
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => {
                          setSelectedUser(u);
                          setSearchResults([]);
                        }}
                        className="w-full text-left p-2.5 flex items-center justify-between hover:bg-app transition-colors"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="font-semibold text-sm text-main truncate leading-tight">
                            {u.name}
                          </div>
                          <div className="text-xs text-muted truncate">{u.email}</div>
                          <WorkdayLine wd={u.workday} />
                          {u.notLoggedIn && (
                            <div className="text-[11px] text-amber-700">Chưa đăng nhập EMS — theo Workday</div>
                          )}
                        </div>
                        {currentUniformRole ? (
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-muted/10 text-muted whitespace-nowrap">
                            Đang là {ROLE_CONFIG[currentUniformRole]?.label || currentUniformRole}
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-turquoise whitespace-nowrap">
                            Chọn
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {searchTerm.trim().length >= 2 && !isSearching && searchResults.length === 0 && (
                <div className="p-3 text-center text-xs text-muted bg-app rounded-lg border border-border">
                  Không tìm thấy người dùng phù hợp với từ khoá &quot;{searchTerm}&quot;
                </div>
              )}
            </div>
          )}
        </div>

        {/* Step 2: Role Selection */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold uppercase tracking-wider text-muted">
            2. Chọn vai trò <span className="text-red-500">*</span>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[
              { id: "SECRETARY", ...ROLE_CONFIG.SECRETARY },
              { id: "RECRUITER", ...ROLE_CONFIG.RECRUITER },
              { id: "HC", ...ROLE_CONFIG.HC },
              { id: "HC_HEAD", ...ROLE_CONFIG.HC_HEAD },
              // Bỏ Quản lý / Quản trị viên (Thy 20/10/2026) — IT, ADMIN của EMS đã toàn quyền module, không cần gán.
            ].map((r) => {
              const isSelected = selectedRole === r.id;
              const Icon = r.icon;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRole(r.id)}
                  className={cn(
                    "flex flex-col text-left p-3 rounded-xl border transition-all",
                    isSelected
                      ? "border-turquoise bg-turquoise/10 shadow-sm"
                      : "border-border bg-surface hover:bg-app/60"
                  )}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="font-semibold text-sm text-main flex items-center gap-1.5">
                      <Icon size={15} className={isSelected ? "text-teal-600 dark:text-turquoise" : "text-muted"} />
                      {r.label}
                    </span>
                    {isSelected && <Check size={16} className="text-teal-600 dark:text-turquoise shrink-0" />}
                  </div>
                  <p className="text-xs text-muted mt-1 leading-snug">{r.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border max-md:[&>*]:flex-1 max-md:[&>*]:justify-center">
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={isSubmitting}>
            Huỷ
          </Button>
          <Button type="submit" size="sm" loading={isSubmitting} disabled={!selectedUser}>
            Lưu phân quyền
          </Button>
        </div>
      </form>
      )}
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// PART C: SCOPE MANAGER MODAL FOR SECRETARY
// ─────────────────────────────────────────────────────────────────────────────

function ScopeManagerModal({
  secretary,
  orgs,
  orgMap,
  loadingOrgs,
  onClose,
  onChanged,
}: {
  secretary: UniformRoleAssignmentItem;
  orgs: UniformOrgOption[];
  orgMap: Map<string, UniformOrgOption>;
  loadingOrgs: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [selectedOrgId, setSelectedOrgId] = useState("");
  const [orgSearchText, setOrgSearchText] = useState("");
  // Thy 03/10/2026: mặc định gán CẢ DỰ ÁN — một dự án trên Workday tách nhiều đơn vị
  // (Champarama: 7), gán từng đơn vị dễ sót và đơn vị mở sau không tự vào.
  const [mode, setMode] = useState<"PROJECT" | "ORG">("PROJECT");
  const projectCounts = useMemo(() => projectUnitCounts(orgs), [orgs]);
  const [isAdding, setIsAdding] = useState(false);
  const [removingScopeValue, setRemovingScopeValue] = useState<string | null>(null);

  const scopes = visibleScopes(secretary.user?.uniformScopes);
  const existingScopeValues = useMemo(() => new Set(scopes.map((s) => s.scopeValue)), [scopes]);

  const availableProjects = useMemo(() => {
    const q = fold(orgSearchText.trim());
    return [...projectCounts]
      .filter(([key]) => !existingScopeValues.has(key) && (!q || fold(key).includes(q)))
      .sort((a, b) => a[0].localeCompare(b[0], "vi"));
  }, [projectCounts, existingScopeValues, orgSearchText]);

  // Filter available orgs not yet assigned
  const availableOrgs = useMemo(() => {
    return orgs.filter((org) => {
      if (existingScopeValues.has(org.id)) return false;
      if (!orgSearchText.trim()) return true;
      const q = fold(orgSearchText);
      return fold(org.name).includes(q) || fold(org.id).includes(q);
    });
  }, [orgs, existingScopeValues, orgSearchText]);

  // Action: Add scope
  async function handleAddScope() {
    if (!selectedOrgId) {
      toast(mode === "PROJECT" ? "Vui lòng chọn dự án" : "Vui lòng chọn đơn vị/phòng ban", "error");
      return;
    }

    const label = mode === "PROJECT" ? nodeScopeLabel(orgs, selectedOrgId) : `Đơn vị ${orgMap.get(selectedOrgId)?.name ?? selectedOrgId}`;
    const ok = await confirmTicket({
      title: `Thêm phạm vi cho ${secretary.user?.name ?? "thư ký"}?`,
      body: <>Phạm vi: <strong>{label}</strong>.</>,
      confirmLabel: "Thêm phạm vi",
    });
    if (!ok) return;
    setIsAdding(true);
    try {
      await uniformMutate("/api/uniform-permissions/scopes", {
        userId: secretary.userId,
        scopeType: mode,
        scopeValue: selectedOrgId,
        action: "ADD",
      }, "POST", ok);

      toast(`Đã thêm phạm vi thành công`, "success");
      setSelectedOrgId("");
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không thể thêm phạm vi", "error");
    } finally {
      setIsAdding(false);
    }
  }

  // Action: Remove scope
  async function handleRemoveScope(scopeType: string, scopeValue: string) {
    const ok = await confirmTicket({
      title: `Gỡ phạm vi của ${secretary.user?.name ?? "thư ký"}?`,
      body: <>Phạm vi: <strong>{scopeLabel({ scopeType, scopeValue }, orgMap, orgs)}</strong>. Thư ký sẽ không còn thấy nhân viên trong phạm vi này.</>,
      confirmLabel: "Gỡ phạm vi",
      tone: "danger",
    });
    if (!ok) return;
    setRemovingScopeValue(scopeValue);
    try {
      await uniformMutate("/api/uniform-permissions/scopes", {
        userId: secretary.userId,
        scopeType,
        scopeValue,
        action: "REMOVE",
      }, "POST", ok);

      toast(`Đã gỡ phạm vi thành công`, "success");
      await onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không thể gỡ phạm vi", "error");
    } finally {
      setRemovingScopeValue(null);
    }
  }

  return (
    <Modal
      open={true}
      onClose={onClose}
      title="Quản lý phạm vi phụ trách (Thư ký)"
      maxWidthClass="w-[min(calc(100vw-2rem),42rem)]"
      centered
    >
      <div className="space-y-6">
        {/* Secretary Profile Header */}
        <div className="flex items-center gap-3 p-3 rounded-xl border border-border bg-app/50">
          <div className="w-10 h-10 rounded-lg bg-[#16315E] text-white font-bold flex items-center justify-center text-sm flex-shrink-0">
            {getInitials(secretary.user?.name || secretary.user?.email)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-main text-sm truncate">
              {secretary.user?.name}
            </div>
            <div className="text-xs text-muted truncate">{secretary.user?.email}</div>
          </div>
          <span className="px-2.5 py-1 rounded-badge text-xs font-semibold bg-cyan-50 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300 ring-1 ring-cyan-200">
            Thư ký
          </span>
        </div>

        {/* Current Scopes Section */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              Phạm vi hiện tại ({scopes.length})
            </span>
          </div>

          {scopes.length === 0 ? (
            <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 text-sm text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">⚠️ Thư ký này chưa được gán phạm vi, sẽ không thấy nhân viên nào.</p>
                <p className="text-xs text-amber-700 dark:text-amber-300/80 mt-1">
                  Hãy thêm ít nhất một công trường hoặc phòng ban bên dưới để thư ký có thể lập và theo dõi yêu cầu đồng phục.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2 max-h-44 overflow-y-auto p-3 rounded-xl border border-border bg-app/30">
              {scopes.map((s) => {
                const isBusyRemoving = removingScopeValue === s.scopeValue;
                const displayName = scopeLabel(s, orgMap, orgs);

                return (
                  <div
                    key={s.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-surface border border-border shadow-sm text-main"
                  >
                    <Building2 size={13} className="text-cyan-600 dark:text-cyan-400 shrink-0" />
                    <span className="max-w-[420px] truncate max-md:max-w-[calc(100vw-9rem)]" title={`${displayName} (Mã: ${s.scopeValue})`}>
                      {displayName}
                    </span>
                    <button
                      type="button"
                      disabled={isBusyRemoving}
                      onClick={() => handleRemoveScope(s.scopeType, s.scopeValue)}
                      aria-label={`Xoá phạm vi ${displayName}`}
                      className="ml-1 p-0.5 rounded text-muted hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                    >
                      {isBusyRemoving ? <Spinner /> : <X size={13} />}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Add Scope Section */}
        <div className="space-y-3 pt-2 border-t border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-muted">Thêm phạm vi</label>
            <div className="flex rounded-lg border border-border bg-app p-0.5 text-xs" role="tablist" aria-label="Loại phạm vi">
              {([
                ["PROJECT", "Cả dự án"],
                ["ORG", "Từng đơn vị"],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={mode === key}
                  onClick={() => { setMode(key); setSelectedOrgId(""); }}
                  className={cn(
                    "rounded-md px-2.5 py-1 font-medium transition-colors",
                    mode === key ? "bg-surface text-main shadow-sm" : "text-muted hover:text-main",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <input
              value={orgSearchText}
              onChange={(e) => setOrgSearchText(e.target.value)}
              placeholder={mode === "PROJECT" ? "Gõ tên dự án, vd champarama…" : "Gõ tên hoặc mã đơn vị…"}
              className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-app text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40"
            />
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="flex-1">
                <select
                  value={selectedOrgId}
                  onChange={(e) => setSelectedOrgId(e.target.value)}
                  disabled={loadingOrgs || isAdding}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-app text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40"
                >
                  {mode === "PROJECT" ? (
                    <>
                      <option value="">-- Chọn dự án ({availableProjects.length}) --</option>
                      {availableProjects.map(([key, n]) => (
                        <option key={key} value={key}>
                          {key} · {n} đơn vị
                        </option>
                      ))}
                    </>
                  ) : (
                    <>
                      <option value="">-- Chọn công trường hoặc phòng ban ({availableOrgs.length}) --</option>
                      {availableOrgs.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.dept ? "[Phòng ban]" : "[Công trường]"} {o.name} ({o.id})
                        </option>
                      ))}
                    </>
                  )}
                </select>
              </div>

              <Button
                type="button"
                size="sm"
                onClick={handleAddScope}
                loading={isAdding}
                disabled={!selectedOrgId}
                className="max-md:h-10 max-md:justify-center"
              >
                <Plus size={14} className="mr-1 inline" /> Thêm phạm vi
              </Button>
            </div>

            <p className="text-xs text-muted">
              {mode === "PROJECT"
                ? "Thư ký thấy mọi đơn vị của dự án trên Workday (hiện trường, văn phòng, MEP, HSE…) — kể cả đơn vị dự án mở sau này."
                : "Chỉ đúng một đơn vị. Dùng cho phòng ban, hoặc khi thư ký chỉ phụ trách một phần dự án."}
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end pt-2 border-t border-border">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Đóng
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Các đơn vị trong một phạm vi — bấm vào ô phạm vi ở bảng (Thy 09/10/2026)
// ─────────────────────────────────────────────────────────────────────────────

function ScopeUnitsModal({
  who,
  scope,
  orgs,
  orgMap,
  onClose,
}: {
  who: string;
  scope: { scopeType: string; scopeValue: string };
  orgs: UniformOrgOption[];
  orgMap: Map<string, UniformOrgOption>;
  onClose: () => void;
}) {
  const units = useMemo(() => {
    if (scope.scopeType === "PROJECT") return orgsInNode(orgs, scope.scopeValue);
    if (scope.scopeType === "ORG") return orgMap.get(scope.scopeValue) ? [orgMap.get(scope.scopeValue)!] : [];
    return [];
  }, [scope, orgs, orgMap]);
  const sorted = [...units].sort((a, b) => (b.employees ?? 0) - (a.employees ?? 0) || a.name.localeCompare(b.name, "vi"));
  const people = units.reduce((n, u) => n + (u.employees ?? 0), 0);
  const title = scope.scopeType === "PROJECT" ? scope.scopeValue : scope.scopeType === "ALL" ? "Toàn công ty" : units[0]?.name ?? scope.scopeValue;

  return (
    <Modal open onClose={onClose} title={title}>
      <div className="space-y-3 text-sm">
        <p className="text-muted">
          Phạm vi của <strong className="text-main">{who}</strong>
          {scope.scopeType === "ALL"
            ? " — toàn bộ nhân viên công ty."
            : scope.scopeType === "DEPT_NAME"
              ? ` — theo tên phòng ban "${scope.scopeValue}".`
              : <> · <strong className="text-main">{units.length}</strong> đơn vị · <strong className="text-main">{people}</strong> nhân viên đang làm</>}
        </p>
        {sorted.length > 0 && (
          <div className="max-h-[60vh] overflow-y-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-app text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Đơn vị</th>
                  <th className="px-3 py-2 text-right font-medium">Nhân viên</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sorted.map((u) => (
                  <tr key={u.id}>
                    <td className="px-3 py-2">
                      <span className="block text-main">{u.name}</span>
                      <span className="block text-[11px] text-muted">{u.dept ? "Phòng ban" : "Công trường"} · {u.id}</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-main">{u.employees ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-[11px] text-muted">Đơn vị mới mở trong dự án / cụm trên Workday tự vào phạm vi, không cần gán lại.</p>
      </div>
    </Modal>
  );
}
