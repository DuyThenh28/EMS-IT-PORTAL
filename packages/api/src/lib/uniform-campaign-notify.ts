/**
 * Email của CHIẾN DỊCH ĐỒNG PHỤC. Mọi tiêu đề bắt đầu "[Đăng ký áo]" (Thy 04/11/2026).
 * Không ném lỗi — người gọi bỏ qua (gửi mail hỏng không chặn thao tác). Ngoài production mail đi
 * qua lớp an toàn (mail-safety): chuyển hướng về hộp test, trừ địa chỉ trong allowlist.
 */
import { prisma } from "./prisma";
import { emailLayout, sendGenericNotification } from "./mailer";
import { resolveRecipients, resolveSiteCommanders } from "./uniform-notify";
import { effectiveDeadline } from "./uniform-campaign";
import { receiveListFileName, receiveListXlsx, unitReceiveList } from "./uniform-campaign-receive-list";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const split = (raw: string | undefined) => (raw ?? "").split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
const dmy = (d: Date) => d.toLocaleDateString("vi-VN", { timeZone: "UTC" });
const base = () => (process.env.FRONTEND_URL || "").replace(/\/+$/, "");
const button = (href: string, label: string) =>
  `<p style="margin:24px 0 0;"><a href="${esc(href)}" style="background:#16315E;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block;">${esc(label)}</a></p>`;
const unitUrl = (cid: string, uid: string) => `${base()}/uniform/campaigns/${cid}/units/${uid}`;
const campaignUrl = (cid: string) => `${base()}/uniform/campaigns/${cid}`;

export interface CampaignNotifyOutcome { sent: boolean; reason?: string }

async function hcEmails(): Promise<string[]> {
  return resolveRecipients(split(process.env.UNIFORM_MAIL_HC));
}

async function load(cid: string, uid: string) {
  const unit = await prisma.uniformCampaignUnit.findFirst({ where: { id: uid, campaignId: cid }, include: { campaign: true } });
  return unit;
}

/** Thư ký chính + đồng thư ký (cùng phạm vi) — người đầu là "Tới", còn lại CC. */
const secTo = (u: { secretaryEmail: string | null; coSecretaryEmails?: string[] } | null | undefined) =>
  u?.secretaryEmail ? [u.secretaryEmail, ...(u.coSecretaryEmails ?? [])] : null;

type Attachment = { filename: string; content: Buffer; contentType?: string };
async function send(toAll: string | string[] | null, subject: string, badge: string, body: string, key: string, cc: string[] = [], attachments?: Attachment[]): Promise<CampaignNotifyOutcome> {
  const list = Array.isArray(toAll) ? toAll.filter(Boolean) : toAll ? [toAll] : [];
  const to = list[0];
  if (!to) return { sent: false, reason: "Không có địa chỉ nhận" };
  cc = [...list.slice(1), ...cc];
  // Chạy thử trên dev: tắt hẳn mail chiến dịch (đường gửi dự phòng Power Automate không qua lớp mail-safety).
  if (process.env.UNIFORM_CAMPAIGN_MAIL_OFF === "1") return { sent: false, reason: "Mail kế hoạch đang tắt (UNIFORM_CAMPAIGN_MAIL_OFF)" };
  await sendGenericNotification({
    to, cc: cc.filter((x) => x && x !== to).join(",") || null, subject: `[Đăng ký áo] ${subject}`,
    html: emailLayout({ badge, badgeStyle: "background:#DBEAFE;color:#1E40AF;", bodyHtml: body }),
    idempotencyKey: key, entityType: "UNIFORM_CAMPAIGN", attachments,
  });
  return { sent: true };
}

/** Mở đăng ký: mỗi thư ký một email riêng (tên chiến dịch, hạn, nút mở trang). */
export async function notifyCampaignOpened(cid: string) {
  const units = await prisma.uniformCampaignUnit.findMany({ where: { campaignId: cid, secretaryEmail: { not: null } }, include: { campaign: true } });
  for (const u of units) {
    const c = u.campaign;
    await send(
      u.secretaryEmail, `Mời đăng ký size: ${c.name} — hạn ${dmy(effectiveDeadline(u.deadline, c.deadline))}`, "KẾ HOẠCH MỚI",
      `<p style="margin:0 0 12px;">Hành chính mở kế hoạch <strong>${esc(c.name)}</strong> (${esc(c.code)}).</p>
       <p style="margin:0 0 12px;">Bạn chọn form và size cho nhân sự của <strong>${esc(u.name)}</strong>, rồi bấm Gửi P.HC trước <strong>${dmy(effectiveDeadline(u.deadline, c.deadline))}</strong>.</p>
       ${c.orderDate ? `<p style="margin:0 0 12px;">P.HC dự kiến <strong>đặt hàng NCC ngày ${dmy(c.orderDate)}</strong>.${c.allowNewHires ? " Người mới vào đơn vị sau khi bạn gửi danh sách sẽ được bổ sung size khi P.HC mở rà soát." : ""}</p>` : ""}
       ${c.note ? `<p style="margin:0 0 12px;">Ghi chú của P.HC: <em>${esc(c.note)}</em></p>` : ""}
       ${button(unitUrl(cid, u.id), "Mở trang đăng ký")}`,
      `campaign-open:${cid}:${u.id}`,
    ).catch(() => undefined);
  }
}

