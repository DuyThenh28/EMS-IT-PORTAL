"use client";
/**
 * U-02 (Yêu cầu của tôi) + U-04 (Hộp yêu cầu đến của Hành chính).
 *
 * Một màn hình dùng chung: API tự lọc theo quyền — thư ký chỉ thấy yêu cầu mình
 * tạo, HC thấy tất cả.
 *
 * Tab = các bước của vòng đời, theo đúng thứ tự xảy ra (Thy 19/10/2026 — nhãn theo người xem):
 *   HC:     Kiểm tra số lượng → Cập nhật cấp phát → Cấp bổ sung → Chờ thư ký nhận hàng → Đã đóng
 *   Thư ký: Nháp → Chờ xử lý → Đang vận chuyển → Đã đóng
 * cộng "Đã huỷ"; HC có thêm "Quá hạn" (thư ký không thấy báo quá hạn trên màn hình).
 * Mỗi tab có số đếm (tính trên cùng phạm vi + ô tìm).
 *
 * "Quá hạn" là một tab riêng, không phải công tắc chồng lên tab khác. Nó dùng
 * CÙNG hàm với email nhắc (overdueOf) và chia hai loại:
 *   - chờ thư ký xác nhận: hàng đã gửi + 3 ngày vận chuyển + 3 ngày ⇒ CÓ email nhắc
 *   - chờ HC: HC chưa chốt / chưa cấp đủ quá 3 ngày ⇒ chỉ hiện ở đây cho HC rà
 */
import { useUniformCompany } from "@/hooks/useUniformCompany";
import { CompanyBadge, CompanySwitcher, FiscalYearNote } from "@/components/uniform/CompanySwitcher";
import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { ChevronLeft, ChevronRight, Clock, Info, Plus, Repeat, Search } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { GuideButton } from "@/components/uniform/guide/GuideDock";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { uniformMutate, useIssueQueue, usePendingFollowUps, useTopupCandidates, useUniformMe, useUniformRequests, usePendingExchanges, usePendingHandbacks, usePendingCancels, useHeldItems } from "@/hooks/useUniform";
import { confirmTicket } from "@/components/ui/confirm";
import { OVERDUE_DOT, UniformStatusBadge, UniformStatusLegend } from "@/components/uniform/UniformStatusBadge";
import { TopupPanel } from "@/components/uniform/TopupPanel";
import { WorkdayPullButton } from "@/components/uniform/WorkdayPullButton";
import { awaitingIssue, EmptyLine, ExchangeTab, FollowUpTab, HcWorkPanel, IssueQueueTab } from "@/components/uniform/HcWorkPanel";
import { HandbackTab } from "@/components/uniform/HandbackTab";
import { CancelTab } from "@/components/uniform/CancelTab";
import { HeldBySecretary, HeldItemsPanel } from "@/components/uniform/HeldItemsList";
import { RequestDetailDrawer } from "@/components/uniform/RequestDetailDrawer";
import { EmployeeLookup } from "@/components/uniform/EmployeeLookup";
import { BatchIssueBar } from "@/components/uniform/BatchIssueBar";
import { ShipmentCell } from "@/components/uniform/ShipmentHistory";
import { STATUS_TONE } from "@/components/uniform/uniform-tones";
import { cancelledPeopleOf, displayRequestStatus, KHOI_LABELS, itemQty, UNIFORM_REQUEST_STATUS_HINTS, UNIFORM_REQUEST_STATUS_LABELS, UNIFORM_SECRETARY_STATUS_HINTS, type UniformRequestSummary } from "@/types/uniform";
import { cn } from "@/lib/utils";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { MultiSelectFilter } from "@/components/ui/MultiSelectFilter";
import { fiscalYearOptions as fyOptionsOf } from "@/components/uniform/FiscalYearPicker";

const STATUS_FLOW = ["SUBMITTED", "IN_PROGRESS", "PARTIALLY_ISSUED", "COMPLETED", "CLOSED", "CANCELLED"];
/** Tab của HC — mỗi trạng thái một tab (HC không thấy nháp). */
const HC_STATUS_FILTERS = [
  { value: "", countKeys: ["ALL"], label: "Tất cả" },
  ...STATUS_FLOW.map((s) => ({ value: s, countKeys: [s], label: UNIFORM_REQUEST_STATUS_LABELS[s] })),
];
/**
 * Tab của thư ký (Thy 19/10/2026): gộp các trạng thái HC đang làm thành "Chờ xử lý", hàng đã
 * rời kho thành "Đang vận chuyển". value nhiều trạng thái cách bằng dấu phẩy — API lọc "in".
 */
const SECRETARY_STATUS_FILTERS = [
  { value: "", countKeys: ["ALL"], label: "Tất cả" },
  { value: "DRAFT", countKeys: ["DRAFT"], label: "Nháp" },
  { value: "SUBMITTED,IN_PROGRESS", countKeys: ["SUBMITTED", "IN_PROGRESS"], label: "Chờ xử lý" },
  { value: "PARTIALLY_ISSUED,COMPLETED", countKeys: ["PARTIALLY_ISSUED", "COMPLETED"], label: "Đang vận chuyển" },
  { value: "CLOSED", countKeys: ["CLOSED"], label: "Đã đóng" },
  { value: "CANCELLED", countKeys: ["CANCELLED"], label: "Đã huỷ" },
];
const OVERDUE = "OVERDUE";
/** Số tên người nhận hiện đủ trên một dòng danh sách; còn lại gộp "+N người". */
const RECIPIENTS_SHOWN = 4;
const PAGE_SIZE = 20;

