/**
 * Seed danh mục + bảng định mức đồng phục.
 *
 * Chạy:  pnpm --filter @ctd/api db:seed-uniform
 * Idempotent (upsert theo business key) — chạy lại nhiều lần an toàn.
 *
 * ┌──────────────────────────────────────────────────────────────────────────┐
 * │ 🔴 HAI CHÍNH SÁCH DƯỚI ĐÂY ĐƯỢC TẠO Ở TRẠNG THÁI **DRAFT**.              │
 * │ Engine định mức TỪ CHỐI tính trên chính sách DRAFT. Sau khi HC ký duyệt,  │
 * │ quản trị kích hoạt ở màn hình U-09 (hoặc POST .../policies/:id/activate). │
 * │ Seed KHÔNG bao giờ ghi đè một chính sách đang ACTIVE.                     │
 * └──────────────────────────────────────────────────────────────────────────┘
 *
 * Nguồn số liệu — đã đối chiếu từng ô với bản gốc ngày 22/09/2026:
 *   VB-1  Thông báo 2430/2024/TB-GĐNV  (27/06/2024) — CBNV Coteccons
 *   VB-2  Công văn 2472/2024/TB-CTC    (11/06/2024) — NSDA Mắt Bão
 *   VB-3  Quy định HR-RE.1400 rev 01   (07/2025)    — Coteccons + Unicons
 *   BẢNG-A / BẢNG-B — hai bảng tra vận hành của HC
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// ─── Danh mục vật phẩm ───────────────────────────────────────────────────────

/**
 * 🔑 ÁO TÁCH THEO GIỚI TÍNH (HC 22/09/2026).
 *
 * File "THONG SO DONG PHUC - CTD - UNC.xlsx" cho thấy bộ size khác nhau theo CẢ
 * loại áo LẪN giới tính: thun nam 10 size (XS→6XL), thun nữ 9 size (XS→5XL),
 * sơ mi nam 9 size (2XS→4XL). Gộp chung một item "Áo thun" thì không gắn được
 * đúng bộ size, và màn hình tạo yêu cầu cũng không tự lọc ra đúng món.
 * HC gọi tên y như vậy trong bảng: "thun nữ, thun nam, sơ mi nam".
 *
 * ❗ Không có SƠ MI NỮ: cả hai bảng định mức đều cho nữ chỉ nhận áo thun. File
 *   thông số có sheet sơ mi nữ nhưng chưa có định mức nào dùng tới — chờ HC xác
 *   nhận đó là hàng đặt riêng hay sheet dư (câu hỏi số 3, 09-hc-meeting).
 */
const ITEMS: Array<{
  code: string;
  name: string;
  hasSize: boolean;
  unit: string;
  sortOrder: number;
  gender?: "NAM" | "NU" | null;
  autoIncludeKhoi?: string;
}> = [
  { code: "THUN_NAM", name: "Thun nam",     hasSize: true, unit: "cái", sortOrder: 1, gender: "NAM" },
  { code: "THUN_NU",  name: "Thun nữ",     hasSize: true, unit: "cái", sortOrder: 2, gender: "NU" },
  { code: "SOMI_NAM", name: "Sơ mi nam",    hasSize: true, unit: "cái", sortOrder: 3, gender: "NAM" },
  // HC 21/09/2026: "áo + sổ", "phát sổ thêm thì tạo request" ⇒ sổ tay trong phạm vi.
  // HC 22/09: sổ tay CẢ VP lẫn Site ⇒ tick sẵn ở cả hai khối.
  { code: "SOTAY",  name: "Sổ tay",        hasSize: false, unit: "quyển", sortOrder: 4,
    autoIncludeKhoi: "VP,SITE" },
  // HC 22/09: "văn phòng phẩm chỉ có VP được nhận, công trường thì thư ký tự mua".
  { code: "VPP",    name: "VPP - Welcome Kit", hasSize: false, unit: "bộ",   sortOrder: 5,
    autoIncludeKhoi: "VP" },
  // Bảo hộ — VB-3 quy định định mức hàng năm 1 giày + 1 nón + 1 áo phản quang.
  // Khối Văn phòng "chỉ đăng ký theo nhu cầu và phù hợp với vị trí công tác":
  // trong hệ thống này không món nào tự cấp, mọi thứ đều qua yêu cầu của thư ký,
  // nên "có định mức nhưng phải đăng ký" khớp đúng ngữ nghĩa đó.
];

