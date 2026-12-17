/**
 * NỘI DUNG TRANG HƯỚNG DẪN — /uniform/guide (Thy 28/10/2026).
 *
 * Rút gọn từ file Word "Hướng dẫn sử dụng app Đồng phục", mỗi vai trò một phần riêng.
 * 20/11/2026: theo bản HC sửa ("HUONG DAN APP DONG PHUC 2" — onboard; "… NHÁNH ĐP KHAC" — kế hoạch đồng phục khác);
 * phần HC viết gọn, nhiều thẻ / luồng hình, ít chữ (HC: "đừng nhiều chữ nhìn vô ngán").
 * Sửa chữ ở đây, không cần đụng giao diện. Bước nào có `shot` thì kèm hình minh hoạ (guide/GuideShots.tsx);
 * mục có `go` dùng cho khung hướng dẫn từng bước bên cạnh màn hình (29/10/2026); nút "Xem chi tiết thực tế"
 * ở đầu trang đi liền các mục `main` từ bước 1 (18/11/2026). `img` = ảnh chụp thật P.HC cắt (public/uniform-guide).
 * Cú pháp trong chuỗi:
 *   [Tên nút]  → hiện như một nút bấm
 *   **chữ**    → in đậm (tên khung, tên cột, ý chính)
 */

import type { ShotId } from "@/components/uniform/guide/GuideShots";

/** Ảnh chụp màn hình thật (public/uniform-guide) — P.HC cắt, 18/11/2026. */
export interface GuideImg {
  src: string;
  alt: string;
}

export type GuideStep = string | { text: string; shot?: ShotId; img?: GuideImg };

/** Biểu tượng cho khối thẻ (guide/page.tsx ánh xạ sang lucide). */
export type GuideIcon =
  | "calendar" | "mail" | "bell-off" | "inbox" | "check" | "truck" | "package" | "swap" | "undo" | "x" | "plus"
  | "boxes" | "settings" | "users" | "search" | "file" | "clock" | "alert" | "shirt" | "refresh" | "map";

export type GuideBlock =
  | { kind: "p"; text: string }
  | { kind: "h"; text: string }
  | { kind: "shot"; id: ShotId }
  | ({ kind: "img" } & GuideImg)
  | { kind: "steps"; items: GuideStep[] }
  | { kind: "list"; items: string[] }
  | { kind: "tip" | "warn"; title?: string; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][] }
  /** Thẻ ngắn có biểu tượng (20/11/2026) — thay đoạn chữ dài: mỗi ý một thẻ, tiêu đề + 1–2 dòng. */
  | { kind: "cards"; items: { icon: GuideIcon; title: string; text: string; tone?: "teal" | "amber" | "red" | "violet" | "slate" }[] }
  /** Dải luồng có mũi tên (20/11/2026): A → B → C, mỗi ô tiêu đề + dòng phụ. */
  | { kind: "flow"; items: { title: string; sub?: string }[] };

export interface GuideSection {
  id: string;
  title: string;
  blocks: GuideBlock[];
  /** Màn hình bắt đầu làm mục này (khung hướng dẫn từng bước). */
  go?: string;
  /** Thuộc luồng chính — nút "Xem chi tiết thực tế" đi liền các mục này từ bước 1 (18/11/2026). */
  main?: boolean;
  /**
   * Phần hướng dẫn (Thy 19/11/2026 — tách 2 phần): mặc định "onboard" = Đồng phục onboard / pass thử việc;
   * "campaign" = Kế hoạch đồng phục khác.
   */
  part?: GuidePart;
}

export type GuidePart = "onboard" | "campaign";
export const GUIDE_PARTS: { key: GuidePart; label: string }[] = [
  { key: "onboard", label: "Đồng phục onboard / pass thử việc" },
  { key: "campaign", label: "Kế hoạch đồng phục khác" },
];
export const partOf = (s: GuideSection): GuidePart => s.part ?? "onboard";

export interface RoleGuide {
  key: "secretary" | "recruiter" | "hc";
  label: string;
  /** Tiêu đề lớn đầu trang (không có thì dùng summary). */
  title?: string;
  /** Một câu: vai trò này làm gì. */
  summary: string;
  /** Các bước chính, hiện thành dải số ở đầu trang. */
  flow: { title: string; sub: string }[];
  sections: GuideSection[];
  faq: { q: string; a: string }[];
  /** Đầu trang của phần Kế hoạch đồng phục khác (không có ⇒ vai trò này không có phần đó). */
  campaign?: { title: string; summary: string; flow: { title: string; sub: string }[]; faq?: { q: string; a: string }[] };
}

// Lịch email nhắc — phần Thư ký (Thy 17/11/2026). Đổi mốc trong packages/api/src/workers/uniform.worker.ts,
// lib/uniform-constants.ts, services/uniform-campaign.service.ts thì sửa bảng này cho khớp.
// 20/11/2026 (HC): bỏ email nhắc HC mốc 7 ngày; hạn xác nhận nhận hàng 12 ngày; kế hoạch nhắc từ 5 ngày trước hạn.
const REMINDER_BLOCKS: GuideBlock[] = [
  { kind: "h", text: "Cấp cho người mới / lên chính thức" },
  {
    kind: "table",
    head: ["Khi nào", "Email", "Ai nhận"],
    rows: [
      ["Trong vòng 1 giờ sau khi Tuyển dụng nhập người mới trên Workday (07:00–18:00)", "Báo có người mới cần cấp đồng phục", "Thư ký"],
      ["Sáng **thứ Hai** (07:00), mỗi tuần", "Danh sách người vừa lên chính thức còn áo chưa nhận", "Thư ký"],
      ["**3 ngày làm việc** sau ngày người mới lên app / ngày chính thức, chưa gửi yêu cầu (08:00)", "Nhắc tạo yêu cầu — **01 lần**", "Thư ký"],
    ],
  },
  { kind: "h", text: "Sau khi gửi yêu cầu" },
  {
    kind: "table",
    head: ["Khi nào", "Việc xảy ra", "Ai nhận"],
    rows: [
      ["Thư ký gửi yêu cầu", "Email báo có yêu cầu mới — **1 lần**, không nhắc lại", "P.HC"],
      ["P.HC gửi hàng (thường **thứ Tư hoặc thứ Năm**)", "Email báo ngày gửi, mã OM", "Thư ký"],
      ["**Ngày thứ 13** kể từ ngày gửi hàng, chưa xác nhận đã nhận", "Email nhắc lần 1", "Thư ký"],
      ["**Ngày thứ 14**, vẫn chưa xác nhận", "Email nhắc lần 2", "Thư ký"],
      ["Hết ngày 14 vẫn chưa xác nhận", "Hệ thống **tự xác nhận nhận đủ hàng**, đóng yêu cầu, email báo Thư ký, Chỉ huy trưởng, P.HC", "—"],
      ["**3 ngày** sau khi xác nhận đã nhận", "Hết hạn yêu cầu đổi size", "—"],
    ],
  },
  { kind: "h", text: "Kế hoạch đồng phục khác" },
  {
    kind: "table",
    head: ["Khi nào", "Việc xảy ra", "Ai nhận"],
    rows: [
      ["P.HC mở kế hoạch", "Email mời đăng ký size", "Thư ký"],
      ["Từ **5 ngày trước hạn** tới ngày hết hạn (08:00 mỗi sáng), đơn vị chưa gửi danh sách", "Email nhắc gửi danh sách, **mỗi ngày**", "Thư ký"],
      ["**2 ngày cuối** (hôm trước hạn và ngày hết hạn)", "Email nhắc như trên, **CC** thêm", "Trưởng phòng ban / Chỉ huy trưởng"],
      ["P.HC mở rà soát trước khi gửi hàng", "Email **Kiểm tra lại danh sách áo**", "Thư ký"],
      ["P.HC phân bổ hàng", "Email báo kèm mã OM", "Thư ký"],
      ["**7 ngày** sau khi phân bổ, thư ký chưa bấm", "Hệ thống tự xác nhận đã nhận hàng", "—"],
    ],
  },
  {
    kind: "tip",
    items: [
      "**Ngày làm việc** là thứ Hai đến thứ Bảy, không tính Chủ nhật. Mốc 3 ngày đếm từ hôm sau: người mới lên app thứ Hai thì thứ Năm nhắc.",
      "Mỗi người chỉ được nhắc một lần ở mỗi mốc. Yêu cầu còn **Nháp** (chưa bấm gửi P.HC) vẫn bị tính là chưa gửi.",
      "Người đã nhận đủ áo của đợt đó (kể cả cấp trước khi có app, đã nhập từ file của P.HC) thì không bị nhắc.",
    ],
  },
];

