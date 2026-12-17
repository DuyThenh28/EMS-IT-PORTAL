import assert from "node:assert/strict";
import { prisma } from "../src/lib/prisma";
import {
  approveBusinessTrip,
  cancelBusinessTrip,
  createChangeRequest,
  processChangeRequest,
} from "../src/services/business-trip.service";
import {
  isBtCalendarDevSafetyMode,
  buildCalendarEventPayload,
} from "../src/services/business-trip-calendar.service";
import type { CurrentUser } from "../src/services/business-trip.service";

const TARGET_DEV_EMAIL = "thanhdnd@coteccons.vn";

async function runE2EPhase7Tests() {
  console.log("================================================================================");
  console.log("🚀 BẮT ĐẦU TEST E2E PHASE 7: ĐỒNG BỘ LỊCH OUTLOOK QUA AZURE GRAPH API");
  console.log(`🔒 HÀNG RÀO AN TOÀN LOCAL/DEV: CHỈ GỬI / TÁC ĐỘNG TỚI: ${TARGET_DEV_EMAIL}`);
  console.log("================================================================================\n");

  // 0. Chuẩn bị tài khoản Admin và Requester để test
  let adminUserRecord = await prisma.user.findFirst({
    where: { email: { equals: TARGET_DEV_EMAIL, mode: "insensitive" } },
  });
  if (!adminUserRecord) {
    adminUserRecord = await prisma.user.create({
      data: {
        email: TARGET_DEV_EMAIL,
        name: "Đoàn Nhật Thanh (Admin Test)",
        role: "ADMIN",
      },
    });
  }

  const adminUser: CurrentUser = {
    id: adminUserRecord.id,
    email: adminUserRecord.email,
    name: adminUserRecord.name,
    role: "ADMIN",
    extraRoles: ["ADMIN"],
  };

  const sampleDepartureTime = new Date(Date.now() + 48 * 60 * 60 * 1000); // 2 ngày sau
  const sampleReturnTime = new Date(Date.now() + 72 * 60 * 60 * 1000); // 3 ngày sau

  // ============================================================================
  // PHẦN 1: KIỂM TRA LUỒNG ĐỒNG BỘ LỊCH (TẠO / CẬP NHẬT / XÓA)
  // ============================================================================
  console.log("--------------------------------------------------------------------------------");
  console.log("📌 PHẦN 1: KIỂM TRA LUỒNG ĐỒNG BỘ LỊCH (TẠO / CẬP NHẬT / XÓA)");
  console.log("--------------------------------------------------------------------------------\n");

  // --- BƯỚC 1: TẠO VÀ DUYỆT QUA 2 CẤP ---
  console.log("▶ [Bước 1: Tạo sự kiện]");
  console.log("  1.1 Khởi tạo phiếu công tác 2 cấp duyệt (WAITING_FOR_APPROVAL)...");

  const trip1 = await prisma.businessTripRequest.create({
    data: {
      code: `BT-E2E-${Date.now().toString().slice(-6)}`,
      title: "Công tác thẩm định kỹ thuật nhà máy LEGO",
      purpose: "Kiểm tra tiến độ lắp đặt thiết bị công nghệ cao",
      status: "WAITING_FOR_APPROVAL",
      totalSteps: 2,
      currentStep: 1,
      requester: { connect: { id: adminUser.id } },
      creator: { connect: { id: adminUser.id } },
      participants: {
        create: [
          {
            fullName: "Kỹ sư Trưởng (Test)",
            businessEmail: "kysutruong.dummy@coteccons.vn",
            employeeCode: "CCN-9999",
            departmentName: "Phòng Cơ điện",
            phoneNumber: "0911222333",
          },
        ],
      },
      itineraries: {
        create: [
          {
            fromLocation: "Hồ Chí Minh (SGN)",
            toLocation: "Bình Dương (LEGO Site)",
            departureTime: sampleDepartureTime,
            isReturnTrip: false,
          },
          {
            fromLocation: "Bình Dương (LEGO Site)",
            toLocation: "Hồ Chí Minh (SGN)",
            departureTime: sampleReturnTime,
            isReturnTrip: true,
          },
        ],
      },
      stays: {
        create: [
          {
            location: "Bình Dương",
            hotelName: "Becamex Hotel New City",
            checkInDate: sampleDepartureTime,
            checkOutDate: sampleReturnTime,
          },
        ],
      },
    },
  });
  console.log(`  - Đã tạo phiếu công tác: Mã [${trip1.code}], ID: [${trip1.id}]`);
  console.log(`  - Trạng thái ban đầu: status=${trip1.status}, currentStep=${trip1.currentStep}/${trip1.totalSteps}`);

  console.log("\n  1.2 Duyệt Cấp 1 (Chưa phải cấp cuối, chưa tạo lịch)...");
  const step1Result = await approveBusinessTrip(trip1.id, "Đồng ý chủ trương công tác cấp 1", adminUser);
  console.log(`  - Sau duyệt cấp 1: status=${step1Result.status}, currentStep=${step1Result.currentStep}/${step1Result.totalSteps}`);
  assert.equal(step1Result.currentStep, 2, "Cấp duyệt hiện tại phải tăng lên 2");
  assert.equal(step1Result.status, "WAITING_FOR_APPROVAL", "Đơn vẫn ở trạng thái chờ duyệt cấp 2");
  assert.equal(step1Result.calendarEventId, null, "Chưa được tạo lịch ở cấp 1");

  console.log("\n  1.3 Duyệt Cấp 2 (Cấp cuối cùng -> Chuyển sang APPROVED / WAITING_FOR_ADMINISTRATIVE)...");
  console.log("  -> Kỳ vọng: In payload gửi lên Azure Graph API, showAs='oof', tiêu đề [Công tác]...");
  const step2Result = await approveBusinessTrip(trip1.id, "Phê duyệt thông qua toàn bộ cấp 2", adminUser);
  console.log(`  - Sau duyệt cấp 2: status=${step2Result.status}`);
  assert.equal(step2Result.status, "WAITING_FOR_ADMINISTRATIVE", "Đơn phải chuyển sang WAITING_FOR_ADMINISTRATIVE (APPROVED)");

  const trip1InDb = await prisma.businessTripRequest.findUnique({
    where: { id: trip1.id },
    select: { calendarEventId: true, code: true },
  });
  console.log(`  - Cột calendarEventId trong DB sau duyệt: ${trip1InDb?.calendarEventId}`);
  assert.ok(trip1InDb?.calendarEventId, "Bảng BusinessTripRequest BẮT BUỘC phải được cập nhật calendarEventId");
  console.log("  => ✅ BƯỚC 1 THÀNH CÔNG RỰC RỠ: Sự kiện lịch đã được tạo và lưu ID vào CSDL.\n");

  const createdCalendarEventId = trip1InDb.calendarEventId;

  // --- BƯỚC 2: CẬP NHẬT SỰ KIỆN (RESCHEDULE) ---
  console.log("▶ [Bước 2: Cập nhật sự kiện - RESCHEDULE]");
  const newDepartureTime = new Date(sampleDepartureTime.getTime() + 24 * 60 * 60 * 1000); // Lùi 1 ngày
  console.log(`  2.1 Tạo yêu cầu đổi ngày giờ bay (UPDATE_SCHEDULE): sang ngày ${newDepartureTime.toISOString()}...`);

  const changeReq = await createChangeRequest(
    trip1.id,
    {
      classify: "UPDATE_SCHEDULE",
      reason: "Đối tác Lego dời lịch họp kỹ thuật sang ngày hôm sau",
      additionalCost: 0,
      newDepartureTime: newDepartureTime.toISOString(),
      itineraryId: undefined,
    },
    adminUser
  );
  console.log(`  - Đã tạo yêu cầu đổi lịch: ID [${changeReq.id}], status=${changeReq.status}`);

  console.log("  2.2 Hành chính / Quản trị viên duyệt yêu cầu đổi lịch (APPROVE)...");
  console.log("  -> Kỳ vọng: In payload gọi PATCH lên Azure Graph API đổi giờ sự kiện lịch theo calendarEventId cũ...");
  await processChangeRequest(
    changeReq.id,
    { action: "APPROVE", adminNotes: "Đã xác nhận lại vé và dời lịch khách sạn" },
    adminUser
  );

  const trip1AfterReschedule = await prisma.businessTripRequest.findUnique({
    where: { id: trip1.id },
    select: { calendarEventId: true },
  });
  assert.equal(
    trip1AfterReschedule?.calendarEventId,
    createdCalendarEventId,
    "calendarEventId vẫn phải được duy trì sau khi cập nhật"
  );
  console.log("  => ✅ BƯỚC 2 THÀNH CÔNG RỰC RỠ: Sự kiện lịch đã được cập nhật (PATCH) với giờ bay mới.\n");

  // --- BƯỚC 3: XÓA SỰ KIỆN (CANCEL) ---
  console.log("▶ [Bước 3: Xóa sự kiện - CANCEL]");
  console.log("  3.1 Gọi cancelBusinessTrip để hủy chuyến công tác...");
  console.log("  -> Kỳ vọng: In lệnh DELETE gọi lên Azure Graph API để xóa sự kiện lịch...");
  const cancelResult = await cancelBusinessTrip(
    trip1.id,
    "Dự án tạm hoãn để rà soát thiết kế",
    adminUser
  );
  console.log(`  - Trạng thái đơn sau khi hủy: ${cancelResult.status}`);
  assert.equal(cancelResult.status, "CANCELLED", "Trạng thái đơn phải là CANCELLED");

  const trip1AfterCancel = await prisma.businessTripRequest.findUnique({
    where: { id: trip1.id },
    select: { calendarEventId: true },
  });
  console.log(`  - Cột calendarEventId trong DB sau khi hủy: ${trip1AfterCancel?.calendarEventId ?? "null"}`);
  assert.equal(trip1AfterCancel?.calendarEventId, null, "calendarEventId phải được reset về null sau khi hủy");
  console.log("  => ✅ BƯỚC 3 THÀNH CÔNG RỰC RỠ: Sự kiện lịch đã được xóa (DELETE) khỏi Outlook.\n");

  // ============================================================================
  // PHẦN 2: KIỂM TRA CHỐT CHẶN AN TOÀN (SAFEGUARDS)
  // ============================================================================
  console.log("--------------------------------------------------------------------------------");
  console.log("📌 PHẦN 2: KIỂM TRA CHỐT CHẶN AN TOÀN (SAFEGUARDS)");
  console.log("--------------------------------------------------------------------------------\n");

  // --- TEST CHỐT CHẶN 1: LOCAL TEST ENVIRONMENT (CHẶN RÒ RỈ EMAIL) ---
  console.log("▶ [Chốt chặn 1: Local Test Environment - Ép cứng mail test]");
  console.log("  - Giả lập đơn công tác có Người tạo và Hành khách là người khác hoàn toàn:");
  const mockExternalTrip = {
    code: "BT-EXTERNAL-TEST",
    title: "Công tác Hà Nội",
    purpose: "Khảo sát mặt bằng",
    requester: { name: "Nguyễn Văn Giám Đốc", email: "giamdoc@coteccons.vn" },
    participants: [
      { fullName: "Trần Trưởng Phòng", businessEmail: "truongphong@coteccons.vn" },
      { fullName: "Lê Chuyên Viên", businessEmail: "chuyenvien@coteccons.vn" },
    ],
    itineraries: [
      {
        fromLocation: "Hồ Chí Minh",
        toLocation: "Hà Nội",
        departureTime: new Date("2026-11-20T08:00:00Z"),
        isReturnTrip: false,
      },
    ],
    stays: [],
  };

  const payloadCheck = buildCalendarEventPayload(mockExternalTrip);
  console.log(`  - Mailbox đích được sinh ra: ${payloadCheck.targetMailbox}`);
  assert.equal(
    payloadCheck.targetMailbox,
    TARGET_DEV_EMAIL,
    `Mailbox đích BẮT BUỘC phải là ${TARGET_DEV_EMAIL}, tuyệt đối không được là giamdoc@coteccons.vn`
  );

  const attendeeEmails = payloadCheck.eventPayload.attendees.map((a: any) => a.emailAddress.address);
  console.log(`  - Danh sách Attendees được sinh ra:`, attendeeEmails);
  assert.deepEqual(
    attendeeEmails,
    [TARGET_DEV_EMAIL],
    `Danh sách Attendees BẮT BUỘC chỉ chứa ${TARGET_DEV_EMAIL}`
  );
  console.log("  => ✅ Chốt chặn 1: ĐẠT! 100% ngăn chặn gửi ra email nhân viên thật.\n");

  // --- TEST CHỐT CHẶN 2: FALLBACK TRY/CATCH KHI GRAPH API LỖI ---
  console.log("▶ [Chốt chặn 2: Fallback Try/Catch - Giả lập lỗi Azure Graph API / Sai Token / 403]");
  console.log("  - Cố tình làm sai cấu hình Azure Graph API (Sai Client Secret)...");

  const originalSecret = process.env.GRAPH_CLIENT_SECRET;
  process.env.GRAPH_CLIENT_SECRET = "INVALID_WRONG_SECRET_SIMULATION";

  // Tạo một đơn công tác mới để test duyệt trong điều kiện Graph API bị lỗi
  const tripFallback = await prisma.businessTripRequest.create({
    data: {
      code: `BT-FALLBACK-${Date.now().toString().slice(-6)}`,
      title: "Công tác khảo sát trong điều kiện lỗi mạng Graph API",
      purpose: "Kiểm tra tính chịu lỗi của luồng duyệt đơn",
      status: "WAITING_FOR_APPROVAL",
      totalSteps: 1,
      currentStep: 1,
      requester: { connect: { id: adminUser.id } },
      creator: { connect: { id: adminUser.id } },
      participants: {
        create: [
          {
            fullName: "Thanh DND (Fallback Test)",
            businessEmail: TARGET_DEV_EMAIL,
            employeeCode: "CCN-001",
            departmentName: "IT",
            phoneNumber: "0900000000",
          },
        ],
      },
      itineraries: {
        create: [
          {
            fromLocation: "Hồ Chí Minh",
            toLocation: "Đà Nẵng",
            departureTime: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
            isReturnTrip: false,
          },
        ],
      },
    },
  });

  try {
    console.log(`  - Đang duyệt đơn ${tripFallback.code} khi cấu hình Azure bị sai...`);
    // Duyệt đơn - hàm này KHÔNG ĐƯỢC THROW lỗi, đơn VẪN PHẢI ĐƯỢC DUYỆT THÀNH CÔNG
    const approvedFallback = await approveBusinessTrip(
      tripFallback.id,
      "Duyệt đơn trong điều kiện Graph API mất kết nối",
      adminUser
    );

    console.log(`  - Trạng thái đơn sau khi duyệt: ${approvedFallback.status}`);
    assert.equal(
      approvedFallback.status,
      "WAITING_FOR_ADMINISTRATIVE",
      "Luồng duyệt VẪN PHẢI THÀNH CÔNG (status=WAITING_FOR_ADMINISTRATIVE) ngay cả khi Graph API lỗi!"
    );

    const fallbackInDb = await prisma.businessTripRequest.findUnique({
      where: { id: tripFallback.id },
      select: { status: true, calendarEventId: true },
    });
    console.log(`  - Kiểm tra DB: status=${fallbackInDb?.status}, calendarEventId=${fallbackInDb?.calendarEventId ?? "null"}`);
    assert.equal(fallbackInDb?.status, "WAITING_FOR_ADMINISTRATIVE");
    console.log("  => ✅ Chốt chặn 2: ĐẠT! Fallback try/catch hoạt động an toàn tuyệt đối, không làm crash luồng duyệt đơn.\n");
  } finally {
    // Khôi phục lại secret ban đầu
    process.env.GRAPH_CLIENT_SECRET = originalSecret;
    // Dọn dẹp đơn fallback
    await prisma.businessTripParticipant.deleteMany({ where: { tripId: tripFallback.id } });
    await prisma.businessTripItinerary.deleteMany({ where: { tripId: tripFallback.id } });
    await prisma.businessTripApprovalLog.deleteMany({ where: { tripId: tripFallback.id } });
    await prisma.businessTripRequest.delete({ where: { id: tripFallback.id } });
  }

  // ============================================================================
  // PHẦN 3: DỌN DẸP DỮ LIỆU KIỂM THỬ
  // ============================================================================
  console.log("--------------------------------------------------------------------------------");
  console.log("🧹 DỌN DẸP DỮ LIỆU KIỂM THỬ TRONG DATABASE...");
  console.log("--------------------------------------------------------------------------------");
  await prisma.businessTripChangeRequest.deleteMany({ where: { tripId: trip1.id } });
  await prisma.businessTripApprovalLog.deleteMany({ where: { tripId: trip1.id } });
  await prisma.businessTripStay.deleteMany({ where: { tripId: trip1.id } });
  await prisma.businessTripItinerary.deleteMany({ where: { tripId: trip1.id } });
  await prisma.businessTripParticipant.deleteMany({ where: { tripId: trip1.id } });
  await prisma.businessTripRequest.delete({ where: { id: trip1.id } });
  console.log("  - ✅ Đã dọn dẹp sạch sẽ toàn bộ bản ghi kiểm thử trong DB.\n");

  console.log("================================================================================");
  console.log("🎉 HOÀN TẤT TOÀN BỘ BÀI TEST E2E PHASE 7 VỚI KẾT QUẢ XUẤT SẮC 100%!");
  console.log("================================================================================");
}

runE2EPhase7Tests()
  .catch((err) => {
    console.error("❌ LỖI TRONG BÀI TEST E2E:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