/**
 * Món không còn thuộc module. Không XOÁ vì các yêu cầu đã tạo còn trỏ vào —
 * xoá là mất lịch sử; chỉ tắt để không hiện ra khi tạo yêu cầu mới.
 *
 *   AOTHUN · AOSOMI  — hai món cũ gộp chung hai giới, đã thay bằng bản tách giới tính
 *   GIAYBH · NONBH · AOPQ — bảo hộ lao động. Thy chốt 22/09/2026: "không cần thuộc
 *     module này". Bảng HC vẽ trong buổi họp cũng chỉ có áo · sổ tay · VPP.
 *     Bộ phận An toàn lao động quản riêng, để trong đây sẽ cấp trùng.
 */
const RETIRED_ITEM_CODES = ["AOTHUN", "AOSOMI", "GIAYBH", "NONBH", "AOPQ"];

/**
 * Áo trong bảng định mức viết theo NGHĨA ("áo thun", "áo sơ mi"); tên món thật
 * phụ thuộc giới tính của nhóm. Hàm này nối hai thứ lại.
 */
/**
 * Sổ tay và văn phòng phẩm KHÔNG nằm trong hai văn bản định mức áo, nhưng HC
 * 22/09/2026 xác nhận đây là món được cấp kèm: "sổ tay (cả VP và site sẽ được
 * nhận), còn văn phòng phẩm chỉ có VP được nhận, công trường thì thư ký tự mua".
 *
 * Phải có dòng định mức thì engine mới cho cấp — không có dòng nghĩa là định mức
 * 0 và mọi yêu cầu sổ tay đều bị chặn. Mỗi người 01/năm; thư ký bỏ tick được nếu
 * người đó không cần, và xin thêm thì đi đường cấp phát sinh như mọi món khác.
 *
 * Chỉ áp cho chính sách MỚI — chính sách cũ giữ nguyên để dữ liệu lịch sử FY2025
 * không đổi kết quả.
 */
function extraLinesFor(policyCode: string, khoi: string): LineSeed[] {
  if (policyCode !== "UNIFORM_2025") return [];
  const lines: LineSeed[] = [];
  if (khoi === "VP" || khoi === "SITE") lines.push({ code: "SOTAY", quantity: 1 });
  if (khoi === "VP") lines.push({ code: "VPP", quantity: 1 });
  return lines;
}

function itemCodeFor(logicalCode: string, gender: "NAM" | "NU"): string {
  if (logicalCode === "AOTHUN") return gender === "NAM" ? "THUN_NAM" : "THUN_NU";
  if (logicalCode === "AOSOMI") {
    if (gender === "NU") {
      throw new Error("Bảng định mức đang cấp áo sơ mi cho nhóm NỮ — chưa có món sơ mi nữ trong danh mục");
    }
    return "SOMI_NAM";
  }
  return logicalCode;
}

/**
 * Bảng số đo tham chiếu (BR-41) — hiển thị ngay cạnh ô chọn size.
 *
 * ⚠️ Đây là THANG CHUẨN NGÀNH may mặc Việt Nam, chưa đối chiếu với nhà cung cấp
 *    thật của Coteccons. HC nên thay bằng bảng của nhà may khi có — sửa trực tiếp
 *    trên màn hình danh mục, không cần chạy lại seed.
 *
 * 🔑 Vì sao dẫn đầu bằng CHIỀU CAO & CÂN NẶNG chứ không phải vòng ngực:
 *    BR-41 tồn tại vì "thư ký chọn hộ người khác nên dễ sai". Một thư ký KHÔNG
 *    biết vòng ngực của đồng nghiệp, nhưng biết người đó cao gầy hay thấp đậm.
 *    Vòng ngực để trong ngoặc cho nhà may đối chiếu.
 */
