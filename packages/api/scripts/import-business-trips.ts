/**
 * SCRIPT IMPORT DỮ LIỆU LỊCH SỬ CHUYẾN CÔNG TÁC (PHASE 5 - DATA MIGRATION)
 *
 * Đọc dữ liệu lịch sử từ các file CSV của SharePoint/PowerApps trong Docs_BusinessTrip/DBDocs/
 * và nạp vào PostgreSQL theo Schema Prisma của module Business Trip.
 *
 * Tính năng chính:
 * 1. Làm sạch ngày tháng (hỗ trợ cả chuẩn US, VN, SA/CH), số tiền (format có dấu phẩy/chấm), Enum Prisma.
 * 2. Ánh xạ email người tạo/người duyệt với bảng `User`. Nếu không có thì fallback về user mặc định an toàn.
 * 3. Idempotent: Sử dụng `requestKey` (GUID) làm khóa nhận diện duy nhất, chạy nhiều lần không nhân bản dữ liệu.
 * 4. Hỗ trợ cờ `--dry-run` để chạy thử kiểm tra tính hợp lệ mà không ghi vào database.
 * 5. Hỗ trợ cờ `--limit <number>` để test nhanh số lượng bản ghi nhỏ.
 * 6. Hỗ trợ cờ `--create-missing-users` nếu muốn tự động tạo stub user cho nhân sự chưa có tài khoản trong portal.
 *
 * Cách chạy:
 *   ts-node --transpile-only --project tsconfig.seed.json scripts/import-business-trips.ts --dry-run
 *   ts-node --transpile-only --project tsconfig.seed.json scripts/import-business-trips.ts --limit 50
 *   ts-node --transpile-only --project tsconfig.seed.json scripts/import-business-trips.ts
 */

import * as fs from "fs";
import * as path from "path";
import { PrismaClient, Prisma, BtStatus, BtRegion, BtTransport, BtTicketClass, BtStayType, BtChangeType } from "@prisma/client";

const prisma = new PrismaClient();

// ─── Đọc tham số dòng lệnh ──────────────────────────────────────────────────
const args = process.argv.slice(2);
const IS_DRY_RUN = args.includes("--dry-run");
const CREATE_MISSING_USERS = args.includes("--create-missing-users");
const IS_VERBOSE = args.includes("--verbose");

let limitCount = Infinity;
const limitIdx = args.indexOf("--limit");
if (limitIdx !== -1 && args[limitIdx + 1]) {
  limitCount = parseInt(args[limitIdx + 1], 10) || Infinity;
}

let customCsvDir = "";
const dirIdx = args.indexOf("--csv-dir");
if (dirIdx !== -1 && args[dirIdx + 1]) {
  customCsvDir = args[dirIdx + 1];
}