export async function notifyUnitSent(cid: string, uid: string) {
  const u = await load(cid, uid);
  if (!u) return;
  const [to, ...rest] = await hcEmails();
  await send(to ?? null, `${u.name} đã gửi danh sách size`, "CHỜ P.HC CHỐT",
    `<p style="margin:0 0 12px;"><strong>${esc(u.secretaryName ?? "")}</strong> đã gửi danh sách size của <strong>${esc(u.name)}</strong> cho kế hoạch ${esc(u.campaign.name)}.</p>
     ${button(`${campaignUrl(cid)}?unit=${uid}`, "Xem & chốt")}`,
    `campaign-sent:${uid}:${Date.now()}`, [...rest, u.secretaryEmail ?? ""]);
}

export async function notifyUnitApproved(cid: string, uid: string) {
  const u = await load(cid, uid);
  if (!u) return;
  await send(secTo(u), `P.HC đã chốt danh sách ${u.name}`, "ĐÃ CHỐT",
    `<p style="margin:0 0 12px;">Hành chính đã chốt danh sách size của <strong>${esc(u.name)}</strong> — kế hoạch ${esc(u.campaign.name)}.</p>${button(unitUrl(cid, uid), "Xem danh sách")}`,
    `campaign-approved:${uid}`);
}

export async function notifyUnitReturned(cid: string, uid: string) {
  const u = await load(cid, uid);
  if (!u) return;
  await send(secTo(u), `P.HC trả lại danh sách ${u.name}`, "CẦN SỬA",
    `<p style="margin:0 0 12px;">Hành chính trả lại danh sách size của <strong>${esc(u.name)}</strong>.</p>
     <p style="margin:0 0 12px;">Lý do: <em>${esc(u.returnReason ?? "")}</em></p>
     <p style="margin:0 0 12px;">Sửa xong bấm Gửi P.HC lại trước ${dmy(effectiveDeadline(u.deadline, u.campaign.deadline))}.</p>${button(unitUrl(cid, uid), "Mở danh sách")}`,
    `campaign-returned:${uid}:${Date.now()}`);
}

export async function notifyRemind(cid: string, uid: string, message: string | null, auto = false, ccHeads = false): Promise<CampaignNotifyOutcome> {
  const u = await load(cid, uid);
  if (!u) return { sent: false };
  const d = dmy(effectiveDeadline(u.deadline, u.campaign.deadline));
  // 2 ngày cuối (HC 20/11/2026): CC Trưởng phòng ban / Chỉ huy trưởng — người quản lý đơn vị trên Workday (hoặc HC khai tay).
  const heads = ccHeads ? [...new Set([...(await resolveSiteCommanders(u.orgIds)).values()].map((c) => c.email?.toLowerCase()).filter((e): e is string => !!e))] : [];
  return send(secTo(u), `Kế hoạch ${u.campaign.code} hạn gửi ${d}`, "NHẮC",
    `<p style="margin:0 0 12px;">Danh sách size của <strong>${esc(u.name)}</strong> cho kế hoạch <strong>${esc(u.campaign.name)}</strong> chưa gửi P.HC. Hạn gửi: <strong>${d}</strong>.</p>
     ${message ? `<p style="margin:0 0 12px;">${auto ? "" : "Lời nhắn của P.HC: "}<em>${esc(message)}</em></p>` : ""}
     ${heads.length ? `<p style="margin:0 0 12px;color:#64748B;">Email gửi kèm Trưởng phòng ban / Chỉ huy trưởng để cùng nắm.</p>` : ""}${button(unitUrl(cid, uid), "Mở trang đăng ký")}`,
    `campaign-remind:${uid}:${auto ? `auto-${new Date().toISOString().slice(0, 10)}` : Date.now()}`, heads);
}

