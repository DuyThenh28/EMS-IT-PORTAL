"use client";
/**
 * CHỜ ĐỔI SIZE — trên trang chi tiết yêu cầu (chốt 30/09/2026).
 *
 * HC: nhận lại áo cũ RỒI mới gửi size mới — một nút "Nhận lại áo cũ & gửi size
 * mới": kho +size cũ, −size mới (chặn nếu size mới hết). Hết size thì "Không đổi
 * được" + lý do ⇒ NV giữ size cũ. Cả hai đều đưa dòng về chờ thư ký xác nhận.
 * Thư ký: chỉ xem đang chờ HC đổi gì.
 */
import { useState } from "react";
import { Repeat } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { OmCodeInput } from "@/components/uniform/OmCodeInput";
import { itemQty, type UniformRequestLine } from "@/types/uniform";
import { cn } from "@/lib/utils";

const inputCls =
  "rounded-lg border border-border bg-surface px-2 py-1 text-xs text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40";

export function ExchangePanel({
  lines,
  isHc,
  busy,
  sizeCode,
  onHandOf,
  floorOf,
  onResolve,
}: {
  /** Dòng đang EXCHANGE_PENDING. */
  lines: UniformRequestLine[];
  isHc: boolean;
  busy: boolean;
  sizeCode: (itemId: string, sizeId: string | null) => string;
  /** Tồn kho của món + size (HC). */
  onHandOf: (itemId: string, sizeId: string) => number;
  /** Ngày gửi áo đổi sớm nhất (YYYY-MM-DD): không trước lần gửi đầu / ngày thư ký báo đổi. */
  floorOf: (exchangeId: string) => string | null;
  onResolve: (exchangeId: string, body: { action: "DONE"; omCode?: string; deliveryDate?: string } | { action: "REJECT"; reason: string }) => void;
}) {
  if (lines.length === 0) return null;
  return (
    <section id="doi-size" className="scroll-mt-20 overflow-hidden rounded-xl border border-amber-300 bg-amber-50/50">
      {/* Điện thoại (Thy 05/11/2026): lời dặn xuống dưới tiêu đề, không ép tiêu đề bẻ dòng. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-amber-200 px-4 py-3 md:flex-nowrap md:px-5">
        <Repeat size={15} className="shrink-0 text-amber-700" />
        <h2 className="whitespace-nowrap text-sm font-semibold text-amber-900">Chờ đổi size ({lines.length})</h2>
        <span className="text-xs text-amber-800 max-md:basis-full">
          {isHc ? "Nhận lại áo cũ rồi bấm gửi size mới — kho tự cộng size cũ, trừ size mới." : "Gửi áo cũ về Hành chính. P.HC gửi size mới xong sẽ báo email để thử lại."}
        </span>
      </div>
      <div className="divide-y divide-amber-200/70">
        {lines.map((line) => {
          const ex = line.exchanges?.find((e) => e.status === "REQUESTED");
          if (!ex) return null;
          return <ExchangeRow key={line.id} line={line} ex={ex} isHc={isHc} busy={busy} sizeCode={sizeCode} onHandOf={onHandOf} floor={floorOf(ex.id)} onResolve={onResolve} />;
        })}
      </div>
    </section>
  );
}

function ExchangeRow({
  line,
  ex,
  isHc,
  busy,
  sizeCode,
  onHandOf,
  floor,
  onResolve,
}: {
  line: UniformRequestLine;
  ex: NonNullable<UniformRequestLine["exchanges"]>[number];
  isHc: boolean;
  busy: boolean;
  sizeCode: (itemId: string, sizeId: string | null) => string;
  onHandOf: (itemId: string, sizeId: string) => number;
  floor: string | null;
  onResolve: (exchangeId: string, body: { action: "DONE"; omCode?: string; deliveryDate?: string } | { action: "REJECT"; reason: string }) => void;
}) {
  // Đề xuất sẵn mã OM của đợt đã cấp dòng này (thường gửi đổi cùng phiếu) — sửa được,
  // gõ vào thì hiện danh sách mã OM dùng gần đây.
  const [omCode, setOmCode] = useState(line.issues.at(-1)?.omCode ?? "");
  // Điền sẵn hôm nay (hoặc mốc nhỏ nhất nếu muộn hơn) — HC sửa được; mail báo thư ký cần ngày này.
  const [deliveryDate, setDeliveryDate] = useState(() => {
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });
    return floor && floor > today ? floor : today;
  });
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const stock = isHc ? onHandOf(line.itemId, ex.toSizeId) : 0;
  const short = isHc && stock < ex.quantity;
  // Áo đổi gửi SAU lần gửi đầu và sau khi thư ký báo đổi (06/10/2026) — server cũng chặn.
  const tooEarly = !!deliveryDate && !!floor && deliveryDate < floor;
  const floorText = floor ? floor.split("-").reverse().join("/") : "";

  return (
    <div className="flex flex-wrap items-start gap-x-6 gap-y-2.5 px-4 py-3 text-sm md:px-5">
      <div className="min-w-[220px] max-md:w-full max-md:min-w-0">
        <p className="font-medium text-main">{line.employeeName}</p>
        <p className="text-xs text-muted">
          {itemQty(line.item.name, ex.quantity)} ·{" "}
          <span className="font-semibold text-main">{sizeCode(line.itemId, ex.fromSizeId)} → {sizeCode(line.itemId, ex.toSizeId)}</span>
        </p>
        <p className="text-xs text-amber-800">Lý do: {ex.reason}</p>
        {ex.returnOmCode && (
          <p className="text-xs text-muted">
            Áo cũ gửi về: <span className="font-medium text-main">{ex.returnShipDate ? ex.returnShipDate.slice(0, 10).split("-").reverse().join("/") : "—"}</span> · OM{" "}
            <span className="font-medium text-main">{ex.returnOmCode}</span>
          </p>
        )}
      </div>

      {isHc && !rejecting && (
        // Điện thoại: Mã OM | Ngày gửi chia đôi; tồn size; nút chính rộng hết, "Không đổi được" bên dưới.
        <div className="flex flex-wrap items-center gap-2 max-md:grid max-md:w-full max-md:grid-cols-2">
          <OmCodeInput value={omCode} onChange={setOmCode} placeholder="Mã OM (nếu có)" className="w-40 py-1 text-xs max-md:h-9 max-md:w-full max-md:min-w-0 max-md:text-sm" />
          <span className="flex min-w-0 flex-col">
            <input
              type="date"
              value={deliveryDate}
              min={floor ?? undefined}
              onChange={(e) => setDeliveryDate(e.target.value)}
              className={cn(inputCls, "max-md:h-9 max-md:w-full max-md:min-w-0 max-md:text-sm", tooEarly && "border-red-500 ring-1 ring-red-500")}
              aria-label="Ngày gửi áo đổi"
              aria-invalid={tooEarly}
              title={floor ? `Không trước ${floorText} (ngày gửi lần đầu / ngày thư ký báo đổi)` : undefined}
            />
            {tooEarly && <span className="mt-0.5 text-[11px] text-red-700">Không trước {floorText}</span>}
          </span>
          <span className={cn("text-[11px] max-md:col-span-2", short ? "font-medium text-red-700" : "text-muted")}>
            tồn size {sizeCode(line.itemId, ex.toSizeId)}: {stock}
          </span>
          <Button
            size="sm"
            className="max-md:col-span-2 max-md:h-10 max-md:justify-center"
            loading={busy}
            disabled={short || tooEarly}
            title={short ? "Size mới không đủ tồn — nhập kho trước hoặc bấm Không đổi được" : tooEarly ? `Ngày gửi không trước ${floorText}` : undefined}
            onClick={() => onResolve(ex.id, { action: "DONE", omCode: omCode.trim() || undefined, deliveryDate: deliveryDate || undefined })}
          >
            Nhận lại áo cũ &amp; gửi size mới
          </Button>
          <Button size="sm" variant="ghost" className="max-md:col-span-2 max-md:justify-center" disabled={busy} onClick={() => setRejecting(true)}>Không đổi được</Button>
        </div>
      )}

      {isHc && rejecting && (
        <div className="flex flex-wrap items-center gap-2 max-md:grid max-md:w-full max-md:grid-cols-2">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            placeholder="Lý do, vd. hết size L"
            className={cn(inputCls, "w-64 max-md:col-span-2 max-md:h-9 max-md:w-full max-md:text-sm")}
            autoFocus
          />
          <Button size="sm" variant="danger" className="max-md:justify-center" loading={busy} disabled={!reason.trim()} onClick={() => onResolve(ex.id, { action: "REJECT", reason: reason.trim() })}>
            Xác nhận không đổi
          </Button>
          <Button size="sm" variant="ghost" className="max-md:justify-center" disabled={busy} onClick={() => setRejecting(false)}>Quay lại</Button>
        </div>
      )}

      {!isHc && <span className="text-xs text-amber-800">Đang chờ Hành chính đổi size</span>}
    </div>
  );
}
