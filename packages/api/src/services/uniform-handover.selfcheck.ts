/**
 * Tự kiểm CHUYỂN GIAO (18/11/2026) trên DB thật, dữ liệu tạm — dọn sạch khi xong.
 * Chạy: npx ts-node --transpile-only src/services/uniform-handover.selfcheck.ts
 *
 * Kịch bản Thy: A (thử việc) được giao 2 thun + 1 sơ mi, nghỉ không nhận. B (chính thức) đang có yêu cầu chờ cấp
 * sơ mi bằng đúng số còn được nhận. Thư ký chuyển 1 sơ mi của A cho B, giữ lại 2 thun.
 *   ⇒ chuyển xong ngay (không chờ P.HC); A tự ghi đã nhận rồi giảm về 0 sơ mi; B có yêu cầu nguồn TRANSFER đã đóng;
 *     yêu cầu chờ của B tự giảm 1 sơ mi; 2 thun hiện ở "Đồ đang giữ". Sau đó chuyển tiếp 2 thun đang giữ.
 */
import { prisma } from "../lib/prisma";
import { LINE_STATUS, REQUEST_STATUS, isShirtItem } from "../lib/uniform-constants";
import { confirmReceipt, getEntitlement } from "./uniform-request.service";
import { listHeldItems, submitHandover } from "./uniform-handback.service";
import type { UniformActor } from "../lib/uniform-authz";

function check(cond: unknown, msg: string) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`  ok  ${msg}`);
}

