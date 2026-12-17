import { prisma } from "../src/lib/prisma";

async function main() {
  console.log("==================================================");
  console.log("🚀 Bắt đầu cập nhật allowTeabreak cho phòng họp");
  console.log("==================================================\n");

  // 1. Cập nhật toàn bộ các phòng thành allowTeabreak = false
  const resetResult = await prisma.room.updateMany({
    data: {
      allowTeabreak: false,
    },
  });
  console.log(`✅ Đã reset allowTeabreak = false cho ${resetResult.count} phòng.`);

  // 2. Tìm đích danh phòng 'Phòng họp - Tầng 12A' (hoặc name chứa Tầng 12A, hoặc name 'Phòng họp' và floor '12A', hoặc id 'room-01' / 'room12a')
  const targetRooms = await prisma.room.findMany({
    where: {
      OR: [
        { name: { contains: "12A", mode: "insensitive" } },
        { name: { equals: "Phòng họp - Tầng 12A", mode: "insensitive" } },
        { AND: [{ name: { equals: "Phòng họp", mode: "insensitive" } }, { floor: "12A" }] },
        { id: "room-01" },
        { id: "room12a" },
      ],
    },
    select: {
      id: true,
      name: true,
      floor: true,
      allowTeabreak: true,
      requiresApproval: true,
    },
  });

  console.log(`🔍 Tìm thấy ${targetRooms.length} phòng khớp tiêu chí 'Phòng họp - Tầng 12A':`);
  console.table(targetRooms);

  if (targetRooms.length > 0) {
    const targetIds = targetRooms.map((r) => r.id);
    const updateResult = await prisma.room.updateMany({
      where: { id: { in: targetIds } },
      data: { allowTeabreak: true },
    });
    console.log(`✅ Đã cập nhật allowTeabreak = true cho ${updateResult.count} phòng.`);
  } else {
    console.warn("⚠️ Không tìm thấy phòng khớp với tiêu chí 'Phòng họp - Tầng 12A'.");
  }

  // 3. Hiển thị danh sách tất cả các phòng và trạng thái allowTeabreak
  const allRooms = await prisma.room.findMany({
    select: {
      id: true,
      name: true,
      floor: true,
      allowTeabreak: true,
      requiresApproval: true,
    },
    orderBy: [{ floor: "asc" }, { name: "asc" }],
  });
  console.log("\n📋 Danh sách tất cả các phòng sau khi cập nhật:");
  console.table(allRooms);
}

main()
  .catch((err) => {
    console.error("❌ Lỗi khi cập nhật phòng:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
