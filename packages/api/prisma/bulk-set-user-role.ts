import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const HUNGNLD_EMAIL_PATTERN = "hungnld";
const BATCH_SIZE = 100;

async function main() {
  // Lấy tất cả AssetEmployee có businessEmail, đang làm việc (chưa quit)
  const employees = await prisma.assetEmployee.findMany({
    where: {
      businessEmail: { not: null },
      dateQuit: null, // chỉ nhân viên đang làm việc
    },
    select: {
      id: true,
      name: true,
      businessEmail: true,
    },
  });

  console.log(`📋 Tổng AssetEmployee có email: ${employees.length}`);

  // Lọc bỏ hungnld
  const toCreate = employees.filter(
    (e) => e.businessEmail && !e.businessEmail.toLowerCase().includes(HUNGNLD_EMAIL_PATTERN)
  );
  console.log(`📋 Sẽ tạo/upsert: ${toCreate.length} users (đã bỏ qua hungnld)`);

  let created = 0;
  let skipped = 0;

  for (let i = 0; i < toCreate.length; i += BATCH_SIZE) {
    const batch = toCreate.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (emp) => {
        const email = emp.businessEmail!.trim().toLowerCase();
        try {
          await prisma.user.upsert({
            where: { email },
            create: {
              email,
              name: emp.name || email,
              role: "USER",
            },
            update: {
              // Không thay đổi role của user đã tồn tại — chỉ tạo mới với USER
              name: emp.name || email,
            },
          });
          created++;
        } catch {
          skipped++;
        }
      })
    );

    if ((i / BATCH_SIZE) % 10 === 0) {
      console.log(`  ... đã xử lý ${Math.min(i + BATCH_SIZE, toCreate.length)}/${toCreate.length}`);
    }
  }

  console.log(`\n✅ Hoàn thành!`);
  console.log(`   Đã tạo/cập nhật: ${created} users`);
  console.log(`   Lỗi/bỏ qua:      ${skipped} users`);

  // Kiểm tra hungnld vẫn còn nguyên
  const hungnld = await prisma.user.findFirst({
    where: { email: { contains: HUNGNLD_EMAIL_PATTERN, mode: "insensitive" } },
    select: { email: true, name: true, role: true },
  });
  if (hungnld) {
    console.log(`\nℹ️  hungnld KHÔNG bị động: ${hungnld.email} | role: ${hungnld.role}`);
  }
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