// Trạng thái yêu cầu — câu chữ theo bản HC sửa (20/11/2026); nhãn giữ đúng như trên app.
const STATUS_TABLE: GuideBlock = {
  kind: "table",
  head: ["Trạng thái", "Diễn giải tiến độ cấp phát"],
  rows: [
    ["Nháp", "Thư ký soạn, lưu — chưa gửi đến P. Hành chính"],
    ["Chờ xử lý", "Đã gửi đến P. Hành chính, đang chờ xử lý"],
    ["Đang vận chuyển", "P.HC đã gửi hàng. Thư ký vào lại yêu cầu xem mã OM, ngày vận chuyển và chờ nhận hàng"],
    ["Đã đóng", "Thư ký đã xác nhận nhận đủ hàng (hoặc hệ thống tự xác nhận sau ngày 14). Yêu cầu đóng"],
    ["Chờ đổi size", "Thư ký đã tạo yêu cầu đổi size, đang chờ P.HC gửi áo theo size mới. Nhận áo size mới, xác nhận ⇒ lại **Đã đóng**"],
    ["Trả hàng", "Thư ký đã tạo yêu cầu hoàn trả áo, đang chờ P.HC xác nhận đã nhận lại áo"],
    ["Hoàn tất trả hàng", "P.HC đã xác nhận nhận lại áo hoàn trả"],
    ["Đã huỷ", "Yêu cầu đã huỷ, không cấp tiếp"],
  ],
};

// Ảnh chụp màn hình thật do P.HC cắt (file Word "HUONG DAN APP DONG PHUC" HC sửa câu chữ, 18/11/2026).
const IMG = (name: string, alt: string): GuideImg => ({ src: `/uniform-guide/thu-ky-${name}.png`, alt });

