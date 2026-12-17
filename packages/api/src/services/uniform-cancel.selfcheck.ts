/**
 * Tự kiểm luồng HUỶ / ĐỀ NGHỊ HUỶ (17/11/2026) trên DB thật, dữ liệu tạm — dọn sạch khi xong.
 * Chạy: npx ts-node src/services/uniform-cancel.selfcheck.ts
 *
 * Kịch bản: yêu cầu 2 người (A, B) đã gửi →
 *   1. P.HC chốt; thư ký huỷ riêng A (chưa cấp) ⇒ huỷ ngay.
 *   2. P.HC cấp cho B (trừ kho 1); thư ký huỷ ⇒ BỊ CHẶN (HC 19/11/2026, bỏ Đề nghị huỷ).
 *   3. Đề nghị huỷ cũ còn chờ: cấp thêm bị chặn; P.HC từ chối / thư ký rút được.
 *   4. P.HC tự huỷ ⇒ Đã huỷ, kho cộng lại 1, có phiếu nhận lại.
 */
import { prisma } from "../lib/prisma";
import { LINE_STATUS, REQUEST_STATUS } from "../lib/uniform-constants";
import { approveLines, issueLines } from "./uniform-request.service";
import { cancelOrRequest, listPendingCancels, resolveCancel, withdrawCancel } from "./uniform-cancel.service";

function check(cond: unknown, msg: string) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`  ok  ${msg}`);
}

async function onHand(itemId: string, sizeId: string) {
  const agg = await prisma.uniformStockTransaction.aggregate({ where: { itemId, sizeId }, _sum: { quantity: true } });
  return agg._sum.quantity ?? 0;
}

