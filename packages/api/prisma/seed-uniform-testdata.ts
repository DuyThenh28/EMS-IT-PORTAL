/**
 * DỮ LIỆU GIẢ ĐỂ TEST MODULE ĐỒNG PHỤC — CHỈ DÙNG TRÊN MÁY DEV.
 *
 * Chạy:  pnpm --filter @ctd/api db:seed-uniform-testdata
 * Idempotent (upsert theo business key) — chạy lại nhiều lần an toàn.
 *
 * ⚠️ Script TỪ CHỐI chạy nếu DATABASE_URL không trỏ về localhost. Muốn ép chạy
 *    (ví dụ DB dev đặt ở máy khác) thì đặt UNIFORM_TESTDATA_FORCE=1.
 *
 * ── Vì sao phải có file này ──────────────────────────────────────────────────
 * Module đồng phục KHÔNG có bảng nhân viên riêng. Nó đọc `asset_employees` /
 * `asset_orgs` — hai bảng do luồng Power Automate đổ vào
 * (routes/assets.ts, khối "PA Sync", 3 nút ở màn hình /assets/sync).
 * Trên máy dev không có SYNC_EMPLOYEES_URL nên hai bảng đó rỗng, và mọi màn hình
 * tra cứu nhân viên sẽ trắng. File này đổ dữ liệu giả vào đúng hai bảng đó, nên
 * toàn bộ phần còn lại của module chạy y hệt như với dữ liệu thật.
 *
 * ── Bộ dữ liệu bao phủ những ca nào ──────────────────────────────────────────
 * Ba chiều tra bảng định mức (Khối × Giới tính × Nhóm HĐ) đủ 12 tổ hợp, cộng các
 * ca biên mà engine phải xử lý khác đi:
 *   · thâm niên <2 năm và >=2 năm  → hai bậc của chính sách CŨ (FY2025)
 *   · officialDate = null           → OQ-33, mặc định CHINH_THUC
 *   · gender = null                 → engine phải CHẶN, không được đoán
 *   · org không tra được            → không suy ra được Khối ⇒ chặn
 *   · đã nghỉ việc                  → ẩn khỏi tìm kiếm trừ khi includeInactive
 *   · pháp nhân UNC (id toàn số)    → nhánh suy luận businessUnit
 *   · Mắt Bão <1 tháng / 1–3 tháng / >=3 tháng → ba mốc của Công văn 2472
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { fiscalYearOf } from "../src/lib/uniform-fiscal-year";
import { formatUniformCode } from "../src/lib/uniform-status";

const prisma = new PrismaClient();

/** Mật khẩu chung cho mọi tài khoản test. Chỉ tồn tại trên máy dev. */
const TEST_PASSWORD = "test123456";

// ─── Chốt chặn: không cho chạy nhầm lên DB thật ──────────────────────────────

function assertLocalDatabase(): void {
  if (process.env.UNIFORM_TESTDATA_FORCE === "1") return;
  const url = process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
  const isLocal = /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
  if (!isLocal) {
    console.error(
      `❌ DATABASE_URL không trỏ về localhost — từ chối đổ dữ liệu giả.\n` +
        `   Đây là dữ liệu TEST, đổ nhầm lên DB thật sẽ lẫn vào danh sách nhân viên.\n` +
        `   Nếu chắc chắn muốn chạy: UNIFORM_TESTDATA_FORCE=1 pnpm --filter @ctd/api db:seed-uniform-testdata`,
    );
    process.exit(1);
  }
}

// ─── Mốc thời gian ───────────────────────────────────────────────────────────

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** Mốc tương đối so với hôm nay — dùng cho các ca phụ thuộc "vừa mới xảy ra". */
const DAYS_AGO = (n: number) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - n));
};
const MONTHS_AGO = (n: number) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, now.getUTCDate()));
};

// ─── Cơ cấu tổ chức ──────────────────────────────────────────────────────────
// dept = true  → phòng ban  → Khối VP
// dept = false → công trường → Khối SITE

// businessUnit là nguồn DUY NHẤT để suy ra Miền (HC 22/09/2026: "miền dựa vào BU").
// Ba dạng cố ý khác nhau để kiểm đủ ba nhánh của lib/uniform-region.ts:
//   "BU-HCM"  → không đọc được từ mặt chữ, phải tra bảng uniform_bu_regions
//   "Miền Bắc" → tự đọc được ngay từ chuỗi
//   "BU-DN"   → có trong bảng
//   "Nam Long" → CỐ Ý bẫy: chứa chữ "Nam" nhưng KHÔNG phải miền ⇒ phải trả null
const ORGS = [
  { id: "ORG-VP-HC", name: "Phòng Hành chính",          dept: true,  businessUnit: "BU-HCM" },
  { id: "ORG-VP-IT", name: "Phòng Công nghệ thông tin", dept: true,  businessUnit: "Miền Bắc" },
  { id: "ORG-CT-A",  name: "Công trường Landmark A",    dept: false, businessUnit: "BU-DN" },
  { id: "ORG-CT-B",  name: "Công trường Vinhomes B",    dept: false, businessUnit: "Nam Long" },
];

/** Bảng HC khai BU nào thuộc miền nào. "Nam Long" cố ý KHÔNG khai. */
const BU_REGIONS = [
  { bu: "BU-HCM", region: "NAM",   note: "Trụ sở TP.HCM" },
  { bu: "BU-DN",  region: "TRUNG", note: "Khu vực Đà Nẵng" },
];