async function main() {
  const hc = await prisma.user.findFirstOrThrow({ where: { email: "thynm@coteccons.vn" }, select: { id: true } });
  const actor: UniformActor = { userId: hc.id, coreRole: "ADMIN", uniformRoles: ["HC"], scopes: [] } as unknown as UniformActor;

  // B: nhân viên đang làm, còn được nhận ≥ 2 sơ mi; C: còn được nhận ≥ 2 thun.
  const emps = await prisma.assetEmployee.findMany({ where: { dateQuit: null, hireRescindedAt: null }, select: { id: true }, take: 300, orderBy: { updatedAt: "desc" } });
  let B: { key: string; itemId: string } | null = null;
  let C: { key: string; itemId: string } | null = null;
  for (const e of emps) {
    const key = `PA:${e.id}`;
    const ent = await getEntitlement(key).catch(() => null);
    if (!ent || ent.blocked) continue;
    const somi = ent.perItem.find((r) => isShirtItem(r.itemCode) && /sơ mi/i.test(r.itemName) && r.remaining >= 2);
    const thun = ent.perItem.find((r) => isShirtItem(r.itemCode) && /thun/i.test(r.itemName) && r.remaining >= 2);
    if (!B && somi) B = { key, itemId: somi.itemId };
    else if (!C && thun && (!B || key !== B.key)) C = { key, itemId: thun.itemId };
    if (B && C) break;
  }
  if (!B || !C) throw new Error("Không tìm được người nhận phù hợp");
  const sizeOf = async (itemId: string) => (await prisma.uniformSize.findFirstOrThrow({ where: { itemId }, select: { id: true } })).id;
  const somiSize = await sizeOf(B.itemId);
  const thunSize = await sizeOf(C.itemId);
  const bEnt = await getEntitlement(B.key);
  const bRemaining = bEnt.perItem.find((r) => r.itemId === B!.itemId)!.remaining;

  const created: string[] = [];
  let quitSet = false;
  try {
    // Yêu cầu chờ cấp của B: đúng bằng số sơ mi còn được nhận ⇒ hết chỗ, chuyển giao phải tự giảm.
    const bReq = await prisma.uniformRequest.create({
      data: {
        code: `DP-SELFTEST-B${Date.now().toString(36).toUpperCase()}`, fiscalYear: 2099, createdById: hc.id, status: REQUEST_STATUS.SUBMITTED, submittedAt: new Date(),
        lines: { create: [{ employeeKey: B.key, employeeName: bEnt.employee.fullName, khoi: "VP", itemId: B.itemId, sizeId: somiSize, qtyRequested: bRemaining, status: LINE_STATUS.PENDING }] },
      },
      include: { lines: true },
    });
    created.push(bReq.id);

    // Yêu cầu của A: đã giao (FULLY_ISSUED) 2 thun + 1 sơ mi, chưa bấm Đã nhận.
    const aReq = await prisma.uniformRequest.create({
      data: {
        code: `DP-SELFTEST-A${Date.now().toString(36).toUpperCase()}`, fiscalYear: 2099, createdById: hc.id, secretaryUserId: hc.id, status: REQUEST_STATUS.CLOSED, submittedAt: new Date(),
        lines: {
          create: [
            { employeeKey: "SELFTEST:A", employeeName: "Selftest A", khoi: "VP", employmentGroup: "THU_VIEC", itemId: C.itemId, sizeId: thunSize, qtyRequested: 2, qtyApproved: 2, qtyIssued: 2, status: LINE_STATUS.RECEIVED },
            { employeeKey: "SELFTEST:A", employeeName: "Selftest A", khoi: "VP", employmentGroup: "THU_VIEC", itemId: B.itemId, sizeId: somiSize, qtyRequested: 1, qtyApproved: 1, qtyIssued: 1, status: LINE_STATUS.RECEIVED },
          ],
        },
      },
      include: { lines: true },
    });
    created.push(aReq.id);
    for (const l of aReq.lines) await prisma.uniformIssue.create({ data: { requestLineId: l.id, batchNo: 1, quantity: l.qtyIssued, issuedById: hc.id } });
    const aThun = aReq.lines.find((l) => l.itemId === C!.itemId)!;
    const aSomi = aReq.lines.find((l) => l.itemId === B!.itemId)!;

    const r1 = await submitHandover(aReq.id, actor, {
      reason: "Nghỉ việc, không nhận", unwornConfirmed: true,
      items: [
        { lineId: aSomi.id, quantity: 1, action: "TRANSFER", toEmployeeKey: B.key },
        { lineId: aThun.id, quantity: 2, action: "HOLD" },
      ],
    });
    created.push(...r1.transferRows.map((t) => t.toRequestId));
    check(r1.transferRows.length === 1, "chuyển sơ mi cho B xong ngay, không chờ P.HC");
    const somiAfter = await prisma.uniformRequestLine.findUniqueOrThrow({ where: { id: aSomi.id } });
    check(somiAfter.status === LINE_STATUS.RECEIVED && somiAfter.qtyIssued === 0, "dòng sơ mi của A: đã cấp về 0");
    const bTransferReq = await prisma.uniformRequest.findUniqueOrThrow({ where: { id: r1.transferRows[0].toRequestId }, include: { lines: true } });
    check(bTransferReq.source === "TRANSFER" && bTransferReq.status === REQUEST_STATUS.CLOSED && /Nhận chuyển giao từ Selftest A/.test(bTransferReq.note ?? ""), `B có yêu cầu ${bTransferReq.code}: "${bTransferReq.note?.slice(0, 50)}…"`);
    const bLine = await prisma.uniformRequestLine.findUniqueOrThrow({ where: { id: bReq.lines[0].id } });
    check(bLine.qtyRequested === bRemaining - 1, `yêu cầu chờ của B tự giảm ${bRemaining} → ${bLine.qtyRequested} sơ mi`);
    check(r1.reductions.length === 1, "trả về danh sách dòng đã giảm để báo thư ký");
    const held = (await listHeldItems()).filter((h) => h.requestId === aReq.id);
    check(held.length === 1 && held[0].quantity === 2, "2 thun hiện ở Đồ đang giữ");

    // Chuyển tiếp 2 thun đang giữ cho C ⇒ hết đang giữ.
    const r2 = await submitHandover(aReq.id, actor, {
      reason: "Giao cho người mới", unwornConfirmed: true,
      items: [{ lineId: aThun.id, quantity: 2, action: "TRANSFER", toEmployeeKey: C.key }],
    });
    created.push(...r2.transferRows.map((t) => t.toRequestId));
    check((await listHeldItems()).every((h) => h.requestId !== aReq.id), "chuyển 2 thun đang giữ cho C ⇒ hết đang giữ");
    const aFinal = await prisma.uniformRequest.findUniqueOrThrow({ where: { id: aReq.id } });
    check(aFinal.status === REQUEST_STATUS.CLOSED, `yêu cầu của A tự đóng (${aFinal.status})`);

    // Người còn đang làm trên Workday ⇒ không chuyển giao / trả kho được (18/11/2026).
    await submitHandover(bTransferReq.id, actor, {
      reason: "x", unwornConfirmed: true, returnOmCode: "OM-X", returnShipDate: "2026-11-20",
      items: [{ lineId: bTransferReq.lines[0].id, quantity: 1, action: "RETURN" }],
    }).then(() => check(false, "người đang làm phải bị chặn"), (e) => check(/đang làm việc/.test(e.message), "người còn đang làm trên Workday bị chặn chuyển giao / trả kho"));
    // Từ đây coi B, C đã báo nghỉ (tạm ghi ngày nghỉ, trả lại ở finally).
    await prisma.assetEmployee.updateMany({ where: { id: { in: [B.key.slice(3), C.key.slice(3)] } }, data: { dateQuit: new Date("2026-12-31") } });
    quitSet = true;

    // Chuyển quá định mức ⇒ bị chặn.
    await submitHandover(bTransferReq.id, actor, {
      reason: "x", unwornConfirmed: true, items: [{ lineId: bTransferReq.lines[0].id, quantity: 1, action: "TRANSFER", toEmployeeKey: bTransferReq.lines[0].employeeKey }],
    }).then(() => check(false, "chuyển cho chính mình phải bị chặn"), (e) => check(/trùng/.test(e.message), "chuyển cho chính người đang giữ bị chặn"));
    // Trả kho bắt buộc mã OM + ngày gửi về (18/11/2026).
    const cReq = await prisma.uniformRequest.findUniqueOrThrow({ where: { id: r2.transferRows[0].toRequestId }, include: { lines: true } });
    await submitHandover(cReq.id, actor, { reason: "Trả", unwornConfirmed: true, items: [{ lineId: cReq.lines[0].id, quantity: 1, action: "RETURN" }] })
      .then(() => check(false, "trả kho thiếu mã OM phải bị chặn"), (e) => check(/mã OM/.test(e.message), "trả kho thiếu mã OM / ngày gửi bị chặn"));
    const r3 = await submitHandover(cReq.id, actor, {
      reason: "Trả", unwornConfirmed: true, returnOmCode: "OM-RET", returnShipDate: "2026-11-20",
      items: [{ lineId: cReq.lines[0].id, quantity: 1, action: "RETURN" }],
    });
    const ret = await prisma.uniformHandback.findUniqueOrThrow({ where: { id: r3.returnRows[0] } });
    check(ret.status === "REQUESTED" && ret.returnOmCode === "OM-RET" && ret.returnShipDate?.toISOString().startsWith("2026-11-20"), "trả kho lưu mã OM + ngày gửi về, chờ P.HC");
    // Nghỉ việc TRƯỚC khi hàng tới (18/11/2026): B đã có ngày nghỉ, hàng giao tới, thư ký xác nhận ⇒ tự vào Đồ đang giữ.
    const dReq = await prisma.uniformRequest.create({
      data: {
        code: `DP-SELFTEST-D${Date.now().toString(36).toUpperCase()}`, fiscalYear: 2099, createdById: hc.id, secretaryUserId: hc.id,
        status: REQUEST_STATUS.COMPLETED, submittedAt: new Date(),
        lines: { create: [{ employeeKey: B.key, employeeName: bEnt.employee.fullName, khoi: "VP", itemId: B.itemId, sizeId: somiSize, qtyRequested: 1, qtyApproved: 1, qtyIssued: 1, status: LINE_STATUS.FULLY_ISSUED }] },
      },
      include: { lines: true },
    });
    created.push(dReq.id);
    const rec = await confirmReceipt(dReq.id, hc.id, null, {});
    const dHeld = await prisma.uniformHandback.findMany({ where: { requestLineId: dReq.lines[0].id, kind: "HOLD", status: "HELD" } });
    check(rec.autoHeld === 1 && dHeld.length === 1 && dHeld[0].quantity === 1, "người đã báo nghỉ trước khi hàng tới: xác nhận nhận hàng ⇒ tự vào Đồ đang giữ");
    check((await listHeldItems()).some((h) => h.requestId === dReq.id), "hiện trong danh sách Đồ đang giữ");
    console.log("TẤT CẢ OK");
  } finally {
    if (quitSet) await prisma.assetEmployee.updateMany({ where: { id: { in: [B.key.slice(3), C.key.slice(3)] } }, data: { dateQuit: null } });
    const lineIds = (await prisma.uniformRequestLine.findMany({ where: { uniformRequestId: { in: created } }, select: { id: true } })).map((l) => l.id);
    await prisma.uniformIssue.deleteMany({ where: { requestLineId: { in: lineIds } } });
    await prisma.uniformRequest.deleteMany({ where: { id: { in: created } } });
    console.log(`Đã dọn ${created.length} yêu cầu tạm`);
    await prisma.$disconnect();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
