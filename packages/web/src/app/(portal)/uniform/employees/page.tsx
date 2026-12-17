/**
 * Trang "Tra cứu định mức" đã gộp vào KHUNG CHI TIẾT của danh sách yêu cầu
 * (hồ sơ người nhận: định mức, đã cấp, lịch sử mọi năm, nút tạo yêu cầu cấp tiếp).
 * Tra một người chưa có yêu cầu nào: ô tìm ở trang "Tạo yêu cầu" hiện đủ hồ sơ.
 * Giữ đường dẫn này để link cũ không vỡ — tự chuyển về danh sách.
 */
import { redirect } from "next/navigation";

export default function UniformEmployeeLookupRedirect() {
  redirect("/uniform");
}
