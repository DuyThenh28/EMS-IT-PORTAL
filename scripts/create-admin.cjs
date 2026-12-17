let bcrypt;
try {
  bcrypt = require("bcryptjs");
} catch {
  bcrypt = require("../packages/api/node_modules/bcryptjs");
}

let PrismaClient;
try {
  PrismaClient = require("@prisma/client").PrismaClient;
} catch {
  PrismaClient = require("../packages/api/node_modules/@prisma/client").PrismaClient;
}

const fs = require("fs");
const path = require("path");

const secretPath = path.resolve(__dirname, "../secrets/postgres_password.txt");
const pgPass = fs.existsSync(secretPath)
  ? fs.readFileSync(secretPath, "utf8").trim()
  : "br_dev_password";

const dbUrl = `postgresql://ems_app:${pgPass}@127.0.0.1:5433/ems_db?sslmode=disable`;
process.env.DATABASE_URL = dbUrl;
process.env.DIRECT_DATABASE_URL = dbUrl;

const prisma = new PrismaClient();

async function main() {
  const email = "admin@coteccons.vn";
  const rawPassword = "admin123456";

  console.log(`Generating bcrypt hash for password...`);
  const passwordHash = await bcrypt.hash(rawPassword, 12);

  // Check if department exists
  let dept = await prisma.department.findFirst({
    where: { OR: [{ slug: "it-dept" }, { displayName: { contains: "CNTT" } }] },
  });
  if (!dept) {
    dept = await prisma.department.findFirst();
  }

  console.log(`Upserting admin user: ${email}...`);
  const user = await prisma.user.upsert({
    where: { email },
    update: {
      name: "Admin Coteccons",
      role: "ADMIN",
      extraRoles: "IT,AGENT,DEPT_ADMIN,SECURITY",
      passwordHash: passwordHash,
      forceLogout: false,
      ...(dept ? { departmentId: dept.id } : {}),
    },
    create: {
      email,
      name: "Admin Coteccons",
      role: "ADMIN",
      extraRoles: "IT,AGENT,DEPT_ADMIN,SECURITY",
      passwordHash: passwordHash,
      forceLogout: false,
      departmentId: dept ? dept.id : null,
    },
  });

  const isValid = await bcrypt.compare(rawPassword, user.passwordHash);
  console.log(`✅ Thành công!`);
  console.log(`   - ID: ${user.id}`);
  console.log(`   - Email: ${user.email}`);
  console.log(`   - Name: ${user.name}`);
  console.log(`   - Role: ${user.role}`);
  console.log(`   - Password Hash: ${user.passwordHash.substring(0, 15)}...`);
  console.log(`   - Test bcrypt.compare with 'admin123456': ${isValid}`);
}

main()
  .catch((err) => {
    console.error("❌ Lỗi:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