export default function UniformRequestsPage() {
  const [status, setStatus] = useState("");
  const [place, setPlace] = useState("");
  const [khoi, setKhoi] = useState("");
  /** Năm tài chính đang lọc — chọn NHIỀU năm (03/10/2026). Rỗng = mọi năm. */
  const [fiscalYears, setFiscalYears] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  // Gõ xong ~0,3 giây mới tìm — không bắn một lệnh mỗi phím (Thy 06/10/2026: ô tìm chậm).
  const [searchQuery, setSearchQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  const [page, setPage] = useState(1);
  /** HC tick chọn yêu cầu để cấp chung một đợt (một mã OM, một ngày gửi). */
  const [picked, setPicked] = useState<Set<string>>(new Set());
  /** Yêu cầu đang mở ở khung chi tiết bên phải — xem mà không rời danh sách. */
  const [detailId, setDetailId] = useState<string | null>(null);

  // Đổi tab hoặc ô tìm ⇒ về trang 1, không thì đang ở trang 3 bấm tab có 5 dòng sẽ ra trống.
  useEffect(() => setPage(1), [status, place, khoi, fiscalYears, searchQuery]);
  // Công ty (CTD / UNC) — thanh chuyển ở đầu trang HC. Đổi công ty ⇒ bỏ lọc đơn vị (có thể thuộc bên kia).
  const { company } = useUniformCompany();
  useEffect(() => { setPlace(""); setPage(1); }, [company]);

  // "Vừa pass thử việc — còn áo chưa nhận" (HC 22/09/2026). Chỉ trong phạm vi
  // của người đang đăng nhập, nên thư ký công trường A không thấy người bên B.
  // Chỉ THƯ KÝ mới có việc "tạo yêu cầu cấp tiếp". HC là người NHẬN yêu cầu —
  // trang của HC chỉ là hộp yêu cầu gửi đến, không nhắc HC đi tạo yêu cầu.
  const { me } = useUniformMe();
  // Thư ký + nhân viên công trường (QS soạn nháp — 07/10/2026) đều thấy "Nhân viên cần cấp".
  const showTopup = !!me?.isSecretary || !!me?.isSiteHelper;
  const { candidates } = useTopupCandidates(undefined, showTopup);
  // Người MỚI VÀO LÀM chưa nhận (đủ) đồ thử việc — mốc ngày onboard.
  const { candidates: newHires } = useTopupCandidates(undefined, showTopup, "PROBATION");

  // HC: hàng chờ cấp — dòng nào có ở đây thì tick được để cấp theo đợt.
  const isHc = !!me?.isHc;
  // Trưởng phòng HC (27/10/2026): cùng màn hình "Tiếp nhận" với HC nhưng chỉ xem — không có khung việc
  // của HC, ô tick cấp theo đợt hay nút tạo yêu cầu. hcView = bố cục; isHc = được thao tác.
  const hcHead = !!me?.isHcHead;
  const hcView = isHc || hcHead;
  // Nhân viên công trường: chỉ soạn nháp giùm thư ký dự án mình (07/10/2026).
  const helper = !!me?.isSiteHelper;
  // Thư ký: nháp người khác (QS…) soạn giùm, chờ mình kiểm tra và gửi HC — khung riêng đầu trang.
  const { data: session } = useSession();
  const { requests: drafts } = useUniformRequests(me?.isSecretary && !isHc ? { status: "DRAFT", limit: 50 } : { limit: 1 });
  const preparedForMe = me?.isSecretary && !isHc && session?.user?.id
    ? drafts.filter((r) => r.status === "DRAFT" && r.createdById !== session.user.id)
    : [];
  const { queue, mutate: mutateQueue } = useIssueQueue(isHc);
  const { followUps } = usePendingFollowUps(isHc);
  // Thư ký báo mặc thử không vừa ⇒ chờ HC nhận lại áo cũ + gửi size mới (30/09/2026).
  const { exchanges } = usePendingExchanges(isHc);
  const { handbacks } = usePendingHandbacks(isHc);
  const { cancels } = usePendingCancels(isHc);
  // Đồ đang giữ của người nghỉ (18/11/2026): thư ký thấy của mình, P.HC thấy hết.
  const { held } = useHeldItems(isHc || !!me?.isSecretary);
  const queueById = new Map(queue.map((q) => [q.id, q]));
  const toIssue = awaitingIssue(queue);
  const pickForBatch = (ids: string[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      for (const id of ids) on ? next.add(id) : next.delete(id);
      return next;
    });
  const selectedForBatch = queue.filter((q) => picked.has(q.id));

  const { requests, total, counts, placeOptions, fiscalYearOptions, currentFiscalYear, isLoading, error, mutate } = useUniformRequests({
    status: status || undefined,
    place: place || undefined,
    khoi: khoi || undefined,
    fiscalYear: fiscalYears.length ? fiscalYears.map(Number) : undefined,
    search: searchQuery || undefined,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });
  // Panel "Chờ HC chốt" (Thy 02/10/2026): việc đầu tiên của HC, đứng trên bảng và KHÔNG
  // theo bộ lọc của bảng — lọc gì ở dưới thì panel vẫn đủ các yêu cầu đang chờ chốt.
  const { requests: toApprove, total: toApproveTotal, mutate: mutateToApprove } = useUniformRequests(isHc ? { status: "SUBMITTED", limit: 100 } : { limit: 1 });
  const pageCount = Math.max(Math.ceil(total / PAGE_SIZE), 1);
  // Đứng ở trang không còn dữ liệu (vừa huỷ/xoá bớt) ⇒ lùi về trang cuối còn dòng,
  // thay vì hiện "trống" và mất luôn thanh phân trang.
  useEffect(() => {
    if (!isLoading && page > pageCount) setPage(pageCount);
  }, [isLoading, page, pageCount]);
  const router = useRouter();
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);

  return (
    <>
      <TopBar
        title={hcView ? "Yêu cầu đồng phục onboard" : helper ? "Soạn nháp đồng phục giùm thư ký" : "Yêu cầu đồng phục onboard"}
        subtitle={
          // Bỏ nhãn "Cả CTD và UNC" (Thy 17/11/2026): thanh Tất cả | CTD | UNC cạnh đó đã cho biết đang xem công ty nào.
          currentFiscalYear ? <FiscalYearNote fiscalYear={currentFiscalYear} /> : undefined
        }
      >
        {/*
          Việc CHÍNH của thư ký là panel "Cần cấp đồng phục" (đồng bộ Workday). Nút này
          cho các ca panel không nhắc: cấp thường niên đầu năm tài chính cho nhân viên cũ,
          nhân sự Mắt Bão, người bị sót do dữ liệu Workday trễ. Cấp vượt định mức thì HC
          nhập ở trang Cấp phát sinh (Thy 26/10/2026). Thư ký có panel ⇒ nút phụ; HC ⇒ nút chính như cũ.
        */}
        {/* Tra nhanh hồ sơ một nhân viên bất kỳ — không phải bấm "Tạo yêu cầu" (19/10/2026). */}
        {/* Ô tra giãn lấp chỗ trống (Thy 09/11/2026), tối đa ~42rem. basis 0 + tối thiểu 12rem (Thy 17/11/2026): ô tra
            CO LẠI khi tiêu đề dài, giữ cả thanh trên một dòng — không đẩy nhóm nút xuống dòng. */}
        {(hcView || me?.isSecretary) && <div className="max-md:hidden md:min-w-48 md:max-w-2xl md:flex-1 md:basis-0"><EmployeeLookup className="w-full" /></div>}
        {/* Điện thoại (Thy 05/11/2026): hàng 1 = chọn công ty (giãn hết) + Hướng dẫn; hàng 2 = hai nút việc chia đôi. */}
        {hcView && <CompanySwitcher className="max-md:order-1 max-md:flex-1" />}
        {(isHc || me?.isRecruiter) && <WorkdayPullButton compact className="max-md:order-3 max-md:flex-1 max-md:basis-[40%] max-md:justify-center" />}
        {/* Thư ký: bỏ nút "Tạo yêu cầu khác" (Thy 05/11/2026) — cấp hàng loạt đã có Chiến dịch; việc lẻ đi từ panel "Cần cấp đồng phục". */}
        {/* HC: bỏ nút "Tạo yêu cầu" (Thy 09/11/2026) — HC không tự tạo, chỉ tiếp nhận / chốt yêu cầu thư ký gửi. */}
        {!hcView && !(showTopup && !helper) && <Link href="/uniform/new" className="max-md:order-4 max-md:flex-1 max-md:basis-[40%]" title="Cấp thường niên, Mắt Bão, người bị sót… — những ca không có trong thông báo">
          <Button size="sm" variant={showTopup ? "ghost" : "primary"} className="max-md:w-full max-md:justify-center">
            <Plus size={14} className="inline mr-1" />
            {helper ? "Soạn nháp mới" : showTopup ? "Tạo yêu cầu khác" : "Tạo yêu cầu"}
          </Button>
        </Link>}
        {/* Hướng dẫn từng bước mở ngay bên cạnh (29/10/2026). TP HC chỉ xem nên không có. */}
        {(!hcView || isHc) && <GuideButton compact topic={isHc ? "chot" : "tao-tu-danh-sach"} className={hcView ? "max-md:order-2" : me?.isSecretary ? "max-md:hidden" : "max-md:order-5"} />}
      </TopBar>

      {/* gap thay space-y (Thy 17/11/2026): ô tra điện thoại ẩn trên máy tính vẫn bị space-y tính là "con đầu"
          ⇒ khung Việc cần làm bị cộng thêm 16px phía trên. gap bỏ qua phần tử display:none. */}
      <div className="flex flex-col gap-3 p-3 sm:gap-4 sm:p-6">
        {/* Điện thoại: ô tra nhân viên rộng hết hàng, ngay đầu nội dung (Thy 05/11/2026). */}
        {/* Thư ký: nút Hướng dẫn nằm cùng hàng ô tra (bỏ hàng nút lẻ dưới tiêu đề) — Thy 05/11/2026. */}
        {(hcView || me?.isSecretary) && (
          <div className="flex items-center gap-2 md:hidden">
            <EmployeeLookup className="min-w-0 flex-1" />
            {!hcView && <GuideButton topic="tao-tu-danh-sach" className="shrink-0" />}
          </div>
        )}
        {helper && (
          <div className="rounded-xl border border-sky-200 bg-sky-50 px-5 py-3 text-sm text-sky-900">
            <p className="font-medium">Bạn soạn nháp yêu cầu đồng phục giùm thư ký công trường {me?.siteProject ?? ""}</p>
            <p className="mt-0.5 text-sky-800">
              Chọn nhân viên dự án, chọn thư ký phụ trách rồi lưu nháp — thư ký nhận mail, kiểm tra và tự gửi Hành chính.
              Bạn xem lại được các nháp đã soạn ở bảng dưới; thư ký gửi rồi thì bạn chỉ xem.
            </p>
          </div>
        )}

        {/* Việc cần làm của thư ký — đứng riêng phía trên, không phụ thuộc bộ lọc của bảng. */}
        {preparedForMe.length > 0 && <PreparedDraftsPanel drafts={preparedForMe} />}
        {!isHc && <HeldItemsPanel held={held} />}

        {showTopup && <TopupPanel newHires={newHires} officials={candidates} draftOnly={!!me?.isSiteHelper} />}
        {/*
          Việc của HC gộp vào MỘT khung có tab (Thy 14/10/2026 — 3 panel chồng nhau rối mắt):
          Kiểm tra số lượng → Cập nhật cấp phát → Đổi size. Không theo bộ lọc của bảng.
          Bỏ tab "CBNV chưa có thư ký" (Thy 23/10/2026 — HC theo dõi người mới bằng file của HC).
        */}
        {isHc && (
          <HcWorkPanel
            tabs={[
              {
                key: "approve",
                label: "Kiểm tra số lượng",
                count: toApproveTotal,
                tone: STATUS_TONE.SUBMITTED.chip,
                alert: toApprove.some((r) => r.overdue),
                content: (
                  <PendingApprovalPanel
                    requests={toApprove}
                    total={toApproveTotal}
                    filtering={status === "SUBMITTED"}
                    onFilter={() => setStatus(status === "SUBMITTED" ? "" : "SUBMITTED")}
                    onApproved={() => Promise.all([mutateToApprove(), mutate(), mutateQueue()])}
                  />
                ),
              },
              {
                key: "issue",
                label: "Cập nhật cấp phát",
                count: toIssue.length,
                tone: STATUS_TONE.IN_PROGRESS.chip,
                alert: toIssue.some((q) => q.submittedAt && Date.now() - new Date(q.submittedAt).getTime() > 3 * 86_400_000),
                content: <IssueQueueTab queue={toIssue} picked={picked} onPick={pickForBatch} />,
              },
              {
                // HC 02/11/2026: người HC chốt bớt còn được nhận — trước chỉ là nhãn "Còn N cấp sau" lẫn trong bảng.
                key: "followup",
                label: "Cấp bổ sung",
                count: followUps.length,
                tone: STATUS_TONE.PARTIALLY_ISSUED.chip,
                content: <FollowUpTab followUps={followUps} />,
              },
              {
                key: "exchange",
                label: "Đổi size",
                count: exchanges.length,
                tone: STATUS_TONE.EXCHANGING.chip,
                content: <ExchangeTab exchanges={exchanges} />,
              },
              {
                key: "handback",
                label: "Trả kho / chuyển",
                count: handbacks.length,
                tone: STATUS_TONE.RETURNING.chip,
                content: <HandbackTab handbacks={handbacks} />,
              },
              {
                // Thư ký xin huỷ phần đã cấp hàng (17/11/2026).
                key: "cancel",
                label: "Chờ duyệt huỷ",
                count: cancels.length,
                tone: STATUS_TONE.CANCELLED.chip,
                content: <CancelTab cancels={cancels} />,
              },
              {
                // Đồ thư ký đang giữ của người nghỉ (18/11/2026) — CHỈ ĐỂ BIẾT thư ký nào đang giữ, không phải việc của P.HC
                // (Thy 18/11: số như việc cần làm làm HC hiểu nhầm). Số = số thư ký đang giữ.
                key: "held",
                label: "Thư ký đang giữ đồ",
                count: new Set(held.map((h) => h.secretaryName ?? "—")).size,
                tone: "",
                info: true,
                content: <HeldBySecretary held={held} />,
              },
            ]}
          />
        )}

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            Không tải được danh sách yêu cầu. Có thể bạn chưa được cấp quyền trong module đồng phục.
          </div>
        )}

        <div className="bg-surface border border-border rounded-xl overflow-hidden">
            {/*
              Thanh lọc NẰM TRÊN BẢNG nó lọc (không phải trên panel thông báo).
              Đơn vị chỉ HC/admin cần — thư ký chỉ thấy yêu cầu trong phạm vi của mình.
            */}
            {/*
              03/10/2026: thanh lọc là MỘT hàng tự xuống dòng ⇒ chọn trạng thái (hiện thêm dòng
              chú thích) hay thu hẹp cửa sổ là ô tìm bị đẩy xuống hàng dưới. Cố định HAI hàng:
              hàng 1 = tiêu đề + ô tìm (luôn bên phải), hàng 2 = các bộ lọc.
            */}
            {/*
              Điện thoại (Thy 05/11/2026, lần 2): ô tìm rộng hết; Trạng thái và Đơn vị mỗi ô một hàng (chữ dài);
              Khối | Năm tài chính chia đôi; mọi ô cùng kiểu nhãn trên + cao 34px; "quá hạn" và Chú thích màu
              chung một hàng cuối.
            */}
            <div className="space-y-2.5 border-b border-border px-4 py-3 md:px-5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h2 className="text-sm font-semibold text-main">{hcView ? "Yêu cầu tiếp nhận" : helper ? "Nháp đã soạn" : "Yêu cầu đã tạo"}</h2>
              <div className="relative w-full shrink-0 md:ml-auto md:w-72 md:max-w-[50%]">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Mã yêu cầu hoặc tên nhân viên…"
                  className="w-full rounded-lg border border-border bg-app py-1.5 pl-8 pr-3 text-sm text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-x-2 gap-y-2.5 md:flex md:flex-wrap md:items-center md:gap-x-4 md:gap-y-2">
              <label className="flex flex-col gap-1 text-xs text-muted max-md:col-span-2 md:flex-row md:items-center md:gap-2">
                Trạng thái
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className={cn(
                    "w-full rounded-lg border bg-app px-2.5 py-1.5 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40 max-md:h-[34px] md:w-auto",
                    status === OVERDUE ? "border-amber-400" : "border-border",
                  )}
                >
                  {(hcView ? HC_STATUS_FILTERS : SECRETARY_STATUS_FILTERS).map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label} ({f.countKeys.reduce((n, k) => n + (counts[k] ?? 0), 0)})
                    </option>
                  ))}
                  {hcView && <option value={OVERDUE}>Quá hạn ({counts[OVERDUE] ?? 0})</option>}
                </select>
              </label>

              {hcView && (
                // ~140 đơn vị ⇒ gõ để tìm (không dấu), không bắt cuộn cả danh sách.
                <div className="flex flex-col gap-1 text-xs text-muted max-md:col-span-2 md:flex-row md:items-center md:gap-2">
                  Đơn vị
                  <SearchableSelect
                    value={place}
                    onChange={setPlace}
                    options={placeOptions}
                    allLabel="Tất cả đơn vị"
                    placeholder="Gõ tên đơn vị…"
                    ariaLabel="Lọc theo đơn vị"
                    className="w-full md:w-[260px]"
                  />
                </div>
              )}

              {hcView && (
                <label className="flex flex-col gap-1 text-xs text-muted md:flex-row md:items-center md:gap-2">
                  Khối
                  <select
                    value={khoi}
                    onChange={(e) => setKhoi(e.target.value)}
                    className="w-full rounded-lg border border-border bg-app px-2.5 py-1.5 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40 max-md:h-[34px] md:w-auto"
                  >
                    <option value="">Tất cả khối</option>
                    {Object.entries(KHOI_LABELS).filter(([value]) => value !== "MAT_BAO").map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </label>
              )}

              {/* Chọn NHIỀU năm tài chính (03/10/2026) — không chọn = mọi năm. Danh sách năm chung mọi trang (20/10/2026). */}
              <MultiSelectFilter
                label="Năm tài chính"
                allLabel="Mọi năm"
                options={fyOptionsOf(currentFiscalYear, fiscalYearOptions.length ? Math.min(...fiscalYearOptions) : null)
                  .map((fy) => ({ value: String(fy), label: `FY${fy}${fy === currentFiscalYear ? " (hiện tại)" : ""}` }))}
                selectedValues={fiscalYears}
                onChange={setFiscalYears}
                stacked
                className={cn("text-xs", !hcView && "max-md:col-span-2")}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 max-md:col-span-2 md:contents">
              {hcView && (counts[OVERDUE] ?? 0) > 0 && status !== OVERDUE ? (
                <button
                  type="button"
                  onClick={() => setStatus(OVERDUE)}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 px-2.5 py-1.5 text-xs font-medium text-amber-700 hover:bg-amber-50"
                  title="Chưa kiểm tra số lượng / chưa cấp phát quá 3 ngày, hoặc hàng đã gửi quá 12 ngày mà thư ký chưa xác nhận (email nhắc ngày 13, ngày 14, rồi tự xác nhận)"
                >
                  <Clock size={12} /> {counts[OVERDUE]} quá hạn
                </button>
              ) : <span className="md:hidden" />}

              {/* Option trong <select> không hiện tooltip ⇒ nói rõ trạng thái đang lọc, ở cuối hàng lọc. */}
              {(hcView ? UNIFORM_REQUEST_STATUS_HINTS : UNIFORM_SECRETARY_STATUS_HINTS)[status.split(",")[0]] && (
                <span className="text-xs text-muted max-md:order-first max-md:w-full">{(hcView ? UNIFORM_REQUEST_STATUS_HINTS : UNIFORM_SECRETARY_STATUS_HINTS)[status.split(",")[0]]}</span>
              )}

              {/* Chú thích màu trạng thái + chấm quá hạn — nút nhỏ cuối hàng lọc (Thy 23/10/2026). */}
              <UniformStatusLegend className="ml-auto md:order-last" />
              </div>
            </div>
            </div>
        {isLoading ? (
          <div className="py-16 flex justify-center"><Spinner /></div>
        ) : requests.length === 0 ? (
          <div>
            {status || place || khoi || fiscalYears.length || search.trim() ? (
              <EmptyState title="Không có yêu cầu nào ở mục này" description="Thử đổi Trạng thái / Đơn vị / Khối / Năm TC hoặc xoá ô tìm kiếm." />
            ) : (
              <EmptyState title={helper ? "Chưa có nháp nào" : "Chưa có yêu cầu nào"} description={helper ? "Bấm “Soạn nháp” ở danh sách nhân viên cần cấp, hoặc “Soạn nháp mới”." : hcView ? "Khi thư ký gửi yêu cầu cấp phát, yêu cầu hiện ở đây để P.HC tiếp nhận." : showTopup ? "Tạo yêu cầu từ khung “Thông tin CBNV cần cấp phát” ở trên." : "Bấm “Tạo yêu cầu” để bắt đầu."} />
            )}
          </div>
        ) : (
          <div>
            {/*
              ĐIỆN THOẠI (Thy 05/11/2026): mỗi yêu cầu một thẻ thiết kế riêng — mã + trạng thái, người nhận,
              loại cấp + món, tiến độ cấp, đơn vị · thư ký · ngày. Chạm thẻ ⇒ mở trang chi tiết. Bảng chỉ từ md trở lên.
            */}
            <ul className="divide-y divide-border md:hidden">
              {requests.map((request) => {
                const gone = cancelledPeopleOf(request.lines);
                const recipients = [...new Set(request.lines.filter((l) => !gone.has(l.employeeKey)).map((l) => l.employeeName))];
                const kinds = requestKinds(request);
                const items = itemSummary(request);
                const q = isHc ? queueById.get(request.id) : undefined;
                const when = request.deliveryDate
                  ? `Giao ${new Date(request.deliveryDate).toLocaleDateString("vi-VN")}`
                  : request.submittedAt ? `Gửi P.HC ${new Date(request.submittedAt).toLocaleDateString("vi-VN")}` : "Chưa gửi";
                return (
                  <li
                    key={request.id}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("a, button, input, label, select")) return;
                      router.push(`/uniform/requests/${request.id}`);
                    }}
                    className={cn("cursor-pointer px-4 py-3.5 active:bg-app/70", picked.has(request.id) && "bg-turquoise/5")}
                  >
                    {/* Hàng mã: chỗ không đủ (có ô tick + nhãn công ty + trạng thái dài) ⇒ trạng thái xuống dòng, canh phải — không bị cắt. */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                      {q && (
                        <input
                          type="checkbox"
                          className="h-5 w-5 shrink-0"
                          checked={picked.has(request.id)}
                          disabled={q.hasPendingExtra}
                          onChange={() => setPicked((prev) => { const next = new Set(prev); if (next.has(request.id)) next.delete(request.id); else next.add(request.id); return next; })}
                          aria-label={`Chọn ${request.code} để cấp theo đợt`}
                        />
                      )}
                      <Link href={`/uniform/requests/${request.id}`} className="whitespace-nowrap font-semibold tabular-nums text-turquoise-dark">{request.code}</Link>
                      {hcView && !company && <CompanyBadge company={request.company} />}
                      <span className="ml-auto shrink-0 whitespace-nowrap"><UniformStatusBadge status={displayRequestStatus(request.status, request.returnInfo?.state, request.exchanging)} overdue={hcView ? request.overdue : null} /></span>
                    </div>
                    {/* Tên dài tự cắt "…", phần "+N người" luôn hiện (không bị đẩy khuất). */}
                    <p className="mt-1 flex min-w-0 items-baseline gap-1 font-medium text-main">
                      <span className="min-w-0 truncate">{recipients.slice(0, 2).join(", ") || "—"}</span>
                      {recipients.length > 2 && <span className="shrink-0 whitespace-nowrap font-normal text-muted">+{recipients.length - 2} người</span>}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
                      {kinds.map((k) => (
                        <span key={k} className={cn("whitespace-nowrap text-xs text-main", KIND_STYLE[k])}>{KIND_LABEL[k]}</span>
                      ))}
                      <span className="min-w-0">{items.people > 1 ? items.short : items.parts.join(" · ")}</span>
                    </div>
                    {request.status !== "DRAFT" && request.status !== "CANCELLED" && (
                      <div className="mt-2.5"><ProgressCell request={request} canCreate={!!me?.isSecretary || isHc} /></div>
                    )}
                    <div className="mt-2.5 flex items-center justify-between gap-3 text-xs text-muted">
                      <span className="min-w-0 truncate">{[(request.places ?? []).join(", "), request.secretaryName ?? request.createdByName].filter(Boolean).join(" · ") || "—"}</span>
                      <span className="shrink-0 tabular-nums">
                        {when}
                        {request.returnInfo && (
                          <span className={cn("ml-1 font-medium", request.returnInfo.state === "RETURNING" ? "text-orange-700" : "text-teal-700")}>
                            · trả về {request.returnInfo.shipDate ? new Date(request.returnInfo.shipDate).toLocaleDateString("vi-VN", { timeZone: "UTC" }) : "—"}
                            {request.returnInfo.omCode ? ` · ${request.returnInfo.omCode}` : ""}
                          </span>
                        )}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="overflow-x-auto max-md:hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-muted border-b border-border bg-app/50">
                    {isHc && (
                      <th className="w-10 pl-5 pr-1 py-2.5" title="Tick để cấp chung một đợt (một mã OM, một ngày gửi)">
                        <span className="sr-only">Chọn để cấp theo đợt</span>
                      </th>
                    )}
                    <th className="text-left font-medium px-4 py-2.5" title="Mã yêu cầu và ngày thư ký gửi yêu cầu">Yêu cầu</th>
                    <th className="w-[120px] text-left font-medium px-2.5 py-2.5">Trạng thái yêu cầu</th>
                    <th className="text-left font-medium px-2.5 py-2.5">CBNV</th>
                    <th className="text-left font-medium px-2.5 py-2.5" title="Đợt cấp lúc thử việc, lúc lên chính thức, hay xin phát sinh ngoài định mức">Loại cấp</th>
                    <th className="text-left font-medium px-2.5 py-2.5" title="Loại áo và số lượng trong yêu cầu (theo số P.HC chốt, chưa chốt thì theo số đề xuất)">Loại áo</th>
                    <th className="text-left font-medium px-2.5 py-2.5" title="Đã cấp bao nhiêu trên số đã đăng ký — tính cho CHÍNH yêu cầu này, không phải định mức cả năm">Số lượng cấp phát</th>
                    <th className="text-left font-medium px-2.5 py-2.5" title="Ngày Hành chính gửi hàng đi và mã phiếu OM">Giao hàng</th>
                    <th className="pr-5 text-left font-medium px-2.5 py-2.5" title="Công trường / phòng ban và thư ký tạo yêu cầu">Đơn vị · người tạo</th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((request) => {
                    // Tên người nhận áo, không phải con số: thư ký tìm "yêu cầu của anh Tân"
                    // chứ không tìm "yêu cầu có 1 người". Mỗi tên một dòng, đủ chữ; quá
                    // RECIPIENTS_SHOWN người ⇒ phần còn lại gộp "+N người" (xem đủ ở khung chi tiết).
                    const gone = cancelledPeopleOf(request.lines);
                    const recipients = [...new Set(request.lines.filter((l) => !gone.has(l.employeeKey)).map((l) => l.employeeName))];
                    const kinds = requestKinds(request);
                    const items = itemSummary(request);

                    return (
                      <tr
                        key={request.id}
                        // Bấm vào dòng ⇒ khung chi tiết bên phải (thay cột "Chi tiết · Xem").
                        // Bấm trúng ô tick / mã yêu cầu / nút trong dòng thì để chúng tự xử lý.
                        onClick={(e) => {
                          if ((e.target as HTMLElement).closest("a, button, input, label, select")) return;
                          setDetailId(request.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                            e.preventDefault();
                            setDetailId(request.id);
                          }
                        }}
                        tabIndex={0}
                        aria-label={`Xem chi tiết ${request.code}`}
                        className={cn(
                          "cursor-pointer border-b border-border/60 last:border-0 hover:bg-app/50 transition-colors focus:outline-none focus-visible:bg-app/70",
                          picked.has(request.id) && "bg-turquoise/5",
                          detailId === request.id && "bg-app/70",
                        )}
                      >
                        {isHc && (
                          // Ô tick: bấm hụt quanh ô vuông cũng không mở khung chi tiết.
                          <td className="pl-5 pr-1 py-3" onClick={(e) => e.stopPropagation()}>
                            {(() => {
                              const q = queueById.get(request.id);
                              if (!q) return null; // không còn gì để cấp
                              return (
                                <input
                                  type="checkbox"
                                  checked={picked.has(request.id)}
                                  disabled={q.hasPendingExtra}
                                  title={q.hasPendingExtra ? "Có cấp phát sinh — mở yêu cầu để duyệt riêng" : "Chọn để cấp theo đợt"}
                                  onChange={() =>
                                    setPicked((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(request.id)) next.delete(request.id);
                                      else next.add(request.id);
                                      return next;
                                    })
                                  }
                                  aria-label={`Chọn ${request.code} để cấp theo đợt`}
                                />
                              );
                            })()}
                          </td>
                        )}
                        <td className="px-4 py-3">
                          {/* Mã ⇒ trang chi tiết (HC chốt/cấp ở đó). Bấm chỗ khác trên dòng ⇒ khung xem nhanh. */}
                          <Link
                            href={`/uniform/requests/${request.id}`}
                            className="whitespace-nowrap font-medium text-turquoise-dark hover:underline"
                          >
                            {request.code}
                          </Link>
                          {/* Đang xem "Tất cả" ⇒ nhãn công ty để phân biệt từng dòng. */}
                          {hcView && !company && <CompanyBadge company={request.company} className="ml-1.5 align-middle" />}
                          <span className="block whitespace-nowrap text-[11px] text-muted">
                            {request.submittedAt
                              ? `Gửi P.HC ${new Date(request.submittedAt).toLocaleDateString("vi-VN")}`
                              : "Chưa gửi"} · FY{request.fiscalYear}
                          </span>
                        </td>
                        <td className="w-[120px] max-w-[120px] px-2.5 py-3">
                          {/* Quá hạn: chấm màu trên nhãn, chỉ HC (Thy 23/10/2026 — thay dòng chữ "Quá hạn N ngày"). */}
                          <UniformStatusBadge status={displayRequestStatus(request.status, request.returnInfo?.state, request.exchanging)} wrap overdue={hcView ? request.overdue : null} />
                          {/* Hạn đổi size ngay ở danh sách — khỏi mở từng yêu cầu (07/10/2026). */}
                          {request.exchangeUntil && !request.exchanging && (() => {
                            const left = Math.ceil((new Date(request.exchangeUntil).getTime() - Date.now()) / 86_400_000);
                            return (
                              <span
                                className={cn("mt-1 block text-[11px] leading-snug", left <= 2 ? "font-medium text-amber-700" : "text-muted")}
                                title={`Đổi size được tới ${new Date(request.exchangeUntil).toLocaleDateString("vi-VN")} (hạn đổi size tính từ ngày xác nhận đã nhận)`}
                              >
                                <span className="flex items-center gap-1 whitespace-nowrap"><Repeat size={11} className="shrink-0" />{left <= 0 ? "Hôm nay là hạn cuối" : `Còn ${left} ngày`}</span>
                                <span className="block whitespace-nowrap">đổi size (nếu cần)</span>
                              </span>
                            );
                          })()}
                        </td>
                        <td className="min-w-[180px] px-2.5 py-3 text-main" title={recipients.join(", ")}>
                          {recipients.length === 0 && "—"}
                          {recipients.slice(0, RECIPIENTS_SHOWN).map((name) => (
                            <span key={name} className="block leading-snug">{name}</span>
                          ))}
                          {recipients.length > RECIPIENTS_SHOWN && (
                            <span className="block text-[11px] leading-snug text-muted">+{recipients.length - RECIPIENTS_SHOWN} người</span>
                          )}
                        </td>
                        <td className="px-2.5 py-3">
                          <span className="flex flex-wrap gap-1">
                            {kinds.map((k) => (
                              <span key={k} className={cn("whitespace-nowrap text-xs text-main", KIND_STYLE[k])}>
                                {KIND_LABEL[k]}
                              </span>
                            ))}
                          </span>
                        </td>
                        <td className="px-2.5 py-3">
                            {/* Mỗi món một dòng — đọc đủ, không bị cắt "…" giữa tên món. */}
                            <span className="block min-w-[130px] text-muted" title={items.full}>
                              {items.people > 1 ? (
                                items.short
                              ) : (
                                <>
                                  {items.parts.slice(0, 3).map((part) => (
                                    <span key={part} className="block whitespace-nowrap leading-snug">{part}</span>
                                  ))}
                                  {items.parts.length > 3 && (
                                    <span className="block text-[11px] leading-snug">+{items.parts.length - 3} món</span>
                                  )}
                                </>
                              )}
                            </span>
                        </td>
                        {/* Tách khỏi cột Loại áo (Thy 19/10/2026). */}
                        <td className="px-2.5 py-3">
                          {/* HC cũng tạo được yêu cầu cấp nốt phần chốt bớt (HC 31/10/2026) — trước chỉ thư ký thấy link. */}
                          <ProgressCell request={request} canCreate={!!me?.isSecretary || isHc} />
                        </td>
                        <td className="px-2.5 py-3 text-xs whitespace-nowrap">
                          {/* Lần gửi MỚI NHẤT của P.HC hoặc thư ký (Thy 19/11/2026) — lịch sử từng lần ở trang chi tiết. */}
                          {request.lastShipment ? (
                            <ShipmentCell last={request.lastShipment} count={request.shipmentCount ?? 1} />
                          ) : request.deliveryDate ? (
                            <>
                              <span className="block text-main">{new Date(request.deliveryDate).toLocaleDateString("vi-VN")}</span>
                              <span className="block text-[11px] text-muted">{request.omCode ?? "chưa có mã OM"}</span>
                            </>
                          ) : (
                            <span className="text-muted">
                              {request.status === "CANCELLED" ? "—" : request.status === "DRAFT" ? "—" : "Chưa giao"}
                            </span>
                          )}
                        </td>
                        {/* Gộp hai cột cho bảng vừa màn laptop 1280–1366px mà không phải cuộn ngang. */}
                        <td className="py-3 pl-2.5 pr-5">
                          <span className="block max-w-[180px] truncate text-main" title={(request.places ?? []).join(", ")}>
                            {(request.places ?? []).join(", ") || "—"}
                          </span>
                          <span className="block max-w-[180px] truncate text-[11px] text-muted" title={request.secretaryName ?? request.createdByName ?? ""}>
                            {request.secretaryName ?? request.createdByName ?? "—"}
                          </span>
                          {/* Bỏ dòng "(do X tạo giùm)" (Thy 17/11/2026) — chỉ hiện thư ký phụ trách. */}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 border-t border-border text-xs text-muted md:px-5">
              <span>Hiển thị {from}–{to} / {total} yêu cầu</span>
              {pageCount > 1 && (
                <nav className="ml-auto flex items-center gap-1" aria-label="Phân trang">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(p - 1, 1))}
                    disabled={page === 1}
                    className="rounded-lg border border-border p-1.5 hover:bg-app disabled:opacity-40"
                    aria-label="Trang trước"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  {pageNumbers(page, pageCount).map((n, i) =>
                    n === null ? (
                      <span key={`gap-${i}`} className="px-1">…</span>
                    ) : (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setPage(n)}
                        aria-current={n === page ? "page" : undefined}
                        className={cn(
                          "min-w-[28px] rounded-lg border px-2 py-1 tabular-nums",
                          n === page ? "border-navy bg-navy text-white" : "border-border hover:bg-app",
                        )}
                      >
                        {n}
                      </button>
                    ),
                  )}
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(p + 1, pageCount))}
                    disabled={page === pageCount}
                    className="rounded-lg border border-border p-1.5 hover:bg-app disabled:opacity-40"
                    aria-label="Trang sau"
                  >
                    <ChevronRight size={14} />
                  </button>
                </nav>
              )}
            </div>
          </div>
        )}
        </div>
        {isHc && (
          <BatchIssueBar
            selected={selectedForBatch}
            onClear={() => setPicked(new Set())}
            onDone={() => Promise.all([mutate(), mutateQueue()])}
          />
        )}
      </div>

      <RequestDetailDrawer requestId={detailId} onClose={() => setDetailId(null)} />
    </>
  );
}

