/**
 * Seed 30 random test users vào DB để test tính năng Head of Department.
 * Mỗi user random sẽ được gán vào Phòng CNTT.
 * Một số user được đánh dấu isDeptHead = true.
 *
 * Run: npx dotenv -e .env -- tsx prisma/seed-test-users.ts
 * hoặc: DATABASE_URL=... npx tsx prisma/seed-test-users.ts
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const VI_FIRST_NAMES = [
  "Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Huỳnh", "Phan", "Vũ", "Võ", "Đặng",
  "Bùi", "Đỗ", "Hồ", "Ngô", "Dương", "Lý", "Đinh", "Thái", "Tạ", "Mai",
];
const VI_MIDDLE_NAMES = [
  "Văn", "Thị", "Minh", "Quốc", "Thanh", "Ngọc", "Hữu", "Đức", "Kim", "Thành",
];
const VI_LAST_NAMES = [
  "An", "Bảo", "Cường", "Dũng", "Giang", "Hải", "Khánh", "Linh", "Nam", "Phúc",
  "Quang", "Sơn", "Thắng", "Tuấn", "Uy", "Vinh", "Xuân", "Yến", "Hưng", "Tùng",
  "Trung", "Bình", "Hòa", "Tâm", "Lộc", "Duyên", "Hương", "Lan", "Nhung", "Thủy",
];

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

async function main() {
  // Tìm dept Phòng CNTT
  const dept = await prisma.department.findFirst({
    where: { displayName: { contains: "CNTT", mode: "insensitive" } },
  });

  if (!dept) {
    console.error("❌ Không tìm thấy Phòng CNTT. Chạy seed departments trước.");
    process.exit(1);
  }
  console.log(`✅ Phòng CNTT ID: ${dept.id} - ${dept.displayName}`);

  const DOMAINS = ["coteccons.vn", "unicons.vn"];
  const roles = ["USER", "USER", "USER", "USER", "AGENT"] as const; // 80% USER, 20% AGENT

  let created = 0;
  let skipped = 0;

  for (let i = 1; i <= 30; i++) {
    const firstName = pick(VI_FIRST_NAMES);
    const middleName = pick(VI_MIDDLE_NAMES);
    const lastName = pick(VI_LAST_NAMES);
    const fullName = `${firstName} ${middleName} ${lastName}`;
    const emailCode = `testuser${String(i).padStart(2, "0")}`;
    const domain = pick(DOMAINS);
    const email = `${emailCode}@${domain}`;
    const role = pick(roles);

    // User 1 và 2 sẽ là isDeptHead = true để test
    const isDeptHead = i <= 2;

    try {
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) {
        // Cập nhật isDeptHead nếu cần
        await prisma.user.update({
          where: { email },
          data: { name: fullName, role, isDeptHead, departmentId: dept.id },
        });
        console.log(`🔄 Updated: ${email} (${fullName}) [isDeptHead=${isDeptHead}]`);
        skipped++;
      } else {
        await prisma.user.create({
          data: {
            email,
            name: fullName,
            role,
            departmentId: dept.id,
            isDeptHead,
          },
        });
        console.log(`✅ Created: ${email} (${fullName}) [isDeptHead=${isDeptHead}]`);
        created++;
      }
    } catch (err) {
      console.error(`❌ Lỗi tạo user ${email}:`, err);
    }
  }

  console.log(`\n🎉 Hoàn tất! Created: ${created}, Updated: ${skipped}`);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
