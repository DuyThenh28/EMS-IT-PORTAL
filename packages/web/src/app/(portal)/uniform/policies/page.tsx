"use client";
/**
 * U-09 — Chính sách & định mức đồng phục: các PHIÊN BẢN theo thời gian.
 *
 * HC tự quản (HC 29/09/2026): tạo phiên bản mới (sao chép bản đang áp dụng) → sửa
 * trên lưới / nhập Excel → kích hoạt. Không sửa bản đang chạy —
 * yêu cầu các năm trước đã tính theo nó. Engine chọn bản theo năm tài chính.
 */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, FilePlus2, Info } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { SettingsTabs } from "@/components/uniform/SettingsTabs";
import { UniformAccessGuard } from "@/components/uniform/UniformAccessGuard";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { uniformMutate, useUniformMe, useUniformPolicies } from "@/hooks/useUniform";
import { CONFIRMED_IN_DIALOG } from "@/components/ui/confirm";
import type { UniformPolicy } from "@/types/uniform";
import { policyState } from "@/components/uniform/policy-state";
import { cn } from "@/lib/utils";

export default function UniformPoliciesPage() {
  return (
    <UniformAccessGuard need="HC" title="Định mức đồng phục">
      <UniformPoliciesContent />
    </UniformAccessGuard>
  );
}

const utcDate = (d: string) => new Date(d).toLocaleDateString("vi-VN", { timeZone: "UTC" });

function UniformPoliciesContent() {
  const router = useRouter();
  const { toast } = useToast();
  const { me } = useUniformMe();
  const isHc = !!me?.isHc;
  const { policies, isLoading, error } = useUniformPolicies();
  const [confirmNew, setConfirmNew] = useState(false);
  const [busy, setBusy] = useState(false);

  const drafts = policies.filter((p) => p.status === "DRAFT");
  const versions = policies.filter((p) => p.status !== "DRAFT");
  const running = versions.find((p) => policyState(p).label === "Đang áp dụng");

  /** Gọi từ ConfirmDialog "Tạo phiên bản định mức mới" ⇒ đã xác nhận. */
  async function createDraft() {
    setBusy(true);
    try {
      const created = await uniformMutate<{ id: string }>("/api/uniform/policies/drafts", {}, "POST", CONFIRMED_IN_DIALOG);
      router.push(`/uniform/policies/${created.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không tạo được phiên bản mới", "error");
      setBusy(false);
    }
  }

  return (
    <>
      <TopBar title="Thiết lập đồng phục">
        {isHc && (
          <Button size="sm" onClick={() => setConfirmNew(true)}>
            <FilePlus2 size={14} className="mr-1 inline" />Tạo phiên bản mới
          </Button>
        )}
      </TopBar>
      <SettingsTabs />

      {/* Điện thoại (Thy 05/11/2026): lề p-3, thẻ phiên bản px-4. */}
      <div className="p-6 space-y-5 max-md:space-y-4 max-md:p-3">
        <div className="flex gap-3 rounded-xl border border-border bg-surface p-4 text-sm">
          <Info size={16} className="mt-0.5 shrink-0 text-muted" />
          <div className="space-y-1 text-muted">
            <p className="font-medium text-main">Đổi định mức thế nào?</p>
            <p>
              Bấm <strong>Tạo phiên bản mới</strong> — hệ thống sao chép bản đang áp dụng thành bản nháp. Sửa số trên lưới, hoặc
              tải <strong>file Excel mẫu</strong> về sửa rồi tải lên. Kiểm lại rồi bấm
              <strong> Kích hoạt</strong>: bản cũ tự hết hiệu lực trước ngày áp dụng của bản mới, các năm trước vẫn tính theo bản cũ.
            </p>
          </div>
        </div>

        {error && <div className="rounded-xl bg-red-50 p-4 text-sm text-red-800">Không tải được danh sách chính sách.</div>}
        {isLoading ? (
          <div className="flex justify-center py-12"><Spinner /></div>
        ) : (
          <>
            {drafts.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">Bản nháp đang soạn</h2>
                {drafts.map((p) => <PolicyRow key={p.id} policy={p} />)}
              </section>
            )}
            <section className="space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">Các phiên bản</h2>
              {versions.length === 0 ? (
                <div className="rounded-xl border border-border bg-surface"><EmptyState title="Chưa có chính sách nào" /></div>
              ) : (
                versions.map((p) => <PolicyRow key={p.id} policy={p} />)
              )}
            </section>
          </>
        )}
      </div>

      <ConfirmDialog
        open={confirmNew}
        title="Tạo phiên bản định mức mới"
        confirmLabel="Tạo bản nháp"
        busy={busy}
        onConfirm={createDraft}
        onClose={() => setConfirmNew(false)}
      >
        <p>
          Hệ thống sao chép <strong>{running?.name ?? "bản đang áp dụng"}</strong> thành một bản nháp để bạn sửa. Bản đang áp dụng
          không bị ảnh hưởng cho tới khi bạn kích hoạt bản mới.
        </p>
      </ConfirmDialog>
    </>
  );
}

function PolicyRow({ policy }: { policy: UniformPolicy }) {
  const st = policyState(policy);
  const groups = policy.groups.length;
  return (
    <Link
      href={`/uniform/policies/${policy.id}`}
      className="flex items-center gap-4 rounded-xl border border-border bg-surface px-5 py-4 transition-colors max-md:gap-2 max-md:px-4 max-md:py-3 hover:border-turquoise/40"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-main">{policy.name}</span>
          <span className={cn("rounded-badge px-2 py-0.5 text-[11px] font-medium ring-1", st.tone)}>{st.label}</span>
        </div>
        <p className="mt-1 text-xs text-muted">
          Hiệu lực {utcDate(policy.effectiveFrom)} → {policy.effectiveTo ? utcDate(policy.effectiveTo) : "nay"}
          {" · "}{groups} nhóm định mức
          {policy.sourceDoc ? ` · Căn cứ: ${policy.sourceDoc}` : ""}
        </p>
      </div>
      <ChevronRight size={16} className="shrink-0 text-muted" />
    </Link>
  );
}
