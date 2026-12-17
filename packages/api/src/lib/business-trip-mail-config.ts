/**
 * CẤU HÌNH EMAIL NGƯỜI DUYỆT BUSINESS TRIP.
 *
 * Nguyên tắc an toàn:
 * - Dev/local (BT_EMAIL_TEST_MODE ≠ "false"): MỌI email dồn về BT_EMAIL_TEST_RECIPIENT
 *   (mặc định thanhdnd@coteccons.vn). Env thật có set cũng KHÔNG được gửi thật.
 * - Production (BT_EMAIL_TEST_MODE="false"): email cấp duyệt CHỈ lấy từ env.
 *   Thiếu / sai định dạng ⇒ trả chuỗi rỗng + phát issue, KHÔNG fallback về email cá nhân.
 *   Chốt gửi ở sendBtMail (business-trip-email.helper.ts) sẽ chặn mail thay vì đoán người nhận.
 */
import { logger } from "./logger";

export const BT_TEST_RECIPIENT_DEFAULT = "thanhdnd@coteccons.vn";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface BtMailConfigIssue {
  severity: "error" | "warning";
  envVar: string;
  message: string;
}

export function isBtEmailTestMode(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.BT_EMAIL_TEST_MODE === "false") return false;
  return true;
}

export function resolveBtTestRecipient(env: NodeJS.ProcessEnv = process.env): string {
  return env.BT_EMAIL_TEST_RECIPIENT?.trim() || BT_TEST_RECIPIENT_DEFAULT;
}

/** Đọc 1 env email; trả "" khi thiếu hoặc sai định dạng. */
function readEmailEnv(env: NodeJS.ProcessEnv, name: string): string {
  const raw = env[name]?.trim() || "";
  return raw && EMAIL_RE.test(raw) ? raw : "";
}

/**
 * Email Hành chính theo vùng.
 * Live mode: BT_ADMIN_EMAIL_NORTH/CENTRAL/SOUTHERN → ADMIN_EMAIL_* → hộp thư vùng mặc định.
 * (Các hộp thư vùng là hộp chung của bộ phận, không phải email cá nhân.)
 */
export function resolveAdminRegionalEmail(
  region?: string | null,
  env: NodeJS.ProcessEnv = process.env
): string {
  if (isBtEmailTestMode(env)) return resolveBtTestRecipient(env);
  if (region === "NORTH") {
    return env.BT_ADMIN_EMAIL_NORTH?.trim() || env.ADMIN_EMAIL_NORTH?.trim() || "hanhchinh.vphn@coteccons.vn";
  }
  if (region === "CENTRAL") {
    return env.BT_ADMIN_EMAIL_CENTRAL?.trim() || env.ADMIN_EMAIL_CENTRAL?.trim() || "hanhchinh.danang@coteccons.vn";
  }
  return env.BT_ADMIN_EMAIL_SOUTHERN?.trim() || env.ADMIN_EMAIL_SOUTHERN?.trim() || "hanhchinh.vphcm@coteccons.vn";
}

/**
 * Email Cấp 3 (Giám Đốc QTNNL).
 * Live mode thiếu env ⇒ "" (không còn fallback về email cá nhân).
 */
export function resolveLevel3ApproverEmail(env: NodeJS.ProcessEnv = process.env): string {
  if (isBtEmailTestMode(env)) return resolveBtTestRecipient(env);
  return readEmailEnv(env, "BT_LEVEL3_APPROVER_EMAIL");
}

/**
 * Email Hành chính phụ trách.
 * Live mode: BT_ADMIN_THY_EMAIL (nếu set) → hộp thư Hành chính theo vùng.
 */
export function resolveAdminOfficerEmail(
  region?: string | null,
  env: NodeJS.ProcessEnv = process.env
): string {
  if (isBtEmailTestMode(env)) return resolveBtTestRecipient(env);
  const configured = env.BT_ADMIN_THY_EMAIL?.trim();
  if (configured) return readEmailEnv(env, "BT_ADMIN_THY_EMAIL");
  return resolveAdminRegionalEmail(region, env);
}

