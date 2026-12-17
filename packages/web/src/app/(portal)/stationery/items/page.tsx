"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import useSWR from "swr";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { TopBar } from "@/components/layout/TopBar";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils";
import {
  Plus,
  Search,
  Download,
  Upload,
  Edit3,
  Trash2,
  Package,
  CheckCircle2,
  XCircle,
  ArrowLeft,
  FileSpreadsheet,
  FileText,
  ChevronDown,
  ArrowDownUp,
  ShieldAlert,
  Sparkles,
  ArrowUpRight,
  ArrowDownLeft,
  SlidersHorizontal,
  AlertCircle,
  Eye,
  EyeOff,
} from "lucide-react";

interface StationeryItem {
  id: string;
  code: string | null;
  name: string;
  category: string;
  unit: string;
  unitPrice: number;
  specOrigin: string | null;
  totalAvailable: number | null;
  status: string;
  isAvailable: boolean;
  itemType: string;
  hidden?: boolean;
}

interface StationeryTransaction {
  id: string;
  itemId: string | null;
  itemCode: string | null;
  itemName: string;
  type: "IN" | "OUT" | "ADJUST";
  quantity: number;
  balanceAfter: number | null;
  requestId: string | null;
  requestCode: string | null;
  reason: string | null;
  actorId: string | null;
  actorName: string | null;
  createdAt: string;
  item?: {
    id: string;
    code: string | null;
    name: string;
    unit: string;
    category: string;
    unitPrice: number;
    totalAvailable: number | null;
  } | null;
}

interface StockItemRow {
  id: string;
  itemId: string;
  quantity: string;
}

interface StockFormState {
  type: "IN" | "OUT" | "ADJUST";
  reason: string;
  items: StockItemRow[];
}

function formatVnd(amount: number): string {
  return new Intl.NumberFormat("vi-VN").format(Math.round(amount || 0)) + " đ";
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    return new Intl.DateTimeFormat("vi-VN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  } catch {
    return iso;
  }
}