/** 1 … 4 5 [6] 7 8 … 20 — luôn có trang đầu, trang cuối và hai trang quanh trang hiện tại. */
function pageNumbers(current: number, count: number): (number | null)[] {
  const keep = new Set([1, count, current - 1, current, current + 1].filter((n) => n >= 1 && n <= count));
  const sorted = [...keep].sort((a, b) => a - b);
  const out: (number | null)[] = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push(null);
    out.push(n);
  });
  return out;
}

// ─── Cột "Loại cấp", "Món", "Tiến độ cấp" ────────────────────────────────────

type Kind = "THU_VIEC" | "CHINH_THUC" | "PHAT_SINH";
const KIND_LABEL: Record<Kind, string> = { THU_VIEC: "Thử việc", CHINH_THUC: "Chính thức", PHAT_SINH: "Phát sinh" };
// Bảng ít màu (Thy 19/11/2026): loại cấp chỉ là chữ thường — màu để dành cho trạng thái.
const KIND_STYLE: Record<Kind, string> = { THU_VIEC: "", CHINH_THUC: "", PHAT_SINH: "" };

/**
 * Yêu cầu này cấp cho giai đoạn nào — lấy theo nhóm HĐ của người nhận LÚC TẠO.
 * Nhờ cột này mới hiểu vì sao một người đã có yêu cầu "Đủ" mà vẫn nằm trong danh
 * sách cấp tiếp: yêu cầu đó là đợt THỬ VIỆC, còn định mức chính thức chưa cấp.
 */