const SECRETARY: RoleGuide = {
  key: "secretary",
  label: "Thư ký",
  title: "Hướng dẫn tạo yêu cầu cấp phát đồng phục onboard / pass thử việc",
  summary: "Dành cho Thư ký phòng ban / công trường: đề xuất cấp đồng phục cho nhân viên mình phụ trách và xác nhận khi nhận hàng.",
  flow: [
    { title: "Tìm chọn nhân viên", sub: "Nhân viên cần cấp đồng phục" },
    { title: "Tạo yêu cầu cấp phát", sub: "Chọn size, gửi P. Hành chính" },
    { title: "P.HC phản hồi gửi hàng", sub: "Tiến độ: Đang vận chuyển" },
    { title: "Xác nhận nhận hàng", sub: "Đóng yêu cầu" },
    { title: "Hỗ trợ khác", sub: "Tiến độ, huỷ, đổi size, trả / chuyển áo" },
  ],
  sections: [
    {
      id: "man-hinh",
      title: "Bước 1: Tìm chọn nhân viên cần cấp đồng phục",
      go: "/uniform",
      main: true,
      blocks: [
        { kind: "p", text: "Giao diện chính: chọn module **Yêu cầu đồng phục onboard / pass thử việc**. Màn hình chia làm 02 khung:" },
        {
          kind: "steps",
          items: [
            {
              text: "**Khung trên — Thông tin CBNV cần cấp phát**: nhân viên mới onboard và nhân viên pass thử việc thuộc phòng ban / dự án bạn phụ trách. Lọc nhanh bằng nút **Tất cả / Thử việc / Chính thức**.",
              img: IMG("man-hinh-chinh", "Màn hình chính: khung Thông tin CBNV cần cấp phát và khung Yêu cầu đã tạo"),
            },
            "**Khung dưới — Yêu cầu đã tạo**: những yêu cầu sau khi khởi tạo và gửi đến P. Hành chính hiện ở đây với trạng thái cụ thể. Lọc theo trạng thái, năm tài chính; tìm theo mã yêu cầu hoặc tên nhân viên.",
          ],
        },
        {
          kind: "list",
          items: [
            "Dữ liệu được **tự động cập nhật theo hệ thống Workday**. Bạn không cần tự tìm hay nhập nhân sự.",
            "Khi app cập nhật nhân viên onboard / pass thử việc mới từ Workday về, hệ thống **gửi email** báo bạn cần tạo yêu cầu cấp phát bộ welcome kit hoặc đồng phục theo định mức.",
            "Sau **03 ngày làm việc** mà bạn chưa tạo yêu cầu gửi P. Hành chính, hệ thống **gửi email nhắc 01 lần**.",
          ],
        },
        {
          kind: "tip",
          items: [
            "Ô **Tra nhân viên** ở đầu trang cho xem nhanh hồ sơ đồng phục của một người: định mức, đã nhận, còn được nhận và lịch sử từng đợt.",
            "Người mới bị **huỷ hồ sơ tuyển** trên Workday (không đến nhận việc) mà đã có trong yêu cầu: trang yêu cầu hiện khung đỏ **Hồ sơ tuyển đã huỷ trên Workday** — P. Hành chính sẽ không gửi hàng và xoá người đó khỏi yêu cầu.",
          ],
        },
      ],
    },
    {
      id: "tao-tu-danh-sach",
      title: "Bước 2: Tạo yêu cầu cấp phát đồng phục",
      go: "/uniform",
      main: true,
      blocks: [
        { kind: "h", text: "Tạo yêu cầu cho 01 người" },
        {
          kind: "steps",
          items: [
            {
              text: "Bấm [Tạo yêu cầu] ở bên phải dòng thông tin họ tên nhân viên cần cấp đồng phục.",
              img: IMG("tao-1-nguoi", "Nút Tạo yêu cầu ở cuối dòng nhân viên"),
            },
          ],
        },
        { kind: "h", text: "Tạo yêu cầu cho nhiều người" },
        {
          kind: "steps",
          items: [
            {
              text: "Chọn những nhân viên cần cấp phát đồng phục / welcome kit, rồi bấm [Tạo yêu cầu (N người đã chọn)].",
              img: IMG("chon-nhieu-nguoi", "Tick nhiều nhân viên rồi bấm Tạo yêu cầu (2 người đã chọn)"),
            },
            {
              text: "Chọn **size** áo phù hợp (biểu tượng lấp lánh cạnh ô size = size đã nhận lần trước). Chọn đầy đủ thông tin cần thiết thì bấm [Thêm vào danh sách] để hệ thống ghi nhận.",
              img: IMG("chon-size", "Mỗi nhân viên một thẻ: đã nhận bên trái, cần cấp và chọn size bên phải"),
            },
            {
              text: "Kiểm tra khung **Danh sách yêu cầu** bên phải: bấm [Lưu nháp] để lưu lại thông tin; bấm biểu tượng thùng rác để xoá dữ liệu vừa chọn; bấm [Gửi cho HC] để chính thức gửi yêu cầu đề nghị cấp phát.",
              img: IMG("danh-sach-gui", "Khung Danh sách yêu cầu với nút Lưu nháp và Gửi cho HC"),
            },
            { text: "Hộp xác nhận hiện bảng nhân viên, loại áo, size, số lượng. Soát lại rồi bấm [Gửi cho P.HC].", shot: "confirm-send" },
          ],
        },
        { kind: "h", text: "Xem lịch sử cấp phát của nhân viên" },
        { kind: "p", text: "Bấm [Mở bảng đầy đủ] tại tên nhân viên cần xem lịch sử cấp phát. Màn hình hiện dữ liệu liên quan: loại áo, size, định mức, đã cấp, thư ký đã nhận từng đợt." },
        { kind: "img", ...IMG("mo-bang-day-du", "Nút Mở bảng đầy đủ trên thẻ nhân viên") },
        { kind: "img", ...IMG("lich-su-cap-phat", "Bảng lịch sử đã nhận của nhân viên") },
      ],
    },
    {
      id: "xac-nhan",
      title: "Bước 3 & 4: P.HC gửi hàng — thư ký xác nhận nhận hàng, đóng yêu cầu",
      go: "/uniform",
      main: true,
      blocks: [
        { kind: "h", text: "Bước 3: P. Hành chính phản hồi thông tin gửi hàng" },
        { kind: "p", text: "P.HC tổng hợp và gửi hàng vào **thứ Tư hoặc thứ Năm** hằng tuần. Gửi hàng xong, bạn nhận email có ngày gửi, mã OM; tiến độ yêu cầu hiện **Đang vận chuyển**." },
        { kind: "h", text: "Bước 4: Thư ký xác nhận nhận hàng, đóng yêu cầu" },
        {
          kind: "steps",
          items: [
            "Ở khung **Yêu cầu đã tạo**, bấm mã của yêu cầu **Đang vận chuyển** để mở. Cột **Giao hàng** có ngày gửi và mã OM.",
            { text: "Bấm [Xác nhận đã nhận (N)].", shot: "detail-receive" },
            { text: "Kiểm tra bảng nhân viên, loại áo, size, số lượng rồi bấm [Xác nhận đã nhận N dòng]. Yêu cầu được **đóng** ngay sau khi bạn xác nhận.", shot: "receive-dialog" },
          ],
        },
        {
          kind: "table",
          head: ["Mốc (tính từ ngày P.HC gửi hàng)", "Việc xảy ra"],
          rows: [
            ["Trong vòng **12 ngày**", "Thư ký mở lại yêu cầu, kiểm tra rồi bấm [Xác nhận đã nhận N dòng]"],
            ["**Ngày thứ 13** — chưa xác nhận", "Hệ thống gửi email nhắc"],
            ["**Ngày thứ 14** — vẫn chưa", "Hệ thống gửi email nhắc tiếp"],
            ["Hết ngày 14 vẫn chưa xác nhận", "Hệ thống **tự xác nhận nhận đủ hàng**, đóng yêu cầu và gửi email báo Thư ký, Chỉ huy trưởng, P. Hành chính"],
          ],
        },
        {
          kind: "list",
          items: [
            "Chỉ người phụ trách yêu cầu mới bấm được nút xác nhận.",
            "Cột **Số lượng cấp phát**: \"Cấp x/y\" — đã cấp x trên y món đã đăng ký. Xanh là đã cấp đủ, cam là còn thiếu (đang giao hoặc P.HC chốt bớt).",
            "P.HC chốt bớt số lượng thì có link **Còn N cấp sau** — bấm khi cần tạo yêu cầu cho phần còn lại.",
          ],
        },
      ],
    },
    {
      id: "tien-do",
      title: "Hỗ trợ khác: Diễn giải các tiến độ của yêu cầu",
      blocks: [STATUS_TABLE],
    },
    {
      id: "huy",
      title: "Hỗ trợ khác: Huỷ yêu cầu đã tạo",
      blocks: [
        {
          kind: "p",
          text: "Huỷ **cả yêu cầu** bằng nút [Huỷ tất cả] trên đầu trang, hoặc huỷ **riêng một người** bằng nút [Huỷ người này] ở phần của người đó (yêu cầu có từ 2 người). Lúc nào cũng phải ghi lý do.",
        },
        {
          kind: "table",
          head: ["Trạng thái yêu cầu", "Diễn giải", "Thao tác thực hiện"],
          rows: [
            ["**Nháp**", "Thư ký đang lưu nháp, chưa gửi đến P. Hành chính.", "Thư ký huỷ được. Mở yêu cầu → [Huỷ tất cả]."],
            ["**Chờ xử lý**", "Đã gửi đến P. Hành chính, đang chờ P.HC phản hồi thời gian gửi hàng (chưa có mã OM, ngày gửi).", "Thư ký huỷ được. Mở yêu cầu → [Huỷ tất cả] → ghi lý do → [Huỷ]. P.HC nhận email báo."],
            ["**Đang vận chuyển**", "Hàng đang trên đường chuyển phát.", "Thư ký **KHÔNG huỷ được**. Nhận hàng, xác nhận đã nhận rồi hoàn trả áo: mở lại yêu cầu → [Chuyển giao / trả kho] → chọn **Trả về kho P.HC** → nhập mã OM, ngày gửi hàng → [Xác nhận]. P.HC nhận đủ hàng hoàn trả sẽ xác nhận, yêu cầu đóng."],
          ],
        },
      ],
    },
    {
      id: "doi-size",
      title: "Hỗ trợ khác: Đổi size",
      go: "/uniform",
      blocks: [
        { kind: "p", text: "Đã cấp phát áo theo size yêu cầu nhưng muốn đổi lại áo theo size khác." },
        {
          kind: "table",
          head: ["Tiêu chí", "Phải đáp ứng đủ"],
          rows: [
            ["**Yêu cầu**", "Yêu cầu cấp phát phải được **xác nhận nhận đủ hàng** và đã đóng. Tạo yêu cầu đổi size trong **03 ngày** kể từ ngày yêu cầu được đóng; sau thời gian này yêu cầu đổi size không được tiếp nhận."],
            ["**Áo**", "Áo chưa mặc: chưa giặt, chưa rách, còn mới nguyên vẹn. Xếp lại gọn gàng vào bao đựng áo có sẵn."],
          ],
        },
        {
          kind: "steps",
          items: [
            { text: "Mở yêu cầu, bấm [Yêu cầu đổi size].", shot: "detail-exchange" },
            { text: "Tick người cần đổi, chọn size mới ở cột **Đổi sang**, chọn hoặc ghi lý do.", shot: "exchange-dialog" },
            "Tick ô xác nhận áo chưa giặt, chưa rách; nhập **mã OM**, **ngày gửi hàng** về; bấm [Gửi yêu cầu đổi size].",
            "Sau khi nhận được áo cần đổi, P. Hành chính gửi áo đúng size theo yêu cầu. Nhận áo size mới thì xác nhận đã nhận hàng để đóng yêu cầu.",
          ],
        },
        { kind: "tip", items: ["Áo hỏng, rách do sử dụng thì không đổi size — xem mục **Áo hỏng, mất hoặc cần cấp thêm**.", "Quá 3 ngày mà áo còn mới nhưng sai size: liên hệ P.HC — P.HC đổi ngoài hạn khi có lý do chính đáng."] },
      ],
    },
    {
      id: "tra-kho",
      title: "Hỗ trợ khác: Hoàn trả áo (chưa sử dụng) của CBNV đã nghỉ việc",
      go: "/uniform",
      blocks: [
        {
          kind: "table",
          head: ["Tiêu chí", "Thao tác thực hiện trả kho"],
          rows: [
            [
              "Yêu cầu cấp phát áo cho nhân viên trước đó ở trạng thái **Đã đóng** — Thư ký đã xác nhận nhận đủ áo.\nÁo chưa mặc, còn mới nguyên vẹn, còn tag.\nCBNV đã nghỉ việc hoặc có thông tin nghỉ việc trên Workday.",
              "Mở yêu cầu liên quan, bấm [Chuyển giao / trả kho] → tick nhân viên, nhập số lượng thực tế hoàn trả → ở cột **Xử lý** chọn **Trả về kho P.HC** → nhập mã OM, ngày gửi hàng về → [Xác nhận].",
            ],
          ],
        },
        {
          kind: "list",
          items: [
            "Yêu cầu hiện trạng thái **Trả hàng**. P. Hành chính nhận đủ hàng hoàn trả thì xác nhận ⇒ **Hoàn tất trả hàng**, bạn nhận email kết quả. Hệ thống cập nhật dữ liệu đầy đủ.",
            "Chưa xác nhận đã nhận thì nút [Chuyển giao / trả kho] chưa hiện.",
            "Chưa có người nhận và chưa trả ngay: chọn **Giữ lại, chưa có người nhận** — món hiện ở khung **Đồ đang giữ** để chuyển / trả sau.",
          ],
        },
      ],
    },
    {
      id: "chuyen-giao",
      title: "Hỗ trợ khác: Chuyển áo của CBNV đã nghỉ việc cho nhân viên khác",
      go: "/uniform",
      blocks: [
        { kind: "p", text: "Áo chưa qua sử dụng của người nghỉ, chuyển cho nhân viên khác **mới onboard hoặc mới pass thử việc** tại dự án." },
        {
          kind: "table",
          head: ["Tiêu chí", "Thao tác thực hiện chuyển giao áo", "Lưu ý khác"],
          rows: [
            [
              "Yêu cầu cấp phát áo cho nhân viên trước đó ở trạng thái **Đã đóng** — lần cấp phát đầu tiên đã hoàn tất.\nÁo chưa mặc, còn mới nguyên vẹn.",
              "Mở yêu cầu liên quan, bấm [Chuyển giao / trả kho] → tick nhân viên, nhập số lượng thực tế chuyển giao → ở cột **Xử lý** chọn **Chuyển cho người khác** và chọn người nhận → [Xác nhận].",
              "Số áo chuyển giao **bằng** số người mới cần được cấp ⇒ cấp phát cho người mới đã hoàn tất.\nSố áo chuyển giao **ít hơn** ⇒ chưa đủ, thư ký tạo tiếp yêu cầu cho số áo còn lại gửi P. Hành chính.",
            ],
          ],
        },
        {
          kind: "list",
          items: [
            "Xong ngay, không chờ P.HC duyệt. Hệ thống ghi nhận **2 chiều**: người nghỉ có dòng **chuyển cho B**, người nhận có dòng **Nhận chuyển giao từ A**, đúng số lượng bạn khởi tạo.",
            "Người nhận đã có yêu cầu **chờ cấp cùng món** thì yêu cầu đó **tự giảm** đúng số vừa nhận. Không chuyển vượt định mức người nhận — hệ thống chặn.",
            "Mã OM và ngày gửi hiện ở cột **Giao hàng** — cả bạn và P.HC đều thấy.",
          ],
        },
      ],
    },
    {
      id: "cap-them",
      title: "Hỗ trợ khác: Áo hỏng, mất hoặc cần cấp thêm",
      blocks: [
        {
          kind: "p",
          text: "Không tạo yêu cầu trên hệ thống. Gửi P. Hành chính (mail hoặc Teams) lý do kèm ảnh — P.HC cấp ở mục Cấp phát sinh. Phần này không tính vào định mức của nhân viên.",
        },
      ],
    },
    {
      id: "thoi-han",
      title: "Thời hạn và email nhắc",
      blocks: REMINDER_BLOCKS,
    },
    // ─── Kế hoạch đồng phục khác — 5 bước theo bản HC sửa (20/11/2026) ───────────────────────────────
    {
      id: "cd-chon-du-an",
      part: "campaign",
      main: true,
      title: "Bước 1: Lọc / chọn tên dự án phụ trách",
      go: "/uniform/campaigns",
      blocks: [
        {
          kind: "steps",
          items: [
            { text: "P.HC mở kế hoạch thì bạn nhận email **[Đăng ký áo] Mời đăng ký size** kèm hạn. Bấm [Mở trang đăng ký] trong email để vào thẳng danh sách của đơn vị.", shot: "cd-sec-mail" },
            { text: "Hoặc vào **Kế hoạch đồng phục khác**: dòng kế hoạch hiện đơn vị của bạn, trạng thái **Đang chọn size** và số ngày còn lại. Bấm [Đăng ký size].", shot: "cd-sec-list" },
            "Phụ trách **01 dự án**: danh sách CBNV liên quan hiện sẵn. Phụ trách **nhiều dự án**: chọn tên dự án ở ô **Tất cả công trường** phía trên danh sách để hiện CBNV của dự án đó.",
          ],
        },
      ],
    },
    {
      id: "chien-dich",
      part: "campaign",
      main: true,
      title: "Bước 2: Đăng ký size áo",
      go: "/uniform/campaigns",
      blocks: [
        {
          kind: "steps",
          items: [
            { text: "Tham khảo **mẫu áo và thông số size** ở khung bên phải, bấm [Xem] để mở. Giữa hai size thì chọn size lớn hơn.", shot: "cd-sec-files" },
            { text: "Form áo tự theo giới tính Workday, ai muốn mặc form kia thì bấm đổi. Bấm vào size để chọn, bấm lại để bỏ. Hệ thống tự lưu.", shot: "cd-reg-size" },
            "Người không nhận (nghỉ việc, nghỉ thai sản, thực tế **không thuộc** đơn vị phụ trách…): bấm [Không nhận]. Chọn nhầm thì bấm [Cho nhận lại].",
            "CBNV thực tế thuộc đơn vị bạn nhưng chưa có trên danh sách: bấm [+ Thêm người] và tìm tên.",
            "Ai cần nhiều hơn 1 cái (nếu P.HC cho phép): bấm [+ Xin thêm], chọn số cái, ghi lý do. P.HC đồng ý khi chốt.",
            { text: "Xong cả danh sách thì bấm [Gửi P.HC], soát bảng số áo, nhập **thông tin người nhận hàng** (họ tên, số điện thoại, địa chỉ) rồi xác nhận. Cần sửa thì bấm [Rút lại để sửa] khi P.HC chưa chốt và còn hạn.", shot: "cd-submit" },
          ],
        },
        {
          kind: "warn",
          title: "Email nhắc trước hạn",
          items: [
            "Từ **5 ngày trước hạn**, nếu chưa gửi danh sách, hệ thống gửi email nhắc **mỗi sáng** tới ngày hết hạn.",
            "**2 ngày cuối** (hôm trước hạn và ngày hết hạn), email nhắc **CC Trưởng phòng ban / Chỉ huy trưởng**.",
          ],
        },
        { kind: "tip", title: "Khi P.HC trả lại / quá hạn", items: ["P.HC trả lại: lý do hiện đầu trang, sửa xong bấm [Gửi P.HC lại].", "Quá hạn mà chưa gửi: danh sách khoá, liên hệ P.HC để mở lại nếu còn kịp."] },
      ],
    },
    {
      id: "cd-cho-hc",
      part: "campaign",
      main: true,
      title: "Bước 3: P. Hành chính tổng hợp danh sách và đặt hàng",
      go: "/uniform/campaigns",
      blocks: [
        { kind: "p", text: "Bước này **P.HC làm**, bạn không cần thao tác — chỉ theo dõi thanh tiến trình ở đầu trang đơn vị:" },
        {
          kind: "flow",
          items: [
            { title: "Gửi danh sách size", sub: "Thư ký" },
            { title: "Chốt danh sách", sub: "P.HC kiểm tra, chốt" },
            { title: "Đang vận chuyển", sub: "P.HC đặt NCC, gửi về đơn vị" },
            { title: "Nhận hàng", sub: "Thư ký xác nhận" },
          ],
        },
        {
          kind: "list",
          items: [
            "P.HC chốt danh sách ⇒ trạng thái **P.HC đã chốt**, bạn nhận email báo.",
            "P.HC trả lại ⇒ bạn nhận email kèm lý do, sửa rồi bấm [Gửi P.HC lại].",
          ],
        },
      ],
    },
    {
      id: "cd-ra-soat",
      part: "campaign",
      main: true,
      title: "Bước 4: Rà soát, cập nhật lại dữ liệu đăng ký trước khi P.HC gửi hàng",
      go: "/uniform/campaigns",
      blocks: [
        { kind: "p", text: "Trước khi gửi hàng, P.HC **mở rà soát** để thư ký đối chiếu nhân sự luân chuyển dự án, nghỉ việc, người mới… Bạn nhận email **[Đăng ký áo] Kiểm tra lại danh sách áo** kèm hạn rà soát." },
        {
          kind: "steps",
          items: [
            "Mở trang đơn vị (từ email hoặc **Kế hoạch đồng phục khác**). Phụ trách nhiều dự án thì chọn dự án ở ô **Tất cả công trường** như Bước 1.",
            "Kiểu xem **So sánh rà soát** mở sẵn. Đầu bảng ghi **nơi đăng ký** và **thư ký** đã đăng ký. Mỗi người: **Size đã đăng ký · Thay đổi · Kết quả**.",
            "Người có thay đổi được xếp lên đầu: **Thay đổi trong lần rà soát này** (nền vàng) → **Đã thay đổi ở các lần trước** → **Không thay đổi** (thu gọn, bấm [Xem] để mở).",
            "Thay đổi theo Workday (nghỉ việc, chuyển công trường) **app tự cập nhật mỗi sáng** — bạn không phải nhập. Ai đã nghỉ / chuyển đi mà Workday chưa có: bấm [Báo nghỉ / chuyển đi] ở dòng người đó.",
            "**Người mới vào** đơn vị: bấm **Chọn size** ở dòng của họ.",
            "Kiểu xem **Danh sách size** (sau khi gửi hàng đổi tên **Danh sách nhận hàng**): cột **Ghi chú** ghi rõ thay đổi của từng người — ví dụ **Chuyển đến** · Từ Dự án A · Workday 20/11/2026; **Mới vào** · Workday · ngày vào làm.",
            "Bấm [Xác nhận đã rà soát]. Hộp xác nhận hiện sẵn **thông tin người nhận hàng** — kiểm tra, nhập lại địa chỉ thực tế (sau sáp nhập) của dự án nhận hàng nếu cần, rồi xác nhận.",
          ],
        },
        {
          kind: "table",
          head: ["Kết quả", "Nghĩa là"],
          rows: [
            ["Vẫn cấp", "Người đó vẫn nhận áo ở đơn vị bạn"],
            ["Không cấp", "Nghỉ việc hoặc không nhận — size đã đăng ký vẫn hiện để đối chiếu"],
            ["Không còn phụ trách", "Nhân viên đã chuyển sang đơn vị khác — thư ký nơi mới nhận người này kèm size cũ; dòng vẫn hiện ở đơn vị cũ để đối chiếu"],
            ["Cấp ở đơn vị khác", "Chuyển sang đơn vị khác trong kế hoạch — size đi theo người"],
            ["Chưa chọn size", "Người mới — chọn size thì mới được cấp"],
          ],
        },
        { kind: "tip", items: [
          "Thư ký phụ trách hiện tại chưa đúng (ví dụ người mới phụ trách dự án): báo P.HC để gán lại thư ký ở Thiết lập › Phân quyền.",
          "Một công trường có hai cách viết (dữ liệu cũ \"Champarama Resort & spa\" và Workday \"UNC|CHAMPARAMA RESORT & SPA\") được gộp thành **một nhóm** theo tên Workday, đúng pháp nhân CTD / UNC của từng người.",
        ] },
      ],
    },
    {
      id: "cd-nhan-hang",
      part: "campaign",
      main: true,
      title: "Bước 5: Nhận hàng, xác nhận đã nhận hàng",
      go: "/uniform/campaigns",
      blocks: [
        {
          kind: "steps",
          items: [
            { text: "P.HC phân bổ hàng thì bạn nhận email kèm mã OM, **bảng số áo theo size** và **file Excel danh sách nhận hàng** (từng người, size, cột Đã nhận / Ký nhận). **Công trường: nhà cung cấp giao thẳng đến công trường** theo người nhận / địa chỉ bạn nhập; khối văn phòng nhận từ P.HC.", shot: "cd-receive" },
            "Hàng tới: đếm theo size cho khớp bảng trong email, rồi phát và cho từng người ký theo **Danh sách nhận hàng** (mở kế hoạch, bảng ngay dưới khung Nhận hàng; hoặc bấm [Tải danh sách nhận hàng] để in).",
            { text: "Nhận hàng xong bấm [Xác nhận đã nhận hàng], chụp hoặc chọn **ảnh Biên bản giao nhận** (bắt buộc, ít nhất 1 ảnh) rồi xác nhận. P.HC nhận email báo ngay.", shot: "cd-receipt" },
            "[Chụp ảnh]: trên **điện thoại** mở thẳng camera sau; trên **máy tính** mở **webcam** ngay trong hộp — lần đầu trình duyệt hỏi quyền camera, bấm **Cho phép** → [Chụp] → [Dùng ảnh này] (mờ thì [Chụp lại]). Máy không có camera thì dùng [Chọn ảnh có sẵn].",
            "Áo không vừa, thiếu hoặc lỗi may: sau khi xác nhận, bấm [Báo vấn đề], chọn người và size cần đổi. Khung trạng thái ghi **Bạn cần** / **Đang chờ P.HC**; P.HC xử lý hết thì khung tự về Đã nhận hàng.",
            "Có người nghỉ việc, không nhận hoặc chuyển đơn vị: bấm [Trả hàng về P.HC], tick người, chọn lý do, gửi phiếu trả CDT-…. Gửi áo (còn mới, chưa giặt) về P.HC kèm mã phiếu.",
            "Không bấm gì sau **7 ngày** thì hệ thống tự xác nhận đã nhận hàng; bạn bổ sung ảnh biên bản sau bằng nút [Bổ sung chứng từ].",
          ],
        },
      ],
    },
    {
      id: "cd-dac-biet",
      part: "campaign",
      title: "Đề nghị cấp đặc biệt (lãnh đạo, người ngoài danh sách)",
      go: "/uniform/campaigns",
      blocks: [
        { kind: "p", text: "Sau khi hàng về, ai cần áo kế hoạch mà không có trong danh sách đăng ký (lãnh đạo mới về, người chưa đăng ký…) thì bạn đề nghị P.HC cấp từ **tồn dư** — không gọi điện, nhắn tin riêng." },
        {
          kind: "steps",
          items: [
            "Mở đơn vị của bạn trong kế hoạch, bấm [+ Đề nghị cấp đặc biệt]. Nút chỉ hiện khi **hàng NCC đã về P.HC** (kế hoạch có tồn) — không cần chờ đơn vị bạn nhận lô của mình.",
            "Chọn người (tra Workday; người ngoài Workday thì gõ tên), size, số lượng và ghi **lý do / người duyệt** (bắt buộc). Size đã hết hiện chữ **Hết**, không chọn được — chọn size khác.",
            "P.HC **duyệt** (có thể cấp size khác nếu size bạn chọn vừa hết) hoặc **từ chối** kèm lý do. Bạn nhận email cả hai trường hợp. Khi P.HC chưa xử lý, bạn [Rút lại] được.",
            "Áo về: phát cho người nhận, cho ký giấy, bấm [Xác nhận đã nhận] và chụp **ảnh chứng từ ký nhận** (bắt buộc).",
          ],
        },
        { kind: "tip", title: "P.HC tự cấp cho người ở đơn vị bạn", items: [
          "P.HC cũng có thể tự cấp đặc biệt rồi gửi qua bạn. Bạn nhận email, việc hiện ở **Việc cần làm hôm nay** — xác nhận kèm ảnh ký nhận như trên.",
          "Ở **Kế hoạch đồng phục khác**, kế hoạch có áo chờ bạn xác nhận hiện nhãn tím **N áo cấp đặc biệt chờ bạn xác nhận →** — bấm để mở thẳng trang Cấp đặc biệt.",
        ] },
      ],
    },
  ],
  campaign: {
    title: "Hướng dẫn kế hoạch đồng phục khác",
    summary: "Áo kỷ niệm, áo ATLĐ… cấp một lần: P.HC mở kế hoạch, bạn chọn form và size cho người của đơn vị mình. Không tính vào định mức.",
    flow: [
      { title: "Chọn dự án phụ trách", sub: "Lọc / chọn tên dự án" },
      { title: "Đăng ký size áo", sub: "Từng người, rồi Gửi P.HC" },
      { title: "P.HC tổng hợp, đặt hàng", sub: "Bạn chỉ theo dõi" },
      { title: "Rà soát trước khi nhận hàng", sub: "Đối chiếu thay đổi nhân sự" },
      { title: "Nhận hàng", sub: "Xác nhận + ảnh biên bản" },
    ],
  },
  faq: [
    { q: "Tìm nhân viên bằng email không ra?", a: "Một số nhân viên chưa có email trên Workday. Gõ họ tên hoặc mã nhân viên." },
    {
      q: "Nhân viên mới không có trong danh sách cần cấp?",
      a: "Danh sách lấy từ Workday theo phạm vi của bạn. Người thuộc đơn vị chưa gán cho bạn sẽ không hiện — nhờ P.HC kiểm tra phạm vi hoặc tạo yêu cầu giùm. Cấp hàng loạt (áo mới, đổi mẫu) đi theo Kế hoạch đồng phục khác.",
    },
    { q: "Muốn sửa yêu cầu đã gửi?", a: "Không sửa được. P.HC chưa gửi hàng thì huỷ (cả yêu cầu hoặc riêng một người) rồi tạo lại; P.HC đã gửi hàng thì không huỷ được — nhận hàng rồi đổi size hoặc chuyển giao / trả kho." },
    { q: "Quên bấm Xác nhận đã nhận?", a: "Ngày thứ 13 và 14 kể từ ngày gửi hàng có email nhắc; hết ngày 14 hệ thống tự xác nhận và đóng yêu cầu." },
    { q: "Nhân viên chuyển công ty (Coteccons ↔ Unicons)?", a: "Hệ thống tự nhận ra theo Workday: tính chính thức, cấp đủ định mức của công ty mới từ ngày chuyển — đồ đã nhận ở công ty cũ không trừ, lịch sử vẫn giữ. Người đó hiện ở danh sách cần cấp như người vừa lên chính thức; hồ sơ ghi \"Chuyển công ty — cấp định mức mới\"." },
    { q: "Không thấy menu Đồng phục?", a: "Liên hệ Hành chính để được gán quyền và phạm vi phụ trách." },
  ],
};