/**
 * MSNV cũ (BR-80). Thư ký thường cầm mã cũ dạng số thuần — khảo sát Workday cho
 * thấy 80% nhân viên vẫn dùng mã cũ, chỉ 4.6% có mã mới dạng EE.
 */
const ALIASES = [
  { aliasCode: "004404", employeeKey: "PA:EE24001404" },
  { aliasCode: "005501", employeeKey: "PA:EE25001501" },
];

const ORG_NAME = new Map(ORGS.map((o) => [o.id, o.name]));

// ─── Nhân viên ───────────────────────────────────────────────────────────────

interface TestEmployee {
  id: string;
  code: string;
  name: string;
  orgStructureId: string | null;
  /** Ghi đè tên phòng ban khi cố tình cho lệch với org (ca org không tra được). */
  department?: string | null;
  gender: string | null;
  dateEmployment: Date | null;
  officialDate: Date | null;
  dateQuit?: Date | null;
  businessUnit: string;
  jobTitle?: string | null;
  /** Mặc định `<mã>@coteccons.vn`. */
  businessEmail?: string;
  /** Ca đang kiểm — in ra bảng tổng kết cuối script. */
  caseNote: string;
}

// ─── Chỉ huy trưởng công trường ──────────────────────────────────────────────
// Mail cấp hàng CC chỉ huy trưởng = người quản lý đơn vị (orgManagerId) của công
// trường. Landmark A CÓ chỉ huy trưởng ⇒ kiểm đường tự động. Vinhomes B cố ý
// KHÔNG có ⇒ thanh "Cấp theo đợt" phải hiện ô cho HC nhập email tay.
const SITE_COMMANDER: TestEmployee = {
  id: "EE19000701", code: "EE19000701", name: "Võ Minh Trung",
  orgStructureId: "ORG-CT-A", gender: "nam",
  dateEmployment: d("2019-04-01"), officialDate: d("2019-06-01"), businessUnit: "CTD",
  jobTitle: "Chỉ huy trưởng Xây dựng",
  businessEmail: "uniform.cht.landmark@coteccons.vn",
  caseNote: "CHỈ HUY TRƯỞNG Công trường Landmark A ⇒ được CC khi cấp hàng cho công trường này",
};



// ─── ĐỢT TUYỂN — cả loạt cùng lên chính thức ──────────────────────────────────
// Kiểm màn hình cấp tiếp khi ĐÔNG người: panel có ô tìm + tick chọn, trang tạo
// yêu cầu có bảng cấp hàng loạt (size gợi ý theo lần nhận thử việc).
// Mỗi người: thử việc 60 ngày, lên chính thức 1–9 ngày trước, và ĐÃ nhận đồ thử
// việc (size khác nhau) — thực tế ai vào làm cũng được phát ngay. Lên chính thức
// chỉ còn cấp bù phần thiếu, size gợi ý theo lần nhận thử việc.

const CROWD_NAMES: Array<[string, "nam" | "nu"]> = [
  ["Nguyễn Hữu Phước", "nam"], ["Trần Quốc Bảo", "nam"], ["Lê Minh Khoa", "nam"],
  ["Võ Thị Hạnh", "nu"], ["Phạm Văn Tài", "nam"], ["Hoàng Thanh Sơn", "nam"],
  ["Đặng Thị Yến", "nu"], ["Bùi Văn An", "nam"], ["Huỳnh Tấn Lộc", "nam"],
  ["Trương Thị Mỹ", "nu"], ["Lý Văn Hùng", "nam"], ["Dương Minh Trí", "nam"],
];
const CROWD_THUN_NAM = ["M", "L", "XL", "L", "XXL", "M", "L", "XL", "3XL", "L", "M", "XL"];
const CROWD_SOMI_NAM = ["M", "L", "XL", "L", "2XL", "M", "L", "XL", "3XL", "L", "M", "XL"];
const CROWD_THUN_NU = ["S", "M", "L"];

const CROWD = CROWD_NAMES.map(([name, gender], i) => {
  const code = `EE26004${String(i + 1).padStart(3, "0")}`;
  const passedDaysAgo = (i % 9) + 1;
  return {
    employee: {
      id: code, code, name,
      orgStructureId: "ORG-CT-A", gender,
      dateEmployment: DAYS_AGO(passedDaysAgo + 60), officialDate: DAYS_AGO(passedDaysAgo), businessUnit: "CTD",
      caseNote: `Đợt tuyển · SITE · ${gender === "nam" ? "Nam" : "Nữ"} · lên chính thức ${passedDaysAgo} ngày trước · đã nhận đồ thử việc`,
    } satisfies TestEmployee,
    receivedProbation: true,
    gender,
    passedDaysAgo,
    sizeIndex: i,
  };
});

