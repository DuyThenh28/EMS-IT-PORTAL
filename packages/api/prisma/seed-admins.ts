import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const email = 'admin@coteccons.vn';
  const hashedPassword = await bcrypt.hash('admin123456', 10);
  
  const user = await prisma.user.upsert({
    where: { email },
    update: { passwordHash: hashedPassword, role: 'ADMIN' },
    create: {
      email,
      name: 'Admin',
      passwordHash: hashedPassword,
      role: 'ADMIN',
    },
  });
  console.log('Upserted user:', user.email);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
