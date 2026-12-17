const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const CATEGORIES = ["Hardware", "WorkDay", "Application", "Connection", "Office Software", "User account & Group", "License", "Others"];

async function main() {
  const adminUser = await prisma.user.findFirst({
    where: { role: "ADMIN" }
  });

  if (!adminUser) {
    console.error("No admin user found to use as requester.");
    process.exit(1);
  }

  const dept = await prisma.department.findFirst();

  const requests = [];
  for (let i = 0; i < 50; i++) {
    const category = CATEGORIES[i % CATEGORIES.length];
    requests.push({
      title: `Test Request ${i + 1} - ${category}`,
      description: `Description for test request ${i + 1} in category ${category}`,
      status: "OPEN",
      priority: "MEDIUM",
      category: category,
      source: "PORTAL",
      requesterId: adminUser.id,
      departmentId: dept ? dept.id : null,
    });
  }

  const result = await prisma.request.createMany({
    data: requests
  });

  console.log(`Created ${result.count} requests successfully!`);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
