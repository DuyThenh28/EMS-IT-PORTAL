"use client";
/**
 * KHUNG CHI TIẾT — mở từ danh sách yêu cầu, trượt từ bên phải, KHÔNG rời trang.
 *
 * Gom vào một chỗ mọi thứ cần để theo dõi một yêu cầu mà trước đây phải đi ba trang:
 *   1. Thông tin yêu cầu (ai tạo, cho ai, gửi HC ngày nào, giao hàng, mã OM)
 *   2. Món: xin bao nhiêu, HC chốt bao nhiêu, đã cấp, còn thiếu
 *   3. Tiến trình: đang ở bước nào, chờ ai + nhật ký tiếng Việt
 *   4. Hồ sơ người nhận: định mức năm nay, đã cấp, còn được cấp, lịch sử mọi năm
 *      — thay cho trang "Tra cứu định mức" riêng. Còn được nhận thì có nút
 *      "Tạo yêu cầu cấp tiếp" mở sẵn đúng người đó.
 *
 * Khung này để XEM và đi tiếp. Thao tác của HC (chốt, cấp) ở trang chi tiết —
 * mở bằng cách bấm MÃ yêu cầu ở danh sách. Riêng "Đóng yêu cầu" có ngay ở đây (23/10/2026).
 */
import { sizeText } from "@/lib/uniform-substitute";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { UniformStatusBadge } from "@/components/uniform/UniformStatusBadge";
import { RequestProgress } from "@/components/uniform/RequestProgress";
import { EmployeeDossierView } from "@/components/uniform/EmployeeDossierView";
import { EmployeeProfileCard } from "@/components/uniform/EmployeeProfileCard";
import { useEmployeeDossier, useUniformMe, useUniformRequest } from "@/hooks/useUniform";
import { cancelledPeopleOf, NO_CODE_LABEL, displayNote, periodText, UNIFORM_LINE_STATUS_LABELS, outstandingOf, type FulfillmentStatus } from "@/types/uniform";
import { FulfillmentBadge } from "@/components/uniform/FulfillmentBadge";
import { CloseRequestButton } from "@/components/uniform/CloseRequestButton";
import { cn } from "@/lib/utils";

function formatDate(value: string | null | undefined): string {
  return value ? new Date(value).toLocaleDateString("vi-VN") : "—";
}

