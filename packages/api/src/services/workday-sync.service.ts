/**
 * ĐỒNG BỘ NHÂN VIÊN TRỰC TIẾP TỪ WORKDAY (SOAP Get_Workers v46.1) → asset_employees / asset_orgs.
 *
 * Thy 03/10/2026: trước đây file Workday chỉ dùng để ghép mã (db:reconcile-uniform-legacy), nên
 * thư ký tìm người không có trong file Excel HC thì không ra. Dùng chung cho:
 *   · prisma/fetch-workday-workers.ts + prisma/sync-workday-employees.ts (chạy tay)
 *   · job 05:00 hằng ngày (workers/uniform.worker.ts handleDailyWorkday) khi có WORKDAY_URL
 * Song song với pa-sync.service.ts (Workday qua Power Automate) — môi trường nào cấu hình
 * WORKDAY_URL thì đi đường này.
 *
 * Tài khoản đọc từ env: WORKDAY_URL, WORKDAY_USER, WORKDAY_PASS — không ghi vào code.
 * Chỉ GIỮ các trường dưới; ngày sinh, CCCD, địa chỉ, điện thoại, lương… không lưu.
 *
 * Quy tắc nạp:
 *  · Đơn vị = Supervisory Organization. Khối: địa điểm làm việc Corporate_Office / Regional_Branch
 *    ⇒ phòng ban (dept = true, khối VP), còn lại (Project_Site_…, Warehouse) ⇒ công trường —
 *    theo số đông người trong đơn vị (spec 00 §8.2 location_type).
 *  · Người MỚI: thêm đủ, kể cả đơn vị — cả người ĐÃ NGHỈ (ghi ngày nghỉ ⇒ không hiện khi tìm,
 *    không vào khung cần cấp), để lịch sử cấp phát nhập từ file HC gắn đúng người (03/10/2026).
 *  · Người ĐÃ CÓ: cập nhật email, giới tính, ngày, chức danh và ĐƠN VỊ theo Workday — Workday là
 *    nguồn đúng, người chuyển công trường tự sang phạm vi thư ký mới (Thy 03/10/2026).
 *    keepOrg = true thì giữ đơn vị cũ. Không ghi đè giá trị có sẵn bằng rỗng.
 *  · Bản ghi manualOverride = true thì không đụng (van sẵn có của PA Sync).
 */
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";

export interface WorkdayWorker {
  id: string; // Employee_ID — mã nhân viên hiện hành (vd EE13000181)
  name: string;
  email: string | null;
  /** SĐT (Phone_Data, ưu tiên di động) — ISU hiện chưa đọc được Contact_Data nên đang luôn null (19/11/2026). */
  phone: string | null;
  gender: "nam" | "nu" | null;
  hireDate: string | null;
  /** Ngày vào làm ĐẦU TIÊN — giữ nguyên khi chuyển công ty / tuyển lại (Hire_Date thì đổi). */
  originalHireDate: string | null;
  /** Ngày tính thâm niên liên tục. */
  continuousServiceDate: string | null;
  /** Ngày hết thử việc (Extended_End_Date nếu được gia hạn) — dùng làm ngày chính thức. */
  probationEnd: string | null;
  active: boolean;
  terminationDate: string | null;
  /** Hồ sơ tuyển bị huỷ (Hire_Rescinded = 1, vd "Rescinded by No Show") — đã kiểm trên tenant 16/11/2026. */
  rescinded?: boolean;
  workerType: string | null;
  /** Cấp quản lý (Management Level) — Workday trả "5_L5", lưu "L5" (Thy 09/11/2026). */
  level?: string | null;
  title: string | null;
  company: string | null;
  companyId: string | null;
  orgId: string | null;
  orgName: string | null;
  /** Địa điểm làm việc (Business_Site) — vd "UNC|APEC-CASINO", "HO CHI MINH CITY HEADQUARTERS". */
  locationId: string | null;
  locationName: string | null;
  /** Corporate_Office ⇒ khối VP · Project_Site_(…) ⇒ khối công trường (spec §8.2). */
  locationType: string | null;
  /** Tỉnh/thành của địa điểm làm việc (Address_Data) — vd "Hồ Chí Minh" / "VNM-SG". Suy ra Miền. */
  provinceName?: string | null;
  provinceCode?: string | null;
}

const PAGE_SIZE = 999;

