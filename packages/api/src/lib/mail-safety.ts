/**
 * CHỐT AN TOÀN MAIL NGOÀI PRODUCTION.
 *
 * Máy dev dùng chung SMTP thật với production, và dữ liệu test mang đuôi
 * @coteccons.vn thật (thư ký test, chỉ huy trưởng test, nhân viên EE…). Không có
 * chốt này thì chạy thử trên máy local là gửi thẳng tới người thật (28/09/2026:
 * mail đồng phục đã tới trưởng phòng HC thật).
 *
 * Quy tắc: NODE_ENV !== "production" ⇒ MỌI mail chuyển về MỘT hộp test
 * (MAIL_DEV_REDIRECT_TO, mặc định admin@coteccons.vn), bỏ CC/BCC. Tiêu đề gắn
 * [TEST] và đầu thư ghi rõ lẽ ra gửi cho ai — vẫn kiểm được đúng người nhận.
 * Muốn gửi thật trên máy dev (hiếm) phải đặt MAIL_ALLOW_REAL_RECIPIENTS=1.
 *
 * MAIL_DEV_ALLOWLIST (Thy 06/10/2026): danh sách email ĐƯỢC nhận thật khi đang chuyển hướng —
 * để test đúng vai (HC nhận To, trưởng phòng nhận CC, CHT nhận CC). Người trong danh sách giữ
 * nguyên ô To/CC; người ngoài danh sách bị bỏ. Không còn ai ở ô To ⇒ To = hộp test như cũ.
 */
import type { SendMailOptions } from "nodemailer";
import { logger } from "./logger";

const DEFAULT_REDIRECT = "admin@coteccons.vn";

export function isMailRedirectActive(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.ENABLE_TEST_AUTH === "true") return env.MAIL_ALLOW_REAL_RECIPIENTS !== "1";
  if (env.NODE_ENV === "production") return false;
  return env.MAIL_ALLOW_REAL_RECIPIENTS !== "1";
}

export function mailRedirectTarget(env: NodeJS.ProcessEnv = process.env): string {
  return env.MAIL_DEV_REDIRECT_TO?.trim() || DEFAULT_REDIRECT;
}

function addresses(value: SendMailOptions["to"]): string[] {
  if (!value) return [];
  const list = Array.isArray(value) ? value : [value];
  return list
    .flatMap((v) => (typeof v === "string" ? v.split(",") : [v.address]))
    .map((s) => s.trim())
    .filter(Boolean);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Viết lại người nhận khi đang ở ngoài production. Production: trả nguyên. */
export function applyMailSafety(mail: SendMailOptions, env: NodeJS.ProcessEnv = process.env): SendMailOptions {
  if (!isMailRedirectActive(env)) return mail;

  const to = addresses(mail.to);
  const cc = addresses(mail.cc);
  const bcc = addresses(mail.bcc);
  const target = mailRedirectTarget(env);
  const allow = new Set((env.MAIL_DEV_ALLOWLIST ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
  const keep = (list: string[]) => list.filter((a) => allow.has(a.toLowerCase()));
  const keptTo = keep(to);
  const keptCc = keep(cc).filter((a) => !keptTo.includes(a));
  const intended = [`To: ${to.join(", ") || "—"}`, cc.length ? `CC: ${cc.join(", ")}` : "", bcc.length ? `BCC: ${bcc.join(", ")}` : ""]
    .filter(Boolean)
    .join(" · ");

  logger.info({ to, cc, bcc, redirectedTo: keptTo.length ? keptTo : target, keptCc }, "[Mail] môi trường không phải production — chuyển mail về hộp test");

  // Ghi chú vàng CHỈ khi có người nhận bị chặn / đổi hướng — mail tới đúng hết người (allowlist)
  // thì người đọc đã là người nhận thật, ghi chú thừa (Thy 06/10/2026). Tiêu đề vẫn gắn [TEST].
  const exact = bcc.length === 0 && keptTo.length === to.length && keptCc.length === cc.filter((a) => !to.includes(a)).length;
  const banner = exact
    ? ""
    : `<div style="margin:0 0 16px;padding:10px 14px;border:1px dashed #F59E0B;background:#FFFBEB;color:#92400E;font:13px/1.5 Arial,sans-serif;">
    <strong>MAIL TEST</strong> — máy thử không gửi cho người nhận thật. Ngoài thực tế mail này gửi tới: ${esc(intended)}
  </div>`;

  return {
    ...mail,
    to: keptTo.length ? keptTo.join(",") : target,
    cc: keptCc.length ? keptCc.join(",") : undefined,
    bcc: undefined,
    subject: `[TEST] ${mail.subject ?? ""}`,
    html: typeof mail.html === "string" ? banner + mail.html : mail.html,
    text: typeof mail.text === "string" && !exact ? `[MAIL TEST — ngoài thực tế gửi tới: ${intended}]\n\n${mail.text}` : mail.text,
  };
}
