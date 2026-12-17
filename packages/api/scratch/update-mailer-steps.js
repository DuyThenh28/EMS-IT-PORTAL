const fs = require('fs');
const mailerPath = 'd:/SourceCode/gitlab/ems/packages/api/src/lib/mailer.ts';

let content = fs.readFileSync(mailerPath, 'utf8');

// 1. Remove duplicate COTECCONS text next to Base64 image logo in header
const oldHeaderLogo = `<table cellpadding="0" cellspacing="0" style="background:#ffffff;padding:6px 14px;border-radius:6px;border:0;">
                  <tr>
                    <td style="vertical-align:middle;padding-right:8px;">
                      <img src="\${LOGO_BASE64}" alt="Coteccons" height="28" style="display:block;height:28px;width:auto;border:0;outline:none;" />
                    </td>
                    <td style="vertical-align:middle;font-family:Arial,Helvetica,sans-serif;">
                      <span style="font-size:16px;font-weight:900;color:#16315E;letter-spacing:1px;line-height:1;display:inline-block;">COTECCONS</span>
                    </td>
                  </tr>
                </table>`;

const newHeaderLogo = `<div style="background:#ffffff;padding:6px 14px;border-radius:6px;display:inline-block;">
                  <img src="\${LOGO_BASE64}" alt="Coteccons" height="30" style="display:block;height:30px;width:auto;max-width:200px;border:0;outline:none;" />
                </div>`;

if (content.includes(oldHeaderLogo)) {
  content = content.replace(oldHeaderLogo, newHeaderLogo);
}

// 2. Update sendClaimEmail body
const oldClaimFn = `export async function sendClaimEmail(request: RequestWithRelations, idempotencyKey?: string) {
  const to = (request.publicRequesterEmail || request.requester?.email)?.trim();
  const requesterName = request.publicRequesterName || request.requester?.name || "Bạn";
  if (!to) throw new Error("[Mailer] sendClaimEmail: requester email is missing");
  validateRecipientEmail(to, "sendClaimEmail");

  const frontendUrl = (process.env.FRONTEND_URL ?? "http://localhost:3003").replace(/\\/$/, "");
  const subjectTitle = sanitizeSubject(request.title);
  const subject = \`[EMS] Yêu cầu "\${subjectTitle}" đã được tiếp nhận\`;
  const catLabel = CATEGORY_LABELS[(request.category ?? "").toUpperCase()] ?? (request.category ?? "—");

  const trackingUrl = request.lookupPhrase
    ? \`\${frontendUrl}/?q=\${encodeURIComponent(request.lookupPhrase)}\`
    : \`\${frontendUrl}/it?request=\${encodeURIComponent(request.id)}\`;

  const body = \`
    <p style="margin:0 0 8px;font-size:18px;font-weight:700;color:#1E293B;">Yêu cầu đã được tiếp nhận</p>
    <p style="margin:0 0 24px;font-size:14px;color:#64748B;line-height:1.6;">
      Xin chào <strong>\${esc(requesterName)}</strong>, yêu cầu của bạn đã được nhân viên IT nhận và đang xử lý.
    </p>

    \${infoTable([
    infoRow("Tiêu đề", \`<strong>\${esc(request.title)}</strong>\`),
    infoRow("Mã yêu cầu", \`<span style="font-family:monospace;font-size:13px;color:#64748B;">\${esc(request.id)}</span>\`, "#F8FAFC"),
    infoRow("Loại yêu cầu", esc(catLabel)),
    infoRow("Nhân viên phụ trách", \`<strong>\${esc(request.assignee?.name ?? "—")}</strong>\`, "#F8FAFC"),
    request.assignee?.email
      ? infoRow("Liên hệ", \`<a href="mailto:\${esc(request.assignee.email)}" style="color:#10CFC9;font-weight:600;text-decoration:none;">\${esc(request.assignee.email)}</a>\`)
      : "",
  ].filter(Boolean))}

    <div style="text-align:center;margin-bottom:16px;">
      <a href="\${trackingUrl}" target="_blank" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:6px;text-decoration:none;box-shadow:0 2px 8px rgba(16,207,201,0.25);">
        Theo dõi yêu cầu
      </a>
    </div>

    \${qrCodeBlock(trackingUrl, "Mã QR Tra cứu tiến độ yêu cầu")}

    <p style="margin:20px 0 0;font-size:13px;color:#64748B;text-align:center;">Bạn có thể liên hệ trực tiếp với nhân viên IT qua email trên nếu cần trao đổi.</p>\`;`;

