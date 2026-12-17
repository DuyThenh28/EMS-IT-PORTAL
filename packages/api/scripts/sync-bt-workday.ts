/**
 * SCRIPT ĐỒNG BỘ DỮ LIỆU WORKDAY PHỤC VỤ RIÊNG CHO MODULE BUSINESS TRIP
 * - Đọc cấu hình WORKDAY_URL, WORKDAY_USER, WORKDAY_PASS từ .env.dev / .env
 * - Kéo Sơ đồ quản lý (Cấp 1: directSupervisorId, Cấp 2: seniorManagerId / orgManagerId),
 *   Cấp bậc nhân sự (employeeLevel / Rank) và Mã Cost Center (costCenterCode) từ Workday SOAP v46.1.
 * - Tuyệt đối độc lập, KHÔNG đụng chạm vào workday-sync.service.ts của module Uniform.
 */
import fs from "fs";
import path from "path";
import dotenv from "dotenv";

// Nạp biến môi trường từ .env (cho kết nối DB local 127.0.0.1:5435) và .env.dev (cho cấu hình Workday)
const envPath = path.resolve(__dirname, "../.env");
const envDevPath = path.resolve(__dirname, "../.env.dev");
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
}
if (fs.existsSync(envDevPath)) {
  const devParsed = dotenv.parse(fs.readFileSync(envDevPath, "utf8"));
  for (const k of ["WORKDAY_URL", "WORKDAY_USER", "WORKDAY_PASS"]) {
    if (devParsed[k]) process.env[k] = devParsed[k];
  }
}

import { prisma } from "../src/lib/prisma";

interface BtWorkdayEmployee {
  id: string;
  orgId: string | null;
  costCenterCode: string | null;
  employeeLevel: string | null;
  directSupervisorId: string | null;
  seniorManagerId: string | null;
  orgManagerId: string | null;
  dob: string | null;
  mobilePhone: string | null;
  idNumber: string | null;
}

const PAGE_SIZE = 999;

function buildSoapEnvelope(page: number): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:bsvc="urn:com.workday/bsvc">
  <soapenv:Header><wsse:Security xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd"><wsse:UsernameToken>
    <wsse:Username>${esc(process.env.WORKDAY_USER!)}</wsse:Username><wsse:Password>${esc(process.env.WORKDAY_PASS!)}</wsse:Password>
  </wsse:UsernameToken></wsse:Security></soapenv:Header>
  <soapenv:Body><bsvc:Get_Workers_Request bsvc:version="v46.1">
    <bsvc:Response_Filter><bsvc:Page>${page}</bsvc:Page><bsvc:Count>${PAGE_SIZE}</bsvc:Count></bsvc:Response_Filter>
    <bsvc:Response_Group>
      <bsvc:Include_Reference>true</bsvc:Include_Reference>
      <bsvc:Include_Personal_Information>true</bsvc:Include_Personal_Information>
      <bsvc:Include_Employment_Information>true</bsvc:Include_Employment_Information>
      <bsvc:Include_Organizations>true</bsvc:Include_Organizations>
      <bsvc:Include_Management_Chain_Data>true</bsvc:Include_Management_Chain_Data>
      <bsvc:Exclude_Organization_Support_Role_Data>true</bsvc:Exclude_Organization_Support_Role_Data>
      <bsvc:Exclude_Location_Hierarchies>true</bsvc:Exclude_Location_Hierarchies>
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
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");

const tag = (xml: string, name: string) => {
  const m = new RegExp(`<wd:${name}(?:\\s[^>]*)?>([^<]*)</wd:${name}>`).exec(xml);
  return m ? decode(m[1]).trim() : null;
};

const block = (xml: string, name: string) =>
  new RegExp(`<wd:${name}(?:\\s[^>]*)?>[\\s\\S]*?</wd:${name}>`).exec(xml)?.[0] ?? "";

const blocks = (xml: string, name: string) =>
  [...xml.matchAll(new RegExp(`<wd:${name}(?:\\s[^>]*)?>[\\s\\S]*?</wd:${name}>`, "g"))].map(
    (m) => m[0]
  );

const idOf = (xml: string, type: string) =>
  tag(
    xml
      .replace(new RegExp(`<wd:ID wd:type="${type}">`, "g"), "<wd:IDX>")
      .replace(/<\/wd:ID>/g, "</wd:IDX>"),
    "IDX"
  );

