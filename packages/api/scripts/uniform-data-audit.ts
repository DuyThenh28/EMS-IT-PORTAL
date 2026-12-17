/**
 * KIỂM KÊ DỮ LIỆU NHÂN VIÊN — chuẩn bị cho module đồng phục.
 *
 * Chạy:  pnpm --filter @ctd/api exec ts-node --transpile-only scripts/uniform-data-audit.ts
 *
 * ⚠️ CHỈ ĐỌC. Script không ghi, không sửa, không xoá bất cứ thứ gì.
 *
 * Trả lời 10 câu hỏi định lượng ở docs/uniform/06-implementation-plan.md §4.1.
 * Con số quan trọng nhất là A7 — bao nhiêu phần trăm nhân viên có ĐỦ CẢ BA chiều
 * để tra được định mức. Nếu A7 < 80% thì dừng, quay lại bàn với HC/HR trước khi
 * triển khai tiếp: module sẽ không phục vụ được phần lớn nhân viên.
 *
 * Kết quả nên lưu vào docs/uniform/07-data-audit-result.md.
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function pct(part: number, total: number): string {
  if (total === 0) return "—";
  return `${((part / total) * 100).toFixed(1)}%`;
}

function line(label: string, value: string | number, note = ""): void {
  console.log(`  ${label.padEnd(52)} ${String(value).padStart(10)}  ${note}`);
}

function header(title: string): void {
  console.log(`\n${"─".repeat(90)}\n${title}\n${"─".repeat(90)}`);
}

async function main() {
  const now = new Date();
  console.log(`\nKIỂM KÊ DỮ LIỆU NHÂN VIÊN — ${now.toLocaleString("vi-VN")}`);
  console.log("Nguồn: asset_employees + asset_orgs (đồng bộ từ Power Automate)\n");

  // Đang làm việc = chưa có ngày nghỉ, hoặc ngày nghỉ còn ở tương lai.
  const activeWhere = { OR: [{ dateQuit: null }, { dateQuit: { gt: now } }] };

  header("A1–A6 · Độ phủ từng trường");

  const [total, active] = await Promise.all([
    prisma.assetEmployee.count(),
    prisma.assetEmployee.count({ where: activeWhere }),
  ]);
  line("A1  Tổng bản ghi nhân viên", total);
  line("A1  Đang làm việc", active, pct(active, total));

  if (active === 0) {
    console.log("\n⚠️  Không có nhân viên nào đang làm việc — chưa đồng bộ dữ liệu?");
    console.log("    Chạy đồng bộ ở màn hình /assets/sync trước khi kiểm kê.\n");
    return;
  }

  const [withGender, withOfficialDate, withEmail, withOrg] = await Promise.all([
    prisma.assetEmployee.count({ where: { AND: [activeWhere, { gender: { in: ["nam", "nu"] } }] } }),
    prisma.assetEmployee.count({ where: { AND: [activeWhere, { officialDate: { not: null } }] } }),
    prisma.assetEmployee.count({ where: { AND: [activeWhere, { businessEmail: { not: null } }] } }),
    prisma.assetEmployee.count({ where: { AND: [activeWhere, { orgStructureId: { not: null } }] } }),
  ]);

  line("A2  Có giới tính hợp lệ (nam/nu)", withGender, pct(withGender, active));
  line("A3  Có ngày chính thức (officialDate)", withOfficialDate, pct(withOfficialDate, active));
  line("A6  Có email công việc", withEmail, pct(withEmail, active));
  line("A4  Có orgStructureId", withOrg, pct(withOrg, active));

  if (withGender / active < 0.9) {
    console.log("\n  ⚠️  Thiếu giới tính đáng kể. Định mức nam/nữ khác hẳn nhau (BR-20) nên");
    console.log("      nhóm này KHÔNG tính được định mức — xem OQ-40.");
  }
  if (withOfficialDate / active < 0.9) {
    console.log("\n  ⚠️  Thiếu ngày chính thức đáng kể. Theo cấu hình mặc định nhóm này được");
    console.log("      coi là CHÍNH THỨC (OQ-33) — cần HC xác nhận, nếu sai sẽ cấp thừa/thiếu.");
  }

  header("A4–A5 · Ánh xạ khối VP / SITE (qua AssetOrg.dept)");

  // Chỉ nạp hai trường cần thiết; tập nhân viên vài nghìn bản ghi nên an toàn.
  const employees = await prisma.assetEmployee.findMany({
    where: activeWhere,
    select: { id: true, code: true, gender: true, officialDate: true, orgStructureId: true, businessUnit: true },
  });

  const orgs = await prisma.assetOrg.findMany({ select: { id: true, dept: true } });
  const orgDept = new Map(orgs.map((o) => [o.id, o.dept]));

  let vp = 0, site = 0, unmatchedOrg = 0;
  for (const emp of employees) {
    const dept = emp.orgStructureId ? orgDept.get(emp.orgStructureId) : undefined;
    if (dept === true) vp += 1;
    else if (dept === false) site += 1;
    else unmatchedOrg += 1;
  }

  line("A4  Khớp được AssetOrg", active - unmatchedOrg, pct(active - unmatchedOrg, active));
  line("A4  KHÔNG khớp org ⇒ không xác định được khối", unmatchedOrg, pct(unmatchedOrg, active));
  line("A5  Khối VP (văn phòng)", vp, pct(vp, active));
  line("A5  Khối SITE (công trường)", site, pct(site, active));

  header("A7 · ĐỦ CẢ BA CHIỀU — con số quan trọng nhất");

  let complete = 0;
  const missingCount = { gender: 0, khoi: 0, officialDate: 0 };
  for (const emp of employees) {
    const hasGender = emp.gender === "nam" || emp.gender === "nu";
    const dept = emp.orgStructureId ? orgDept.get(emp.orgStructureId) : undefined;
    const hasKhoi = dept === true || dept === false;
    // Nhóm HĐ luôn suy ra được theo cấu hình mặc định (null ⇒ CHÍNH THỨC),
    // nên chiều này không chặn. Vẫn đếm riêng để biết quy mô OQ-33.
    if (!hasGender) missingCount.gender += 1;
    if (!hasKhoi) missingCount.khoi += 1;
    if (!emp.officialDate) missingCount.officialDate += 1;
    if (hasGender && hasKhoi) complete += 1;
  }

  const a7 = complete / active;
  line("A7  Tính được định mức ngay", complete, pct(complete, active));
  line("    — thiếu giới tính", missingCount.gender, pct(missingCount.gender, active));
  line("    — không xác định được khối", missingCount.khoi, pct(missingCount.khoi, active));
  line("    — không có ngày chính thức (OQ-33)", missingCount.officialDate, pct(missingCount.officialDate, active));

  console.log("");
  if (a7 >= 0.8) {
    console.log(`  ✅ A7 = ${pct(complete, active)} — đạt ngưỡng 80%, triển khai được.`);
  } else {
    console.log(`  🔴 A7 = ${pct(complete, active)} — DƯỚI ngưỡng 80%.`);
    console.log("     Dừng lại, bàn với HC/HR trước khi đi tiếp (kế hoạch §4.1).");
    console.log("     Phương án: thêm màn hình cho HC nhập bù, chỉ cho nhóm thiếu.");
  }

  header("A8 · Pháp nhân");

  const byUnit = new Map<string, number>();
  for (const emp of employees) {
    const raw = (emp.businessUnit ?? "").trim().toLowerCase();
    const key = raw.includes("unc") || raw.includes("uni") ? "UNC (Unicons)"
      : raw.includes("ctd") || raw.includes("cot") ? "CTD (Coteccons)"
      : raw ? `khác: ${emp.businessUnit}` : "(trống)";
    byUnit.set(key, (byUnit.get(key) ?? 0) + 1);
  }
  for (const [key, count] of [...byUnit].sort((a, b) => b[1] - a[1])) {
    line(`A8  ${key}`, count, pct(count, active));
  }
  if ((byUnit.get("UNC (Unicons)") ?? 0) > 0) {
    console.log("\n  ⚠️  Có nhân viên Unicons nhưng bảng định mức của HC không có dòng riêng —");
    console.log("      xem OQ-37 (câu hỏi Q5 gửi HC).");
  }

  header("A9 · Nhóm tiền tố mã nhân viên");

  const byPrefix = new Map<string, { total: number; gender: number; official: number; email: number }>();
  for (const emp of employees) {
    const code = emp.code ?? emp.id;
    const prefix = /^\d+$/.test(code) ? "số thuần (mã cũ)" : (code.match(/^[A-Za-z]+/)?.[0] ?? "khác");
    const bucket = byPrefix.get(prefix) ?? { total: 0, gender: 0, official: 0, email: 0 };
    bucket.total += 1;
    if (emp.gender === "nam" || emp.gender === "nu") bucket.gender += 1;
    if (emp.officialDate) bucket.official += 1;
    byPrefix.set(prefix, bucket);
  }
  console.log("  Nhóm".padEnd(30) + "Số người".padStart(10) + "Có giới tính".padStart(14) + "Có ngày CT".padStart(14));
  for (const [prefix, b] of [...byPrefix].sort((a, b) => b[1].total - a[1].total)) {
    console.log(
      `  ${prefix.padEnd(28)}${String(b.total).padStart(10)}${pct(b.gender, b.total).padStart(14)}${pct(b.official, b.total).padStart(14)}`,
    );
  }

  header("A10 · Nghi trùng người (bài toán mã cũ ↔ mã mới)");

  const [dupEmail, dupIdNumber] = await Promise.all([
    prisma.assetEmployee.groupBy({
      by: ["businessEmail"],
      where: { AND: [activeWhere, { businessEmail: { not: null } }] },
      _count: { _all: true },
      having: { businessEmail: { _count: { gt: 1 } } },
    }),
    prisma.assetEmployee.groupBy({
      by: ["idNumber"],
      where: { AND: [activeWhere, { idNumber: { not: null } }] },
      _count: { _all: true },
      having: { idNumber: { _count: { gt: 1 } } },
    }),
  ]);

  line("A10 Email trùng ở nhiều bản ghi", dupEmail.length);
  line("A10 CCCD/CMND trùng ở nhiều bản ghi", dupIdNumber.length);
  if (dupEmail.length > 0 || dupIdNumber.length > 0) {
    console.log("\n  ⚠️  asset_employees khoá theo mã PA nên một người đổi định dạng mã sẽ sinh");
    console.log("      bản ghi mới (04-employee-data-source.md §4). Định mức bị chia đôi ⇒ cấp thiếu.");
    console.log("      Bảng uniform_employee_aliases dùng để nối lại — xử lý ở màn hình U-10.");
  }

  header("Tóm tắt");
  console.log(`  Đang làm việc:            ${active}`);
  console.log(`  Tính được định mức ngay:  ${complete} (${pct(complete, active)})`);
  console.log(`  Cần bổ sung dữ liệu:      ${active - complete}`);
  console.log("\n  Bước tiếp theo: lưu kết quả này vào docs/uniform/07-data-audit-result.md");
  console.log("  và đối chiếu mẫu 30 người `officialDate` với HR (rủi ro R1).\n");
}

main()
  .catch((err) => {
    console.error("❌ Kiểm kê thất bại:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
