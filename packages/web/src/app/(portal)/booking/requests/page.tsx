"use client";
import { useState, useMemo, useEffect, useRef, type KeyboardEvent } from "react";
import { Search, X, Calendar, Users as UsersIcon, Check, AlertCircle, Link as LinkIcon, FileText, Plus, MapPin, CheckCircle, XCircle, Pencil, Coffee, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import { cn, reqCode, formatDateTimeRange, formatRoomDisplayName } from "@/lib/utils";
import { TopBar } from "@/components/layout/TopBar";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableRowSkeleton } from "@/components/ui/Skeleton";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { Booking, User, Room, AMENITY_LABELS } from "@/types";
import { CalendarRequestModal } from "@/components/requests/CalendarRequestModal";
import { useRooms } from "@/hooks/useRoomBookings";

type Tab = "all" | "pending" | "approved" | "completed" | "cancelled";
const REQUEST_LIST_LIMIT = 100;

const STATUS_DISPLAY: Record<string, { label: string; cls: string }> = {
    PENDING: { label: "Chờ duyệt", cls: "text-amber-700 bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300" },
    PENDING_TEABREAK: { label: "Chờ duyệt Teabreak", cls: "text-amber-700 bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300" },
    APPROVED: { label: "Đã duyệt", cls: "text-emerald-700 bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300" },
    COMPLETED: { label: "Đã Hoàn Thành", cls: "text-blue-700 bg-blue-100 dark:bg-blue-950/40 dark:text-blue-300" },
    CANCELLED: { label: "Đã hủy", cls: "text-slate-600 bg-slate-100 dark:bg-slate-800 dark:text-slate-400" },
    REJECTED: { label: "Từ chối", cls: "text-red-600 bg-red-100 dark:bg-red-950/40 dark:text-red-300" },
};

/** Green pill marking a system auto-approved ticket. */
function AutoApprovedTag() {
    return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800">
            <Check size={11} /> Auto-Approved
        </span>
    );
}

function useRequests(params?: {
    status?: string;
    search?: string;
}) {
    const query = new URLSearchParams();
    if (params?.status) query.append("status", params.status);
    if (params?.search) query.append("search", params.search);
    query.append("limit", "500");

    const queryString = query.toString();
    const url = `/api/bookings/search${queryString ? `?${queryString}` : ""}`;
    const { data, error, isLoading, mutate } = useSWR<{ data: Booking[]; total?: number } | Booking[]>(url, fetcher);

    const requests = Array.isArray(data) ? data : data?.data ?? [];
    const total = Array.isArray(data) ? data.length : data?.total ?? requests.length;

    return {
        requests,
        total,
        isLoading,
        error,
        mutate,
    };
}

export interface ITQueuePageProps {
    filtered: Booking[];
    isLoading: boolean;
    onMutate: () => void;
    selected: Booking | null;
    setSelected: (req: Booking | null) => void;
    tab: Tab;
}

