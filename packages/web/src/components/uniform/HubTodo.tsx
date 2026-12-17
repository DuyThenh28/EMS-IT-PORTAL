"use client";
/**
 * ĐẦU TRANG "ĐỒNG PHỤC" (Thy 18/11/2026 — trang thẻ trống trải): lời chào + khung VIỆC CẦN LÀM HÔM NAY.
 * Mỗi dòng là một việc có số đếm, bấm là tới đúng chỗ làm (P.HC: mở đúng tab của khung Việc cần làm trên
 * trang Yêu cầu đồng phục onboard qua #viec-<tab>). Chỉ liệt kê việc còn tồn; hết việc ⇒ một dòng xanh.
 * Số lấy từ cùng các API trang /uniform đang dùng — không có API riêng.
 */
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import {
  useHeldItems,
  useIssueQueue,
  usePendingCancels,
  usePendingExchanges,
  usePendingFollowUps,
  usePendingHandbacks,
  useTopupCandidates,
  useUniformMe,
  useUniformRequests,
} from "@/hooks/useUniform";
import { awaitingIssue } from "@/components/uniform/HcWorkPanel";
import { cn } from "@/lib/utils";
import { SECRETARY_STATUS_TONE, STATUS_TONE, TONES } from "@/components/uniform/uniform-tones";

type Todo = { key: string; count: number; text: string; href: string; dot: string };

