#!/usr/bin/env node
// Set (hoac doi) mat khau cho 1 user. Mac dinh: admin@coteccons.vn / admin123456.
// Dung: node sup.cjs [email] [password]
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const email = (process.argv[2] || "admin@coteccons.vn").trim().toLowerCase();
const password = process.argv[3] || "admin123456";

const prisma = new PrismaClient();
(async () => {
  const hash = await bcrypt.hash(password, 12);
  const user = await prisma.user.update({
    where: { email },
    data: { passwordHash: hash },
  });
  console.log(`Da set mat khau cho: ${user.email} (role: ${user.role})`);
})()
  .catch((err) => {
    console.error("Loi:", err.message || err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