// Tìm đường dẫn thư mục DBDocs
function resolveCsvDir(): string {
  if (customCsvDir && fs.existsSync(customCsvDir)) return customCsvDir;
  const candidates = [
    path.resolve(process.cwd(), "Docs_BusinessTrip/DBDocs"),
    path.resolve(process.cwd(), "../../Docs_BusinessTrip/DBDocs"),
    path.resolve(__dirname, "../../../Docs_BusinessTrip/DBDocs"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error("Không tìm thấy thư mục Docs_BusinessTrip/DBDocs. Vui lòng truyền --csv-dir <đường_dẫn>");
}

const CSV_DIR = resolveCsvDir();

// ─── CSV Parser RFC-4180 chuẩn xác (xử lý BOM & xuống dòng trong ngoặc kép) ──
function parseCsv(text: string): string[][] {
  // 1. Xử lý triệt để UTF-8 BOM (\uFEFF) do Excel/SharePoint xuất ra
  const clean = text.replace(/^\uFEFF/, "").replace(/\uFEFF/g, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (inQuotes) {
      if (c === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }
  if (field || row.length) {
    row.push(field.replace(/\r$/, ""));
    rows.push(row);
  }
  return rows;
}

function loadCsvAsObjects(filename: string): Record<string, string>[] {
  const fullPath = path.join(CSV_DIR, filename);
  if (!fs.existsSync(fullPath)) {
    console.warn(`[WARN] Không tìm thấy file ${filename} tại ${fullPath}, bỏ qua.`);
    return [];
  }
  const content = fs.readFileSync(fullPath, "utf8");
  const table = parseCsv(content);
  if (table.length < 2) return [];

  // Strip BOM và dấu nháy kép thừa ở tất cả các tên cột
  const headers = table[0].map((h) => h.replace(/^\uFEFF/, "").trim().replace(/^"+|"+$/g, ""));
  const result: Record<string, string>[] = [];

  for (let r = 1; r < table.length; r++) {
    const row = table[r];
    if (row.length === 1 && !row[0].trim()) continue; // Dòng trống
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = (row[c] ?? "").trim();
    }
    result.push(obj);
  }
  return result;
}

// ─── Bộ làm sạch dữ liệu (Date, Decimal, Enum) ──────────────────────────────
export function parseDate(val: unknown): Date | null {
  if (!val || typeof val !== "string") return null;
  let str = val.trim();
  if (!str) return null;

  let isPM = false;
  let isAM = false;
  if (/CH/i.test(str)) {
    isPM = true;
    str = str.replace(/CH/gi, "").trim();
  } else if (/SA/i.test(str)) {
    isAM = true;
    str = str.replace(/SA/gi, "").trim();
  } else if (/PM/i.test(str)) {
    isPM = true;
    str = str.replace(/PM/gi, "").trim();
  } else if (/AM/i.test(str)) {
    isAM = true;
    str = str.replace(/AM/gi, "").trim();
  }

  const parts = str.split(/[ \t]+/);
  const datePart = parts[0];
  const timePart = parts[1] || "00:00:00";

  let year = 1970;
  let month = 1;
  let day = 1;

  if (datePart.includes("-")) {
    const d = datePart.split("-");
    year = parseInt(d[0], 10);
    month = parseInt(d[1], 10);
    day = parseInt(d[2], 10);
  } else if (datePart.includes("/")) {
    const d = datePart.split("/");
    const p1 = parseInt(d[0], 10);
    const p2 = parseInt(d[1], 10);
    const p3 = parseInt(d[2], 10);

    if (p1 > 12) {
      day = p1;
      month = p2;
      year = p3;
    } else if (p2 > 12) {
      month = p1;
      day = p2;
      year = p3;
    } else {
      // Mặc định MM/DD/YYYY cho kiểu dữ liệu SharePoint US
      day = p2;
      month = p1;
      year = p3;
    }
  } else {
    return null;
  }

  let [h = 0, m = 0, s = 0] = timePart.split(":").map((n) => parseInt(n, 10) || 0);
  if (isPM && h < 12) h += 12;
  if (isAM && h === 12) h = 0;

  const dt = new Date(Date.UTC(year, month - 1, day, h, m, s));
  return isNaN(dt.getTime()) ? null : dt;
}

export function parseDecimal(val: unknown): Prisma.Decimal {
  if (!val || typeof val !== "string") return new Prisma.Decimal(0);
  let clean = val.replace(/\s+/g, "").trim();
  if (!clean) return new Prisma.Decimal(0);

  // Xóa ký tự tiền tệ
  clean = clean.replace(/[₫$VNDvnđ]/gi, "");

  // Nếu chứa dấu phẩy phân cách hàng nghìn (ví dụ "1,000,000")
  if (clean.includes(",") && !clean.includes(".")) {
    clean = clean.replace(/,/g, "");
  } else if (clean.includes(".") && clean.includes(",")) {
    // 1.000.000,00 -> 1000000.00
    if (clean.indexOf(".") < clean.indexOf(",")) {
      clean = clean.replace(/\./g, "").replace(",", ".");
    } else {
      // 1,000,000.00 -> 1000000.00
      clean = clean.replace(/,/g, "");
    }
  }

  const num = parseFloat(clean);
  if (isNaN(num)) return new Prisma.Decimal(0);
  return new Prisma.Decimal(num);
}

export function cleanStatus(raw?: string): BtStatus {
  if (!raw) return BtStatus.DRAFT;
  const s = raw.toLowerCase().trim();
  if (s.includes("confirm")) return BtStatus.CONFIRMED;
  if (s.includes("waiting for admin")) return BtStatus.WAITING_FOR_ADMINISTRATIVE;
  if (s.includes("waiting for approval") || s.includes("approval and booking")) return BtStatus.WAITING_FOR_APPROVAL;
  if (s.includes("approved")) return BtStatus.WAITING_FOR_ADMINISTRATIVE;
  if (s.includes("reject")) return BtStatus.REJECTED;
  if (s.includes("cancel")) return BtStatus.CANCELLED;
  if (s.includes("update")) return BtStatus.REQUEST_UPDATE;
  if (s.includes("draft")) return BtStatus.DRAFT;
  return BtStatus.DRAFT;
}

export function cleanRegion(raw?: string): BtRegion {
  if (!raw) return BtRegion.SOUTHERN;
  const s = raw.toLowerCase().trim();
  if (s.includes("north") || s.includes("bắc") || s.includes("hà nội")) return BtRegion.NORTH;
  if (s.includes("central") || s.includes("trung") || s.includes("đà nẵng")) return BtRegion.CENTRAL;
  if (s.includes("abroad") || s.includes("quốc tế") || s.includes("international")) return BtRegion.ABROAD;
  return BtRegion.SOUTHERN;
}

export function cleanTransport(raw?: string): BtTransport {
  // Enum BtTransport hiện tại chỉ hỗ trợ FLIGHTS theo quy chuẩn mới
  return BtTransport.FLIGHTS;
}

export function cleanTicketClass(raw?: string): BtTicketClass {
  if (!raw) return BtTicketClass.ECONOMY;
  const s = raw.toLowerCase().trim();
  if (s.includes("business") || s.includes("thương gia") || s.includes("first")) return BtTicketClass.BUSINESS;
  return BtTicketClass.ECONOMY;
}

export function cleanStayType(raw?: string): BtStayType {
  if (!raw) return BtStayType.PUBLIC_HOUSE;
  const s = raw.toLowerCase().trim();
  if (s.includes("hotel") || s.includes("khách sạn")) return BtStayType.HOTEL;
  return BtStayType.PUBLIC_HOUSE;
}

// ─── Main Migration Logic ───────────────────────────────────────────────────
async function main() {
  console.log("════════════════════════════════════════════════════════════════════");
  console.log("🚀 BẮT ĐẦU SCRIPT IMPORT DỮ LIỆU LỊCH SỬ BUSINESS TRIP (PHASE 5)");
  console.log(`📁 Thư mục nguồn CSV: ${CSV_DIR}`);
  console.log(`⚙️  Chế độ Dry-Run: ${IS_DRY_RUN ? "BẬT (Không ghi database)" : "TẮT (Ghi dữ liệu thật)"}`);
  console.log(`⚙️  Giới hạn bản ghi: ${limitCount === Infinity ? "Không giới hạn" : limitCount}`);
  console.log(`⚙️  Tự tạo User thiếu: ${CREATE_MISSING_USERS ? "CÓ" : "KHÔNG (Gán về Fallback User)"}`);
  console.log("════════════════════════════════════════════════════════════════════\n");

  // 1. Tải và thiết lập bộ nhớ đệm Users & Departments từ PostgreSQL
  const dbUsers = await prisma.user.findMany({
    select: { id: true, email: true, name: true, role: true },
  });
  const userByEmail = new Map<string, { id: string; email: string; name: string }>();
  for (const u of dbUsers) {
    if (u.email) userByEmail.set(u.email.toLowerCase().trim(), u);
  }

  // Tìm fallback user an toàn
  let fallbackUser =
    userByEmail.get("admin@coteccons.vn") ||
    dbUsers.find((u) => u.role === "ADMIN") ||
    dbUsers[0];

  if (!fallbackUser && !IS_DRY_RUN) {
    fallbackUser = await prisma.user.create({
      data: {
        email: "system.migration@coteccons.vn",
        name: "Hệ thống Migration",
        role: "ADMIN",
      },
    });
    userByEmail.set(fallbackUser.email.toLowerCase(), fallbackUser);
  } else if (!fallbackUser) {
    fallbackUser = { id: "dry-run-system-user-id", email: "admin@coteccons.vn", name: "Admin Coteccons" };
  }

  console.log(`👤 User dự phòng (Fallback): ${fallbackUser.name} <${fallbackUser.email}> (ID: ${fallbackUser.id})`);
  console.log(`📊 Số lượng User hiện có trong DB: ${dbUsers.length}`);

  // Tải danh mục phòng ban
  const dbDepts = await prisma.department.findMany({ select: { id: true, displayName: true, slug: true } });
  const deptByName = new Map<string, string>();
  for (const d of dbDepts) {
    if (d.displayName) deptByName.set(d.displayName.toLowerCase().trim(), d.id);
    if (d.slug) deptByName.set(d.slug.toLowerCase().trim(), d.id);
  }
  console.log(`🏢 Số lượng Phòng ban hiện có trong DB: ${dbDepts.length}`);

  // 2. Tải EmployeeList.csv để hỗ trợ tra cứu Email từ Tên nhân viên
  const employeeRows = loadCsvAsObjects("EmployeeList.csv");
  const emailByNameLookup = new Map<string, string>();
  for (const emp of employeeRows) {
    const email = emp.BusinessEmail?.trim().toLowerCase();
    if (!email) continue;
    if (emp.EmployeeName) emailByNameLookup.set(emp.EmployeeName.trim().toLowerCase(), email);
    // Hỗ trợ cả định dạng "Last, First"
    const parts = (emp.EmployeeName || "").split(" ");
    if (parts.length > 1) {
      const reversed = `${parts[parts.length - 1]}, ${parts.slice(0, parts.length - 1).join(" ")}`;
      emailByNameLookup.set(reversed.toLowerCase(), email);
    }
  }
  console.log(`👥 Tải ${employeeRows.length} nhân sự từ EmployeeList.csv để hỗ trợ mapping email.\n`);

  // 3. Tải các file danh sách phụ thuộc vào bộ nhớ (Map by RequestKey)
  console.log("⏳ Đang tải các danh sách phụ trợ (Hành khách, Chặng bay, Chỗ ở, Xe, Nhật ký)...");

  // Passengers
  const passengerRows = [...loadCsvAsObjects("PassengerList.csv"), ...loadCsvAsObjects("PassengerList_1.csv")];
  const passengersByTrip = new Map<string, Record<string, string>[]>();
  for (const p of passengerRows) {
    const key = p.RequestKey?.trim();
    if (!key) continue;
    if (!passengersByTrip.has(key)) passengersByTrip.set(key, []);
    passengersByTrip.get(key)!.push(p);
  }

  // Itineraries
  const destRows = loadCsvAsObjects("DestinationList.csv");
  const destByTrip = new Map<string, Record<string, string>[]>();
  for (const d of destRows) {
    const key = d.RequestKey?.trim();
    if (!key) continue;
    if (!destByTrip.has(key)) destByTrip.set(key, []);
    destByTrip.get(key)!.push(d);
  }

  // Stays
  const stayRows = loadCsvAsObjects("StayList.csv");
  const staysByTrip = new Map<string, Record<string, string>[]>();
  for (const s of stayRows) {
    const key = s.RequestKey?.trim();
    if (!key) continue;
    if (!staysByTrip.has(key)) staysByTrip.set(key, []);
    staysByTrip.get(key)!.push(s);
  }

  // Car Dispatchers
  const carRows = [...loadCsvAsObjects("CarDispatcherList.csv"), ...loadCsvAsObjects("RequestList_1.csv")];
  const carsByTrip = new Map<string, Record<string, string>[]>();
  for (const c of carRows) {
    const key = (c.RequestKey || c.BusinessTripKey)?.trim();
    if (!key) continue;
    if (!carsByTrip.has(key)) carsByTrip.set(key, []);
    carsByTrip.get(key)!.push(c);
  }

  // Approval History Flow
  const historyRows = loadCsvAsObjects("HistoryFlow.csv");
  const historyByTrip = new Map<string, Record<string, string>[]>();
  for (const h of historyRows) {
    const key = h.RequestKey?.trim();
    if (!key) continue;
    if (!historyByTrip.has(key)) historyByTrip.set(key, []);
    historyByTrip.get(key)!.push(h);
  }

  // Change Requests
  const changeRows = loadCsvAsObjects("ChangeRequestList.csv");
  const changesByTrip = new Map<string, Record<string, string>[]>();
  for (const cr of changeRows) {
    const key = cr.RequestKey?.trim();
    if (!key) continue;
    if (!changesByTrip.has(key)) changesByTrip.set(key, []);
    changesByTrip.get(key)!.push(cr);
  }

  console.log(`✓ Đã nạp:
    - ${passengerRows.length} bản ghi Hành khách
    - ${destRows.length} bản ghi Lịch trình di chuyển (Vé bay/Tàu)
    - ${stayRows.length} bản ghi Nhu cầu lưu trú
    - ${carRows.length} bản ghi Điều xe
    - ${historyRows.length} bản ghi Nhật ký duyệt (HistoryFlow)
    - ${changeRows.length} bản ghi Yêu cầu thay đổi
  `);

  // 4. Đọc file RequestList.csv (Bảng công tác chính)
  const requestRows = loadCsvAsObjects("RequestList.csv");
  console.log(`📋 Tổng số đơn công tác trong RequestList.csv: ${requestRows.length}`);

  const rowsToProcess = requestRows.slice(0, limitCount);
  console.log(`⚙️  Số đơn sẽ xử lý đợt này: ${rowsToProcess.length}\n`);

  // Hàm hỗ trợ tìm User ID an toàn từ Email hoặc Tên
  async function resolveUserId(emailCandidate?: string, nameCandidate?: string): Promise<string> {
    let cleanEmail = emailCandidate?.trim().toLowerCase();
    if (!cleanEmail && nameCandidate) {
      cleanEmail = emailByNameLookup.get(nameCandidate.trim().toLowerCase());
    }

    if (cleanEmail && userByEmail.has(cleanEmail)) {
      return userByEmail.get(cleanEmail)!.id;
    }

    if (cleanEmail && CREATE_MISSING_USERS && !IS_DRY_RUN) {
      try {
        const newUser = await prisma.user.create({
          data: {
            email: cleanEmail,
            name: nameCandidate?.trim() || cleanEmail.split("@")[0],
            role: "USER",
          },
        });
        userByEmail.set(cleanEmail, newUser);
        return newUser.id;
      } catch (err) {
        // Tránh race condition
        const existing = await prisma.user.findUnique({ where: { email: cleanEmail } });
        if (existing) {
          userByEmail.set(cleanEmail, existing);
          return existing.id;
        }
      }
    }

    return fallbackUser.id;
  }

  // 5. Thống kê tiến độ
  let processedCount = 0;
  let successCount = 0;
  let skippedCount = 0;
  let missingUserWarnings = 0;
  let totalParticipantsImported = 0;
  let totalItinerariesImported = 0;
  let totalStaysImported = 0;
  let totalCarsImported = 0;
  let totalLogsImported = 0;
  let totalChangesImported = 0;

  console.log("🚀 Bắt đầu chuyển đổi và nạp dữ liệu...\n");

  const startTime = Date.now();

  for (let i = 0; i < rowsToProcess.length; i++) {
    const row = rowsToProcess[i];
    processedCount++;

    const requestKey = row.RequestKey?.trim();
    if (!requestKey) {
      if (IS_VERBOSE) console.warn(`[Dòng ${i + 2}] Bỏ qua vì thiếu RequestKey`);
      skippedCount++;
      continue;
    }

    const legacyId = row.ID?.trim() || String(i + 1);
    const code = `BT-${legacyId.padStart(4, "0")}`;
    const title = row.Title?.trim() || `Công tác #${code}`;
    const status = cleanStatus(row.Status);
    const departureRegion = cleanRegion(row["Departure Area"]);
    const administrativeRegion = cleanRegion(row.AdministrativeOffice || row["Departure Area"]);
    const currentStep = parseInt(row.CurrentStep || "1", 10) || 1;
    const createdAt = parseDate(row.Created) || new Date();
    const updatedAt = parseDate(row.Modified) || createdAt;

    const estimatePlaneCost = parseDecimal(row.EstimatePlaneTicket);
    const estimateHotelCost = parseDecimal(row.EstimateHotel);
    const estimateOtherCost = parseDecimal(row.OtherEstimate);
    const totalEstimateCost = parseDecimal(row.TotalEstimateCost || (Number(estimatePlaneCost) + Number(estimateHotelCost) + Number(estimateOtherCost)).toString());

    // Xác định người yêu cầu và người tạo
    const passengers = passengersByTrip.get(requestKey) || [];
    const firstPassenger = passengers[0];
    const requesterEmailCandidate = firstPassenger?.BusinessEmail || emailByNameLookup.get((row.RequestBy || "").toLowerCase());
    const creatorEmailCandidate = emailByNameLookup.get((row["Created By"] || "").toLowerCase()) || requesterEmailCandidate;

    const requesterId = await resolveUserId(requesterEmailCandidate, row.RequestBy || firstPassenger?.FullName);
    const createdById = await resolveUserId(creatorEmailCandidate, row["Created By"]);

    if (requesterId === fallbackUser.id && requesterEmailCandidate) {
      missingUserWarnings++;
      if (IS_VERBOSE) console.warn(`[Cảnh báo User] Đơn ${code}: Không tìm thấy User <${requesterEmailCandidate}>, gán về Fallback User`);
    }

    // Mapping Department
    let departmentId: string | undefined = undefined;
    if (row.DepartmentBy) {
      const deptKey = row.DepartmentBy.trim().toLowerCase();
      departmentId = deptByName.get(deptKey);
    }

    // Dữ liệu con
    const itineraries = destByTrip.get(requestKey) || [];
    const stays = staysByTrip.get(requestKey) || [];
    const cars = carsByTrip.get(requestKey) || [];
    const logs = historyByTrip.get(requestKey) || [];
    const changes = changesByTrip.get(requestKey) || [];

    if (!IS_DRY_RUN) {
      await prisma.$transaction(async (tx) => {
        // Upsert BusinessTripRequest chính (theo requestKey duy nhất)
        const trip = await tx.businessTripRequest.upsert({
          where: { requestKey },
          update: {
            code,
            title,
            purpose: row.Category || row.RequestType || null,
            departmentId: departmentId || null,
            costCenterCode: row.CostCenterCode || null,
            departureRegion,
            administrativeRegion,
            status,
            currentStep,
            totalSteps: currentStep > 3 ? currentStep : 3,
            requesterId,
            createdById,
            estimatePlaneCost,
            estimateHotelCost,
            estimateOtherCost,
            totalEstimateCost,
            actualCost: totalEstimateCost,
            note: row.Note || null,
            carBookingNote: row.CarbookingNote || null,
            updatedAt,
          },
          create: {
            code,
            requestKey,
            title,
            purpose: row.Category || row.RequestType || null,
            departmentId: departmentId || null,
            costCenterCode: row.CostCenterCode || null,
            departureRegion,
            administrativeRegion,
            status,
            currentStep,
            totalSteps: currentStep > 3 ? currentStep : 3,
            requesterId,
            createdById,
            estimatePlaneCost,
            estimateHotelCost,
            estimateOtherCost,
            totalEstimateCost,
            actualCost: totalEstimateCost,
            note: row.Note || null,
            carBookingNote: row.CarbookingNote || null,
            createdAt,
            updatedAt,
          },
        });

        // Xóa các bảng con cũ của đơn này để đảm bảo tính Idempotent tuyệt đối
        await tx.businessTripParticipant.deleteMany({ where: { tripId: trip.id } });
        await tx.businessTripItinerary.deleteMany({ where: { tripId: trip.id } });
        await tx.businessTripStay.deleteMany({ where: { tripId: trip.id } });
        await tx.businessTripCarRequest.deleteMany({ where: { tripId: trip.id } });
        await tx.businessTripApprovalLog.deleteMany({ where: { tripId: trip.id } });
        await tx.businessTripChangeRequest.deleteMany({ where: { tripId: trip.id } });

        // 1. Chèn Participants
        if (passengers.length > 0) {
          const participantData = passengers.map((p) => {
            const pEmail = (p.BusinessEmail || "").trim();
            const pUserId = pEmail && userByEmail.has(pEmail.toLowerCase()) ? userByEmail.get(pEmail.toLowerCase())!.id : null;
            const pCreatedAt = parseDate(p.Created) || createdAt;
            return {
              tripId: trip.id,
              userId: pUserId,
              fullName: p.FullName?.trim() || "Nhân sự công tác",
              businessEmail: pEmail || "unknown@coteccons.vn",
              phoneNumber: p.PhoneNumber?.trim() || null,
              jobTitle: p.Position?.trim() || null,
              departmentName: p.Department?.trim() || null,
              employeeRank: p.Level?.trim() || null,
              costCenterCode: p.CostCenterCode?.trim() || null,
              haveVisa: /true/i.test(p.HaveVisa || ""),
              lineManagerEmail: emailByNameLookup.get((p.LineManager || "").toLowerCase()) || null,
              deptHeadEmail: emailByNameLookup.get((p.ChiefOfDepartment || "").toLowerCase()) || null,
              createdAt: pCreatedAt,
            };
          });
          await tx.businessTripParticipant.createMany({ data: participantData });
        }

        // 2. Chèn Itineraries
        if (itineraries.length > 0) {
          const itData = itineraries.map((it) => {
            const itDate = parseDate(it.Date) || createdAt;
            const itCreatedAt = parseDate(it.Created) || createdAt;
            const itUpdatedAt = parseDate(it.Modified) || itCreatedAt;
            const actualCost = parseDecimal(it.Cost);
            const passList = it.Passengers ? it.Passengers.split(";").map((e) => e.trim()).filter(Boolean) : [];
            return {
              tripId: trip.id,
              transport: cleanTransport(it.Transport),
              ticketClass: cleanTicketClass(it.TicketClass),
              fromLocation: it.From?.trim() || "Điểm khởi hành",
              toLocation: it.To?.trim() || "Điểm đến",
              departureTime: itDate,
              isReturnTrip: /true/i.test(it.IsReturnTrip || ""),
              passengerEmails: passList,
              bookingCode: it.Tag?.trim() || null,
              flightNumber: null,
              actualCost: Number(actualCost) > 0 ? actualCost : null,
              adminNotes: it.AdministrativeNotes?.trim() || null,
              note: it.Note?.trim() || null,
              createdAt: itCreatedAt,
              updatedAt: itUpdatedAt,
            };
          });
          await tx.businessTripItinerary.createMany({ data: itData });
        }

        // 3. Chèn Stays
        if (stays.length > 0) {
          const stayData = stays.map((st) => {
            const checkIn = parseDate(st.CheckIn) || createdAt;
            const checkOut = parseDate(st.CheckOut) || new Date(checkIn.getTime() + 86400000);
            const stCreatedAt = parseDate(st.Created) || createdAt;
            const stUpdatedAt = parseDate(st.Modified) || stCreatedAt;
            const totalNights = Math.max(1, Math.round((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24)));
            const actualCost = parseDecimal(st.Cost);
            const passList = st.Passengers ? st.Passengers.split(";").map((e) => e.trim()).filter(Boolean) : [];
            return {
              tripId: trip.id,
              stayType: cleanStayType(st.StayType),
              location: st.Place?.trim() || "Chỗ ở công tác",
              checkInDate: checkIn,
              checkOutDate: checkOut,
              totalNights,
              passengerEmails: passList,
              hotelName: cleanStayType(st.StayType) === BtStayType.HOTEL ? st.Place?.trim() : null,
              actualCost: Number(actualCost) > 0 ? actualCost : null,
              adminNotes: st.AdministrativeNotes?.trim() || null,
              note: st.Note?.trim() || null,
              createdAt: stCreatedAt,
              updatedAt: stUpdatedAt,
            };
          });
          await tx.businessTripStay.createMany({ data: stayData });
        }

        // 4. Chèn Car Requests
        if (cars.length > 0) {
          const carData = cars.map((c) => {
            const startTime = parseDate(c.StartDate) || createdAt;
            const endTime = parseDate(c.EndDate) || new Date(startTime.getTime() + 14400000);
            const carCreatedAt = parseDate(c.Created) || createdAt;
            const carUpdatedAt = parseDate(c.Modified) || carCreatedAt;
            return {
              tripId: trip.id,
              pickupPoint: c.PickupPoint?.trim() || "Văn phòng Coteccons",
              dropoffPoint: c.DropoffPoint?.trim() || "Điểm đến công tác",
              startTime,
              endTime,
              numberOfPassengers: parseInt(c.NumberOfPassengers || "1", 10) || 1,
              isRoundTrip: /true/i.test(c.RoundBack || ""),
              isOvernight: /true/i.test(c.Overnight || ""),
              carMethod: c.Method?.trim() || null,
              assignedCarNumber: c.CarInfo?.trim() || null,
              driverName: c.Driver?.trim() || null,
              driverPhone: c.PhoneNumber?.trim() || null,
              status: c.Status?.trim() || "COMPLETED",
              adminNotes: c.MethodDescription?.trim() || null,
              createdAt: carCreatedAt,
              updatedAt: carUpdatedAt,
            };
          });
          await tx.businessTripCarRequest.createMany({ data: carData });
        }

        // 5. Chèn Approval Logs (HistoryFlow)
        if (logs.length > 0) {
          const logData = logs.map((l) => {
            const recordTime = parseDate(l.RecordTime || l.Created) || createdAt;
            const actorName = l.ActionBy?.trim() || l["Created By"]?.trim() || "Hệ thống";
            const actorEmail = emailByNameLookup.get(actorName.toLowerCase()) || "hethong@coteccons.vn";
            const actorId = userByEmail.has(actorEmail.toLowerCase()) ? userByEmail.get(actorEmail.toLowerCase())!.id : null;
            return {
              tripId: trip.id,
              step: parseInt(l.Step || "1", 10) || 1,
              stepName: l.StepName?.trim() || "Phê duyệt",
              actorId,
              actorEmail,
              actorName,
              action: (l.Action?.trim() || "APPROVED").toUpperCase(),
              comment: l.Comment?.trim() || null,
              recordTime,
            };
          });
          await tx.businessTripApprovalLog.createMany({ data: logData });
        }

        // 6. Chèn Change Requests
        if (changes.length > 0) {
          const changeData = changes.map((cr) => {
            const crCreatedAt = parseDate(cr.Created) || createdAt;
            const crUpdatedAt = parseDate(cr.Modified) || crCreatedAt;
            return {
              tripId: trip.id,
              classify: /cancel/i.test(cr.Classify || "") ? BtChangeType.CANCEL_TRIP : BtChangeType.UPDATE_SCHEDULE,
              reason: cr.Reason?.trim() || "Yêu cầu thay đổi lịch trình",
              requestedById: requesterId,
              status: cr.Status?.trim() || "WAITING_ADMIN",
              adminNotes: cr.AdministrativeNote?.trim() || null,
              createdAt: crCreatedAt,
              updatedAt: crUpdatedAt,
            };
          });
          await tx.businessTripChangeRequest.createMany({ data: changeData });
        }
      });
    }

    successCount++;
    totalParticipantsImported += passengers.length;
    totalItinerariesImported += itineraries.length;
    totalStaysImported += stays.length;
    totalCarsImported += cars.length;
    totalLogsImported += logs.length;
    totalChangesImported += changes.length;

    if (processedCount % 500 === 0 || processedCount === rowsToProcess.length) {
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      console.log(`⏳ Đã xử lý: ${processedCount}/${rowsToProcess.length} đơn (${((processedCount / rowsToProcess.length) * 100).toFixed(1)}%) - ${elapsed}s`);
    }
  }

  const totalTime = ((Date.now() - startTime) / 1000).toFixed(2);

  console.log("\n════════════════════════════════════════════════════════════════════");
  console.log("🏁 KẾT QUẢ IMPORT DỮ LIỆU LỊCH SỬ BUSINESS TRIP");
  console.log("════════════════════════════════════════════════════════════════════");
  console.log(`⏱️  Tổng thời gian thực thi: ${totalTime} giây`);
  console.log(`📋 Tổng số đơn đã quét: ${processedCount}`);
  console.log(`✅ Số đơn hợp lệ / đã import: ${successCount}`);
  console.log(`⚠️  Số đơn bị bỏ qua: ${skippedCount}`);
  console.log(`⚠️  Cảnh báo User chưa có trong DB (dùng fallback): ${missingUserWarnings}`);
  console.log("────────────────────────────────────────────────────────────────────");
  console.log(`👥 Nhân sự tham gia (Participants): ${totalParticipantsImported}`);
  console.log(`✈️  Chặng di chuyển (Itineraries): ${totalItinerariesImported}`);
  console.log(`🏨 Nhu cầu lưu trú (Stays): ${totalStaysImported}`);
  console.log(`🚗 Lệnh điều xe (Car Requests): ${totalCarsImported}`);
  console.log(`📜 Lịch sử phê duyệt (Approval Logs): ${totalLogsImported}`);
  console.log(`🔄 Yêu cầu thay đổi (Change Requests): ${totalChangesImported}`);
  console.log("════════════════════════════════════════════════════════════════════");

  if (IS_DRY_RUN) {
    console.log("\n💡 LƯU Ý: Đây là chế độ DRY-RUN (Kiểm tra thử). Database chưa bị thay đổi.");
    console.log("👉 Để ghi thật vào DB, hãy chạy lệnh không có cờ --dry-run:");
    console.log("   pnpm --filter @ctd/api import:business-trips");
  } else {
    console.log("\n🎉 Dữ liệu đã được nạp thành công và đồng bộ vào PostgreSQL!");
  }
}

main()
  .catch((err) => {
    console.error("❌ LỖI TRONG QUÁ TRÌNH IMPORT:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