const EMPLOYEES: TestEmployee[] = [
  SITE_COMMANDER,

  // ── VP × NAM ───────────────────────────────────────────────────────────────
  {
    id: "EE24001404", code: "EE24001404", name: "Nguyễn Văn Bình",
    orgStructureId: "ORG-VP-HC", gender: "nam",
    dateEmployment: d("2022-03-01"), officialDate: d("2022-06-01"), businessUnit: "CTD",
    caseNote: "VP · Nam · Chính thức · thâm niên >= 2 năm (bậc GTE_2Y của chính sách cũ)",
  },
  {
    id: "EE25001501", code: "EE25001501", name: "Trần Minh Cường",
    orgStructureId: "ORG-VP-IT", gender: "nam",
    dateEmployment: d("2025-10-01"), officialDate: d("2026-01-01"), businessUnit: "CTD",
    caseNote: "VP · Nam · Chính thức · thâm niên < 2 năm (bậc LT_2Y của chính sách cũ)",
  },
  {
    id: "EE26000101", code: "EE26000101", name: "Lê Hoàng Duy",
    orgStructureId: "ORG-VP-IT", gender: "nam",
    dateEmployment: d("2026-09-01"), officialDate: d("2026-12-01"), businessUnit: "CTD",
    caseNote: "VP · Nam · THỬ VIỆC (officialDate còn ở tương lai)",
  },

  // ── VP × NỮ ────────────────────────────────────────────────────────────────
  {
    id: "EE24001405", code: "EE24001405", name: "Phạm Thị Hồng",
    orgStructureId: "ORG-VP-HC", gender: "nu",
    dateEmployment: d("2021-08-01"), officialDate: d("2021-11-01"), businessUnit: "CTD",
    caseNote: "VP · Nữ · Chính thức",
  },
  {
    id: "EE26000102", code: "EE26000102", name: "Vũ Thị Lan",
    orgStructureId: "ORG-VP-HC", gender: "nu",
    dateEmployment: d("2026-08-15"), officialDate: d("2026-11-15"), businessUnit: "CTD",
    caseNote: "VP · Nữ · THỬ VIỆC",
  },

  // ── SITE × NAM ─────────────────────────────────────────────────────────────
  {
    id: "EE25002002", code: "EE25002002", name: "Bùi Thanh Long",
    orgStructureId: "ORG-CT-A", gender: "nam",
    dateEmployment: d("2025-12-01"), officialDate: d("2026-03-01"), businessUnit: "CTD",
    caseNote: "SITE · Nam · Chính thức · thâm niên < 2 năm",
  },
  {
    id: "EE26002004", code: "EE26002004", name: "Ngô Văn Phúc",
    orgStructureId: "ORG-CT-B", gender: "nam",
    dateEmployment: d("2026-09-05"), officialDate: d("2026-12-05"), businessUnit: "CTD",
    caseNote: "SITE · Nam · THỬ VIỆC",
  },

  // ── SITE × NỮ ──────────────────────────────────────────────────────────────
  {
    id: "EE24002003", code: "EE24002003", name: "Hoàng Thị Mai",
    orgStructureId: "ORG-CT-A", gender: "nu",
    dateEmployment: d("2023-02-01"), officialDate: d("2023-05-01"), businessUnit: "CTD",
    caseNote: "SITE · Nữ · Chính thức",
  },
  {
    id: "EE26002005", code: "EE26002005", name: "Đặng Thị Ngọc",
    orgStructureId: "ORG-CT-B", gender: "nu",
    dateEmployment: d("2026-09-10"), officialDate: d("2026-12-10"), businessUnit: "CTD",
    caseNote: "SITE · Nữ · THỬ VIỆC",
  },

  // ── VỪA PASS THỬ VIỆC (việc 9 — HC 22/09/2026) ─────────────────────────────
  // Ngày chính thức nằm trong năm tài chính hiện tại và mới xảy ra, nên hai người
  // này phải xuất hiện trong danh sách "cần cấp tiếp".
  // Thử việc 2 tháng và ĐÃ NHẬN áo thử việc (xem PROBATION_ISSUES) — người vừa
  // lên chính thức mà "đã cấp 0" là dữ liệu không có thật.
  {
    id: "EE26003001", code: "EE26003001", name: "Phan Văn Tân",
    orgStructureId: "ORG-CT-A", gender: "nam",
    dateEmployment: DAYS_AGO(65), officialDate: DAYS_AGO(5), businessUnit: "CTD",
    caseNote: "SITE · Nam · VỪA lên chính thức 5 ngày trước, thử việc đã nhận 2 thun + 1 sơ mi + sổ tay ⇒ chỉ còn 2 sơ mi",
  },
  {
    id: "EE26003002", code: "EE26003002", name: "Đinh Thị Thu",
    orgStructureId: "ORG-VP-HC", gender: "nu",
    dateEmployment: DAYS_AGO(80), officialDate: DAYS_AGO(20), businessUnit: "CTD",
    caseNote: "VP · Nữ · lên chính thức 20 ngày trước, thử việc đã nhận 1 thun + sổ tay + VPP ⇒ đã đủ, KHÔNG vào danh sách cấp tiếp",
  },

  // ── Ca biên ────────────────────────────────────────────────────────────────
  {
    // id toàn số ⇒ tầng đồng bộ suy ra pháp nhân UNC (routes/assets.ts:1665)
    id: "1000123", code: "1000123", name: "Lý Thị Kim Chi",
    orgStructureId: "ORG-VP-IT", gender: "nu",
    dateEmployment: d("2022-01-10"), officialDate: d("2022-04-10"), businessUnit: "UNC",
    caseNote: "Pháp nhân UNICONS (id toàn số) — VB-3 nói UNC dùng chung định mức",
  },
  {
    id: "EE03000001", code: "EE03000001", name: "Trịnh Văn Sơn",
    orgStructureId: "ORG-VP-HC", gender: "nam",
    dateEmployment: d("2005-04-01"), officialDate: null, businessUnit: "CTD",
    caseNote: "KHÔNG có officialDate (OQ-33, lớp 2003–2008) ⇒ mặc định CHÍNH THỨC",
  },
  {
    id: "EE24009999", code: "EE24009999", name: "Cao Bảo Khánh",
    orgStructureId: "ORG-VP-IT", gender: null,
    dateEmployment: d("2023-06-01"), officialDate: d("2023-09-01"), businessUnit: "CTD",
    caseNote: "THIẾU giới tính ⇒ engine phải CHẶN, không được đoán",
  },
  {
    id: "EE24008888", code: "EE24008888", name: "Mai Tuấn Kiệt",
    orgStructureId: "ORG-KHONG-TON-TAI", department: "Đơn vị chưa đồng bộ",
    gender: "nam",
    dateEmployment: d("2023-07-01"), officialDate: d("2023-10-01"), businessUnit: "CTD",
    caseNote: "Org KHÔNG tra được ⇒ không suy ra được Khối ⇒ engine CHẶN",
  },
  {
    id: "EE22007777", code: "EE22007777", name: "Trương Văn Nghỉ",
    orgStructureId: "ORG-CT-A", gender: "nam",
    dateEmployment: d("2022-02-01"), officialDate: d("2022-05-01"),
    dateQuit: d("2026-03-31"), businessUnit: "CTD",
    caseNote: "ĐÃ NGHỈ VIỆC ⇒ ẩn khỏi tìm kiếm trừ khi bật includeInactive",
  },

  ...CROWD.map((c) => c.employee),

  // ── MỚI ONBOARD — đang thử việc, CHƯA nhận gì (Công trường A, thư ký uniform.tk.ct) ──
  // Test quy trình người mới: KHÔNG có thông báo tự động (thông báo cấp tiếp chỉ
  // dựa vào ngày chính thức) ⇒ thư ký tự tìm tên ở "Tạo yêu cầu" ⇒ hệ thống tra
  // định mức THỬ VIỆC: Nam 2 thun + 1 sơ mi + sổ tay · Nữ 1 thun + sổ tay.
  // Ngày chính thức = onboard + 60 ngày (thử việc 2 tháng), còn ở tương lai.
  {
    id: "EE26005001", code: "EE26005001", name: "Trần Văn Khải",
    orgStructureId: "ORG-CT-A", gender: "nam",
    dateEmployment: DAYS_AGO(1), officialDate: DAYS_AGO(-59), businessUnit: "CTD",
    caseNote: "MỚI ONBOARD hôm qua · SITE · Nam · thử việc · chưa nhận gì ⇒ 2 thun + 1 sơ mi + sổ tay",
  },
  {
    id: "EE26005002", code: "EE26005002", name: "Nguyễn Thị Hoa",
    orgStructureId: "ORG-CT-A", gender: "nu",
    dateEmployment: DAYS_AGO(2), officialDate: DAYS_AGO(-58), businessUnit: "CTD",
    caseNote: "MỚI ONBOARD 2 ngày trước · SITE · Nữ · thử việc · chưa nhận gì ⇒ 1 thun + sổ tay",
  },
  {
    id: "EE26005003", code: "EE26005003", name: "Lê Quang Vinh",
    orgStructureId: "ORG-CT-A", gender: "nam",
    dateEmployment: DAYS_AGO(3), officialDate: DAYS_AGO(-57), businessUnit: "CTD",
    caseNote: "MỚI ONBOARD 3 ngày trước · SITE · Nam · thử việc · chưa nhận gì ⇒ 2 thun + 1 sơ mi + sổ tay",
  },
  {
    // Chưa gán công trường / phòng ban ⇒ không suy ra được khối, không thuộc phạm vi
    // thư ký nào ⇒ KHÔNG ai nhận thông báo. HR phải gán đơn vị trên Workday trước.
    id: "EE26005004", code: "EE26005004", name: "Phạm Minh Tuấn",
    orgStructureId: null, department: null, gender: "nam",
    dateEmployment: DAYS_AGO(2), officialDate: DAYS_AGO(-58), businessUnit: "CTD",
    caseNote: "MỚI ONBOARD nhưng CHƯA GÁN ĐƠN VỊ ⇒ không thư ký nào thấy, không có thông báo",
  },
];

