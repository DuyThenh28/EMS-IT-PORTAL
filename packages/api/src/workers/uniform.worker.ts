/**
 * Job nền của module đồng phục.
 *
 * Hạn xác nhận nhận hàng (HC 20/11/2026): ngày gửi hàng + 12 ngày là hạn ⇒ ngày 13 quá hạn lần 1 ⇒ ngày 14
 * lần 2 ⇒ hết ngày 14 hệ thống tự xác nhận đã nhận (cấu hình UNIFORM_RECEIPT_DUE_DAYS /
 * UNIFORM_OVERDUE_SECOND_DAYS / UNIFORM_AUTO_CONFIRM_DAYS).
 *
 * ── Tái dùng hạ tầng sẵn có, không dựng mới ──────────────────────────────────
 *   Hàng đợi   : BullMQ + upsertJobScheduler, đúng pattern license.worker.ts
 *   Gửi mail   : lib/mailer.ts (sendGenericNotification)
 *   Chống trùng: lib/email-delivery-log.ts qua idempotencyKey
 *
 * 🔴 idempotencyKey là BẮT BUỘC ở đây. Job này lặp lại theo lịch và quét cùng
 *    một tập yêu cầu mỗi lần chạy — không có khoá chống trùng thì thư ký sẽ nhận
 *    email lặp mỗi lần worker khởi động lại hoặc job bị retry.
 *    Khoá gắn theo (yêu cầu, lần gửi hàng, quá hạn lần N) nên mỗi mốc chỉ gửi đúng một lần.
 */
import { Worker } from "bullmq";
import { prisma } from "../lib/prisma";
import { uniformQueue } from "../lib/queue";
import { logger } from "../lib/logger";
import { emailLayout, sendGenericNotification } from "../lib/mailer";
import { autoConfirmDays, overdueSecondDays, REQUEST_STATUS, upcomingHireDays } from "../lib/uniform-constants";
import { latestShipment, receiptStage } from "../lib/uniform-reminder";
import { notifyReceiptConfirmed, notifyReceiptOverdue } from "../lib/uniform-notify";
import { confirmReceipt } from "../services/uniform-request.service";
import { buildSecretaryDigests, listTopupCandidates, listUncoveredNewHires, secretaryScopeFilter, type SecretaryDigest } from "../services/uniform-topup.service";
import { isEmployeeInScope, type EmployeeScopeFilter } from "../lib/uniform-authz";
import { syncEmployeesFromPa, syncOrgsFromPa } from "../services/pa-sync.service";
import { fetchRecentHires, fetchUpcomingHires, fetchWorkdayWorkers, syncWorkdayWorkers } from "../services/workday-sync.service";
import { autoApplyWorkdayToReviews } from "../services/uniform-campaign-review.service";
import { autoAssignProjectAdmins } from "../services/uniform-secretary-suggest.service";
import { syncAllMailGroups } from "../services/uniform-mail-group.service";
import { uniformSupportHtml } from "../lib/uniform-support";

export { reminderMilestone } from "../lib/uniform-reminder";

const redisConnection = {
  url: process.env.REDIS_URL || "redis://localhost:6379",
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  lazyConnect: true,
};

const KNOWN_JOBS = new Set(["uniform_reminder_sweep", "uniform_topup_digest", "uniform_daily_workday", "uniform_newhire_daily", "uniform_newhire_overdue", "uniform_campaign_daily"]);

/** Trạng thái còn đang chờ ai đó xử lý — mới cần nhắc. */
const PENDING_STATUSES: string[] = [
  REQUEST_STATUS.SUBMITTED,
  REQUEST_STATUS.IN_PROGRESS,
  REQUEST_STATUS.PARTIALLY_ISSUED,
  REQUEST_STATUS.COMPLETED, // đã cấp đủ nhưng thư ký chưa bấm "Đã nhận"
];