function parseBtWorker(w: string): BtWorkdayEmployee | null {
  const ref = block(w, "Worker_Reference");
  const id = idOf(ref, "Employee_ID") ?? tag(w, "Worker_ID");
  if (!id || /^test/i.test(id)) return null;

  const personal = block(w, "Personal_Information_Data");
  const dob = tag(personal, "Birth_Date");

  const phones = blocks(w, "Phone_Data");
  const mobileBlock =
    phones.find((p) => /Phone_Device_Type_ID">Mobile</i.test(p)) ?? phones[0] ?? "";
  const mobilePhone =
    tag(mobileBlock, "Phone_Number") ??
    (/wd:Formatted_Phone="([^"]*)"/.exec(mobileBlock)?.[1]?.trim() || null);

  const nationalIds = blocks(personal, "National_ID_Data");
  const primaryNid =
    nationalIds.find((n) => /National_ID_Type_ID">(VNM-CCCD|VNM-CMND|CITIZEN_ID)/i.test(n)) ??
    nationalIds[0] ??
    "";
  const idNumber = tag(primaryNid, "ID");

  const orgs = blocks(w, "Worker_Organization_Data");
  const ofType = (t: string) =>
    orgs.find((o) => new RegExp(`Organization_Type_ID">${t}<`).test(o)) ?? "";
  const sup = ofType("Supervisory");
  const orgId = idOf(sup, "Organization_Reference_ID") ?? idOf(sup, "WID");

  const costCenter = ofType("Cost_Center");
  const costCenterCode =
    tag(costCenter, "Organization_Code") ??
    idOf(costCenter, "Cost_Center_Reference_ID") ??
    idOf(costCenter, "Organization_Reference_ID");

  const position = block(w, "Position_Data");
  const jobProfile = block(position, "Job_Profile_Summary_Data");
  const employeeLevel =
    idOf(jobProfile, "Management_Level_ID") ??
    idOf(position, "Management_Level_ID") ??
    tag(jobProfile, "Job_Profile_Name");

  // Workday trả Management_Chain_Data theo thứ tự Top-Down (Chủ tịch -> Khối BOD -> Trưởng phòng -> Quản lý trực tiếp)
  const supChainBlock =
    block(w, "Worker_Supervisory_Management_Chain_Data") ||
    block(position, "Position_Supervisory_Management_Chain_Data");
  const chainEntries = blocks(supChainBlock, "Management_Chain_Data");
  const topDownMgrIds = chainEntries
    .map((entry) => {
      const mgrRef = block(entry, "Manager_Reference") || block(entry, "Manager");
      return idOf(mgrRef, "Employee_ID");
    })
    .filter((mgrId): mgrId is string => Boolean(mgrId && mgrId !== id));

  // Đảo ngược sang Bottom-Up (từ Cấp 1 Quản lý trực tiếp lên Cấp 2 Senior / BOD) và loại trùng
  const bottomUpMgrs: string[] = [];
  for (let i = topDownMgrIds.length - 1; i >= 0; i--) {
    const m = topDownMgrIds[i];
    if (!bottomUpMgrs.includes(m)) {
      bottomUpMgrs.push(m);
    }
  }

  const posMgrId = idOf(
    block(position, "Manager_as_of_last_detected_manager_change_Reference"),
    "Employee_ID"
  );
  const directSupervisorId =
    posMgrId && posMgrId !== id ? posMgrId : bottomUpMgrs[0] ?? null;
  const upperManagers = bottomUpMgrs.filter((m) => m !== directSupervisorId);
  const seniorManagerId = upperManagers[0] ?? directSupervisorId ?? null;
  const orgManagerId = upperManagers[1] ?? upperManagers[0] ?? directSupervisorId ?? null;

  return {
    id,
    orgId,
    costCenterCode,
    employeeLevel,
    directSupervisorId,
    seniorManagerId,
    orgManagerId,
    dob,
    mobilePhone,
    idNumber,
  };
}

async function fetchBtWorkdayPage(page: number): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(process.env.WORKDAY_URL!, {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: '""' },
      body: buildSoapEnvelope(page),
      signal: AbortSignal.timeout(300_000),
    });
    const text = await res.text();
    if (res.ok) return text;
    const fault = /<faultstring>([^<]*)/.exec(text)?.[1] ?? text.slice(0, 200);
    if (attempt >= 3 || res.status < 500) {
      throw new Error(`Workday trang ${page}: HTTP ${res.status} — ${fault}`);
    }
  }
}