// ─── Nhân sự thuê ngoài (Mắt Bão) ────────────────────────────────────────────
// Công văn 2472/2024 tính theo THỜI GIAN LÀM VIỆC, không theo hợp đồng thử việc:
// đủ 1 tháng nhận đợt 1, đủ 3 tháng đạt tổng định mức.

const EXTERNALS = [
  {
    code: "MB-001", fullName: "Nguyễn Văn Bão", gender: "NAM",
    orgName: "Mắt Bão — Tổ vệ sinh", hireDate: MONTHS_AGO(2),
    caseNote: "Mắt Bão · làm 2 tháng ⇒ đã qua mốc 1 tháng, CHƯA tới mốc 3 tháng",
  },
  {
    code: "MB-002", fullName: "Trần Thị Bão", gender: "NU",
    orgName: "Mắt Bão — Tổ vệ sinh", hireDate: MONTHS_AGO(5),
    caseNote: "Mắt Bão · làm 5 tháng ⇒ đạt TỔNG định mức",
  },
  {
    code: "MB-003", fullName: "Lê Văn Mới", gender: "NAM",
    orgName: "Mắt Bão — Tổ bảo vệ", hireDate: DAYS_AGO(10),
    caseNote: "Mắt Bão · mới 10 ngày ⇒ CHƯA phát sinh định mức (khác 'định mức = 0')",
  },
];

// ─── Áo đã nhận lúc thử việc ─────────────────────────────────────────────────
// Số lượng khớp dòng THU_VIEC của chính sách mới (seed-uniform.ts):
//   SITE Nam thử việc: 2 thun + 1 sơ mi + sổ tay · SITE Nữ: 1 thun + sổ tay
//   VP Nữ thử việc: 1 thun + sổ tay + VPP.
// Sổ tay / VPP phát ngay lúc thử việc (định mức 1/năm) ⇒ lên chính thức KHÔNG còn nợ.
// Lên chính thức thì engine cấp BÙ cho đủ định mức cả năm (BR-22, TC-03):
//   Tân: 2 thun + 3 sơ mi − đã nhận ⇒ còn 0 thun, 2 sơ mi (tổng cả năm 5 áo).
// Tạo thành một yêu cầu ĐÃ ĐÓNG như thư ký làm thật, để màn hình lịch sử có dữ liệu.