/** Chỉ lấy người có giao dịch "Hire Employee" trong khoảng giờ — lượt nhẹ mỗi giờ (31/10/2026; đã thử trên tenant: ID "Hire" bị từ chối, 30 ngày ra 57 người, dưới 1 giây). */
export interface HireWindow { from: Date; through: Date }

function envelope(page: number, asOf?: string, hires?: HireWindow): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:bsvc="urn:com.workday/bsvc">
  <soapenv:Header><wsse:Security xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd"><wsse:UsernameToken>
    <wsse:Username>${esc(process.env.WORKDAY_USER!)}</wsse:Username><wsse:Password>${esc(process.env.WORKDAY_PASS!)}</wsse:Password>
  </wsse:UsernameToken></wsse:Security></soapenv:Header>
  <soapenv:Body><bsvc:Get_Workers_Request bsvc:version="v46.1">${hires ? `
    <bsvc:Request_Criteria><bsvc:Transaction_Log_Criteria_Data>
      <bsvc:Transaction_Date_Range_Data><bsvc:Updated_From>${hires.from.toISOString()}</bsvc:Updated_From><bsvc:Updated_Through>${hires.through.toISOString()}</bsvc:Updated_Through></bsvc:Transaction_Date_Range_Data>
      <bsvc:Transaction_Type_References><bsvc:Transaction_Type_Reference><bsvc:ID bsvc:type="Business_Process_Type">Hire Employee</bsvc:ID></bsvc:Transaction_Type_Reference></bsvc:Transaction_Type_References>
    </bsvc:Transaction_Log_Criteria_Data></bsvc:Request_Criteria>` : ""}
    <bsvc:Response_Filter>${asOf ? `<bsvc:As_Of_Effective_Date>${asOf}</bsvc:As_Of_Effective_Date>` : ""}<bsvc:Page>${page}</bsvc:Page><bsvc:Count>${PAGE_SIZE}</bsvc:Count></bsvc:Response_Filter>
    <bsvc:Response_Group>
      <bsvc:Include_Reference>true</bsvc:Include_Reference>
      <bsvc:Include_Personal_Information>true</bsvc:Include_Personal_Information>
      <bsvc:Include_Employment_Information>true</bsvc:Include_Employment_Information>
      <bsvc:Include_Organizations>true</bsvc:Include_Organizations>
      <bsvc:Include_Probation_Period_Data>true</bsvc:Include_Probation_Period_Data>
      <bsvc:Include_User_Account>true</bsvc:Include_User_Account>
      <bsvc:Exclude_Organization_Support_Role_Data>true</bsvc:Exclude_Organization_Support_Role_Data>
      <bsvc:Exclude_Location_Hierarchies>true</bsvc:Exclude_Location_Hierarchies>
      <bsvc:Exclude_Cost_Centers>true</bsvc:Exclude_Cost_Centers>
      <bsvc:Exclude_Cost_Center_Hierarchies>true</bsvc:Exclude_Cost_Center_Hierarchies>
      <bsvc:Exclude_Company_Hierarchies>true</bsvc:Exclude_Company_Hierarchies>
      <bsvc:Exclude_Matrix_Organizations>true</bsvc:Exclude_Matrix_Organizations>
      <bsvc:Exclude_Pay_Groups>true</bsvc:Exclude_Pay_Groups>
      <bsvc:Exclude_Regions>true</bsvc:Exclude_Regions>
      <bsvc:Exclude_Region_Hierarchies>true</bsvc:Exclude_Region_Hierarchies>
      <bsvc:Exclude_Teams>true</bsvc:Exclude_Teams>
      <bsvc:Exclude_Custom_Organizations>true</bsvc:Exclude_Custom_Organizations>
    </bsvc:Response_Group>
  </bsvc:Get_Workers_Request></soapenv:Body></soapenv:Envelope>`;
}

const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");
const tag = (xml: string, name: string) => {
  const m = new RegExp(`<wd:${name}(?:\\s[^>]*)?>([^<]*)</wd:${name}>`).exec(xml);
  return m ? decode(m[1]).trim() : null;
};
const block = (xml: string, name: string) => new RegExp(`<wd:${name}(?:\\s[^>]*)?>[\\s\\S]*?</wd:${name}>`).exec(xml)?.[0] ?? "";
const blocks = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<wd:${name}(?:\\s[^>]*)?>[\\s\\S]*?</wd:${name}>`, "g"))].map((m) => m[0]);
const idOf = (xml: string, type: string) => tag(xml.replace(new RegExp(`<wd:ID wd:type="${type}">`, "g"), "<wd:IDX>").replace(/<\/wd:ID>/g, "</wd:IDX>"), "IDX");