export async function notifyDeadlineChanged(cid: string, unitIds: string[] | null, reason: string | null) {
  const units = await prisma.uniformCampaignUnit.findMany({
    where: { campaignId: cid, status: { in: ["DRAFT", "RETURNED"] }, secretaryEmail: { not: null }, ...(unitIds ? { id: { in: unitIds } } : {}) },
    include: { campaign: true },
  });
  for (const u of units) {
    const d = dmy(effectiveDeadline(u.deadline, u.campaign.deadline));
    await send(secTo(u), `Đổi hạn gửi kế hoạch ${u.campaign.code}: ${d}`, "ĐỔI HẠN",
      `<p style="margin:0 0 12px;">Hạn gửi danh sách size của <strong>${esc(u.name)}</strong> đổi thành <strong>${d}</strong>.</p>
       ${reason ? `<p style="margin:0 0 12px;">Lý do: <em>${esc(reason)}</em></p>` : ""}${button(unitUrl(cid, u.id), "Mở trang đăng ký")}`,
      `campaign-deadline:${u.id}:${d}`).catch(() => undefined);
  }
}

export async function notifyCampaignClosed(cid: string, lateUnitIds: string[]) {
  const units = await prisma.uniformCampaignUnit.findMany({ where: { id: { in: lateUnitIds }, secretaryEmail: { not: null } }, include: { campaign: true } });
  for (const u of units) {
    await send(secTo(u), `Kế hoạch ${u.campaign.code} đã khoá sổ`, "ĐÃ KHOÁ SỔ",
      `<p style="margin:0 0 12px;">Kế hoạch <strong>${esc(u.campaign.name)}</strong> đã khoá sổ. Danh sách của <strong>${esc(u.name)}</strong> chưa gửi nên không có trong số đặt hàng.</p>
       <p style="margin:0 0 12px;">Nếu vẫn cần, liên hệ Hành chính để mở lại cho đơn vị.</p>`,
      `campaign-closed:${u.id}`).catch(() => undefined);
  }
}

/**
 * HC mở rà soát (Thy 09–10/11/2026): mỗi đơn vị đã chốt một email NGẮN, đúng trọng tâm — kiểm tra đơn vị nào,
 * hạn ngày nào, Workday thay đổi gì ở đơn vị mình, 3 việc cần làm, nút mở danh sách.
 */
export async function notifyReviewOpened(cid: string, reviewId: string) {
  const r = await prisma.uniformCampaignReview.findUnique({ where: { id: reviewId }, include: { campaign: true } });
  if (!r) return;
  const units = await prisma.uniformCampaignUnit.findMany({ where: { campaignId: cid, reviewStatus: "PENDING", secretaryEmail: { not: null } } });
  const due = r.deadline ? dmy(r.deadline) : null;
  for (const u of units) {
    // Số NGƯỜI theo từng loại thay đổi của riêng đơn vị này (đã ghi lúc mở rà soát).
    const flags = await prisma.uniformCampaignEntry.findMany({ where: { unitId: u.id, reviewFlag: { in: ["QUIT", "MOVED_OUT", "MOVED_IN"] } }, distinct: ["employeeKey"], select: { reviewFlag: true } });
    const moved = await prisma.uniformCampaignEvent.count({ where: { unitId: u.id, type: "REVIEW_MOVE_OUT", data: { path: ["round"], equals: r.round } } });
    const n = (f: string) => flags.filter((x) => x.reviewFlag === f).length;
    const lines = [
      n("QUIT") && `${n("QUIT")} người nghỉ việc — không cấp`,
      moved && `${moved} người đã chuyển sang đơn vị khác — size đi theo người`,
      n("MOVED_OUT") && `${n("MOVED_OUT")} người chuyển đi — không cấp`,
      n("MOVED_IN") && `${n("MOVED_IN")} người chuyển đến — đã có size`,
    ].filter(Boolean) as string[];
    // Không có thay đổi ⇒ bỏ hẳn khung (Thy 10/11/2026).
    const changes = lines.length ? `<ul style="margin:0;padding-left:18px;">${lines.map((l) => `<li style="margin:2px 0;">${esc(l)}</li>`).join("")}</ul>` : "";
    const box = (title: string, inner: string, bg = "#F8FAFC", border = "#E2E8F0") =>
      `<div style="margin:0 0 14px;padding:12px 14px;background:${bg};border:1px solid ${border};border-radius:8px;"><div style="font-weight:600;margin:0 0 6px;">${title}</div>${inner}</div>`;
    await send(secTo(u), `Kiểm tra lại danh sách áo ${r.campaign.name}${due ? ` — hạn ${due}` : ""}`, "KIỂM TRA DANH SÁCH",
      `<p style="margin:0 0 14px;">Hành chính cần bạn <strong>kiểm tra lại danh sách áo ${esc(r.campaign.name)}</strong> của <strong>${esc(u.name)}</strong> trước khi gửi hàng${due ? `, <strong>hạn ${due}</strong>` : ""}.</p>
       ${changes ? box("Thay đổi nhân sự ở đơn vị bạn", changes) : ""}
       ${box("Bạn cần làm", `<ol style="margin:0;padding-left:18px;"><li style="margin:2px 0;">Báo người đã nghỉ / chuyển đi mà Workday chưa cập nhật.</li>${r.campaign.allowNewHires ? `<li style="margin:2px 0;">Chọn size cho người mới vào đơn vị (nếu có).</li>` : ""}<li style="margin:2px 0;">Kiểm tra người nhận hàng, bấm <strong>Xác nhận đã rà soát</strong>.</li></ol>`)}
       ${r.note ? box("Ghi chú của P.HC", esc(r.note), "#FFFBEB", "#FDE68A") : ""}${button(unitUrl(cid, u.id), "Kiểm tra danh sách")}`,
      `campaign-review:${r.id}:${u.id}`).catch(() => undefined);
  }
}

