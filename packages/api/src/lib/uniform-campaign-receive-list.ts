/**
 * DANH SÁCH NHẬN HÀNG của MỘT đơn vị (Thy 23/11/2026) — thư ký đối chiếu khi NCC giao thẳng công trường / P.HC
 * gửi về. Đúng số P.HC đã phân bổ (cùng cách tính với shipUnit: dòng đăng ký không "không nhận", qtyOf không tính
 * xin thêm chưa duyệt). Dùng cho: file Excel đính kèm email "P.HC đã phân bổ hàng", nút tải ở khung Nhận hàng,
 * bảng tóm tắt theo size trong email.
 */
import { prisma } from "./prisma";
import { AppError } from "./app-error";
import { buildXlsxBook, type SheetRow } from "./xlsx-lite";
import { formsOf, genderMismatchNote, genderVi, qtyOf } from "./uniform-campaign";

const FORM_SHORT: Record<string, string> = { NAM: "Nam", NU: "Nữ", UNI: "" };
const sizeLabel = (form: string | null, size: string | null) => [FORM_SHORT[form ?? ""] ?? "", size ?? ""].filter(Boolean).join(" ");
const dmy = (x: Date | null | undefined) => (x ? new Date(x).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "");

export async function unitReceiveList(campaignId: string, unitId: string) {
  const unit = await prisma.uniformCampaignUnit.findFirst({ where: { id: unitId, campaignId }, include: { campaign: { include: { items: { orderBy: { sortOrder: "asc" } } } } } });
  if (!unit) throw new AppError("Không tìm thấy đơn vị", 404);
  if (!unit.shipStatus) throw new AppError("P.HC chưa gửi hàng về đơn vị này", 400);
  const c = unit.campaign;
  const entries = await prisma.uniformCampaignEntry.findMany({ where: { unitId, declined: null }, orderBy: { employeeName: "asc" } });
  const byPerson = new Map<string, typeof entries>();
  for (const e of entries) if (qtyOf(e) > 0) byPerson.set(e.employeeKey, [...(byPerson.get(e.employeeKey) ?? []), e]);
  const people = [...byPerson.values()].map((list) => ({
    code: list[0].employeeCode ?? "", name: list[0].employeeName, gender: list[0].gender,
    external: !!list[0].external, entries: list,
  })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  // Tóm tắt theo món × size (thứ tự size theo khai báo của món).
  const summary: { item: string; size: string; qty: number }[] = [];
  for (const it of c.items) {
    const forms = formsOf(it).length ? formsOf(it) : [""];
    for (const f of forms) {
      const sizes = f === "NAM" ? it.sizesNam : f === "NU" ? it.sizesNu : f === "UNI" ? it.sizesUni : [""];
      for (const z of sizes) {
        const q = entries.filter((e) => e.itemId === it.id && (e.form ?? "") === f && (e.size ?? "") === z).reduce((n, e) => n + qtyOf(e), 0);
        if (q) summary.push({ item: it.name, size: sizeLabel(f, z) || "Số cái", qty: q });
      }
    }
  }
  return { campaign: c, unit, items: c.items, people, summary, total: summary.reduce((n, s) => n + s.qty, 0) };
}

export type ReceiveList = Awaited<ReturnType<typeof unitReceiveList>>;

export function receiveListFileName(d: ReceiveList) {
  const clean = (x: string) => x.replace(/[\\/:*?"<>|\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  return `Danh sách nhận hàng - ${clean(d.unit.name).slice(0, 60)} - ${clean(d.campaign.name).slice(0, 60)} - ${d.campaign.code}.xlsx`;
}

export async function receiveListXlsx(d: ReceiveList): Promise<Buffer> {
  const cols = d.items.map((it) => ({ id: it.id, name: it.name, hasSize: formsOf(it).length > 0 }));
  const before = ["STT", "MSNV", "Họ tên", "Giới tính"];
  const top: (string | number)[] = [...before];
  const bottom: (string | number)[] = before.map(() => "");
  const merges: { col: number; span?: number; down?: number }[] = before.map((_, i) => ({ col: i, down: 2 }));
  for (const col of cols) {
    if (col.hasSize) { merges.push({ col: top.length, span: 2 }); top.push(col.name, ""); bottom.push("Size", "SL"); }
    else { merges.push({ col: top.length, down: 2 }); top.push(col.name); bottom.push(""); }
  }
  for (const a of ["Đã nhận (✓)", "Ký nhận", "Ghi chú"]) { merges.push({ col: top.length, down: 2 }); top.push(a); bottom.push(""); }
  const totals = cols.map(() => 0);
  const u = d.unit;
  const from = u.kind === "SITE" ? "Nhà cung cấp giao thẳng công trường" : "Phòng Hành chính gửi về";
  const list: SheetRow[] = [
    { cells: [], kind: "logo" },
    { cells: [`DANH SÁCH NHẬN HÀNG — ${d.campaign.name.toUpperCase()}`], kind: "title" },
    { cells: ["Kế hoạch", `${d.campaign.code}${d.campaign.supplierName ? ` · NCC ${d.campaign.supplierName}` : ""}`], kind: "meta" },
    { cells: ["Đơn vị", u.name], kind: "meta" },
    { cells: ["Thư ký", u.secretaryName ?? ""], kind: "meta" },
    { cells: ["Mã OM · ngày gửi", `${u.omCode ?? ""} · ${dmy(u.shippedAt)}`], kind: "meta" },
    { cells: ["Giao từ", from], kind: "meta" },
    ...(u.deliveryName || u.deliveryAddress ? [{ cells: ["Người nhận hàng", [u.deliveryName, u.deliveryPhone, u.deliveryAddress].filter(Boolean).join(" · ")], kind: "meta" } as SheetRow] : []),
    { cells: [`Đối chiếu từng người: đánh dấu cột "Đã nhận", cho người nhận ký. Tổng ${d.total} cái / ${d.people.length} người. Áo không vừa, thiếu hoặc lỗi may: xác nhận đã nhận trên app trước, rồi bấm Báo vấn đề.`], kind: "note" },
    { cells: [] },
    { cells: top, kind: "header", merges },
    { cells: bottom, kind: "header" },
    ...d.people.map((p, i) => {
      const itemCells = cols.flatMap((col, k) => {
        const es = p.entries.filter((x) => x.itemId === col.id);
        const q = es.reduce((n, x) => n + qtyOf(x), 0);
        totals[k] += q;
        if (!col.hasSize) return [q || ""];
        if (!q) return ["", ""];
        return [es.map((x) => sizeLabel(x.form, x.size)).join(", "), q];
      });
      const note = [p.external ? "Ngoài Workday" : "", genderMismatchNote(p.gender, p.entries), p.entries.some((x) => (x.extraQty ?? 0) > 1 && x.extraDecision === "APPROVED") ? "Xin thêm — P.HC đồng ý" : ""].filter(Boolean).join("; ");
      return { cells: [i + 1, p.code, p.name, genderVi(p.gender), ...itemCells, "", "", note], kind: "data" } as SheetRow;
    }),
    { cells: ["Tổng cộng", "", `${d.people.length} người`, "", ...cols.flatMap((col, k) => (col.hasSize ? ["", totals[k]] : [totals[k]])), "", "", ""], kind: "total" },
  ];
  const sum: SheetRow[] = [
    { cells: [`TỔNG THEO SIZE — ${u.name}`], kind: "title" },
    { cells: ["Đếm theo size khi mở thùng, khớp với tổng này trước khi phát từng người."], kind: "note" },
    { cells: [] },
    { cells: ["Món", "Size", "Số cái", "Thực nhận"], kind: "header" },
    ...d.summary.map((s) => ({ cells: [s.item, s.size, s.qty, ""], kind: "data" }) as SheetRow),
    { cells: ["Tổng cộng", "", d.total, ""], kind: "total" },
  ];
  const itemWidths = cols.flatMap((col) => (col.hasSize ? [10, 6] : [9]));
  return buildXlsxBook([
    { name: "Danh sách nhận hàng", rows: list, autoFilter: true, colWidths: [6, 13, 28, 10, ...itemWidths, 12, 18, 30], centerCols: [0, 3, ...itemWidths.map((_, k) => before.length + k), before.length + itemWidths.length] },
    { name: "Tổng theo size", rows: sum, colWidths: [30, 12, 10, 12], centerCols: [1, 2, 3] },
  ]);
}
