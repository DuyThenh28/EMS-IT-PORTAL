/**
 * NHẬP LỊCH SỬ CẤP PHÁT ĐỒNG PHỤC TỪ FILE EXCEL CỦA HC (BR-80 → BR-84).
 *
 *   pnpm --filter @ctd/api db:import-uniform-legacy -- "<file.xlsx>"            # chạy thử, KHÔNG ghi DB
 *   pnpm --filter @ctd/api db:import-uniform-legacy -- "<file.xlsx>" --apply    # ghi thật
 *   … --sheets "SITE-FY 2026,VP - 2026"   chỉ đọc các sheet này (file có sheet nháp / bản sao)
 *   … --company CTD                        công ty của file (mặc định UNC) — người tạm, ghép tên
 *   … --replaces "<tên file cũ>.xlsx"      HC gửi bản MỚI của file (tên khác): xoá yêu cầu nhập từ file cũ
 *                                          rồi nhập file mới thay — không có thì đợt cấp cũ bị cộng TRÙNG (23/10/2026).
 *                                          Nhiều file cũ: lặp cờ hoặc cách nhau bằng dấu "|".
 *
 * Đọc mọi sheet có cột "MSNV" (file "UNC - DONG PHUC - MASTER": SITE - NEW, VP - …), hoặc
 * đúng các sheet ở --sheets. File CTD (03/10/2026, "CTD 2027 - CAP PHAT ONBOARD"): SITE-FY 2026,
 * SITE - 2027 NEW, VP - 2026, VP - 2027 — các sheet khác là bản gốc / danh sách con trùng người.
 * Mỗi dòng Excel = MỘT ĐỢT cấp cho một người (thử việc / lên chính thức là hai dòng),
 * nhập thành yêu cầu `source = LEGACY_IMPORT` đã cấp xong (BR-84) để engine định
 * mức trừ đúng phần đã nhận. Hai cột "Cấp trước đó" / "TOTAL CẤP" chỉ dùng đối
 * chiếu, KHÔNG nhập thêm — nhập thì cộng trùng.
 *
 * Ghép nhân viên (BR-81):
 *   Mắt Bão  → uniform_external_employees theo mã MB… (file HC là nguồn gốc của
 *              khối này — chưa có thì tạo).
 *   Unicons / CTD → asset_employees theo mã, rồi họ tên + nơi làm, rồi NHÂN VIÊN WORKDAY
 *              theo họ tên + ngày vào làm (mã trong file HC là mã CŨ, Workday chỉ có mã EE…)
 *              — chỉ khi trùng đúng một người. Mã cũ khớp người KHÁC TÊN (mã CTD trùng mã
 *              UNC) thì không nhận.
 * Người file ghi "Chưa cập nhật" mã (Thy 01/10/2026: vẫn nhập, để "Chưa cập nhật"):
 * giữ chỗ bằng mã nội bộ `CCN-…` (NO_CODE_PREFIX), giao diện hiện "Chưa cập nhật".
 * Mắt Bão → uniform_external_employees; Unicons → asset_employees (manualOverride,
 * id không đụng id PA). Khi có mã thật thì đối chiếu và gộp về người thật.
 * Mã trong file = MÃ NHÂN VIÊN CŨ ⇒ lưu vào uniform_employee_aliases (BR-83), gõ
 * mã cũ vẫn tìm ra người, các bảng hiện thêm cột "Mã NV cũ".
 * Dòng có mã mà không ghép được KHÔNG bị bỏ qua im lặng (BR-82): liệt kê trong
 * báo cáo CSV để HC xác nhận.
 *
 * Không đụng kho: hàng đã cấp trước khi có hệ thống không trừ tồn kho hiện tại.
 * Chạy lại an toàn: xoá các yêu cầu do chính script này tạo TỪ CÙNG FILE (đánh dấu ở
 * `note`: "[Nhập từ Excel HC] <tên file> · …") rồi nhập lại — file khác giữ nguyên.
 *
 * `--stub-missing` (CHỈ localhost): tạo tạm nhân viên Unicons chưa có trong
 * asset_employees, id = mã nhân viên — đúng khoá Power Automate dùng cho Unicons,
 * nên lần đồng bộ PA kế tiếp ghi đè bằng dữ liệu thật.
 */
import "dotenv/config";
import { createHash, randomBytes } from "crypto";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { basename, join } from "path";
import { PrismaClient } from "@prisma/client";
import JSZip from "jszip";
import { fiscalYearOf } from "../src/lib/uniform-fiscal-year";
import { formatUniformCode } from "../src/lib/uniform-status";
import { NO_CODE_PREFIX } from "../src/lib/uniform-constants";
import { CCN_PAIRS } from "./uniform-ccn-pairs";

const prisma = new PrismaClient();
const MARK = "[Nhập từ Excel HC]";
/** File HC ghi "từ 01/07/2025" — dòng không có ngày cấp thì không sớm hơn mốc này. */
const PROGRAM_START = new Date(Date.UTC(2025, 6, 1));

/**
 * Năm tài chính của một đợt cấp trong file HC = năm của NGÀY VÀO LÀM (không sớm hơn
 * FY2026 — file bắt đầu từ 01/07/2025), KHÔNG phải năm của ngày cấp.
 * Thy 02/10/2026: file HC là cấp ONBOARD — thử việc rồi bù khi lên chính thức, chung
 * MỘT định mức. Xếp theo ngày cấp thì người vào 04/2026, nhận áo chính thức 09/2026 bị
 * tách làm hai năm (hai bảng định mức, FY2027 báo "còn thiếu" dù HC đã cấp đủ).
 */
function onboardingFiscalYear(r: { hireDate: Date | null; issuedAt: Date }, personHire?: Date | null): number {
  const base = personHire ?? r.hireDate ?? r.issuedAt;
  return fiscalYearOf(base < PROGRAM_START ? PROGRAM_START : base);
}

// ─── Đọc .xlsx (jszip, không kéo thư viện Excel) ─────────────────────────────

type CellValue = string | number | null;

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

/** Nối mọi <t> trong một khối (chuỗi rich-text bị cắt thành nhiều <r><t>). */
function textOf(xml: string): string {
  return [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1])).join("");
}

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+/g, "")) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

