/**
 * SCRIPT KIỂM THỬ TỰ ĐỘNG 10 LUỒNG EMAIL HỆ THỐNG COTECCONS EMS
 * File: packages/api/test-email-flows.ts
 * 
 * Cách chạy:
 *   cd packages/api
 *   npx tsx test-email-flows.ts
 * 
 * Hoặc từ thư mục gốc Monorepo:
 *   npx tsx packages/api/test-email-flows.ts
 */

import dotenv from "dotenv";
import path from "path";

// 1. Nạp biến môi trường từ .env.dev hoặc .env
dotenv.config({ path: path.resolve(__dirname, ".env.dev") });
dotenv.config({ path: path.resolve(__dirname, ".env") });

// Ghi đè URL về localhost:3033 để link trong email test không trỏ ra production
process.env.FRONTEND_URL = "http://localhost:3033";
process.env.WEB_URL = "http://localhost:3033";

// 2. BẮT BUỘC: Cho phép gửi email đến người nhận thật ngoài production
// (Vượt qua chốt an toàn mail-safety để không bị chuyển hướng về admin@coteccons.vn)
process.env.MAIL_ALLOW_REAL_RECIPIENTS = "1";

import {
  generateBookingEmailTemplate,
  BookingEmailTemplateData,
} from "./src/lib/mailer";
import { smtpTransporter } from "./src/services/assetEmail";

// 3. Cấu hình Email người nhận (BẮT BUỘC GẮN CỨNG TO VÀ CC)
const TARGET_TO = "thanhdnd@coteccons.vn";
const TARGET_CC = "minhnn@coteccons.vn";
const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3033").replace(/\/$/, "");

// Hàm dừng nghỉ giữa các lần gửi để tránh Office 365 rate-limit
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// 4. MOCK DATA GỐC ("NHƯ REAL")
const baseTicketData: BookingEmailTemplateData = {
  bookingId: "BK-20261009-8899",
  title: "Họp giao ban dự án",
  roomName: "Phòng họp - Tầng 12A",
  description: "Rà soát tiến độ thi công tuần và xử lý các vướng mắc kỹ thuật tại công trường.",
  startTime: new Date(new Date().setHours(14, 0, 0, 0)),
  endTime: new Date(new Date().setHours(15, 0, 0, 0)),
  organizerName: "Đoàn Nhật Thành (Ban Quản lý Dự án)",
  organizerEmail: TARGET_TO,
};

// 5. DANH SÁCH 10 KỊCH BẢN LUỒNG MAIL DỰA TRÊN baseTicketData
interface FlowConfig {
  id: number;
  flowName: string;
  subject: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | string;
  reason?: string;
  overrideData: Partial<BookingEmailTemplateData>;
}