function RequestDetail({
    request,
    isAdmin,
    isRoomApprover,
    onMutate,
    onEdit,
    rooms,
}: {
    request: Booking;
    isAdmin?: boolean;
    isRoomApprover?: boolean;
    onMutate: () => void;
    onEdit?: () => void;
    rooms: Room[];
}) {
    const { toast } = useToast();
    const [submitting, setSubmitting] = useState(false);
    const [errorMsg, setErrorMsg] = useState("");
    const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
    const [cancelDialogOpen, setCancelDialogOpen] = useState(false);

    const updateStatus = async (newStatus: "APPROVED" | "REJECTED", reason?: string) => {
        const actionText = newStatus === "APPROVED" ? "phê duyệt" : "từ chối";
        if (newStatus === "APPROVED") {
            if (!window.confirm(`Bạn có chắc chắn muốn ${actionText} lượt đặt phòng này?`)) return;
        }
        setSubmitting(true);
        setErrorMsg("");
        try {
            const body: { status: typeof newStatus; reason?: string } = { status: newStatus };
            if (reason !== undefined) body.reason = reason;
            const res = await fetch(`/api/bookings/${request.id}/status`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.error || `${actionText} yêu cầu thất bại`);
            }
            toast(newStatus === "APPROVED" ? "Đã phê duyệt phòng họp" : "Đã từ chối đặt phòng", "success");
            setRejectDialogOpen(false);
            onMutate();
        } catch (err: any) {
            const msg = err.message || "Đã xảy ra lỗi";
            setErrorMsg(msg);
            toast(msg, "error");
        } finally {
            setSubmitting(false);
        }
    };

    const cancelTicket = async (reason?: string) => {
        setSubmitting(true);
        setErrorMsg("");
        try {
            const body: { status: "CANCELLED"; reason?: string } = { status: "CANCELLED" };
            if (reason !== undefined) body.reason = reason;
            const res = await fetch(`/api/bookings/${request.id}/status`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.error || "Hủy yêu cầu thất bại");
            }
            toast("Đã hủy đặt phòng thành công", "success");
            setCancelDialogOpen(false);
            onMutate();
        } catch (err: any) {
            const msg = err.message || "Đã xảy ra lỗi";
            setErrorMsg(msg);
            toast(msg, "error");
        } finally {
            setSubmitting(false);
        }
    };

    const statusInfo = STATUS_DISPLAY[request.status] ?? { label: request.status || "Chờ duyệt", cls: "text-orange-600 bg-orange-100" };
    const roomInfo = rooms.find(r => r.id === request.roomId);

    return (
        <div className="space-y-6">
            <div>
                <div className="flex items-start justify-between gap-3">
                    <h3 className="text-lg font-semibold text-main leading-snug flex-1">{request.title || "(Không có tiêu đề)"}</h3>
                    
                    <div className="flex items-center gap-2 flex-shrink-0">
                        {(request.status === "APPROVED" || request.status === "PENDING" || request.status === "PENDING_TEABREAK") && onEdit && (
                            <button
                                type="button"
                                disabled={submitting}
                                onClick={onEdit}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-cyan-400/80 hover:border-cyan-500 text-cyan-700 dark:text-cyan-400 bg-cyan-50/50 dark:bg-cyan-950/30 text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
                            >
                                <Pencil size={12} className="text-cyan-600 dark:text-cyan-400" />
                                <span>Sửa</span>
                            </button>
                        )}
                        <span className={cn("inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold", statusInfo.cls)}>
                            {statusInfo.label}
                        </span>
                    </div>
                </div>

                <div className="mt-1.5 flex items-center gap-2">
                    <span className="font-mono text-[11px] text-muted">{reqCode(request)}</span>
                </div>
            </div>

            {errorMsg && (
                <div className="p-3 bg-red-50 text-red-700 text-xs rounded-md flex items-center gap-2">
                    <AlertCircle size={14} className="flex-shrink-0" />
                    <span>{errorMsg}</span>
                </div>
            )}

            {(request.status === "REJECTED" || request.status === "CANCELLED") && request.rejectReason && (
                <div className="p-3.5 bg-red-50/80 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-lg text-xs text-red-800 dark:text-red-200 space-y-1">
                    <div className="font-semibold flex items-center gap-1.5 text-red-900 dark:text-red-100">
                        <AlertCircle size={13} className="text-red-600 dark:text-red-400" />
                        <span>{request.status === "CANCELLED" ? "Lý do hủy phòng:" : "Lý do từ chối:"}</span>
                    </div>
                    <div className="whitespace-pre-wrap pl-4 leading-relaxed text-red-700 dark:text-red-300">
                        {request.rejectReason}
                    </div>
                </div>
            )}


            <div className="space-y-4 border-t border-border pt-4">
                <div className="flex items-start gap-3">
                    <Calendar className="w-4 h-4 text-muted mt-0.5" />
                    <div>
                        <div className="text-[11px] font-semibold text-muted uppercase tracking-wider">Thời gian sử dụng</div>
                        <div className="text-sm font-medium text-main mt-0.5">
                            {formatDateTimeRange(request.startTime, request.endTime)}
                        </div>
                    </div>
                </div>

                <div className="flex items-start gap-3">
                    <UsersIcon className="w-4 h-4 text-muted mt-0.5" />
                    <div>
                        <div className="text-[11px] font-semibold text-muted uppercase tracking-wider">Người đặt phòng</div>
                        <div className="text-sm font-medium text-main mt-0.5">
                            {request.createdBy?.name || "—"} ({request.createdBy?.email || "—"})
                        </div>
                    </div>
                </div>

                <div className="flex items-start gap-3">
                    <UsersIcon className="w-4 h-4 text-muted mt-0.5" />
                    <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-semibold text-muted uppercase tracking-wider">Số lượng người tham dự</div>
                        {(() => {
                            const internalList: { name?: string; email: string }[] =
                                Array.isArray(request.attendees)
                                    ? request.attendees.map((a: any) =>
                                        typeof a === "string"
                                            ? { email: a }
                                            : { name: a?.name, email: a?.email || "" }
                                    ).filter((a: any) => a.email)
                                    : [];

                            const externalList: string[] =
                                typeof request.external === "string" && request.external
                                    ? request.external.split(/[;,]/).map((e: string) => e.trim()).filter(Boolean)
                                    : [];

                            const ccList: { name?: string; email: string }[] =
                                Array.isArray(request.cc)
                                    ? request.cc.map((c: any) =>
                                        typeof c === "string"
                                            ? { email: c }
                                            : { name: c?.name, email: c?.email || "" }
                                    ).filter((c: any) => c.email)
                                    : [];

                            const totalFromLists = internalList.length + externalList.length + ccList.length;
                            const total = (request.attendeesNumber && request.attendeesNumber > 0) ? request.attendeesNumber : (totalFromLists > 0 ? totalFromLists : 0);

                            const hasDetail = internalList.length > 0 || externalList.length > 0 || ccList.length > 0;

                            return (
                                <div>
                                    <div className="text-sm font-medium text-main mt-0.5">
                                        {total > 0 ? `${total} người` : "Không có khách mời"}
                                    </div>

                                    {hasDetail && (
                                        <div className="mt-2 space-y-2">
                                            {internalList.length > 0 && (
                                                <div>
                                                    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide mb-1">Nội bộ</div>
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {internalList.map((u) => {
                                                            const display = u.name && u.name !== u.email ? `${u.name} (${u.email})` : u.name || u.email;
                                                            return (
                                                                <span key={u.email} title={u.email}
                                                                    className="inline-flex items-center px-2 py-0.5 rounded bg-app text-xs text-muted border border-border">
                                                                    {display}
                                                                </span>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            )}

                                            {externalList.length > 0 && (
                                                <div>
                                                    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide mb-1">Khách ngoài</div>
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {externalList.map((email) => (
                                                            <span key={email} title={email}
                                                                className="inline-flex items-center px-2 py-0.5 rounded bg-purple-50 text-xs text-purple-700 border border-purple-200 dark:bg-purple-900/30 dark:text-purple-300 dark:border-purple-800">
                                                                {email}
                                                            </span>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}

                                            {ccList.length > 0 && (
                                                <div>
                                                    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide mb-1">CC</div>
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {ccList.map((u) => {
                                                            const display = u.name && u.name !== u.email ? `${u.name} (${u.email})` : u.name || u.email;
                                                            return (
                                                                <span key={u.email} title={u.email}
                                                                    className="inline-flex items-center px-2 py-0.5 rounded bg-blue-50 text-xs text-blue-700 border border-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-800">
                                                                    {display}
                                                                </span>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })()}
                    </div>
                </div>

            </div>


            <div className="border-t border-border pt-4">
                <div className="text-[11px] font-semibold text-muted uppercase tracking-wider mb-1">Mục đích sử dụng</div>
                <div className="text-sm font-medium text-main mt-0.5 whitespace-pre-wrap leading-relaxed">
                    {(request.purpose || "").trim() || "Không có chi tiết mô tả."}
                </div>
            </div>

            {roomInfo && (
                <div className="border-t border-border pt-4">
                    <div className="flex items-start gap-3">
                        <MapPin className="w-4 h-4 text-muted mt-0.5" />
                        <div className="min-w-0 flex-1">
                            <div className="text-[11px] font-semibold text-muted uppercase tracking-wider mb-1">Phòng họp</div>
                            <div className="text-sm font-semibold text-main">{formatRoomDisplayName(roomInfo || request.room)}</div>
                            <div className="text-sm font-medium text-muted mt-0.5">
                                Sức chứa: {roomInfo?.capacity ?? "—"} người • {roomInfo?.roomType === "VIP" ? "Cần duyệt" : (roomInfo?.roomType || "—")}
                            </div>
                            {roomInfo.amenities && roomInfo.amenities.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1">
                                    {roomInfo.amenities.map((a) => (
                                        <span key={a} className="px-2 py-1 rounded text-[11px] bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                                            {AMENITY_LABELS[a] || a}
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {(() => {
                const isTeabreakRoom = roomInfo?.allowTeabreak === true || request.room?.allowTeabreak === true;
                if (!isTeabreakRoom) return null;
                const hasTeabreak = Boolean(request.isTeabreakRequested || request.requiresTeabreak);

                return (
                    <div className="border-t border-border pt-4">
                        <div className="flex items-start gap-3">
                            <Coffee className="w-4 h-4 text-muted mt-0.5" />
                            <div className="min-w-0 flex-1">
                                <div className="text-[11px] font-semibold text-muted uppercase tracking-wider mb-1">Dịch vụ Teabreak</div>
                                <div className="mt-1 space-y-1.5">
                                    {hasTeabreak ? (
                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800 shadow-sm">
                                            <Coffee size={13} className="shrink-0 text-amber-700 dark:text-amber-400" />
                                            <span>Có yêu cầu Teabreak</span>
                                        </span>
                                    ) : (
                                        <div className="text-sm font-medium text-main">Không</div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {isRoomApprover && request.status === "PENDING" && (
                <div className="border-t border-border pt-4 space-y-3">
                    <div className={cn(
                        "p-4 rounded-xl border transition-all shadow-xs space-y-3",
                        "bg-gradient-to-br from-amber-50/90 via-amber-50/40 to-orange-50/30 border-amber-200 dark:from-amber-950/30 dark:via-amber-950/20 dark:to-orange-950/10 dark:border-amber-800/60"
                    )}>
                        <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-2">
                                <div className="p-1.5 rounded-lg text-white font-bold shrink-0 bg-amber-600">
                                    <ShieldCheck size={16} />
                                </div>
                                <div>
                                    <div className="text-xs font-bold text-main">
                                        Phê duyệt Phòng họp (Quản trị phòng)
                                    </div>
                                    <div className="text-[11px] text-muted font-medium">
                                        Yêu cầu đang chờ duyệt
                                    </div>
                                </div>
                            </div>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">
                                Chờ duyệt
                            </span>
                        </div>

                        <div className="text-xs text-muted leading-relaxed bg-white/70 dark:bg-slate-900/60 p-2.5 rounded-lg border border-border/50">
                            <span>Vui lòng kiểm tra thông tin thời gian, phòng họp và mục đích trước khi phê duyệt yêu cầu này.</span>
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                            <button
                                type="button"
                                disabled={submitting}
                                onClick={() => updateStatus("APPROVED")}
                                className="flex-1 py-2.5 px-4 rounded-lg text-xs font-bold text-white transition-all shadow-sm disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] bg-emerald-600 hover:bg-emerald-700 shadow-emerald-200/50 dark:shadow-none"
                            >
                                <CheckCircle size={15} />
                                <span>Phê duyệt Phòng họp</span>
                            </button>

                            <button
                                type="button"
                                disabled={submitting}
                                onClick={() => setRejectDialogOpen(true)}
                                className="py-2.5 px-4 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 rounded-lg text-xs font-semibold transition-all disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98]"
                            >
                                <XCircle size={15} />
                                <span>Từ chối</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {(request.status === "APPROVED" || request.status === "PENDING") && (
                <div className="border-t border-border pt-4">
                    <div className="flex items-center justify-end pt-1">
                        <button
                            type="button"
                            disabled={submitting}
                            onClick={() => setCancelDialogOpen(true)}
                            className="text-red-600 hover:text-red-700 dark:text-red-400 text-xs font-medium py-1.5 px-3 rounded-md hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors flex items-center gap-1.5 cursor-pointer border border-red-200 dark:border-red-900/50"
                        >
                            <X size={13} />
                            <span>Hủy đặt phòng</span>
                        </button>
                    </div>
                </div>
            )}

            <ConfirmDialog
                open={rejectDialogOpen}
                title="Từ chối đặt phòng"
                tone="danger"
                confirmLabel="Xác nhận từ chối"
                busy={submitting}
                reason={{
                    label: "Lý do từ chối",
                    placeholder: "Vui lòng nhập lý do từ chối đặt phòng...",
                    maxLength: 500,
                }}
                onConfirm={(reason) => updateStatus("REJECTED", reason)}
                onClose={() => setRejectDialogOpen(false)}
            >
                Bạn có chắc chắn muốn từ chối yêu cầu đặt phòng{request.title ? ` "${request.title}"` : ""}?
            </ConfirmDialog>

            <ConfirmDialog
                open={cancelDialogOpen}
                title="Hủy đặt phòng"
                tone="danger"
                confirmLabel="Xác nhận hủy"
                busy={submitting}
                reason={{
                    label: "Lý do hủy phòng",
                    placeholder: "Vui lòng nhập lý do hủy phòng (ví dụ: Phòng ưu tiên cho BOD)...",
                    maxLength: 500,
                }}
                onConfirm={(reason) => cancelTicket(reason)}
                onClose={() => setCancelDialogOpen(false)}
            >
                Bạn có chắc chắn muốn hủy lượt đặt phòng{request.title ? ` "${request.title}"` : ""}?
            </ConfirmDialog>
        </div>
    );
}

export default function BookingRequestsPage() {
    const searchParams = useSearchParams();
    const queryBookingId = searchParams?.get("bookingId") || searchParams?.get("id") || searchParams?.get("requestId");
    
    const tableContainerRef = useRef<HTMLDivElement>(null);
    const lastRequestButtonRef = useRef<HTMLButtonElement | null>(null);
    const { data: session } = useSession() || {};
    const role = session?.user?.role;
    const isAdmin = ["ADMIN", "SUPER_ADMIN", "IT", "IT_ADMIN"].includes(role || "");
    const userEmail = session?.user?.email?.toLowerCase() || "";
    const approverList = process.env.NEXT_PUBLIC_ROOM_APPROVER_EMAILS
        ? process.env.NEXT_PUBLIC_ROOM_APPROVER_EMAILS.split(",").map((e: string) => e.trim().toLowerCase())
        : ["it@coteccons.vn"];
    const isRoomApprover = isAdmin || approverList.includes(userEmail);
    const [search, setSearch] = useState(queryBookingId || searchParams?.get("search") || "");
    const [debouncedSearch, setDebouncedSearch] = useState(queryBookingId || searchParams?.get("search") || "");
    const [selected, setSelected] = useState<Booking | null>(null);
    const [statusFilter, setStatusFilter] = useState<string>("");
    const [roomFilter, setRoomFilter] = useState<string>("");
    const [modalOpen, setModalOpen] = useState(false);
    const [editRequest, setEditRequest] = useState<Booking | null>(null);
    const [tab, setTab] = useState<Tab>("all");
    const { rooms } = useRooms();

    // Debounce search
    useEffect(() => {
        const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
        return () => clearTimeout(t);
    }, [search]);

    const { requests, total, isLoading, mutate } = useRequests({
        status: statusFilter || undefined,
        search: debouncedSearch || undefined,
    });

    const isTruncated = total > requests.length;

    const filtered = useMemo(() => {
        let list = requests;

        // Dedup by id keeping newest
        const idMap = new Map<string, Booking>();
        for (const r of list) {
            if (r.id === null || r.id === undefined) continue;
            const key = String(r.id);
            const existing = idMap.get(key);
            const ts = (v: string | null) => { const n = Date.parse(v ?? ""); return Number.isFinite(n) ? n : -Infinity; };
            if (!existing || ts(r.updatedAt) > ts(existing.updatedAt)) {
                idMap.set(key, r);
            }
        }
        list = Array.from(idMap.values());

        // Apply Tab filters
        if (tab === "pending") list = list.filter(r => r.status === "PENDING");
        else if (tab === "approved") list = list.filter(r => r.status === "APPROVED");
        else if (tab === "completed") list = list.filter(r => r.status === "COMPLETED");
        else if (tab === "cancelled") list = list.filter(r => r.status === "CANCELLED" || r.status === "REJECTED");

        // Apply Room Filter
        if (roomFilter) {
            list = list.filter(r => r.room?.id === roomFilter);
        }

        // Apply Search
        const q = search.trim().toLowerCase();
        if (q) {
            list = list.filter(r =>
                (r.title ?? "").toLowerCase().includes(q) ||
                (r.createdBy?.name ?? "").toLowerCase().includes(q) ||
                (r.createdBy?.email ?? "").toLowerCase().includes(q) ||
                (r.id.toLowerCase().includes(q)) ||
                ((r as any).ticketCode && String((r as any).ticketCode).toLowerCase().includes(q)) ||
                ((r as any).bookingId && String((r as any).bookingId).toLowerCase().includes(q))
            );
        }
        return list;
    }, [requests, search, tab, roomFilter]);

    // Keep selected item synchronized and auto-select from URL
    useEffect(() => {
        if (queryBookingId && requests.length > 0 && !selected) {
            const match = requests.find(r =>
                r.id === queryBookingId ||
                (r as any).bookingId === queryBookingId ||
                (r as any).ticketCode === queryBookingId ||
                (r as any).code === queryBookingId
            );
            if (match) {
                setSelected(match);
                // Switch tab if needed
                if (match.status === "PENDING") setTab("pending");
                else if (match.status === "APPROVED") setTab("approved");
                else if (match.status === "COMPLETED") setTab("completed");
                else if (match.status === "CANCELLED" || match.status === "REJECTED") setTab("cancelled");
                else setTab("all");
                return;
            }
        }
        
        if (!selected) return;
        const nextSelected = requests.find(r => r.id === selected.id);
        if (!nextSelected) {
            setSelected(null);
        } else if (nextSelected !== selected) {
            setSelected(nextSelected);
        }
    }, [requests, selected, queryBookingId]);

    const counts = useMemo(() => ({
        all: requests.length,
        pending: requests.filter(r => r.status === "PENDING").length,
        approved: requests.filter(r => r.status === "APPROVED").length,
        completed: requests.filter(r => r.status === "COMPLETED").length,
        cancelled: requests.filter(r => r.status === "CANCELLED" || r.status === "REJECTED").length,
    }), [requests]);

    const TABS: { key: Tab; label: string; danger?: boolean }[] = [
        { key: "all", label: "Tất cả" },
        { key: "pending", label: "Chờ duyệt" },
        { key: "approved", label: "Đã đặt" },
        { key: "completed", label: "Đã hoàn thành" },
        { key: "cancelled", label: "Đã hủy" },
    ];

    function selectTabAt(index: number) {
        const next = TABS[(index + TABS.length) % TABS.length];
        setTab(next.key);
        requestAnimationFrame(() => document.getElementById(`queue-tab-${next.key}`)?.focus());
    }

    function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
        if (event.key === "ArrowRight" || event.key === "ArrowDown") { event.preventDefault(); selectTabAt(index + 1); }
        else if (event.key === "ArrowLeft" || event.key === "ArrowUp") { event.preventDefault(); selectTabAt(index - 1); }
        else if (event.key === "Home") { event.preventDefault(); selectTabAt(0); }
        else if (event.key === "End") { event.preventDefault(); selectTabAt(TABS.length - 1); }
        else if (event.key === "Enter" || event.key === " " || event.code === "Space") { event.preventDefault(); selectTabAt(index); }
    }

    const STATUS_FILTERS = [
        { value: "", label: "Tất cả" },
        { value: "PENDING", label: "Chờ duyệt" },
        { value: "APPROVED", label: "Đã đặt" },
        { value: "COMPLETED", label: "Đã hoàn thành" },
        { value: "CANCELLED", label: "Đã hủy" },
    ];

    return (
        <div className="flex flex-col h-full overflow-hidden bg-app">

            {/* ── Page header ─────────────────────────────────────────────────────── */}
            <span id="queue-search-group-label" className="sr-only">Bộ lọc tìm kiếm yêu cầu đồng bộ</span>
            <TopBar title="Yêu cầu đặt phòng">
                <div className="flex items-center gap-3 whitespace-nowrap">

                    <div className="relative" role="search" aria-labelledby="queue-search-group-label">
                        <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                        <label htmlFor="queue-global-search" className="sr-only">Tìm kiếm yêu cầu, đồng bộ với bộ lọc bảng</label>
                        <span id="queue-search-sync" className="sr-only">Hai ô tìm kiếm trên trang này dùng chung một bộ lọc danh sách yêu cầu.</span>
                        <input
                            id="queue-global-search"
                            type="text"
                            aria-describedby="queue-search-sync"
                            placeholder="Tìm mã lịch, phòng họp, tiêu đề..."
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            className="pl-8 pr-12 py-1.5 text-[13px] border border-border rounded-md bg-surface text-main focus:ring-2 focus:ring-[#10CFC9]/30 focus:border-[#10CFC9] outline-none w-72 transition-all placeholder:text-muted"
                        />
                        {search && (
                            <button type="button" aria-label="Xóa nội dung tìm kiếm" onClick={() => setSearch("")} className="absolute right-0 top-1/2 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded text-muted hover:text-main focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10CFC9] focus-visible:ring-offset-2">
                                <X size={12} />
                            </button>
                        )}
                    </div>
                    <div
                        role="group"
                        aria-label="Chuyển trang"
                        className="flex items-center rounded-lg border border-border bg-app overflow-hidden"
                    >
                        <Link href="/booking" className="flex items-center gap-1.5 px-3 h-8 text-[12px] font-medium transition-all text-muted hover:text-main hover:bg-muted/5">
                            Lịch phòng họp
                        </Link>
                        <Link href="/booking/requests" className="flex items-center gap-1.5 px-3 h-8 text-[12px] font-medium transition-all bg-navy text-white">
                            Yêu cầu đặt phòng
                        </Link>
                    </div>
                    <button
                        type="button"
                        onClick={() => { setEditRequest(null); setModalOpen(true); }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-navy hover:bg-navy/90 text-white rounded-md text-xs font-semibold transition-colors shadow-sm"
                    >
                        <Plus size={14} />
                        <span>Đặt phòng họp</span>
                    </button>
                </div>
            </TopBar>

            {/* ── Tab & Filter bar ────────────────────────────────────────────────── */}
            <div className="bg-surface border-b border-border px-6 flex items-center justify-between gap-4 flex-shrink-0">
                {/* Left side: Tab list */}
                <div className="flex items-center" role="tablist" aria-label="Lọc trạng thái yêu cầu">
                    {TABS.map((t, index) => (
                        <button
                            key={t.key}
                            id={`queue-tab-${t.key}`}
                            type="button"
                            role="tab"
                            aria-selected={tab === t.key}
                            aria-controls="queue-tab-panel"
                            tabIndex={tab === t.key ? 0 : -1}
                            aria-label={`${t.label}, ${counts[t.key]} lượt đặt`}
                            onClick={() => setTab(t.key)}
                            onKeyDown={(event) => handleTabKeyDown(event, index)}
                            className={cn(
                                "px-1 mr-5 py-3 text-[13px] font-medium flex items-center gap-1 border-b-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2",
                                tab === t.key
                                    ? "border-navy text-navy font-semibold"
                                    : "border-transparent text-muted hover:text-main"
                            )}
                        >
                            {t.label}
                            <span className={cn(
                                "text-[12px]",
                                tab === t.key
                                    ? t.danger ? "text-red-500" : "text-main"
                                    : t.danger && counts[t.key] > 0 ? "text-red-500" : "text-muted"
                            )}>
                                <span> · </span><span className="sr-only">Số lượng: </span>{counts[t.key]}
                            </span>
                        </button>
                    ))}
                </div>

                {/* Right side: Filters group */}
                <div className="flex items-center gap-3.5 text-[12.5px] ml-auto whitespace-nowrap">
                    {isTruncated && (
                        <span role="status" aria-live="polite" aria-atomic="true" className="text-right text-[12px] font-medium text-muted mr-2">
                            Hiển thị {requests.length}/{total} yêu cầu
                        </span>
                    )}

                    {(statusFilter || roomFilter || search) && (
                        <button
                            type="button"
                            onClick={() => {
                                setStatusFilter("");
                                setRoomFilter("");
                                setSearch("");
                            }}
                            className="text-[12px] text-muted hover:text-red-500 flex items-center gap-1 transition-colors font-medium mr-1"
                        >
                            <X size={13} />
                            <span>Xóa tất cả bộ lọc</span>
                        </button>
                    )}

                    <div className="flex items-center gap-1.5">
                        <span className="text-muted font-medium">Phòng họp:</span>
                        <select value={roomFilter} onChange={(e) => setRoomFilter(e.target.value)} className="text-[12px] border border-border rounded-md px-2 py-1 bg-surface text-main focus:outline-none focus:ring-2 focus:ring-[#10CFC9] cursor-pointer dark:bg-slate-800 max-w-[150px]">
                            <option value="">Tất cả</option>
                            {rooms.map((r) => (
                                <option key={r.id} value={r.id}>{r.name}</option>
                            ))}
                        </select>
                    </div>

                    <div className="flex items-center gap-1.5">
                        <span className="text-muted font-medium">Trạng thái:</span>
                        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="text-[12px] border border-border rounded-md px-2 py-1 bg-surface text-main focus:outline-none focus:ring-2 focus:ring-[#10CFC9] cursor-pointer dark:bg-slate-800">
                            {STATUS_FILTERS.map((f) => (
                                <option key={f.value} value={f.value}>{f.label}</option>
                            ))}
                        </select>
                    </div>
                </div>
            </div>

            {/* Main content split */}
            <div className="flex flex-1 overflow-hidden">
                <div className="flex flex-1 overflow-hidden">
                    <div className={cn(
                        "flex flex-1 overflow-hidden transition-all duration-200 min-w-0",
                        selected ? "hidden lg:flex" : "flex-1"
                    )}>
                        <div
                            id="queue-tab-panel"
                            role="tabpanel"
                            aria-labelledby={`queue-tab-${tab}`}
                            className="flex-1 overflow-auto bg-surface"
                            ref={tableContainerRef}
                        >
                            <h2 className="sr-only">Danh sách yêu cầu đặt phòng họp</h2>
                            {isLoading ? (
                                <div role="status" aria-busy="true" aria-label="Đang tải danh sách yêu cầu">
                                    <table className="w-full text-center border-collapse table-fixed">
                                        <caption className="sr-only">Đang tải danh sách yêu cầu...</caption>
                                        <colgroup>
                                            <col style={{ width: "10%" }} /><col style={{ width: "25%" }} /><col style={{ width: "15%" }} />
                                            <col style={{ width: "15%" }} /><col style={{ width: "10%" }} /><col style={{ width: "15%" }} /><col style={{ width: "10%" }} />
                                        </colgroup>
                                        <thead className="sticky top-0 z-10 bg-app border-b border-border">
                                            <tr>
                                                <th className="py-2.5 pl-5 pr-3 text-[11px] font-semibold text-muted uppercase tracking-wider text-center">Mã</th>
                                                <th className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider text-left">Tiêu đề</th>
                                                <th className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider text-center">Phòng</th>
                                                <th className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider text-center">Người yêu cầu</th>
                                                <th className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider text-center">Số người tham gia</th>
                                                <th className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider text-center">Thời gian sử dụng</th>
                                                <th className="py-2.5 pr-5 text-[11px] font-semibold text-muted uppercase tracking-wider text-center">Trạng thái</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {Array.from({ length: 8 }).map((_, i) => <TableRowSkeleton key={i} cols={5} />)}
                                        </tbody>
                                    </table>
                                </div>
                            ) : filtered.length === 0 ? (
                                <EmptyState title="Không có yêu cầu" description="Thay đổi bộ lọc hoặc tạo yêu cầu mới." />
                            ) : (
                                <table className="w-full text-center border-collapse table-fixed">
                                    <caption className="sr-only">Danh sách yêu cầu đặt phòng họp</caption>
                                    <colgroup>
                                        <col style={{ width: "10%" }} /><col style={{ width: "25%" }} /><col style={{ width: "20%" }} />
                                        <col style={{ width: "15%" }} /><col style={{ width: "10%" }} /><col style={{ width: "15%" }} /><col style={{ width: "10%" }} />
                                    </colgroup>
                                    <thead className="sticky top-0 z-10 bg-app border-b border-border">
                                        <tr>
                                            <th className="py-2.5 pl-5 pr-3 text-[11px] font-semibold text-muted uppercase tracking-wider text-center">Mã</th>
                                            <th className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider text-left">Tiêu đề</th>
                                            <th className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider text-center">Phòng</th>
                                            <th className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider text-center">Người yêu cầu</th>
                                            <th className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider text-center">Số người tham gia</th>
                                            <th className="py-2.5 pr-4 text-[11px] font-semibold text-muted uppercase tracking-wider text-center">Thời gian sử dụng</th>
                                            <th className="py-2.5 pr-5 text-[11px] font-semibold text-muted uppercase tracking-wider text-center">Trạng thái</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filtered.map((req, idx) => {
                                            const s = STATUS_DISPLAY[req.status] ?? { label: req.status, cls: "text-muted" };
                                            const isSelected = selected?.id === req.id;
                                            return (
                                                <tr
                                                    key={req.id || idx}
                                                    onClick={() => { lastRequestButtonRef.current = null; setSelected(isSelected ? null : req); }}
                                                    className={cn(
                                                        "border-b border-border border-l-[3px] group transition-colors cursor-pointer",
                                                        isSelected ? "bg-turquoise/10 border-l-turquoise" : "bg-surface hover:bg-muted/10 border-l-transparent"
                                                    )}
                                                >
                                                    <td className="py-[11px] pl-4 pr-3 text-center font-normal">
                                                        <button
                                                            type="button"
                                                            aria-expanded={isSelected}
                                                            aria-label={`${isSelected ? "Đóng" : "Mở"} chi tiết ${reqCode(req)}: ${req.title || "không có tiêu đề"}`}
                                                            onClick={(event) => {
                                                                event.stopPropagation();
                                                                lastRequestButtonRef.current = event.currentTarget;
                                                                setSelected(isSelected ? null : req);
                                                            }}
                                                            className="rounded font-mono text-[12px] font-medium text-muted transition-colors hover:text-main focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise"
                                                        >
                                                            {reqCode(req)}
                                                        </button>
                                                    </td>
                                                    <td className="py-[11px] pr-4">
                                                        <p className={cn("text-[13.5px] font-semibold truncate text-left", isSelected ? "text-navy font-bold" : "text-main")}>
                                                            {req.title}
                                                        </p>
                                                    </td>
                                                    <td className="py-[11px] pr-4">
                                                        {(() => {
                                                            const roomObj = rooms.find(r => r.id === req.roomId) || req.room;
                                                            const roomDisplay = formatRoomDisplayName(roomObj);
                                                            return (
                                                                <span className="block truncate text-[13px] text-muted" title={roomDisplay}>
                                                                    {roomDisplay}
                                                                </span>
                                                            );
                                                        })()}
                                                    </td>
                                                    <td className="py-[11px] pr-4">
                                                        <span className="block truncate text-[13px] text-muted" title={req.createdBy?.name || "Không có người đặt"}>
                                                            {req.createdBy?.name || "—"}
                                                        </span>
                                                    </td>
                                                    <td className="py-[11px] pr-4">
                                                        <span className="block truncate text-[13px] text-muted" title={
                                                            req.attendeesNumber ? `${req.attendeesNumber} người` : "Không có số người tham gia"
                                                        }>
                                                            {req.attendeesNumber ? `${req.attendeesNumber} người` : "—"}
                                                        </span>
                                                    </td>
                                                    <td className="py-[11px] pr-4">
                                                        <span className="block truncate text-[13px] text-muted" title={formatDateTimeRange(req.startTime, req.endTime)}>
                                                            {formatDateTimeRange(req.startTime, req.endTime)}
                                                        </span>
                                                    </td>
                                                    <td className="py-[11px] pr-5 font-medium">
                                                        {req.status === "COMPLETED" ? (
                                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                                                                Đã Hoàn Thành
                                                            </span>
                                                        ) : (
                                                            s && <span className={cn("inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold", s.cls)}>{s.label}</span>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    </div>
                </div>

                {/* ── Detail pane ────────────────────────────────────────────────── */}
                {selected && (
                    <div id={`request-detail-panel-${selected.id}`} role="region" aria-label={`Chi tiết yêu cầu ${reqCode(selected)}`} className="flex-1 border-l border-border overflow-hidden bg-surface min-w-0 flex flex-col lg:max-w-[480px] xl:max-w-[540px] lg:flex-shrink-0">
                        <h2 className="sr-only">Chi tiết yêu cầu hỗ trợ</h2>
                        <div className="flex items-center justify-between px-5 py-2.5 border-b border-border flex-shrink-0 bg-app/70">
                            <span className="text-[11px] font-mono text-muted font-medium">{reqCode(selected)}</span>
                            <button
                                aria-label="Đóng chi tiết yêu cầu"
                                onClick={() => setSelected(null)}
                                className="p-1 rounded hover:bg-muted/10 text-muted hover:text-main transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                            >
                                <X size={14} />
                            </button>
                        </div>
                        <div className="flex-1 overflow-y-auto p-5">
                            <RequestDetail
                                request={selected}
                                isAdmin={isAdmin}
                                isRoomApprover={isRoomApprover}
                                onMutate={mutate}
                                onEdit={() => {
                                    setEditRequest(selected);
                                    setModalOpen(true);
                                }}
                                rooms={rooms}
                            />
                        </div>
                    </div>
                )}
            </div>

            {/* Request Modal */}
            <CalendarRequestModal
                open={modalOpen}
                onClose={() => { setModalOpen(false); setEditRequest(null); }}
                editRequest={editRequest}
                onUpdated={() => {
                    mutate();
                    setSelected(null);
                }}
            />
        </div>
    );
}