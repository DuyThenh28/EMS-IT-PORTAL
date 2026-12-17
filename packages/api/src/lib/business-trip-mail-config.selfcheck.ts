/**
 * Selfcheck cấu hình email người duyệt Business Trip.
 * Chạy: pnpm --filter @ctd/api check:bt-mail
 */
import assert from "node:assert/strict";
import {
  BT_TEST_RECIPIENT_DEFAULT,
  getBtMailConfigIssues,
  isBtEmailTestMode,
  resolveAdminOfficerEmail,
  resolveAdminRegionalEmail,
  resolveLevel3ApproverEmail,
  resolvePublicHousePicEmails,
} from "./business-trip-mail-config";

const env = (obj: Record<string, string> = {}) => obj as NodeJS.ProcessEnv;

// 1. Dev mặc định: test mode BẬT, mọi thứ về thanhdnd@coteccons.vn
{
  const e = env();
  assert.equal(isBtEmailTestMode(e), true);
  assert.equal(resolveLevel3ApproverEmail(e), BT_TEST_RECIPIENT_DEFAULT);
  assert.equal(resolveAdminOfficerEmail(null, e), BT_TEST_RECIPIENT_DEFAULT);
  assert.equal(resolveAdminRegionalEmail("NORTH", e), BT_TEST_RECIPIENT_DEFAULT);
  assert.deepEqual(resolvePublicHousePicEmails(e), [BT_TEST_RECIPIENT_DEFAULT, BT_TEST_RECIPIENT_DEFAULT]);
  assert.deepEqual(getBtMailConfigIssues(e), []);
}

// 2. Dev có set email thật trong env vẫn KHÔNG được gửi thật
{
  const e = env({ BT_LEVEL3_APPROVER_EMAIL: "giamdoc@congty.vn", BT_PUBLIC_HOUSE_PIC_1: "pic1@congty.vn" });
  assert.equal(isBtEmailTestMode(e), true);
  assert.equal(resolveLevel3ApproverEmail(e), BT_TEST_RECIPIENT_DEFAULT);
  assert.deepEqual(resolvePublicHousePicEmails(e), [BT_TEST_RECIPIENT_DEFAULT, BT_TEST_RECIPIENT_DEFAULT]);
}

// 3. Live mode thiếu env: trả rỗng + báo lỗi, TUYỆT ĐỐI không fallback email cá nhân
{
  const e = env({ BT_EMAIL_TEST_MODE: "false" });
  assert.equal(isBtEmailTestMode(e), false);
  assert.equal(resolveLevel3ApproverEmail(e), "");
  assert.deepEqual(resolvePublicHousePicEmails(e), ["", ""]);
  const errors = getBtMailConfigIssues(e).filter((i) => i.severity === "error");
  assert.deepEqual(
    errors.map((i) => i.envVar).sort(),
    ["BT_LEVEL3_APPROVER_EMAIL", "BT_PUBLIC_HOUSE_PIC_1", "BT_PUBLIC_HOUSE_PIC_2"]
  );
  // Không còn địa chỉ cá nhân nào xuất hiện trong giá trị resolve
  assert.ok(!resolveLevel3ApproverEmail(e).includes("thanhdnd"));
}

// 4. Live mode đủ env: không còn lỗi
{
  const e = env({
    BT_EMAIL_TEST_MODE: "false",
    BT_LEVEL3_APPROVER_EMAIL: "giamdoc@congty.vn",
    BT_ADMIN_THY_EMAIL: "hanhchinh@congty.vn",
    BT_PUBLIC_HOUSE_PIC_1: "pic1@congty.vn",
    BT_PUBLIC_HOUSE_PIC_2: "pic2@congty.vn",
  });
  assert.equal(resolveLevel3ApproverEmail(e), "giamdoc@congty.vn");
  assert.equal(resolveAdminOfficerEmail(null, e), "hanhchinh@congty.vn");
  assert.deepEqual(resolvePublicHousePicEmails(e), ["pic1@congty.vn", "pic2@congty.vn"]);
  assert.deepEqual(getBtMailConfigIssues(e).filter((i) => i.severity === "error"), []);
}

// 5. Live mode thiếu BT_ADMIN_THY_EMAIL: fallback hộp thư vùng (hợp lệ, không phải lỗi)
{
  const e = env({
    BT_EMAIL_TEST_MODE: "false",
    BT_LEVEL3_APPROVER_EMAIL: "giamdoc@congty.vn",
    BT_PUBLIC_HOUSE_PIC_1: "pic1@congty.vn",
    BT_PUBLIC_HOUSE_PIC_2: "pic2@congty.vn",
    BT_ADMIN_EMAIL_NORTH: "hanhchinh.bac@congty.vn",
  });
  assert.equal(resolveAdminOfficerEmail("NORTH", e), "hanhchinh.bac@congty.vn");
  assert.equal(resolveAdminOfficerEmail("ABROAD", e), "hanhchinh.vphcm@coteccons.vn");
  assert.deepEqual(getBtMailConfigIssues(e).filter((i) => i.severity === "error"), []);
}

// 6. Live mode env sai định dạng: coi như thiếu, báo lỗi, không gửi
{
  const e = env({
    BT_EMAIL_TEST_MODE: "false",
    BT_LEVEL3_APPROVER_EMAIL: "khong-phai-email",
    BT_ADMIN_THY_EMAIL: "hanhchinh@congty.vn",
    BT_PUBLIC_HOUSE_PIC_1: "pic1@congty.vn",
    BT_PUBLIC_HOUSE_PIC_2: "pic2@congty.vn",
  });
  assert.equal(resolveLevel3ApproverEmail(e), "");
  const errors = getBtMailConfigIssues(e).filter((i) => i.severity === "error");
  assert.deepEqual(errors.map((i) => i.envVar), ["BT_LEVEL3_APPROVER_EMAIL"]);
}

// 7. Production quên tắt test mode: cảnh báo rõ (mọi mail đang dồn về 1 hộp)
{
  const e = env({ NODE_ENV: "production" });
  assert.equal(isBtEmailTestMode(e), true);
  const warnings = getBtMailConfigIssues(e).filter((i) => i.severity === "warning");
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].envVar, "BT_EMAIL_TEST_MODE");
  assert.equal(getBtMailConfigIssues(e).filter((i) => i.severity === "error").length, 0);
}

// 8. Production live đầy đủ: sạch
{
  const e = env({
    NODE_ENV: "production",
    BT_EMAIL_TEST_MODE: "false",
    BT_LEVEL3_APPROVER_EMAIL: "giamdoc@congty.vn",
    BT_ADMIN_THY_EMAIL: "hanhchinh@congty.vn",
    BT_PUBLIC_HOUSE_PIC_1: "pic1@congty.vn",
    BT_PUBLIC_HOUSE_PIC_2: "pic2@congty.vn",
  });
  assert.deepEqual(getBtMailConfigIssues(e), []);
}

console.log("✅ business-trip-mail-config selfcheck passed");
