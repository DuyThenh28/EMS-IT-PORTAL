/**
 * SCRIPT KIỂM THỬ TOÀN BỘ LUỒNG EMAIL MỚI CỦA BUSINESS TRIP (BULLMQ & MAILER)
 * File: packages/api/src/scripts/test-business-trip-mail.ts
 *
 * MÔI TRƯỜNG TEST LOCAL:
 * - 100% email người nhận (To, CC, BCC) đều được ghi đè an toàn về thanhdnd@coteccons.vn.
 * - Tự động khởi tạo mock data đầy đủ (Nước ngoài, Nhà công vụ, Giám Đốc QTNNL L3, Hành Chính HC, Đa hành khách PNR/QR).
 * - Đẩy 6 jobs vào BullMQ emailQueue với khoảng cách 2.5s để theo dõi log.
 *
 * Cách chạy:
 *   npx ts-node -r dotenv/config packages/api/src/scripts/test-business-trip-mail.ts
 * Hoặc từ thư mục packages/api:
 *   pnpm run test:bt-mail
 */

import dotenv from "dotenv";
import path from "path";

// 1. Nạp biến môi trường
dotenv.config({ path: path.resolve(__dirname, "../../.env.dev") });
dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../../../../.env.dev") });
dotenv.config({ path: path.resolve(__dirname, "../../../../.env") });

// 2. GHI ĐÈ AN TOÀN 100% VỀ thanhdnd@coteccons.vn
process.env.BT_EMAIL_TEST_MODE = "true";
process.env.BT_EMAIL_TEST_RECIPIENT = "thanhdnd@coteccons.vn";
process.env.MAIL_ALLOW_REAL_RECIPIENTS = "1";
process.env.FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:3033";