/**
 * BẢNG SIZE THẬT — trích từ "THONG SO DONG PHUC - CTD - UNC.xlsx" (HC gửi 22/09/2026).
 *
 * Thay cho thang chuẩn ngành dùng tạm trước đây. Mỗi loại áo một bộ size riêng,
 * đúng như file của nhà may.
 *
 * 🔑 Vì sao chú thích dẫn đầu bằng CÂN NẶNG & CHIỀU CAO chứ không phải vòng ngực:
 *    BR-41 tồn tại vì "thư ký chọn hộ người khác nên dễ sai". Thư ký KHÔNG biết
 *    vòng ngực của đồng nghiệp, nhưng biết người đó cao gầy hay thấp đậm. Vòng
 *    ngực để trong ngoặc cho nhà may đối chiếu.
 *    Số liệu lấy đúng từ dòng "HƯỚNG DẪN CHỌN SIZE" của từng sheet.
 */
const THUN_NAM_SIZES: Array<[string, string]> = [
  ["XS",  "Dưới 50kg · cao dưới 1m54 (ngực dưới 84cm)"],
  ["S",   "51–54kg · cao 1m55–1m57 (ngực 84–88cm)"],
  ["M",   "55–59kg · cao 1m58–1m60 (ngực 88–92cm)"],
  ["L",   "60–64kg · cao 1m61–1m64 (ngực 92–96cm)"],
  ["XL",  "65–69kg · cao 1m65–1m68 (ngực 96–100cm)"],
  ["XXL", "70–74kg · cao 1m69–1m72 (ngực 100–104cm)"],
  ["3XL", "75–79kg · cao 1m73–1m76 (ngực 104–108cm)"],
  ["4XL", "80–84kg · cao 1m77–1m80 (ngực 108–112cm)"],
  ["5XL", "85–89kg · cao 1m81–1m85 (ngực 112–116cm)"],
  ["6XL", "Trên 89kg (ngực 116–120cm)"],
];

const THUN_NU_SIZES: Array<[string, string]> = [
  ["XS",  "Dưới 42kg · cao dưới 1m49 (ngực dưới 80cm)"],
  ["S",   "43–47kg · cao 1m50–1m53 (ngực 80–84cm)"],
  ["M",   "48–52kg · cao 1m54–1m57 (ngực 84–88cm)"],
  ["L",   "53–57kg · cao 1m58–1m61 (ngực 88–92cm)"],
  ["XL",  "58–62kg · cao 1m62–1m65 (ngực 92–96cm)"],
  ["2XL", "63–67kg · cao 1m66–1m69 (ngực 96–100cm)"],
  ["3XL", "68–72kg · cao 1m70–1m73 (ngực 100–104cm)"],
  ["4XL", "73–77kg · cao 1m74–1m79 (ngực 104–108cm)"],
  ["5XL", "78–82kg · cao 1m80–1m83 (ngực 108–112cm)"],
];

/** Sơ mi nam có thêm SỐ CỔ ÁO — nhà may dùng số này, thư ký hay bị hỏi. */
const SOMI_NAM_SIZES: Array<[string, string]> = [
  ["2XS", "Cổ 36 · ngực cơ thể dưới 84cm"],
  ["XS",  "Cổ 37 · ngực cơ thể 84–87cm"],
  ["S",   "Cổ 38 · ngực cơ thể 87–90cm"],
  ["M",   "Cổ 39 · ngực cơ thể 90–93cm"],
  ["L",   "Cổ 40 · ngực cơ thể 93–96cm"],
  ["XL",  "Cổ 41 · ngực cơ thể 96–99cm"],
  ["2XL", "Cổ 42 · ngực cơ thể 99–102cm"],
  ["3XL", "Cổ 43 · ngực cơ thể 102–105cm"],
  ["4XL", "Cổ 44 · ngực cơ thể 105–108cm"],
];

/** Size theo TỪNG món — gộp chung một bộ sẽ đẻ ra "giày size XL". */
const SIZES_BY_ITEM: Record<string, Array<[string, string]>> = {
  THUN_NAM: THUN_NAM_SIZES,
  THUN_NU:  THUN_NU_SIZES,
  SOMI_NAM: SOMI_NAM_SIZES,
};

