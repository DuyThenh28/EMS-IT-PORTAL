"use client";
/**
 * U-05 — Chi tiết yêu cầu: HC chốt số lượng & cấp nhiều đợt.
 * U-06 — Thư ký xác nhận "Đã nhận".
 *
 * BR-32  Thư ký chỉ đề xuất (qtyRequested). HC chốt (qtyApproved).
 * BR-34  Đợt bổ sung tạo Issue MỚI gắn vào dòng CŨ — không tạo yêu cầu mới.
 *        Nút "Cấp" luôn hiển thị khi còn thiếu, dù đã cấp đợt trước.
 * BR-52  Tồn kho hiện ngay cạnh ô chốt số lượng để HC không chốt vượt tồn.
 *
 * Hai góc nhìn trên cùng một trang:
 *   HC      — chốt số lượng, xem tồn kho, cấp phát (nhập ngày gửi hàng + mã OM).
 *   Thư ký  — CHỈ XEM tiến độ; thao tác duy nhất là "Đã nhận" và huỷ khi HC chưa xử lý.
 *             Không thấy tồn kho, không thấy ô chốt — đó không phải việc của thư ký.
 * Tiến trình: thanh bước (đang ở đâu) + nhật ký tiếng Việt (ai làm gì, lúc nào).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, ChevronDown, History, PackageCheck, PackageOpen, Repeat, Trash2, TriangleAlert, UserX, XCircle } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { GuideButton } from "@/components/uniform/guide/GuideDock";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import { CONFIRMED_IN_DIALOG, confirmTicket, type ConfirmSpec, type Confirmed } from "@/components/ui/confirm";
import { uniformMutate, useEmployeeDossier, useEntitlement, useStockBalance, useUniformItems, useUniformMe, useUniformRequest } from "@/hooks/useUniform";
import { EmployeeDossierView } from "@/components/uniform/EmployeeDossierView";
import { SubmitRequestSummary } from "@/components/uniform/SubmitRequestSummary";
import { EmployeeProfileCard } from "@/components/uniform/EmployeeProfileCard";
import { CloseRequestButton } from "@/components/uniform/CloseRequestButton";
import { UniformStatusBadge } from "@/components/uniform/UniformStatusBadge";
import { RequestProgress } from "@/components/uniform/RequestProgress";
import { OmCodeInput } from "@/components/uniform/OmCodeInput";
import { RequestShortageNotice } from "@/components/uniform/RequestShortageNotice";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ReceiptModal } from "@/components/uniform/ReceiptModal";
import { SizeExchangeModal } from "@/components/uniform/SizeExchangeModal";
import { ExchangePanel } from "@/components/uniform/ExchangePanel";
import { HandbackModal } from "@/components/uniform/HandbackModal";
import { HandbackPanel } from "@/components/uniform/HandbackPanel";
import { ShipmentHistory } from "@/components/uniform/ShipmentHistory";
import {
  UNIFORM_LINE_STATUS_LABELS,
  outstandingOf,
  type UniformRequestLine,
  NO_CODE_LABEL,
  displayNote,
  fmtQty,
  itemQty,
  handbackAvailable,
  cancelPlanOf,
  cancelledPeopleOf,
  displayRequestStatus,
  SHIPMENT_BY_LABELS,
  SHIPMENT_KIND_LABELS,
  type UniformCancelRequest,
} from "@/types/uniform";
import { cn } from "@/lib/utils";
import { sizeGroupsOf, sizeIndex, sizeText, type SizeGroup } from "@/lib/uniform-substitute";
import { SizeOptions } from "@/components/uniform/SizeOptions";

/** YYYY-MM-DD ⇒ dd/mm/yyyy. */
const viDate = (day: string) => day.split("-").reverse().join("/");