export async function scheduleUniformReminders() {
  // Chiến dịch đồng phục: 08:00 giờ VN — nhắc thư ký chưa gửi mỗi sáng từ 5 ngày trước hạn tới ngày hết hạn,
  // 2 ngày cuối CC trưởng đơn vị (HC 20/11/2026); tự xác nhận nhận hàng sau 7 ngày thư ký không bấm.
  await uniformQueue.upsertJobScheduler(
    "uniform-campaign-daily",
    { pattern: "0 8 * * *", tz: "Asia/Ho_Chi_Minh" },
    { name: "uniform_campaign_daily", data: {} },
  );

  await uniformQueue.upsertJobScheduler(
    "uniform-reminder-daily",
    { pattern: "0 1 * * *" }, // 01:00 mỗi ngày — quét, nhưng chỉ gửi khi tới mốc
    { name: "uniform_reminder_sweep", data: {} },
  );

  // Đồng bộ Workday (qua Power Automate) mỗi sáng (29/09/2026). Trước đây chỉ chạy
  // khi ADMIN bấm nút ở /assets/sync — không ai bấm thì NV mới onboard / vừa lên
  // chính thức không hiện ở khung "Cần cấp đồng phục" của thư ký.
  await uniformQueue.upsertJobScheduler(
    "uniform-workday-daily",
    { pattern: "0 5 * * *" }, // 05:00 mỗi ngày, trước giờ làm
    { name: "uniform_daily_workday", data: {} },
  );

  // "Vừa pass thử việc — còn áo chưa nhận" (HC 22/09/2026).
  // Gửi GOM MỘT EMAIL mỗi tuần cho từng thư ký, không bắn từng nhân viên: một
  // công trường có 20 người lên chính thức cùng đợt thì 20 email rời sẽ bị bỏ
  // qua hết. Sáng thứ Hai là lúc thư ký lên kế hoạch tuần.
  await uniformQueue.upsertJobScheduler(
    "uniform-topup-weekly",
    { pattern: "0 7 * * 1" }, // 07:00 thứ Hai hằng tuần
    { name: "uniform_topup_digest", data: {} },
  );

  // Người mới (Thy 12/10/2026, 31/10/2026 chạy MỖI GIỜ): Tuyển dụng nhập người lúc 10h thì 11h đã có trên app
  // và có mail — lượt nhẹ chỉ hỏi Workday người vừa Hire, rồi báo người phụ trách. Không có ai mới thì không gửi.
  await uniformQueue.upsertJobScheduler(
    "uniform-newhire-daily",
    { pattern: "0 7-18 * * 1-6", tz: "Asia/Ho_Chi_Minh" }, // mỗi giờ 07:00–18:00, thứ Hai – thứ Bảy
    { name: "uniform_newhire_daily", data: {} },
  );

  // Nhắc người mới CHƯA tạo yêu cầu (Thy 31/10/2026): 3 ngày làm việc nhắc người tạo, 7 ngày báo HC.
  await uniformQueue.upsertJobScheduler(
    "uniform-newhire-overdue",
    { pattern: "0 8 * * 1-6", tz: "Asia/Ho_Chi_Minh" }, // 08:00 thứ Hai – thứ Bảy
    { name: "uniform_newhire_overdue", data: {} },
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * HẠN XÁC NHẬN NHẬN HÀNG (HC 12/10/2026) — thay chu kỳ "nhắc mỗi 3 ngày" cũ:
 *   ngày gửi hàng + 12 ngày là hạn ⇒ ngày 13 quá hạn lần 1 ⇒ ngày 14 lần 2 (cả hai chỉ mail thư ký)
 *   ⇒ hết ngày 14 HỆ THỐNG TỰ XÁC NHẬN đã nhận, đóng yêu cầu, báo thư ký / HC / CHT (HC 20/11/2026).
 * Mốc tính theo NGÀY GỬI HÀNG gần nhất (kể cả áo đổi size), không có thì lúc hệ thống ghi đợt cấp.
 */
interface ReceiptTarget {
  requestId: string;
  code: string;
  /** Người đứng tên phiếu tự xác nhận — thư ký phụ trách. */
  ownerId: string;
  stage: 1 | 2 | 3;
  dueDate: Date;
  /** Ngày hệ thống sẽ tự xác nhận (ngày lịch VN, 00:00 UTC). */
  autoOn: Date;
  /** Khoá lần gửi — áo đổi size gửi sau thì đồng hồ đếm lại, mail không trùng lần trước. */
  shipKey: string;
}

/** Quét các yêu cầu đang chờ thư ký xác nhận và đã quá hạn. Tách hàm để kiểm thử được. */
export async function collectReceiptTargets(now = new Date()): Promise<ReceiptTarget[]> {
  const requests = await prisma.uniformRequest.findMany({
    // Đang chờ P.HC duyệt huỷ cả yêu cầu ⇒ ngưng nhắc / tự xác nhận (17/11/2026).
    where: { status: { in: PENDING_STATUSES }, lines: { some: { status: "FULLY_ISSUED" } }, cancelRequests: { none: { status: "REQUESTED", employeeKey: null } } },
    select: {
      id: true, code: true, deliveryDate: true, secretaryUserId: true, createdById: true,
      lines: {
        select: {
          issues: { select: { issuedAt: true }, orderBy: { issuedAt: "desc" }, take: 1 },
          exchanges: { where: { status: "DONE" }, select: { deliveryDate: true, resolvedAt: true } },
        },
      },
    },
    orderBy: { submittedAt: "asc" },
  });
  const second = overdueSecondDays();
  const auto = autoConfirmDays();
  const targets: ReceiptTarget[] = [];
  for (const r of requests) {
    let lastIssuedAt: Date | null = null;
    for (const l of r.lines) {
      const at = l.issues[0]?.issuedAt;
      if (at && (!lastIssuedAt || at > lastIssuedAt)) lastIssuedAt = at;
    }
    const shippedAt = latestShipment(r.deliveryDate, r.lines.flatMap((l) => l.exchanges)).at ?? lastIssuedAt;
    if (!shippedAt) continue;
    const st = receiptStage(shippedAt, now);
    if (st.stage === 0) continue;
    targets.push({
      requestId: r.id,
      code: r.code,
      ownerId: r.secretaryUserId ?? r.createdById,
      stage: st.stage,
      dueDate: st.dueDate,
      // Ngày D+7 là hạn ⇒ lần 1 ngày D+8, lần 2 D+8+3, tự xác nhận D+8+3+2.
      autoOn: new Date(st.dueDate.getTime() + (1 + second + auto) * DAY_MS),
      shipKey: shippedAt.toISOString().slice(0, 10),
    });
  }
  return targets;
}

/** Chặn HTML injection qua tên người dùng / mã yêu cầu lọt vào thân email. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function handleReminderSweep(now = new Date()): Promise<{ sent: number; skipped: number; autoConfirmed: number }> {
  const targets = await collectReceiptTargets(now);
  let sent = 0;
  let skipped = 0;
  let autoConfirmed = 0;

  for (const t of targets) {
    try {
      if (t.stage === 3) {
        // Chỉ tự xác nhận khi thư ký ĐÃ được báo quá hạn lần 2 (job lỡ nhiều ngày, hoặc dữ liệu cũ nhập từ
        // file có ngày gửi rất xa ⇒ không đóng ngay mà gửi lần 2 trước, đủ số ngày chờ rồi mới tự xác nhận).
        const warned = await prisma.emailDeliveryLog.findUnique({
          where: { idempotencyKey: `uniform-overdue:${t.requestId}:${t.shipKey}:2` },
          select: { status: true, createdAt: true },
        });
        const waitedEnough = warned && warned.status !== "FAILED"
          && Math.floor((now.getTime() - warned.createdAt.getTime()) / DAY_MS) >= autoConfirmDays();
        if (!waitedEnough) {
          if (!warned) {
            const autoOn = new Date(Math.floor((now.getTime() + 7 * 3_600_000) / DAY_MS) * DAY_MS + autoConfirmDays() * DAY_MS);
            await notifyReceiptOverdue(t.requestId, { stage: 2, dueDate: t.dueDate, autoOn, shipKey: t.shipKey });
            sent += 1;
          }
          continue;
        }
        const { receiptId } = await confirmReceipt(
          t.requestId,
          t.ownerId,
          `Hệ thống tự xác nhận — quá hạn xác nhận nhận hàng (hạn ${t.dueDate.toISOString().slice(0, 10)})`,
          { auto: true },
        );
        autoConfirmed += 1;
        if (receiptId) {
          await notifyReceiptConfirmed(t.requestId, { receiptId, auto: true, dueDate: t.dueDate });
          sent += 1;
        }
        continue;
      }
      await notifyReceiptOverdue(t.requestId, { stage: t.stage, dueDate: t.dueDate, autoOn: t.autoOn, shipKey: t.shipKey });
      sent += 1;
    } catch (err) {
      skipped += 1;
      logger.error(
        { err: err instanceof Error ? err.message : String(err), requestId: t.requestId, stage: t.stage },
        "[Uniform] xử lý quá hạn xác nhận nhận hàng thất bại",
      );
    }
  }

  logger.info({ candidates: targets.length, sent, skipped, autoConfirmed }, "[Uniform] quét quá hạn xác nhận nhận hàng xong");
  return { sent, skipped, autoConfirmed };
}

/**
 * Số ngày nhìn lại khi gom danh sách "vừa pass thử việc".
 * Chạy hằng tuần nên cửa sổ 10 ngày cho dư vài ngày phòng job lỡ một kỳ, mà vẫn
 * không lôi lại người đã pass từ đầu năm tài chính.
 */
const TOPUP_WINDOW_DAYS = 10;

/** Bảng một nhóm người (tối đa 50 dòng) cho email tuần. */
function candidateTable(list: SecretaryDigest["candidates"]): string {
  const rows = list
    .slice(0, 50)
    .map((c) => {
      const items = c.items.map((i) => `${escapeHtml(i.itemName)}: <strong>${i.remaining}</strong>`).join("<br>");
      return `<tr>
        <td style="padding:8px 10px;border-bottom:1px solid #E5E7EB;vertical-align:top;"><strong>${escapeHtml(c.fullName)}</strong><br>
          <span style="color:#6B7280;font-size:12px;">${escapeHtml(c.code ?? "")} · ${escapeHtml(c.department ?? "—")}</span></td>
        <td style="padding:8px 10px;border-bottom:1px solid #E5E7EB;vertical-align:top;white-space:nowrap;">${items}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #E5E7EB;vertical-align:top;white-space:nowrap;color:${c.hasIssued ? "#B45309" : "#B91C1C"};">
          ${c.hasIssued ? "Đã cấp một phần" : "Chưa cấp"}</td>
      </tr>`;
    })
    .join("");
  return `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 8px;">
      <thead><tr style="background:#F3F4F6;">
        <th style="padding:8px 10px;text-align:left;">Nhân viên</th>
        <th style="padding:8px 10px;text-align:left;white-space:nowrap;">Chưa cấp (số lượng)</th>
        <th style="padding:8px 10px;text-align:left;">Tình trạng</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
    ${list.length > 50
      ? `<p style="margin:0 0 8px;color:#6B7280;font-size:13px;">…và ${list.length - 50} người nữa, xem đầy đủ trên hệ thống.</p>`
      : ""}`;
}

/**
 * Email tuần cho thư ký — hai phần, phần nào trống thì bỏ:
 *   1. Nhân viên MỚI VÀO LÀM chưa nhận (đủ) đồ thử việc — mốc ngày onboard
 *   2. Nhân viên VỪA LÊN CHÍNH THỨC còn áo chưa nhận — mốc ngày chính thức (Workday)
 */
export function topupBody(
  digest: SecretaryDigest,
  frontendUrl: string,
  intro?: string,
  support = "",
): string {
  // Thy 18/11/2026: nêu đích danh văn phòng / công trường, gọi đúng "app Đồng phục".
  if (!intro) {
    const units = [...new Set([...digest.newHires, ...digest.candidates].map((c) => c.department?.trim()).filter((d): d is string => !!d))];
    const where = units.length === 0
      ? "văn phòng/công trường anh/chị phụ trách"
      : units.length <= 3
        ? `văn phòng/công trường <strong>${units.map(escapeHtml).join(", ")}</strong>`
        : `văn phòng/công trường <strong>${units.slice(0, 3).map(escapeHtml).join(", ")}</strong> và ${units.length - 3} đơn vị khác`;
    intro = `Hệ thống cập nhật đến anh/chị thông tin nhân viên thuộc ${where} <strong>chưa được cấp đủ đồng phục theo định mức</strong>. Anh/chị vui lòng tạo yêu cầu cấp trên app Đồng phục để Phòng Hành chính kịp chuẩn bị.`;
  }
  const url = `${frontendUrl.replace(/\/+$/, "")}/uniform`;
  const sum = (list: SecretaryDigest["candidates"]) => list.reduce((s, c) => s + c.totalRemaining, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  const groups = [
    { title: "Nhân viên mới vào làm (thử việc)", note: "định mức thử việc", list: digest.newHires },
    { title: "Nhân viên vừa ký hợp đồng chính thức", note: "định mức chính thức", list: digest.candidates },
  ].filter((g) => g.list.length > 0);
  const numbered = groups.length > 1;
  const sections = groups.map((g, i) =>
    `<h3 style="margin:22px 0 4px;font-size:15px;color:#16315E;">${numbered ? `${i + 1}. ` : ""}${g.title}</h3>
     <p style="margin:0 0 8px;color:#475569;font-size:13px;"><strong>${pad(g.list.length)}</strong> nhân viên · <strong>${sum(g.list)}</strong> vật phẩm chưa cấp theo ${g.note}.</p>
     ${candidateTable(g.list)}`).join("");

  return emailLayout({
    badge: "ĐỀ NGHỊ CẤP ĐỒNG PHỤC",
    badgeStyle: "background:#DBEAFE;color:#1E40AF;",
    bodyHtml: `
      <p style="margin:0 0 10px;">Kính gửi anh/chị <strong>${escapeHtml(digest.name)}</strong>,</p>
      <p style="margin:0 0 4px;line-height:1.55;">${intro}</p>
      ${sections}
      <p style="margin:24px 0 0;">
        <a href="${escapeHtml(url)}" style="background:#16315E;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block;">Tạo yêu cầu cấp phát</a>
      </p>
      <p style="margin:24px 0 0;line-height:1.55;">Trân trọng,<br><span style="color:#475569;">Hệ thống quản lý đồng phục – Coteccons EMS</span></p>
      ${support}
    `,
  });
}

export function topupSubject(digest: SecretaryDigest): string {
  const parts: string[] = [];
  if (digest.newHires.length > 0) parts.push(`${digest.newHires.length} nhân viên mới vào làm`);
  if (digest.candidates.length > 0) parts.push(`${digest.candidates.length} nhân viên vừa ký chính thức`);
  return `[Đồng phục] Đề nghị cấp đồng phục: ${parts.join(", ")}`;
}

export async function handleTopupDigest(now = new Date()): Promise<{ sent: number; skipped: number }> {
  const digests = await buildSecretaryDigests({ now, withinDays: TOPUP_WINDOW_DAYS });
  const frontendUrl = process.env.FRONTEND_URL || "";
  let sent = 0;
  let skipped = 0;

  // Khoá chống trùng theo TUẦN: job chạy lại trong cùng tuần (worker khởi động
  // lại, job bị retry) sẽ không gửi thêm email thứ hai cho cùng một thư ký.
  const weekKey = isoWeekKey(now);
  const support = await uniformSupportHtml();

  for (const digest of digests) {
    try {
      await sendGenericNotification({
        to: digest.email,
        subject: topupSubject(digest),
        html: topupBody(digest, frontendUrl, undefined, support),
        idempotencyKey: `uniform-topup:${digest.userId}:${weekKey}`,
        entityType: "UNIFORM_TOPUP",
        entityId: digest.userId,
      });
      sent += 1;
    } catch (err) {
      skipped += 1;
      logger.error(
        { err: err instanceof Error ? err.message : String(err), userId: digest.userId },
        "[Uniform] gửi email cấp tiếp thất bại",
      );
    }
  }

  // HC: người mới vào làm CHƯA thư ký nào phụ trách (khối văn phòng, công trường chưa có thư ký) —
  // trước 08/10/2026 không ai được nhắc. Gửi mỗi người giữ vai trò HC trong module.
  try {
    const uncovered = await listUncoveredNewHires({ now, withinDays: TOPUP_WINDOW_DAYS });
    if (uncovered.length > 0) {
      const hcs = await prisma.uniformRoleAssignment.findMany({
        where: { role: "HC" },
        select: { user: { select: { id: true, name: true, email: true } } },
      });
      for (const { user } of hcs) {
        if (!user.email) continue;
        try {
          await sendGenericNotification({
            to: user.email,
            subject: `[Đồng phục] Đề nghị cấp đồng phục: ${uncovered.length} nhân viên chưa có thư ký phụ trách`,
            html: topupBody(
              { userId: user.id, name: user.name, email: user.email, newHires: uncovered, candidates: [] },
              frontendUrl,
              "Các nhân viên dưới đây (mới vào làm, hoặc được ghi cần cấp bổ sung) <strong>chưa thuộc phạm vi thư ký nào</strong> (khối văn phòng, hoặc công trường chưa có thư ký) nên chưa có người được nhắc. Đề nghị Phòng Hành chính tạo yêu cầu và cấp phát trực tiếp.",
              support,
            ),
            idempotencyKey: `uniform-topup-hc:${user.id}:${weekKey}`,
            entityType: "UNIFORM_TOPUP",
            entityId: user.id,
          });
          sent += 1;
        } catch (err) {
          skipped += 1;
          logger.error({ err: err instanceof Error ? err.message : String(err), userId: user.id }, "[Uniform] gửi email người mới chưa có thư ký cho P.HC thất bại");
        }
      }
    }
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.message : String(err) }, "[Uniform] không dựng được danh sách người mới chưa có thư ký");
  }

  logger.info({ secretaries: digests.length, sent, skipped }, "[Uniform] quét cấp tiếp sau thử việc xong");
  return { sent, skipped };
}

/**
 * Đồng bộ nhân viên + đơn vị mỗi sáng. Hai đường, chọn theo cấu hình:
 *  · Có WORKDAY_URL ⇒ gọi THẲNG Workday (services/workday-sync.service.ts — Thy 03/10/2026):
 *    đơn vị theo Workday, người chuyển công trường tự sang phạm vi thư ký mới.
 *  · Không thì qua Power Automate (cùng hàm với nút ở /assets/sync). Đơn vị trước: NV mới ở
 *    công trường mới cần có đơn vị thì mới suy ra được khối.
 * Tắt bằng PA_DAILY_SYNC=off; không cấu hình nguồn nào thì bỏ qua.
 */
/** Rà soát đang mở tự nhận thay đổi Workday vừa đồng bộ (Thy 20/11/2026) — không chờ HC bấm. */
async function applyWorkdayToOpenReviews() {
  try {
    const r = await autoApplyWorkdayToReviews();
    if (r.rounds) logger.info(r, "[Uniform] rà soát: tự áp thay đổi Workday");
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.message : String(err) }, "[Uniform] rà soát: tự áp thay đổi Workday thất bại");
  }
}

