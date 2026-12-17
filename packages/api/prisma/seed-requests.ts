import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const dept = await prisma.department.findFirst({ where: { id: "dept-it-001" } });
  const admin = await prisma.user.findFirst({ where: { email: "admin@coteccons.vn" } });
  
  if (!dept || !admin) {
    console.error("Missing dept or admin user. Run db:seed first.");
    return;
  }

  const statuses = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"];
  const priorities = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
  const categories = ["Hardware", "Software", "Network", "Access"];

  const requests = Array.from({ length: 50 }).map((_, i) => ({
    title: `Yêu cầu tự động số ${i + 1}`,
    description: `Nội dung yêu cầu tự động số ${i + 1}`,
    category: categories[Math.floor(Math.random() * categories.length)],
    priority: priorities[Math.floor(Math.random() * priorities.length)],
    status: statuses[Math.floor(Math.random() * statuses.length)],
    departmentId: dept.id,
    requesterId: admin.id,
    createdAt: new Date(Date.now() - Math.floor(Math.random() * 30) * 24 * 60 * 60 * 1000), // Random in last 30 days
  }));

  await prisma.request.createMany({
    data: requests,
  });

  console.log("✅ Seed 50 requests thành công!");
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
