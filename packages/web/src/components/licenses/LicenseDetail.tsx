"use client";

import { useState, useEffect } from "react";
import { useSession } from "next-auth/react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Copy, Check, Eye, EyeOff, Edit2, Trash2, Calendar, CreditCard, Key, ShieldCheck, User as UserIcon, Building, FileText, Search, X, AlertTriangle, Tag, Hash, DollarSign, CheckCircle2, Clock, XCircle, } from "lucide-react";
import { cn, formatDateOnly } from "@/lib/utils";
import type { License, Status } from "@/types";

interface LicenseDetailProps {
    selected: License;
    onUpdate?: (updated?: License) => void;
}

interface AdminUser {
    id: string;
    name: string;
    email: string;
    role: string;
}

const LICENSE_TYPES = [
    "Perpetual",
    "Subscription",
    "Trial",
    "OEM",
    "Volume",
    "Open Source",
    "Freeware",
    "Shareware",
] as const;

const PAYMENT_STATUS_OPTIONS = [
    { value: "PAID", label: "Đã thanh toán" },
    { value: "PENDING", label: "Chờ thanh toán" },
    { value: "NOT_PAID", label: "Chưa thanh toán" },
] as const;

const APPROVAL_STATUS_OPTIONS = [
    { value: "PENDING", label: "Chờ duyệt" },
    { value: "APPROVED", label: "Đã duyệt" },
    { value: "REJECTED", label: "Từ chối" },
    { value: "CANCELLED", label: "Đã hủy" },
] as const;

const inputClass =
    "w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface text-main outline-none focus:border-[#10CFC9] focus:ring-2 focus:ring-[#10CFC9]/15 transition-colors disabled:opacity-50";

const labelClass = "block text-[11px] font-semibold text-muted mb-1";