const FLOWS: FlowConfig[] = [
  // ─── Luồng 1: Chờ phê duyệt ────────────────────────────────────────────────
  {
    id: 1,
    flowName: "Chờ duyệt (PENDING) - Gửi thông báo đến Quản trị viên phòng họp",
    subject: `[EMS] Yêu cầu duyệt phòng: ${baseTicketData.title}`,
    status: "PENDING",
    overrideData: {
      bookingId: "BK-20261009-01-PENDING",
      description: `${baseTicketData.description}\n\n[Ghi chú]: Yêu cầu phòng có máy chiếu độ phân giải cao và micro họp trực tuyến. Đang chờ Admin xem xét.`,
    },
  },

  // ─── Luồng 2: Đã phê duyệt ─────────────────────────────────────────────────
  {
    id: 2,
    flowName: "Đã duyệt (APPROVED) - Xác nhận đặt phòng thành công chuẩn",
    subject: `[EMS] Đặt phòng thành công: ${baseTicketData.title}`,
    status: "APPROVED",
    overrideData: {
      bookingId: "BK-20261009-02-APPROVED",
      description: `${baseTicketData.description}\n\n[Trạng thái]: Lượt đặt phòng đã được phê duyệt chính thức. Vui lòng có mặt đúng giờ.`,
    },
  },

  // ─── Luồng 3: Từ chối đặt phòng ───────────────────────────────────────────
  {
    id: 3,
    flowName: "Từ chối (REJECTED) - Kèm box đỏ lý do từ chối",
    subject: `[EMS] Từ chối đặt phòng: ${baseTicketData.title}`,
    status: "REJECTED",
    reason: "Phòng họp Tầng 12A đang bảo trì hệ thống điều hòa trung tâm từ 13:00 - 16:30. Kính đề nghị Quý đồng nghiệp chọn phòng họp khác tại Tầng 2.",
    overrideData: {
      bookingId: "BK-20261009-03-REJECTED",
    },
  },

  // ─── Luồng 4: Hủy phòng ────────────────────────────────────────────────────
  {
    id: 4,
    flowName: "Hủy phòng (CANCELLED) - Kèm box đỏ lý do hủy lịch",
    subject: `[EMS] Đã hủy đặt phòng: ${baseTicketData.title}`,
    status: "CANCELLED",
    reason: "Đối tác và Tư vấn giám sát dời lịch khảo sát thực địa sang thứ Năm tuần sau theo thông báo số 88/TB-BCH.",
    overrideData: {
      bookingId: "BK-20261009-04-CANCELLED",
    },
  },

  // ─── Luồng 5: Có yêu cầu Teabreak ──────────────────────────────────────────
  {
    id: 5,
    flowName: "Yêu cầu Teabreak (TEABREAK) - Kèm suất ăn nhẹ & dự toán chi phí",
    subject: `[EMS] Đặt phòng thành công (Có Tea Break): ${baseTicketData.title}`,
    status: "APPROVED",
    overrideData: {
      bookingId: "BK-20261009-05-TEABREAK",
      description: `${baseTicketData.description}\n\n[YÊU CẦU ĐẶC BIỆT]: Có sử dụng Tea Break.\n- Số lượng: 12 người tham dự\n- Thực đơn: Cà phê pha máy, Trà lài, Bánh mặn Mini, Bánh ngọt và Trái cây tươi\n- Định mức kinh phí: 50.000 VNĐ / người (Tổng dự toán tạm tính: 600.000 VNĐ).`,
    },
  },

  // ─── Luồng 6: Phòng VIP ───────────────────────────────────────────────────
  {
    id: 6,
    flowName: "Phòng VIP (VIP ROOM) - Đặt phòng họp Hội đồng Quản trị Tầng 3",
    subject: `[EMS] Yêu cầu duyệt phòng VIP: Họp Chiến lược Ban Điều Hành Coteccons`,
    status: "PENDING",
    overrideData: {
      bookingId: "BK-20261009-06-VIP",
      title: "Họp Chiến lược Ban Điều Hành Coteccons",
      roomName: "Boardroom VIP - Tầng 3 (room-boardroom-vip-03)",
      description: "Cuộc họp cùng Ban Tổng Giám Đốc và các Giám đốc Khối. Yêu cầu chuẩn bị màn hình LED lớn, hệ thống âm thanh Polycom và bảng ký biên bản.",
      organizerName: "Ban Thư ký HĐQT Coteccons",
    },
  },

  // ─── Luồng 7: Họp xuyên trưa ──────────────────────────────────────────────
  {
    id: 7,
    flowName: "Họp xuyên trưa (LUNCH BREAK) - Khung giờ 11:30 - 13:30",
    subject: `[EMS] Xác nhận đặt phòng (Họp xuyên trưa): ${baseTicketData.title}`,
    status: "APPROVED",
    overrideData: {
      bookingId: "BK-20261009-07-LUNCH",
      startTime: new Date(new Date().setHours(11, 30, 0, 0)),
      endTime: new Date(new Date().setHours(13, 30, 0, 0)),
      description: `[Cuộc họp diễn ra xuyên trưa (12:00 - 13:00)]\n${baseTicketData.description}\nHạn nộp hồ sơ thầu trước 14:00. Ban Hậu cần đã chuẩn bị cơm trưa hộp tại phòng họp cho các thành viên.`,
    },
  },

  // ─── Luồng 8: Cuộc họp trực tuyến Teams ────────────────────────────────────
  {
    id: 8,
    flowName: "Họp trực tuyến (TEAMS MEETING) - Nhúng link Microsoft Teams",
    subject: `[EMS] Xác nhận đặt phòng trực tuyến Teams: ${baseTicketData.title}`,
    status: "APPROVED",
    overrideData: {
      bookingId: "BK-20261009-08-TEAMS",
      roomName: "Phòng họp Hybrid - Tầng 4",
      description: `${baseTicketData.description}\n\nCuộc họp kết nối trực tiếp tại Văn phòng Tổng và trực tuyến với tất cả các Ban Chỉ huy công trường qua MS Teams.\n👉 Link tham gia họp trực tuyến: https://teams.microsoft.com/l/meetup-join/19%3ameeting_coteccons_ems_hybrid%40thread.v2/0`,
    },
  },

  // ─── Luồng 9: Thay đổi / dời lịch họp ─────────────────────────────────────
  {
    id: 9,
    flowName: "Cập nhật dời lịch (RESCHEDULE) - Thay đổi thời gian & chuyển phòng",
    subject: `[EMS] Cập nhật thay đổi lịch họp: ${baseTicketData.title}`,
    status: "APPROVED",
    overrideData: {
      bookingId: "BK-20261009-09-UPDATE",
      roomName: "Hội trường Lớn Coteccons - Tầng 2",
      startTime: new Date(new Date().setHours(15, 30, 0, 0)),
      endTime: new Date(new Date().setHours(17, 0, 0, 0)),
      description: `[THÔNG BÁO CẬP NHẬT LỊCH HỌP]:\n- Giờ họp dời từ 14:00 sang 15:30 cùng ngày.\n- Địa điểm dời sang Hội trường Lớn Tầng 2 do số lượng kỹ sư tham dự tăng lên 45 người.`,
    },
  },

  // ─── Luồng 10: Nhắc nhở trước 15 phút ─────────────────────────────────────
  {
    id: 10,
    flowName: "Nhắc lịch họp (REMINDER) - Cuộc họp bắt đầu sau 15 phút",
    subject: `[EMS] Nhắc lịch họp (Sắp bắt đầu sau 15 phút): ${baseTicketData.title}`,
    status: "APPROVED",
    overrideData: {
      bookingId: "BK-20261009-10-REMIND",
      startTime: new Date(Date.now() + 15 * 60 * 1000), // Bắt đầu sau 15 phút
      endTime: new Date(Date.now() + 75 * 60 * 1000),
      description: `Nhắc nhở tự động: Cuộc họp của bạn sẽ bắt đầu trong vòng 15 phút tới tại Phòng họp - Tầng 12A. Vui lòng có mặt đúng giờ để quét mã QR check-in tại cửa phòng.`,
    },
  },
];