/** SĐT từ các khối Phone_Data: ưu tiên di động, rồi số công việc. "+84 90…" → "090…". */
export function phoneOf(list: string[]): string | null {
  const score = (p: string) => (/Phone_Device_Type_ID">(Mobile|Cell)/i.test(p) ? 2 : 0) + (/Communication_Usage_Type_ID">(WORK|BUSINESS)</.test(p) ? 1 : 0);
  for (const p of [...list].sort((x, y) => score(y) - score(x))) {
    const raw = decode(/wd:Formatted_Phone="([^"]*)"/.exec(p)?.[1] ?? /wd:E164_Formatted_Phone="([^"]*)"/.exec(p)?.[1] ?? "")
      || [tag(p, "International_Phone_Code") ? `+${tag(p, "International_Phone_Code")}` : "", tag(p, "Area_Code") ?? "", tag(p, "Phone_Number") ?? ""].join("");
    const digits = raw.replace(/[^\d+]/g, "").replace(/^\+?84/, "0");
    if (/^0\d{8,10}$/.test(digits)) return digits;
  }
  return null;
}

/** "5_L5" → "L5"; giá trị lạ → null. */
export const levelOf = (raw: string | null) => {
  const m = /L(\d{1,2})\s*$/i.exec(raw ?? "");
  return m ? `L${Number(m[1])}` : null;
};

function parseWorker(w: string): WorkdayWorker | null {
  const ref = block(w, "Worker_Reference");
  const id = idOf(ref, "Employee_ID") ?? tag(w, "Worker_ID");
  if (!id) return null;
  const legal = block(w, "Legal_Name_Data");
  const name = decode(/wd:Formatted_Name="([^"]*)"/.exec(legal)?.[1] ?? "").trim();
  // Email công việc trước (mail đề xuất: Communication_Usage_Type_ID = WORK/BUSINESS).
  const emails = blocks(w, "Email_Address_Data");
  const work = emails.find((e) => /Communication_Usage_Type_ID">(WORK|BUSINESS)</.test(e)) ?? emails[0] ?? "";
  const genderCode = idOf(w, "Gender_Code");
  const status = block(w, "Worker_Status_Data");
  const probation = blocks(w, "Employee_Probation_Period_Detail_Data");
  const hireProbation = probation.find((p) => /Employee_Probation_Period_Type_ID">Hire</.test(p)) ?? probation[0] ?? "";
  const orgs = blocks(w, "Worker_Organization_Data");
  const ofType = (t: string) => orgs.find((o) => new RegExp(`Organization_Type_ID">${t}<`).test(o)) ?? "";
  const company = ofType("Company");
  const sup = ofType("Supervisory");
  const position = block(w, "Position_Data");
  // Tài khoản ISU không đọc được Contact_Data (Email_Address trống với cả 4.414 người),
  // nhưng tên đăng nhập Workday chính là email công ty (…@coteccons.vn / …@unicons.vn).
  const userName = tag(block(w, "User_Account_Data"), "User_Name");
  const site = block(position, "Business_Site_Summary_Data");
  return {
    id,
    name,
    email: tag(work, "Email_Address") ?? (userName && userName.includes("@") ? userName.toLowerCase() : null),
    phone: phoneOf(blocks(w, "Phone_Data")),
    gender: genderCode === "Male" ? "nam" : genderCode === "Female" ? "nu" : null,
    hireDate: tag(status, "Hire_Date"),
    originalHireDate: tag(status, "Original_Hire_Date"),
    continuousServiceDate: tag(status, "Continuous_Service_Date"),
    probationEnd: tag(hireProbation, "Extended_End_Date") ?? tag(hireProbation, "End_Date"),
    active: tag(status, "Active") === "1",
    terminationDate: tag(status, "Termination_Date"),
    rescinded: tag(status, "Hire_Rescinded") === "1",
    workerType: idOf(position, "Employee_Type_ID") ?? idOf(position, "Contingent_Worker_Type_ID"),
    level: levelOf(idOf(position, "Management_Level_ID")),
    title: tag(position, "Business_Title") ?? tag(position, "Position_Title"),
    company: tag(company, "Organization_Name"),
    companyId: idOf(company, "Company_Reference_ID"),
    orgId: idOf(sup, "Organization_Reference_ID") ?? idOf(sup, "WID"),
    orgName: tag(sup, "Organization_Name"),
    locationId: idOf(site, "Location_ID"),
    locationName: tag(site, "Name"),
    locationType: idOf(site, "Location_Type_ID"),
    provinceName: tag(block(site, "Address_Data"), "Country_Region_Descriptor"),
    provinceCode: idOf(block(site, "Address_Data"), "Country_Region_ID"),
  };
}

export async function fetchPage(page: number, asOf?: string, hires?: HireWindow): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(process.env.WORKDAY_URL!, {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: '""' },
      body: envelope(page, asOf, hires),
      signal: AbortSignal.timeout(300_000),
    });
    const text = await res.text();
    if (res.ok) return text;
    const fault = /<faultstring>([^<]*)/.exec(text)?.[1] ?? text.slice(0, 200);
    if (attempt >= 3 || res.status < 500) throw new Error(`Workday trang ${page}: HTTP ${res.status} — ${fault}`);
    console.log(`  ↻ trang ${page} lỗi (${fault}), thử lại…`);
  }
}