function requestKinds(request: UniformRequestSummary): Kind[] {
  const set = new Set<Kind>();
  const gone = cancelledPeopleOf(request.lines);
  for (const l of request.lines) {
    if (gone.has(l.employeeKey)) continue;
    if (l.isExtraRequest) set.add("PHAT_SINH");
    else if (l.employmentGroup === "THU_VIEC") set.add("THU_VIEC");
    else set.add("CHINH_THUC");
  }
  return (["THU_VIEC", "CHINH_THUC", "PHAT_SINH"] as Kind[]).filter((k) => set.has(k));
}

/** "Áo thun nam: 02 · Sổ tay: 01" — số theo HC chốt, chưa chốt thì theo số xin. */
function itemSummary(request: UniformRequestSummary): { short: string; full: string; parts: string[]; people: number } {
  const byItem = new Map<string, { qty: number; order: number }>();
  // Yêu cầu đã huỷ thì mọi dòng đều huỷ — vẫn hiện món đã xin để biết huỷ cái gì.
  const cancelledAll = request.lines.every((l) => l.status === "CANCELLED" || l.status === "REJECTED");
  for (const l of request.lines) {
    if (!cancelledAll && (l.status === "CANCELLED" || l.status === "REJECTED")) continue;
    const name = l.item?.name ?? "—";
    const cur = byItem.get(name) ?? { qty: 0, order: l.item?.sortOrder ?? 99 };
    cur.qty += l.qtyApproved || l.qtyRequested;
    byItem.set(name, cur);
  }
  const parts = [...byItem.entries()]
    .sort((a, b) => a[1].order - b[1].order)
    .map(([name, v]) => itemQty(name, v.qty));
  const gone = cancelledPeopleOf(request.lines);
  const people = new Set(request.lines.filter((l) => !gone.has(l.employeeKey)).map((l) => l.employeeName)).size;
  const total = [...byItem.values()].reduce((s, v) => s + v.qty, 0);
  const full = parts.join(" · ") || "—";
  // Nhiều người ⇒ tổng gọn, chi tiết để trong tooltip.
  return { short: people > 1 ? `${total} món · ${people} người` : full, full, parts, people };
}

