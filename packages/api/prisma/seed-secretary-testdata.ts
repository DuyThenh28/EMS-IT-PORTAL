import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const now = new Date();
  const fiscalYear = 2027; // FY2027 (01/07/2026 -> 30/06/2027)

  const secretaryCt = await prisma.user.findFirstOrThrow({
    where: { email: "uniform.tk.ct@coteccons.vn" },
  });
  const hc = await prisma.user.findFirst({
    where: { email: "uniform.hc@coteccons.vn" },
  }) || secretaryCt;

  // Lấy các item và size
  const thunNam = await prisma.uniformItem.findUniqueOrThrow({
    where: { code: "THUN_NAM" },
    include: { sizes: true },
  });
  const somiNam = await prisma.uniformItem.findUniqueOrThrow({
    where: { code: "SOMI_NAM" },
    include: { sizes: true },
  });
  const soTay = await prisma.uniformItem.findUniqueOrThrow({
    where: { code: "SOTAY" },
  });

  const sizeL_Thun = thunNam.sizes.find((s) => s.code === "L")!;
  const sizeL_Somi = somiNam.sizes.find((s) => s.code === "L")!;
  const sizeXL_Thun = thunNam.sizes.find((s) => s.code === "XL")!;
  const sizeXL_Somi = somiNam.sizes.find((s) => s.code === "XL")!;

  console.log("=== 1. TẠO ỨNG VIÊN CHO THÔNG BÁO 'CẦN CẤP ĐỒNG PHỤC' ===");

  // 1.1. Nhân viên MỚI VÀO LÀM (stage: PROBATION)
  // Onboard 2 ngày trước, đang thử việc, chưa nhận đồ
  const empProbationId = "EE26005001";
  await prisma.assetEmployee.upsert({
    where: { id: empProbationId },
    update: {
      code: empProbationId,
      name: "Trần Văn Khải",
      gender: "nam",
      department: "UNC|CHAMPARAMA RESORT & SPA",
      orgStructureId: "CTD_ORG-2026-00334",
      jobTitle: "Site Engineer",
      businessEmail: "khai.tran@unicons.vn",
      businessUnit: "BU-UNC",
      dateEmployment: new Date(now.getTime() - 2 * 86400000), // 2 ngày trước
      officialDate: new Date(now.getTime() + 58 * 86400000), // 58 ngày nữa mới chính thức
      dateQuit: null,
      workerType: "Regular",
    },
    create: {
      id: empProbationId,
      code: empProbationId,
      name: "Trần Văn Khải",
      gender: "nam",
      department: "UNC|CHAMPARAMA RESORT & SPA",
      orgStructureId: "CTD_ORG-2026-00334",
      jobTitle: "Site Engineer",
      businessEmail: "khai.tran@unicons.vn",
      businessUnit: "BU-UNC",
      dateEmployment: new Date(now.getTime() - 2 * 86400000),
      officialDate: new Date(now.getTime() + 58 * 86400000),
      dateQuit: null,
      workerType: "Regular",
    },
  });
  console.log("  ✓ Nhân viên mới vào làm: EE26005001 - Trần Văn Khải (2 ngày trước)");

  // 1.2. Nhân viên VỪA LÊN CHÍNH THỨC (stage: OFFICIAL)
  // Onboard 65 ngày trước, ngày chính thức 5 ngày trước (trong FY2027)
  // Đã nhận đồ đợt thử việc (2 thun nam + 1 sơ mi nam + 1 sổ tay), còn nợ 2 sơ mi nam
  const empOfficialId = "EE26006001";
  await prisma.assetEmployee.upsert({
    where: { id: empOfficialId },
    update: {
      code: empOfficialId,
      name: "Phan Văn Tân",
      gender: "nam",
      department: "UNC|CHAMPARAMA RESORT & SPA",
      orgStructureId: "CTD_ORG-2026-00334",
      jobTitle: "MEP Engineer",
      businessEmail: "tan.phan.test@unicons.vn",
      businessUnit: "BU-UNC",
      dateEmployment: new Date(now.getTime() - 65 * 86400000), // 65 ngày trước
      officialDate: new Date(now.getTime() - 5 * 86400000),   // 5 ngày trước
      dateQuit: null,
      workerType: "Regular",
    },
    create: {
      id: empOfficialId,
      code: empOfficialId,
      name: "Phan Văn Tân",
      gender: "nam",
      department: "UNC|CHAMPARAMA RESORT & SPA",
      orgStructureId: "CTD_ORG-2026-00334",
      jobTitle: "MEP Engineer",
      businessEmail: "tan.phan.test@unicons.vn",
      businessUnit: "BU-UNC",
      dateEmployment: new Date(now.getTime() - 65 * 86400000),
      officialDate: new Date(now.getTime() - 5 * 86400000),
      dateQuit: null,
      workerType: "Regular",
    },
  });

  // Tạo phiếu lịch sử thử việc đã nhận cho Phan Văn Tân
  const closedProbationCode = "DP-260806-6001";
  await prisma.uniformRequest.deleteMany({ where: { code: closedProbationCode } });
  const probReq = await prisma.uniformRequest.create({
    data: {
      code: closedProbationCode,
      fiscalYear,
      status: "CLOSED",
      createdById: secretaryCt.id,
      secretaryUserId: secretaryCt.id,
      secretaryName: secretaryCt.name,
      secretaryEmail: secretaryCt.email,
      submittedAt: new Date(now.getTime() - 60 * 86400000),
      closedAt: new Date(now.getTime() - 55 * 86400000),
      deliveryDate: new Date(now.getTime() - 56 * 86400000),
      omCode: "OM-2026-PROB-6001",
      note: "Áo đợt thử việc - Phan Văn Tân",
      lines: {
        create: [
          {
            employeeKey: `PA:${empOfficialId}`,
            employeeName: "Phan Văn Tân",
            employeeCode: empOfficialId,
            employeeEmail: "tan.phan.test@unicons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "THU_VIEC",
            itemId: thunNam.id,
            sizeId: sizeL_Thun.id,
            qtyRequested: 2,
            qtyApproved: 2,
            qtyIssued: 2,
            status: "RECEIVED",
          },
          {
            employeeKey: `PA:${empOfficialId}`,
            employeeName: "Phan Văn Tân",
            employeeCode: empOfficialId,
            employeeEmail: "tan.phan.test@unicons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "THU_VIEC",
            itemId: somiNam.id,
            sizeId: sizeL_Somi.id,
            qtyRequested: 1,
            qtyApproved: 1,
            qtyIssued: 1,
            status: "RECEIVED",
          },
          {
            employeeKey: `PA:${empOfficialId}`,
            employeeName: "Phan Văn Tân",
            employeeCode: empOfficialId,
            employeeEmail: "tan.phan.test@unicons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "THU_VIEC",
            itemId: soTay.id,
            sizeId: null,
            qtyRequested: 1,
            qtyApproved: 1,
            qtyIssued: 1,
            status: "RECEIVED",
          },
        ],
      },
    },
  });

  // Tạo đợt phát (Issue) cho phiếu thử việc
  const probLines = await prisma.uniformRequestLine.findMany({ where: { uniformRequestId: probReq.id } });
  for (const l of probLines) {
    await prisma.uniformIssue.create({
      data: {
        requestLineId: l.id,
        batchNo: 1,
        quantity: l.qtyApproved,
        issuedById: hc.id,
        issuedAt: new Date(now.getTime() - 56 * 86400000),
        omCode: "OM-2026-PROB-6001",
        deliveryDate: new Date(now.getTime() - 56 * 86400000),
        note: "Đã cấp đợt thử việc",
      },
    });
  }
  // Dòng "Đã nhận" phải có phiếu xác nhận — không có thì ô "Đã nhận" ở khung xem nhanh hiện "—" (26/10/2026).
  // Thư ký xác nhận 3 ngày sau ngày giao, như hàng tới công trường thật.
  await prisma.uniformReceipt.create({
    data: {
      uniformRequestId: probReq.id,
      confirmedById: secretaryCt.id,
      confirmedAt: new Date(now.getTime() - 53 * 86400000),
      note: "Đã nhận đủ hàng đợt thử việc",
    },
  });
  console.log("  ✓ Nhân viên vừa lên chính thức: EE26006001 - Phan Văn Tân (5 ngày trước, còn thiếu 2 sơ mi nam)");

  console.log("\n=== 2. TẠO CÁC PHIẾU YÊU CẦU MẪU CHO THƯ KÝ ===");
  // Xoá các mã test nếu đã có để idempotent
  const testCodes = ["DP-261010-001", "DP-261010-002", "DP-261010-003", "DP-261010-004"];
  await prisma.uniformRequest.deleteMany({ where: { code: { in: testCodes } } });

  // 2.1. Phiếu SUBMITTED — "Chờ HC chốt"
  const req1 = await prisma.uniformRequest.create({
    data: {
      code: "DP-261010-001",
      fiscalYear,
      status: "SUBMITTED",
      createdById: secretaryCt.id,
      secretaryUserId: secretaryCt.id,
      secretaryName: secretaryCt.name,
      secretaryEmail: secretaryCt.email,
      submittedAt: new Date(now.getTime() - 2 * 3600 * 1000),
      lines: {
        create: [
          {
            employeeKey: "PA:EE10000071",
            employeeName: "Lê Mạnh Cường",
            employeeCode: "EE10000071",
            employeeEmail: "cuong.le@unicons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "CHINH_THUC",
            itemId: thunNam.id,
            sizeId: sizeL_Thun.id,
            qtyRequested: 2,
            qtyApproved: 0,
            qtyIssued: 0,
            status: "PENDING",
          },
          {
            employeeKey: "PA:EE10000071",
            employeeName: "Lê Mạnh Cường",
            employeeCode: "EE10000071",
            employeeEmail: "cuong.le@unicons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "CHINH_THUC",
            itemId: somiNam.id,
            sizeId: sizeL_Somi.id,
            qtyRequested: 3,
            qtyApproved: 0,
            qtyIssued: 0,
            status: "PENDING",
          },
          {
            employeeKey: "PA:EE10000071",
            employeeName: "Lê Mạnh Cường",
            employeeCode: "EE10000071",
            employeeEmail: "cuong.le@unicons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "CHINH_THUC",
            itemId: soTay.id,
            sizeId: null,
            qtyRequested: 1,
            qtyApproved: 0,
            qtyIssued: 0,
            status: "PENDING",
          },
        ],
      },
    },
  });
  await prisma.uniformStatusHistory.create({
    data: {
      uniformRequestId: req1.id,
      fromStatus: "DRAFT",
      toStatus: "SUBMITTED",
      actorId: secretaryCt.id,
      reason: "Thư ký gửi yêu cầu cấp phát",
      createdAt: new Date(now.getTime() - 2 * 3600 * 1000),
    },
  });
  console.log("  ✓ Phiếu 1 [DP-261010-001]: SUBMITTED — Chờ HC chốt duyệt");

  // 2.2. Phiếu IN_PROGRESS — "Chờ cấp" (HC đã chốt duyệt đủ số lượng, chờ kho xuất hàng)
  const req2 = await prisma.uniformRequest.create({
    data: {
      code: "DP-261010-002",
      fiscalYear,
      status: "IN_PROGRESS",
      createdById: secretaryCt.id,
      secretaryUserId: secretaryCt.id,
      secretaryName: secretaryCt.name,
      secretaryEmail: secretaryCt.email,
      submittedAt: new Date(now.getTime() - 24 * 3600 * 1000),
      lines: {
        create: [
          {
            employeeKey: "PA:EE18000599",
            employeeName: "Nguyễn Đắc An Bình",
            employeeCode: "EE18000599",
            employeeEmail: "binh.nguyendac@unicons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "CHINH_THUC",
            itemId: thunNam.id,
            sizeId: sizeXL_Thun.id,
            qtyRequested: 2,
            qtyApproved: 2,
            qtyIssued: 0,
            status: "APPROVED",
          },
          {
            employeeKey: "PA:EE18000599",
            employeeName: "Nguyễn Đắc An Bình",
            employeeCode: "EE18000599",
            employeeEmail: "binh.nguyendac@unicons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "CHINH_THUC",
            itemId: somiNam.id,
            sizeId: sizeXL_Somi.id,
            qtyRequested: 3,
            qtyApproved: 3,
            qtyIssued: 0,
            status: "APPROVED",
          },
          {
            employeeKey: "PA:EE18000599",
            employeeName: "Nguyễn Đắc An Bình",
            employeeCode: "EE18000599",
            employeeEmail: "binh.nguyendac@unicons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "CHINH_THUC",
            itemId: soTay.id,
            sizeId: null,
            qtyRequested: 1,
            qtyApproved: 1,
            qtyIssued: 0,
            status: "APPROVED",
          },
        ],
      },
    },
  });
  await prisma.uniformStatusHistory.createMany({
    data: [
      {
        uniformRequestId: req2.id,
        fromStatus: "DRAFT",
        toStatus: "SUBMITTED",
        actorId: secretaryCt.id,
        createdAt: new Date(now.getTime() - 24 * 3600 * 1000),
      },
      {
        uniformRequestId: req2.id,
        fromStatus: "SUBMITTED",
        toStatus: "IN_PROGRESS",
        actorId: hc.id,
        reason: "Hành chính đã duyệt đủ số lượng",
        createdAt: new Date(now.getTime() - 12 * 3600 * 1000),
      },
    ],
  });
  console.log("  ✓ Phiếu 2 [DP-261010-002]: IN_PROGRESS — Chờ cấp");

  // 2.3. Phiếu COMPLETED — "Chờ xác nhận nhận hàng" (Kho đã giao, có ngày giao & OM code)
  const req3 = await prisma.uniformRequest.create({
    data: {
      code: "DP-261010-003",
      fiscalYear,
      status: "COMPLETED",
      createdById: secretaryCt.id,
      secretaryUserId: secretaryCt.id,
      secretaryName: secretaryCt.name,
      secretaryEmail: secretaryCt.email,
      submittedAt: new Date(now.getTime() - 48 * 3600 * 1000),
      deliveryDate: new Date(now.getTime() - 4 * 3600 * 1000), // đã giao 4 giờ trước
      omCode: "OM-2026-CHAMPARAMA-01",
      lines: {
        create: [
          {
            employeeKey: "PA:EE21000763",
            employeeName: "Trần Đức Hùng",
            employeeCode: "EE21000763",
            employeeEmail: "hung.tran@unicons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "CHINH_THUC",
            itemId: thunNam.id,
            sizeId: sizeL_Thun.id,
            qtyRequested: 2,
            qtyApproved: 2,
            qtyIssued: 2,
            status: "FULLY_ISSUED",
          },
          {
            employeeKey: "PA:EE21000763",
            employeeName: "Trần Đức Hùng",
            employeeCode: "EE21000763",
            employeeEmail: "hung.tran@unicons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "CHINH_THUC",
            itemId: somiNam.id,
            sizeId: sizeL_Somi.id,
            qtyRequested: 3,
            qtyApproved: 3,
            qtyIssued: 3,
            status: "FULLY_ISSUED",
          },
          {
            employeeKey: "PA:EE21000763",
            employeeName: "Trần Đức Hùng",
            employeeCode: "EE21000763",
            employeeEmail: "hung.tran@unicons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "CHINH_THUC",
            itemId: soTay.id,
            sizeId: null,
            qtyRequested: 1,
            qtyApproved: 1,
            qtyIssued: 1,
            status: "FULLY_ISSUED",
          },
        ],
      },
    },
  });

  const req3Lines = await prisma.uniformRequestLine.findMany({ where: { uniformRequestId: req3.id } });
  for (const l of req3Lines) {
    await prisma.uniformIssue.create({
      data: {
        requestLineId: l.id,
        batchNo: 1,
        quantity: l.qtyApproved,
        issuedById: hc.id,
        issuedAt: new Date(now.getTime() - 4 * 3600 * 1000),
        omCode: "OM-2026-CHAMPARAMA-01",
        deliveryDate: new Date(now.getTime() - 4 * 3600 * 1000),
        note: "Xuất kho đợt 1 bàn giao vận chuyển",
      },
    });
  }

  await prisma.uniformStatusHistory.createMany({
    data: [
      {
        uniformRequestId: req3.id,
        fromStatus: "DRAFT",
        toStatus: "SUBMITTED",
        actorId: secretaryCt.id,
        createdAt: new Date(now.getTime() - 48 * 3600 * 1000),
      },
      {
        uniformRequestId: req3.id,
        fromStatus: "SUBMITTED",
        toStatus: "IN_PROGRESS",
        actorId: hc.id,
        createdAt: new Date(now.getTime() - 24 * 3600 * 1000),
      },
      {
        uniformRequestId: req3.id,
        fromStatus: "IN_PROGRESS",
        toStatus: "COMPLETED",
        actorId: hc.id,
        reason: "Kho đã phát đủ toàn bộ số lượng duyệt, bàn giao vận chuyển",
        createdAt: new Date(now.getTime() - 4 * 3600 * 1000),
      },
    ],
  });
  console.log("  ✓ Phiếu 3 [DP-261010-003]: COMPLETED — Chờ xác nhận nhận hàng");

  // 2.4. Phiếu DRAFT — "Nháp"
  const req4 = await prisma.uniformRequest.create({
    data: {
      code: "DP-261010-004",
      fiscalYear,
      status: "DRAFT",
      createdById: secretaryCt.id,
      secretaryUserId: secretaryCt.id,
      secretaryName: secretaryCt.name,
      secretaryEmail: secretaryCt.email,
      submittedAt: null,
      note: "Phiếu nháp đang soạn dở cho kỹ sư hiện trường",
      lines: {
        create: [
          {
            employeeKey: "PA:EE24001550",
            employeeName: "Bùi Hà Viễn Đông",
            employeeCode: "EE24001550",
            employeeEmail: "dong.bui@unicons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "CHINH_THUC",
            itemId: thunNam.id,
            sizeId: sizeL_Thun.id,
            qtyRequested: 2,
            qtyApproved: 0,
            qtyIssued: 0,
            status: "PENDING",
          },
          {
            employeeKey: "PA:EE24001550",
            employeeName: "Bùi Hà Viễn Đông",
            employeeCode: "EE24001550",
            employeeEmail: "dong.bui@unicons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "CHINH_THUC",
            itemId: somiNam.id,
            sizeId: sizeL_Somi.id,
            qtyRequested: 3,
            qtyApproved: 0,
            qtyIssued: 0,
            status: "PENDING",
          },
        ],
      },
    },
  });
  console.log("  ✓ Phiếu 4 [DP-261010-004]: DRAFT — Nháp");

  console.log("\n🎉 HOÀN TẤT NẠP DỮ LIỆU TEST CHO THƯ KÝ uniform.tk.ct@coteccons.vn!");
}

main()
  .catch((e) => {
    console.error("❌ Lỗi:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
