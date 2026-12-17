import crypto from "crypto";
import { AppError } from "../lib/app-error";
import { logger } from "../lib/logger";
import { emailLayout, renderMeetingDetails, esc, generateBookingEmailTemplate, BookingEmailTemplateData } from "../lib/mailer";

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

// ─── App-Only Token (client_credentials) ────────────────────────────────────
// Cache the token in-process; refresh 5 minutes before expiry.
let _cachedToken: string | null = null;
let _tokenExpiresAt = 0;

/**
 * Lấy access token bằng client_credentials flow (app-only).
 * Yêu cầu app registration có Application permission: Calendars.ReadWrite + admin consent.
 * Token được cache trong process; tự refresh trước khi hết hạn 5 phút.
 */
export async function getAppOnlyToken(): Promise<string> {
  const now = Date.now();
  if (_cachedToken && now < _tokenExpiresAt) return _cachedToken;

  const tenantId = process.env.GRAPH_TENANT_ID || process.env.AZURE_AD_TENANT_ID;
  const clientId = process.env.GRAPH_CLIENT_ID || process.env.AZURE_AD_CLIENT_ID;
  const clientSecret = process.env.GRAPH_CLIENT_SECRET || process.env.AZURE_AD_CLIENT_SECRET;

  if (!tenantId || !clientId || !clientSecret) {
    throw new AppError(
      "Thiếu GRAPH_TENANT_ID / GRAPH_CLIENT_ID / GRAPH_CLIENT_SECRET trong env — không thể kết nối Microsoft Graph",
      503,
    );
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "client_credentials",
    scope: "https://graph.microsoft.com/.default",
  });

  const res = await fetch(
    `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
    { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body },
  );

  const data = await res.json() as Record<string, unknown>;

  if (!res.ok || typeof data.access_token !== "string") {
    const errDesc = typeof data.error_description === "string" ? data.error_description.split("\r")[0] : JSON.stringify(data);
    logger.error({ status: res.status, error: data.error, desc: errDesc }, "[graph.service] Lấy app-only token thất bại");
    throw new AppError(`Microsoft Graph auth failed: ${errDesc}`, 503);
  }

  const expiresIn = typeof data.expires_in === "number" ? data.expires_in : 3600;
  _cachedToken = data.access_token as string;
  _tokenExpiresAt = now + (expiresIn - 300) * 1000; // refresh 5 phút trước khi hết hạn

  logger.info({ expiresIn, calendarOwner: process.env.GRAPH_USER_EMAIL }, "[graph.service] App-only token lấy thành công");
  return _cachedToken;
}

/**
 * Email của tài khoản/service-account sở hữu calendar để tạo event.
 * Lấy từ GRAPH_USER_EMAIL; fallback sang SMTP_USER.
 */
function getCalendarOwner(): string {
  const owner = process.env.GRAPH_USER_EMAIL || process.env.SMTP_USER;
  if (!owner) {
    throw new AppError(
      "Chưa set GRAPH_USER_EMAIL trong env — cần biết tài khoản nào sở hữu calendar để tạo event",
      503,
    );
  }
  return owner;
}


interface CreateGraphEventInput {
  subject: string;
  /** ISO-8601 UTC (with offset) — converted to Graph's `{dateTime, timeZone}` shape. */
  startTime: string;
  endTime: string;
  roomEmail: string;
  roomName?: string;
  organizerName?: string;
  organizerEmail?: string;
  description?: string;
  customHtmlBody?: string;
  /** Internal attendees (must have accounts in tenant) — mapped to Graph type "required". */
  attendees?: string[];
  /** CC recipients — mapped to Graph type "optional". */
  cc?: string[];
  /** External/guest emails (outside tenant) — also mapped to Graph type "required" so they
   *  receive the invite, but kept separate from internal attendees for auditing purposes. */
  externalEmails?: string[];
  requestId?: string;
  roomId?: string;
  department?: string;
  isOnlineMeeting?: boolean;
  teamsMeetingUrl?: string | null;
}

export interface GraphEventResult {
  eventId: string;
  teamsMeetingUrl: string | null;
  webLink: string | null;
}

interface GraphEventResponse {
  id: string;
  webLink?: string;
  onlineMeeting?: { joinUrl?: string } | null;
}

interface GraphErrorResponse {
  error?: { code?: string; message?: string };
}

function toGraphDateTime(dateStr: string): string {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) {
    throw new AppError(`Thời gian không hợp lệ: ${dateStr}`, 400);
  }
  // Microsoft Graph API requires dateTime formatted as "YYYY-MM-DDTHH:mm:ss" without offset/Z when timeZone is specified
  const formatter = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  return formatter.format(d).replace(" ", "T");
}

function buildEventHtmlBody(input: CreateGraphEventInput, overrideTeamsUrl?: string | null): string {
  if (input.customHtmlBody && !overrideTeamsUrl) return input.customHtmlBody;

  const roomNameClean = (input.roomName || "").replace(/\(\s*\)/g, "").trim();
  const roomEmailClean = (input.roomEmail || "").trim();
  const roomDisplayName = roomNameClean
    ? (roomEmailClean ? `${roomNameClean} (${roomEmailClean})` : roomNameClean)
    : (roomEmailClean || "Phòng họp");

  const cleanTitle = input.subject.replace(/^\[EMS\]\s*(Xác nhận đặt phòng:\s*)?/i, "").trim() || input.subject;

  const emailTemplateData: BookingEmailTemplateData = {
    title: cleanTitle,
    roomName: roomDisplayName,
    description: input.description,
    startTime: input.startTime,
    endTime: input.endTime,
    organizerName: input.organizerName,
    organizerEmail: input.organizerEmail,
    bookingId: input.requestId,
    teamsMeetingUrl: overrideTeamsUrl || input.teamsMeetingUrl || null,
    isCalendarEvent: true,
  };

  return generateBookingEmailTemplate(emailTemplateData, "APPROVED");
}

/**
 * Create a Teams-enabled calendar event on the signed-in user's calendar via
 * Microsoft Graph (`POST /me/events`), with the room mailbox invited as a
 * Create a Teams-enabled calendar event on the service-account calendar via
 * Microsoft Graph (`POST /users/{calendarOwner}/events`), using an app-only
 * client_credentials token. The room mailbox is invited as a `resource` attendee.
 */
export async function createGraphEvent(
  input: CreateGraphEventInput,
): Promise<GraphEventResult> {
  // Mock guard: dùng ENABLE_MOCK_GRAPH=true để bypass khi test local
  if (process.env.ENABLE_MOCK_GRAPH === "true") {
    return {
      eventId: "mock-event-id-" + Date.now(),
      teamsMeetingUrl: input.isOnlineMeeting ? "https://teams.microsoft.com/l/meetup-join/mock" : null,
      webLink: "https://mock-web-link",
    };
  }

  const accessToken = await getAppOnlyToken();
  const calendarOwner = getCalendarOwner();

  const roomClean = input.roomEmail.trim().toLowerCase();
  const seenEmails = new Set<string>();
  if (roomClean) seenEmails.add(roomClean);
  if (input.organizerEmail?.trim()) {
    seenEmails.add(input.organizerEmail.trim().toLowerCase());
  }

  const attendeesList: Array<{ emailAddress: { address: string; name?: string }; type: "resource" | "required" | "optional" }> = [];

  // Room mailbox — type "resource" (only if room has Exchange email)
  if (roomClean) {
    attendeesList.push({ emailAddress: { address: input.roomEmail.trim(), name: input.roomName }, type: "resource" });
  }

  // Internal attendees -> "required" (deduplicated)
  for (const email of input.attendees || []) {
    const clean = typeof email === "string" ? email.trim() : "";
    const lower = clean.toLowerCase();
    if (clean && !seenEmails.has(lower)) {
      seenEmails.add(lower);
      attendeesList.push({
        emailAddress: { address: clean },
        type: "required",
      });
    }
  }

  // External/guest emails — also "required" so they receive the full meeting invite
  for (const email of input.externalEmails || []) {
    const clean = typeof email === "string" ? email.trim() : "";
    const lower = clean.toLowerCase();
    if (clean && !seenEmails.has(lower)) {
      seenEmails.add(lower);
      attendeesList.push({
        emailAddress: { address: clean },
        type: "required",
      });
    }
  }

  // CC attendees -> "optional" (deduplicated)
  for (const email of input.cc || []) {
    const clean = typeof email === "string" ? email.trim() : "";
    const lower = clean.toLowerCase();
    if (clean && !seenEmails.has(lower)) {
      seenEmails.add(lower);
      attendeesList.push({
        emailAddress: { address: clean },
        type: "optional",
      });
    }
  }

  // Tiêu đề sự kiện: [EMS] Xác nhận đặt phòng: ${title}
  const cleanTitle = input.subject.replace(/^\[EMS\]\s*(Xác nhận đặt phòng:\s*)?/i, "").trim() || input.subject;
  const eventSubject = `[EMS] Xác nhận đặt phòng: ${cleanTitle}`;
  const htmlTemplateString = input.customHtmlBody || buildEventHtmlBody(input);

  const payload = {
    subject: eventSubject,
    transactionId: input.requestId || crypto.randomUUID(),
    showAs: "busy",
    isAllDay: false,
    importance: "normal",
    responseRequested: true,
    categories: ["Room Booking", "Coteccons"],
    location: roomClean
      ? {
        displayName: input.roomName || input.roomEmail,
        locationEmailAddress: input.roomEmail.trim(),
        locationType: "conferenceRoom",
        uniqueId: input.roomEmail.trim(),
        uniqueIdType: "directory",
      }
      : {
        displayName: input.roomName || "Phòng họp",
      },
    body: {
      contentType: "HTML",
      content: htmlTemplateString,
    },
    start: { dateTime: toGraphDateTime(input.startTime), timeZone: "SE Asia Standard Time" },
    end: { dateTime: toGraphDateTime(input.endTime), timeZone: "SE Asia Standard Time" },
    isOnlineMeeting: input.isOnlineMeeting !== false,
    onlineMeetingProvider: input.isOnlineMeeting !== false ? "teamsForBusiness" : undefined,
    isReminderOn: true,
    reminderMinutesBeforeStart: 15,
    attendees: attendeesList,
    extensions: [
      {
        "@odata.type": "microsoft.graph.openTypeExtension",
        extensionName: "vn.coteccons.roombooking",
        requestId: input.requestId || "",
        roomId: input.roomId || "",
        department: input.department || "",
        source: "RoomBookingSystem",
      },
    ],
  };

  logger.info(
    { subject: eventSubject, attendeesCount: attendeesList.length, isOnlineMeeting: !!input.isOnlineMeeting },
    "[graph.service] Sending event payload to Microsoft Graph",
  );

  let res: Response;
  try {
    // Gọi Graph API tạo sự kiện - Không chặn gửi mail để Microsoft Graph gửi thư mời native kèm nút RSVP của Outlook
    res = await fetch(`${GRAPH_BASE}/users/${encodeURIComponent(calendarOwner)}/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  } catch (err: any) {
    logger.error({ err }, "[graph.service] network error calling Microsoft Graph");
    console.error('❌ LỖI GỬI MAIL:', err?.response?.data || err?.message || err);
    console.error("[graph.service] Network error calling Microsoft Graph:", err);
    throw new AppError("Không thể kết nối tới Microsoft Graph", 502);
  }

  if (res.status !== 201) {
    let rawBody = "";
    try {
      rawBody = await res.text();
    } catch (readErr) {
      rawBody = `Failed to read body: ${readErr}`;
    }
    console.error(`GRAPH API ERROR RAW: ${rawBody}`);
    logger.error({ status: res.status, rawBody }, `GRAPH API ERROR RAW: ${rawBody}`);

    let body: GraphErrorResponse | null = null;
    try {
      body = JSON.parse(rawBody);
    } catch (_) { }

    const errorMsg = body?.error?.message || rawBody;
    const rawErrorString = errorMsg ? String(errorMsg).trim() : `Status code ${res.status}`;
    console.error('❌ LỖI GỬI MAIL:', errorMsg);
    console.error(`[graph.service] /users/${calendarOwner}/events rejected: ${rawErrorString}`);
    // Expose the error directly as a 400 Bad Request (or 401 if unauthenticated)
    const statusCode = res.status === 401 ? 401 : 400;
    throw new AppError(`Graph API failed: ${rawErrorString}`, statusCode);
  }

  // Safe parsing of 201 response with strict nil/null checks
  let event: GraphEventResponse;
  try {
    const rawSuccess = await res.text();
    event = JSON.parse(rawSuccess);
  } catch (err) {
    console.error("Failed to parse successful Graph event response JSON:", err);
    throw new AppError("Graph API succeeded but response could not be parsed", 502);
  }

  if (!event || typeof event !== "object" || !event.id) {
    throw new AppError("Graph API response missing event ID", 502);
  }

  const joinUrl = (event.onlineMeeting && typeof event.onlineMeeting === "object" && typeof event.onlineMeeting.joinUrl === "string")
    ? event.onlineMeeting.joinUrl
    : null;

  if (joinUrl && joinUrl !== input.teamsMeetingUrl) {
    try {
      const updatedHtmlBody = buildEventHtmlBody(input, joinUrl);
      await updateGraphEvent(
        event.id,
        {
          body: {
            contentType: "HTML",
            content: updatedHtmlBody,
          },
        },
        "sendToNone",
      );
    } catch (updateErr) {
      logger.warn({ updateErr, eventId: event.id }, "[graph.service] Could not patch Teams joinUrl into event HTML body");
    }
  }

  logger.info(
    { eventId: event.id, subject: input.subject, onlineMeetingUrl: joinUrl },
    "[graph.service] Microsoft Graph event created successfully",
  );

  return {
    eventId: event.id,
    teamsMeetingUrl: joinUrl,
    webLink: (typeof event.webLink === "string" ? event.webLink : null),
  };
}

