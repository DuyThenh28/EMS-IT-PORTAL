"use client";
import { useRef, useState, useCallback, useEffect } from "react";
import { useSession } from "next-auth/react";
import useSWR, { mutate as globalMutate } from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { getInitials, formatDate } from "@/lib/utils";
import { fetcher } from "@/lib/fetcher";
import { UserPlus, Pencil, Trash2, X, Check, Search, ChevronLeft, ChevronRight, KeyRound, ShieldCheck, User2, ChevronDown } from "lucide-react";
import type { User, Role, Department } from "@/types";

const ROLE_LABELS: Record<Role, string> = {
  USER:          "User",
  AGENT:         "Agent",
  IT:            "IT Admin",
  ADMIN:         "Admin",
  SECURITY:      "Security",
  DEPT_ADMIN:    "Dept Admin",
  ROOM_APPROVER: "Room Approver (Legacy)",
  APPROVER:      "Approver",
};
const ROLE_STYLES: Record<Role, string> = {
  USER:          "bg-app text-muted dark:bg-slate-700 dark:text-muted",
  AGENT:         "bg-cyan-50 text-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-400",
  IT:            "bg-cyan-50 text-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-400",
  ADMIN:         "bg-turquoise/10 text-turquoise-dark dark:bg-turquoise/20 dark:text-turquoise",
  SECURITY:      "bg-orange-50 text-orange-700 dark:bg-orange-900/40 dark:text-orange-400",
  DEPT_ADMIN:    "bg-violet-50 text-violet-700 dark:bg-violet-900/40 dark:text-violet-400",
  ROOM_APPROVER: "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400",
  APPROVER:      "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400",
};
const ROLE_DESCS: Partial<Record<Role, string>> = {
  USER:          "Tạo và theo dõi yêu cầu IT",
  AGENT:         "Xử lý ticket, giao việc, đóng yêu cầu",
  IT:            "Quản lý thay đổi (Change Management) và hàng đợi IT",
  SECURITY:      "Xem và xử lý yêu cầu liên quan bảo vệ",
  DEPT_ADMIN:    "Duyệt tài liệu, xem Change Management của phòng ban",
  ROOM_APPROVER: "Phê duyệt các yêu cầu đặt phòng họp (cũ)",
  APPROVER:      "Người phê duyệt theo các danh mục được chọn",
  ADMIN:         "Toàn quyền hệ thống",
};
const ASSIGNABLE_ROLES: { value: Role }[] = [
  { value: "USER" }, { value: "AGENT" }, { value: "IT" },
  { value: "SECURITY" }, { value: "DEPT_ADMIN" }, { value: "APPROVER" }, { value: "ADMIN" },
];
const EXTRA_ROLE_OPTIONS: Role[] = ["IT", "APPROVER"];
const TH = "text-left px-4 py-2.5 text-[11px] font-semibold text-muted";

async function errorMessage(res: Response, fallback: string) {
  try {
    const contentType = res.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const body = await res.json();
      return body?.error || fallback;
    }
    return (await res.text()) || fallback;
  } catch {
    return fallback;
  }
}

const PAGE_LIMIT = 50;