// ─── HÀNH CHÍNH — viết gọn, nhiều thẻ / luồng hình (HC 20/11/2026: "show sao sinh động, đừng nhiều chữ") ─────
const HC: RoleGuide = {
  key: "hc",
  label: "Hành chính",
  summary: "Chốt số lượng, gửi hàng, quản lý kho và thiết lập module đồng phục.",
  flow: [
    { title: "Kiểm tra số lượng", sub: "Chốt số thực cấp" },
    { title: "Cập nhật cấp phát", sub: "Thứ 4 / 5: ngày gửi, mã OM" },
    { title: "Thư ký xác nhận", sub: "Trong 12 ngày từ ngày gửi" },
    { title: "Đã đóng", sub: "Hoặc P.HC đóng thay khi cần" },
  ],
  sections: [
    {
      id: "lich-lam-viec",
      title: "Lịch làm việc & email",
      blocks: [
        {
          kind: "cards",
          items: [
            { icon: "calendar", tone: "teal", title: "Thứ Tư hoặc thứ Năm", text: "Tổng hợp, xử lý các yêu cầu và cấp áo chuyển phát." },
            { icon: "mail", tone: "violet", title: "Thư ký gửi yêu cầu", text: "Hệ thống báo email cho P.HC **1 lần**." },
            { icon: "bell-off", tone: "slate", title: "Không nhắc lại", text: "Không có email nhắc P.HC. Việc trễ hiện **chấm đỏ** trên màn hình." },
            { icon: "inbox", tone: "amber", title: "Email theo việc", text: "Đổi size, trả kho, thư ký huỷ, người mới chưa có thư ký." },
          ],
        },
      ],
    },
    {
      id: "tiep-nhan",
      title: "Màn hình Yêu cầu đồng phục onboard",
      blocks: [
        { kind: "p", text: "Khung **Việc cần làm** gom việc theo tab:" },
        {
          kind: "cards",
          items: [
            { icon: "check", tone: "teal", title: "Kiểm tra số lượng", text: "Chốt số thư ký đề xuất" },
            { icon: "truck", tone: "violet", title: "Cập nhật cấp phát", text: "Ngày gửi, mã OM, trừ kho" },
            { icon: "plus", tone: "amber", title: "Cấp bổ sung", text: "Phần còn thiếu khi kho chưa đủ" },
            { icon: "swap", tone: "slate", title: "Đổi size", text: "Nhận áo cũ, gửi size mới" },
            { icon: "undo", tone: "red", title: "Trả kho / chuyển", text: "Nhận lại áo thư ký trả" },
          ],
        },
        { kind: "tip", items: ["**Chấm đỏ** = quá hạn · **chấm đỏ có vòng** = sắp tự đóng. Rê chuột lên nhãn để xem đang chờ ai. Nút [ⓘ Chú thích màu] giải thích từng màu."] },
      ],
    },
    {
      id: "chot",
      title: "Chốt số lượng",
      go: "/uniform",
      blocks: [
        { kind: "h", text: "Chốt đúng số thư ký đề xuất" },
        {
          kind: "steps",
          items: [
            { text: "Tab **Kiểm tra số lượng** → [Chốt tất cả] ở dòng công trường.", shot: "hc-approve-all" },
            { text: "Soát bảng → [Chốt N yêu cầu].", shot: "hc-approve-dialog" },
          ],
        },
        { kind: "h", text: "Chốt bớt hoặc đổi size" },
        {
          kind: "steps",
          items: [
            { text: "Bấm [Chốt] ở yêu cầu cần sửa.", shot: "hc-approve-open" },
            { text: "Sửa **SL thực cấp** hoặc **Size thực cấp**.", shot: "hc-approve-edit" },
            { text: "[Chốt N dòng] → xác nhận. Tổng bằng 0 ⇒ [Từ chối cả yêu cầu].", shot: "hc-approve-btn" },
          ],
        },
        {
          kind: "tip",
          items: [
            "Chốt **chưa trừ kho, chưa gửi email** — chỉ khi Cấp phát.",
            "Chốt bớt vì hết hàng: hiện \"Cấp 4/6\" + link **Còn 2 cấp sau** — bấm khi có hàng để cấp nốt.",
          ],
        },
      ],
    },
    {
      id: "cap-phat",
      title: "Cập nhật cấp phát",
      go: "/uniform",
      blocks: [
        { kind: "flow", items: [{ title: "Tab Cập nhật cấp phát" }, { title: "Ngày gửi + mã OM" }, { title: "[Cấp phát]", sub: "Trừ kho, email thư ký" }] },
        { kind: "h", text: "Từng yêu cầu" },
        {
          kind: "steps",
          items: [
            { text: "Bấm [Cấp] ở yêu cầu cần gửi.", shot: "hc-issue-tab" },
            { text: "Nhập **Ngày gửi hàng** và **Mã OM**.", shot: "hc-issue-fields" },
            { text: "Kiểm **Cấp đợt này** → [Cấp phát] → xác nhận.", shot: "hc-issue-btn" },
          ],
        },
        { kind: "h", text: "Nhiều yêu cầu một chuyến hàng" },
        {
          kind: "steps",
          items: [
            { text: "Tick các yêu cầu đi cùng chuyến (tick dòng công trường = chọn cả công trường).", shot: "hc-batch-tick" },
            { text: "Thanh **Cấp theo đợt** ở đáy trang: ngày gửi, mã OM → [Cấp phát đợt này].", shot: "hc-batch-bar" },
          ],
        },
        { kind: "tip", items: ["Email gửi thư ký, CC chỉ huy trưởng và người nhận áo.", "Kho không đủ: cấp trước phần đang có ⇒ yêu cầu sang **Cấp bổ sung**."] },
      ],
    },
    {
      id: "doi-size",
      title: "Đổi size",
      go: "/uniform",
      blocks: [
        {
          kind: "steps",
          items: [
            { text: "Tab **Đổi size** → [Đổi size →].", shot: "hc-exchange-tab" },
            { text: "Nhận được áo cũ: [Nhận lại áo cũ & gửi size mới]. Kho tự cộng áo cũ, trừ áo mới.", shot: "hc-exchange-panel" },
            "Hết size: [Không đổi được] + lý do.",
          ],
        },
        { kind: "tip", items: ["Quá hạn 3 ngày mà áo còn mới: mở yêu cầu → [Đổi size ngoài hạn] + lý do."] },
      ],
    },
    {
      id: "tra-kho",
      title: "Trả kho / chuyển giao",
      go: "/uniform",
      blocks: [
        {
          kind: "cards",
          items: [
            { icon: "users", tone: "teal", title: "Chuyển cho người khác", text: "Thư ký tự làm, xong ngay — P.HC **không cần duyệt**." },
            { icon: "undo", tone: "amber", title: "Trả về kho", text: "Thư ký báo ⇒ P.HC nhận email, xử lý ở tab **Trả kho / chuyển**." },
            { icon: "package", tone: "slate", title: "Đồ đang giữ", text: "Đồ thư ký giữ, chưa có người nhận — để nhắc thư ký." },
          ],
        },
        {
          kind: "steps",
          items: [
            "Bấm [Xem & xử lý →]: người trả, món, size, lý do, tồn kho.",
            "Đủ số, chưa giặt, còn tag ⇒ [Đã nhận lại — nhập kho] (tự lập phiếu **PNL**). Không đạt ⇒ [Từ chối] + lý do.",
          ],
        },
      ],
    },
    {
      id: "dong-huy",
      title: "Đóng hoặc huỷ yêu cầu",
      blocks: [
        {
          kind: "table",
          head: ["", "Đóng yêu cầu", "Huỷ yêu cầu"],
          rows: [
            ["Dùng khi", "Đã giao ngoài hệ thống, thư ký không bấm nhận…", "Tạo nhầm, trùng, nhân viên nghỉ…"],
            ["Món đã cấp", "Ghi đã nhận (P.HC xác nhận thay)", "Nhập lại kho (chỉ khi hàng chưa đi / đã thu về)"],
            ["Món chưa cấp", "Dừng, trả lại định mức", "Dừng, không cấp tiếp"],
          ],
        },
        { kind: "tip", items: ["Thư ký tự huỷ được khi P.HC **chưa gửi hàng** (P.HC chỉ nhận email). Đã có ngày giao + mã OM thì chỉ P.HC huỷ.", "Luôn ghi lý do. Huỷ riêng một người: [Huỷ người này]."] },
      ],
    },
    {
      id: "phat-sinh",
      title: "Cấp phát sinh",
      go: "/uniform/extra",
      blocks: [
        {
          kind: "cards",
          items: [
            { icon: "users", tone: "teal", title: "Cấp sự kiện", text: "Team building, lễ khởi công… — nhiều đơn vị, nhiều người." },
            { icon: "shirt", tone: "amber", title: "Cấp yêu cầu khác", text: "Cấp thêm cho một người: áo rách, mất áo…" },
          ],
        },
        {
          kind: "steps",
          items: [
            { text: "[Tạo mới].", shot: "hc-extra-new" },
            { text: "Chọn loại, đơn vị, người, món, size.", shot: "hc-extra-kind" },
            { text: "Ngày, người yêu cầu, lý do, ảnh / PDF → [Lưu và trừ kho].", shot: "hc-extra-save" },
          ],
        },
        { kind: "tip", items: ["Ngoài định mức, trừ kho ngay. Nhập nhầm: [Huỷ phiếu] — hàng về lại kho."] },
      ],
    },
    {
      id: "kho",
      title: "Kho & báo cáo",
      blocks: [
        {
          kind: "cards",
          items: [
            { icon: "boxes", tone: "teal", title: "Tồn kho", text: "Theo món, size. Dưới 200 vàng, dưới 100 đỏ." },
            { icon: "file", tone: "violet", title: "Nhập kho · Nhận lại", text: "Lập phiếu theo size. Sai: [Huỷ & tạo lại]." },
            { icon: "truck", tone: "amber", title: "Xuất hàng", text: "Báo cáo năm tài chính, [Tải Excel]." },
          ],
        },
      ],
    },
    {
      id: "thiet-lap",
      title: "Thiết lập đồng phục",
      blocks: [
        {
          kind: "cards",
          items: [
            { icon: "users", tone: "amber", title: "Phân quyền", text: "Tab đầu tiên — bấm **Thiết lập đồng phục** là mở thẳng. Thư ký, Tuyển dụng, P.HC, Trưởng phòng HC" },
            { icon: "settings", tone: "teal", title: "Định mức", text: "Số lượng mỗi nhóm được cấp trong năm" },
            { icon: "shirt", tone: "violet", title: "Danh mục vật phẩm", text: "Món, size, bảng số đo" },
            { icon: "file", tone: "slate", title: "Chính sách & quy định", text: "Tải lên chính sách, bảng size" },
          ],
        },
        { kind: "h", text: "Đổi định mức cả công ty" },
        { kind: "flow", items: [{ title: "[Tạo phiên bản mới]" }, { title: "Sửa lưới / nhập Excel" }, { title: "[Lưu nháp] + văn bản" }, { title: "[Kích hoạt]" }] },
        { kind: "warn", items: ["Đã kích hoạt thì không sửa được — tạo phiên bản mới.", "Áp dụng từ năm nay ⇒ định mức cả năm tính lại, kể cả phần đã cấp."] },
      ],
    },
    {
      id: "phan-quyen",
      title: "Phân quyền",
      go: "/uniform/permissions",
      blocks: [
        {
          kind: "steps",
          items: [
            { text: "**Thiết lập › Phân quyền** → [Thêm người dùng].", shot: "hc-perm-add" },
            "Thư ký phòng ban / công trường: tab **Chọn theo phòng ban / dự án** → chọn đơn vị → chọn người → [Lưu phân quyền]. Phạm vi gán luôn.",
            { text: "Vai trò khác hoặc người nơi khác: tab **Tìm người (tên, email)** → chọn vai trò → [Lưu phân quyền].", shot: "hc-perm-assign" },
          ],
        },
        {
          kind: "cards",
          items: [
            { icon: "clock", tone: "teal", title: "05:00 mỗi ngày", text: "Project Administrator trên Workday tự thành thư ký." },
            { icon: "alert", tone: "amber", title: "Chưa có thư ký", text: "Email **Cần gán thư ký** trong 1 giờ — bấm **Gán thư ký** trong mail." },
            { icon: "x", tone: "red", title: "Huỷ hồ sơ tuyển", text: "Khung đỏ ở yêu cầu → **Xoá khỏi yêu cầu** (chưa cấp món nào)." },
            { icon: "search", tone: "slate", title: "Trưởng phòng HC", text: "Chỉ xem, không thao tác, không nhận email." },
          ],
        },
        { kind: "h", text: "Đơn vị chưa có thư ký / admin" },
        {
          kind: "steps",
          items: [
            "Khung **Thư ký theo Workday** › tab **Đơn vị chưa có thư ký** › chọn **Công trường** (gom theo dự án) hoặc **Khối văn phòng** (gom theo phòng gốc).",
            "Khối văn phòng: bấm [Gán admin] ở phòng → chọn **Cả phòng** (gồm mọi tổ con) hoặc **một tổ** còn trống → chọn người trong phòng, hoặc gõ tên để tìm người phòng khác.",
            "Một người làm admin **nhiều đơn vị** được — mỗi lần gán là thêm đơn vị vào phạm vi, không thay phạm vi cũ. Ví dụ CNTT trên Workday tách 4 đơn vị (CIO · I&O · Data & AI · EA): gán cùng một người cho cả 4.",
          ],
        },
        { kind: "tip", items: [
          "Gán tay một người cho site thì Project Administrator của site không được tự gán nữa — có thư ký thật thì gỡ người tạm.",
          "App đếm theo **từng tổ (đơn vị Workday)**: phòng đã có admin mà Workday mở thêm tổ mới thì tổ đó hiện lại ở danh sách còn trống.",
        ] },
      ],
    },
    // ─── Kế hoạch đồng phục khác (HC) ─────────────────────────────────────────────────────────────
    {
      id: "chien-dich",
      part: "campaign",
      main: true,
      title: "Bước 1: Tạo và mở đăng ký",
      go: "/uniform/campaigns",
      blocks: [
        {
          kind: "steps",
          items: [
            { text: "**Kế hoạch đồng phục khác** → [+ Tạo kế hoạch]. Nhập tên, hạn (từ hôm nay trở đi), ghi chú.", shot: "cd-hc-new" },
            "Mỗi món chọn **Kiểu size**; bấm để tắt size NCC không may, hoặc thêm **Size khác**. Tick **Cho xin thêm** nếu cho nhận hơn 1 cái.",
            "**Ai được nhận**: Công trường / Khối văn phòng / người ngoài Workday; **Đơn vị**: tất cả hoặc chọn từng đơn vị. **Tài liệu cho thư ký**: 1, 2 hoặc 3 file (mẫu áo, bảng size).",
            { text: "Cột phải **Sẽ gửi tới** báo trước số đơn vị, nhân viên, thư ký → [Mở đăng ký].", shot: "cd-hc-audience" },
            { text: "Xác nhận [Mở đăng ký]: thư ký nhận email mời ngay, kế hoạch sang **Đang đăng ký**.", shot: "cd-hc-open" },
          ],
        },
        { kind: "p", text: "Thư ký nhận email và thấy kế hoạch như sau:" },
        { kind: "shot", id: "cd-sec-mail" },
        { kind: "shot", id: "cd-sec-list" },
        { kind: "tip", items: ["Xoá kế hoạch: thùng rác cuối dòng — chỉ khi **Nháp** hoặc **Đang đăng ký**, không gửi email."] },
      ],
    },
    {
      id: "cd-theo-doi",
      part: "campaign",
      main: true,
      title: "Bước 2: Theo dõi, chốt, khoá sổ",
      go: "/uniform/campaigns",
      blocks: [
        { kind: "flow", items: [{ title: "Theo dõi", sub: "Mỗi dòng một đơn vị" }, { title: "Chốt từng đơn vị", sub: "[Xem & chốt]" }, { title: "Khoá sổ", sub: "Mở bước Tổng hợp" }] },
        {
          kind: "cards",
          items: [
            { icon: "bell-off", tone: "slate", title: "Hệ thống tự nhắc", text: "Mỗi sáng từ 5 ngày trước hạn; 2 ngày cuối CC Trưởng phòng / CHT. Cần nhắc thêm: [Nhắc]." },
            { icon: "clock", tone: "amber", title: "Đổi hạn", text: "Cả kế hoạch hoặc vài đơn vị." },
            { icon: "users", tone: "violet", title: "Chưa có thư ký", text: "[Gán thư ký] hoặc **Nhập thay** → [Lưu & chốt]." },
          ],
        },
        {
          kind: "steps",
          items: [
            { text: "Đơn vị **Chờ P.HC chốt** → [Xem & chốt], trả lời người xin thêm → [Chốt danh sách] hoặc [Trả lại] + lý do.", shot: "cd-hc-approve" },
            "Mọi đơn vị đã chốt (có dòng nhắc xanh) hoặc hết hạn → [Khoá sổ]. Đơn vị chưa gửi thành **Không gửi kịp**; còn kịp thì [Mở lại cho đơn vị].",
          ],
        },
      ],
    },
    {
      id: "cd-dat-hang",
      part: "campaign",
      main: true,
      title: "Bước 3: Đặt NCC, rà soát, nhận hàng, phân bổ",
      go: "/uniform/campaigns",
      blocks: [
        { kind: "flow", items: [{ title: "Tổng hợp & xuất Excel" }, { title: "[Đã gửi đơn cho NCC]", sub: "Mã CDD-…" }, { title: "Rà soát", sub: "Trước khi gửi hàng" }, { title: "Nhận hàng & phân bổ" }] },
        {
          kind: "steps",
          items: [
            { text: "[Tổng hợp & xuất Excel]: nhập **Dự phòng**, tải **File đặt hàng** gửi NCC → [Đã gửi đơn cho NCC].", shot: "cd-hc-excel" },
            { text: "Dòng **Phòng Hành chính** trong file lấy từ ô **Nơi nhận hàng của P.HC** — nhập một lần.", shot: "cd-hc-order" },
            "**Rà soát** trước khi gửi hàng: [Mở rà soát] → thư ký nhận email **Kiểm tra lại danh sách áo**. Thay đổi Workday (nghỉ việc, chuyển công trường) **app tự cập nhật mỗi sáng**. Thư ký xác nhận xong → [Chốt rà soát]. Cần lần nữa thì [Mở rà soát lần 2].",
            { text: "[Nhận hàng & phân bổ]: nhập số thực nhận → [Lưu số thực nhận] → mỗi đơn vị mã OM → [Gửi hàng].", shot: "cd-hc-ship" },
            "Gửi xong, tải **Chi tiết cấp phát** (XLSX): mỗi dòng một nhân viên, ngày cấp, mã OM.",
          ],
        },
        { kind: "p", text: "Thư ký xác nhận đã nhận hàng (kèm ảnh biên bản, hoặc hệ thống tự xác nhận sau 7 ngày) thì bạn nhận email:" },
        { kind: "shot", id: "cd-hc-mail" },
      ],
    },
    {
      id: "cd-ton",
      part: "campaign",
      title: "Tồn kế hoạch",
      go: "/uniform/campaigns",
      blocks: [
        {
          kind: "cards",
          items: [
            { icon: "boxes", tone: "teal", title: "Tồn hiện tại", text: "Lưới Nam / Nữ × size. Bấm ô để xem, [Xuất size này]." },
            { icon: "plus", tone: "violet", title: "[Nhập thêm]", text: "NCC giao bù, đơn vị mang áo về." },
            { icon: "truck", tone: "amber", title: "[Xuất từ tồn]", text: "Người đến sau, đổi size, thay áo lỗi." },
            { icon: "undo", tone: "red", title: "Chờ nhận lại", text: "Cầm áo trong tay mới [Nhận lại hàng]; thiếu thì [Báo thiếu]." },
            { icon: "file", tone: "slate", title: "Lịch sử", text: "Mọi thao tác kèm người làm." },
          ],
        },
      ],
    },
    {
      id: "cd-dac-biet",
      part: "campaign",
      title: "Cấp đặc biệt từ tồn kế hoạch",
      go: "/uniform/campaigns",
      blocks: [
        { kind: "p", text: "Áo cho lãnh đạo hoặc người ngoài danh sách đăng ký. Mở kế hoạch › [Cấp đặc biệt]. Chỉ lấy **tồn dư** (tồn còn trừ áo đã giữ cho đơn vị chưa gửi hàng) — không lấy mất áo của người đã đăng ký." },
        {
          kind: "cards",
          items: [
            { icon: "inbox", tone: "amber", title: "Thư ký đề nghị", text: "Hiện ở Việc cần làm và nhãn tím **N đề nghị chờ duyệt →** dưới tên kế hoạch. [Duyệt] (đổi size khác nếu size đề nghị đã hết) hoặc [Từ chối] kèm lý do." },
            { icon: "shirt", tone: "teal", title: "[Cấp đặc biệt]", text: "P.HC tự cấp: chọn người, app tự tìm thư ký phụ trách — kể cả đơn vị không tham gia kế hoạch." },
            { icon: "users", tone: "violet", title: "Nhận tại P.HC", text: "Người ở trụ sở: P.HC phát áo, cho ký, tự chụp chứng từ để xác nhận." },
            { icon: "check", tone: "slate", title: "Xác nhận", text: "Bắt buộc ảnh chứng từ ký nhận. Chưa nhận thì [Huỷ] được — áo cộng lại vào tồn." },
          ],
        },
      ],
    },
  ],
  campaign: {
    title: "Hướng dẫn kế hoạch đồng phục khác",
    summary: "Đợt cấp áo một lần (áo kỷ niệm, áo ATLĐ…): thư ký chọn size, P.HC chốt, đặt NCC, rà soát, nhận hàng, phân bổ. Không tính định mức, không trừ kho đồng phục thường.",
    flow: [
      { title: "Tạo kế hoạch", sub: "Món, size, ai được nhận" },
      { title: "Theo dõi & chốt", sub: "Chốt từng đơn vị, khoá sổ" },
      { title: "Đặt NCC & rà soát", sub: "Xuất Excel, gửi đơn" },
      { title: "Nhận hàng & phân bổ", sub: "Gửi về đơn vị, thư ký xác nhận" },
    ],
  },
  faq: [
    { q: "Yêu cầu chờ nhận hàng quá lâu mà thực tế đã giao?", a: "Bấm Đóng yêu cầu, ghi lý do (vd đã giao theo file P.HC)." },
    {
      q: "Nhân viên đã đủ định mức mà vẫn được cấp thêm — xem ở đâu?",
      a: "Tra người đó ở ô Tra nhân viên — khối Cấp phát sinh liệt kê từng lần cấp thêm. Hoặc xem sheet Cấp phát sinh trong file Excel xuất hàng.",
    },
    { q: "Nhân viên chuyển công ty (Coteccons ↔ Unicons)?", a: "Hệ thống tự nhận ra theo Workday: tính chính thức, cấp đủ định mức của công ty mới từ ngày chuyển — đồ đã nhận ở công ty cũ không trừ, lịch sử vẫn giữ." },
    { q: "Thư ký không tìm thấy nhân viên của mình?", a: "Thường do thư ký chưa được gán phạm vi đơn vị đó — kiểm tra ở Thiết lập › Phân quyền." },
    {
      q: "Trưởng phòng HC muốn theo dõi nhưng không thao tác?",
      a: "Gán vai trò Trưởng phòng HC ở Phân quyền. Người đó xem được mọi thứ P.HC xem, không thao tác và không nhận email.",
    },
  ],
};

// Bỏ phần Tuyển dụng (Thy 19/11/2026).
export const ROLE_GUIDES: RoleGuide[] = [SECRETARY, HC];
