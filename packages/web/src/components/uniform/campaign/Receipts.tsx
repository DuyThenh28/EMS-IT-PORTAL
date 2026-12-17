"use client";
/**
 * ẢNH CHỨNG TỪ KÝ NHẬN (Thy 09/11/2026).
 * Thư ký bấm "Xác nhận đã nhận hàng" ⇒ hộp này hiện ra: chụp ảnh giấy ký nhận ngay bằng camera điện thoại,
 * hoặc chọn ảnh / PDF đã chụp sẵn. Phải có ít nhất 1 ảnh mới xác nhận được. HC xem ở cột "Chứng từ" của
 * Theo dõi đăng ký. Ảnh được thu nhỏ trên máy (cạnh dài 1800px, JPEG) trước khi tải để đi nhanh trên 4G.
 */
import { useEffect, useRef, useState } from "react";
import { Camera, FileText, ImagePlus, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { CONFIRMED_IN_DIALOG } from "@/components/ui/confirm";
import { readResponseBody, responseErrorMessage } from "@/lib/fetcher";
import { cn } from "@/lib/utils";
import { FileViewer, type ViewTarget } from "./FileViewer";
import { API, campaignCall, dmy } from "./shared";

export interface ReceiptFile { id: string; fileName: string; mimeType: string; createdAt: string }

const MAX_FILES = 5; // tối đa mỗi đơn vị — có ảnh rồi là khoá, không thêm sau
const isPdf = (m: string) => m.includes("pdf");
export const receiptUrl = (cid: string, f: { id: string }) => `${API}/${cid}/files/${f.id}`;

/** Thu nhỏ ảnh về JPEG (cạnh dài ≤ 1800px). Trình duyệt không đọc được (HEIC trên Chrome…) ⇒ giữ file gốc. */
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size < 400_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * k);
    canvas.height = Math.round(bmp.height * k);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

async function uploadReceipts(url: string, files: File[]) {
  const fd = new FormData();
  for (const f of files) fd.append("files", f);
  const res = await fetch(url, { method: "POST", body: fd, credentials: "include" });
  if (!res.ok) throw new Error(responseErrorMessage(await readResponseBody(res), res.status));
}

/** Điện thoại / máy tính bảng (màn cảm ứng): input capture mở thẳng camera sau. Máy tính: trình duyệt bỏ qua capture. */
const isTouchDevice = () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

/**
 * CHỤP BẰNG WEBCAM trên máy tính (Thy 23/11/2026 — trước đây "Chụp ảnh" trên máy tính chỉ mở hộp chọn file).
 * Xem trước → Chụp → Dùng ảnh này / Chụp lại. Không có camera hoặc chưa cho quyền ⇒ báo rõ, gợi ý Chọn ảnh có sẵn.
 */
