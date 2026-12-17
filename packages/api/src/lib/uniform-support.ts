/**
 * LIÊN HỆ HỖ TRỢ cuối mail đồng phục (Thy 16/11/2026 — Tuyển dụng đề nghị): SĐT IT phụ trách app đồng phục và
 * Admin phụ trách phát đồng phục, để người nhận mail gọi khi cần. HC sửa ở Thiết lập › Chính sách & quy định,
 * lưu trong uniform_settings (key "support"). Chưa nhập gì ⇒ mail không có khung này.
 */
import { prisma } from "./prisma";
import { esc as escapeHtml } from "./mailer";

export type SupportContact = { name: string; phone: string };
/** Người liên hệ thêm (Thy 18/11/2026): HC tự ghi phụ trách việc gì. Tối đa MAX_EXTRA người. */
export type ExtraContact = SupportContact & { role: string };
export type UniformSupport = { it: SupportContact; admin: SupportContact; extra: ExtraContact[] };
const MAX_EXTRA = 6;

const KEY = "support";
const EMPTY: UniformSupport = { it: { name: "", phone: "" }, admin: { name: "", phone: "" }, extra: [] };
const cleanExtra = (x: unknown): ExtraContact[] =>
  (Array.isArray(x) ? x : [])
    .map((e) => ({ role: clean((e as ExtraContact)?.role, 60), name: clean((e as ExtraContact)?.name, 80), phone: clean((e as ExtraContact)?.phone, 40) }))
    .filter((e) => e.name || e.phone)
    .slice(0, MAX_EXTRA);
const clean = (x: unknown, max: number) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export async function getUniformSupport(): Promise<UniformSupport> {
  const row = await prisma.uniformSetting.findUnique({ where: { key: KEY } });
  const v = (row?.value ?? {}) as Partial<Record<"it" | "admin", Partial<SupportContact>>> & { extra?: unknown };
  return {
    it: { name: clean(v.it?.name, 80), phone: clean(v.it?.phone, 40) },
    admin: { name: clean(v.admin?.name, 80), phone: clean(v.admin?.phone, 40) },
    extra: cleanExtra(v.extra),
  };
}

export async function saveUniformSupport(input: unknown, userId: string): Promise<UniformSupport> {
  const v = (input ?? {}) as Partial<Record<"it" | "admin", Partial<SupportContact>>> & { extra?: unknown };
  const value: UniformSupport = {
    it: { name: clean(v.it?.name, 80), phone: clean(v.it?.phone, 40) },
    admin: { name: clean(v.admin?.name, 80), phone: clean(v.admin?.phone, 40) },
    extra: cleanExtra(v.extra),
  };
  await prisma.uniformSetting.upsert({ where: { key: KEY }, create: { key: KEY, value, updatedById: userId }, update: { value, updatedById: userId } });
  return value;
}

/**
 * NƠI NHẬN HÀNG CỦA HC (Thy 16/11/2026): NCC giao thẳng công trường, khối văn phòng + dự phòng giao về HC ⇒
 * dòng "Phòng Hành chính" của file Đặt hàng NCC cần người nhận / SĐT / địa chỉ. Một bộ dùng chung mọi chiến dịch.
 */
export type HcDelivery = { name: string; phone: string; address: string };
const HC_KEY = "hcDelivery";

export async function getHcDelivery(): Promise<HcDelivery> {
  const row = await prisma.uniformSetting.findUnique({ where: { key: HC_KEY } });
  const v = (row?.value ?? {}) as Partial<HcDelivery>;
  return { name: clean(v.name, 80), phone: clean(v.phone, 40), address: clean(v.address, 300) };
}

export async function saveHcDelivery(input: unknown, userId: string): Promise<HcDelivery> {
  const v = (input ?? {}) as Partial<HcDelivery>;
  const value: HcDelivery = { name: clean(v.name, 80), phone: clean(v.phone, 40), address: clean(v.address, 300) };
  await prisma.uniformSetting.upsert({ where: { key: HC_KEY }, create: { key: HC_KEY, value, updatedById: userId }, update: { value, updatedById: userId } });
  return value;
}

/** Khung "Cần hỗ trợ?" chèn vào cuối thân mail. Trống nếu chưa nhập SĐT nào. */
export function supportBlockHtml(s: UniformSupport = EMPTY): string {
  // Kiểu chữ ký email (Thy 16/11/2026): câu dẫn + các cột NGANG NHAU, mỗi cột = việc phụ trách / tên / SĐT.
  // Bề rộng cột khai bằng thuộc tính width (Outlook tôn trọng), không dựa vào white-space:nowrap (Outlook bỏ qua
  // ⇒ nhãn gãy từng chữ như bản đầu).
  const people = [
    { role: "Hỗ trợ sử dụng ứng dụng", c: s.it },
    { role: "Cấp phát đồng phục", c: s.admin },
    ...(s.extra ?? []).map((e) => ({ role: e.role || "Liên hệ", c: { name: e.name, phone: e.phone } })),
  ].filter((x) => x.c.name || x.c.phone);
  if (!people.length) return "";
  // Tối đa 3 người một hàng — nhiều hơn thì xuống hàng, khỏi chữ gãy trên Outlook.
  const PER_ROW = 3;
  const w = Math.floor(100 / Math.min(people.length, PER_ROW));
  const cell = ({ role, c }: (typeof people)[number], i: number) => {
    const tel = c.phone
      ? `<a href="tel:${escapeHtml(c.phone.replace(/[^\d+]/g, ""))}" style="color:#16315E;text-decoration:none;">${escapeHtml(c.phone)}</a>`
      : "";
    return `<td width="${w}%" valign="top" style="width:${w}%;padding:0 ${i % PER_ROW < PER_ROW - 1 ? "16px" : "0"} 12px 0;vertical-align:top;">
        <div style="font-size:12px;color:#64748B;margin:0 0 2px;">${role}</div>
        ${c.name ? `<div style="font-size:14px;font-weight:600;color:#0F172A;margin:0 0 1px;">${escapeHtml(c.name)}</div>` : ""}
        ${tel ? `<div style="font-size:13px;color:#16315E;">${tel}</div>` : ""}
      </td>`;
  };
  return `<div style="margin:28px 0 0;padding:16px 0 0;border-top:1px solid #E2E8F0;">
      <p style="margin:0 0 10px;font-size:13px;color:#475569;">Nếu cần hỗ trợ, anh/chị vui lòng liên hệ:</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;">${
        Array.from({ length: Math.ceil(people.length / PER_ROW) }, (_, r) => `<tr>${people.slice(r * PER_ROW, r * PER_ROW + PER_ROW).map((p, j) => cell(p, r * PER_ROW + j)).join("")}</tr>`).join("")
      }</table>
    </div>`;
}

export async function uniformSupportHtml(): Promise<string> {
  try {
    return supportBlockHtml(await getUniformSupport());
  } catch {
    return ""; // thiếu khung liên hệ không được làm hỏng việc gửi mail
  }
}
