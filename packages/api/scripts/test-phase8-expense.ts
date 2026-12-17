import assert from "node:assert/strict";
import { prisma } from "../src/lib/prisma";
import {
  upsertExpenseClaim,
  getExpenseClaim,
  reviewExpenseClaim,
} from "../src/services/business-trip.service";
import type { CurrentUser } from "../src/services/business-trip.service";

const TARGET_DEV_EMAIL = "thanhdnd@coteccons.vn";

async function runPhase8ExpenseTests() {
  console.log("================================================================================");
  console.log("🧪 BẮT ĐẦU TEST PHASE 8: QUẢN LÝ TẠM ỨNG & QUYẾT TOÁN CÔNG TÁC PHÍ");
  console.log("================================================================================\n");

  // 1. Chuẩn bị User Admin
  let adminRecord = await prisma.user.findFirst({
    where: { email: { equals: TARGET_DEV_EMAIL, mode: "insensitive" } },
  });
  if (!adminRecord) {
    adminRecord = await prisma.user.create({
      data: {
        email: TARGET_DEV_EMAIL,
        name: "Đoàn Nhật Thành (Admin QA)",
        role: "ADMIN",
      },
    });
  }

  const currentUser: CurrentUser = {
    id: adminRecord.id,
    email: adminRecord.email,
    name: adminRecord.name,
    role: "ADMIN",
    extraRoles: ["ADMIN"],
  };

  // 2. Tạo phiếu công tác test
  const trip = await prisma.businessTripRequest.create({
    data: {
      code: `BT-EXP-${Date.now().toString().slice(-6)}`,
      title: "Công tác quyết toán dự án Masterise",
      purpose: "Kiểm tra tiến độ và bàn giao căn hộ",
      status: "CONFIRMED",
      requester: { connect: { id: currentUser.id } },
      creator: { connect: { id: currentUser.id } },
      participants: {
        create: [
          {
            fullName: "Đoàn Nhật Thành",
            businessEmail: TARGET_DEV_EMAIL,
            employeeCode: "CCN-01",
            departmentName: "IT",
            phoneNumber: "0900000000",
          },
        ],
      },
      itineraries: {
        create: [
          {
            fromLocation: "Hồ Chí Minh",
            toLocation: "Hà Nội",
            departureTime: new Date(Date.now() + 24 * 60 * 60 * 1000),
            isReturnTrip: false,
          },
        ],
      },
    },
  });

  try {
    console.log(`▶ [Bước 1] Lưu nháp bảng kê quyết toán (DRAFT)...`);
    const draftInput = {
      advanceAmount: 5000000, // Tạm ứng 5.000.000 đ
      notes: "Bảng kê tạm ứng và chi phí khảo sát công trình",
      isSubmit: false,
      items: [
        {
          category: "FLIGHT" as const,
          amount: 3200000,
          currency: "VND",
          invoiceNumber: "HD-VN-00123",
          invoiceDate: "2026-10-29",
          attachmentUrl: "https://coteccons.vn/invoices/vn00123.pdf",
          note: "Vé Vietnam Airlines SGN - HAN",
        },
        {
          category: "HOTEL" as const,
          amount: 1500000,
          currency: "VND",
          invoiceNumber: "HD-MT-987",
          invoiceDate: "2026-10-30",
          attachmentUrl: "https://coteccons.vn/invoices/mt987.pdf",
          note: "Khách sạn Mường Thanh 1 đêm",
        },
        {
          category: "TAXI" as const,
          amount: 650000,
          currency: "VND",
          invoiceNumber: "GRAB-777",
          invoiceDate: "2026-10-30",
          note: "Taxi sân bay Nội Bài về khách sạn",
        },
      ],
    };

    const savedDraft = await upsertExpenseClaim(trip.id, draftInput, currentUser);
    console.log(`  - Trạng thái: ${savedDraft?.status}`);
    console.log(`  - Tiền tạm ứng: ${Number(savedDraft?.advanceAmount)} VNĐ`);
    console.log(`  - Tổng chi thực tế: ${Number(savedDraft?.totalActualAmount)} VNĐ`);
    console.log(`  - Chênh lệch quyết toán: ${Number(savedDraft?.netSettlementAmount)} VNĐ`);

    assert.equal(savedDraft?.status, "DRAFT");
    assert.equal(Number(savedDraft?.advanceAmount), 5000000);
    assert.equal(Number(savedDraft?.totalActualAmount), 5350000); // 3.200.000 + 1.500.000 + 650.000
    assert.equal(Number(savedDraft?.netSettlementAmount), 350000); // Công ty thanh toán thêm 350.000 đ
    assert.equal(savedDraft?.items.length, 3);
    console.log("  => ✅ Bước 1: Lưu nháp và tính toán chênh lệch thành công!\n");

    console.log(`▶ [Bước 2] Nộp bảng kê gửi duyệt (PENDING_APPROVAL)...`);
    const submitInput = {
      ...draftInput,
      isSubmit: true,
      notes: "Kính gửi Kế toán và Trưởng phòng phê duyệt quyết toán",
    };
    const submittedClaim = await upsertExpenseClaim(trip.id, submitInput, currentUser);
    console.log(`  - Trạng thái sau khi nộp: ${submittedClaim?.status}`);
    assert.equal(submittedClaim?.status, "PENDING_APPROVAL");
    assert.ok(submittedClaim?.submittedAt);
    console.log("  => ✅ Bước 2: Nộp bảng kê và chuyển trạng thái PENDING_APPROVAL thành công!\n");

    console.log(`▶ [Bước 3] Quản lý / Kế toán Phê duyệt quyết toán (APPROVED)...`);
    const approvedClaim = await reviewExpenseClaim(
      trip.id,
      { action: "APPROVE", notes: "Chứng từ hợp lệ, đồng ý chi thêm 350.000 đ" },
      currentUser
    );
    console.log(`  - Trạng thái sau phê duyệt: ${approvedClaim.status}`);
    console.log(`  - Người duyệt: ${approvedClaim.reviewedBy?.name}`);
    assert.equal(approvedClaim.status, "APPROVED");
    assert.ok(approvedClaim.reviewedAt);
    console.log("  => ✅ Bước 3: Phê duyệt quyết toán thành công!\n");

    console.log(`▶ [Bước 4] Kế toán Xác nhận đã chi trả / Hoàn tất (PAID)...`);
    const paidClaim = await reviewExpenseClaim(
      trip.id,
      { action: "PAY", notes: "Đã chuyển khoản chi thêm qua tài khoản VCB" },
      currentUser
    );
    console.log(`  - Trạng thái cuối cùng: ${paidClaim.status}`);
    assert.equal(paidClaim.status, "PAID");
    assert.ok(paidClaim.paidAt);
    console.log("  => ✅ Bước 4: Chuyển trạng thái PAID thành công!\n");

    console.log(`▶ [Bước 5] Kiểm tra lấy thông tin qua getExpenseClaim API...`);
    const { claim: queriedClaim } = await getExpenseClaim(trip.id, currentUser);
    assert.equal(queriedClaim?.id, paidClaim.id);
    assert.equal(queriedClaim?.items.length, 3);
    console.log("  => ✅ Bước 5: Truy vấn API getExpenseClaim thành công!\n");
  } finally {
    console.log("🧹 Dọn dẹp dữ liệu kiểm thử...");
    const existingClaim = await prisma.businessTripExpenseClaim.findFirst({ where: { tripId: trip.id } });
    if (existingClaim) {
      await prisma.businessTripExpenseItem.deleteMany({ where: { claimId: existingClaim.id } });
      await prisma.businessTripExpenseClaim.delete({ where: { id: existingClaim.id } });
    }
    await prisma.businessTripItinerary.deleteMany({ where: { tripId: trip.id } });
    await prisma.businessTripParticipant.deleteMany({ where: { tripId: trip.id } });
    await prisma.businessTripRequest.delete({ where: { id: trip.id } });
    console.log("  - ✅ Đã dọn dẹp sạch sẽ CSDL!\n");
  }

  console.log("================================================================================");
  console.log("🎉 TẤT CẢ TEST PHASE 8 (EXPENSE CLAIMS) ĐẠT 100% THÀNH CÔNG!");
  console.log("================================================================================");
}

runPhase8ExpenseTests()
  .catch((err) => {
    console.error("❌ LỖI KIỂM THỬ PHASE 8:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

