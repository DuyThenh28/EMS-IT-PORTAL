import { prisma } from "../src/lib/prisma";
import { syncBusinessTripCalendarOnApproved } from "../src/services/business-trip-calendar.service";

const TARGET_DEV_EMAIL = "thanhdnd@coteccons.vn";

async function createLiveDevCalendarEvent() {
  console.log("==================================================================");
  console.log(`📅 ĐANG TẠO SỰ KIỆN LỊCH CÔNG TÁC THẬT VÀO OUTLOOK: ${TARGET_DEV_EMAIL}`);
  console.log("==================================================================\n");

  // 1. Tìm hoặc tạo user thanhdnd@coteccons.vn
  let user = await prisma.user.findFirst({
    where: { email: { equals: TARGET_DEV_EMAIL, mode: "insensitive" } },
  });

  if (!user) {
    user = await prisma.user.create({
      data: {
        email: TARGET_DEV_EMAIL,
        name: "Đỗ Ngọc Đức Thanh",
        role: "ADMIN",
      },
    });
    console.log(`  - Đã chuẩn bị user: ${user.name} (${user.email})`);
  } else {
    console.log(`  - Tìm thấy user trong hệ thống: ${user.name} (${user.email})`);
  }

  // 2. Tạo đơn công tác thực tế mẫu cho ngày mai (30/10/2026 đến 31/10/2026)
  const tripCode = `CT-${Date.now().toString().slice(-6)}`;
  const departureDate = new Date("2026-10-30T01:00:00.000Z"); // 08:00 sáng VN (UTC+7)
  const returnDate = new Date("2026-10-31T11:00:00.000Z"); // 18:00 chiều VN (UTC+7)

  const trip = await prisma.businessTripRequest.create({
    data: {
      code: tripCode,
      title: "Công tác khảo sát kỹ thuật công trình & Họp giao ban miền Bắc",
      purpose: "Khảo sát thực địa dự án và làm việc cùng Ban QLDA Hà Nội",
      status: "WAITING_FOR_ADMINISTRATIVE",
      requester: { connect: { id: user.id } },
      creator: { connect: { id: user.id } },
      participants: {
        create: [
          {
            fullName: user.name || "Đỗ Ngọc Đức Thanh",
            businessEmail: TARGET_DEV_EMAIL,
            employeeCode: "CCN-IT-01",
            departmentName: "Phòng Công nghệ Thông tin",
            phoneNumber: "0909123456",
          },
        ],
      },
      itineraries: {
        create: [
          {
            fromLocation: "Hồ Chí Minh (SGN)",
            toLocation: "Hà Nội (HAN)",
            departureTime: departureDate,
            isReturnTrip: false,
            flightNumber: "VN208",
          },
          {
            fromLocation: "Hà Nội (HAN)",
            toLocation: "Hồ Chí Minh (SGN)",
            departureTime: returnDate,
            isReturnTrip: true,
            flightNumber: "VN219",
          },
        ],
      },
      stays: {
        create: [
          {
            location: "Hà Nội",
            hotelName: "Khách sạn Mường Thanh Grand Hà Nội",
            checkInDate: new Date("2026-10-30T05:00:00.000Z"), // 12:00 trưa VN
            checkOutDate: new Date("2026-10-31T05:00:00.000Z"), // 12:00 trưa VN
          },
        ],
      },
    },
  });

  console.log(`  - Đã tạo chuyến công tác trong CSDL: Mã [${trip.code}], ID: [${trip.id}]`);
  console.log(`  - Tiêu đề: ${trip.title}`);
  console.log(`  - Mục đích: ${trip.purpose}`);
  console.log(`  - Thời gian: 30/10/2026 08:00 đến 31/10/2026 18:00 (Giờ Việt Nam)`);

  // 3. Gọi hàm service đồng bộ lịch Outlook
  console.log(`\n▶ Đang gọi Graph API đồng bộ sự kiện vào Outlook Calendar của ${TARGET_DEV_EMAIL}...`);
  const calendarEventId = await syncBusinessTripCalendarOnApproved(trip.id);

  if (calendarEventId) {
    console.log("\n==================================================================");
    console.log("🎉 TẠO SỰ KIỆN LỊCH OUTLOOK THÀNH CÔNG RỰC RỠ!");
    console.log("==================================================================");
    console.log(`📧 Tài khoản nhận lịch: ${TARGET_DEV_EMAIL}`);
    console.log(`📌 Tiêu đề sự kiện: [Công tác] ${trip.purpose} - Hà Nội (HAN)`);
    console.log(`⏱️ Thời gian bắt đầu: 30/10/2026 08:00 (Giờ VN)`);
    console.log(`⏱️ Thời gian kết thúc: 31/10/2026 20:00 (Giờ VN)`);
    console.log(`📍 Địa điểm: Hà Nội (HAN)`);
    console.log(`🏷️ Trạng thái hiển thị: Out of Office (Vắng mặt)`);
    console.log(`🆔 Graph Event ID: ${calendarEventId}`);
    console.log(`\n👉 Bạn hãy mở Outlook (web hoặc app) của tài khoản ${TARGET_DEV_EMAIL}`);
    console.log("   vào mục 'Lịch (Calendar)' ngày 30/10 - 31/10/2026 để kiểm tra sự kiện nhé!");
  } else {
    console.log("\n❌ Không thể tạo sự kiện lịch. Vui lòng kiểm tra log chi tiết.");
  }
}

createLiveDevCalendarEvent()
  .catch((err) => {
    console.error("❌ Lỗi khi tạo sự kiện lịch thực tế:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
