import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";

const DEV_SAFE_CALENDAR_EMAIL = "thanhdnd@coteccons.vn";
const GRAPH_TIMEOUT_MS = 10_000;

function escHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface CachedGraphToken {
  accessToken: string;
  expiresAt: number;
}

let cachedToken: CachedGraphToken | null = null;
let inFlightTokenPromise: Promise<string | null> | null = null;

/**
 * Kiểm tra chế độ an toàn môi trường Dev/Local cho Lịch công tác:
 * Ở môi trường local/dev (hoặc khi BT_EMAIL_TEST_MODE chưa tắt tường minh),
 * CHỈ đồng bộ lịch vào tài khoản thanhdnd@coteccons.vn.
 */
export function isBtCalendarDevSafetyMode(): boolean {
  if (process.env.BT_CALENDAR_LIVE_MODE === "true") {
    return false;
  }
  if (process.env.NODE_ENV === "production" && process.env.BT_EMAIL_TEST_MODE === "false") {
    return false;
  }
  return true;
}

/**
 * Lấy Access Token từ Azure AD (Client Credentials Flow) cho Microsoft Graph API.
 */
async function getGraphAccessToken(): Promise<string | null> {
  if (cachedToken && Date.now() < cachedToken.expiresAt) {
    return cachedToken.accessToken;
  }
  if (inFlightTokenPromise) {
    return inFlightTokenPromise;
  }

  inFlightTokenPromise = (async () => {
    try {
      const tenantId = (process.env.GRAPH_TENANT_ID || process.env.AZURE_AD_TENANT_ID || "").trim();
      const clientId = (process.env.GRAPH_CLIENT_ID || process.env.AZURE_AD_CLIENT_ID || "").trim();
      const clientSecret = (
        process.env.GRAPH_CLIENT_SECRET ||
        process.env.AZURE_AD_CLIENT_SECRET ||
        ""
      ).trim();

      if (!tenantId || !clientId || !clientSecret) {
        console.warn(
          "[BusinessTripCalendar] Thiếu cấu hình Azure Graph API (GRAPH_TENANT_ID / GRAPH_CLIENT_ID / GRAPH_CLIENT_SECRET). Bỏ qua đồng bộ lịch."
        );
        return null;
      }

      const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;
      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        scope: "https://graph.microsoft.com/.default",
        grant_type: "client_credentials",
      });

      const response = await fetch(tokenUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        console.warn(
          `[BusinessTripCalendar] Không thể lấy Azure Graph token (HTTP ${response.status}): ${errText}`
        );
        return null;
      }

      const data = (await response.json()) as { access_token?: string; expires_in?: number };
      if (!data.access_token) {
        console.warn("[BusinessTripCalendar] Phản hồi Azure AD không chứa access_token.");
        return null;
      }

      const expiresInSec = typeof data.expires_in === "number" ? data.expires_in : 3599;
      cachedToken = {
        accessToken: data.access_token,
        expiresAt: Date.now() + Math.max(60, expiresInSec - 60) * 1000,
      };

      return cachedToken.accessToken;
    } finally {
      inFlightTokenPromise = null;
    }
  })();

  return inFlightTokenPromise;
}

/**
 * Xây dựng dữ liệu sự kiện lịch Outlook từ thông tin chuyến công tác.
 * Tiêu đề chuẩn: [Công tác] {Mục đích} - {Điểm đến}
 * Trạng thái hiển thị: showAs = "oof" (Out of Office)
 */
