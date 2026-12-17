import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
async function main() {
  await prisma.$executeRawUnsafe(`DROP INDEX IF EXISTS "Request_dedupeKey_key" CASCADE;`);
  console.log("Successfully checked and dropped index if it existed!");
}
main()
  .catch(console.error)
  .finally(async () => {
    await prisma.$disconnect();
  });
