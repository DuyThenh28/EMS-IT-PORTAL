"use client";
import Link from "next/link";
import { Fragment, memo, useState, useCallback, useRef, useEffect, useId } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import { useSession } from "next-auth/react";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { cn, formatDateOnly } from "@/lib/utils";
import { Plus, Search, X, Edit2, Trash2, ChevronLeft, ChevronRight, User, ChevronDown, MapPin, GitBranch, AlertTriangle } from "lucide-react";

interface Asset {
  id: string;
  assetTag: string;
  name: string;
  category: "HARDWARE" | "SOFTWARE" | "LICENSE" | "OTHER";
  type: string | null;
  status: "IN_STOCK" | "IN_USE" | "MAINTENANCE" | "RETIRED" | "DISPOSED" | "IN_TRANSIT";
  rfidTag: string | null;
  locationId: string | null;
  location: { id: string; name: string; type: string; address?: string | null } | null;
  assignedTo: { id: string; name: string; email: string } | null;
  assignedDept: { id: string; displayName: string } | null;
  vendor: string | null;
  serialNumber: string | null;
  cost: number | null;
  purchaseDate: string | null;
  warrantyUntil: string | null;
  createdAt: string;
}

type AssetCategory = Asset["category"];
type AssetStatus = Asset["status"];

interface AssetLocation {
  id: string;
  name: string;
  type: string;
  address: string | null;
  businessUnit?: string | null;
}

interface Employee {
  id: string;
  name: string;
  department: string | null;
  jobTitle: string | null;
  businessEmail: string | null;
  businessUnit: string | null;
}

async function fetcher<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: "include" });
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  if (!response.ok) {
    const message = body && typeof body === "object" && "error" in body
      ? String(body.error)
      : text.trim().slice(0, 160) || `HTTP ${response.status}`;
    throw new Error(message);
  }
  return body as T;
}

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  const text = await response.text();
  if (!text.trim()) return `${fallback} (HTTP ${response.status})`;
  try {
    const body = JSON.parse(text) as { error?: unknown; message?: unknown };
    const error = typeof body.error === "string" ? body.error : typeof body.message === "string" ? body.message : null;
    if (error?.trim()) return error.trim();
  } catch {}
  return text.trim().slice(0, 180) || `${fallback} (HTTP ${response.status})`;
}

const STATUS_BADGE: Record<string, string> = {
  IN_STOCK:    "bg-muted/10 text-muted",
  IN_USE:      "bg-emerald-100 text-emerald-700",
  MAINTENANCE: "bg-amber-100 text-amber-700",
  RETIRED:     "bg-orange-100 text-orange-700",
  DISPOSED:    "bg-red-100 text-red-700",
  IN_TRANSIT:  "bg-amber-50 text-amber-600 border border-amber-200",
};

const STATUS_LABELS: Record<string, string> = {
  IN_STOCK:    "Kho / Chưa dùng",
  IN_USE:      "Đang sử dụng",
  MAINTENANCE: "Đang bảo trì",
  RETIRED:     "Ngưng sử dụng",
  DISPOSED:    "Đã thanh lý",
  IN_TRANSIT:  "Đang vận chuyển",
};

const CATEGORY_LABELS: Record<string, string> = {
  HARDWARE: "Phần cứng",
  SOFTWARE: "Phần mềm",
  LICENSE:  "Bản quyền",
  OTHER:    "Khác",
};

const CATEGORY_BADGE: Record<string, string> = {
  HARDWARE: "bg-blue-100 text-blue-700",
  SOFTWARE: "bg-purple-100 text-purple-700",
  LICENSE:  "bg-cyan-100 text-cyan-700",
  OTHER:    "bg-muted/10 text-muted",
};

const CATEGORY_FILTERS = [
  { label: "Tất cả danh mục", value: "" },
  { label: "Phần cứng",       value: "HARDWARE" },
  { label: "Phần mềm",        value: "SOFTWARE" },
  { label: "Bản quyền",       value: "LICENSE" },
  { label: "Khác",            value: "OTHER" },
];

const ASSET_CATEGORIES = ["HARDWARE", "SOFTWARE", "LICENSE", "OTHER"] as const;
const ASSET_STATUSES = ["IN_STOCK", "IN_USE", "IN_TRANSIT", "MAINTENANCE", "RETIRED", "DISPOSED"] as const;

function isAssetCategory(value: string): value is AssetCategory {
  return (ASSET_CATEGORIES as readonly string[]).includes(value);
}

function isAssetStatus(value: string): value is AssetStatus {
  return (ASSET_STATUSES as readonly string[]).includes(value);
}

const STATUS_FILTERS = [
  { label: "Tất cả trạng thái", value: "" },
  { label: "Kho / Chưa dùng",  value: "IN_STOCK" },
  { label: "Đang sử dụng",     value: "IN_USE" },
  { label: "Đang vận chuyển",  value: "IN_TRANSIT" },
  { label: "Đang bảo trì",     value: "MAINTENANCE" },
  { label: "Ngưng sử dụng",    value: "RETIRED" },
  { label: "Đã thanh lý",      value: "DISPOSED" },
];

const PAGE_SIZE = 20;

const defaultForm = {
  assetTag:     "",
  name:         "",
  category:     "HARDWARE" as AssetCategory,
  type:         "",
  serialNumber: "",
  rfidTag:      "",
  status:       "IN_STOCK" as AssetStatus,
  locationId:   "",
  address:      "",
  assignedToId: "",
  vendor:       "",
  cost:         "",
  purchaseDate: "",
  warrantyUntil:"",
};

const inputClass = "w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface text-main placeholder:text-muted outline-none focus:border-[#10CFC9] focus:ring-2 focus:ring-[#10CFC9]/15";

function isWarrantyExpired(date: string | null): boolean {
  if (!date) return false;
  const expiry = new Date(date);
  expiry.setHours(23, 59, 59, 999);
  return expiry < new Date();
}

function parseOptionalCost(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const cost = Number(trimmed);
  if (!Number.isFinite(cost) || cost < 0) {
    throw new Error("Chi phí phải là số hợp lệ không âm.");
  }
  return cost;
}

