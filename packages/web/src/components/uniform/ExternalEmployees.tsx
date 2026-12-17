"use client";
/**
 * NHÂN SỰ KHỐI MẮT BÃO — nhập tay (OQ-28).
 *
 * NSDA thuê ngoài qua BPO Mắt Bão không có trên Workday / Power Automate, nên HC
 * khai ở đây. Người được khai tra định mức theo khối Mắt Bão (BR-28: giai đoạn
 * tính theo thời gian làm việc từ ngày vào làm) và thư ký tìm thấy khi tạo yêu cầu.
 *
 * Mã không sửa được sau khi tạo — yêu cầu và lịch sử cấp đều bám theo mã. Người
 * nghỉ thì đánh dấu "đã nghỉ" (hoặc điền ngày kết thúc), không xoá.
 */
import { useMemo, useState } from "react";
import { Pencil, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { uniformMutate, useExternalEmployees } from "@/hooks/useUniform";
import { CONFIRMED_IN_DIALOG, confirmTicket } from "@/components/ui/confirm";
import { GENDER_LABELS, type ExternalEmployee } from "@/types/uniform";
import { cn } from "@/lib/utils";

const inputCls =
  "rounded-lg border border-border bg-app px-2.5 py-1.5 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40";

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString("vi-VN") : "—");
const toInputDate = (d: string | null) => (d ? d.slice(0, 10) : "");
const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();

export function ExternalEmployees() {
  const { employees, isLoading, error, mutate } = useExternalEmployees();
  const [q, setQ] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<ExternalEmployee | "new" | null>(null);

  const list = useMemo(() => {
    const needle = norm(q.trim());
    return employees.filter(
      (e) => (showInactive || e.isActive) && (!needle || norm(`${e.code} ${e.fullName} ${e.orgName ?? ""}`).includes(needle)),
    );
  }, [employees, q, showInactive]);

  if (isLoading) return <div className="py-16 flex justify-center"><Spinner /></div>;
  if (error) return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">Không tải được danh sách Mắt Bão.</p>;

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-surface">
      {/* Điện thoại (Thy 05/11/2026): tiêu đề + số người một dòng, ô tìm cả hàng, nút Thêm người cả hàng. */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3 max-md:px-4">
        <h2 className="text-sm font-semibold text-main">Nhân sự Mắt Bão</h2>
        <span className="text-xs text-muted">{employees.filter((e) => e.isActive).length} đang làm</span>
        <label className="ml-3 flex items-center gap-1.5 text-xs text-muted max-md:ml-auto">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Hiện cả người đã nghỉ
        </label>
        <div className="relative ml-auto max-md:ml-0 max-md:w-full">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Mã, tên, nơi làm…" className={cn(inputCls, "w-56 pl-8 text-xs max-md:h-[34px] max-md:w-full")} />
        </div>
        <Button size="sm" onClick={() => setEditing("new")} className="max-md:h-10 max-md:w-full max-md:justify-center">
          <Plus size={14} className="mr-1 inline" />Thêm người
        </Button>
      </div>

      {list.length === 0 ? (
        <EmptyState
          title={employees.length === 0 ? "Chưa khai ai" : "Không có ai khớp"}
          description={employees.length === 0 ? "Bấm “Thêm người” để khai nhân sự Mắt Bão." : undefined}
        />
      ) : (
        <>
        {/* Điện thoại: thẻ — tên + trạng thái, mã · giới tính · nơi làm, ngày vào → kết thúc; bút sửa bên phải. */}
        <ul className="divide-y divide-border md:hidden">
          {list.map((e) => (
            <li key={e.id} className="flex items-start gap-2 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 font-semibold text-main">{e.fullName}</span>
                  <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium", e.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600")}>
                    {e.isActive ? "Đang làm" : "Đã nghỉ"}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  <span className="tabular-nums">{e.code}</span>
                  {" · "}
                  <span className={cn(!e.gender && "text-amber-700")}>{e.gender ? GENDER_LABELS[e.gender] : "Chưa rõ giới tính"}</span>
                  {e.orgName && <> · {e.orgName}</>}
                </p>
                {e.email && <p className="truncate text-[11px] text-muted">{e.email}</p>}
                <p className="mt-0.5 text-xs tabular-nums text-muted">
                  Vào <span className={cn("text-main", !e.hireDate && "text-amber-700")}>{e.hireDate ? fmt(e.hireDate) : "chưa có"}</span>
                  {e.endDate && <> → {fmt(e.endDate)}</>}
                </p>
              </div>
              <button type="button" onClick={() => setEditing(e)} className="-mr-1 shrink-0 rounded p-2 text-muted hover:bg-app hover:text-main" title="Sửa" aria-label={`Sửa ${e.fullName}`}>
                <Pencil size={15} />
              </button>
            </li>
          ))}
        </ul>
        <div className="overflow-x-auto max-md:hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-app/50 text-xs text-muted">
                <th className="px-5 py-2 text-left font-medium">Mã</th>
                <th className="px-3 py-2 text-left font-medium">Họ tên</th>
                <th className="px-3 py-2 text-left font-medium">Giới tính</th>
                <th className="px-3 py-2 text-left font-medium">Nơi làm việc</th>
                <th className="px-3 py-2 text-left font-medium">Ngày vào</th>
                <th className="px-3 py-2 text-left font-medium">Ngày kết thúc</th>
                <th className="px-3 py-2 text-left font-medium">Trạng thái</th>
                <th className="px-5 py-2" />
              </tr>
            </thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id} className="border-b border-border/60 last:border-0">
                  <td className="px-5 py-2.5 text-xs tabular-nums text-muted">{e.code}</td>
                  <td className="px-3 py-2.5 text-main">
                    {e.fullName}
                    {e.email && <span className="block text-[11px] text-muted">{e.email}</span>}
                  </td>
                  <td className={cn("px-3 py-2.5", !e.gender && "text-amber-700")}>{e.gender ? GENDER_LABELS[e.gender] : "Chưa rõ"}</td>
                  <td className="px-3 py-2.5 text-muted">{e.orgName ?? "—"}</td>
                  <td className={cn("px-3 py-2.5 tabular-nums", !e.hireDate && "text-amber-700")}>{e.hireDate ? fmt(e.hireDate) : "Chưa có"}</td>
                  <td className="px-3 py-2.5 tabular-nums text-muted">{fmt(e.endDate)}</td>
                  <td className="px-3 py-2.5">
                    <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-medium", e.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600")}>
                      {e.isActive ? "Đang làm" : "Đã nghỉ"}
                    </span>
                  </td>
                  <td className="px-5 py-2.5 text-right">
                    <button type="button" onClick={() => setEditing(e)} className="rounded p-1.5 text-muted hover:bg-app hover:text-main" title="Sửa">
                      <Pencil size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      <p className="border-t border-border px-5 py-2 text-[11px] text-muted max-md:px-4">
        Định mức Mắt Bão tính theo thời gian làm việc từ ngày vào — thiếu giới tính hoặc ngày vào thì hệ thống không tra được định mức.
      </p>

      {editing && (
        <EmployeeForm
          employee={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); mutate(); }}
        />
      )}
    </section>
  );
}

