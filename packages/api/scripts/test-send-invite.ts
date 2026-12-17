/**
 * test-send-invite.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Chạy bằng lệnh (từ thư mục packages/api):
 *   npx ts-node scripts/test-send-invite.ts
 *
 * Kiểm tra 2 dịch vụ:
 *   1. SMTP (nodemailer) — verify kết nối + gửi email test
 *   2. Microsoft Graph API — lấy access token → tạo calendar event test → xóa
 *
 * Toàn bộ HTTP status, error code, error message được in ra terminal.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import dotenv from "dotenv";
import path from "path";
import nodemailer from "nodemailer";

// Đọc .env của packages/api (script nằm trong packages/api/scripts/)
dotenv.config({ path: path.resolve(__dirname, "../.env") });

// ═══════════════════════════════════════════════════════════════════════════
// ▶ CẤU HÌNH: email nhận test
// ═══════════════════════════════════════════════════════════════════════════
const TEST_EMAIL = "minhnn@coteccons.vn";


// ─── Helpers ─────────────────────────────────────────────────────────────────
const SEP = "─".repeat(70);
const G = "\x1b[32m", R = "\x1b[31m", Y = "\x1b[33m", C = "\x1b[36m", B = "\x1b[1m", X = "\x1b[0m";

function section(t: string) {
    console.log(`\n${B}${C}${SEP}${X}\n${B}${C}  ${t}${X}\n${B}${C}${SEP}${X}`);
}
function ok(m: string) { console.log(`${G}  ✅ ${m}${X}`); }
function fail(m: string) { console.log(`${R}  ❌ ${m}${X}`); }
function info(m: string) { console.log(`${Y}  ℹ  ${m}${X}`); }
function dump(label: string, obj: unknown) {
    console.log(`\n${B}  ${label}:${X}`);
    console.log(JSON.stringify(obj, null, 2).split("\n").map(l => "    " + l).join("\n"));
}

// ─── TEST 1: SMTP ─────────────────────────────────────────────────────────────
async function testSmtp() {
    section("TEST 1 — SMTP (nodemailer → Office365)");

    info(`SMTP_HOST = ${process.env.SMTP_HOST || "(chưa set)"}`);
    info(`SMTP_PORT = ${process.env.SMTP_PORT || "(chưa set)"}`);
    info(`SMTP_USER = ${process.env.SMTP_USER || "(chưa set)"}`);
    info(`SMTP_PASS = ${process.env.SMTP_PASS ? "***đã set***" : "(chưa set)"}`);
    info(`Gửi tới   = ${TEST_EMAIL}`);

    if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
        fail("Thiếu SMTP credentials — bỏ qua test SMTP.\n     → Cần set SMTP_HOST, SMTP_USER, SMTP_PASS trong .env");
        return;
    }

    const t = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: parseInt(process.env.SMTP_PORT || "587", 10),
        secure: false,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
        tls: { ciphers: "SSLv3" },
        connectionTimeout: 12_000,
        greetingTimeout: 12_000,
    });

    // 1a: verify connection
    console.log("\n  [1a] Verify SMTP connection...");
    try {
        await t.verify();
        ok("Kết nối SMTP thành công!");
    } catch (err: any) {
        fail(`Kết nối thất bại: ${err.message}`);
        dump("SMTP verify error", {
            message: err.message,
            code: err.code,
            responseCode: err.responseCode,
            response: err.response,
            command: err.command,
        });
        return;
    }

    // 1b: gửi email test
    console.log("\n  [1b] Gửi email test...");
    const html = `
    <div style="font-family:sans-serif;max-width:560px;margin:0 auto;border:1px solid #E2E8F0;border-radius:12px;overflow:hidden;">
      <div style="background:linear-gradient(135deg,#16315E,#0B2853);padding:24px 32px;">
        <div style="font-size:11px;font-weight:700;letter-spacing:1.5px;color:#10CFC9;margin-bottom:6px;">EMS Room Booking</div>
        <h1 style="margin:0;font-size:20px;font-weight:700;color:#fff;">🧪 Test Email — SMTP OK</h1>
      </div>
      <div style="padding:24px 32px;font-size:14px;color:#334155;line-height:1.7;">
        <p>Script <code>test-send-invite.ts</code> đã gửi thành công qua SMTP.</p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:12px;">
          <tr style="background:#F8FAFC;"><td style="padding:8px 12px;color:#64748B;font-weight:600;">From (SMTP_USER)</td><td style="padding:8px 12px;">${process.env.SMTP_USER}</td></tr>
          <tr><td style="padding:8px 12px;color:#64748B;font-weight:600;border-top:1px solid #E2E8F0;">To</td><td style="padding:8px 12px;border-top:1px solid #E2E8F0;">${TEST_EMAIL}</td></tr>
          <tr style="background:#F8FAFC;"><td style="padding:8px 12px;color:#64748B;font-weight:600;border-top:1px solid #E2E8F0;">Thời gian</td><td style="padding:8px 12px;border-top:1px solid #E2E8F0;">${new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} (GMT+7)</td></tr>
        </table>
      </div>
    </div>`;

    try {
        const r = await t.sendMail({
            from: process.env.SMTP_USER,
            to: TEST_EMAIL,
            subject: `[EMS Test] SMTP — ${new Date().toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}`,
            html,
        });
        ok("Email gửi thành công!");
        dump("sendMail response", { messageId: r.messageId, accepted: r.accepted, rejected: r.rejected, response: r.response });
    } catch (err: any) {
        fail(`Gửi email thất bại: ${err.message}`);
        dump("sendMail error", { message: err.message, code: err.code, responseCode: err.responseCode, response: err.response, command: err.command });
    }
}

// ─── TEST 2: Microsoft Graph API ─────────────────────────────────────────────
async function getToken(): Promise<{ token?: string; kind?: "delegated" | "app-only"; error?: string }> {
    const tenantId = process.env.AZURE_TENANT_ID || process.env.GRAPH_TENANT_ID;
    const clientId = process.env.AZURE_CLIENT_ID || process.env.GRAPH_CLIENT_ID;
    const clientSecret = process.env.AZURE_CLIENT_SECRET || process.env.GRAPH_CLIENT_SECRET;

    if (!tenantId || !clientId || !clientSecret) {
        return { error: "Thiếu AZURE_TENANT_ID / AZURE_CLIENT_ID / AZURE_CLIENT_SECRET" };
    }

    // Thử refresh_token (user-delegated) trước
    if (process.env.GRAPH_REFRESH_TOKEN) {
        info("Thử refresh_token (user-delegated)...");
        const body = new URLSearchParams({
            client_id: clientId, client_secret: clientSecret,
            grant_type: "refresh_token",
            refresh_token: process.env.GRAPH_REFRESH_TOKEN,
            scope: "https://graph.microsoft.com/Calendars.ReadWrite offline_access",
        });
        const res = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
            method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body,
        });
        const data = await res.json() as any;
        if (res.ok && data.access_token) {
            ok("Lấy user-delegated token thành công!");
            return { token: data.access_token, kind: "delegated" };
        }
        info(`refresh_token thất bại (${res.status}): ${data.error}: ${data.error_description?.split("\r")[0]}`);
        info("→ Thử client_credentials...");
    }

    // Fallback: client_credentials (app-only)
    info("Thử client_credentials (app-only token)...");
    const body = new URLSearchParams({
        client_id: clientId, client_secret: clientSecret,
        grant_type: "client_credentials",
        scope: "https://graph.microsoft.com/.default",
    });
    const res = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body,
    });
    const data = await res.json() as any;
    if (res.ok && data.access_token) {
        ok("Lấy app-only token thành công!");
        return { token: data.access_token, kind: "app-only" };
    }
    return { error: `client_credentials thất bại (${res.status}): ${data.error}: ${data.error_description?.split("\r")[0]}` };
}

async function testGraphApi() {
    section("TEST 2 — Microsoft Graph API (Calendar Event)");

    info(`AZURE_TENANT_ID     = ${process.env.AZURE_TENANT_ID || process.env.GRAPH_TENANT_ID || "(chưa set)"}`);
    info(`AZURE_CLIENT_ID     = ${process.env.AZURE_CLIENT_ID ? process.env.AZURE_CLIENT_ID.slice(0, 8) + "..." : "(chưa set)"}`);
    info(`AZURE_CLIENT_SECRET = ${process.env.AZURE_CLIENT_SECRET ? "***đã set***" : "(chưa set)"}`);
    info(`GRAPH_REFRESH_TOKEN = ${process.env.GRAPH_REFRESH_TOKEN ? "***đã set***" : "(chưa set — cần: npx ts-node scripts/graph-init.ts)"}`);
    info(`GRAPH_USER_EMAIL    = ${process.env.GRAPH_USER_EMAIL || "(không set — dùng /me nếu delegated)"}`);
    info(`Attendee test       = ${TEST_EMAIL}`);

    const tenantId = process.env.AZURE_TENANT_ID || process.env.GRAPH_TENANT_ID;
    const clientId = process.env.AZURE_CLIENT_ID || process.env.GRAPH_CLIENT_ID;
    const clientSecret = process.env.AZURE_CLIENT_SECRET || process.env.GRAPH_CLIENT_SECRET;

    if (!tenantId || !clientId || !clientSecret) {
        fail("Thiếu Azure AD credentials — bỏ qua test Graph API.\n     → Cần set AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET trong .env");
        return;
    }

    // 2a: lấy token
    console.log("\n  [2a] Lấy Graph access token...");
    const tokenResult = await getToken().catch((e: any) => ({ error: e.message as string, token: undefined, kind: undefined }));
    if (tokenResult.error) { fail(`Token thất bại: ${tokenResult.error}`); return; }

    const { token: accessToken, kind } = tokenResult;
    const graphUser = process.env.GRAPH_USER_EMAIL || process.env.SMTP_USER;

    // Chọn endpoint
    let endpoint: string;
    if (kind === "app-only") {
        if (!graphUser) {
            fail("app-only token + GRAPH_USER_EMAIL chưa set → không tạo được event.\n     → Set GRAPH_USER_EMAIL=<email của lịch cần tạo event> trong .env");
            return;
        }
        endpoint = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(graphUser)}/events`;
        info(`Endpoint: POST /users/${graphUser}/events`);
        info("Lưu ý: app-only cần quyền Calendars.ReadWrite (application permission) + admin consent trong Azure AD.");
    } else {
        endpoint = "https://graph.microsoft.com/v1.0/me/events";
        info(`Endpoint: POST /me/events`);

        // Kiểm tra /me
        console.log("\n  [2b] Kiểm tra /me...");
        const meRes = await fetch("https://graph.microsoft.com/v1.0/me", { headers: { Authorization: `Bearer ${accessToken}` } });
        const meData = await meRes.json() as any;
        if (meRes.ok) {
            ok(`/me OK: ${meData.displayName} <${meData.mail || meData.userPrincipalName}>`);
        } else {
            fail(`/me thất bại (${meRes.status}): ${meData.error?.code} — ${meData.error?.message}`);
            dump("/me error", meData);
        }
    }

    // 2c: tạo event
    console.log("\n  [2c] Tạo calendar event test...");
    const startTime = new Date(Date.now() + 30 * 60 * 1000);
    const endTime = new Date(Date.now() + 60 * 60 * 1000);
    const toLocalDt = (d: Date) => {
        return new Intl.DateTimeFormat("sv-SE", {
            timeZone: "Asia/Ho_Chi_Minh",
            year: "numeric", month: "2-digit", day: "2-digit",
            hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
        }).format(d).replace(" ", "T");
    };

    const payload = {
        subject: `[EMS Test] Graph API — ${new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}`,
        body: {
            contentType: "HTML",
            content: `<p><b>🧪 Event test từ script test-send-invite.ts</b></p><p>Tạo lúc: ${new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} (GMT+7)</p>`,
        },
        start: { dateTime: toLocalDt(startTime), timeZone: "SE Asia Standard Time" },
        end: { dateTime: toLocalDt(endTime), timeZone: "SE Asia Standard Time" },
        isOnlineMeeting: true,
        onlineMeetingProvider: "teamsForBusiness",
        responseRequested: true,
        isReminderOn: true,
        reminderMinutesBeforeStart: 15,
        attendees: [{ emailAddress: { address: TEST_EMAIL, name: "Test Attendee" }, type: "required" }],
    };

    dump("Payload gửi lên Graph", payload);

    const createRes = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken!}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    }).catch((err: any) => { fail(`Lỗi mạng: ${err.message}`); return null; });

    if (!createRes) return;

    const createData = await createRes.json() as any;
    const reqId = createRes.headers.get("request-id") ?? "—";

    if (createRes.ok) {
        ok(`Event tạo thành công! HTTP ${createRes.status}  |  Graph request-id: ${reqId}`);
        dump("Graph event response", {
            id: createData.id,
            subject: createData.subject,
            webLink: createData.webLink,
            start: createData.start,
            end: createData.end,
            isOnlineMeeting: createData.isOnlineMeeting,
            joinUrl: createData.onlineMeeting?.joinUrl ?? "(không có)",
            attendees: createData.attendees,
            responseRequested: createData.responseRequested,
            reminderMinutesBeforeStart: createData.reminderMinutesBeforeStart,
        });

        // 2d: xóa event test
        if (createData.id) {
            console.log(`\n  [2d] Xóa event test...`);
            const delUrl = kind === "app-only" && graphUser
                ? `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(graphUser)}/events/${createData.id}`
                : `https://graph.microsoft.com/v1.0/me/events/${createData.id}`;
            const delRes = await fetch(delUrl, { method: "DELETE", headers: { Authorization: `Bearer ${accessToken!}` } })
                .catch(() => null);
            if (delRes?.status === 204) ok("Event test đã xóa (204 No Content).");
            else info(`Xóa event trả về ${delRes?.status ?? "lỗi mạng"} — có thể tự xóa thủ công trong Outlook.`);
        }
    } else {
        fail(`Tạo event thất bại! HTTP ${createRes.status}  |  Graph request-id: ${reqId}`);
        dump("Graph API Error", {
            status: createRes.status,
            requestId: reqId,
            error: createData?.error ?? createData,
        });

        // Gợi ý nguyên nhân
        const code = createData?.error?.code ?? "";
        const msg = createData?.error?.message ?? "";
        if (createRes.status === 401 || code === "InvalidAuthenticationToken") {
            fail("→ Token không hợp lệ / hết hạn.");
            info("   Chạy lại: npx ts-node scripts/graph-init.ts để lấy refresh_token mới.");
        } else if (createRes.status === 403 || code === "ErrorAccessDenied") {
            fail("→ App thiếu quyền Calendars.ReadWrite.");
            info("   Vào Azure AD → App Registrations → API Permissions → thêm Calendars.ReadWrite + Grant admin consent.");
        } else if (createRes.status === 404) {
            fail("→ User không tồn tại hoặc sai endpoint.");
            info("   Kiểm tra GRAPH_USER_EMAIL / AZURE_TENANT_ID.");
        } else if (msg.toLowerCase().includes("admin")) {
            fail("→ App chưa được tenant admin consent.");
            info("   Liên hệ IT Admin cấp admin consent tại: https://entra.microsoft.com");
        } else if (code === "MailboxNotEnabledForRESTAPI") {
            fail("→ Mailbox chưa được cấp phép dùng Graph API (REST).");
            info("   Có thể tài khoản không có Exchange Online license hoặc bị chặn bởi policy.");
        }
    }
}

// ─── MAIN ────────────────────────────────────────────────────────────────────
async function main() {
    const border = "═".repeat(68);
    console.log(`\n${B}${C}╔${border}╗${X}`);
    console.log(`${B}${C}║  EMS — Script Test SMTP + Microsoft Graph API${" ".repeat(22)}║${X}`);
    console.log(`${B}${C}║  Email test: ${TEST_EMAIL}${" ".repeat(border.length - 14 - TEST_EMAIL.length - 1)}║${X}`);
    console.log(`${B}${C}╚${border}╝${X}`);
    console.log(`\n  .env path: ${path.resolve(__dirname, "../.env")}`);
    console.log(`  NODE_ENV : ${process.env.NODE_ENV || "(không set)"}`);

    await testSmtp();
    await testGraphApi();

    section("KẾT THÚC — Xem kết quả ✅/❌ bên trên để biết dịch vụ nào đang có vấn đề.");
}

main().catch((err: any) => {
    console.error(`\n${R}${B}UNHANDLED ERROR:${X}`, err);
    process.exit(1);
});