export default function UniformRequestDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { toast } = useToast();
  const { request, isLoading, error, mutate } = useUniformRequest(params.id);
  const { me } = useUniformMe();
  const { data: session } = useSession();
  // Chưa biết vai trò thì coi như KHÔNG phải HC — ẩn nhầm nút còn hơn hiện nhầm.
  const isHc = !!me?.isHc;
  const { balance, mutate: mutateBalance } = useStockBalance(isHc);

  const [approvals, setApprovals] = useState<Record<string, number>>({});
  const [issueQty, setIssueQty] = useState<Record<string, number>>({});
  /** Size THỰC CẤP HC chọn lúc chốt (chỉ khi khác size đăng ký) — theo từng dòng. */
  const [actualSizes, setActualSizes] = useState<Record<string, string>>({});
  /** Ghi chú khi cấp thay món khác giới (13/10/2026) — theo từng dòng. */
  const [actualNotes, setActualNotes] = useState<Record<string, string>>({});
  const { items } = useUniformItems();
  const sizeIdx = useMemo(() => sizeIndex(items), [items]);
  const [busy, setBusy] = useState(false);

  /** HC tự nhập ở bước duyệt (HC 22/09/2026): ngày gửi hàng tới công trường + mã OM. */
  const [deliveryDate, setDeliveryDate] = useState("");
  const [omCode, setOmCode] = useState("");
  /** Hộp huỷ (17/11/2026): cả yêu cầu (employeeKey null) hoặc một nhân viên. */
  const [cancelTarget, setCancelTarget] = useState<null | { employeeKey: string | null; name: string | null }>(null);
  /** P.HC từ chối đề nghị huỷ — hộp nhập lý do. */
  const [rejectCancel, setRejectCancel] = useState<UniformCancelRequest | null>(null);
  /** Hộp thoại xác nhận đã nhận — kèm đổi size (30/09/2026). */
  const [receiveOpen, setReceiveOpen] = useState(false);
  /** Hộp đổi size: thư ký yêu cầu (trong hạn) hoặc HC đổi ngoài hạn (07/10/2026). */
  const [exchangeOpen, setExchangeOpen] = useState<false | "SECRETARY" | "HC_OVERRIDE">(false);
  /** Hộp chuyển giao: true = mở bình thường; mảng = mở với các dòng đang giữ tick sẵn. */
  const [handbackOpen, setHandbackOpen] = useState<false | true | string[]>(false);
  /** Các dòng sắp cấp — giữ lại để hộp thoại xác nhận hiện đúng thứ sẽ trừ kho. */
  /** Đã bấm Cấp mà thiếu ngày/OM ⇒ tô đỏ ô còn trống. */
  const [issueTried, setIssueTried] = useState(false);
  const [pendingIssues, setPendingIssues] = useState<{ lineId: string; quantity: number }[] | null>(null);

  useEffect(() => {
    if (!request) return;
    setDeliveryDate((prev) => prev || (request.deliveryDate ? request.deliveryDate.slice(0, 10) : ""));
    setOmCode((prev) => prev || request.omCode || "");
  }, [request]);

  // Nạp giá trị mặc định cho ô chốt: dòng chưa chốt thì mặc định bằng số đề xuất.
  useEffect(() => {
    if (!request) return;
    setApprovals((prev) => {
      const next = { ...prev };
      for (const line of request.lines) {
        if (next[line.id] === undefined) {
          next[line.id] = line.status === "PENDING" ? line.qtyRequested : line.qtyApproved;
        }
      }
      return next;
    });
  }, [request]);

  // Mở từ khung "Chờ đổi size" (…#doi-size) ⇒ cuộn tới khung đổi size khi dữ liệu đã tải —
  // trình duyệt tự nhảy theo # trước khi có dữ liệu nên không tới được.
  const scrolledToExchange = useRef(false);
  useEffect(() => {
    // #tra-kho: mở từ tab "Trả kho / chuyển" của HC (02/11/2026).
    const hash = window.location.hash;
    // #duyet-huy: mở từ tab "Chờ duyệt huỷ" (17/11/2026).
    if (!request || scrolledToExchange.current || !["#doi-size", "#tra-kho", "#duyet-huy", "#dang-giu"].includes(hash)) return;
    scrolledToExchange.current = true;
    requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [request]);

  const stockOf = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of balance) map.set(`${row.itemId}::${row.sizeId ?? "_"}`, row.quantity);
    return map;
  }, [balance]);

  /** Size sẽ trừ kho: HC đang chọn > đã chốt size thực > size thư ký đăng ký. */
  function effectiveSizeId(line: UniformRequestLine): string | null {
    return actualSizes[line.id] || line.actualSizeId || line.sizeId;
  }

  /** Món sẽ trừ kho — cấp thay khác giới thì là món của size đã chọn (vd Thun nam). */
  function stockItemId(line: UniformRequestLine): string {
    const sz = effectiveSizeId(line);
    return (sz ? sizeIdx.get(sz)?.itemId : null) ?? line.itemId;
  }

  function onHand(line: UniformRequestLine): number {
    return stockOf.get(`${stockItemId(line)}::${effectiveSizeId(line) ?? "_"}`) ?? 0;
  }

  /**
   * Chạy một thao tác rồi nạp lại dữ liệu.
   *
   * Các endpoint có gửi email (submit, approve) trả kèm trường `notification`.
   * Phải hiện đúng kết quả gửi: gửi được thì nói gửi cho ai, KHÔNG gửi được thì
   * nói thẳng lý do. Báo "đã chốt" suông trong khi email im lặng thất bại là
   * cách nhanh nhất để thư ký ngồi chờ một lá thư không bao giờ tới.
   */
  /**
   * Chạy một thao tác ghi. `confirm` = câu hỏi xác nhận (hỏi trước, Huỷ thì thôi) hoặc "dialog" khi
   * nút đã nằm trong hộp xác nhận riêng (ConfirmDialog / ReceiptModal) — 05/10/2026.
   */
  /**
   * Trả true khi đã lưu xong. Bấm Huỷ / dấu X ở hộp xác nhận hoặc lưu lỗi ⇒ false — hộp nhập (chuyển giao,
   * đổi size…) phải GIỮ NGUYÊN để sửa tiếp, không đóng mất dữ liệu đã nhập (Thy 18/11/2026).
   */
  async function run(action: (ok: Confirmed) => Promise<unknown>, successMessage: string, confirm: ConfirmSpec | "dialog"): Promise<boolean> {
    const ok = confirm === "dialog" ? CONFIRMED_IN_DIALOG : await confirmTicket(confirm);
    if (!ok) return false;
    setBusy(true);
    try {
      const result = (await action(ok)) as { notification?: { sent: boolean; to: string | null; reason?: string } } | undefined;
      const notif = result?.notification;
      if (notif && notif.sent === false) {
        toast(`${successMessage}. CHƯA gửi được email: ${notif.reason ?? "không rõ lý do"}`, "error");
      } else {
        toast(notif?.to ? `${successMessage} · email đã gửi tới ${notif.to}` : successMessage, "success");
      }
      await Promise.all([mutate(), mutateBalance()]);
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : "Thao tác thất bại", "error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (isLoading) return <div className="p-16 flex justify-center"><Spinner /></div>;

  if (error || !request) {
    return (
      <>
        <TopBar title="Yêu cầu đồng phục onboard" />
        <div className="p-6">
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            Không tải được yêu cầu này — có thể nó không tồn tại hoặc bạn không có quyền xem.
          </div>
        </div>
      </>
    );
  }

  // Thao tác của HC chỉ tồn tại khi người xem LÀ HC.
  const pendingLines = isHc ? request.lines.filter((l) => l.status === "PENDING") : [];
  // Đề nghị huỷ đang chờ P.HC (17/11/2026): cả yêu cầu chặn mọi dòng, một người chỉ chặn người đó.
  const cancelRequests = request.cancelRequests ?? [];
  const pendingCancels = cancelRequests.filter((c) => c.status === "REQUESTED");
  const wholePending = pendingCancels.find((c) => !c.employeeKey) ?? null;
  const cancelPendingFor = (employeeKey: string) => wholePending ?? pendingCancels.find((c) => c.employeeKey === employeeKey) ?? null;
  // P.HC từ chối trong 14 ngày qua ⇒ nhắc thư ký vì sao yêu cầu vẫn chạy.
  const recentRejected = cancelRequests.filter(
    (c) => c.status === "REJECTED" && !!c.resolvedAt && Date.now() - new Date(c.resolvedAt).getTime() < 14 * 86_400_000,
  );
  // Lần gửi áo đổi size gần nhất — dòng đầu trang hiện thêm, không chỉ lần gửi đầu (07/10/2026).
  // Trả hàng về kho (18/11/2026): còn món chờ P.HC nhận ⇒ "Trả hàng"; đã nhận hết ⇒ "Hoàn tất trả hàng". Lần gửi về gần nhất.
  const returnRows = request.lines.flatMap((l) => (l.handbacks ?? []).filter((h) => h.kind === "RETURN" && (h.status === "REQUESTED" || h.status === "DONE")));
  const returnState = returnRows.some((h) => h.status === "REQUESTED") ? ("RETURNING" as const) : returnRows.length ? ("RETURNED" as const) : null;
  const shipments = request.shipments ?? [];
  const lastShipment = shipments.at(-1) ?? null;
  // Ngày gửi hàng không trước ngày HC chốt (06/10/2026) — server cũng chặn.
  const issueFloor = request.deliveryFloors?.issue ?? null;
  const issueTooEarly = !!deliveryDate && !!issueFloor && deliveryDate < issueFloor;

  /**
   * Hộp xác nhận ĐỔI SIZE (Thy 07/10/2026: bản cũ một câu chung chung). Nói rõ: ai · áo gì ·
   * size cũ → mới · kho cộng/trừ gì · ngày gửi + OM · sau đó thư ký phải làm gì, ai nhận mail.
   */
  function exchangeConfirm(
    exchangeId: string,
    body: { action: "DONE"; omCode?: string; deliveryDate?: string } | { action: "REJECT"; reason: string },
  ): ConfirmSpec {
    const line = request!.lines.find((l) => l.exchanges?.some((e) => e.id === exchangeId));
    const ex = line?.exchanges?.find((e) => e.id === exchangeId);
    const code = (sizeId: string | null | undefined) =>
      (line && sizeId ? sizeText(sizeIdx.get(sizeId), line.itemId) : null) ?? "—";
    const from = code(ex?.fromSizeId);
    const to = code(ex?.toSizeId);
    const qty = ex?.quantity ?? 0;
    const itemName = line?.item?.name ?? "";
    const secretary = request!.secretaryName ?? request!.secretaryEmail ?? "Thư ký";
    const who = (
      <p>
        <strong className="text-main">{line?.employeeName}</strong> — {itemQty(itemName, qty)}:{" "}
        <span className="rounded-md bg-app px-1.5 py-0.5 font-semibold text-main ring-1 ring-border">{from} → {to}</span>
        {ex?.reason && <span className="block text-xs text-muted">Lý do thư ký báo: {ex.reason}</span>}
      </p>
    );
    if (body.action === "REJECT") {
      return {
        title: "Không đổi được size?",
        tone: "danger",
        confirmLabel: "Ghi không đổi được",
        body: (
          <div className="space-y-3">
            {who}
            <p>
              <span className="text-muted">Lý do không đổi: </span>
              <span className="text-main">{body.reason}</span>
            </p>
            <p className="border-t border-border pt-2 text-muted">
              Nhân viên <strong>giữ áo size {from}</strong> đang mặc — kho không thay đổi. Dòng quay về &quot;Đã nhận&quot;, thư ký <strong className="text-main">{secretary}</strong> nhận mail báo
              không đổi được kèm lý do.
            </p>
          </div>
        ),
      };
    }
    return {
      title: `Đổi size ${from} → ${to} cho ${line?.employeeName ?? "nhân viên"}?`,
      confirmLabel: "Đã nhận áo cũ & gửi áo mới",
      body: (
        <div className="space-y-3">
          {who}
          <ul className="space-y-1 rounded-lg border border-border bg-app px-3 py-2">
            <li>
              <span className="text-muted">Kho: </span>
              <span className="text-emerald-700">+{qty} {itemName} size {from}</span> (nhận lại áo cũ) ·{" "}
              <span className="text-red-700">−{qty} size {to}</span> (xuất áo mới)
            </li>
            <li>
              <span className="text-muted">Ngày gửi áo mới: </span>
              <span className="text-main">{body.deliveryDate ? viDate(body.deliveryDate) : "chưa nhập"}</span>
              <span className="text-muted"> · Mã OM: </span>
              <span className="text-main">{body.omCode || "chưa nhập"}</span>
            </li>
            <li>
              <span className="text-muted">Hồ sơ size của nhân viên: </span>
              <span className="text-main">{itemName} → {to}</span> (lần sau tự điền size này)
            </li>
          </ul>
          <p className="border-t border-border pt-2 text-muted">
            Chỉ bấm khi <strong>đã nhận lại áo size {from}</strong>. Sau đó thư ký <strong className="text-main">{secretary}</strong> nhận mail báo đã gửi size mới, và cần bấm
            &quot;Xác nhận đã nhận&quot; khi áo tới.
          </p>
        </div>
      ),
    };
  }

  /**
   * Hộp xác nhận GỬI NHÁP cho HC (Thy 07/10/2026: bản cũ chỉ "1 dòng · 1 nhân viên") — cùng mẫu
   * hộp "Gửi cho HC" ở trang tạo: ai · áo gì · size · số lượng, ai soạn giùm, ghi chú, cấp phát
   * sinh, và chuyện gì xảy ra sau khi gửi.
   */
  function submitConfirm(): ConfirmSpec {
    const extra = request!.lines.filter((l) => l.isExtraRequest);
    const photos = request!.attachments?.length ?? 0;
    return {
      title: `Gửi yêu cầu ${request!.code} cho Hành chính?`,
      confirmLabel: "Gửi cho P.HC",
      wide: true,
      // Thy 27/10/2026: bảng CBNV / Loại áo / Size / SL — cùng mẫu với trang tạo yêu cầu.
      body: (
        <SubmitRequestSummary
          lines={request!.lines.map((l) => ({
            employeeKey: l.employeeKey,
            employeeName: l.employeeName,
            employeeCode: l.employeeCode,
            itemName: l.item?.name ?? "",
            sizeCode: l.size?.code ?? null,
            qty: l.qtyRequested,
            extra: l.isExtraRequest,
          }))}
          secretaryName={request!.secretaryName}
          secretaryEmail={request!.secretaryEmail}
          preparedBy={preparedByOther ? request!.createdByName ?? "người khác" : null}
          note={request!.note}
          extraNote={extra.length > 0 ? `${extra.length} dòng — ${extra[0].extraReason ?? "—"}${photos > 0 ? ` · ${photos} ảnh đính kèm` : ""}` : null}
        />
      ),
    };
  }

  /**
   * Hộp xác nhận CHỐT (Thy 06/10/2026: bản cũ chỉ "Chốt 1 món cho 1 dòng" — không biết chốt gì).
   * Cho HC thấy từng người · loại áo · size (đổi size thực cấp thì ghi kèm) · đề xuất → chốt, dòng
   * chốt bớt / từ chối nổi màu, kho không đủ thì cảnh báo, và chuyện gì xảy ra sau khi chốt.
   */
  function approveConfirm(): ConfirmSpec {
    const rows = pendingLines.map((l) => {
      const qty = approvals[l.id] ?? l.qtyRequested;
      const sizeId = effectiveSizeId(l);
      const sizeCode = sizeId === l.sizeId ? l.size?.code ?? null : sizeText(sizeId ? sizeIdx.get(sizeId) : null, l.itemId);
      return { line: l, qty, sizeCode, sizeChanged: !!sizeId && sizeId !== l.sizeId, stock: onHand(l) };
    });
    const requested = rows.reduce((n, r) => n + r.line.qtyRequested, 0);
    const approved = rows.reduce((n, r) => n + r.qty, 0);
    const people = new Set(rows.map((r) => r.line.employeeKey)).size;
    const rejected = rows.filter((r) => r.qty === 0).length;
    const short = rows.filter((r) => r.qty > 0 && r.stock < r.qty);
    const secretary = request!.secretaryName ?? request!.secretaryEmail ?? "thư ký";
    return {
      title: `Chốt số lượng yêu cầu ${request!.code}?`,
      wide: true,
      tone: approved === 0 ? "danger" : "primary",
      confirmLabel: approved === 0 ? "Từ chối cả yêu cầu" : `Chốt ${approved} món`,
      body: (
        <div className="space-y-3">
          <p>
            {people} nhân viên · thư ký đề xuất <strong>{requested}</strong> món → P.HC chốt{" "}
            <strong className={approved < requested ? "text-amber-700" : ""}>{approved}</strong> món
            {rejected > 0 && <span className="text-red-700"> · từ chối {rejected} dòng</span>}
          </p>
          <div className="max-h-72 overflow-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-app text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Nhân viên</th>
                  <th className="px-3 py-2 text-left font-medium">Loại áo</th>
                  <th className="px-3 py-2 text-left font-medium">Size</th>
                  <th className="px-3 py-2 text-right font-medium">Đề xuất</th>
                  <th className="px-3 py-2 text-right font-medium">P.HC chốt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map(({ line, qty, sizeCode, sizeChanged }) => (
                  <tr key={line.id} className={qty === 0 ? "bg-red-50" : qty < line.qtyRequested ? "bg-amber-50" : ""}>
                    <td className="px-3 py-1.5 text-main">{line.employeeName}</td>
                    <td className="px-3 py-1.5 text-main">{line.item?.name}</td>
                    <td className="px-3 py-1.5">
                      {sizeChanged ? (
                        <span>
                          <span className="text-muted line-through">{line.size?.code ?? "—"}</span>{" "}
                          <strong className="text-amber-700">{sizeCode ?? "—"}</strong>
                        </span>
                      ) : (
                        sizeCode ?? "—"
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-right text-muted">{line.qtyRequested}</td>
                    <td className="px-3 py-1.5 text-right">
                      {qty === 0 ? (
                        <span className="font-medium text-red-700">Không cấp</span>
                      ) : (
                        <strong className={qty < line.qtyRequested ? "text-amber-700" : "text-main"}>{qty}</strong>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {short.length > 0 && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
              <strong>Kho hiện không đủ</strong> cho{" "}
              {short.map((r) => `${r.line.item?.name} ${r.sizeCode ?? ""} (chốt ${r.qty}, tồn ${r.stock})`).join(", ")} — vẫn chốt được, nhưng lúc cấp phát hệ thống không cho xuất quá tồn: nhập kho thêm hoặc cấp trước phần đang có.
            </p>
          )}
          <p className="border-t border-border pt-2 text-muted">
            Sau khi chốt: chưa trừ kho, chưa gửi mail. Khi hàng rời kho, bấm <strong>Cấp phát</strong>: thư ký <strong className="text-main">{secretary}</strong>{" "}
            nhận một mail gồm cả số HC chốt và số đã gửi (CC chỉ huy trưởng và người nhận áo).
          </p>
        </div>
      ),
    };
  }
  const issuableLines = isHc
    ? request.lines.filter(
        (l) => outstandingOf(l) > 0 && l.status !== "PENDING" && l.status !== "REJECTED" && l.status !== "CANCELLED"
          && !cancelPendingFor(l.employeeKey),
      )
    : [];
  /**
   * Số mặc định ô "Cấp đợt này" (12/10/2026): chia tồn lần lượt cho các dòng cùng món × size.
   * Trước đây mỗi dòng lấy min(còn thiếu, tồn) ⇒ 3 người cùng thun L, kho còn 2 thì tổng mặc định 6,
   * server báo tồn âm và từ chối cả đợt. Ô HC đã tự gõ giữ nguyên và cũng trừ vào phần tồn còn lại.
   */
  const defaultIssue = new Map<string, number>();
  {
    const left = new Map<string, number>();
    for (const line of issuableLines) {
      const key = `${stockItemId(line)}::${effectiveSizeId(line) ?? "_"}`;
      const avail = left.get(key) ?? Math.max(onHand(line), 0);
      const q = issueQty[line.id] ?? Math.min(outstandingOf(line), avail);
      defaultIssue.set(line.id, Math.min(outstandingOf(line), avail));
      left.set(key, Math.max(avail - q, 0));
    }
  }
  // Nhân viên công trường (07/10/2026): chỉ xem nháp mình soạn, huỷ được khi còn là nháp; không gửi HC.
  const helper = !!me?.isSiteHelper;
  // Trưởng phòng HC chỉ xem (27/10/2026).
  // Không phải HC thì chỉ huỷ yêu cầu của chính mình (khớp API) — Tuyển dụng xem yêu cầu khối VP người khác tạo (30/10/2026).
  const ownRequest = !!session?.user?.id && [request.createdById, request.secretaryUserId].includes(session.user.id);
  // 17/11/2026: thư ký huỷ được tới khi P.HC cấp hàng; đã cấp (có mã OM + ngày gửi) ⇒ "Đề nghị huỷ" chờ P.HC duyệt.
  // Nhân viên công trường vẫn chỉ huỷ nháp. Đã nhận hàng ⇒ không huỷ, dùng Trả kho.
  const mayCancel = !me?.isHcHead && request.status !== "CLOSED" && request.status !== "CANCELLED"
    && (isHc || (ownRequest && (!helper || request.status === "DRAFT")));
  /** Phần sẽ huỷ + có phải gửi P.HC duyệt không — theo người bấm. */
  const cancelModeOf = (employeeKey: string | null) => {
    const plan = cancelPlanOf(request.lines, employeeKey);
    const draftPerson = request.status === "DRAFT" && !!employeeKey;
    const needApproval = !isHc && !draftPerson && plan.mode === "APPROVAL";
    // P.HC đã nhập ngày giao + mã OM (đã cấp) ⇒ thư ký KHÔNG huỷ / đề nghị huỷ nữa (HC 19/11/2026) — nhận hàng rồi
    // đổi size / chuyển giao / trả kho. Khớp API (cancelOrRequest).
    const tooLate = needApproval;
    return { plan, needApproval, draftPerson, tooLate };
  };
  // Đang có đề nghị huỷ một người ⇒ thư ký rút đề nghị đó trước rồi mới đề nghị huỷ cả yêu cầu (khớp API).
  const canCancel = mayCancel && cancelPlanOf(request.lines, null).mode !== "NONE" && !wholePending
    && !(cancelModeOf(null).needApproval && pendingCancels.length > 0) && !cancelModeOf(null).tooLate;
  // Nháp do người khác soạn giùm thư ký phụ trách.
  const preparedByOther = request.status === "DRAFT" && !!request.secretaryUserId && request.secretaryUserId !== request.createdById;
  // Chỉ THƯ KÝ PHỤ TRÁCH xác nhận đã nhận — HC là bên giao, không bấm thay. Khớp canConfirmReceipt
  // ở API: HC tự tạo cho mình / người chưa có tài khoản thì HC là thư ký phụ trách ⇒ bấm được.
  const myId = session?.user?.id;
  const receiverId = request.secretaryUserId ?? request.createdById;
  // Mail nhóm (30/10/2026): yêu cầu của bạn cùng nhóm coi như của mình.
  const myIds = myId ? [myId, ...(me?.peerUserIds ?? [])] : [];
  const isOwningSecretary = !!myId && (
    (!!me?.isSecretary && [request.createdById, request.secretaryUserId].some((id) => !!id && myIds.includes(id)))
    || (!!me?.isHc && receiverId === myId)
  );
  // Phần đang chờ P.HC duyệt huỷ không xác nhận nhận hàng được (18/11/2026) — khớp API.
  const receivableLines = request.lines.filter((l) => l.status === "FULLY_ISSUED" && !cancelPendingFor(l.employeeKey));
  const receivableCount = isOwningSecretary ? receivableLines.length : 0;
  // Đổi size: chỉ món ĐÃ NHẬN, có size, chưa chờ đổi, trong N ngày kể từ khi nhận (HC 03/10/2026).
  const exchangeDays = request.exchangeWindowDays ?? 3;
  const receivedAtOf = (lineId: string) =>
    request.history.filter((h) => h.lineId === lineId && h.toStatus === "RECEIVED").map((h) => h.createdAt).sort().pop() ?? null;
  /**
   * Hạn đổi size của từng dòng đã nhận (07/10/2026): còn bao nhiêu ngày / đã quá hạn. Dòng nhập
   * Excel, không có size, hay đang chờ đổi thì không tính.
   */
  const exchangeWindowOf = (l: UniformRequestLine): { daysLeft: number; receivedAt: string | null } | null => {
    if (request.source === "LEGACY_IMPORT" || l.status !== "RECEIVED" || !l.size || l.qtyIssued <= 0) return null;
    const at = receivedAtOf(l.id);
    if (!at) return { daysLeft: exchangeDays, receivedAt: null };
    return { daysLeft: exchangeDays - Math.floor((Date.now() - new Date(at).getTime()) / 86_400_000), receivedAt: at };
  };
  const inWindow = request.lines.filter((l) => (exchangeWindowOf(l)?.daysLeft ?? -1) >= 0);
  const expired = request.lines.filter((l) => { const w = exchangeWindowOf(l); return !!w && w.daysLeft < 0; });
  const exchangeable = isOwningSecretary ? inWindow : [];
  // Quá hạn ⇒ chỉ HC đổi được (bắt buộc lý do).
  const overridable = isHc ? expired : [];
  // Chuyển giao / trả kho / giữ lại: món ĐÃ NHẬN của người nghỉ việc chưa dùng — CHỈ thư ký phụ trách
  // (Thy 18/11/2026: P.HC không cần nút này — P.HC nhận hàng trả ở tab Trả kho). Phần đang chờ duyệt huỷ thì không.
  const handbackable = isOwningSecretary
    ? request.lines.filter(
        // Chỉ món ĐÃ XÁC NHẬN NHẬN HÀNG (Thy 18/11/2026) — chưa nhận thì bấm Xác nhận đã nhận trước.
        // Chỉ người ĐÃ BÁO NGHỈ trên Workday hoặc hồ sơ tuyển huỷ (Thy 18/11/2026) — người đang làm thì áo là của họ.
        (l) => l.status === "RECEIVED" && handbackAvailable(l) > 0 && !cancelPendingFor(l.employeeKey)
          && (!!request.quit?.[l.employeeKey] || !!request.rescinded?.[l.employeeKey]),
      )
    : [];
  /** Món đang giữ (chưa có người nhận) của yêu cầu này. */
  const heldLines = request.lines.filter((l) => (l.handbacks ?? []).some((h) => h.status === "HELD" && h.quantity > 0));
  const expiredNote = (lineId: string) => {
    const l = request.lines.find((x) => x.id === lineId);
    const w = l ? exchangeWindowOf(l) : null;
    return w?.receivedAt
      ? `Nhận ${new Date(w.receivedAt).toLocaleDateString("vi-VN")} · quá hạn ${-w.daysLeft} ngày`
      : null;
  };
  const employeeGroups = [...request.lines.reduce((map, line) => {
    const list = map.get(line.employeeKey) ?? [];
    list.push(line);
    map.set(line.employeeKey, list);
    return map;
  }, new Map<string, UniformRequestLine[]>())].map(([employeeKey, lines]) => ({ employeeKey, lines }));
  // Người đã huỷ riêng (18/11/2026): ẩn khỏi phần chi tiết, chỉ còn một dòng ghi chú ở cuối.
  const gonePeople = cancelledPeopleOf(request.lines);
  const cancelledGroups = employeeGroups.filter((g) => gonePeople.has(g.employeeKey));
  const activeGroups = employeeGroups.filter((g) => !gonePeople.has(g.employeeKey));
  // Hồ sơ tuyển bị huỷ trên Workday (16/11/2026): cảnh báo cả thư ký lẫn HC; HC xoá người đó khỏi yêu cầu.
  const rescindedGroups = employeeGroups.filter((g) => request.rescinded?.[g.employeeKey]);
  const canRemoveRescinded = isHc && !me?.isHcHead && request.status !== "CLOSED" && request.status !== "CANCELLED";
  function removeRescinded(employeeKey: string, lines: UniformRequestLine[]) {
    const first = lines[0];
    const last = employeeGroups.length === 1;
    void run(
      (ok) => uniformMutate(`/api/uniform/requests/${request!.id}/remove-employee`, { employeeKey }, "POST", ok),
      last ? "Đã xoá người này — yêu cầu không còn ai nên đã huỷ" : `Đã xoá ${first?.employeeName ?? "nhân viên"} khỏi yêu cầu`,
      {
        title: `Xoá ${first?.employeeName ?? "nhân viên"} khỏi yêu cầu ${request!.code}?`,
        tone: "danger",
        confirmLabel: "Xoá khỏi yêu cầu",
        body: (
          <div className="space-y-2 text-sm">
            <p>Hồ sơ tuyển của <b>{first?.employeeName}</b>{first?.employeeCode ? ` (${first.employeeCode})` : ""} đã bị huỷ trên Workday.</p>
            <p>Xoá {lines.length} món đã đăng ký: {lines.map((l) => `${l.item.name}${l.size?.code ? ` ${l.size.code}` : ""} ×${l.qtyRequested}`).join(", ")}.</p>
            {last && <p className="font-medium text-red-700 dark:text-red-300">Yêu cầu chỉ có người này — xoá xong yêu cầu sẽ tự huỷ.</p>}
            <p className="text-muted">Nhật ký yêu cầu ghi lại ai xoá và lý do.</p>
          </div>
        ),
      },
    );
  }
  const attachments = request.attachments ?? [];

  return (
    <>
      <TopBar title={`Yêu cầu ${request.code}`}>
        <Link href="/uniform">
          <Button variant="ghost" size="sm"><ArrowLeft size={14} className="inline mr-1" />Quay lại</Button>
        </Link>
        {(isHc || !me?.isHcHead) && <GuideButton topic={isHc ? (pendingLines.length > 0 ? "chot-bot" : "cap-phat") : "xac-nhan"} />}
      </TopBar>

      <div className="p-6 space-y-5">
        {/* Thanh trạng thái + hành động */}
        {/*
          Điện thoại (Thy 05/11/2026): thông tin thư ký / ngày gửi / mã OM mỗi thứ một dòng; nút việc chính
          (Chốt, Cấp phát, Xác nhận) rộng hết; nút phụ chia đôi, nút lẻ cuối tự giãn hết hàng.
        */}
        <div className="bg-surface border border-border rounded-xl px-4 py-4 flex items-center justify-between gap-4 flex-wrap md:px-5">
          <div className="flex min-w-0 flex-col gap-1 max-md:w-full">
            <div className="flex items-center gap-3">
              <UniformStatusBadge status={displayRequestStatus(request.status, returnState, request.lines.some((l) => l.status === "EXCHANGE_PENDING"))} />
              {displayNote(request.note) && <span className="text-sm text-muted">{displayNote(request.note)}</span>}
            </div>
            <p className="text-xs text-muted max-md:space-y-0.5 max-md:[overflow-wrap:anywhere]">
              <span className="max-md:block">Thư ký phụ trách: <strong className="text-main">{request.secretaryName ?? request.secretaryEmail ?? "—"}</strong></span>
              {request.secretaryEmail && request.secretaryName && (
                <span className="max-md:block">
                  <span className="max-md:hidden">{" · "}</span>
                  <a href={`mailto:${request.secretaryEmail}`} className="text-turquoise-dark hover:underline">{request.secretaryEmail}</a>
                </span>
              )}
              {/* Lần gửi MỚI NHẤT của P.HC hoặc thư ký (Thy 19/11/2026); đủ các lần ở khung Lịch sử giao hàng. */}
              {lastShipment ? (
                <span className="max-md:block">
                  <span className="max-md:hidden">{" · "}</span>
                  {SHIPMENT_BY_LABELS[lastShipment.by]} {SHIPMENT_KIND_LABELS[lastShipment.kind].toLowerCase()}{" "}
                  {lastShipment.shipDate ? viDate(lastShipment.shipDate.slice(0, 10)) : "—"}
                  {lastShipment.omCode ? ` · Mã OM ${lastShipment.omCode}` : ""}
                  {shipments.length > 1 && (
                    <a href="#giao-hang" className="ml-1 text-turquoise-dark hover:underline">({shipments.length} lần)</a>
                  )}
                </span>
              ) : (
                <>
                  {request.deliveryDate && (
                    <span className="max-md:block"><span className="max-md:hidden">{" · "}</span>Ngày gửi hàng {new Date(request.deliveryDate).toLocaleDateString("vi-VN")}</span>
                  )}
                  {request.omCode && <span className="max-md:block"><span className="max-md:hidden">{" · "}</span>Mã OM {request.omCode}</span>}
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap max-md:w-full max-md:[&>*]:flex-1 max-md:[&>*]:basis-[calc(50%-4px)] max-md:[&>*]:justify-center max-md:[&>*]:whitespace-nowrap">
            {request.status === "DRAFT" && !helper && (
              <Button
                size="sm"
                className="max-md:h-10 max-md:!basis-full"
                loading={busy}
                onClick={() =>
                  run((ok) => uniformMutate(`/api/uniform/requests/${request.id}/submit`, undefined, "POST", ok), "Đã gửi cho Hành chính", submitConfirm())
                }
              >
                Gửi cho HC
              </Button>
            )}

            {pendingLines.length > 0 && (
              <Button
                size="sm"
                className="max-md:h-10 max-md:!basis-full"
                loading={busy}
                onClick={() =>
                  run(
                    (ok) =>
                      uniformMutate(`/api/uniform/requests/${request.id}/approve`, {
                        decisions: pendingLines.map((line) => ({
                          lineId: line.id,
                          qtyApproved: approvals[line.id] ?? line.qtyRequested,
                          rejectReason:
                            (approvals[line.id] ?? line.qtyRequested) === 0 ? "Hành chính từ chối" : null,
                          actualSizeId: actualSizes[line.id] || null,
                          actualNote: actualNotes[line.id]?.trim() || null,
                        })),
                        // HC 22/09/2026: hai ô này HC tự nhập ở bước duyệt.
                        // Bỏ trống ⇒ không gửi lên, giữ nguyên giá trị cũ.
                        ...(deliveryDate ? { deliveryDate } : {}),
                        ...(omCode.trim() ? { omCode: omCode.trim() } : {}),
                      }, "POST", ok),
                    `Đã chốt số lượng cho ${pendingLines.length} dòng — chưa trừ kho, chưa gửi mail. Bấm "Cấp phát" khi hàng rời kho: thư ký nhận một mail gồm cả số P.HC chốt và số đã gửi.`,
                    approveConfirm(),
                  )
                }
              >
                <CheckCircle2 size={14} className="inline mr-1" />
                Chốt {pendingLines.length} dòng
              </Button>
            )}

            {/*
              Ngày gửi hàng + mã OM nhập ở BƯỚC CẤP, không phải bước chốt
              (Thy chốt 23/09/2026): chốt chỉ là HC đồng ý cấp bao nhiêu, có thể
              tuần sau hàng mới rời kho. Đồng hồ nhắc "đã nhận hàng chưa" đếm từ
              ngày này nên ghi sớm là nhắc sai.
            */}
            {issuableLines.length > 0 && (
              <div className="flex items-end gap-2 max-md:!basis-full max-md:grid max-md:grid-cols-2 max-md:items-start">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium uppercase tracking-wide text-muted">Ngày gửi hàng</span>
                  <input
                    type="date"
                    value={deliveryDate}
                    min={issueFloor ?? undefined}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                    aria-invalid={(issueTried && !deliveryDate) || issueTooEarly}
                    title={issueFloor ? `Không trước ngày P.HC chốt (${viDate(issueFloor)})` : undefined}
                    className={`px-2 py-1.5 text-sm bg-app border rounded-lg text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40 max-md:h-9 max-md:w-full max-md:min-w-0 ${(issueTried && !deliveryDate) || issueTooEarly ? "border-red-500 ring-1 ring-red-500" : "border-border"}`}
                  />
                  {issueTooEarly && <span className="text-[11px] text-red-700">Không trước ngày P.HC chốt {viDate(issueFloor!)}</span>}
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium uppercase tracking-wide text-muted">Mã OM</span>
                  <OmCodeInput
                    value={omCode}
                    onChange={setOmCode}
                    className={`w-40 max-md:h-9 max-md:w-full max-md:min-w-0 ${issueTried && !omCode.trim() ? "border-red-500 ring-1 ring-red-500" : ""}`}
                  />
                </label>
              </div>
            )}

            {issuableLines.length > 0 && (
              <Button
                size="sm"
                className="max-md:h-10 max-md:!basis-full"
                loading={busy}
                onClick={() => {
                  const issues = issuableLines
                    .map((line) => ({
                      lineId: line.id,
                      quantity: issueQty[line.id] ?? defaultIssue.get(line.id) ?? 0,
                    }))
                    .filter((i) => i.quantity > 0);
                  if (issues.length === 0) {
                    toast("Không có dòng nào cấp được — kiểm tra tồn kho", "error");
                    return;
                  }
                  // Mail báo thư ký + đồng hồ nhắc "đã nhận hàng chưa" dựa vào hai ô này.
                  if (issueTooEarly) {
                    toast(`Ngày gửi hàng không được trước ngày P.HC chốt (${viDate(issueFloor!)})`, "error");
                    return;
                  }
                  if (!deliveryDate || !omCode.trim()) {
                    setIssueTried(true);
                    toast(!deliveryDate ? "Nhập ngày gửi hàng trước khi cấp phát" : "Nhập mã OM trước khi cấp phát", "error");
                    return;
                  }
                  setPendingIssues(issues);
                }}
              >
                <PackageCheck size={14} className="inline mr-1" />
                Cấp phát
              </Button>
            )}

            {receivableCount > 0 && (
              // Việc chính của thư ký trên trang này ⇒ nút màu chủ đạo, không để lẫn vào nút phụ.
              <Button
                variant="primary"
                size="sm"
                className="max-md:h-10 max-md:!basis-full"
                loading={busy}
                onClick={() => setReceiveOpen(true)}
              >
                <CheckCircle2 size={14} className="inline mr-1" />
                Xác nhận đã nhận ({receivableCount})
              </Button>
            )}

            {exchangeable.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setExchangeOpen("SECRETARY")}
                title={`Áo đã nhận mặc không vừa — gửi về Hành chính đổi size (trong ${exchangeDays} ngày kể từ khi nhận)`}
              >
                <Repeat size={14} className="inline mr-1" />
                Yêu cầu đổi size
              </Button>
            )}

            {overridable.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setExchangeOpen("HC_OVERRIDE")}
                title={`Đã quá ${exchangeDays} ngày kể từ khi nhận — thư ký không tự đổi được; P.HC đổi khi có lý do chính đáng`}
              >
                <Repeat size={14} className="inline mr-1" />
                Đổi size ngoài hạn ({overridable.length})
              </Button>
            )}

            {handbackable.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setHandbackOpen(true)}
                title="Nhân viên nghỉ việc / không nhận, đồ chưa dùng — chuyển cho nhân viên khác, trả về kho hoặc giữ lại"
              >
                <PackageOpen size={14} className="inline mr-1" />
                Chuyển giao / trả kho
              </Button>
            )}

            <CloseRequestButton request={request} onClosed={() => router.refresh()} />

            {canCancel && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setCancelTarget({ employeeKey: null, name: null })}
                title="Huỷ cả yêu cầu — mọi nhân viên trong yêu cầu"
              >
                <XCircle size={14} className="inline mr-1" />
                Huỷ tất cả
              </Button>
            )}
          </div>
        </div>

        <ShipmentHistory shipments={shipments} />

        {preparedByOther && (
          <div className="rounded-xl border border-sky-200 bg-sky-50 px-5 py-3 text-sm text-sky-900">
            {helper ? (
              <>
                Nháp này đã được báo cho thư ký <strong>{request.secretaryName ?? request.secretaryEmail}</strong>. Thư ký kiểm tra rồi tự gửi
                Hành chính — bạn chỉ xem; cần sửa thì huỷ nháp và soạn lại.
              </>
            ) : (
              <>
                Nháp do <strong>{request.createdByName ?? "người khác"}</strong> soạn giùm bạn. Kiểm tra người, loại áo, size, số lượng rồi bấm{" "}
                <strong>Gửi cho P.HC</strong>. Sai thì huỷ nháp và tạo lại.
              </>
            )}
          </div>
        )}

        <CancelRequestsPanel
          pending={pendingCancels}
          rejected={recentRejected}
          canResolve={isHc && !me?.isHcHead}
          canWithdraw={ownRequest || isOwningSecretary}
          busy={busy}
          issuedOf={(c) => cancelPlanOf(request.lines, c.employeeKey).issued}
          onApprove={(c) => {
            const plan = cancelPlanOf(request.lines, c.employeeKey);
            void run(
              (ok) => uniformMutate(`/api/uniform/requests/cancel-requests/${c.id}/resolve`, { action: "APPROVE" }, "POST", ok),
              plan.issued > 0 ? `Đã duyệt huỷ — nhập lại kho ${plan.issued} món` : "Đã duyệt huỷ",
              {
                title: `Duyệt huỷ ${c.employeeName ?? `cả yêu cầu ${request.code}`}?`,
                tone: "danger",
                confirmLabel: "Duyệt huỷ",
                cancelLabel: "Quay lại",
                wide: true,
                body: (
                  <div className="space-y-3">
                    <p><span className="text-muted">Thư ký đề nghị: </span>{c.reason}</p>
                    <CancelLinesTable lines={plan.open} />
                    <p className="border-t border-border pt-2 text-muted">
                      Chỉ duyệt khi <strong className="text-main">hàng chưa đi hoặc đã thu về kho</strong>. Món đã cấp ({plan.issued}) tự <strong className="text-main">nhập lại kho</strong> kèm phiếu nhận lại;
                      món chưa cấp huỷ luôn. Thư ký nhận mail báo đã duyệt.
                    </p>
                  </div>
                ),
              },
            );
          }}
          onReject={(c) => setRejectCancel(c)}
          onWithdraw={(c) =>
            void run(
              (ok) => uniformMutate(`/api/uniform/requests/cancel-requests/${c.id}/withdraw`, {}, "POST", ok),
              "Đã rút đề nghị huỷ",
              {
                title: "Rút đề nghị huỷ?",
                body: `Yêu cầu chạy tiếp như bình thường${c.employeeName ? ` cho ${c.employeeName}` : ""}; P.HC cấp tiếp được.`,
                confirmLabel: "Rút đề nghị",
                cancelLabel: "Quay lại",
              },
            )
          }
        />

        <RequestShortageNotice request={request} />

        {/* Cấp phát sinh — HC cần thấy bằng chứng trước khi chốt */}
        {request.lines.some((l) => l.isExtraRequest) && (
          <div className="bg-surface border border-amber-300 rounded-xl overflow-hidden">
            <div className="px-5 py-3 bg-amber-50 border-b border-amber-200 flex items-start gap-2.5">
              <TriangleAlert size={16} className="text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-amber-900">Yêu cầu có dòng cấp phát sinh</p>
                <p className="text-xs text-amber-800 mt-0.5">
                  Các dòng này xin VƯỢT định mức. Khi bạn chốt số lượng lớn hơn 0, hệ thống tự ghi
                  một bản ghi điều chỉnh định mức đứng tên bạn — nhờ vậy nhân viên không bị gắn cờ
                  &ldquo;cấp dư&rdquo; và vẫn truy ngược được căn cứ.
                </p>
              </div>
            </div>

            {attachments.length > 0 && (
              <div className="px-5 py-4">
                <p className="text-xs font-medium text-main mb-2">Ảnh bằng chứng do thư ký đính kèm</p>
                <div className="flex flex-wrap gap-2">
                  {attachments.map((file) => (
                    <a
                      key={file.url}
                      href={file.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-24 h-24 rounded-lg overflow-hidden border border-border bg-app block hover:ring-2 hover:ring-turquoise/40 transition"
                      title={file.filename}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={file.url} alt={file.filename} className="w-full h-full object-cover" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/*
          Mỗi nhân viên một khối: thẻ hồ sơ + bảng món theo ĐÚNG cột HC yêu cầu (25/09/2026).
          Cột khác nhau theo giai đoạn của người nhận lúc tạo yêu cầu (thử việc / chính thức).
        */}
        <ExchangePanel
          lines={request.lines.filter((l) => l.status === "EXCHANGE_PENDING")}
          isHc={isHc}
          busy={busy}
          sizeCode={(itemId, sizeId) => items.find((i) => i.id === itemId)?.sizes.find((z) => z.id === sizeId)?.code ?? "—"}
          onHandOf={(itemId, sizeId) => stockOf.get(`${itemId}::${sizeId}`) ?? 0}
          floorOf={(exchangeId) => request.deliveryFloors?.exchange[exchangeId] ?? null}
          onResolve={(exchangeId, body) =>
            run(
              (ok) => uniformMutate(`/api/uniform/requests/exchanges/${exchangeId}/resolve`, body, "POST", ok),
              body.action === "DONE" ? "Đã nhận lại áo cũ và gửi size mới" : "Đã ghi không đổi được size",
              exchangeConfirm(exchangeId, body),
            )
          }
        />

        {rescindedGroups.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-100">
            <UserX size={18} className="mt-0.5 shrink-0" />
            <p>
              <b>{rescindedGroups.map((g) => g.lines[0]?.employeeName).join(", ")}</b> — hồ sơ tuyển đã bị huỷ trên Workday (không nhận việc).{" "}
              {isHc && !me?.isHcHead ? "Không gửi hàng cho người này; bấm “Xoá khỏi yêu cầu” ở phần của người đó." : "Hành chính sẽ không gửi hàng và xoá người này khỏi yêu cầu."}
            </p>
          </div>
        )}

        {heldLines.length > 0 && (
          <section id="dang-giu" className="scroll-mt-20 rounded-xl border border-amber-300 bg-amber-50/50 px-4 py-3 text-sm dark:border-amber-900/60 dark:bg-amber-950/20">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <PackageOpen size={16} className="shrink-0 text-amber-700" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-amber-900 dark:text-amber-100">Đồ đang giữ — chưa có người nhận</p>
                <p className="text-xs text-amber-900/90 dark:text-amber-100/90">
                  {heldLines.map((l) => {
                    const q = (l.handbacks ?? []).filter((h) => h.status === "HELD").reduce((n, h) => n + h.quantity, 0);
                    return `${l.employeeName}: ${q} ${l.actualSize?.item && l.actualSize.itemId !== l.itemId ? l.actualSize.item.name : l.item.name}${l.actualSize?.code ?? l.size?.code ? ` ${l.actualSize?.code ?? l.size?.code}` : ""}`;
                  }).join(" · ")}
                </p>
              </div>
              {handbackable.length > 0 && (
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => setHandbackOpen(heldLines.map((l) => l.id))}>
                  Chuyển giao / trả kho
                </Button>
              )}
            </div>
          </section>
        )}

        <HandbackPanel
          lines={request.lines}
          isHc={isHc && !me?.isHcHead}
          onHandOf={(itemId, sizeId) => stockOf.get(`${itemId}::${sizeId ?? "_"}`) ?? 0}
          onChanged={() => { void mutate(); void mutateBalance(); }}
        />

        {activeGroups.map((g) => (
          <EmployeeLinesSection
            key={g.employeeKey}
            employeeKey={g.employeeKey}
            lines={g.lines}
            isHc={isHc}
            approvals={approvals}
            setApprovals={setApprovals}
            actualSizes={actualSizes}
            setActualSizes={setActualSizes}
            actualNotes={actualNotes}
            setActualNotes={setActualNotes}
            sizesOf={(itemId) => sizeGroupsOf(items, itemId)}
            exchangeWindow={exchangeWindowOf}
            issueQty={issueQty}
            setIssueQty={setIssueQty}
            defaultIssue={(lineId) => defaultIssue.get(lineId) ?? 0}
            onHand={onHand}
            oldCodes={request.oldCodes?.[g.employeeKey] ?? []}
            jobTitle={request.jobTitles?.[g.employeeKey] ?? null}
            rescindedAt={request.rescinded?.[g.employeeKey] ?? null}
            onRemove={canRemoveRescinded ? () => removeRescinded(g.employeeKey, g.lines) : undefined}
            cancelPending={cancelPendingFor(g.employeeKey)}
            onCancel={
              // Huỷ riêng một người khi yêu cầu có từ 2 người (1 người = huỷ cả yêu cầu).
              mayCancel && activeGroups.length > 1 && !cancelPendingFor(g.employeeKey) && cancelPlanOf(g.lines, null).mode !== "NONE"
                && !cancelModeOf(g.employeeKey).tooLate
                ? () => setCancelTarget({ employeeKey: g.employeeKey, name: g.lines[0]?.employeeName ?? null })
                : undefined
            }
            cancelLabel={cancelModeOf(g.employeeKey).needApproval ? "Đề nghị huỷ người này" : "Huỷ người này"}
            historyOpen={activeGroups.length <= 3}
            fiscalYear={request.fiscalYear}
            createdAt={request.createdAt}
            requestId={request.id}
          />
        ))}

        {cancelledGroups.length > 0 && (
          <p className="rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-muted">
            <XCircle size={14} className="mr-1.5 inline align-[-2px]" />
            Đã huỷ khỏi yêu cầu:{" "}
            <span className="text-main">
              {cancelledGroups.map((g) => `${g.lines[0]?.employeeName} (${g.lines.reduce((n, l) => n + (l.qtyApproved || l.qtyRequested), 0)} món)`).join(", ")}
            </span>{" "}
            — lý do xem ở nhật ký yêu cầu.
          </p>
        )}

        {issuableLines.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-5 py-2.5 text-xs text-amber-800">
            {issuableLines.some((l) => l.qtyIssued > 0)
              ? `Còn ${issuableLines.length} món chưa cấp đủ số đã chốt. `
              : `Đã chốt ${issuableLines.length} món, chưa cấp món nào. `}
            Nhập số lượng ở ô “Cấp đợt này” rồi bấm “Cấp phát”. Kho chưa đủ thì cấp trước phần đang có —
            phần còn lại vẫn nằm trên yêu cầu này để lần sau vào cấp tiếp, không cần tạo yêu cầu mới.
          </div>
        )}

        <RequestProgress request={request} />

        {/* Thư ký: có dòng đã quá hạn đổi size ⇒ nói rõ vì sao không đổi được và phải làm gì (07/10/2026). */}
        {isOwningSecretary && expired.length > 0 && (
          <div className="rounded-xl border border-border bg-surface px-5 py-3 text-sm">
            <p className="font-medium text-main">
              {expired.length} món đã quá {exchangeDays} ngày kể từ khi nhận — không tự yêu cầu đổi size được nữa
            </p>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-muted">
              <li>
                Áo <strong className="text-main">hỏng, rách, mất hoặc cần thêm</strong>: gửi Hành chính lý do kèm ảnh — P.HC
                nhập Cấp phát sinh.
              </li>
              <li>
                Áo <strong className="text-main">còn mới nhưng sai size</strong> (nhân viên đi phép, chưa mặc…): liên hệ Hành chính — HC đổi
                ngoài hạn được.
              </li>
            </ul>
          </div>
        )}

        {receiveOpen && (
          <ReceiptModal
            open
            lines={receivableLines}
            busy={busy}
            exchangeDays={exchangeDays}
            leaving={Object.fromEntries([
              ...Object.entries(request.quit ?? {}).map(([k, d]) => [k, `nghỉ ${new Date(d).toLocaleDateString("vi-VN")}`]),
              ...Object.keys(request.rescinded ?? {}).map((k) => [k, "hồ sơ tuyển huỷ"]),
            ])}
            onClose={() => setReceiveOpen(false)}
            onConfirm={async () => {
              await run(
                (ok) => uniformMutate(`/api/uniform/requests/${request.id}/receive`, {}, "POST", ok),
                `Đã xác nhận nhận ${receivableCount} dòng`,
                "dialog", // ReceiptModal là hộp xác nhận (có cảnh báo chốt size)
              );
              setReceiveOpen(false);
            }}
          />
        )}

        {handbackOpen && (
          <HandbackModal
            open
            lines={handbackable}
            initialLineIds={Array.isArray(handbackOpen) ? handbackOpen : undefined}
            busy={busy}
            onClose={() => setHandbackOpen(false)}
            onSubmit={async (draft, summary) => {
              const t = draft.items.filter((i) => i.action === "TRANSFER").reduce((n, i) => n + i.quantity, 0);
              const r = draft.items.filter((i) => i.action === "RETURN").reduce((n, i) => n + i.quantity, 0);
              const h = draft.items.filter((i) => i.action === "HOLD").reduce((n, i) => n + i.quantity, 0);
              const done = await run(
                (ok) => uniformMutate(`/api/uniform/requests/${request.id}/handback`, draft, "POST", ok),
                [t && `Đã chuyển giao ${t} món`, r && `báo trả kho ${r} món (chờ P.HC nhận hàng)`, h && `giữ lại ${h} món`].filter(Boolean).join(" · "),
                summary,
              );
              if (done) setHandbackOpen(false);
            }}
          />
        )}

        {exchangeOpen && (
          <SizeExchangeModal
            open
            lines={exchangeOpen === "HC_OVERRIDE" ? overridable : exchangeable}
            override={exchangeOpen === "HC_OVERRIDE"}
            receivedNote={exchangeOpen === "HC_OVERRIDE" ? expiredNote : undefined}
            sizesOf={(itemId) => sizeGroupsOf(items, itemId)}
            busy={busy}
            onClose={() => setExchangeOpen(false)}
            onSubmit={async (exchanges, overrideReason, ret) => {
              const done = await run(
                (ok) => uniformMutate(`/api/uniform/requests/${request.id}/exchange`, { exchanges, overrideReason, ...(ret ?? {}) }, "POST", ok),
                overrideReason
                  ? `Đã mở đổi size ngoài hạn cho ${exchanges.length} dòng — nhận lại áo cũ rồi gửi size mới ở khung "Chờ đổi size"`
                  : `Đã gửi ${exchanges.length} dòng đổi size về Hành chính`,
                overrideReason
                  ? {
                      title: `Đổi size ngoài hạn cho ${exchanges.length} dòng?`,
                      body: `Lý do: ${overrideReason}. Dòng chuyển sang "Chờ đổi size" — sau đó nhận lại áo cũ và gửi size mới như đổi size thường. Lý do được ghi vào nhật ký và mail báo thư ký.`,
                      confirmLabel: "Cho đổi ngoài hạn",
                    }
                  : {
                      title: `Gửi ${exchanges.length} dòng đổi size về Hành chính?`,
                      body: `Gửi áo cũ về P.HC ngày ${ret?.returnShipDate.split("-").reverse().join("/") ?? "—"}, mã OM ${ret?.returnOmCode ?? "—"}. Yêu cầu mở lại để Hành chính xử lý đổi size.`,
                      confirmLabel: "Gửi đổi size",
                    },
              );
              if (done) setExchangeOpen(false);
            }}
          />
        )}

        <ConfirmDialog
          open={!!pendingIssues}
          title={`Xác nhận cấp phát ${request.code}`}
          confirmLabel="Cấp phát"
          cancelLabel="Quay lại"
          wide
          busy={busy}
          onConfirm={() =>
            pendingIssues &&
            run(
              (ok) =>
                uniformMutate(`/api/uniform/requests/${request.id}/issue`, {
                  issues: pendingIssues,
                  deliveryDate,
                  omCode: omCode.trim(),
                }, "POST", ok),
              `Đã cấp ${pendingIssues.length} dòng và trừ kho`,
              "dialog",
            ).then(() => setPendingIssues(null))
          }
          onClose={() => setPendingIssues(null)}
        >
          {pendingIssues && (
            <IssueConfirmBody
              issues={pendingIssues}
              lines={request.lines}
              omCode={omCode.trim()}
              deliveryDate={deliveryDate}
              secretary={{ name: request.secretaryName, email: request.secretaryEmail }}
              commanders={request.commanders ?? []}
            />
          )}
        </ConfirmDialog>

        {cancelTarget && (() => {
          const { plan, needApproval, draftPerson } = cancelModeOf(cancelTarget.employeeKey);
          const scope = cancelTarget.employeeKey ? cancelTarget.name ?? "nhân viên" : `yêu cầu ${request.code}`;
          const shipped = [request.omCode ? `mã OM ${request.omCode}` : null, request.deliveryDate ? `ngày gửi ${viDate(request.deliveryDate.slice(0, 10))}` : null]
            .filter(Boolean).join(", ");
          const lastPerson = !!cancelTarget.employeeKey && employeeGroups.filter((g) => cancelPlanOf(g.lines, null).mode !== "NONE").length === 1;
          return (
            <ConfirmDialog
              open
              wide
              title={needApproval ? `Đề nghị huỷ ${scope}` : draftPerson ? `Bỏ ${scope} khỏi nháp` : `Huỷ ${scope}`}
              confirmLabel={needApproval ? "Gửi đề nghị huỷ" : draftPerson ? "Bỏ khỏi nháp" : "Huỷ"}
              cancelLabel="Quay lại"
              tone="danger"
              busy={busy}
              reason={{ label: "Lý do huỷ", placeholder: "VD: nhân viên không nhận việc, tạo trùng…" }}
              onConfirm={(reason) =>
                run(
                  (ok) => uniformMutate(`/api/uniform/requests/${request.id}/cancel`, { reason, employeeKey: cancelTarget.employeeKey }, "POST", ok),
                  needApproval
                    ? "Đã gửi đề nghị huỷ — chờ P.HC duyệt"
                    : cancelTarget.employeeKey ? `Đã huỷ phần của ${cancelTarget.name ?? "nhân viên"}` : "Đã huỷ yêu cầu",
                  "dialog",
                ).then(() => setCancelTarget(null))
              }
              onClose={() => setCancelTarget(null)}
            >
              <div className="space-y-3">
                {plan.exchangePending && (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">Còn món đang chờ đổi size — xử lý đổi size trước rồi mới huỷ được.</p>
                )}
                <CancelLinesTable lines={plan.open} />
                {needApproval ? (
                  <ul className="list-disc space-y-1 pl-5 text-muted">
                    <li>P.HC <strong className="text-main">đã cấp {plan.issued} món</strong>{shipped ? ` (${shipped})` : ""} nên cần P.HC duyệt huỷ. Kết quả gửi về mail của bạn.</li>
                    <li>Trong lúc chờ, bạn <strong className="text-main">rút đề nghị</strong> được nếu đổi ý.</li>
                  </ul>
                ) : isHc && plan.issued > 0 ? (
                  <p className="text-muted">
                    <strong className="text-main">{plan.issued} món đã cấp sẽ nhập lại kho</strong> (tự lập phiếu nhận lại). Chỉ huỷ khi hàng chưa đi hoặc đã thu về —
                    hàng đã giao thì dùng <strong className="text-main">Đóng yêu cầu</strong>.
                  </p>
                ) : draftPerson ? (
                  <p className="text-muted">Nháp chưa gửi P.HC — các món của người này bị xoá khỏi nháp.{lastPerson ? " Nháp không còn ai nên sẽ huỷ luôn." : ""}</p>
                ) : (
                  <p className="text-muted">
                    {cancelTarget.employeeKey ? "Các món của người này" : "Yêu cầu"} chuyển sang <strong className="text-main">Đã huỷ</strong> ngay, không cấp tiếp được.
                    {!isHc && request.status !== "DRAFT" ? " P.HC chưa cấp hàng nên không cần duyệt — P.HC nhận mail báo để khỏi chuẩn bị hàng." : ""}
                    {lastPerson ? " Đây là người cuối cùng còn trên yêu cầu — huỷ xong yêu cầu thành Đã huỷ." : ""}
                  </p>
                )}
              </div>
            </ConfirmDialog>
          );
        })()}

        <ConfirmDialog
          open={!!rejectCancel}
          title={`Từ chối huỷ ${rejectCancel?.employeeName ?? `yêu cầu ${request.code}`}`}
          confirmLabel="Từ chối"
          cancelLabel="Quay lại"
          tone="danger"
          busy={busy}
          reason={{ label: "Lý do từ chối", placeholder: "VD: hàng đã gửi xe ngày 15/11 — nhận hàng rồi dùng Trả kho" }}
          onConfirm={(reason) => {
            if (!rejectCancel) return;
            void run(
              (ok) => uniformMutate(`/api/uniform/requests/cancel-requests/${rejectCancel.id}/resolve`, { action: "REJECT", reason }, "POST", ok),
              "Đã từ chối đề nghị huỷ",
              "dialog",
            ).then(() => setRejectCancel(null));
          }}
          onClose={() => setRejectCancel(null)}
        >
          Yêu cầu chạy tiếp như bình thường. Thư ký nhận mail kèm lý do: hàng tới thì xác nhận đã nhận, món không dùng thì Trả kho.
        </ConfirmDialog>
      </div>
    </>
  );
}

// ─── Khối một nhân viên: thẻ hồ sơ + bảng món ────────────────────────────────

function EmployeeLinesSection({
  employeeKey,
  lines,
  isHc,
  approvals,
  setApprovals,
  actualSizes,
  setActualSizes,
  actualNotes,
  setActualNotes,
  sizesOf,
  exchangeWindow,
  issueQty,
  setIssueQty,
  defaultIssue,
  onHand,
  oldCodes,
  jobTitle,
  rescindedAt,
  onRemove,
  onCancel,
  cancelLabel,
  cancelPending,
  historyOpen,
  fiscalYear,
  createdAt,
  requestId,
}: {
  employeeKey: string;
  lines: UniformRequestLine[];
  isHc: boolean;
  approvals: Record<string, number>;
  setApprovals: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  actualSizes: Record<string, string>;
  setActualSizes: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  actualNotes: Record<string, string>;
  setActualNotes: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  /** Size chọn được: món đăng ký + món cùng loại khác giới (cấp thay). */
  sizesOf: (itemId: string) => SizeGroup[];
  issueQty: Record<string, number>;
  setIssueQty: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  /** Số mặc định "Cấp đợt này" — tồn đã chia cho các dòng cùng món × size. */
  defaultIssue: (lineId: string) => number;
  onHand: (line: UniformRequestLine) => number;
  /** MSNV cũ (file Excel HC) — hiện khi chưa tải được hồ sơ đầy đủ. */
  oldCodes: string[];
  /** Chức danh Workday — như MSNV cũ, chỉ hiện khi chưa tải được hồ sơ đầy đủ. */
  jobTitle: string | null;
  /** Hồ sơ tuyển bị huỷ trên Workday — lúc app ghi nhận (16/11/2026). */
  rescindedAt: string | null;
  /** HC xoá người này khỏi yêu cầu (chỉ khi hồ sơ bị huỷ). */
  onRemove?: () => void;
  /** Huỷ / đề nghị huỷ riêng người này (17/11/2026). */
  onCancel?: () => void;
  cancelLabel?: string;
  /** Đề nghị huỷ đang chờ P.HC phủ người này (cả yêu cầu hoặc riêng người này). */
  cancelPending?: UniformCancelRequest | null;
  /** Mở sẵn lịch sử cấp phát — yêu cầu nhiều người thì gập lại cho trang khỏi quá dài. */
  historyOpen: boolean;
  /** Năm tài chính của yêu cầu — lịch sử mở đúng năm này. */
  fiscalYear: number;
  /** Ngày tạo yêu cầu — hồ sơ mở đúng kỳ định mức chứa ngày này. */
  createdAt: string;
  /** Yêu cầu đang xem — lịch sử đánh dấu nó, tiêu đề chỉ nêu các đợt đã cấp TRƯỚC đó. */
  requestId: string;
  /** Hạn đổi size của dòng đã nhận (07/10/2026) — null nếu không áp dụng. */
  exchangeWindow: (line: UniformRequestLine) => { daysLeft: number; receivedAt: string | null } | null;
}) {
  // Định mức của NĂM TÀI CHÍNH CỦA YÊU CẦU, không phải năm hiện tại — yêu cầu FY2026 xem
  // ở FY2027 thì "đã cấp trước" = 0, "còn được cấp" sai (02/10/2026, Lâm Chí Khang).
  const { entitlement } = useEntitlement(employeeKey, fiscalYear);
  const perItem = new Map((entitlement?.perItem ?? []).map((r) => [r.itemId, r]));
  // Giai đoạn lúc thư ký tạo yêu cầu — quyết định bộ cột.
  const probation = lines.every((l) => l.employmentGroup === "THU_VIEC");

  const inputCls = "rounded-lg border border-border bg-app px-2 py-1 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40";
  const th = "px-3 py-2.5 font-medium";

  const rows = lines.map((line) => {
                const row = perItem.get(line.itemId);
                const quota = row ? row.entitled + row.adjustment : null;
                const editable = isHc && line.status === "PENDING";
                const stock = onHand(line);
                const outstanding = outstandingOf(line);
                const canIssue = isHc && outstanding > 0 && line.status !== "PENDING"
                  && line.status !== "REJECTED" && line.status !== "CANCELLED";
                const actual = line.status === "PENDING" ? approvals[line.id] ?? line.qtyRequested : line.qtyApproved;
                // Đã cấp TRƯỚC yêu cầu này (trong năm) = đã cấp cả năm − phần của chính dòng này.
                const issuedBefore = row ? Math.max(row.issued - line.qtyIssued, 0) : null;
                const totalAfter = issuedBefore !== null ? issuedBefore + actual : null;
                const leftAfter = quota !== null && totalAfter !== null ? Math.max(quota - totalAfter, 0) : null;

                const actualInner = (
                  <>
                    {editable ? (
                      <>
                        <input
                          type="number"
                          min={0}
                          max={line.qtyRequested}
                          value={actual}
                          aria-label={`SL thực cấp ${line.item.name}`}
                          title={`Tối đa ${line.qtyRequested} (số thư ký đề xuất)`}
                          onChange={(e) =>
                            setApprovals((p) => ({
                              ...p,
                              [line.id]: Math.min(Math.max(Number(e.target.value) || 0, 0), line.qtyRequested),
                            }))
                          }
                          className={cn(inputCls, "w-16 text-center font-medium tabular-nums")}
                        />
                        <span className={cn("mt-1 block text-[11px] max-md:ml-1.5 max-md:mt-0 max-md:inline", stock < actual ? "text-red-600" : "text-muted")}>
                          tồn {stock}
                        </span>
                      </>
                    ) : line.status === "PENDING" ? (
                      <span className="text-xs text-muted">chờ P.HC</span>
                    ) : (
                      <span className="font-medium tabular-nums text-main">{line.qtyApproved}</span>
                    )}
                  </>
                );
                const actualCell = <td className="px-3 py-3 text-center">{actualInner}</td>;
                // SIZE THỰC CẤP: mặc định = size đăng ký; HC đổi khi phát size khác (hết size…).
                const chosenSize = actualSizes[line.id] || line.actualSizeId || line.sizeId || "";
                const changed = !!line.sizeId && chosenSize !== line.sizeId;
                const groups = sizesOf(line.itemId);
                // Size đang chọn thuộc món khác giới ⇒ cấp thay (vd nữ nhận Thun nam).
                const substitute = groups.find((g) => g.substitute && g.sizes.some((z) => z.id === chosenSize)) ?? null;
                const sizeInner = (
                  <>
                    {!line.size ? (
                      <span className="text-xs text-muted">—</span>
                    ) : editable ? (
                      <>
                        <select
                          value={chosenSize}
                          onChange={(e) => setActualSizes((p) => ({ ...p, [line.id]: e.target.value === line.sizeId ? "" : e.target.value }))}
                          aria-label={`Size thực cấp ${line.item.name}`}
                          className={cn(inputCls, "min-w-[96px] max-md:w-full max-md:min-w-0", changed && "border-amber-400 bg-amber-50")}
                        >
                          <SizeOptions groups={groups} />
                        </select>
                        {changed && (
                          <span className="mt-1 block text-[11px] text-amber-700">
                            {substitute ? `cấp thay ${line.item.name} · ` : ""}đăng ký {line.size.code}
                          </span>
                        )}
                        {substitute && (
                          <input
                            value={actualNotes[line.id] ?? line.actualNote ?? ""}
                            onChange={(e) => setActualNotes((p) => ({ ...p, [line.id]: e.target.value }))}
                            maxLength={300}
                            placeholder="Ghi chú, vd. hết size nữ"
                            aria-label={`Ghi chú cấp thay ${line.employeeName}`}
                            className={cn(inputCls, "mt-1 w-full min-w-[140px] text-xs")}
                          />
                        )}
                      </>
                    ) : line.actualSize ? (
                      <span className="text-sm font-medium text-amber-700">
                        {sizeText(line.actualSize, line.itemId)}
                        <span className="block text-[11px] font-normal text-muted">
                          {line.actualSize.itemId && line.actualSize.itemId !== line.itemId ? `cấp thay ${line.item.name} · ` : ""}đăng ký {line.size.code}
                        </span>
                        {line.actualNote && <span className="block text-[11px] font-normal text-muted">{line.actualNote}</span>}
                      </span>
                    ) : (
                      <span className="text-sm text-muted">{line.status === "PENDING" ? "—" : `${line.size.code} (như đăng ký)`}</span>
                    )}
                  </>
                );
                const noteCell = <td className="px-3 py-3">{sizeInner}</td>;

                const nameInner = (
                  <>
                      {line.item.name}
                      {line.isExtraRequest && (
                        <span className="ml-1 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                          <TriangleAlert size={10} /> phát sinh
                        </span>
                      )}
                      {line.isExtraRequest && line.extraReason && (
                        <p className="mt-0.5 max-w-xs text-[11px] text-amber-800">{line.extraReason}</p>
                      )}
                  </>
                );
                const statusLabel = (
                      <span className="text-xs text-muted">
                        {/* Trả / chuyển hết (02/11/2026) ⇒ không còn gì "đã nhận" trên dòng này. */}
                        {(() => {
                          // Chuyển giao (18/11/2026): hết / một phần / đang giữ — thư ký thấy còn dư bao nhiêu.
                          const hbs = line.handbacks ?? [];
                          const moved = hbs.filter((h) => h.status === "DONE" && h.kind !== "HOLD").reduce((n, h) => n + h.quantity, 0);
                          const held = hbs.filter((h) => h.status === "HELD").reduce((n, h) => n + h.quantity, 0);
                          if (line.status === "RECEIVED" && line.qtyIssued <= 0 && moved > 0) {
                            return hbs.some((h) => h.status === "DONE" && h.kind === "TRANSFER") ? "Đã chuyển hết" : "Đã trả kho hết";
                          }
                          if (held > 0) return moved > 0 ? `Đã chuyển ${moved} · đang giữ ${held}` : `Đang giữ ${held}`;
                          if (moved > 0) return `Đã chuyển / trả ${moved} · còn ${line.qtyIssued}`;
                          return UNIFORM_LINE_STATUS_LABELS[line.status] ?? line.status;
                        })()}
                      </span>
                );
                const statusExtras = (
                  <>
                      {(() => {
                        const w = exchangeWindow(line);
                        if (!w) return null;
                        return w.daysLeft >= 0 ? (
                          <p className={cn("mt-0.5 text-[11px]", w.daysLeft <= 5 ? "font-medium text-amber-700" : "text-muted")}>
                            Còn {w.daysLeft} ngày để đổi size
                          </p>
                        ) : (
                          <p className="mt-0.5 text-[11px] text-red-600">
                            Hết hạn đổi size{w.receivedAt ? ` (nhận ${new Date(w.receivedAt).toLocaleDateString("vi-VN")})` : ""}
                          </p>
                        );
                      })()}
                      {line.rejectReason && <p className="mt-0.5 text-[11px] text-red-600">{line.rejectReason}</p>}
                      {line.issues.map((i) => i.quantity < 0 ? (
                        // Đợt số âm = trả kho / chuyển người khác đã được HC xác nhận (02/11/2026).
                        <p key={i.id} className="mt-0.5 text-[11px] font-medium text-cyan-700" title={i.note ?? undefined}>
                          {i.note?.startsWith("Trả kho") ? "Trả kho" : i.note?.startsWith("Chuyển cho ") ? i.note.split(":")[0] : "Chuyển đi"}: {-i.quantity} cái · {new Date(i.issuedAt).toLocaleDateString("vi-VN")}
                        </p>
                      ) : (
                        <p key={i.id} className="mt-0.5 text-[11px] text-muted">
                          Đợt {i.batchNo}: {i.quantity} cái · gửi {new Date(i.deliveryDate ?? i.issuedAt).toLocaleDateString("vi-VN")}
                          {i.omCode ? ` · ${i.omCode}` : ""}
                        </p>
                      ))}
                      {(line.handbacks ?? []).filter((h) => h.status === "REQUESTED" || h.status === "REJECTED").map((h) => (
                        <p key={h.id} className={cn("mt-0.5 text-[11px]", h.status === "REQUESTED" ? "font-medium text-amber-700" : "text-red-600")}>
                          {h.status === "REQUESTED" ? "Chờ P.HC: " : "P.HC không nhận: "}
                          {h.kind === "RETURN" ? "trả kho" : `chuyển cho ${h.toEmployeeName}`} {h.quantity} cái
                          {h.rejectReason ? ` — ${h.rejectReason}` : ""}
                        </p>
                      ))}
                      {/* Lịch sử đổi size của dòng (07/10/2026): đổi gì, gửi ngày nào, OM nào. */}
                      {(line.exchanges ?? [])
                        .filter((e) => e.status !== "REQUESTED")
                        .map((e) => {
                          const code = (id: string | null) => {
                            const g = sizesOf(line.itemId).find((x) => x.sizes.some((z) => z.id === id));
                            const z = g?.sizes.find((x) => x.id === id);
                            return z ? (g!.substitute ? `${g!.itemName} ${z.code}` : z.code) : "—";
                          };
                          return e.status === "DONE" ? (
                            <p key={e.id} className="mt-0.5 text-[11px] font-medium text-amber-700">
                              Đổi size {code(e.fromSizeId)} → {code(e.toSizeId)}: {e.quantity} cái · gửi{" "}
                              {new Date(e.deliveryDate ?? e.resolvedAt ?? e.requestedAt).toLocaleDateString("vi-VN")}
                              {e.omCode ? ` · ${e.omCode}` : ""}
                            </p>
                          ) : (
                            <p key={e.id} className="mt-0.5 text-[11px] text-red-600">
                              Không đổi được {code(e.fromSizeId)} → {code(e.toSizeId)}{e.rejectReason ? `: ${e.rejectReason}` : ""}
                            </p>
                          );
                        })}
                  </>
                );
                const issueInput = canIssue && (
                        <label className="mt-1 flex items-center gap-1.5 text-[11px] text-muted max-md:mt-0 max-md:text-xs">
                          Cấp đợt này
                          <input
                            type="number"
                            min={0}
                            max={Math.min(outstanding, Math.max(stock, 0))}
                            value={issueQty[line.id] ?? defaultIssue(line.id)}
                            onChange={(e) =>
                              setIssueQty((p) => ({ ...p, [line.id]: Math.max(Number(e.target.value) || 0, 0) }))
                            }
                            className={cn(inputCls, "w-14 py-0.5 text-center text-xs")}
                          />
                          <span className={stock <= 0 ? "text-red-600" : ""}>/ tồn {stock}</span>
                        </label>
                );
                const statusInner = <>{statusLabel}{statusExtras}{issueInput}</>;
                return {
                  id: line.id,
                  tr: (
                  <tr key={line.id} className="border-b border-border/60 last:border-0">
                    <td className="py-3 pl-5 pr-3 text-main">{nameInner}</td>
                    <td className="px-3 py-3 text-center tabular-nums text-muted">{quota ?? "—"}</td>
                    {!probation && <td className="px-3 py-3 text-center tabular-nums text-muted">{issuedBefore ?? "—"}</td>}
                    <td className="px-3 py-3 text-center tabular-nums text-main">{line.qtyRequested}</td>
                    <td className="px-3 py-3 text-center text-muted">{line.size?.code ?? "—"}</td>
                    {probation ? (
                      <>
                        {actualCell}
                        {noteCell}
                      </>
                    ) : (
                      <>
                        {noteCell}
                        {actualCell}
                        <td className="px-3 py-3 text-center tabular-nums text-main">{totalAfter ?? "—"}</td>
                        <td className="px-3 py-3 text-center tabular-nums">
                          <span className={leftAfter ? "font-semibold text-amber-700" : "text-muted"}>{leftAfter ?? "—"}</span>
                        </td>
                      </>
                    )}
                    <td className="py-3 pl-3 pr-5">{statusInner}</td>
                  </tr>
                  ),
                  card: (
                    // ĐIỆN THOẠI (Thy 05/11/2026, lần 2 — gọn): dòng 1 tên + size + trạng thái; dòng 2 thanh số định mức;
                    // dòng 3 yêu cầu · thực cấp (+ ô "Cấp đợt này" bên phải); HC đang chốt ⇒ hàng ô nhập; cuối là lịch sử đợt.
                    <div key={line.id} className="space-y-2 px-4 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 font-semibold leading-snug text-main">
                          {nameInner}
                          {line.size?.code && <span className="ml-1.5 rounded bg-app px-1.5 py-0.5 align-middle text-[11px] font-semibold text-muted">{line.size.code}</span>}
                        </div>
                        <span className="max-w-[45%] shrink-0 text-right leading-snug">{statusLabel}</span>
                      </div>
                      {!probation && (
                        <dl className="grid grid-cols-3 divide-x divide-border rounded-lg bg-app py-1 text-xs">
                          {([["Định mức", quota, "Định mức"], ["Cấp trước", issuedBefore, "Đã cấp trước yêu cầu này"], ["Còn lại", leftAfter, "Còn được cấp sau yêu cầu này"]] as [string, number | null, string][]).map(([k, v, hint], n) => (
                            <div key={k} title={hint} className="flex items-baseline justify-center gap-1 px-1">
                              <dt className="whitespace-nowrap text-muted">{k}</dt>
                              <dd className={cn("font-semibold tabular-nums", n === 2 && v ? "text-amber-700" : "text-main")}>{v ?? "—"}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-sm">
                        <span className="text-muted">
                          {probation && <>Định mức <b className="text-main tabular-nums">{quota ?? "—"}</b> · </>}
                          Yêu cầu <b className="text-main tabular-nums">{line.qtyRequested}</b>
                          {!editable && line.status !== "PENDING" && (
                            <> · Thực cấp <b className="text-main tabular-nums">{line.qtyApproved}</b>
                              {line.actualSize
                                ? <span className="font-medium text-amber-700"> · {sizeText(line.actualSize, line.itemId)}</span>
                                : line.size && <span> · {line.size.code} (như đăng ký)</span>}
                            </>
                          )}
                          {/* Cột "Tổng đã cấp phát" của bảng máy tính (= cấp trước + thực cấp) — đủ thông tin như desktop (Thy 05/11/2026). */}
                          {!probation && totalAfter !== null && <> · Tổng đã cấp <b className="text-main tabular-nums">{totalAfter}</b></>}
                        </span>
                        {issueInput}
                      </div>
                      {editable && (
                        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4 text-xs text-muted">
                          <div className="flex items-center gap-2 whitespace-nowrap"><span>Thực cấp</span><div>{actualInner}</div></div>
                          {line.size && <div className="flex min-w-0 items-start gap-2"><span className="pt-1.5">Size</span><div className="min-w-0 flex-1">{sizeInner}</div></div>}
                        </div>
                      )}
                      {/* Size thực cấp khác size đăng ký: ghi rõ "đăng ký X" + ghi chú như cột Size thực cấp ở máy tính. */}
                      {!editable && line.actualSize && (
                        <p className="text-[11px] text-muted">
                          {line.actualSize.itemId && line.actualSize.itemId !== line.itemId ? `cấp thay ${line.item.name} · ` : ""}đăng ký {line.size?.code ?? "—"}
                          {line.actualNote ? ` · ${line.actualNote}` : ""}
                        </p>
                      )}
                      <div className="text-xs empty:hidden">{statusExtras}</div>
                    </div>
                  ),
                };
              });

  return (
    <section className="space-y-3">
      {entitlement ? (
        <EmployeeProfileCard employee={entitlement.employee} />
      ) : (
        <div className="rounded-xl border border-border bg-surface px-5 py-4 text-sm text-main">
          {lines[0]?.employeeName} <span className="text-muted">· {lines[0]?.employeeCode ?? NO_CODE_LABEL}</span>
          {oldCodes.length > 0 && <span className="text-muted"> · MSNV cũ {oldCodes.join(", ")}</span>}
          {jobTitle && <span className="text-muted"> · {jobTitle}</span>}
        </div>
      )}

      {rescindedAt && (() => {
        const issued = lines.some((l) => l.qtyIssued > 0);
        return (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-100">
            <UserX size={18} className="shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Hồ sơ tuyển đã huỷ trên Workday</p>
              <p className="text-xs opacity-90">
                Ghi nhận {new Date(rescindedAt).toLocaleDateString("vi-VN")} · người này không nhận việc
                {issued ? " · đã cấp hàng — dùng Trả kho để thu lại" : ""}
              </p>
            </div>
            {onRemove && !issued && (
              <button
                type="button"
                onClick={onRemove}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-800 dark:bg-red-950 dark:text-red-200 dark:hover:bg-red-900/50"
              >
                <Trash2 size={14} /> Xoá khỏi yêu cầu
              </button>
            )}
          </div>
        );
      })()}

      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-b border-border px-4 py-2.5 md:px-5">
          {/* Cùng cách gọi với lịch sử cấp phát (HC 26/10/2026): lịch sử "Đợt thử việc" ⇒ yêu cầu này "Đợt chính thức". */}
          <h3 className="text-sm font-semibold text-main">{probation ? "Đợt thử việc" : "Đợt chính thức"}</h3>
          <span className="text-xs text-muted">
            {probation ? "Theo định mức thử việc" : "Bù cho đủ định mức cả năm — phần thử việc đã trừ vào"}
          </span>
          {cancelPending && (
            <span className="rounded-md bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-800 ring-1 ring-red-200 dark:bg-red-950/40 dark:text-red-200 dark:ring-red-900">
              Chờ P.HC duyệt huỷ
            </span>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40"
            >
              <XCircle size={13} /> {cancelLabel ?? "Huỷ người này"}
            </button>
          )}
        </div>
        <div className="divide-y divide-border md:hidden">{rows.map((r) => r.card)}</div>
        <div className="overflow-x-auto max-md:hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-app/50 text-xs leading-tight text-muted">
                <th className={cn(th, "text-left pl-5")}>Loại áo</th>
                <th className={cn(th, "text-center")}>Định mức</th>
                {!probation && <th className={cn(th, "text-center")}>SL đã cấp</th>}
                <th className={cn(th, "text-center")}>SL yêu cầu</th>
                <th className={cn(th, "text-center")}>Size</th>
                {probation ? (
                  <>
                    <th className={cn(th, "text-center")}>SL thực cấp</th>
                    <th className={cn(th, "text-left")} title="Chỉ đổi khi phát size khác size đăng ký — kho trừ theo size này">Size thực cấp</th>
                  </>
                ) : (
                  <>
                    <th className={cn(th, "text-left")} title="Chỉ đổi khi phát size khác size đăng ký — kho trừ theo size này">Size thực cấp</th>
                    <th className={cn(th, "text-center")}>SL thực cấp</th>
                    <th className={cn(th, "text-center")}>Tổng đã<br />cấp phát</th>
                    <th className={cn(th, "text-center")}>SL còn<br />được cấp</th>
                  </>
                )}
                <th className={cn(th, "text-left pr-5")}>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => r.tr)}
            </tbody>
          </table>
        </div>
      </div>

      {/* HC 02/10/2026: bấm vào mã yêu cầu ⇒ thấy luôn lịch sử cấp phát của từng CBNV. */}
      <EmployeeHistory employeeKey={employeeKey} name={lines[0]?.employeeName ?? ""} defaultOpen={historyOpen} createdAt={createdAt} requestId={requestId} />
    </section>
  );
}

/** Lịch sử cấp phát mọi năm của một CBNV (định mức · đã nhận · từng đợt) — dùng lại khối hồ sơ của khung xem nhanh. */
function EmployeeHistory({ employeeKey, name, defaultOpen, createdAt, requestId }: { employeeKey: string; name: string; defaultOpen: boolean; createdAt: string; requestId: string }) {
  const [open, setOpen] = useState(defaultOpen);
  const { dossier, isLoading } = useEmployeeDossier(open ? employeeKey : null);
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-5 py-2.5 text-left text-sm font-semibold text-main hover:bg-app/50"
        aria-expanded={open}
      >
        <History size={15} className="text-muted" />
        Lịch sử cấp phát — {name}
        <ChevronDown size={15} className={cn("ml-auto text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="border-t border-border p-4">
          {isLoading || !dossier ? (
            <div className="flex justify-center py-4"><Spinner /></div>
          ) : (
            <EmployeeDossierView dossier={dossier} hideProfile focusAt={createdAt} currentRequestId={requestId} />
          )}
        </div>
      )}
    </div>
  );
}

/** Bảng ngắn các món sẽ bị huỷ — dùng trong hộp huỷ / duyệt huỷ (17/11/2026). */
function CancelLinesTable({ lines }: { lines: UniformRequestLine[] }) {
  if (lines.length === 0) return null;
  const total = { asked: 0, issued: 0 };
  for (const l of lines) {
    total.asked += l.qtyApproved || l.qtyRequested;
    total.issued += Math.max(l.qtyIssued, 0);
  }
  return (
    <div className="max-h-64 overflow-auto rounded-lg border border-border">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-app text-xs text-muted">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Nhân viên</th>
            <th className="px-3 py-2 text-left font-medium">Loại áo</th>
            <th className="px-3 py-2 text-left font-medium">Size</th>
            <th className="px-3 py-2 text-right font-medium">SL</th>
            <th className="px-3 py-2 text-right font-medium">Đã cấp</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {lines.map((l) => (
            <tr key={l.id}>
              <td className="px-3 py-1.5 text-main">{l.employeeName}</td>
              <td className="px-3 py-1.5 text-main">{l.item?.name}</td>
              <td className="px-3 py-1.5">{sizeText(l.actualSize, l.itemId) ?? l.size?.code ?? "—"}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{l.qtyApproved || l.qtyRequested}</td>
              <td className={cn("px-3 py-1.5 text-right tabular-nums", l.qtyIssued > 0 ? "font-semibold text-red-700" : "text-muted")}>{Math.max(l.qtyIssued, 0)}</td>
            </tr>
          ))}
          <tr className="bg-app font-semibold">
            <td className="px-3 py-1.5" colSpan={3}>Tổng cộng</td>
            <td className="px-3 py-1.5 text-right tabular-nums">{total.asked}</td>
            <td className="px-3 py-1.5 text-right tabular-nums">{total.issued}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/**
 * Khung ĐỀ NGHỊ HUỶ (17/11/2026): đang chờ P.HC (P.HC duyệt / từ chối; thư ký rút) và các lần P.HC từ chối
 * gần đây (để thư ký biết vì sao yêu cầu vẫn chạy).
 */
function CancelRequestsPanel({
  pending,
  rejected,
  canResolve,
  canWithdraw,
  busy,
  issuedOf,
  onApprove,
  onReject,
  onWithdraw,
}: {
  pending: UniformCancelRequest[];
  rejected: UniformCancelRequest[];
  canResolve: boolean;
  canWithdraw: boolean;
  busy: boolean;
  issuedOf: (c: UniformCancelRequest) => number;
  onApprove: (c: UniformCancelRequest) => void;
  onReject: (c: UniformCancelRequest) => void;
  onWithdraw: (c: UniformCancelRequest) => void;
}) {
  if (pending.length === 0 && rejected.length === 0) return null;
  const when = (iso: string) => new Date(iso).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return (
    <div id="duyet-huy" className="scroll-mt-20 space-y-2">
      {pending.map((c) => (
        <div
          key={c.id}
          className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-100"
        >
          <XCircle size={18} className="shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">
              Chờ P.HC duyệt huỷ {c.employeeName ? <>phần của <b>{c.employeeName}</b></> : "cả yêu cầu"}
              <span className="font-normal"> · đã cấp {issuedOf(c)} món</span>
            </p>
            <p className="text-xs opacity-90 [overflow-wrap:anywhere]">Lý do: {c.reason} · gửi {when(c.requestedAt)}</p>
            {!canResolve && <p className="mt-0.5 text-xs opacity-90">Kết quả gửi về mail của bạn. Trong lúc chờ, phần này chưa xác nhận đã nhận được.</p>}
          </div>
          <div className="flex flex-wrap gap-2 max-md:w-full max-md:[&>*]:flex-1">
            {canResolve && (
              <>
                <Button size="sm" variant="danger" loading={busy} onClick={() => onApprove(c)}>Duyệt huỷ</Button>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => onReject(c)}>Từ chối</Button>
              </>
            )}
            {!canResolve && canWithdraw && (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => onWithdraw(c)}>Rút đề nghị</Button>
            )}
          </div>
        </div>
      ))}
      {rejected.map((c) => (
        <div key={c.id} className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
          <b>P.HC không duyệt huỷ</b> {c.employeeName ? <>phần của <b>{c.employeeName}</b></> : "yêu cầu"}
          {c.resolvedAt ? ` (${when(c.resolvedAt)})` : ""}: {c.rejectReason ?? "—"}.{" "}
          <span className="opacity-90">Hàng tới thì xác nhận đã nhận; món không dùng thì Trả kho.</span>
        </div>
      ))}
    </div>
  );
}

/**
 * Thân hộp XÁC NHẬN CẤP PHÁT (Thy 18/11/2026 — bản cũ dồn mọi thứ thành chữ, rối mắt): mã OM / ngày gửi / tổng ở
 * trên; bảng món theo từng người có Tổng cộng; khung email ghi rõ gửi ai, CC ai kèm địa chỉ mail.
 * CC khớp API (notifyRequestIssued): chỉ huy trưởng đơn vị của người nhận + người nhận áo.
 */
function IssueConfirmBody({
  issues,
  lines,
  omCode,
  deliveryDate,
  secretary,
  commanders,
}: {
  issues: { lineId: string; quantity: number }[];
  lines: UniformRequestLine[];
  omCode: string;
  deliveryDate: string;
  secretary: { name: string | null; email: string | null };
  commanders: { orgId: string; name: string | null; email: string | null; place: string }[];
}) {
  const rows = issues
    .map((i) => ({ i, line: lines.find((l) => l.id === i.lineId) }))
    .filter((r): r is { i: { lineId: string; quantity: number }; line: UniformRequestLine } => !!r.line);
  const people = [...new Map(rows.map((r) => [r.line.employeeKey, r.line])).values()];
  const total = rows.reduce((n, r) => n + r.i.quantity, 0);
  const fact = (label: string, value: string) => (
    <div className="min-w-0 rounded-lg bg-app px-3 py-2">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className="truncate font-semibold text-main">{value}</p>
    </div>
  );
  return (
    <div className="space-y-4 text-sm">
      <div className="grid grid-cols-3 gap-2 max-sm:grid-cols-2">
        {fact("Mã OM", omCode || "—")}
        {fact("Ngày gửi hàng", deliveryDate ? viDate(deliveryDate) : "—")}
        <div className="max-sm:col-span-2">{fact("Cấp đợt này", `${total} món · ${people.length} người`)}</div>
      </div>

      <div className="max-h-64 overflow-auto rounded-lg border border-border">
        <table className="w-full">
          <thead className="sticky top-0 bg-app text-xs text-muted">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Nhân viên</th>
              <th className="px-3 py-2 text-left font-medium">Loại áo</th>
              <th className="px-3 py-2 text-left font-medium">Size</th>
              <th className="px-3 py-2 text-right font-medium">SL</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => {
              const mine = rows.filter((r) => r.line.employeeKey === p.employeeKey);
              return mine.map(({ i, line }, idx) => (
                <tr key={i.lineId} className={idx === 0 ? "border-t border-border" : ""}>
                  {idx === 0 && (
                    <td rowSpan={mine.length} className="px-3 py-1.5 align-top font-medium text-main">{line.employeeName}</td>
                  )}
                  <td className="px-3 py-1.5 text-main">{line.item?.name}</td>
                  <td className="px-3 py-1.5">{sizeText(line.actualSize, line.itemId) ?? line.size?.code ?? "—"}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{i.quantity}</td>
                </tr>
              ));
            })}
            <tr className="border-t border-border bg-app/60 font-semibold">
              <td className="px-3 py-1.5" colSpan={3}>Tổng cộng</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{total}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="rounded-lg border border-border px-3 py-2.5">
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Email báo cấp phát</p>
        <dl className="grid grid-cols-[4.5rem_1fr] gap-x-3 gap-y-1.5">
          <dt className="text-muted">Gửi tới</dt>
          <dd className="min-w-0 [overflow-wrap:anywhere]">
            <span className="font-medium text-main">{secretary.name ?? "Thư ký"}</span>
            {secretary.email && <span className="text-muted"> · {secretary.email}</span>}
            <span className="ml-1.5 rounded bg-app px-1.5 py-0.5 text-[11px] text-muted">thư ký</span>
          </dd>
          <dt className="text-muted">CC</dt>
          <dd className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
            {commanders.map((c) => (
              <p key={c.orgId}>
                {c.email ? (
                  <>
                    <span className="font-medium text-main">{c.name ?? c.email}</span>
                    {c.name && <span className="text-muted"> · {c.email}</span>}
                    <span className="ml-1.5 rounded bg-app px-1.5 py-0.5 text-[11px] text-muted">CHT {c.place}</span>
                  </>
                ) : (
                  <span className="text-amber-700">Chưa có chỉ huy trưởng {c.place} — khai ở thanh “Cấp theo đợt”</span>
                )}
              </p>
            ))}
            {people.map((p) => (
              <p key={p.employeeKey}>
                <span className="font-medium text-main">{p.employeeName}</span>
                <span className="text-muted"> · {p.employeeEmail ?? "lấy email theo MSNV khi gửi"}</span>
                <span className="ml-1.5 rounded bg-app px-1.5 py-0.5 text-[11px] text-muted">người nhận</span>
              </p>
            ))}
          </dd>
        </dl>
      </div>

      <p className="text-xs text-muted">Bấm Cấp phát: kho trừ ngay theo size thực cấp, mail gửi đi ngay.</p>
    </div>
  );
}