export function HubTodo() {
  const { data: session } = useSession();
  const { me } = useUniformMe();
  const isHc = !!me?.isHc;
  const hcHead = !!me?.isHcHead && !isHc;
  const secretary = !!me?.isSecretary && !isHc && !hcHead;
  const helper = !!me?.isSiteHelper && !secretary && !isHc && !hcHead;

  // P.HC — cùng nguồn với các tab của khung Việc cần làm ở /uniform.
  const { total: toApprove } = useUniformRequests(isHc || hcHead ? { status: "SUBMITTED", limit: 1 } : { limit: 1 });
  const { queue } = useIssueQueue(isHc);
  const { followUps } = usePendingFollowUps(isHc);
  const { exchanges } = usePendingExchanges(isHc);
  const { handbacks } = usePendingHandbacks(isHc);
  const { cancels } = usePendingCancels(isHc);
  // P.HC không có việc với đồ đang giữ (chỉ để biết, Thy 18/11/2026) ⇒ chỉ thư ký lấy.
  const { held } = useHeldItems(secretary);

  // Thư ký — người cần cấp (thử việc + vừa chính thức), yêu cầu đang vận chuyển chờ xác nhận, nháp, kế hoạch.
  const topup = secretary || helper;
  const { count: officials } = useTopupCandidates(undefined, topup);
  const { count: newHires } = useTopupCandidates(undefined, topup, "PROBATION");
  const { counts } = useUniformRequests(secretary || helper ? { limit: 1 } : { status: "SUBMITTED", limit: 1 });
  const { data: active } = useSWR<{ data: { count: number } }>(secretary ? "/api/uniform/campaigns/active-count" : null, fetcher);
  // Cấp đặc biệt (Thy 23/11/2026): P.HC = đề nghị chờ duyệt · thư ký = lượt đang gửi chờ mình xác nhận nhận.
  const { data: special } = useSWR<{ data: { count: number; campaignId: string | null } }>(isHc || secretary ? "/api/uniform/campaigns/special-todo" : null, fetcher);
  const specialHref = special?.data.campaignId ? `/uniform/campaigns/${special.data.campaignId}/special` : "/uniform/campaigns";

  const heldQty = held.reduce((n, h) => n + h.quantity, 0);
  const todos: Todo[] = isHc
    ? [
      { key: "approve", count: toApprove, text: "yêu cầu chờ kiểm tra số lượng", href: "/uniform#viec-approve", dot: STATUS_TONE.SUBMITTED.dot },
      { key: "issue", count: awaitingIssue(queue).length, text: "yêu cầu chờ cập nhật cấp phát", href: "/uniform#viec-issue", dot: STATUS_TONE.IN_PROGRESS.dot },
      { key: "followup", count: followUps.length, text: "người chờ cấp bổ sung", href: "/uniform#viec-followup", dot: STATUS_TONE.PARTIALLY_ISSUED.dot },
      { key: "exchange", count: exchanges.length, text: "yêu cầu đổi size chờ nhận lại áo cũ", href: "/uniform#viec-exchange", dot: STATUS_TONE.EXCHANGING.dot },
      { key: "handback", count: handbacks.length, text: "phiếu trả kho chờ nhận lại", href: "/uniform#viec-handback", dot: STATUS_TONE.RETURNING.dot },
      { key: "cancel", count: cancels.length, text: "đề nghị huỷ chờ duyệt", href: "/uniform#viec-cancel", dot: STATUS_TONE.CANCELLED.dot },
      { key: "special", count: special?.data.count ?? 0, text: "đề nghị cấp đặc biệt (áo kế hoạch) chờ duyệt", href: specialHref, dot: "bg-violet-500" },
    ]
    : hcHead
      ? [{ key: "approve", count: toApprove, text: "yêu cầu đang chờ P.HC kiểm tra số lượng", href: "/uniform", dot: STATUS_TONE.SUBMITTED.dot }]
      : [
        { key: "topup", count: officials + newHires, text: "nhân viên cần tạo yêu cầu cấp đồng phục", href: "/uniform", dot: TONES.brand.dot },
        { key: "draft", count: counts.DRAFT ?? 0, text: "yêu cầu còn nháp, chưa gửi P.HC", href: "/uniform", dot: SECRETARY_STATUS_TONE.DRAFT.dot },
        ...(secretary
          ? [
            { key: "receive", count: (counts.PARTIALLY_ISSUED ?? 0) + (counts.COMPLETED ?? 0), text: "yêu cầu đang vận chuyển — xác nhận khi nhận hàng", href: "/uniform", dot: SECRETARY_STATUS_TONE.COMPLETED.dot },
            { key: "held", count: heldQty, text: "món đồ đang giữ, chưa có người nhận", href: "/uniform", dot: "bg-amber-500" },
            { key: "special", count: special?.data.count ?? 0, text: "áo cấp đặc biệt — xác nhận khi phát cho người nhận", href: specialHref, dot: "bg-violet-500" },
            { key: "campaign", count: active?.data.count ?? 0, text: "kế hoạch đồng phục khác đang mở", href: "/uniform/campaigns", dot: "bg-violet-500" },
          ]
          : []),
      ];
  const open = todos.filter((t) => t.count > 0);

  const name = session?.user?.name?.trim();
  const roleLabel = isHc ? "Phòng Hành chính" : hcHead ? "Trưởng phòng Hành chính" : secretary ? "Thư ký phụ trách đồng phục" : helper ? "Soạn nháp giùm thư ký" : null;
  const lead = isHc || hcHead
    ? "Tiếp nhận yêu cầu, cấp phát, kho và kế hoạch đồng phục."
    : "Đề xuất cấp đồng phục cho nhân viên bạn phụ trách và xác nhận khi nhận hàng.";
  const showTodo = isHc || hcHead || secretary || helper;

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      <div className="border-b border-border bg-gradient-to-r from-turquoise/10 via-sky-50/60 to-transparent px-6 py-5 dark:via-sky-950/20 max-md:px-4 max-md:py-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-turquoise-dark">{roleLabel ?? "Đồng phục"}</p>
        <h1 className="mt-1 text-xl font-semibold text-main max-md:text-lg">Chào anh/chị{name ? ` ${name}` : ""}</h1>
        <p className="mt-0.5 text-sm text-muted">{lead}</p>
      </div>
      {showTodo && (
        <div className="px-6 py-4 max-md:px-4">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Việc cần làm hôm nay</h2>
          {open.length === 0 ? (
            <p className="flex items-center gap-2 py-1 text-sm text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 size={16} className="shrink-0" /> Không có việc tồn. Chọn mục bên dưới để bắt đầu.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {open.map((t) => (
                <li key={t.key}>
                  <Link href={t.href} className="group -mx-2 flex items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-app">
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", t.dot)} aria-hidden />
                    <span className="min-w-0 flex-1 text-main">
                      <strong className="tabular-nums">{t.count}</strong> {t.text}
                    </span>
                    <ArrowRight size={16} className="shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-turquoise-dark" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
