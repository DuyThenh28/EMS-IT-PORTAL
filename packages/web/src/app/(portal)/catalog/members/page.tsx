"use client";
import React, { useState, useMemo, useEffect } from "react";
import { useSession } from "next-auth/react";
import useSWR, { mutate } from "swr";
import Link from "next/link";
import { TopBar } from "@/components/layout/TopBar";
import { fetcher } from "@/lib/fetcher";
import { useToast } from "@/components/ui/Toast";
import {
  Users,
  UserPlus,
  Pencil,
  Trash2,
  X,
  Check,
  Search,
  ShieldAlert,
  ShieldCheck,
  AlertCircle,
  RefreshCw,
  ChevronRight,
  Home as HomeIcon,
  Loader2
} from "lucide-react";

interface GroupMember {
  id: string;
  email: string;
  groupName: string;
  roundBin: boolean;
  createdAt: string;
  updatedAt: string;
}

const GROUPS = [
  "HR",
  "IT Application",
  "IT infrastructure",
  "IT Manager",
  "IT ServiceDesk",
  "WorkDay"
];

export default function CatalogMembersPage() {
  const { data: session, status } = useSession();
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [selectedMember, setSelectedMember] = useState<GroupMember | null>(null);

  // Form states
  const [emailInput, setEmailInput] = useState("");
  const [groupInput, setGroupInput] = useState(GROUPS[0]);
  const [roundBinInput, setRoundBinInput] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  // Fetch group members using SWR
  const { data: members = [], error, isLoading } = useSWR<GroupMember[]>(
    "/api/catalog/members",
    fetcher
  );

  // Filtered members list
  const filteredMembers = useMemo(() => {
    return members.filter((member) => {
      const matchTab = activeTab === "ALL" || member.groupName === activeTab;
      const matchSearch = searchQuery.trim() === "" || member.email.toLowerCase().includes(searchQuery.trim().toLowerCase());
      return matchTab && matchSearch;
    });
  }, [members, activeTab, searchQuery]);

  // Handle Add Member
  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput.trim()) {
      toast("Vui lòng nhập email", "error");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/catalog/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: emailInput,
          groupName: groupInput,
          roundBin: roundBinInput,
        }),
      });

      if (res.ok) {
        toast("Đã thêm thành viên IT thành công", "success");
        setIsAddModalOpen(false);
        setEmailInput("");
        setRoundBinInput(false);
        mutate("/api/catalog/members");
      } else {
        const errData = await res.json();
        toast(errData.error || "Không thể thêm thành viên", "error");
      }
    } catch (err) {
      toast("Đã xảy ra lỗi kết nối", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Edit Member
  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember) return;
    if (!emailInput.trim()) {
      toast("Vui lòng nhập email", "error");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/catalog/members/${selectedMember.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: emailInput,
          groupName: groupInput,
          roundBin: roundBinInput,
        }),
      });

      if (res.ok) {
        toast("Đã cập nhật thông tin thành công", "success");
        setIsEditModalOpen(false);
        setSelectedMember(null);
        mutate("/api/catalog/members");
      } else {
        const errData = await res.json();
        toast(errData.error || "Không thể cập nhật", "error");
      }
    } catch (err) {
      toast("Đã xảy ra lỗi kết nối", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Delete Member
  const handleDeleteMember = async (id: string) => {
    if (!confirm("Bạn có chắc chắn muốn xóa thành viên này khỏi nhóm?")) return;

    try {
      const res = await fetch(`/api/catalog/members/${id}`, {
        method: "DELETE",
      });

      if (res.ok) {
        toast("Đã xóa thành viên thành công", "success");
        mutate("/api/catalog/members");
      } else {
        toast("Không thể xóa thành viên", "error");
      }
    } catch (err) {
      toast("Đã xảy ra lỗi kết nối", "error");
    }
  };

  // Handle Reseed/Reset
  const handleResetFromCSV = async () => {
    if (!confirm("Hành động này sẽ xóa tất cả dữ liệu hiện tại và tải lại từ file SD_Group_By_User.csv. Bạn có muốn tiếp tục?")) return;

    setIsResetting(true);
    try {
      const res = await fetch("/api/catalog/members/reset", {
        method: "POST",
      });

      if (res.ok) {
        const data = await res.json();
        toast(`Đã nạp lại ${data.count} thành viên từ file CSV`, "success");
        mutate("/api/catalog/members");
      } else {
        toast("Khởi tạo lại thất bại", "error");
      }
    } catch (err) {
      toast("Đã xảy ra lỗi kết nối", "error");
    } finally {
      setIsResetting(false);
    }
  };

  // Prepare Edit Form
  const openEditModal = (member: GroupMember) => {
    setSelectedMember(member);
    setEmailInput(member.email);
    setGroupInput(member.groupName);
    setRoundBinInput(member.roundBin);
    setIsEditModalOpen(true);
  };

  // Prepare Add Form
  const openAddModal = () => {
    setEmailInput("");
    setGroupInput(GROUPS[0]);
    setRoundBinInput(false);
    setIsAddModalOpen(true);
  };

  // Auth checking
  const sessionRole = (session?.user as any)?.role as string ?? "";
  const isAdmin = sessionRole === "ADMIN";

  if (status === "loading") {
    return (
      <div className="flex flex-col h-full bg-app">
        <TopBar title="Quản lý" />
        <div className="flex-1 flex items-center justify-center">
          <Loader2 className="w-8 h-8 text-turquoise animate-spin" />
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex flex-col h-full bg-app">
        <TopBar title="Quản lý" />
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
          <div className="w-16 h-16 bg-rose-500/10 text-rose-500 rounded-full flex items-center justify-center mx-auto">
            <ShieldAlert size={32} />
          </div>
          <h1 className="text-xl font-bold text-main">Không có quyền truy cập</h1>
          <p className="text-sm text-muted max-w-md">
            Chỉ quản trị viên hệ thống mới có quyền truy cập trang quản lý cấu hình thành viên IT hỗ trợ.
          </p>
          <Link href="/catalog" className="px-5 py-2.5 bg-turquoise text-white text-sm font-semibold rounded-lg hover:bg-turquoise/90 transition-colors cursor-pointer shadow-md inline-block">
            Quay lại Service Catalog
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden bg-app">
      <TopBar title="Quản lý" />

      {/* Main Container */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">

        {/* Breadcrumbs Navigation */}
        <div className="flex items-center gap-2 text-xs text-muted font-medium pb-2 border-b border-border/40 mb-4">
          <Link href="/catalog" className="hover:text-turquoise transition-colors flex items-center gap-1">
            <HomeIcon size={12} />
            <span>Service Catalog</span>
          </Link>
          <ChevronRight size={12} className="text-muted/60" />
          <span className="text-main font-semibold">Quản lý</span>
        </div>

        {/* Header Action Section */}
        <div className="bg-surface border border-border shadow-navy-sm rounded-xl p-4 sm:p-5 flex flex-col md:flex-row gap-4 items-center justify-between">
          <div className="relative w-full md:max-w-md">
            <span className="absolute inset-y-0 left-3 flex items-center text-muted">
              <Search size={18} />
            </span>
            <input
              type="text"
              placeholder="Tìm kiếm theo email IT..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-10 py-2 border border-border rounded-lg bg-app text-main text-sm outline-none transition-all focus:border-turquoise focus:ring-2 focus:ring-turquoise/15"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute inset-y-0 right-3 flex items-center text-muted hover:text-main"
              >
                <X size={16} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 w-full md:w-auto">
            <button
              onClick={handleResetFromCSV}
              disabled={isResetting}
              className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2 border border-border rounded-lg hover:border-turquoise hover:text-turquoise text-sm font-semibold transition-colors bg-app shadow-sm disabled:opacity-50"
            >
              <RefreshCw size={16} className={isResetting ? "animate-spin" : ""} />
              <span>{isResetting ? "Đang nạp lại..." : "Nạp từ CSV"}</span>
            </button>
            <button
              onClick={openAddModal}
              className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-turquoise text-white rounded-lg hover:bg-turquoise/90 text-sm font-semibold transition-colors shadow-md cursor-pointer"
            >
              <UserPlus size={16} />
              <span>Thêm thành viên</span>
            </button>
          </div>
        </div>

        {/* Group Tabs */}
        <div className="flex overflow-x-auto gap-2 pb-2 scrollbar-none border-b border-border/60">
          <button
            onClick={() => setActiveTab("ALL")}
            className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-all whitespace-nowrap ${activeTab === "ALL"
              ? "bg-turquoise/10 text-turquoise border-turquoise/30 font-semibold"
              : "bg-surface text-muted border-border hover:border-turquoise hover:text-turquoise"
              }`}
          >
            Tất cả nhóm
          </button>
          {GROUPS.map((group) => {
            const count = members.filter((m) => m.groupName === group).length;
            return (
              <button
                key={group}
                onClick={() => setActiveTab(group)}
                className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-all whitespace-nowrap flex items-center gap-1.5 ${activeTab === group
                  ? "bg-turquoise/10 text-turquoise border-turquoise/30 font-semibold"
                  : "bg-surface text-muted border-border hover:border-turquoise hover:text-turquoise"
                  }`}
              >
                <span>{group}</span>
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${activeTab === group ? "bg-turquoise/20 text-turquoise" : "bg-app text-muted/80"
                  }`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Data Table */}
        <div className="bg-surface border border-border shadow-navy-sm rounded-xl overflow-hidden">
          {isLoading ? (
            <div className="p-12 text-center">
              <Loader2 className="w-8 h-8 text-turquoise animate-spin mx-auto mb-2" />
              <p className="text-sm text-muted">Đang tải danh sách thành viên IT...</p>
            </div>
          ) : error ? (
            <div className="p-12 text-center space-y-2">
              <AlertCircle className="w-8 h-8 text-rose-500 mx-auto mb-2" />
              <p className="text-sm text-main font-semibold">Tải dữ liệu thất bại</p>
              <p className="text-xs text-muted">Vui lòng thử tải lại trang.</p>
            </div>
          ) : filteredMembers.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <Users className="w-8 h-8 text-muted mx-auto mb-2" />
              <p className="text-sm text-main font-semibold">Không tìm thấy kết quả</p>
              <p className="text-xs text-muted">Không tìm thấy thành viên IT nào khớp với bộ lọc.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border/60 bg-app/50 text-[11px] font-semibold text-muted uppercase tracking-wider">
                    <th className="px-6 py-3">Thành viên (Email)</th>
                    <th className="px-6 py-3">Nhóm (IT Group)</th>
                    <th className="px-6 py-3 text-center">Round Robin</th>
                    <th className="px-6 py-3 text-right">Hành động</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40 text-sm">
                  {filteredMembers.map((member) => (
                    <tr key={member.id} className="hover:bg-app/20 transition-colors">
                      <td className="px-6 py-4 font-medium text-main">
                        {member.email}
                      </td>
                      <td className="px-6 py-4">
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-turquoise/10 text-turquoise">
                          {member.groupName}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-center">
                        {member.roundBin ? (
                          <span className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                            <ShieldCheck size={12} />
                            <span>Bật</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full font-semibold bg-muted/10 text-muted">
                            <X size={12} />
                            <span>Tắt</span>
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => openEditModal(member)}
                            className="p-1.5 text-muted hover:text-turquoise hover:bg-turquoise/10 rounded transition-colors"
                            title="Sửa"
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            onClick={() => handleDeleteMember(member.id)}
                            className="p-1.5 text-muted hover:text-rose-500 hover:bg-rose-500/10 rounded transition-colors"
                            title="Xóa"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Add Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setIsAddModalOpen(false)}>
          <div className="w-full max-w-md bg-surface shadow-2xl rounded-xl overflow-hidden border border-border" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <h3 className="font-semibold text-main">Thêm thành viên IT mới</h3>
              <button onClick={() => setIsAddModalOpen(false)} className="text-muted hover:text-main">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleAddSubmit} className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted uppercase">Email IT</label>
                <input
                  type="email"
                  required
                  placeholder="nhanvienit@coteccons.vn"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-border rounded-lg outline-none bg-app text-main focus:border-turquoise focus:ring-2 focus:ring-turquoise/15"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted uppercase">Nhóm hỗ trợ</label>
                <select
                  value={groupInput}
                  onChange={(e) => setGroupInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-border rounded-lg outline-none bg-app text-main focus:border-turquoise focus:ring-2 focus:ring-turquoise/15"
                >
                  {GROUPS.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <input
                  type="checkbox"
                  id="add-roundbin"
                  checked={roundBinInput}
                  onChange={(e) => setRoundBinInput(e.target.checked)}
                  className="w-4 h-4 accent-turquoise rounded border-border outline-none"
                />
                <label htmlFor="add-roundbin" className="text-sm text-main font-medium cursor-pointer">
                  Bật chế độ phân chia Round Robin
                </label>
              </div>

              <div className="pt-4 border-t border-border flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 border border-border hover:bg-app text-sm font-semibold rounded-lg transition-colors text-muted"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-turquoise text-white text-sm font-semibold rounded-lg hover:bg-turquoise/90 transition-colors shadow-md disabled:opacity-50"
                >
                  {isSubmitting ? "Đang lưu..." : "Thêm mới"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {isEditModalOpen && selectedMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setIsEditModalOpen(false)}>
          <div className="w-full max-w-md bg-surface shadow-2xl rounded-xl overflow-hidden border border-border" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <h3 className="font-semibold text-main">Sửa thông tin thành viên IT</h3>
              <button onClick={() => setIsEditModalOpen(false)} className="text-muted hover:text-main">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleEditSubmit} className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted uppercase">Email IT</label>
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-border rounded-lg outline-none bg-app text-main focus:border-turquoise focus:ring-2 focus:ring-turquoise/15"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted uppercase">Nhóm hỗ trợ</label>
                <select
                  value={groupInput}
                  onChange={(e) => setGroupInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-border rounded-lg outline-none bg-app text-main focus:border-turquoise focus:ring-2 focus:ring-turquoise/15"
                >
                  {GROUPS.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <input
                  type="checkbox"
                  id="edit-roundbin"
                  checked={roundBinInput}
                  onChange={(e) => setRoundBinInput(e.target.checked)}
                  className="w-4 h-4 accent-turquoise rounded border-border outline-none"
                />
                <label htmlFor="edit-roundbin" className="text-sm text-main font-medium cursor-pointer">
                  Bật chế độ phân chia Round Robin
                </label>
              </div>

              <div className="pt-4 border-t border-border flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className="px-4 py-2 border border-border hover:bg-app text-sm font-semibold rounded-lg transition-colors text-muted"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-turquoise text-white text-sm font-semibold rounded-lg hover:bg-turquoise/90 transition-colors shadow-md disabled:opacity-50"
                >
                  {isSubmitting ? "Đang lưu..." : "Lưu thay đổi"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