export async function handleDailyWorkday() {
  await syncMailGroups(); // không phụ thuộc nguồn Workday — chạy cả khi tắt đồng bộ
  const syncOff = ["off", "false", "0"].includes((process.env.PA_DAILY_SYNC ?? "").trim().toLowerCase());
  if (!syncOff && process.env.WORKDAY_URL && process.env.WORKDAY_USER && process.env.WORKDAY_PASS) {
    try {
      const workers = await fetchWorkdayWorkers();
      const r = await syncWorkdayWorkers(workers);
      logger.info({ workers: workers.length, ...r }, "[Uniform] đồng bộ trực tiếp từ Workday xong");
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : String(err) }, "[Uniform] đồng bộ trực tiếp từ Workday thất bại");
    }
    // Người SẮP vào làm (12/10/2026) — lượt riêng, chỉ nạp người có ngày vào làm sau hôm nay.
    try {
      const upcoming = await fetchUpcomingHires(upcomingHireDays());
      const r = upcoming.length ? await syncWorkdayWorkers(upcoming, { partial: true }) : null;
      logger.info({ upcoming: upcoming.length, created: r?.created ?? 0 }, "[Uniform] nạp người sắp vào làm từ Workday xong");
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : String(err) }, "[Uniform] nạp người sắp vào làm thất bại");
    }
    await autoAssignSecretaries();
    await applyWorkdayToOpenReviews();
    return;
  }
  if (syncOff || !process.env.SYNC_EMPLOYEES_URL) {
    logger.info({ syncOff }, "[Uniform] bỏ qua đồng bộ Workday hằng ngày (tắt hoặc chưa cấu hình)");
    return;
  }
  if (process.env.SYNC_ORGS_OLD_URL && process.env.SYNC_ORGS_NEW_URL) {
    try {
      const orgs = await syncOrgsFromPa({ trigger: "SCHEDULE" });
      logger.info({ synced: orgs.synced, failed: orgs.failed }, "[Uniform] đồng bộ đơn vị từ Workday xong");
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : String(err) }, "[Uniform] đồng bộ đơn vị từ Workday thất bại");
    }
  }
  try {
    const emps = await syncEmployeesFromPa({ trigger: "SCHEDULE" });
    logger.info({ synced: emps.synced, skipped: emps.skipped, failed: emps.failed }, "[Uniform] đồng bộ nhân viên từ Workday xong");
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.message : String(err) }, "[Uniform] đồng bộ nhân viên từ Workday thất bại");
  }
  await autoAssignSecretaries();
  await applyWorkdayToOpenReviews();
}

