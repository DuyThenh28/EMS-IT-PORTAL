"use client";

import { useEffect, useState, useRef } from "react";
import QRCode from "qrcode";
import {
  QrCode,
  Download,
  Printer,
  Copy,
  Check,
  Building2,
  MapPin,
  Users,
  Calendar,
  ChevronDown,
} from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { formatRoomDisplayName } from "@/lib/utils";
import type { Room, Booking } from "@/types";

interface RoomQrModalProps {
  open: boolean;
  onClose: () => void;
  selectedRoom?: Room | null;
  booking?: Booking | null;
  rooms?: Room[];
  onSelectRoom?: (room: Room) => void;
}

function formatDateTime(iso?: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? "—"
    : d.toLocaleString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
}

export function RoomQrModal({
  open,
  onClose,
  selectedRoom,
  booking,
  rooms = [],
  onSelectRoom,
}: RoomQrModalProps) {
  const [currentRoom, setCurrentRoom] = useState<Room | null>(selectedRoom || null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selectedRoom) {
      setCurrentRoom(selectedRoom);
    } else if (booking?.room) {
      setCurrentRoom(booking.room as Room);
    } else if (rooms.length > 0) {
      setCurrentRoom((prev) => prev ?? rooms[0]);
    }
  }, [selectedRoom, booking, rooms]);

  const qrUrl = typeof window !== "undefined"
    ? booking
      ? `${window.location.origin}/bookings/confirm?bookingId=${encodeURIComponent(booking.id)}`
      : currentRoom
      ? `${window.location.origin}/bookings/confirm?roomId=${encodeURIComponent(currentRoom.id)}`
      : ""
    : "";

  useEffect(() => {
    if (!qrUrl) {
      setQrDataUrl(null);
      return;
    }

    QRCode.toDataURL(qrUrl, {
      width: 400,
      margin: 2,
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
      errorCorrectionLevel: "H",
    })
      .then((url) => setQrDataUrl(url))
      .catch((err) => {
        console.error("Lỗi tạo mã QR:", err);
        setQrDataUrl(null);
      });
  }, [qrUrl]);

  const handleCopyLink = async () => {
    if (!qrUrl) return;
    try {
      await navigator.clipboard.writeText(qrUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  const handlePrint = () => {
    if (!printRef.current) return;
    const printWindow = window.open("", "_blank");
    if (!printWindow) return;

    const roomName = currentRoom ? formatRoomDisplayName(currentRoom) : "Phòng họp";
    const capacity = currentRoom?.capacity ? `${currentRoom.capacity} người` : "";
    const location = currentRoom?.location || "";

    const titleText = booking ? booking.title : roomName;
    const metaHtml = booking
      ? `<span>📍 ${roomName}</span><span>🕒 ${formatDateTime(booking.startTime)} - ${formatDateTime(booking.endTime)}</span>`
      : `${capacity ? `<span>👥 Sức chứa: ${capacity}</span>` : ""}${location ? `<span>📍 ${location}</span>` : ""}`;
    const instructionText = booking
      ? "Quét mã để Check-in tham gia cuộc họp"
      : "Quét mã để Check-in phòng họp";
    const subText = booking
      ? "Dùng camera điện thoại hoặc Zalo để quét mã check-in xác nhận tham dự cuộc họp này."
      : "Dùng camera điện thoại hoặc Zalo để quét mã khi vào họp.<br/>Hệ thống tự động xác nhận người tham gia &amp; kích hoạt phòng.";

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Mã QR Check-in - ${titleText}</title>
          <style>
            @page {
              size: A4 portrait;
              margin: 1.5cm;
            }
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
              color: #0f172a;
              margin: 0;
              padding: 40px 20px;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              min-height: 80vh;
              text-align: center;
            }
            .card {
              border: 3px solid #0f172a;
              border-radius: 24px;
              padding: 48px;
              max-width: 480px;
              width: 100%;
              box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.1);
            }
            .company {
              font-size: 13px;
              letter-spacing: 3px;
              text-transform: uppercase;
              color: #64748b;
              font-weight: 700;
              margin-bottom: 8px;
            }
            .title {
              font-size: 26px;
              font-weight: 800;
              color: #0f172a;
              margin: 0 0 12px;
              line-height: 1.3;
            }
            .meta {
              font-size: 14px;
              color: #475569;
              margin-bottom: 28px;
              display: flex;
              flex-direction: column;
              gap: 6px;
              align-items: center;
            }
            .qr-wrapper {
              display: inline-block;
              background: #fff;
              padding: 16px;
              border: 2px dashed #cbd5e1;
              border-radius: 16px;
              margin-bottom: 24px;
            }
            .qr-wrapper img {
              width: 260px;
              height: 260px;
              display: block;
            }
            .instruction {
              font-size: 17px;
              font-weight: 700;
              color: #0d9488;
              margin: 0 0 8px;
            }
            .subtext {
              font-size: 13px;
              color: #64748b;
              line-height: 1.5;
              margin: 0 0 16px;
            }
            .link {
              font-size: 11px;
              color: #94a3b8;
              word-break: break-all;
            }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="company">EMS Meeting Portal</div>
            <h1 class="title">${titleText}</h1>
            <div class="meta">
              ${metaHtml}
            </div>
            <div class="qr-wrapper">
              <img src="${qrDataUrl}" alt="QR Code" />
            </div>
            <p class="instruction">${instructionText}</p>
            <p class="subtext">
              ${subText}
            </p>
            <div class="link">${qrUrl}</div>
          </div>
          <script>
            window.onload = function() {
              window.print();
              window.onafterprint = function() { window.close(); };
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  if (!open) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={booking ? "Mã QR Check-in Cuộc Họp" : "Mã QR Check-in Phòng Họp"}
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4 pt-1">
        {/* If no booking & multiple rooms: allow switching room */}
        {!booking && rooms.length > 1 && (
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-muted uppercase tracking-wider block">
              Chọn phòng họp
            </label>
            <div className="relative">
              <select
                aria-label="Chọn phòng họp"
                value={currentRoom?.id || ""}
                onChange={(e) => {
                  const r = rooms.find((x) => x.id === e.target.value);
                  if (r) {
                    setCurrentRoom(r);
                    onSelectRoom?.(r);
                  }
                }}
                className="w-full appearance-none rounded-xl border border-border bg-surface px-3 py-2 text-sm text-main focus:outline-none focus:ring-2 focus:ring-turquoise pr-9 cursor-pointer"
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {formatRoomDisplayName(r)} (Sức chứa: {r.capacity})
                  </option>
                ))}
              </select>
              <ChevronDown
                size={16}
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted"
              />
            </div>
          </div>
        )}

        {/* Meeting Information card if booking is provided */}
        {booking ? (
          <div className="rounded-xl border border-border bg-muted/5 p-3.5 space-y-2">
            <h3 className="font-bold text-main text-sm leading-snug">
              {booking.title}
            </h3>
            <div className="space-y-1 text-xs text-muted">
              {currentRoom && (
                <div className="flex items-center gap-2">
                  <MapPin size={13} className="text-teal-600 shrink-0" />
                  <span className="font-medium text-main">{formatRoomDisplayName(currentRoom)}</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <Calendar size={13} className="text-teal-600 shrink-0" />
                <span>{formatDateTime(booking.startTime)} – {formatDateTime(booking.endTime)}</span>
              </div>
            </div>
          </div>
        ) : (
          currentRoom && (
            <div className="rounded-xl border border-border bg-muted/5 p-3.5 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-main text-base">
                  {formatRoomDisplayName(currentRoom)}
                </h3>
                <div className="flex items-center gap-3 text-xs text-muted mt-1">
                  <span className="inline-flex items-center gap-1">
                    <Users size={13} />
                    {currentRoom.capacity} chỗ
                  </span>
                  {currentRoom.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={13} />
                      {currentRoom.location}
                    </span>
                  )}
                  {currentRoom.roomType === "VIP" && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-navy text-white">
                      Cần duyệt
                    </span>
                  )}
                </div>
              </div>
            </div>
          )
        )}

        {/* QR Code Display Frame */}
        <div
          ref={printRef}
          className="flex flex-col items-center justify-center p-6 bg-white dark:bg-slate-900 rounded-2xl border-2 border-dashed border-border shadow-inner"
        >
          {qrDataUrl ? (
            <div className="space-y-3 flex flex-col items-center">
              <div className="p-3 bg-white rounded-xl shadow-md border border-slate-200">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrDataUrl}
                  alt={`QR Check-in ${booking?.title || currentRoom?.name}`}
                  className="w-56 h-56 object-contain"
                />
              </div>
              <p className="text-xs font-medium text-muted text-center max-w-[280px]">
                {booking
                  ? "Quét mã để check-in tham gia cuộc họp này."
                  : "Mã QR tĩnh dán tại cửa phòng. Quét để check-in cuộc họp đang diễn ra."}
              </p>
            </div>
          ) : (
            <div className="py-16 text-center text-muted text-sm">
              Đang tạo mã QR...
            </div>
          )}
        </div>

        {/* URL and Copy */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={qrUrl}
              className="flex-1 text-xs bg-muted/10 border border-border rounded-lg px-3 py-2 text-muted select-all focus:outline-none"
              title="Link check-in"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={handleCopyLink}
              className="shrink-0 gap-1.5 h-8.5"
              title="Sao chép link"
            >
              {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
              <span className="text-xs">{copied ? "Đã chép" : "Chép"}</span>
            </Button>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-3 pt-2">
          {qrDataUrl && (
            <a
              href={qrDataUrl}
              download={`QR_CheckIn_${(booking?.title || currentRoom?.name || "Meeting").replace(/\s+/g, "_")}.png`}
              className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold bg-turquoise text-navy hover:bg-turquoise/90 transition-all shadow-sm"
            >
              <Download size={15} />
              <span>Tải ảnh PNG</span>
            </a>
          )}
          <Button
            type="button"
            variant="secondary"
            onClick={handlePrint}
            className="flex-1 gap-2 py-2.5 rounded-xl text-xs font-semibold border-border hover:bg-muted/10"
          >
            <Printer size={15} />
            <span>{booking ? "In mã QR họp" : "In mã dán cửa"}</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
}