/** Tải toàn bộ người từ Workday, phân trang đủ theo Total_Pages (BR-70). */
/** asOf (YYYY-MM-DD): đọc dữ liệu "tính tới" ngày đó — ngày tương lai ⇒ ra cả người SẮP vào làm. */
export async function fetchWorkdayWorkers(
  onPage?: (page: number, totalPages: number, count: number, total: string | null) => void,
  asOf?: string,
  hires?: HireWindow,
): Promise<WorkdayWorker[]> {
  for (const k of ["WORKDAY_URL", "WORKDAY_USER", "WORKDAY_PASS"]) {
    if (!process.env[k]) throw new Error(`Thiếu ${k} trong cấu hình`);
  }
  const out = new Map<string, WorkdayWorker>();
  let totalPages = 1;
  for (let page = 1; page <= totalPages; page++) {
    const xml = await fetchPage(page, asOf, hires);
    totalPages = Number(tag(xml, "Total_Pages") ?? 1);
    const workers = blocks(xml, "Worker").map(parseWorker).filter((w): w is WorkdayWorker => !!w);
    for (const w of workers) out.set(w.id, w);
    onPage?.(page, totalPages, workers.length, tag(xml, "Total_Results"));
  }
  return [...out.values()];
}

/**
 * NGƯỜI SẮP VÀO LÀM trong `days` ngày tới (Thy 12/10/2026). Workday Get_Workers mặc định chỉ trả người đã tới
 * ngày vào làm; hỏi "tính tới" hôm nay + N ngày thì ra cả hồ sơ HR đã tạo trước (đã thử: 1 người onboard 15/10
 * hiện ra khi hỏi ngày 12/10). Chỉ giữ người có ngày vào làm SAU hôm nay — người đang làm vẫn lấy theo hôm nay.
 */
