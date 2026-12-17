export interface ChatMessage {
  id: string;
  sender: "user" | "bot" | "system";
  text: string;
  timestamp: string;
  requestId?: string;
  eventId?: string;
  status?: "sending" | "sent" | "error" | "delivered";
  isCommand?: boolean;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface BotConfigStatus {
  n8n: {
    enabled: boolean;
    replyUrlConfigured: boolean;
    replyUrlMasked?: string | null;
  };
  teams: { enabled: boolean };
  zalo: { enabled: boolean };
}

export interface QuickPrompt {
  id: string;
  category: "hardware" | "account" | "software" | "network" | "command";
  title: string;
  prompt: string;
  description?: string;
  iconName?: string;
}

export const BOT_COMMANDS = [
  { command: "/help", label: "/help", description: "Xem tất cả lệnh hỗ trợ của n8n Bot" },
  { command: "/status", label: "/status", description: "Trạng thái yêu cầu gần nhất" },
  { command: "/list", label: "/list", description: "Danh sách yêu cầu IT đang mở" },
  { command: "/detail ", label: "/detail <mã>", description: "Xem chi tiết yêu cầu & tiến độ" },
  { command: "/cancel ", label: "/cancel <mã>", description: "Hủy yêu cầu IT" },
  { command: "/reopen ", label: "/reopen <mã>", description: "Mở lại yêu cầu đã hoàn tất" },
  { command: "/rate ", label: "/rate <mã> <1-5>", description: "Đánh giá chất lượng dịch vụ" },
];

export const QUICK_PROMPTS: QuickPrompt[] = [
  {
    id: "p1",
    category: "hardware",
    title: "Sự cố Máy tính / Màn hình",
    prompt: "Máy tính bàn của tôi không lên màn hình và phát tiếng bíp liên tục.",
    description: "Tạo ticket sự cố thiết bị phần cứng",
  },
  {
    id: "p2",
    category: "network",
    title: "Lỗi Kết nối Wi-Fi / VPN",
    prompt: "Không kết nối được Wi-Fi nội bộ Coteccons tại tầng 5.",
    description: "Khắc phục sự cố truy cập mạng",
  },
  {
    id: "p3",
    category: "account",
    title: "Cấp tài khoản & Quyền truy cập",
    prompt: "Tôi cần cấp quyền truy cập thư mục Shared Drive dự án CTD-2026.",
    description: "Yêu cầu cấp tài khoản / quyền hệ thống",
  },
  {
    id: "p4",
    category: "software",
    title: "Cài đặt AutoCAD / Office 365",
    prompt: "Cần hỗ trợ cài đặt bản quyền AutoCAD 2024 cho máy làm việc mới.",
    description: "Đăng ký cấp phát phần mềm",
  },
  {
    id: "p5",
    category: "command",
    title: "Tra cứu danh sách yêu cầu",
    prompt: "/list",
    description: "Kiểm tra 5 ticket đang xử lý",
  },
  {
    id: "p6",
    category: "command",
    title: "Trợ giúp & Hướng dẫn lệnh",
    prompt: "/help",
    description: "Xem đầy đủ danh sách cú pháp bot",
  },
];

export async function sendWebChatMessage(text: string, conversationId?: string): Promise<{
  success: boolean;
  eventId?: string;
  requestId?: string;
  status?: string;
  error?: string;
}> {
  try {
    const res = await fetch("/api/bot/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text,
        conversationId,
      }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return {
        success: false,
        error: data.error || `Lỗi từ máy chủ (${res.status})`,
      };
    }

    const data = await res.json();
    return {
      success: true,
      eventId: data.eventId,
      requestId: data.requestId,
      status: data.status,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || "Không thể kết nối đến máy chủ bot",
    };
  }
}

export async function fetchBotConfigStatus(): Promise<BotConfigStatus | null> {
  try {
    const res = await fetch("/api/bot/config-status");
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}