// ─── Bảng định mức ───────────────────────────────────────────────────────────

type LineSeed = {
  code: string;
  /** Định mức cả năm khi mode = FIXED_PER_ITEM. Ở TOTAL_CAP thì bỏ qua. */
  quantity: number;
  /** Trần phụ theo món khi mode = TOTAL_CAP. null = chỉ bị chặn bởi trần tổng. */
  maxPerItem?: number | null;
};

type GroupSeed = {
  khoi: "VP" | "SITE" | "MAT_BAO";
  gender: "NAM" | "NU";
  employmentGroup: "THU_VIEC" | "CHINH_THUC";
  /**
   * "*" = không phân biệt thâm niên.
   * ❌ Không dữ liệu nào còn dùng LT_2Y / GTE_2Y — Thy chốt 22/09/2026 bỏ bậc
   * thâm niên. Kiểu vẫn khai đủ để bật lại được mà không phải sửa engine.
   */
  seniorityTier?: "*" | "LT_2Y" | "GTE_2Y";
  mode?: "FIXED_PER_ITEM" | "TOTAL_CAP";
  maxTotal?: number;
  lines: LineSeed[];
  sourceNote?: string;
};

/**
 * CHÍNH SÁCH CŨ — áp cho năm tài chính 2025 trở về trước.
 * Nguồn: BẢNG-A + VB-1 + VB-2.
 *
 * ⚙️ Chế độ TRẦN TỔNG cho CBNV Nam chính thức, vì VB-1 viết đúng dạng đó:
 *      "05 áo (tối đa 03 áo sơ mi)" · "06 áo (tối đa 04 áo sơ mi)"
 *      "Đăng ký theo nhu cầu và không quá 03 áo (tối đa 02 áo sơ mi)"
 *    Tổng khớp đúng tổng của BẢNG-A; khác biệt duy nhất là cho phép tự chọn cơ cấu
 *    trong trần — đúng chữ "đăng ký theo nhu cầu" của văn bản.
 *
 * ❌ BỎ BẬC THÂM NIÊN — Thy chốt 22/09/2026: "thâm niên không rõ ràng, tuỳ từng
 *    năm tài chính do trưởng phòng quyết định, cái này họ tự làm ở ngoài".
 *    VB-1 có chia hai bậc (<2 năm / >=2 năm) nhưng thực tế vận hành không dùng.
 *    Giữ lại đúng MỘT nhóm cho CBNV Nam chính thức, số liệu bằng bậc <2 năm —
 *    đúng con số HC đọc trong buổi họp (VP 05 áo · Công trường 06 áo).
 *
 *    Cột `seniorityTier` vẫn còn trong schema và engine vẫn tra được, chỉ là
 *    KHÔNG có dữ liệu nào dùng tới. Để vậy phòng khi HC đổi ý; muốn dùng lại chỉ
 *    cần thêm nhóm, không phải sửa code.
 */
