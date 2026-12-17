import "dotenv/config";
import {
  BtRegion,
  BtStatus,
  BtTicketClass,
  BtTransport,
  PrismaClient,
} from "@prisma/client";

const DEMO_CODES = [
  "BT-2026-DEMO01",
  "BT-2026-DEMO02",
  "BT-2026-DEMO03",
] as const;

function addDays(base: Date, days: number, hour = 8, minute = 0): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  return d;
}

export async function seedBusinessTripsDemo(externalPrisma?: PrismaClient) {
  const prisma = externalPrisma ?? new PrismaClient();
  const shouldDisconnect = !externalPrisma;

  try {
    // 1. Tìm user & phòng ban có sẵn trong DB để làm requester/creator hợp lệ
    const requester =
      (await prisma.user.findFirst({
        where: { role: { in: ["USER", "ADMIN", "IT", "AGENT"] } },
        orderBy: { createdAt: "asc" },
      })) ?? (await prisma.user.findFirstOrThrow());

    const approverManager =
      (await prisma.user.findFirst({
        where: { role: { in: ["ADMIN", "AGENT"] } },
        orderBy: { createdAt: "asc" },
      })) ?? requester;

    const department =
      (requester.departmentId
        ? await prisma.department.findUnique({
            where: { id: requester.departmentId },
          })
        : null) ?? (await prisma.department.findFirst());

    // Xoá 3 đơn demo cũ (nếu có) để có thể chạy lại script nhiều lần (idempotent)
    await prisma.businessTripRequest.deleteMany({
      where: { code: { in: [...DEMO_CODES] } },
    });

    const now = new Date();

    // Danh sách nhân sự mẫu dùng chung cho các kịch bản
    const p1 = {
      employeeCode: "CTD-1001",
      fullName: "Nguyễn Minh Tuấn",
      businessEmail: "tuan.nm@coteccons.vn",
      phoneNumber: "0901234001",
      jobTitle: "Trưởng phòng Dự án",
      departmentName: department?.displayName ?? "Phòng Quản lý Dự án",
      employeeRank: "Manager",
      costCenterCode: "CC-PM-01",
      idCardNumber: "079090001001",
      passportNumber: "P00123456",
      haveVisa: true,
      lineManagerEmail: approverManager.email,
      deptHeadEmail: "bod@coteccons.vn",
    };

    const p2 = {
      employeeCode: "CTD-1002",
      fullName: "Trần Thị Lan Anh",
      businessEmail: "lananh.tt@coteccons.vn",
      phoneNumber: "0901234002",
      jobTitle: "Chuyên viên Kỹ thuật",
      departmentName: department?.displayName ?? "Phòng Quản lý Dự án",
      employeeRank: "Specialist",
      costCenterCode: "CC-PM-01",
      idCardNumber: "079192002002",
      passportNumber: "P00234567",
      haveVisa: true,
      lineManagerEmail: approverManager.email,
      deptHeadEmail: "bod@coteccons.vn",
    };

    const p3 = {
      employeeCode: "CTD-1003",
      fullName: "Lê Hoàng Phúc",
      businessEmail: "phuc.lh@coteccons.vn",
      phoneNumber: "0901234003",
      jobTitle: "Kỹ sư Giám sát",
      departmentName: department?.displayName ?? "Phòng Quản lý Dự án",
      employeeRank: "Staff",
      costCenterCode: "CC-PM-01",
      idCardNumber: "079095003003",
      passportNumber: "P00345678",
      haveVisa: true,
      lineManagerEmail: approverManager.email,
      deptHeadEmail: "bod@coteccons.vn",
    };

    // =========================================================================
    // TICKET 1: Trong nước, Chung chặng (2 hành khách đi chung 2 chặng SGN-HAN, HAN-SGN)
    // =========================================================================
    const trip1 = await prisma.businessTripRequest.create({
      data: {
        code: "BT-2026-DEMO01",
        title: "[DEMO 1] Công tác Hà Nội - Kiểm tra tiến độ dự án (Chung chặng)",
        purpose:
          "Họp giao ban và kiểm tra tiến độ thi công tại văn phòng & công trường Hà Nội.",
        departmentId: department?.id ?? null,
        costCenterCode: "CC-PM-01",
        departureRegion: BtRegion.SOUTHERN,
        administrativeRegion: BtRegion.SOUTHERN,
        status: BtStatus.WAITING_FOR_APPROVAL,
        currentStep: 1,
        totalSteps: 2,
        requesterId: requester.id,
        createdById: requester.id,
        estimatePlaneCost: 8400000,
        estimateHotelCost: 3600000,
        estimateOtherCost: 1000000,
        totalEstimateCost: 13000000,
        note: "Demo Ticket 1: Trong nước, 2 hành khách đi chung cả chặng đi và chặng về.",
        participants: {
          create: [p1, p2],
        },
        itineraries: {
          create: [
            {
              transport: BtTransport.FLIGHTS,
              ticketClass: BtTicketClass.ECONOMY,
              fromLocation: "SGN",
              toLocation: "HAN",
              departureTime: addDays(now, 5, 8, 30),
              isReturnTrip: false,
              passengerEmails: [p1.businessEmail, p2.businessEmail],
              note: "Chặng đi: 2 hành khách đi chung",
            },
            {
              transport: BtTransport.FLIGHTS,
              ticketClass: BtTicketClass.ECONOMY,
              fromLocation: "HAN",
              toLocation: "SGN",
              departureTime: addDays(now, 7, 17, 45),
              isReturnTrip: true,
              passengerEmails: [p1.businessEmail, p2.businessEmail],
              note: "Chặng về: 2 hành khách về chung",
            },
          ],
        },
        approvalLogs: {
          create: [
            {
              step: 0,
              stepName: "Tạo & Gửi yêu cầu",
              actorId: requester.id,
              actorEmail: requester.email,
              actorName: requester.name,
              action: "SUBMITTED",
              comment: "Gửi đơn công tác Trong nước (2 hành khách chung chặng)",
            },
          ],
        },
      },
    });

    // =========================================================================
    // TICKET 2: Trong nước, Khác chặng (3 HK; Chặng 1: 3 người; Chặng 2: 1 người)
    // Trạng thái logic PENDING_BOD => status: WAITING_FOR_APPROVAL, currentStep: 2, totalSteps: 2
    // =========================================================================
    const trip2 = await prisma.businessTripRequest.create({
      data: {
        code: "BT-2026-DEMO02",
        title: "[DEMO 2] Công tác Đà Nẵng - Nghiệm thu kỹ thuật (Khác chặng - Chờ BOD)",
        purpose:
          "Đoàn 3 người bay ra Đà Nẵng nghiệm thu; 2 nhân sự ở lại công trường, 1 người bay về sớm.",
        departmentId: department?.id ?? null,
        costCenterCode: "CC-PM-01",
        departureRegion: BtRegion.SOUTHERN,
        administrativeRegion: BtRegion.SOUTHERN,
        status: BtStatus.WAITING_FOR_APPROVAL,
        currentStep: 2, // Cấp 2/2 = Chờ BOD duyệt (PENDING_BOD)
        totalSteps: 2,
        requesterId: requester.id,
        createdById: requester.id,
        estimatePlaneCost: 7200000,
        estimateHotelCost: 4500000,
        estimateOtherCost: 1500000,
        totalEstimateCost: 13200000,
        note: "Demo Ticket 2: Trong nước, phân rã hành khách theo chặng (3 đi / 1 về), đang chờ BOD duyệt.",
        participants: {
          create: [p1, p2, p3],
        },
        itineraries: {
          create: [
            {
              transport: BtTransport.FLIGHTS,
              ticketClass: BtTicketClass.ECONOMY,
              fromLocation: "SGN",
              toLocation: "DAD",
              departureTime: addDays(now, 8, 7, 15),
              isReturnTrip: false,
              passengerEmails: [
                p1.businessEmail,
                p2.businessEmail,
                p3.businessEmail,
              ],
              note: "Chặng đi SGN -> DAD: Đủ 3 hành khách",
            },
            {
              transport: BtTransport.FLIGHTS,
              ticketClass: BtTicketClass.ECONOMY,
              fromLocation: "DAD",
              toLocation: "SGN",
              departureTime: addDays(now, 10, 19, 0),
              isReturnTrip: true,
              passengerEmails: [p1.businessEmail],
              note: "Chặng về DAD -> SGN: Chỉ 1 hành khách (Nguyễn Minh Tuấn)",
            },
          ],
        },
        approvalLogs: {
          create: [
            {
              step: 0,
              stepName: "Tạo & Gửi yêu cầu",
              actorId: requester.id,
              actorEmail: requester.email,
              actorName: requester.name,
              action: "SUBMITTED",
              comment: "Gửi đơn công tác Đà Nẵng (3 hành khách, khác chặng)",
              recordTime: addDays(now, -1, 9, 0),
            },
            {
              step: 1,
              stepName: "Cấp duyệt 1/2 (Manager)",
              actorId: approverManager.id,
              actorEmail: approverManager.email,
              actorName: approverManager.name,
              action: "APPROVED",
              comment: "Manager đã duyệt, chuyển lên BOD phê duyệt.",
              recordTime: addDays(now, -1, 14, 30),
            },
          ],
        },
      },
    });

    // =========================================================================
    // TICKET 3: Nước ngoài (SIN), Khác chặng, Đã duyệt đủ 3 cấp -> PENDING_HC (Chờ Hành Chính xuất vé)
    // Trạng thái logic PENDING_HC => status: WAITING_FOR_ADMINISTRATIVE, currentStep: 3, totalSteps: 3
    // =========================================================================
    const trip3 = await prisma.businessTripRequest.create({
      data: {
        code: "BT-2026-DEMO03",
        title: "[DEMO 3] Công tác Singapore - Làm việc với Đối tác (Nước ngoài - Chờ HC xuất vé)",
        purpose:
          "Tham dự hội thảo & ký kết hợp tác kỹ thuật tại Singapore. 3 người đi, 2 người về theo lịch trình chính.",
        departmentId: department?.id ?? null,
        costCenterCode: "CC-PM-01",
        departureRegion: BtRegion.ABROAD, // Bắt buộc ABROAD (Nước ngoài)
        administrativeRegion: BtRegion.ABROAD,
        foreignTripFormUrl: "/uploads/demo-foreign-trip-registration.pdf",
        status: BtStatus.WAITING_FOR_ADMINISTRATIVE, // PENDING_HC - Chờ Hành Chính xuất vé
        currentStep: 3,
        totalSteps: 3, // Nước ngoài bắt buộc 3 cấp duyệt
        requesterId: requester.id,
        createdById: requester.id,
        estimatePlaneCost: 32500000,
        estimateHotelCost: 24000000,
        estimateOtherCost: 8500000,
        totalEstimateCost: 65000000,
        note: "Demo Ticket 3: Nước ngoài (SIN), đã duyệt đủ 3 cấp (Manager -> BOD -> Giám Đốc QTNNL), chờ Hành Chính xuất vé.",
        participants: {
          create: [p1, p2, p3],
        },
        itineraries: {
          create: [
            {
              transport: BtTransport.FLIGHTS,
              ticketClass: BtTicketClass.ECONOMY,
              fromLocation: "SGN",
              toLocation: "SIN",
              departureTime: addDays(now, 14, 9, 20),
              isReturnTrip: false,
              passengerEmails: [
                p1.businessEmail,
                p2.businessEmail,
                p3.businessEmail,
              ],
              note: "Chặng đi SGN -> SIN: 3 hành khách",
            },
            {
              transport: BtTransport.FLIGHTS,
              ticketClass: BtTicketClass.ECONOMY,
              fromLocation: "SIN",
              toLocation: "SGN",
              departureTime: addDays(now, 18, 16, 10),
              isReturnTrip: true,
              passengerEmails: [p1.businessEmail, p2.businessEmail],
              note: "Chặng về SIN -> SGN: 2 hành khách (Tuấn, Lan Anh)",
            },
          ],
        },
        approvalLogs: {
          create: [
            {
              step: 0,
              stepName: "Tạo & Gửi yêu cầu",
              actorId: requester.id,
              actorEmail: requester.email,
              actorName: requester.name,
              action: "SUBMITTED",
              comment: "Gửi đơn công tác Nước ngoài (Singapore)",
              recordTime: addDays(now, -2, 8, 30),
            },
            {
              step: 1,
              stepName: "Cấp duyệt 1/3 (Manager)",
              actorId: approverManager.id,
              actorEmail: approverManager.email,
              actorName: approverManager.name,
              action: "APPROVED",
              comment: "Cấp 1 Manager đồng ý phê duyệt.",
              recordTime: addDays(now, -2, 11, 0),
            },
            {
              step: 2,
              stepName: "Cấp duyệt 2/3 (BOD)",
              actorEmail: "bod@coteccons.vn",
              actorName: "Ban Giám Đốc (BOD)",
              action: "APPROVED",
              comment: "Cấp 2 BOD đồng ý phê duyệt.",
              recordTime: addDays(now, -1, 10, 15),
            },
            {
              step: 3,
              stepName: "Cấp duyệt 3/3 (Giám Đốc QTNNL)",
              actorEmail: "huong.bt@coteccons.vn",
              actorName: "Giám Đốc QTNNL",
              action: "APPROVED",
              comment:
                "Cấp 3 đã duyệt đủ điều kiện công tác nước ngoài. Chuyển Hành Chính xuất vé.",
              recordTime: addDays(now, -1, 16, 0),
            },
          ],
        },
      },
    });

    console.log("✅ Đã seed thành công 3 chuyến công tác demo:");
    console.log(`   1. ${trip1.code} (${trip1.status}, step ${trip1.currentStep}/${trip1.totalSteps})`);
    console.log(`   2. ${trip2.code} (${trip2.status}, step ${trip2.currentStep}/${trip2.totalSteps} - PENDING_BOD)`);
    console.log(`   3. ${trip3.code} (${trip3.status}, step ${trip3.currentStep}/${trip3.totalSteps} - PENDING_HC)`);

    return [trip1, trip2, trip3];
  } finally {
    if (shouldDisconnect) {
      await prisma.$disconnect();
    }
  }
}

if (require.main === module) {
  seedBusinessTripsDemo().catch((err) => {
    console.error("❌ Lỗi seed Business Trip Demo:", err);
    process.exit(1);
  });
}