/**
 * Tiến độ CỦA YÊU CẦU NÀY: đã cấp bao nhiêu trên số ĐÃ ĐĂNG KÝ (HC 31/10/2026). Không phải định mức cả năm.
 * Trước đây mẫu số là số HC chốt ⇒ HC chốt bớt 2 áo vì kho hết thì vẫn hiện "Đủ 4/4" như đã cấp đủ;
 * giờ hiện "Cấp 4/6" + "Còn 2 cấp sau". Dòng cấp phát sinh HC chốt bớt thì không tính phần bớt —
 * phần đó ngoài định mức, không ai còn nợ.
 */
function ProgressCell({ request, canCreate = false }: { request: UniformRequestSummary; canCreate?: boolean }) {
  if (request.status === "DRAFT" || request.status === "CANCELLED") return null;

  const live = request.lines.filter((l) => l.status !== "CANCELLED");
  if (live.every((l) => l.status === "PENDING")) {
    return <span className="whitespace-nowrap text-xs text-muted">Chờ kiểm tra</span>;
  }
  const registered = live.reduce((s, l) => s + (l.isExtraRequest ? l.qtyApproved : Math.max(l.qtyRequested, l.qtyApproved)), 0);
  const approved = live.reduce((s, l) => s + l.qtyApproved, 0);
  const issued = live.reduce((s, l) => s + l.qtyIssued, 0);
  const done = registered > 0 && issued >= registered;
  const pct = registered ? Math.min(Math.round((issued / registered) * 100), 100) : 0;
  // Phần HC chốt bớt mà người đó VẪN còn được nhận — API đã trừ phần đã nhận / đang chờ ở yêu cầu khác.
  // Hết việc (đã tạo yêu cầu bổ sung hoặc đã cấp đủ) ⇒ followUp null ⇒ không hiện gì.
  const cut = request.followUp?.quantity ?? 0;
  // Bấm ⇒ mở trang tạo yêu cầu, chọn sẵn đúng người, điền sẵn phần còn được cấp để chọn size.
  const cutKeys = request.followUp?.employeeKeys ?? [];
  const short = registered - approved;
  // Nhập từ Excel HC (03/11/2026): không có "HC chốt bớt" — số còn lại là phần định mức người đó còn được
  // nhận (vd 2 sơ mi khi lên chính thức). "Còn 2 cấp sau" cạnh "Cấp 4/4" dễ hiểu nhầm HC cấp thiếu.
  const legacy = request.source === "LEGACY_IMPORT";
  const cutLabel = legacy ? `Còn ${cut} theo định mức` : `Còn ${cut} cấp sau`;
  const cutHint = legacy
    ? "Đã cấp đủ đợt này. Người này còn được nhận thêm theo định mức (vd khi lên chính thức)"
    : "Tạo yêu cầu cấp phần còn lại — chọn sẵn nhân viên, chỉ cần chọn size";
  return (
    <div
      className="w-24 shrink-0"
      title={
        `Đã cấp ${issued}/${registered} món đăng ký`
        + (short > 0 ? ` — P.HC chốt ${approved}, bớt ${short}` : "")
        + (issued < approved ? `, còn ${approved - issued} món P.HC chốt chưa giao` : "")
        + (cut ? (legacy ? `. ${cutHint}.` : `. Còn ${cut} món chưa cấp — tạo yêu cầu mới để cấp nốt.`) : "")
      }
    >
      <span className={cn("whitespace-nowrap text-xs font-medium", done ? "text-emerald-700" : "text-amber-700")}>
        Cấp {issued}/{registered}
      </span>
      <div className="mt-1 h-1 w-full rounded-full bg-border/60">
        <div
          className={cn("h-1 rounded-full", done ? "bg-emerald-500" : "bg-amber-500")}
          style={{ width: `${pct}%` }}
        />
      </div>
      {cut > 0 && (canCreate ? (
        <Link
          href={`/uniform/new?employee=${encodeURIComponent(cutKeys.join(","))}`}
          onClick={(e) => e.stopPropagation()}
          className="mt-1 inline-flex items-center gap-0.5 whitespace-nowrap text-[11px] text-turquoise-dark hover:underline"
          title={cutHint}
        >
          {cutLabel}
          <ChevronRight size={12} aria-hidden />
        </Link>
      ) : (
        <span className="mt-1 block whitespace-nowrap text-[11px] text-muted" title={cutHint}>{cutLabel}</span>
      ))}
    </div>
  );
}