function DeptPickerModal({ departments, selectedId, onSelect, onClose, isLoading }: {
  departments: Department[];
  selectedId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  isLoading?: boolean;
}) {
  const [q, setQ] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { inputRef.current?.focus(); }, []);
  const trimmed = q.trim().toLowerCase();
  const filtered = trimmed
    ? departments.filter((d) => d.displayName.toLowerCase().includes(trimmed))
    : departments;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40" onClick={onClose}>
      <div className="w-96 max-w-[92vw] rounded-xl bg-surface shadow-2xl flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-4 pt-4 pb-2 border-b border-border">
          <p className="text-xs font-semibold text-muted mb-2">Chọn phòng ban</p>
          <input ref={inputRef} type="search" placeholder="Tìm kiếm..." value={q}
            onChange={(e) => setQ(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-border rounded-lg outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15" />
        </div>
        <ul className="max-h-72 overflow-y-auto py-1">
          {isLoading && (
            <li className="px-4 py-3 text-sm text-muted text-center">Đang tải danh sách...</li>
          )}
          {!isLoading && (
            <li>
              <button type="button" onClick={() => { onSelect(""); onClose(); }}
                className={`w-full text-left px-4 py-2.5 text-sm transition-colors hover:bg-app ${!selectedId ? "bg-turquoise/10 font-semibold text-turquoise-dark" : "text-muted"}`}>
                — Chưa gán —
              </button>
            </li>
          )}
          {!isLoading && departments.length > 0 && filtered.length === 0 && (
            <li className="px-4 py-3 text-sm text-muted text-center">Không tìm thấy kết quả</li>
          )}
          {filtered.map((d) => (
            <li key={d.id}>
              <button type="button" onClick={() => { onSelect(d.id); onClose(); }}
                className={`w-full text-left px-4 py-2.5 text-sm transition-colors hover:bg-app ${selectedId === d.id ? "bg-turquoise/10 font-semibold text-turquoise-dark" : "text-main"}`}>
                {d.displayName}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function AdminUsersPage() {
  const { data: session } = useSession();
  const sessionRole = (session?.user as any)?.role as string ?? "";
  const canManageExtraRoles = sessionRole === "ADMIN" || sessionRole === "DEPT_ADMIN";

  const [tab, setTab]               = useState<"sso" | "manual">("sso");
  const [search, setSearch]         = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<Role | "">("");
  const [page, setPage]             = useState(1);

  // Debounce search 300ms
  useEffect(() => {
    const t = setTimeout(() => { setDebouncedSearch(search); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  // Reset page when filter/tab changes
  const handleRoleChange = useCallback((v: Role | "") => { setRoleFilter(v); setPage(1); }, []);
  const handleTabChange  = useCallback((t: "sso" | "manual") => { setTab(t); setPage(1); setSearch(""); setRoleFilter(""); }, []);

  const params = new URLSearchParams({ page: String(page), limit: String(PAGE_LIMIT), source: tab });
  if (debouncedSearch) params.set("search", debouncedSearch);
  if (roleFilter)      params.set("role", roleFilter);

  const { data: result, isLoading } = useSWR<{ data: User[]; total: number; totalPages: number }>(
    `/api/users?${params.toString()}`, fetcher
  );
  const users      = result?.data ?? [];
  const totalPages = result?.totalPages ?? 1;

  const { data: deptData, isLoading: isDeptLoading } = useSWR<{ data: Department[] }>("/api/departments/all", (url: string) => fetch(url).then((r) => r.json()));
  const departments = deptData?.data ?? [];
  const { toast } = useToast();
  const addingRef = useRef(false);
  const deletingRef = useRef(false);
  const savingRef = useRef(false);

  // Add user
  const [showAdd, setShowAdd]           = useState(false);
  const [newEmail, setNewEmail]         = useState("");
  const [newName, setNewName]           = useState("");
  const [newRole, setNewRole]           = useState<Role>("AGENT");
  const [newDeptId, setNewDeptId]       = useState<string>("");
  const [newPassword, setNewPassword]   = useState("");
  const [newPwConfirm, setNewPwConfirm] = useState("");
  const [newExtraRoles, setNewExtraRoles] = useState<Role[]>([]);
  const [adding, setAdding]             = useState(false);
  const [addError, setAddError]         = useState("");
  const [showDeptPicker, setShowDeptPicker] = useState(false);
  const [showEditDeptPicker, setShowEditDeptPicker] = useState(false);

  function resetAddForm() {
    setNewEmail(""); setNewName(""); setNewRole("AGENT"); setNewDeptId("");
    setNewPassword(""); setNewPwConfirm(""); setNewExtraRoles([]); setAddError(""); setShowDeptPicker(false);
  }
  function toggleNewExtraRole(r: Role) {
    setNewExtraRoles((prev) => prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r]);
  }

  // Edit user
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState<Role>("AGENT");
  const [editDeptId, setEditDeptId] = useState<string>("");
  const [saving, setSaving] = useState(false);

  // Delete user
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Set password modal
  const [pwUser, setPwUser]           = useState<User | null>(null);
  const [pwValue, setPwValue]         = useState("");
  const [pwConfirm, setPwConfirm]     = useState("");
  const [pwSaving, setPwSaving]       = useState(false);
  const [pwError, setPwError]         = useState("");
  const pwSavingRef = useRef(false);

  async function handleSetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!pwUser || pwSavingRef.current) return;
    if (pwValue && pwValue !== pwConfirm) { setPwError("Mật khẩu không khớp."); return; }
    if (pwValue && (pwValue.length < 8 || pwValue.length > 128)) { setPwError("Mật khẩu phải từ 8–128 ký tự."); return; }
    pwSavingRef.current = true;
    setPwSaving(true);
    setPwError("");
    try {
      const res = await fetch(`/api/users/${pwUser.id}/set-password`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: pwValue || null }),
      });
      if (!res.ok) throw new Error(await errorMessage(res, "Cập nhật mật khẩu thất bại"));
      await globalMutate((key: string) => typeof key === "string" && key.startsWith("/api/users"));
      toast(pwValue ? "Đã đặt mật khẩu thành công." : "Đã xoá mật khẩu.", "success");
      setPwUser(null); setPwValue(""); setPwConfirm("");
    } catch (err: any) {
      setPwError(err.message || "Cập nhật mật khẩu thất bại.");
    } finally {
      pwSavingRef.current = false;
      setPwSaving(false);
    }
  }

  // Extra roles modal
  const [extraRolesUser, setExtraRolesUser] = useState<User | null>(null);
  const [extraRolesSelected, setExtraRolesSelected] = useState<Role[]>([]);
  const [savingExtraRoles, setSavingExtraRoles] = useState(false);
  const savingExtraRef = useRef(false);

  function openExtraRoles(user: User) {
    const current = (user as any).extraRoles as string ?? "";
    const parsed = current ? (current.split(",").filter(Boolean) as Role[]) : [];
    setExtraRolesUser(user);
    setExtraRolesSelected(parsed);
  }

  function toggleExtraRole(role: Role) {
    setExtraRolesSelected((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  }

  async function handleSaveExtraRoles() {
    if (!extraRolesUser || savingExtraRef.current) return;
    savingExtraRef.current = true;
    setSavingExtraRoles(true);
    try {
      const res = await fetch(`/api/users/${extraRolesUser.id}/extra-roles`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ extraRoles: extraRolesSelected }),
      });
      if (!res.ok) throw new Error(await errorMessage(res, "Cập nhật quyền thất bại"));
      await globalMutate((key: string) => typeof key === "string" && key.startsWith("/api/users"));
      toast("Đã cập nhật quyền bổ sung.", "success");
      setExtraRolesUser(null);
    } catch (err: any) {
      toast(err.message || "Cập nhật quyền thất bại.", "error");
    } finally {
      savingExtraRef.current = false;
      setSavingExtraRoles(false);
    }
  }

  const inputClass = "w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface text-main outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15";

  function startEdit(user: User) {
    setEditId(user.id);
    setEditName(user.name);
    setEditEmail(user.email);
    setEditRole(user.role as Role);
    // For SSO users: departmentId may be null but department comes from HRIS string.
    // Try departmentId → department.id → match HRIS name against loaded list.
    const hrisDeptName = user.employeeDepartment?.department?.trim() ?? "";
    const matched = !user.departmentId && hrisDeptName
      ? departments.find((d) => d.displayName === hrisDeptName)
      : null;
    setEditDeptId(user.departmentId ?? user.department?.id ?? matched?.id ?? "");
  }

  async function handleSaveEdit() {
    if (!editId) return;
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const original = users.find((u) => u.id === editId);
      const payload: Record<string, string | null> = {};
      if (editName  !== original?.name)  payload.name  = editName;
      if (editEmail !== original?.email) payload.email = editEmail;
      if (editRole  !== original?.role)  payload.role  = editRole;
      const origDeptId = original?.departmentId ?? "";
      if (editDeptId !== origDeptId) payload.departmentId = editDeptId || null;
      if (!Object.keys(payload).length) { setEditId(null); return; }
      const res = await fetch(`/api/users/${editId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(await errorMessage(res, "Cập nhật thất bại"));
      await globalMutate((key: string) => typeof key === "string" && key.startsWith("/api/users"));
      toast("Đã cập nhật người dùng.", "success");
      setEditId(null);
    } catch (err: any) {
      toast(err.message || "Cập nhật thất bại.", "error");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function handleDelete(userId: string) {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      const res = await fetch(`/api/users/${userId}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await errorMessage(res, "Xóa thất bại"));
      await globalMutate((key: string) => typeof key === "string" && key.startsWith("/api/users"));
      toast("Đã xóa người dùng.", "success");
      setDeleteId(null);
    } catch (err: any) {
      toast(err.message || "Xóa thất bại.", "error");
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  }

  async function handleAddUser(e: React.FormEvent) {
    e.preventDefault();
    if (!newEmail) return;
    if (addingRef.current) return;
    if (newPassword && newPassword !== newPwConfirm) { setAddError("Mật khẩu không khớp."); return; }
    if (newPassword && (newPassword.length < 8 || newPassword.length > 128)) { setAddError("Mật khẩu phải từ 8–128 ký tự."); return; }
    addingRef.current = true;
    setAdding(true);
    setAddError("");
    try {
      const body: Record<string, unknown> = { email: newEmail, name: newName || newEmail, role: newRole };
      if (newDeptId)              body.departmentId = newDeptId;
      if (newPassword)            body.password     = newPassword;
      if (newExtraRoles.length)   body.extraRoles   = newExtraRoles;
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await errorMessage(res, "Thêm thất bại"));
      await globalMutate((key: string) => typeof key === "string" && key.startsWith("/api/users"));
      toast("Đã thêm người dùng.", "success");
      setShowAdd(false);
      resetAddForm();
    } catch (err: any) {
      setAddError(err.message || "Thêm thất bại.");
    } finally {
      addingRef.current = false;
      setAdding(false);
    }
  }

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Quản lý người dùng" />
      <div className="flex-1 overflow-auto p-6 space-y-4">

        {/* Add user modal */}
        {showAdd && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
            <div className="bg-surface dark:bg-slate-800 rounded-xl p-6 w-full max-w-md shadow-2xl border border-border dark:border-slate-700">
              <div className="flex items-center justify-between mb-5">
                <p className="text-sm font-semibold text-main dark:text-slate-200">Thêm tài khoản đăng nhập thủ công</p>
                <button onClick={() => { setShowAdd(false); resetAddForm(); }} className="text-muted hover:text-muted transition-colors"><X size={16} /></button>
              </div>
              <form onSubmit={handleAddUser} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold text-muted mb-1">Email *</label>
                    <input type="email" value={newEmail} onChange={(e) => { setNewEmail(e.target.value); setAddError(""); }}
                      placeholder="ten@coteccons.vn" required autoFocus className={inputClass} />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold text-muted mb-1">Họ tên</label>
                    <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)}
                      placeholder="Nguyễn Văn A" className={inputClass} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-muted mb-1">Mật khẩu *</label>
                    <input type="password" value={newPassword} onChange={(e) => { setNewPassword(e.target.value); setAddError(""); }}
                      placeholder="Tối thiểu 8 ký tự" required className={inputClass} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-muted mb-1">Xác nhận mật khẩu *</label>
                    <input type="password" value={newPwConfirm} onChange={(e) => { setNewPwConfirm(e.target.value); setAddError(""); }}
                      placeholder="Nhập lại mật khẩu" required className={inputClass} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-muted mb-1">Quyền chính</label>
                    <select value={newRole} onChange={(e) => setNewRole(e.target.value as Role)} className={inputClass}>
                      {ASSIGNABLE_ROLES.map(({ value }) => <option key={value} value={value}>{ROLE_LABELS[value]}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-muted mb-1">Phòng ban</label>
                    <button type="button" onClick={() => setShowDeptPicker(true)}
                      className={`${inputClass} flex items-center justify-between text-left`}>
                      <span className={newDeptId ? "text-main" : "text-muted"}>
                        {newDeptId ? departments.find((d) => d.id === newDeptId)?.displayName ?? "— Chưa gán —" : "— Chưa gán —"}
                      </span>
                      <ChevronDown size={14} className="text-muted flex-shrink-0" />
                    </button>
                  </div>
                </div>
                {canManageExtraRoles && (
                <div>
                  <label className="block text-[11px] font-semibold text-muted mb-1.5">Quyền bổ sung</label>
                  <div className="flex flex-wrap gap-2">
                    {EXTRA_ROLE_OPTIONS.filter((r) => r !== newRole).map((r) => (
                      <label key={r} className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input type="checkbox" checked={newExtraRoles.includes(r)} onChange={() => toggleNewExtraRole(r)}
                          className="w-3.5 h-3.5 rounded border-border text-turquoise focus:ring-turquoise/30" />
                        <span className="text-xs text-main dark:text-slate-200">{ROLE_LABELS[r]}</span>
                      </label>
                    ))}
                  </div>
                </div>
                )}
                {showDeptPicker && (
                  <DeptPickerModal
                    departments={departments}
                    selectedId={newDeptId}
                    onSelect={setNewDeptId}
                    onClose={() => setShowDeptPicker(false)}
                    isLoading={isDeptLoading}
                  />
                )}
                {addError && <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{addError}</p>}
                <div className="flex gap-2 pt-1">
                  <button type="submit" disabled={adding}
                    className="flex-1 px-4 py-2 rounded-lg text-sm font-semibold text-navy disabled:opacity-60 active:scale-[0.98] transition-all"
                    style={{ background: "#10CFC9" }}>
                    {adding ? "Đang thêm..." : "Tạo tài khoản"}
                  </button>
                  <button type="button" onClick={() => { setShowAdd(false); resetAddForm(); }}
                    className="px-4 py-2 rounded-lg text-sm font-semibold bg-app text-main hover:bg-app transition-colors">
                    Huỷ
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Extra roles modal */}
        {extraRolesUser && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
            <div className="bg-surface dark:bg-slate-800 rounded-xl p-6 w-full max-w-sm shadow-2xl border border-border dark:border-slate-700">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm font-semibold text-main dark:text-slate-200">
                  Quyền bổ sung — <span className="font-normal text-muted">{extraRolesUser.name}</span>
                </p>
                <button onClick={() => setExtraRolesUser(null)} className="text-muted hover:text-muted transition-colors"><X size={16} /></button>
              </div>
              <p className="text-xs text-muted mb-3">Chọn các quyền thêm (bên cạnh quyền chính). Quyền chính: <span className="font-semibold">{ROLE_LABELS[extraRolesUser.role as Role] ?? extraRolesUser.role}</span></p>
              <div className="space-y-2 mb-5">
                {EXTRA_ROLE_OPTIONS.filter((v) => v !== extraRolesUser.role).map((value) => (
                  <label key={value} className="flex items-start gap-2.5 cursor-pointer select-none group">
                    <input
                      type="checkbox"
                      checked={extraRolesSelected.includes(value)}
                      onChange={() => toggleExtraRole(value)}
                      className="w-4 h-4 mt-0.5 rounded border-border text-turquoise focus:ring-turquoise/30 cursor-pointer flex-shrink-0"
                    />
                    <div>
                      <span className="text-sm text-main dark:text-slate-200">{ROLE_LABELS[value]}</span>
                      {ROLE_DESCS[value] && <p className="text-[11px] text-muted mt-0.5">{ROLE_DESCS[value]}</p>}
                    </div>
                  </label>
                ))}
              </div>
              <div className="flex gap-2">
                <button onClick={handleSaveExtraRoles} disabled={savingExtraRoles}
                  className="flex-1 px-4 py-2 rounded-lg text-sm font-semibold text-navy disabled:opacity-60 transition-all active:scale-[0.98]"
                  style={{ background: "#10CFC9" }}>
                  {savingExtraRoles ? "Đang lưu..." : "Lưu"}
                </button>
                <button onClick={() => setExtraRolesUser(null)}
                  className="px-4 py-2 rounded-lg text-sm font-semibold bg-app text-main hover:bg-app transition-colors">
                  Huỷ
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Set Password modal */}
        {pwUser && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
            <div className="bg-surface dark:bg-slate-800 rounded-xl p-6 w-full max-w-sm shadow-2xl border border-border dark:border-slate-700">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm font-semibold text-main dark:text-slate-200">
                  Đặt mật khẩu — <span className="font-normal text-muted">{pwUser.name}</span>
                </p>
                <button onClick={() => { setPwUser(null); setPwValue(""); setPwConfirm(""); setPwError(""); }}
                  className="text-muted hover:text-muted transition-colors"><X size={16} /></button>
              </div>
              <p className="text-xs text-muted mb-4">
                Để xoá mật khẩu (buộc dùng SSO), để trống rồi lưu.
              </p>
              <form onSubmit={handleSetPassword} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-muted mb-1">Mật khẩu mới</label>
                  <input
                    type="password"
                    value={pwValue}
                    onChange={(e) => { setPwValue(e.target.value); setPwError(""); }}
                    placeholder="Để trống để xoá mật khẩu"
                    className={inputClass}
                  />
                </div>
                {pwValue && (
                  <div>
                    <label className="block text-[11px] font-semibold text-muted mb-1">Xác nhận mật khẩu</label>
                    <input
                      type="password"
                      value={pwConfirm}
                      onChange={(e) => { setPwConfirm(e.target.value); setPwError(""); }}
                      placeholder="Nhập lại mật khẩu"
                      className={inputClass}
                    />
                  </div>
                )}
                {pwError && <p className="text-xs text-red-600">{pwError}</p>}
                <div className="flex gap-2 pt-1">
                  <button type="submit" disabled={pwSaving}
                    className="flex-1 px-4 py-2 rounded-lg text-sm font-semibold text-navy disabled:opacity-60 transition-all active:scale-[0.98]"
                    style={{ background: "#10CFC9" }}>
                    {pwSaving ? "Đang lưu..." : pwValue ? "Đặt mật khẩu" : "Xoá mật khẩu"}
                  </button>
                  <button type="button" onClick={() => { setPwUser(null); setPwValue(""); setPwConfirm(""); setPwError(""); }}
                    className="px-4 py-2 rounded-lg text-sm font-semibold bg-app text-main hover:bg-app transition-colors">
                    Huỷ
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Delete confirm */}
        {deleteId && (
          <div className="bg-red-50 dark:bg-red-900/20 rounded-xl p-4 border border-red-200 dark:border-red-800">
            <p className="text-sm text-red-700 dark:text-red-400 mb-3">Xác nhận xóa người dùng này? Hành động không thể hoàn tác.</p>
            <div className="flex gap-2">
              <button onClick={() => handleDelete(deleteId)} disabled={deleting}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-60 transition-colors">
                {deleting ? "Đang xóa..." : "Xóa"}
              </button>
              <button onClick={() => setDeleteId(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-app text-main hover:bg-app transition-colors">
                Huỷ
              </button>
            </div>
          </div>
        )}

        {/* Users table */}
        <div className="bg-surface dark:bg-slate-800 rounded-xl overflow-hidden border border-border shadow-card" style={{ boxShadow: "0 1px 3px rgba(22,49,94,0.06), 0 4px 16px rgba(22,49,94,0.04)" }}>

          {/* Tabs */}
          <div className="px-5 pt-3.5 border-b border-border dark:border-slate-700">
            <div className="flex items-end gap-0">
              <button
                onClick={() => handleTabChange("sso")}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-t-lg border-b-2 transition-colors ${
                  tab === "sso"
                    ? "border-turquoise text-turquoise-dark dark:text-turquoise bg-turquoise/5"
                    : "border-transparent text-muted hover:text-main dark:hover:text-muted"
                }`}
              >
                <ShieldCheck size={14} />SSO / HRIS
              </button>
              <button
                onClick={() => handleTabChange("manual")}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-t-lg border-b-2 transition-colors ${
                  tab === "manual"
                    ? "border-violet-500 text-violet-700 dark:text-violet-400 bg-violet-50/50"
                    : "border-transparent text-muted hover:text-main dark:hover:text-muted"
                }`}
              >
                <KeyRound size={14} />Đăng nhập thủ công
              </button>
            </div>
          </div>

          <div className="px-5 py-3 border-b border-border dark:border-slate-700 flex flex-wrap items-center gap-3">
            {/* Search */}
            <div className="relative flex-1 min-w-[200px]">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm tên, email..."
                className="w-full pl-8 pr-3 py-1.5 text-sm border border-border rounded-lg bg-surface dark:bg-slate-900 text-main dark:text-slate-100 outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15"
              />
            </div>
            {/* Role filter */}
            <select
              value={roleFilter}
              onChange={(e) => handleRoleChange(e.target.value as Role | "")}
              className="px-3 py-1.5 text-sm border border-border rounded-lg bg-surface dark:bg-slate-900 text-main dark:text-slate-200 outline-none focus:border-turquoise cursor-pointer"
            >
              <option value="">Tất cả quyền</option>
              {ASSIGNABLE_ROLES.map(({ value }) => <option key={value} value={value}>{ROLE_LABELS[value]}</option>)}
            </select>
            {/* Count */}
            <p className="text-sm font-medium text-muted dark:text-muted ml-auto whitespace-nowrap">
              {tab === "sso" ? "Tài khoản SSO" : "Tài khoản thủ công"}{" "}
              <span className="ml-1 text-xs text-muted tabular">({result?.total ?? 0})</span>
            </p>
            {tab === "manual" && (
              <button onClick={() => setShowAdd((v) => !v)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-navy transition-all active:scale-[0.97] whitespace-nowrap"
                style={{ background: "#10CFC9" }}>
                <UserPlus size={13} />Thêm người dùng
              </button>
            )}
          </div>

          {isLoading ? (
            <div className="p-5 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="w-8 h-8 rounded-lg flex-shrink-0" />
                  <div className="flex-1 space-y-1.5"><Skeleton className="h-3.5 w-40 rounded" /><Skeleton className="h-3 w-56 rounded" /></div>
                  <Skeleton className="h-6 w-20 rounded-md" />
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border dark:border-slate-700 bg-app/60 dark:bg-slate-900/40">
                    <th className={TH}>Người dùng</th>
                    <th className={TH}>Email</th>
                    <th className={TH}>Phòng ban</th>
                    <th className={TH}>Ngày tham gia</th>
                    <th className={TH}>Quyền</th>
                    {canManageExtraRoles && <th className={TH}>Quyền bổ sung</th>}
                    <th className="px-4 py-2.5 w-24"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {users.map((user) => {
                    const displayDepartment = user.employeeDepartment?.department?.trim() || user.department?.displayName;
                    return (
                    <tr key={user.id} className="hover:bg-app/60 dark:hover:bg-slate-700/40 transition-colors duration-100">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-navy flex items-center justify-center text-white text-xs font-semibold flex-shrink-0">
                            {getInitials(editId === user.id ? editName : user.name)}
                          </div>
                          {editId === user.id ? (
                            <input value={editName} onChange={(e) => setEditName(e.target.value)}
                              className="flex-1 px-2 py-1 text-sm border border-border rounded-lg bg-surface text-main outline-none focus:border-turquoise min-w-0"
                              autoFocus />
                          ) : (
                            <div className="flex flex-col gap-0.5 min-w-0">
                              <span className="font-medium text-main dark:text-slate-100">{user.name}</span>
                              {(user as any).hasPassword && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-violet-600 dark:text-violet-400">
                                  <KeyRound size={10} />Mật khẩu
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {editId === user.id ? (
                          <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)}
                            className="w-full px-2 py-1 text-xs border border-border rounded-lg bg-surface text-main outline-none focus:border-turquoise font-mono min-w-0" />
                        ) : (
                          <span className="text-muted dark:text-muted font-mono text-xs tabular">{user.email}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {editId === user.id ? (
                          <>
                            <button type="button" onClick={() => setShowEditDeptPicker(true)}
                              className="flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium border border-border bg-surface text-main hover:border-turquoise min-w-[140px] max-w-[220px] truncate">
                              <span className="truncate flex-1 text-left">
                                {editDeptId ? departments.find((d) => d.id === editDeptId)?.displayName ?? "— Chưa gán —" : "— Chưa gán —"}
                              </span>
                              <ChevronDown size={12} className="text-muted flex-shrink-0" />
                            </button>
                            {showEditDeptPicker && (
                              <DeptPickerModal
                                departments={departments}
                                selectedId={editDeptId}
                                onSelect={(id) => setEditDeptId(id)}
                                onClose={() => setShowEditDeptPicker(false)}
                                isLoading={isDeptLoading}
                              />
                            )}
                          </>
                        ) : displayDepartment ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-navy/8 text-navy dark:bg-slate-700 dark:text-muted">
                            {displayDepartment}
                          </span>
                        ) : (
                          <span className="text-muted dark:text-muted text-xs">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-muted text-xs tabular">{formatDate(user.createdAt)}</td>
                      <td className="px-4 py-3">
                        {editId === user.id ? (
                          <select value={editRole} onChange={(e) => setEditRole(e.target.value as Role)}
                            className="px-2.5 py-1 rounded-md text-xs font-medium border border-border outline-none cursor-pointer bg-surface text-main">
                            {ASSIGNABLE_ROLES.map(({ value }) => <option key={value} value={value}>{ROLE_LABELS[value]}</option>)}
                          </select>
                        ) : (
                          <span className={`px-2.5 py-1 rounded-md text-xs font-medium ${ROLE_STYLES[user.role as Role] ?? "bg-app text-muted"}`}>
                            {ROLE_LABELS[user.role as Role] ?? user.role}
                          </span>
                        )}
                      </td>
                      {canManageExtraRoles && (
                        <td className="px-4 py-3">
                          {(() => {
                            const extra = ((user as any).extraRoles as string ?? "").split(",").filter(Boolean) as Role[];
                            return (
                              <div className="flex flex-wrap items-center gap-1">
                                {extra.map((r) => (
                                  <span key={r} className={`px-2 py-0.5 rounded-md text-[10px] font-medium border border-current/20 ${ROLE_STYLES[r as Role] ?? "bg-app text-muted"}`}>
                                    {ROLE_LABELS[r as Role] ?? r}
                                  </span>
                                ))}
                                <button onClick={() => openExtraRoles(user)} title="Sửa quyền bổ sung"
                                  className="p-1 rounded-md text-muted hover:bg-violet-50 dark:hover:bg-violet-900/20 hover:text-violet-500 transition-colors flex-shrink-0">
                                  <Pencil size={12} />
                                </button>
                              </div>
                            );
                          })()}
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1 justify-end">
                          {editId === user.id ? (
                            <>
                              <button onClick={handleSaveEdit} disabled={saving} title="Lưu"
                                className="p-1.5 rounded-lg bg-turquoise/10 text-turquoise hover:bg-turquoise/20 transition-colors disabled:opacity-50">
                                <Check size={14} />
                              </button>
                              <button onClick={() => setEditId(null)} title="Huỷ"
                                className="p-1.5 rounded-lg bg-app text-muted hover:bg-app transition-colors">
                                <X size={14} />
                              </button>
                            </>
                          ) : (
                            <>
                              <button onClick={() => startEdit(user)} title="Chỉnh sửa"
                                className="p-1.5 rounded-lg text-muted hover:bg-app dark:hover:bg-slate-700 hover:text-muted dark:hover:text-muted transition-colors">
                                <Pencil size={14} />
                              </button>
                              {tab === "manual" && (
                                <button onClick={() => { setPwUser(user); setPwValue(""); setPwConfirm(""); setPwError(""); }} title="Đặt mật khẩu đăng nhập thủ công"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors border text-violet-700 bg-violet-50 border-violet-300 dark:bg-violet-900/30 dark:text-violet-300 dark:border-violet-700">
                                  <KeyRound size={11} />Đặt MK
                                </button>
                              )}
                              <button onClick={() => setDeleteId(user.id)} title="Xóa"
                                className="p-1.5 rounded-lg text-muted hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-500 transition-colors">
                                <Trash2 size={14} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="px-5 py-3 border-t border-border dark:border-slate-700 flex items-center justify-between">
              <p className="text-xs text-muted">
                Trang {page} / {totalPages}
              </p>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="p-1.5 rounded-lg text-muted hover:bg-app dark:hover:bg-slate-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                >
                  <ChevronLeft size={15} />
                </button>
                {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => {
                  const p = totalPages <= 7 ? i + 1
                    : page <= 4 ? i + 1
                    : page >= totalPages - 3 ? totalPages - 6 + i
                    : page - 3 + i;
                  return (
                    <button key={p} onClick={() => setPage(p)}
                      className={`min-w-[28px] h-7 rounded-lg text-xs font-medium transition-colors ${
                        p === page
                          ? "bg-turquoise text-navy"
                          : "text-muted hover:bg-app dark:hover:bg-slate-700"
                      }`}>
                      {p}
                    </button>
                  );
                })}
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="p-1.5 rounded-lg text-muted hover:bg-app dark:hover:bg-slate-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
