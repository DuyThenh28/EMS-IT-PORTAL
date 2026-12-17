/**
 * Script Test TOÀN BỘ CÁC LUỒNG của Module Business Trip (10 Flows Comprehensive Test)
 * 
 * Luồng 1: Master Data (Nhà công vụ, Chính sách định mức)
 * Luồng 2: Quy trình Lưu nháp (Create Draft -> Update Draft -> Submit)
 * Luồng 3: Bảo mật & Phân quyền Phê duyệt (Chặn tự duyệt, Chặn sai người duyệt)
 * Luồng 4: Yêu cầu cập nhật bổ sung (Request Update -> Resubmit)
 * Luồng 5: Quy trình duyệt đa cấp (Cấp 1 Line Manager -> Cấp 2 Dept Head -> Chờ Hành chính)
 * Luồng 6: Hành chính cấp dịch vụ (Vé máy bay -> Chỗ ở -> Xe đưa đón -> Xác nhận hoàn tất CONFIRMED)
 * Luồng 7: Yêu cầu thay đổi sau hoàn tất (Change Request: Hủy / Đổi vé -> Duyệt Change Request)
 * Luồng 8: Quy trình Từ chối (Reject -> Kiểm tra chặn các thao tác tiếp theo)
 * Luồng 9: Quy trình Hủy phiếu (Cancel -> Kiểm tra chặn hủy lại & chặn người ngoài)
 * Luồng 10: Tra cứu, Bộ lọc & Xem chi tiết (Search, Tabs, Status Filter, Full Relations)
 */

export {};

const API_BASE = process.env.API_BASE_URL || "http://localhost:3001/api";
const INTERNAL_SECRET = process.env.INTERNAL_API_SECRET || "GnWvIHanaHiH0ad2DeIUQFP8UvDY3qUI69q5AZhOMCI=";

// 1. Người tạo phiếu (Requester - User thực tế trong DB)
const USER_REQUESTER = {
  id: "cmvaof4lv003xais3zrlslwo3",
  email: "thotva@coteccons.vn",
  name: "Trần Văn Anh Thơ",
  role: "USER",
  departmentId: "dept-it-001",
};

// 2. Quản lý trực tiếp (Line Manager - Bước 1)
const USER_LINE_MANAGER = {
  id: "cmvaof3zd003jais3sezc82su",
  email: "kieubtt@coteccons.vn",
  name: "Bùi Thị Tuyết Kiều (Line Manager)",
  role: "USER",
  departmentId: "dept-it-001",
};

// 3. Trưởng bộ phận (Dept Head - Bước 2)
const USER_DEPT_HEAD = {
  id: "cmvaof5ar005bais3632l2e0p",
  email: "lanhltk@coteccons.vn",
  name: "Lê Thị Kim Lành (Dept Head)",
  role: "USER",
  departmentId: "dept-it-001",
};

// 4. Quản trị viên / Hành chính (Admin thực tế trong DB)
const USER_ADMIN = {
  id: "cmu6ucwsx0001dhqktj534hf7",
  email: "admin@coteccons.vn",
  name: "Admin Coteccons",
  role: "ADMIN",
  departmentId: "dept-it-001",
};

// 5. Nhân viên khác (Không có thẩm quyền duyệt)
const USER_STRANGER = {
  id: "cmvaof5rl005xais3e5bsgglt",
  email: "tranlth@coteccons.vn",
  name: "La Thị Huyền Trân (Stranger)",
  role: "USER",
  departmentId: "dept-sales-001",
};

function makeHeaders(user: { id: string; email: string; name: string; role: string; departmentId: string }) {
  return {
    "Content-Type": "application/json",
    "x-internal-secret": INTERNAL_SECRET,
    "x-user-id": user.id,
    "x-user-role": user.role,
    "x-user-email": user.email,
    "x-user-name": encodeURIComponent(user.name),
    "x-user-dept": user.departmentId,
  };
}

async function api(path: string, options: { method?: string; user?: any; body?: any } = {}) {
  const method = options.method || "GET";
  const user = options.user || USER_REQUESTER;
  const headers = makeHeaders(user);
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data: any = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, data };
}

