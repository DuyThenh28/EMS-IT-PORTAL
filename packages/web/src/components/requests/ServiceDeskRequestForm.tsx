"use client";

import { useState, useMemo } from "react";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { Clock, Send } from "lucide-react";
import type { CatalogItem } from "@/app/(portal)/catalog/CatalogClient";
import { PRIORITY_LABELS } from "@/types";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { readResponseBody, responseErrorMessage } from "@/lib/fetcher";
import { refreshRequests } from "@/hooks/useRequests";



export function ServiceDeskRequestForm({
    selectedItem,
    setSelectedItem,
}: {
    selectedItem: CatalogItem | null;
    setSelectedItem: (item: CatalogItem | null) => void;
}) {
    const [reqDescription, setReqDescription] = useState("");
    const [reqPriority, setReqPriority] = useState("MEDIUM");
    const [submitting, setSubmitting] = useState(false);
    const { toast } = useToast();
    const sessionUser = useSession().data?.user;
    const router = useRouter();

    // Parse Approval Flow steps from the approvedBy field
    const approvalSteps = useMemo(() => {
        if (
            !selectedItem ||
            !selectedItem.requiresApproval ||
            selectedItem.approvedBy.toLowerCase() === "no"
        ) {
            return [];
        }
        return selectedItem.approvedBy
            .split(/<br>|\r\n|\n|,/)
            .map((step: string) => step.trim())
            .filter((step: string) => step.length > 0);
    }, [selectedItem]);

    const handleClose = () => {
        setSelectedItem(null);
        setReqDescription("");
        setReqPriority("MEDIUM");
    };

    const handleRequestSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedItem) return;

        setSubmitting(true);
        try {
            const category = selectedItem.category;
            const targetDepartmentId = selectedItem.departmentId || selectedItem.department?.id;

            const res = await fetch("/api/requests", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    title: selectedItem.name,
                    description: reqDescription.trim() || `Yêu cầu dịch vụ: ${selectedItem.name}`,
                    category,
                    priority: reqPriority,
                    catalogItemId: selectedItem.id,
                    targetDepartmentId,
                }),
            });

            if (!res.ok) {
                const errBody = await readResponseBody(res);
                const errMsg = responseErrorMessage(errBody, res.status, "Đã xảy ra lỗi khi gửi yêu cầu.");
                toast(errMsg, "error");
                return;
            }

            const data = await readResponseBody(res) as { id: string } | null;
            const reqId = data?.id || `REQ-${Math.floor(100000 + Math.random() * 900000)}`;
            toast(`Đã gửi yêu cầu thành công! Mã số yêu cầu của bạn là: ${reqId}`, "success");
            handleClose();

            // Refresh request list cache & redirect to support requests page
            refreshRequests();
            router.push("/it");
        } catch (err) {
            toast(err instanceof Error ? err.message : "Đã xảy ra lỗi kết nối.", "error");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div>
            <Modal
                open={selectedItem !== null}
                onClose={handleClose}
                title="Chi tiết dịch vụ yêu cầu"
            >
                {selectedItem && (
                    <form onSubmit={handleRequestSubmit} className="space-y-6">
                        {/* Header info card */}
                        <div className="bg-app rounded-xl p-4 border border-border/80 space-y-2">
                            <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold text-muted tracking-wider uppercase">
                                    {selectedItem.category} / {selectedItem.serviceCatalog}
                                </span>
                                <span className="text-muted">Cập nhật lúc: {selectedItem.modified}</span>
                            </div>
                            <h3 className="text-base font-bold text-main">{selectedItem.name}</h3>
                            <p className="text-xs text-muted">
                                {selectedItem.description ||
                                    "Cung cấp các hoạt động xử lý yêu cầu, cài đặt, nâng cấp hoặc khắc phục sự cố hệ thống liên quan."}
                            </p>
                        </div>

                        {/* Service Metadata */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="border border-border rounded-xl p-3 text-xs bg-surface space-y-1.5">
                                <span className="text-muted block font-semibold w-[60%]">Thông tin yêu cầu</span>
                                <div className="flex justify-between">
                                    <span className="text-muted">Đơn vị xử lý:</span>
                                    <span className="font-medium text-main max-w-[70%] text-right">
                                        {selectedItem.serviceLine}
                                    </span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-muted">Đơn vị sở hữu:</span>
                                    <span className="font-medium text-main max-w-[70%] text-right">
                                        {selectedItem.serviceOwner}
                                    </span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-muted">Người tạo yêu cầu:</span>
                                    <span className="font-medium text-main max-w-[70%] text-right">
                                        {sessionUser?.name ?? "N/A"}
                                    </span>
                                </div>
                            </div>

                            <div className="border border-border rounded-xl p-3 text-xs bg-surface space-y-1.5">
                                <span className="text-muted block font-semibold">Cam kết chất lượng (SLA)</span>
                                <div className="flex justify-between">
                                    <span className="text-muted">Thời hạn xử lý:</span>
                                    <span className="font-medium text-turquoise flex items-center gap-1 font-semibold">
                                        <Clock size={12} />
                                        <span>{selectedItem.sla} giờ</span>
                                    </span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-muted">Phê duyệt tự động:</span>
                                    <span
                                        className={`font-semibold ${selectedItem.requiresApproval ? "text-amber-500" : "text-emerald-500"
                                            }`}
                                    >
                                        {selectedItem.requiresApproval ? "Không" : "Có"}
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* Approval Stepper */}
                        {selectedItem.requiresApproval && approvalSteps.length > 0 && (
                            <div className="space-y-2.5">
                                <h4 className="text-xs font-bold text-main uppercase tracking-wider">
                                    Quy trình phê duyệt ({approvalSteps.length} cấp)
                                </h4>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                    {approvalSteps.map((step: string, idx: number) => (
                                        <div
                                            key={idx}
                                            className="relative flex items-center gap-3 p-2.5 rounded-xl border border-border bg-surface"
                                        >
                                            <div className="w-6 h-6 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold text-xs flex-shrink-0">
                                                {idx + 1}
                                            </div>
                                            <div className="min-w-0">
                                                <span className="text-[10px] text-muted block font-semibold leading-tight">
                                                    Cấp phê duyệt
                                                </span>
                                                <span
                                                    className="text-xs font-medium text-main truncate block"
                                                    title={step}
                                                    dangerouslySetInnerHTML={{ __html: step }}
                                                />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Request Ticket Form */}
                        <div className="border-t border-border pt-5 space-y-4">
                            <h4 className="text-xs font-bold text-main uppercase tracking-wider">
                                Phiếu đăng ký yêu cầu dịch vụ
                            </h4>

                            <div className="space-y-3">
                                <div>
                                    <label htmlFor="req-priority" className="block text-xs font-semibold text-main mb-1">
                                        Độ khẩn cấp <span className="text-rose-500">*</span>
                                    </label>
                                    <select
                                        id="req-priority"
                                        value={reqPriority}
                                        onChange={(e) => setReqPriority(e.target.value)}
                                        className="w-full px-3 py-2 border border-border rounded-lg bg-surface text-main outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15 text-xs sm:text-sm"
                                        required
                                    >
                                        {Object.entries(PRIORITY_LABELS).map(([key, value]) => (
                                            <option key={key} value={key}>
                                                {value}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label htmlFor="req-description" className="block text-xs font-semibold text-main mb-1">
                                        Mô tả chi tiết nhu cầu <span className="text-rose-500">*</span>
                                    </label>
                                    <textarea
                                        id="req-description"
                                        rows={4}
                                        value={reqDescription}
                                        onChange={(e) => setReqDescription(e.target.value)}
                                        placeholder="Hãy điền chi tiết lỗi, tài khoản cần cấp, thiết bị, phòng họp, hoặc lý do cần cấp phép..."
                                        className="w-full px-3 py-2 border border-border rounded-lg bg-surface text-main outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15 text-xs sm:text-sm"
                                        required
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center justify-end gap-3 border-t border-border pt-4">
                            <button
                                type="button"
                                onClick={handleClose}
                                className="px-4 py-2 rounded-lg text-xs font-semibold text-muted hover:bg-muted/10 transition-colors"
                                disabled={submitting}
                            >
                                Hủy bỏ
                            </button>
                            <button
                                type="submit"
                                className="px-5 py-2 bg-turquoise text-white font-semibold text-xs rounded-lg hover:bg-turquoise/90 transition-colors flex items-center gap-1.5 disabled:opacity-50"
                                disabled={submitting || !reqDescription.trim()}
                            >
                                {submitting ? (
                                    <>
                                        <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                        <span>Đang gửi...</span>
                                    </>
                                ) : (
                                    <>
                                        <Send size={14} />
                                        <span>Gửi yêu cầu hỗ trợ</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </form>
                )}
            </Modal>
        </div>
    );
}