export function LicenseDetail({ selected, onUpdate }: LicenseDetailProps) {
    const { data: session } = useSession();
    const role = (session?.user as any)?.role ?? "";
    const canEdit = ["ADMIN", "IT"].includes(role);
    const isIT = role === "IT";
    const isAdmin = role === "ADMIN";

    // ── Key Mask & Copy ───────────────────────────────────────────────────────
    const [showKey, setShowKey] = useState(false);
    const [copied, setCopied] = useState(false);

    const handleCopyKey = () => {
        if (!selected.key) return;
        navigator.clipboard.writeText(selected.key);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    // ── Edit Modal State ─────────────────────────────────────────────────────
    const [editOpen, setEditOpen] = useState(false);
    const [name, setName] = useState(selected.name);
    const [manufacturer, setManufacturer] = useState(selected.manufacturer);
    const [version, setVersion] = useState(selected.version ?? "");
    const [licenseKey, setLicenseKey] = useState(selected.key ?? "");
    const [licenseType, setLicenseType] = useState(selected.type);
    const [quantity, setQuantity] = useState(String(selected.quantity));
    const [purchaseDate, setPurchaseDate] = useState(selected.purchaseDate ? selected.purchaseDate.slice(0, 10) : "");
    const [expiryDate, setExpiryDate] = useState(selected.expiryDate ? selected.expiryDate.slice(0, 10) : "");
    const [renewalDate, setRenewalDate] = useState(selected.renewalDate ? selected.renewalDate.slice(0, 10) : "");
    const [cost, setCost] = useState(selected.cost != null ? String(selected.cost) : "");
    const [vendor, setVendor] = useState(selected.vendor ?? "");
    const [poNumber, setPoNumber] = useState(selected.poNumber ?? "");
    const [notes, setNotes] = useState(selected.notes ?? "");
    const [paymentStatus, setPaymentStatus] = useState<License["paymentStatus"]>(selected.paymentStatus);
    const [approvalStatus, setApprovalStatus] = useState<License["approvalStatus"]>(selected.approvalStatus);

    const [assigneeId, setAssigneeId] = useState<string>(selected.assigneeId ?? "");
    const [assigneeName, setAssigneeName] = useState<string>(selected.assignee?.name ?? "");
    const [userSearch, setUserSearch] = useState(selected.assignee?.name ?? "");
    const [userResults, setUserResults] = useState<AdminUser[]>([]);
    const [userSearching, setUserSearching] = useState(false);
    const [showUserDropdown, setShowUserDropdown] = useState(false);

    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);

    const [admins, setAdmins] = useState<AdminUser[]>([]);
    const [selectedApproverId, setSelectedApproverId] = useState(selected.approveAdminId ?? "");

    // Fetch Admin list if IT role to populate approval dropdown
    useEffect(() => {
        if (editOpen && isIT && selected.approvalStatus === "PENDING") {
            fetch("/api/users/search?roles=ADMIN", { credentials: "include" })
                .then((r) => r.json())
                .then((data) => {
                    const list = data?.data ?? data ?? [];
                    const adminsOnly = list.filter((u: any) => u.role === "ADMIN");
                    setAdmins(adminsOnly);
                })
                .catch(() => { });
        }
    }, [editOpen, isIT, selected.approvalStatus]);

    // Sync form state when selected changes
    useEffect(() => {
        setName(selected.name);
        setManufacturer(selected.manufacturer);
        setVersion(selected.version ?? "");
        setLicenseKey(selected.key ?? "");
        setLicenseType(selected.type);
        setQuantity(String(selected.quantity));
        setPurchaseDate(selected.purchaseDate ? selected.purchaseDate.slice(0, 10) : "");
        setExpiryDate(selected.expiryDate ? selected.expiryDate.slice(0, 10) : "");
        setRenewalDate(selected.renewalDate ? selected.renewalDate.slice(0, 10) : "");
        setCost(selected.cost != null ? String(selected.cost) : "");
        setVendor(selected.vendor ?? "");
        setPoNumber(selected.poNumber ?? "");
        setNotes(selected.notes ?? "");
        setPaymentStatus(selected.paymentStatus);
        setApprovalStatus(selected.approvalStatus);
        setAssigneeId(selected.assigneeId ?? "");
        setAssigneeName(selected.assignee?.name ?? "");
        setUserSearch(selected.assignee?.name ?? "");
        setSelectedApproverId(selected.approveAdminId ?? "");
    }, [selected]);

    // ── Delete Confirmation State ─────────────────────────────────────────────
    const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState<string | null>(null);

    // ── User Search Effect for Edit Form ─────────────────────────────────────
    useEffect(() => {
        if (!showUserDropdown) return;
        const q = userSearch.trim();
        if (!q) { setUserResults([]); return; }
        const controller = new AbortController();
        setUserSearching(true);
        fetch(`/api/users/search?q=${encodeURIComponent(q)}&roles=ADMIN,IT`, {
            credentials: "include",
            signal: controller.signal,
        })
            .then((r) => r.json())
            .then((data) => {
                setUserResults(data?.data ?? data ?? []);
                setUserSearching(false);
            })
            .catch(() => setUserSearching(false));
        return () => controller.abort();
    }, [userSearch, showUserDropdown]);

    const selectUser = (u: AdminUser) => {
        setAssigneeId(u.id);
        setAssigneeName(u.name);
        setUserSearch(u.name);
        setShowUserDropdown(false);
    };

    const clearAssignee = () => {
        setAssigneeId("");
        setAssigneeName("");
        setUserSearch("");
        setUserResults([]);
    };

    // Auto calculate logical status
    const calculateLogicalStatus = (pDate: string, eDate: string, payStatus: string, appStatus: string): License["status"] => {
        if (eDate) {
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const exp = new Date(eDate);
            if (exp.getTime() < today.getTime()) {
                return "EXPIRED";
            }
        }
        if (payStatus === "PAID" && appStatus === "APPROVED") {
            return "ACTIVE";
        }
        return "INACTIVE";
    };

    // ── Handle Save ──────────────────────────────────────────────────────────
    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!name.trim()) { setSaveError("Tên sản phẩm là bắt buộc."); return; }
        if (!manufacturer.trim()) { setSaveError("Nhà sản xuất là bắt buộc."); return; }
        if (!licenseType) { setSaveError("Vui lòng chọn loại License."); return; }

        // FIX 1: Chỉ dùng approvalStatus (state hiện tại đang lưu), không kết hợp với
        // selected.approvalStatus (giá trị DB cũ) để tránh validate sai khi Admin
        // đang chuyển từ APPROVED → REJECTED.
        const isApproved = approvalStatus === "APPROVED";
        if (isAdmin || isApproved) {
            if (!licenseKey.trim()) { setSaveError("License Key là bắt buộc."); return; }
            if (!purchaseDate) { setSaveError("Ngày mua là bắt buộc."); return; }
            if (!expiryDate) { setSaveError("Ngày hết hạn là bắt buộc."); return; }
        }

        setSaving(true);
        setSaveError(null);

        const computedStatus = calculateLogicalStatus(purchaseDate, expiryDate, paymentStatus, approvalStatus);

        let finalAssigneeId = assigneeId || null;
        if (isApproved && !finalAssigneeId) {
            finalAssigneeId = selected.requesterId || null;
        }

        // FIX 2: IT + PENDING → không gửi các trường bị giới hạn để tránh backend
        // trả lỗi 403 "Không thể nhập thông tin bổ sung trước khi yêu cầu được duyệt".
        const canSendRestrictedFields = isAdmin || isApproved;

        const body: Record<string, unknown> = {
            name: name.trim(),
            manufacturer: manufacturer.trim(),
            version: version.trim() || null,
            type: licenseType,
            quantity: parseInt(quantity, 10) || 1,
            cost: cost ? parseFloat(cost) : null,
            vendor: vendor.trim() || null,
            poNumber: poNumber.trim() || null,
            notes: notes.trim() || null,
        };

        if (canSendRestrictedFields) {
            body.key = licenseKey.trim() || null;
            body.purchaseDate = purchaseDate || null;
            body.expiryDate = expiryDate || null;
            body.renewalDate = renewalDate || null;
            body.paymentStatus = paymentStatus;
            body.assigneeId = finalAssigneeId;
            body.status = computedStatus;
        }

        if (isAdmin) {
            body.approvalStatus = approvalStatus;
        }

        if (isIT && selected.approvalStatus === "PENDING") {
            body.approverId = selectedApproverId || null;
        }

        try {
            const res = await fetch(`/api/licenses/${selected.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify(body),
            });
            if (!res.ok) {
                let msg = `Lỗi ${res.status}`;
                try { const j = await res.json(); msg = j.error ?? msg; } catch { /* ignore */ }
                throw new Error(msg);
            }
            const resData = await res.json();
            const updatedLicense = resData?.data ?? resData;
            setEditOpen(false);
            if (onUpdate) onUpdate(updatedLicense);
        } catch (err) {
            setSaveError(err instanceof Error ? err.message : "Đã xảy ra lỗi khi cập nhật.");
        } finally {
            setSaving(false);
        }
    };

    // ── Handle Delete ────────────────────────────────────────────────────────
    const handleDelete = async () => {
        setDeleting(true);
        setDeleteError(null);
        try {
            const res = await fetch(`/api/licenses/${selected.id}`, {
                method: "DELETE",
                credentials: "include",
            });
            if (!res.ok) {
                let msg = `Lỗi ${res.status}`;
                try { const j = await res.json(); msg = j.error ?? msg; } catch { /* ignore */ }
                throw new Error(msg);
            }
            setConfirmDeleteOpen(false);
            if (onUpdate) onUpdate();
        } catch (err) {
            setDeleteError(err instanceof Error ? err.message : "Đã xảy ra lỗi khi xóa.");
        } finally {
            setDeleting(false);
        }
    };

    // ── Status Badge Renderers ───────────────────────────────────────────────
    const renderLicenseStatusBadge = (status: License["status"]) => {
        switch (status) {
            case "ACTIVE":
                return (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800">
                        <CheckCircle2 size={12} className="text-emerald-500" />
                        Hoạt động
                    </span>
                );
            case "EXPIRED":
                return (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-50 text-red-700 ring-1 ring-red-200 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-800">
                        <XCircle size={12} className="text-red-500" />
                        Hết hạn
                    </span>
                );
            case "INACTIVE":
            default:
                return (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
                        <Clock size={12} className="text-slate-400" />
                        Không hoạt động
                    </span>
                );
        }
    };

    const renderPaymentBadge = (payment: License["paymentStatus"]) => {
        switch (payment) {
            case "PAID":
                return (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-blue-50 text-blue-700 ring-1 ring-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:ring-blue-800">
                        Đã thanh toán
                    </span>
                );
            case "PENDING":
                return (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-800">
                        Chờ thanh toán
                    </span>
                );
            case "NOT_PAID":
            default:
                return (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-800">
                        Chưa thanh toán
                    </span>
                );
        }
    };

    const renderApprovalBadge = (approval: License["approvalStatus"]) => {
        switch (approval) {
            case "APPROVED":
                return (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800">
                        Đã duyệt
                    </span>
                );
            case "PENDING":
                return (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-800">
                        Chờ duyệt
                    </span>
                );
            case "REJECTED":
                return (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-red-50 text-red-700 ring-1 ring-red-200 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-800">
                        Từ chối
                    </span>
                );
            case "CANCELLED":
            default:
                return (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700">
                        Đã hủy
                    </span>
                );
        }
    };

    return (
        <div className="flex flex-col h-full overflow-y-auto bg-surface text-main">
            {/* Header */}
            <div className="px-6 py-5 border-b border-border bg-surface dark:bg-slate-800 shrink-0">
                <div className="flex items-start justify-between gap-3 mb-2">
                    <div>
                        <span className="text-[11px] font-medium text-muted uppercase tracking-wider block mb-0.5">
                            {selected.manufacturer} {selected.version ? `· v${selected.version}` : ""}
                        </span>
                        <h2 className="font-display text-lg font-semibold text-main dark:text-white leading-snug">
                            {selected.name}
                        </h2>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {canEdit && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => setEditOpen(true)}
                                    className="p-1.5 rounded-lg text-muted hover:bg-muted/10 hover:text-main transition-colors border border-border"
                                    title="Chỉnh sửa License"
                                >
                                    <Edit2 size={14} />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setConfirmDeleteOpen(true)}
                                    className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors border border-red-200 dark:border-red-800"
                                    title="Xóa License"
                                >
                                    <Trash2 size={14} />
                                </button>
                            </>
                        )}
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 mt-3">
                    {renderLicenseStatusBadge(selected.status)}
                    {renderPaymentBadge(selected.paymentStatus)}
                    {renderApprovalBadge(selected.approvalStatus)}
                </div>
            </div>

            <div className="p-6 space-y-6 flex-1">
                {/* FIX 3: Banner trạng thái PENDING — hiển thị cho cả IT và Admin */}
                {selected.approvalStatus === "PENDING" && (
                    <div className="flex items-start gap-3 p-3.5 rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30">
                        <AlertTriangle size={15} className="text-amber-500 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                            {isIT ? (
                                <>
                                    <p className="text-[12px] font-semibold text-amber-800 dark:text-amber-300">
                                        Yêu cầu đang chờ phê duyệt
                                    </p>
                                    <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
                                        {selected.approveAdmin
                                            ? <>Đã gửi đến Admin <strong>{selected.approveAdmin.name}</strong> để phê duyệt. Bạn có thể cập nhật người phê duyệt qua nút chỉnh sửa.</>
                                            : "Chưa có Admin phê duyệt được chỉ định. Hãy chỉnh sửa để chọn lại."
                                        }
                                    </p>
                                </>
                            ) : isAdmin ? (
                                <>
                                    <p className="text-[12px] font-semibold text-amber-800 dark:text-amber-300">
                                        Yêu cầu cần phê duyệt
                                    </p>
                                    <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
                                        {selected.requester
                                            ? <><strong>{selected.requester.name}</strong> đã yêu cầu cấp License này. Nhấn chỉnh sửa để duyệt và nhập thông tin đầy đủ.</>
                                            : "Có yêu cầu cấp License đang chờ. Nhấn chỉnh sửa để duyệt."
                                        }
                                    </p>
                                </>
                            ) : null}
                        </div>
                    </div>
                )}

                {/* License Key Card */}
                <div className="p-4 rounded-xl border border-border bg-app/40 dark:bg-slate-900/40 space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-muted uppercase tracking-wider flex items-center gap-1.5">
                            <Key size={13} className="text-[#10CFC9]" />
                            License Key
                        </span>
                        {/* FIX 4: Ẩn nút Hiện/Ẩn và Copy khi chưa có key */}
                        {selected.key && (
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => setShowKey(!showKey)}
                                    className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-main px-2 py-1 rounded hover:bg-surface transition-colors"
                                >
                                    {showKey ? <EyeOff size={13} /> : <Eye size={13} />}
                                    <span>{showKey ? "Ẩn" : "Hiện"}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={handleCopyKey}
                                    className="inline-flex items-center gap-1 text-[11px] text-[#10CFC9] hover:text-teal-600 px-2 py-1 rounded hover:bg-turquoise/10 transition-colors font-medium"
                                >
                                    {copied ? <Check size={13} /> : <Copy size={13} />}
                                    <span>{copied ? "Đã chép" : "Sao chép"}</span>
                                </button>
                            </div>
                        )}
                    </div>
                    <div className="p-3 rounded-lg bg-surface dark:bg-slate-800 border border-border font-mono text-sm tracking-wider break-all select-all text-main">
                        {selected.key
                            ? (showKey ? selected.key : selected.key.replace(/./g, "•"))
                            : <span className="text-muted italic text-xs">Chưa có license key — sẽ được cung cấp sau khi phê duyệt</span>}
                    </div>
                </div>

                {/* Details Grid */}
                <div className="grid grid-cols-2 gap-4">
                    <div className="p-3.5 rounded-xl border border-border bg-surface dark:bg-slate-800 space-y-1">
                        <span className="text-[11px] text-muted font-medium flex items-center gap-1">
                            <Tag size={12} className="text-muted" />
                            Loại License
                        </span>
                        <p className="text-sm font-semibold text-main">{selected.type}</p>
                    </div>

                    <div className="p-3.5 rounded-xl border border-border bg-surface dark:bg-slate-800 space-y-1">
                        <span className="text-[11px] text-muted font-medium flex items-center gap-1">
                            <Hash size={12} className="text-muted" />
                            Số lượng
                        </span>
                        <p className="text-sm font-semibold text-main tabular-nums">{selected.quantity}</p>
                    </div>

                    <div className="p-3.5 rounded-xl border border-border bg-surface dark:bg-slate-800 space-y-1">
                        <span className="text-[11px] text-muted font-medium flex items-center gap-1">
                            <Calendar size={12} className="text-muted" />
                            Ngày mua
                        </span>
                        <p className="text-sm font-medium text-main tabular-nums">{selected.purchaseDate ? formatDateOnly(selected.purchaseDate) : "—"}</p>
                    </div>

                    <div className="p-3.5 rounded-xl border border-border bg-surface dark:bg-slate-800 space-y-1">
                        <span className="text-[11px] text-muted font-medium flex items-center gap-1">
                            <Calendar size={12} className="text-muted" />
                            Ngày hết hạn
                        </span>
                        <p className="text-sm font-medium text-main tabular-nums">
                            {selected.expiryDate ? formatDateOnly(selected.expiryDate) : "—"}
                        </p>
                    </div>

                    <div className="p-3.5 rounded-xl border border-border bg-surface dark:bg-slate-800 space-y-1">
                        <span className="text-[11px] text-muted font-medium flex items-center gap-1">
                            <Calendar size={12} className="text-muted" />
                            Ngày gia hạn
                        </span>
                        <p className="text-sm font-medium text-main tabular-nums">
                            {selected.renewalDate ? formatDateOnly(selected.renewalDate) : "—"}
                        </p>
                    </div>

                    <div className="p-3.5 rounded-xl border border-border bg-surface dark:bg-slate-800 space-y-1">
                        <span className="text-[11px] text-muted font-medium flex items-center gap-1">
                            <DollarSign size={12} className="text-muted" />
                            Chi phí
                        </span>
                        <p className="text-sm font-medium text-main tabular-nums">
                            {selected.cost != null ? `${selected.cost.toLocaleString("vi-VN")} đ` : "—"}
                        </p>
                    </div>

                    <div className="p-3.5 rounded-xl border border-border bg-surface dark:bg-slate-800 space-y-1">
                        <span className="text-[11px] text-muted font-medium flex items-center gap-1">
                            <Building size={12} className="text-muted" />
                            Nhà cung cấp
                        </span>
                        <p className="text-sm font-medium text-main truncate">{selected.vendor || "—"}</p>
                    </div>

                    <div className="p-3.5 rounded-xl border border-border bg-surface dark:bg-slate-800 space-y-1">
                        <span className="text-[11px] text-muted font-medium flex items-center gap-1">
                            <FileText size={12} className="text-muted" />
                            Số PO / Hóa đơn
                        </span>
                        <p className="text-sm font-medium text-main truncate">{selected.poNumber || "—"}</p>
                    </div>
                </div>

                {/* Manager / Assignee */}
                <div className="p-4 rounded-xl border border-border bg-surface dark:bg-slate-800 space-y-2">
                    <span className="text-[11px] font-semibold text-muted uppercase tracking-wider block">
                        Người quản lý (Admin / IT)
                    </span>
                    {selected.assignee ? (
                        <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-[#10CFC9]/20 text-[#10CFC9] font-bold text-xs flex items-center justify-center uppercase">
                                {selected.assignee.name.charAt(0)}
                            </div>
                            <div className="min-w-0">
                                <p className="text-sm font-semibold text-main truncate">{selected.assignee.name}</p>
                                <p className="text-xs text-muted truncate">{selected.assignee.email}</p>
                            </div>
                        </div>
                    ) : (
                        <p className="text-xs text-muted italic">Chưa phân công người quản lý</p>
                    )}
                </div>

                {/* Approve Admin (chosen by requester) */}
                {selected.approveAdmin && (
                    <div className="p-4 rounded-xl border border-border bg-surface dark:bg-slate-800 space-y-2">
                        <span className="text-[11px] font-semibold text-muted uppercase tracking-wider block">
                            Người phê duyệt yêu cầu (Admin)
                        </span>
                        <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-amber-500/20 text-amber-600 dark:text-amber-400 font-bold text-xs flex items-center justify-center uppercase">
                                {selected.approveAdmin.name.charAt(0)}
                            </div>
                            <div className="min-w-0">
                                <p className="text-sm font-semibold text-main truncate">{selected.approveAdmin.name}</p>
                                <p className="text-xs text-muted truncate">{selected.approveAdmin.email}</p>
                            </div>
                        </div>
                    </div>
                )}

                {/* Notes / Instructions */}
                {selected.notes && (
                    <div className="p-4 rounded-xl border border-border bg-surface dark:bg-slate-800 space-y-2">
                        <span className="text-[11px] font-semibold text-muted uppercase tracking-wider block">
                            Ghi chú &amp; Điều khoản
                        </span>
                        <p className="text-xs text-main leading-relaxed whitespace-pre-wrap">{selected.notes}</p>
                    </div>
                )}
            </div>

            {/* Edit Modal */}
            {editOpen && (
                <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Chỉnh sửa License">
                    <form onSubmit={handleSave} className="flex flex-col gap-5">
                        {/* Section: Basic info */}
                        <section>
                            <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-3 pb-1.5 border-b border-border">
                                Thông tin cơ bản
                            </p>
                            <div className="grid grid-cols-1 gap-3">
                                <div>
                                    <label className={labelClass}>
                                        Tên sản phẩm <span className="text-red-400 font-normal">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        className={inputClass}
                                        required
                                    />
                                </div>
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className={labelClass}>
                                            Nhà sản xuất <span className="text-red-400 font-normal">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            value={manufacturer}
                                            onChange={(e) => setManufacturer(e.target.value)}
                                            className={inputClass}
                                            required
                                        />
                                    </div>
                                    <div>
                                        <label className={labelClass}>Phiên bản</label>
                                        <input
                                            type="text"
                                            value={version}
                                            onChange={(e) => setVersion(e.target.value)}
                                            className={inputClass}
                                        />
                                    </div>
                                </div>
                                {/* FIX 5: Dùng approvalStatus (state hiện tại) thay vì selected.approvalStatus
                                    để field hiển thị/ẩn đúng khi Admin đổi trạng thái phê duyệt trong form */}
                                {(isAdmin || approvalStatus === "APPROVED") && (
                                    <div>
                                        <label className={labelClass}>
                                            License Key <span className="text-red-400 font-normal">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            value={licenseKey}
                                            onChange={(e) => setLicenseKey(e.target.value)}
                                            className={cn(inputClass, "font-mono")}
                                            required={isAdmin || approvalStatus === "APPROVED"}
                                        />
                                    </div>
                                )}
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className={labelClass}>
                                            Loại License <span className="text-red-400 font-normal">*</span>
                                        </label>
                                        <select
                                            value={licenseType}
                                            onChange={(e) => setLicenseType(e.target.value)}
                                            className={inputClass}
                                            required
                                        >
                                            <option value="">— Chọn loại —</option>
                                            {LICENSE_TYPES.map((t) => (
                                                <option key={t} value={t}>{t}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className={labelClass}>
                                            Số lượng <span className="text-red-400 font-normal">*</span>
                                        </label>
                                        <input
                                            type="number"
                                            min={1}
                                            value={quantity}
                                            onChange={(e) => setQuantity(e.target.value)}
                                            className={cn(inputClass, "tabular-nums")}
                                            required
                                        />
                                    </div>
                                </div>
                            </div>
                        </section>

                        {/* Section: Purchase info */}
                        <section>
                            <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-3 pb-1.5 border-b border-border">
                                Thông tin mua hàng
                            </p>
                            <div className="grid grid-cols-1 gap-3">
                                {/* FIX 5 (cont): Dùng approvalStatus state hiện tại cho dates cũng vậy */}
                                {(isAdmin || approvalStatus === "APPROVED") && (
                                    <div className="grid grid-cols-3 gap-3">
                                        <div>
                                            <label className={labelClass}>
                                                Ngày mua <span className="text-red-400 font-normal">*</span>
                                            </label>
                                            <input
                                                type="date"
                                                value={purchaseDate}
                                                onChange={(e) => setPurchaseDate(e.target.value)}
                                                className={cn(inputClass, "tabular-nums")}
                                                required={isAdmin || approvalStatus === "APPROVED"}
                                            />
                                        </div>
                                        <div>
                                            <label className={labelClass}>
                                                Ngày hết hạn <span className="text-red-400 font-normal">*</span>
                                            </label>
                                            <input
                                                type="date"
                                                value={expiryDate}
                                                min={purchaseDate}
                                                onChange={(e) => setExpiryDate(e.target.value)}
                                                className={cn(inputClass, "tabular-nums")}
                                                required={isAdmin || approvalStatus === "APPROVED"}
                                            />
                                        </div>
                                        <div>
                                            <label className={labelClass}>Ngày gia hạn</label>
                                            <input
                                                type="date"
                                                value={renewalDate}
                                                min={purchaseDate}
                                                onChange={(e) => setRenewalDate(e.target.value)}
                                                className={cn(inputClass, "tabular-nums")}
                                            />
                                        </div>
                                    </div>
                                )}

                                <div className="grid grid-cols-3 gap-3">
                                    <div>
                                        <label className={labelClass}>Chi phí (VNĐ)</label>
                                        <input
                                            type="number"
                                            min={0}
                                            step="any"
                                            value={cost}
                                            onChange={(e) => setCost(e.target.value)}
                                            className={cn(inputClass, "tabular-nums")}
                                        />
                                    </div>
                                    <div>
                                        <label className={labelClass}>Nhà cung cấp</label>
                                        <input
                                            type="text"
                                            value={vendor}
                                            onChange={(e) => setVendor(e.target.value)}
                                            className={inputClass}
                                        />
                                    </div>
                                    <div>
                                        <label className={labelClass}>Số PO / Hóa đơn</label>
                                        <input
                                            type="text"
                                            value={poNumber}
                                            onChange={(e) => setPoNumber(e.target.value)}
                                            className={inputClass}
                                        />
                                    </div>
                                </div>

                                {/* FIX 5 (cont): Dùng approvalStatus state (không phải selected) */}
                                {(isAdmin || approvalStatus === "APPROVED") && (
                                    <div>
                                        <label className={labelClass}>Trạng thái thanh toán</label>
                                        <div className={cn("flex gap-2 flex-wrap", approvalStatus !== "APPROVED" && "opacity-60")}>
                                            {PAYMENT_STATUS_OPTIONS.map((opt) => (
                                                <label
                                                    key={opt.value}
                                                    className={cn(
                                                        "relative px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors",
                                                        approvalStatus !== "APPROVED" ? "cursor-not-allowed" : "cursor-pointer hover:border-[#10CFC9]/50",
                                                        paymentStatus === opt.value
                                                            ? "bg-[#16315E] border-[#16315E] text-white"
                                                            : "bg-surface border-border text-muted"
                                                    )}
                                                >
                                                    <input
                                                        type="radio"
                                                        name="editPaymentStatus"
                                                        value={opt.value}
                                                        checked={paymentStatus === opt.value}
                                                        disabled={approvalStatus !== "APPROVED"}
                                                        onChange={() => setPaymentStatus(opt.value as typeof paymentStatus)}
                                                        className="sr-only"
                                                    />
                                                    {opt.label}
                                                </label>
                                            ))}
                                        </div>
                                        {approvalStatus !== "APPROVED" && (
                                            <span className="text-[10px] text-amber-500 mt-1 block">Chỉ khả dụng sau khi yêu cầu được phê duyệt</span>
                                        )}
                                    </div>
                                )}
                            </div>
                        </section>

                        {/* Section: Status & Assignment */}
                        <section>
                            <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-3 pb-1.5 border-b border-border">
                                Trạng thái &amp; Phân công
                            </p>
                            <div className="grid grid-cols-1 gap-3">
                                {isAdmin && (
                                    <div>
                                        <label className={labelClass}>Trạng thái phê duyệt</label>
                                        <div className="flex gap-2 flex-wrap">
                                            {APPROVAL_STATUS_OPTIONS.map((opt) => (
                                                <label
                                                    key={opt.value}
                                                    className={cn(
                                                        "relative cursor-pointer px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors",
                                                        approvalStatus === opt.value
                                                            ? "bg-[#16315E] border-[#16315E] text-white"
                                                            : "bg-surface border-border text-muted hover:border-[#10CFC9]/50"
                                                    )}
                                                >
                                                    <input
                                                        type="radio"
                                                        name="editApprovalStatus"
                                                        value={opt.value}
                                                        checked={approvalStatus === opt.value}
                                                        onChange={() => {
                                                            const nextStatus = opt.value as typeof approvalStatus;
                                                            setApprovalStatus(nextStatus);
                                                            if (nextStatus !== "APPROVED") {
                                                                setPaymentStatus("PENDING");
                                                                clearAssignee();
                                                            }
                                                        }}
                                                        className="sr-only"
                                                    />
                                                    {opt.label}
                                                </label>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {(isAdmin || selected.approvalStatus === "APPROVED") && (
                                    <div className="relative">
                                        <label className={labelClass}>Người quản lý (Admin / IT)</label>
                                        <div className={cn("relative flex items-center", approvalStatus !== "APPROVED" && "opacity-60")}>
                                            <Search size={13} className="absolute left-3 text-muted pointer-events-none" />
                                            <input
                                                type="text"
                                                value={userSearch}
                                                disabled={approvalStatus !== "APPROVED"}
                                                onChange={(e) => {
                                                    setUserSearch(e.target.value);
                                                    setShowUserDropdown(true);
                                                    if (!e.target.value) clearAssignee();
                                                }}
                                                onFocus={() => setShowUserDropdown(true)}
                                                onBlur={() => setTimeout(() => setShowUserDropdown(false), 150)}
                                                placeholder={approvalStatus === "APPROVED" ? "Tìm tên hoặc email admin / IT..." : "Chỉ khả dụng sau khi yêu cầu được phê duyệt..."}
                                                className={cn(inputClass, "pl-8 pr-8", approvalStatus !== "APPROVED" && "cursor-not-allowed")}
                                            />
                                            {assigneeId && approvalStatus === "APPROVED" && (
                                                <button
                                                    type="button"
                                                    onClick={clearAssignee}
                                                    className="absolute right-2.5 text-muted hover:text-main transition-colors"
                                                    aria-label="Xoá người quản lý"
                                                >
                                                    <X size={13} />
                                                </button>
                                            )}
                                        </div>
                                        {showUserDropdown && userSearch.trim() && (
                                            <div className="absolute z-20 mt-1 w-full rounded-lg border border-border bg-surface shadow-lg overflow-hidden">
                                                {userSearching ? (
                                                    <p className="px-3 py-3 text-[12px] text-muted italic">Đang tìm...</p>
                                                ) : userResults.length === 0 ? (
                                                    <p className="px-3 py-3 text-[12px] text-muted italic">Không tìm thấy kết quả.</p>
                                                ) : (
                                                    <ul className="max-h-40 overflow-y-auto divide-y divide-border">
                                                        {userResults.map((u) => (
                                                            <li key={u.id}>
                                                                <button
                                                                    type="button"
                                                                    onMouseDown={(e) => { e.preventDefault(); selectUser(u); }}
                                                                    className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-app transition-colors"
                                                                >
                                                                    <div className="w-6 h-6 rounded-full bg-[#10CFC9]/20 text-[#10CFC9] text-[10px] font-bold flex items-center justify-center flex-shrink-0 uppercase">
                                                                        {u.name.charAt(0)}
                                                                    </div>
                                                                    <div className="min-w-0">
                                                                        <p className="text-[13px] font-medium text-main truncate">{u.name}</p>
                                                                        <p className="text-[11px] text-muted truncate">{u.email} · {u.role}</p>
                                                                    </div>
                                                                </button>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Approver Selection for IT role when pending */}
                                {isIT && selected.approvalStatus === "PENDING" && (
                                    <section className="mt-4">
                                        <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-3 pb-1.5 border-b border-border">
                                            Người phê duyệt yêu cầu <span className="text-red-500">*</span>
                                        </p>
                                        <div className="relative">
                                            <select
                                                value={selectedApproverId}
                                                onChange={(e) => setSelectedApproverId(e.target.value)}
                                                className={inputClass}
                                                required
                                            >
                                                <option value="">-- Chọn Admin phê duyệt --</option>
                                                {admins.map((admin) => (
                                                    <option key={admin.id} value={admin.id}>
                                                        {admin.name} ({admin.email})
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    </section>
                                )}
                            </div>
                        </section>

                        {/* Section: Notes */}
                        <section>
                            <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-3 pb-1.5 border-b border-border">
                                Ghi chú
                            </p>
                            <textarea
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                rows={3}
                                className={cn(inputClass, "resize-none")}
                            />
                        </section>

                        {saveError && (
                            <p className="text-[12px] text-red-600 bg-red-50 border border-red-100 px-3 py-2 rounded-lg">
                                {saveError}
                            </p>
                        )}

                        <div className="sticky bottom-0 bg-surface dark:bg-slate-800 pt-3 pb-2 -mb-4 -mx-6 px-6 border-t border-border flex justify-end gap-2 mt-2 z-10">
                            <Button variant="secondary" size="sm" type="button" onClick={() => setEditOpen(false)} disabled={saving}>
                                Huỷ
                            </Button>
                            <Button variant="primary" size="sm" type="submit" loading={saving} disabled={saving}>
                                Lưu thay đổi
                            </Button>
                        </div>
                    </form>
                </Modal>
            )}

            {/* Confirm Delete Modal */}
            {confirmDeleteOpen && (
                <Modal open={confirmDeleteOpen} onClose={() => setConfirmDeleteOpen(false)} title="Xác nhận xóa License">
                    <div className="space-y-4">
                        <div className="flex items-start gap-3 p-3 rounded-lg bg-red-50 border border-red-100 dark:bg-red-950/40 dark:border-red-900 text-red-800 dark:text-red-200">
                            <AlertTriangle className="w-5 h-5 shrink-0 text-red-500 mt-0.5" />
                            <div className="text-xs leading-relaxed">
                                <p className="font-semibold">Bạn có chắc chắn muốn xóa License này?</p>
                                <p className="mt-1 text-red-600 dark:text-red-300">
                                    License <strong className="font-semibold">{selected.name}</strong> sẽ bị xóa hoàn toàn khỏi hệ thống. Thao tác này không thể hoàn tác.
                                </p>
                            </div>
                        </div>

                        {deleteError && (
                            <p className="text-[12px] text-red-600 bg-red-50 border border-red-100 px-3 py-2 rounded-lg">
                                {deleteError}
                            </p>
                        )}

                        <div className="flex justify-end gap-2 pt-2 border-t border-border">
                            <Button variant="secondary" size="sm" onClick={() => setConfirmDeleteOpen(false)} disabled={deleting}>
                                Huỷ
                            </Button>
                            <Button variant="danger" size="sm" onClick={handleDelete} loading={deleting} disabled={deleting}>
                                Xóa License
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}
        </div>
    );
}