/**
 * HC bấm "Cập nhật từ Workday" khi đang rà soát (Thy 10/11/2026): chỉ đơn vị CÓ thay đổi mới nhận một email ngắn
 * liệt kê từng người — để thư ký biết mà xem lại, không gửi cho đơn vị không có gì mới.
 */
export async function notifyReviewUpdated(cid: string, reviewId: string, perUnit: Map<string, string[]>) {
  const r = await prisma.uniformCampaignReview.findUnique({ where: { id: reviewId }, include: { campaign: true } });
  if (!r || !perUnit.size) return;
  const units = await prisma.uniformCampaignUnit.findMany({ where: { id: { in: [...perUnit.keys()] }, secretaryEmail: { not: null } } });
  const due = r.deadline ? dmy(r.deadline) : null;
  const stamp = Date.now();
  for (const u of units) {
    const lines = perUnit.get(u.id) ?? [];
    await send(secTo(u), `Danh sách áo ${r.campaign.name} có thay đổi mới — kiểm tra lại`, "CÓ THAY ĐỔI MỚI",
      `<p style="margin:0 0 14px;">Dữ liệu nhân sự vừa cập nhật, danh sách áo <strong>${esc(r.campaign.name)}</strong> của <strong>${esc(u.name)}</strong> có thay đổi:</p>
       <div style="margin:0 0 14px;padding:12px 14px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;"><ul style="margin:0;padding-left:18px;">${lines.map((l) => `<li style="margin:2px 0;">${esc(l)}</li>`).join("")}</ul></div>
       <p style="margin:0 0 14px;">Bạn xem lại danh sách và bấm <strong>Xác nhận đã rà soát</strong>${due ? ` trước <strong>${due}</strong>` : ""}.</p>${button(unitUrl(cid, u.id), "Kiểm tra danh sách")}`,
      `campaign-review-update:${r.id}:${u.id}:${stamp}`).catch(() => undefined);
  }
}

export async function notifySecretaryAssigned(cid: string, uid: string) {
  const u = await load(cid, uid);
  if (!u) return;
  const d = dmy(effectiveDeadline(u.deadline, u.campaign.deadline));
  await send(secTo(u), `Mời đăng ký size: ${u.campaign.name} — hạn ${d}`, "ĐƯỢC GÁN THƯ KÝ",
    `<p style="margin:0 0 12px;">Hành chính gán bạn làm thư ký đăng ký size cho <strong>${esc(u.name)}</strong> — kế hoạch <strong>${esc(u.campaign.name)}</strong>.</p>
     <p style="margin:0 0 12px;">Hạn gửi: <strong>${d}</strong>.</p>${button(unitUrl(cid, uid), "Mở trang đăng ký")}`,
    `campaign-assigned:${uid}:${u.secretaryEmail}`);
}

// ─── Đợt 2–3: gửi hàng, báo vấn đề, phiếu trả, xuất từ tồn ───────────────────