/** Thành viên mail nhóm (30/10/2026) — người rời / vào nhóm trên Microsoft 365 thì quyền đổi theo. */
async function syncMailGroups() {
  try {
    const r = await syncAllMailGroups();
    if (r.groups) logger.info(r, "[Uniform] đồng bộ thành viên mail nhóm xong");
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.message : String(err) }, "[Uniform] đồng bộ thành viên mail nhóm thất bại");
  }
}

/** Sau đồng bộ: Project Administrator ⇒ thư ký phụ trách cụm / dự án của họ (05/10/2026). */
async function autoAssignSecretaries() {
  try {
    const r = await autoAssignProjectAdmins();
    logger.info({ added: r.added, moved: r.moved, removed: r.removed, skipped: r.skipped.length }, "[Uniform] tự gán thư ký Project Administrator xong");
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.message : String(err) }, "[Uniform] tự gán thư ký thất bại");
  }
}

/**
 * MAIL HẰNG NGÀY BÁO NGƯỜI MỚI (Thy 12/10/2026 cho Tuyển dụng; 30/10/2026 mở cho THƯ KÝ — admin phòng ban
 * khối VP tạo yêu cầu từ lúc thử việc, cần biết ngay chứ không đợi mail thứ Hai): người mới — đã vào làm hoặc
 * SẮP vào làm (mọi ngày onboard, 16/11/2026) — trong phạm vi của từng người, xuất hiện trên Workday từ lần mail trước.
 * 16/11/2026: Tuyển dụng không nhận nữa; người chưa có thư ký ⇒ báo HC để gán. Mỗi người chỉ báo một lần (lần đầu app thấy họ); không có ai mới thì
 * không gửi. Mail thứ Hai vẫn nhắc người còn tồn.
 */
export async function handleNewHireHourly(now = new Date()): Promise<{ fetched: number; created: number; sent: number }> {
  let pulled = { fetched: 0, created: 0 };
  try {
    pulled = await pullRecentHires(now);
  } catch (err) {
    // Lượt nhẹ hỏng (Workday không nhận bộ lọc, mạng…) vẫn gửi mail cho người lượt 05:00 đã nạp.
    logger.error({ err: err instanceof Error ? err.message : String(err) }, "[Uniform] lấy người mới từ Workday thất bại");
  }
  const { sent } = await handleNewHireDaily(now);
  return { ...pulled, sent };
}

/** Lượt nhẹ: người vừa Hire trên Workday trong 26 giờ qua ⇒ nạp vào app. Chưa cấu hình Workday thì bỏ qua. */
export async function pullRecentHires(now = new Date()): Promise<{ fetched: number; created: number }> {
  const syncOff = ["off", "false", "0"].includes((process.env.PA_DAILY_SYNC ?? "").trim().toLowerCase());
  if (syncOff || !process.env.WORKDAY_URL || !process.env.WORKDAY_USER || !process.env.WORKDAY_PASS) return { fetched: 0, created: 0 };
  // Chỉ người đang hiệu lực (kể cả sắp vào làm trong N ngày): người huỷ tuyển / vào làm xa hơn N ngày để lượt 05:00
  // xử lý — tạo sớm thì "ngày app thấy lần đầu" (mốc mail báo + nhắc 3 ngày) bị tính sai.
  const list = (await fetchRecentHires(26, upcomingHireDays(), now)).filter((w) => w.active);
  const r = list.length ? await syncWorkdayWorkers(list, { partial: true }) : null;
  logger.info({ fetched: list.length, created: r?.created ?? 0 }, "[Uniform] lượt nhẹ người mới từ Workday xong");
  return { fetched: list.length, created: r?.created ?? 0 };
}

