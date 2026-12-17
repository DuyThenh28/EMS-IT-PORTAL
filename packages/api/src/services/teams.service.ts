import crypto from "crypto";
import { AppError } from "../lib/app-error";
import { logger } from "../lib/logger";
import { getAppOnlyToken } from "./graph.service";

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

export class TeamsService {
  // In-memory cache to reduce Microsoft Graph API calls and avoid rate-limits
  private userIdCache = new Map<string, string>();
  private chatIdCache = new Map<string, string>();

  /**
   * Resolve user email or UPN to Microsoft Azure AD / Entra ID Object ID.
   * Endpoint: GET /v1.0/users/{email} or query filter.
   */
  async getUserIdByEmail(email: string): Promise<string> {
    const normalizedEmail = email.trim().toLowerCase();
    if (this.userIdCache.has(normalizedEmail)) {
      return this.userIdCache.get(normalizedEmail)!;
    }

    const token = await getAppOnlyToken();

    try {
      // 1. Direct lookup by userPrincipalName or primary email
      const directUrl = `${GRAPH_BASE}/users/${encodeURIComponent(normalizedEmail)}?$select=id,mail,userPrincipalName,displayName`;
      const res = await fetch(directUrl, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });

      if (res.ok) {
        const data = (await res.json()) as { id?: string };
        if (data.id) {
          this.userIdCache.set(normalizedEmail, data.id);
          logger.debug({ email: normalizedEmail, userId: data.id }, "[TeamsService] Resolved userId via direct lookup");
          return data.id;
        }
      }

      // 2. Fallback query with filter if direct lookup returned 404
      const filterUrl = `${GRAPH_BASE}/users?$filter=mail eq '${normalizedEmail}' or userPrincipalName eq '${normalizedEmail}'&$select=id,mail,userPrincipalName`;
      const filterRes = await fetch(filterUrl, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      });

      if (filterRes.ok) {
        const filterData = (await filterRes.json()) as { value?: Array<{ id: string }> };
        if (filterData.value && filterData.value.length > 0 && filterData.value[0]?.id) {
          const userId = filterData.value[0].id;
          this.userIdCache.set(normalizedEmail, userId);
          logger.debug({ email: normalizedEmail, userId }, "[TeamsService] Resolved userId via filter lookup");
          return userId;
        }
      }

