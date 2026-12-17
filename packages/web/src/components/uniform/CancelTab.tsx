"use client";
/**
 * Tab "Chờ duyệt huỷ" của P.HC (17/11/2026): thư ký đề nghị huỷ yêu cầu / một nhân viên mà P.HC đã cấp
 * hàng (đã có mã OM + ngày gửi). Như tab Trả kho: cả dòng bấm được — mở yêu cầu, cuộn tới khung duyệt huỷ.
 */
import Link from "next/link";
import type { PendingCancel } from "@/types/uniform";
import { EmptyLine } from "./HcWorkPanel";

const daysSince = (iso: string) => Math.max(Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000), 0);

export function CancelTab({ cancels }: { cancels: PendingCancel[] }) {
  if (cancels.length === 0) return <EmptyLine text="Không có đề nghị huỷ nào chờ duyệt." />;
  return (
    <div>
      <p className="border-b border-border px-5 py-2 text-xs text-muted">
        Thư ký xin huỷ phần P.HC đã cấp hàng. Hàng chưa đi / đã thu về thì <strong className="text-main">Duyệt huỷ</strong> (tự nhập lại kho); hàng đã giao thì Từ chối.
      </p>
      <ul className="max-h-80 divide-y divide-border overflow-y-auto">
        {cancels.map((x) => {
          const days = daysSince(x.requestedAt);
          return (
            <li key={x.id}>
              <Link
                href={`/uniform/requests/${x.requestId}#duyet-huy`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm hover:bg-red-50/70 dark:hover:bg-red-950/30"
              >
                <span className="w-[130px] font-medium text-turquoise-dark">{x.code}</span>
                <span className="min-w-[240px] flex-1">
                  <span className="mr-1.5 rounded-md bg-red-50 px-1.5 py-0.5 text-xs font-semibold text-red-800 ring-1 ring-red-200 dark:bg-red-950/40 dark:text-red-200 dark:ring-red-900">
                    {x.employeeKey ? "Huỷ 1 người" : "Huỷ cả yêu cầu"}
                  </span>
                  <span className="font-medium text-main">{x.employeeName ?? `${x.people} nhân viên`}</span>
                  <span className="text-muted"> · đã cấp {x.issuedQty} món{x.omCode ? ` · OM ${x.omCode}` : ""}</span>
                  <span className="block truncate text-xs text-muted" title={x.reason}>Lý do: {x.reason}</span>
                </span>
                <span className="text-xs text-muted">
                  {x.secretaryName ?? "Thư ký"} · {days === 0 ? "gửi hôm nay" : `chờ ${days} ngày`}
                </span>
                <span className="rounded-lg bg-red-600 px-3 py-1 text-xs font-semibold text-white">Xem &amp; duyệt →</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