function parseOptionalDate(value: string, label: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new Error(`${label} không hợp lệ.`);
  }
  const date = new Date(`${trimmed}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== trimmed) {
    throw new Error(`${label} không hợp lệ.`);
  }
  return date.toISOString();
}

function buildBody(form: typeof defaultForm): Record<string, unknown> {
  const body: Record<string, unknown> = {
    assetTag: form.assetTag,
    name:     form.name,
    category: form.category,
    status:   form.status,
  };
  if (form.type)         body.type         = form.type;
  if (form.serialNumber) body.serialNumber = form.serialNumber;
  if (form.rfidTag)      body.rfidTag      = form.rfidTag;
  if (form.locationId) {
    body.locationId = form.locationId;
    body.locationAddress = form.address;
  }
  if (form.assignedToId) body.assignedToId = form.assignedToId;
  if (form.vendor)       body.vendor       = form.vendor;
  const cost = parseOptionalCost(form.cost);
  const purchaseDate = parseOptionalDate(form.purchaseDate, "Ngày mua");
  const warrantyUntil = parseOptionalDate(form.warrantyUntil, "Ngày bảo hành");
  if (cost !== undefined) body.cost = cost;
  if (purchaseDate) body.purchaseDate = purchaseDate;
  if (warrantyUntil) body.warrantyUntil = warrantyUntil;
  return body;
}

const AssetTableRow = memo(function AssetTableRow({
  asset,
  isSelected,
  isAdmin,
  onSelect,
  onEdit,
  onDelete,
}: {
  asset: Asset;
  isSelected: boolean;
  isAdmin: boolean;
  onSelect: (assetId: string) => void;
  onEdit: (asset: Asset) => void;
  onDelete: (asset: Asset) => void;
}) {
  const expired = isWarrantyExpired(asset.warrantyUntil);

  return (
    <tr
      className={cn(
        "transition-colors hover:bg-muted/10",
        isSelected && "bg-[#16315E]/[0.03]"
      )}
    >
      <td headers="asset-col-tag" className="px-4 py-3">
        <button
          type="button"
          aria-expanded={isSelected}
          aria-controls={isSelected ? `asset-detail-panel-${asset.id}` : undefined}
          aria-describedby="asset-detail-panel-help"
          aria-label={`${isSelected ? "Đóng" : "Xem"} chi tiết tài sản ${asset.name} (${asset.assetTag})`}
          onClick={() => onSelect(asset.id)}
          className="inline-flex min-h-[44px] min-w-[112px] items-center rounded text-left text-[12px] font-mono font-medium text-muted hover:text-[#10CFC9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16315E] focus-visible:ring-offset-2"
        >
          {asset.assetTag}
        </button>
      </td>
      <td headers="asset-col-name" className="px-4 py-3">
        <p title={asset.name} className="max-w-[180px] break-words text-[13.5px] font-medium text-main">{asset.name}</p>
        {asset.type && <p className="text-[11px] text-muted">{asset.type}</p>}
      </td>
      <td headers="asset-col-category" className="px-4 py-3">
        <span className={cn("text-[11px] font-semibold px-2 py-0.5 rounded", CATEGORY_BADGE[asset.category])}>
          {CATEGORY_LABELS[asset.category] ?? asset.category}
        </span>
      </td>
      <td headers="asset-col-status" className="px-4 py-3">
        <span className={cn("text-[11px] font-semibold px-2 py-0.5 rounded", STATUS_BADGE[asset.status])}>
          {STATUS_LABELS[asset.status] ?? asset.status}
        </span>
      </td>
      <td headers="asset-col-rfid" className="px-4 py-3">
        {asset.rfidTag
          ? <span className="text-[11px] font-mono text-[#10CFC9] bg-[#10CFC9]/8 px-1.5 py-0.5 rounded">{asset.rfidTag}</span>
          : <span className="text-main text-[12px]">—</span>
        }
      </td>
      <td headers="asset-col-location" title={asset.location?.name ?? undefined} className="max-w-[110px] break-words px-4 py-3 text-[13px] text-muted">
        {asset.location?.name ?? <span className="text-main">—</span>}
      </td>
      <td headers="asset-col-assignee" title={asset.assignedTo?.name ?? undefined} className="max-w-[110px] break-words px-4 py-3 text-[13px] text-muted">
        {asset.assignedTo?.name ?? <span className="text-main">—</span>}
      </td>
      <td headers="asset-col-warranty" className="px-4 py-3">
        {asset.warrantyUntil ? (
          <span className={cn("inline-flex items-center gap-1 text-[12px] tabular-nums", expired ? "text-red-700 font-semibold" : "text-muted")}>
            {expired && <AlertTriangle size={13} aria-hidden="true" />}
            {expired ? "Hết hạn - " : ""}{formatDateOnly(asset.warrantyUntil)}
          </span>
        ) : (
          <span className="text-main text-[12px]">—</span>
        )}
      </td>
      {isAdmin && (
        <td headers="asset-col-actions" className="px-2 py-3" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={`Sửa tài sản ${asset.name}`}
              onClick={() => onEdit(asset)}
              className="inline-flex h-12 w-12 items-center justify-center rounded text-muted hover:text-[#10CFC9] hover:bg-muted/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1F3B] focus-visible:ring-offset-4"
              title="Sửa"
            >
              <Edit2 size={13} />
            </button>
            <button
              type="button"
              aria-label={`Xóa tài sản ${asset.name}`}
              onClick={() => onDelete(asset)}
              className="inline-flex h-12 w-12 items-center justify-center rounded text-muted hover:text-red-500 hover:bg-red-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1F3B] focus-visible:ring-offset-4"
              title="Xoá"
            >
              <Trash2 size={13} />
            </button>
          </div>
        </td>
      )}
    </tr>
  );
});

export default function AssetsPage() {
  const { data: session } = useSession();
  const comboboxIdPrefix = useId().replace(/:/g, "");
  const userRole = (session?.user as any)?.role;
  const isAdmin = userRole === "ADMIN" || userRole === "IT";
  const canViewRelationshipMap = userRole === "ADMIN" || userRole === "IT";

  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter,   setStatusFilter]   = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [search,         setSearch]         = useState("");
  const [page,           setPage]           = useState(1);
  const [selectedId,     setSelectedId]     = useState<string | null>(null);
  const [createOpen,     setCreateOpen]     = useState(false);
  const [editTarget,     setEditTarget]     = useState<Asset | null>(null);
  const [deleteTarget,   setDeleteTarget]   = useState<Asset | null>(null);
  const [form,           setForm]           = useState(defaultForm);
  const [empSearch,        setEmpSearch]        = useState("");
  const [empSearchDebounced, setEmpSearchDebounced] = useState("");
  const [empDropdownOpen,  setEmpDropdownOpen]  = useState(false);
  const [empActiveIndex,   setEmpActiveIndex]   = useState(-1);
  const [selectedEmpObj,   setSelectedEmpObj]   = useState<Employee | null>(null);
  const empComboRef = useRef<HTMLDivElement>(null);

  const [locSearch,        setLocSearch]        = useState("");
  const [locDropdownOpen,  setLocDropdownOpen]  = useState(false);
  const [locActiveIndex,   setLocActiveIndex]   = useState(-1);
  const locComboRef = useRef<HTMLDivElement>(null);

  const [saving,           setSaving]           = useState(false);
  const [deleting,       setDeleting]       = useState(false);
  const saveSeqRef = useRef(0);
  const modalContextRef = useRef<string | null>(null);
  const { toast } = useToast();

  const params = new URLSearchParams();
  if (categoryFilter) params.set("category", categoryFilter);
  if (statusFilter)   params.set("status", statusFilter);
  if (locationFilter) params.set("locationId", locationFilter);
  if (search.trim())  params.set("q", search.trim());
  params.set("page",  String(page));
  params.set("limit", String(PAGE_SIZE));
  const url = `/api/assets?${params}`;
  const assetListKeyRef = useRef(url);

  const { data, isLoading } = useSWR<{ data: Asset[]; total: number; page: number; limit: number }>(url, fetcher);
  const assets   = data?.data  ?? [];
  const rawTotal = Number(data?.total ?? 0);
  const total = Number.isFinite(rawTotal) ? Math.max(0, rawTotal) : 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const selected = assets.find((a) => a.id === selectedId) ?? null;

  const { data: locationsData, mutate: mutateLocations } = useSWR<{ data: AssetLocation[] }>("/api/assets/locations", fetcher);
  const locations = locationsData?.data ?? [];

  const empUrl = `/api/assets/employees?limit=100${empSearchDebounced ? `&q=${encodeURIComponent(empSearchDebounced)}` : ""}`;
  const { data: empData, isLoading: empLoading, error: empError } = useSWR<{ data: Employee[] }>(createOpen || !!editTarget ? empUrl : null, fetcher);
  const employees = Array.isArray(empData?.data) ? empData.data : [];

  const setField = useCallback(<K extends keyof typeof defaultForm>(k: K, v: (typeof defaultForm)[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
  }, []);

  // Debounce employee search
  useEffect(() => {
    const t = setTimeout(() => setEmpSearchDebounced(empSearch), 300);
    return () => clearTimeout(t);
  }, [empSearch]);

  // Click-outside closes employee dropdown
  useEffect(() => {
    if (!empDropdownOpen) return;
    function handler(e: PointerEvent) {
      if (empComboRef.current && !empComboRef.current.contains(e.target as Node)) {
        setEmpDropdownOpen(false);
      }
    }
    document.addEventListener("pointerdown", handler);
    return () => document.removeEventListener("pointerdown", handler);
  }, [empDropdownOpen]);

  // Click-outside closes location dropdown
  useEffect(() => {
    if (!locDropdownOpen) return;
    function handler(e: PointerEvent) {
      if (locComboRef.current && !locComboRef.current.contains(e.target as Node)) {
        setLocDropdownOpen(false);
      }
    }
    document.addEventListener("pointerdown", handler);
    return () => document.removeEventListener("pointerdown", handler);
  }, [locDropdownOpen]);

  const filteredLocations = locations.filter((l) =>
    l.name.toLowerCase().includes(locSearch.toLowerCase())
  );
  const locOptionCount = 1 + filteredLocations.length;
  const locListboxId = `${comboboxIdPrefix}-loc-listbox`;
  const locHelpId = `${comboboxIdPrefix}-loc-combobox-help`;
  const locEmptyStatusId = `${comboboxIdPrefix}-loc-empty-status`;
  const locOptionId = (index: number) => `${comboboxIdPrefix}-loc-opt-${index}`;
  const locComboboxDescribedBy = locDropdownOpen && filteredLocations.length === 0
    ? `${locHelpId} ${locEmptyStatusId}`
    : locHelpId;
  const empListboxId = `${comboboxIdPrefix}-emp-listbox`;
  const empHelpId = `${comboboxIdPrefix}-emp-combobox-help`;
  const empLoadingStatusId = `${comboboxIdPrefix}-emp-loading-status`;
  const empErrorStatusId = `${comboboxIdPrefix}-emp-error-status`;
  const empEmptyStatusId = `${comboboxIdPrefix}-emp-empty-status`;
  const empOptionId = (index: number) => `${comboboxIdPrefix}-emp-opt-${index}`;
  const empOptionCount = 1 + (!empLoading && !empError ? employees.length : 0);
  const empComboboxDescribedBy = empDropdownOpen && empLoading
    ? `${empHelpId} ${empLoadingStatusId}`
    : empDropdownOpen && empError
      ? `${empHelpId} ${empErrorStatusId}`
      : empDropdownOpen && !empLoading && !empError && employees.length === 0
        ? `${empHelpId} ${empEmptyStatusId}`
        : empHelpId;

  useEffect(() => {
    if (!locDropdownOpen) return;
    const maxIndex = locOptionCount - 1;
    setLocActiveIndex((index) => (index < 0 || index > maxIndex ? -1 : index));
  }, [locDropdownOpen, locOptionCount]);

  useEffect(() => {
    if (!empDropdownOpen) return;
    const maxIndex = empOptionCount - 1;
    setEmpActiveIndex((index) => (index < 0 || index > maxIndex ? -1 : index));
  }, [empDropdownOpen, empOptionCount]);

  useEffect(() => {
    assetListKeyRef.current = url;
  }, [url]);

  useEffect(() => {
    modalContextRef.current = createOpen ? "create" : editTarget ? `edit:${editTarget.id}` : null;
  }, [createOpen, editTarget]);

  const revalidateAssetLists = useCallback(async (submittedKey: string, includeLocations = false) => {
    const currentKey = assetListKeyRef.current;
    const tasks: Promise<unknown>[] = [globalMutate(submittedKey)];
    if (currentKey !== submittedKey) tasks.push(globalMutate(currentKey));
    if (includeLocations) tasks.push(mutateLocations());
    await Promise.all(tasks);
  }, [mutateLocations]);

  function businessUnitLabel(value?: string | null) {
    const normalized = String(value ?? "").trim().toUpperCase();
    return normalized === "UNC" || normalized === "CTD" ? normalized : null;
  }

  function openCreate() {
    if (saving) return;
    setForm(defaultForm);
    setEmpSearch("");
    setEmpSearchDebounced("");
    setEmpDropdownOpen(false);
    setEmpActiveIndex(-1);
    setSelectedEmpObj(null);
    setLocSearch("");
    setLocDropdownOpen(false);
    setLocActiveIndex(-1);
    setCreateOpen(true);
  }

  const openEdit = useCallback((a: Asset) => {
    if (saving) return;
    setForm({
      assetTag:     a.assetTag,
      name:         a.name,
      category:     a.category,
      type:         a.type ?? "",
      serialNumber: a.serialNumber ?? "",
      rfidTag:      a.rfidTag ?? "",
      status:       a.status,
      locationId:   a.locationId ?? "",
      address:      a.location?.address ?? "",
      assignedToId: a.assignedTo?.id ?? "",
      vendor:       a.vendor ?? "",
      cost:         a.cost != null ? String(a.cost) : "",
      purchaseDate:  a.purchaseDate  ? a.purchaseDate.slice(0, 10)  : "",
      warrantyUntil: a.warrantyUntil ? a.warrantyUntil.slice(0, 10) : "",
    });
    setEmpSearch("");
    setEmpSearchDebounced("");
    setEmpDropdownOpen(false);
    setEmpActiveIndex(-1);
    setLocSearch("");
    setLocDropdownOpen(false);
    setLocActiveIndex(-1);
    // Seed selectedEmpObj from assignedTo so chip shows name even if not in search results
    setSelectedEmpObj(a.assignedTo ? {
      id: a.assignedTo.id,
      name: a.assignedTo.name,
      department: null,
      jobTitle: null,
      businessEmail: a.assignedTo.email,
      businessUnit: null,
    } : null);
    setEditTarget(a);
  }, [saving]);

  const toggleSelectedAsset = useCallback((assetId: string) => {
    setSelectedId((current) => current === assetId ? null : assetId);
  }, []);

  function resetPage() { setPage(1); setSelectedId(null); }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    const saveSeq = ++saveSeqRef.current;
    const submitContext = modalContextRef.current;
    const isEdit = !!editTarget;
    const submittedKey = url;
    try {
      const res = await fetch(
        isEdit ? `/api/assets/${editTarget!.id}` : "/api/assets",
        {
          method:  isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(buildBody(form)),
        }
      );
      if (!res.ok) throw new Error(await readErrorMessage(res, isEdit ? "Lỗi cập nhật asset" : "Lỗi thêm asset"));
      await revalidateAssetLists(submittedKey, true);
      if (saveSeqRef.current === saveSeq && modalContextRef.current === submitContext) {
        toast(isEdit ? "Đã cập nhật asset." : "Đã thêm asset mới.", "success");
        setCreateOpen(false);
        setEditTarget(null);
      }
    } catch (err) {
      if (saveSeqRef.current === saveSeq && modalContextRef.current === submitContext) {
        toast(err instanceof Error ? err.message : "Lỗi", "error");
      }
    } finally {
      if (saveSeqRef.current === saveSeq) setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    const submittedKey = url;
    try {
      const res = await fetch(`/api/assets/${deleteTarget.id}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error(await readErrorMessage(res, "Lỗi xoá asset"));
      toast("Đã xoá asset.", "success");
      if (selectedId === deleteTarget.id) setSelectedId(null);
      setDeleteTarget(null);
      await revalidateAssetLists(submittedKey);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi xoá", "error");
    } finally {
      setDeleting(false);
    }
  }

  const formModal = (createOpen || !!editTarget) ? (
    <Modal
      open={createOpen || !!editTarget}
      onClose={() => { setCreateOpen(false); setEditTarget(null); }}
      title={editTarget ? `Sửa: ${editTarget.name}` : "Thêm Asset mới"}
    >
      <form onSubmit={handleSave} className="flex flex-col gap-3 max-h-[70vh] overflow-y-auto pr-1">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="asset-form-tag" className="block text-[11px] font-semibold text-muted mb-1">Asset Tag (bắt buộc)</label>
            <input id="asset-form-tag" type="text" required aria-required="true" value={form.assetTag} onChange={(e) => setField("assetTag", e.target.value)} placeholder="HW-00123" className={inputClass} />
          </div>
          <div>
            <label htmlFor="asset-form-name" className="block text-[11px] font-semibold text-muted mb-1">Tên (bắt buộc)</label>
            <input id="asset-form-name" type="text" required aria-required="true" value={form.name} onChange={(e) => setField("name", e.target.value)} placeholder="Dell Latitude 5520" className={inputClass} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="asset-form-category" className="block text-[11px] font-semibold text-muted mb-1">Danh mục (bắt buộc)</label>
            <select
              id="asset-form-category"
              required
              aria-required="true"
              value={form.category}
              onChange={(e) => {
                if (isAssetCategory(e.target.value)) setField("category", e.target.value);
              }}
              className={inputClass}
            >
              <option value="HARDWARE">Phần cứng</option>
              <option value="SOFTWARE">Phần mềm</option>
              <option value="LICENSE">Bản quyền</option>
              <option value="OTHER">Khác</option>
            </select>
          </div>
          <div>
            <label htmlFor="asset-form-type" className="block text-[11px] font-semibold text-muted mb-1">Loại</label>
            <input id="asset-form-type" type="text" value={form.type} onChange={(e) => setField("type", e.target.value)} placeholder="Laptop, Server, v.v." className={inputClass} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="asset-form-serial" className="block text-[11px] font-semibold text-muted mb-1">Số serial</label>
            <input id="asset-form-serial" type="text" value={form.serialNumber} onChange={(e) => setField("serialNumber", e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="asset-form-status" className="block text-[11px] font-semibold text-muted mb-1">Trạng thái (bắt buộc)</label>
            <select
              id="asset-form-status"
              required
              aria-required="true"
              value={form.status}
              onChange={(e) => {
                if (isAssetStatus(e.target.value)) setField("status", e.target.value);
              }}
              className={inputClass}
            >
              <option value="IN_STOCK">Kho / Chưa dùng</option>
              <option value="IN_USE">Đang sử dụng</option>
              <option value="IN_TRANSIT">Đang vận chuyển</option>
              <option value="MAINTENANCE">Đang bảo trì</option>
              <option value="RETIRED">Ngưng sử dụng</option>
              <option value="DISPOSED">Đã thanh lý</option>
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="asset-form-rfid" className="block text-[11px] font-semibold text-muted mb-1">RFID Tag</label>
            <input id="asset-form-rfid" type="text" value={form.rfidTag} onChange={(e) => setField("rfidTag", e.target.value)} placeholder="EPC / UID..." className={cn(inputClass, "font-mono")} />
          </div>
          <div>
            <label htmlFor={form.locationId ? "asset-form-location-display" : "asset-form-location"} className="block text-[11px] font-semibold text-muted mb-1">Đơn vị / địa điểm</label>
            {form.locationId ? (
              /* Selected chip */
              (() => {
                const chipLoc = locations.find((l) => l.id === form.locationId);
                const locBu = businessUnitLabel(chipLoc?.businessUnit);
                return (
                  <div className="flex items-center gap-2 px-3 py-2 border border-[#10CFC9] rounded-lg bg-[#10CFC9]/5">
                    <MapPin size={13} className="text-[#10CFC9] flex-shrink-0" />
                    <button
                      type="button"
                      id="asset-form-location-display"
                      aria-describedby="asset-form-location-selected-help"
                      aria-label={`Đơn vị: ${chipLoc?.name ?? form.locationId}`}
                      onClick={() => { setField("locationId", ""); setField("address", ""); setLocSearch(""); setLocDropdownOpen(false); setLocActiveIndex(-1); }}
                      onKeyDown={(event) => {
                        if (event.key === "Backspace" || event.key === "Delete" || event.key === "Enter" || event.key === " " || event.code === "Space") {
                          event.preventDefault();
                          setField("locationId", ""); setField("address", ""); setLocSearch(""); setLocDropdownOpen(false); setLocActiveIndex(-1);
                        }
                      }}
                      className="min-w-0 flex-1 rounded bg-transparent text-left text-[13px] font-medium text-main outline-none focus-visible:ring-2 focus-visible:ring-[#0B1F3B] focus-visible:ring-offset-2"
                    >
                      {chipLoc?.name ?? form.locationId}
                    </button>
                    <span id="asset-form-location-selected-help" className="sr-only">Đơn vị đã chọn. Nhấn Delete hoặc nút xoá để bỏ chọn đơn vị.</span>
                    {locBu && (
                      <span className={cn(
                        "text-[10px] font-bold px-1.5 py-0.5 rounded flex-shrink-0",
                        locBu === "UNC" ? "bg-purple-100 text-purple-700" : "bg-blue-100 text-blue-700"
                      )} aria-label={`Business unit ${locBu}`} title={`Business unit ${locBu}`}>
                        {locBu}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => { setField("locationId", ""); setField("address", ""); setLocSearch(""); setLocDropdownOpen(false); setLocActiveIndex(-1); }}
                      className="ml-2 inline-flex h-12 w-12 flex-shrink-0 items-center justify-center rounded text-muted hover:bg-red-50 hover:text-red-500 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1F3B] focus-visible:ring-offset-4"
                      aria-label="Xoá đơn vị đã chọn"
                    >
                      <X size={13} />
                    </button>
                  </div>
                );
              })()
            ) : (
              /* Search input + dropdown with keyboard navigation */
              <div className="relative" ref={locComboRef}>
                <div className="relative">
                  <input
                    id="asset-form-location"
                    type="text"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-haspopup="listbox"
                    aria-expanded={locDropdownOpen}
                    aria-controls={locDropdownOpen ? locListboxId : undefined}
                    aria-describedby={locComboboxDescribedBy}
                    aria-activedescendant={locDropdownOpen && locActiveIndex >= 0 ? locOptionId(locActiveIndex) : undefined}
                    placeholder="Tìm đơn vị / phòng ban / công trường..."
                    value={locSearch}
                    onChange={(e) => { setLocSearch(e.target.value); setLocDropdownOpen(true); setLocActiveIndex(-1); }}
                    onFocus={() => setLocDropdownOpen(true)}
                    onKeyDown={(e) => {
                      const navigable = filteredLocations.length > 0 ? filteredLocations.length + 1 : 1; // 1 "chưa xác định" + filtered items
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setLocActiveIndex((i) => (i + 1) % navigable);
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setLocActiveIndex((i) => (i - 1 + navigable) % navigable);
                      } else if (e.key === "Enter" && locDropdownOpen) {
                        e.preventDefault();
                        const selectedIndex = locActiveIndex >= 0 ? locActiveIndex : (filteredLocations.length > 0 ? 1 : 0);
                        if (selectedIndex === 0) {
                          setField("locationId", ""); setField("address", ""); setLocDropdownOpen(false);
                        } else if (selectedIndex > 0) {
                          const loc = filteredLocations[selectedIndex - 1];
                          if (loc) { setField("locationId", loc.id); setLocDropdownOpen(false); setLocSearch(""); }
                        }
                      } else if (e.key === "Escape") {
                        setLocDropdownOpen(false);
                      }
                    }}
                    className={inputClass}
                  />
                  <span id={locHelpId} className="sr-only">Nhập để tìm đơn vị, dùng phím mũi tên để chọn trong danh sách.</span>
                  <ChevronDown size={13} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                </div>
                {locDropdownOpen && (
                  <div className="absolute z-50 top-full left-0 right-0 mt-1 overflow-hidden rounded-lg border border-border bg-surface shadow-xl">
                    <ul id={locListboxId} role="listbox" className="max-h-60 overflow-y-auto">
                    <li
                      role="option"
                      id={locOptionId(0)}
                      aria-selected={!form.locationId}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => { setField("locationId", ""); setField("address", ""); setLocDropdownOpen(false); }}
                      className={cn(
                        "px-3 py-2 cursor-pointer transition-colors text-[13px] font-semibold text-muted border-b border-border",
                        locActiveIndex === 0 ? "bg-muted/15" : "hover:bg-muted/10"
                      )}
                    >
                      — Chưa xác định —
                    </li>
                    {filteredLocations.map((loc, idx) => {
                      const optIdx = idx + 1;
                      const locBu = businessUnitLabel(loc.businessUnit);
                      return (
                        <li
                          key={loc.id}
                          role="option"
                          id={locOptionId(optIdx)}
                          aria-selected={form.locationId === loc.id}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => { setField("locationId", loc.id); setField("address", loc.address ?? ""); setLocDropdownOpen(false); setLocSearch(""); }}
                          className={cn(
                            "px-3 py-2.5 cursor-pointer transition-colors flex items-start gap-2 border-b border-border last:border-0",
                            locActiveIndex === optIdx ? "bg-muted/15" : "hover:bg-muted/10"
                          )}
                        >
                          <MapPin size={13} className="text-muted flex-shrink-0 mt-0.5" />
                          <span className="flex-1 min-w-0">
                            <span className="text-[13px] font-medium text-main break-words whitespace-normal block leading-tight">{loc.name}</span>
                            {loc.address && <span className="text-[11px] text-muted break-words whitespace-normal block mt-0.5">{loc.address}</span>}
                          </span>
                          {locBu && (
                            <span className={cn(
                              "text-[10px] font-bold px-1.5 py-0.5 rounded flex-shrink-0 mt-0.5",
                              locBu === "UNC" ? "bg-purple-100 text-purple-700" : "bg-blue-100 text-blue-700"
                            )} aria-label={`Business unit ${locBu}`} title={`Business unit ${locBu}`}>
                              {locBu}
                            </span>
                          )}
                        </li>
                      );
                    })}
                    {filteredLocations.length === 0 && (
                      <li role="presentation" className="border-t border-border px-3 py-3 text-center text-[12px] text-muted">
                        <span id={locEmptyStatusId} role="status">Không tìm thấy đơn vị phù hợp</span>
                      </li>
                    )}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        {/* Address field for selected location */}
        {form.locationId && (
          <div>
            <label htmlFor="asset-form-address" className="block text-[11px] font-semibold text-muted mb-1">
              Địa chỉ đơn vị {form.address ? "(Đã tự động điền)" : "(Chưa có - nhập để tự động lưu)"}
            </label>
            <input
              id="asset-form-address"
              type="text"
              value={form.address}
              onChange={(e) => setField("address", e.target.value)}
              placeholder="Nhập địa chỉ đơn vị (ví dụ: Tòa nhà CTD, 236 Điện Biên Phủ...)"
              className={inputClass}
            />
          </div>
        )}
        {/* Employee assignment — combobox */}
        <div>
          <label htmlFor={form.assignedToId ? "asset-form-employee-display" : "asset-form-employee"} className="block text-[11px] font-semibold text-muted mb-1">Gán cho nhân viên</label>
          {form.assignedToId ? (
            /* Selected chip — uses selectedEmpObj so edit mode always shows name */
            (() => {
              const chipEmp = employees.find((e) => e.id === form.assignedToId) ?? selectedEmpObj;
              const chipBu = businessUnitLabel(chipEmp?.businessUnit);
              return (
                <div className="flex items-center gap-2 px-3 py-2 border border-[#10CFC9] rounded-lg bg-[#10CFC9]/5">
                  <User size={13} className="text-[#10CFC9] flex-shrink-0" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <button
                      type="button"
                      id="asset-form-employee-display"
                      aria-describedby="asset-form-employee-selected-help"
                      aria-label={`Gán cho nhân viên: ${chipEmp?.name ?? form.assignedToId}`}
                      onClick={() => { setField("assignedToId", ""); setEmpSearch(""); setSelectedEmpObj(null); setEmpDropdownOpen(false); setEmpActiveIndex(-1); }}
                      onKeyDown={(event) => {
                        if (event.key === "Backspace" || event.key === "Delete" || event.key === "Enter" || event.key === " " || event.code === "Space") {
                          event.preventDefault();
                          setField("assignedToId", ""); setEmpSearch(""); setSelectedEmpObj(null); setEmpDropdownOpen(false); setEmpActiveIndex(-1);
                        }
                      }}
                      className="min-w-0 rounded bg-transparent text-left text-[13px] font-medium text-main outline-none focus-visible:ring-2 focus-visible:ring-[#0B1F3B] focus-visible:ring-offset-2"
                    >
                      {chipEmp?.name ?? form.assignedToId}
                    </button>
                    <span id="asset-form-employee-selected-help" className="sr-only">Nhân viên đã chọn. Nhấn Delete hoặc nút xoá để bỏ gán nhân viên.</span>
                    {chipEmp?.department && <span className="text-[11px] text-muted font-normal">· {chipEmp.department}</span>}
                  </span>
                  {chipBu && (
                    <span className={cn(
                      "text-[10px] font-bold px-1.5 py-0.5 rounded flex-shrink-0",
                      chipBu === "UNC" ? "bg-purple-100 text-purple-700" : "bg-blue-100 text-blue-700"
                    )} aria-label={`Business unit ${chipBu}`} title={`Business unit ${chipBu}`}>
                      {chipBu}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => { setField("assignedToId", ""); setEmpSearch(""); setSelectedEmpObj(null); setEmpDropdownOpen(false); setEmpActiveIndex(-1); }}
                    className="ml-2 inline-flex h-12 w-12 flex-shrink-0 items-center justify-center rounded text-muted hover:bg-red-50 hover:text-red-500 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1F3B] focus-visible:ring-offset-4"
                    aria-label="Xoá nhân viên đã chọn"
                  >
                    <X size={13} />
                  </button>
                </div>
              );
            })()
          ) : (
            /* Search input + dropdown with keyboard navigation */
            <div className="relative" ref={empComboRef}>
              <div className="relative">
                <input
                  id="asset-form-employee"
                  type="text"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-haspopup="listbox"
                  aria-expanded={empDropdownOpen}
                  aria-controls={empDropdownOpen ? empListboxId : undefined}
                  aria-describedby={empComboboxDescribedBy}
                  aria-invalid={empError ? "true" : undefined}
                  aria-errormessage={empError ? empErrorStatusId : undefined}
                  aria-activedescendant={empDropdownOpen && empActiveIndex >= 0 ? empOptionId(empActiveIndex) : undefined}
                  placeholder="Tìm tên / email nhân viên..."
                  value={empSearch}
                  onChange={(e) => { setEmpSearch(e.target.value); setEmpDropdownOpen(true); setEmpActiveIndex(-1); }}
                  onFocus={() => setEmpDropdownOpen(true)}
                  onKeyDown={(e) => {
                    // Only navigate through actually rendered options (1 "không gán" + real employees when loaded)
                    const navigable = empLoading || empError ? 1 : employees.length + 1;
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setEmpActiveIndex((i) => (i + 1) % navigable);
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setEmpActiveIndex((i) => (i - 1 + navigable) % navigable);
                    } else if (e.key === "Enter" && empDropdownOpen) {
                      e.preventDefault();
                      const selectedIndex = empActiveIndex >= 0 ? empActiveIndex : (!empLoading && !empError && employees.length > 0 ? 1 : 0);
                      if (selectedIndex === 0) {
                        setField("assignedToId", ""); setEmpDropdownOpen(false); setSelectedEmpObj(null);
                      } else if (selectedIndex > 0 && !empLoading && !empError) {
                        const emp = employees[selectedIndex - 1];
                        if (emp) { setField("assignedToId", emp.id); setSelectedEmpObj(emp); setEmpDropdownOpen(false); setEmpSearch(""); }
                      }
                    } else if (e.key === "Escape") {
                      setEmpDropdownOpen(false);
                    }
                  }}
                  className={inputClass}
                />
                <span id={empHelpId} className="sr-only">Nhập để tìm nhân viên, dùng phím mũi tên để chọn trong danh sách.</span>
                <ChevronDown size={13} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
              </div>
              {empDropdownOpen && (
                <div className="absolute z-50 top-full left-0 right-0 mt-1 overflow-hidden rounded-lg border border-border bg-surface shadow-lg">
                  <ul id={empListboxId} role="listbox" className="max-h-44 overflow-y-auto">
                  <li
                    role="option"
                    id={empOptionId(0)}
                    aria-selected={!form.assignedToId}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => { setField("assignedToId", ""); setEmpDropdownOpen(false); setSelectedEmpObj(null); }}
                    className={cn(
                      "px-3 py-2 text-[13px] text-main cursor-pointer transition-colors",
                      empActiveIndex === 0 ? "bg-muted/15" : "hover:bg-muted/10"
                    )}
                  >
                    — Không gán —
                  </li>
                  {!empLoading && !empError && employees.map((emp, idx) => {
                    const optIdx = idx + 1;
                    const empBu = businessUnitLabel(emp.businessUnit);
                    return (
                      <li
                        key={emp.id}
                        role="option"
                        id={empOptionId(optIdx)}
                        aria-selected={form.assignedToId === emp.id}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => { setField("assignedToId", emp.id); setSelectedEmpObj(emp); setEmpDropdownOpen(false); setEmpSearch(""); }}
                        className={cn(
                          "px-3 py-2 cursor-pointer transition-colors flex items-center gap-2",
                          empActiveIndex === optIdx ? "bg-muted/15" : "hover:bg-muted/10"
                        )}
                      >
                        <User size={13} className="text-muted flex-shrink-0" />
                        <span className="flex-1 min-w-0">
                          <span className="block break-words text-[13px] font-medium text-main">{emp.name}</span>
                          {emp.department && <span className="text-[11px] text-muted">{emp.department}</span>}
                        </span>
                        {empBu && (
                          <span className={cn(
                            "text-[10px] font-bold px-1.5 py-0.5 rounded flex-shrink-0",
                            empBu === "UNC" ? "bg-purple-100 text-purple-700" : "bg-blue-100 text-blue-700"
                          )} aria-label={`Business unit ${empBu}`} title={`Business unit ${empBu}`}>
                            {empBu}
                          </span>
                        )}
                      </li>
                    );
                  })}
                  {empLoading && (
                    <li role="presentation" className="border-t border-border px-3 py-3 text-center text-[12px] text-muted">
                      <span id={empLoadingStatusId} role="status">Đang tải...</span>
                    </li>
                  )}
                  {empError && !empLoading && (
                    <li role="presentation" className="border-t border-border px-3 py-3 text-center text-[12px] text-red-600">
                      <span id={empErrorStatusId} role="status">Lỗi tải danh sách nhân viên</span>
                    </li>
                  )}
                  {!empLoading && !empError && employees.length === 0 && (
                    <li role="presentation" className="border-t border-border px-3 py-3 text-center text-[12px] text-muted">
                      <span id={empEmptyStatusId} role="status">Không tìm thấy nhân viên</span>
                    </li>
                  )}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="asset-form-vendor" className="block text-[11px] font-semibold text-muted mb-1">Nhà cung cấp</label>
            <input id="asset-form-vendor" type="text" value={form.vendor} onChange={(e) => setField("vendor", e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="asset-form-cost" className="block text-[11px] font-semibold text-muted mb-1">Chi phí (VND)</label>
            <input id="asset-form-cost" type="number" min="0" value={form.cost} onChange={(e) => setField("cost", e.target.value)} className={inputClass} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="asset-form-purchase-date" className="block text-[11px] font-semibold text-muted mb-1">Ngày mua</label>
            <input id="asset-form-purchase-date" type="date" value={form.purchaseDate} onChange={(e) => setField("purchaseDate", e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="asset-form-warranty" className="block text-[11px] font-semibold text-muted mb-1">Bảo hành đến</label>
            <input id="asset-form-warranty" type="date" value={form.warrantyUntil} onChange={(e) => setField("warrantyUntil", e.target.value)} className={inputClass} />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" size="sm" type="button" onClick={() => { setCreateOpen(false); setEditTarget(null); }}>Huỷ</Button>
          <Button variant="primary" size="sm" type="submit" loading={saving}>{editTarget ? "Lưu thay đổi" : "Thêm Asset"}</Button>
        </div>
      </form>
    </Modal>
  ) : null;

  return (
    <div className="flex flex-col h-full">
      <TopBar title="CMDB / Quản lý Tài sản">
        {isAdmin && (
          <Button variant="primary" size="sm" onClick={openCreate}>
            <Plus size={13} className="mr-1" /> Thêm Asset
          </Button>
        )}
      </TopBar>
      <h1 className="sr-only">Quản lý tài sản</h1>

      <div className="flex flex-1 overflow-hidden">
        {/* Main list pane */}
        <div className={cn(
          "flex flex-col overflow-hidden flex-shrink-0",
          selected ? "hidden md:flex md:w-[60%]" : "flex-1"
        )}>
          {/* Filters bar */}
          <div className="px-4 py-2.5 border-b border-border bg-surface flex flex-wrap gap-2 items-center">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
              <input
                type="text"
                aria-label="Tìm kiếm tài sản"
                placeholder="Tìm tên, tag, RFID, serial..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); resetPage(); }}
                className="pl-8 pr-11 py-1.5 text-[13px] border border-border rounded-md bg-surface text-main placeholder:text-muted focus:ring-2 focus:ring-[#10CFC9]/30 focus:border-[#10CFC9] outline-none w-52 transition-all"
              />
              {search && (
                <button type="button" aria-label="Xóa từ khóa tìm kiếm tài sản" onClick={() => { setSearch(""); resetPage(); }} className="absolute right-0 top-1/2 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded text-muted hover:text-main focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10CFC9] focus-visible:ring-offset-2">
                  <X size={12} />
                </button>
              )}
            </div>
            <select aria-label="Lọc theo danh mục" value={categoryFilter} onChange={(e) => { setCategoryFilter(e.target.value); resetPage(); }}
              className="px-2 py-1.5 text-[13px] border border-border rounded-md bg-surface text-main outline-none focus:border-[#10CFC9]">
              {CATEGORY_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
            <select aria-label="Lọc theo trạng thái" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); resetPage(); }}
              className="px-2 py-1.5 text-[13px] border border-border rounded-md bg-surface text-main outline-none focus:border-[#10CFC9]">
              {STATUS_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
            {locations.length > 0 && (
              <select aria-label="Lọc theo đơn vị" value={locationFilter} onChange={(e) => { setLocationFilter(e.target.value); resetPage(); }}
                className="px-2 py-1.5 text-[13px] border border-border rounded-md bg-surface text-main outline-none focus:border-[#10CFC9]">
                <option value="">Tất cả đơn vị</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            )}
            {total > 0 && (
              <span role="status" aria-live="polite" aria-atomic="true" className="ml-auto text-[12px] text-muted tabular-nums">{total} tài sản</span>
            )}
          </div>

          {/* Table */}
          <div className="flex-1 overflow-auto bg-surface">
            <span id="asset-detail-panel-help" className="sr-only">Chi tiết tài sản sẽ hiển thị trong panel bên phải bảng.</span>
            {isLoading ? (
              <div className="flex justify-center py-16"><Spinner /></div>
            ) : assets.length === 0 ? (
              <EmptyState title="Không có asset nào" description="Thay đổi bộ lọc hoặc thêm asset mới." />
            ) : (
              <table className="w-full text-left">
                <caption className="px-4 py-2 text-left text-[12px] font-semibold text-main">Danh sách tài sản</caption>
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-border bg-app backdrop-blur-sm">
                    <th id="asset-col-tag" scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-28">Asset Tag</th>
                    <th id="asset-col-name" scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider">Tên</th>
                    <th id="asset-col-category" scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-28">Danh mục</th>
                    <th id="asset-col-status" scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-28">Trạng thái</th>
                    <th id="asset-col-rfid" scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-28">RFID Tag</th>
                    <th id="asset-col-location" scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-28">Đơn vị</th>
                    <th id="asset-col-assignee" scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-28">Sử dụng bởi</th>
                    <th id="asset-col-warranty" scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-24">Bảo hành</th>
                    {isAdmin && <th id="asset-col-actions" scope="col" className="px-4 py-3 w-16">Thao tác</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {assets.map((a) => (
                    <AssetTableRow
                      key={a.id}
                      asset={a}
                      isSelected={selectedId === a.id}
                      isAdmin={isAdmin}
                      onSelect={toggleSelectedAsset}
                      onEdit={openEdit}
                      onDelete={setDeleteTarget}
                    />
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="border-t border-border bg-surface px-4 py-2.5 flex items-center justify-between gap-2">
              <span className="text-[12px] text-muted">
                Trang {page}/{totalPages} &mdash; {total} asset
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  aria-label="Trang asset trước"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded text-muted hover:bg-muted/10 disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  type="button"
                  aria-label="Trang asset sau"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded text-muted hover:bg-muted/10 disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Detail pane */}
        {selected ? (
          <div id={`asset-detail-panel-${selected.id}`} role="region" aria-labelledby={`asset-detail-title-${selected.id}`} className="flex-1 border-l border-border bg-surface overflow-y-auto">
            <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">Đang xem chi tiết tài sản {selected.name}</p>
            <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[11px] font-mono font-medium text-muted">{selected.assetTag}</span>
                  <span className={cn("text-[11px] font-semibold px-2 py-0.5 rounded", CATEGORY_BADGE[selected.category])}>
                    {CATEGORY_LABELS[selected.category]}
                  </span>
                  <span className={cn("text-[11px] font-semibold px-2 py-0.5 rounded", STATUS_BADGE[selected.status])}>
                    {STATUS_LABELS[selected.status]}
                  </span>
                </div>
                <h2 id={`asset-detail-title-${selected.id}`} className="text-base font-semibold text-main">{selected.name}</h2>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {canViewRelationshipMap && (
                  <Link
                    href={`/assets/${selected.id}/graph`}
                    aria-label={`Xem quan hệ của tài sản ${selected.name}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-main hover:bg-muted/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2"
                  >
                    <GitBranch size={13} aria-hidden="true" />
                    Xem quan hệ
                  </Link>
                )}
                {isAdmin && (
                  <>
                    <button type="button" aria-label={`Sửa tài sản ${selected.name}`} onClick={() => openEdit(selected)} className="inline-flex h-12 w-12 items-center justify-center rounded hover:bg-muted/10 text-muted hover:text-[#10CFC9] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1F3B] focus-visible:ring-offset-4" title="Sửa">
                      <Edit2 size={14} />
                    </button>
                    <button type="button" aria-label={`Xóa tài sản ${selected.name}`} onClick={() => setDeleteTarget(selected)} className="inline-flex h-12 w-12 items-center justify-center rounded hover:bg-red-50 text-muted hover:text-red-500 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1F3B] focus-visible:ring-offset-4" title="Xoá">
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
                <button type="button" aria-label="Đóng chi tiết tài sản" onClick={() => setSelectedId(null)} className="inline-flex h-12 w-12 items-center justify-center rounded hover:bg-muted/10 text-muted hover:text-main transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1F3B] focus-visible:ring-offset-4">
                  <X size={14} />
                </button>
              </div>
            </div>

            <div className="px-5 py-4 space-y-4">
              <dl className="grid grid-cols-[minmax(120px,0.35fr)_1fr] gap-x-4 gap-y-3">
                {([
                  { label: "Loại thiết bị",  value: selected.type },
                  { label: "Số serial",       value: selected.serialNumber },
                  { label: "RFID Tag",        value: selected.rfidTag, mono: true },
                  { label: "Đơn vị",          value: selected.location?.name },
                  { label: "Nhà cung cấp",   value: selected.vendor },
                  { label: "Chi phí",         value: selected.cost != null ? `${selected.cost.toLocaleString("vi-VN")} VND` : null },
                  { label: "Ngày mua",        value: selected.purchaseDate ? formatDateOnly(selected.purchaseDate) : null },
                  { label: "Bảo hành đến",   value: selected.warrantyUntil ? `${isWarrantyExpired(selected.warrantyUntil) ? "Hết hạn - " : ""}${formatDateOnly(selected.warrantyUntil)}` : null, expired: isWarrantyExpired(selected.warrantyUntil) },
                  { label: "Sử dụng bởi",    value: selected.assignedTo?.name },
                  { label: "Email nhân viên", value: selected.assignedTo?.email },
                  { label: "Phòng ban",       value: selected.assignedDept?.displayName },
                ] as { label: string; value?: string | null; expired?: boolean; mono?: boolean }[])
                  .map(({ label, value, expired, mono }) => (
                  <Fragment key={label}>
                    <dt className="text-[11px] font-semibold text-muted uppercase tracking-wider">{label}</dt>
                    <dd className={cn("text-[13px]", expired ? "text-red-500 font-semibold" : "text-main", mono && "font-mono text-[12px] text-[#10CFC9]")}>
                      {expired && value ? (
                        <span className="inline-flex items-center gap-1">
                          <AlertTriangle size={13} aria-hidden="true" />
                          {value}
                        </span>
                      ) : value ?? <span className="text-muted italic">—</span>}
                    </dd>
                  </Fragment>
                ))}
              </dl>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center bg-app border-l border-border">
            <p className="text-sm text-muted">Chọn asset để xem chi tiết</p>
          </div>
        )}
      </div>

      {formModal}

      {/* Delete confirm */}
      <Modal open={!!deleteTarget} onClose={() => setDeleteTarget(null)} title="Xoá asset">
        <p className="text-[13px] text-muted mb-4">
          Bạn có chắc muốn xoá asset <strong>{deleteTarget?.name}</strong> ({deleteTarget?.assetTag})?
          Thao tác này không thể hoàn tác.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)}>Huỷ</Button>
          <Button variant="danger" size="sm" loading={deleting} onClick={handleDelete}>Xoá</Button>
        </div>
      </Modal>
    </div>
  );
}
