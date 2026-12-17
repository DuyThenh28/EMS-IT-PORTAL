"use client";

import { useState, useMemo, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import useSWR from "swr";
import { useSession } from "next-auth/react";
import Link from "next/link";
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
  Package,
  CheckCircle2,
  XCircle,
  Clock,
  MapPin,
  User as UserIcon,
  Building2,
  Briefcase,
  Phone,
  UserCheck,
  FileText,
  Paperclip,
  Trash2,
  Minus,
  ShoppingCart,
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  AlertCircle,
  Sparkles,
  Settings2,
  RotateCcw,
  Ban,
  PackageCheck,
  Edit3,
  X,
} from "lucide-react";

interface StationeryUserProfile {
  id: string;
  name: string;
  email: string;
  department: string | null;
  jobTitle: string | null;
  mobilePhone: string | null;
  directSupervisor: {
    id: string | null;
    name: string | null;
    email: string | null;
    jobTitle: string | null;
    mobilePhone: string | null;
  } | null;
  isAdminOffice?: boolean;
  canManageStationery?: boolean;
}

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
}

interface StationeryRequestItem {
  id: string;
  itemId: string | null;
  itemName: string;
  itemCode: string | null;
  category: string | null;
  unit: string;
  unitPrice: number;
  quantity: number;
  reuseQuantity?: number | null;
  newQuantity?: number | null;
  itemStatus?: string | null;
  note?: string | null;
  totalPrice: number;
}

interface StationeryAttachment {
  name: string;
  url: string;
  size?: number;
}

interface StationeryApprovalStep {
  id: string;
  round: number;
  stepNumber: number;
  stepName: string;
  approverType: string;
  assignedUserId: string | null;
  assignedName: string | null;
  status: string;
  actedById: string | null;
  actedByName: string | null;
  comment: string | null;
  actedAt: string | null;
}

interface StationeryRequest {
  id: string;
  requestCode: string;
  requesterId: string | null; // null = đơn PowerApps cũ chưa gắn tài khoản
  userName: string;
  userEmail: string;
  department: string | null;
  jobTitle: string | null;
  mobilePhone: string | null;
  directSupervisorId: string | null;
  directSupervisorName: string | null;
  directSupervisorEmail: string | null;
  area: string;
  requestType?: "NEW" | "LATE" | "URGENT" | string | null;
  deadlineStock?: string | null;
  deadlineVendor?: string | null;
  address: string | null;
  floor: string | null;
  purpose: string;
  attachments: StationeryAttachment[] | null;
  totalAmount: number;
  status: "PENDING_APPROVAL" | "RETURNED" | "APPROVED" | "COMPLETED" | "REJECTED" | "CANCELLED";
  currentStep?: number;
  totalSteps?: number;
  submitRound?: number;
  currentStepName?: string | null;
  returnedAt?: string | null;
  returnReason?: string | null;
  completedAt?: string | null;
  cancelledAt?: string | null;
  cancelledByName?: string | null;
  cancelReason?: string | null;
  approverId: string | null;
  approverName: string | null;
  approvedAt: string | null;
  rejectedAt: string | null;
  rejectReason: string | null;
  createdAt: string;
  updatedAt: string;
  requester?: {
    id: string;
    name: string;
    email: string;
    managerId?: string | null;
  } | null;
  items: StationeryRequestItem[];
  approvalSteps?: StationeryApprovalStep[];
}

