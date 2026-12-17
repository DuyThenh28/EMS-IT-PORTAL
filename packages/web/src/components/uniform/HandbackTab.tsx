"use client";
/**
 * Tab "Trả kho / chuyển" của HC (02/11/2026): thư ký báo nhân viên nghỉ việc chưa dùng đồ.
 * Một lần thư ký gửi (cùng người, cùng cách, cùng người nhận) = MỘT dòng, liệt kê mọi món.
 * Giống tab "Đổi size": CẢ DÒNG bấm được — mở yêu cầu, cuộn thẳng tới khung "Chờ trả kho / chuyển"
 * (đủ chi tiết + nút xử lý). Không xử lý ngay ở đây — Thy 02/11/2026: HC muốn xem chi tiết trước.
 */
import { useMemo } from "react";
import Link from "next/link";
import { NO_CODE_LABEL, itemQty, type PendingHandback } from "@/types/uniform";
import { EmptyLine } from "./HcWorkPanel";

const daysSince = (iso: string) => Math.max(Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000), 0);
const itemText = (x: PendingHandback) => `${itemQty(x.itemName, x.quantity)}${x.sizeCode ? ` ${x.sizeCode}` : ""}`;

export function HandbackTab({ handbacks }: { handbacks: PendingHandback[] }) {
  const groups = useMemo(() => {
    const map = new Map<string, PendingHandback[]>();
    for (const x of handbacks) {
      const key = [x.requestId, x.employeeKey, x.kind, x.toEmployeeCode ?? x.toEmployeeName ?? "", x.reason].join("|");
      map.set(key, [...(map.get(key) ?? []), x]);
    }
    return [...map.entries()];
  }, [handbacks]);

  if (handbacks.length === 0) return <EmptyLine text="Không có đồ nào chờ trả kho / chuyển." />;

  return (
    <div>
      <p className="border-b border-border px-5 py-2 text-xs text-muted">
        Nhân viên nghỉ việc chưa dùng đồ — mở để xem chi tiết và xử lý. Chỉ nhận đồ <strong className="text-main">chưa giặt, còn nguyên tag</strong>.
      </p>
      <ul className="max-h-80 divide-y divide-border overflow-y-auto">
        {groups.map(([key, rows]) => {
          const x = rows[0];
          const days = daysSince(x.requestedAt);
          return (
            <li key={key}>
              <Link
                href={`/uniform/requests/${x.requestId}#tra-kho`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm hover:bg-cyan-50/70"
              >
                <span className="w-[130px] font-medium text-turquoise-dark">{x.requestCode}</span>
                <span className="min-w-[240px] flex-1">
                  <span className="mr-1.5 rounded-md bg-cyan-50 px-1.5 py-0.5 text-xs font-semibold text-cyan-800 ring-1 ring-cyan-200">
                    {x.kind === "RETURN" ? "Trả kho" : "Chuyển"}
                  </span>
                  <span className="font-medium text-main">{x.employeeName}</span>
                  {x.kind === "TRANSFER" && (
                    <span className="text-main"> → {x.toEmployeeName} <span className="text-xs text-muted">{x.toEmployeeCode ?? NO_CODE_LABEL}</span></span>
                  )}
                  <span className="block text-muted">{rows.map(itemText).join(" · ")}</span>
                  <span className="block truncate text-xs text-muted" title={x.reason}>Lý do: {x.reason}</span>
                  {x.returnOmCode && (
                    <span className="block text-xs font-medium text-cyan-800">
                      Thư ký gửi về {x.returnShipDate ? x.returnShipDate.slice(0, 10).split("-").reverse().join("/") : "—"} · OM {x.returnOmCode}
                    </span>
                  )}
                </span>
                <span className="text-xs text-muted">
                  {x.secretaryName ?? "Thư ký"} · {days === 0 ? "báo hôm nay" : `chờ ${days} ngày`}
                </span>
                <span className="rounded-lg bg-cyan-600 px-3 py-1 text-xs font-semibold text-white">Xem &amp; xử lý →</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
