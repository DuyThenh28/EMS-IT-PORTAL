import assert from "node:assert/strict";
import { applyMailSafety, isMailRedirectActive } from "./mail-safety";

const mail = { to: "hc.that@vi-du.vn", cc: "truong-phong@vi-du.vn, x@vi-du.vn", bcc: ["y@vi-du.vn"], subject: "Hello", html: "<p>Hi</p>" };

// dev ⇒ chuyển hết về hộp test, bỏ CC/BCC, ghi rõ lẽ ra gửi ai
const dev = applyMailSafety(mail, { NODE_ENV: "development" } as NodeJS.ProcessEnv);
assert.equal(dev.to, "admin@coteccons.vn");
assert.equal(dev.cc, undefined);
assert.equal(dev.bcc, undefined);
assert.equal(dev.subject, "[TEST] Hello");
assert.ok(String(dev.html).includes("hc.that@vi-du.vn") && String(dev.html).includes("truong-phong@vi-du.vn"));

// NODE_ENV trống cũng coi là dev (mặc định an toàn)
assert.equal(isMailRedirectActive({} as NodeJS.ProcessEnv), true);
// hộp test đổi được
assert.equal(applyMailSafety(mail, { MAIL_DEV_REDIRECT_TO: "me@x.vn" } as NodeJS.ProcessEnv).to, "me@x.vn");
// production ⇒ giữ nguyên
assert.deepEqual(applyMailSafety(mail, { NODE_ENV: "production" } as NodeJS.ProcessEnv), mail);
// ép gửi thật trên dev phải bật cờ rõ ràng
assert.equal(applyMailSafety(mail, { NODE_ENV: "development", MAIL_ALLOW_REAL_RECIPIENTS: "1" } as NodeJS.ProcessEnv).to, mail.to);

// danh sách cho phép: giữ đúng ô To/CC cho người trong danh sách, bỏ người ngoài danh sách
const allowEnv = { NODE_ENV: "development", MAIL_DEV_ALLOWLIST: "HC.that@vi-du.vn, truong-phong@vi-du.vn" } as NodeJS.ProcessEnv;
const allowed = applyMailSafety(mail, allowEnv);
assert.equal(allowed.to, "hc.that@vi-du.vn");
assert.equal(allowed.cc, "truong-phong@vi-du.vn");
assert.equal(allowed.bcc, undefined);
assert.ok(String(allowed.html).includes("x@vi-du.vn"), "vẫn ghi người bị bỏ trong dòng 'lẽ ra gửi tới'");
// người nhận chính ngoài danh sách ⇒ To về hộp test, CC trong danh sách vẫn giữ
const toBlocked = applyMailSafety({ ...mail, to: "thu-ky@vi-du.vn" }, allowEnv);
assert.equal(toBlocked.to, "admin@coteccons.vn");
assert.equal(toBlocked.cc, "truong-phong@vi-du.vn");

// gửi đúng hết người trong danh sách ⇒ không ghi chú vàng (người đọc đã là người nhận thật)
const exact = applyMailSafety({ to: "hc.that@vi-du.vn", cc: "truong-phong@vi-du.vn", subject: "Hi", html: "<p>Hi</p>" }, allowEnv);
assert.equal(exact.html, "<p>Hi</p>");
assert.equal(exact.subject, "[TEST] Hi");

console.log("✅ mail-safety.selfcheck: tất cả kiểm tra đều đạt");
