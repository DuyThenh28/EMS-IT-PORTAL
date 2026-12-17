const AI_BASE = process.env.AI_API_BASE_URL;
const AI_KEY = process.env.AI_API_KEY;
const AI_MODEL = process.env.AI_MODEL ?? "claude-haiku-4-5-20251001";

const CATEGORY_VALUES = ["Hardware", "WorkDay", "Application", "Connection", "Office Software", "User account & Group", "License", "Others"] as const;
type Category = typeof CATEGORY_VALUES[number];

const CATALOG_SLUGS = [
  "create-account", "unlock-account", "lock-account", "delete-account", "modify-account",
  "reset-password", "create-group-email", "modify-group-email", "delete-group-email",
  "employee-onboarding", "employee-offboarding", "account-other",
  "install-software", "uninstall-software", "software-troubleshooting", "install-os", "software-other",
  "computer-issue", "printer-issue", "phone-issue", "other-equipment", "device-assignment", "hardware-other",
  "company-data", "internet-connection", "vpn-connection", "connection-other",
  "app-access-control", "app-troubleshooting", "app-other",
  "other",
] as const;

export interface AiRequestMeta {
  title: string;
  category: Category;
  catalogSlug: string | null;
}

const CATALOG_PROMPT = `Bạn là trợ lý IT helpdesk Coteccons. Phân tích mô tả vấn đề và trả về JSON hợp lệ với 3 trường:
- "title": tiêu đề ngắn gọn tiếng Việt, tối đa 15 từ, không dấu chấm cuối, không ngoặc kép
- "category": một trong: Hardware, WorkDay, Application, Connection, Office Software, User account & Group, License, Others
- "catalogSlug": slug của dịch vụ phù hợp nhất từ Service Catalog, hoặc null nếu không khớp

Danh sách Service Catalog (slug | tên | từ khóa):
- create-account | Tạo tài khoản | tạo mới user, email, VPN, printing account
- unlock-account | Mở khóa tài khoản | unlock, bị khóa, locked out, nhập sai mật khẩu
- lock-account | Khóa tài khoản | disable, vô hiệu hóa tài khoản
- delete-account | Xóa tài khoản | xóa user, nghỉ việc, thu hồi
- modify-account | Sửa đổi tài khoản | đổi tên, chuyển phòng, cập nhật thông tin
- reset-password | Đặt lại mật khẩu | quên mật khẩu, reset, đổi pass, hết hạn
- create-group-email | Tạo email nhóm | tạo distribution list, function email
- modify-group-email | Sửa email nhóm | thêm/xóa thành viên nhóm email
- delete-group-email | Xóa email nhóm | hủy email nhóm
- employee-onboarding | Onboarding nhân viên mới | nhân viên mới, cấp tài khoản đầy đủ
- employee-offboarding | Offboarding nhân viên nghỉ | nghỉ việc, thu hồi toàn bộ
- account-other | Tài khoản khác | yêu cầu tài khoản khác
- install-software | Cài đặt phần mềm | cài Office, Edge, Unikey, Adobe, 7-Zip, VPN Client, SAP
- uninstall-software | Gỡ phần mềm | gỡ bỏ, uninstall
- software-troubleshooting | Sự cố phần mềm | lỗi phần mềm, crash, không mở được, chạy chậm
- install-os | Cài hệ điều hành | cài Windows, MacOS, Ubuntu, Linux, format máy
- software-other | Phần mềm khác | yêu cầu phần mềm khác
- computer-issue | Sự cố máy tính | PC/laptop lỗi, hỏng màn hình, không khởi động, chạy chậm
- printer-issue | Sự cố máy in | máy in lỗi, kẹt giấy, không in được
- phone-issue | Sự cố điện thoại bàn | desk phone, không nghe/gọi được
- other-equipment | Thiết bị IT khác | scanner, projector, chuột, bàn phím, webcam, headset
- device-assignment | Cấp phát thiết bị | cấp máy mới, thay thế thiết bị
- hardware-other | Phần cứng khác | yêu cầu phần cứng khác
- company-data | Truy cập dữ liệu | file server, shared drive, NAS, quyền truy cập dữ liệu
- internet-connection | Kết nối Internet | wifi, LAN, không vào mạng được
- vpn-connection | Kết nối VPN | VPN lỗi, không kết nối VPN, VPN chậm
- connection-other | Kết nối khác | yêu cầu kết nối khác
- app-access-control | Quyền ứng dụng | cấp/sửa quyền Bravo, CEMS, HRM, HRIS, SharePoint, myCoteccons, Safety Board, Weekly Report, Business Trip, Car/Room Booking
- app-troubleshooting | Sự cố ứng dụng | lỗi ứng dụng nội bộ, không đăng nhập được app, SharePoint chậm
- app-other | Ứng dụng khác | yêu cầu ứng dụng khác
- other | Yêu cầu khác | không thuộc danh mục nào

Ví dụ: {"title":"Không kết nối được WiFi văn phòng","category":"NETWORK","catalogSlug":"internet-connection"}

Chỉ trả về JSON, không thêm bất kỳ văn bản nào khác.`;

export async function generateRequestMeta(description: string): Promise<AiRequestMeta> {
  if (!AI_BASE || !AI_KEY) throw new Error("AI not configured");

  const res = await fetch(`${AI_BASE}/chat/completions`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${AI_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: AI_MODEL,
      max_tokens: 150,
      messages: [
        { role: "system", content: CATALOG_PROMPT },
        { role: "user", content: description.slice(0, 800) },
      ],
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) throw new Error(`AI HTTP ${res.status}`);

  const text = await res.text();
  const firstLine = text.split("\n").find(l => l.trim().startsWith("{")) ?? text;
  let data: { choices?: { message?: { content?: string } }[] };
  try {
    data = JSON.parse(firstLine);
  } catch {
    throw new Error(`AI response parse error: ${text.slice(0, 200)}`);
  }
  const raw = (data.choices?.[0]?.message?.content ?? "").trim();

  const jsonStr = raw.match(/\{[\s\S]*?\}/)?.[0] ?? "{}";
  let parsed: { title?: string; category?: string; catalogSlug?: string };
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    parsed = {};
  }

  const title = (parsed.title ?? "").trim().slice(0, 200);
  const category = CATEGORY_VALUES.includes(parsed.category as Category)
    ? (parsed.category as Category)
    : "Others";
  const catalogSlug = CATALOG_SLUGS.includes(parsed.catalogSlug as typeof CATALOG_SLUGS[number])
    ? parsed.catalogSlug!
    : null;

  return { title, category, catalogSlug };
}