const fetcher = async (url: string) => {
  const res = await fetch(url, { credentials: "include" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Lỗi tải dữ liệu (${res.status})`);
  return json.data;
};

interface ItemFormState {
  code: string;
  name: string;
  category: string;
  unit: string;
  unitPrice: string;
  specOrigin: string;
  totalAvailable: string;
  isAvailable: boolean;
}

const DEFAULT_FORM: ItemFormState = {
  code: "",
  name: "",
  category: "",
  unit: "Cái",
  unitPrice: "0",
  specOrigin: "",
  totalAvailable: "",
  isAvailable: true,
};

export default function StationeryItemsManagementPage() {
  const { data: session, status: sessionStatus } = useSession();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const utilitiesMenuRef = useRef<HTMLDivElement | null>(null);

  // Access control: ADMIN, IT, DEPT_ADMIN, SUPER_ADMIN, STATIONERY_MANAGER, APPROVER:STATIONERY, or StationeryAdminOffice
  const currentUserRole = String((session?.user as any)?.role || "USER").toUpperCase();
  const currentExtraRoles: string[] = useMemo(
    () => ((session?.user as any)?.extraRoles || []).map((r: string) => String(r).toUpperCase()),
    [session?.user]
  );
  const { data: stationeryMe, isLoading: stationeryMeLoading } = useSWR<{
    isAdminOffice?: boolean;
    canManageStationery?: boolean;
  }>(sessionStatus === "authenticated" ? "/api/stationery/me" : null, fetcher);
  const isAdmin = useMemo(() => {
    const adminRoles = ["ADMIN", "IT", "DEPT_ADMIN", "SUPER_ADMIN", "STATIONERY_MANAGER"];
    return (
      adminRoles.includes(currentUserRole) ||
      currentExtraRoles.some((r) => adminRoles.includes(r))
    );
  }, [currentUserRole, currentExtraRoles]);
  const isStationeryScopeApprover = useMemo(() => {
    if (isAdmin || currentExtraRoles.includes("APPROVER:STATIONERY")) return true;
    const hasSpecificScopes = currentExtraRoles.some((r) => r.startsWith("APPROVER:"));
    if ((currentUserRole === "APPROVER" || currentExtraRoles.includes("APPROVER")) && !hasSpecificScopes) {
      return true;
    }
    return false;
  }, [isAdmin, currentUserRole, currentExtraRoles]);

  const canAccess =
    isAdmin ||
    isStationeryScopeApprover ||
    Boolean(stationeryMe?.isAdminOffice) ||
    Boolean(stationeryMe?.canManageStationery);

  // Management Tab: "catalog" (Danh mục & Tồn kho) vs "history" (Lịch sử Xuất - Nhập)
  const [activeTab, setActiveTab] = useState<"catalog" | "history">("catalog");

  // Filters for Catalog
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [availFilter, setAvailFilter] = useState<"ALL" | "true" | "false">("ALL");
  const [showHidden, setShowHidden] = useState(false);
  const [hidingId, setHidingId] = useState<string | null>(null);

  // Filters for History
  const [txTypeFilter, setTxTypeFilter] = useState<"ALL" | "IN" | "OUT" | "ADJUST">("ALL");
  const [txSearch, setTxSearch] = useState("");
  const [txPage, setTxPage] = useState(1);

  // Utilities dropdown popover state (Import / Export / Config)
  const [utilitiesMenuOpen, setUtilitiesMenuOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<"csv" | "xlsx" | null>(null);

  // Close utilities menu on outside click or Escape key
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (utilitiesMenuRef.current && !utilitiesMenuRef.current.contains(e.target as Node)) {
        setUtilitiesMenuOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setUtilitiesMenuOpen(false);
      }
    }
    if (utilitiesMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [utilitiesMenuOpen]);

  // Modal Add / Edit VPP Item
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<StationeryItem | null>(null);
  const [form, setForm] = useState<ItemFormState>(DEFAULT_FORM);
  const [saving, setSaving] = useState(false);

  // Checkbox multi-select on catalog
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Modal Multi Stock In / Stock Out / Adjust Transaction
  const [stockModalOpen, setStockModalOpen] = useState(false);
  const [stockForm, setStockForm] = useState<StockFormState>({
    type: "IN",
    reason: "",
    items: [{ id: "1", itemId: "", quantity: "10" }],
  });
  const [savingStock, setSavingStock] = useState(false);

  // Toggling / Importing / Deleting state
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [deletingItem, setDeletingItem] = useState<StationeryItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // SWR: Catalog Items
  const apiUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set("limit", "1000");
    if (categoryFilter !== "ALL") params.set("category", categoryFilter);
    if (availFilter !== "ALL") params.set("isAvailable", availFilter);
    if (search.trim()) params.set("search", search.trim());
    if (showHidden) params.set("includeHidden", "true");
    return `/api/stationery/items?${params.toString()}`;
  }, [categoryFilter, availFilter, search, showHidden]);

  // Config modal state (deadline_stock, deadline_vendor)
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [deadlineStockDays, setDeadlineStockDays] = useState("3");
  const [deadlineVendorDays, setDeadlineVendorDays] = useState("7");
  const [savingConfig, setSavingConfig] = useState(false);

  const { data: stationeryConfig, mutate: mutateConfig } = useSWR<{
    deadlineStockDays: number;
    deadlineVendorDays: number;
  }>(canAccess ? "/api/stationery/config" : null, fetcher);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [categoryFilter, availFilter, search, showHidden]);

  const { data, isLoading, mutate: mutateCatalog } = useSWR<{
    items: StationeryItem[];
    total: number;
    availableCount: number;
    unavailableCount: number;
    hiddenCount?: number;
    categories: string[];
  }>(canAccess ? apiUrl : null, fetcher, { keepPreviousData: true });

  const items = useMemo(() => data?.items ?? [], [data]);
  const categories = useMemo(() => data?.categories ?? [], [data]);
  const availableCount = data?.availableCount ?? 0;
  const unavailableCount = data?.unavailableCount ?? 0;
  const totalCount = availableCount + unavailableCount;
  const hiddenCount = data?.hiddenCount ?? 0;

  // SWR: Stock In / Stock Out Transactions
  const txApiUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set("page", String(txPage));
    params.set("limit", "30");
    if (txTypeFilter !== "ALL") params.set("type", txTypeFilter);
    if (txSearch.trim()) params.set("search", txSearch.trim());
    return `/api/stationery/transactions?${params.toString()}`;
  }, [txPage, txTypeFilter, txSearch]);

  const {
    data: txData,
    isLoading: txLoading,
    mutate: mutateTransactions,
  } = useSWR<{
    transactions: StationeryTransaction[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }>(canAccess ? txApiUrl : null, fetcher, { refreshInterval: 20000, keepPreviousData: true });

  const transactions = useMemo(() => txData?.transactions ?? [], [txData]);
  const transactionsTotal = txData?.total ?? 0;

  function openAddModal() {
    setEditingItem(null);
    setForm({
      ...DEFAULT_FORM,
      category: categories[0] || "VĂN PHÒNG PHẨM",
    });
    setModalOpen(true);
  }

  function openEditModal(item: StationeryItem) {
    setEditingItem(item);
    setForm({
      code: item.code || "",
      name: item.name,
      category: item.category,
      unit: item.unit,
      unitPrice: String(item.unitPrice ?? 0),
      specOrigin: item.specOrigin || "",
      totalAvailable: item.totalAvailable != null ? String(item.totalAvailable) : "",
      isAvailable: item.isAvailable,
    });
    setModalOpen(true);
  }

  function openStockModal(
    presetItems?: StationeryItem | StationeryItem[],
    defaultType: "IN" | "OUT" | "ADJUST" = "IN"
  ) {
    const list = Array.isArray(presetItems)
      ? presetItems
      : presetItems
      ? [presetItems]
      : [];

    const defaultReason =
      defaultType === "IN"
        ? "Nhập bổ sung văn phòng phẩm vào kho"
        : defaultType === "OUT"
        ? "Xuất kho cấp phát văn phòng phẩm"
        : "Điều chỉnh kiểm kê tồn kho thực tế";

    const rows: StockItemRow[] =
      list.length > 0
        ? list.map((item, idx) => ({
            id: `row-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            itemId: item.id,
            quantity: defaultType === "ADJUST" ? String(item.totalAvailable ?? 0) : "10",
          }))
        : [
            {
              id: `row-${Date.now()}-0`,
              itemId: items[0]?.id || "",
              quantity: "10",
            },
          ];

    setStockForm({
      type: defaultType,
      reason: defaultReason,
      items: rows,
    });
    setStockModalOpen(true);
  }

  function addStockRow() {
    const selectedItemIds = new Set(stockForm.items.map((r) => r.itemId));
    const nextItem = items.find((it) => !selectedItemIds.has(it.id)) || items[0];

    setStockForm((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          itemId: nextItem?.id || "",
          quantity: "10",
        },
      ],
    }));
  }

  function removeStockRow(rowId: string) {
    setStockForm((prev) => ({
      ...prev,
      items: prev.items.length > 1 ? prev.items.filter((r) => r.id !== rowId) : prev.items,
    }));
  }

  function updateStockRow(rowId: string, patch: Partial<StockItemRow>) {
    setStockForm((prev) => ({
      ...prev,
      items: prev.items.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
    }));
  }

  function handleToggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleSelectAll() {
    if (items.length > 0 && selectedIds.size === items.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((it) => it.id)));
    }
  }

  async function handleToggleAvailable(item: StationeryItem) {
    if (togglingId === item.id) return;
    setTogglingId(item.id);
    try {
      await mutateCatalog(
        (current) => {
          if (!current) return current;
          const nextAvail = !item.isAvailable;
          return {
            ...current,
            availableCount: current.availableCount + (nextAvail ? 1 : -1),
            unavailableCount: current.unavailableCount + (nextAvail ? -1 : 1),
            items: current.items.map((it) =>
              it.id === item.id
                ? {
                    ...it,
                    isAvailable: nextAvail,
                    status: nextAvail ? "Available" : "Unavailable",
                  }
                : it
            ),
          };
        },
        { revalidate: false }
      );

      const res = await fetch(`/api/stationery/items/${item.id}/toggle-available`, {
        method: "POST",
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Không thể cập nhật trạng thái");

      toast(
        `Đã chuyển trạng thái "${item.name}" sang ${
          json.data?.isAvailable ? "Khả dụng" : "Ngưng cung cấp"
        }`,
        "success"
      );
      await mutateCatalog();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi chuyển trạng thái", "error");
      await mutateCatalog();
    } finally {
      setTogglingId(null);
    }
  }

  async function handleToggleHidden(item: StationeryItem) {
    if (hidingId === item.id) return;
    setHidingId(item.id);
    try {
      const res = await fetch(`/api/stationery/items/${item.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hidden: !item.hidden }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Không thể cập nhật trạng thái ẩn/hiện");
      toast(item.hidden ? `Đã hiện "${item.name}"` : `Đã ẩn "${item.name}"`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi cập nhật ẩn/hiện", "error");
    } finally {
      setHidingId(null);
      await mutateCatalog();
    }
  }

  async function handleSaveItem(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!form.name.trim()) {
      toast("Vui lòng nhập tên văn phòng phẩm", "error");
      return;
    }
    if (!form.category.trim()) {
      toast("Vui lòng nhập danh mục", "error");
      return;
    }
    if (!form.unit.trim()) {
      toast("Vui lòng nhập đơn vị tính", "error");
      return;
    }

    setSaving(true);
    try {
      const payload: any = {
        name: form.name.trim(),
        category: form.category.trim(),
        unit: form.unit.trim(),
        unitPrice: parseFloat(form.unitPrice) || 0,
        specOrigin: form.specOrigin.trim(),
        totalAvailable: form.totalAvailable.trim() !== "" ? parseInt(form.totalAvailable, 10) : null,
        isAvailable: form.isAvailable,
      };

      if (editingItem) {
        const res = await fetch(`/api/stationery/items/${editingItem.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(payload),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || "Không thể cập nhật VPP");
        toast(`Đã cập nhật VPP: ${json.data.name}`, "success");
      } else {
        const res = await fetch("/api/stationery/items", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(payload),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || "Không thể tạo mới VPP");
        toast(`Đã thêm mới VPP: #${json.data.code || ""} ${json.data.name}`, "success");
      }

      setModalOpen(false);
      await mutateCatalog();
      await mutateTransactions();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi lưu văn phòng phẩm", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveStockTransaction(e: React.FormEvent) {
    e.preventDefault();
    if (savingStock) return;

    if (stockForm.items.length === 0) {
      toast("Vui lòng thêm ít nhất 1 mặt hàng", "error");
      return;
    }

    const payloadItems: Array<{ itemId: string; quantity: number }> = [];
    for (let i = 0; i < stockForm.items.length; i++) {
      const row = stockForm.items[i];
      if (!row.itemId) {
        toast(`Dòng #${i + 1}: Vui lòng chọn văn phòng phẩm`, "error");
        return;
      }
      const qty = parseInt(row.quantity, 10);
      if (isNaN(qty) || (stockForm.type === "ADJUST" ? qty < 0 : qty <= 0)) {
        toast(
          `Dòng #${i + 1}: Số lượng ${stockForm.type === "ADJUST" ? "phải lớn hơn hoặc bằng 0" : "phải là số nguyên > 0"}`,
          "error"
        );
        return;
      }
      payloadItems.push({ itemId: row.itemId, quantity: qty });
    }

    // Check for duplicate items
    const itemIds = payloadItems.map((p) => p.itemId);
    const duplicateId = itemIds.find((id, idx) => itemIds.indexOf(id) !== idx);
    if (duplicateId) {
      const dupItem = items.find((it) => it.id === duplicateId);
      toast(`Mặt hàng "${dupItem?.name || duplicateId}" bị chọn lặp lại trong danh sách`, "error");
      return;
    }

    setSavingStock(true);
    try {
      const res = await fetch("/api/stationery/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          type: stockForm.type,
          reason: stockForm.reason.trim() || undefined,
          items: payloadItems,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Không thể ghi nhận giao dịch kho");

      toast(json.message || `Đã ghi nhận giao dịch kho cho ${payloadItems.length} mặt hàng thành công`, "success");
      setStockModalOpen(false);
      setSelectedIds(new Set());
      await mutateTransactions();
      await mutateCatalog();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi ghi nhận giao dịch kho", "error");
    } finally {
      setSavingStock(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingItem || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/stationery/items/${deletingItem.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Không thể xóa vật phẩm");

      toast(`Đã xóa văn phòng phẩm "${deletingItem.name}"`, "success");
      setDeletingItem(null);
      await mutateCatalog();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi xóa văn phòng phẩm", "error");
    } finally {
      setDeleting(false);
    }
  }

  async function handleExport(format: "csv" | "xlsx") {
    setExportingFormat(format);
    try {
      const res = await fetch(`/api/stationery/items/export?format=${format}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Xuất dữ liệu thất bại");

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Danh_muc_VPP_${new Date().toISOString().slice(0, 10)}.${format}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      toast(`Đã xuất dữ liệu file ${format.toUpperCase()} thành công`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi xuất dữ liệu", "error");
    } finally {
      setExportingFormat(null);
    }
  }

  async function handleImportFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setImporting(true);
    try {
      const fd = new FormData();
      fd.append("file", file);

      const res = await fetch("/api/stationery/items/import", {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Không thể nhập dữ liệu từ file");

      toast(
        json.message ||
          `Nhập dữ liệu thành công (${json.data?.created || 0} tạo mới, ${
            json.data?.updated || 0
          } cập nhật)`,
        "success"
      );
      await mutateCatalog();
      await mutateTransactions();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi nhập file", "error");
    } finally {
      setImporting(false);
      e.target.value = "";
    }
  }

  function openConfigModal() {
    setDeadlineStockDays(String(stationeryConfig?.deadlineStockDays ?? 3));
    setDeadlineVendorDays(String(stationeryConfig?.deadlineVendorDays ?? 7));
    setConfigModalOpen(true);
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (savingConfig) return;
    setSavingConfig(true);
    try {
      const res = await fetch("/api/stationery/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          deadlineStockDays: parseInt(deadlineStockDays, 10),
          deadlineVendorDays: parseInt(deadlineVendorDays, 10),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Không thể lưu cấu hình hạn giao");
      toast(json.message || "Đã cập nhật cấu hình hạn giao VPP", "success");
      setConfigModalOpen(false);
      await mutateConfig();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi lưu cấu hình", "error");
    } finally {
      setSavingConfig(false);
    }
  }

  // Loading state trước khi xác định quyền (tránh nháy UI quản trị / không có quyền)
  if (sessionStatus === "loading" || (sessionStatus === "authenticated" && !canAccess && stationeryMeLoading)) {
    return (
      <div className="flex flex-col h-full bg-app overflow-hidden">
        <TopBar title="Quản lý Văn phòng phẩm" />
        <div className="flex-1 flex items-center justify-center">
          <Spinner />
        </div>
      </div>
    );
  }

  // Access restriction view for non-admin/approver
  if (!canAccess) {
    return (
      <div className="flex flex-col h-full bg-app overflow-hidden">
        <TopBar title="Quản lý Văn phòng phẩm" />
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <div className="w-16 h-16 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center mb-4">
            <ShieldAlert size={36} />
          </div>
          <h3 className="text-base font-bold text-main">Không có quyền truy cập</h3>
          <p className="text-xs text-muted mt-1 max-w-md">
            Mục Quản lý VPP và Lịch sử kho chỉ dành cho Quản trị viên và Người phê duyệt văn phòng phẩm.
          </p>
          <Link href="/stationery" className="mt-5">
            <Button variant="primary" size="sm">
              <ArrowLeft size={14} className="mr-1.5" />
              Quay lại Trang Yêu cầu VPP
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-app overflow-hidden">
      <TopBar title="Quản lý Văn phòng phẩm">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/stationery"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-border bg-surface text-main hover:border-turquoise transition-colors duration-200 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/60"
          >
            <ArrowLeft size={14} />
            <span>Yêu cầu VPP</span>
          </Link>

          {/* Hidden file input for Import action inside Utilities dropdown */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            onChange={handleImportFileChange}
            className="hidden"
          />

          {/* Secondary actions grouped into Utilities dropdown */}
          <div className="relative" ref={utilitiesMenuRef}>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={importing || exportingFormat !== null}
              aria-expanded={utilitiesMenuOpen}
              aria-haspopup="menu"
              onClick={() => setUtilitiesMenuOpen((v) => !v)}
              className="whitespace-nowrap cursor-pointer"
            >
              <SlidersHorizontal size={14} className="mr-1 text-turquoise-ink" />
              <span>Tiện ích</span>
              <ChevronDown
                size={13}
                className={cn(
                  "ml-1 text-muted transition-transform duration-200",
                  utilitiesMenuOpen && "rotate-180"
                )}
              />
            </Button>

            {utilitiesMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-52 rounded-xl border border-border bg-surface shadow-xl py-1 z-30"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={importing}
                  onClick={() => {
                    setUtilitiesMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="w-full text-left px-3.5 py-2 text-xs flex items-center gap-2.5 hover:bg-muted/10 text-main font-medium transition-colors duration-200 cursor-pointer disabled:opacity-50"
                >
                  <Upload size={14} className="text-turquoise-ink flex-shrink-0" />
                  <span>Import CSV / Excel</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={exportingFormat !== null}
                  onClick={() => {
                    setUtilitiesMenuOpen(false);
                    handleExport("xlsx");
                  }}
                  className="w-full text-left px-3.5 py-2 text-xs flex items-center gap-2.5 hover:bg-muted/10 text-main font-medium transition-colors duration-200 cursor-pointer border-t border-border/50 disabled:opacity-50"
                >
                  <FileSpreadsheet size={14} className="text-emerald-600 flex-shrink-0" />
                  <span>Xuất file Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={exportingFormat !== null}
                  onClick={() => {
                    setUtilitiesMenuOpen(false);
                    handleExport("csv");
                  }}
                  className="w-full text-left px-3.5 py-2 text-xs flex items-center gap-2.5 hover:bg-muted/10 text-main font-medium transition-colors duration-200 cursor-pointer disabled:opacity-50"
                >
                  <FileText size={14} className="text-sky-600 flex-shrink-0" />
                  <span>Xuất file CSV (.csv)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setUtilitiesMenuOpen(false);
                    openConfigModal();
                  }}
                  className="w-full text-left px-3.5 py-2 text-xs flex items-center gap-2.5 hover:bg-muted/10 text-main font-medium transition-colors duration-200 cursor-pointer border-t border-border/50"
                >
                  <SlidersHorizontal size={14} className="text-muted flex-shrink-0" />
                  <span>Cấu hình hạn giao</span>
                </button>
              </div>
            )}
          </div>

          {/* Primary tab-specific actions */}
          {activeTab === "catalog" ? (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => openStockModal()}
                className="whitespace-nowrap cursor-pointer"
              >
                <ArrowDownUp size={14} className="mr-1 text-turquoise-ink" />
                Xuất / Nhập kho
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={openAddModal}
                className="whitespace-nowrap cursor-pointer"
              >
                <Plus size={14} className="mr-1" />
                Thêm VPP mới
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => openStockModal()}
              className="whitespace-nowrap cursor-pointer"
            >
              <Plus size={14} className="mr-1" />
              Ghi nhận Nhập / Xuất kho
            </Button>
          )}
        </div>
      </TopBar>

      {/* Tab Switcher: Danh mục & Tồn kho VPP vs Lịch sử Xuất - Nhập kho */}
      <div className="px-4 sm:px-6 pt-2 pb-0 bg-surface border-b border-border flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
        <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto whitespace-nowrap max-w-full">
          <button
            type="button"
            onClick={() => setActiveTab("catalog")}
            className={cn(
              "inline-flex items-center gap-2 px-3 sm:px-4 py-2.5 border-b-2 text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer",
              activeTab === "catalog"
                ? "border-turquoise text-[#16315E] dark:text-turquoise"
                : "border-transparent text-muted hover:text-main"
            )}
          >
            <Package size={14} />
            <span>Danh mục & Tồn kho VPP</span>
            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-muted/15 font-semibold tabular-nums">
              {totalCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={cn(
              "inline-flex items-center gap-2 px-3 sm:px-4 py-2.5 border-b-2 text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer",
              activeTab === "history"
                ? "border-turquoise text-[#16315E] dark:text-turquoise"
                : "border-transparent text-muted hover:text-main"
            )}
          >
            <ArrowDownUp size={14} />
            <span>Lịch sử Xuất - Nhập VPP</span>
            {transactionsTotal > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-turquoise/20 text-turquoise-ink font-semibold tabular-nums">
                {transactionsTotal}
              </span>
            )}
          </button>
        </div>

        {activeTab === "catalog" && (
          <div className="text-xs text-muted hidden xl:block truncate">
            Bật/tắt thanh gạt để quyết định VPP có hiển thị trong form đăng ký hay không
          </div>
        )}
      </div>

      {/* ──────────────── TAB 1: DANH MỤC & TỒN KHO VPP ──────────────── */}
      {activeTab === "catalog" && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 space-y-4">
          {/* Thống kê tổng quan (dải KPI gọn ~64px) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-surface rounded-xl border border-border px-3.5 py-2.5 shadow-sm flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <span className="block text-[11px] text-muted font-medium truncate" title="Tổng số vật phẩm">
                  Tổng số vật phẩm
                </span>
                <div className="text-xl font-extrabold text-main leading-tight mt-0.5 tabular-nums">
                  {totalCount}
                </div>
              </div>
              <div className="w-9 h-9 rounded-lg bg-[#16315E]/10 text-[#16315E] dark:bg-turquoise/15 dark:text-turquoise flex items-center justify-center flex-shrink-0">
                <Package size={18} />
              </div>
            </div>

            <div className="bg-surface rounded-xl border border-border px-3.5 py-2.5 shadow-sm flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <span className="block text-[11px] text-muted font-medium truncate" title="Đang cung cấp (Available)">
                  Đang cung cấp (Available)
                </span>
                <div className="text-xl font-extrabold text-emerald-600 leading-tight mt-0.5 tabular-nums">
                  {availableCount}
                </div>
              </div>
              <div className="w-9 h-9 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center flex-shrink-0">
                <CheckCircle2 size={18} />
              </div>
            </div>

            <div className="bg-surface rounded-xl border border-border px-3.5 py-2.5 shadow-sm flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <span className="block text-[11px] text-muted font-medium truncate" title="Ngưng cung cấp (Unavailable)">
                  Ngưng cung cấp (Unavailable)
                </span>
                <div className="text-xl font-extrabold text-slate-500 leading-tight mt-0.5 tabular-nums">
                  {unavailableCount}
                </div>
              </div>
              <div className="w-9 h-9 rounded-lg bg-slate-500/10 text-slate-500 flex items-center justify-center flex-shrink-0">
                <XCircle size={18} />
              </div>
            </div>

            <div className="bg-surface rounded-xl border border-border px-3.5 py-2.5 shadow-sm flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <span className="block text-[11px] text-muted font-medium truncate" title="Số nhóm danh mục">
                  Số nhóm danh mục
                </span>
                <div className="text-xl font-extrabold text-turquoise-ink leading-tight mt-0.5 tabular-nums">
                  {categories.length}
                </div>
              </div>
              <div className="w-9 h-9 rounded-lg bg-turquoise/15 text-turquoise-ink flex items-center justify-center flex-shrink-0">
                <SlidersHorizontal size={18} />
              </div>
            </div>
          </div>

          {/* Thanh công cụ tìm kiếm và lọc */}
          <div className="bg-surface rounded-xl border border-border p-3 shadow-sm flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              <div className="relative min-w-[180px] flex-1 max-w-md">
                <Search
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm theo tên VPP, mã code, danh mục..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-border bg-surface text-main placeholder:text-muted focus:outline-none focus:border-turquoise focus-visible:ring-2 focus-visible:ring-turquoise/40"
                />
              </div>

              {/* Lọc danh mục */}
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Lọc theo danh mục"
                className="max-w-full sm:max-w-[200px] px-3 py-1.5 text-xs rounded-lg border border-border bg-surface text-main cursor-pointer focus:outline-none focus:border-turquoise focus-visible:ring-2 focus-visible:ring-turquoise/40"
              >
                <option value="ALL">Mọi danh mục ({categories.length})</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              {/* Lọc trạng thái Available */}
              <div className="flex items-center gap-1 bg-app p-0.5 rounded-lg border border-border overflow-x-auto max-w-full">
                {[
                  { value: "ALL", label: "Tất cả" },
                  { value: "true", label: "Khả dụng" },
                  { value: "false", label: "Ngưng" },
                ].map((st) => (
                  <button
                    key={st.value}
                    type="button"
                    onClick={() => setAvailFilter(st.value as any)}
                    className={cn(
                      "px-2.5 py-1 text-xs rounded-md font-medium whitespace-nowrap shrink-0 transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/50",
                      availFilter === st.value
                        ? "bg-surface text-main shadow-sm font-semibold"
                        : "text-muted hover:text-main"
                    )}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
              {/* Hiện món ẩn / NYP (chỉ có hiệu lực với người quản lý VPP) */}
              <button
                type="button"
                onClick={() => setShowHidden((v) => !v)}
                aria-pressed={showHidden}
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg border font-medium whitespace-nowrap transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/50",
                  showHidden
                    ? "border-turquoise bg-turquoise/10 text-turquoise-ink"
                    : "border-border bg-surface text-muted hover:text-main"
                )}
                title="Hiện cả món đã ẩn và món NYP"
              >
                {showHidden ? <Eye size={13} /> : <EyeOff size={13} />}
                {showHidden ? `Đang hiện món ẩn (${hiddenCount})` : "Hiện món ẩn"}
              </button>
            </div>

            <div className="text-xs text-muted whitespace-nowrap tabular-nums">
              Hiển thị <strong className="text-main">{items.length}</strong> kết quả
            </div>
          </div>

          {/* Thanh tác vụ hàng loạt khi chọn checkbox */}
          {selectedIds.size > 0 && (
            <div className="bg-turquoise/10 border border-turquoise/30 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-turquoise-ink animate-pulse" />
                <span className="font-semibold text-main">
                  Đã chọn <strong className="text-turquoise-ink font-bold">{selectedIds.size}</strong> mặt hàng
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const selectedItems = items.filter((it) => selectedIds.has(it.id));
                    openStockModal(selectedItems, "IN");
                  }}
                  className="!bg-emerald-600 hover:!bg-emerald-700 text-white"
                >
                  <ArrowDownLeft size={13} className="mr-1" />
                  Nhập kho ({selectedIds.size})
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const selectedItems = items.filter((it) => selectedIds.has(it.id));
                    openStockModal(selectedItems, "OUT");
                  }}
                  className="!bg-amber-600 hover:!bg-amber-700 text-white"
                >
                  <ArrowUpRight size={13} className="mr-1" />
                  Xuất kho ({selectedIds.size})
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const selectedItems = items.filter((it) => selectedIds.has(it.id));
                    openStockModal(selectedItems, "ADJUST");
                  }}
                >
                  <SlidersHorizontal size={13} className="mr-1" />
                  Điều chỉnh tồn kho
                </Button>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="px-2 py-1 text-muted hover:text-main text-xs underline ml-1"
                >
                  Bỏ chọn
                </button>
              </div>
            </div>
          )}

          {/* Bảng danh sách vật phẩm VPP */}
          {isLoading ? (
            <div className="flex justify-center py-16">
              <Spinner />
            </div>
          ) : items.length === 0 ? (
            <div className="bg-surface rounded-xl border border-border p-12">
              <EmptyState
                title="Không tìm thấy văn phòng phẩm phù hợp"
                description="Thử thay đổi từ khóa tìm kiếm hoặc bấm 'Thêm VPP mới' để bổ sung vào danh mục."
              />
            </div>
          ) : (
            <div className="bg-surface rounded-xl border border-border shadow-sm overflow-hidden">
              <div className="overflow-x-auto max-h-[66dvh] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 whitespace-nowrap shadow-[0_1px_0_0_var(--border)]">
                    <tr className="border-b border-border text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                      <th className="py-2.5 px-2.5 w-10 text-center whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={items.length > 0 && selectedIds.size === items.length}
                          onChange={handleSelectAll}
                          aria-label="Chọn tất cả"
                          className="rounded border-border text-turquoise focus:ring-turquoise cursor-pointer"
                        />
                      </th>
                      <th className="py-2.5 px-2.5 w-10 text-center whitespace-nowrap">#</th>
                      <th className="py-2.5 px-2.5 w-24 whitespace-nowrap">Mã VPP</th>
                      <th className="py-2.5 px-2.5 whitespace-nowrap">Tên Văn phòng phẩm</th>
                      <th className="py-2.5 px-2.5 whitespace-nowrap">Danh mục</th>
                      <th className="py-2.5 px-2.5 w-16 text-center whitespace-nowrap">ĐVT</th>
                      <th className="py-2.5 px-2.5 w-28 text-right whitespace-nowrap">Đơn giá</th>
                      <th className="py-2.5 px-2.5 w-20 text-center whitespace-nowrap">Tồn kho</th>
                      <th className="py-2.5 px-2.5 w-28 text-center whitespace-nowrap">
                        Trạng thái
                      </th>
                      <th className="py-2.5 px-2.5 w-32 text-right whitespace-nowrap">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-xs">
                    {items.map((item, idx) => {
                      const isToggling = togglingId === item.id;
                      const isSelected = selectedIds.has(item.id);
                      return (
                        <tr
                          key={item.id}
                          className={cn(
                            "hover:bg-muted/5 transition-colors duration-150 group",
                            isSelected && "bg-turquoise/5 dark:bg-turquoise/10",
                            item.hidden && "opacity-60"
                          )}
                        >
                          <td className="py-2 px-2.5 text-center whitespace-nowrap">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleSelect(item.id)}
                              aria-label={`Chọn ${item.name}`}
                              className="rounded border-border text-turquoise focus:ring-turquoise cursor-pointer"
                            />
                          </td>
                          <td className="py-2 px-2.5 text-center text-muted font-medium tabular-nums whitespace-nowrap">
                            {idx + 1}
                          </td>

                          <td className="py-2 px-2.5 font-mono font-semibold text-main tabular-nums whitespace-nowrap">
                            {item.code ? `#${item.code}` : "—"}
                          </td>

                          <td className="py-2 px-2.5 min-w-[200px] max-w-[300px]">
                            <div className="font-semibold text-main flex items-start gap-1.5">
                              <span className="line-clamp-2 leading-snug" title={item.name}>
                                {item.name}
                              </span>
                              {item.hidden && (
                                <span className="inline-block px-1.5 py-0.5 rounded bg-slate-500/15 text-slate-600 dark:text-slate-300 text-[10px] font-bold uppercase flex-shrink-0">
                                  Ẩn
                                </span>
                              )}
                              {item.itemType?.toUpperCase() === "NYP" && (
                                <span className="inline-block px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[10px] font-bold uppercase flex-shrink-0">
                                  NYP
                                </span>
                              )}
                            </div>
                            {item.specOrigin && (
                              <div
                                className="text-[11px] text-muted truncate mt-0.5"
                                title={item.specOrigin}
                              >
                                {item.specOrigin}
                              </div>
                            )}
                          </td>

                          <td className="py-2 px-2.5 text-muted max-w-[160px]">
                            <span
                              className="inline-block max-w-full truncate align-middle px-2 py-0.5 rounded bg-muted/10 text-[11px]"
                              title={item.category}
                            >
                              {item.category}
                            </span>
                          </td>

                          <td className="py-2 px-2.5 text-center font-medium text-main whitespace-nowrap">
                            {item.unit}
                          </td>

                          <td className="py-2 px-2.5 text-right font-semibold text-main tabular-nums whitespace-nowrap">
                            {formatVnd(item.unitPrice)}
                          </td>

                          <td className="py-2 px-2.5 text-center whitespace-nowrap tabular-nums">
                            {item.totalAvailable != null ? (
                              <span
                                className={cn(
                                  "inline-flex items-center px-2 py-0.5 rounded text-xs font-bold tabular-nums",
                                  item.totalAvailable > 10
                                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400"
                                    : item.totalAvailable > 0
                                    ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400"
                                    : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400"
                                )}
                              >
                                {item.totalAvailable}
                              </span>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>

                          {/* THANH BẬT TẮT AVAILABLE (SWITCH) */}
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            <div className="inline-flex items-center justify-center gap-2">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={item.isAvailable}
                                aria-label={
                                  item.isAvailable
                                    ? `Ngưng cung cấp ${item.name}`
                                    : `Bật khả dụng ${item.name}`
                                }
                                disabled={isToggling}
                                onClick={() => handleToggleAvailable(item)}
                                className={cn(
                                  "relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/60",
                                  item.isAvailable
                                    ? "bg-emerald-500"
                                    : "bg-slate-300 dark:bg-slate-700",
                                  isToggling && "opacity-50 cursor-wait"
                                )}
                                title={
                                  item.isAvailable
                                    ? "Đang khả dụng (Nhấn để ngưng cung cấp)"
                                    : "Đã ngưng (Nhấn để bật khả dụng)"
                                }
                              >
                                <span
                                  className={cn(
                                    "pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out",
                                    item.isAvailable ? "translate-x-4" : "translate-x-0"
                                  )}
                                />
                              </button>
                              <span
                                className={cn(
                                  "text-[11px] font-semibold",
                                  item.isAvailable
                                    ? "text-emerald-700 dark:text-emerald-400"
                                    : "text-muted"
                                )}
                              >
                                {item.isAvailable ? "Bật" : "Tắt"}
                              </span>
                            </div>
                          </td>

                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openStockModal(item, "IN")}
                                className="w-7 h-7 inline-flex items-center justify-center text-muted hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 rounded-lg transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/60"
                                title="Nhập/Xuất kho"
                                aria-label="Nhập/Xuất kho"
                              >
                                <ArrowDownUp size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleHidden(item)}
                                disabled={hidingId === item.id}
                                className="w-7 h-7 inline-flex items-center justify-center text-muted hover:text-main hover:bg-muted/10 rounded-lg transition-colors duration-200 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/60"
                                title={item.hidden ? "Hiện" : "Ẩn"}
                                aria-label={item.hidden ? "Hiện" : "Ẩn"}
                              >
                                {item.hidden ? <Eye size={14} /> : <EyeOff size={14} />}
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(item)}
                                className="w-7 h-7 inline-flex items-center justify-center text-muted hover:text-turquoise-ink hover:bg-muted/10 rounded-lg transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/60"
                                title="Chỉnh sửa"
                                aria-label="Chỉnh sửa"
                              >
                                <Edit3 size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingItem(item)}
                                className="w-7 h-7 inline-flex items-center justify-center text-muted hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/60"
                                title="Xóa"
                                aria-label="Xóa"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ──────────────── TAB 2: LỊCH SỬ XUẤT - NHẬP VPP (INVENTORY TRANSACTIONS) ──────────────── */}
      {activeTab === "history" && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 space-y-4">
          {/* Thanh công cụ tìm kiếm và lọc lịch sử */}
          <div className="bg-surface rounded-xl border border-border p-3 shadow-sm flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              <div className="relative min-w-[180px] flex-1 max-w-md">
                <Search
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
                />
                <input
                  type="text"
                  value={txSearch}
                  onChange={(e) => {
                    setTxSearch(e.target.value);
                    setTxPage(1);
                  }}
                  placeholder="Tìm theo tên VPP, mã code, mã phiếu yêu cầu, người thực hiện..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-border bg-surface text-main placeholder:text-muted focus:outline-none focus:border-turquoise"
                />
              </div>

              {/* Lọc loại giao dịch: Tất cả, Nhập kho, Xuất kho, Điều chỉnh */}
              <div className="flex items-center gap-1 bg-app p-0.5 rounded-lg border border-border overflow-x-auto max-w-full">
                {[
                  { value: "ALL", label: "Tất cả giao dịch" },
                  { value: "IN", label: "Nhập kho (+)" },
                  { value: "OUT", label: "Xuất kho (-)" },
                  { value: "ADJUST", label: "Điều chỉnh" },
                ].map((st) => (
                  <button
                    key={st.value}
                    type="button"
                    onClick={() => {
                      setTxTypeFilter(st.value as any);
                      setTxPage(1);
                    }}
                    className={cn(
                      "px-2.5 py-1 text-xs rounded-md font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer",
                      txTypeFilter === st.value
                        ? "bg-surface text-main shadow-sm font-semibold"
                        : "text-muted hover:text-main"
                    )}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted whitespace-nowrap tabular-nums">
                Tổng cộng: <strong className="text-main">{transactionsTotal}</strong> bản ghi
              </span>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => openStockModal()}
                className="whitespace-nowrap cursor-pointer"
              >
                <Plus size={14} className="mr-1" />
                Ghi nhận Nhập kho
              </Button>
            </div>
          </div>

          {/* Bảng danh sách Lịch sử Xuất - Nhập kho */}
          {txLoading ? (
            <div className="flex justify-center py-16">
              <Spinner />
            </div>
          ) : transactions.length === 0 ? (
            <div className="bg-surface rounded-xl border border-border p-12">
              <EmptyState
                title="Chưa có lịch sử xuất - nhập văn phòng phẩm"
                description="Khi các yêu cầu cấp phát VPP được duyệt hoặc kho được nhập bổ sung, lịch sử giao dịch sẽ tự động ghi nhận tại đây."
              />
            </div>
          ) : (
            <div className="bg-surface rounded-xl border border-border shadow-sm overflow-hidden">
              <div className="overflow-x-auto max-h-[68dvh] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 whitespace-nowrap shadow-[0_1px_0_0_var(--border)]">
                    <tr className="border-b border-border text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                      <th className="py-2.5 px-3 w-10 text-center whitespace-nowrap">#</th>
                      <th className="py-2.5 px-3 w-36 whitespace-nowrap">Thời gian</th>
                      <th className="py-2.5 px-3 w-28 text-center whitespace-nowrap">Loại giao dịch</th>
                      <th className="py-2.5 px-3 w-24 whitespace-nowrap">Mã VPP</th>
                      <th className="py-2.5 px-3 min-w-[200px] whitespace-nowrap">Tên Văn phòng phẩm</th>
                      <th className="py-2.5 px-3 w-24 text-center whitespace-nowrap">Số lượng</th>
                      <th className="py-2.5 px-3 w-24 text-center whitespace-nowrap">Tồn sau GD</th>
                      <th className="py-2.5 px-3 min-w-[180px] whitespace-nowrap">Căn cứ / Diễn giải</th>
                      <th className="py-2.5 px-3 w-32 whitespace-nowrap">Người thực hiện</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-xs">
                    {transactions.map((tx, idx) => {
                      const isStockIn = tx.type === "IN";
                      const isStockOut = tx.type === "OUT";
                      return (
                        <tr
                          key={tx.id}
                          className="hover:bg-muted/5 transition-colors"
                        >
                          <td className="py-3 px-4 text-center text-muted font-medium">
                            {(txPage - 1) * 30 + idx + 1}
                          </td>

                          <td className="py-3 px-4 text-muted whitespace-nowrap font-medium">
                            {formatDateTime(tx.createdAt)}
                          </td>

                          {/* LOẠI GIAO DỊCH BADGE */}
                          <td className="py-3 px-4 text-center">
                            {isStockIn ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-400">
                                <ArrowDownLeft size={12} />
                                Nhập kho
                              </span>
                            ) : isStockOut ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-300 dark:bg-amber-950/40 dark:text-amber-400">
                                <ArrowUpRight size={12} />
                                Xuất kho
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-700 border border-sky-300 dark:bg-sky-950/40 dark:text-sky-400">
                                <SlidersHorizontal size={12} />
                                Điều chỉnh
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4 font-mono font-semibold text-main">
                            {tx.itemCode || tx.item?.code ? `#${tx.itemCode || tx.item?.code}` : "—"}
                          </td>

                          <td className="py-3 px-4">
                            <div className="font-semibold text-main">{tx.itemName}</div>
                            {tx.item?.category && (
                              <div className="text-[11px] text-muted">{tx.item.category}</div>
                            )}
                          </td>

                          <td className="py-3 px-4 text-center">
                            <span
                              className={cn(
                                "inline-flex items-center px-2 py-0.5 rounded font-bold tabular-nums text-xs",
                                isStockIn
                                  ? "bg-emerald-100/70 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                                  : isStockOut
                                  ? "bg-rose-100/70 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                                  : "bg-sky-100/70 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                              )}
                            >
                              {isStockIn
                                ? `+${tx.quantity}`
                                : isStockOut
                                ? `-${tx.quantity}`
                                : tx.quantity > 0
                                ? `+${tx.quantity}`
                                : tx.quantity}{" "}
                              {tx.item?.unit || ""}
                            </span>
                          </td>

                          <td className="py-3 px-4 text-center font-bold text-main tabular-nums">
                            {tx.balanceAfter != null ? tx.balanceAfter : "—"}
                          </td>

                          <td className="py-3 px-4">
                            {tx.requestCode ? (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <Link
                                  href={`/stationery?id=${tx.requestId || ""}`}
                                  className="font-mono font-bold text-turquoise-ink hover:underline"
                                  title="Xem chi tiết yêu cầu VPP"
                                >
                                  {tx.requestCode}
                                </Link>
                                <span className="text-muted text-[11px]">· {tx.reason}</span>
                              </div>
                            ) : (
                              <span className="text-main">{tx.reason || "—"}</span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-muted font-medium">
                            {tx.actorName || "Hệ thống"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Phân trang lịch sử */}
              {txData && txData.totalPages > 1 && (
                <div className="p-3 border-t border-border bg-app/60 flex items-center justify-between text-xs">
                  <span className="text-muted">
                    Trang <strong>{txPage}</strong> / <strong>{txData.totalPages}</strong>
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={txPage <= 1}
                      onClick={() => setTxPage((p) => Math.max(1, p - 1))}
                    >
                      Trước
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={txPage >= txData.totalPages}
                      onClick={() => setTxPage((p) => p + 1)}
                    >
                      Sau
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Modal Add New / Edit VPP (Auto sequential ID generation) */}
      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={
          editingItem
            ? `Chỉnh sửa VPP: ${editingItem.name}`
            : "Thêm mới Vật phẩm Văn phòng phẩm"
        }
      >
        <form onSubmit={handleSaveItem} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* Mã VPP (ID) - Tự động generate theo thứ tự khi tạo mới, không tự điền */}
            <div>
              <label className="block text-xs font-semibold text-main mb-1">
                Mã VPP (ID)
              </label>
              {editingItem ? (
                <input
                  type="text"
                  disabled
                  value={form.code ? `#${form.code}` : "—"}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-app text-muted font-mono cursor-not-allowed"
                />
              ) : (
                <div className="w-full px-3 py-2 text-xs rounded-lg border border-dashed border-turquoise/50 bg-turquoise/[0.04] text-turquoise-ink font-semibold flex items-center gap-1.5">
                  <Sparkles size={13} className="text-turquoise" />
                  <span>Tự động tạo theo thứ tự</span>
                </div>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-main mb-1">
                Tên Văn phòng phẩm <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="VD: Bấm kim 10 Double A"
                className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-main mb-1">
                Danh mục <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                list="vpp-categories-datalist"
                required
                value={form.category}
                onChange={(e) =>
                  setForm((f) => ({ ...f, category: e.target.value }))
                }
                placeholder="Chọn hoặc nhập danh mục..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise"
              />
              <datalist id="vpp-categories-datalist">
                {categories.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-semibold text-main mb-1">
                Đơn vị tính (ĐVT) <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={form.unit}
                onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
                placeholder="VD: Cái, Hộp, Xấp, Cuộn..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-main mb-1">
                Đơn giá (VNĐ) <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                min={0}
                step="any"
                required
                value={form.unitPrice}
                onChange={(e) =>
                  setForm((f) => ({ ...f, unitPrice: e.target.value }))
                }
                placeholder="30000"
                className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-main mb-1">
                Quy cách / Xuất xứ
              </label>
              <input
                type="text"
                value={form.specOrigin}
                onChange={(e) =>
                  setForm((f) => ({ ...f, specOrigin: e.target.value }))
                }
                placeholder="VD: Thiên Long, Double A..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-main mb-1">
                Số lượng tồn kho
              </label>
              <input
                type="number"
                min={0}
                value={form.totalAvailable}
                onChange={(e) =>
                  setForm((f) => ({ ...f, totalAvailable: e.target.value }))
                }
                placeholder="Tùy chọn"
                className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise tabular-nums"
              />
            </div>
          </div>

          {/* Toggle switch Available inside modal */}
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-app border border-border">
            <div>
              <div className="text-xs font-bold text-main">
                Trạng thái cung cấp (Available)
              </div>
              <div className="text-[11px] text-muted">
                Khi bật, nhân viên có thể nhìn thấy và chọn vật phẩm này trong form yêu cầu VPP.
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={form.isAvailable}
              onClick={() =>
                setForm((f) => ({ ...f, isAvailable: !f.isAvailable }))
              }
              className={cn(
                "relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out",
                form.isAvailable ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-700"
              )}
            >
              <span
                className={cn(
                  "pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out",
                  form.isAvailable ? "translate-x-5" : "translate-x-0"
                )}
              />
            </button>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={saving}
              onClick={() => setModalOpen(false)}
            >
              Hủy
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={saving}>
              {editingItem ? "Lưu thay đổi" : "Thêm vật phẩm"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Ghi nhận Nhập / Xuất kho (Multi Stock Transactions) */}
      <Modal
        open={stockModalOpen}
        onClose={() => {
          if (!savingStock) setStockModalOpen(false);
        }}
        title="Ghi nhận Giao dịch Kho Văn phòng phẩm"
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSaveStockTransaction} className="space-y-4">
          {/* Chọn Loại Giao dịch */}
          <div>
            <label className="block text-xs font-semibold text-main mb-1.5">
              Loại giao dịch kho <span className="text-rose-500">*</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setStockForm((f) => ({
                    ...f,
                    type: "IN",
                    reason:
                      f.reason === "Xuất kho cấp phát văn phòng phẩm" ||
                      f.reason === "Điều chỉnh kiểm kê tồn kho thực tế"
                        ? "Nhập bổ sung văn phòng phẩm vào kho"
                        : f.reason || "Nhập bổ sung văn phòng phẩm vào kho",
                  }));
                }}
                className={cn(
                  "flex items-center gap-2.5 p-2.5 rounded-lg border text-left transition-all",
                  stockForm.type === "IN"
                    ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-300 ring-2 ring-emerald-500/20 font-bold"
                    : "bg-surface border-border text-muted hover:border-turquoise hover:text-main"
                )}
              >
                <div
                  className={cn(
                    "w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0",
                    stockForm.type === "IN"
                      ? "bg-emerald-500 text-white"
                      : "bg-muted/15 text-muted"
                  )}
                >
                  <ArrowDownLeft size={16} />
                </div>
                <div>
                  <div className="text-xs font-bold">Nhập kho (+)</div>
                  <div className="text-[10px] opacity-75 font-normal">
                    Tăng số lượng tồn kho
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStockForm((f) => ({
                    ...f,
                    type: "OUT",
                    reason:
                      f.reason === "Nhập bổ sung văn phòng phẩm vào kho" ||
                      f.reason === "Điều chỉnh kiểm kê tồn kho thực tế"
                        ? "Xuất kho cấp phát văn phòng phẩm"
                        : f.reason || "Xuất kho cấp phát văn phòng phẩm",
                  }));
                }}
                className={cn(
                  "flex items-center gap-2.5 p-2.5 rounded-lg border text-left transition-all",
                  stockForm.type === "OUT"
                    ? "bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-800 dark:text-amber-300 ring-2 ring-amber-500/20 font-bold"
                    : "bg-surface border-border text-muted hover:border-turquoise hover:text-main"
                )}
              >
                <div
                  className={cn(
                    "w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0",
                    stockForm.type === "OUT"
                      ? "bg-amber-500 text-white"
                      : "bg-muted/15 text-muted"
                  )}
                >
                  <ArrowUpRight size={16} />
                </div>
                <div>
                  <div className="text-xs font-bold">Xuất kho (-)</div>
                  <div className="text-[10px] opacity-75 font-normal">
                    Giảm số lượng tồn kho
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStockForm((f) => ({
                    ...f,
                    type: "ADJUST",
                    items: f.items.map((row) => {
                      const matched = items.find((it) => it.id === row.itemId);
                      return matched && matched.totalAvailable != null
                        ? { ...row, quantity: String(matched.totalAvailable) }
                        : row;
                    }),
                    reason:
                      f.reason === "Nhập bổ sung văn phòng phẩm vào kho" ||
                      f.reason === "Xuất kho cấp phát văn phòng phẩm"
                        ? "Điều chỉnh kiểm kê tồn kho thực tế"
                        : f.reason || "Điều chỉnh kiểm kê tồn kho thực tế",
                  }));
                }}
                className={cn(
                  "flex items-center gap-2.5 p-2.5 rounded-lg border text-left transition-all",
                  stockForm.type === "ADJUST"
                    ? "bg-sky-50 dark:bg-sky-950/40 border-sky-500 text-sky-800 dark:text-sky-300 ring-2 ring-sky-500/20 font-bold"
                    : "bg-surface border-border text-muted hover:border-turquoise hover:text-main"
                )}
              >
                <div
                  className={cn(
                    "w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0",
                    stockForm.type === "ADJUST"
                      ? "bg-sky-500 text-white"
                      : "bg-muted/15 text-muted"
                  )}
                >
                  <SlidersHorizontal size={15} />
                </div>
                <div>
                  <div className="text-xs font-bold">Điều chỉnh (=)</div>
                  <div className="text-[10px] opacity-75 font-normal">
                    Đặt lại số tồn thực tế
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Lý do / Căn cứ giao dịch */}
          <div>
            <label className="block text-xs font-semibold text-main mb-1">
              Lý do / Căn cứ giao dịch chung
            </label>
            <input
              type="text"
              value={stockForm.reason}
              onChange={(e) =>
                setStockForm((f) => ({ ...f, reason: e.target.value }))
              }
              placeholder={
                stockForm.type === "IN"
                  ? "VD: Nhập lô hàng đợt 2 theo hợp đồng nhà cung cấp..."
                  : stockForm.type === "OUT"
                  ? "VD: Xuất kho cấp phát sự kiện nội bộ / đột xuất..."
                  : "VD: Điều chỉnh kiểm kê thực tế cuối tháng..."
              }
              className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise"
            />
          </div>

          {/* Bảng danh sách các mặt hàng xuất/nhập */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-main">
                Danh sách mặt hàng ({stockForm.items.length}) <span className="text-rose-500">*</span>
              </label>
              <button
                type="button"
                onClick={addStockRow}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md bg-turquoise/10 text-turquoise-ink hover:bg-turquoise/20 transition-colors"
              >
                <Plus size={13} />
                <span>Thêm mặt hàng</span>
              </button>
            </div>

            <div className="border border-border rounded-lg overflow-hidden bg-surface">
              <div className="max-h-[340px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-app/80 sticky top-0 z-10 border-b border-border text-[11px] font-bold text-muted uppercase">
                    <tr>
                      <th className="py-2.5 px-3 w-10 text-center">#</th>
                      <th className="py-2.5 px-3 min-w-[260px]">Văn phòng phẩm</th>
                      <th className="py-2.5 px-3 w-28 text-center">Tồn hiện tại</th>
                      <th className="py-2.5 px-3 w-32 text-center">
                        {stockForm.type === "ADJUST"
                          ? "Tồn mới (=)"
                          : stockForm.type === "IN"
                          ? "Số lượng nhập (+)"
                          : "Số lượng xuất (-)"}
                      </th>
                      <th className="py-2.5 px-3 w-32 text-center">Dự kiến sau GD</th>
                      <th className="py-2.5 px-2 w-10 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {stockForm.items.map((row, idx) => {
                      const currentItem = items.find((it) => it.id === row.itemId);
                      const currentStock = currentItem?.totalAvailable ?? 0;
                      const qty = parseInt(row.quantity, 10) || 0;
                      let projectedStock = currentStock;
                      if (stockForm.type === "IN") projectedStock = currentStock + qty;
                      else if (stockForm.type === "OUT")
                        projectedStock = currentStock - qty;
                      else if (stockForm.type === "ADJUST") projectedStock = qty;

                      const isWarningOut = stockForm.type === "OUT" && qty > currentStock;

                      return (
                        <tr key={row.id} className="hover:bg-muted/5 transition-colors">
                          <td className="py-2.5 px-3 text-center text-muted font-medium">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-3">
                            <select
                              value={row.itemId}
                              onChange={(e) =>
                                updateStockRow(row.id, { itemId: e.target.value })
                              }
                              required
                              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-border bg-surface text-main focus:outline-none focus:border-turquoise"
                            >
                              <option value="">-- Chọn vật phẩm VPP --</option>
                              {items.map((it) => (
                                <option key={it.id} value={it.id}>
                                  {it.code ? `[#${it.code}] ` : ""}
                                  {it.name} ({it.unit}) — Hiện tồn: {it.totalAvailable ?? "0"}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {currentItem ? (
                              <span className="font-semibold text-main tabular-nums">
                                {currentStock}{" "}
                                <span className="text-[10px] text-muted font-normal">
                                  {currentItem.unit}
                                </span>
                              </span>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min={stockForm.type === "ADJUST" ? 0 : 1}
                              required
                              value={row.quantity}
                              onChange={(e) =>
                                updateStockRow(row.id, { quantity: e.target.value })
                              }
                              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-border bg-surface text-main text-center font-bold tabular-nums focus:outline-none focus:border-turquoise"
                              placeholder="1"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {currentItem ? (
                              <div className="flex items-center justify-center gap-1 font-semibold tabular-nums">
                                <span
                                  className={cn(
                                    isWarningOut || (projectedStock <= 0 && stockForm.type === "OUT")
                                      ? "text-rose-600 font-bold"
                                      : stockForm.type === "IN"
                                      ? "text-emerald-700 dark:text-emerald-400 font-bold"
                                      : "text-main"
                                  )}
                                >
                                  {projectedStock}{" "}
                                  <span className="text-[10px] text-muted font-normal">
                                    {currentItem.unit}
                                  </span>
                                </span>
                                {isWarningOut && (
                                  <span title="Số lượng xuất vượt quá tồn kho hiện tại — hệ thống sẽ từ chối giao dịch này">
                                    <AlertCircle size={13} className="text-rose-500 flex-shrink-0" />
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-center">
                            {stockForm.items.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeStockRow(row.id)}
                                className="p-1 text-muted hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded transition-colors"
                                title="Xóa dòng này"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Items table bottom bar */}
              <div className="p-2.5 bg-app/50 border-t border-border flex flex-wrap items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={addStockRow}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border border-dashed border-border text-turquoise-ink hover:border-turquoise hover:bg-turquoise/5 transition-colors"
                >
                  <Plus size={13} />
                  <span>Thêm mặt hàng khác</span>
                </button>
                <div className="text-xs text-muted flex items-center gap-3">
                  <span>
                    Tổng số mặt hàng:{" "}
                    <strong className="text-main">{stockForm.items.length}</strong>
                  </span>
                  <span>
                    Tổng SL:{" "}
                    <strong className="text-main">
                      {stockForm.items.reduce(
                        (sum, r) => sum + (parseInt(r.quantity, 10) || 0),
                        0
                      )}
                    </strong>
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-border">
            <div className="text-xs text-muted hidden sm:block">
              {stockForm.items.length} mặt hàng sẽ được cập nhật trong 1 giao dịch nguyên tử.
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={savingStock}
                onClick={() => setStockModalOpen(false)}
              >
                Hủy
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={savingStock}>
                Ghi nhận giao dịch ({stockForm.items.length})
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Modal xác nhận xóa */}
      <Modal
        open={!!deletingItem}
        onClose={() => {
          if (!deleting) setDeletingItem(null);
        }}
        title="Xác nhận xóa vật phẩm VPP"
      >
        <div className="space-y-4">
          <p className="text-xs text-main">
            Bạn có chắc chắn muốn xóa vật phẩm{" "}
            <strong>{deletingItem?.name}</strong> khỏi danh mục văn phòng phẩm?
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={deleting}
              onClick={() => setDeletingItem(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={deleting}
              onClick={handleConfirmDelete}
              className="bg-rose-600 hover:bg-rose-700"
            >
              Xóa vật phẩm
            </Button>
          </div>
        </div>
      </Modal>
      {/* Modal Cấu hình hạn giao VPP (StationeryConfig) */}
      <Modal
        open={configModalOpen}
        onClose={() => {
          if (!savingConfig) setConfigModalOpen(false);
        }}
        title="Cấu hình Hạn giao Văn phòng phẩm"
      >
        <form onSubmit={handleSaveConfig} className="space-y-4">
          <p className="text-xs text-muted">
            Thiết lập số ngày dự kiến giao hàng tự động tính cho mỗi phiếu VPP mới và hiển thị hướng dẫn khi nhân viên tạo yêu cầu.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="cfg-deadline-stock"
                className="block text-xs font-semibold text-main mb-1"
              >
                Hàng có sẵn trong kho (ngày)
              </label>
              <input
                id="cfg-deadline-stock"
                type="number"
                min={0}
                max={60}
                required
                value={deadlineStockDays}
                onChange={(e) => setDeadlineStockDays(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise"
              />
            </div>
            <div>
              <label
                htmlFor="cfg-deadline-vendor"
                className="block text-xs font-semibold text-main mb-1"
              >
                Đặt mua nhà cung cấp (ngày)
              </label>
              <input
                id="cfg-deadline-vendor"
                type="number"
                min={0}
                max={60}
                required
                value={deadlineVendorDays}
                onChange={(e) => setDeadlineVendorDays(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={savingConfig}
              onClick={() => setConfigModalOpen(false)}
            >
              Đóng
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={savingConfig}
            >
              Lưu cấu hình
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