const fetcher = async (url: string) => {
  const res = await fetch(url, { credentials: "include" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Lỗi tải dữ liệu (${res.status})`);
  return json.data;
};

function formatVnd(amount: number): string {
  return new Intl.NumberFormat("vi-VN").format(Math.round(amount || 0)) + " đ";
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const STATUS_META: Record<
  string,
  { label: string; badgeClass: string; dotClass: string; icon: typeof Clock }
> = {
  PENDING_APPROVAL: {
    label: "Đang xử lý",
    badgeClass:
      "bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-800",
    dotClass: "bg-amber-500",
    icon: Clock,
  },
  APPROVED: {
    label: "Đã duyệt",
    badgeClass:
      "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800",
    dotClass: "bg-emerald-500",
    icon: CheckCircle2,
  },
  REJECTED: {
    label: "Từ chối",
    badgeClass:
      "bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-800",
    dotClass: "bg-rose-500",
    icon: XCircle,
  },
  CANCELLED: {
    label: "Đã hủy",
    badgeClass: "bg-slate-100 text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300",
    dotClass: "bg-slate-400",
    icon: XCircle,
  },
  RETURNED: {
    label: "Trả về chỉnh sửa",
    badgeClass:
      "bg-orange-50 text-orange-700 ring-1 ring-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:ring-orange-800",
    dotClass: "bg-orange-500",
    icon: Clock,
  },
  COMPLETED: {
    label: "Hoàn tất",
    badgeClass:
      "bg-teal-50 text-teal-700 ring-1 ring-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:ring-teal-800",
    dotClass: "bg-teal-500",
    icon: CheckCircle2,
  },
};

const REQUEST_TYPE_META: Record<string, { label: string; badgeClass: string }> = {
  NEW: { label: "Yêu cầu mới", badgeClass: "bg-sky-50 text-sky-700 border border-sky-200" },
  LATE: { label: "Bổ sung / Trễ", badgeClass: "bg-orange-50 text-orange-700 border border-orange-200" },
  URGENT: { label: "Khẩn cấp", badgeClass: "bg-rose-100 text-rose-700 border border-rose-300 font-bold" },
};

const ITEM_STATUS_META: Record<string, { label: string; cls: string }> = {
  PENDING: { label: "Chờ duyệt", cls: "bg-amber-50 text-amber-700" },
  APPROVED: { label: "Đã duyệt", cls: "bg-emerald-50 text-emerald-700" },
  DECLINED: { label: "Từ chối dòng", cls: "bg-rose-50 text-rose-700 line-through" },
  COMPLETE_REUSED: { label: "Đã giao (Tái SD)", cls: "bg-teal-50 text-teal-700" },
  COMPLETE_NEW: { label: "Đã giao (Mua mới)", cls: "bg-teal-50 text-teal-700" },
  COMPLETE_ALL: { label: "Hoàn tất", cls: "bg-teal-100 text-teal-800" },
};

const SAFE_ATTACHMENT_URL_RE = /^(\/(?:api\/)?uploads\/[A-Za-z0-9._/-]+|https?:\/\/[^\s"'<>\u0000-\u001f\u007f]+)$/i;

function getSafeAttachmentUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes("..") || trimmed.startsWith("//")) return null;
  return SAFE_ATTACHMENT_URL_RE.test(trimmed) ? trimmed : null;
}

function generateUploadUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function StationeryMainContent() {
  const { data: session } = useSession();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();

  const currentUserId = session?.user?.id || "";
  const currentUserRole = String((session?.user as any)?.role || "USER").toUpperCase();
  const currentExtraRoles: string[] = useMemo(
    () => ((session?.user as any)?.extraRoles || []).map((r: string) => String(r).toUpperCase()),
    [session?.user]
  );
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

  // Filters & Tabs
  const [activeTab, setActiveTab] = useState<"my" | "approvals" | "all">("my");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");
  const [page, setPage] = useState<number>(1);
  const PAGE_SIZE = 20;
  const urlRequestId = searchParams.get("id");
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(urlRequestId);
  const [mobileShowDetail, setMobileShowDetail] = useState<boolean>(Boolean(urlRequestId));

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Request Form Modal & Confirmation state (hỗ trợ cả Tạo mới và Chỉnh sửa nộp lại khi RETURNED)
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editingRequestId, setEditingRequestId] = useState<string | null>(null);
  const [confirmStepOpen, setConfirmStepOpen] = useState(false);
  const [quickPurpose, setQuickPurpose] = useState("");

  // Form fields
  const [area, setArea] = useState<"Miền Nam" | "Miền Bắc">("Miền Nam");
  const [requestType, setRequestType] = useState<"NEW" | "LATE" | "URGENT">("NEW");
  const [address, setAddress] = useState("");
  const [floor, setFloor] = useState("");
  const [purpose, setPurpose] = useState("");
  const [mobilePhoneInput, setMobilePhoneInput] = useState("");
  const [attachments, setAttachments] = useState<StationeryAttachment[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [selectedItemsMap, setSelectedItemsMap] = useState<
    Record<string, { item: StationeryItem; quantity: number }>
  >({});

  // Item picker filters inside modal
  const [itemSearch, setItemSearch] = useState("");
  const [itemCategory, setItemCategory] = useState("ALL");
  const [submitting, setSubmitting] = useState(false);

  // Approval / Rejection / Return / Cancel / Line-Item Allocation state
  const [actionLoading, setActionLoading] = useState(false);
  const [approveConfirmOpen, setApproveConfirmOpen] = useState(false);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [returnReason, setReturnReason] = useState("");
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [editingLines, setEditingLines] = useState(false);
  const [showApprovalHistory, setShowApprovalHistory] = useState(false);
  const [savingLines, setSavingLines] = useState(false);
  const [lineDrafts, setLineDrafts] = useState<
    Record<string, { reuseQuantity: number; newQuantity: number; itemStatus: string; note: string }>
  >({});

  // Fetch Stationery Config (deadline_stock, deadline_vendor)
  const { data: stationeryConfig } = useSWR<{
    deadlineStockDays: number;
    deadlineVendorDays: number;
  }>("/api/stationery/config", fetcher);

  // Fetch user profile for request form & StationeryAdminOffice RBAC
  const { data: userProfile } = useSWR<StationeryUserProfile>(
    "/api/stationery/me",
    fetcher
  );

  const canAccessManagement =
    isAdmin ||
    isStationeryScopeApprover ||
    Boolean(userProfile?.isAdminOffice) ||
    Boolean(userProfile?.canManageStationery);

  useEffect(() => {
    if (userProfile?.mobilePhone && !mobilePhoneInput) {
      setMobilePhoneInput(userProfile.mobilePhone);
    }
  }, [userProfile, mobilePhoneInput]);

  // Reset trang về 1 khi đổi tab, trạng thái hoặc từ khóa tìm kiếm
  useEffect(() => {
    setPage(1);
  }, [activeTab, statusFilter, debouncedSearch]);

  // Fetch requests list (keepPreviousData chống nháy UI khi chuyển trang/filter)
  const requestsUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set("tab", activeTab);
    params.set("page", String(page));
    params.set("limit", String(PAGE_SIZE));
    if (statusFilter && statusFilter !== "ALL") params.set("status", statusFilter);
    if (debouncedSearch) params.set("search", debouncedSearch);
    return `/api/stationery/requests?${params.toString()}`;
  }, [activeTab, statusFilter, debouncedSearch, page]);

  const {
    data: requestsData,
    isLoading: requestsLoading,
    mutate: mutateRequests,
  } = useSWR<{
    requests: StationeryRequest[];
    total: number;
    page?: number;
    limit?: number;
    totalPages?: number;
    pendingApprovalCount: number;
    tabCounts?: { my: number; approvals: number; all: number };
    statusCounts?: Record<string, number>;
  }>(requestsUrl, fetcher, { refreshInterval: 15000, keepPreviousData: true });

  const requests = useMemo(() => requestsData?.requests ?? [], [requestsData]);
  const totalRequests = requestsData?.total ?? 0;
  const totalPages = Math.max(1, requestsData?.totalPages ?? Math.ceil(totalRequests / PAGE_SIZE));

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);
  const pendingApprovalCount = requestsData?.pendingApprovalCount ?? 0;
  const tabCounts = requestsData?.tabCounts;
  const statusCounts = requestsData?.statusCounts;

  // Sync selectedRequestId with URL deep-link (?id=...) or active list
  useEffect(() => {
    if (urlRequestId) {
      setSelectedRequestId(urlRequestId);
      setMobileShowDetail(true);
      return;
    }
    if (requests.length > 0 && (!selectedRequestId || !requests.some((r) => r.id === selectedRequestId))) {
      setSelectedRequestId(requests[0].id);
    } else if (requests.length === 0 && !urlRequestId) {
      setSelectedRequestId(null);
    }
  }, [requests, urlRequestId, selectedRequestId]);

  // Close Create/Edit modal on Escape key
  useEffect(() => {
    if (!createModalOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) {
        setCreateModalOpen(false);
        setConfirmStepOpen(false);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [createModalOpen, submitting]);

  const inCurrentList = useMemo(() => {
    if (!selectedRequestId) return null;
    return requests.find((r) => r.id === selectedRequestId) || null;
  }, [requests, selectedRequestId]);

  // Deep-link fallback: tải trực tiếp đơn qua GET /api/stationery/requests/:id nếu không có trong trang hiện tại (BE vẫn kiểm tra RBAC)
  const {
    data: fetchedDetail,
    error: detailError,
    isLoading: detailLoading,
    mutate: mutateDetail,
  } = useSWR<StationeryRequest>(
    selectedRequestId && !inCurrentList
      ? `/api/stationery/requests/${encodeURIComponent(selectedRequestId)}`
      : null,
    fetcher,
    { shouldRetryOnError: false }
  );

  const selectedRequest = useMemo(() => {
    if (inCurrentList) return inCurrentList;
    if (fetchedDetail && fetchedDetail.id === selectedRequestId) return fetchedDetail;
    return null;
  }, [inCurrentList, fetchedDetail, selectedRequestId]);

  // Fetch available stationery items for the Request Form
  const { data: catalogData, isLoading: catalogLoading } = useSWR<{
    items: StationeryItem[];
    categories: string[];
  }>("/api/stationery/items?isAvailable=true&limit=1000", fetcher);

  const availableItems = useMemo(() => catalogData?.items ?? [], [catalogData]);
  const categories = useMemo(() => catalogData?.categories ?? [], [catalogData]);

  const filteredCatalogItems = useMemo(() => {
    return availableItems.filter((item) => {
      if (itemCategory !== "ALL" && item.category !== itemCategory) return false;
      if (itemSearch.trim()) {
        const q = itemSearch.trim().toLowerCase();
        const matchName = item.name.toLowerCase().includes(q);
        const matchCode = (item.code || "").toLowerCase().includes(q);
        const matchCat = item.category.toLowerCase().includes(q);
        if (!matchName && !matchCode && !matchCat) return false;
      }
      return true;
    });
  }, [availableItems, itemCategory, itemSearch]);

  // Selected items list & total amount
  const selectedItemsList = useMemo(
    () => Object.values(selectedItemsMap),
    [selectedItemsMap]
  );

  const totalSelectedQuantity = useMemo(
    () => selectedItemsList.reduce((acc, entry) => acc + entry.quantity, 0),
    [selectedItemsList]
  );

  const totalAmount = useMemo(
    () =>
      selectedItemsList.reduce(
        (acc, entry) => acc + entry.item.unitPrice * entry.quantity,
        0
      ),
    [selectedItemsList]
  );

  function openNewRequestModal(initialPurpose = "") {
    setEditingRequestId(null);
    setArea("Miền Nam");
    setRequestType("NEW");
    setAddress("");
    setFloor("");
    setPurpose(initialPurpose || quickPurpose || "");
    setMobilePhoneInput(userProfile?.mobilePhone || "");
    setAttachments([]);
    setSelectedItemsMap({});
    setItemSearch("");
    setItemCategory("ALL");
    setConfirmStepOpen(false);
    setCreateModalOpen(true);
  }

  function openEditReturnedModal(reqItem: StationeryRequest) {
    setEditingRequestId(reqItem.id);
    setArea(reqItem.area === "Miền Bắc" ? "Miền Bắc" : "Miền Nam");
    setRequestType(
      reqItem.requestType === "URGENT" || reqItem.requestType === "LATE" ? reqItem.requestType : "NEW"
    );
    setAddress(reqItem.address || "");
    setFloor(reqItem.floor || "");
    setPurpose(reqItem.purpose || "");
    setMobilePhoneInput(reqItem.mobilePhone || userProfile?.mobilePhone || "");
    setAttachments(Array.isArray(reqItem.attachments) ? reqItem.attachments : []);

    const catalogById = new Map(availableItems.map((it) => [it.id, it]));
    const nextMap: Record<string, { item: StationeryItem; quantity: number }> = {};
    for (const line of reqItem.items || []) {
      if (!line.itemId) continue;
      const catalogItem = catalogById.get(line.itemId) || {
        id: line.itemId,
        code: line.itemCode,
        name: line.itemName,
        category: line.category || "VPP",
        unit: line.unit,
        unitPrice: line.unitPrice,
        specOrigin: null,
        totalAvailable: null,
        status: "Available",
        isAvailable: true,
        itemType: "VPP",
      };
      nextMap[line.itemId] = { item: catalogItem, quantity: Math.max(1, line.quantity) };
    }
    setSelectedItemsMap(nextMap);
    setItemSearch("");
    setItemCategory("ALL");
    setConfirmStepOpen(false);
    setCreateModalOpen(true);
  }

  function handleAddItem(item: StationeryItem) {
    setSelectedItemsMap((prev) => {
      const existing = prev[item.id];
      const nextQty = existing ? existing.quantity + 1 : 1;
      return {
        ...prev,
        [item.id]: { item, quantity: nextQty },
      };
    });
  }

  function handleUpdateQuantity(itemId: string, qty: number) {
    if (qty <= 0) {
      setSelectedItemsMap((prev) => {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      });
      return;
    }
    setSelectedItemsMap((prev) => {
      const existing = prev[itemId];
      if (!existing) return prev;
      return {
        ...prev,
        [itemId]: { ...existing, quantity: Math.min(9999, Math.max(1, qty)) },
      };
    });
  }

  function handleRemoveItem(itemId: string) {
    setSelectedItemsMap((prev) => {
      const copy = { ...prev };
      delete copy[itemId];
      return copy;
    });
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setUploadingFile(true);
    try {
      const fd = new FormData();
      for (let i = 0; i < fileList.length; i++) {
        const f = fileList[i];
        fd.append("files", f);
        fd.append("fileIds", generateUploadUuid());
      }
      const res = await fetch("/api/upload", {
        method: "POST",
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.files) && data.files.length > 0) {
        setAttachments((prev) => [
          ...prev,
          ...data.files.map((f: any) => ({
            name: f.filename || f.name || "Tệp đính kèm",
            url: f.url || "",
            size: f.sizeBytes || f.size,
          })).filter((f: StationeryAttachment) => Boolean(f.url)),
        ]);
        toast("Đã tải lên tệp đính kèm", "success");
      } else {
        toast(data?.error || "Tải lên tệp đính kèm thất bại", "error");
      }
    } catch {
      toast("Không thể kết nối máy chủ để tải lên tệp đính kèm", "error");
    } finally {
      setUploadingFile(false);
      e.target.value = "";
    }
  }

  useEffect(() => {
    setEditingLines(false);
    setShowApprovalHistory(false);
    setLineDrafts({});
  }, [selectedRequestId]);

  function startEditLines(reqItem: StationeryRequest) {
    const next: Record<string, { reuseQuantity: number; newQuantity: number; itemStatus: string; note: string }> = {};
    for (const line of reqItem.items || []) {
      const reuse = line.reuseQuantity ?? 0;
      const newQ = line.newQuantity ?? Math.max(0, line.quantity - reuse);
      next[line.id] = {
        reuseQuantity: reuse,
        newQuantity: newQ,
        itemStatus: line.itemStatus || (reqItem.status === "APPROVED" ? "APPROVED" : "PENDING"),
        note: line.note || "",
      };
    }
    setLineDrafts(next);
    setEditingLines(true);
  }

  async function handleSaveLineItems() {
    if (!selectedRequest || savingLines) return;
    const payloadItems = (selectedRequest.items || []).map((line) => {
      const d = lineDrafts[line.id];
      const isLockedDeclined = selectedRequest.status === "APPROVED" && line.itemStatus === "DECLINED";
      return {
        id: line.id,
        ...(selectedRequest.status === "PENDING_APPROVAL"
          ? {
              reuseQuantity: d?.reuseQuantity ?? 0,
              newQuantity: d?.newQuantity ?? line.quantity,
            }
          : {}),
        ...(isLockedDeclined ? {} : { itemStatus: d?.itemStatus || line.itemStatus || "PENDING" }),
        note: d?.note ?? "",
      };
    });
    setSavingLines(true);
    try {
      const res = await fetch(`/api/stationery/requests/${encodeURIComponent(selectedRequest.id)}/items`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ items: payloadItems }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Không thể cập nhật phân bổ dòng vật tư");
      toast(json.message || "Đã cập nhật phân bổ & trạng thái dòng vật tư", "success");
      setEditingLines(false);
      await Promise.all([mutateRequests(), mutateDetail()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi cập nhật dòng vật tư", "error");
    } finally {
      setSavingLines(false);
    }
  }

  const overStockItems = useMemo(
    () =>
      selectedItemsList.filter(
        ({ item, quantity }) => item.totalAvailable != null && quantity > item.totalAvailable
      ),
    [selectedItemsList]
  );

  function handleProceedToConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!area) {
      toast("Vui lòng chọn khu vực (Miền Nam hoặc Miền Bắc)", "error");
      return;
    }
    if (!purpose.trim()) {
      toast("Vui lòng nhập mục đích sử dụng văn phòng phẩm", "error");
      return;
    }
    if (selectedItemsList.length === 0) {
      toast("Vui lòng chọn ít nhất 1 vật phẩm văn phòng phẩm", "error");
      return;
    }
    if (overStockItems.length > 0) {
      const first = overStockItems[0];
      toast(
        `Vật phẩm "${first.item.name}" vượt quá tồn kho hiện tại (còn ${first.item.totalAvailable}, đặt ${first.quantity})`,
        "error"
      );
      return;
    }
    setConfirmStepOpen(true);
  }

  async function handleConfirmSubmit() {
    if (submitting) return;
    setSubmitting(true);
    try {
      const endpoint = editingRequestId
        ? `/api/stationery/requests/${encodeURIComponent(editingRequestId)}/resubmit`
        : "/api/stationery/requests";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          area,
          requestType,
          address: address.trim() || undefined,
          floor: floor.trim() || undefined,
          purpose: purpose.trim(),
          mobilePhone: mobilePhoneInput.trim() || undefined,
          attachments: editingRequestId
            ? attachments
            : attachments.length > 0
            ? attachments
            : undefined,
          items: selectedItemsList.map((entry) => ({
            itemId: entry.item.id,
            quantity: entry.quantity,
          })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || "Không thể gửi yêu cầu VPP");
      }

      const saved: StationeryRequest = json.data;
      toast(
        editingRequestId
          ? `Đã cập nhật và nộp lại phiếu ${saved.requestCode} (Vòng ${saved.submitRound || 2}) thành công!`
          : `Đã gửi yêu cầu ${saved.requestCode} thành công! Trạng thái: Đang xử lý (Bước 1/2).`,
        "success"
      );
      setConfirmStepOpen(false);
      setCreateModalOpen(false);
      setEditingRequestId(null);
      setQuickPurpose("");
      await Promise.all([mutateRequests(), mutateDetail()]);
      if (saved?.id) {
        setSelectedRequestId(saved.id);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi gửi yêu cầu", "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApproveRequest(reqItem: StationeryRequest) {
    if (actionLoading) return;
    setActionLoading(true);
    try {
      const res = await fetch(`/api/stationery/requests/${reqItem.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Không thể phê duyệt yêu cầu");
      toast(
        json.message || `Đã phê duyệt yêu cầu ${reqItem.requestCode}`,
        "success"
      );
      await Promise.all([mutateRequests(), mutateDetail()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi phê duyệt", "error");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleRejectRequest() {
    if (!selectedRequest || actionLoading) return;
    setActionLoading(true);
    try {
      const res = await fetch(`/api/stationery/requests/${selectedRequest.id}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ reason: rejectReason.trim() || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Không thể từ chối yêu cầu");
      toast(`Đã từ chối yêu cầu ${selectedRequest.requestCode}`, "success");
      setRejectModalOpen(false);
      setRejectReason("");
      await Promise.all([mutateRequests(), mutateDetail()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi từ chối", "error");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleReturnRequest() {
    if (!selectedRequest || actionLoading) return;
    if (!returnReason.trim()) {
      toast("Vui lòng nhập lý do yêu cầu chỉnh sửa", "error");
      return;
    }
    setActionLoading(true);
    try {
      const res = await fetch(`/api/stationery/requests/${selectedRequest.id}/return`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ reason: returnReason.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Không thể trả về chỉnh sửa");
      toast(`Đã trả phiếu ${selectedRequest.requestCode} về cho người tạo chỉnh sửa`, "success");
      setReturnModalOpen(false);
      setReturnReason("");
      await Promise.all([mutateRequests(), mutateDetail()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi trả yêu cầu", "error");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleCancelRequest() {
    if (!selectedRequest || actionLoading) return;
    setActionLoading(true);
    try {
      const res = await fetch(`/api/stationery/requests/${selectedRequest.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ reason: cancelReason.trim() || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Không thể hủy yêu cầu");
      toast(`Đã hủy phiếu ${selectedRequest.requestCode}`, "success");
      setCancelModalOpen(false);
      setCancelReason("");
      await Promise.all([mutateRequests(), mutateDetail()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi hủy yêu cầu", "error");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleCompleteRequest(reqItem: StationeryRequest) {
    if (actionLoading) return;
    setActionLoading(true);
    try {
      const res = await fetch(`/api/stationery/requests/${reqItem.id}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Không thể xác nhận hoàn tất");
      toast(`Đã xác nhận hoàn tất bàn giao phiếu ${reqItem.requestCode}`, "success");
      await Promise.all([mutateRequests(), mutateDetail()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi hoàn tất", "error");
    } finally {
      setActionLoading(false);
    }
  }

  const isSelectedOwner = Boolean(
    selectedRequest?.requesterId && selectedRequest.requesterId === currentUserId
  );

  const canApproveSelected = useMemo(() => {
    if (!selectedRequest || selectedRequest.status !== "PENDING_APPROVAL") return false;
    if (selectedRequest.requesterId && selectedRequest.requesterId === currentUserId) return false;
    const step = selectedRequest.currentStep || 1;
    if (step >= 2) {
      return canAccessManagement;
    }
    if (canAccessManagement) return true;
    if (selectedRequest.approverId && selectedRequest.approverId === currentUserId) return true;
    if (selectedRequest.requester?.managerId && selectedRequest.requester.managerId === currentUserId) return true;
    if (selectedRequest.directSupervisorId && selectedRequest.directSupervisorId === currentUserId) return true;
    const round = selectedRequest.submitRound || 1;
    const step1 = selectedRequest.approvalSteps?.find((s) => s.round === round && s.stepNumber === 1);
    if (step1?.assignedUserId && step1.assignedUserId === currentUserId) return true;
    return false;
  }, [selectedRequest, canAccessManagement, currentUserId]);

  const canResubmitSelected = Boolean(
    selectedRequest && selectedRequest.status === "RETURNED" && isSelectedOwner
  );

  const canCancelSelected = useMemo(() => {
    if (!selectedRequest) return false;
    if (selectedRequest.status === "PENDING_APPROVAL" || selectedRequest.status === "RETURNED") {
      return isSelectedOwner || canAccessManagement;
    }
    if (selectedRequest.status === "APPROVED") {
      return canAccessManagement;
    }
    return false;
  }, [selectedRequest, isSelectedOwner, canAccessManagement]);

  const canCompleteSelected = Boolean(
    selectedRequest && selectedRequest.status === "APPROVED" && canAccessManagement
  );

  return (
    <div className="flex flex-col h-full bg-app overflow-hidden">
      <TopBar title="Quản lý Văn phòng phẩm">
        <div className="flex flex-wrap items-center gap-2">
          {canAccessManagement && (
            <Link
              href="/stationery/items"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-border bg-surface text-main hover:border-turquoise hover:text-turquoise-ink transition-colors shadow-sm whitespace-nowrap cursor-pointer"
            >
              <Settings2 size={14} />
              <span>Quản lý VPP</span>
            </Link>
          )}
          <Button
            variant="primary"
            size="sm"
            onClick={() => openNewRequestModal()}
            className="whitespace-nowrap cursor-pointer"
          >
            <Plus size={14} className="mr-1" />
            Tạo yêu cầu mới
          </Button>
        </div>
      </TopBar>

      {/* Thanh Tabs phạm vi + Chip trạng thái + Tìm kiếm (responsive đa màn hình) */}
      <div className="px-3 sm:px-5 py-2 bg-surface border-b border-border flex-shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap max-w-full sm:flex-wrap min-w-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab("my");
                setMobileShowDetail(false);
              }}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/60",
                activeTab === "my"
                  ? "bg-[#16315E] text-white shadow-sm"
                  : "text-muted hover:text-main hover:bg-muted/10"
              )}
            >
              Yêu cầu của bản thân
              {tabCounts && <span className="ml-1 opacity-80 tabular-nums">({tabCounts.my})</span>}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("approvals");
                setMobileShowDetail(false);
              }}
              className={cn(
                "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/60",
                activeTab === "approvals"
                  ? "bg-[#16315E] text-white shadow-sm"
                  : "text-muted hover:text-main hover:bg-muted/10"
              )}
            >
              <span>Phê duyệt</span>
              {(tabCounts?.approvals ?? pendingApprovalCount) > 0 && (
                <span
                  className={cn(
                    "px-1.5 py-0.2 rounded-full text-[11px] font-bold tabular-nums",
                    activeTab === "approvals"
                      ? "bg-turquoise text-[#16315E]"
                      : "bg-amber-100 text-amber-700"
                  )}
                >
                  {tabCounts?.approvals ?? pendingApprovalCount}
                </span>
              )}
            </button>
            {canAccessManagement && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab("all");
                  setMobileShowDetail(false);
                }}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/60",
                  activeTab === "all"
                    ? "bg-[#16315E] text-white shadow-sm"
                    : "text-muted hover:text-main hover:bg-muted/10"
                )}
              >
                Tất cả
                {tabCounts && <span className="ml-1 opacity-80 tabular-nums">({tabCounts.all})</span>}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 min-w-0 w-full sm:w-auto">
            {/* Status pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap max-w-full sm:flex-wrap">
              {[
                { value: "ALL", label: "Tất cả" },
                { value: "PENDING_APPROVAL", label: "Đang xử lý" },
                { value: "APPROVED", label: "Đã duyệt" },
                { value: "REJECTED", label: "Từ chối / Hủy" },
              ].map((st) => (
                <button
                  key={st.value}
                  type="button"
                  onClick={() => {
                    setStatusFilter(st.value);
                    setMobileShowDetail(false);
                  }}
                  className={cn(
                    "px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/60",
                    statusFilter === st.value
                      ? "bg-turquoise/20 text-turquoise-ink border border-turquoise/40 font-semibold"
                      : "bg-muted/10 text-muted hover:text-main"
                  )}
                >
                  {st.label}
                  {statusCounts && (
                    <span className="ml-1 opacity-70 tabular-nums">({statusCounts[st.value] ?? 0})</span>
                  )}
                </button>
              ))}
            </div>

            {/* Search */}
            <div className="relative flex-1 sm:flex-initial min-w-[160px] sm:w-52 lg:w-56">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm mã phiếu, mục đích, VPP..."
                className="w-full pl-8 pr-3 py-1 text-xs rounded-lg border border-border bg-surface text-main placeholder:text-muted focus:outline-none focus:border-turquoise focus-visible:ring-2 focus-visible:ring-turquoise/40"
              />
            </div>
          </div>
        </div>
      </div>

      {/* 1. Split-View: Khóa chiều cao viewport — Trái gọn, Phải rộng ưu tiên bảng chi tiết */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Cột trái: Danh sách Request (ẩn trên < lg khi đang xem chi tiết phiếu) */}
        <div
          className={cn(
            "w-full lg:w-[290px] xl:w-[320px] 2xl:w-[350px] shrink-0 border-r border-border bg-surface flex-col min-h-0",
            mobileShowDetail ? "hidden lg:flex" : "flex flex-1 lg:flex-none"
          )}
        >
          <div className="px-3.5 py-2 border-b border-border bg-app/60 flex items-center justify-between shrink-0">
            <span className="text-[11px] font-semibold text-muted uppercase tracking-wider truncate">
              {activeTab === "my"
                ? "Danh sách yêu cầu của bạn"
                : activeTab === "approvals"
                ? "Yêu cầu chờ phê duyệt"
                : "Danh sách yêu cầu"}{" "}
              ({totalRequests})
            </span>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border">
            {requestsLoading ? (
              <div className="flex justify-center py-12">
                <Spinner />
              </div>
            ) : requests.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="Chưa có yêu cầu văn phòng phẩm"
                  description="Nhấn vào nút 'Tạo yêu cầu mới' ở trên cùng để đăng ký văn phòng phẩm."
                />
              </div>
            ) : (
              requests.map((reqItem) => {
                const isSelected = reqItem.id === selectedRequestId;
                const st = STATUS_META[reqItem.status] || STATUS_META.PENDING_APPROVAL;
                const itemCount = reqItem.items?.length || 0;
                const totalQty = (reqItem.items || []).reduce(
                  (sum, i) => sum + i.quantity,
                  0
                );

                return (
                  <button
                    key={reqItem.id}
                    type="button"
                    onClick={() => {
                      setSelectedRequestId(reqItem.id);
                      setMobileShowDetail(true);
                      if (urlRequestId && urlRequestId !== reqItem.id) {
                        router.replace("/stationery", { scroll: false });
                      }
                      router.replace(`/stationery?id=${encodeURIComponent(reqItem.id)}`, {
                        scroll: false,
                      });
                    }}
                    className={cn(
                      "w-full text-left px-3 py-2.5 transition-colors duration-200 relative group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-turquoise",
                      isSelected
                        ? "bg-turquoise/[0.09] dark:bg-turquoise/[0.12]"
                        : "hover:bg-muted/10"
                    )}
                  >
                    {isSelected && (
                      <span className="absolute left-0 top-0 bottom-0 w-1 bg-turquoise" />
                    )}
                    <div className="flex items-center justify-between gap-1.5 mb-1 min-w-0">
                      <span className="text-xs font-bold text-brand dark:text-turquoise font-mono whitespace-nowrap truncate">
                        {reqItem.requestCode}
                      </span>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap shrink-0",
                          st.badgeClass
                        )}
                      >
                        <span className={cn("w-1.5 h-1.5 rounded-full", st.dotClass)} />
                        {st.label}
                      </span>
                    </div>

                    <p
                      className="text-xs font-semibold text-main min-w-0 truncate mb-1"
                      title={reqItem.purpose}
                    >
                      {reqItem.purpose}
                    </p>

                    <div className="flex items-center justify-between gap-1.5 text-[11px] text-muted mt-1 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0 truncate">
                        <span className="inline-flex items-center gap-1 text-main font-medium whitespace-nowrap">
                          <Package size={11} className="text-turquoise-ink shrink-0" />
                          {itemCount} món ({totalQty})
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
                          <MapPin size={10} className="shrink-0" />
                          {reqItem.area}
                        </span>
                        {reqItem.requestType && reqItem.requestType !== "NEW" && REQUEST_TYPE_META[reqItem.requestType] && (
                          <span className={cn("px-1 py-0.2 rounded text-[10px] whitespace-nowrap", REQUEST_TYPE_META[reqItem.requestType].badgeClass)}>
                            {REQUEST_TYPE_META[reqItem.requestType].label}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap shrink-0">
                        {formatVnd(reqItem.totalAmount)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 min-w-0 text-[10px] text-muted mt-1 pt-1 border-t border-border/50">
                      <span className="min-w-0 truncate" title={reqItem.userName}>
                        <strong className="text-main">{reqItem.userName}</strong>
                      </span>
                      <span className="tabular-nums shrink-0 whitespace-nowrap">
                        {formatDateTime(reqItem.createdAt)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {totalRequests > 0 && (
            <div className="shrink-0 px-3 py-2 border-t border-border bg-app/60 flex items-center justify-between gap-1.5 text-[11px]">
              <span className="text-muted tabular-nums whitespace-nowrap">
                {Math.min((page - 1) * PAGE_SIZE + 1, totalRequests)}–
                {Math.min(page * PAGE_SIZE, totalRequests)} / {totalRequests}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={page <= 1 || requestsLoading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-md border border-border bg-surface text-main hover:border-turquoise disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  aria-label="Trang trước"
                >
                  <ChevronLeft size={12} />
                  <span>Trước</span>
                </button>
                <span className="px-1 font-semibold text-main tabular-nums whitespace-nowrap">
                  {page}/{totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages || requestsLoading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-md border border-border bg-surface text-main hover:border-turquoise disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  aria-label="Trang sau"
                >
                  <span>Sau</span>
                  <ChevronRight size={12} />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Cột phải: Request Detail (Header cố định + Thân cuộn độc lập + Thead sticky) */}
        <div
          className={cn(
            "flex-1 min-w-0 flex-col min-h-0 overflow-hidden bg-app",
            mobileShowDetail ? "flex" : "hidden lg:flex"
          )}
        >
          {!selectedRequest && detailLoading ? (
            <div className="flex-1 flex items-center justify-center p-6">
              <Spinner />
            </div>
          ) : !selectedRequest && detailError ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 gap-3">
              <button
                type="button"
                onClick={() => setMobileShowDetail(false)}
                className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface text-xs font-semibold text-main cursor-pointer"
              >
                <ArrowLeft size={14} />
                Quay lại danh sách
              </button>
              <EmptyState
                title="Không thể mở phiếu yêu cầu"
                description={detailError.message || "Bạn không có quyền xem phiếu này hoặc phiếu không tồn tại."}
              />
            </div>
          ) : !selectedRequest ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 gap-3">
              <button
                type="button"
                onClick={() => setMobileShowDetail(false)}
                className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface text-xs font-semibold text-main cursor-pointer"
              >
                <ArrowLeft size={14} />
                Quay lại danh sách
              </button>
              <EmptyState
                title="Chọn một yêu cầu để xem chi tiết"
                description="Nhấn vào yêu cầu ở danh sách bên trái để xem danh sách vật phẩm VPP và trạng thái phê duyệt."
              />
            </div>
          ) : (
            <>
              {/* HEADER CHI TIẾT PHIẾU NEO CỐ ĐỊNH TRÊN CÙNG CỘT PHẢI */}
              <div className="shrink-0 border-b border-border bg-surface px-4 py-3 z-20 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <button
                        type="button"
                        onClick={() => setMobileShowDetail(false)}
                        className="lg:hidden inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-border bg-app text-xs font-semibold text-main hover:border-turquoise cursor-pointer mr-1"
                      >
                        <ArrowLeft size={13} />
                        <span>Danh sách</span>
                      </button>
                      <span className="px-2 py-0.5 rounded-md bg-[#16315E] text-white text-xs font-mono font-bold whitespace-nowrap">
                        {selectedRequest.requestCode}
                      </span>
                      {(() => {
                        const st =
                          STATUS_META[selectedRequest.status] ||
                          STATUS_META.PENDING_APPROVAL;
                        return (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap",
                              st.badgeClass
                            )}
                          >
                            <span
                              className={cn("w-1.5 h-1.5 rounded-full", st.dotClass)}
                            />
                            {st.label}
                          </span>
                        );
                      })()}
                      {selectedRequest.requestType && REQUEST_TYPE_META[selectedRequest.requestType] && (
                        <span
                          className={cn(
                            "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap",
                            REQUEST_TYPE_META[selectedRequest.requestType].badgeClass
                          )}
                        >
                          {REQUEST_TYPE_META[selectedRequest.requestType].label}
                        </span>
                      )}
                      <span className="text-xs text-muted whitespace-nowrap tabular-nums">
                        Ngày gửi: {formatDateTime(selectedRequest.createdAt)}
                      </span>
                    </div>
                    <h3
                      className="text-sm sm:text-base font-bold text-main mt-1.5 truncate"
                      title={selectedRequest.purpose}
                    >
                      {selectedRequest.purpose}
                    </h3>
                  </div>

                  {/* Các nút thao tác theo trạng thái & phân quyền 2 cấp — luôn neo cố định */}
                  {(canApproveSelected || canResubmitSelected || canCompleteSelected || canCancelSelected) && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {canApproveSelected && (
                        <>
                          <Button
                            variant="primary"
                            size="sm"
                            loading={actionLoading}
                            onClick={() => setApproveConfirmOpen(true)}
                            className="bg-emerald-600 hover:bg-emerald-700 whitespace-nowrap cursor-pointer"
                          >
                            <CheckCircle2 size={14} className="mr-1" />
                            {(selectedRequest.currentStep || 1) < (selectedRequest.totalSteps || 2)
                              ? "Duyệt Bước 1"
                              : "Phê duyệt (Bước 2)"}
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={actionLoading}
                            onClick={() => {
                              setReturnReason("");
                              setReturnModalOpen(true);
                            }}
                            className="text-orange-700 border-orange-200 hover:bg-orange-50 whitespace-nowrap cursor-pointer"
                          >
                            <RotateCcw size={14} className="mr-1" />
                            Trả chỉnh sửa
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={actionLoading}
                            onClick={() => {
                              setRejectReason("");
                              setRejectModalOpen(true);
                            }}
                            className="text-rose-600 border-rose-200 hover:bg-rose-50 whitespace-nowrap cursor-pointer"
                          >
                            <XCircle size={14} className="mr-1" />
                            Từ chối
                          </Button>
                        </>
                      )}

                      {canResubmitSelected && (
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={actionLoading}
                          onClick={() => openEditReturnedModal(selectedRequest)}
                          className="bg-orange-600 hover:bg-orange-700 whitespace-nowrap cursor-pointer"
                        >
                          <Edit3 size={14} className="mr-1" />
                          Chỉnh sửa & Nộp lại
                        </Button>
                      )}

                      {canCompleteSelected && (
                        <Button
                          variant="primary"
                          size="sm"
                          loading={actionLoading}
                          onClick={() => handleCompleteRequest(selectedRequest)}
                          className="bg-teal-600 hover:bg-teal-700 whitespace-nowrap cursor-pointer"
                        >
                          <PackageCheck size={14} className="mr-1" />
                          Xác nhận hoàn tất
                        </Button>
                      )}

                      {canCancelSelected && (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={actionLoading}
                          onClick={() => {
                            setCancelReason("");
                            setCancelModalOpen(true);
                          }}
                          className="text-slate-600 border-slate-300 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                        >
                          <Ban size={14} className="mr-1" />
                          Hủy phiếu
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* THÂN CHI TIẾT CUỘN ĐỘC LẬP */}
              <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4">
                <div className="w-full max-w-5xl mx-auto space-y-4">
                  {/* Stepper thanh mảnh + Lý do + Accordion lịch sử (mặc định đóng 1 dòng) */}
                  <div className="bg-surface rounded-xl border border-border px-4 py-3 shadow-sm">

                {/* Thanh trạng thái quy trình 2 cấp (Workflow Stepper) */}
                {(() => {
                  const round = selectedRequest.submitRound || 1;
                  const curStep = selectedRequest.currentStep || 1;
                  const st = selectedRequest.status;
                  const roundSteps = (selectedRequest.approvalSteps || []).filter((s) => s.round === round);
                  const step1 = roundSteps.find((s) => s.stepNumber === 1);
                  const step2 = roundSteps.find((s) => s.stepNumber === 2);

                  const step1State: "done" | "active" | "returned" | "rejected" | "cancelled" | "idle" =
                    step1?.status === "APPROVED"
                      ? "done"
                      : step1?.status === "RETURNED"
                      ? "returned"
                      : step1?.status === "REJECTED"
                      ? "rejected"
                      : st === "APPROVED" || st === "COMPLETED" || (st === "PENDING_APPROVAL" && curStep >= 2)
                      ? "done"
                      : st === "PENDING_APPROVAL" && curStep === 1
                      ? "active"
                      : st === "RETURNED" && curStep === 1
                      ? "returned"
                      : st === "REJECTED" && curStep === 1
                      ? "rejected"
                      : st === "CANCELLED"
                      ? "cancelled"
                      : "idle";

                  const step2State: "done" | "active" | "returned" | "rejected" | "cancelled" | "idle" =
                    step2?.status === "APPROVED"
                      ? "done"
                      : step2?.status === "RETURNED"
                      ? "returned"
                      : step2?.status === "REJECTED"
                      ? "rejected"
                      : st === "APPROVED" || st === "COMPLETED"
                      ? "done"
                      : st === "PENDING_APPROVAL" && curStep >= 2
                      ? "active"
                      : st === "RETURNED" && curStep >= 2
                      ? "returned"
                      : st === "REJECTED" && curStep >= 2
                      ? "rejected"
                      : st === "CANCELLED"
                      ? "cancelled"
                      : "idle";

                  const nodeCls = (s: string) =>
                    s === "done"
                      ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 text-emerald-600"
                      : s === "active"
                      ? "bg-amber-50 dark:bg-amber-950/40 border-amber-400 text-amber-600 ring-2 ring-amber-400/25"
                      : s === "returned"
                      ? "bg-orange-50 dark:bg-orange-950/40 border-orange-400 text-orange-600 ring-2 ring-orange-400/25"
                      : s === "rejected"
                      ? "bg-rose-50 dark:bg-rose-950/40 border-rose-400 text-rose-600"
                      : s === "cancelled"
                      ? "bg-slate-100 dark:bg-slate-800 border-slate-300 text-slate-500"
                      : "bg-app border-border text-muted";

                  const lineCls = (s: string) =>
                    s === "done"
                      ? "bg-emerald-400"
                      : s === "returned"
                      ? "bg-orange-300"
                      : s === "rejected"
                      ? "bg-rose-300"
                      : "bg-border";

                  const renderStepIcon = (s: string) => {
                    if (s === "done") return <CheckCircle2 size={14} />;
                    if (s === "active") return <Clock size={14} />;
                    if (s === "returned") return <RotateCcw size={14} />;
                    if (s === "rejected") return <XCircle size={14} />;
                    if (s === "cancelled") return <Ban size={14} />;
                    return <Clock size={14} />;
                  };

                  const step1Sub =
                    step1?.actedByName ||
                    step1?.assignedName ||
                    selectedRequest.directSupervisorName ||
                    selectedRequest.approverName ||
                    "—";
                  const step2Sub =
                    step2?.actedByName ||
                    (step2State === "done"
                      ? selectedRequest.approverName || "Hành chính"
                      : "Nhóm Hành chính VPP");
                  const finalLabel =
                    st === "REJECTED"
                      ? "Đã từ chối"
                      : st === "CANCELLED"
                      ? "Đã hủy"
                      : st === "COMPLETED"
                      ? "Hoàn tất"
                      : st === "APPROVED"
                      ? "Chờ bàn giao"
                      : "Bàn giao";
                  const finalSub =
                    st === "COMPLETED"
                      ? formatDateTime(selectedRequest.completedAt || selectedRequest.approvedAt)
                      : st === "APPROVED"
                      ? `Duyệt ${formatDateTime(selectedRequest.approvedAt)}`
                      : st === "REJECTED"
                      ? selectedRequest.rejectReason || formatDateTime(selectedRequest.rejectedAt)
                      : st === "CANCELLED"
                      ? selectedRequest.cancelReason || formatDateTime(selectedRequest.cancelledAt)
                      : "Chờ duyệt 2 cấp";

                  return (
                    <>
                      {/* Stepper ngang thanh mảnh */}
                      <div className="overflow-x-auto">
                        <div className="flex items-start gap-1.5 min-w-[460px]">
                          {/* Step 0: Tạo đơn */}
                          <div className="flex-1 min-w-0 flex flex-col items-center text-center">
                            <div className={cn("w-7 h-7 rounded-full border flex items-center justify-center flex-shrink-0", nodeCls("done"))}>
                              <CheckCircle2 size={14} />
                            </div>
                            <div className="mt-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                              Tạo đơn {round > 1 ? `(V${round})` : ""}
                            </div>
                            <div
                              className="text-[11px] text-muted min-w-0 truncate max-w-full px-1"
                              title={selectedRequest.userName}
                            >
                              {selectedRequest.userName}
                            </div>
                          </div>

                          <div className={cn("h-[2px] flex-1 max-w-[48px] mt-3.5 rounded-full flex-shrink-0", lineCls(step1State === "idle" ? "done" : step1State))} />

                          {/* Step 1: QL trực tiếp */}
                          <div className={cn("flex-1 min-w-0 flex flex-col items-center text-center", step1State === "idle" && "opacity-60")}>
                            <div className={cn("w-7 h-7 rounded-full border flex items-center justify-center flex-shrink-0", nodeCls(step1State))}>
                              {renderStepIcon(step1State)}
                            </div>
                            <div className="mt-1.5 text-[11px] font-bold text-main whitespace-nowrap">
                              B1: QL trực tiếp
                            </div>
                            <div
                              className="text-[11px] text-muted min-w-0 truncate max-w-full px-1"
                              title={step1Sub}
                            >
                              {step1Sub}
                            </div>
                          </div>

                          <div className={cn("h-[2px] flex-1 max-w-[48px] mt-3.5 rounded-full flex-shrink-0", lineCls(step1State))} />

                          {/* Step 2: Hành chính */}
                          <div className={cn("flex-1 min-w-0 flex flex-col items-center text-center", step2State === "idle" && "opacity-60")}>
                            <div className={cn("w-7 h-7 rounded-full border flex items-center justify-center flex-shrink-0", nodeCls(step2State))}>
                              {renderStepIcon(step2State)}
                            </div>
                            <div className="mt-1.5 text-[11px] font-bold text-main whitespace-nowrap">
                              B2: Hành chính
                            </div>
                            <div
                              className="text-[11px] text-muted min-w-0 truncate max-w-full px-1"
                              title={step2Sub}
                            >
                              {step2Sub}
                            </div>
                          </div>

                          <div
                            className={cn(
                              "h-[2px] flex-1 max-w-[48px] mt-3.5 rounded-full flex-shrink-0",
                              st === "COMPLETED"
                                ? "bg-teal-400"
                                : lineCls(step2State)
                            )}
                          />

                          {/* Step 3: Bàn giao */}
                          <div
                            className={cn(
                              "flex-1 min-w-0 flex flex-col items-center text-center",
                              st !== "COMPLETED" && st !== "APPROVED" && st !== "REJECTED" && st !== "CANCELLED" && "opacity-60"
                            )}
                          >
                            <div
                              className={cn(
                                "w-7 h-7 rounded-full border flex items-center justify-center flex-shrink-0",
                                st === "COMPLETED"
                                  ? "bg-teal-50 dark:bg-teal-950/40 border-teal-400 text-teal-600 ring-2 ring-teal-400/25"
                                  : st === "APPROVED"
                                  ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 text-emerald-600"
                                  : st === "REJECTED"
                                  ? "bg-rose-50 dark:bg-rose-950/40 border-rose-400 text-rose-600"
                                  : st === "CANCELLED"
                                  ? "bg-slate-100 dark:bg-slate-800 border-slate-300 text-slate-500"
                                  : "bg-app border-border text-muted"
                              )}
                            >
                              {st === "REJECTED" ? (
                                <XCircle size={14} />
                              ) : st === "CANCELLED" ? (
                                <Ban size={14} />
                              ) : st === "COMPLETED" ? (
                                <PackageCheck size={14} />
                              ) : (
                                <CheckCircle2 size={14} />
                              )}
                            </div>
                            <div className="mt-1.5 text-[11px] font-bold text-main whitespace-nowrap">
                              {finalLabel}
                            </div>
                            <div
                              className="text-[11px] text-muted min-w-0 truncate max-w-full px-1"
                              title={finalSub}
                            >
                              {finalSub}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Banner lý do Trả về / Từ chối / Hủy */}
                      {st === "RETURNED" && selectedRequest.returnReason && (
                        <div className="mt-3 p-3 rounded-lg bg-orange-50/90 dark:bg-orange-950/30 border border-orange-200 text-xs text-orange-900 dark:text-orange-200">
                          <strong>Yêu cầu chỉnh sửa:</strong> {selectedRequest.returnReason}
                        </div>
                      )}
                      {st === "REJECTED" && selectedRequest.rejectReason && (
                        <div className="mt-3 p-3 rounded-lg bg-rose-50/90 dark:bg-rose-950/30 border border-rose-200 text-xs text-rose-900 dark:text-rose-200">
                          <strong>Lý do từ chối:</strong> {selectedRequest.rejectReason}
                        </div>
                      )}
                      {st === "CANCELLED" && (
                        <div className="mt-3 p-3 rounded-lg bg-slate-100 dark:bg-slate-800/60 border border-slate-300 text-xs text-slate-700 dark:text-slate-300">
                          <strong>Phiếu đã hủy</strong>
                          {selectedRequest.cancelledByName ? ` bởi ${selectedRequest.cancelledByName}` : ""}
                          {selectedRequest.cancelReason ? ` — Lý do: ${selectedRequest.cancelReason}` : ""}
                        </div>
                      )}

                      {/* Lịch sử phê duyệt (Accordion — mặc định đóng 1 dòng) */}
                      {Array.isArray(selectedRequest.approvalSteps) && selectedRequest.approvalSteps.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-border/70">
                          <button
                            type="button"
                            onClick={() => setShowApprovalHistory((v) => !v)}
                            aria-expanded={showApprovalHistory}
                            className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-app/70 hover:bg-app border border-border/60 text-xs transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise/60"
                          >
                            <span className="font-semibold text-main whitespace-nowrap">
                              Lịch sử phê duyệt ({selectedRequest.approvalSteps.length} bước)
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-turquoise-ink whitespace-nowrap">
                              <span>{showApprovalHistory ? "Thu gọn" : "Xem chi tiết"}</span>
                              <ChevronDown
                                size={14}
                                className={cn(
                                  "transition-transform duration-200",
                                  showApprovalHistory && "rotate-180"
                                )}
                              />
                            </span>
                          </button>

                          {showApprovalHistory && (
                            <div className="mt-2 space-y-1.5">
                              {selectedRequest.approvalSteps.map((step) => (
                                <div
                                  key={step.id}
                                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-app/70 border border-border/60 text-xs"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="px-1.5 py-0.5 rounded bg-muted/15 text-[10px] font-bold text-muted whitespace-nowrap">
                                      Vòng {step.round} · B{step.stepNumber}
                                    </span>
                                    <span className="font-semibold text-main truncate">{step.stepName}</span>
                                    <span className="text-muted truncate">
                                      ({step.actedByName || step.assignedName || "—"})
                                    </span>
                                    {step.comment && (
                                      <span className="text-muted italic truncate" title={step.comment}>
                                        — &ldquo;{step.comment}&rdquo;
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2 flex-shrink-0">
                                    <span
                                      className={cn(
                                        "px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap",
                                        step.status === "APPROVED"
                                          ? "bg-emerald-100 text-emerald-700"
                                          : step.status === "RETURNED"
                                          ? "bg-orange-100 text-orange-700"
                                          : step.status === "REJECTED"
                                          ? "bg-rose-100 text-rose-700"
                                          : step.status === "SKIPPED"
                                          ? "bg-slate-200 text-slate-600"
                                          : "bg-amber-100 text-amber-700"
                                      )}
                                    >
                                      {step.status === "APPROVED"
                                        ? "Đã duyệt"
                                        : step.status === "RETURNED"
                                        ? "Trả chỉnh sửa"
                                        : step.status === "REJECTED"
                                        ? "Từ chối"
                                        : step.status === "SKIPPED"
                                        ? "Bỏ qua"
                                        : "Chờ duyệt"}
                                    </span>
                                    {step.actedAt && (
                                      <span className="text-[11px] text-muted tabular-nums whitespace-nowrap">
                                        {formatDateTime(step.actedAt)}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              {/* FOCUS CHÍNH: BẢNG DANH SÁCH VẬT PHẨM VPP (ITEM LIST) — Sticky thead, không cắt cột THÀNH TIỀN */}
              {(() => {
                const reqItems = selectedRequest.items || [];
                const hasReuseQty = reqItems.some((i) => (i.reuseQuantity ?? 0) > 0);
                const showSplitCols = editingLines;

                return (
                  <div className="bg-surface rounded-xl border-2 border-turquoise/40 shadow-sm">
                    <div className="px-4 py-2.5 rounded-t-[10px] bg-gradient-to-r from-[#16315E] to-[#1e427d] text-white flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Package size={15} className="text-turquoise shrink-0" />
                        <h4 className="text-xs sm:text-sm font-bold tracking-wide uppercase whitespace-nowrap">
                          Danh sách vật phẩm VPP ({reqItems.length} mặt hàng)
                        </h4>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {canAccessManagement &&
                          (selectedRequest.status === "PENDING_APPROVAL" || selectedRequest.status === "APPROVED") && (
                            editingLines ? (
                              <>
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  disabled={savingLines}
                                  onClick={() => setEditingLines(false)}
                                  className="bg-white/15 text-white border-white/30 hover:bg-white/25 whitespace-nowrap cursor-pointer"
                                >
                                  Hủy
                                </Button>
                                <Button
                                  type="button"
                                  variant="primary"
                                  size="sm"
                                  loading={savingLines}
                                  onClick={handleSaveLineItems}
                                  className="bg-turquoise text-[#16315E] hover:bg-turquoise/90 font-bold whitespace-nowrap cursor-pointer"
                                >
                                  Lưu phân bổ
                                </Button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => startEditLines(selectedRequest)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold whitespace-nowrap transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                              >
                                <Edit3 size={12} />
                                <span>Phân bổ / Trạng thái dòng</span>
                              </button>
                            )
                          )}
                        <span className="text-xs text-white/85 whitespace-nowrap tabular-nums">
                          Tổng SL:{" "}
                          <strong className="text-white">
                            {reqItems.reduce((s, i) => s + i.quantity, 0)}
                          </strong>
                        </span>
                        <span className="px-2.5 py-1 rounded-lg bg-turquoise text-[#16315E] text-xs font-extrabold tabular-nums whitespace-nowrap">
                          Tổng tiền: {formatVnd(selectedRequest.totalAmount)}
                        </span>
                      </div>
                    </div>

                    <div className={cn("overflow-x-auto", !showSplitCols && "lg:overflow-x-visible")}>
                      <table
                        className={cn(
                          "w-full text-left border-collapse text-xs",
                          !showSplitCols && "lg:table-fixed"
                        )}
                      >
                        <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 shadow-[0_1px_0_0_var(--border)]">
                          <tr className="border-b border-border text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                            <th className="py-2 px-2 w-8 text-center whitespace-nowrap">#</th>
                            <th className="py-2 px-2 min-w-[160px] whitespace-nowrap">Tên vật phẩm</th>
                            <th className="py-2 px-2 w-14 text-center whitespace-nowrap">ĐVT</th>
                            <th className={cn("py-2 px-2 text-right whitespace-nowrap", hasReuseQty && !showSplitCols ? "w-24" : "w-14")}>
                              SL
                            </th>
                            {showSplitCols && (
                              <>
                                <th className="py-2 px-2 w-20 text-right whitespace-nowrap">Tái SD</th>
                                <th className="py-2 px-2 w-20 text-right whitespace-nowrap">Mua mới</th>
                              </>
                            )}
                            <th className="py-2 px-2 w-28 text-center whitespace-nowrap">Trạng thái</th>
                            <th className="py-2 px-2 w-24 text-right whitespace-nowrap">Đơn giá</th>
                            <th className="py-2 px-2 w-28 text-right whitespace-nowrap">Thành tiền</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border text-xs">
                          {reqItems.map((item, idx) => {
                            const draft = lineDrafts[item.id];
                            const isDeclined = (editingLines ? draft?.itemStatus : item.itemStatus) === "DECLINED";
                            const stKey = item.itemStatus || "PENDING";
                            const stMeta = ITEM_STATUS_META[stKey] || ITEM_STATUS_META.PENDING;
                            const displayReuse = item.reuseQuantity ?? 0;
                            const displayNew = item.newQuantity ?? item.quantity;
                            const previewTotal = editingLines && selectedRequest.status === "PENDING_APPROVAL"
                              ? (draft?.itemStatus === "DECLINED" ? 0 : (draft?.newQuantity ?? displayNew) * item.unitPrice)
                              : item.totalPrice;
                            const itemMetaLabel = `${item.itemCode ? `#${item.itemCode} · ` : ""}${item.category || "VPP"}`;

                            return (
                              <tr
                                key={item.id || idx}
                                className={cn(
                                  "hover:bg-muted/5 transition-colors duration-150",
                                  isDeclined && "opacity-55 bg-rose-50/30"
                                )}
                              >
                                <td className="py-2 px-2 text-center text-xs text-muted font-medium tabular-nums whitespace-nowrap">
                                  {idx + 1}
                                </td>
                                <td className="py-2 px-2 min-w-[160px]">
                                  <div
                                    className="text-xs font-semibold text-main line-clamp-2 leading-snug"
                                    title={item.itemName}
                                  >
                                    {item.itemName}
                                  </div>
                                  <div
                                    className="text-[11px] text-muted truncate mt-0.5"
                                    title={itemMetaLabel}
                                  >
                                    {itemMetaLabel}
                                  </div>
                                </td>
                                <td className="py-2 px-2 text-center text-xs font-medium text-main whitespace-nowrap">
                                  {item.unit}
                                </td>
                                <td className="py-2 px-2 text-right whitespace-nowrap tabular-nums">
                                  <span className="inline-flex items-center justify-center min-w-[1.75rem] px-1.5 py-0.5 rounded-md bg-turquoise/15 text-turquoise-ink font-bold text-xs tabular-nums">
                                    {item.quantity}
                                  </span>
                                  {!showSplitCols && displayReuse > 0 && (
                                    <div
                                      className="text-[10px] text-muted mt-0.5 tabular-nums whitespace-nowrap"
                                      title={`Tái sử dụng: ${displayReuse}, Mua mới: ${displayNew}`}
                                    >
                                      {displayReuse} tái SD · {displayNew} mới
                                    </div>
                                  )}
                                </td>
                                {showSplitCols && (
                                  <>
                                    <td className="py-2 px-2 text-right text-xs tabular-nums whitespace-nowrap">
                                      {selectedRequest.status === "PENDING_APPROVAL" ? (
                                        <input
                                          type="number"
                                          min={0}
                                          max={item.quantity}
                                          value={draft?.reuseQuantity ?? 0}
                                          onChange={(e) => {
                                            const val = Math.max(0, Math.min(item.quantity, parseInt(e.target.value, 10) || 0));
                                            setLineDrafts((prev) => ({
                                              ...prev,
                                              [item.id]: {
                                                ...prev[item.id],
                                                reuseQuantity: val,
                                                newQuantity: Math.max(0, item.quantity - val),
                                              },
                                            }));
                                          }}
                                          className="w-16 px-1.5 py-1 text-right rounded border border-border bg-surface text-main font-semibold tabular-nums"
                                        />
                                      ) : (
                                        <span className="text-muted font-medium">{displayReuse}</span>
                                      )}
                                    </td>
                                    <td className="py-2 px-2 text-right text-xs tabular-nums whitespace-nowrap">
                                      {selectedRequest.status === "PENDING_APPROVAL" ? (
                                        <input
                                          type="number"
                                          min={0}
                                          max={item.quantity}
                                          value={draft?.newQuantity ?? displayNew}
                                          onChange={(e) => {
                                            const val = Math.max(0, Math.min(item.quantity, parseInt(e.target.value, 10) || 0));
                                            setLineDrafts((prev) => ({
                                              ...prev,
                                              [item.id]: {
                                                ...prev[item.id],
                                                newQuantity: val,
                                                reuseQuantity: Math.min(prev[item.id]?.reuseQuantity ?? 0, item.quantity - val),
                                              },
                                            }));
                                          }}
                                          className="w-16 px-1.5 py-1 text-right rounded border border-border bg-surface text-main font-semibold tabular-nums"
                                        />
                                      ) : (
                                        <span className="font-semibold text-main">{displayNew}</span>
                                      )}
                                    </td>
                                  </>
                                )}
                                <td className="py-2 px-2 text-center whitespace-nowrap">
                                  {editingLines && !(selectedRequest.status === "APPROVED" && item.itemStatus === "DECLINED") ? (
                                    <select
                                      value={draft?.itemStatus || stKey}
                                      onChange={(e) =>
                                        setLineDrafts((prev) => ({
                                          ...prev,
                                          [item.id]: { ...prev[item.id], itemStatus: e.target.value },
                                        }))
                                      }
                                      className="px-1.5 py-1 text-[11px] rounded border border-border bg-surface text-main cursor-pointer max-w-full"
                                    >
                                      {selectedRequest.status === "PENDING_APPROVAL" ? (
                                        <>
                                          <option value="PENDING">Chờ duyệt</option>
                                          <option value="APPROVED">Duyệt dòng</option>
                                          <option value="DECLINED">Từ chối dòng</option>
                                        </>
                                      ) : (
                                        <>
                                          <option value="APPROVED">Đã duyệt</option>
                                          <option value="COMPLETE_REUSED">Đã giao (Tái SD)</option>
                                          <option value="COMPLETE_NEW">Đã giao (Mua mới)</option>
                                          <option value="COMPLETE_ALL">Hoàn tất</option>
                                        </>
                                      )}
                                    </select>
                                  ) : (
                                    <span
                                      className={cn("inline-block max-w-full truncate align-middle px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap", stMeta.cls)}
                                      title={stMeta.label}
                                    >
                                      {stMeta.label}
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-2 text-right text-xs text-muted tabular-nums whitespace-nowrap">
                                  {formatVnd(item.unitPrice)}
                                </td>
                                <td className="py-2 px-2 text-right text-xs font-bold text-main tabular-nums whitespace-nowrap">
                                  {formatVnd(previewTotal)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="border-t-2 border-border bg-app/70">
                            <td
                              colSpan={3}
                              className="py-2.5 px-2 text-right text-xs font-bold uppercase text-muted whitespace-nowrap rounded-bl-[10px]"
                            >
                              Tổng cộng thanh toán:
                            </td>
                            <td className="py-2.5 px-2 text-right font-bold text-main text-xs tabular-nums whitespace-nowrap">
                              {reqItems.reduce((s, i) => s + i.quantity, 0)}
                            </td>
                            <td colSpan={showSplitCols ? 4 : 2} className="py-2.5 px-2" />
                            <td className="py-2.5 px-2 text-right text-xs sm:text-sm font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap rounded-br-[10px]">
                              {formatVnd(selectedRequest.totalAmount)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                );
              })()}

              {/* Thông tin Người yêu cầu & Vị trí giao nhận */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-surface rounded-xl border border-border p-4 shadow-sm space-y-3">
                  <h5 className="text-xs font-bold uppercase tracking-wider text-muted flex items-center gap-1.5 border-b border-border pb-2">
                    <UserIcon size={14} className="text-turquoise-ink" />
                    Thông tin người yêu cầu
                  </h5>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-muted block">Họ và tên</span>
                      <span className="font-semibold text-main">
                        {selectedRequest.userName}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted block">Phòng ban</span>
                      <span className="font-semibold text-main">
                        {selectedRequest.department || "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted block">Chức danh</span>
                      <span className="font-semibold text-main">
                        {selectedRequest.jobTitle || "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted block">Số điện thoại</span>
                      <span className="font-semibold text-main">
                        {selectedRequest.mobilePhone || "—"}
                      </span>
                    </div>
                    <div className="col-span-2 pt-1 border-t border-border/60">
                      <span className="text-muted block">
                        Direct Supervisor
                      </span>
                      <span className="font-semibold text-main">
                        {selectedRequest.directSupervisorName ||
                          selectedRequest.approverName ||
                          "—"}
                      </span>
                      {selectedRequest.directSupervisorEmail && (
                        <span className="text-muted ml-1">
                          ({selectedRequest.directSupervisorEmail})
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="bg-surface rounded-xl border border-border p-4 shadow-sm space-y-3">
                  <h5 className="text-xs font-bold uppercase tracking-wider text-muted flex items-center gap-1.5 border-b border-border pb-2">
                    <MapPin size={14} className="text-turquoise-ink" />
                    Thông tin Vị trí & Đính kèm
                  </h5>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-muted block">Khu vực (Area)</span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300 font-semibold mt-0.5">
                        {selectedRequest.area}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted block">Tầng (Floor)</span>
                      <span className="font-semibold text-main">
                        {selectedRequest.floor || "—"}
                      </span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-muted block">Địa chỉ (Address)</span>
                      <span className="font-semibold text-main">
                        {selectedRequest.address || "—"}
                      </span>
                    </div>
                    {(selectedRequest.deadlineStock || selectedRequest.deadlineVendor) && (
                      <div className="col-span-2 grid grid-cols-2 gap-2 pt-1 border-t border-border/60">
                        <div>
                          <span className="text-muted block">Hạn giao kho dự kiến</span>
                          <span className="font-semibold text-main">
                            {formatDateTime(selectedRequest.deadlineStock)}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted block">Hạn giao NCC dự kiến</span>
                          <span className="font-semibold text-main">
                            {formatDateTime(selectedRequest.deadlineVendor)}
                          </span>
                        </div>
                      </div>
                    )}
                    <div className="col-span-2 pt-1 border-t border-border/60">
                      <span className="text-muted block mb-1">
                        Tệp đính kèm (Attachment)
                      </span>
                      {Array.isArray(selectedRequest.attachments) &&
                      selectedRequest.attachments.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {selectedRequest.attachments.map((att, i) => {
                            const safeHref = getSafeAttachmentUrl(att?.url);
                            return safeHref ? (
                              <a
                                key={i}
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-muted/10 hover:bg-muted/20 text-main font-medium text-xs"
                              >
                                <Paperclip size={12} />
                                <span>{att.name}</span>
                              </a>
                            ) : (
                              <span
                                key={i}
                                title="Đường dẫn tệp không hợp lệ"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-muted/10 text-muted font-medium text-xs cursor-not-allowed"
                              >
                                <Paperclip size={12} />
                                <span>{att?.name || "Tệp không hợp lệ"}</span>
                              </span>
                            );
                          })}
                        </div>
                      ) : (
                        <span className="text-muted italic">Không có đính kèm</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 2. MODAL TẠO REQUEST MỚI & KHUNG XÁC NHẬN (Cấu trúc 3 tầng cố định: Header + Body cuộn + Footer cố định) */}
      {createModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) {
              setCreateModalOpen(false);
              setConfirmStepOpen(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="vpp-create-modal-title"
            className="w-[96vw] max-w-6xl h-[92dvh] max-h-[92dvh] bg-surface border border-border rounded-xl shadow-2xl flex flex-col overflow-hidden"
          >
            {/* TẦNG 1: HEADER CỐ ĐỊNH */}
            <div className="shrink-0 border-b border-border bg-surface px-5 py-3 flex items-center justify-between gap-3">
              <h2
                id="vpp-create-modal-title"
                className="text-sm sm:text-base font-bold text-main truncate"
              >
                {confirmStepOpen
                  ? editingRequestId
                    ? "Xác nhận nộp lại Yêu cầu Văn phòng phẩm"
                    : "Xác nhận thông tin Yêu cầu Văn phòng phẩm"
                  : editingRequestId
                  ? "Chỉnh sửa & Nộp lại Yêu cầu Văn phòng phẩm"
                  : "Tạo Yêu cầu Văn phòng phẩm mới"}
              </h2>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  if (!submitting) {
                    setCreateModalOpen(false);
                    setConfirmStepOpen(false);
                  }
                }}
                aria-label="Đóng"
                className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-muted hover:text-main hover:bg-muted/15 transition-colors cursor-pointer disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>

            {/* TẦNG 2: BODY CUỘN ĐỘC LẬP */}
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-3 space-y-3">
              {!confirmStepOpen ? (
                <form id="vpp-request-form" onSubmit={handleProceedToConfirm} className="space-y-3">
                  {/* 2.1. Thông tin User nén thành 1 thanh inline gọn (~48px) */}
                  <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1.5 bg-slate-50 dark:bg-slate-800/60 border border-border rounded-lg px-3.5 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0">
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <UserIcon size={13} className="text-turquoise-ink shrink-0" />
                        <span className="text-muted">Người tạo:</span>
                        <strong className="text-main truncate max-w-[160px]" title={userProfile?.name || session?.user?.name || ""}>
                          {userProfile?.name || session?.user?.name || "—"}
                        </strong>
                      </span>
                      <span className="text-border hidden sm:inline">·</span>
                      <span className="inline-flex items-center gap-1 min-w-0">
                        <Building2 size={12} className="text-muted shrink-0" />
                        <span className="text-main font-medium truncate max-w-[150px]" title={userProfile?.department || ""}>
                          {userProfile?.department || "Chưa cập nhật"}
                        </span>
                      </span>
                      <span className="text-border hidden sm:inline">·</span>
                      <span className="inline-flex items-center gap-1 min-w-0">
                        <Briefcase size={12} className="text-muted shrink-0" />
                        <span className="text-main font-medium truncate max-w-[140px]" title={userProfile?.jobTitle || ""}>
                          {userProfile?.jobTitle || "—"}
                        </span>
                      </span>
                      <span className="text-border hidden sm:inline">·</span>
                      <span className="inline-flex items-center gap-1 min-w-0">
                        <UserCheck size={12} className="text-turquoise-ink shrink-0" />
                        <span className="text-muted">QL trực tiếp:</span>
                        <strong
                          className="text-main truncate max-w-[150px]"
                          title={userProfile?.directSupervisor?.email || userProfile?.directSupervisor?.name || ""}
                        >
                          {userProfile?.directSupervisor?.name || "—"}
                        </strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <label htmlFor="vpp-mobile-phone" className="text-muted inline-flex items-center gap-1 whitespace-nowrap">
                        <Phone size={12} />
                        <span>SĐT:</span>
                      </label>
                      <input
                        id="vpp-mobile-phone"
                        type="text"
                        value={mobilePhoneInput}
                        onChange={(e) => setMobilePhoneInput(e.target.value)}
                        placeholder="Số điện thoại..."
                        className="w-32 sm:w-36 px-2 py-1 text-xs font-semibold text-main bg-surface border border-border rounded-md focus:border-turquoise focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* 2.2. Thông tin Vị trí & Mục đích (Full 100% chiều ngang, bỏ hộp xanh lớn) */}
                  <div className="rounded-xl border border-border bg-surface p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold uppercase tracking-wider text-main flex items-center gap-1.5">
                        <MapPin size={14} className="text-turquoise-ink shrink-0" />
                        <span>Vị trí & Mục đích yêu cầu</span>
                      </div>
                      {stationeryConfig && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-[11px] text-sky-800 dark:text-sky-200">
                          <Clock size={11} className="shrink-0" />
                          <span>
                            Hạn giao dự kiến: <strong>{stationeryConfig.deadlineStockDays} ngày</strong> có sẵn ·{" "}
                            <strong>{stationeryConfig.deadlineVendorDays} ngày</strong> đặt NCC
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                      <div className="lg:col-span-3">
                        <label className="block text-xs font-semibold text-main mb-1">
                          Khu vực <span className="text-rose-500">*</span>
                        </label>
                        <div className="flex items-center gap-1.5">
                          {(["Miền Nam", "Miền Bắc"] as const).map((region) => (
                            <button
                              key={region}
                              type="button"
                              onClick={() => setArea(region)}
                              className={cn(
                                "flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold border transition-all whitespace-nowrap shrink-0 cursor-pointer",
                                area === region
                                  ? "bg-[#16315E] text-white border-[#16315E] shadow-sm"
                                  : "bg-app text-main border-border hover:border-turquoise"
                              )}
                            >
                              {region}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="lg:col-span-3">
                        <label htmlFor="vpp-request-type" className="block text-xs font-semibold text-main mb-1">
                          Loại yêu cầu <span className="text-rose-500">*</span>
                        </label>
                        <select
                          id="vpp-request-type"
                          value={requestType}
                          onChange={(e) => setRequestType(e.target.value as "NEW" | "LATE" | "URGENT")}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise font-semibold cursor-pointer"
                        >
                          <option value="NEW">Yêu cầu mới</option>
                          <option value="LATE">Bổ sung / Trễ</option>
                          <option value="URGENT">Khẩn cấp</option>
                        </select>
                      </div>

                      <div className="lg:col-span-4">
                        <label
                          htmlFor="vpp-address"
                          className="block text-xs font-semibold text-main mb-1"
                        >
                          Địa chỉ <span className="text-muted font-normal">(tuỳ chọn)</span>
                        </label>
                        <input
                          id="vpp-address"
                          type="text"
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          placeholder="VD: Tòa nhà Coteccons..."
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise"
                        />
                      </div>

                      <div className="lg:col-span-2">
                        <label
                          htmlFor="vpp-floor"
                          className="block text-xs font-semibold text-main mb-1"
                        >
                          Tầng <span className="text-muted font-normal">(tuỳ chọn)</span>
                        </label>
                        <input
                          id="vpp-floor"
                          type="text"
                          value={floor}
                          onChange={(e) => setFloor(e.target.value)}
                          placeholder="VD: Tầng 5..."
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-8">
                        <label
                          htmlFor="vpp-purpose"
                          className="block text-xs font-semibold text-main mb-1"
                        >
                          Mục đích sử dụng <span className="text-rose-500">*</span>
                        </label>
                        <input
                          id="vpp-purpose"
                          type="text"
                          required
                          value={purpose}
                          onChange={(e) => setPurpose(e.target.value)}
                          placeholder="Nhập mục đích đăng ký văn phòng phẩm..."
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise"
                        />
                      </div>

                      <div className="sm:col-span-4">
                        <label className="block text-xs font-semibold text-main mb-1">
                          Đính kèm <span className="text-muted font-normal">(tuỳ chọn)</span>
                        </label>
                        <label className="flex items-center justify-center gap-1.5 w-full px-2.5 py-1.5 text-xs font-medium rounded-lg border border-dashed border-border hover:border-turquoise bg-app cursor-pointer transition-colors">
                          <Paperclip size={13} className="text-turquoise-ink shrink-0" />
                          <span className="truncate">
                            {uploadingFile
                              ? "Đang tải..."
                              : attachments.length > 0
                              ? `Đã đính kèm (${attachments.length})`
                              : "Chọn tệp đính kèm"}
                          </span>
                          <input
                            type="file"
                            multiple
                            onChange={handleFileUpload}
                            className="hidden"
                          />
                        </label>
                        {attachments.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {attachments.map((att, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-muted/15 text-[11px] text-main"
                              >
                                <span className="truncate max-w-[110px]">{att.name}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAttachments((prev) =>
                                      prev.filter((_, i) => i !== idx)
                                    )
                                  }
                                  className="text-muted hover:text-rose-600 cursor-pointer"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 2.3. Lựa chọn VPP & Danh sách VPP của bạn (2 cột cân đối, cuộn độc lập bên trong) */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {/* Danh sách VPP để nhấn vào add */}
                    <div className="rounded-xl border border-border bg-surface flex flex-col h-[340px] lg:h-[380px] min-h-0 overflow-hidden">
                      <div className="shrink-0 p-2.5 border-b border-border bg-app/60 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-main flex items-center gap-1.5 truncate">
                            <Package size={14} className="text-turquoise-ink shrink-0" />
                            <span className="truncate">Lựa chọn VPP (Nhấn để thêm)</span>
                          </span>
                          <span className="text-[11px] text-muted whitespace-nowrap tabular-nums">
                            {filteredCatalogItems.length} món
                          </span>
                        </div>

                        <div className="flex gap-2">
                          <div className="relative flex-1 min-w-0">
                            <Search
                              size={13}
                              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
                            />
                            <input
                              type="text"
                              value={itemSearch}
                              onChange={(e) => setItemSearch(e.target.value)}
                              placeholder="Tìm kiếm tên VPP, mã VPP..."
                              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise"
                            />
                          </div>
                          <select
                            value={itemCategory}
                            onChange={(e) => setItemCategory(e.target.value)}
                            className="max-w-[160px] px-2 py-1.5 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise cursor-pointer"
                          >
                            <option value="ALL">Mọi danh mục</option>
                            {categories.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border">
                        {catalogLoading ? (
                          <div className="flex justify-center py-12">
                            <Spinner />
                          </div>
                        ) : filteredCatalogItems.length === 0 ? (
                          <div className="p-8 text-center text-xs text-muted">
                            Không tìm thấy vật phẩm VPP phù hợp.
                          </div>
                        ) : (
                          filteredCatalogItems.map((item) => {
                            const inCart = selectedItemsMap[item.id];
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => handleAddItem(item)}
                                className={cn(
                                  "w-full text-left px-3 py-2 flex items-center justify-between gap-2.5 transition-colors cursor-pointer",
                                  inCart
                                    ? "bg-turquoise/10 hover:bg-turquoise/15"
                                    : "hover:bg-muted/10"
                                )}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-xs font-semibold text-main truncate" title={item.name}>
                                      {item.name}
                                    </span>
                                    {inCart && (
                                      <span className="px-1.5 py-0.2 rounded-full bg-turquoise text-[#16315E] text-[10px] font-extrabold whitespace-nowrap shrink-0 tabular-nums">
                                        ×{inCart.quantity}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-muted flex items-center gap-1.5 mt-0.5 min-w-0">
                                    <span className="truncate">{item.category}</span>
                                    <span>·</span>
                                    <span className="whitespace-nowrap">{item.unit}</span>
                                    {item.totalAvailable != null && (
                                      <>
                                        <span>·</span>
                                        <span
                                          className={cn(
                                            "font-semibold tabular-nums whitespace-nowrap",
                                            item.totalAvailable === 0
                                              ? "text-rose-600"
                                              : item.totalAvailable <= 5
                                              ? "text-amber-600"
                                              : "text-emerald-700 dark:text-emerald-400"
                                          )}
                                        >
                                          Tồn: {item.totalAvailable}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                                    {formatVnd(item.unitPrice)}
                                  </span>
                                  <span className="w-6 h-6 rounded-full bg-[#16315E] text-white flex items-center justify-center text-xs shrink-0">
                                    <Plus size={13} />
                                  </span>
                                </div>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* Danh sách VPP của bạn */}
                    <div className="rounded-xl border border-border bg-surface flex flex-col h-[340px] lg:h-[380px] min-h-0 overflow-hidden">
                      <div className="shrink-0 p-2.5 border-b border-border bg-app/60 flex items-center justify-between gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-main flex items-center gap-1.5 truncate">
                          <ShoppingCart size={14} className="text-turquoise-ink shrink-0" />
                          <span className="truncate">Danh sách VPP của bạn ({selectedItemsList.length})</span>
                        </span>
                        {selectedItemsList.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedItemsMap({})}
                            className="text-[11px] text-rose-600 hover:underline font-medium whitespace-nowrap cursor-pointer"
                          >
                            Xóa tất cả
                          </button>
                        )}
                      </div>

                      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border">
                        {selectedItemsList.length === 0 ? (
                          <div className="h-full flex flex-col items-center justify-center p-6 text-center text-xs text-muted">
                            <ShoppingCart size={28} className="text-muted/40 mb-2" />
                            <p className="font-medium text-main">
                              Chưa có vật phẩm nào được chọn
                            </p>
                            <p className="mt-0.5">
                              Nhấn vào vật phẩm ở danh sách bên trái để thêm vào yêu cầu của bạn.
                            </p>
                          </div>
                        ) : (
                          selectedItemsList.map(({ item, quantity }) => {
                            const isOverStock = item.totalAvailable != null && quantity > item.totalAvailable;
                            return (
                              <div
                                key={item.id}
                                className={cn(
                                  "px-3 py-2 flex items-center justify-between gap-2 hover:bg-muted/5",
                                  isOverStock && "bg-rose-50/60 dark:bg-rose-950/20"
                                )}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-semibold text-main truncate" title={item.name}>
                                    {item.name}
                                  </div>
                                  <div className="text-[11px] text-muted tabular-nums flex flex-wrap items-center gap-1">
                                    <span>{formatVnd(item.unitPrice)} / {item.unit}</span>
                                    {item.totalAvailable != null && (
                                      <span
                                        className={cn(
                                          "font-semibold",
                                          isOverStock ? "text-rose-600" : "text-emerald-700 dark:text-emerald-400"
                                        )}
                                      >
                                        · Tồn: {item.totalAvailable}
                                      </span>
                                    )}
                                  </div>
                                  {isOverStock && (
                                    <div className="text-[10px] font-bold text-rose-600 mt-0.5">
                                      Vượt tồn kho hiện tại ({item.totalAvailable})
                                    </div>
                                  )}
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateQuantity(item.id, quantity - 1)}
                                    className="w-6 h-6 rounded border border-border flex items-center justify-center text-main hover:bg-muted/15 cursor-pointer"
                                    aria-label="Giảm số lượng"
                                  >
                                    <Minus size={11} />
                                  </button>
                                  <input
                                    type="number"
                                    min={1}
                                    max={9999}
                                    value={quantity === 0 ? "" : quantity}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      if (raw === "") {
                                        setSelectedItemsMap((prev) => ({
                                          ...prev,
                                          [item.id]: { ...prev[item.id], quantity: 0 },
                                        }));
                                        return;
                                      }
                                      const parsed = parseInt(raw, 10);
                                      if (!isNaN(parsed)) handleUpdateQuantity(item.id, parsed);
                                    }}
                                    onBlur={() => {
                                      if (quantity < 1) handleUpdateQuantity(item.id, 1);
                                    }}
                                    className={cn(
                                      "w-11 text-center text-xs font-bold py-0.5 rounded border bg-surface text-main tabular-nums",
                                      isOverStock ? "border-rose-400 text-rose-600" : "border-border"
                                    )}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateQuantity(item.id, quantity + 1)}
                                    className="w-6 h-6 rounded border border-border flex items-center justify-center text-main hover:bg-muted/15 cursor-pointer"
                                    aria-label="Tăng số lượng"
                                  >
                                    <Plus size={11} />
                                  </button>
                                </div>

                                <div className="text-right min-w-[72px] shrink-0">
                                  <div className="text-xs font-bold text-main tabular-nums whitespace-nowrap">
                                    {formatVnd(item.unitPrice * Math.max(1, quantity))}
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleRemoveItem(item.id)}
                                  className="p-1 text-muted hover:text-rose-600 cursor-pointer shrink-0"
                                  title="Xóa"
                                  aria-label={`Xóa ${item.name}`}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>
                </form>
              ) : (
                /* 2.4. KHUNG XÁC NHẬN NGẮN GỌN GỒM CÁC THÔNG TIN QUAN TRỌNG KHI NHẤN SUBMIT */
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-start gap-2.5">
                    <AlertCircle
                      size={18}
                      className="text-amber-600 shrink-0 mt-0.5"
                    />
                    <div className="text-xs text-main">
                      <p className="font-bold text-amber-900 dark:text-amber-200">
                        Vui lòng kiểm tra lại các thông tin quan trọng trước khi gửi yêu cầu
                      </p>
                      <p className="text-muted mt-0.5">
                        Sau khi xác nhận, yêu cầu sẽ chuyển sang trạng thái{" "}
                        <strong className="text-main">Đang xử lý</strong> và gửi tới người phê duyệt{" "}
                        <strong className="text-main">
                          {userProfile?.directSupervisor?.name || "Người phê duyệt"}
                        </strong>
                        .
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-app/70 p-4 rounded-xl border border-border text-xs">
                    <div>
                      <span className="text-muted block">Người yêu cầu:</span>
                      <strong className="text-main">
                        {userProfile?.name || session?.user?.name}
                      </strong>{" "}
                      {userProfile?.jobTitle ? `(${userProfile.jobTitle})` : ""}
                    </div>
                    <div>
                      <span className="text-muted block">Phòng ban:</span>
                      <strong className="text-main">
                        {userProfile?.department || "—"}
                      </strong>
                    </div>
                    <div>
                      <span className="text-muted block">Direct Supervisor:</span>
                      <strong className="text-turquoise-ink">
                        {userProfile?.directSupervisor?.name || "—"}
                      </strong>
                    </div>
                    <div>
                      <span className="text-muted block">Số điện thoại liên hệ:</span>
                      <strong className="text-main">{mobilePhoneInput || "—"}</strong>
                    </div>
                    <div>
                      <span className="text-muted block">Vị trí nhận VPP:</span>
                      <strong className="text-main">
                        {area}
                        {floor ? ` · Tầng: ${floor}` : ""}
                        {address ? ` · ${address}` : ""}
                      </strong>
                    </div>
                    <div>
                      <span className="text-muted block">Mục đích:</span>
                      <strong className="text-main">{purpose}</strong>
                    </div>
                  </div>

                  {/* Bảng tóm tắt VPP trong khung xác nhận */}
                  <div className="rounded-xl border border-border overflow-hidden">
                    <div className="px-4 py-2.5 bg-app border-b border-border flex items-center justify-between text-xs font-bold text-main">
                      <span>
                        Danh sách VPP đã chọn ({selectedItemsList.length} mặt hàng ·{" "}
                        {totalSelectedQuantity} đơn vị)
                      </span>
                      <span className="text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                        Tổng tiền: {formatVnd(totalAmount)}
                      </span>
                    </div>
                    <div className="max-h-60 overflow-y-auto divide-y divide-border text-xs">
                      {selectedItemsList.map(({ item, quantity }, idx) => (
                        <div
                          key={item.id}
                          className="px-4 py-2 flex items-center justify-between gap-2 bg-surface"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="text-muted mr-2">{idx + 1}.</span>
                            <span className="font-semibold text-main">{item.name}</span>
                            <span className="text-muted ml-2">
                              ({quantity} {item.unit} × {formatVnd(item.unitPrice)})
                            </span>
                          </div>
                          <span className="font-bold text-main tabular-nums whitespace-nowrap">
                            {formatVnd(item.unitPrice * quantity)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* TẦNG 3: FOOTER NEO CỐ ĐỊNH DƯỚI ĐÁY MODAL (KHÔNG BAO GIỜ BỊ CẮT ĐÁY) */}
            <div className="shrink-0 border-t border-border bg-slate-50 dark:bg-slate-900/70 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-muted font-medium">Tổng tiền:</span>
                  <span className="text-base sm:text-lg font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                    {formatVnd(totalAmount)}
                  </span>
                </div>
                <span className="text-muted tabular-nums whitespace-nowrap">
                  <strong className="text-main">{selectedItemsList.length}</strong> loại VPP ·{" "}
                  <strong className="text-main">{totalSelectedQuantity}</strong> SP
                </span>
                {overStockItems.length > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[11px] font-bold whitespace-nowrap">
                    <AlertCircle size={12} />
                    {overStockItems.length} món vượt tồn kho
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 ml-auto">
                {!confirmStepOpen ? (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setCreateModalOpen(false)}
                      className="whitespace-nowrap cursor-pointer"
                    >
                      Hủy
                    </Button>
                    <Button
                      type="submit"
                      form="vpp-request-form"
                      variant="primary"
                      size="sm"
                      className="whitespace-nowrap cursor-pointer"
                    >
                      <span>{editingRequestId ? "Nộp lại yêu cầu" : "Gửi yêu cầu"}</span>
                      <ArrowRight size={14} className="ml-1" />
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={submitting}
                      onClick={() => setConfirmStepOpen(false)}
                      className="whitespace-nowrap cursor-pointer"
                    >
                      <ChevronLeft size={14} className="mr-1" />
                      Quay lại chỉnh sửa
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      loading={submitting}
                      onClick={handleConfirmSubmit}
                      className="whitespace-nowrap cursor-pointer"
                    >
                      <CheckCircle2 size={14} className="mr-1" />
                      Xác nhận & Gửi yêu cầu
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Xác nhận Phê duyệt (Bước 1 / Bước 2 trừ kho) */}
      <Modal
        open={approveConfirmOpen}
        onClose={() => {
          if (!actionLoading) setApproveConfirmOpen(false);
        }}
        title={
          (selectedRequest?.currentStep || 1) < (selectedRequest?.totalSteps || 2)
            ? `Xác nhận duyệt Bước 1 — ${selectedRequest?.requestCode || ""}`
            : `Xác nhận phê duyệt Bước 2 — ${selectedRequest?.requestCode || ""}`
        }
      >
        <div className="space-y-4">
          {(selectedRequest?.currentStep || 1) < (selectedRequest?.totalSteps || 2) ? (
            <p className="text-xs text-main leading-relaxed">
              Bạn xác nhận phê duyệt <strong>Bước 1 (Quản lý trực tiếp)</strong> cho phiếu{" "}
              <strong>{selectedRequest?.requestCode}</strong>? Phiếu sẽ được chuyển tiếp sang nhóm{" "}
              <strong>Hành chính (Bước 2)</strong> để duyệt và xuất kho.
            </p>
          ) : (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
              <p>
                <strong>Xác nhận phê duyệt cuối (Bước 2 — Hành chính):</strong>
              </p>
              <p>
                Hệ thống sẽ chuyển phiếu <strong>{selectedRequest?.requestCode}</strong> sang trạng thái{" "}
                <strong>Đã duyệt</strong> và <strong>tự động trừ tồn kho</strong> cho các dòng vật tư hợp lệ (tổng tiền:{" "}
                <strong>{formatVnd(selectedRequest?.totalAmount || 0)}</strong>).
              </p>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={actionLoading}
              onClick={() => setApproveConfirmOpen(false)}
            >
              Đóng
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={actionLoading}
              onClick={async () => {
                if (!selectedRequest) return;
                await handleApproveRequest(selectedRequest);
                setApproveConfirmOpen(false);
              }}
              className="bg-emerald-600 hover:bg-emerald-700"
            >
              <CheckCircle2 size={14} className="mr-1" />
              Xác nhận phê duyệt
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Từ chối yêu cầu */}
      <Modal
        open={rejectModalOpen}
        onClose={() => {
          if (!actionLoading) setRejectModalOpen(false);
        }}
        title={`Từ chối yêu cầu ${selectedRequest?.requestCode || ""}`}
      >
        <div className="space-y-4">
          <div>
            <label
              htmlFor="vpp-reject-reason"
              className="block text-xs font-semibold text-main mb-1.5"
            >
              Lý do từ chối
            </label>
            <textarea
              id="vpp-reject-reason"
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Nhập lý do từ chối yêu cầu văn phòng phẩm..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise resize-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={actionLoading}
              onClick={() => setRejectModalOpen(false)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={actionLoading}
              onClick={handleRejectRequest}
              className="bg-rose-600 hover:bg-rose-700"
            >
              Xác nhận từ chối
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Yêu cầu chỉnh sửa (RETURNED) */}
      <Modal
        open={returnModalOpen}
        onClose={() => {
          if (!actionLoading) setReturnModalOpen(false);
        }}
        title={`Trả yêu cầu chỉnh sửa ${selectedRequest?.requestCode || ""}`}
      >
        <div className="space-y-4">
          <div>
            <label
              htmlFor="vpp-return-reason"
              className="block text-xs font-semibold text-main mb-1.5"
            >
              Nội dung cần chỉnh sửa <span className="text-rose-500">*</span>
            </label>
            <textarea
              id="vpp-return-reason"
              rows={3}
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="Nhập nội dung yêu cầu người tạo chỉnh sửa trước khi nộp lại..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise resize-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={actionLoading}
              onClick={() => setReturnModalOpen(false)}
            >
              Đóng
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={actionLoading}
              onClick={handleReturnRequest}
              className="bg-orange-600 hover:bg-orange-700"
            >
              Xác nhận trả chỉnh sửa
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Hủy phiếu (CANCELLED) */}
      <Modal
        open={cancelModalOpen}
        onClose={() => {
          if (!actionLoading) setCancelModalOpen(false);
        }}
        title={`Hủy phiếu yêu cầu ${selectedRequest?.requestCode || ""}`}
      >
        <div className="space-y-4">
          {selectedRequest?.status === "APPROVED" && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 text-xs text-amber-900 dark:text-amber-200">
              <strong>Lưu ý:</strong> Phiếu này đã được phê duyệt và trừ tồn kho. Khi hủy, hệ thống sẽ tự động <strong>hoàn lại số lượng tồn kho</strong> vào kho VPP.
            </div>
          )}
          <div>
            <label
              htmlFor="vpp-cancel-reason"
              className="block text-xs font-semibold text-main mb-1.5"
            >
              Lý do hủy phiếu
            </label>
            <textarea
              id="vpp-cancel-reason"
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Nhập lý do hủy yêu cầu (không bắt buộc)..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-surface text-main focus:outline-none focus:border-turquoise resize-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={actionLoading}
              onClick={() => setCancelModalOpen(false)}
            >
              Đóng
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={actionLoading}
              onClick={handleCancelRequest}
              className="bg-slate-700 hover:bg-slate-800"
            >
              Xác nhận hủy phiếu
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default function StationeryPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center h-full">
          <Spinner />
        </div>
      }
    >
      <StationeryMainContent />
    </Suspense>
  );
}