async function readWorkbook(path: string): Promise<Map<string, CellValue[][]>> {
  const zip = await JSZip.loadAsync(readFileSync(path));
  const read = async (p: string) => (await zip.file(p)?.async("string")) ?? "";
  const shared = [...(await read("xl/sharedStrings.xml")).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  const rels = new Map(
    [...(await read("xl/_rels/workbook.xml.rels")).matchAll(/<Relationship\b[^>]*>/g)].map((m) => [
      /Id="([^"]+)"/.exec(m[0])![1],
      /Target="([^"]+)"/.exec(m[0])![1],
    ]),
  );
  const sheets = new Map<string, CellValue[][]>();
  for (const m of (await read("xl/workbook.xml")).matchAll(/<sheet\b[^>]*>/g)) {
    const name = decodeXml(/name="([^"]+)"/.exec(m[0])![1]);
    const target = rels.get(/r:id="([^"]+)"/.exec(m[0])![1])!;
    const xml = await read(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
    const rows: CellValue[][] = [];
    for (const r of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const rowNo = Number(/\br="(\d+)"/.exec(r[0])?.[1] ?? rows.length + 1);
      const cells: CellValue[] = [];
      for (const c of (r[1] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1];
        const body = c[2] ?? "";
        const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
        const type = /\bt="([^"]+)"/.exec(attrs)?.[1];
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let value: CellValue = null;
        if (type === "s" && v !== undefined) value = shared[Number(v)] ?? null;
        else if (type === "inlineStr") value = textOf(body);
        else if (type === "str" || type === "e") value = v !== undefined ? decodeXml(v) : null;
        else if (type === "b") value = v === "1" ? 1 : 0;
        else if (v !== undefined) value = Number(v);
        cells[ref ? colIndex(ref) : cells.length] = value;
      }
      rows[rowNo - 1] = cells;
    }
    sheets.set(name, Array.from(rows, (r) => r ?? []));
  }
  return sheets;
}

// ─── Chuẩn hoá ──────────────────────────────────────────────────────────────

const norm = (v: unknown) => String(v ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
/** Khoá so tiêu đề cột: bỏ dấu, hoa thường, khoảng trắng ("Size  sơmi" = "Size Sơ mi"). */
const headerKey = (v: unknown) =>
  norm(v).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]/g, "");
const nameKey = (v: unknown) => norm(v).toLowerCase();
const num = (v: unknown) => (typeof v === "number" ? v : Number(norm(v)) || 0);

/**
 * Ô ngày: số serial Excel (khoảng 2000–2100), hoặc CHỮ dạng ngày/tháng/năm ("01/04/2026",
 * "12/5/2026" — 17 dòng "Ngày vào làm" trong file HC gõ tay như vậy). Còn lại ("Chưa cập
 * nhật", tên người…) là không có ngày.
 */
function dateOf(v: unknown): Date | null {
  if (typeof v === "string") {
    const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/.exec(v);
    if (!m) return null;
    const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
    return new Date(Date.UTC(y, mo - 1, d));
  }
  if (typeof v !== "number" || v < 36526 || v > 73051) return null;
  return new Date(Math.round((v - 25569) * 86_400_000));
}

/** "MB-'03032", "MB/03032", " 103113 " → "MB03032", "103113". Không phải mã thì null. */
function cleanCode(v: unknown): string | null {
  const s = norm(v).toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /\d{3,}/.test(s) ? s : null;
}

function cleanSize(v: unknown): string | null {
  const s = norm(v).toUpperCase().replace(/\s/g, "");
  if (!s || s === "0") return null;
  return s.replace(/^XXXL$/, "3XL").replace(/^XXL$/, "2XL");
}

// ─── Dòng Excel → đợt cấp ───────────────────────────────────────────────────

interface LegacyRow {
  sheet: string;
  rowNo: number;
  unit: string; // "UNC" | "Mắt Bão" | "BO"
  isMatBao: boolean;
  khoi: "VP" | "SITE" | "MAT_BAO";
  secretary: string; // email hoặc tên như HC ghi
  place: string;
  rawCode: string;
  code: string | null;
  name: string;
  group: "THU_VIEC" | "CHINH_THUC";
  gender: "NAM" | "NU" | null;
  hireDate: Date | null;
  issued: { item: string; size: string | null; qty: number }[];
  prior: number;
  totalAfter: number;
  needsMore: boolean;
  om: string | null;
  issuedAt: Date;
  issuedAtEstimated: boolean;
  inTransit: boolean;
}

/** Tiêu đề hai tầng (VP: "Đơn vị", "VP/ Site" nằm ở dòng trên) ⇒ ô trống lấy chữ dòng trên. */
function headerMap(rows: CellValue[][], hi: number): Map<string, number> {
  const map = new Map<string, number>();
  const width = Math.max(rows[hi].length, rows[hi - 1]?.length ?? 0);
  for (let c = 0; c < width; c++) {
    const label = norm(rows[hi][c]) || norm(rows[hi - 1]?.[c]);
    const key = headerKey(label);
    if (key && !map.has(key)) map.set(key, c);
  }
  return map;
}