const LEGACY_GROUPS: GroupSeed[] = [
  // ── Văn phòng (nhóm BO) ──
  { khoi: "VP", gender: "NAM", employmentGroup: "THU_VIEC",
    lines: [{ code: "AOTHUN", quantity: 1 }, { code: "AOSOMI", quantity: 1 }],
    sourceNote: "BẢNG-A. VB-1: CBNV Nam được cấp tối đa 03 áo khi nhập việc." },
  { khoi: "VP", gender: "NU", employmentGroup: "THU_VIEC",
    lines: [{ code: "AOTHUN", quantity: 1 }] },

  { khoi: "VP", gender: "NAM", employmentGroup: "CHINH_THUC",
    mode: "TOTAL_CAP", maxTotal: 5,
    lines: [{ code: "AOTHUN", quantity: 2, maxPerItem: null }, { code: "AOSOMI", quantity: 3, maxPerItem: 3 }],
    sourceNote: "VB-1 + họp HC 22/09/2026: Văn phòng, Nam — 05 áo (tối đa 03 áo sơ mi), không phân bậc thâm niên" },
  { khoi: "VP", gender: "NU", employmentGroup: "CHINH_THUC",
    lines: [{ code: "AOTHUN", quantity: 1 }],
    sourceNote: "VB-1: Văn phòng, Nữ: 01 áo thun" },

  // ── Công trường Coteccons ──
  { khoi: "SITE", gender: "NAM", employmentGroup: "THU_VIEC",
    lines: [{ code: "AOTHUN", quantity: 1 }, { code: "AOSOMI", quantity: 2 }],
    sourceNote: "BẢNG-A. VB-1: tối đa 03 áo khi nhập việc." },
  { khoi: "SITE", gender: "NU", employmentGroup: "THU_VIEC",
    lines: [{ code: "AOTHUN", quantity: 1 }] },

  { khoi: "SITE", gender: "NAM", employmentGroup: "CHINH_THUC",
    mode: "TOTAL_CAP", maxTotal: 6,
    lines: [{ code: "AOTHUN", quantity: 3, maxPerItem: null }, { code: "AOSOMI", quantity: 3, maxPerItem: 4 }],
    sourceNote: "VB-1 + họp HC 22/09/2026: Công trường, Nam — 06 áo (tối đa 04 áo sơ mi), không phân bậc thâm niên" },
  { khoi: "SITE", gender: "NU", employmentGroup: "CHINH_THUC",
    lines: [{ code: "AOTHUN", quantity: 2 }],
    sourceNote: "VB-1: Công trường, Nữ: 02 áo thun" },

  // ── NSDA Mắt Bão — theo mốc THỜI GIAN LÀM VIỆC (đủ 1 tháng / đủ 3 tháng) ──
  { khoi: "MAT_BAO", gender: "NAM", employmentGroup: "THU_VIEC",
    lines: [{ code: "AOTHUN", quantity: 1 }, { code: "AOSOMI", quantity: 1 }],
    sourceNote: "VB-2: mốc đủ 01 tháng làm việc — 02 áo thun/sơ mi" },
  { khoi: "MAT_BAO", gender: "NU", employmentGroup: "THU_VIEC",
    lines: [{ code: "AOTHUN", quantity: 1 }],
    sourceNote: "VB-2: mốc đủ 01 tháng làm việc — 01 áo thun" },
  { khoi: "MAT_BAO", gender: "NAM", employmentGroup: "CHINH_THUC",
    lines: [{ code: "AOTHUN", quantity: 2 }, { code: "AOSOMI", quantity: 2 }],
    sourceNote: "VB-2: tổng định mức 04 áo (02 sơ mi & 02 thun), đạt khi đủ 03 tháng" },
  { khoi: "MAT_BAO", gender: "NU", employmentGroup: "CHINH_THUC",
    lines: [{ code: "AOTHUN", quantity: 2 }],
    sourceNote: "VB-2: tổng định mức 02 áo thun" },
];

/**
 * CHÍNH SÁCH MỚI — áp từ 01/07/2025 (năm tài chính 2026 trở đi).
 * Nguồn: BẢNG-B + VB-3. Đã đối chiếu bản gốc 22/09/2026, khớp 100%.
 *
 * ⚙️ Toàn bộ dùng CỐ ĐỊNH THEO MÓN: VB-3 liệt kê số rời từng món
 *    ("1 áo thun / 1 áo sơ mi", "2 áo thun / 3 áo sơ mi"), không còn chữ "tối đa".
 * ⚙️ KHÔNG phân bậc thâm niên — HR-RE.1400 rev 01 đã bỏ bậc này.
 * ⚙️ Áp cho CẢ Coteccons và Unicons (VB-3 mục II) ⇒ legalEntity để "*".
 */


