import assert from "node:assert/strict";
import { prisma } from "../src/lib/prisma";
import {
  createBusinessTrip,
  approveBusinessTrip,
  sendProvisionalTicket,
  confirmTripFulfillment,
  updateItineraryFulfillment,
  createChangeRequest,
  processChangeRequest,
  CurrentUser,
} from "../src/services/business-trip.service";
import {
  handleBusinessTripApprovalRequest,
  handleBusinessTripProvisionalTicket,
  handleBusinessTripAdminQueue,
  handleBusinessTripChangeRequest,
} from "../src/workers/business-trip-email.helper";

const DEV_TEST_RECIPIENT = "thanhdnd@coteccons.vn";

// Khóa self-approval để kiểm tra nghiêm ngặt chốt chặn bảo mật phân quyền đa cấp (RBAC)
process.env.ALLOW_SELF_APPROVAL = "false";

async function main() {
  console.log("================================================================================");
  console.log("🧪 BẮT ĐẦU KIỂM THỬ KHẮC NGHIỆT (E2E TEST) LUỒNG CỐT LÕI BUSINESS TRIP");
  console.log("================================================================================\n");

  // 0. Tạo người dùng kiểm thử (Users)
  console.log("▶ [Khởi tạo] Chuẩn bị dữ liệu tài khoản kiểm thử...");
  const userA = await prisma.user.upsert({
    where: { email: "usera.qa@coteccons.vn" },
    update: { name: "Nguyễn Văn A (Nhân viên đề xuất)", role: "USER" },
    create: {
      email: "usera.qa@coteccons.vn",
      name: "Nguyễn Văn A (Nhân viên đề xuất)",
      role: "USER",
    },
  });

  const managerUser = await prisma.user.upsert({
    where: { email: "manager.qa@coteccons.vn" },
    update: { name: "Trần Văn Quản Lý (Cấp 1)", role: "USER" },
    create: {
      email: "manager.qa@coteccons.vn",
      name: "Trần Văn Quản Lý (Cấp 1)",
      role: "USER",
    },
  });

  const deptHeadUser = await prisma.user.upsert({
    where: { email: "boss.qa@coteccons.vn" },
    update: { name: "Lê Văn Sếp (Trưởng phòng Cấp 2)", role: "USER" },
    create: {
      email: "boss.qa@coteccons.vn",
      name: "Lê Văn Sếp (Trưởng phòng Cấp 2)",
      role: "USER",
    },
  });

  const adminUser = await prisma.user.upsert({
    where: { email: "admin.qa@coteccons.vn" },
    update: { name: "Phạm Thị Hành Chính (Admin)", role: "ADMIN", extraRoles: "ADMIN" },
    create: {
      email: "admin.qa@coteccons.vn",
      name: "Phạm Thị Hành Chính (Admin)",
      role: "ADMIN",
      extraRoles: "ADMIN",
    },
  });

  const ctxUserA: CurrentUser = {
    id: userA.id,
    email: userA.email,
    name: userA.name,
    role: userA.role,
    extraRoles: [],
  };

  const ctxManager: CurrentUser = {
    id: managerUser.id,
    email: managerUser.email,
    name: managerUser.name,
    role: managerUser.role,
    extraRoles: [],
  };

  const ctxBoss: CurrentUser = {
    id: deptHeadUser.id,
    email: deptHeadUser.email,
    name: deptHeadUser.name,
    role: deptHeadUser.role,
    extraRoles: [],
  };

  const ctxAdmin: CurrentUser = {
    id: adminUser.id,
    email: adminUser.email,
    name: adminUser.name,
    role: adminUser.role,
    extraRoles: ["ADMIN"],
  };

  console.log("  ✓ Đã khởi tạo 4 tài khoản: User A (Requester), Quản lý Cấp 1, Sếp Cấp 2, Hành chính Admin.\n");

  // ============================================================================
  // HÀNH ĐỘNG 1: USER A TẠO ĐƠN CÔNG TÁC
  // (1 máy bay, 2 hành khách đi cùng, ở Public House)
  // ============================================================================
  console.log("--------------------------------------------------------------------------------");
  console.log("▶ [Hành động 1] User A tạo đơn công tác: 1 máy bay, 2 hành khách, ở Public House");
  console.log("--------------------------------------------------------------------------------");

  const departureDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000); // 5 ngày sau
  const returnDate = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000); // 8 ngày sau

  const createdTrip = await createBusinessTrip(
    {
      title: "Công tác giám sát tiến độ dự án Masterise D-Edge",
      purpose: "Họp ban quản lý dự án và kiểm tra hoàn thiện các gói thầu",
      departureRegion: "SOUTHERN",
      administrativeRegion: "NORTH",
      isDraft: false,
      participants: [
        {
          fullName: "Nguyễn Văn A",
          businessEmail: userA.email,
          employeeCode: "CCN-001",
          jobTitle: "Kỹ sư giám sát",
          haveVisa: false,
          lineManagerEmail: managerUser.email,
          deptHeadEmail: deptHeadUser.email,
        },
        {
          fullName: "Trần Đồng Nghiệp B",
          businessEmail: "userb.qa@coteccons.vn",
          employeeCode: "CCN-002",
          jobTitle: "Chuyên viên QA/QC",
          haveVisa: false,
          dateOfBirth: "1994-06-20",
          idCardNumber: "079194000123",
          lineManagerEmail: managerUser.email,
          deptHeadEmail: deptHeadUser.email,
        },
      ],
      itineraries: [
        {
          transport: "FLIGHTS",
          fromLocation: "Hồ Chí Minh (SGN)",
          toLocation: "Hà Nội (HAN)",
          departureTime: departureDate.toISOString(),
          ticketClass: "ECONOMY",
          isReturnTrip: false,
          passengerEmails: [userA.email, "userb.qa@coteccons.vn"],
          note: "Bay buổi sáng trước 11:00",
        },
      ],
      stays: [
        {
          stayType: "PUBLIC_HOUSE",
          hotelName: "Nhà khách Coteccons Hà Nội",
          location: "Hà Nội",
          passengerEmails: [userA.email, "userb.qa@coteccons.vn"],
          checkInDate: departureDate.toISOString(),
          checkOutDate: returnDate.toISOString(),
          totalNights: 3,
          roomStandard: "Phòng đôi tiêu chuẩn",
          note: "Bố trí 2 giường đơn",
        },
      ],
      carRequests: [],
      estimatePlaneCost: 4500000,
      estimateHotelCost: 1800000,
      estimateOtherCost: 500000,
      hasCarBooking: false,
      note: "Kính đề nghị Ban lãnh đạo phê duyệt để kịp đặt vé",
    },
    ctxUserA
  );

  assert.equal(createdTrip.status, "WAITING_FOR_APPROVAL", "Đơn mới gửi phải có status là WAITING_FOR_APPROVAL");
  assert.equal(createdTrip.currentStep, 1, "Cấp duyệt ban đầu phải là 1 (PENDING_L1)");
  assert.equal(createdTrip.totalSteps, 2, "Tổng số cấp duyệt phải là 2 (2-Tier Approval)");
  assert.equal(createdTrip.itineraries.length, 1, "Phải có đúng 1 chặng bay");
  assert.equal(createdTrip.itineraries[0].transport, "FLIGHTS", "Phương tiện bắt buộc là FLIGHTS");
  assert.equal(createdTrip.itineraries[0].ticketClass, "ECONOMY", "Hạng vé phải là ECONOMY");
  assert.equal(createdTrip.stays.length, 1, "Phải có đúng 1 thông tin lưu trú");
  assert.equal(createdTrip.stays[0].stayType, "PUBLIC_HOUSE", "Lưu trú phải là PUBLIC_HOUSE");
  assert.equal(createdTrip.participants.length, 2, "Phải có 2 hành khách");

  console.log(`  ✓ Đơn tạo thành công: Mã [${createdTrip.code}] | Trạng thái: ${createdTrip.status} (Cấp ${createdTrip.currentStep}/${createdTrip.totalSteps})`);
  console.log(`  ✓ Đã lưu đúng: Phương tiện = FLIGHTS, Hạng vé = ECONOMY, Lưu trú = PUBLIC_HOUSE, 2 Hành khách.`);

  // Test gửi mail cấp 1
  const runId = Date.now();
  await handleBusinessTripApprovalRequest({ tripId: createdTrip.id, step: 1 }, { jobId: `test-c1-${runId}` });
  console.log(`  ✓ Email Cấp 1 đã kích hoạt (To: Quản lý cấp 1 -> Đã ép chuyển về ${DEV_TEST_RECIPIENT})\n`);

  // ----------------------------------------------------------------------------
  // KIỂM TRA CHỐT CHẶN BẢO MẬT PHÂN QUYỀN DUYỆT (SECURITY GUARDS)
  // ----------------------------------------------------------------------------
  console.log("  🔒 [Kiểm tra chốt chặn quyền]:");

  // Case A: User A tự duyệt đơn của mình -> PHẢI BỊ CHẶN 403
  try {
    await approveBusinessTrip(createdTrip.id, "Tôi tự duyệt đơn tôi", ctxUserA);
    assert.fail("LỖI: Hệ thống cho phép User A tự phê duyệt đơn của chính mình!");
  } catch (err: any) {
    assert.match(err.message, /tự phê duyệt chuyến công tác của chính mình/i);
    console.log(`    ✓ Chặn thành công User A tự duyệt: "${err.message}"`);
  }

  // Case B: Sếp Cấp 2 (Boss) nhảy cóc vào duyệt Cấp 1 -> PHẢI BỊ CHẶN 403
  try {
    await approveBusinessTrip(createdTrip.id, "Sếp duyệt trước cấp 1", ctxBoss);
    assert.fail("LỖI: Hệ thống cho phép Sếp Cấp 2 duyệt nhảy cóc Cấp 1!");
  } catch (err: any) {
    assert.match(err.message, /Cấp 1 \(Quản lý trực tiếp\)/i);
    console.log(`    ✓ Chặn thành công Sếp nhảy cóc Cấp 1: "${err.message}"`);
  }

  // ============================================================================
  // HÀNH ĐỘNG 2: QUẢN LÝ (CẤP 1) VÀO PHÊ DUYỆT
  // ============================================================================
  console.log("\n--------------------------------------------------------------------------------");
  console.log("▶ [Hành động 2] Quản lý (Cấp 1) phê duyệt đơn công tác");
  console.log("--------------------------------------------------------------------------------");

  const step1ApprovedTrip = await approveBusinessTrip(
    createdTrip.id,
    "Quản lý trực tiếp đồng ý cử 2 nhân sự đi công tác",
    ctxManager
  );

  assert.equal(step1ApprovedTrip.status, "WAITING_FOR_APPROVAL", "Sau Cấp 1, status vẫn là WAITING_FOR_APPROVAL");
  assert.equal(step1ApprovedTrip.currentStep, 2, "Sau Cấp 1, currentStep phải chuyển sang 2 (PENDING_L2)");
  console.log(`  ✓ Cấp 1 duyệt xong: Trạng thái: ${step1ApprovedTrip.status} | Cấp duyệt hiện tại: ${step1ApprovedTrip.currentStep}/${step1ApprovedTrip.totalSteps} (PENDING_L2)`);

  // Test gửi mail cấp 2
  await handleBusinessTripApprovalRequest({ tripId: createdTrip.id, step: 2 }, { jobId: `test-c2-${runId}` });
  console.log(`  ✓ Email Cấp 2 đã gửi cho Sếp (To: Sếp Cấp 2 -> Đã ép chuyển về ${DEV_TEST_RECIPIENT})`);

  // Kiểm tra Quản lý Cấp 1 cố tình duyệt tiếp Cấp 2 -> PHẢI BỊ CHẶN 403!
  try {
    await approveBusinessTrip(createdTrip.id, "Quản lý duyệt tiếp cấp 2", ctxManager);
    assert.fail("LỖI: Quản lý Cấp 1 duyệt lấn sân sang Cấp 2 của Trưởng phòng/BOD!");
  } catch (err: any) {
    assert.match(err.message, /Cấp 2 \(Trưởng phòng\/Ban Giám đốc\)/i);
    console.log(`  🔒 ✓ Chặn thành công Quản lý Cấp 1 duyệt Cấp 2: "${err.message}"\n`);
  }

  // ============================================================================
  // HÀNH ĐỘNG 3: SẾP BẬN, HÀNH CHÍNH GỬI VÉ THAM KHẢO (PROVISIONAL TICKET VJ123)
  // (Đơn đang ở PENDING_L2: Kiểm tra chức năng gửi vé dự kiến chạy độc lập)
  // ============================================================================
  console.log("--------------------------------------------------------------------------------");
  console.log("▶ [Hành động 3] Sếp bận chưa duyệt: Hành chính gửi vé tham khảo (VJ123)");
  console.log("--------------------------------------------------------------------------------");

  const provisionalTrip = await sendProvisionalTicket(
    createdTrip.id,
    {
      flightNumber: "VJ123",
      departureTime: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000 + 8 * 60 * 60 * 1000).toISOString(),
      note: "Hành chính giữ chỗ trước chuyến bay VJ123 lúc 08:30 sáng, đề nghị chuẩn bị CCCD",
    },
    ctxAdmin
  );

  // CHỐT CHẶN LOGIC QUAN TRỌNG:
  // sendProvisionalTicket TUYỆT ĐỐI KHÔNG ĐƯỢC TỰ ĐỔI TRẠNG THÁI THÀNH APPROVED!
  assert.equal(
    provisionalTrip.status,
    "WAITING_FOR_APPROVAL",
    "Gửi vé dự kiến KHÔNG ĐƯỢC tự ý đổi trạng thái đơn sang APPROVED!"
  );
  assert.equal(provisionalTrip.currentStep, 2, "Gửi vé dự kiến KHÔNG ĐƯỢC làm thay đổi currentStep");
  assert.ok(provisionalTrip.provisionalTicketSentAt, "Phải lưu thời gian provisionalTicketSentAt");
  assert.equal(
    provisionalTrip.itineraries[0].provisionalFlightNumber,
    "VJ123",
    "Mã chuyến bay dự kiến phải là VJ123"
  );

  console.log(`  ✓ Đã cập nhật vé dự kiến: [${provisionalTrip.itineraries[0].provisionalFlightNumber}]`);
  console.log(`  ✓ Trạng thái đơn VẪN ĐƯỢC BẢO TOÀN: ${provisionalTrip.status} (Cấp ${provisionalTrip.currentStep}/2 - PENDING_L2)`);

  // Test gửi mail vé dự kiến
  await handleBusinessTripProvisionalTicket(
    {
      tripId: createdTrip.id,
      senderName: adminUser.name,
      senderEmail: adminUser.email,
      note: "Hành chính giữ chỗ trước chuyến bay VJ123 lúc 08:30 sáng",
    },
    { jobId: `test-prov-${runId}` }
  );
  console.log(`  ✓ Email "[EMS - Công tác] ✈️ Thông tin vé dự kiến" đã gửi tới User A & hành khách (Dev recipient: ${DEV_TEST_RECIPIENT})\n`);

  // ============================================================================
  // HÀNH ĐỘNG 4: SẾP (CẤP 2) PHÊ DUYỆT ĐƠN CÔNG TÁC
  // ============================================================================
  console.log("--------------------------------------------------------------------------------");
  console.log("▶ [Hành động 4] Sếp (Cấp 2) vào duyệt đơn công tác");
  console.log("--------------------------------------------------------------------------------");

  const step2ApprovedTrip = await approveBusinessTrip(
    createdTrip.id,
    "Trưởng phòng phê duyệt kế hoạch và chi phí công tác",
    ctxBoss
  );

  assert.equal(
    step2ApprovedTrip.status,
    "WAITING_FOR_ADMINISTRATIVE",
    "Sau khi duyệt Cấp cuối (Step 2), đơn phải chuyển sang WAITING_FOR_ADMINISTRATIVE (hoặc APPROVED)"
  );
  assert.equal(step2ApprovedTrip.currentStep, 2, "currentStep ở bước cuối là 2");
  console.log(`  ✓ Sếp đã phê duyệt hoàn tất: Trạng thái chuyển thành: [${step2ApprovedTrip.status}]`);

  // Test gửi mail cấp hành chính xuất dịch vụ
  await handleBusinessTripAdminQueue(
    { tripId: createdTrip.id },
    { jobId: `test-admin-${runId}` }
  );
  console.log(`  ✓ Email thông báo "[EMS - Công tác] ✅ Đã phê duyệt" đã gửi đến Hành chính & Người đề xuất.\n`);

  // Admin xuất vé và hoàn tất dịch vụ -> Chuyển sang CONFIRMED
  const itineraryId = createdTrip.itineraries[0].id;
  await updateItineraryFulfillment(
    createdTrip.id,
    itineraryId,
    {
      bookingCode: "PNR-VJ123-CCN",
      flightNumber: "VJ123",
      actualCost: 2150000,
      adminNotes: "Đã xuất vé điện tử thành công",
    },
    ctxAdmin
  );

  const confirmedTrip = await confirmTripFulfillment(
    createdTrip.id,
    "Đã xuất vé máy bay và book phòng nhà khách xong",
    ctxAdmin
  );
  assert.equal(confirmedTrip.status, "CONFIRMED", "Sau khi Hành chính hoàn tất, trạng thái là CONFIRMED");
  console.log(`  ✓ Hành chính hoàn tất dịch vụ: Mã PNR [PNR-VJ123-CCN] | Trạng thái: ${confirmedTrip.status}`);

  // ============================================================================
  // HÀNH ĐỘNG 5: USER A XIN ĐỔI LỊCH TRÌNH (RESCHEDULE / UPDATE_SCHEDULE)
  // ============================================================================
  console.log("\n--------------------------------------------------------------------------------");
  console.log("▶ [Hành động 5] User A tạo yêu cầu đổi lịch trình bay (RESCHEDULE)");
  console.log("--------------------------------------------------------------------------------");

  const newFlightDate = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000); // Đổi lùi 1 ngày

  const changeReq = await createChangeRequest(
    createdTrip.id,
    {
      classify: "UPDATE_SCHEDULE",
      reason: "Cuộc họp với Ban Quản lý D-Edge dời sang chiều ngày hôm sau",
      itineraryId: itineraryId,
      newDepartureTime: newFlightDate.toISOString(),
      additionalCost: 350000, // Phí đổi vé 350k
    },
    ctxUserA
  );

  assert.equal(changeReq.status, "WAITING_ADMIN", "Yêu cầu đổi vé phải có trạng thái WAITING_ADMIN");
  console.log(`  ✓ Yêu cầu đổi vé tạo thành công: ID [${changeReq.id}] | Phân loại: ${changeReq.classify} | Trạng thái: ${changeReq.status}`);

  // Test gửi mail yêu cầu đổi vé
  await handleBusinessTripChangeRequest(
    {
      tripId: createdTrip.id,
      changeId: changeReq.id,
    },
    { jobId: `test-cr-${runId}` }
  );
  console.log(`  ✓ Email "Yêu cầu thay đổi lịch trình / đổi vé" đã gửi đến Hành chính`);

  // Hành chính phê duyệt yêu cầu đổi vé
  const processedChange = await processChangeRequest(
    changeReq.id,
    {
      action: "APPROVE",
      adminNotes: "Đã liên hệ đại lý đổi sang chuyến VJ125 bay ngày hôm sau",
      additionalCost: 350000,
    },
    ctxAdmin
  );

  assert.equal(processedChange.status, "APPROVED", "Hành chính duyệt đổi vé thành công");
  console.log(`  ✓ Hành chính xử lý đổi vé: Trạng thái yêu cầu [${processedChange.status}] | Phí phát sinh: 350.000 đ`);

  // Kiểm tra giờ bay của chặng bay đã được cập nhật
  const finalTrip = await prisma.businessTripRequest.findUnique({
    where: { id: createdTrip.id },
    include: { itineraries: true },
  });
  assert.equal(
    finalTrip?.itineraries[0].departureTime.getTime(),
    newFlightDate.getTime(),
    "Giờ bay của chặng bay phải được cập nhật sang giờ mới sau khi duyệt đổi vé"
  );
  console.log(`  ✓ Chặng bay đã được cập nhật giờ bay mới: ${finalTrip?.itineraries[0].departureTime.toLocaleString("vi-VN")}`);

  // Dọn dẹp dữ liệu kiểm thử
  console.log("\n--------------------------------------------------------------------------------");
  console.log("▶ [Dọn dẹp] Xóa dữ liệu phiếu test khỏi DB...");
  await prisma.businessTripChangeRequest.deleteMany({ where: { tripId: createdTrip.id } });
  await prisma.businessTripApprovalLog.deleteMany({ where: { tripId: createdTrip.id } });
  await prisma.businessTripItinerary.deleteMany({ where: { tripId: createdTrip.id } });
  await prisma.businessTripStay.deleteMany({ where: { tripId: createdTrip.id } });
  await prisma.businessTripParticipant.deleteMany({ where: { tripId: createdTrip.id } });
  await prisma.businessTripRequest.delete({ where: { id: createdTrip.id } });
  console.log("  ✓ Đã dọn dẹp sạch sẽ dữ liệu test.");

  console.log("\n================================================================================");
  console.log("🎉 TẤT CẢ 5 HÀNH ĐỘNG KIỂM THỬ E2E CORE BUSINESS TRIP ĐÃ ĐẠT 100% PASS!");
  console.log("================================================================================");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("❌ TEST THẤT BẠI:", err);
    process.exit(1);
  });