// ─── Tab "Kiểm tra số lượng" (khung Việc cần làm) ─────────────────────────────────────────────────────

/**
 * Nội dung hộp "Chốt tất cả" (Thy 29/10/2026): cùng kiểu bảng CBNV / Loại áo / Size / SL với hộp
 * "Gửi cho HC" — bỏ dòng đếm "1 yêu cầu · 1 CBNV · 6 món", tổng nằm ở dòng cuối bảng.
 * Mã yêu cầu và tên người chỉ ghi ở dòng đầu nhóm của họ.
 */
function ApproveSiteSummary({ site, todo, skipped }: { site: string; todo: UniformRequestSummary[]; skipped: UniformRequestSummary[] }) {
  const rows = todo.flatMap((r) => {
    const order = [...new Set(r.lines.map((l) => l.employeeKey))];
    return order.flatMap((k) =>
      r.lines
        .filter((l) => l.employeeKey === k)
        .sort((a, b) => (a.item?.sortOrder ?? 0) - (b.item?.sortOrder ?? 0))
        .map((l) => ({ req: r, line: l })),
    );
  });
  const people = new Set(rows.map((x) => x.line.employeeKey)).size;
  const qty = rows.reduce((n, x) => n + x.line.qtyRequested, 0);
  return (
    <div className="space-y-4 text-sm">
      <p className="text-main">
        <strong>{site}</strong>
        <span className="block text-muted">Chốt đúng số thư ký đề xuất, giữ nguyên size.</span>
      </p>
      <div className="max-h-[40vh] overflow-y-auto rounded-lg border border-border">
        <table className="w-full">
          <thead className="sticky top-0 bg-app">
            <tr className="text-xs text-muted">
              <th className="px-3 py-2 text-left font-medium">CBNV</th>
              <th className="px-3 py-2 text-left font-medium">Loại áo</th>
              <th className="px-3 py-2 text-left font-medium">Size</th>
              <th className="px-3 py-2 text-center font-medium">SL</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ req, line }, i) => {
              const prev = rows[i - 1];
              const newReq = !prev || prev.req.id !== req.id;
              const newPerson = newReq || prev.line.employeeKey !== line.employeeKey;
              return (
                <Fragment key={line.id}>
                  {newReq && todo.length > 1 && (
                    <tr className="border-t border-border bg-app/50">
                      <td colSpan={4} className="px-3 py-1.5 text-xs text-muted">
                        <span className="font-medium text-main">{req.code}</span> · {req.secretaryName ?? req.createdByName ?? "—"}
                        {req.secretaryEmail && <> · {req.secretaryEmail}</>}
                      </td>
                    </tr>
                  )}
                  <tr className={newPerson ? "border-t border-border" : ""}>
                    <td className="px-3 py-1.5 align-top">
                      {newPerson && (
                        <>
                          <span className="block font-medium text-main">{line.employeeName}</span>
                          {line.employeeCode && <span className="block text-[11px] text-muted">{line.employeeCode}</span>}
                        </>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-main">{line.item?.name ?? "—"}</td>
                    <td className="px-3 py-1.5 text-muted">{line.size?.code ?? "—"}</td>
                    <td className="px-3 py-1.5 text-center font-medium tabular-nums text-main">{line.qtyRequested}</td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
          <tfoot className="sticky bottom-0 bg-app">
            <tr className="border-t border-border text-main">
              <td colSpan={3} className="px-3 py-2 font-medium">Tổng cộng · {people} nhân viên</td>
              <td className="px-3 py-2 text-center font-semibold tabular-nums">{qty}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {todo.length === 1 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          <dt className="text-muted">Mã yêu cầu</dt>
          <dd className="text-main">{todo[0].code}</dd>
          <dt className="text-muted">Thư ký</dt>
          <dd className="text-main">
            {todo[0].secretaryName ?? todo[0].createdByName ?? "—"}
            {todo[0].secretaryEmail && <span className="block text-xs text-muted">{todo[0].secretaryEmail}</span>}
          </dd>
        </dl>
      )}

      {skipped.length > 0 && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
          Bỏ qua {skipped.map((r) => r.code).join(", ")} — có dòng cấp phát sinh hoặc đang chốt dở, mở từng yêu cầu để chốt.
        </p>
      )}

      <div className="flex gap-2.5 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sky-900">
        <Info size={16} className="mt-0.5 shrink-0 text-sky-600" />
        <div className="space-y-1">
          <p className="font-medium">Sau khi chốt</p>
          <ol className="list-decimal space-y-0.5 pl-4">
            <li>Chưa trừ kho, chưa gửi email cho thư ký.</li>
            <li>Hàng rời kho thì bấm <strong>Cấp phát</strong> — kho trừ lúc đó, thư ký nhận một email gồm số đã chốt và số đã gửi.</li>
          </ol>
        </div>
      </div>
    </div>
  );
}

