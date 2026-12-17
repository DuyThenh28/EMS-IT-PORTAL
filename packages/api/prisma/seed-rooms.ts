import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

/**
 * Sample meeting rooms for the booking module.
 * Run: pnpm --filter @ctd/api exec ts-node --project tsconfig.seed.json prisma/seed-rooms.ts
 * Idempotent — safe to re-run (upsert by fixed id).
 */
const ROOMS = [
  { id: "room-01", name: "Phòng lớn", floor: "12A", capacity: 50, roomType: "VIP", area: 30, location: "Ho Chi Minh City", amenities: ["Audio-Visual Equipment", "Catering Services (if available)", "Electrical Outlets"], allowTeabreak: true, requiresApproval: true },
  { id: "room-02", name: "Phòng lớn VPHN", floor: null, capacity: 20, roomType: "Normal", area: null, location: "Hanoi", amenities: ["Video Conferencing Facilities"], allowTeabreak: false, requiresApproval: false },
  { id: "room-03", name: "Phòng 01", floor: "M", capacity: 10, roomType: "Normal", area: 22, location: "Ho Chi Minh City", amenities: ["Electrical Outlets", "Projector and Screen"], allowTeabreak: false, requiresApproval: false },
  { id: "room-04", name: "Phòng 02", floor: "M", capacity: 11, roomType: "Normal", area: 22, location: "Ho Chi Minh City", amenities: ["Electrical Outlets", "Projector and Screen"], allowTeabreak: false, requiresApproval: false },
  { id: "room-05", name: "Phòng 03", floor: "M", capacity: 20, roomType: "Normal", area: 55, location: "Ho Chi Minh City", amenities: ["Audio-Visual Equipment", "Electrical Outlets", "Projector and Screen", "Video Conferencing Facilities"], allowTeabreak: false, requiresApproval: false },
  { id: "room-06", name: "Phòng 04", floor: "M", capacity: 9, roomType: "Normal", area: 25, location: "Ho Chi Minh City", amenities: ["Electrical Outlets", "Projector and Screen", "Video Conferencing Facilities"], allowTeabreak: false, requiresApproval: false },
  { id: "room-07", name: "Phòng B", floor: "9", capacity: 25, roomType: "Normal", area: 25, location: "Ho Chi Minh City", amenities: ["Audio-Visual Equipment", "Electrical Outlets", "Projector and Screen", "Video Conferencing Facilities", "Whiteboard or Flipchart"], allowTeabreak: false, requiresApproval: false },
  { id: "room-08", name: "Phòng C", floor: "9", capacity: 20, roomType: "Normal", area: 20, location: "Ho Chi Minh City", amenities: ["Audio-Visual Equipment", "Electrical Outlets", "Projector and Screen", "Video Conferencing Facilities"], allowTeabreak: false, requiresApproval: false },
  { id: "room-09", name: "Phòng D", floor: "9", capacity: 25, roomType: "Normal", area: 25, location: "Ho Chi Minh City", amenities: ["Audio-Visual Equipment", "Electrical Outlets", "Projector and Screen", "Video Conferencing Facilities"], allowTeabreak: false, requiresApproval: false },
  { id: "room-10", name: "Phòng 03", floor: "7", capacity: 6, roomType: "Normal", area: null, location: "Ho Chi Minh City", amenities: ["Projector and Screen", "Audio-Visual Equipment"], allowTeabreak: false, requiresApproval: false },
  { id: "room-11", name: "Phòng lớn", floor: "9", capacity: 250, roomType: "VIP", area: 250, location: "Ho Chi Minh City", amenities: ["Audio-Visual Equipment", "Electrical Outlets", "Projector and Screen", "Video Conferencing Facilities", "Whiteboard or Flipchart"], allowTeabreak: false, requiresApproval: true },
  { id: "room-12", name: "Phòng A", floor: "9", capacity: 15, roomType: "Normal", area: 15, location: "Ho Chi Minh City", amenities: ["Audio-Visual Equipment", "Electrical Outlets", "Projector and Screen", "Video Conferencing Facilities"], allowTeabreak: false, requiresApproval: false },
] as const;

async function main() {
  for (const r of ROOMS) {
    await prisma.room.upsert({
      where: { id: r.id },
      update: {
        name: r.name,
        floor: r.floor,
        capacity: r.capacity,
        roomType: r.roomType,
        area: r.area,
        location: r.location,
        amenities: [...r.amenities],
        status: "Available",
        isActive: true,
        allowTeabreak: r.allowTeabreak,
        requiresApproval: r.requiresApproval,
      },
      create: {
        id: r.id,
        name: r.name,
        floor: r.floor,
        capacity: r.capacity,
        roomType: r.roomType,
        area: r.area,
        location: r.location,
        amenities: [...r.amenities],
        allowTeabreak: r.allowTeabreak,
        requiresApproval: r.requiresApproval,
      },
    });
  }
  console.log(`✅ Seeded ${ROOMS.length} rooms`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