const CURRENT_GROUPS: GroupSeed[] = [
  // ── Văn phòng ──
  { khoi: "VP", gender: "NAM", employmentGroup: "THU_VIEC",
    lines: [{ code: "AOTHUN", quantity: 1 }] },
  { khoi: "VP", gender: "NU", employmentGroup: "THU_VIEC",
    lines: [{ code: "AOTHUN", quantity: 1 }] },
  { khoi: "VP", gender: "NAM", employmentGroup: "CHINH_THUC",
    lines: [{ code: "AOTHUN", quantity: 1 }, { code: "AOSOMI", quantity: 1 }],
    sourceNote: "VB-3: Văn phòng, Nam: 1 áo thun + 1 áo sơ mi. Bảo hộ chỉ cấp khi đăng ký theo nhu cầu." },
  { khoi: "VP", gender: "NU", employmentGroup: "CHINH_THUC",
    lines: [{ code: "AOTHUN", quantity: 1 }],
    sourceNote: "VB-3: Văn phòng, Nữ: 1 áo thun. Bảo hộ chỉ cấp khi đăng ký theo nhu cầu." },

  // ── Công trường Coteccons ──
  { khoi: "SITE", gender: "NAM", employmentGroup: "THU_VIEC",
    lines: [{ code: "AOTHUN", quantity: 2 }, { code: "AOSOMI", quantity: 1 }],
    sourceNote: "VB-3: CBNV Nam công trường tối đa 3 áo (2 thun & 1 sơ mi) khi thử việc" },
  { khoi: "SITE", gender: "NU", employmentGroup: "THU_VIEC",
    lines: [{ code: "AOTHUN", quantity: 1 }] },
  { khoi: "SITE", gender: "NAM", employmentGroup: "CHINH_THUC",
    lines: [{ code: "AOTHUN", quantity: 2 }, { code: "AOSOMI", quantity: 3 }],
    sourceNote: "VB-3: Công trường, Nam: 2 áo thun + 3 áo sơ mi, kèm bảo hộ hằng năm" },
  { khoi: "SITE", gender: "NU", employmentGroup: "CHINH_THUC",
    lines: [{ code: "AOTHUN", quantity: 2 }],
    sourceNote: "VB-3: Công trường, Nữ: 2 áo thun, kèm bảo hộ hằng năm" },

  // ── NSDA Mắt Bão ──
  // BẢNG-B cho Mắt Bão bằng đúng khối công trường. VB-3 chỉ áp cho CBNV Coteccons
  // & Unicons, không nhắc NSDA thuê ngoài; số áo cũng khác Công văn 2472 (5 so với 4).
  // Theo BẢNG-B vì đó là bảng HC dùng vận hành thật, và việc Mắt Bão bằng CTD là
  // nhất quán trên cả 4 dòng chứ không giống lỗi đánh máy.
  // // TODO(BUSINESS): OQ-32 — xin văn bản áp dụng cho NSDA từ 01/07/2025.
  { khoi: "MAT_BAO", gender: "NAM", employmentGroup: "THU_VIEC",
    lines: [{ code: "AOTHUN", quantity: 2 }, { code: "AOSOMI", quantity: 1 }],
    sourceNote: "BẢNG-B (bằng khối công trường). OQ-32: chờ văn bản riêng cho NSDA." },
  { khoi: "MAT_BAO", gender: "NU", employmentGroup: "THU_VIEC",
    lines: [{ code: "AOTHUN", quantity: 1 }],
    sourceNote: "BẢNG-B. OQ-32: chờ văn bản riêng cho NSDA." },
  { khoi: "MAT_BAO", gender: "NAM", employmentGroup: "CHINH_THUC",
    lines: [{ code: "AOTHUN", quantity: 2 }, { code: "AOSOMI", quantity: 3 }],
    sourceNote: "BẢNG-B (5 áo). OQ-32: Công văn 2472 ghi 4 áo — chờ HC làm rõ." },
  { khoi: "MAT_BAO", gender: "NU", employmentGroup: "CHINH_THUC",
    lines: [{ code: "AOTHUN", quantity: 2 }],
    sourceNote: "BẢNG-B. OQ-32: chờ văn bản riêng cho NSDA." },
];