export function buildCalendarEventPayload(trip: {
  code: string;
  title: string;
  purpose: string | null;
  requester?: { name: string; email: string } | null;
  participants: Array<{ fullName: string; businessEmail: string }>;
  itineraries: Array<{
    fromLocation: string;
    toLocation: string;
    departureTime: Date;
    provisionalDepartureTime?: Date | null;
    isReturnTrip: boolean;
    flightNumber?: string | null;
    provisionalFlightNumber?: string | null;
  }>;
  stays: Array<{
    location: string;
    checkInDate: Date;
    checkOutDate: Date;
    hotelName?: string | null;
  }>;
}) {
  const purposeText = (trip.purpose || trip.title || trip.code).trim();

  const outboundDestinations = Array.from(
    new Set(
      trip.itineraries
        .filter((it) => !it.isReturnTrip && it.toLocation?.trim())
        .map((it) => it.toLocation.trim())
    )
  );
  const allDestinations =
    outboundDestinations.length > 0
      ? outboundDestinations
      : Array.from(
          new Set(
            [
              ...trip.itineraries.map((it) => it.toLocation?.trim()),
              ...trip.stays.map((st) => st.location?.trim()),
            ].filter(Boolean) as string[]
          )
        );

  const destinationText = allDestinations.length > 0 ? allDestinations.join(", ") : "Điểm đến công tác";
  const subject = `[Công tác] ${purposeText} - ${destinationText}`;

  // Tính thời gian bắt đầu và kết thúc từ lịch trình bay & lưu trú
  const timestamps: number[] = [];
  for (const it of trip.itineraries) {
    const dep = it.departureTime ? new Date(it.departureTime).getTime() : NaN;
    if (!isNaN(dep)) timestamps.push(dep);
  }
  for (const st of trip.stays) {
    const ci = st.checkInDate ? new Date(st.checkInDate).getTime() : NaN;
    const co = st.checkOutDate ? new Date(st.checkOutDate).getTime() : NaN;
    if (!isNaN(ci)) timestamps.push(ci);
    if (!isNaN(co)) timestamps.push(co);
  }

  const now = Date.now();
  const minTime = timestamps.length > 0 ? Math.min(...timestamps) : now;
  const maxTime = timestamps.length > 0 ? Math.max(...timestamps) : now + 4 * 60 * 60 * 1000;

  const startDate = new Date(minTime);
  // Đảm bảo thời gian kết thúc tối thiểu sau thời gian bắt đầu 2 tiếng (thời lượng chuyến bay/công tác)
  const endDate = new Date(Math.max(maxTime + 2 * 60 * 60 * 1000, minTime + 2 * 60 * 60 * 1000));

  const devMode = isBtCalendarDevSafetyMode();
  const targetMailbox = devMode
    ? DEV_SAFE_CALENDAR_EMAIL
    : (trip.requester?.email || process.env.GRAPH_USER_EMAIL || DEV_SAFE_CALENDAR_EMAIL).trim();

  const attendeeList = devMode
    ? [
        {
          emailAddress: {
            address: DEV_SAFE_CALENDAR_EMAIL,
            name: trip.requester?.name || "Thanh DND (Dev Calendar)",
          },
          type: "required" as const,
        },
      ]
    : Array.from(
        new Set(
          [
            trip.requester?.email,
            ...trip.participants.map((p) => p.businessEmail),
          ]
            .map((e) => (e || "").trim().toLowerCase())
            .filter(Boolean)
        )
      ).map((email) => ({
        emailAddress: { address: email },
        type: "required" as const,
      }));

  const itineraryHtml =
    trip.itineraries.length > 0
      ? `<ul>${trip.itineraries
          .map(
            (it) =>
              `<li><b>${escHtml(it.fromLocation)} → ${escHtml(it.toLocation)}</b> (${escHtml(
                new Date(it.departureTime).toLocaleString("vi-VN")
              )})${
                it.flightNumber || it.provisionalFlightNumber
                  ? ` - Chuyến bay: ${escHtml(it.flightNumber || it.provisionalFlightNumber)}`
                  : ""
              }</li>`
          )
          .join("")}</ul>`
      : "<p>Chưa có chi tiết chặng bay</p>";

  const bodyHtml = `
    <div>
      <p><b>Mã chuyến công tác:</b> ${escHtml(trip.code)}</p>
      <p><b>Tiêu đề:</b> ${escHtml(trip.title)}</p>
      <p><b>Mục đích:</b> ${escHtml(purposeText)}</p>
      <p><b>Điểm đến:</b> ${escHtml(destinationText)}</p>
      <p><b>Lịch trình:</b></p>
      ${itineraryHtml}
    </div>
  `.trim();

  return {
    targetMailbox,
    eventPayload: {
      subject,
      showAs: "oof",
      start: {
        dateTime: startDate.toISOString(),
        timeZone: "UTC",
      },
      end: {
        dateTime: endDate.toISOString(),
        timeZone: "UTC",
      },
      location: {
        displayName: destinationText,
      },
      body: {
        contentType: "HTML",
        content: bodyHtml,
      },
      attendees: attendeeList,
    },
  };
}

