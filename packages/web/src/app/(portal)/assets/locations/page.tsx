"use client";
import { useRef, useState, type FormEvent } from "react";
import useSWR from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils";
import { Plus, Edit2, Trash2 } from "lucide-react";

interface AssetLocation {
  id: string;
  name: string;
  type: "CONSTRUCTION_SITE" | "OFFICE" | "WAREHOUSE";
  address: string | null;
  orgId: string | null;
  _count: { assets: number };
}

const fetcher = (url: string) =>
  fetch(url, { credentials: "include" }).then((r) => {
    if (!r.ok) return r.json().then((e) => Promise.reject(e));
    return r.json();
  });
const inputClass = "w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface text-main outline-none focus:border-[#10CFC9] focus:ring-2 focus:ring-[#10CFC9]/15";

const TYPE_LABELS: Record<string, string> = {
  CONSTRUCTION_SITE: "Công trường",
  OFFICE:            "Văn phòng",
  WAREHOUSE:         "Kho",
};

const TYPE_BADGE: Record<string, string> = {
  CONSTRUCTION_SITE: "bg-orange-100 text-orange-700",
  OFFICE:            "bg-blue-100 text-blue-700",
  WAREHOUSE:         "bg-app text-muted",
};

type LocationType = "CONSTRUCTION_SITE" | "OFFICE" | "WAREHOUSE";
const defaultForm = { name: "", type: "CONSTRUCTION_SITE" as LocationType, address: "" };

export default function LocationsPage() {
  const { toast } = useToast();
  const { data, isLoading, mutate } = useSWR<{ data: AssetLocation[] }>("/api/assets/locations", fetcher);
  const locations = data?.data ?? [];

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AssetLocation | null>(null);
  const [form, setForm] = useState(defaultForm);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const deleteInFlightRef = useRef(false);

  function openCreate() {
    setEditing(null);
    setForm(defaultForm);
    setModalOpen(true);
  }

  function openEdit(loc: AssetLocation) {
    setEditing(loc);
    setForm({ name: loc.name, type: loc.type, address: loc.address ?? "" });
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const url = editing ? `/api/assets/locations/${editing.id}` : "/api/assets/locations";
      const method = editing ? "PATCH" : "POST";
      const body: Record<string, string> = { name: form.name, type: form.type };
      if (form.address) body.address = form.address;
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Lỗi");
      toast(editing ? "Đã cập nhật địa điểm." : "Đã thêm địa điểm mới.", "success");
      setModalOpen(false);
      await mutate();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (deleteInFlightRef.current) return;
    deleteInFlightRef.current = true;
    setDeleting(true);
    try {
      const res = await fetch(`/api/assets/locations/${id}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error((await res.json()).error ?? "Lỗi xoá");
      toast("Đã xoá địa điểm.", "success");
      setDeleteTarget(null);
      await mutate();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi xoá", "error");
    } finally {
      deleteInFlightRef.current = false;
      setDeleting(false);
    }
  }

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Quản lý Địa điểm">
        <Button variant="primary" size="sm" onClick={openCreate}>
          <Plus size={13} className="mr-1" /> Thêm địa điểm
        </Button>
      </TopBar>

      <div className="flex-1 overflow-auto bg-surface">
        {isLoading ? (
          <div className="flex justify-center py-16"><Spinner /></div>
        ) : locations.length === 0 ? (
          <EmptyState title="Chưa có địa điểm nào" description="Thêm địa điểm để bắt đầu quản lý vị trí tài sản." />
        ) : (
          <table className="w-full text-left">
            <caption className="sr-only">Danh sách địa điểm tài sản</caption>
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-border bg-app/90 backdrop-blur-sm">
                <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider">Tên địa điểm</th>
                <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-32">Loại</th>
                <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider">Địa chỉ</th>
                <th scope="col" className="px-4 py-3 text-[11px] font-semibold text-muted uppercase tracking-wider w-24 text-center">Tài sản</th>
                <th scope="col" className="px-4 py-3 w-20"><span className="sr-only">Thao tác</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {locations.map((loc) => (
                <tr key={loc.id} className="hover:bg-app/60 transition-colors">
                  <td className="px-4 py-3">
                    <p className="text-[13.5px] font-medium text-main">{loc.name}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className={cn("text-[11px] font-semibold px-2 py-0.5 rounded", TYPE_BADGE[loc.type])}>
                      {TYPE_LABELS[loc.type] ?? loc.type}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[13px] text-muted truncate max-w-[240px]">
                    {loc.address ?? <span className="text-muted">—</span>}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className="text-[13px] font-semibold text-muted">{loc._count?.assets ?? 0}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1 justify-end">
                      <button
                        type="button"
                        aria-label={`Sửa địa điểm ${loc.name}`}
                        onClick={() => openEdit(loc)}
                        className="p-1.5 rounded hover:bg-app text-muted hover:text-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-2"
                      >
                        <Edit2 size={13} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Xóa địa điểm ${loc.name}`}
                        onClick={() => setDeleteTarget({ id: loc.id, name: loc.name })}
                        className="p-1.5 rounded hover:bg-red-50 text-muted hover:text-red-500 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-2"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Create / Edit modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Sửa địa điểm" : "Thêm địa điểm mới"}
      >
        <form onSubmit={handleSave} className="flex flex-col gap-3">
          <div>
            <label htmlFor="location-name" className="block text-[11px] font-semibold text-muted mb-1">Tên địa điểm *</label>
            <input
              id="location-name"
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Vd: Công trường Vinhomes Central Park"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="location-type" className="block text-[11px] font-semibold text-muted mb-1">Loại *</label>
            <select
              id="location-type"
              required
              value={form.type}
              onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as typeof form.type }))}
              className={inputClass}
            >
              <option value="CONSTRUCTION_SITE">Công trường</option>
              <option value="OFFICE">Văn phòng</option>
              <option value="WAREHOUSE">Kho</option>
            </select>
          </div>
          <div>
            <label htmlFor="location-address" className="block text-[11px] font-semibold text-muted mb-1">Địa chỉ</label>
            <input
              id="location-address"
              type="text"
              value={form.address}
              onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
              placeholder="Số nhà, đường, quận/huyện, tỉnh/thành"
              className={inputClass}
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" size="sm" type="button" onClick={() => setModalOpen(false)}>Huỷ</Button>
            <Button variant="primary" size="sm" type="submit" loading={saving}>
              {editing ? "Lưu thay đổi" : "Thêm"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete confirm modal */}
      <Modal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Xác nhận xoá địa điểm"
      >
        <p className="text-[13px] text-muted mb-4">
          Địa điểm <span className="font-semibold">{deleteTarget?.name}</span> sẽ bị xoá. Tài sản tại đây sẽ không còn gán địa điểm. Bạn có chắc không?
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)}>Huỷ</Button>
          <Button variant="danger" size="sm" loading={deleting} onClick={() => deleteTarget && handleDelete(deleteTarget.id)}>
            Xoá
          </Button>
        </div>
      </Modal>
    </div>
  );
}