interface ProbationIssue {
  employeeId: string;
  khoi: string;
  gender: string;
  secretaryEmail: string;
  issuedDaysAgo: number;
  lines: { itemCode: string; sizeCode: string; quantity: number }[];
}

const PROBATION_ISSUES: ProbationIssue[] = [
  {
    employeeId: "EE26003001", khoi: "SITE", gender: "NAM",
    secretaryEmail: "uniform.tk.ct@coteccons.vn",
    issuedDaysAgo: 58,
    lines: [
      { itemCode: "THUN_NAM", sizeCode: "L", quantity: 2 },
      { itemCode: "SOMI_NAM", sizeCode: "L", quantity: 1 },
      { itemCode: "SOTAY", sizeCode: "", quantity: 1 },
    ],
  },
  {
    employeeId: "EE26003002", khoi: "VP", gender: "NU",
    secretaryEmail: "uniform.tk.vp@coteccons.vn",
    issuedDaysAgo: 73,
    lines: [
      { itemCode: "THUN_NU", sizeCode: "M", quantity: 1 },
      { itemCode: "SOTAY", sizeCode: "", quantity: 1 },
      { itemCode: "VPP", sizeCode: "", quantity: 1 },
    ],
  },

  // Đợt tuyển: SITE Nam thử việc 2 thun + 1 sơ mi · SITE Nữ thử việc 1 thun.
  ...CROWD.filter((c) => c.receivedProbation).map((c): ProbationIssue => ({
    employeeId: c.employee.id,
    khoi: "SITE",
    gender: c.gender === "nam" ? "NAM" : "NU",
    secretaryEmail: "uniform.tk.ct@coteccons.vn",
    issuedDaysAgo: c.passedDaysAgo + 53,
    lines: c.gender === "nam"
      ? [
          { itemCode: "THUN_NAM", sizeCode: CROWD_THUN_NAM[c.sizeIndex % CROWD_THUN_NAM.length], quantity: 2 },
          { itemCode: "SOMI_NAM", sizeCode: CROWD_SOMI_NAM[c.sizeIndex % CROWD_SOMI_NAM.length], quantity: 1 },
          { itemCode: "SOTAY", sizeCode: "", quantity: 1 },
        ]
      : [
          { itemCode: "THUN_NU", sizeCode: CROWD_THUN_NU[c.sizeIndex % CROWD_THUN_NU.length], quantity: 1 },
          { itemCode: "SOTAY", sizeCode: "", quantity: 1 },
        ],
  })),
];

// ─── Tài khoản test ──────────────────────────────────────────────────────────
// Vai trò module nằm ở bảng uniform_role_assignments, KHÔNG phải User.extraRoles
// (extraRoles bị lọc qua VALID_ROLES nên giá trị lạ biến mất im lặng —
// xem lib/uniform-constants.ts, khối UNIFORM_ROLE).

interface TestUser {
  email: string;
  name: string;
  coreRole: string;
  uniformRole: string | null;
  scopes: { scopeType: string; scopeValue: string }[];
  caseNote: string;
}

const USERS: TestUser[] = [
  {
    email: "uniform.hc@coteccons.vn", name: "Hà — Hành chính", coreRole: "USER",
    uniformRole: "HC", scopes: [],
    caseNote: "HC: chốt số lượng, cấp phát, quản lý kho. Thấy TOÀN BỘ nhân viên.",
  },
  {
    email: "uniform.tk.vp@coteccons.vn", name: "Vy — Thư ký Văn phòng", coreRole: "USER",
    uniformRole: "SECRETARY",
    scopes: [
      { scopeType: "ORG", scopeValue: "ORG-VP-HC" },
      { scopeType: "ORG", scopeValue: "ORG-VP-IT" },
    ],
    caseNote: "Thư ký phạm vi ORG — chỉ thấy 2 phòng ban VP, KHÔNG thấy công trường",
  },
  {
    email: "uniform.tk.ct@coteccons.vn", name: "Tú — Thư ký Công trường A", coreRole: "USER",
    uniformRole: "SECRETARY",
    scopes: [{ scopeType: "ORG", scopeValue: "ORG-CT-A" }],
    caseNote: "Thư ký phạm vi HẸP — chỉ 1 công trường. Dùng để kiểm BR-01 chặn chéo.",
  },
  {
    email: "uniform.tk.dept@coteccons.vn", name: "Diệp — Thư ký theo tên phòng", coreRole: "USER",
    uniformRole: "SECRETARY",
    scopes: [{ scopeType: "DEPT_NAME", scopeValue: "Công trường Vinhomes B" }],
    caseNote: "Thư ký phạm vi DEPT_NAME (khớp theo text) — nhánh phạm vi thứ hai",
  },
  {
    email: "uniform.tk.noscope@coteccons.vn", name: "Nga — Thư ký chưa gán phạm vi", coreRole: "USER",
    uniformRole: "SECRETARY", scopes: [],
    caseNote: "Thư ký KHÔNG có phạm vi ⇒ KHÔNG thấy ai (mặc định đóng, không phải lỗi)",
  },
  {
    email: "uniform.manager@coteccons.vn", name: "Quân — Quản lý", coreRole: "USER",
    uniformRole: "MANAGER", scopes: [],
    caseNote: "MANAGER: CHỈ xem báo cáo. Không tạo yêu cầu, không chốt, không cấp.",
  },
  {
    email: "uniform.user@coteccons.vn", name: "Út — Nhân viên thường", coreRole: "USER",
    uniformRole: null, scopes: [],
    caseNote: "KHÔNG có vai trò đồng phục ⇒ bị chặn khỏi toàn bộ module (403)",
  },
];