const POLICIES = [
  {
    code: "UNIFORM_LEGACY",
    name: "Chính sách đồng phục cũ (đến 30/06/2025)",
    effectiveFrom: new Date("2020-12-18T00:00:00.000Z"), // Phụ lục 09 ban hành 18/12/2020
    effectiveTo: new Date("2025-06-30T23:59:59.999Z"),
    sourceDoc: "VB-1 (2430/2024) + VB-2 (2472/2024)",
    note: "BẢNG-A của HC, đối chiếu khớp văn bản gốc. CBNV Nam chính thức dùng chế độ "
        + "TRẦN TỔNG đúng như VB-1 diễn đạt, và có phân bậc thâm niên <2 năm / >=2 năm.",
    groups: LEGACY_GROUPS,
  },
  {
    code: "UNIFORM_2025",
    name: "Chính sách đồng phục mới (từ 01/07/2025)",
    effectiveFrom: new Date("2025-07-01T00:00:00.000Z"),
    effectiveTo: null,
    sourceDoc: "VB-3 (HR-RE.1400 rev 01, 07/2025)",
    note: "BẢNG-B của HC, đối chiếu khớp 100% bản gốc VB-3 (22/09/2026). Áp cho CẢ "
        + "Coteccons và Unicons. Cố định theo món, không phân bậc thâm niên. Có thêm "
        + "bảo hộ lao động; khối Văn phòng chỉ cấp khi đăng ký theo nhu cầu.",
    groups: CURRENT_GROUPS,
  },
];



// ─── Chạy ────────────────────────────────────────────────────────────────────