function WebcamModal({ onClose, onShot }: { onClose: () => void; onShot: (f: File) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setError("Trình duyệt này không mở được camera. Dùng nút Chọn ảnh có sẵn."); return; }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play().catch(() => undefined); }
        setReady(true);
      } catch (e) {
        const name = (e as { name?: string })?.name;
        setError(name === "NotAllowedError" || name === "SecurityError"
          ? "Chưa cho phép dùng camera. Bấm biểu tượng camera trên thanh địa chỉ để cho phép rồi mở lại, hoặc dùng Chọn ảnh có sẵn."
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "Máy này không có camera. Chụp giấy bằng điện thoại rồi dùng Chọn ảnh có sẵn."
            : name === "NotReadableError" ? "Camera đang được ứng dụng khác dùng (Teams, Zoom…). Tắt ứng dụng đó rồi thử lại." : "Không mở được camera. Dùng nút Chọn ảnh có sẵn.");
      }
    })();
    return () => { cancelled = true; streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; };
  }, []);
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);

  async function snap() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth; canvas.height = v.videoHeight;
    canvas.getContext("2d")!.drawImage(v, 0, 0);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88));
    if (!blob) return;
    const d = new Date();
    const file = new File([blob], `chung-tu-${d.getHours()}${String(d.getMinutes()).padStart(2, "0")}${String(d.getSeconds()).padStart(2, "0")}.jpg`, { type: "image/jpeg" });
    setShot({ file, url: URL.createObjectURL(blob) });
  }

  return (
    <Modal open onClose={onClose} title="Chụp ảnh chứng từ" maxWidthClass="w-[min(calc(100vw-2rem),44rem)]">
      <div className="space-y-3 text-sm">
        {error ? (
          <p className="rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">{error}</p>
        ) : (
          <>
            <div className="relative aspect-video overflow-hidden rounded-lg bg-black">
              {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
              <video ref={videoRef} playsInline muted className={cn("h-full w-full object-contain", shot && "hidden")} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {shot && <img src={shot.url} alt="Ảnh vừa chụp" className="h-full w-full object-contain" />}
              {!ready && !shot && <p className="absolute inset-0 grid place-items-center text-white/80">Đang mở camera…</p>}
            </div>
            <p className="text-xs text-muted">Đặt giấy ký nhận sát camera, đủ sáng, thấy rõ chữ ký. Nhiều trang thì chụp từng trang.</p>
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>{error ? "Đóng" : "Huỷ"}</Button>
          {!error && (shot ? (
            <>
              <Button type="button" variant="secondary" size="sm" onClick={() => setShot(null)}><RotateCcw size={14} className="mr-1" />Chụp lại</Button>
              <Button type="button" size="sm" onClick={() => { onShot(shot.file); onClose(); }}>Dùng ảnh này</Button>
            </>
          ) : (
            <Button type="button" size="sm" onClick={snap} disabled={!ready}><Camera size={14} className="mr-1" />Chụp</Button>
          ))}
        </div>
      </div>
    </Modal>
  );
}

/** Dải ảnh nhỏ — bấm mở hộp xem (ảnh / PDF) có nút Tải về. */
export function ReceiptThumbs({ cid, files, size = "md" }: { cid: string; files: ReceiptFile[]; size?: "sm" | "md" }) {
  const [view, setView] = useState<ViewTarget | null>(null);
  const box = size === "sm" ? "h-10 w-10" : "h-20 w-20";
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {files.map((f, i) => (
          <button key={f.id} type="button" onClick={() => setView({ name: f.fileName || `Chứng từ ${i + 1}`, url: receiptUrl(cid, f), downloadUrl: `${receiptUrl(cid, f)}?download=1`, mimeType: f.mimeType })}
            title={`${f.fileName} · ${dmy(f.createdAt)}`} aria-label={`Xem chứng từ ${i + 1}`}
            className={cn("grid shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-app hover:ring-2 hover:ring-turquoise/50", box)}>
            {isPdf(f.mimeType) ? <FileText size={size === "sm" ? 16 : 24} className="text-muted" />
              // eslint-disable-next-line @next/next/no-img-element
              : <img src={receiptUrl(cid, f)} alt={`Chứng từ ${i + 1}`} className="h-full w-full object-cover" loading="lazy" />}
          </button>
        ))}
      </div>
      <FileViewer target={view} onClose={() => setView(null)} />
    </>
  );
}

/**
 * mode "confirm": chụp/chọn ảnh rồi XÁC NHẬN đã nhận hàng (bắt buộc ≥ 1 ảnh, kể cả ảnh đã tải trước).
 * mode "add": chỉ bổ sung ảnh (vd đơn vị đã được tự xác nhận sau 7 ngày).
 */
export function ReceiptModal({ cid, uid, mode, existing, summary, onClose, onDone, special }: {
  cid: string; uid: string; mode: "confirm" | "add"; existing: ReceiptFile[]; summary?: React.ReactNode;
  onClose: () => void; onDone: () => void;
  /** Cấp đặc biệt (Thy 23/11/2026): uid = id lượt cấp; tải ảnh + xác nhận theo đường dẫn của lượt đó. */
  special?: boolean;
}) {
  const base = special ? `${API}/${cid}/special/${uid}` : `${API}/${cid}/units/${uid}`;
  const { toast } = useToast();
  const camRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ file: File; url: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [webcam, setWebcam] = useState(false);
  useEffect(() => () => picked.forEach((p) => URL.revokeObjectURL(p.url)), [picked]);

  async function add(list: FileList | File[] | null) {
    const files = [...(list ?? [])];
    if (!files.length) return;
    const room = MAX_FILES - existing.length - picked.length;
    if (files.length > room) toast(`Mỗi lần tối đa ${MAX_FILES} ảnh`, "error");
    const ok = await Promise.all(files.slice(0, Math.max(0, room)).map(shrink));
    setPicked((xs) => [...xs, ...ok.map((file) => ({ file, url: URL.createObjectURL(file) }))]);
  }

  const total = existing.length + picked.length;
  async function submit() {
    if (!total) return;
    setBusy(true);
    try {
      if (picked.length) await uploadReceipts(`${base}/receipts`, picked.map((p) => p.file));
      if (mode === "confirm") await campaignCall(`${base}/confirm`, special ? {} : { issues: [] }, "POST", CONFIRMED_IN_DIALOG);
      toast(mode === "confirm" ? (special ? "Đã xác nhận đã nhận" : "Đã xác nhận nhận hàng") : "Đã bổ sung chứng từ", "success");
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Lỗi", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={busy ? () => {} : onClose} title={mode === "confirm" ? (special ? "Xác nhận người nhận đã nhận áo" : "Xác nhận đơn vị đã nhận hàng") : "Bổ sung chứng từ ký nhận"} maxWidthClass="w-[min(calc(100vw-2rem),36rem)]" centered>
      <div className="space-y-4 text-sm">
        {summary}
        <div className="space-y-2">
          <p className="font-medium text-main">Ảnh chứng từ ký nhận <span className="font-normal text-muted">· giấy ký nhận hàng đã có chữ ký</span></p>
          {/* Điện thoại: "Chụp ảnh" mở thẳng camera sau; "Chọn ảnh có sẵn" lấy ảnh đã chụp trước / file PDF. */}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => (isTouchDevice() ? camRef.current?.click() : setWebcam(true))} disabled={busy || existing.length + picked.length >= MAX_FILES}
              className="flex h-14 items-center justify-center gap-2 rounded-lg border-2 border-dashed border-turquoise/60 bg-turquoise/5 font-medium text-main hover:bg-turquoise/10 disabled:opacity-50">
              <Camera size={18} /> Chụp ảnh
            </button>
            <button type="button" onClick={() => pickRef.current?.click()} disabled={busy || existing.length + picked.length >= MAX_FILES}
              className="flex h-14 items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border font-medium text-main hover:bg-app disabled:opacity-50">
              <ImagePlus size={18} /> Chọn ảnh có sẵn
            </button>
          </div>
          {webcam && <WebcamModal onClose={() => setWebcam(false)} onShot={(f) => add([f])} />}
          <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
          <input ref={pickRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
          {existing.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs text-muted">Đã tải trước đó</p>
              <ReceiptThumbs cid={cid} files={existing} />
            </div>
          )}
          {picked.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {picked.map((p, i) => (
                <div key={p.url} className="relative h-20 w-20 overflow-hidden rounded-lg border border-border bg-app">
                  {isPdf(p.file.type) ? <div className="grid h-full place-items-center"><FileText size={24} className="text-muted" /></div>
                    // eslint-disable-next-line @next/next/no-img-element
                    : <img src={p.url} alt={`Ảnh mới ${i + 1}`} className="h-full w-full object-cover" />}
                  <button type="button" onClick={() => setPicked((xs) => xs.filter((x) => x !== p))} disabled={busy} aria-label={`Bỏ ảnh ${i + 1}`}
                    className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"><X size={14} /></button>
                </div>
              ))}
            </div>
          )}
          {total === 0 && <p className="text-xs text-amber-800 dark:text-amber-200">Cần ít nhất 1 ảnh chứng từ để {mode === "confirm" ? "xác nhận" : "lưu"}.</p>}
          <p className="text-xs text-muted">Chụp đủ các trang giấy ký nhận (tối đa {MAX_FILES} ảnh). Sau khi {mode === "confirm" ? "xác nhận" : "lưu"}, ảnh được khoá — không thêm hay xoá được nữa.</p>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={busy}>Huỷ</Button>
          <Button type="button" size="sm" onClick={submit} loading={busy} disabled={mode === "confirm" ? total === 0 : picked.length === 0}>
            {mode === "confirm" ? (special ? "Xác nhận đã nhận" : "Xác nhận đã nhận hàng") : `Lưu ${picked.length || ""} ảnh`.trim()}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