/**
 * 1. Tạo sự kiện Lịch công tác trên Microsoft Outlook Calendar khi đơn được duyệt cấp cuối.
 * Lưu calendarEventId vào BusinessTripRequest nếu thành công.
 */
export async function syncBusinessTripCalendarOnApproved(tripId: string): Promise<string | null> {
  try {
    const trip = await prisma.businessTripRequest.findUnique({
      where: { id: tripId },
      include: {
        requester: { select: { id: true, name: true, email: true } },
        participants: { select: { fullName: true, businessEmail: true } },
        itineraries: { orderBy: { departureTime: "asc" } },
        stays: { orderBy: { checkInDate: "asc" } },
      },
    });

    if (!trip) {
      return null;
    }

    const token = await getGraphAccessToken();
    if (!token) {
      return null;
    }

    const { targetMailbox, eventPayload } = buildCalendarEventPayload(trip);
    console.log(`[BusinessTripCalendar] Gửi payload tạo sự kiện Outlook tới mailbox: ${targetMailbox}`);
    console.log(`[BusinessTripCalendar] Payload POST:`, JSON.stringify(eventPayload, null, 2));
    const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(targetMailbox)}/events`;

    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(eventPayload),
      signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      console.warn(
        `[BusinessTripCalendar] Bỏ qua tạo lịch Outlook cho đơn ${trip.code} trên ${targetMailbox} (HTTP ${response.status} - có thể thiếu quyền Calendars.ReadWrite): ${errText}`
      );
      logger.warn(
        { tripId, tripCode: trip.code, status: response.status, targetMailbox },
        "Không thể tạo sự kiện lịch Outlook cho Business Trip"
      );
      return null;
    }

    const created = (await response.json()) as { id?: string };
    if (!created.id) {
      return null;
    }

    await prisma.businessTripRequest.update({
      where: { id: tripId },
      data: { calendarEventId: created.id },
    });

    logger.info(
      { tripId, tripCode: trip.code, calendarEventId: created.id, targetMailbox },
      "Đã đồng bộ lịch Outlook (OOF) cho chuyến công tác"
    );

    return created.id;
  } catch (err) {
    console.warn(
      `[BusinessTripCalendar] Lỗi ngoại lệ khi tạo lịch Outlook cho tripId=${tripId} (bỏ qua an toàn):`,
      err
    );
    logger.warn({ err, tripId }, "Lỗi ngoại lệ khi tạo lịch Outlook cho Business Trip");
    return null;
  }
}

/**
 * 2. Cập nhật lại sự kiện Lịch công tác khi Đổi ngày giờ bay / Lịch trình (RESCHEDULE / UPDATE_SCHEDULE).
 */
export async function syncBusinessTripCalendarOnReschedule(tripId: string): Promise<boolean> {
  try {
    const trip = await prisma.businessTripRequest.findUnique({
      where: { id: tripId },
      include: {
        requester: { select: { id: true, name: true, email: true } },
        participants: { select: { fullName: true, businessEmail: true } },
        itineraries: { orderBy: { departureTime: "asc" } },
        stays: { orderBy: { checkInDate: "asc" } },
      },
    });

    if (!trip) {
      return false;
    }

    // Nếu trước đó chưa có calendarEventId thì thử tạo mới luôn
    if (!trip.calendarEventId) {
      const createdId = await syncBusinessTripCalendarOnApproved(tripId);
      return Boolean(createdId);
    }

    const token = await getGraphAccessToken();
    if (!token) {
      return false;
    }

    const { targetMailbox, eventPayload } = buildCalendarEventPayload(trip);
    console.log(`[BusinessTripCalendar] Gửi payload PATCH cập nhật sự kiện Outlook (EventID: ${trip.calendarEventId})`);
    console.log(`[BusinessTripCalendar] Payload PATCH:`, JSON.stringify(eventPayload, null, 2));
    const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(
      targetMailbox
    )}/events/${encodeURIComponent(trip.calendarEventId)}`;

    const response = await fetch(url, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(eventPayload),
      signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      console.warn(
        `[BusinessTripCalendar] Bỏ qua cập nhật lịch Outlook cho đơn ${trip.code} (HTTP ${response.status} - có thể thiếu quyền Calendars.ReadWrite): ${errText}`
      );
      logger.warn(
        { tripId, tripCode: trip.code, status: response.status, targetMailbox },
        "Không thể cập nhật sự kiện lịch Outlook cho Business Trip"
      );
      return false;
    }

    logger.info(
      { tripId, tripCode: trip.code, calendarEventId: trip.calendarEventId, targetMailbox },
      "Đã cập nhật lịch Outlook (OOF) sau khi đổi lịch trình công tác"
    );
    return true;
  } catch (err) {
    console.warn(
      `[BusinessTripCalendar] Lỗi ngoại lệ khi cập nhật lịch Outlook cho tripId=${tripId} (bỏ qua an toàn):`,
      err
    );
    logger.warn({ err, tripId }, "Lỗi ngoại lệ khi cập nhật lịch Outlook cho Business Trip");
    return false;
  }
}

