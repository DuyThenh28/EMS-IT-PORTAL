import { PrismaClient } from "@prisma/client";
import { compare } from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  try {
    const admin = await prisma.user.findUnique({
      where: { email: "admin@coteccons.vn" },
    });
    console.log("=== CHECK ADMIN PASSWORD ===");
    console.log("Email:", admin?.email);
    console.log("Role:", admin?.role);
    console.log("Has passwordHash:", Boolean(admin?.passwordHash));
    if (admin?.passwordHash) {
      console.log("Password hash starts with:", admin.passwordHash.slice(0, 10));
      const testAdmin123456 = await compare("admin123456", admin.passwordHash);
      console.log("Match 'admin123456'?:", testAdmin123456);
      const testAdmin = await compare("admin", admin.passwordHash);
      console.log("Match 'admin'?:", testAdmin);
    }
  } catch (err) {
    console.error("Error:", err);
  } finally {
    await prisma.$disconnect();
  }
}

main();