let passedCount = 0;
let totalCount = 0;

function assert(condition: boolean, message: string) {
  totalCount++;
  if (condition) {
    passedCount++;
    console.log(`  ✅ [PASS] ${message}`);
  } else {
    console.error(`  ❌ [FAIL] ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function main() {
  console.log("==========================================================================");
  console.log("🔥 KHỞI CHẠY KIỂM THỬ TOÀN DIỆN 10 LUỒNG NGHIỆP VỤ - BUSINESS TRIP MODULE 🔥");
  console.log("==========================================================================\n");

  // --------------------------------------------------------------------------
  // LUỒNG 1: Master Data
  // --------------------------------------------------------------------------
  console.log("📌 [LUỒNG 1] KIỂM TRA MASTER DATA");
  {
    const resHouses = await api("/business-trips/master/official-houses");
    assert(resHouses.status === 200, `Lấy danh sách nhà công vụ thành công (HTTP ${resHouses.status})`);
    assert(Array.isArray(resHouses.data?.data), `Dữ liệu nhà công vụ là một mảng`);

    const resPolicies = await api("/business-trips/master/budget-policies");
    assert(resPolicies.status === 200, `Lấy định mức công tác phí thành công (HTTP ${resPolicies.status})`);
  }

  // --------------------------------------------------------------------------
  // LUỒNG 2: Lưu nháp (Create Draft -> Edit Draft -> Resubmit)
  // --------------------------------------------------------------------------
  console.log("\n📌 [LUỒNG 2] QUY TRÌNH LƯU NHÁP & NỘP PHIẾU (DRAFT -> SUBMIT)");
  let draftTripId = "";
  {
    const createDraftPayload = {
      title: `[DRAFT TEST] Khảo sát dự án Nha Trang ${Date.now()}`,
      purpose: "Lưu tạm bản nháp trước khi gửi duyệt",
      departmentId: "dept-it-001",
      departureRegion: "SOUTHERN",
      administrativeRegion: "CENTRAL",
      isDraft: true,
      estimatePlaneCost: 3000000,
      estimateHotelCost: 1500000,
      estimateOtherCost: 500000,
      participants: [
        {
          userId: USER_REQUESTER.id,
          fullName: USER_REQUESTER.name,
          businessEmail: USER_REQUESTER.email,
          lineManagerEmail: USER_LINE_MANAGER.email,
          deptHeadEmail: USER_DEPT_HEAD.email,
        },
      ],
      itineraries: [
        {
          transport: "FLIGHTS",
          ticketClass: "ECONOMY",
          fromLocation: "SGN",
          toLocation: "CXR",
          departureTime: new Date(Date.now() + 86400000 * 3).toISOString(),
          passengerEmails: [USER_REQUESTER.email],
        },
      ],
      stays: [
        {
          stayType: "HOTEL",
          location: "Nha Trang",
          checkInDate: new Date(Date.now() + 86400000 * 3).toISOString(),
          checkOutDate: new Date(Date.now() + 86400000 * 5).toISOString(),
          totalNights: 2,
          passengerEmails: [USER_REQUESTER.email],
          hotelName: "Khách sạn Nháp",
        },
      ],
    };

    const resDraft = await api("/business-trips", { method: "POST", body: createDraftPayload });
    assert(resDraft.status === 201, `Tạo bản nháp thành công (HTTP ${resDraft.status})`);
    assert(resDraft.data.data.status === "DRAFT", `Trạng thái phiếu là DRAFT`);
    draftTripId = resDraft.data.data.id;

    // Cập nhật bản nháp
    const resUpdate = await api(`/business-trips/${draftTripId}`, {
      method: "PATCH",
      body: {
        title: `[DRAFT UPDATED] Khảo sát dự án Nha Trang (Đã sửa tiêu đề)`,
        note: "Bổ sung thông tin trước khi nộp",
      },
    });
    assert(resUpdate.status === 200, `Cập nhật bản nháp thành công`);
    assert(resUpdate.data.data.title.includes("Đã sửa tiêu đề"), `Tiêu đề mới đã được lưu`);
    assert(resUpdate.data.data.status === "DRAFT", `Trạng thái vẫn giữ DRAFT`);

    // Nộp đơn chính thức (resubmit / submit)
    const resSubmit = await api(`/business-trips/${draftTripId}`, {
      method: "PATCH",
      body: { isDraft: false },
    });
    assert(resSubmit.status === 200, `Nộp phiếu công tác thành công`);
    assert(resSubmit.data.data.status === "WAITING_FOR_APPROVAL", `Trạng thái đã chuyển sang WAITING_FOR_APPROVAL`);
    assert(resSubmit.data.data.currentStep === 1, `Bắt đầu tại bước duyệt 1`);
  }

  // --------------------------------------------------------------------------
  // LUỒNG 3: Bảo mật & Phân quyền Phê duyệt
  // --------------------------------------------------------------------------
  console.log("\n📌 [LUỒNG 3] BẢO MẬT & PHÂN QUYỀN PHÊ DUYỆT (SECURITY CHECKS)");
  {
    // Test 3.1: Người tạo tự duyệt phiếu của mình -> Bị chặn (403 Forbidden)
    const resSelfApprove = await api(`/business-trips/${draftTripId}/approve`, {
      method: "POST",
      user: USER_REQUESTER,
      body: { comment: "Tôi tự duyệt phiếu của mình" },
    });
    assert(
      (resSelfApprove.status === 403 || resSelfApprove.status === 400) &&
      resSelfApprove.data?.error?.includes("không thể tự"),
      `Chặn thành công Người tạo tự duyệt phiếu của mình (HTTP ${resSelfApprove.status})`
    );

    // Test 3.2: Người lạ không được phân công duyệt bước 1 -> Bị chặn
    const resStrangerApprove = await api(`/business-trips/${draftTripId}/approve`, {
      method: "POST",
      user: USER_STRANGER,
      body: { comment: "Tôi duyệt thay" },
    });
    assert(
      resStrangerApprove.status === 403 && resStrangerApprove.data?.error?.includes("không có quyền"),
      `Chặn thành công Người không có thẩm quyền duyệt Bước 1 (HTTP ${resStrangerApprove.status})`
    );
  }

  // --------------------------------------------------------------------------
  // LUỒNG 4: Yêu cầu cập nhật / bổ sung thông tin (REQUEST_UPDATE)
  // --------------------------------------------------------------------------
  console.log("\n📌 [LUỒNG 4] YÊU CẦU CẬP NHẬT & NỘP LẠI (REQUEST_UPDATE -> RESUBMIT)");
  {
    // Quản lý trực tiếp yêu cầu cập nhật
    const resReqUpdate = await api(`/business-trips/${draftTripId}/request-update`, {
      method: "POST",
      user: USER_LINE_MANAGER,
      body: { reason: "Vui lòng chọn khách sạn tiêu chuẩn thấp hơn và cập nhật lại dự toán" },
    });
    assert(resReqUpdate.status === 200, `Quản lý trực tiếp gửi yêu cầu cập nhật thành công`);
    assert(resReqUpdate.data.data.status === "REQUEST_UPDATE", `Trạng thái đã chuyển sang REQUEST_UPDATE`);

    // Người tạo cập nhật và nộp lại
    const resResubmit = await api(`/business-trips/${draftTripId}`, {
      method: "PATCH",
      user: USER_REQUESTER,
      body: {
        isDraft: false,
        estimateHotelCost: 1000000,
        note: "Đã giảm chi phí khách sạn theo yêu cầu của Quản lý",
      },
    });
    assert(resResubmit.status === 200, `Người tạo cập nhật và nộp lại thành công`);
    assert(resResubmit.data.data.status === "WAITING_FOR_APPROVAL", `Trạng thái quay trở lại WAITING_FOR_APPROVAL`);
  }

  // --------------------------------------------------------------------------
  // LUỒNG 5 & 6: Duyệt đa cấp -> Hành chính cấp dịch vụ -> Hoàn tất (CONFIRMED)
  // --------------------------------------------------------------------------
  console.log("\n📌 [LUỒNG 5 & 6] PHÊ DUYỆT ĐA CẤP & HÀNH CHÍNH CẤP DỊCH VỤ (FULFILLMENT -> CONFIRMED)");
  let fulfilledTripId = "";
  let itineraryId = "";
  let stayId = "";
  let carId = "";
  {
    // Tạo 1 phiếu đầy đủ chặng bay, chỗ ở và xe đưa đón
    const createFullPayload = {
      title: `[FULFILL TEST] Công tác Hà Nội chuẩn bị nghiệm thu ${Date.now()}`,
      purpose: "Nghiệm thu phần mềm",
      departmentId: "dept-it-001",
      departureRegion: "SOUTHERN",
      administrativeRegion: "NORTH",
      isDraft: false,
      estimatePlaneCost: 5000000,
      estimateHotelCost: 3000000,
      estimateOtherCost: 500000,
      hasCarBooking: true,
      carBookingNote: "Cần xe đón sân bay",
      participants: [
        {
          userId: USER_REQUESTER.id,
          fullName: USER_REQUESTER.name,
          businessEmail: USER_REQUESTER.email,
          lineManagerEmail: USER_LINE_MANAGER.email,
          deptHeadEmail: USER_DEPT_HEAD.email,
        },
      ],
      itineraries: [
        {
          transport: "FLIGHTS",
          ticketClass: "ECONOMY",
          fromLocation: "SGN",
          toLocation: "HAN",
          departureTime: new Date(Date.now() + 86400000 * 4).toISOString(),
          passengerEmails: [USER_REQUESTER.email],
        },
      ],
      stays: [
        {
          stayType: "HOTEL",
          location: "Hà Nội",
          checkInDate: new Date(Date.now() + 86400000 * 4).toISOString(),
          checkOutDate: new Date(Date.now() + 86400000 * 7).toISOString(),
          totalNights: 3,
          passengerEmails: [USER_REQUESTER.email],
          hotelName: "Mường Thanh Grand",
        },
      ],
      carRequests: [
        {
          pickupPoint: "Sân bay Nội Bài",
          dropoffPoint: "Khách sạn Mường Thanh",
          startTime: new Date(Date.now() + 86400000 * 4 + 7200000).toISOString(),
          endTime: new Date(Date.now() + 86400000 * 4 + 10800000).toISOString(),
          numberOfPassengers: 1,
        },
      ],
    };

    const resCreate = await api("/business-trips", { method: "POST", body: createFullPayload });
    assert(resCreate.status === 201, `Tạo phiếu công tác đầy đủ thành công`);
    const fullTrip = resCreate.data.data;
    fulfilledTripId = fullTrip.id;
    itineraryId = fullTrip.itineraries[0].id;
    stayId = fullTrip.stays[0].id;
    carId = fullTrip.carRequests[0].id;

    // Duyệt Bước 1: Quản lý trực tiếp
    const resApproveStep1 = await api(`/business-trips/${fulfilledTripId}/approve`, {
      method: "POST",
      user: USER_LINE_MANAGER,
      body: { comment: "Quản lý trực tiếp đồng ý phê duyệt" },
    });
    assert(resApproveStep1.status === 200, `Duyệt Bước 1 (Line Manager) thành công`);
    assert(resApproveStep1.data.data.currentStep === 2, `Chuyển sang Bước 2`);

    // Duyệt Bước 2: Trưởng bộ phận
    const resApproveStep2 = await api(`/business-trips/${fulfilledTripId}/approve`, {
      method: "POST",
      user: USER_DEPT_HEAD,
      body: { comment: "Trưởng bộ phận phê duyệt hoàn tất các cấp" },
    });
    assert(resApproveStep2.status === 200, `Duyệt Bước 2 (Dept Head) thành công`);
    assert(
      resApproveStep2.data.data.status === "WAITING_FOR_ADMINISTRATIVE",
      `Hoàn tất cấp duyệt -> Trạng thái chuyển sang WAITING_FOR_ADMINISTRATIVE`
    );

    // Hành chính cấp vé máy bay
    const resTicket = await api(`/business-trips/${fulfilledTripId}/itineraries/${itineraryId}`, {
      method: "PATCH",
      user: USER_ADMIN,
      body: {
        bookingCode: "VN-PNR-8899",
        flightNumber: "VN220",
        actualCost: 4600000,
        adminNotes: "Đã xuất vé Vietnam Airlines",
      },
    });
    assert(resTicket.status === 200, `Hành chính cấp vé máy bay thành công (PNR: VN-PNR-8899)`);

    // Hành chính cấp phòng khách sạn
    const resStay = await api(`/business-trips/${fulfilledTripId}/stays/${stayId}`, {
      method: "PATCH",
      user: USER_ADMIN,
      body: {
        hotelName: "Mường Thanh Grand Hà Nội",
        roomStandard: "Deluxe Single",
        actualCost: 2800000,
        adminNotes: "Đã đặt phòng trực tiếp",
      },
    });
    assert(resStay.status === 200, `Hành chính cấp phòng khách sạn thành công`);

    // Hành chính điều phối xe
    const resCar = await api(`/business-trips/${fulfilledTripId}/cars/${carId}`, {
      method: "PATCH",
      user: USER_ADMIN,
      body: {
        carMethod: "COMPANY_CAR",
        assignedCarNumber: "29A-999.88",
        driverName: "Nguyễn Văn Lái Xe",
        driverPhone: "0912345678",
        status: "ASSIGNED",
      },
    });
    assert(resCar.status === 200, `Hành chính điều phối xe thành công (Tài xế: Nguyễn Văn Lái Xe)`);

    // Hành chính xác nhận hoàn tất (Fulfill Confirm)
    const resConfirm = await api(`/business-trips/${fulfilledTripId}/fulfill-confirm`, {
      method: "POST",
      user: USER_ADMIN,
      body: { comment: "Đã xuất toàn bộ vé và dịch vụ hoàn chỉnh" },
    });
    assert(resConfirm.status === 200, `Hành chính xác nhận hoàn tất thành công`);
    assert(resConfirm.data.data.status === "CONFIRMED", `Trạng thái phiếu đã chuyển sang CONFIRMED`);
    assert(Number(resConfirm.data.data.actualCost) === 7400000, `Tổng chi phí thực tế chính xác = 7,400,000 VND`);
  }

  // --------------------------------------------------------------------------
  // LUỒNG 7: Yêu cầu thay đổi sau hoàn tất (CHANGE REQUEST)
  // --------------------------------------------------------------------------
  console.log("\n📌 [LUỒNG 7] YÊU CẦU THAY ĐỔI LỊCH TRÌNH / HỦY VÉ (CHANGE REQUEST)");
  {
    // Người tạo gửi Change Request
    const resChangeReq = await api(`/business-trips/${fulfilledTripId}/change-requests`, {
      method: "POST",
      user: USER_REQUESTER,
      body: {
        classify: "UPDATE_SCHEDULE",
        reason: "Đối tác đổi lịch họp muộn hơn 1 ngày, cần dời ngày bay",
        additionalCost: 350000,
      },
    });
    assert(resChangeReq.status === 201, `Gửi Change Request thành công`);
    const changeReqId = resChangeReq.data.data.id;
    assert(resChangeReq.data.data.status === "WAITING_ADMIN", `Trạng thái Change Request là WAITING_ADMIN`);

    // Hành chính xử lý chấp thuận Change Request
    const resProcessChange = await api(`/business-trips/change-requests/${changeReqId}/process`, {
      method: "POST",
      user: USER_ADMIN,
      body: {
        action: "APPROVE",
        adminNotes: "Đã liên hệ hãng hàng không đổi chuyến thành công",
        additionalCost: 350000,
      },
    });
    assert(resProcessChange.status === 200, `Hành chính duyệt Change Request thành công`);
    assert(resProcessChange.data.data.status === "APPROVED", `Trạng thái Change Request đã chuyển sang APPROVED`);
  }

  // --------------------------------------------------------------------------
  // LUỒNG 8: Quy trình Từ chối (REJECT)
  // --------------------------------------------------------------------------
  console.log("\n📌 [LUỒNG 8] QUY TRÌNH TỪ CHỐI PHIẾU CÔNG TÁC (REJECT)");
  {
    const resCreateRejectTest = await api("/business-trips", {
      method: "POST",
      body: {
        title: `[REJECT TEST] Khảo sát chi phí cao ${Date.now()}`,
        purpose: "Test từ chối",
        departmentId: "dept-it-001",
        departureRegion: "SOUTHERN",
        administrativeRegion: "CENTRAL",
        isDraft: false,
        estimatePlaneCost: 15000000,
        participants: [
          {
            userId: USER_REQUESTER.id,
            fullName: USER_REQUESTER.name,
            businessEmail: USER_REQUESTER.email,
            lineManagerEmail: USER_LINE_MANAGER.email,
          },
        ],
      },
    });
    assert(resCreateRejectTest.status === 201, `Tạo phiếu cho kịch bản từ chối thành công`);
    const rejectTripId = resCreateRejectTest.data.data.id;

    // Line Manager từ chối phiếu kèm lý do bắt buộc
    const resReject = await api(`/business-trips/${rejectTripId}/reject`, {
      method: "POST",
      user: USER_LINE_MANAGER,
      body: { reason: "Chi phí quá cao so với ngân sách dự án, không duyệt chuyến này" },
    });
    assert(resReject.status === 200, `Từ chối phiếu thành công`);
    assert(resReject.data.data.status === "REJECTED", `Trạng thái phiếu đã chuyển sang REJECTED`);

    // Kiểm tra chặn: Không cho phép duyệt hoặc hủy phiếu đã bị từ chối
    const resApproveAfterReject = await api(`/business-trips/${rejectTripId}/approve`, {
      method: "POST",
      user: USER_ADMIN,
      body: { comment: "Thử duyệt phiếu đã từ chối" },
    });
    assert(resApproveAfterReject.status === 400, `Chặn duyệt phiếu đã bị REJECTED thành công (HTTP 400)`);

    const resCancelAfterReject = await api(`/business-trips/${rejectTripId}/cancel`, {
      method: "POST",
      user: USER_REQUESTER,
      body: { reason: "Thử hủy phiếu đã từ chối" },
    });
    assert(resCancelAfterReject.status === 400, `Chặn hủy phiếu đã bị REJECTED thành công (HTTP 400)`);
  }

  // --------------------------------------------------------------------------
  // LUỒNG 9: Quy trình Hủy phiếu (CANCEL)
  // --------------------------------------------------------------------------
  console.log("\n📌 [LUỒNG 9] QUY TRÌNH HỦY PHIẾU CÔNG TÁC (CANCEL)");
  {
    const resCreateCancelTest = await api("/business-trips", {
      method: "POST",
      body: {
        title: `[CANCEL TEST] Đơn chuẩn bị hủy ${Date.now()}`,
        purpose: "Test hủy phiếu",
        departmentId: "dept-it-001",
        departureRegion: "SOUTHERN",
        administrativeRegion: "CENTRAL",
        isDraft: false,
        estimatePlaneCost: 2000000,
        participants: [
          {
            userId: USER_REQUESTER.id,
            fullName: USER_REQUESTER.name,
            businessEmail: USER_REQUESTER.email,
            lineManagerEmail: USER_LINE_MANAGER.email,
          },
        ],
      },
    });
    assert(resCreateCancelTest.status === 201, `Tạo phiếu cho kịch bản hủy thành công`);
    const cancelTripId = resCreateCancelTest.data.data.id;

    // Người lạ không được phép hủy
    const resStrangerCancel = await api(`/business-trips/${cancelTripId}/cancel`, {
      method: "POST",
      user: USER_STRANGER,
      body: { reason: "Người ngoài hủy trộm" },
    });
    assert(resStrangerCancel.status === 403, `Chặn người ngoài hủy phiếu thành công (HTTP 403)`);

    // Chính chủ hủy phiếu
    const resCancel = await api(`/business-trips/${cancelTripId}/cancel`, {
      method: "POST",
      user: USER_REQUESTER,
      body: { reason: "Kế hoạch công tác bị hoãn, chủ động hủy phiếu" },
    });
    assert(resCancel.status === 200, `Chính chủ hủy phiếu thành công`);
    assert(resCancel.data.data.status === "CANCELLED", `Trạng thái phiếu đã chuyển sang CANCELLED`);

    // Không cho phép hủy lại phiếu đã CANCELLED
    const resCancelAgain = await api(`/business-trips/${cancelTripId}/cancel`, {
      method: "POST",
      user: USER_REQUESTER,
      body: { reason: "Hủy lại lần nữa" },
    });
    assert(resCancelAgain.status === 400, `Chặn hủy lại phiếu đã CANCELLED thành công (HTTP 400)`);
  }

  // --------------------------------------------------------------------------
  // LUỒNG 10: Tra cứu, Bộ lọc & Xem chi tiết (SEARCH, FILTERS, DETAIL)
  // --------------------------------------------------------------------------
  console.log("\n📌 [LUỒNG 10] TRA CỨU, BỘ LỌC TABS & XEM CHI TIẾT ĐẦY ĐỦ");
  {
    // Tab của tôi
    const resMy = await api("/business-trips?tab=my_requests&page=1&limit=5", {
      user: USER_REQUESTER,
    });
    assert(resMy.status === 200, `Truy vấn tab 'my_requests' thành công`);
    assert(Array.isArray(resMy.data?.data), `Kết quả danh sách trả về mảng dữ liệu (Tổng: ${resMy.data?.meta?.total} đơn)`);

    // Filter theo trạng thái CONFIRMED
    const resConfirmed = await api("/business-trips?status=CONFIRMED&limit=5", {
      user: USER_ADMIN,
    });
    assert(resConfirmed.status === 200, `Lọc theo trạng thái CONFIRMED thành công`);
    assert(Array.isArray(resConfirmed.data?.data), `Kết quả lọc CONFIRMED là mảng`);

    // Filter theo trạng thái REJECTED
    const resRejected = await api("/business-trips?status=REJECTED&limit=5", {
      user: USER_ADMIN,
    });
    assert(resRejected.status === 200, `Lọc theo trạng thái REJECTED thành công`);
    assert(Array.isArray(resRejected.data?.data), `Kết quả lọc REJECTED là mảng`);

    // Xem chi tiết phiếu hoàn tất cùng toàn bộ quan hệ
    const resDetail = await api(`/business-trips/${fulfilledTripId}`);
    assert(resDetail.status === 200, `Lấy chi tiết phiếu hoàn tất thành công`);
    const d = resDetail.data.data;
    assert(d.participants?.length > 0, `Chi tiết có danh sách người tham gia`);
    assert(d.itineraries?.length > 0, `Chi tiết có danh sách chặng bay`);
    assert(d.stays?.length > 0, `Chi tiết có danh sách chỗ ở`);
    assert(d.carRequests?.length > 0, `Chi tiết có danh sách điều xe`);
    assert(d.approvalLogs?.length > 0, `Chi tiết có lịch sử phê duyệt (Approval Logs)`);
    assert(d.changeRequests?.length > 0, `Chi tiết có danh sách yêu cầu thay đổi (Change Requests)`);
  }

  console.log("\n==========================================================================");
  console.log(`🎉 HOÀN THÀNH TẤT CẢ CÁC TEST: ${passedCount}/${totalCount} BƯỚC ĐẠT (100% PASS)`);
  console.log("==========================================================================");
}

main().catch((err) => {
  console.error("\n💥 LỖI XẢY RA TRONG QUÁ TRÌNH KIỂM THỬ:", err.message);
  process.exit(1);
});