export async function handleNewHireDaily(now = new Date()): Promise<{ sent: number }> {
  // Gom người mới MỘT lần cho cả công ty rồi chia theo phạm vi từng thư ký — khỏi dựng danh sách lặp lại.
  const candidates = await listTopupCandidates({ stage: "PROBATION", now });
  if (candidates.length === 0) return { sent: 0 };
  const employees = new Map(
    (await prisma.assetEmployee.findMany({
      where: { id: { in: candidates.map((c) => c.employeeKey.slice(3)) } },
      select: { id: true, createdAt: true, orgStructureId: true, department: true },
    })).map((e) => [`PA:${e.id}`, e]),
  );
  // Chỉ THƯ KÝ (16/11/2026 — Tuyển dụng không nhận việc cấp đồng phục nữa).
  const assignments = await prisma.uniformRoleAssignment.findMany({
    where: { role: "SECRETARY" },
    select: { user: { select: { id: true, name: true, email: true } } },
  });
  const users = new Map(assignments.map((a) => [a.user.id, a.user]));
  const scopeRows = await prisma.uniformSecretaryScope.findMany({
    where: { userId: { in: [...users.keys()] }, scopeType: { not: "AUTO_OFF" } },
    select: { userId: true, scopeType: true, scopeValue: true },
  });
  const frontendUrl = (process.env.FRONTEND_URL || "").replace(/\/+$/, "");
  const support = await uniformSupportHtml();
  // Chạy mỗi giờ (và khi bấm "Lấy người mới ngay") ⇒ khoá theo phút, "mới" vẫn tính từ lần mail trước.
  const runKey = new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 16);
  /** "Mới" = app thấy lần đầu SAU lần mail trước gửi cho người này (chưa có ⇒ 24 giờ qua). */
  const sinceFor = async (prefix: string) =>
    (await prisma.emailDeliveryLog.findFirst({
      where: { idempotencyKey: { startsWith: prefix }, status: "SENT" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }))?.createdAt ?? new Date(now.getTime() - DAY_MS);
  const allScopes: EmployeeScopeFilter[] = [];
  let sent = 0;
  for (const user of users.values()) {
    const rows = scopeRows.filter((r) => r.userId === user.id);
    if (!rows.length) continue;
    const scope = await secretaryScopeFilter(rows);
    allScopes.push(scope);
    if (!user.email) continue;
    const since = await sinceFor(`uniform-newhire:${user.id}:`);
    const fresh = candidates.filter((c) => {
      const e = employees.get(c.employeeKey);
      return !!e && e.createdAt > since && isEmployeeInScope(scope, e);
    });
    if (fresh.length === 0) continue;
    try {
      await sendGenericNotification({
        to: user.email,
        subject: `[Đồng phục] Nhân viên mới cần chuẩn bị đồng phục: ${fresh.length} người`,
        html: newHireBody(user.name, fresh, frontendUrl, "secretary", support),
        idempotencyKey: `uniform-newhire:${user.id}:${runKey}`,
        entityType: "UNIFORM_TOPUP",
        entityId: user.id,
      });
      sent += 1;
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : String(err), userId: user.id }, "[Uniform] gửi mail người mới thất bại");
    }
  }

  // Người mới CHƯA có thư ký phụ trách (phòng ban / công trường chưa gán) ⇒ báo HC ngay để gán thư ký (16/11/2026).
  const hcs = await prisma.uniformRoleAssignment.findMany({
    where: { role: "HC" }, // Trưởng phòng HC không nhận mail (HC 02/11/2026)
    select: { user: { select: { id: true, name: true, email: true } } },
  });
  for (const { user } of hcs) {
    if (!user.email) continue;
    const since = await sinceFor(`uniform-newhire-hc:${user.id}:`);
    const orphan = candidates.filter((c) => {
      const e = employees.get(c.employeeKey);
      return !!e && e.createdAt > since && !allScopes.some((sc) => isEmployeeInScope(sc, e));
    });
    if (orphan.length === 0) continue;
    try {
      await sendGenericNotification({
        to: user.email,
        subject: `[Đồng phục] Cần gán thư ký: ${orphan.length} nhân viên mới chưa có thư ký phụ trách`,
        html: newHireBody(user.name, orphan, frontendUrl, "hc", support),
        idempotencyKey: `uniform-newhire-hc:${user.id}:${runKey}`,
        entityType: "UNIFORM_TOPUP",
        entityId: user.id,
      });
      sent += 1;
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : String(err), userId: user.id }, "[Uniform] gửi mail người mới chưa có thư ký cho P.HC thất bại");
    }
  }
  logger.info({ candidates: candidates.length, sent }, "[Uniform] mail người mới hằng ngày xong");
  return { sent };
}

export function newHireBody(name: string, list: Awaited<ReturnType<typeof listTopupCandidates>>, frontendUrl: string, mode: "secretary" | "hc" = "secretary", support = ""): string {
  const cell = "padding:8px 10px;border-bottom:1px solid #E5E7EB;vertical-align:top;";
  const d = (x: Date | null) => (x ? x.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "—");
  const rows = list.slice(0, 50).map((c) => {
    const upcoming = (c.daysSincePassed ?? 0) < 0;
    return `<tr>
      <td style="${cell}"><strong>${escapeHtml(c.fullName)}</strong><br><span style="color:#6B7280;font-size:12px;">${escapeHtml(c.code ?? "")}${c.jobTitle ? ` · ${escapeHtml(c.jobTitle)}` : ""}${c.email ? ` · ${escapeHtml(c.email)}` : ""}</span></td>
      <td style="${cell}">${escapeHtml(c.department ?? "—")}</td>
      <td style="${cell}white-space:nowrap;">${d(c.hireDate)}${upcoming ? `<br><span style="color:#B45309;font-size:12px;">còn ${-(c.daysSincePassed ?? 0)} ngày</span>` : ""}</td>
      <td style="${cell}white-space:nowrap;">${c.items.map((i) => `${escapeHtml(i.itemName)}: <strong>${i.remaining}</strong>`).join("<br>")}</td>
    </tr>`;
  }).join("");
  const hc = mode === "hc";
  const intro = hc
    ? `Hệ thống ghi nhận <strong>${list.length}</strong> nhân viên mới (đã hoặc sắp nhận việc) thuộc đơn vị <strong>chưa có thư ký phụ trách</strong>, nên chưa có ai được thông báo chuẩn bị đồng phục. Đề nghị Phòng Hành chính gán thư ký cho các đơn vị này tại trang Phân quyền, hoặc tạo yêu cầu cấp phát trực tiếp.`
    : (() => {
        // Thy 18/11/2026: cùng cách nói với mail đề nghị cấp — nêu đích danh văn phòng / công trường, "app Đồng phục".
        const units = [...new Set(list.map((c) => c.department?.trim()).filter((x): x is string => !!x))];
        const where = units.length === 0
          ? "văn phòng/công trường anh/chị phụ trách"
          : `văn phòng/công trường <strong>${units.slice(0, 3).map(escapeHtml).join(", ")}</strong>${units.length > 3 ? ` và ${units.length - 3} đơn vị khác` : ""}`;
        return `Hệ thống cập nhật đến anh/chị thông tin <strong>${list.length}</strong> nhân viên mới thuộc ${where} (đã hoặc sắp nhận việc). Anh/chị vui lòng tạo yêu cầu cấp đồng phục, sổ tay trên app Đồng phục để Phòng Hành chính kịp chuẩn bị trước ngày nhận việc.`;
      })();
  const button = hc
    ? { href: `${frontendUrl}/uniform/permissions`, label: "Gán thư ký" }
    : { href: `${frontendUrl}/uniform`, label: "Tạo yêu cầu cấp phát" };
  return emailLayout({
    badge: hc ? "CẦN GÁN THƯ KÝ" : "NHÂN VIÊN MỚI",
    badgeStyle: hc ? "background:#FEF3C7;color:#92400E;" : "background:#DBEAFE;color:#1E40AF;",
    bodyHtml: `
      <p style="margin:0 0 10px;">Kính gửi anh/chị <strong>${escapeHtml(name)}</strong>,</p>
      <p style="margin:0 0 14px;line-height:1.55;">${intro}</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 8px;">
        <thead><tr style="background:#F3F4F6;">
          <th style="padding:8px 10px;text-align:left;">Nhân viên</th>
          <th style="padding:8px 10px;text-align:left;">Phòng ban / công trường</th>
          <th style="padding:8px 10px;text-align:left;white-space:nowrap;">Ngày nhận việc</th>
          <th style="padding:8px 10px;text-align:left;white-space:nowrap;">Được cấp</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${list.length > 50 ? `<p style="margin:0 0 8px;color:#6B7280;font-size:13px;">…và ${list.length - 50} người nữa, xem đầy đủ trên hệ thống.</p>` : ""}
      <p style="margin:0 0 8px;color:#6B7280;font-size:13px;">Nhân viên chưa có email công ty vẫn tìm được trên hệ thống theo họ tên hoặc MSNV.</p>
      <p style="margin:24px 0 0;">
        <a href="${escapeHtml(button.href)}" style="background:#16315E;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block;">${button.label}</a>
      </p>
      <p style="margin:24px 0 0;line-height:1.55;">Trân trọng,<br><span style="color:#475569;">Hệ thống quản lý đồng phục – Coteccons EMS</span></p>
      ${support}
    `,
  });
}