/**
 * 3. Xóa sự kiện Lịch công tác trên Microsoft Outlook Calendar khi đơn bị Hủy (CANCELLED).
 */
export async function syncBusinessTripCalendarOnCancelled(
  tripId: string,
  existingCalendarEventId?: string | null
): Promise<boolean> {
  try {
    const trip = await prisma.businessTripRequest.findUnique({
      where: { id: tripId },
      include: {
        requester: { select: { id: true, name: true, email: true } },
      },
    });

    const eventId = existingCalendarEventId ?? trip?.calendarEventId;
    if (!eventId) {
      return false;
    }

    const token = await getGraphAccessToken();
    if (!token) {
      return false;
    }

    const devMode = isBtCalendarDevSafetyMode();
    const targetMailbox = devMode
      ? DEV_SAFE_CALENDAR_EMAIL
      : (trip?.requester?.email || process.env.GRAPH_USER_EMAIL || DEV_SAFE_CALENDAR_EMAIL).trim();

    const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(
      targetMailbox
    )}/events/${encodeURIComponent(eventId)}`;
    console.log(`[BusinessTripCalendar] Gửi lệnh DELETE xóa sự kiện Outlook (EventID: ${eventId}) trên mailbox: ${targetMailbox}`);

    const response = await fetch(url, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
    });

    if (!response.ok && response.status !== 404) {
      const errText = await response.text().catch(() => "");
      console.warn(
        `[BusinessTripCalendar] Bỏ qua xóa lịch Outlook cho đơn ${trip?.code || tripId} (HTTP ${response.status} - có thể thiếu quyền Calendars.ReadWrite): ${errText}`
      );
      logger.warn(
        { tripId, status: response.status, targetMailbox, eventId },
        "Không thể xóa sự kiện lịch Outlook cho Business Trip"
      );
      return false;
    }

    if (trip?.calendarEventId) {
      await prisma.businessTripRequest.update({
        where: { id: tripId },
        data: { calendarEventId: null },
      });
    }

    logger.info(
      { tripId, calendarEventId: eventId, targetMailbox },
      "Đã xóa sự kiện lịch Outlook của chuyến công tác đã hủy"
    );
    return true;
  } catch (err) {
    console.warn(
      `[BusinessTripCalendar] Lỗi ngoại lệ khi xóa lịch Outlook cho tripId=${tripId} (bỏ qua an toàn):`,
      err
    );
    logger.warn({ err, tripId }, "Lỗi ngoại lệ khi xóa lịch Outlook cho Business Trip");
    return false;
  }
}