export async function fetchUpcomingHires(days: number, now = new Date()): Promise<WorkdayWorker[]> {
  if (days <= 0) return [];
  const vnToday = new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
  const asOf = new Date(now.getTime() + 7 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
  const list = await fetchWorkdayWorkers(undefined, asOf);
  return list.filter((w) => !!w.hireDate && w.hireDate.slice(0, 10) > vnToday && w.hireDate.slice(0, 10) <= asOf);
}

/**
 * LƯỢT NHẸ MỖI GIỜ (Thy 31/10/2026): Tuyển dụng nhập người lúc 10h thì không phải chờ 05:00 hôm sau. Chỉ hỏi
 * Workday người có giao dịch Hire trong `hours` giờ qua (chồng lấn để khỏi sót — nạp lại người cũ không hại),
 * tính tới hôm nay + N ngày để ra cả người sắp vào làm. Đã thử 16/11/2026 (EE26004494, Hire đang ở bước tạo account,
 * CHƯA Done): Workday VẪN trả — có MSNV, tên, đơn vị, chức danh, ngày vào làm. Không hỏi "tính tới" ngày sau ngày vào làm thì
 * hồ sơ ra Active=0, không có đơn vị.
 */
export async function fetchRecentHires(hours: number, upcomingDays: number, now = new Date()): Promise<WorkdayWorker[]> {
  const asOf = new Date(now.getTime() + 7 * 3_600_000 + Math.max(upcomingDays, 0) * 86_400_000).toISOString().slice(0, 10);
  return fetchWorkdayWorkers(undefined, asOf, { from: new Date(now.getTime() - hours * 3_600_000), through: now });
}

/** Địa điểm tính là VĂN PHÒNG. Warehouse (kho) tạm xếp công trường — chờ HC xác nhận. */
const OFFICE_LOCATIONS = new Set(["Corporate_Office", "Regional_Branch"]);

const day = (s: string | null) => (s ? new Date(`${s.slice(0, 10)}T00:00:00Z`) : null);

/** CTD / UNC theo mã công ty Workday — cùng cách mapLegalEntity đọc businessUnit. */
function buOf(w: WorkdayWorker): string | null {
  const c = `${w.companyId ?? ""} ${w.company ?? ""}`.toUpperCase();
  if (c.includes("UNICONS")) return "UNC";
  if (c.includes("COTECCONS")) return "CTD";
  if (c.includes("COVESTCONS")) return "COVESTCONS";
  return w.company;
}

export interface WorkdaySyncResult {
  newOrgs: number;
  newOffices: number;
  updatedOrgs: number;
  created: number;
  updated: number;
  /** Trong số người cập nhật: bao nhiêu người đổi đơn vị. */
  movedOrg: number;
  /** Trong số người thêm mới: bao nhiêu người đã nghỉ. */
  createdInactive: number;
  skippedOverride: number;
}

/** Nạp danh sách đã tải vào asset_orgs / asset_employees. dryRun = chỉ đếm. */
/** Nhân viên THỬ có sẵn trên tenant Workday (Employee_ID "Test001"…, "Lê Thành Một") — không nạp. */
export const isWorkdayTestWorker = (w: { id: string }) => /^test/i.test(w.id);

export async function syncWorkdayWorkers(
  allWorkers: WorkdayWorker[],
  /** partial = danh sách một phần (lượt nhẹ, người sắp vào làm) — không tính lại khối của đơn vị đã có theo vài người. */
  opts: { keepOrg?: boolean; dryRun?: boolean; partial?: boolean } = {},
): Promise<WorkdaySyncResult> {
  const workers = allWorkers.filter((w) => !isWorkdayTestWorker(w));
  const UPDATE_ORG = !opts.keepOrg;
  const now = new Date();

  // ── Đơn vị ────────────────────────────────────────────────────────────────
  const orgAgg = new Map<string, { name: string; office: number; site: number; bu: Map<string, number> }>();
  for (const w of workers) {
    if (!w.orgId || !w.orgName) continue;
    const o = orgAgg.get(w.orgId) ?? { name: w.orgName, office: 0, site: 0, bu: new Map() };
    if (w.locationType && OFFICE_LOCATIONS.has(w.locationType)) o.office++;
    else if (w.locationType) o.site++;
    const bu = buOf(w);
    if (bu) o.bu.set(bu, (o.bu.get(bu) ?? 0) + 1);
    orgAgg.set(w.orgId, o);
  }
  const existingOrgs = new Map(
    (await prisma.assetOrg.findMany({ where: { id: { in: [...orgAgg.keys()] } }, select: { id: true, manualOverride: true } })).map((o) => [o.id, o]),
  );
  const orgData = [...orgAgg].map(([id, o]) => ({
    id,
    name: o.name,
    dept: o.office > o.site,
    businessUnit: [...o.bu].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
  }));
  const newOrgs = orgData.filter((o) => !existingOrgs.has(o.id));
  const updOrgs = opts.partial ? [] : orgData.filter((o) => existingOrgs.has(o.id) && !existingOrgs.get(o.id)!.manualOverride);

  // ── Nhân viên ─────────────────────────────────────────────────────────────
  const existing = new Map(
    (await prisma.assetEmployee.findMany({
      where: { id: { in: workers.map((w) => w.id) } },
      select: { id: true, manualOverride: true, emailManual: true, orgStructureId: true, hireRescindedAt: true },
    })).map((e) => [e.id, e]),
  );
  const quitOf = (w: WorkdayWorker) => day(w.terminationDate) ?? (w.active ? null : now);
  const creates: Prisma.AssetEmployeeCreateManyInput[] = [];
  const updates: { id: string; data: Prisma.AssetEmployeeUpdateInput }[] = [];
  let createdInactive = 0;
  let skippedOverride = 0;
  let movedOrg = 0;
  for (const w of workers) {
    const row = existing.get(w.id);
    if (!row) {
      if (!w.active) createdInactive++;
      creates.push({
        id: w.id, code: w.id, name: w.name,
        businessEmail: w.email, mobilePhone: w.phone, gender: w.gender, jobTitle: w.title,
        orgStructureId: w.orgId, department: w.orgName, businessUnit: buOf(w),
        dateEmployment: day(w.hireDate), officialDate: day(w.probationEnd), dateQuit: quitOf(w), workerType: w.workerType, employeeLevel: w.level ?? null,
        originalHireDate: day(w.originalHireDate), continuousServiceDate: day(w.continuousServiceDate),
        workProvince: w.provinceName ?? null, workProvinceCode: w.provinceCode ?? null,
        hireRescindedAt: w.rescinded ? now : null,
      });
      continue;
    }
    // Huỷ tuyển: giữ mốc thấy lần đầu; Tuyển dụng nhập lại ⇒ về null. Ghi cả với hồ sơ HC sửa tay.
    const rescindedAt = w.rescinded ? row.hireRescindedAt ?? now : null;
    const rescindChanged = (rescindedAt === null) !== (row.hireRescindedAt === null);
    if (row.manualOverride) {
      skippedOverride++;
      if (rescindChanged) updates.push({ id: w.id, data: { hireRescindedAt: rescindedAt } });
      continue;
    }
    // Chỉ ghi trường Workday CÓ giá trị — không xoá dữ liệu cũ bằng rỗng. Ngày nghỉ thì ghi cả null
    // (người đi làm lại phải hiện lại).
    const data: Prisma.AssetEmployeeUpdateInput = { name: w.name, dateQuit: quitOf(w), hireRescindedAt: rescindedAt };
    if (w.workerType) data.workerType = w.workerType;
    if (w.level) data.employeeLevel = w.level;
    // Email HC sửa tay (emailManual) không bị đè: Workday chỉ đọc được TÊN ĐĂNG NHẬP, có khi khác email thật
    // (vd trucnlt01 ≠ trucnlt — Thy 05/11/2026).
    if (w.email && !row.emailManual) data.businessEmail = w.email;
    if (w.phone) data.mobilePhone = w.phone;
    if (w.gender) data.gender = w.gender;
    if (w.title) data.jobTitle = w.title;
    if (w.provinceCode) { data.workProvinceCode = w.provinceCode; data.workProvince = w.provinceName ?? null; }
    if (w.hireDate) data.dateEmployment = day(w.hireDate);
    if (w.probationEnd) data.officialDate = day(w.probationEnd);
    // Nhận ra người chuyển công ty CTD ↔ UNC (02/11/2026) — lib/uniform-transfer.ts.
    if (w.originalHireDate) data.originalHireDate = day(w.originalHireDate);
    if (w.continuousServiceDate) data.continuousServiceDate = day(w.continuousServiceDate);
    const bu = buOf(w);
    if (bu) data.businessUnit = bu;
    if ((UPDATE_ORG || !row.orgStructureId) && w.orgId) {
      if (row.orgStructureId !== w.orgId) movedOrg++;
      data.orgStructureId = w.orgId;
      data.department = w.orgName;
    }
    updates.push({ id: w.id, data });
  }

  const result: WorkdaySyncResult = {
    newOrgs: newOrgs.length,
    newOffices: newOrgs.filter((o) => o.dept).length,
    updatedOrgs: updOrgs.length,
    created: creates.length,
    updated: updates.length,
    movedOrg,
    createdInactive,
    skippedOverride,
  };
  if (opts.dryRun) return result;

  if (newOrgs.length) await prisma.assetOrg.createMany({ data: newOrgs, skipDuplicates: true });
  for (const o of updOrgs) await prisma.assetOrg.update({ where: { id: o.id }, data: { name: o.name, dept: o.dept, businessUnit: o.businessUnit } });
  for (let i = 0; i < creates.length; i += 500) {
    await prisma.assetEmployee.createMany({ data: creates.slice(i, i + 500), skipDuplicates: true });
  }
  for (let i = 0; i < updates.length; i += 100) {
    await prisma.$transaction(updates.slice(i, i + 100).map((u) => prisma.assetEmployee.update({ where: { id: u.id }, data: u.data })));
  }
  return result;
}
