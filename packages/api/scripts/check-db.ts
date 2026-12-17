import { prisma } from "../src/lib/prisma";

async function check() {
  const users = await prisma.user.findMany({ take: 5, select: { id: true, email: true, role: true, departmentId: true } });
  console.log("Users:", users);

  const catalogItems = await prisma.serviceCatalogItem.findMany({ take: 5, select: { id: true, name: true, category: true } });
  console.log("Catalog Items:", catalogItems);

  const depts = await prisma.department.findMany({ take: 5, select: { id: true, slug: true, displayName: true } });
  console.log("Depts:", depts);
}

check().catch(console.error).finally(() => prisma.$disconnect());
