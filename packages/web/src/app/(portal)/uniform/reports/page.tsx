import { redirect } from "next/navigation";

/** Báo cáo đồng phục đã gộp vào trang Kho & báo cáo (20/10/2026) — giữ link cũ / link trong email. */
export default function UniformReportsRedirect() {
  redirect("/uniform/stock?tab=issuance");
}
