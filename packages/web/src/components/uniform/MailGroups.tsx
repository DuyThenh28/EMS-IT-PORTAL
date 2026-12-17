"use client";
/**
 * MAIL NHÓM (Thy 30/10/2026 — HC: team Tuyển dụng có người nghỉ / thay thì sao). HC thêm mail nhóm ở đây, rồi gán
 * vai trò + phạm vi cho nó ở danh sách bên dưới như một người. Ai đang trong nhóm (đọc từ Microsoft 365 mỗi sáng)
 * đăng nhập là có quyền Thư ký / Tuyển dụng của nhóm; thông báo gửi vào mail nhóm. API: routes/uniform-permissions.route.ts.
 */
import { useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, RefreshCw, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { confirmTicket } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/Toast";
import { uniformMutate, useUniformMailGroups, type UniformMailGroup } from "@/hooks/useUniform";

const ROLE_TEXT: Record<string, string> = { SECRETARY: "Thư ký", RECRUITER: "Tuyển dụng" };

type SyncResult = { ok: boolean; members: number; error?: string }; // uniformMutate đã bóc { data }

function when(iso: string | null) {
  return iso ? new Date(iso).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }) : "chưa";
}

export function MailGroups({ onChanged }: { onChanged: () => void }) {
  const { groups, isLoading, mutate } = useUniformMailGroups();
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const add = async () => {
    const mail = email.trim();
    if (!mail) return;
    const ok = await confirmTicket({
      title: "Thêm mail nhóm?",
      body: `${mail}${name.trim() ? ` (${name.trim()})` : ""} — hệ thống đọc danh sách thành viên từ Microsoft 365. Sau đó gán vai trò, phạm vi cho mail này ở danh sách người dùng bên dưới.`,
      confirmLabel: "Thêm",
    });
    if (!ok) return;
    setBusy("add");
    try {
      const r = await uniformMutate<SyncResult>("/api/uniform-permissions/mail-groups", { email: mail, name: name.trim() || undefined }, "POST", ok);
      if (r.ok) toast(`Đã thêm ${mail} — ${r.members} thành viên`, "success");
      else toast(`Đã thêm ${mail} nhưng chưa đọc được thành viên: ${r.error}`, "error");
      setEmail("");
      setName("");
      await mutate();
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Không thêm được", "error");
    } finally {
      setBusy(null);
    }
  };

  const sync = async (g: UniformMailGroup) => {
    const ok = await confirmTicket({
      title: `Đọc lại thành viên ${g.email}?`,
      body: "Ai đã rời nhóm sẽ mất quyền, ai mới vào nhóm sẽ có quyền ngay. Hệ thống cũng tự làm việc này lúc 05:00 mỗi sáng.",
      confirmLabel: "Đồng bộ",
    });
    if (!ok) return;
    setBusy(g.userId);
    try {
      const r = await uniformMutate<SyncResult>(`/api/uniform-permissions/mail-groups/${g.userId}/sync`, {}, "POST", ok);
      toast(r.ok ? `${g.email}: ${r.members} thành viên` : `Chưa đọc được: ${r.error}`, r.ok ? "success" : "error");
      await mutate();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Không đồng bộ được", "error");
    } finally {
      setBusy(null);
    }
  };

  const remove = async (g: UniformMailGroup) => {
    const roles = g.roles.map((r) => ROLE_TEXT[r] ?? r).join(", ");
    const ok = await confirmTicket({
      title: `Gỡ mail nhóm ${g.email}?`,
      body: `Gỡ luôn vai trò${roles ? ` (${roles})` : ""} và phạm vi của mail này — ${g.members.length} thành viên mất quyền nhận từ nhóm ngay. Yêu cầu đã tạo vẫn giữ nguyên.`,
      confirmLabel: "Gỡ mail nhóm",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(g.userId);
    try {
      await uniformMutate(`/api/uniform-permissions/mail-groups/${g.userId}/remove`, {}, "POST", ok);
      toast(`Đã gỡ ${g.email}`, "success");
      await mutate();
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Không gỡ được", "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    // Điện thoại (Thy 05/11/2026): khung px-4; ô nhập cả hàng, nút Thêm cả hàng; mỗi nhóm — tên + thông tin cả hàng, 2 nút chia đôi.
    <section aria-labelledby="mail-nhom" className="rounded-xl border border-border bg-surface p-5 shadow-sm max-md:p-4">
      <h2 id="mail-nhom" className="flex items-center gap-2 text-base font-semibold text-main">
        <Users size={17} /> Mail nhóm
      </h2>
      <p className="mt-1 text-sm text-muted">
        Gán vai trò cho mail nhóm Microsoft 365 như một người — thành viên trong nhóm đăng nhập là có quyền, cập nhật mỗi sáng.
      </p>

      <form
        className="mt-4 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs font-medium text-muted max-md:min-w-0 max-md:basis-full">
          Địa chỉ mail nhóm
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="vd tuyendung@coteccons.vn"
            className="rounded-lg border border-border bg-app px-3 py-2 text-sm text-main"
          />
        </label>
        <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-xs font-medium text-muted max-md:min-w-0 max-md:basis-full">
          Tên hiển thị (tuỳ chọn)
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="vd Team Tuyển dụng"
            className="rounded-lg border border-border bg-app px-3 py-2 text-sm text-main"
          />
        </label>
        <Button size="sm" type="submit" disabled={!email.trim() || busy === "add"} className="max-md:h-10 max-md:w-full max-md:justify-center">Thêm mail nhóm</Button>
      </form>

      {!isLoading && groups.length > 0 && (
        <ul className="mt-4 divide-y divide-border rounded-lg border border-border">
          {groups.map((g) => (
            <GroupRow key={g.userId} g={g} busy={busy === g.userId} onSync={() => sync(g)} onRemove={() => remove(g)} />
          ))}
        </ul>
      )}
    </section>
  );
}

function GroupRow({ g, busy, onSync, onRemove }: { g: UniformMailGroup; busy: boolean; onSync: () => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="px-4 py-3 max-md:px-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 max-md:gap-x-2">
        <button type="button" onClick={() => setOpen((v) => !v)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left max-md:basis-full" aria-expanded={open}>
          {open ? <ChevronDown size={15} className="shrink-0 text-muted" /> : <ChevronRight size={15} className="shrink-0 text-muted" />}
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-main">
              {g.name && g.name !== g.email ? `${g.name} · ` : ""}{g.email}
            </span>
            <span className="block text-xs text-muted">
              {g.members.length} thành viên · {g.roles.length ? g.roles.map((r) => ROLE_TEXT[r] ?? r).join(", ") : "chưa gán vai trò"} · đọc lần cuối {when(g.lastSyncAt)}
            </span>
          </span>
        </button>
        <Button size="sm" variant="secondary" onClick={onSync} disabled={busy} className="max-md:flex-1 max-md:justify-center">
          <RefreshCw size={14} className="mr-1 inline" /> Đồng bộ
        </Button>
        <Button size="sm" variant="secondary" onClick={onRemove} disabled={busy} className="max-md:flex-1 max-md:justify-center">
          <Trash2 size={14} className="mr-1 inline" /> Gỡ
        </Button>
      </div>
      {g.lastError && (
        <p className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <AlertTriangle size={14} className="mt-px shrink-0" /> {g.lastError}
        </p>
      )}
      {open && (
        <ul className="mt-2 grid gap-x-4 gap-y-1 pl-6 text-xs text-main sm:grid-cols-2">
          {g.members.length === 0 ? (
            <li className="text-muted">Chưa có thành viên.</li>
          ) : (
            g.members.map((m) => (
              <li key={m.email} className="truncate">
                {m.name ? `${m.name} — ` : ""}<span className="text-muted">{m.email}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </li>
  );
}
