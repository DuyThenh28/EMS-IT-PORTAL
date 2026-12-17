"use client";
/**
 * Chỉ huy trưởng sẽ được CC khi cấp đợt — mỗi đơn vị trong đợt một dòng.
 * Hệ thống tự lấy người quản lý đơn vị; không tìm ra (hoặc sai người) thì HC
 * nhập email tay, lưu cho các lần cấp sau.
 */
import { useState } from "react";
import { Pencil } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { uniformMutate } from "@/hooks/useUniform";
import { CONFIRMED_IN_DIALOG, confirmTicket } from "@/components/ui/confirm";
import type { IssueQueueRequest, SiteCommander } from "@/types/uniform";

interface Props {
  selected: IssueQueueRequest[];
  onSaved: () => Promise<unknown> | void;
}

export function SiteCommanderList({ selected, onSaved }: Props) {
  const places = [
    ...new Map(
      selected.filter((r) => r.placeOrgId).map((r) => [r.placeOrgId!, { orgId: r.placeOrgId!, place: r.place, commander: r.commander }]),
    ).values(),
  ];
  if (places.length === 0) return null;

  return (
    <div className="mt-1 space-y-1 text-xs">
      {places.map((p) => (
        <CommanderRow key={p.orgId} orgId={p.orgId} place={p.place} commander={p.commander} onSaved={onSaved} />
      ))}
    </div>
  );
}

function CommanderRow({
  orgId,
  place,
  commander,
  onSaved,
}: {
  orgId: string;
  place: string;
  commander: SiteCommander | null;
  onSaved: () => Promise<unknown> | void;
}) {
  const { toast } = useToast();
  const missing = !commander?.email;
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState(commander?.source === "OVERRIDE" ? commander.email ?? "" : "");
  const [busy, setBusy] = useState(false);

  async function save(value: string | null) {
    const ok = await confirmTicket(
      value
        ? { title: `Lưu chỉ huy trưởng cho ${place}?`, body: `Email ${value} nhận thông báo cấp phát của đơn vị này.`, confirmLabel: "Lưu" }
        : { title: `Bỏ email khai tay của ${place}?`, body: "Đơn vị quay về dùng chỉ huy trưởng theo dữ liệu đồng bộ.", confirmLabel: "Bỏ", tone: "danger" },
    );
    if (!ok) return;
    setBusy(true);
    try {
      await uniformMutate("/api/uniform/requests/site-commanders", { orgId, email: value }, "POST", ok);
      toast(value ? `Đã lưu chỉ huy trưởng cho ${place}` : `Đã bỏ email khai tay của ${place}`, "success");
      setEditing(false);
      await onSaved();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không lưu được", "error");
    } finally {
      setBusy(false);
    }
  }

  if (editing || missing) {
    return (
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (email.trim()) save(email.trim());
        }}
      >
        <span className={missing ? "text-amber-700" : "text-muted"}>
          CC chỉ huy trưởng {place}{missing ? " — chưa tìm ra, nhập email:" : ":"}
        </span>
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="email@coteccons.vn"
          className="w-56 rounded-md border border-border bg-app px-2 py-1 text-xs text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40"
        />
        <button type="submit" disabled={busy || !email.trim()} className="font-medium text-turquoise-dark hover:underline disabled:opacity-40">
          Lưu
        </button>
        {commander?.source === "OVERRIDE" && (
          <button type="button" disabled={busy} onClick={() => save(null)} className="text-muted hover:text-main">
            Dùng lại tự động
          </button>
        )}
        {!missing && (
          <button type="button" onClick={() => setEditing(false)} className="text-muted hover:text-main">
            Huỷ
          </button>
        )}
      </form>
    );
  }

  return (
    <p className="flex flex-wrap items-center gap-1.5 text-muted">
      CC chỉ huy trưởng {place}:
      <strong className="font-medium text-main">{commander!.name ?? commander!.email}</strong>
      {commander!.name && <span>&lt;{commander!.email}&gt;</span>}
      {commander!.title && <span>· {commander!.title}</span>}
      {commander!.source === "OVERRIDE" && <span>· P.HC khai tay</span>}
      <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-0.5 text-turquoise-dark hover:underline">
        <Pencil size={11} /> Sửa
      </button>
    </p>
  );
}