async function main() {
  console.log("Seed module đồng phục…\n");

  // 1. Vật phẩm + size + bảng số đo
  const itemIdByCode = new Map<string, string>();
  for (const item of ITEMS) {
    const data = {
      name: item.name,
      hasSize: item.hasSize,
      unit: item.unit,
      sortOrder: item.sortOrder,
      gender: item.gender ?? null,
      autoIncludeKhoi: item.autoIncludeKhoi ?? "",
    };
    const row = await prisma.uniformItem.upsert({
      where: { code: item.code },
      update: data,
      create: { code: item.code, ...data },
    });
    itemIdByCode.set(item.code, row.id);

    for (const [index, [sizeCode, note]] of (SIZES_BY_ITEM[item.code] ?? []).entries()) {
      await prisma.uniformSize.upsert({
        where: { itemId_code: { itemId: row.id, code: sizeCode } },
        update: { sortOrder: index, measurementNote: note },
        create: { itemId: row.id, code: sizeCode, sortOrder: index, measurementNote: note },
      });
    }
  }
  // Món cũ gộp chung hai giới: tắt chứ không xoá, vì yêu cầu đã tạo còn trỏ vào.
  const retired = await prisma.uniformItem.updateMany({
    where: { code: { in: RETIRED_ITEM_CODES }, isActive: true },
    data: { isActive: false },
  });
  console.log(
    `  ✓ ${ITEMS.length} vật phẩm + bảng size thật từ file nhà may` +
      (retired.count > 0 ? ` · đã tắt ${retired.count} món cũ gộp chung hai giới` : ""),
  );

  // 2. Chính sách — LUÔN tạo ở trạng thái DRAFT
  for (const policy of POLICIES) {
    const existing = await prisma.uniformPolicy.findUnique({
      where: { code: policy.code },
      select: { id: true, status: true },
    });

    // Không đụng chính sách đang dùng thật — seed chạy lại không được âm thầm
    // ghi đè số liệu HC đã ký duyệt.
    if (existing?.status === "ACTIVE") {
      console.log(`  ⏭  ${policy.code} đang ACTIVE — bỏ qua, không ghi đè`);
      continue;
    }

    const row = await prisma.uniformPolicy.upsert({
      where: { code: policy.code },
      update: {
        name: policy.name,
        effectiveFrom: policy.effectiveFrom,
        effectiveTo: policy.effectiveTo,
        sourceDoc: policy.sourceDoc,
        note: policy.note,
        status: "DRAFT",
      },
      create: {
        code: policy.code,
        name: policy.name,
        status: "DRAFT",
        effectiveFrom: policy.effectiveFrom,
        effectiveTo: policy.effectiveTo,
        sourceDoc: policy.sourceDoc,
        note: policy.note,
      },
    });

    const wantedGroupIds: string[] = [];
    for (const group of policy.groups) {
      const seniorityTier = group.seniorityTier ?? "*";
      const groupRow = await prisma.uniformPolicyGroup.upsert({
        where: {
          policyId_khoi_gender_employmentGroup_legalEntity_seniorityTier: {
            policyId: row.id,
            khoi: group.khoi,
            gender: group.gender,
            employmentGroup: group.employmentGroup,
            legalEntity: "*",
            seniorityTier,
          },
        },
        update: {
          mode: group.mode ?? "FIXED_PER_ITEM",
          maxTotal: group.maxTotal ?? null,
          sourceNote: group.sourceNote ?? null,
        },
        create: {
          policyId: row.id,
          khoi: group.khoi,
          gender: group.gender,
          employmentGroup: group.employmentGroup,
          legalEntity: "*",
          seniorityTier,
          mode: group.mode ?? "FIXED_PER_ITEM",
          maxTotal: group.maxTotal ?? null,
          sourceNote: group.sourceNote ?? null,
        },
      });

      wantedGroupIds.push(groupRow.id);
      const wantedItemIds = new Set<string>();
      for (const line of [...group.lines, ...extraLinesFor(policy.code, group.khoi)]) {
        const realCode = itemCodeFor(line.code, group.gender);
        const itemId = itemIdByCode.get(realCode);
        if (!itemId) throw new Error(`Không tìm thấy vật phẩm ${realCode} trong danh mục`);
        wantedItemIds.add(itemId);
        await prisma.uniformPolicyLine.upsert({
          where: { groupId_itemId: { groupId: groupRow.id, itemId } },
          update: { quantity: line.quantity, maxPerItem: line.maxPerItem ?? null },
          create: { groupId: groupRow.id, itemId, quantity: line.quantity, maxPerItem: line.maxPerItem ?? null },
        });
      }

      // Món không còn trong chính sách thì XOÁ dòng, không để quantity = 0.
      // Nữ không được cấp sơ mi (TC-03c): "không có dòng" khác hẳn "có dòng bằng 0".
      await prisma.uniformPolicyLine.deleteMany({
        where: { groupId: groupRow.id, itemId: { notIn: [...wantedItemIds] } },
      });
    }

    // Nhóm không còn trong định nghĩa thì XOÁ. Chỉ dọn dòng bên trong nhóm là
    // chưa đủ: một nhóm thừa (ví dụ bậc thâm niên đã bỏ) vẫn nằm trong DB và
    // pickGroup() còn chấm điểm nhóm cụ thể CAO HƠN nhóm "*", nên nó vẫn thắng
    // khi tra — thay đổi trong seed sẽ không có tác dụng mà không ai biết.
    const removedGroups = await prisma.uniformPolicyGroup.deleteMany({
      where: { policyId: row.id, id: { notIn: wantedGroupIds } },
    });

    console.log(
      `  ✓ ${policy.code} — ${policy.groups.length} nhóm định mức (DRAFT)` +
        (removedGroups.count > 0 ? ` · đã xoá ${removedGroups.count} nhóm không còn dùng` : ""),
    );
  }

  console.log(`
┌──────────────────────────────────────────────────────────────────────┐
│  Hai chính sách đang ở trạng thái DRAFT.                             │
│  Engine TỪ CHỐI tính cho tới khi quản trị kích hoạt ở màn hình U-09.  │
│                                                                       │
│  ĐÃ ĐỐI CHIẾU BẢN GỐC (22/09/2026):                                  │
│    - BẢNG-A khớp Thông báo 2430/2024 và Công văn 2472/2024           │
│    - BẢNG-B khớp HR-RE.1400 rev 01, áp cho cả Coteccons và Unicons   │
│                                                                       │
│  LƯU Ý KHI KIỂM TRA:                                                 │
│    · Bảng số đo là THANG CHUẨN NGÀNH, chưa phải của nhà may thật —   │
│      sửa trực tiếp ở màn hình danh mục khi có bảng chính thức        │
│    · Chính sách cũ dùng TRẦN TỔNG cho CBNV Nam chính thức và có      │
│      phân bậc thâm niên <2 năm / >=2 năm (VB-1)                      │
│    · Mắt Bão từ 01/07/2025 theo BẢNG-B — còn chờ văn bản (OQ-32)     │
└──────────────────────────────────────────────────────────────────────┘
`);
}

main()
  .catch((err) => {
    console.error("❌ Seed thất bại:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