async function main() {
  for (const k of ["WORKDAY_URL", "WORKDAY_USER", "WORKDAY_PASS"]) {
    if (!process.env[k]) throw new Error(`Thiếu cấu hình ${k}`);
  }

  console.log("🚀 [Business Trip Workday Sync] Bắt đầu tải dữ liệu phân cấp phê duyệt & cấp bậc từ Workday SOAP...");
  const workers = new Map<string, BtWorkdayEmployee>();
  let totalPages = 1;

  for (let page = 1; page <= totalPages; page++) {
    const xml = await fetchBtWorkdayPage(page);
    totalPages = Number(tag(xml, "Total_Pages") ?? 1);
    const parsed = blocks(xml, "Worker")
      .map(parseBtWorker)
      .filter((w): w is BtWorkdayEmployee => Boolean(w));
    for (const w of parsed) {
      workers.set(w.id, w);
    }
    console.log(`  · Trang ${page}/${totalPages}: đọc ${parsed.length} nhân sự`);
  }

  const all = [...workers.values()];
  console.log(
    `📦 Đã tải tổng cộng ${all.length} nhân sự từ Workday:` +
    `\n   - Có Quản lý Cấp 1 (directSupervisorId): ${all.filter((w) => w.directSupervisorId).length}` +
    `\n   - Có Quản lý Cấp 2 (seniorManagerId): ${all.filter((w) => w.seniorManagerId).length}` +
    `\n   - Có Cấp bậc (employeeLevel): ${all.filter((w) => w.employeeLevel).length}` +
    `\n   - Có Cost Center: ${all.filter((w) => w.costCenterCode).length}`
  );

  // 1. Cập nhật costCenterCode cho asset_orgs (theo số đông nhân sự trong từng đơn vị)
  const orgCostCenters = new Map<string, Map<string, number>>();
  for (const w of all) {
    if (!w.orgId || !w.costCenterCode) continue;
    const freq = orgCostCenters.get(w.orgId) ?? new Map<string, number>();
    freq.set(w.costCenterCode, (freq.get(w.costCenterCode) ?? 0) + 1);
    orgCostCenters.set(w.orgId, freq);
  }

  const existingOrgs = await prisma.assetOrg.findMany({
    where: { id: { in: [...orgCostCenters.keys()] } },
    select: { id: true, manualOverride: true },
  });
  let updatedOrgsCount = 0;
  for (const org of existingOrgs) {
    if (org.manualOverride) continue;
    const freq = orgCostCenters.get(org.id);
    if (!freq) continue;
    const topCc = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (topCc) {
      await prisma.assetOrg.update({
        where: { id: org.id },
        data: { costCenterCode: topCc },
      });
      updatedOrgsCount++;
    }
  }

  // 2. Cập nhật bổ sung dữ liệu phục vụ Business Trip vào asset_employees
  const existingEmps = await prisma.assetEmployee.findMany({
    where: { id: { in: all.map((w) => w.id) } },
    select: { id: true, manualOverride: true },
  });
  const empSet = new Set(
    existingEmps.filter((e) => !e.manualOverride).map((e) => e.id)
  );

  const updates = all
    .filter((w) => empSet.has(w.id))
    .map((w) => ({
      id: w.id,
      data: {
        ...(w.employeeLevel ? { employeeLevel: w.employeeLevel } : {}),
        ...(w.directSupervisorId ? { directSupervisorId: w.directSupervisorId } : {}),
        ...(w.seniorManagerId ? { seniorManagerId: w.seniorManagerId } : {}),
        ...(w.orgManagerId ? { orgManagerId: w.orgManagerId } : {}),
        ...(w.dob ? { dob: new Date(`${w.dob.slice(0, 10)}T00:00:00Z`) } : {}),
        ...(w.mobilePhone ? { mobilePhone: w.mobilePhone } : {}),
        ...(w.idNumber ? { idNumber: w.idNumber } : {}),
      },
    }))
    .filter((u) => Object.keys(u.data).length > 0);

  for (let i = 0; i < updates.length; i += 100) {
    const batch = updates.slice(i, i + 100);
    await prisma.$transaction(
      batch.map((u) =>
        prisma.assetEmployee.update({
          where: { id: u.id },
          data: u.data,
        })
      )
    );
  }

  console.log(
    `✅ [Business Trip Workday Sync] Hoàn tất cập nhật DB:` +
    `\n   - Đã cập nhật ${updates.length} nhân sự trong asset_employees (Cấp duyệt 1, Cấp duyệt 2, Cấp bậc)` +
    `\n   - Đã cập nhật Cost Center cho ${updatedOrgsCount} đơn vị trong asset_orgs`
  );
}

main()
  .catch((err) => {
    console.error("❌ Lỗi đồng bộ Workday cho Business Trip:", err.message || err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