/**
 * NHẮC NGƯỜI MỚI CHƯA TẠO YÊU CẦU (Thy 31/10/2026). Mốc = ngày app thấy người đó lần đầu (cũng là ngày có mail
 * báo người mới), đếm ngày làm việc thứ Hai – thứ Bảy:
 *   · đủ 3 ngày mà chưa có yêu cầu ĐÃ GỬI HC ⇒ nhắc người phải tạo, một lần: thư ký phụ trách đơn vị (khối VP là
 *     admin phòng ban); đơn vị chưa có thư ký ⇒ không ai để nhắc (HC đã được báo ngay trong mail người mới, 16/11/2026).
 *   · đủ 7 ngày vẫn chưa ⇒ (TẮT từ 20/11/2026) báo HC kèm tên người phụ trách. HC: "thư ký gửi request thì báo
 *     email HC 1 lần, không cần remind" ⇒ HC chỉ nhận mail Yêu cầu mới; bật lại bằng UNIFORM_NEWHIRE_ESCALATE_HC=on.
 * Chỉ xét người app thấy trong khoảng mốc + 3 ngày — người tồn từ trước khi có tính năng không bị nhắc dồn.
 * Có yêu cầu nháp chưa gửi vẫn nhắc, mail ghi rõ "có nháp".
 */
export const NEWHIRE_REMIND_DAYS = 3;
export const NEWHIRE_ESCALATE_DAYS = 7;
const NEWHIRE_GRACE_DAYS = 3;

const vnDateOf = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

/** Số ngày làm việc (T2–T7) sau ngày `from` tới hết ngày `now`, theo lịch Việt Nam. */
export function workdaysSince(from: Date, now: Date): number {
  const end = vnDateOf(now);
  const d = new Date(`${vnDateOf(from)}T00:00:00Z`);
  let n = 0;
  for (d.setUTCDate(d.getUTCDate() + 1); d.toISOString().slice(0, 10) <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() !== 0) n++;
  }
  return n;
}

export interface NewHireOverdueRow {
  employeeId: string;
  fullName: string;
  code: string | null;
  jobTitle: string | null;
  department: string | null;
  hireDate: Date | null;
  firstSeen: Date;
  workdays: number;
  hasDraft: boolean;
  orgStructureId: string | null;
}

/**
 * Đợt cấp nhắc khi chưa có yêu cầu (Thy 17/11/2026 thêm đợt chính thức):
 *   PROBATION — người mới: mốc = ngày có trên hệ thống (Tuyển dụng nhập Workday, có thể trước ngày onboard). Mã D3/D7.
 *   OFFICIAL  — lên chính thức: mốc = ngày chính thức (Workday). Mã O3/O7.
 */
export type OverdueStage = "PROBATION" | "OFFICIAL";
const STAGE_CODE: Record<OverdueStage, { remind: string; escalate: string }> = {
  PROBATION: { remind: "D3", escalate: "D7" },
  OFFICIAL: { remind: "O3", escalate: "O7" },
};

/** Người tới mốc nhắc (3 ngày) hoặc báo HC (7 ngày) mà chưa nhắc lần nào ở mốc đó. Tách hàm để kiểm thử được. */
export async function collectNewHireOverdue(now = new Date(), stage: OverdueStage = "PROBATION"): Promise<{ remind: NewHireOverdueRow[]; escalate: NewHireOverdueRow[] }> {
  // Mốc 7 + 3 ngày làm việc ≈ 12 ngày lịch — lấy dư 16 ngày, lọc chính xác bằng workdaysSince.
  const since = new Date(now.getTime() - 16 * DAY_MS);
  const official = stage === "OFFICIAL";
  const employees = (await prisma.assetEmployee.findMany({
    where: {
      ...(official ? { officialDate: { gte: since, lte: now } } : { createdAt: { gte: since } }),
      OR: [{ dateQuit: null }, { dateQuit: { gt: now } }],
    },
    select: { id: true, name: true, code: true, jobTitle: true, department: true, dateEmployment: true, officialDate: true, createdAt: true, orgStructureId: true },
  })).map((e) => ({ ...e, anchor: official ? e.officialDate! : e.createdAt }));
  if (employees.length === 0) return { remind: [], escalate: [] };
  // Còn món chưa cấp ở đợt đang xét (đã loại thực tập sinh, người cấp đủ, người bị chặn vì thiếu dữ liệu).
  const open = new Set((await listTopupCandidates({ stage, now, limit: 1000, ...(official ? { withinDays: 16 } : {}) })).map((c) => c.employeeKey.slice(3)));
  const anchorOf = new Map(employees.map((e) => [`PA:${e.id}`, e.anchor]));
  // Đợt chính thức: yêu cầu cấp thử việc từ mấy tháng trước KHÔNG tính — chỉ yêu cầu tạo từ 3 tuần trước ngày
  // chính thức trở đi (thư ký được báo trước người "còn N ngày" lên chính thức nên có thể tạo sớm).
  const lines = (await prisma.uniformRequestLine.findMany({
    // Dòng đã huỷ (huỷ riêng một người, 17/11/2026) không tính là đã gửi — như huỷ cả yêu cầu.
    where: { employeeKey: { in: employees.map((e) => `PA:${e.id}`) }, status: { not: "CANCELLED" }, uniformRequest: { status: { not: REQUEST_STATUS.CANCELLED } } },
    select: { employeeKey: true, uniformRequest: { select: { status: true, createdAt: true } } },
  })).filter((l) => !official || l.uniformRequest.createdAt.getTime() >= anchorOf.get(l.employeeKey)!.getTime() - 21 * DAY_MS);
  const submitted = new Set(lines.filter((l) => l.uniformRequest.status !== REQUEST_STATUS.DRAFT).map((l) => l.employeeKey.slice(3)));
  const drafts = new Set(lines.filter((l) => l.uniformRequest.status === REQUEST_STATUS.DRAFT).map((l) => l.employeeKey.slice(3)));
  const done = await prisma.uniformNewHireReminder.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) } },
    select: { employeeId: true, stage: true },
  });
  const marked = new Set(done.map((d) => `${d.employeeId}:${d.stage}`));
  const remind: NewHireOverdueRow[] = [];
  const escalate: NewHireOverdueRow[] = [];
  for (const e of employees) {
    if (submitted.has(e.id)) continue;
    // Nháp giữ chỗ định mức nên người đó rời danh sách "cần cấp" — vẫn tính là chưa tạo.
    if (!open.has(e.id) && !drafts.has(e.id)) continue;
    const workdays = workdaysSince(e.anchor, now);
    const row: NewHireOverdueRow = {
      employeeId: e.id, fullName: e.name, code: e.code, jobTitle: e.jobTitle, department: e.department,
      hireDate: e.dateEmployment, firstSeen: e.anchor, workdays, hasDraft: drafts.has(e.id), orgStructureId: e.orgStructureId,
    };
    const code = STAGE_CODE[stage];
    // Đợt chính thức mới bật (17/11/2026): người đã quá 7 ngày mà CHƯA được nhắc mốc 3 thì nhắc thư ký trước,
    // không báo HC ngay — tránh dồn cả loạt người lên HC khi thư ký chưa hề được nhắc.
    if (workdays >= NEWHIRE_ESCALATE_DAYS && official && !marked.has(`${e.id}:${code.remind}`)) {
      remind.push(row);
    } else if (workdays >= NEWHIRE_ESCALATE_DAYS) {
      if (workdays <= NEWHIRE_ESCALATE_DAYS + NEWHIRE_GRACE_DAYS && !marked.has(`${e.id}:${code.escalate}`)) escalate.push(row);
    } else if (workdays >= NEWHIRE_REMIND_DAYS && !marked.has(`${e.id}:${code.remind}`)) {
      remind.push(row);
    }
  }
  return { remind, escalate };
}

