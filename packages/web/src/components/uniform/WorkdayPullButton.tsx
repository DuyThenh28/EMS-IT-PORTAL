"use client";
/**
 * "Lấy người mới từ Workday" (Thy 31/10/2026): job đã tự hỏi Workday mỗi giờ 07:00–18:00 (T2–T7), nút này cho HC /
 * Tuyển dụng khi cần gấp. Chỉ lấy người vừa được duyệt Hire, rồi gửi mail báo người phụ trách như job.
 * API: POST /api/uniform/employees/workday-pull.
 */
import { cn } from "@/lib/utils";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { useSWRConfig } from "swr";
import { Button } from "@/components/ui/Button";
import { confirmTicket } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/Toast";
import { uniformMutate } from "@/hooks/useUniform";

// uniformMutate đã bóc lớp { data } của API ⇒ kết quả là thẳng đối tượng (Thy 17/11/2026: đọc r.data làm vỡ
// "Cannot destructure property 'fetched'" dù Workday đã lấy xong).
type PullResult = { fetched: number; created: number; sent: number };

/** `compact`: màn máy tính vừa (768–1535px) chỉ hiện biểu tượng, rê chuột thấy tên — giữ thanh đầu trang một dòng (Thy 17/11/2026). */
export function WorkdayPullButton({ className, compact }: { className?: string; compact?: boolean }) {
  const { toast } = useToast();
  const { mutate } = useSWRConfig();
  const [busy, setBusy] = useState(false);

  const pull = async () => {
    const ok = await confirmTicket({
      title: "Lấy người mới từ Workday ngay?",
      body: "Hệ thống hỏi Workday những người vừa được duyệt tuyển, thêm vào danh sách cần cấp và gửi mail báo người phụ trách. Bình thường việc này tự chạy mỗi giờ từ 07:00 đến 18:00 (thứ Hai – thứ Bảy).",
      confirmLabel: "Lấy ngay",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await uniformMutate<PullResult>("/api/uniform/employees/workday-pull", {}, "POST", ok);
      const { fetched = 0, created = 0, sent = 0 } = r ?? {};
      toast(
        created > 0
          ? `Có ${created} người mới từ Workday${sent ? ` — đã gửi ${sent} mail báo` : ""}`
          : fetched > 0 ? "Không có ai mới — những người vừa tuyển đã có sẵn trên hệ thống" : "Workday chưa có ai mới được duyệt tuyển",
        "success",
      );
      await mutate((key) => typeof key === "string" && key.includes("/employees/topup"));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Không lấy được dữ liệu Workday", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button size="sm" variant="ghost" className={className} onClick={pull} disabled={busy} aria-label="Lấy người mới từ Workday"
      title={compact ? "Lấy người mới từ Workday — bình thường tự chạy mỗi giờ 07:00–18:00, thứ Hai – thứ Bảy" : "Bình thường tự chạy mỗi giờ 07:00–18:00, thứ Hai – thứ Bảy"}>
      <RefreshCw size={14} className={cn("inline", compact ? "max-md:mr-1 2xl:mr-1" : "mr-1", busy && "animate-spin")} />
      <span className="md:hidden">Lấy từ Workday</span>
      <span className={cn("max-md:hidden", compact && "md:max-2xl:hidden")}>Lấy người mới từ Workday</span>
    </Button>
  );
}