function parseSheet(sheet: string, rows: CellValue[][]): { rows: LegacyRow[]; skipped: string[] } {
  const hi = rows.findIndex((r) => r.some((c) => headerKey(c) === "msnv"));
  if (hi < 1) return { rows: [], skipped: [] };
  const H = headerMap(rows, hi);
  const at = (r: CellValue[], ...labels: string[]) => {
    for (const l of labels) {
      const i = H.get(headerKey(l));
      if (i !== undefined) return r[i] ?? null;
    }
    return null;
  };
  const out: LegacyRow[] = [];
  const skipped: string[] = [];
  rows.slice(hi + 1).forEach((r, i) => {
    const rowNo = hi + 2 + i;
    // Sheet "SITE - 2027 NEW" của CTD bỏ trống STT ⇒ nhận dòng có STT HOẶC có MSNV.
    if (!norm(at(r, "Họ và tên")) || (typeof at(r, "STT") !== "number" && !norm(at(r, "MSNV")))) return;
    const unit = norm(at(r, "Đơn vị", "Công ty"));
    const isMatBao = unit.toLowerCase() === "mắt bão";
    const vpSite = norm(at(r, "VP/ Site")).toUpperCase();
    const isVp = vpSite === "BO" || unit === "BO" || /^vp\b/i.test(sheet);
    const gender = /^n[ữu]/i.test(norm(at(r, "Giới Tính"))) ? "NU" : /^nam/i.test(norm(at(r, "Giới Tính"))) ? "NAM" : null;

    // Cột THỰC TẾ cấp phát. File CTD: "THUN NAM / SƠ MI / THUN NỮ" (FY2026, cột "Áo thun /
    // Áo sơmi" đứng trước là ĐỀ XUẤT — không lấy), "Áo thun nam cấp phát" … (FY2027).
    const shirtM = num(at(r, "Thun nam", "Áo thun", "Áo thun nam cấp phát", "Áo thun cấp phát"));
    const shirtF = num(at(r, "Thun nu", "Thun nữ", "Áo thun nữ cấp phát"));
    const shirt = num(at(r, "Sơ mi", "Áo sơ mi", "Áo sơmi cấp phát"));
    const issued: LegacyRow["issued"] = [];
    // VP ghi chung cột "Áo thun" — nữ thì là thun nữ.
    const thunNam = gender === "NU" ? 0 : shirtM;
    const thunNu = shirtF + (gender === "NU" ? shirtM : 0);
    const sizeNam = cleanSize(at(r, "Size thun nam", "Size áo thun nam", "Size thun", "Size áo thun"));
    const sizeNu = cleanSize(at(r, "Size thun nữ", "Size áo thun nữ")) ?? (gender === "NU" ? sizeNam : null);
    if (thunNam > 0) issued.push({ item: "THUN_NAM", size: sizeNam, qty: thunNam });
    if (thunNu > 0) issued.push({ item: "THUN_NU", size: sizeNu, qty: thunNu });
    if (shirt > 0) issued.push({ item: "SOMI_NAM", size: cleanSize(at(r, "Size sơmi", "Size Sơ mi", "Size áo sơmi")), qty: shirt });
    const notebook = num(at(r, "Sổ tay"));
    if (notebook > 0) issued.push({ item: "SOTAY", size: null, qty: notebook });
    const vpp = num(at(r, "VPP"));
    if (vpp > 0) issued.push({ item: "VPP", size: null, qty: vpp });

    const hireDate = dateOf(at(r, "Ngày vào làm", "Ngày vào làm/ ngày chuyển HD"));
    const group = /ch[íi]nh th[ứu]c/i.test(norm(at(r, "Loại hợp đồng"))) ? "CHINH_THUC" : "THU_VIEC";
    // Cột giao nhận ở SITE bị lệch ở nhiều dòng ⇒ chỉ tin ô nào thật sự là ngày.
    const realDate = dateOf(at(r, "Ngày CP")) ?? dateOf(at(r, "Ngày chuyển phát")) ?? dateOf(at(r, "Chuyển phát"));
    let issuedAt = realDate;
    if (!issuedAt) {
      const base = hireDate ?? PROGRAM_START;
      const guess = new Date(base);
      if (group === "CHINH_THUC") guess.setUTCMonth(guess.getUTCMonth() + 2);
      issuedAt = guess < PROGRAM_START ? PROGRAM_START : guess;
    }
    const omRaw = norm(at(r, "OM"));
    const deliveryText = r.map(norm).join(" | ");
    const rawCode = norm(at(r, "MSNV"));
    const row: LegacyRow = {
      sheet,
      rowNo,
      unit,
      isMatBao,
      khoi: isMatBao ? "MAT_BAO" : isVp ? "VP" : "SITE",
      secretary: norm(at(r, "Email thư ký")) || norm(at(r, "Thư ký")) || norm(at(r, "Thư ký xác nhận")),
      place: norm(at(r, "PB/ CT")),
      rawCode,
      code: cleanCode(rawCode),
      name: norm(at(r, "Họ và tên")),
      group,
      gender,
      hireDate,
      issued,
      prior: num(at(r, "Cấp trước đó", "SL áo cấp trước đó", "Đã được cấp trước đó")),
      totalAfter: num(at(r, "TOTAL CẤP", "TOTAL áo đã cấp - Đợt 1", "Tổng SL áo đã cấp theo định mức", "Total cấp phát")),
      needsMore: /c[ầa]n b[ổo] sung/i.test(norm(at(r, "Tình trạng - đợt 1", "Tình trạng"))),
      om: /^[A-Z]{3,}[A-Z]*\d{4,}$/i.test(omRaw) ? omRaw.toUpperCase() : null,
      issuedAt,
      issuedAtEstimated: !realDate,
      inTransit: /đang chuyển phát/i.test(deliveryText),
    };
    if (issued.length === 0) skipped.push(`${sheet}!${rowNo} ${row.name}: không có món nào được cấp`);
    else out.push(row);
  });
  return { rows: out, skipped };
}

// ─── Ghép nhân viên ─────────────────────────────────────────────────────────

interface Resolved {
  employeeKey: string;
  method: "CODE" | "NAME" | "WORKDAY" | "ALIAS" | "PREVIOUS" | "MB_EXISTING" | "MB_CREATE" | "STUB" | "NO_CODE";
  code: string | null;
}

