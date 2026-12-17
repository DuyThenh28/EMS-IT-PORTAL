import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "ADMIN" } });
  const hc = await prisma.user.findFirstOrThrow({ where: { email: "uniform.hc@coteccons.vn" } });
  const secretaryVp = await prisma.user.findFirstOrThrow({ where: { email: "uniform.tk.vp@coteccons.vn" } });
  const secretaryCt = await prisma.user.findFirstOrThrow({ where: { email: "uniform.tk.ct@coteccons.vn" } });

  const thunNam = await prisma.uniformItem.findUniqueOrThrow({ where: { code: "THUN_NAM" }, include: { sizes: true } });
  const thunNu = await prisma.uniformItem.findUniqueOrThrow({ where: { code: "THUN_NU" }, include: { sizes: true } });
  const somiNam = await prisma.uniformItem.findUniqueOrThrow({ where: { code: "SOMI_NAM" }, include: { sizes: true } });
  const soTay = await prisma.uniformItem.findUniqueOrThrow({ where: { code: "SOTAY" } });

  const sizeL_ThunNam = thunNam.sizes.find((s) => s.code === "L")!;
  const sizeL_SomiNam = somiNam.sizes.find((s) => s.code === "L")!;
  const sizeXL_ThunNam = thunNam.sizes.find((s) => s.code === "XL")!;
  const sizeXL_SomiNam = somiNam.sizes.find((s) => s.code === "XL")!;
  const sizeM_ThunNu = thunNu.sizes.find((s) => s.code === "M")!;

  const now = new Date();
  const fiscalYear = 2026;

  // Xoá 3 mã test cũ nếu đã tồn tại để chạy lại được nhiều lần
  await prisma.uniformRequest.deleteMany({
    where: { code: { in: ["DP-260929-001", "DP-260929-002", "DP-260929-003"] } },
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. Yêu cầu 1: Chờ duyệt (SUBMITTED) - "Chờ HC chốt"
  // ─────────────────────────────────────────────────────────────────────────────
  const req1 = await prisma.uniformRequest.create({
    data: {
      code: "DP-260929-001",
      fiscalYear,
      status: "SUBMITTED",
      createdById: secretaryVp.id,
      secretaryUserId: secretaryVp.id,
      secretaryName: secretaryVp.name,
      secretaryEmail: secretaryVp.email,
      submittedAt: new Date(now.getTime() - 2 * 3600 * 1000),
      note: "Yêu cầu cấp phát đồng phục thường niên 2026 - Khối Văn phòng (Chờ duyệt)",
      lines: {
        create: [
          {
            employeeKey: "PA:EE24001404",
            employeeName: "Nguyễn Văn Bình",
            employeeCode: "EE24001404",
            employeeEmail: "ee24001404@coteccons.vn",
            khoi: "VP",
            gender: "NAM",
            employmentGroup: "CHINH_THUC",
            itemId: thunNam.id,
            sizeId: sizeL_ThunNam.id,
            qtyRequested: 2,
            qtyApproved: 0,
            qtyIssued: 0,
            status: "PENDING",
          },
          {
            employeeKey: "PA:EE24001404",
            employeeName: "Nguyễn Văn Bình",
            employeeCode: "EE24001404",
            employeeEmail: "ee24001404@coteccons.vn",
            khoi: "VP",
            gender: "NAM",
            employmentGroup: "CHINH_THUC",
            itemId: somiNam.id,
            sizeId: sizeL_SomiNam.id,
            qtyRequested: 3,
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
      actorId: secretaryVp.id,
      reason: "Thư ký nộp yêu cầu cấp phát",
    },
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Yêu cầu 2: Đã duyệt (IN_PROGRESS) - "Chờ cấp"
  // ─────────────────────────────────────────────────────────────────────────────
  const req2 = await prisma.uniformRequest.create({
    data: {
      code: "DP-260929-002",
      fiscalYear,
      status: "IN_PROGRESS",
      createdById: secretaryCt.id,
      secretaryUserId: secretaryCt.id,
      secretaryName: secretaryCt.name,
      secretaryEmail: secretaryCt.email,
      submittedAt: new Date(now.getTime() - 24 * 3600 * 1000),
      note: "Yêu cầu cấp phát đồng phục công trường Landmark A (Đã duyệt, chờ kho xuất hàng)",
      lines: {
        create: [
          {
            employeeKey: "PA:EE25002002",
            employeeName: "Bùi Thanh Long",
            employeeCode: "EE25002002",
            employeeEmail: "ee25002002@coteccons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "CHINH_THUC",
            itemId: thunNam.id,
            sizeId: sizeXL_ThunNam.id,
            qtyRequested: 2,
            qtyApproved: 2,
            qtyIssued: 0,
            status: "APPROVED",
          },
          {
            employeeKey: "PA:EE25002002",
            employeeName: "Bùi Thanh Long",
            employeeCode: "EE25002002",
            employeeEmail: "ee25002002@coteccons.vn",
            khoi: "SITE",
            gender: "NAM",
            employmentGroup: "CHINH_THUC",
            itemId: somiNam.id,
            sizeId: sizeXL_SomiNam.id,
            qtyRequested: 4,
            qtyApproved: 4,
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
        reason: "Thư ký gửi yêu cầu",
        createdAt: new Date(now.getTime() - 24 * 3600 * 1000),
      },
      {
        uniformRequestId: req2.id,
        fromStatus: "SUBMITTED",
        toStatus: "IN_PROGRESS",
        actorId: hc.id,
        reason: "Hành chính đã chốt duyệt đủ số lượng",
        createdAt: new Date(now.getTime() - 12 * 3600 * 1000),
      },
    ],
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. Yêu cầu 3: Đã cấp phát (COMPLETED) - "Chờ xác nhận nhận hàng"
  // ─────────────────────────────────────────────────────────────────────────────
  const req3 = await prisma.uniformRequest.create({
    data: {
      code: "DP-260929-003",
      fiscalYear,
      status: "COMPLETED",
      createdById: secretaryVp.id,
      secretaryUserId: secretaryVp.id,
      secretaryName: secretaryVp.name,
      secretaryEmail: secretaryVp.email,
      submittedAt: new Date(now.getTime() - 48 * 3600 * 1000),
      deliveryDate: new Date(now.getTime() - 6 * 3600 * 1000),
      omCode: "OM-2026-0929",
      note: "Yêu cầu cấp phát khối VP - Kho đã xuất kho và giao bên chuyển phát (Đã cấp phát)",
      lines: {
        create: [
          {
            employeeKey: "PA:EE24001405",
            employeeName: "Phạm Thị Hồng",
            employeeCode: "EE24001405",
            employeeEmail: "ee24001405@coteccons.vn",
            khoi: "VP",
            gender: "NU",
            employmentGroup: "CHINH_THUC",
            itemId: thunNu.id,
            sizeId: sizeM_ThunNu.id,
            qtyRequested: 1,
            qtyApproved: 1,
            qtyIssued: 1,
            status: "FULLY_ISSUED",
          },
          {
            employeeKey: "PA:EE24001405",
            employeeName: "Phạm Thị Hồng",
            employeeCode: "EE24001405",
            employeeEmail: "ee24001405@coteccons.vn",
            khoi: "VP",
            gender: "NU",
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

  // Gắn đợt phát (Issue) cho từng dòng của req3
  const req3Lines = await prisma.uniformRequestLine.findMany({ where: { uniformRequestId: req3.id } });
  for (const l of req3Lines) {
    await prisma.uniformIssue.create({
      data: {
        requestLineId: l.id,
        batchNo: 1,
        quantity: l.qtyApproved,
        issuedById: hc.id,
        issuedAt: new Date(now.getTime() - 6 * 3600 * 1000),
        omCode: "OM-2026-0929",
        deliveryDate: new Date(now.getTime() - 6 * 3600 * 1000),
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
        actorId: secretaryVp.id,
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
        reason: "Kho đã phát đủ toàn bộ số lượng duyệt",
        createdAt: new Date(now.getTime() - 6 * 3600 * 1000),
      },
    ],
  });

  console.log("✅ Đã tạo thành công 3 yêu cầu đồng phục mẫu:");
  console.log("  1. DP-260929-001: SUBMITTED (Chờ HC chốt / Chờ duyệt)");
  console.log("  2. DP-260929-002: IN_PROGRESS (Chờ cấp / Đã duyệt)");
  console.log("  3. DP-260929-003: COMPLETED (Chờ xác nhận nhận hàng / Đã cấp phát)");
}

main()
  .catch((e) => {
    console.error("❌ Lỗi seed:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