export async function notifyShipped(cid: string, uid: string) {
  const u = await load(cid, uid);
  if (!u) return;
  // HC 16/11/2026: công trường nhận hàng THẲNG TỪ NCC; HC chỉ phân bổ trên hệ thống. Văn phòng nhận từ HC.
  const site = u.kind === "SITE";
  const where = site
    ? `Hàng do <strong>nhà cung cấp giao thẳng đến công trường</strong>${u.deliveryName || u.deliveryAddress ? ` (người nhận ${esc(u.deliveryName ?? "")}${u.deliveryAddress ? ` · ${esc(u.deliveryAddress)}` : ""})` : ""}.`
    : "Hàng do Hành chính gửi về đơn vị.";
  // Danh sách nhận hàng (Thy 23/11/2026): tóm tắt theo size trong email + file Excel từng người đính kèm, để thư ký
  // xem trước và đối chiếu khi hàng tới. Dựng file lỗi thì vẫn gửi email (có link tải trên trang).
  let list: Awaited<ReturnType<typeof unitReceiveList>> | null = null;
  let attachments: { filename: string; content: Buffer; contentType: string }[] | undefined;
  try {
    list = await unitReceiveList(cid, uid);
    attachments = [{ filename: receiveListFileName(list), content: await receiveListXlsx(list), contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }];
  } catch { /* gửi email không kèm file */ }
  const summary = list?.summary.length
    ? `<table style="border-collapse:collapse;font-size:14px;margin:0 0 12px;">
         <tr><th style="text-align:left;padding:4px 16px 4px 0;color:#475569;font-weight:600;">Món</th><th style="text-align:left;padding:4px 16px 4px 0;color:#475569;font-weight:600;">Size</th><th style="text-align:right;padding:4px 0;color:#475569;font-weight:600;">Số cái</th></tr>
         ${list.summary.map((r) => `<tr><td style="padding:3px 16px 3px 0;">${esc(r.item)}</td><td style="padding:3px 16px 3px 0;">${esc(r.size)}</td><td style="padding:3px 0;text-align:right;">${r.qty}</td></tr>`).join("")}
         <tr><td style="padding:4px 16px 0 0;font-weight:600;">Tổng cộng</td><td style="padding:4px 16px 0 0;">${list.people.length} người</td><td style="padding:4px 0 0;text-align:right;font-weight:600;">${list.total}</td></tr>
       </table>`
    : "";
  await send(secTo(u), `P.HC đã phân bổ hàng ${u.campaign.name} cho ${u.name}`, "ĐÃ PHÂN BỔ",
    `<p style="margin:0 0 12px;">Hành chính đã phân bổ hàng kế hoạch <strong>${esc(u.campaign.name)}</strong> cho <strong>${esc(u.name)}</strong>. Mã OM: <strong>${esc(u.omCode ?? "")}</strong>.</p>
     <p style="margin:0 0 12px;">${where}</p>
     ${summary}
     <p style="margin:0 0 12px;">${attachments ? "<strong>Danh sách nhận hàng từng người</strong> ở file Excel đính kèm (cũng tải được ở trang đơn vị)." : "Danh sách nhận hàng từng người xem và tải ở trang đơn vị."} Khi hàng tới, đếm theo size cho khớp bảng trên, phát và cho từng người ký nhận theo danh sách.</p>
     <p style="margin:0 0 12px;">Đối chiếu xong bấm <strong>Xác nhận đã nhận hàng</strong>. Áo không vừa, thiếu hoặc lỗi may thì xác nhận trước, sau đó bấm Báo vấn đề. Sau 7 ngày không bấm, hệ thống tự xác nhận.</p>${button(unitUrl(cid, uid), "Mở danh sách nhận hàng")}`,
    `campaign-shipped:${uid}`, [], attachments);
}

/**
 * Thư ký XÁC NHẬN ĐÃ NHẬN HÀNG ⇒ báo HC (Thy 16/11/2026 — NCC giao thẳng công trường nên HC không tự biết hàng
 * đã tới). Hệ thống tự xác nhận sau 7 ngày cũng báo, ghi rõ là tự xác nhận.
 */