async function main() {
  const actor = await prisma.user.findFirstOrThrow({ select: { id: true } });
  // Món có size còn tồn ≥ 2.
  const sizes = await prisma.uniformSize.findMany({ select: { id: true, itemId: true, code: true }, take: 200 });
  let pick: { id: string; itemId: string; code: string } | null = null;
  for (const z of sizes) if ((await onHand(z.itemId, z.id)) >= 3) { pick = z; break; }
  if (!pick) throw new Error("Không có size nào còn tồn ≥ 2");
  const before = await onHand(pick.itemId, pick.id);
  const code = `DP-SELFTEST-${Date.now().toString(36).toUpperCase()}`;
  const req = await prisma.uniformRequest.create({
    data: {
      code, fiscalYear: 2099, createdById: actor.id, secretaryUserId: actor.id, secretaryName: "Selfcheck",
      status: REQUEST_STATUS.SUBMITTED, submittedAt: new Date(),
      lines: {
        create: ["A", "B"].map((x) => ({
          employeeKey: `SELFTEST:${x}`, employeeName: `Selftest ${x}`, khoi: "VP",
          itemId: pick!.itemId, sizeId: pick!.id, qtyRequested: x === "B" ? 2 : 1, status: LINE_STATUS.PENDING,
        })),
      },
    },
    include: { lines: true },
  });
  const lineA = req.lines.find((l) => l.employeeKey === "SELFTEST:A")!;
  const lineB = req.lines.find((l) => l.employeeKey === "SELFTEST:B")!;
  const createdDocs: string[] = [];
  try {
    console.log(`Yêu cầu ${code} · món ${pick.code} · tồn ${before}`);
    await approveLines(req.id, req.lines.map((l) => ({ lineId: l.id, qtyApproved: l.qtyRequested })), actor.id);

    const r1 = await cancelOrRequest(req.id, "SELFTEST:A", actor.id, "A không nhận việc", false);
    check(r1.result === "CANCELLED", "chưa cấp ⇒ thư ký huỷ riêng A ngay");
    check((await prisma.uniformRequestLine.findUnique({ where: { id: lineA.id } })) === null, "A chưa cấp gì ⇒ xoá khỏi yêu cầu");

    await issueLines(req.id, [{ lineId: lineB.id, quantity: 1 }], actor.id, { omCode: "OM-SELFTEST", deliveryDate: new Date(Date.now() + 86_400_000) });
    check((await onHand(pick.itemId, pick.id)) === before - 1, "cấp B ⇒ kho −1");

    // HC 19/11/2026: đã cấp ⇒ thư ký không huỷ / đề nghị huỷ nữa.
    await cancelOrRequest(req.id, null, actor.id, "Dự án dừng", false).then(
      () => check(false, "đã cấp ⇒ thư ký huỷ phải bị chặn"),
      (e) => check(/không huỷ được nữa/.test(String(e.message)), `đã cấp ⇒ thư ký huỷ bị chặn: ${e.message}`),
    );
    check((await prisma.uniformCancelRequest.count({ where: { uniformRequestId: req.id } })) === 0, "không tạo đề nghị huỷ");

    // Đề nghị huỷ cũ (tạo trước 19/11) còn chờ: cấp thêm bị chặn, P.HC vẫn từ chối / duyệt được.
    const legacy = () => prisma.uniformCancelRequest.create({ data: { uniformRequestId: req.id, employeeKey: null, reason: "cũ", requestedById: actor.id } });
    const old1 = await legacy();
    check((await listPendingCancels()).some((c) => c.id === old1.id && c.issuedQty === 1), "đề nghị cũ hiện trong hàng chờ P.HC, đã cấp 1");
    await issueLines(req.id, [{ lineId: lineB.id, quantity: 1 }], actor.id, {}).then(
      () => check(false, "cấp trong lúc chờ huỷ phải bị chặn"),
      (e) => check(/duyệt huỷ/.test(String(e.message)), `cấp thêm bị chặn: ${e.message}`),
    );
    await resolveCancel(old1.id, actor.id, { action: "REJECT", reason: "Hàng đã gửi" });
    const afterReject = await prisma.uniformRequest.findUniqueOrThrow({ where: { id: req.id } });
    check(afterReject.status !== REQUEST_STATUS.CANCELLED, `từ chối ⇒ yêu cầu chạy tiếp (${afterReject.status})`);
    const old2 = await legacy();
    await withdrawCancel(old2.id, actor.id);
    check((await listPendingCancels()).every((c) => c.requestId !== req.id), "rút đề nghị ⇒ hết chờ");

    // P.HC tự huỷ ⇒ nhập lại kho.
    const res = await cancelOrRequest(req.id, null, actor.id, "P.HC huỷ", true);
    const final = await prisma.uniformRequest.findUniqueOrThrow({ where: { id: req.id }, include: { lines: true } });
    check(final.lines.length === 1, "chỉ còn dòng B (có lịch sử cấp / nhập lại kho)");
    check(final.status === REQUEST_STATUS.CANCELLED, "duyệt ⇒ yêu cầu Đã huỷ");
    check(final.lines.every((l) => l.status === LINE_STATUS.CANCELLED && l.qtyIssued === 0), "mọi dòng CANCELLED, đã cấp về 0");
    check((await onHand(pick.itemId, pick.id)) === before, "kho cộng lại đúng số trước khi cấp");
    check(!!res.returnedDocument, `có phiếu nhận lại ${res.returnedDocument?.code}`);
    if (res.returnedDocument) createdDocs.push(res.returnedDocument.id);
    console.log("TẤT CẢ OK");
  } finally {
    // Dọn: giao dịch kho + phiếu + yêu cầu tạm.
    const lineIds = req.lines.map((l) => l.id);
    const issues = await prisma.uniformIssue.findMany({ where: { requestLineId: { in: lineIds } }, select: { stockTransactionId: true } });
    const trxIds = issues.map((i) => i.stockTransactionId).filter((x): x is string => !!x);
    const docs = await prisma.uniformCancelRequest.findMany({ where: { uniformRequestId: req.id, stockDocumentId: { not: null } }, select: { stockDocumentId: true } });
    await prisma.uniformIssue.deleteMany({ where: { requestLineId: { in: lineIds } } });
    await prisma.uniformStockTransaction.deleteMany({ where: { id: { in: trxIds } } });
    const docIds = [...new Set([...docs.map((d) => d.stockDocumentId!), ...createdDocs])];
    if (docIds.length) {
      await prisma.uniformStockDocumentLine.deleteMany({ where: { documentId: { in: docIds } } }).catch(() => undefined);
      await prisma.uniformStockDocument.deleteMany({ where: { id: { in: docIds } } });
    }
    await prisma.uniformRequest.delete({ where: { id: req.id } });
    console.log(`Đã dọn dữ liệu tạm. Tồn ${pick.code} hiện ${await onHand(pick.itemId, pick.id)} (trước ${before})`);
    await prisma.$disconnect();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
