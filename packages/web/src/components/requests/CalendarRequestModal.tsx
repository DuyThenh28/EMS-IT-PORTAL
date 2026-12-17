import { useState, FormEvent } from "react";
import { AlertCircle, FileText, Plus } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Booking } from "@/types";
import { CalendarRequestForm, CalendarRequestFormData } from "./CalendarRequestForm";
import { useToast } from "@/components/ui/Toast";

export function CalendarRequestModal({
    open,
    onClose,
    onUpdated,
    initialRoomId,
    initialStartDate,
    initialEndDate,
    initialConfirmLunch,
    editRequest,
}: {
    open: boolean;
    onClose: () => void;
    onUpdated: () => void;
    initialRoomId?: string;
    initialStartDate?: Date;
    initialEndDate?: Date;
    initialConfirmLunch?: boolean;
    editRequest?: Booking | null;
}) {
    const [submitting, setSubmitting] = useState(false);
    const [errorMsg, setErrorMsg] = useState("");
    const { toast } = useToast();

    const isEdit = !!editRequest;

    const handleSubmit = async (data: CalendarRequestFormData) => {
        setSubmitting(true);
        setErrorMsg("");

        if (!isEdit && data.resolvedStart.getTime() < Date.now()) {
            const msg = "Không thể chọn thời gian đặt phòng trong quá khứ!";
            setErrorMsg(msg);
            toast(msg, "error");
            setSubmitting(false);
            return;
        }

        try {
            const endpoint = isEdit ? `/api/bookings/${editRequest.id}` : "/api/bookings";
            const method = isEdit ? "PATCH" : "POST";

            // Always use sync route — backend resolves room email from DB.
            // Creates Outlook calendar event for creator + CC even if room has no Exchange email.
            const finalEndpoint = isEdit ? `${endpoint}/sync` : "/api/bookings/sync";

            const payload: any = {
                subject: data.title,
                roomId: data.roomId,
                startTime: data.resolvedStart.toISOString(),
                endTime: data.resolvedEnd.toISOString(),
                detail: data.detail,
                cc: data.ccUsers.map((c: any) => (typeof c === "string" ? c.trim() : (c.email || c.name || c.id || "")).trim()).filter(Boolean),
                msTeamsMeeting: data.createMsTeams ? (data.msTeamsMeeting || "auto") : null,
                external: data.external,
                externalEmails: data.externalEmails,
                attendees: data.attendees.map((a: any) => a.email),
                attendeesNumber: data.attendeesNumber,
                isTeabreakRequested: (data.isTeabreakRequested ?? data.requiresTeabreak) ?? false,
                requiresTeabreak: (data.isTeabreakRequested ?? data.requiresTeabreak) ?? false,
                confirmLunchMeeting: data.confirmLunchMeeting ?? false,
            };

            const res = await fetch(finalEndpoint, {
                method,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.error || (isEdit ? "Cập nhật yêu cầu thất bại" : "Tạo yêu cầu thất bại"));
            }

            toast(isEdit ? "Cập nhật yêu cầu thành công!" : "Đã tạo yêu cầu thành công! Đang đồng bộ lịch và gửi email...", "success");
            onUpdated();
            onClose();
        } catch (err: any) {
            const msg = err.message || (isEdit ? "Đã xảy ra lỗi khi cập nhật" : "Đã xảy ra lỗi khi tạo yêu cầu");
            setErrorMsg(msg);
            toast(msg, "error");
        } finally {
            setSubmitting(false);
        }
    };

    if (!open) return null;

    return (
        <Modal
            open={open}
            onClose={onClose}
            title={isEdit ? "Chỉnh sửa yêu cầu đặt phòng" : "Tạo yêu cầu đặt phòng mới"}
            maxWidthClass="w-[min(calc(100vw-2rem),56rem)]"
            headerContent={
                <div className="flex items-center gap-2 text-slate-800 dark:text-slate-100 font-semibold text-sm">
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-800 transition-colors"
                        title="Quay lại"
                    >
                        &lt;
                    </button>
                    {isEdit && <FileText size={16} className="text-slate-700 dark:text-slate-300" />}
                    <span>{isEdit ? editRequest.title : "Yêu cầu mới"}</span>
                </div>
            }
        >
            <CalendarRequestForm
                initialRoomId={initialRoomId}
                initialStartDate={initialStartDate}
                initialEndDate={initialEndDate}
                initialData={editRequest}
                initialConfirmLunch={initialConfirmLunch}
                onCancel={onClose}
                onSubmit={handleSubmit}
                isSubmitting={submitting}
            />
        </Modal>
    );
}