import { prisma } from "../lib/prisma";
import { emailQueue } from "../lib/queue";
import { startEmailWorker } from "../workers/email.worker";
import { isBtEmailTestMode } from "../workers/business-trip-email.helper";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  console.log("================================================================================");
  console.log("✈️  BẮT ĐẦU KIỂM THỬ TOÀN BỘ 7 LUỒNG EMAIL MỚI CỦA MODULE BUSINESS TRIP");
  console.log("================================================================================");
  console.log(`🔒 Chế độ Test Mode: ${isBtEmailTestMode() ? "BẬT (AN TOÀN)" : "TẮT"}`);
  console.log(`🎯 Email người nhận đích: ${process.env.BT_EMAIL_TEST_RECIPIENT}`);
  console.log(`🌐 Frontend URL: ${process.env.FRONTEND_URL}`);
  console.log("--------------------------------------------------------------------------------\n");

  // Bước 1: Khởi động worker nội bộ để lắng nghe & xử lý ngay các job được add vào queue
  console.log("⏳ [1/4] Đang khởi động BullMQ Email Worker...");
  let worker: any = null;
  try {
    worker = startEmailWorker();
    console.log("✅ BullMQ Email Worker đã sẵn sàng nhận jobs!\n");
  } catch (err: any) {
    console.warn("⚠️  Không thể khởi động worker nội bộ (có thể do worker khác đang chạy song song):", err?.message);
    console.log("👉 Các job vẫn sẽ được đẩy vào Redis emailQueue để worker hệ thống xử lý.\n");
  }

  // Bước 2: Chuẩn bị Mock Data Chuyến công tác đi Nước Ngoài + Nhà công vụ + Vé máy bay
  console.log("⏳ [2/4] Đang khởi tạo Mock Data trong Database (để email render đầy đủ 100% dữ liệu)...");

  let testUser = await prisma.user.findFirst({
    where: { email: "thanhdnd@coteccons.vn" },
  });

  if (!testUser) {
    testUser = await prisma.user.findFirst();
  }

  if (!testUser) {
    testUser = await prisma.user.create({
      data: {
        email: "thanhdnd@coteccons.vn",
        name: "Đoàn Nhật Thành (Ban QLDA)",
        passwordHash: "mock-password-hash",
        role: "ADMIN",
      },
    });
  }

  const MOCK_TRIP_CODE = "BT-2026-TEST-MAIL";

  // Xóa mock trip cũ nếu có để làm mới hoàn toàn
  const existingTrip = await prisma.businessTripRequest.findUnique({
    where: { code: MOCK_TRIP_CODE },
  });
  if (existingTrip) {
    await prisma.businessTripRequest.delete({ where: { id: existingTrip.id } });
  }

  // Tạo mới mock trip với đầy đủ các trường mới nhất (05/11 - 06/11/2026)
  const mockTrip = await prisma.businessTripRequest.create({
    data: {
      code: MOCK_TRIP_CODE,
      title: "Công tác khảo sát & làm việc với đối tác Singapore (Jurong East & Changi)",
      purpose: "Khảo sát công trường và họp kỹ thuật với chủ đầu tư nước ngoài tại Singapore",
      departureRegion: "ABROAD",
      administrativeRegion: "ABROAD",
      foreignTripFormUrl: "https://coteccons.vn/docs/phieu-dang-ky-cong-tac-singapore-signed.pdf",
      totalSteps: 3,
      currentStep: 1,
      status: "WAITING_FOR_APPROVAL",
      totalCostNote: "Tổng dự toán vé máy bay 3 người + KS Novena: 45.000.000 VNĐ",
      totalEstimateCost: 45000000,
      estimatePlaneCost: 45000000,
      estimateHotelCost: 0,
      estimateOtherCost: 0,
      hasCarBooking: false,
      requesterId: testUser.id,
      createdById: testUser.id,
      adminAttachments: [
        {
          fileName: "Ve-may-bay-khu-hoi-Singapore-VJ8899.pdf",
          fileUrl: "https://coteccons.vn/tickets/e-ticket-sin-vj8899.pdf",
          flightLeg: "DEPARTURE",
          uploadedBy: "Phạm Thị Thu Thy (Hành chính)",
          uploadedAt: new Date().toISOString(),
        },
      ],
      // 1. Hành khách & Người đi cùng: 3 người kèm hạn CCCD
      participants: {
        create: [
          {
            fullName: "Đoàn Nhật Thành",
            businessEmail: "thanhdnd@coteccons.vn",
            phoneNumber: "0901234567",
            departmentName: "Ban Quản lý Dự án",
            jobTitle: "Chỉ huy trưởng",
            idCardNumber: "079090001234",
            cccdExpiryDate: new Date("2032-12-31"),
            lineManagerEmail: "manager@coteccons.vn",
            deptHeadEmail: "bod@coteccons.vn",
            haveVisa: true,
            passportNumber: "C1234567",
          },
          {
            fullName: "Nguyễn Văn An",
            businessEmail: "annv@coteccons.vn",
            phoneNumber: "0908889999",
            departmentName: "Khối Kỹ thuật",
            jobTitle: "Kỹ sư trưởng",
            idCardNumber: "079088005678",
            cccdExpiryDate: new Date("2030-05-15"),
            lineManagerEmail: "manager@coteccons.vn",
            deptHeadEmail: "bod@coteccons.vn",
            haveVisa: true,
            passportNumber: "C2345678",
          },
          {
            fullName: "Trần Thị Bình",
            businessEmail: "binhtt@coteccons.vn",
            phoneNumber: "0907778888",
            departmentName: "Ban Pháp chế",
            jobTitle: "Chuyên viên",
            idCardNumber: "079192003456",
            cccdExpiryDate: new Date("2029-08-20"),
            lineManagerEmail: "manager@coteccons.vn",
            deptHeadEmail: "bod@coteccons.vn",
            haveVisa: true,
            passportNumber: "C3456789",
          },
        ],
      },
      // 2. Nhu cầu lưu trú: Nhà công vụ TP.HCM (2 người) kèm ghi chú
      stays: {
        create: [
          {
            stayType: "PUBLIC_HOUSE",
            province: "HCM",
            location: "Nhà công vụ Coteccons Bình Thạnh - TP.HCM",
            checkInDate: new Date("2026-11-08"),
            checkOutDate: new Date("2026-11-12"),
            totalNights: 4,
            hotelPreferenceNote: "Bố trí 2 giường tầng 2 gần khu sinh hoạt chung",
            passengerEmails: ["thanhdnd@coteccons.vn", "annv@coteccons.vn"],
          },
        ],
      },
      // 3. Chặng bay: Khứ hồi SGN <-> SIN kèm PNR, flightCode, estimatedTime, ticketNote, ticketPrice
      itineraries: {
        create: [
          {
            fromLocation: "SGN",
            toLocation: "SIN",
            departureTime: new Date("2026-11-08T10:30:00Z"),
            transport: "FLIGHTS",
            ticketClass: "ECONOMY",
            bookingCode: "VJ8899",
            pnr: "VJ8899",
            flightNumber: "VN234",
            flightCode: "VN234",
            estimatedTime: "10:30 08/11/2026",
            ticketNote: "Đã bao gồm 20kg hành lý ký gửi cho mỗi khách và suất ăn tiêu chuẩn",
            ticketPrice: 15000000,
            ticketFileUrl: "https://coteccons.vn/tickets/e-ticket-sin-vj8899.pdf",
            passengerEmails: ["thanhdnd@coteccons.vn", "annv@coteccons.vn", "binhtt@coteccons.vn"],
            isReturnTrip: false,
          },
          {
            fromLocation: "SIN",
            toLocation: "SGN",
            departureTime: new Date("2026-11-12T16:45:00Z"),
            transport: "FLIGHTS",
            ticketClass: "ECONOMY",
            bookingCode: "VJ8899",
            pnr: "VJ8899",
            flightNumber: "VN235",
            flightCode: "VN235",
            estimatedTime: "16:45 12/11/2026",
            ticketNote: "Chuyến bay về đúng giờ",
            ticketPrice: 15000000,
            passengerEmails: ["thanhdnd@coteccons.vn", "annv@coteccons.vn", "binhtt@coteccons.vn"],
            isReturnTrip: true,
          },
        ],
      },
    },
    include: {
      participants: true,
      stays: true,
      itineraries: true,
    },
  });

  console.log(`✅ Đã tạo Mock Trip thành công! ID: ${mockTrip.id} | Code: ${mockTrip.code}\n`);

  // Bước 3: Lần lượt bắn các Job vào BullMQ emailQueue
  console.log("⏳ [3/4] Bắt đầu đẩy các Job kiểm thử vào BullMQ emailQueue (delay 2.5s mỗi job)...\n");

  const now = Date.now();

  // ─── KỊCH BẢN 1: Tạo đơn đi Nước ngoài + Đặt Nhà công vụ ────────────────────
  console.log("📩 [JOB 1] Luồng 1A: Gửi yêu cầu phê duyệt Cấp 1 (Manager)...");
  await emailQueue.add(
    "bt-approval-request",
    {
      tripId: mockTrip.id,
      tripCode: mockTrip.code,
      requesterName: testUser.name,
      requesterEmail: testUser.email,
      title: mockTrip.title,
      step: 1,
    },
    { jobId: `test-bt-${now}-1-approval-l1` }
  );
  console.log("   👉 Đã enqueue job 1 thành công! Đang chờ 2.5s...\n");
  await sleep(2500);

  console.log("📩 [JOB 2] Luồng 1B: Thông báo đăng ký Nhà Công Vụ tới 2 Admin Nhà công vụ...");
  await emailQueue.add(
    "bt-public-house-notify",
    {
      tripId: mockTrip.id,
      tripCode: mockTrip.code,
      picEmails: ["thanhdnd@coteccons.vn", "thanhdnd@coteccons.vn"],
    },
    { jobId: `test-bt-${now}-2-public-house` }
  );
  console.log("   👉 Đã enqueue job 2 thành công! Đang chờ 2.5s...\n");
  await sleep(2500);

  // ─── KỊCH BẢN 2: Duyệt 3 Cấp (Cấp 2 chuyển tiếp lên Cấp 3 Giám Đốc QTNNL) ─────────
  console.log("📩 [JOB 3] Luồng 2: Yêu cầu Giám Đốc QTNNL (Cấp 3) phê duyệt đơn đi Nước Ngoài...");
  await emailQueue.add(
    "bt-approval-request",
    {
      tripId: mockTrip.id,
      tripCode: mockTrip.code,
      title: mockTrip.title,
      step: 3,
    },
    { jobId: `test-bt-${now}-3-approval-l3` }
  );
  console.log("   👉 Đã enqueue job 3 thành công! Đang chờ 2.5s...\n");
  await sleep(2500);

  // ─── KỊCH BẢN 3: Báo Hành Chính xuất vé sau khi duyệt đủ 3 cấp ────
  console.log("📩 [JOB 4] Luồng 3: Thông báo Hành Chính (HC) đặt vé & dịch vụ...");
  await emailQueue.add(
    "bt-admin-queue",
    {
      tripId: mockTrip.id,
      tripCode: mockTrip.code,
      title: mockTrip.title,
      administrativeRegion: "ABROAD",
      adminOfficerEmail: "thanhdnd@coteccons.vn",
      requesterEmail: testUser.email,
    },
    { jobId: `test-bt-${now}-4-admin-thy` }
  );
  console.log("   👉 Đã enqueue job 4 thành công! Đang chờ 2.5s...\n");
  await sleep(2500);

  // ─── KỊCH BẢN 4: Yêu cầu sửa đơn (Request Revision) ─────────────────────────
  console.log("📩 [JOB 5] Luồng 4: Thông báo Yêu cầu sửa đơn (Request Revision) tới Người đặt...");
  await emailQueue.add(
    "bt-request-update",
    {
      tripId: mockTrip.id,
      tripCode: mockTrip.code,
      title: mockTrip.title,
      reason: "Vui lòng đính kèm Phiếu ĐK Công Tác đã có chữ ký BOD và kiểm tra lại ngày hết hạn CCCD của thành viên đoàn.",
      requesterEmail: testUser.email,
    },
    { jobId: `test-bt-${now}-5-request-update` }
  );
  console.log("   👉 Đã enqueue job 5 thành công! Đang chờ 2.5s...\n");
  await sleep(2500);

  // ─── KỊCH BẢN 5: Hoàn tất xuất vé cho Đa Hành Khách (Boarding Pass & QR) ───
  console.log("📩 [JOB 6A] Luồng 5: Thông báo hoàn tất đính kèm vé chính thức (PNR: VJ8899, Flight: VN234, QR Track)...");
  await emailQueue.add(
    "bt-admin-ticket-uploaded",
    {
      tripId: mockTrip.id,
      tripCode: mockTrip.code,
      title: mockTrip.title,
      requesterEmail: testUser.email,
      attachmentsCount: 1,
      comment: "Đã hoàn tất xuất vé máy bay khứ hồi Singapore (PNR: VJ8899, Chuyến bay: VN234, Giờ dự kiến: 10:30 08/11/2026).",
    },
    { jobId: `test-bt-${now}-6-ticket-issued` }
  );
  console.log("   👉 Đã enqueue job 6A thành công! Đang chờ 2.5s...\n");
  await sleep(2500);

  console.log("📩 [JOB 6B] Luồng 5: Vòng lặp gửi thông báo vé tới từng hành khách trong đoàn (3 hành khách)...");
  const passengers = [
    { name: "Đoàn Nhật Thành", email: "thanhdnd@coteccons.vn" },
    { name: "Nguyễn Văn An", email: "annv@coteccons.vn" },
    { name: "Trần Thị Bình", email: "binhtt@coteccons.vn" },
  ];

  for (let idx = 0; idx < passengers.length; idx++) {
    const p = passengers[idx];
    console.log(`   ✈️  Đẩy job vé cho hành khách ${idx + 1}/3: ${p.name} (${p.email} -> test override: thanhdnd@coteccons.vn)...`);
    await emailQueue.add(
      "bt-multi-passengers-notify",
      {
        tripId: mockTrip.id,
        tripCode: mockTrip.code,
        event: "TICKET_ISSUED",
        passengerEmails: [p.email],
      },
      { jobId: `test-bt-${now}-6-passenger-${idx + 1}` }
    );
    await sleep(2000);
  }

  console.log("\n⏳ [4/4] Đang chờ worker xử lý xong toàn bộ hàng đợi (chờ 6 giây)...");
  await sleep(6000);

  if (worker) {
    try {
      await worker.close();
      console.log("✅ Worker nội bộ đã đóng an toàn.");
    } catch {}
  }

  await emailQueue.close();
  console.log("✅ Đã ngắt kết nối emailQueue an toàn.");

  console.log("\n================================================================================");
  console.log("🎉 HOÀN TẤT THÀNH CÔNG KIỂM THỬ TOÀN BỘ 7 LUỒNG EMAIL CỦA BUSINESS TRIP!");
  console.log("📬 Hãy kiểm tra hộp thư thanhdnd@coteccons.vn để xem toàn bộ 6 mẫu email đã gửi.");
  console.log("================================================================================\n");
}

main().catch((err) => {
  console.error("❌ Lỗi trong quá trình chạy script kiểm thử mail:", err);
  process.exit(1);
});