export async function notifyShipReceived(cid: string, uid: string, auto = false) {
  const u = await load(cid, uid);
  if (!u) return;
  const people = await prisma.uniformCampaignEntry.findMany({ where: { unitId: uid, declined: null }, select: { employeeKey: true } });
  const photos = await prisma.uniformCampaignFile.count({ where: { campaignId: cid, unitId: uid, kind: "RECEIPT" } });
  const n = new Set(people.map((p) => p.employeeKey)).size;
  const when = (u.receivedAt ?? new Date()).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
  const [to, ...rest] = await hcEmails();
  await send(to ?? null, `${u.name} ${auto ? "được tự xác nhận" : "đã xác nhận"} nhận hàng ${u.campaign.name}`, auto ? "TỰ XÁC NHẬN" : "ĐÃ NHẬN HÀNG",
    `<p style="margin:0 0 12px;">${auto
      ? `<strong>${esc(u.name)}</strong> chưa bấm xác nhận sau 7 ngày kể từ khi phân bổ — hệ thống <strong>tự xác nhận đã nhận hàng</strong> lúc ${esc(when)}.`
      : `<strong>${esc(u.secretaryName ?? "Thư ký")}</strong> (${esc(u.name)}) đã <strong>xác nhận nhận hàng</strong> lúc ${esc(when)}.`}</p>
     <table style="border-collapse:collapse;font-size:14px;margin:0 0 12px;">
       <tr><td style="padding:3px 16px 3px 0;color:#475569;">Kế hoạch</td><td>${esc(u.campaign.name)}</td></tr>
       <tr><td style="padding:3px 16px 3px 0;color:#475569;">Giao từ</td><td>${u.kind === "SITE" ? "Nhà cung cấp (giao thẳng công trường)" : "Phòng Hành chính"}</td></tr>
       <tr><td style="padding:3px 16px 3px 0;color:#475569;">Mã OM</td><td>${esc(u.omCode ?? "—")}</td></tr>
       <tr><td style="padding:3px 16px 3px 0;color:#475569;">Số người nhận</td><td>${n}</td></tr>
       <tr><td style="padding:3px 16px 3px 0;color:#475569;">Ảnh chứng từ ký nhận</td><td>${photos ? `${photos} ảnh` : auto ? "Chưa có (tự xác nhận)" : "—"}</td></tr>
     </table>
     <p style="margin:0 0 12px;">Áo không vừa, thiếu hoặc lỗi may thư ký sẽ báo riêng sau khi xác nhận.</p>${button(`${campaignUrl(cid)}/shipping`, "Mở Nhận hàng & phân bổ")}`,
    `campaign-received:${uid}`, rest);
}

export async function notifyShipIssue(cid: string, uid: string) {
  const u = await load(cid, uid);
  if (!u) return;
  // Chỉ vấn đề CHƯA xử lý (báo thêm lần sau không nhắc lại cái HC đã làm).
  const issues = ((u.shipIssues as { name: string; kind: string; size?: string | null; doc?: string }[] | null) ?? []).filter((i) => !i.doc);
  const kind: Record<string, string> = { SIZE: "Không vừa, cần đổi sang", SHORT: "Thiếu hàng", DEFECT: "Lỗi may" };
  const [to, ...rest] = await hcEmails();
  await send(to ?? null, `${u.name} báo vấn đề khi nhận hàng`, "CẦN ĐỔI",
    `<p style="margin:0 0 12px;"><strong>${esc(u.secretaryName ?? "")}</strong> (${esc(u.name)}) báo ${issues.length} vấn đề khi nhận hàng kế hoạch ${esc(u.campaign.name)}:</p>
     <ul style="margin:0 0 12px;padding-left:20px;">${issues.map((i) => `<li>${esc(i.name)}: ${esc(kind[i.kind] ?? i.kind)} ${esc(i.size ?? "")}</li>`).join("")}</ul>
     <p style="margin:0 0 12px;">Đổi từ tồn kế hoạch ở màn Tồn kế hoạch › Xuất từ tồn.</p>${button(`${campaignUrl(cid)}/stock`, "Mở tồn kế hoạch")}`,
    `campaign-issue:${uid}:${Date.now()}`, rest);
}

async function loadDoc(cid: string, docId: string) {
  return prisma.uniformCampaignDoc.findFirst({ where: { id: docId, campaignId: cid }, include: { lines: true, campaign: true } });
}

export async function notifyReturnCreated(cid: string, docId: string) {
  const d = await loadDoc(cid, docId);
  if (!d) return;
  const [to, ...rest] = await hcEmails();
  await send(to ?? null, `${d.unitName} gửi phiếu trả ${d.code}`, "PHIẾU TRẢ",
    `<p style="margin:0 0 12px;"><strong>${esc(d.createdByName ?? "")}</strong> (${esc(d.unitName ?? "")}) gửi phiếu trả <strong>${esc(d.code)}</strong> — ${d.lines.length} áo, kế hoạch ${esc(d.campaign.name)}.</p>
     <ul style="margin:0 0 12px;padding-left:20px;">${d.lines.map((l) => `<li>${esc(l.employeeName ?? "")}: ${esc(l.form === "NAM" ? "Nam" : l.form === "NU" ? "Nữ" : "")} ${esc(l.size)} — ${esc(l.reason ?? "")}</li>`).join("")}</ul>
     <p style="margin:0 0 12px;">Khi cầm áo trong tay, bấm <strong>Đã nhận lại</strong> ở Tồn kế hoạch › Chờ nhận lại.</p>${button(`${campaignUrl(cid)}/stock`, "Mở tồn kế hoạch")}`,
    `campaign-return:${docId}`, rest);
}

