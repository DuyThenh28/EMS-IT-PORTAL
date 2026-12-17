"use client";
import { useState, useEffect } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Search, X } from "lucide-react";
import { useSession } from "next-auth/react";
import { cn } from "@/lib/utils";
import type { License } from "@/types";

// ─── Types ────────────────────────────────────────────────────────────────────

interface AdminUser {
    id: string;
    name: string;
    email: string;
    role: string;
}

interface Props {
    open: boolean;
    onClose: () => void;
    onCreated: () => void;
}

// ─── Constants ────────────────────────────────────────────────────────────────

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

const LICENSE_STATUS_OPTIONS = [
    { value: "ACTIVE", label: "Hoạt động" },
    { value: "INACTIVE", label: "Không hoạt động" },
    { value: "EXPIRED", label: "Hết hạn" },
] as const;

const inputClass =
    "w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface text-main outline-none focus:border-[#10CFC9] focus:ring-2 focus:ring-[#10CFC9]/15 transition-colors disabled:opacity-50";

const labelClass = "block text-[11px] font-semibold text-muted mb-1";

// ─── Component ────────────────────────────────────────────────────────────────

export function CreateLicenseModal({ open, onClose, onCreated }: Props) {
    const { data: session } = useSession();
    const currentUser = session?.user as (AdminUser & { id?: string }) | undefined;
    const role = (session?.user as any)?.role ?? "";
    const isIT = role === "IT";
    const isAdmin = role === "ADMIN";

    // ── Form fields ──────────────────────────────────────────────────────────
    const [name, setName] = useState("");
    const [manufacturer, setManufacturer] = useState("");
    const [version, setVersion] = useState("");
    const [licenseKey, setLicenseKey] = useState("");
    const [licenseType, setLicenseType] = useState("");
    const [quantity, setQuantity] = useState("1");
    const [purchaseDate, setPurchaseDate] = useState(
        () => new Date().toISOString().slice(0, 10)
    );
    const [expiryDate, setExpiryDate] = useState("");
    const [renewalDate, setRenewalDate] = useState("");
    const [cost, setCost] = useState("");
    const [vendor, setVendor] = useState("");
    const [poNumber, setPoNumber] = useState("");
    const [notes, setNotes] = useState("");
    const [licenseStatus, setLicenseStatus] = useState<License["status"]>("INACTIVE");
    const [paymentStatus, setPaymentStatus] = useState<License["paymentStatus"]>("PENDING");
    const [approvalStatus, setApprovalStatus] = useState<License["approvalStatus"]>("PENDING");

    // ── Assignee ─────────────────────────────────────────────────────────────
    const [assigneeId, setAssigneeId] = useState<string>("");
    const [assigneeName, setAssigneeName] = useState<string>("");
    const [userSearch, setUserSearch] = useState("");
    const [userResults, setUserResults] = useState<AdminUser[]>([]);
    const [userSearching, setUserSearching] = useState(false);
    const [showUserDropdown, setShowUserDropdown] = useState(false);

    // ── UI state ──────────────────────────────────────────────────────────────
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [admins, setAdmins] = useState<AdminUser[]>([]);
    const [selectedApproverId, setSelectedApproverId] = useState("");

    // Fetch Admin list if IT role to populate approval dropdown
    useEffect(() => {
        if (open && isIT) {
            fetch("/api/users/search?roles=ADMIN", { credentials: "include" })
                .then((r) => r.json())
                .then((data) => {
                    const list = data?.data ?? data ?? [];
                    const adminsOnly = list.filter((u: any) => u.role === "ADMIN");
                    setAdmins(adminsOnly);
                    if (adminsOnly.length > 0) {
                        setSelectedApproverId(adminsOnly[0].id);
                    }
                })
                .catch(() => {});
        }
    }, [open, isIT]);

    // Default assignee is empty for new requests until approved

    // ── User search ───────────────────────────────────────────────────────────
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

    // ── Reset ─────────────────────────────────────────────────────────────────
    function reset() {
        setName(""); setManufacturer(""); setVersion(""); setLicenseKey("");
        setLicenseType(""); setQuantity("1");
        setPurchaseDate(new Date().toISOString().slice(0, 10));
        setExpiryDate(""); setRenewalDate(""); setCost(""); setVendor("");
        setPoNumber(""); setNotes("");
        setLicenseStatus("INACTIVE"); setPaymentStatus("PENDING");
        setApprovalStatus("PENDING");
        setAssigneeId(""); setAssigneeName(""); setUserSearch("");
        setUserResults([]); setShowUserDropdown(false);
        setError(null);
    }

    function handleClose() { reset(); onClose(); }

    function selectUser(u: AdminUser) {
        setAssigneeId(u.id);
        setAssigneeName(u.name);
        setUserSearch(u.name);
        setShowUserDropdown(false);
    }

    function clearAssignee() {
        setAssigneeId("");
        setAssigneeName("");
        setUserSearch("");
        setUserResults([]);
    }

    // ── Submit ────────────────────────────────────────────────────────────────
    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!name.trim()) { setError("Tên sản phẩm là bắt buộc."); return; }
        if (!manufacturer.trim()) { setError("Nhà sản xuất là bắt buộc."); return; }
        if (!licenseType) { setError("Vui lòng chọn loại License."); return; }
        if (isAdmin) {
            if (!licenseKey.trim()) { setError("Mã license (key) là bắt buộc."); return; }
            if (!purchaseDate) { setError("Ngày mua là bắt buộc."); return; }
            if (!expiryDate) { setError("Ngày hết hạn là bắt buộc."); return; }
        }

        if (isIT && !selectedApproverId) {
            setError("Vui lòng chọn Admin để phê duyệt yêu cầu.");
            return;
        }

        setSubmitting(true);
        setError(null);

        let computedStatus: License["status"] = "INACTIVE";
        const finalApprovalStatus = isAdmin ? "APPROVED" : "PENDING";
        const finalPaymentStatus = isAdmin ? paymentStatus : "PENDING";
        const finalAssigneeId = isAdmin ? (assigneeId || null) : null;

        if (expiryDate) {
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const expiry = new Date(expiryDate);
            if (expiry.getTime() < today.getTime()) {
                computedStatus = "EXPIRED";
            } else if (finalPaymentStatus === "PAID" && finalApprovalStatus === "APPROVED") {
                computedStatus = "ACTIVE";
            }
        } else if (finalPaymentStatus === "PAID" && finalApprovalStatus === "APPROVED") {
            computedStatus = "ACTIVE";
        }

        const body = {
            name: name.trim(),
            manufacturer: manufacturer.trim(),
            version: version.trim() || null,
            key: isAdmin ? licenseKey.trim() : null,
            type: licenseType,
            quantity: parseInt(quantity, 10) || 1,
            purchaseDate: isAdmin ? purchaseDate : null,
            expiryDate: isAdmin && expiryDate ? expiryDate : null,
            renewalDate: isAdmin && renewalDate ? renewalDate : null,
            cost: cost ? parseFloat(cost) : null,
            vendor: vendor.trim() || null,
            poNumber: poNumber.trim() || null,
            notes: notes.trim() || null,
            status: computedStatus,
            paymentStatus: finalPaymentStatus,
            approvalStatus: finalApprovalStatus,
            assigneeId: finalAssigneeId,
            approverId: isIT ? selectedApproverId : null,
        };

        try {
            const res = await fetch("/api/licenses", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify(body),
            });
            if (!res.ok) {
                let msg = `Lỗi ${res.status}`;
                try { const j = await res.json(); msg = j.error ?? msg; } catch { /* non-JSON */ }
                throw new Error(msg);
            }
            reset();
            onCreated();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Đã xảy ra lỗi.");
        } finally {
            setSubmitting(false);
        }
    }

    // ── Render ────────────────────────────────────────────────────────────────
    return (
        <Modal open={open} onClose={handleClose} title="Thêm License mới">
            <form onSubmit={handleSubmit} className="flex flex-col gap-5">

                {/* ── Section: Basic info ───────────────────────────────── */}
                <section>
                    <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-3 pb-1.5 border-b border-border">
                        Thông tin cơ bản
                    </p>
                    <div className="grid grid-cols-1 gap-3">
                        {/* Name */}
                        <div>
                            <label className={labelClass}>Tên sản phẩm <span className="text-red-400 font-normal">*</span></label>
                            <input
                                type="text"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                placeholder="vd. Microsoft Office 365"
                                className={inputClass}
                                required
                                autoFocus
                            />
                        </div>
                        {/* Manufacturer + Version */}
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className={labelClass}>Nhà sản xuất <span className="text-red-400 font-normal">*</span></label>
                                <input
                                    type="text"
                                    value={manufacturer}
                                    onChange={(e) => setManufacturer(e.target.value)}
                                    placeholder="vd. Microsoft"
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
                                    placeholder="vd. 2024, v3.2..."
                                    className={inputClass}
                                />
                            </div>
                        </div>
                        {/* License Key */}
                        {isAdmin && (
                            <div>
                                <label className={labelClass}>License Key <span className="text-red-400 font-normal">*</span></label>
                                <input
                                    type="text"
                                    value={licenseKey}
                                    onChange={(e) => setLicenseKey(e.target.value)}
                                    placeholder="XXXX-XXXX-XXXX-XXXX"
                                    className={cn(inputClass, "font-mono")}
                                    required={isAdmin}
                                />
                            </div>
                        )}
                        {/* Type + Quantity */}
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className={labelClass}>Loại License <span className="text-red-400 font-normal">*</span></label>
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
                                <label className={labelClass}>Số lượng <span className="text-red-400 font-normal">*</span></label>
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

                {/* ── Section: Purchase info ────────────────────────────── */}
                <section>
                    <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-3 pb-1.5 border-b border-border">
                        Thông tin mua hàng
                    </p>
                    <div className="grid grid-cols-1 gap-3">
                        {/* Dates */}
                        {/* Dates */}
                        {isAdmin && (
                            <div className="grid grid-cols-3 gap-3">
                                <div>
                                    <label className={labelClass}>Ngày mua <span className="text-red-400 font-normal">*</span></label>
                                    <input
                                        type="date"
                                        value={purchaseDate}
                                        onChange={(e) => setPurchaseDate(e.target.value)}
                                        className={cn(inputClass, "tabular-nums")}
                                        required={isAdmin}
                                    />
                                </div>
                                <div>
                                    <label className={labelClass}>Ngày hết hạn <span className="text-red-400 font-normal">*</span></label>
                                    <input
                                        type="date"
                                        value={expiryDate}
                                        onChange={(e) => setExpiryDate(e.target.value)}
                                        min={purchaseDate}
                                        className={cn(inputClass, "tabular-nums")}
                                        required={isAdmin}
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
                        {/* Cost + Vendor + PO */}
                        <div className="grid grid-cols-3 gap-3">
                            <div>
                                <label className={labelClass}>Chi phí (VNĐ)</label>
                                <input
                                    type="number"
                                    min={0}
                                    step="any"
                                    value={cost}
                                    onChange={(e) => setCost(e.target.value)}
                                    placeholder="0"
                                    className={cn(inputClass, "tabular-nums")}
                                />
                            </div>
                            <div>
                                <label className={labelClass}>Nhà cung cấp</label>
                                <input
                                    type="text"
                                    value={vendor}
                                    onChange={(e) => setVendor(e.target.value)}
                                    placeholder="Tên vendor..."
                                    className={inputClass}
                                />
                            </div>
                            <div>
                                <label className={labelClass}>Số PO / Hóa đơn</label>
                                <input
                                    type="text"
                                    value={poNumber}
                                    onChange={(e) => setPoNumber(e.target.value)}
                                    placeholder="PO-2024-..."
                                    className={inputClass}
                                />
                            </div>
                        </div>
                        {/* Payment status */}
                        <div>
                            <label className={labelClass}>Trạng thái thanh toán</label>
                            <div className={cn("flex gap-2 flex-wrap", !isAdmin && "opacity-60")}>
                                {PAYMENT_STATUS_OPTIONS.map((opt) => (
                                    <label
                                        key={opt.value}
                                        className={cn(
                                            "relative px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors",
                                            isAdmin ? "cursor-pointer hover:border-[#10CFC9]/50" : "cursor-not-allowed",
                                            paymentStatus === opt.value
                                                ? "bg-[#16315E] border-[#16315E] text-white"
                                                : "bg-surface border-border text-muted"
                                        )}
                                    >
                                        <input
                                            type="radio"
                                            name="paymentStatus"
                                            value={opt.value}
                                            checked={paymentStatus === opt.value}
                                            disabled={!isAdmin}
                                            onChange={() => setPaymentStatus(opt.value as typeof paymentStatus)}
                                            className="sr-only"
                                        />
                                        {opt.label}
                                    </label>
                                ))}
                            </div>
                            {!isAdmin && (
                                <span className="text-[10px] text-amber-500 mt-1 block">Chỉ khả dụng sau khi yêu cầu được phê duyệt</span>
                            )}
                        </div>
                    </div>
                </section>

                {/* Approver Selection for IT role */}
                {isIT && (
                    <section className="mb-4">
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

                {/* ── Section: Status & Assignment ──────────────────────── */}
                {isAdmin && (
                    <section>
                        <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-3 pb-1.5 border-b border-border">
                            Trạng thái &amp; Phân công
                        </p>
                        <div className="grid grid-cols-1 gap-3">
                            {/* Assignee (admin/IT only) */}
                            <div className="relative">
                                <label className={labelClass}>
                                    Người quản lý (Admin / IT)
                                </label>
                                <div className={cn("relative flex items-center", !isAdmin && "opacity-60")}>
                                    <Search size={13} className="absolute left-3 text-muted pointer-events-none" />
                                    <input
                                        type="text"
                                        value={userSearch}
                                        disabled={!isAdmin}
                                        onChange={(e) => {
                                            setUserSearch(e.target.value);
                                            setShowUserDropdown(true);
                                            if (!e.target.value) clearAssignee();
                                        }}
                                        onFocus={() => setShowUserDropdown(true)}
                                        onBlur={() => setTimeout(() => setShowUserDropdown(false), 150)}
                                        placeholder={isAdmin ? "Tìm tên hoặc email admin / IT..." : "Chỉ khả dụng sau khi yêu cầu được phê duyệt..."}
                                        className={cn(inputClass, "pl-8 pr-8", !isAdmin && "cursor-not-allowed")}
                                    />
                                    {assigneeId && isAdmin && (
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
                                {/* Dropdown */}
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
                        </div>
                    </section>
                )}

                {/* ── Section: Notes ────────────────────────────────────── */}
                <section>
                    <p className="text-[11px] font-bold text-muted uppercase tracking-wider mb-3 pb-1.5 border-b border-border">
                        Ghi chú
                    </p>
                    <textarea
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        rows={3}
                        placeholder="Ghi chú thêm về License, điều khoản, hạn chế sử dụng..."
                        className={cn(inputClass, "resize-none")}
                    />
                </section>



                {/* ── Error ─────────────────────────────────────────────── */}
                {error && (
                    <p className="text-[12px] text-red-600 bg-red-50 border border-red-100 px-3 py-2 rounded-lg">
                        {error}
                    </p>
                )}

                {/* ── Actions ───────────────────────────────────────────── */}
                <div className="sticky bottom-0 bg-surface dark:bg-slate-800 pt-3 pb-2 -mb-4 -mx-6 px-6 border-t border-border flex justify-end gap-2 mt-2 z-10">
                    <Button variant="secondary" size="sm" type="button" onClick={handleClose} disabled={submitting}>
                        Huỷ
                    </Button>
                    <Button variant="primary" size="sm" type="submit" loading={submitting} disabled={submitting}>
                        Thêm License
                    </Button>
                </div>

            </form>
        </Modal>
    );
}
