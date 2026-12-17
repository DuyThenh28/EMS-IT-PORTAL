#!/usr/bin/env node
// Kiem tra mat khau cua 1 user (khong sua gi trong DB).
// Chay ben trong container api (co san @prisma/client + bcryptjs):
//   docker compose cp scripts/check-user-password.cjs api:/tmp/check-user-password.cjs
//   docker compose exec api node /tmp/check-user-password.cjs <email> <password>
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const email = process.argv[2] || "admin@coteccons.vn";
const password = process.argv[3] || "admin123456";

const prisma = new PrismaClient();
(async () => {
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user) {
    console.log(`KHONG TIM THAY user: ${email}`);
    return;
  }
  console.log(`User: ${user.email} | role: ${user.role} | hasPassword: ${!!user.passwordHash}`);
  if (!user.passwordHash) {
    console.log("User nay CHUA co mat khau nao duoc set (passwordHash rong).");
    return;
  }
  const ok = await bcrypt.compare(password, user.passwordHash);
  console.log(`So khop voi mat khau da nhap: ${ok}`);
})()
  .catch((err) => {
    console.error("Loi:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