export async function notifyReturnHandled(cid: string, docId: string) {
  const d = await loadDoc(cid, docId);
  if (!d?.unitId) return;
  const u = await load(cid, d.unitId);
  await send(secTo(u), `P.HC đã nhận lại phiếu trả ${d.code}`, "ĐÃ NHẬN LẠI",
    `<p style="margin:0 0 12px;">Hành chính đã nhận lại áo theo phiếu trả <strong>${esc(d.code)}</strong> (${esc(d.unitName ?? "")}).</p>`,
    `campaign-return-done:${docId}`);
}

export async function notifyStockOut(cid: string, docId: string) {
  const d = await loadDoc(cid, docId);
  if (!d?.unitId) return;
  const u = await load(cid, d.unitId);
  const out = d.lines.filter((l) => l.qty < 0);
  const back = d.lines.find((l) => l.pending);
  const why: Record<string, string> = { LATE: "cấp cho người đến sau", SWAP: "đổi size", BAD: "thay áo lỗi" };
  await send(secTo(u), `P.HC xuất thêm áo cho ${d.recipient} (${d.code})`, "XUẤT TỪ TỒN",
    `<p style="margin:0 0 12px;">Hành chính xuất từ tồn kế hoạch <strong>${esc(d.campaign.name)}</strong> để ${esc(why[d.reason ?? ""] ?? "")}: <strong>${esc(d.recipient ?? "")}</strong> — ${out.map((l) => `${esc(l.form === "NAM" ? "Nam" : l.form === "NU" ? "Nữ" : "")} ${esc(l.size)} × ${-l.qty}`).join(", ")}.</p>
     ${back ? `<p style="margin:0 0 12px;">Gửi lại áo size cũ <strong>${esc(back.size)}</strong> (còn mới, chưa giặt) về P.HC kèm mã phiếu ${esc(d.code)}.</p>` : ""}`,
    `campaign-stockout:${docId}`);
}

// ─── Cấp đặc biệt từ tồn kế hoạch (Thy 23/11/2026) ───────────────────────────

async function loadSpecial(cid: string, sid: string) {
  const s = await prisma.uniformCampaignSpecial.findFirst({ where: { id: sid, campaignId: cid }, include: { campaign: { include: { items: true } } } });
  if (!s) return null;
  const item = s.campaign.items.find((i) => i.id === s.itemId)?.name ?? "";
  const sizeText = `${s.form === "NAM" ? "Nam " : s.form === "NU" ? "Nữ " : ""}${s.size}`.trim();
  const what = `${esc(item)}${sizeText ? ` · ${esc(sizeText)}` : ""} × ${s.qty}`;
  const who = `${esc(s.employeeName)}${s.employeeCode ? ` (${esc(s.employeeCode)})` : ""}`;
  return { s, what, who, url: `${campaignUrl(cid)}/special` };
}
const specialTable = (rows: [string, string][]) =>
  `<table style="border-collapse:collapse;font-size:14px;margin:0 0 12px;">${rows.map(([k, v]) => `<tr><td style="padding:3px 16px 3px 0;color:#475569;">${k}</td><td>${v}</td></tr>`).join("")}</table>`;

/** Thư ký đề nghị ⇒ báo P.HC. */
export async function notifySpecialRequested(cid: string, sid: string) {
  const d = await loadSpecial(cid, sid);
  if (!d) return;
  const { s } = d;
  const [to, ...rest] = await hcEmails();
  await send(to ?? null, `${s.unitName ?? ""} đề nghị cấp đặc biệt cho ${s.employeeName} (${s.code})`, "ĐỀ NGHỊ CẤP ĐẶC BIỆT",
    `<p style="margin:0 0 12px;"><strong>${esc(s.requestedByName ?? "")}</strong> (${esc(s.unitName ?? "")}) đề nghị cấp áo kế hoạch <strong>${esc(s.campaign.name)}</strong> từ tồn:</p>
     ${specialTable([["Người nhận", d.who], ["Áo", d.what], ["Lý do", esc(s.reason)]])}
     <p style="margin:0 0 12px;">Duyệt (được đổi sang size khác còn dư) hoặc Từ chối ở trang Cấp đặc biệt.</p>${button(d.url, "Mở Cấp đặc biệt")}`,
    `campaign-special-req:${sid}`, rest);
}