/** Mã giữ chỗ cố định theo tên + nơi làm ⇒ chạy lại ra đúng mã cũ, không đẻ người mới. */
const placeholderCode = (r: { name: string; place: string }) =>
  NO_CODE_PREFIX + createHash("sha1").update(`${nameKey(r.name)}|${headerKey(r.place)}`).digest("hex").slice(0, 8).toUpperCase();

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  const apply = args.includes("--apply");
  const stubMissing = args.includes("--stub-missing");
  const argVal = (flag: string) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] ?? null : null;
  };
  const onlySheets = argVal("--sheets")?.split(",").map((x) => x.trim()).filter(Boolean) ?? null;
  const company = (argVal("--company") ?? "UNC").toUpperCase();
  const fileTag = `${MARK} ${basename(file ?? "")} ·`;
  // Bản cũ của CÙNG file HC (tên khác) — xoá rồi nhập thay, và dùng lại người đã ghép ở bản cũ.
  const replaced = args
    .flatMap((a, i) => (a === "--replaces" ? (args[i + 1] ?? "").split("|") : []))
    .map((x) => basename(x.trim()))
    .filter(Boolean);
  const ownTags = [fileTag, ...replaced.map((n) => `${MARK} ${n} ·`)];
  const ownWhere = { source: "LEGACY_IMPORT", OR: ownTags.map((t) => ({ note: { startsWith: t } })) };
  if (!file) {
    console.error('Cách dùng: db:import-uniform-legacy -- "<file.xlsx>" [--apply] [--stub-missing] [--sheets "A,B"] [--company CTD] [--replaces "<file cũ>.xlsx"]');
    process.exit(1);
  }
  const url = process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
  const isLocal = /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
  if (stubMissing && !isLocal) {
    console.error("❌ --stub-missing chỉ dùng trên DB localhost (tạo nhân viên tạm).");
    process.exit(1);
  }

  const book = await readWorkbook(file);
  const rows: LegacyRow[] = [];
  const skipped: string[] = [];
  if (onlySheets) {
    const missing = onlySheets.filter((s) => !book.has(s));
    if (missing.length) throw new Error(`File không có sheet: ${missing.join(", ")}`);
  }
  for (const [name, data] of book) {
    if (onlySheets && !onlySheets.includes(name)) continue;
    const parsed = parseSheet(name, data);
    if (parsed.rows.length || parsed.skipped.length) console.log(`  · ${name}: ${parsed.rows.length} đợt cấp`);
    rows.push(...parsed.rows);
    skipped.push(...parsed.skipped);
  }

  const items = await prisma.uniformItem.findMany({ include: { sizes: true } });
  const itemByCode = new Map(items.map((i) => [i.code, i]));
  for (const code of ["THUN_NAM", "THUN_NU", "SOMI_NAM", "SOTAY", "VPP"]) {
    if (!itemByCode.has(code)) throw new Error(`Thiếu món ${code} — chạy db:seed-uniform trước`);
  }
  const actor =
    (await prisma.uniformRoleAssignment.findFirst({ where: { role: "HC" }, orderBy: { createdAt: "asc" }, select: { userId: true } }))?.userId ??
    (await prisma.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } }))?.id;
  if (!actor) throw new Error("Không có tài khoản HC/ADMIN nào để đứng tên các bản ghi nhập");

  // Nhân viên PA: theo id (Unicons: id = mã), theo code, theo tên.
  const uncCodes = [...new Set(rows.filter((r) => !r.isMatBao && r.code).map((r) => r.code!))];
  const pa = await prisma.assetEmployee.findMany({
    where: { OR: [{ id: { in: uncCodes } }, { code: { in: uncCodes } }, { name: { in: [...new Set(rows.map((r) => r.name))] } }] },
    select: { id: true, code: true, name: true, department: true },
  });
  const paByCode = new Map<string, string>();
  for (const e of pa) {
    paByCode.set(e.id.toUpperCase(), e.id);
    if (e.code) paByCode.set(e.code.toUpperCase(), e.id);
  }
  // BR-81 bước "họ tên + phòng ban": tên tiếng Việt trùng nhiều (file có hai "Phạm Văn
  // Tiến" ở hai công trường) ⇒ KHÔNG ghép chỉ theo tên, phải trùng cả nơi làm.
  const paByNamePlace = new Map<string, string[]>();
  for (const e of pa) {
    const k = `${nameKey(e.name)}|${headerKey(e.department)}`;
    paByNamePlace.set(k, [...(paByNamePlace.get(k) ?? []), e.id]);
  }
  const external = await prisma.uniformExternalEmployee.findMany({ select: { id: true, code: true, fullName: true } });
  const extByCode = new Map(external.map((e) => [e.code.toUpperCase(), e.id]));
  for (const e of await prisma.assetEmployee.findMany({ where: { id: { startsWith: NO_CODE_PREFIX } }, select: { id: true } })) {
    paByCode.set(e.id.toUpperCase(), e.id);
  }

  /** Mã người → khoá; dòng thiếu mã dùng lại khoá của dòng CÙNG TÊN + CÙNG NƠI đã có mã. */
  const codeByNamePlace = new Map<string, string>();
  for (const r of rows) if (r.code) codeByNamePlace.set(`${nameKey(r.name)}|${nameKey(r.place)}`, r.code);

  // Mã file HC đã lưu làm MSNV cũ ở lần nhập / đối chiếu trước (người đã đổi sang mã
  // Workday hoặc sang "Chưa cập nhật") ⇒ dùng đúng người đó, không tạo người mới.
  const aliasKey = new Map(
    (await prisma.uniformEmployeeAlias.findMany({ select: { aliasCode: true, employeeKey: true } })).map((a) => [a.aliasCode.toUpperCase(), a.employeeKey]),
  );
  // Lần nhập trước: note yêu cầu ghi "… · <sheet> · dòng 12, 15"; mỗi dòng cấp phát
  // giữ tên người ⇒ (sheet, số dòng, tên) → khoá người đã dùng. Dòng Excel đã nhập thì
  // về ĐÚNG người cũ — kể cả người đã đổi sang mã Workday / "Chưa cập nhật" / đổi đơn vị
  // sau đối chiếu, nên chạy lại không đẻ người trùng.
  const previous = new Map<string, string>();
  for (const req of await prisma.uniformRequest.findMany({
    where: ownWhere,
    select: { note: true, lines: { select: { employeeName: true, employeeKey: true } } },
  })) {
    const m = /· (.+?) · dòng ([\d, ]+)$/.exec(req.note ?? "");
    if (!m) continue;
    const keyByName = new Map(req.lines.map((l) => [nameKey(l.employeeName), l.employeeKey]));
    for (const rowNo of m[2].split(",").map((x) => x.trim())) {
      for (const [n, k] of keyByName) previous.set(`${m[1]}|${rowNo}|${n}`, k);
    }
  }
  // Tên của người đích — mã cũ CTD có thể trùng mã cũ UNC ("6053"): khớp mã mà khác tên ⇒ không nhận.
  const keyName = new Map<string, string>();
  for (const e of await prisma.assetEmployee.findMany({ select: { id: true, name: true } })) keyName.set(`PA:${e.id}`, nameKey(e.name));
  for (const e of external) keyName.set(`MB:${e.id}`, nameKey(e.fullName));
  const sameName = (key: string, r: LegacyRow) => !keyName.has(key) || keyName.get(key) === nameKey(r.name);

  // Nhân viên Workday (đồng bộ db:sync-workday-employees): ghép họ tên + ngày vào làm. Workday đặt
  // lại "ngày vào làm" khi chuyển HĐ / chuyển công ty (1.015 người CTD lệch ngày gốc) ⇒ so thêm
  // ngày vào làm GỐC, ngày thâm niên, ngày hết thử việc từ file db:fetch-workday-workers nếu có.
  const wdFile = argVal("--workday") ?? join(tmpdir(), "workday-workers.json");
  const wdDates = new Map<string, number[]>();
  if (existsSync(wdFile)) {
    for (const w of JSON.parse(readFileSync(wdFile, "utf8")) as Array<Record<string, string | null>>) {
      const ds = [w.hireDate, w.originalHireDate, w.continuousServiceDate, w.probationEnd]
        .filter((x): x is string => !!x).map((x) => Date.parse(`${x.slice(0, 10)}T00:00:00Z`));
      wdDates.set(String(w.id), ds);
    }
  }
  const wdByName = new Map<string, { id: string; dates: number[]; hire: number | null; bu: string | null }[]>();
  for (const e of await prisma.assetEmployee.findMany({
    where: { id: { not: { startsWith: NO_CODE_PREFIX } }, code: { startsWith: "EE" } },
    select: { id: true, name: true, dateEmployment: true, officialDate: true, businessUnit: true },
  })) {
    const k = nameKey(e.name);
    const dates = [e.dateEmployment?.getTime(), e.officialDate?.getTime(), ...(wdDates.get(e.id) ?? [])].filter((x): x is number => !!x);
    wdByName.set(k, [...(wdByName.get(k) ?? []), { id: e.id, dates, hire: e.dateEmployment?.getTime() ?? null, bu: e.businessUnit }]);
  }
  // Ngày vào làm SỚM NHẤT của người (cùng tên + nơi làm) — dòng chính thức CTD ghi "ngày chuyển HĐ".
  const earliestHire = new Map<string, number>();
  for (const r of rows) {
    const k = `${nameKey(r.name)}|${nameKey(r.place)}`;
    if (r.hireDate && (!earliestHire.has(k) || r.hireDate.getTime() < earliestHire.get(k)!)) earliestHire.set(k, r.hireDate.getTime());
  }
  const DAY = 86_400_000;
  const workdayMatch = (r: LegacyRow): string | null => {
    const list = (wdByName.get(nameKey(r.name)) ?? []).filter((w) => !w.bu || w.bu === company);
    if (list.length === 0) return null;
    const dates = [earliestHire.get(`${nameKey(r.name)}|${nameKey(r.place)}`), r.hireDate?.getTime()].filter((x): x is number => !!x);
    const near = list.filter((w) => dates.some((d) => w.dates.some((x) => Math.abs(x - d) <= 7 * DAY)));
    if (near.length === 1) return near[0].id;
    // Trùng tên DUY NHẤT trong công ty, một trong các ngày Workday lệch ≤ 1 năm.
    if (near.length === 0 && list.length === 1 && dates.some((d) => list[0].dates.some((x) => Math.abs(x - d) <= 365 * DAY))) return list[0].id;
    return null;
  };

  // Id người TẠM: UNC giữ id = mã cũ như trước; công ty khác thêm tiền tố ("CTD-008141") để mã
  // cũ CTD không bao giờ trùng id người UNC. Mã giữ chỗ CCN-… giữ nguyên.
  const stubId = (code: string) => (company === "UNC" || code.startsWith(NO_CODE_PREFIX) ? code : `${company}-${code}`);

  const resolved = new Map<LegacyRow, Resolved>();
  const unresolved: { row: LegacyRow; reason: string }[] = [];
  const toCreateMb = new Map<string, LegacyRow>();
  const toStub = new Map<string, LegacyRow>();
  for (const r of rows) {
    const known = r.code ?? codeByNamePlace.get(`${nameKey(r.name)}|${nameKey(r.place)}`) ?? null;
    const prev = previous.get(`${r.sheet}|${r.rowNo}|${nameKey(r.name)}`);
    if (prev) { resolved.set(r, { employeeKey: prev, method: "PREVIOUS", code: known }); continue; }
    const viaAlias = known ? aliasKey.get(known) : undefined;
    if (viaAlias && sameName(viaAlias, r)) { resolved.set(r, { employeeKey: viaAlias, method: "ALIAS", code: known }); continue; }
    const byName = paByNamePlace.get(`${nameKey(r.name)}|${headerKey(r.place)}`) ?? [];
    if (!known && !r.isMatBao && byName.length === 1) { resolved.set(r, { employeeKey: `PA:${byName[0]}`, method: "NAME", code: null }); continue; }
    if (!r.isMatBao) {
      const wd = workdayMatch(r);
      if (wd) { resolved.set(r, { employeeKey: `PA:${wd}`, method: "WORKDAY", code: known }); continue; }
    }
    // Thiếu mã ⇒ vẫn nhập, giữ chỗ bằng mã CCN-… ("Chưa cập nhật").
    const code = known ?? placeholderCode(r);
    if (!known) {
      if (r.isMatBao) {
        const id = extByCode.get(code);
        if (id) resolved.set(r, { employeeKey: `MB:${id}`, method: "NO_CODE", code });
        else { toCreateMb.set(code, toCreateMb.get(code) ?? r); resolved.set(r, { employeeKey: `MB:?${code}`, method: "NO_CODE", code }); }
      } else {
        if (!paByCode.has(code)) toStub.set(code, toStub.get(code) ?? r);
        resolved.set(r, { employeeKey: `PA:${stubId(code)}`, method: "NO_CODE", code });
      }
      continue;
    }
    if (r.isMatBao) {
      const id = extByCode.get(code);
      if (id) resolved.set(r, { employeeKey: `MB:${id}`, method: "MB_EXISTING", code });
      else { toCreateMb.set(code, toCreateMb.get(code) ?? r); resolved.set(r, { employeeKey: `MB:?${code}`, method: "MB_CREATE", code }); }
      continue;
    }
    const byCode = paByCode.get(code);
    if (byCode && sameName(`PA:${byCode}`, r)) { resolved.set(r, { employeeKey: `PA:${byCode}`, method: "CODE", code }); continue; }
    const existingStub = paByCode.get(stubId(code).toUpperCase());
    if (existingStub && existingStub !== byCode) { resolved.set(r, { employeeKey: `PA:${existingStub}`, method: "STUB", code }); continue; }
    if (stubMissing) { toStub.set(code, toStub.get(code) ?? r); resolved.set(r, { employeeKey: `PA:${stubId(code)}`, method: "STUB", code }); continue; }
    unresolved.push({ row: r, reason: `Mã ${code} không có trong danh sách nhân viên (asset_employees)` });
  }

  // Hồ sơ tạm ĐÃ GỘP vào Workday (cặp Thy duyệt ở uniform-ccn-pairs.ts, hoặc mã file HC đã làm MSNV cũ của
  // người Workday) ⇒ dòng nào còn trỏ hồ sơ tạm — kể cả dòng khớp "lần nhập trước" — về người Workday,
  // nhập lại file không đẻ lại hồ sơ tạm (Thy 31/10/2026: CCN-BFA918C9 bị tạo lại khi nhập file thay bản cũ).
  const mergedStub = new Map(CCN_PAIRS.map(([stub, wd]) => [stub.toUpperCase(), `PA:${wd}`]));
  for (const [r, v] of resolved) {
    if (!v.employeeKey.startsWith("PA:") || v.employeeKey.startsWith("PA:EE")) continue;
    // Cặp đã duyệt ⇒ tin luôn (tên hay gõ sai dấu). Mã file HC có thể trùng CTD/UNC ⇒ phải cùng tên,
    // so BỎ DẤU vì người đã gộp thường là tên gõ sai dấu ("Đõ Minh Tân" / "Đỗ Minh Tân").
    const byStub = mergedStub.get(v.employeeKey.slice(3).toUpperCase());
    const byCode = v.code ? aliasKey.get(v.code.toUpperCase()) : undefined;
    const looseSame = (key: string) => !keyName.has(key) || headerKey(keyName.get(key)) === headerKey(r.name);
    const merged = byStub ?? (byCode && looseSame(byCode) ? byCode : undefined);
    if (merged?.startsWith("PA:EE")) resolved.set(r, { ...v, employeeKey: merged, method: "ALIAS" });
  }
  const stubKeys = new Set([...resolved.values()].map((v) => v.employeeKey));
  for (const code of [...toStub.keys()]) if (!stubKeys.has(`PA:${stubId(code)}`)) toStub.delete(code);

  // ── Đối chiếu "Cấp trước đó" / "TOTAL CẤP" theo từng người ─────────────────
  const warnings: string[] = [...skipped];
  const byPerson = new Map<string, LegacyRow[]>();
  for (const r of rows) {
    const k = resolved.get(r)?.employeeKey ?? `?${nameKey(r.name)}`;
    byPerson.set(k, [...(byPerson.get(k) ?? []), r]);
  }
  const shirtsOf = (r: LegacyRow) => r.issued.filter((i) => i.size !== null || i.item.startsWith("THUN") || i.item === "SOMI_NAM").reduce((s, i) => s + i.qty, 0);
  for (const list of byPerson.values()) {
    list.sort((a, b) => a.issuedAt.getTime() - b.issuedAt.getTime());
    let running = 0;
    for (const r of list) {
      if (r.prior > running) {
        warnings.push(`${r.sheet}!${r.rowNo} ${r.name}: "Cấp trước đó" = ${r.prior} nhưng file chỉ có ${running} áo trước dòng này — phần chênh không nhập`);
      } else if (r.prior < running) {
        warnings.push(`${r.sheet}!${r.rowNo} ${r.name}: "Cấp trước đó" = ${r.prior} nhưng các dòng trước đã cấp ${running} áo — có thể HC ghi một đợt hai lần, kiểm tra lại`);
      }
      running += shirtsOf(r);
    }
  }
  const estimated = rows.filter((r) => r.issuedAtEstimated).length;

  // ── Gom thành yêu cầu: cùng thư ký + cùng phiếu OM (hoặc cùng ngày) + cùng tình trạng giao ──
  const importable = rows.filter((r) => resolved.has(r));
  // Một người = MỘT ngày vào làm (sớm nhất trong các dòng của họ) ⇒ mọi đợt onboard chung
  // một năm tài chính, kể cả khi HC ghi ngày vào làm lệch nhau giữa dòng thử việc / chính thức.
  const personHire = new Map<string, Date>();
  for (const r of importable) {
    const k = resolved.get(r)!.employeeKey;
    if (r.hireDate && (!personHire.has(k) || r.hireDate < personHire.get(k)!)) personHire.set(k, r.hireDate);
  }
  const fyOf = (r: LegacyRow) => onboardingFiscalYear(r, personHire.get(resolved.get(r)!.employeeKey));
  const groups = new Map<string, LegacyRow[]>();
  for (const r of importable) {
    const day = r.issuedAt.toISOString().slice(0, 10);
    const k = [r.sheet, r.secretary.toLowerCase(), r.om ?? `day:${day}${r.issuedAtEstimated ? "~" : ""}`, r.inTransit ? "T" : "D", fyOf(r)].join("|");
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }

  // ── Báo cáo ───────────────────────────────────────────────────────────────
  const reportPath = join(tmpdir(), `uniform-legacy-${basename(file).replace(/\.xlsx$/i, "").replace(/[^\w-]+/g, "_")}.csv`);
  const csv = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  writeFileSync(
    reportPath,
    "﻿" +
      [
        ["Sheet", "Dòng", "Đơn vị", "MSNV (file)", "Họ và tên", "Nơi làm", "Thư ký", "Vấn đề"].map(csv).join(","),
        ...unresolved.map((u) => [u.row.sheet, u.row.rowNo, u.row.unit, u.row.rawCode, u.row.name, u.row.place, u.row.secretary, u.reason].map(csv).join(",")),
        ...warnings.map((w) => ["", "", "", "", "", "", "", w].map(csv).join(",")),
      ].join("\r\n"),
    "utf8",
  );

  const count = (m: Resolved["method"]) => [...resolved.values()].filter((v) => v.method === m).length;
  const fyCount = new Map<number, number>();
  for (const r of importable) fyCount.set(fyOf(r), (fyCount.get(fyOf(r)) ?? 0) + 1);
  console.log(`
  Đợt cấp đọc được     : ${rows.length}  (${new Set(rows.map((r) => r.code ?? r.name)).size} người)
  Người của lần nhập trước: ${count("PREVIOUS")}
  Ghép theo mã cũ đã lưu : ${count("ALIAS")}
  Ghép theo mã (PA)    : ${count("CODE")}
  Ghép tên + nơi (PA)  : ${count("NAME")}
  Ghép Workday tên+ngày: ${count("WORKDAY")}
  Mắt Bão đã có        : ${count("MB_EXISTING")}
  Mắt Bão tạo mới      : ${count("MB_CREATE")} dòng / ${toCreateMb.size} người
  Người tạm (mã cũ)    : ${count("STUB")} dòng${stubMissing ? "" : "  (bật --stub-missing để tạo trên localhost)"}
  Chưa cập nhật mã     : ${count("NO_CODE")} dòng / ${new Set([...resolved.values()].filter((v) => v.method === "NO_CODE").map((v) => v.code)).size} người — nhập với mã "Chưa cập nhật"
  Người tạm tạo mới    : ${toStub.size} người
  KHÔNG ghép được      : ${unresolved.length} dòng  ⇒ chờ HC xác nhận
  Ngày cấp ước tính    : ${estimated} dòng (file ghi "Chưa cập nhật" — lấy ngày vào làm / +2 tháng, không sớm hơn 01/07/2025)
  Cảnh báo đối chiếu   : ${warnings.length}
  Theo năm tài chính   : ${[...fyCount].sort().map(([fy, n]) => `FY${fy}: ${n}`).join(" · ")}
  Sẽ tạo               : ${groups.size} yêu cầu
  Báo cáo chi tiết     : ${reportPath}`);

  // File HC KHÁC đã nhập (ngoài file này và các file --replaces) — là bản cũ của file này thì sẽ cộng trùng.
  const others = await prisma.uniformRequest.groupBy({
    by: ["note"],
    where: { source: "LEGACY_IMPORT", NOT: ownTags.map((t) => ({ note: { startsWith: t } })) },
    _count: { _all: true },
  });
  const otherFiles = new Map<string, number>();
  for (const o of others) {
    const name = (o.note ?? "").startsWith(`${MARK} `) ? o.note!.slice(MARK.length + 1).split(" · ")[0] : null;
    if (name) otherFiles.set(name, (otherFiles.get(name) ?? 0) + o._count._all);
  }
  if (otherFiles.size) {
    console.log(`\n  ⚠ Đã có dữ liệu nhập từ file khác — nếu là BẢN CŨ của file này, thêm --replaces "<tên file>" kẻo cộng trùng:`);
    for (const [name, n] of otherFiles) console.log(`      ${name}: ${n} yêu cầu`);
  }
  if (replaced.length) console.log(`\n  Thay cho: ${replaced.join(" · ")}`);

  if (!apply) {
    console.log("\n  (Chạy thử — chưa ghi gì. Thêm --apply để nhập.)");
    return;
  }

  // ── Ghi DB ────────────────────────────────────────────────────────────────
  // CHỈ yêu cầu nhập từ CÙNG file — file HC khác (UNC / CTD) giữ nguyên.
  const olds = await prisma.uniformRequest.findMany({ where: ownWhere, select: { id: true } });
  await prisma.uniformRequest.deleteMany({ where: { id: { in: olds.map((o) => o.id) } } });
  if (olds.length) console.log(`  ✓ xoá ${olds.length} yêu cầu của lần nhập trước`);

  const mbIds = new Map<string, string>();
  for (const [code, r] of toCreateMb) {
    const e = await prisma.uniformExternalEmployee.upsert({
      where: { code },
      update: {},
      create: { code, fullName: r.name, gender: r.gender, khoi: "MAT_BAO", orgName: r.place || null, hireDate: r.hireDate, createdById: actor, note: MARK },
    });
    mbIds.set(code, e.id);
  }
  for (const [code, r] of toStub) {
    const officialRow = rows.find((x) => x.code === code && x.group === "CHINH_THUC");
    // UNC giữ id cũ (LEGACY-ORG-<nơi>); công ty khác thêm tiền tố để không chung đơn vị với UNC.
    const orgId = `LEGACY-ORG-${company === "UNC" ? "" : `${company.toLowerCase()}-`}${headerKey(r.place) || "unknown"}`;
    await prisma.assetOrg.upsert({
      where: { id: orgId },
      update: {},
      create: { id: orgId, name: r.place || "(chưa rõ)", businessUnit: company, dept: r.khoi === "VP" },
    });
    const isPlaceholder = code.startsWith(NO_CODE_PREFIX);
    await prisma.assetEmployee.upsert({
      where: { id: stubId(code) },
      update: {},
      create: {
        id: stubId(code), code: isPlaceholder ? null : code, name: r.name, manualOverride: isPlaceholder, department: r.place || null, orgStructureId: orgId, businessUnit: company,
        gender: r.gender === "NU" ? "nu" : r.gender === "NAM" ? "nam" : null,
        dateEmployment: r.hireDate, officialDate: officialRow ? officialRow.issuedAt : null,
      },
    });
  }
  const keyOf = (r: LegacyRow) => {
    const v = resolved.get(r)!;
    return v.employeeKey.startsWith("MB:?") ? `MB:${mbIds.get(v.code!)}` : v.employeeKey;
  };

  // MSNV trên dòng cấp phát = mã HIỆN TẠI của người đó (mã Workday), không phải mã
  // trong file HC — mã file HC là MSNV cũ. Mã giữ chỗ CCN-… ⇒ null ("Chưa cập nhật").
  const allKeys = [...new Set(importable.map(keyOf))];
  const currentCode = new Map<string, string | null>();
  for (const e of await prisma.assetEmployee.findMany({ where: { id: { in: allKeys.filter((k) => k.startsWith("PA:")).map((k) => k.slice(3)) } }, select: { id: true, code: true } })) {
    currentCode.set(`PA:${e.id}`, e.id.startsWith(NO_CODE_PREFIX) ? null : e.code ?? e.id);
  }
  for (const e of await prisma.uniformExternalEmployee.findMany({ where: { id: { in: allKeys.filter((k) => k.startsWith("MB:")).map((k) => k.slice(3)) } }, select: { id: true, code: true } })) {
    currentCode.set(`MB:${e.id}`, e.code.startsWith(NO_CODE_PREFIX) ? null : e.code);
  }
  // File CTD ghi thư ký bằng TÊN ("Bùi Thị Thanh Hải") ⇒ tra email trên Workday khi trùng đúng
  // một người đang làm — để khung "Đề xuất thư ký" (trang Phân quyền) dùng được.
  const secretaryNames = [...new Set(importable.map((r) => r.secretary).filter((x) => x && !x.includes("@")))];
  const secretaryEmailByName = new Map<string, string>();
  for (const n of secretaryNames) {
    const hits = await prisma.assetEmployee.findMany({
      where: { name: { equals: n, mode: "insensitive" }, businessEmail: { not: null }, OR: [{ dateQuit: null }, { dateQuit: { gt: new Date() } }] },
      select: { businessEmail: true },
      take: 2,
    });
    if (hits.length === 1) secretaryEmailByName.set(nameKey(n), hits[0].businessEmail!.toLowerCase());
  }
  const sizeMemory = new Map<string, { itemId: string; sizeId: string }>();
  let made = 0;
  for (const list of groups.values()) {
    const first = list[0];
    const issuedAt = new Date(Math.max(...list.map((r) => r.issuedAt.getTime())));
    const secretaryEmail = first.secretary.includes("@") ? first.secretary.toLowerCase() : secretaryEmailByName.get(nameKey(first.secretary)) ?? null;
    const secretaryUser = secretaryEmail ? await prisma.user.findUnique({ where: { email: secretaryEmail }, select: { id: true, name: true } }) : null;
    const status = list.some((r) => r.inTransit) ? "COMPLETED" : "CLOSED";
    let id = "";
    let code = "";
    do {
      id = `leg${randomBytes(10).toString("hex")}`;
      code = formatUniformCode(issuedAt, id);
    } while (await prisma.uniformRequest.findUnique({ where: { code }, select: { id: true } }));

    await prisma.$transaction(async (tx) => {
      await tx.uniformRequest.create({
        data: {
          id, code, fiscalYear: fyOf(first), source: "LEGACY_IMPORT", createdById: secretaryUser?.id ?? actor,
          status, submittedAt: issuedAt, closedAt: status === "CLOSED" ? issuedAt : null,
          note: `${MARK} ${basename(file)} · ${first.sheet} · dòng ${list.map((r) => r.rowNo).join(", ")}`,
          secretaryUserId: secretaryUser?.id ?? null, secretaryName: secretaryUser?.name ?? (secretaryEmail ? null : first.secretary || null),
          secretaryEmail, deliveryDate: issuedAt, omCode: first.om, createdAt: issuedAt,
        },
      });
      for (const r of list) {
        const employeeKey = keyOf(r);
        for (const it of r.issued) {
          const item = itemByCode.get(it.item)!;
          const size = it.size ? item.sizes.find((s) => s.code.toUpperCase() === it.size) ?? null : null;
          if (it.size && !size) warnings.push(`${r.sheet}!${r.rowNo} ${r.name}: size "${it.size}" không có trong danh mục ${item.code}`);
          const line = await tx.uniformRequestLine.create({
            data: {
              uniformRequestId: id, employeeKey, employeeName: r.name, employeeCode: currentCode.get(employeeKey) ?? null, khoi: r.khoi, gender: r.gender,
              employmentGroup: r.group, itemId: item.id, sizeId: size?.id ?? null,
              qtyRequested: it.qty, qtyApproved: it.qty, qtyIssued: it.qty,
              status: status === "CLOSED" ? "RECEIVED" : "FULLY_ISSUED", createdAt: r.issuedAt,
            },
          });
          await tx.uniformIssue.create({
            data: {
              requestLineId: line.id, batchNo: 1, quantity: it.qty, issuedById: actor, issuedAt: r.issuedAt,
              omCode: r.om, deliveryDate: r.issuedAtEstimated ? null : r.issuedAt,
              note: [r.group === "THU_VIEC" ? "Đợt thử việc" : "Đợt chính thức", r.issuedAtEstimated ? "ngày cấp ước tính" : null, r.needsMore ? "HC ghi CẦN BỔ SUNG" : null]
                .filter(Boolean).join(" · "),
            },
          });
          if (size) sizeMemory.set(`${employeeKey}|${item.id}`, { itemId: item.id, sizeId: size.id });
        }
      }
      if (status === "CLOSED") {
        await tx.uniformReceipt.create({ data: { uniformRequestId: id, confirmedById: secretaryUser?.id ?? actor, confirmedAt: issuedAt, note: MARK } });
      }
      await tx.uniformStatusHistory.create({
        data: { uniformRequestId: id, fromStatus: null, toStatus: status, actorId: actor, reason: `${MARK} nhập lịch sử cấp phát`, createdAt: issuedAt },
      });
    });
    made++;
  }
  // Mã trong file HC = mã nhân viên CŨ (BR-83). Mã đã gắn người khác ⇒ báo, không ghi đè.
  const aliasWant = new Map<string, { employeeKey: string; method: string }>();
  for (const r of importable) {
    const v = resolved.get(r)!;
    if (r.code) aliasWant.set(r.code, { employeeKey: keyOf(r), method: v.method === "NAME" ? "NAME" : "CODE" });
  }
  const aliasHave = new Map(
    (await prisma.uniformEmployeeAlias.findMany({ where: { aliasCode: { in: [...aliasWant.keys()] } } })).map((a) => [a.aliasCode, a]),
  );
  let aliasNew = 0;
  for (const [aliasCode, want] of aliasWant) {
    const have = aliasHave.get(aliasCode);
    if (have && have.employeeKey !== want.employeeKey) {
      console.log(`  ⚠️ mã cũ ${aliasCode} đã gắn ${have.employeeKey}, file lại là ${want.employeeKey} — giữ nguyên`);
      continue;
    }
    if (have) continue;
    await prisma.uniformEmployeeAlias.create({
      data: { aliasCode, employeeKey: want.employeeKey, source: "HC_EXCEL", matchMethod: want.method, note: `${MARK} ${basename(file)}` },
    });
    aliasNew++;
  }
  console.log(`  ✓ mã NV cũ: ${aliasNew} mới · ${aliasWant.size - aliasNew} đã có`);
  // Hồ sơ tạo ở lần nhập trước mà thiếu ngày vào làm (vd ngày gõ dạng chữ chưa đọc được)
  // ⇒ điền ngày vào làm sớm nhất của người đó trong file. Không ghi đè ngày đã có.
  for (const [key, hire] of personHire) {
    if (key.startsWith("PA:")) await prisma.assetEmployee.updateMany({ where: { id: key.slice(3), dateEmployment: null }, data: { dateEmployment: hire } });
    else if (key.startsWith("MB:") && !key.startsWith("MB:?")) await prisma.uniformExternalEmployee.updateMany({ where: { id: key.slice(3), hireDate: null }, data: { hireDate: hire } });
  }

  // Size đã nhận làm size mặc định cho lần đăng ký sau (BR-40) — không ghi đè size đã có.
  for (const [k, v] of sizeMemory) {
    const employeeKey = k.split("|")[0];
    await prisma.employeeUniformSize.upsert({
      where: { employeeKey_itemId: { employeeKey, itemId: v.itemId } },
      update: {},
      create: { employeeKey, itemId: v.itemId, sizeId: v.sizeId, updatedById: actor },
    });
  }
  console.log(`\n  ✓ đã nhập ${made} yêu cầu · ${toCreateMb.size} nhân viên Mắt Bão mới · ${toStub.size} người tạm (mã cũ, chưa có trên Workday)`);
  if (unresolved.length) console.log(`  ⚠️ ${unresolved.length} dòng chưa nhập — xem ${reportPath}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