export function RequestDetailDrawer({ requestId, onClose }: { requestId: string | null; onClose: () => void }) {
  const { request, isLoading, error } = useUniformRequest(requestId);
  const { me } = useUniformMe();
  const canCreate = !!me && (me.isSecretary || me.isHc);

  // Người nhận trong yêu cầu — nhiều người thì chọn xem hồ sơ từng người.
  const recipients = useMemo(() => {
    const map = new Map<string, { key: string; name: string; code: string | null }>();
    // Người đã huỷ riêng (18/11/2026) không hiện.
    const gone = cancelledPeopleOf(request?.lines ?? []);
    for (const l of (request?.lines ?? []).filter((x) => !gone.has(x.employeeKey))) {
      if (!map.has(l.employeeKey)) map.set(l.employeeKey, { key: l.employeeKey, name: l.employeeName, code: l.employeeCode });
    }
    return [...map.values()];
  }, [request]);
  const [personKey, setPersonKey] = useState<string | null>(null);
  useEffect(() => setPersonKey(recipients[0]?.key ?? null), [recipients]);
  const { dossier, isLoading: loadingDossier, mutate: reloadDossier } = useEmployeeDossier(requestId ? personKey : null);

  const remaining = dossier?.current?.entitlement.perItem.reduce((s, r) => s + r.remaining, 0) ?? 0;

  // Esc để đóng, khoá cuộn trang nền khi mở.
  useEffect(() => {
    if (!requestId) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [requestId, onClose]);

  if (!requestId) return null;

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Chi tiết yêu cầu"
        className="absolute inset-y-0 right-0 flex w-[min(980px,100vw)] flex-col bg-app shadow-2xl"
      >
        {/* Đầu khung */}
        <header className="flex items-center gap-3 border-b border-border bg-surface px-5 py-3">
          <h2 className="font-display text-base font-semibold text-main">{request?.code ?? "Yêu cầu"}</h2>
          {request && <UniformStatusBadge status={request.status} />}
          <div className="ml-auto flex items-center gap-2">
            {/* HC đóng yêu cầu ngay từ danh sách (23/10/2026). */}
            {request && <CloseRequestButton request={request} />}
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="rounded-lg p-1.5 text-muted hover:bg-muted/10 hover:text-main"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {isLoading || (!request && !error) ? (
            <div className="py-16 flex justify-center"><Spinner /></div>
          ) : error || !request ? (
            <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              Không tải được yêu cầu này, hoặc bạn không có quyền xem.
            </p>
          ) : (
            <>
              {/* 1. Thông tin */}
              <section className="rounded-xl border border-border bg-surface p-4">
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
                  <Meta label="CBNV" value={recipients.map((r) => r.name).join(", ") || "—"} />
                  <Meta
                    label="Thư ký phụ trách"
                    value={request.secretaryName ?? request.secretaryEmail ?? "—"}
                    sub={request.secretaryName ? request.secretaryEmail : null}
                  />
                  <Meta label="Gửi P.HC" value={formatDate(request.submittedAt)} />
                  <Meta label="Năm tài chính" value={`FY${request.fiscalYear}`} />
                  <Meta label="Ngày giao hàng" value={formatDate(request.deliveryDate)} />
                  <Meta label="Mã OM" value={request.omCode ?? "—"} />
                  <Meta label="Đã nhận" value={formatDate(request.receipts[0]?.confirmedAt)} />
                  <Meta label="Ghi chú" value={displayNote(request.note) ?? "—"} />
                </dl>
              </section>

              {/* 2. Món */}
              <section className="overflow-hidden rounded-xl border border-border bg-surface">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-app/50 text-xs text-muted">
                      {recipients.length > 1 && <th className="px-4 py-2 text-left font-medium">Nhân viên</th>}
                      <th className="px-3 py-2 text-left font-medium">MSNV</th>
                      <th className="px-3 py-2 text-left font-medium" title="Mã trong file Excel của P.HC trước khi có hệ thống">MSNV cũ</th>
                      <th className="px-4 py-2 text-left font-medium">Loại áo</th>
                      <th className="px-3 py-2 text-center font-medium">Size</th>
                      <th className="px-3 py-2 text-center font-medium">Đề xuất</th>
                      <th className="px-3 py-2 text-center font-medium">P.HC chốt</th>
                      <th className="px-3 py-2 text-center font-medium">Đã cấp</th>
                      <th className="px-3 py-2 text-center font-medium">Còn thiếu</th>
                      <th className="px-4 py-2 text-left font-medium" title="Theo định mức cả năm tài chính của CBNV cho loại áo này — không chỉ riêng yêu cầu này">Hiện trạng cấp phát</th>
                    </tr>
                  </thead>
                  <tbody>
                    {request.lines.filter((l) => recipients.some((r) => r.key === l.employeeKey)).map((l) => {
                      const outstanding = outstandingOf(l);
                      return (
                        <tr key={l.id} className="border-b border-border/60 last:border-0">
                          {recipients.length > 1 && <td className="px-4 py-2 text-main">{l.employeeName}</td>}
                          <td className="px-3 py-2 text-xs text-muted">{l.employeeCode ?? NO_CODE_LABEL}</td>
                          <td className="px-3 py-2 text-xs text-muted">{request.oldCodes?.[l.employeeKey]?.join(", ") || "—"}</td>
                          <td className="px-4 py-2 text-main">
                            {l.item.name}
                            {l.isExtraRequest && (
                              <span className="ml-1 rounded bg-amber-100 px-1 py-0.5 text-[10px] font-medium text-amber-700">phát sinh</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-center text-muted">
                            {l.actualSize ? (
                              <span className="font-medium text-amber-700" title={`Đăng ký ${l.size?.code ?? "—"}, P.HC phát ${sizeText(l.actualSize, l.itemId)}${l.actualNote ? ` — ${l.actualNote}` : ""}`}>
                                {sizeText(l.actualSize, l.itemId)}
                                <span className="block text-[10px] font-normal text-muted">
                                  {l.actualSize.itemId && l.actualSize.itemId !== l.itemId ? "cấp thay · " : ""}đăng ký {l.size?.code}
                                </span>
                              </span>
                            ) : (l.size?.code ?? "—")}
                          </td>
                          <td className="px-3 py-2 text-center tabular-nums text-muted">{l.qtyRequested}</td>
                          <td className="px-3 py-2 text-center tabular-nums">
                            {l.status === "PENDING" ? <span className="text-xs text-muted">chờ kiểm tra</span> : <span className="font-medium text-main">{l.qtyApproved}</span>}
                          </td>
                          <td className="px-3 py-2 text-center tabular-nums text-main">{l.qtyIssued}</td>
                          <td className="px-3 py-2 text-center tabular-nums">
                            <span className={outstanding > 0 ? "font-medium text-amber-700" : "text-muted"}>{outstanding}</span>
                          </td>
                          {/* HC 02/10/2026: hiện trạng theo ĐỊNH MỨC NĂM (đủ / cần bổ sung / cấp dư) thay cho
                              trạng thái giao nhận — yêu cầu đã đóng thì dòng nào cũng "Đã nhận". Giao nhận để dòng nhỏ. */}
                          <td className="px-4 py-2 text-xs">
                            {(() => {
                              const f = request.fulfillment?.[`${l.employeeKey}|${l.itemId}`];
                              return f ? (
                                <>
                                  <FulfillmentBadge status={f.status as FulfillmentStatus} />
                                  {f.remaining > 0 && <span className="ml-1 font-medium text-amber-700">còn {f.remaining}</span>}
                                </>
                              ) : (
                                <span className="text-muted">—</span>
                              );
                            })()}
                            <span className="mt-0.5 block text-[10px] text-muted">{UNIFORM_LINE_STATUS_LABELS[l.status] ?? l.status}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>

              {/* 3. Tiến trình */}
              <RequestProgress request={request} />

              {/* 4. Hồ sơ người nhận — thay cho trang Tra cứu định mức */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-main">Hồ sơ CBNV</h3>
                  {recipients.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {recipients.map((r) => (
                        <button
                          key={r.key}
                          type="button"
                          onClick={() => setPersonKey(r.key)}
                          className={cn(
                            "rounded-lg border px-2.5 py-1 text-xs",
                            personKey === r.key ? "border-turquoise bg-turquoise/10 text-main" : "border-border text-muted hover:bg-surface",
                          )}
                        >
                          {r.name}
                        </button>
                      ))}
                    </div>
                  )}
                  {canCreate && dossier && remaining === 0 && (
                    <span className="ml-auto text-xs text-muted">
                      {(dossier.current?.entitlement.perItem.some((r) => r.pending > 0))
                        ? "Phần còn thiếu đã nằm trong yêu cầu đang chờ — không cần tạo thêm"
                        : dossier.current?.entitlement.renewal?.locked
                          ? `Không có định mức ${periodText(dossier.current.period)}`
                          : `Đã nhận đủ định mức ${periodText(dossier.current?.period)}`}
                    </span>
                  )}
                  {canCreate && personKey && remaining > 0 && (
                    <Link href={`/uniform/new?employee=${encodeURIComponent(personKey)}`} className="ml-auto">
                      <Button size="sm">
                        <Plus size={14} className="mr-1 inline" />
                        Tạo yêu cầu cấp tiếp ({remaining} món)
                      </Button>
                    </Link>
                  )}
                </div>
                {loadingDossier || !dossier ? (
                  <div className="py-10 flex justify-center"><Spinner /></div>
                ) : (
                  <>
                    {/* Cùng thẻ hồ sơ với màn hình tạo yêu cầu — HC nhìn một kiểu ở mọi nơi. */}
                    <EmployeeProfileCard employee={dossier.employee} />
                    <EmployeeDossierView dossier={dossier} hideProfile focusAt={request.createdAt} currentRequestId={request.id} />
                  </>
                )}
              </section>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

function Meta({ label, value, sub }: { label: string; value: string; sub?: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] uppercase tracking-wide text-muted">{label}</dt>
      <dd className="truncate text-main" title={value}>{value}</dd>
      {/* Dòng phụ — email thư ký, bấm để gửi mail. */}
      {sub && (
        <a href={`mailto:${sub}`} className="block truncate text-xs text-turquoise-dark hover:underline" title={sub}>
          {sub}
        </a>
      )}
    </div>
  );
}