/** Người phải tạo yêu cầu cho từng nhân viên — xem collectNewHireOverdue. */
async function newHireOwners(rows: NewHireOverdueRow[]): Promise<Map<string, { name: string; email: string }[]>> {
  const out = new Map<string, { name: string; email: string }[]>();
  if (rows.length === 0) return out;
  const roles = await prisma.uniformRoleAssignment.findMany({
    where: { role: "SECRETARY" }, // Tuyển dụng không còn là người dự phòng (16/11/2026)
    select: { role: true, user: { select: { id: true, name: true, email: true } } },
  });
  const scopeRows = await prisma.uniformSecretaryScope.findMany({
    where: { userId: { in: roles.map((r) => r.user.id) }, scopeType: { not: "AUTO_OFF" } },
    select: { userId: true, scopeType: true, scopeValue: true },
  });
  const secretaries: { name: string; email: string; scope: EmployeeScopeFilter }[] = [];
  for (const a of roles) {
    if (a.role !== "SECRETARY" || !a.user.email) continue;
    const mine = scopeRows.filter((r) => r.userId === a.user.id);
    if (mine.length) secretaries.push({ name: a.user.name, email: a.user.email, scope: await secretaryScopeFilter(mine) });
  }
  for (const row of rows) {
    const owners = secretaries.filter((s) => isEmployeeInScope(s.scope, row)).map(({ name, email }) => ({ name, email }));
    out.set(row.employeeId, [...new Map(owners.map((o) => [o.email.toLowerCase(), o])).values()]);
  }
  return out;
}

export async function handleNewHireOverdue(now = new Date()): Promise<{ reminded: number; escalated: number }> {
  let reminded = 0;
  let escalated = 0;
  for (const stage of ["PROBATION", "OFFICIAL"] as const) {
    try {
      const r = await runOverdueStage(stage, now);
      reminded += r.reminded;
      escalated += r.escalated;
    } catch (err) {
      // Một đợt lỗi không được chặn đợt còn lại.
      logger.error({ stage, err: err instanceof Error ? err.message : String(err) }, "[Uniform] nhắc chưa tạo yêu cầu lỗi");
    }
  }
  return { reminded, escalated };
}

async function runOverdueStage(stage: OverdueStage, now: Date): Promise<{ reminded: number; escalated: number }> {
  const { remind, escalate } = await collectNewHireOverdue(now, stage);
  const code = STAGE_CODE[stage];
  const who = stage === "OFFICIAL" ? "nhân viên lên chính thức" : "nhân viên mới";
  const keyPart = stage === "OFFICIAL" ? "uniform-official" : "uniform-newhire";
  const frontendUrl = (process.env.FRONTEND_URL || "").replace(/\/+$/, "");
  const vnDate = vnDateOf(now);
  const owners = await newHireOwners([...remind, ...escalate]);

  // D3 — gom một mail cho mỗi người phụ trách.
  const byOwner = new Map<string, { name: string; email: string; rows: NewHireOverdueRow[] }>();
  for (const row of remind) {
    for (const o of owners.get(row.employeeId) ?? []) {
      const k = o.email.toLowerCase();
      const g = byOwner.get(k) ?? { ...o, rows: [] };
      g.rows.push(row);
      byOwner.set(k, g);
    }
  }
  const delivered = new Map<string, string[]>(); // employeeId → email đã nhận
  for (const g of byOwner.values()) {
    try {
      await sendGenericNotification({
        to: g.email,
        subject: `[Đồng phục] Nhắc: ${g.rows.length} ${who} đã ${NEWHIRE_REMIND_DAYS} ngày chưa có yêu cầu cấp đồng phục`,
        html: overdueBody(g.name, g.rows, frontendUrl, "remind", undefined, await uniformSupportHtml(), stage),
        idempotencyKey: `${keyPart}-remind:${g.email.toLowerCase()}:${vnDate}`,
        entityType: "UNIFORM_TOPUP",
        entityId: g.email.toLowerCase(),
      });
      for (const r of g.rows) delivered.set(r.employeeId, [...(delivered.get(r.employeeId) ?? []), g.email]);
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : String(err), to: g.email }, "[Uniform] gửi mail nhắc người mới thất bại");
    }
  }
  // Đánh dấu người đã nhắc được, và người KHÔNG có ai phụ trách (khỏi xét lại mỗi ngày — tới mốc 7 thì báo HC).
  const remindDone = remind.filter((r) => delivered.has(r.employeeId) || (owners.get(r.employeeId) ?? []).length === 0);
  if (remindDone.length) {
    await prisma.uniformNewHireReminder.createMany({
      data: remindDone.map((r) => ({ employeeId: r.employeeId, stage: code.remind, recipients: (delivered.get(r.employeeId) ?? []).join(", ") || null })),
      skipDuplicates: true,
    });
  }

  // D7 — báo HC. TẮT mặc định (HC 20/11/2026: không remind HC) — bật lại bằng UNIFORM_NEWHIRE_ESCALATE_HC=on.
  let escalated = 0;
  const escalateOn = ["on", "true", "1"].includes((process.env.UNIFORM_NEWHIRE_ESCALATE_HC ?? "").trim().toLowerCase());
  if (escalate.length && escalateOn) {
    const hc = await prisma.uniformRoleAssignment.findMany({
      where: { role: "HC" }, // Trưởng phòng HC không nhận mail (HC 02/11/2026)
      select: { user: { select: { id: true, name: true, email: true } } },
    });
    const people = [...new Map(hc.filter((h) => h.user.email).map((h) => [h.user.email!.toLowerCase(), h.user])).values()];
    let ok = false;
    for (const u of people) {
      try {
        await sendGenericNotification({
          to: u.email!,
          subject: `[Đồng phục] ${escalate.length} ${who} đã ${NEWHIRE_ESCALATE_DAYS} ngày chưa có yêu cầu cấp đồng phục`,
          html: overdueBody(u.name, escalate, frontendUrl, "escalate", owners, await uniformSupportHtml(), stage),
          idempotencyKey: `${keyPart}-escalate:${u.id}:${vnDate}`,
          entityType: "UNIFORM_TOPUP",
          entityId: u.id,
        });
        ok = true;
      } catch (err) {
        logger.error({ err: err instanceof Error ? err.message : String(err), userId: u.id }, "[Uniform] gửi mail báo P.HC người mới quá hạn thất bại");
      }
    }
    if (ok) {
      await prisma.uniformNewHireReminder.createMany({
        data: escalate.map((r) => ({ employeeId: r.employeeId, stage: code.escalate, recipients: people.map((p) => p.email).join(", ") })),
        skipDuplicates: true,
      });
      escalated = escalate.length;
    }
  }
  logger.info({ stage, remind: remind.length, mails: byOwner.size, escalated }, "[Uniform] nhắc chưa tạo yêu cầu xong");
  return { reminded: remindDone.length, escalated };
}