const newClaimFn = `export async function sendClaimEmail(request: RequestWithRelations, idempotencyKey?: string) {
  const to = (request.publicRequesterEmail || request.requester?.email)?.trim();
  const requesterName = request.publicRequesterName || request.requester?.name || "Bạn";
  if (!to) throw new Error("[Mailer] sendClaimEmail: requester email is missing");
  validateRecipientEmail(to, "sendClaimEmail");

  const frontendUrl = (process.env.FRONTEND_URL ?? "http://localhost:3003").replace(/\\/$/, "");
  const subjectTitle = sanitizeSubject(request.title);
  const subject = \`[EMS] Yêu cầu "\${subjectTitle}" đã được tiếp nhận\`;
  const catLabel = CATEGORY_LABELS[(request.category ?? "").toUpperCase()] ?? (request.category ?? "—");

  const activeStep = request.steps?.find((s) => s.status === "ACTIVE");
  const currentStepTitle = activeStep?.title || request.currentStep || "Đang tiếp nhận & phân công";

  const trackingUrl = request.lookupPhrase
    ? \`\${frontendUrl}/?q=\${encodeURIComponent(request.lookupPhrase)}\`
    : \`\${frontendUrl}/it?request=\${encodeURIComponent(request.id)}\`;

  const body = \`
    <p style="margin:0 0 8px;font-size:18px;font-weight:700;color:#1E293B;">Yêu cầu đã được tiếp nhận</p>
    <p style="margin:0 0 24px;font-size:14px;color:#64748B;line-height:1.6;">
      Xin chào <strong>\${esc(requesterName)}</strong>, yêu cầu của bạn đã được nhân viên IT nhận và đang xử lý.
    </p>

    \${infoTable([
    infoRow("Tiêu đề", \`<strong>\${esc(request.title)}</strong>\`),
    infoRow("Mã yêu cầu", \`<span style="font-family:monospace;font-size:13px;color:#64748B;">\${esc(request.id)}</span>\`, "#F8FAFC"),
    infoRow("Loại yêu cầu", esc(catLabel)),
    infoRow("Bước xử lý (hiện tại)", \`<span style="font-weight:600;color:#16315E;">\${esc(currentStepTitle)}</span>\`, "#F8FAFC"),
    infoRow("Nhân viên phụ trách", \`<strong>\${esc(request.assignee?.name ?? "—")}</strong>\`),
    request.assignee?.email
      ? infoRow("Liên hệ", \`<a href="mailto:\${esc(request.assignee.email)}" style="color:#10CFC9;font-weight:600;text-decoration:none;">\${esc(request.assignee.email)}</a>\`, "#F8FAFC")
      : "",
  ].filter(Boolean))}

    <div style="text-align:center;margin-bottom:16px;">
      <a href="\${trackingUrl}" target="_blank" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:6px;text-decoration:none;box-shadow:0 2px 8px rgba(16,207,201,0.25);">
        Theo dõi yêu cầu
      </a>
    </div>

    \${qrCodeBlock(trackingUrl, "Mã QR Tra cứu tiến độ yêu cầu")}

    <p style="margin:20px 0 0;font-size:13px;color:#64748B;text-align:center;">Bạn có thể liên hệ trực tiếp với nhân viên IT qua email trên nếu cần trao đổi.</p>\`;`;

if (content.includes(oldClaimFn)) {
  content = content.replace(oldClaimFn, newClaimFn);
}

// 3. Update sendStatusChangeEmail body
const oldStatusFn = `export async function sendStatusChangeEmail(request: RequestWithRelations, status: string, idempotencyKey?: string) {
  const info = STATUS_INFO[String(status ?? "").trim().toUpperCase()];
  if (!info) return;

  const to = (request.publicRequesterEmail || request.requester?.email)?.trim();
  const requesterName = request.publicRequesterName || request.requester?.name || "Bạn";
  if (!to) throw new Error("[Mailer] sendStatusChangeEmail: requester email is missing");
  validateRecipientEmail(to, "sendStatusChangeEmail");

  const frontendUrl = (process.env.FRONTEND_URL ?? "http://localhost:3003").replace(/\\/$/, "");
  const subjectTitle = sanitizeSubject(request.title);
  const subject = \`[EMS] Yêu cầu "\${subjectTitle}" — \${info.label}\`;

  const trackingUrl = request.lookupPhrase
    ? \`\${frontendUrl}/?q=\${encodeURIComponent(request.lookupPhrase)}\`
    : \`\${frontendUrl}/it?request=\${encodeURIComponent(request.id)}\`;

  const body = \`
    <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Cập nhật trạng thái yêu cầu</p>
    <p style="margin:0 0 24px;font-size:14px;color:#64748B;line-height:1.6;">
      Xin chào <strong>\${esc(requesterName)}</strong>, \${info.message}
    </p>

    \${infoTable([
    infoRow("Tiêu đề", \`<strong>\${esc(request.title)}</strong>\`),
    infoRow("Mã yêu cầu", \`<span style="font-family:monospace;font-size:13px;color:#64748B;">\${esc(request.id)}</span>\`, "#F8FAFC"),
    infoRow("Trạng thái mới", \`<span style="color:\${info.color};font-weight:700;">\${esc(info.label)}</span>\`),
    infoRow("Nhân viên phụ trách", \`<strong>\${esc(request.assignee?.name ?? "—")}</strong>\`, "#F8FAFC"),
    request.assignee?.email
      ? infoRow("Liên hệ", \`<a href="mailto:\${esc(request.assignee.email)}" style="color:#10CFC9;font-weight:600;text-decoration:none;">\${esc(request.assignee.email)}</a>\`)
      : "",].filter(Boolean))}

    <div style="text-align:center;margin-bottom:16px;">
      <a href="\${trackingUrl}" target="_blank" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">
        Theo dõi yêu cầu
      </a>
    </div>

    \${qrCodeBlock(trackingUrl, "Mã QR Tra cứu tiến độ yêu cầu")}\`;`;

