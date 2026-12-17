"use client";
/**
 * DANH MỤC VẬT PHẨM + SIZE — HC tự sửa (08-hc-decisions §4.1, §6).
 *
 *  · Vật phẩm: tên, đơn vị, giới tính áp dụng, khối được tick sẵn khi tạo yêu cầu,
 *    thứ tự, đang dùng / ngừng. Mã vật phẩm KHÔNG sửa được (định mức, kho, báo cáo
 *    đều bám theo nó) — sai mã thì ngừng món đó và tạo món mới.
 *  · Size: mã size, thứ tự, bảng số đo tham chiếu (hiện cạnh ô chọn size — BR-41).
 *    Size đã phát sinh yêu cầu / giao dịch kho thì không xoá được (API chặn).
 *
 * Không có "xoá vật phẩm": món đã dùng thì xoá sẽ mất lịch sử — chỉ ngừng sử dụng.
 */
import { useState } from "react";
import { ChevronDown, ChevronRight, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import { uniformMutate, useUniformCatalogAll } from "@/hooks/useUniform";
import { CONFIRMED_IN_DIALOG, confirmTicket } from "@/components/ui/confirm";
import { GENDER_LABELS, KHOI_LABELS, type UniformItem, type UniformSize } from "@/types/uniform";
import { cn } from "@/lib/utils";

const inputCls =
  "rounded-lg border border-border bg-app px-2.5 py-1.5 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40";
const KHOI_KEYS = Object.keys(KHOI_LABELS);

// Điện thoại (Thy 05/11/2026): bảng size thành lưới — hàng 1: Size | Thứ tự | nút, hàng 2: số đo cả bề ngang.
const SIZE_ROW_PHONE = "max-md:grid max-md:grid-cols-[5rem_5rem_minmax(0,1fr)] max-md:items-end max-md:gap-x-2 max-md:gap-y-1.5 max-md:px-3 max-md:py-2.5";
const SIZE_TD_PHONE = "px-3 py-2 max-md:block max-md:p-0";
const SIZE_LABEL_PHONE = "mb-0.5 block text-[11px] text-muted md:hidden";
const SIZE_NOTE_PHONE = "max-md:col-span-3 max-md:row-start-2";
const SIZE_ACT_PHONE = "max-md:col-start-3 max-md:row-start-1 max-md:self-end";

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function CatalogItems() {
  const { items, isLoading, error, mutate } = useUniformCatalogAll();
  const [adding, setAdding] = useState(false);

  if (isLoading) return <div className="py-16 flex justify-center"><Spinner /></div>;
  if (error) return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">Không tải được danh mục.</p>;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {items.filter((i) => i.isActive).length} vật phẩm đang dùng · {items.filter((i) => !i.isActive).length} đã ngừng
        </p>
        {!adding && (
          <Button size="sm" onClick={() => setAdding(true)} className="shrink-0 whitespace-nowrap">
            <Plus size={14} className="mr-1 inline" />Thêm vật phẩm
          </Button>
        )}
      </div>

      {adding && <NewItemForm onDone={() => { setAdding(false); mutate(); }} onCancel={() => setAdding(false)} />}

      {items.map((item) => (
        <ItemCard key={item.id} item={item} onChanged={() => mutate()} />
      ))}
    </div>
  );
}

function NewItemForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { toast } = useToast();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("cái");
  const [hasSize, setHasSize] = useState(true);
  const [gender, setGender] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    const ok = await confirmTicket({
      title: `Thêm vật phẩm "${name.trim()}"?`,
      body: `Mã ${code.trim().toUpperCase()} · đơn vị ${unit.trim() || "cái"} · ${hasSize ? "có size" : "không có size"}.`,
      confirmLabel: "Thêm vật phẩm",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await uniformMutate("/api/uniform/catalog/items", {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        unit: unit.trim() || "cái",
        hasSize,
        gender: gender || null,
      }, "POST", ok);
      toast(`Đã thêm "${name.trim()}"`, "success");
      onDone();
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-turquoise/40 bg-surface p-4 space-y-3">
      <h3 className="text-sm font-semibold text-main">Vật phẩm mới</h3>
      {/* Điện thoại (Thy 05/11/2026): lưới 2 cột — tên cả hàng, mã + đơn vị, giới tính + có size. */}
      <div className="flex flex-wrap gap-2 max-md:grid max-md:grid-cols-2 max-md:[&>input]:w-full max-md:[&>select]:w-full">
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Mã, vd. POLO_NAM" className={cn(inputCls, "w-40 uppercase")} aria-label="Mã vật phẩm" />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Tên, vd. Áo polo nam" className={cn(inputCls, "w-64 max-md:order-first max-md:col-span-2")} aria-label="Tên vật phẩm" />
        <input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="Đơn vị" className={cn(inputCls, "w-24")} aria-label="Đơn vị" />
        <select value={gender} onChange={(e) => setGender(e.target.value)} className={inputCls} aria-label="Giới tính áp dụng">
          <option value="">Cả nam và nữ</option>
          {Object.entries(GENDER_LABELS).map(([v, l]) => <option key={v} value={v}>Chỉ {l.toLowerCase()}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-sm text-main">
          <input type="checkbox" checked={hasSize} onChange={(e) => setHasSize(e.target.checked)} /> Có size
        </label>
      </div>
      <p className="text-[11px] text-muted">Mã chỉ gồm chữ HOA, số, gạch ngang, gạch dưới — tạo rồi không đổi được. Thêm size sau khi tạo.</p>
      <div className="flex gap-2 max-md:[&>*]:flex-1 max-md:[&>*]:justify-center">
        <Button size="sm" loading={busy} disabled={!code.trim() || !name.trim()} onClick={save}>Tạo vật phẩm</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Huỷ</Button>
      </div>
    </section>
  );
}

function ItemCard({ item, onChanged }: { item: UniformItem; onChanged: () => void }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(item.name);
  const [unit, setUnit] = useState(item.unit);
  const [gender, setGender] = useState(item.gender ?? "");
  const [sortOrder, setSortOrder] = useState(item.sortOrder);
  const [khoi, setKhoi] = useState<string[]>(item.autoIncludeKhoi ? item.autoIncludeKhoi.split(",") : []);
  const [busy, setBusy] = useState(false);

  const dirty =
    name !== item.name ||
    unit !== item.unit ||
    gender !== (item.gender ?? "") ||
    sortOrder !== item.sortOrder ||
    khoi.join(",") !== item.autoIncludeKhoi;

  async function patch(data: Record<string, unknown>, done: string) {
    const stopping = data.isActive === false;
    const ok = await confirmTicket(
      "isActive" in data
        ? {
            title: stopping ? `Ngừng dùng "${item.name}"?` : `Dùng lại "${item.name}"?`,
            body: stopping ? "Vật phẩm không còn hiện khi tạo yêu cầu mới. Lịch sử cấp phát giữ nguyên." : "Vật phẩm hiện lại khi tạo yêu cầu.",
            confirmLabel: stopping ? "Ngừng dùng" : "Dùng lại",
            tone: stopping ? "danger" : "primary",
          }
        : { title: `Lưu thay đổi của "${item.name}"?`, confirmLabel: "Lưu" },
    );
    if (!ok) return;
    setBusy(true);
    try {
      await uniformMutate(`/api/uniform/catalog/items/${item.id}`, data, "PATCH", ok);
      toast(done, "success");
      onChanged();
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={cn("overflow-hidden rounded-xl border border-border bg-surface", !item.isActive && "opacity-70")}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        // Điện thoại (Thy 05/11/2026): tên + mã dòng 1, giới tính · số size dòng 2 (thụt theo tên).
        className="w-full flex items-center gap-2.5 px-5 py-3 text-left hover:bg-app/50 transition-colors max-md:flex-wrap max-md:gap-x-2 max-md:gap-y-0.5 max-md:px-4"
      >
        {open ? <ChevronDown size={16} className="text-muted shrink-0" /> : <ChevronRight size={16} className="text-muted shrink-0" />}
        <span className="font-semibold text-main">{item.name}</span>
        <span className="text-xs text-muted">{item.code}</span>
        {!item.isActive && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">đã ngừng</span>}
        <span className="ml-auto text-xs text-muted max-md:ml-6 max-md:basis-full">
          {item.gender ? GENDER_LABELS[item.gender] : "Nam + nữ"} · {item.hasSize ? `${item.sizes.length} size` : "không theo size"}
        </span>
      </button>

      {open && (
        <div className="border-t border-border px-5 py-4 space-y-4 max-md:px-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 max-md:grid-cols-2">
            <label className="text-xs text-muted space-y-1 max-md:col-span-2">
              <span>Tên</span>
              <input value={name} onChange={(e) => setName(e.target.value)} className={cn(inputCls, "w-full")} />
            </label>
            <label className="text-xs text-muted space-y-1">
              <span>Đơn vị</span>
              <input value={unit} onChange={(e) => setUnit(e.target.value)} className={cn(inputCls, "w-full")} />
            </label>
            <label className="text-xs text-muted space-y-1">
              <span>Giới tính áp dụng</span>
              <select value={gender} onChange={(e) => setGender(e.target.value)} className={cn(inputCls, "w-full")}>
                <option value="">Cả nam và nữ</option>
                {Object.entries(GENDER_LABELS).map(([v, l]) => <option key={v} value={v}>Chỉ {l.toLowerCase()}</option>)}
              </select>
            </label>
            <label className="text-xs text-muted space-y-1">
              <span>Thứ tự hiển thị</span>
              <input
                type="number"
                min={0}
                max={9999}
                value={sortOrder}
                onChange={(e) => setSortOrder(Math.max(0, Number(e.target.value) || 0))}
                className={cn(inputCls, "w-full")}
              />
            </label>
          </div>

          <div className="text-xs text-muted space-y-1">
            <span>Tick sẵn khi tạo yêu cầu cho khối</span>
            <div className="flex flex-wrap gap-3 text-sm text-main">
              {KHOI_KEYS.map((k) => (
                <label key={k} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={khoi.includes(k)}
                    onChange={(e) => setKhoi((prev) => (e.target.checked ? KHOI_KEYS.filter((x) => prev.includes(x) || x === k) : prev.filter((x) => x !== k)))}
                  />
                  {KHOI_LABELS[k]}
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 max-md:[&>*]:flex-1 max-md:[&>*]:justify-center max-md:[&>*]:whitespace-nowrap">
            <Button
              size="sm"
              loading={busy}
              disabled={!dirty || !name.trim()}
              onClick={() => patch({ name: name.trim(), unit: unit.trim() || "cái", gender: gender || null, sortOrder, autoIncludeKhoi: khoi.join(",") }, `Đã lưu "${name.trim()}"`)}
            >
              <Save size={14} className="mr-1 inline" />Lưu thay đổi
            </Button>
            <Button
              size="sm"
              variant="ghost"
              loading={busy}
              onClick={() => patch({ isActive: !item.isActive }, item.isActive ? `Đã ngừng "${item.name}"` : `Đã dùng lại "${item.name}"`)}
            >
              {item.isActive ? "Ngừng sử dụng" : "Dùng lại"}
            </Button>
          </div>

          {item.hasSize && <SizeTable item={item} onChanged={onChanged} />}
        </div>
      )}
    </section>
  );
}

function SizeTable({ item, onChanged }: { item: UniformItem; onChanged: () => void }) {
  const { toast } = useToast();
  const [newCode, setNewCode] = useState("");
  const [newNote, setNewNote] = useState("");
  const [busy, setBusy] = useState(false);
  const sizes = [...item.sizes].sort((a, b) => a.sortOrder - b.sortOrder);

  async function add() {
    const ok = await confirmTicket({ title: `Thêm size ${newCode.trim().toUpperCase()} cho "${item.name}"?`, confirmLabel: "Thêm size" });
    if (!ok) return;
    setBusy(true);
    try {
      await uniformMutate("/api/uniform/catalog/sizes", {
        itemId: item.id,
        code: newCode.trim().toUpperCase(),
        sortOrder: (sizes.at(-1)?.sortOrder ?? 0) + 1,
        measurementNote: newNote.trim() || null,
      }, "POST", ok);
      setNewCode("");
      setNewNote("");
      onChanged();
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    // Điện thoại (Thy 05/11/2026): mỗi size một khối — Size · Thứ tự · nút trên một hàng, số đo cả hàng dưới.
    <div className="rounded-lg border border-border overflow-hidden">
      <table className="w-full text-sm max-md:block">
        <thead className="max-md:hidden">
          <tr className="border-b border-border bg-app/50 text-xs text-muted">
            <th className="px-3 py-2 text-left font-medium w-24">Size</th>
            <th className="px-3 py-2 text-left font-medium w-24">Thứ tự</th>
            <th className="px-3 py-2 text-left font-medium">Bảng số đo tham chiếu</th>
            <th className="px-3 py-2 w-40" />
          </tr>
        </thead>
        <tbody className="max-md:block">
          {sizes.map((s) => (
            <SizeRow key={s.id} size={s} onChanged={onChanged} />
          ))}
          <tr className={cn("bg-app/30", SIZE_ROW_PHONE)}>
            <td className={SIZE_TD_PHONE}>
              <span className={SIZE_LABEL_PHONE}>Size mới</span>
              <input value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="vd. 3XL" className={cn(inputCls, "w-20 uppercase")} aria-label="Size mới" />
            </td>
            <td className={cn("text-xs text-muted", SIZE_TD_PHONE)}>
              <span className={SIZE_LABEL_PHONE}>Thứ tự</span>
              <span className="max-md:flex max-md:h-[34px] max-md:items-center">cuối danh sách</span>
            </td>
            <td className={cn(SIZE_TD_PHONE, SIZE_NOTE_PHONE)}>
              <input value={newNote} onChange={(e) => setNewNote(e.target.value)} maxLength={200} placeholder="vd. Ngực 96–100cm" className={cn(inputCls, "w-full")} aria-label="Số đo size mới" />
            </td>
            <td className={cn("text-right", SIZE_TD_PHONE, SIZE_ACT_PHONE)}>
              <Button size="sm" variant="ghost" loading={busy} disabled={!newCode.trim()} onClick={add} className="max-md:whitespace-nowrap">
                <Plus size={14} className="mr-1 inline" />Thêm size
              </Button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function SizeRow({ size, onChanged }: { size: UniformSize; onChanged: () => void }) {
  const { toast } = useToast();
  const [code, setCode] = useState(size.code);
  const [sortOrder, setSortOrder] = useState(size.sortOrder);
  const [note, setNote] = useState(size.measurementNote ?? "");
  const [busy, setBusy] = useState(false);
  const dirty = code !== size.code || sortOrder !== size.sortOrder || note !== (size.measurementNote ?? "");

  async function save() {
    const ok = await confirmTicket({ title: `Lưu size ${code.trim().toUpperCase()}?`, confirmLabel: "Lưu" });
    if (!ok) return;
    setBusy(true);
    try {
      await uniformMutate(`/api/uniform/catalog/sizes/${size.id}`, { code: code.trim().toUpperCase(), sortOrder, measurementNote: note.trim() || null }, "PATCH", ok);
      onChanged();
    } catch (err) {
      toast(errText(err), "error");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const ok = await confirmTicket({ title: `Xoá size ${size.code}?`, body: "Size đã từng được cấp thì không xoá được.", confirmLabel: "Xoá size", tone: "danger" });
    if (!ok) return;
    setBusy(true);
    try {
      await uniformMutate(`/api/uniform/catalog/sizes/${size.id}`, undefined, "DELETE", ok);
      onChanged();
    } catch (err) {
      toast(errText(err), "error");
      setBusy(false);
    }
  }

  return (
    <tr className={cn("border-b border-border/60", SIZE_ROW_PHONE)}>
      <td className={SIZE_TD_PHONE}>
        <span className={SIZE_LABEL_PHONE}>Size</span>
        <input value={code} onChange={(e) => setCode(e.target.value)} className={cn(inputCls, "w-20 uppercase")} aria-label={`Mã size ${size.code}`} />
      </td>
      <td className={SIZE_TD_PHONE}>
        <span className={SIZE_LABEL_PHONE}>Thứ tự</span>
        <input
          type="number"
          min={0}
          max={9999}
          value={sortOrder}
          onChange={(e) => setSortOrder(Math.max(0, Number(e.target.value) || 0))}
          className={cn(inputCls, "w-20")}
          aria-label={`Thứ tự size ${size.code}`}
        />
      </td>
      <td className={cn(SIZE_TD_PHONE, SIZE_NOTE_PHONE)}>
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Chưa có số đo" className={cn(inputCls, "w-full")} aria-label={`Số đo size ${size.code}`} />
      </td>
      <td className={cn("text-right whitespace-nowrap", SIZE_TD_PHONE, SIZE_ACT_PHONE)}>
        {dirty && (
          <Button size="sm" loading={busy} disabled={!code.trim()} onClick={save}>Lưu</Button>
        )}
        <button
          type="button"
          onClick={remove}
          disabled={busy}
          title="Xoá size (chỉ được khi chưa phát sinh yêu cầu / giao dịch kho)"
          className="ml-1 rounded p-1.5 text-muted hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
        >
          <Trash2 size={14} />
        </button>
      </td>
    </tr>
  );
}