function EmployeeForm({ employee, onClose, onSaved }: { employee: ExternalEmployee | null; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [code, setCode] = useState(employee?.code ?? "");
  const [fullName, setFullName] = useState(employee?.fullName ?? "");
  const [email, setEmail] = useState(employee?.email ?? "");
  const [gender, setGender] = useState<string>(employee?.gender ?? "");
  const [orgName, setOrgName] = useState(employee?.orgName ?? "");
  const [hireDate, setHireDate] = useState(toInputDate(employee?.hireDate ?? null));
  const [endDate, setEndDate] = useState(toInputDate(employee?.endDate ?? null));
  const [isActive, setIsActive] = useState(employee?.isActive ?? true);
  const [note, setNote] = useState(employee?.note ?? "");
  const [busy, setBusy] = useState(false);

  async function save() {
    const ok = await confirmTicket({
      title: employee ? `Lưu thay đổi của ${fullName.trim()}?` : `Thêm nhân viên ${fullName.trim()}?`,
      body: employee ? undefined : `Mã ${code.trim()} · khối Mắt Bão.`,
      confirmLabel: employee ? "Lưu" : "Thêm",
    });
    if (!ok) return;
    setBusy(true);
    const body = {
      fullName: fullName.trim(),
      email: email.trim() || null,
      gender: gender || null,
      orgName: orgName.trim() || null,
      hireDate: hireDate || null,
      endDate: endDate || null,
      isActive,
      note: note.trim() || null,
    };
    try {
      if (employee) await uniformMutate(`/api/uniform/employees/external/${employee.id}`, body, "PATCH", ok);
      else await uniformMutate("/api/uniform/employees/external", { code: code.trim(), ...body }, "POST", ok);
      toast(employee ? `Đã lưu ${fullName.trim()}` : `Đã thêm ${fullName.trim()}`, "success");
      onSaved();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(false);
    }
  }

  const field = (label: string, node: React.ReactNode) => (
    <label className="block space-y-1 text-xs text-muted">
      <span>{label}</span>
      {node}
    </label>
  );

  return (
    <Modal open onClose={onClose} title={employee ? `Sửa ${employee.fullName}` : "Thêm nhân sự Mắt Bão"} maxWidthClass="max-w-lg">
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          {field("Mã nhân sự *", (
            <input value={code} onChange={(e) => setCode(e.target.value)} disabled={!!employee} className={cn(inputCls, "w-full", employee && "opacity-60")} />
          ))}
          {field("Họ tên *", <input value={fullName} onChange={(e) => setFullName(e.target.value)} className={cn(inputCls, "w-full")} />)}
          {field("Giới tính", (
            <select value={gender} onChange={(e) => setGender(e.target.value)} className={cn(inputCls, "w-full")}>
              <option value="">Chưa rõ</option>
              {Object.entries(GENDER_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          ))}
          {field("Email", <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={cn(inputCls, "w-full")} />)}
          {field("Nơi làm việc", <input value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="vd. Công trường Landmark A" className={cn(inputCls, "w-full")} />)}
          {field("Ngày vào làm", <input type="date" value={hireDate} onChange={(e) => setHireDate(e.target.value)} className={cn(inputCls, "w-full")} />)}
          {field("Ngày kết thúc", <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={cn(inputCls, "w-full")} />)}
          <label className="flex items-center gap-2 self-end pb-2 text-sm text-main">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Đang làm việc
          </label>
        </div>
        {field("Ghi chú", <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} className={cn(inputCls, "w-full")} />)}
        {employee && <p className="text-[11px] text-muted">Mã không đổi được — yêu cầu và lịch sử cấp đều bám theo mã.</p>}
        <div className="flex justify-end gap-2 pt-1 max-md:[&>*]:flex-1 max-md:[&>*]:justify-center">
          <Button size="sm" variant="ghost" onClick={onClose}>Huỷ</Button>
          <Button size="sm" loading={busy} disabled={!code.trim() || !fullName.trim()} onClick={save}>
            {employee ? "Lưu" : "Thêm"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