/** P.HC duyệt / tự tạo ⇒ báo thư ký nhận hàng. */
export async function notifySpecialSent(cid: string, sid: string) {
  const d = await loadSpecial(cid, sid);
  if (!d || d.s.delivery !== "SITE") return;
  const { s } = d;
  const fromReq = s.source === "SECRETARY";
  await send(s.secretaryEmail, `${fromReq ? "P.HC đã duyệt" : "P.HC cấp đặc biệt"}: áo cho ${s.employeeName} (${s.code})`, fromReq ? "ĐÃ DUYỆT" : "CẤP ĐẶC BIỆT",
    `<p style="margin:0 0 12px;">${fromReq
      ? `Hành chính đã <strong>duyệt</strong> đề nghị cấp đặc biệt của bạn, kế hoạch <strong>${esc(s.campaign.name)}</strong>.`
      : `Hành chính cấp áo kế hoạch <strong>${esc(s.campaign.name)}</strong> từ tồn cho người dưới đây, gửi qua bạn${s.unitName ? ` (${esc(s.unitName)})` : ""}.`}</p>
     ${specialTable([["Người nhận", d.who], ["Áo", d.what], ...(s.requestedSize ? [["Đổi size", `Size đề nghị ${esc(s.requestedSize)} đã hết — P.HC cấp ${esc(`${s.form === "NAM" ? "Nam " : s.form === "NU" ? "Nữ " : ""}${s.size}`)}`] as [string, string]] : []), ["Lý do", esc(s.reason)], ["Mã phiếu", esc(s.docCode ?? s.code)]])}
     <p style="margin:0 0 12px;">Khi phát áo, cho người nhận ký giấy, rồi bấm <strong>Xác nhận đã nhận</strong> và chụp ảnh chứng từ ký nhận.</p>${button(d.url, "Xác nhận đã nhận")}`,
    `campaign-special-sent:${sid}`);
}

export async function notifySpecialRejected(cid: string, sid: string) {
  const d = await loadSpecial(cid, sid);
  if (!d) return;
  const { s } = d;
  await send(s.secretaryEmail, `P.HC từ chối cấp đặc biệt cho ${s.employeeName} (${s.code})`, "TỪ CHỐI",
    `<p style="margin:0 0 12px;">Hành chính <strong>không duyệt</strong> đề nghị cấp áo kế hoạch <strong>${esc(s.campaign.name)}</strong>:</p>
     ${specialTable([["Người nhận", d.who], ["Áo", d.what], ["Lý do từ chối", esc(s.decisionNote ?? "")]])}${button(d.url, "Mở Cấp đặc biệt")}`,
    `campaign-special-rej:${sid}`);
}

export async function notifySpecialCancelled(cid: string, sid: string) {
  const d = await loadSpecial(cid, sid);
  if (!d) return;
  const { s } = d;
  await send(s.secretaryEmail, `P.HC huỷ lượt cấp đặc biệt cho ${s.employeeName} (${s.code})`, "ĐÃ HUỶ",
    `<p style="margin:0 0 12px;">Hành chính đã <strong>huỷ</strong> lượt cấp áo kế hoạch <strong>${esc(s.campaign.name)}</strong> cho ${d.who} (${d.what}).</p>
     ${specialTable([["Lý do huỷ", esc(s.decisionNote ?? "")]])}`,
    `campaign-special-cancel:${sid}`);
}

/** Thư ký xác nhận đã nhận (có ảnh ký nhận) ⇒ báo P.HC. */
export async function notifySpecialReceived(cid: string, sid: string) {
  const d = await loadSpecial(cid, sid);
  if (!d) return;
  const { s } = d;
  const [to, ...rest] = await hcEmails();
  await send(to ?? null, `${s.employeeName} đã nhận áo cấp đặc biệt (${s.code})`, "ĐÃ NHẬN",
    `<p style="margin:0 0 12px;"><strong>${esc(s.receivedByName ?? "")}</strong> xác nhận ${d.who} đã nhận ${d.what} — kế hoạch ${esc(s.campaign.name)}, có ảnh chứng từ ký nhận.</p>${button(d.url, "Xem chứng từ")}`,
    `campaign-special-recv:${sid}`, rest);
}
