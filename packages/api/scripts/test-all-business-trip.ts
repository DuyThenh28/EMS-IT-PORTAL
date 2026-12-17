/**
 * KỊCH BẢN KIỂM THỬ LIÊN HOÀN (END-TO-END FLOW + EMAIL TRIGGER) — BUSINESS TRIP
 * Chạy trong container api:
 *   docker compose exec api npx tsx scripts/test-all-business-trip.ts
 */
import { prisma } from "../src/lib/prisma";
import { emailQueue } from "../src/lib/queue";
import {
  createBusinessTripSchema,
  sendProvisionalTicketSchema,
  createChangeRequestSchema,
} from "../src/validations/business-trip.validation";
import {
  createBusinessTrip,
  sendProvisionalTicket,
  approveBusinessTrip,
  createChangeRequest,
  cancelBusinessTrip,
  rejectBusinessTrip,
  type CurrentUser,
} from "../src/services/business-trip.service";
import { isBtEmailTestMode, resolveBtRecipients } from "../src/workers/business-trip-email.helper";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface StepResult {
  step: string;
  status: "PASS" | "FAIL";
  detail: string;
  expectedSubject?: string;
}

async function main() {
  console.log("================================================================================");
  console.log("🚀 BẮT ĐẦU KIỂM THỬ LIÊN HOÀN END-TO-END + EMAIL TRIGGER (BUSINESS TRIP MODULE)");
  console.log("================================================================================\n");

  const results: StepResult[] = [];
  const createdTripIds: string[] = [];

  // Kiểm tra Safety Override trước khi chạy
  const testModeActive = isBtEmailTestMode();
  const sampleRecipient = resolveBtRecipients(["user1@coteccons.vn"], ["cc1@coteccons.vn"]);
  console.log(
    `🔒 [SAFETY CHECK] Test Mode = ${testModeActive} | Mọi email được ép gửi về: ${sampleRecipient?.to} (CC = [${sampleRecipient?.cc.join(", ")}])\n`
  );
  if (!testModeActive || sampleRecipient?.to !== "thanhdnd@coteccons.vn") {
    throw new Error("❌ Chốt chặn an toàn (Safety Override) chưa bật đúng về thanhdnd@coteccons.vn!");
  }

  // Lấy user mẫu từ DB
  const users = await prisma.user.findMany({ take: 3 });
  if (users.length === 0) {
    throw new Error("❌ Không tìm thấy user nào trong DB để thực hiện test.");
  }

  const requesterUser: CurrentUser = {
    id: users[0].id,
    role: users[0].role,
    extraRoles: [],
    email: users[0].email,
    name: users[0].name || "Nguyễn Văn Tạo Đơn",
    departmentId: users[0].departmentId || undefined,
  };

  const adminApprover: CurrentUser = {
    id: users[1]?.id || users[0].id,
    role: "ADMIN",
    extraRoles: ["ADMIN"],
    email: users[1]?.email || "hanhchinh.vphn@coteccons.vn",
    name: users[1]?.name || "Trần Quản Trị (Admin/BOD)",
    departmentId: users[1]?.departmentId || undefined,
  };

  try {
    // ───────────────────────────────────────────────────────────────────────────
    // BƯỚC 1: TẠO PHIẾU CÔNG TÁC MỚI (CREATE)
    // Phương tiện: FLIGHTS, Hạng vé: BUSINESS + ECONOMY, Nhiều hành khách, Lưu trú: PUBLIC_HOUSE
    // ───────────────────────────────────────────────────────────────────────────
    console.log("▶️ [Bước 1] Tạo phiếu công tác mới (CREATE: Flight + TicketClass + Multi-Passengers + Public House)...");
    const depTime = new Date(Date.now() + 86400000 * 3).toISOString();
    const retTime = new Date(Date.now() + 86400000 * 6).toISOString();

    const createPayload = createBusinessTripSchema.parse({
      title: "Công tác kiểm tra tiến độ dự án trọng điểm Miền Bắc",
      purpose: "Kiểm tra nghiệm thu kỹ thuật & họp Ban chỉ huy công trường Hà Nội",
      departureRegion: "NORTH",
      administrativeRegion: "NORTH",
      isDraft: false,
      estimatePlaneCost: 14500000,
      estimateHotelCost: 3500000,
      estimateOtherCost: 1500000,
      hasCarBooking: true,
      carBookingNote: "Xe đón đoàn tại sân bay Nội Bài về công trường",
      participants: [
        {
          userId: requesterUser.id,
          fullName: requesterUser.name,
          dateOfBirth: "1990-04-12",
          businessEmail: requesterUser.email,
          idCardNumber: "079090001122",
          passportNumber: "C9876543",
          lineManagerEmail: "quanlytructiep@coteccons.vn",
          deptHeadEmail: "giamdocung@coteccons.vn",
        },
        {
          fullName: "Lê Hoàng Nam (Kỹ sư đi cùng)",
          dateOfBirth: "1995-08-25",
          businessEmail: "namlh@coteccons.vn",
          idCardNumber: "079095003344",
          lineManagerEmail: "quanlytructiep@coteccons.vn",
          deptHeadEmail: "giamdocung@coteccons.vn",
        },
        {
          fullName: "Phạm Minh Tuấn (Giám sát đi cùng)",
          dateOfBirth: "1993-11-05",
          businessEmail: "tuanpm@coteccons.vn",
          idCardNumber: "079093005566",
          lineManagerEmail: "quanlytructiep@coteccons.vn",
          deptHeadEmail: "giamdocung@coteccons.vn",
        },
      ],
      itineraries: [
        {
          transport: "FLIGHTS",
          ticketClass: "BUSINESS",
          fromLocation: "TP. Hồ Chí Minh (SGN)",
          toLocation: "Hà Nội (HAN)",
          departureTime: depTime,
          isReturnTrip: false,
          passengerEmails: [requesterUser.email, "namlh@coteccons.vn", "tuanpm@coteccons.vn"],
          note: "Chặng đi sáng sớm",
        },
        {
          transport: "FLIGHTS",
          ticketClass: "ECONOMY",
          fromLocation: "Hà Nội (HAN)",
          toLocation: "TP. Hồ Chí Minh (SGN)",
          departureTime: retTime,
          isReturnTrip: true,
          passengerEmails: [requesterUser.email, "namlh@coteccons.vn", "tuanpm@coteccons.vn"],
          note: "Chặng về tối",
        },
      ],
      stays: [
        {
          stayType: "PUBLIC_HOUSE",
          location: "Nhà khách Bộ Xây Dựng - Quận Hoàn Kiếm, Hà Nội",
          checkInDate: depTime,
          checkOutDate: retTime,
          totalNights: 3,
          passengerEmails: [requesterUser.email, "namlh@coteccons.vn", "tuanpm@coteccons.vn"],
          hotelName: "Nhà khách Bộ Xây Dựng",
          roomStandard: "Phòng đôi tiêu chuẩn (Public House)",
          budgetPerNight: 800000,
          note: "Ưu tiên tầng yên tĩnh",
        },
      ],
      carRequests: [
        {
          pickupPoint: "Sân bay Nội Bài (HAN)",
          dropoffPoint: "Công trường Coteccons Hà Nội",
          startTime: depTime,
          endTime: retTime,
          numberOfPassengers: 3,
          isRoundTrip: true,
          isOvernight: false,
        },
      ],
    });

    const trip1 = await createBusinessTrip(createPayload, requesterUser);
    createdTripIds.push(trip1.id);

    if (
      trip1.status !== "WAITING_FOR_APPROVAL" ||
      trip1.totalSteps !== 2 ||
      trip1.participants.length !== 3 ||
      trip1.itineraries[0].transport !== "FLIGHTS" ||
      trip1.itineraries[0].ticketClass !== "BUSINESS" ||
      trip1.stays[0].stayType !== "PUBLIC_HOUSE"
    ) {
      throw new Error("Dữ liệu lưu DB ở Bước 1 không khớp kỳ vọng");
    }

    results.push({
      step: "Bước 1 - Tạo phiếu mới (CREATE)",
      status: "PASS",
      detail: `Đã tạo #${trip1.code} (3 hành khách có ngày sinh/CCCD, vé BUSINESS/ECONOMY, lưu trú PUBLIC_HOUSE, step=1/2)`,
      expectedSubject: `[EMS - Công tác] ⏳ Yêu cầu phê duyệt: ${trip1.purpose} (${requesterUser.name})`,
    });
    console.log(`   ✅ PASS: Đã tạo #${trip1.code} & đẩy mail Yêu cầu phê duyệt Cấp 1.`);
    await sleep(2500);

    // ───────────────────────────────────────────────────────────────────────────
    // BƯỚC 2: HÀNH CHÍNH GỬI THÔNG TIN VÉ DỰ KIẾN (PROVISIONAL_TICKET)
    // Khi phiếu vẫn đang WAITING_FOR_APPROVAL (PENDING)
    // ───────────────────────────────────────────────────────────────────────────
    console.log("▶️ [Bước 2] Hành chính gửi thông tin vé dự kiến (PROVISIONAL_TICKET khi đơn đang PENDING)...");
    const provisionalPayload = sendProvisionalTicketSchema.parse({
      note: "Hành chính gửi thông tin chuyến bay Vietnam Airlines dự kiến để đoàn sắp xếp lịch làm việc.",
      itineraries: [
        {
          itineraryId: trip1.itineraries[0].id,
          fromLocation: trip1.itineraries[0].fromLocation,
          toLocation: trip1.itineraries[0].toLocation,
          ticketClass: trip1.itineraries[0].ticketClass,
          provisionalFlightNumber: "VN210",
          provisionalDepartureTime: depTime,
          provisionalNote: "Khởi hành 07:00 sáng - Vietnam Airlines (Hạng Thương gia)",
        },
        {
          itineraryId: trip1.itineraries[1].id,
          fromLocation: trip1.itineraries[1].fromLocation,
          toLocation: trip1.itineraries[1].toLocation,
          ticketClass: trip1.itineraries[1].ticketClass,
          provisionalFlightNumber: "VN219",
          provisionalDepartureTime: retTime,
          provisionalNote: "Khởi hành 19:30 tối - Vietnam Airlines (Hạng Phổ thông)",
        },
      ],
    });

    const afterProvisional = await sendProvisionalTicket(trip1.id, provisionalPayload, adminApprover);
    if (!afterProvisional.provisionalTicketSentAt || afterProvisional.itineraries[0].provisionalFlightNumber !== "VN210") {
      throw new Error("Thông tin vé dự kiến chưa được cập nhật vào DB");
    }

    results.push({
      step: "Bước 2 - Gửi vé dự kiến (PROVISIONAL_TICKET)",
      status: "PASS",
      detail: `Đã gửi mã chuyến bay dự kiến VN210 & VN219 khi đơn đang WAITING_FOR_APPROVAL`,
      expectedSubject: `[EMS - Công tác] ✈️ Thông tin vé dự kiến: ${trip1.title}`,
    });
    console.log("   ✅ PASS: Đã cập nhật vé dự kiến & đẩy mail Thông tin vé dự kiến.");
    await sleep(2500);

    // ───────────────────────────────────────────────────────────────────────────
    // BƯỚC 3: PHÊ DUYỆT 2 CẤP (APPROVE CẤP 1 -> CẤP 2)
    // ───────────────────────────────────────────────────────────────────────────
    console.log("▶️ [Bước 3.1] Phê duyệt Cấp 1 (Quản lý trực tiếp)...");
    const afterStep1 = await approveBusinessTrip(
      trip1.id,
      "Quản lý trực tiếp phê duyệt Cấp 1 — Đồng ý lịch trình công tác",
      adminApprover
    );
    if (afterStep1.status !== "WAITING_FOR_APPROVAL" || afterStep1.currentStep !== 2) {
      throw new Error(`Sai trạng thái sau duyệt Cấp 1: status=${afterStep1.status}, step=${afterStep1.currentStep}`);
    }
    console.log("   ✅ PASS Cấp 1: Chuyển sang currentStep = 2/2 (WAITING_FOR_APPROVAL).");
    await sleep(2500);

    console.log("▶️ [Bước 3.2] Phê duyệt Cấp 2 (BOD / Trưởng bộ phận)...");
    const afterStep2 = await approveBusinessTrip(
      trip1.id,
      "BOD phê duyệt cuối cùng Cấp 2 — Chuyển Hành chính xuất vé chính thức",
      adminApprover
    );
    if (afterStep2.status !== "WAITING_FOR_ADMINISTRATIVE") {
      throw new Error(`Sai trạng thái sau duyệt Cấp 2: status=${afterStep2.status}`);
    }

    results.push({
      step: "Bước 3 - Phê duyệt 2 cấp (APPROVE Cấp 1 -> Cấp 2)",
      status: "PASS",
      detail: `Duyệt tuần tự Cấp 1 (step 1->2) và Cấp 2 (status -> WAITING_FOR_ADMINISTRATIVE / Đã phê duyệt)`,
      expectedSubject: `[EMS - Công tác] ✅ Đã phê duyệt: ${trip1.purpose}`,
    });
    console.log("   ✅ PASS Cấp 2: Đơn đã phê duyệt hoàn tất & đẩy mail Đã phê duyệt.");
    await sleep(2500);

    // ───────────────────────────────────────────────────────────────────────────
    // BƯỚC 4: TEST CHỐNG SPAM (ANTI-SPAM TEST)
    // Cố tình gọi lại hàm Duyệt lần 2 trên cùng phiếu đó -> Phải bị chặn bởi State Guard
    // và kiểm tra BullMQ jobId deduplication
    // ───────────────────────────────────────────────────────────────────────────
    console.log("▶️ [Bước 4] Kiểm tra Chống Spam (Anti-Spam State Guard & BullMQ jobId)...");
    const logsCountBeforeSpam = await prisma.emailDeliveryLog.count({
      where: { entityId: trip1.id },
    });

    let blockedByStateGuard = false;
    let blockedErrorMsg = "";
    try {
      await approveBusinessTrip(trip1.id, "Cố tình bấm duyệt lặp lại (Spam)", adminApprover);
    } catch (err: any) {
      blockedByStateGuard = true;
      blockedErrorMsg = err.message || String(err);
    }

    if (!blockedByStateGuard) {
      throw new Error("State Guard KHÔNG chặn được lệnh gọi duyệt lặp lại!");
    }

    // Cố tình đẩy trùng jobId vào BullMQ để xác minh deduplication
    const duplicateJobId = `bt-${trip1.id}-approved-l2-c0`;
    await emailQueue.add(
      "bt-admin-queue",
      { tripId: trip1.id, tripCode: trip1.code, title: trip1.title },
      { jobId: duplicateJobId }
    );
    await sleep(2000);

    const logsCountAfterSpam = await prisma.emailDeliveryLog.count({
      where: { entityId: trip1.id },
    });

    if (logsCountAfterSpam !== logsCountBeforeSpam) {
      throw new Error(
        `Phát hiện gửi trùng email! Trước=${logsCountBeforeSpam}, Sau=${logsCountAfterSpam}`
      );
    }

    results.push({
      step: "Bước 4 - Chống Spam (Anti-Spam Test)",
      status: "PASS",
      detail: `State Guard chặn gọi trùng (${blockedErrorMsg}) & BullMQ jobId chặn tuyệt đối không sinh email thứ 2 (${logsCountBeforeSpam} -> ${logsCountAfterSpam})`,
      expectedSubject: "(Không sinh thêm email)",
    });
    console.log(`   ✅ PASS: State Guard chặn thành công ("${blockedErrorMsg}") & không sinh thêm email nào.`);
    await sleep(2000);

    // ───────────────────────────────────────────────────────────────────────────
    // BƯỚC 5: YÊU CẦU ĐỔI VÉ / ĐỔI NGÀY GIỜ BAY (CHANGE_REQUEST / RESCHEDULE)
    // ───────────────────────────────────────────────────────────────────────────
    console.log("▶️ [Bước 5] Yêu cầu Đổi vé / Đổi ngày giờ bay (CHANGE_REQUEST)...");
    const newDepTime = new Date(Date.now() + 86400000 * 4).toISOString();
    const newRetTime = new Date(Date.now() + 86400000 * 7).toISOString();

    const changePayload = createChangeRequestSchema.parse({
      classify: "UPDATE_SCHEDULE",
      reason: "Chủ đầu tư dời lịch họp nghiệm thu sang ngày hôm sau nên đoàn xin đổi giờ bay.",
      newDepartureTime: newDepTime,
      newReturnTime: newRetTime,
      itineraryId: trip1.itineraries[0].id,
      additionalCost: 500000,
    });

    const changeReq = await createChangeRequest(trip1.id, changePayload, requesterUser);
    if (!changeReq.id || changeReq.classify !== "UPDATE_SCHEDULE") {
      throw new Error("Tạo Change Request đổi lịch trình thất bại");
    }

    results.push({
      step: "Bước 5 - Yêu cầu Đổi vé / Lịch trình (CHANGE_REQUEST)",
      status: "PASS",
      detail: `Đã tạo yêu cầu đổi lịch trình #${changeReq.id} (status=${changeReq.status})`,
      expectedSubject: `[EMS - Công tác] 🔄 Yêu cầu đổi vé / lịch trình: ${trip1.code} - ${trip1.purpose}`,
    });
    console.log("   ✅ PASS: Đã lưu Change Request & đẩy mail Yêu cầu đổi vé / lịch trình.");
    await sleep(2500);

    // ───────────────────────────────────────────────────────────────────────────
    // BƯỚC 6: HỦY CHUYẾN ĐI (CANCEL)
    // ───────────────────────────────────────────────────────────────────────────
    console.log("▶️ [Bước 6] Hủy chuyến đi (CANCEL)...");
    const cancelTestPayload = createBusinessTripSchema.parse({
      ...createPayload,
      title: "Công tác chuẩn bị hủy (Cancel Test)",
      purpose: "Họp trực tiếp tại Hà Nội nhưng chuyển sang online nên hủy đơn",
    });
    const tripForCancel = await createBusinessTrip(cancelTestPayload, requesterUser);
    createdTripIds.push(tripForCancel.id);
    await sleep(1500);

    const cancelledTrip = await cancelBusinessTrip(
      tripForCancel.id,
      "Cuộc họp tại Hà Nội chuyển sang hình thức trực tuyến qua MS Teams nên hủy chuyến công tác.",
      requesterUser
    );

    if (cancelledTrip.status !== "CANCELLED") {
      throw new Error(`Trạng thái sau hủy phải là CANCELLED, nhưng nhận được ${cancelledTrip.status}`);
    }

    results.push({
      step: "Bước 6 - Hủy chuyến đi (CANCEL)",
      status: "PASS",
      detail: `Phiếu #${tripForCancel.code} đã chuyển sang trạng thái CANCELLED`,
      expectedSubject: `[EMS - Công tác] 🚫 Đã hủy chuyến công tác: ${tripForCancel.purpose}`,
    });
    console.log("   ✅ PASS: Đã hủy chuyến đi & đẩy mail Đã hủy chuyến công tác.");
    await sleep(2500);

    // ───────────────────────────────────────────────────────────────────────────
    // BƯỚC 7: TẠO 1 PHIẾU PHỤ ĐỂ TEST LUỒNG TỪ CHỐI (REJECT)
    // ───────────────────────────────────────────────────────────────────────────
    console.log("▶️ [Bước 7] Tạo phiếu phụ #2 để test luồng Từ chối (REJECT)...");
    const createPayload2 = createBusinessTripSchema.parse({
      title: "Công tác khảo sát nhà cung cấp tại Đà Nẵng",
      purpose: "Khảo sát năng lực nhà cung cấp vật tư hoàn thiện khu vực Miền Trung",
      departureRegion: "CENTRAL",
      administrativeRegion: "CENTRAL",
      isDraft: false,
      estimatePlaneCost: 6000000,
      estimateHotelCost: 2000000,
      estimateOtherCost: 500000,
      hasCarBooking: false,
      participants: [
        {
          userId: requesterUser.id,
          fullName: requesterUser.name,
          dateOfBirth: "1990-04-12",
          businessEmail: requesterUser.email,
          idCardNumber: "079090001122",
          lineManagerEmail: "quanlytructiep@coteccons.vn",
          deptHeadEmail: "giamdocung@coteccons.vn",
        },
      ],
      itineraries: [
        {
          transport: "FLIGHTS",
          ticketClass: "ECONOMY",
          fromLocation: "TP. Hồ Chí Minh (SGN)",
          toLocation: "Đà Nẵng (DAD)",
          departureTime: depTime,
          isReturnTrip: false,
          passengerEmails: [requesterUser.email],
        },
      ],
      stays: [
        {
          stayType: "PUBLIC_HOUSE",
          location: "Nhà khách Đà Nẵng",
          checkInDate: depTime,
          checkOutDate: retTime,
          totalNights: 2,
          passengerEmails: [requesterUser.email],
        },
      ],
    });

    const trip2 = await createBusinessTrip(createPayload2, requesterUser);
    createdTripIds.push(trip2.id);
    await sleep(2000);

    const rejectedTrip = await rejectBusinessTrip(
      trip2.id,
      "Chưa đủ hồ sơ đánh giá sơ bộ nhà cung cấp trước khi đi khảo sát trực tiếp.",
      adminApprover
    );

    if (rejectedTrip.status !== "REJECTED") {
      throw new Error(`Trạng thái phiếu #2 phải là REJECTED, nhưng nhận được ${rejectedTrip.status}`);
    }

    results.push({
      step: "Bước 7 - Từ chối yêu cầu (REJECT)",
      status: "PASS",
      detail: `Tạo phiếu phụ #${trip2.code} và từ chối thành công (status = REJECTED)`,
      expectedSubject: `[EMS - Công tác] ❌ Từ chối yêu cầu: ${trip2.purpose}`,
    });
    console.log(`   ✅ PASS: Đã từ chối phiếu #${trip2.code} & đẩy mail Từ chối yêu cầu.`);

    // Đợi Worker xử lý hoàn tất các job trong hàng đợi
    console.log("\n⏳ Đang đợi Email Worker xử lý hoàn tất toàn bộ hàng đợi (4 giây)...");
    await sleep(4000);

    // Truy vấn bảng email_delivery_logs để đối chiếu
    const deliveryLogs = await prisma.emailDeliveryLog.findMany({
      where: { entityId: { in: createdTripIds } },
      orderBy: { createdAt: "asc" },
    });

    console.log("\n================================================================================");
    console.log("📬 DANH SÁCH EMAIL ĐÃ GỬI QUA WORKER (GHI NHẬN TRONG EMAIL_DELIVERY_LOGS):");
    console.log("================================================================================");
    deliveryLogs.forEach((log, idx) => {
      console.log(
        `  ${idx + 1}. [${log.status}] To: ${log.to} | Subject: ${log.subject} | Key: ${log.idempotencyKey}`
      );
    });

    console.log("\n================================================================================");
    console.log("📊 BẢNG TỔNG KẾT KẾT QUẢ 7 BƯỚC KIỂM THỬ:");
    console.log("================================================================================");
    for (const r of results) {
      console.log(`  ✅ ${r.step}: ${r.status}`);
      console.log(`     ↳ Chi tiết: ${r.detail}`);
      console.log(`     ↳ Email Subject: ${r.expectedSubject}`);
    }

    // Dọn dẹp dữ liệu test trong DB sau khi Worker đã gửi xong toàn bộ email
    if (!process.argv.includes("--keep")) {
      await prisma.businessTripRequest.deleteMany({
        where: { id: { in: createdTripIds } },
      });
      console.log(`\n🧹 Đã dọn dẹp sạch ${createdTripIds.length} phiếu test trong Database (sau khi Worker đã gửi xong toàn bộ email).`);
    }

    console.log("\n🎉 HOÀN TẤT 100% KỊCH BẢN TEST LIÊN HOÀN END-TO-END BUSINESS TRIP!");
  } finally {
    await emailQueue.close().catch(() => { });
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("\n❌ KỊCH BẢN TEST THẤT BẠI:", err);
  process.exit(1);
});