function overdueBody(
  name: string,
  list: NewHireOverdueRow[],
  frontendUrl: string,
  kind: "remind" | "escalate",
  owners?: Map<string, { name: string; email: string }[]>,
  support = "",
  stage: OverdueStage = "PROBATION",
): string {
  const official = stage === "OFFICIAL";
  const who = official ? "nhân viên vừa lên chính thức" : "nhân viên mới";
  const since = official ? "lên chính thức" : "có trên hệ thống";
  const what = official ? " đợt chính thức" : "";
  const cell = "padding:6px 10px;border-bottom:1px solid #E5E7EB;";
  const d = (x: Date | null) => (x ? x.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "—");
  const rows = list.slice(0, 80).map((r) => {
    const who = owners?.get(r.employeeId) ?? [];
    return `<tr>
      <td style="${cell}">${escapeHtml(r.fullName)}<br><span style="color:#6B7280;font-size:12px;">${escapeHtml(r.code ?? "")}${r.jobTitle ? ` · ${escapeHtml(r.jobTitle)}` : ""}</span></td>
      <td style="${cell}">${escapeHtml(r.department ?? "—")}</td>
      <td style="${cell}white-space:nowrap;">${d(r.hireDate)}</td>
      <td style="${cell}white-space:nowrap;">${d(r.firstSeen)}<br><span style="color:#B45309;font-size:12px;">${r.workdays} ngày làm việc</span></td>
      ${kind === "escalate" ? `<td style="${cell}">${who.length ? who.map((o) => escapeHtml(o.name)).join(", ") : `<span style="color:#B91C1C;">Chưa có người phụ trách</span>`}</td>` : ""}
      <td style="${cell}">${r.hasDraft ? `<span style="color:#B45309;">Có nháp, chưa gửi</span>` : "Chưa tạo"}</td>
    </tr>`;
  }).join("");
  const intro = kind === "remind"
    ? `Các ${who} dưới đây đã ${since} <strong>${NEWHIRE_REMIND_DAYS} ngày làm việc</strong> nhưng chưa có yêu cầu cấp đồng phục${what} gửi Hành chính. Bạn tạo (hoặc gửi bản nháp) giúp để kịp chuẩn bị:`
    : `Các ${who} dưới đây đã ${since} <strong>${NEWHIRE_ESCALATE_DAYS} ngày làm việc</strong>, người phụ trách đã được nhắc nhưng vẫn chưa có yêu cầu cấp đồng phục${what}:`;
  return emailLayout({
    badge: kind === "remind" ? "NHẮC TẠO YÊU CẦU" : "QUÁ HẠN TẠO YÊU CẦU",
    badgeStyle: kind === "remind" ? "background:#FEF3C7;color:#92400E;" : "background:#FEE2E2;color:#991B1B;",
    bodyHtml: `
      <p style="margin:0 0 8px;">Chào ${escapeHtml(name)},</p>
      <p style="margin:0 0 12px;">${intro}</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 8px;">
        <thead><tr style="background:#F3F4F6;">
          <th style="padding:6px 10px;text-align:left;">Nhân viên</th>
          <th style="padding:6px 10px;text-align:left;">Phòng ban / công trường</th>
          <th style="padding:6px 10px;text-align:left;">Onboard</th>
          <th style="padding:6px 10px;text-align:left;">${official ? "Lên chính thức" : "Có trên hệ thống từ"}</th>
          ${kind === "escalate" ? `<th style="padding:6px 10px;text-align:left;">Người phụ trách</th>` : ""}
          <th style="padding:6px 10px;text-align:left;">Yêu cầu</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${list.length > 80 ? `<p style="margin:0 0 8px;color:#6B7280;font-size:13px;">…và ${list.length - 80} người nữa, xem đầy đủ trên hệ thống.</p>` : ""}
      <p style="margin:24px 0 0;">
        <a href="${escapeHtml(`${frontendUrl}/uniform`)}" style="background:#16315E;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block;">Mở hệ thống đồng phục</a>
      </p>
      ${support}
    `,
  });
}

/** "2026-W39" — khoá tuần theo ISO, dùng cho idempotencyKey. */
export function isoWeekKey(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  // ISO: thứ Năm của tuần quyết định tuần đó thuộc năm nào.
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function startUniformWorker() {
  const worker = new Worker(
    "uniform",
    async (job) => {
      if (!KNOWN_JOBS.has(job.name)) throw new Error(`[Uniform] Unknown job name: ${job.name}`);
      if (job.name === "uniform_reminder_sweep") await handleReminderSweep();
      if (job.name === "uniform_topup_digest") await handleTopupDigest();
      if (job.name === "uniform_daily_workday") await handleDailyWorkday();
      if (job.name === "uniform_newhire_daily") await handleNewHireHourly();
      if (job.name === "uniform_newhire_overdue") await handleNewHireOverdue();
      if (job.name === "uniform_campaign_daily") await handleCampaignDaily();
    },
    { connection: redisConnection, concurrency: 1 },
  );

  worker.on("failed", (job, err) =>
    logger.error({ jobId: job?.id, name: job?.name, err: err.message }, "[Uniform] Job failed"),
  );

  logger.info("[Uniform] Worker started");
  return worker;
}

/** Chiến dịch: nhắc tự động (mỗi ngày từ D-5 tới ngày hết hạn, 2 ngày cuối CC trưởng đơn vị) + tự xác nhận nhận hàng sau 7 ngày. */
export async function handleCampaignDaily(now = new Date()) {
  const { campaignAutoRemind } = await import("../services/uniform-campaign.service");
  const { autoConfirmShipments } = await import("../services/uniform-campaign-stock.service");
  const reminded = await campaignAutoRemind(now);
  const confirmed = await autoConfirmShipments(now);
  logger.info({ reminded, confirmed }, "[Uniform] campaign daily");
}
