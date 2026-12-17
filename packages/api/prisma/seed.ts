import "dotenv/config";
import { Prisma, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const dept = await prisma.department.upsert({
    where:  { id: "dept-it-001" },
    update: {},
    create: { id: "dept-it-001", slug: "it-dept", displayName: "Phòng CNTT" },
  });

  // ─── Users ───────────────────────────────────────────────────────────────────
  const bcrypt = await import("bcryptjs");
  const passwordHash = await bcrypt.default.hash("admin123456", 12);
  const admin = await prisma.user.upsert({
    where:  { email: "admin@coteccons.vn" },
    update: { departmentId: dept.id, role: "ADMIN", passwordHash },
    create: { azureId: "azure-admin-001", email: "admin@coteccons.vn", name: "Admin Coteccons", role: "ADMIN", departmentId: dept.id, passwordHash },
  });

  const itUser = await prisma.user.upsert({
    where:  { email: "it1@coteccons.vn" },
    update: { departmentId: dept.id, role: "IT", passwordHash },
    create: { azureId: "azure-it1-001", email: "it1@coteccons.vn", name: "IT Staff 1", role: "IT", departmentId: dept.id, passwordHash },
  });

  const agentUser = await prisma.user.upsert({
    where:  { email: "hr1@coteccons.vn" },
    update: { departmentId: dept.id, role: "AGENT", passwordHash },
    create: { azureId: "azure-hr1-001", email: "hr1@coteccons.vn", name: "HR Agent 1", role: "AGENT", departmentId: dept.id, passwordHash },
  });

  const user = await prisma.user.upsert({
    where:  { email: "user1@coteccons.vn" },
    update: { departmentId: dept.id, role: "USER", passwordHash },
    create: { azureId: "azure-user1-001", email: "user1@coteccons.vn", name: "Lê Văn Nam", role: "USER", departmentId: dept.id, passwordHash },
  });

  // ─── Requests ────────────────────────────────────────────────────────────────
  const request = await prisma.request.upsert({
    where: { id: "req-e2e-autocad" },
    update: {
      title: "Cài đặt phần mềm AutoCAD 2024",
      description: "Yêu cầu hỗ trợ cài đặt AutoCAD 2024 cho máy phòng dự án.",
      departmentId: dept.id,
      requesterId: user.id,
    },
    create: {
      id: "req-e2e-autocad",
      title: "Cài đặt phần mềm AutoCAD 2024",
      description: "Yêu cầu hỗ trợ cài đặt AutoCAD 2024 cho máy phòng dự án.",
      category: "Software",
      priority: "MEDIUM",
      status: "OPEN",
      publicRequesterEmail: user.email,
      publicRequesterName: user.name,
      departmentId: dept.id,
      requesterId: user.id,
    },
  });

  // ─── Rooms ───────────────────────────────────────────────────────────────────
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
        status: "Available",
        isActive: true,
        allowTeabreak: r.allowTeabreak,
        requiresApproval: r.requiresApproval,
      },
    });
  }

  console.log("✅ Seed thành công!");
  console.log(`   Users: ${admin.name} (ADMIN), ${itUser.name} (IT), ${agentUser.name} (AGENT), ${user.name} (USER)`);
  console.log(`   Request: ${request.title}`);
  console.log(`   Rooms: ${ROOMS.length} phòng họp (bao gồm Phòng lớn - Tầng 9)`);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
