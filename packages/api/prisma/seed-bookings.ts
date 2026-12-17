import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function randomInt(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

async function main() {
  const rooms = await prisma.room.findMany();
  const user = await prisma.user.findFirst({
    where: { email: "admin@coteccons.vn" },
  });

  if (!user) {
    console.error("Admin user not found. Cannot seed bookings.");
    process.exit(1);
  }
  if (rooms.length === 0) {
    console.error("No rooms found. Cannot seed bookings.");
    process.exit(1);
  }

  async function seed(target: number, fixedDay?: number) {
    console.log(`Seeding ${target} bookings for ${fixedDay ? `Sept ${fixedDay}` : 'Sept 17-30'}...`);
    let createdCount = 0;
    let attempts = 0;

    while (createdCount < target && attempts < target * 20) {
      attempts++;

      const day = fixedDay || randomInt(17, 30);
      const startHour = randomInt(6, 20);
      const duration = randomInt(0.5, 4);
      const room = rooms[randomInt(0, rooms.length - 1)];

      const year = 2026;
      const month = 8;
      
      const startHourInt = Math.floor(startHour);
      const startMin = Math.floor((startHour % 1) * 60);
      
      const endTotalHours = startHour + duration;
      const endHourInt = Math.floor(endTotalHours);
      const endMin = Math.floor((endTotalHours % 1) * 60);

      const startTime = new Date(year, month, day, startHourInt, startMin, 0);
      const endTime = new Date(year, month, day, endHourInt, endMin, 0);

      // Skip weekends check removed to allow Sunday bookings (Sept 20)

      try {
        await prisma.booking.create({
          data: {
            title: `Họp phòng ${room.name}`,
            purpose: "Thảo luận",
            attendeesNumber: randomInt(3, room.capacity || 10),
            status: "APPROVED",
            startTime,
            endTime,
            roomId: room.id,
            createdById: user!.id,
            departmentId: user!.departmentId,
          },
        });
        createdCount++;
        process.stdout.write(".");
      } catch (e: any) {
        // Ignored, likely overlap
      }
    }
    console.log(`\n✅ Created ${createdCount} bookings.`);
  }

  // await seed(30);
  // await seed(15, 17);
  // await seed(25, 18);
  await seed(30, 20);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