const daysSince = (iso: string) => Math.max(Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000), 0);
const sentAt = (r: UniformRequestSummary) => r.submittedAt ?? r.createdAt;

/**
 * Yêu cầu thư ký đã gửi, HC chưa chốt số lượng — GOM THEO CÔNG TRƯỜNG (Thy 05/10/2026):
 * nhiều công trường cùng gửi thì HC thấy ngay công trường nào đang chờ, bao nhiêu người.
 * Công trường = dự án chính của yêu cầu (server tính, đông người nhất). Công trường chờ
 * lâu nhất lên đầu; trong nhóm, yêu cầu chờ lâu nhất lên đầu.
 */
function PendingApprovalPanel({
  requests,
  total,
  filtering,
  onFilter,
  onApproved,
}: {
  requests: UniformRequestSummary[];
  total: number;
  filtering: boolean;
  onFilter: () => void;
  onApproved: () => Promise<unknown>;
}) {
  const [busySite, setBusySite] = useState<string | null>(null);
  const [result, setResult] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);

  /**
   * CHỐT TẤT CẢ một công trường (Thy 06/10/2026): mọi dòng chốt ĐÚNG số thư ký đề xuất, size
   * giữ nguyên — cùng lệnh /approve như chốt từng yêu cầu (mỗi yêu cầu một lần gọi, ghi nhật ký
   * riêng). Bỏ qua: yêu cầu CẤP PHÁT SINH (HC phải đọc lý do + ảnh) và yêu cầu đã có dòng chốt
   * dở (HC đang chốt tay). Yêu cầu quá hạn vẫn chốt.
   */
  async function approveSite(site: string, list: UniformRequestSummary[]) {
    const isExtra = (r: UniformRequestSummary) => r.lines.some((l) => l.isExtraRequest);
    const isPartial = (r: UniformRequestSummary) => r.lines.some((l) => l.status !== "PENDING");
    const skipped = list.filter((r) => isExtra(r) || isPartial(r));
    const todo = list.filter((r) => !skipped.includes(r));
    if (todo.length === 0) {
      setResult({ tone: "warn", text: `${site}: không có yêu cầu nào chốt nhanh được — ${skipped.map((r) => r.code).join(", ")} cần mở ra chốt tay.` });
      return;
    }
    const ok = await confirmTicket({
      title: "Chốt tất cả yêu cầu của công trường này?",
      body: <ApproveSiteSummary site={site} todo={todo} skipped={skipped} />,
      confirmLabel: todo.length > 1 ? `Chốt ${todo.length} yêu cầu` : "Chốt yêu cầu",
    });
    if (!ok) return;
    setBusySite(site);
    setResult(null);
    const failed: string[] = [];
    for (const r of todo) {
      try {
        await uniformMutate(`/api/uniform/requests/${r.id}/approve`, {
          decisions: r.lines.map((l) => ({ lineId: l.id, qtyApproved: l.qtyRequested, rejectReason: null, actualSizeId: null })),
        }, "POST", ok);
      } catch (e) {
        failed.push(`${r.code} (${e instanceof Error ? e.message : "lỗi"})`);
      }
    }
    await onApproved();
    setBusySite(null);
    const done = todo.length - failed.length;
    setResult({
      tone: failed.length || skipped.length ? "warn" : "ok",
      text: [
        `${site}: đã chốt ${done}/${todo.length} yêu cầu.`,
        failed.length ? `Lỗi: ${failed.join("; ")}.` : "",
        skipped.length ? `Còn ${skipped.length} yêu cầu cần chốt tay: ${skipped.map((x) => x.code).join(", ")}.` : "",
      ].filter(Boolean).join(" "),
    });
  }

  const groups = useMemo(() => {
    const bySite = new Map<string, UniformRequestSummary[]>();
    for (const r of [...requests].sort((a, b) => sentAt(a).localeCompare(sentAt(b)))) {
      const site = r.site?.name ?? r.places?.[0] ?? "Chưa rõ đơn vị";
      bySite.set(site, [...(bySite.get(site) ?? []), r]);
    }
    return [...bySite.entries()].map(([site, list]) => ({
      site,
      list,
      people: new Set(list.flatMap((r) => r.lines.map((l) => l.employeeKey))).size,
      qty: list.reduce((sum, r) => sum + (r.totalQty ?? 0), 0),
      waitDays: daysSince(sentAt(list[0])),
      overdue: list.some((r) => r.overdue),
    }));
  }, [requests]);
  // Ít thì mở hết; nhiều công trường thì gập lại, HC bấm từng công trường.
  const [open, setOpen] = useState<Set<string> | null>(null);
  const isOpen = (site: string) => (open ? open.has(site) : groups.length <= 3 || requests.length <= 6);
  const toggle = (site: string) =>
    setOpen((prev) => {
      const next = new Set(prev ?? groups.filter((g) => isOpen(g.site)).map((g) => g.site));
      if (next.has(site)) next.delete(site);
      else next.add(site);
      return next;
    });

  if (total === 0) return <EmptyLine text="Không có yêu cầu nào cần kiểm tra số lượng." />;
  // Nằm trong tab "Kiểm tra số lượng" của khung Việc cần làm (14/10/2026) — không có khung / tiêu đề riêng.
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-2">
        <button
          type="button"
          onClick={onFilter}
          className="ml-auto rounded-lg border border-violet-300 bg-surface px-2.5 py-1 text-xs font-medium text-violet-800 hover:bg-violet-100"
        >
          {filtering ? "Bỏ lọc bảng" : "Lọc bảng theo mục này"}
        </button>
      </div>
      {result && (
        <div className={cn("border-b px-5 py-2 text-xs", result.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-900")}>
          {result.text}
        </div>
      )}
      <ul className="max-h-80 divide-y divide-border overflow-y-auto">
        {groups.map((g) => {
          const expanded = isOpen(g.site);
          return (
            <li key={g.site}>
              <div className="flex items-center hover:bg-violet-50/60">
                <button
                  type="button"
                  onClick={() => toggle(g.site)}
                  aria-expanded={expanded}
                  className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 py-2 pl-5 pr-3 text-left text-sm"
                >
                  <ChevronRight size={14} className={cn("shrink-0 text-violet-700 transition-transform", expanded && "rotate-90")} />
                  <span className="min-w-[200px] flex-1 truncate font-medium text-main" title={g.site}>
                    {g.site}
                  </span>
                  <span className={cn("flex items-center gap-1 text-[11px]", g.overdue ? "font-medium text-amber-700" : "text-muted")}>
                    <Clock size={11} /> chờ lâu nhất {g.waitDays === 0 ? "hôm nay" : `${g.waitDays} ngày`}
                    {g.overdue && " · có yêu cầu quá hạn"}
                  </span>
                </button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="mr-5 shrink-0"
                  loading={busySite === g.site}
                  disabled={busySite !== null}
                  onClick={() => approveSite(g.site, g.list)}
                >
                  Chốt tất cả
                </Button>
              </div>
              {expanded && (
                <ul className="divide-y divide-border/60 bg-app/30">
                  {g.list.map((r) => {
                    const names = [...new Set(r.lines.map((l) => l.employeeName))];
                    return (
                      <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 pl-11 pr-5 text-sm">
                        <Link href={`/uniform/requests/${r.id}`} className="w-[130px] font-medium text-turquoise-dark hover:underline">
                          {r.code}
                        </Link>
                        <span className="w-[110px] text-xs text-muted">
                          Gửi {r.submittedAt ? new Date(r.submittedAt).toLocaleDateString("vi-VN") : "—"}
                        </span>
                        <span className="min-w-[160px] flex-1 truncate text-main" title={(r.places ?? []).join(", ")}>
                          {r.secretaryName ?? r.createdByName ?? "—"}
                          {!!r.site?.others && <span className="text-xs text-muted"> · + {r.site.others} công trường khác</span>}
                        </span>
                        {/* 2 tên đầu + "+N" — HC nhận ra yêu cầu / thấy người gửi trùng trước khi "Chốt tất cả" (Thy 06/10/2026). */}
                        <span className="max-w-[320px] truncate text-xs text-muted" title={names.join(", ")}>
                          <span className="text-main">{names.slice(0, 2).join(", ")}</span>
                          {names.length > 2 && ` +${names.length - 2}`} · {r.totalQty} món
                        </span>
                        {r.overdue && (
                          <span
                            className={cn("h-2 w-2 shrink-0 rounded-full", OVERDUE_DOT[r.overdue.stage && r.overdue.stage >= 2 ? 2 : 1])}
                            title={`Quá hạn ${r.overdue.days} ngày`}
                            aria-label="Quá hạn"
                          />
                        )}
                        <Link
                          href={`/uniform/requests/${r.id}`}
                          className="rounded-lg bg-turquoise px-3 py-1 text-xs font-semibold text-navy hover:brightness-95"
                        >
                          Chốt
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {total > requests.length && (
        <button type="button" onClick={onFilter} className="w-full border-t border-violet-100 px-5 py-2 text-left text-xs font-medium text-violet-800 hover:bg-violet-100/60">
          Đang gom {requests.length} yêu cầu chờ lâu nhất — còn {total - requests.length} yêu cầu nữa, xem tất cả trong bảng
        </button>
      )}
    </div>
  );
}

// ─── Panel "Nháp chờ bạn gửi" (thư ký) ───────────────────────────────────────

/**
 * Nháp do người khác (nhân viên công trường / QS…) soạn giùm thư ký — chờ thư ký kiểm tra và bấm
 * "Gửi cho HC" (Thy 07/10/2026). Đứng đầu trang, không phụ thuộc bộ lọc của bảng — để khỏi lẫn trong
 * danh sách khi thư ký không đọc mail. Nháp lâu nhất lên đầu.
 */
function PreparedDraftsPanel({ drafts }: { drafts: UniformRequestSummary[] }) {
  const sorted = [...drafts].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return (
    <section className="overflow-hidden rounded-xl border border-sky-200 bg-sky-50/50">
      <div className="flex flex-wrap items-center gap-2 border-b border-sky-200 px-5 py-2.5">
        <h2 className="text-sm font-semibold text-sky-900">Nháp chờ bạn gửi</h2>
        <span className="rounded-badge bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-900 ring-1 ring-sky-200">{drafts.length}</span>
        <span className="text-xs text-sky-800">Người khác soạn giùm bạn — kiểm tra rồi bấm “Gửi cho P.HC”. Nháp chưa tới Hành chính.</span>
      </div>
      <ul className="divide-y divide-sky-100">
        {sorted.map((r) => {
          const names = [...new Set(r.lines.map((l) => l.employeeName))];
          const days = Math.max(Math.floor((Date.now() - new Date(r.createdAt).getTime()) / 86_400_000), 0);
          return (
            <li key={r.id}>
              <Link href={`/uniform/requests/${r.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm hover:bg-sky-100/60">
                <span className="w-[130px] font-medium text-turquoise-dark">{r.code}</span>
                <span className="min-w-[200px] flex-1 truncate" title={names.join(", ")}>
                  <span className="text-main">{names.slice(0, 2).join(", ")}</span>
                  {names.length > 2 && <span className="text-muted"> +{names.length - 2}</span>}
                  <span className="text-muted"> · {r.totalQty ?? 0} món</span>
                </span>
                <span className="text-xs text-muted">
                  {r.createdByName ?? "Người khác"} soạn · {days === 0 ? "hôm nay" : `${days} ngày trước`}
                </span>
                <span className="rounded-lg bg-turquoise px-3 py-1 text-xs font-semibold text-navy">Mở để gửi →</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
