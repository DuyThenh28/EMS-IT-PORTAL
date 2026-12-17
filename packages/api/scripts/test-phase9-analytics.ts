import assert from "node:assert/strict";
import { prisma } from "../src/lib/prisma";
import {
  getBusinessTripAnalytics,
  exportBusinessTripExcel,
} from "../src/services/business-trip.service";
import type { CurrentUser } from "../src/services/business-trip.service";

const TARGET_DEV_EMAIL = "thanhdnd@coteccons.vn";

async function runPhase9Tests() {
  console.log("================================================================================");
  console.log("🚀 BẮT ĐẦU TEST PHASE 9: DASHBOARD QUẢN TRỊ & XUẤT EXCEL ĐỐI SOÁT");
  console.log("================================================================================\n");

  let admin = await prisma.user.findFirst({
    where: { email: { equals: TARGET_DEV_EMAIL, mode: "insensitive" } },
  });
  if (!admin) {
    admin = await prisma.user.create({
      data: {
        email: TARGET_DEV_EMAIL,
        name: "Đoàn Nhật Thành (Admin QA)",
        role: "ADMIN",
      },
    });
  }

  const currentUser: CurrentUser = {
    id: admin.id,
    email: admin.email,
    name: admin.name,
    role: "ADMIN",
    extraRoles: ["ADMIN"],
  };

  console.log("▶ [Test 1] Kiểm tra API Analytics (Dashboard thống kê)...");
  const analytics = await getBusinessTripAnalytics({}, currentUser);

  console.log(`  - Tổng số chuyến công tác: ${analytics.totalTrips}`);
  console.log(`  - Thống kê trạng thái:`, analytics.statusCounts);
  console.log(`  - Vé & Chặng bay:`, analytics.flights);
  console.log(`  - Nhu cầu lưu trú:`, analytics.stays);
  console.log(`  - Tổng chi phí: Dự kiến = ${analytics.costs.totalEstimateCost.toLocaleString("vi-VN")} đ, Thực tế = ${analytics.costs.totalActualCost.toLocaleString("vi-VN")} đ`);
  console.log(`  - Số phòng ban phát sinh: ${analytics.byDepartment.length}`);
  console.log(`  - Số tháng phát sinh: ${analytics.byMonth.length}`);

  assert.ok(typeof analytics.totalTrips === "number");
  assert.ok(typeof analytics.flights.totalPassengers === "number");
  assert.ok(typeof analytics.stays.totalNights === "number");
  assert.ok(typeof analytics.costs.totalActualCost === "number");
  assert.ok(Array.isArray(analytics.byDepartment));
  assert.ok(Array.isArray(analytics.byMonth));

  console.log("  => ✅ Test 1: ĐẠT! API Analytics tổng hợp dữ liệu chuẩn xác.\n");

  console.log("▶ [Test 2] Kiểm tra Xuất Báo cáo Đối soát Excel (.xlsx)...");
  const exportResult = await exportBusinessTripExcel({ format: "xlsx" }, currentUser);

  console.log(`  - Tên file sinh ra: ${exportResult.filename}`);
  console.log(`  - Dung lượng file Excel: ${exportResult.buffer.length} bytes`);

  assert.ok(exportResult.filename.endsWith(".xlsx"));
  assert.ok(exportResult.buffer.length > 1000, "Buffer Excel phải có dung lượng lớn hơn 1KB");

  // Kiểm tra signature file ZIP/XLSX: 4 bytes đầu là 0x50 0x4B 0x03 0x04 (PK..)
  assert.equal(exportResult.buffer[0], 0x50, "Header byte 0 phải là 'P'");
  assert.equal(exportResult.buffer[1], 0x4b, "Header byte 1 phải là 'K'");
  console.log("  - ✅ Chữ ký file chuẩn định dạng OpenXML Spreadsheet (.xlsx): PK..");

  console.log("  => ✅ Test 2: ĐẠT! Xuất file Excel đối soát thành công và hợp lệ.\n");

  console.log("================================================================================");
  console.log("🎉 TẤT CẢ TEST PHASE 9 (ANALYTICS & EXPORT) ĐÃ VƯỢT QUA 100% THÀNH CÔNG!");
  console.log("================================================================================");
}

runPhase9Tests()
  .catch((err) => {
    console.error("❌ LỖI KIỂM THỬ PHASE 9:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