// 6. HÀM THỰC THI KIỂM THỬ TUẦN TỰ 10 LUỒNG
export async function runMailTests() {
  console.log("================================================================================");
  console.log("🚀 BẮT ĐẦU KIỂM THỬ TỰ ĐỘNG 10 LUỒNG MAIL HỆ THỐNG COTECCONS EMS");
  console.log("================================================================================");
  console.log(`📧 Người nhận chính (To): ${TARGET_TO}`);
  console.log(`📋 Đồng gửi (CC)        : ${TARGET_CC}`);
  console.log(`🌐 Frontend Portal URL  : ${FRONTEND_URL}`);
  console.log(`🔒 Mail Safety Bypass   : Bật gửi thật (MAIL_ALLOW_REAL_RECIPIENTS = 1)`);
  console.log("================================================================================\n");

  const reportList: Array<{
    id: number;
    flow: string;
    status: string;
    success: boolean;
    buttonUrl: string;
    error?: string;
  }> = [];

  for (const flow of FLOWS) {
    // Ghép dữ liệu mock data kịch bản dựa trên baseTicketData
    const ticketData: BookingEmailTemplateData = {
      ...baseTicketData,
      ...flow.overrideData,
    };

    console.log(`--------------------------------------------------------------------------------`);
    console.log(`▶ Đang gửi [Luồng ${flow.id}/10]: ${flow.flowName}`);
    console.log(`  • ID lượt đặt : ${ticketData.bookingId}`);
    console.log(`  • Trạng thái  : ${flow.status}`);
    console.log(`  • Tiêu đề mail: ${flow.subject}`);

    try {
      // Sinh HTML template chuẩn Coteccons EMS (Header xanh #16315E, Logo khung trắng, chữ COTECCONS EMS Cyan)
      const htmlContent = generateBookingEmailTemplate(ticketData, flow.status, flow.reason);

      // Kiểm tra URL sinh ra trong nút bấm "Xem chi tiết lịch đặt phòng" (?id=...)
      const identifier = ticketData.ticketCode || ticketData.bookingId || ticketData.id || "";
      const expectedButtonUrl = `${FRONTEND_URL}/booking/requests?id=${encodeURIComponent(identifier)}`;
      const isUrlValid = htmlContent.includes(expectedButtonUrl);
      console.log(`  • Nút bấm URL : ${expectedButtonUrl}`);
      console.log(`  • Link check  : ${isUrlValid ? "✅ Đúng định dạng /booking/requests?id=..." : "⚠️ Cần kiểm tra lại"}`);

      // Gửi mail qua Microsoft Office 365 SMTP
      const mailOptions = {
        from: process.env.SMTP_USER || "app.notification@coteccons.vn",
        to: TARGET_TO,
        cc: TARGET_CC,
        subject: flow.subject,
        html: htmlContent,
      };

      const sendResult = await smtpTransporter.sendMail(mailOptions);
      console.log(`  • Kết quả gửi : 🟢 THÀNH CÔNG! (MessageId: ${(sendResult as any)?.messageId || "OK"})`);

      reportList.push({
        id: flow.id,
        flow: flow.flowName,
        status: flow.status,
        success: true,
        buttonUrl: expectedButtonUrl,
      });
    } catch (err: any) {
      console.error(`  • Kết quả gửi : 🔴 THẤT BẠI - ${err?.message || err}`);
      reportList.push({
        id: flow.id,
        flow: flow.flowName,
        status: flow.status,
        success: false,
        buttonUrl: `${FRONTEND_URL}/booking/requests?bookingId=${ticketData.bookingId}`,
        error: err?.message || String(err),
      });
    }

    // Delay 2 giây giữa các luồng để đảm bảo máy chủ không bị throttling
    if (flow.id < FLOWS.length) {
      console.log(`  ⏳ Đang tạm dừng 2 giây trước luồng tiếp theo...`);
      await sleep(2000);
    }
  }

  // 7. BẢNG TỔNG KẾT KẾT QUẢ
  console.log("\n================================================================================");
  console.log("📊 BẢNG TỔNG KẾT KẾT QUẢ 10 LUỒNG EMAIL EMS");
  console.log("================================================================================");
  console.table(
    reportList.map((r) => ({
      Luồng: `Luồng ${r.id}`,
      "Tên luồng kịch bản": r.flow.substring(0, 42) + "...",
      "Trạng thái": r.success ? "✅ Thành công" : "❌ Thất bại",
      "URL Xem chi tiết": r.buttonUrl,
    }))
  );

  const successCount = reportList.filter((r) => r.success).length;
  console.log(`\n🎉 KẾT QUẢ CUỐI CÙNG: ${successCount}/${reportList.length} email đã gửi thành công.`);
  console.log(`Kính mời kiểm tra hộp thư đến (Inbox) của:`);
  console.log(`  • To: ${TARGET_TO}`);
  console.log(`  • CC: ${TARGET_CC}`);
  console.log("================================================================================\n");

  try {
    smtpTransporter.close();
  } catch (_) { }
}

// Tự động chạy khi gọi trực tiếp từ command line
if (require.main === module) {
  runMailTests()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      console.error("Lỗi khi chạy runMailTests():", err);
      process.exit(1);
    });
}