const newStatusFn = `export async function sendStatusChangeEmail(request: RequestWithRelations, status: string, idempotencyKey?: string) {
  const info = STATUS_INFO[String(status ?? "").trim().toUpperCase()];
  if (!info) return;

  const to = (request.publicRequesterEmail || request.requester?.email)?.trim();
  const requesterName = request.publicRequesterName || request.requester?.name || "Bạn";
  if (!to) throw new Error("[Mailer] sendStatusChangeEmail: requester email is missing");
  validateRecipientEmail(to, "sendStatusChangeEmail");

  const frontendUrl = (process.env.FRONTEND_URL ?? "http://localhost:3003").replace(/\\/$/, "");
  const subjectTitle = sanitizeSubject(request.title);
  const subject = \`[EMS] Yêu cầu "\${subjectTitle}" — \${info.label}\`;
  const catLabel = CATEGORY_LABELS[(request.category ?? "").toUpperCase()] ?? (request.category ?? "—");

  const activeStep = request.steps?.find((s) => s.status === "ACTIVE");
  const currentStepTitle = activeStep?.title || request.currentStep || info.label;

  const trackingUrl = request.lookupPhrase
    ? \`\${frontendUrl}/?q=\${encodeURIComponent(request.lookupPhrase)}\`
    : \`\${frontendUrl}/it?request=\${encodeURIComponent(request.id)}\`;

  const body = \`
    <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#1E293B;">Cập nhật trạng thái yêu cầu</p>
    <p style="margin:0 0 24px;font-size:14px;color:#64748B;line-height:1.6;">
      Xin chào <strong>\${esc(requesterName)}</strong>, \${info.message}
    </p>

    \${infoTable([
    infoRow("Tiêu đề", \`<strong>\${esc(request.title)}</strong>\`),
    infoRow("Mã yêu cầu", \`<span style="font-family:monospace;font-size:13px;color:#64748B;">\${esc(request.id)}</span>\`, "#F8FAFC"),
    infoRow("Loại yêu cầu", esc(catLabel)),
    infoRow("Bước xử lý (hiện tại)", \`<span style="font-weight:600;color:#16315E;">\${esc(currentStepTitle)}</span>\`, "#F8FAFC"),
    infoRow("Nhân viên phụ trách", \`<strong>\${esc(request.assignee?.name ?? "—")}</strong>\`),
    request.assignee?.email
      ? infoRow("Liên hệ", \`<a href="mailto:\${esc(request.assignee.email)}" style="color:#10CFC9;font-weight:600;text-decoration:none;">\${esc(request.assignee.email)}</a>\`, "#F8FAFC")
      : "",
  ].filter(Boolean))}

    <div style="text-align:center;margin-bottom:16px;">
      <a href="\${trackingUrl}" target="_blank" style="display:inline-block;background:#10CFC9;color:#0F172A;font-size:14px;font-weight:700;padding:14px 32px;border-radius:8px;text-decoration:none;">
        Theo dõi yêu cầu
      </a>
    </div>

    \${qrCodeBlock(trackingUrl, "Mã QR Tra cứu tiến độ yêu cầu")}\`;`;

if (content.includes(oldStatusFn)) {
  content = content.replace(oldStatusFn, newStatusFn);
}

fs.writeFileSync(mailerPath, content, 'utf8');
console.log("update-mailer-steps executed successfully.");