export async function updateGraphMeeting(
  eventId: string,
  input: CreateGraphEventInput,
): Promise<void> {
  if (process.env.ENABLE_MOCK_GRAPH === "true") return;

  const accessToken = await getAppOnlyToken();
  const calendarOwner = getCalendarOwner();

  const roomClean = input.roomEmail.trim().toLowerCase();
  const seenEmails = new Set<string>();
  if (roomClean) seenEmails.add(roomClean);
  if (input.organizerEmail?.trim()) {
    seenEmails.add(input.organizerEmail.trim().toLowerCase());
  }

  const attendeesList: Array<{ emailAddress: { address: string; name?: string }; type: "resource" | "required" | "optional" }> = [];

  if (roomClean) {
    attendeesList.push({ emailAddress: { address: input.roomEmail.trim(), name: input.roomName }, type: "resource" });
  }

  // Internal attendees -> "required"
  for (const email of input.attendees || []) {
    const clean = typeof email === "string" ? email.trim() : "";
    const lower = clean.toLowerCase();
    if (clean && !seenEmails.has(lower)) {
      seenEmails.add(lower);
      attendeesList.push({ emailAddress: { address: clean }, type: "required" });
    }
  }

  // External/guest emails -> "required"
  for (const email of input.externalEmails || []) {
    const clean = typeof email === "string" ? email.trim() : "";
    const lower = clean.toLowerCase();
    if (clean && !seenEmails.has(lower)) {
      seenEmails.add(lower);
      attendeesList.push({ emailAddress: { address: clean }, type: "required" });
    }
  }

  // CC -> "optional"
  for (const email of input.cc || []) {
    const clean = typeof email === "string" ? email.trim() : "";
    const lower = clean.toLowerCase();
    if (clean && !seenEmails.has(lower)) {
      seenEmails.add(lower);
      attendeesList.push({ emailAddress: { address: clean }, type: "optional" });
    }
  }

  const payload = {
    subject: input.subject,
    location: roomClean
      ? {
        displayName: input.roomName || input.roomEmail,
        locationEmailAddress: input.roomEmail.trim(),
        locationType: "conferenceRoom",
        uniqueId: input.roomEmail.trim(),
        uniqueIdType: "directory",
      }
      : {
        displayName: input.roomName || "Phòng họp",
      },
    body: {
      contentType: "HTML",
      content: buildEventHtmlBody(input),
    },
    start: { dateTime: toGraphDateTime(input.startTime), timeZone: "SE Asia Standard Time" },
    end: { dateTime: toGraphDateTime(input.endTime), timeZone: "SE Asia Standard Time" },
    // Ensure meeting invite flags are preserved on update so attendees keep receiving
    // Accept/Decline prompts and reminder stays active.
    responseRequested: true,
    isReminderOn: true,
    reminderMinutesBeforeStart: 15,
    isOnlineMeeting: input.isOnlineMeeting !== false,
    onlineMeetingProvider: input.isOnlineMeeting !== false ? "teamsForBusiness" : undefined,
    attendees: attendeesList,
  };

  await updateGraphEvent(eventId, payload, "sendToNone");
}


