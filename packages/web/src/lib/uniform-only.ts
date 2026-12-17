/**
 * Chế độ "chỉ Đồng phục" (Thy 18/11/2026): P.HC xem bản chạy trên máy dev qua IP mạng nội bộ để chụp hình
 * hướng dẫn — chỉ hiện module Đồng phục. Bật theo TÊN MÁY truy cập, đặt lúc build:
 *   docker build --build-arg NEXT_PUBLIC_UNIFORM_ONLY_HOSTS=192.168.55.43 …
 * Không đặt (mặc định, kể cả production) ⇒ không ảnh hưởng gì. Vào bằng localhost vẫn thấy đủ.
 */
const HOSTS = (process.env.NEXT_PUBLIC_UNIFORM_ONLY_HOSTS ?? "")
  .split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

export const UNIFORM_HOME = "/uniform/hub";

/** host có thể kèm cổng ("192.168.55.43:3003"). */
export function isUniformOnlyHost(host: string | null | undefined): boolean {
  if (!host || HOSTS.length === 0) return false;
  return HOSTS.includes(host.toLowerCase().replace(/:\d+$/, ""));
}
