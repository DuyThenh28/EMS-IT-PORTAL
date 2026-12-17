import { prisma } from "../src/lib/prisma";

async function main() {
  console.log("==================================================");
  console.log("🚀 Bắt đầu cập nhật requiresApproval cho 2 phòng họp");
  console.log("   1. Phòng họp - Tầng 12A (room-01)");
  console.log("   2. Phòng họp lớn - Tầng 9 (room-11)");
  console.log("==================================================\n");

  // 1. Tìm kiếm 2 phòng cần cập nhật (hỗ trợ cả tìm theo ID hoặc theo Name + Floor)
  const targetRooms = await prisma.room.findMany({
    where: {
      OR: [
        { id: "room-01" },
        { id: "room-11" },
        { AND: [{ name: { equals: "Phòng họp", mode: "insensitive" } }, { floor: "12A" }] },
        { AND: [{ name: { equals: "Phòng họp lớn", mode: "insensitive" } }, { floor: "9" }] },
      ],
    },
    select: {
      id: true,
      name: true,
      floor: true,
      capacity: true,
      requiresApproval: true,
      allowTeabreak: true,
    },
  });

  console.log(`🔍 Tìm thấy ${targetRooms.length} phòng họp khớp tiêu chí:`);
  targetRooms.forEach((r) => {
    console.log(`   - [${r.id}] ${r.name} (Tầng ${r.floor}) | requiresApproval hiện tại: ${r.requiresApproval}`);
  });

  if (targetRooms.length === 0) {
    console.warn("⚠️ Không tìm thấy phòng nào khớp với 'room-01' hoặc 'room-11' trong database!");
    return;
  }

  // 2. Thực hiện cập nhật requiresApproval = true
  const targetIds = targetRooms.map((r) => r.id);
  const updateResult = await prisma.room.updateMany({
    where: {
      id: { in: targetIds },
    },
    data: {
      requiresApproval: true,
    },
  });

  console.log(`\n✅ Đã cập nhật thành công ${updateResult.count} phòng!`);

  // 3. Truy vấn lại để đối chiếu kết quả thực tế từ DB
  const updatedRooms = await prisma.room.findMany({
    where: {
      id: { in: targetIds },
    },
    select: {
      id: true,
      name: true,
      floor: true,
      capacity: true,
      requiresApproval: true,
      allowTeabreak: true,
      status: true,
      isActive: true,
    },
  });

  console.log("\n📋 Dữ liệu sau khi cập nhật trong DB:");
  console.table(updatedRooms);

  // 4. Danh sách toàn bộ phòng đang yêu cầu phê duyệt trong hệ thống
  const allApprovalRooms = await prisma.room.findMany({
    where: { requiresApproval: true },
    select: { id: true, name: true, floor: true, requiresApproval: true },
  });
  console.log(`\n📌 Tổng số phòng có requiresApproval = true: ${allApprovalRooms.length}`);
  allApprovalRooms.forEach((r) => {
    console.log(`   * [${r.id}] ${r.name} - Tầng ${r.floor}`);
  });
}

main()
  .catch((err) => {
    console.error("❌ Lỗi khi cập nhật phòng họp:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