/**
 * Update an existing calendar event on Microsoft Graph.
 */
export async function updateGraphEvent(
  eventId: string,
  patchData: Record<string, unknown>,
  sendUpdates: "sendToAll" | "sendToNone" | "sendOnlyToChanged" = "sendToAll"
): Promise<void> {
  if (process.env.ENABLE_MOCK_GRAPH === "true") return;

  const accessToken = await getAppOnlyToken();
  const calendarOwner = getCalendarOwner();

  const url = `${GRAPH_BASE}/users/${encodeURIComponent(calendarOwner)}/events/${encodeURIComponent(eventId)}?sendUpdates=${sendUpdates}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(patchData),
    });
  } catch (err) {
    logger.error({ err, eventId }, "[graph.service] Network error calling Microsoft Graph PATCH /users/{owner}/events");
    throw new AppError("Không thể kết nối tới Microsoft Graph", 502);
  }

  if (!res.ok) {
    const rawBody = await res.text().catch(() => "");
    let parsedMsg = "";
    try {
      const parsed = JSON.parse(rawBody);
      parsedMsg = parsed?.error?.message || "";
    } catch (_) { }
    const errorDetail = parsedMsg || rawBody || res.statusText;
    logger.error(
      { status: res.status, eventId, rawBody, parsedMsg },
      `[graph.service] PATCH /users/${calendarOwner}/events/${eventId} rejected: ${errorDetail}`,
    );
    const statusCode = res.status === 401 ? 401 : 400;
    throw new AppError(`Cập nhật lịch thất bại: ${errorDetail}`, statusCode);
  }

  logger.info({ eventId, sendUpdates, calendarOwner }, "[graph.service] PATCH /users/{owner}/events succeeded");
}

/**
 * Cancel a calendar event on Microsoft Graph (POST /users/{owner}/events/{eventId}/cancel).
 * Forces Exchange/Outlook to send cancellation notices with comments to all attendees.
 * Always dispatches Master HTML Template (Navy #16315E Header + "ĐÃ HỦY" badge).
 */
export async function cancelGraphEvent(
  eventId: string,
  commentOrData: string | BookingEmailTemplateData = "Cuộc họp đã bị hủy từ hệ thống EMS.",
  reason?: string | null,
): Promise<void> {
  if (process.env.ENABLE_MOCK_GRAPH === "true") return;

  let cancelComment: string;
  if (typeof commentOrData === "object" && commentOrData !== null) {
    cancelComment = generateBookingEmailTemplate({ ...commentOrData, isCalendarEvent: true }, "CANCELLED", reason);
  } else if (
    typeof commentOrData === "string" &&
    (commentOrData.includes("<html") || commentOrData.includes("<table") || commentOrData.includes("<!DOCTYPE"))
  ) {
    cancelComment = commentOrData;
  } else {
    const rawReason = typeof commentOrData === "string" ? commentOrData : reason || undefined;
    cancelComment = generateBookingEmailTemplate(
      {
        title: "Thông báo hủy lịch họp",
        roomName: "Phòng họp",
        startTime: new Date(),
        endTime: new Date(),
        isCalendarEvent: true,
      },
      "CANCELLED",
      rawReason,
    );
  }

  const accessToken = await getAppOnlyToken();
  const calendarOwner = getCalendarOwner();

  // 1. Cập nhật body của sự kiện thành template HỦY (sendToNone để không bắn mail trùng lặp)
  try {
    await updateGraphEvent(
      eventId,
      {
        body: {
          contentType: "HTML",
          content: cancelComment,
        },
      },
      "sendToNone",
    );
  } catch (updateErr) {
    logger.warn({ updateErr, eventId }, "[graph.service] Cập nhật body sự kiện trước khi cancel không thành công, tiếp tục gọi cancel");
  }

  // 2. Gọi endpoint cancel để Microsoft Graph gửi thông báo hủy tự động có nhúng HTML template CANCELLED
  const url = `${GRAPH_BASE}/users/${encodeURIComponent(calendarOwner)}/events/${encodeURIComponent(eventId)}/cancel`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ Comment: cancelComment }),
    });
  } catch (err) {
    logger.error({ err, eventId }, "[graph.service] Network error calling Microsoft Graph cancel event");
    console.error("[graph.service] Network error calling Microsoft Graph cancel event:", err);
    throw new AppError("Không thể kết nối đến Microsoft Graph", 502);
  }

  if (res.status === 202 || res.status === 200 || res.status === 204 || res.status === 404) {
    logger.info({ eventId, status: res.status, calendarOwner }, "[graph.service] Event cancel notification sent successfully via Graph");
    return;
  }

  const rawBody = await res.text().catch(() => "");
  logger.error({ status: res.status, rawBody, eventId }, `GRAPH API ERROR RAW (cancel): ${rawBody}`);
  console.error(`GRAPH API ERROR RAW (cancel): ${rawBody}`);

  let errorMsg = rawBody;
  try {
    const parsed = JSON.parse(rawBody);
    if (parsed?.error?.message) errorMsg = parsed.error.message;
  } catch (_) { }

  const statusCode = res.status === 401 ? 401 : 400;
  throw new AppError(`Hủy sự kiện Microsoft Graph thất bại: ${errorMsg || res.statusText}`, statusCode);
}

// ─── Thành viên mail nhóm (đồng phục, 30/10/2026) ───────────────────────────

export interface GraphGroupMembers {
  graphId: string;
  displayName: string | null;
  members: { email: string; name: string | null }[];
}

/**
 * Tìm nhóm theo địa chỉ mail rồi đọc MỌI thành viên (kể cả nhóm lồng nhau — transitiveMembers).
 * Cần Application permission GroupMember.Read.All + admin consent. Shared mailbox không phải nhóm ⇒ báo
 * "không tìm thấy nhóm" (thành viên của nó là quyền truy cập hộp thư, Graph không trả theo cách này).
 */
export async function getGroupMembersByMail(mail: string): Promise<GraphGroupMembers> {
  const token = await getAppOnlyToken();
  const headers = { Authorization: `Bearer ${token}`, ConsistencyLevel: "eventual" };
  const call = async (url: string) => {
    const res = await fetch(url, { headers });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const err = data.error as { code?: string; message?: string } | undefined;
      if (res.status === 403) throw new AppError("Ứng dụng EMS chưa được cấp quyền đọc thành viên nhóm (GroupMember.Read.All) — nhờ IT cấp", 503);
      throw new AppError(`Microsoft Graph: ${err?.message ?? `HTTP ${res.status}`}`, 502);
    }
    return data;
  };
  const q = mail.trim().toLowerCase().replace(/'/g, "''");
  const found = await call(`${GRAPH_BASE}/groups?$filter=${encodeURIComponent(`mail eq '${q}' or proxyAddresses/any(p:p eq 'smtp:${q}')`)}&$select=id,displayName,mail&$count=true`);
  const group = (found.value as { id: string; displayName?: string }[] | undefined)?.[0];
  if (!group) throw new AppError(`Không tìm thấy nhóm có địa chỉ ${mail} — mail này có phải là nhóm (Microsoft 365 Group / Distribution list) không? Shared mailbox không đọc được thành viên.`, 404);

  const members: GraphGroupMembers["members"] = [];
  let next: string | undefined = `${GRAPH_BASE}/groups/${group.id}/transitiveMembers/microsoft.graph.user?$select=mail,userPrincipalName,displayName,accountEnabled&$top=999`;
  while (next) {
    const page = await call(next);
    for (const u of (page.value as { mail?: string; userPrincipalName?: string; displayName?: string; accountEnabled?: boolean }[]) ?? []) {
      if (u.accountEnabled === false) continue;
      const email = (u.mail || u.userPrincipalName || "").trim().toLowerCase();
      if (email && !members.some((m) => m.email === email)) members.push({ email, name: u.displayName ?? null });
    }
    next = typeof page["@odata.nextLink"] === "string" ? (page["@odata.nextLink"] as string) : undefined;
  }
  return { graphId: group.id, displayName: group.displayName ?? null, members };
}
