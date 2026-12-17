import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  console.log("⏳ Clearing all data from the database...");

  // Query all tables in the public schema except the migrations table
  const tables: Array<{ tablename: string }> = await prisma.$queryRawUnsafe(`
    SELECT tablename FROM pg_tables 
    WHERE schemaname = 'public' 
      AND tablename != '_prisma_migrations'
  `);

  if (tables.length > 0) {
    console.log(`Found ${tables.length} tables to truncate.`);
    // Wrap table names in double quotes to handle case-sensitivity
    const tableNames = tables.map((t) => `"${t.tablename}"`).join(", ");
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tableNames} CASCADE`);
    console.log("✅ All tables truncated successfully!");
  } else {
    console.log("No tables found to truncate.");
  }

  // Re-seed the default administrator
  console.log("⏳ Re-seeding default admin user with password...");
  const hash = await bcrypt.hash("admin123456", 12);
  const admin = await prisma.user.upsert({
    where: { email: "admin@coteccons.vn" },
    update: {
      name: "Admin Coteccons.vn",
      passwordHash: hash,
    },
    create: {
      email: "admin@coteccons.vn",
      name: "Admin Coteccons.vn",
      role: "ADMIN",
      passwordHash: hash,
    },
  });

  console.log(`✅ Admin user re-seeded: ${admin.email} (password configured)`);
  console.log("🎉 Database cleared and initialized successfully!");
}

main()
  .catch((error) => {
    console.error("❌ Error clearing database:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