// ─── Tồn kho ban đầu ─────────────────────────────────────────────────────────
// Cấp phát bị chặn khi tồn xuống âm (BR-52), nên phải có hàng trước khi test
// luồng cấp. Cố tình để MỘT ô gần cạn để kiểm đúng thông báo lỗi đó.

const DEFAULT_QTY_SIZED = 50;
const DEFAULT_QTY_NO_SIZE = 100;
/** Ô cố ý để cạn: "<mã item>/<mã size>" → số lượng nhập. */
const LOW_STOCK: Record<string, number> = { "SOMI_NAM/3XL": 1 };

async function main() {
  assertLocalDatabase();

  const admin = await prisma.user.findUnique({ where: { email: "admin@coteccons.vn" } });
  if (!admin) {
    console.error("❌ Chưa có admin@coteccons.vn. Chạy trước: pnpm --filter @ctd/api run db:seed-admin");
    process.exit(1);
  }

  // ── 1. Cơ cấu tổ chức ──────────────────────────────────────────────────────
  for (const org of ORGS) {
    await prisma.assetOrg.upsert({
      where: { id: org.id },
      update: { name: org.name, dept: org.dept, businessUnit: org.businessUnit },
      create: { id: org.id, name: org.name, dept: org.dept, businessUnit: org.businessUnit },
    });
  }
  console.log(`  ✓ ${ORGS.length} đơn vị (2 phòng ban ⇒ Khối VP · 2 công trường ⇒ Khối SITE)`);

  // ── 1b. Bảng BU → Miền ────────────────────────────────────────────────────
  for (const row of BU_REGIONS) {
    await prisma.uniformBuRegion.upsert({
      where: { bu: row.bu },
      update: { region: row.region, note: row.note, createdById: admin.id },
      create: { ...row, createdById: admin.id },
    });
  }
  console.log(`  ✓ ${BU_REGIONS.length} dòng BU → Miền (BU "Nam Long" cố ý không khai ⇒ phải ra null)`);

  // ── 2. Nhân viên ───────────────────────────────────────────────────────────
  for (const e of EMPLOYEES) {
    const department =
      e.department !== undefined
        ? e.department
        : e.orgStructureId
          ? ORG_NAME.get(e.orgStructureId) ?? null
          : null;
    const data = {
      code: e.code,
      name: e.name,
      department,
      orgStructureId: e.orgStructureId,
      gender: e.gender,
      businessEmail: e.businessEmail ?? `${e.code.toLowerCase()}@coteccons.vn`,
      jobTitle: e.jobTitle ?? null,
      dateEmployment: e.dateEmployment,
      officialDate: e.officialDate,
      dateQuit: e.dateQuit ?? null,
      businessUnit: e.businessUnit,
    };
    await prisma.assetEmployee.upsert({
      where: { id: e.id },
      update: data,
      create: { id: e.id, ...data },
    });
  }
  console.log(`  ✓ ${EMPLOYEES.length} nhân viên trong asset_employees (các tổ hợp định mức + ca biên + đợt tuyển ${CROWD.length} người)`);

  // Người quản lý đơn vị của mọi nhân viên Landmark A = chỉ huy trưởng.
  await prisma.assetEmployee.updateMany({
    where: { orgStructureId: SITE_COMMANDER.orgStructureId, id: { not: SITE_COMMANDER.id } },
    data: { orgManagerId: SITE_COMMANDER.id },
  });
  console.log(`  ✓ Chỉ huy trưởng ${ORG_NAME.get(SITE_COMMANDER.orgStructureId!)}: ${SITE_COMMANDER.name} <${SITE_COMMANDER.businessEmail}>`);

  // ── 2b. MSNV cũ ───────────────────────────────────────────────────────────
  for (const alias of ALIASES) {
    await prisma.uniformEmployeeAlias.upsert({
      where: { aliasCode: alias.aliasCode },
      update: { employeeKey: alias.employeeKey, source: "MANUAL", matchMethod: "MANUAL" },
      create: { ...alias, source: "MANUAL", matchMethod: "MANUAL", note: "Dữ liệu test" },
    });
  }
  console.log(`  ✓ ${ALIASES.length} ánh xạ MSNV cũ → mã mới (gõ mã cũ phải ra người)`);

  // ── 3. Nhân sự thuê ngoài ──────────────────────────────────────────────────
  for (const x of EXTERNALS) {
    const data = {
      fullName: x.fullName,
      gender: x.gender,
      khoi: "MAT_BAO",
      orgName: x.orgName,
      hireDate: x.hireDate,
      isActive: true,
      note: x.caseNote,
      createdById: admin.id,
    };
    await prisma.uniformExternalEmployee.upsert({
      where: { code: x.code },
      update: data,
      create: { code: x.code, ...data },
    });
  }
  console.log(`  ✓ ${EXTERNALS.length} nhân sự Mắt Bão (3 mốc thời gian của Công văn 2472)`);

  // ── 4. Tài khoản ───────────────────────────────────────────────────────────
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 10);
  for (const u of USERS) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { name: u.name, role: u.coreRole, passwordHash },
      create: { email: u.email, name: u.name, role: u.coreRole, passwordHash },
    });

    // Vai trò module — xoá hết rồi gán lại để chạy lại script cho kết quả xác định.
    await prisma.uniformRoleAssignment.deleteMany({ where: { userId: user.id } });
    if (u.uniformRole) {
      await prisma.uniformRoleAssignment.create({
        data: { userId: user.id, role: u.uniformRole, grantedById: admin.id },
      });
    }

    await prisma.uniformSecretaryScope.deleteMany({ where: { userId: user.id } });
    for (const s of u.scopes) {
      await prisma.uniformSecretaryScope.create({
        data: { userId: user.id, scopeType: s.scopeType, scopeValue: s.scopeValue, grantedById: admin.id },
      });
    }
  }
  console.log(`  ✓ ${USERS.length} tài khoản test (mật khẩu chung: ${TEST_PASSWORD})`);

  // ── 5. Tồn kho ─────────────────────────────────────────────────────────────
  const items = await prisma.uniformItem.findMany({ include: { sizes: true } });
  if (items.length === 0) {
    console.error("❌ Chưa có danh mục vật phẩm. Chạy trước: pnpm --filter @ctd/api run db:seed-uniform");
    process.exit(1);
  }

  let stockRows = 0;
  for (const item of items) {
    const targets: { sizeId: string | null; label: string }[] = item.hasSize
      ? item.sizes.map((s) => ({ sizeId: s.id, label: `${item.code}/${s.code}` }))
      : [{ sizeId: null, label: item.code }];

    for (const t of targets) {
      const refId = `seed-testdata:${t.label}`;
      const existed = await prisma.uniformStockTransaction.findFirst({
        where: { refType: "SEED_TESTDATA", refId },
        select: { id: true },
      });
      if (existed) continue;

      const quantity =
        LOW_STOCK[t.label] ?? (item.hasSize ? DEFAULT_QTY_SIZED : DEFAULT_QTY_NO_SIZE);
      await prisma.uniformStockTransaction.create({
        data: {
          itemId: item.id,
          sizeId: t.sizeId,
          trxType: "RECEIPT",
          quantity,
          refType: "SEED_TESTDATA",
          refId,
          createdById: admin.id,
          note: "Nhập kho dữ liệu test",
        },
      });
      stockRows += 1;
    }
  }
  console.log(
    stockRows > 0
      ? `  ✓ ${stockRows} dòng nhập kho (mỗi ô ${DEFAULT_QTY_SIZED}/${DEFAULT_QTY_NO_SIZE}, riêng SOMI_NAM size 3XL chỉ 1 để test chặn âm kho)`
      : `  · Tồn kho test đã có sẵn, không nhập thêm`,
  );

  // ── 6. Áo đã nhận lúc thử việc ─────────────────────────────────────────────
  // Xoá rồi tạo lại ⇒ chạy lại script thì ngày tương đối được làm mới. Nhận diện
  // bản cũ bằng ghi chú + nhân viên (mã đổi theo ngày nên không dùng làm khoá).
  // Mã theo ĐÚNG định dạng yêu cầu thật (DP-YYMMDD-XXXX), đuôi = 4 số cuối mã NV.
  const hc = await prisma.user.findUniqueOrThrow({ where: { email: "uniform.hc@coteccons.vn" } });
  const SEED_NOTE = "Áo thử việc (dữ liệu test)";
  for (const [index, pi] of PROBATION_ISSUES.entries()) {
    const emp = EMPLOYEES.find((e) => e.id === pi.employeeId)!;
    const code = formatUniformCode(DAYS_AGO(pi.issuedDaysAgo + 1), emp.code);
    const olds = await prisma.uniformRequest.findMany({
      where: {
        OR: [
          { code: `UNI-SEED-TV-${emp.code}` }, // định dạng cũ của seed — dọn nốt nếu còn
          { note: SEED_NOTE, lines: { some: { employeeKey: `PA:${emp.id}` } } },
        ],
      },
      include: { lines: { select: { id: true } } },
    });
    for (const old of olds) {
      await prisma.uniformRequest.delete({ where: { id: old.id } }); // lines/issues cascade
      await prisma.uniformStockTransaction.deleteMany({
        where: { refType: "UNIFORM_ISSUE", refId: { in: old.lines.map((l) => l.id) } },
      });
    }

    const secretary = await prisma.user.findUniqueOrThrow({ where: { email: pi.secretaryEmail } });
    const issuedAt = DAYS_AGO(pi.issuedDaysAgo);
    const receivedAt = DAYS_AGO(pi.issuedDaysAgo - 2);
    const request = await prisma.uniformRequest.create({
      data: {
        code,
        // FY theo ngày cấp thật — seed chạy sát đầu FY thì phần thử việc rơi vào FY trước.
        fiscalYear: fiscalYearOf(issuedAt),
        createdById: secretary.id,
        secretaryUserId: secretary.id,
        secretaryName: secretary.name,
        secretaryEmail: secretary.email,
        status: "CLOSED",
        note: SEED_NOTE,
        createdAt: DAYS_AGO(pi.issuedDaysAgo + 1),
        submittedAt: DAYS_AGO(pi.issuedDaysAgo + 1),
        closedAt: receivedAt,
        // HC nhập ở bước cấp: ngày hàng rời kho + mã phiếu OM (dạng OM-YYYY-NNNN).
        deliveryDate: issuedAt,
        omCode: `OM-${issuedAt.getUTCFullYear()}-${String(701 + index).padStart(4, "0")}`,
      },
    });

    const lineIds: string[] = [];
    for (const l of pi.lines) {
      const item = items.find((i) => i.code === l.itemCode);
      if (!item) throw new Error(`Thiếu món ${l.itemCode} — chạy lại db:seed-uniform`);
      const size = item.hasSize ? item.sizes.find((s) => s.code === l.sizeCode) ?? item.sizes[0] ?? null : null;
      const line = await prisma.uniformRequestLine.create({
        data: {
          uniformRequestId: request.id,
          employeeKey: `PA:${emp.id}`,
          employeeName: emp.name,
          employeeCode: emp.code,
          employeeEmail: `${emp.code.toLowerCase()}@coteccons.vn`,
          khoi: pi.khoi,
          gender: pi.gender,
          employmentGroup: "THU_VIEC",
          itemId: item.id,
          sizeId: size?.id ?? null,
          qtyRequested: l.quantity,
          qtyApproved: l.quantity,
          qtyIssued: l.quantity,
          status: "RECEIVED",
          createdAt: DAYS_AGO(pi.issuedDaysAgo + 1),
        },
      });
      lineIds.push(line.id);
      const trx = await prisma.uniformStockTransaction.create({
        data: {
          itemId: item.id,
          sizeId: size?.id ?? null,
          trxType: "ISSUE",
          quantity: -l.quantity,
          refType: "UNIFORM_ISSUE",
          refId: line.id,
          createdById: hc.id,
          note: `Cấp cho ${emp.name} (đợt 1)`,
        },
      });
      await prisma.uniformIssue.create({
        data: {
          requestLineId: line.id,
          batchNo: 1,
          quantity: l.quantity,
          issuedById: hc.id,
          issuedAt,
          stockTransactionId: trx.id,
          note: "Cấp áo thử việc",
        },
      });
    }

    await prisma.uniformReceipt.create({
      data: { uniformRequestId: request.id, confirmedById: secretary.id, confirmedAt: receivedAt, note: "Đã nhận đủ" },
    });
    // Lịch sử ĐỦ các mốc như khi làm thật (BR-60) — màn hình Tiến trình dựa vào đây
    // để ghi ngày từng bước: gửi → HC chốt → cấp → thư ký xác nhận → đóng.
    const submittedAt = DAYS_AGO(pi.issuedDaysAgo + 1);
    const approvedAt = new Date(submittedAt.getTime() + 4 * 3_600_000);
    const H = (data: {
      lineId?: string; fromStatus: string | null; toStatus: string; actorId: string; reason?: string; createdAt: Date;
    }) => ({ uniformRequestId: request.id, lineId: data.lineId ?? null, reason: data.reason ?? null, ...data });
    await prisma.uniformStatusHistory.createMany({
      data: [
        H({ fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: secretary.id, createdAt: submittedAt }),
        ...lineIds.map((id) => H({ lineId: id, fromStatus: "PENDING", toStatus: "APPROVED", actorId: hc.id, createdAt: approvedAt })),
        H({ fromStatus: "SUBMITTED", toStatus: "IN_PROGRESS", actorId: hc.id, reason: "Tự động theo trạng thái các dòng", createdAt: approvedAt }),
        ...lineIds.map((id) => H({ lineId: id, fromStatus: "APPROVED", toStatus: "FULLY_ISSUED", actorId: hc.id, reason: "Cấp đợt 1", createdAt: issuedAt })),
        H({ fromStatus: "IN_PROGRESS", toStatus: "COMPLETED", actorId: hc.id, reason: "Tự động theo trạng thái các dòng", createdAt: issuedAt }),
        ...lineIds.map((id) => H({ lineId: id, fromStatus: "FULLY_ISSUED", toStatus: "RECEIVED", actorId: secretary.id, createdAt: receivedAt })),
        H({ fromStatus: "COMPLETED", toStatus: "CLOSED", actorId: secretary.id, reason: "Tự động theo trạng thái các dòng", createdAt: receivedAt }),
      ],
    });
  }
  console.log(`  ✓ ${PROBATION_ISSUES.length} yêu cầu áo thử việc đã đóng (người vừa lên chính thức có lịch sử nhận)`);

  // ── Tổng kết ───────────────────────────────────────────────────────────────
  console.log(`
┌──────────────────────────────────────────────────────────────────────────────┐
│  TÀI KHOẢN TEST — mật khẩu tất cả: ${TEST_PASSWORD.padEnd(42)}│
└──────────────────────────────────────────────────────────────────────────────┘`);
  for (const u of USERS) {
    console.log(`  ${u.email.padEnd(36)} ${u.uniformRole ?? "(không vai trò)"}`);
    console.log(`  ${" ".repeat(36)} ${u.caseNote}`);
  }

  console.log(`
┌──────────────────────────────────────────────────────────────────────────────┐
│  NHÂN VIÊN TEST — gõ mã vào ô "Tìm nhân viên"                                │
└──────────────────────────────────────────────────────────────────────────────┘`);
  for (const e of EMPLOYEES) {
    console.log(`  ${e.code.padEnd(12)} ${e.name.padEnd(22)} ${e.caseNote}`);
  }
  for (const x of EXTERNALS) {
    console.log(`  ${x.code.padEnd(12)} ${x.fullName.padEnd(22)} ${x.caseNote}`);
  }

  console.log(`
  ⚠️ Engine định mức TỪ CHỐI tính khi chính sách còn DRAFT.
     Vào /uniform/policies bấm "Kích hoạt" trước khi test luồng định mức.
`);
}

main()
  .catch((err) => {
    console.error("❌ Seed thất bại:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
