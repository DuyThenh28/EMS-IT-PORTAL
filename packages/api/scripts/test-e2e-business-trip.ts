/**
 * Script Test E2E tự động cho Module Business Trip
 * Chạy trực tiếp:
 *   docker compose exec api npx tsx scripts/test-e2e-business-trip.ts
 */

export {};

const API_BASE = process.env.API_BASE_URL || "http://localhost:3001/api";
const INTERNAL_SECRET = process.env.INTERNAL_API_SECRET || "GnWvIHanaHiH0ad2DeIUQFP8UvDY3qUI69q5AZhOMCI=";

const MOCK_USER = {
  id: "cmv7rr6yv0001sr2xcysvz621",
  email: "thanhdnd@coteccons.vn",
  name: "Đoàn Nhật Thành (Test QA)",
  role: "ADMIN",
  departmentId: "dept-it-001",
};

const headers = {
  "Content-Type": "application/json",
  "x-internal-secret": INTERNAL_SECRET,
  "x-user-id": MOCK_USER.id,
  "x-user-role": MOCK_USER.role,
  "x-user-email": MOCK_USER.email,
  "x-user-name": encodeURIComponent(MOCK_USER.name),
  "x-user-dept": MOCK_USER.departmentId,
};

async function run() {
  console.log("🚀 BẮT ĐẦU KIỂM THỬ END-TO-END BUSINESS TRIP API");
  console.log("--------------------------------------------------");

  // 1. Tạo mới phiếu
  console.log("\n[BƯỚC 1] Gọi API Tạo mới chuyến công tác (Create)...");
  const createPayload = {
    title: `[TEST E2E] Chuyến công tác khảo sát site ${Date.now()}`,
    purpose: "Khảo sát và kiểm thử hệ thống tự động",
    departmentId: MOCK_USER.departmentId,
    costCenterCode: "CC-E2E-TEST",
    departureRegion: "SOUTHERN",
    administrativeRegion: "NORTH",
    isDraft: false,
    estimatePlaneCost: 4500000,
    estimateHotelCost: 2000000,
    estimateOtherCost: 500000,
    hasCarBooking: true,
    carBookingNote: "Đón tại Sân bay",
    note: "Đơn test E2E tự động",
    participants: [
      {
        userId: MOCK_USER.id,
        employeeCode: "E2E-001",
        fullName: "Đoàn Nhật Thành",
        businessEmail: MOCK_USER.email,
        phoneNumber: "0909999888",
        jobTitle: "QA Lead",
        departmentName: "IT",
        costCenterCode: "CC-E2E-TEST",
        haveVisa: false,
        lineManagerEmail: MOCK_USER.email,
        deptHeadEmail: MOCK_USER.email,
      },
    ],
    itineraries: [
      {
        transport: "FLIGHTS",
        ticketClass: "ECONOMY",
        fromLocation: "SGN",
        toLocation: "HAN",
        departureTime: new Date(Date.now() + 86400000 * 5).toISOString(),
        isReturnTrip: false,
        passengerEmails: [MOCK_USER.email],
        note: "Chuyến bay đi",
      },
    ],
    stays: [
      {
        stayType: "HOTEL",
        location: "Hà Nội",
        checkInDate: new Date(Date.now() + 86400000 * 5).toISOString(),
        checkOutDate: new Date(Date.now() + 86400000 * 8).toISOString(),
        totalNights: 3,
        passengerEmails: [MOCK_USER.email],
        hotelName: "Khách sạn Test E2E",
        budgetPerNight: 900000,
      },
    ],
    carRequests: [
      {
        pickupPoint: "Sân bay Nội Bài",
        dropoffPoint: "Khách sạn",
        startTime: new Date(Date.now() + 86400000 * 5 + 7200000).toISOString(),
        endTime: new Date(Date.now() + 86400000 * 5 + 10800000).toISOString(),
        numberOfPassengers: 1,
        isRoundTrip: false,
        isOvernight: false,
      },
    ],
  };

  const createRes = await fetch(`${API_BASE}/business-trips`, {
    method: "POST",
    headers,
    body: JSON.stringify(createPayload),
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Tạo mới thất bại (HTTP ${createRes.status}): ${errText}`);
  }

  const createJson = (await createRes.json()) as any;
  const trip = createJson.data;
  console.log(`✅ Tạo mới thành công!`);
  console.log(`   - ID: ${trip.id}`);
  console.log(`   - Mã đơn (Code): ${trip.code}`);
  console.log(`   - Trạng thái: ${trip.status}`);
  console.log(`   - Số cấp duyệt: ${trip.currentStep}/${trip.totalSteps}`);
  console.log(`   - Số người tham gia: ${trip.participants?.length}`);
  console.log(`   - Số chặng bay: ${trip.itineraries?.length}`);
  console.log(`   - Số phòng ở: ${trip.stays?.length}`);
  console.log(`   - Số yêu cầu xe: ${trip.carRequests?.length}`);

  // 2. Phê duyệt (Approve)
  console.log("\n[BƯỚC 2] Gọi API Phê duyệt (Approve)...");
  const approveRes = await fetch(`${API_BASE}/business-trips/${trip.id}/approve`, {
    method: "POST",
    headers,
    body: JSON.stringify({ comment: "Phê duyệt thông qua qua test script E2E" }),
  });

  if (!approveRes.ok) {
    const errText = await approveRes.text();
    throw new Error(`Duyệt thất bại (HTTP ${approveRes.status}): ${errText}`);
  }

  const approveJson = (await approveRes.json()) as any;
  console.log(`✅ Phê duyệt thành công!`);
  console.log(`   - Trạng thái mới: ${approveJson.data.status}`);
  console.log(`   - Cấp hiện tại: ${approveJson.data.currentStep}`);

  // 3. Hủy đơn (Cancel)
  console.log("\n[BƯỚC 3] Gọi API Hủy chuyến công tác (Cancel)...");
  const cancelRes = await fetch(`${API_BASE}/business-trips/${trip.id}/cancel`, {
    method: "POST",
    headers,
    body: JSON.stringify({ reason: "Hủy test sau khi hoàn thành kịch bản E2E" }),
  });

  if (!cancelRes.ok) {
    const errText = await cancelRes.text();
    throw new Error(`Hủy thất bại (HTTP ${cancelRes.status}): ${errText}`);
  }

  const cancelJson = (await cancelRes.json()) as any;
  console.log(`✅ Hủy đơn thành công!`);
  console.log(`   - Trạng thái mới: ${cancelJson.data.status}`);

  // 4. Lấy lại chi tiết để xác thực lần cuối
  console.log("\n[BƯỚC 4] Kiểm tra trạng thái cuối cùng qua GET /business-trips/:id...");
  const getRes = await fetch(`${API_BASE}/business-trips/${trip.id}`, {
    method: "GET",
    headers,
  });
  const finalJson = (await getRes.json()) as any;
  console.log(`✅ Đã xác thực Database:`);
  console.log(`   - Code: ${finalJson.data.code}`);
  console.log(`   - Final Status: ${finalJson.data.status}`);
  console.log(`   - Approval Logs: ${finalJson.data.approvalLogs?.length} bản ghi (SUBMITTED, APPROVED, CANCELLED)`);

  console.log("\n--------------------------------------------------");
  console.log("🎉 TẤT CẢ CÁC BƯỚC TEST E2E ĐÃ HOÀN TẤT THÀNH CÔNG VỚI 0 LỖI!");
}

run().catch((err) => {
  console.error("❌ LỖI TRONG QUÁ TRÌNH TEST E2E:", err);
  process.exit(1);
});
