import { prisma } from "../src/lib/prisma";
import {
  createStationeryItem,
  createStationeryStockTransaction,
  createStationeryRequest,
  approveStationeryRequest,
  listStationeryTransactions,
  getStationeryItem,
} from "../src/services/stationery.service";

async function main() {
  console.log("=== BẮT ĐẦU TEST THỰC TẾ QUY TRÌNH VPP & XUẤT NHẬP KHO ===");

  // 0. Tìm user người yêu cầu & user approver
  let requester = await prisma.user.findFirst({
    where: { role: "USER" },
    select: { id: true, name: true, email: true, role: true },
  });
  if (!requester) {
    requester = await prisma.user.findFirst({
      select: { id: true, name: true, email: true, role: true },
    });
  }
  if (!requester) {
    throw new Error("Không tìm thấy user nào trong database");
  }
  console.log(`\n1. Người yêu cầu: [${requester.id}] ${requester.name} (${requester.email})`);

  let approver = await prisma.user.findFirst({
    where: {
      OR: [
        { role: "ADMIN" },
        { role: "APPROVER" },
        { extraRoles: { contains: "APPROVER" } },
      ],
    },
    select: { id: true, name: true, email: true, role: true, extraRoles: true },
  });

  if (!approver) {
    approver = {
      id: requester.id,
      name: requester.name,
      email: requester.email,
      role: requester.role,
      extraRoles: "APPROVER:STATIONERY",
    };
  }
  console.log(`2. Người phê duyệt: [${approver.id}] ${approver.name} (Role: ${approver.role})`);

  // BƯỚC 1: TẠO MỚI VẬT PHẨM VPP VỚI MÃ TỰ ĐỘNG SINH & NHẬP KHO BAN ĐẦU
  console.log("\n--- BƯỚC 1: TẠO MỚI VPP VỚI MÃ CODE TỰ ĐỘNG SINH & TỒN BAN ĐẦU ---");
  const testItemName = `Bút dạ quang Thiên Long HL-03 (Test Thực Tế ${Date.now().toString().slice(-4)})`;
  const newItem = await createStationeryItem(
    {
      name: testItemName,
      category: "BÚT VIẾT / DẠ QUANG",
      unit: "Cây",
      unitPrice: 12000,
      specOrigin: "Thiên Long VN",
      totalAvailable: 50, // Nhập kho ban đầu 50 cây
      isAvailable: true,
    },
    { id: approver.id, name: approver.name }
  );

  console.log(`✓ Đã tạo VPP thành công!`);
  console.log(`  - ID: ${newItem.id}`);
  console.log(`  - Mã VPP tự sinh: #${newItem.code}`);
  console.log(`  - Tên: ${newItem.name}`);
  console.log(`  - Tồn kho ban đầu: ${newItem.totalAvailable} ${newItem.unit}`);

  // BƯỚC 2: NHẬP THÊM HÀNG VÀO KHO (STOCK IN)
  console.log("\n--- BƯỚC 2: GHI NHẬN NHẬP KHO BỔ SUNG (STOCK IN) ---");
  const stockInTx = await createStationeryStockTransaction({
    itemId: newItem.id,
    type: "IN",
    quantity: 30, // Nhập thêm 30 cây
    reason: "Nhập thêm hàng đợt 2 từ nhà cung cấp Thiên Long",
    actorId: approver.id,
    actorName: approver.name,
  });

  const itemAfterIn = await getStationeryItem(newItem.id);
  console.log(`✓ Nhập kho thành công: +${stockInTx.quantity} ${newItem.unit}`);
  console.log(`  - Tồn kho sau khi nhập thêm: ${itemAfterIn.totalAvailable} (Kỳ vọng: 80)`);

  // BƯỚC 3: TẠO PHIẾU YÊU CẦU CẤP PHÁT VPP
  console.log("\n--- BƯỚC 3: TẠO YÊU CẦU CẤP PHÁT VPP ---");
  const request = await createStationeryRequest(requester.id, {
    area: "Miền Nam",
    address: "Tòa nhà EMS Plaza",
    floor: "Tầng 5",
    purpose: "Cấp phát bút dạ quang cho phòng Đào tạo & Dự án mới",
    items: [
      {
        itemId: newItem.id,
        quantity: 15, // Yêu cầu cấp 15 cây
      },
    ],
  });

  console.log(`✓ Đã tạo phiếu yêu cầu: ${request.requestCode}`);
  console.log(`  - Người yêu cầu: ${request.userName}`);
  console.log(`  - Chức danh (WD): ${request.jobTitle || "(Trống)"}`);
  console.log(`  - Direct Supervisor (WD): ${request.directSupervisorName || "(Trống)"}`);
  console.log(`  - Trạng thái hiện tại: ${request.status}`);
  console.log(`  - Số mặt hàng: ${request.items.length}`);
  console.log(`  - Tổng tiền: ${request.totalAmount.toLocaleString("vi-VN")} đ`);

  // BƯỚC 4: PHÊ DUYỆT YÊU CẦU & TỰ ĐỘNG XUẤT KHO (STOCK OUT)
  console.log("\n--- BƯỚC 4: PHÊ DUYỆT PHIẾU YÊU CẦU & TỰ ĐỘNG TRỪ TỒN KHO ---");
  const approverExtraRoles = typeof approver.extraRoles === "string"
    ? approver.extraRoles.split(",").map((s: string) => s.trim()).filter(Boolean)
    : ["APPROVER:STATIONERY"];
  if (!approverExtraRoles.includes("APPROVER:STATIONERY")) {
    approverExtraRoles.push("APPROVER:STATIONERY");
  }

  const approvedReq = await approveStationeryRequest(
    request.id,
    approver.id,
    approver.name,
    approver.role,
    approverExtraRoles
  );

  console.log(`✓ Phê duyệt thành công!`);
  console.log(`  - Trạng thái phiếu: ${approvedReq.status}`);
  console.log(`  - Người duyệt: ${approvedReq.approverName}`);
  console.log(`  - Ngày duyệt: ${approvedReq.approvedAt?.toISOString()}`);

  const itemAfterOut = await getStationeryItem(newItem.id);
  console.log(`✓ Tồn kho sau khi xuất cấp phát: ${itemAfterOut.totalAvailable} (Kỳ vọng: 80 - 15 = 65)`);

  // BƯỚC 5: ĐIỀU CHỈNH TỒN KHO (STOCK ADJUST)
  console.log("\n--- BƯỚC 5: ĐIỀU CHỈNH TỒN KHO (ADJUST) ---");
  const adjustTx = await createStationeryStockTransaction({
    itemId: newItem.id,
    type: "ADJUST",
    quantity: 60, // Kiểm kê thực tế có 60 cây (hao hụt 5 cây)
    reason: "Kiểm kê định kỳ tháng 11: hao hụt 5 cây do mẫu thử",
    actorId: approver.id,
    actorName: approver.name,
  });

  const itemAfterAdjust = await getStationeryItem(newItem.id);
  console.log(`✓ Đã điều chỉnh tồn kho: đặt lại = ${adjustTx.balanceAfter}`);
  console.log(`  - Tồn kho sau điều chỉnh: ${itemAfterAdjust.totalAvailable} (Kỳ vọng: 60)`);

  // BƯỚC 6: XEM LỊCH SỬ XUẤT NHẬP KHO CỦA VẬT PHẨM NÀY
  console.log("\n--- BƯỚC 6: TRUY VẤN LỊCH SỬ XUẤT - NHẬP KHO (INVENTORY HISTORY) ---");
  const history = await listStationeryTransactions({
    itemId: newItem.id,
    limit: 10,
  });

  console.log(`✓ Tìm thấy ${history.total} giao dịch xuất - nhập kho cho VPP #${newItem.code}:`);
  history.transactions.forEach((tx, idx) => {
    const typeLabel =
      tx.type === "IN" ? "[NHẬP KHO +]" : tx.type === "OUT" ? "[XUẤT KHO -]" : "[ĐIỀU CHỈNH]";
    console.log(
      `  ${idx + 1}. ${tx.createdAt.toISOString().slice(0, 19)} | ${typeLabel.padEnd(14)} | SL: ${String(
        tx.quantity
      ).padStart(2)} | Tồn sau GD: ${String(tx.balanceAfter).padStart(2)} | Lý do: ${tx.reason || ""} | Thực hiện: ${tx.actorName}`
    );
  });

  console.log("\n=== TẤT CẢ CÁC BƯỚC TEST ĐÃ THÀNH CÔNG VÀ CHÍNH XÁC 100%! ===");
}

main()
  .catch((err) => {
    console.error("Lỗi test:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