/**
 * 2 đầu mối phụ trách Nhà công vụ.
 * Live mode thiếu env ⇒ phần tử tương ứng là "" (không còn fallback về email cá nhân).
 */
export function resolvePublicHousePicEmails(env: NodeJS.ProcessEnv = process.env): [string, string] {
  if (isBtEmailTestMode(env)) {
    const test = resolveBtTestRecipient(env);
    return [test, test];
  }
  return [readEmailEnv(env, "BT_PUBLIC_HOUSE_PIC_1"), readEmailEnv(env, "BT_PUBLIC_HOUSE_PIC_2")];
}

/**
 * Danh sách vấn đề cấu hình.
 * - severity "error": production live mode thiếu/sai env ⇒ chặn gửi mail công tác.
 * - severity "warning": production vẫn đang bật test mode ⇒ mọi mail dồn về 1 hộp.
 */
export function getBtMailConfigIssues(env: NodeJS.ProcessEnv = process.env): BtMailConfigIssue[] {
  const issues: BtMailConfigIssue[] = [];

  if (isBtEmailTestMode(env)) {
    if (env.NODE_ENV === "production") {
      issues.push({
        severity: "warning",
        envVar: "BT_EMAIL_TEST_MODE",
        message:
          `Đang chạy production nhưng BT_EMAIL_TEST_MODE chưa = "false" — mọi email công tác ` +
          `sẽ dồn về ${resolveBtTestRecipient(env)} thay vì người duyệt thật.`,
      });
    }
    return issues;
  }

  const required: Array<[string, string]> = [
    ["BT_LEVEL3_APPROVER_EMAIL", "Giám Đốc QTNNL (Cấp 3)"],
    ["BT_PUBLIC_HOUSE_PIC_1", "Đầu mối Nhà công vụ 1"],
    ["BT_PUBLIC_HOUSE_PIC_2", "Đầu mối Nhà công vụ 2"],
  ];
  for (const [varName, label] of required) {
    const raw = env[varName]?.trim() || "";
    if (!raw) {
      issues.push({
        severity: "error",
        envVar: varName,
        message: `Thiếu ${varName} (${label}) khi BT_EMAIL_TEST_MODE="false" — không gửi để tránh nhầm người nhận.`,
      });
    } else if (!EMAIL_RE.test(raw)) {
      issues.push({
        severity: "error",
        envVar: varName,
        message: `${varName} (${label}) không phải email hợp lệ: "${raw}".`,
      });
    }
  }

  const adminThy = env.BT_ADMIN_THY_EMAIL?.trim() || "";
  if (adminThy && !EMAIL_RE.test(adminThy)) {
    issues.push({
      severity: "error",
      envVar: "BT_ADMIN_THY_EMAIL",
      message: `BT_ADMIN_THY_EMAIL (Hành chính) không phải email hợp lệ: "${adminThy}".`,
    });
  }

  return issues;
}

/** Có lỗi chặn gửi không (dùng cho chốt gửi mail). */
export function hasBtMailConfigErrors(env: NodeJS.ProcessEnv = process.env): boolean {
  return getBtMailConfigIssues(env).some((i) => i.severity === "error");
}

/** Log trạng thái cấu hình lúc khởi động — lỗi thì đỏ, cảnh báo thì vàng. */
export function logBtMailConfigStatus(env: NodeJS.ProcessEnv = process.env): void {
  const issues = getBtMailConfigIssues(env);
  const mode = isBtEmailTestMode(env)
    ? `TEST MODE → ${resolveBtTestRecipient(env)}`
    : "LIVE (gửi người duyệt thật)";
  logger.info({ mode }, `[BT Mail Config] ${mode}`);

  for (const issue of issues) {
    if (issue.severity === "error") {
      logger.error({ envVar: issue.envVar }, `[BT Mail Config] ${issue.message}`);
    } else {
      logger.warn({ envVar: issue.envVar }, `[BT Mail Config] ${issue.message}`);
    }
  }
}
