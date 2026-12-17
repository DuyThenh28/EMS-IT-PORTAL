
"use client";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { TopBar } from "@/components/layout/TopBar";
import { Plus, X } from "lucide-react";
import { useSession } from "next-auth/react";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { useState } from "react";
import { cn, formatDateOnly } from "@/lib/utils";
import { fetcher } from "@/lib/fetcher";
import { License } from "@/types";
import { CreateLicenseModal } from "@/components/licenses/CreateLicenseModal";
import { LicenseDetail } from "@/components/licenses/LicenseDetail";

const colStyle = "px-4 py-3 text-[11px] font-semibold text-muted text-center uppercase tracking-wider";
const itemStyle = "px-4 py-3 text-[12px] text-muted text-center";

export default function LicensePage() {
    const { data: session } = useSession();
    const role = (session?.user as any)?.role ?? "";
    const canCreate = Boolean(session?.user);
    const [activeTab, setActiveTab] = useState<"mine" | "all">("all");
    const [statusFilter, setStatusFilter] = useState("");
    const [createModalOpen, setCreateModalOpen] = useState(false);
    const [selected, setSelected] = useState<License | null>(null);

    const canAdmin = ["ADMIN", "IT"].includes(role);

    const status = [
        { value: "", label: "Tất cả" },
        { value: "ACTIVE", label: "Hoạt động" },
        { value: "INACTIVE", label: "Không hoạt động" },
        { value: "EXPIRED", label: "Hết hạn" },
    ];

    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (activeTab === "mine") params.set("mine", "true");
    const url = `/api/licenses${params.toString() ? `?${params}` : ""}`;

    const { data, isLoading, mutate } = useSWR<{ data: License[]; total: number }>(url, fetcher);

    const licenses = data?.data ?? [];

    function openCreate() {
        setCreateModalOpen(true);
    }

    return (
        <div className="flex flex-col h-full">
            <TopBar title="Quản lý License">
                {canCreate && (
                    <Button className="pr-3" variant="primary" size="sm" onClick={openCreate} aria-describedby="license-create-permission">
                        <Plus size={13} className="mr-1" /> Thêm License mới
                    </Button>
                )}
                <span id="license-create-permission" className="sr-only">
                    {canCreate ? "Người dùng đã đăng nhập có thể thêm License." : "Bạn cần đăng nhập để thêm License."}
                </span>
            </TopBar>

            <div className="flex-1 flex min-h-0 overflow-hidden">
                <div className="flex-1 overflow-auto p-5 min-w-0">

                    {/* Scope Tabs */}
                    <fieldset className="flex gap-4 border-b border-border/60 mb-5">
                        <legend className="sr-only">Scope</legend>
                        {[
                            { key: "all" as const, label: "Tất cả" },
                            { key: "mine" as const, label: "Của tôi" },
                        ].map((tab) => (
                            <label
                                key={tab.key}
                                className={cn(
                                    "relative cursor-pointer pb-2.5 text-[13px] font-semibold border-b-2 transition-colors focus-within:outline-none focus-within:ring-2 focus-within:ring-[#10CFC9]/30 focus-within:ring-offset-2",
                                    activeTab === tab.key
                                        ? "border-[#10CFC9] text-[#10CFC9]"
                                        : "border-transparent text-muted hover:text-main"
                                )}
                            >
                                <input
                                    type="radio"
                                    name="licenseScope"
                                    value={tab.key}
                                    checked={activeTab === tab.key}
                                    onChange={() => setActiveTab(tab.key)}
                                    className="absolute h-4 w-4 opacity-0"
                                />
                                {tab.label}
                            </label>
                        ))}
                    </fieldset>

                    <fieldset className="mb-4 flex flex-wrap gap-1.5">
                        <legend className="mb-1 w-full text-xs font-semibold text-muted">Lọc theo trạng thái</legend>
                        {status.map((s) => (
                            <label
                                key={s.value}
                                className={cn(
                                    "relative cursor-pointer px-3 py-1 rounded-full text-xs font-semibold transition-colors focus-within:outline-none focus-within:ring-4 focus-within:ring-[#10CFC9]/30 focus-within:ring-offset-2 focus-within:ring-offset-surface",
                                    statusFilter === s.value
                                        ? "bg-[#16315E] text-white"
                                        : "bg-muted/10 text-muted hover:bg-muted/15"
                                )}
                            >
                                <input
                                    type="radio"
                                    name="licenseStatusFilter"
                                    value={s.value}
                                    checked={statusFilter === s.value}
                                    onChange={() => setStatusFilter(s.value)}
                                    className="absolute h-4 w-4 opacity-0"
                                />
                                {s.label}
                            </label>
                        ))}
                    </fieldset>

                    {/* Table */}
                    <div className="bg-surface rounded-xl border border-border overflow-hidden shadow-sm">
                        {isLoading ? (
                            <div className="flex justify-center py-16"><Spinner /></div>
                        ) : licenses.length === 0 ? (
                            <EmptyState title="Chưa có License nào" description="Thêm License đầu tiên bằng nút bên trên." />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left">
                                    <caption className="sr-only">Danh sách License</caption>
                                    <thead>
                                        <tr className="border-b border-border bg-app">
                                            <th scope="col" className={cn(colStyle, "w-24")}>Loại License</th>
                                            <th scope="col" className={cn(colStyle, "w-[25%]")}>Tên sản phẩm</th>
                                            <th scope="col" className={cn(colStyle, "w-32")}>Nhà sản xuất</th>
                                            <th scope="col" className={cn(colStyle, "w-24")}>Phiên bản</th>
                                            <th scope="col" className={cn(colStyle, "w-32")}>Trạng thái</th>
                                            <th scope="col" className={cn(colStyle, "w-24")}>Ngày tạo</th>
                                            <th scope="col" className={cn(colStyle, "w-24")}>Ngày hết hạn</th>
                                            <th scope="col" className={cn(colStyle, "w-24")}>Ngày gia hạn</th>
                                            <th scope="col" className={cn(colStyle, "w-16")}>Số lượng</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {licenses.map((license) => {
                                            const isSelected = selected?.id === license.id;
                                            return (
                                                <tr
                                                    key={license.id}
                                                    onClick={() => setSelected(license)}
                                                    className={cn(
                                                        "cursor-pointer transition-colors hover:bg-muted/10",
                                                        isSelected && "bg-[#10CFC9]/10 hover:bg-[#10CFC9]/15"
                                                    )}
                                                >
                                                    <td className={itemStyle}>{license.type}</td>
                                                    <td className={"px-4 py-3 text-[12px] text-muted font-medium text-main text-left"}>{license.name}</td>
                                                    <td className={itemStyle}>{license.manufacturer}</td>
                                                    <td className={cn(itemStyle, "tabular-nums")}>{license.version ?? "—"}</td>
                                                    <td className={itemStyle}>
                                                        <span className={cn(
                                                            "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold",
                                                            license.status === "ACTIVE" && "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
                                                            license.status === "EXPIRED" && "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300",
                                                            license.status === "INACTIVE" && "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                                        )}>
                                                            {license.status === "ACTIVE" ? "Hoạt động" : license.status === "EXPIRED" ? "Hết hạn" : "Không hoạt động"}
                                                        </span>
                                                    </td>
                                                    <td className={cn(itemStyle, "tabular-nums")}>{license.purchaseDate ? formatDateOnly(license.purchaseDate) : <span className="text-muted">—</span>}</td>
                                                    <td className={cn(itemStyle, "tabular-nums")}>
                                                        {license.expiryDate ? formatDateOnly(license.expiryDate) : <span className="text-muted">—</span>}
                                                    </td>
                                                    <td className={cn(itemStyle, "tabular-nums")}>
                                                        {license.renewalDate ? formatDateOnly(license.renewalDate) : <span className="text-muted">—</span>}
                                                    </td>
                                                    <td className={cn(itemStyle, "tabular-nums")}>{license.quantity}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>

                {/* ── Detail pane ────────────────────────────────────────────────── */}
                {selected && (
                    <div id={`request-detail-panel-${selected.id}`} role="region" aria-label={`Chi tiết License ${selected.name}`} className="w-full lg:w-[480px] xl:w-[520px] border-l border-border overflow-hidden bg-surface flex-shrink-0 flex flex-col">
                        <div className="flex items-center justify-between px-5 py-2.5 border-b border-border flex-shrink-0 bg-app/70">
                            <span className="text-[11px] font-mono text-muted font-medium truncate">{selected.name}</span>
                            <button
                                aria-label="Đóng chi tiết License"
                                onClick={() => setSelected(null)}
                                className="p-1 rounded hover:bg-muted/10 text-muted hover:text-main transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                            >
                                <X size={14} />
                            </button>
                        </div>
                        <div className="flex-1 overflow-hidden">
                            <LicenseDetail
                                selected={selected}
                                onUpdate={(updated) => {
                                    if (updated) setSelected(updated);
                                    else setSelected(null);
                                    mutate();
                                }}
                            />
                        </div>
                    </div>
                )}
            </div>

            <CreateLicenseModal
                open={createModalOpen}
                onClose={() => setCreateModalOpen(false)}
                onCreated={() => { setCreateModalOpen(false); mutate(); }}
            />
        </div>
    );
}