import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const rooms = await prisma.room.findMany({
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });

  console.table(rooms.map(r => ({
    id: r.id,
    name: r.name,
    floor: r.floor,
    cap: r.capacity,
    type: r.roomType,
    reqApp: r.requiresApproval,
    active: r.isActive,
    status: r.status,
  })));
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