      const errText = await res.text().catch(() => "");
      logger.warn({ email: normalizedEmail, status: res.status, errText: errText.slice(0, 200) }, "[TeamsService] User not found in Entra ID");
      throw new AppError(`Không tìm thấy tài khoản Microsoft 365 cho email: ${email}`, 404);
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      logger.error({ err: err.message, email: normalizedEmail }, "[TeamsService] Exception in getUserIdByEmail");
      throw new AppError(`Lỗi khi tra cứu Microsoft User ID (${email}): ${err.message}`, 500);
    }
  }

  /**
   * Get or create a 1:1 direct chat between the system sender (Service Account) and the recipient user.
   * Endpoint: POST /v1.0/chats
   */
  async getOrCreateOneOnOneChat(recipientEmailOrId: string, senderEmailOrId?: string): Promise<string> {
    const token = await getAppOnlyToken();

    // 1. Resolve recipient user ID
    let recipientUserId = recipientEmailOrId.trim();
    if (recipientUserId.includes("@")) {
      recipientUserId = await this.getUserIdByEmail(recipientUserId);
    }

    // 2. Resolve sender user ID
    let senderUserId = senderEmailOrId?.trim();
    if (!senderUserId) {
      const senderEmail = process.env.GRAPH_USER_EMAIL || process.env.SMTP_USER || "app.notification@coteccons.vn";
      senderUserId = await this.getUserIdByEmail(senderEmail);
    } else if (senderUserId.includes("@")) {
      senderUserId = await this.getUserIdByEmail(senderUserId);
    }

    // Check chat cache
    const cacheKey = `${senderUserId}:${recipientUserId}`;
    if (this.chatIdCache.has(cacheKey)) {
      return this.chatIdCache.get(cacheKey)!;
    }

    try {
      const chatPayload = {
        chatType: "oneOnOne",
        members: [
          {
            "@odata.type": "#microsoft.graph.aadUserConversationMember",
            roles: ["owner"],
            "user@odata.bind": `https://graph.microsoft.com/v1.0/users('${senderUserId}')`,
          },
          {
            "@odata.type": "#microsoft.graph.aadUserConversationMember",
            roles: ["owner"],
            "user@odata.bind": `https://graph.microsoft.com/v1.0/users('${recipientUserId}')`,
          },
        ],
      };

      const res = await fetch(`${GRAPH_BASE}/chats`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(chatPayload),
      });

      const data = (await res.json()) as { id?: string; error?: any };

      if (!res.ok || !data.id) {
        logger.error({ status: res.status, err: data.error }, "[TeamsService] Failed to create or get 1:1 chat");
        throw new AppError(`Không thể tạo cuộc trò chuyện Teams 1:1: ${data.error?.message || res.statusText}`, 502);
      }

      this.chatIdCache.set(cacheKey, data.id);
      logger.info({ chatId: data.id, recipientUserId }, "[TeamsService] 1:1 chat established successfully");
      return data.id;
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      logger.error({ err: err.message, recipientUserId }, "[TeamsService] Exception creating 1:1 chat");
      throw new AppError(`Lỗi khi tạo 1:1 chat Teams: ${err.message}`, 500);
    }
  }

  /**
   * Send an Adaptive Card message to a Teams chat.
   * Endpoint: POST /v1.0/chats/{chatId}/messages
   */
  async sendAdaptiveCardMessage(
    chatId: string,
    card: Record<string, unknown>,
    summaryText?: string
  ): Promise<{ id: string; [key: string]: any }> {
    const token = await getAppOnlyToken();
    const attachmentId = crypto.randomUUID();

    const messagePayload = {
      body: {
        contentType: "html",
        content: `<attachment id="${attachmentId}"></attachment>`,
      },
      attachments: [
        {
          id: attachmentId,
          contentType: "application/vnd.microsoft.card.adaptive",
          contentUrl: null,
          content: typeof card === "string" ? card : JSON.stringify(card),
          name: summaryText || "Adaptive Card Notification",
          thumbnailUrl: null,
        },
      ],
    };

    try {
      const res = await fetch(`${GRAPH_BASE}/chats/${encodeURIComponent(chatId)}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(messagePayload),
      });

      const data = (await res.json()) as { id?: string; error?: any };

      if (!res.ok || !data.id) {
        logger.error({ status: res.status, err: data.error, chatId }, "[TeamsService] Failed to send Adaptive Card message");
        throw new AppError(`Không thể gửi tin nhắn Adaptive Card tới Teams chat: ${data.error?.message || res.statusText}`, 502);
      }

      logger.info({ messageId: data.id, chatId }, "[TeamsService] Adaptive Card message sent successfully");
      return data as { id: string };
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      logger.error({ err: err.message, chatId }, "[TeamsService] Exception sending Adaptive Card message");
      throw new AppError(`Lỗi khi gửi Adaptive Card tin nhắn Teams: ${err.message}`, 500);
    }
  }

  /**
   * High-level helper: Get User ID -> Create/Get 1:1 Chat -> Send Adaptive Card Message.
   */
  async sendDirect1On1AdaptiveCard(
    recipientEmail: string,
    card: Record<string, unknown>,
    summaryText?: string
  ): Promise<{ id: string; chatId: string }> {
    logger.info({ recipientEmail }, "[TeamsService] Preparing 1:1 Adaptive Card message");
    const recipientUserId = await this.getUserIdByEmail(recipientEmail);
    const chatId = await this.getOrCreateOneOnOneChat(recipientUserId);
    const sentMsg = await this.sendAdaptiveCardMessage(chatId, card, summaryText);
    return { id: sentMsg.id, chatId };
  }
}

export const teamsService = new TeamsService();

