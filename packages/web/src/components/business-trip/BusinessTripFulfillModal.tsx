"use client";
import React, { useEffect, useState } from "react";
import { X, Plane, Hotel, Car, CheckCircle2, Loader2, Paperclip, Upload } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import type { BusinessTripRequest } from "@/types/business-trip";
import { resolveAirlineFromFlightCode } from "@/lib/business-trip-flight-ui";

const PLACEHOLDER_PNR = "CHUA_CAP_PNR";
const PLACEHOLDER_FLIGHT = "CHUA_CO_MA_BAY";

function cleanTicketVal(val: string | null | undefined): string {
  if (!val) return "";
  const trimmed = val.trim();
  if (trimmed === PLACEHOLDER_PNR || trimmed === PLACEHOLDER_FLIGHT) return "";
  return trimmed;
}

function buildInitialItineraries(trip: BusinessTripRequest) {
  const adminAtts = Array.isArray(trip.adminAttachments) ? trip.adminAttachments : [];
  const defaultPaxEmails = (trip.participants || [])
    .map((p) => (p.businessEmail || "").trim())
    .filter(Boolean);

  return (trip.itineraries || []).map((it) => {
    const matchedAdminAtt = adminAtts.find(
      (att) => att?.itineraryId && it.id && att.itineraryId === it.id && att.fileUrl
    );
    const resolvedFileUrl =
      it.ticketFileUrl ||
      it.ticketAttachmentUrl ||
      matchedAdminAtt?.fileUrl ||
      "";
    const resolvedFileName =
      matchedAdminAtt?.fileName ||
      (resolvedFileUrl
        ? decodeURIComponent(resolvedFileUrl.split("/").pop() || "ve-may-bay.pdf")
        : "");
    const rawPrice =
      it.ticketPrice !== undefined && it.ticketPrice !== null
        ? Number(it.ticketPrice)
        : it.actualCost !== undefined && it.actualCost !== null
          ? Number(it.actualCost)
          : 0;

    return {
      id: it.id!,
      fromLocation: it.fromLocation,
      toLocation: it.toLocation,
      bookingCode: cleanTicketVal(it.pnr) || cleanTicketVal(it.bookingCode),
      flightNumber:
        cleanTicketVal(it.flightCode) ||
        cleanTicketVal(it.flightNumber) ||
        cleanTicketVal(it.provisionalFlightNumber),
      actualCost: isNaN(rawPrice) ? 0 : rawPrice,
      adminNotes: it.ticketNote || it.adminNotes || it.provisionalNote || "",
      ticketAttachmentUrl: resolvedFileUrl,
      ticketFileName: resolvedFileName,
      fileRemoved: false,
      passengerEmails:
        Array.isArray(it.passengerEmails) && it.passengerEmails.length > 0
          ? it.passengerEmails
          : defaultPaxEmails,
    };
  });
}

function buildInitialStays(trip: BusinessTripRequest) {
  return (trip.stays || []).map((st) => ({
    id: st.id!,
    location: st.location,
    stayType: st.stayType,
    hotelName: st.hotelName || "",
    confirmedHotelName: st.confirmedHotelName || st.hotelName || "",
    bookingCode: st.bookingCode || "",
    actualCost: st.actualCost !== undefined && st.actualCost !== null ? Number(st.actualCost) : 0,
    adminNotes: st.adminNotes || "",
    passengerEmails: Array.isArray(st.passengerEmails) ? st.passengerEmails : [],
  }));
}

function buildInitialCars(trip: BusinessTripRequest) {
  return (trip.carRequests || []).map((c) => ({
    id: c.id!,
    pickupPoint: c.pickupPoint,
    dropoffPoint: c.dropoffPoint,
    carMethod: c.carMethod || "COMPANY_CAR",
    assignedCarNumber: c.assignedCarNumber || "",
    driverName: c.driverName || "",
    driverPhone: c.driverPhone || "",
    status: c.status || "ASSIGNED",
    adminNotes: c.adminNotes || "",
  }));
}

interface FulfillModalProps {
  trip: BusinessTripRequest;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function BusinessTripFulfillModal({
  trip,
  isOpen,
  onClose,
  onSuccess,
}: FulfillModalProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [uploadingLegId, setUploadingLegId] = useState<string | null>(null);
  const [adminComment, setAdminComment] = useState("");

  // Quản lý state cho vé máy bay, chỗ ở & điều xe
  const [itineraries, setItineraries] = useState(() => buildInitialItineraries(trip));
  const [stays, setStays] = useState(() => buildInitialStays(trip));
  const [carRequests, setCarRequests] = useState(() => buildInitialCars(trip));

  // Đồng bộ lại toàn bộ state từ dữ liệu `trip` mới nhất mỗi khi mở Modal
  useEffect(() => {
    if (!isOpen) return;
    setItineraries(buildInitialItineraries(trip));
    setStays(buildInitialStays(trip));
    setCarRequests(buildInitialCars(trip));
    setAdminComment("");
  }, [isOpen, trip]);

  async function handleLegFileSelect(itId: string, file: File | undefined) {
    if (!file) return;
    setUploadingLegId(itId);
    try {
      const fd = new FormData();
      fd.append("files", file);
      fd.append("fileIds", crypto.randomUUID());
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Không thể tải tệp vé lên máy chủ");
      }
      const uploadedUrl =
        data?.files?.[0]?.url ||
        data?.data?.[0]?.url ||
        data?.url ||
        "";
      if (!uploadedUrl) {
        throw new Error("Máy chủ không trả về đường dẫn tệp sau khi tải lên");
      }
      setItineraries((prev) =>
        prev.map((item) =>
          item.id === itId
            ? { ...item, ticketAttachmentUrl: uploadedUrl, ticketFileName: file.name, fileRemoved: false }
            : item
        )
      );
      toast(`Đã đính kèm vé: ${file.name}`, "success");
    } catch (err: any) {
      toast(err?.message || "Lỗi khi tải tệp vé lên", "error");
    } finally {
      setUploadingLegId(null);
    }
  }

  // Tách dịch vụ độc lập: đơn không đăng ký dịch vụ nào đó thì block tương ứng tự ẩn
  // (itineraries/stays/carRequests rỗng) và hoàn tất không ép nhập PNR/số hiệu chuyến.
  const hasFlightService = itineraries.length > 0;
  const hasStayService = stays.length > 0;
  const hasCarService = carRequests.length > 0;
  const hasAnyService = hasFlightService || hasStayService || hasCarService;

  const isForeignTrip =
    trip.departureRegion === "ABROAD" ||
    trip.administrativeRegion === "ABROAD" ||
    Number(trip.totalSteps) >= 3;
  const missingForeignForm =
    isForeignTrip && !(trip.foreignTripFormUrl && trip.foreignTripFormUrl.trim());

  if (!isOpen) return null;

  async function handleSaveAndConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (missingForeignForm) {
      toast(
        "Vui lòng đính kèm Phiếu công tác đã duyệt trước khi hoàn tất chuyến đi Nước ngoài.",
        "error"
      );
      return;
    }
    setLoading(true);

    try {
      // 1. Cập nhật từng chặng di chuyển (đồng bộ đúng tên trường với các nút ngoài & bảo toàn ghi chú / tệp vé)
      for (const it of itineraries) {
        if (it.bookingCode && it.flightNumber) {
          const priceNum = Number(it.actualCost) || 0;
          const filePayload = it.ticketAttachmentUrl
            ? { ticketFileUrl: it.ticketAttachmentUrl, ticketAttachmentUrl: it.ticketAttachmentUrl }
            : it.fileRemoved
              ? { ticketFileUrl: null, ticketAttachmentUrl: null }
              : {};
          const res = await fetch(`/api/business-trips/${trip.id}/itineraries/${it.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              bookingCode: it.bookingCode.trim(),
              pnr: it.bookingCode.trim(),
              flightNumber: it.flightNumber.trim(),
              flightCode: it.flightNumber.trim(),
              ticketPrice: priceNum,
              actualCost: priceNum,
              ...(it.adminNotes ? { ticketNote: it.adminNotes, adminNotes: it.adminNotes } : {}),
              ...filePayload,
              passengerEmails: it.passengerEmails || undefined,
            }),
          });
          if (!res.ok) {
            const data = await res.json();
            throw new Error(data.error || "Lỗi khi cập nhật vé");
          }
        }
      }

      // 2. Cập nhật từng chặng lưu trú
      for (const st of stays) {
        const res = await fetch(`/api/business-trips/${trip.id}/stays/${st.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            hotelName: st.hotelName || undefined,
            confirmedHotelName: st.confirmedHotelName?.trim() || null,
            bookingCode: st.bookingCode?.trim() || null,
            actualCost: Number(st.actualCost) || 0,
            adminNotes: st.adminNotes || undefined,
          }),
        });
        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || "Lỗi khi cập nhật chỗ ở");
        }
      }

      // 3. Cập nhật từng yêu cầu xe
      for (const c of carRequests) {
        const res = await fetch(`/api/business-trips/${trip.id}/cars/${c.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            carMethod: c.carMethod,
            assignedCarNumber: c.assignedCarNumber || undefined,
            driverName: c.driverName || undefined,
            driverPhone: c.driverPhone || undefined,
            status: c.status,
            adminNotes: c.adminNotes || undefined,
          }),
        });
        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || "Lỗi khi cập nhật điều xe công tác");
        }
      }

      // 4. Xác nhận hoàn tất cấp dịch vụ (CONFIRMED)
      const confirmRes = await fetch(`/api/business-trips/${trip.id}/fulfill-confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comment: adminComment || undefined }),
      });

      const confirmData = await confirmRes.json();
      if (!confirmRes.ok) {
        throw new Error(confirmData.error || "Lỗi khi xác nhận hoàn tất");
      }

      toast("Hành chính đã hoàn tất đặt dịch vụ thành công!", "success");
      onSuccess();
      onClose();
    } catch (err: any) {
      toast(err.message || "Có lỗi xảy ra", "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
      <div className="bg-surface border border-border w-full max-w-[95vw] sm:max-w-3xl max-h-[85vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-scaleUp">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 bg-navy text-white flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h3 className="font-bold text-base sm:text-lg truncate">Hành chính hoàn tất cấp dịch vụ</h3>
            <p className="text-xs text-turquoise font-medium mt-0.5 truncate">
              Mã đơn: #{trip.code} — {trip.title}
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={loading}
            className="text-white/70 hover:text-white p-1 rounded-lg transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body Scrollable */}
        <form onSubmit={handleSaveAndConfirm} className="p-4 sm:p-6 overflow-y-auto space-y-6 flex-1">
          {/* Section 1: Vé máy bay / Tàu xe */}
          {itineraries.length > 0 && (
            <div className="space-y-4">
              <h4 className="font-bold text-sm text-navy dark:text-turquoise flex items-center gap-2">
                <Plane className="w-4 h-4" />
                1. Thông tin Vé máy bay / Tàu xe
              </h4>
              <div className="space-y-3">
                {itineraries.map((it, idx) => (
                  <div
                    key={it.id}
                    className="p-4 rounded-xl bg-app border border-border space-y-3 text-xs"
                  >
                    <div className="font-bold text-main text-sm break-words">
                      Chặng {idx + 1}: {it.fromLocation} → {it.toLocation}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                      <div>
                        <label className="block text-muted font-medium mb-1">Mã PNR *</label>
                        <input
                          type="text"
                          required
                          value={it.bookingCode}
                          onChange={(e) => {
                            const val = e.target.value.toUpperCase();
                            setItineraries((prev) =>
                              prev.map((item) => (item.id === it.id ? { ...item, bookingCode: val } : item))
                            );
                          }}
                          placeholder="Ví dụ: VN8X9A"
                          className="w-full px-3 py-1.5 bg-surface border border-border rounded-md text-main focus:outline-none focus:ring-2 focus:ring-navy/20 dark:focus:ring-turquoise/25 focus:border-navy dark:focus:border-turquoise"
                        />
                      </div>
                      <div>
                        <label className="block text-muted font-medium mb-1">Số hiệu chuyến *</label>
                        <input
                          type="text"
                          required
                          value={it.flightNumber}
                          onChange={(e) => {
                            const val = e.target.value;
                            setItineraries((prev) =>
                              prev.map((item) => (item.id === it.id ? { ...item, flightNumber: val } : item))
                            );
                          }}
                          placeholder="Ví dụ: VN248"
                          className="w-full px-3 py-1.5 bg-surface border border-border rounded-md text-main focus:outline-none focus:ring-2 focus:ring-navy/20 dark:focus:ring-turquoise/25 focus:border-navy dark:focus:border-turquoise"
                        />
                        {(() => {
                          const airline = resolveAirlineFromFlightCode(it.flightNumber);
                          return airline ? (
                            <div className="mt-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                              ✈ Hãng bay nhận diện: {airline.name} ({airline.code})
                            </div>
                          ) : null;
                        })()}
                      </div>
                      <div>
                        <label className="block text-muted font-medium mb-1">Giá vé thực tế (VNĐ)</label>
                        <input
                          type="number"
                          min="0"
                          value={it.actualCost || ""}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setItineraries((prev) =>
                              prev.map((item) => (item.id === it.id ? { ...item, actualCost: val } : item))
                            );
                          }}
                          placeholder="0"
                          className="w-full px-3 py-1.5 bg-surface border border-border rounded-md text-main focus:outline-none focus:ring-2 focus:ring-navy/20 dark:focus:ring-turquoise/25 focus:border-navy dark:focus:border-turquoise"
                        />
                      </div>
                      <div>
                        <label className="block text-muted font-medium mb-1">Tệp vé chặng</label>
                        {it.ticketAttachmentUrl ? (
                          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 text-xs">
                            <span className="inline-flex items-center gap-1.5 min-w-0 font-medium text-main truncate">
                              <Paperclip className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              <span className="truncate">{it.ticketFileName || "ve-may-bay.pdf"}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setItineraries((prev) =>
                                  prev.map((item) =>
                                    item.id === it.id
                                      ? { ...item, ticketAttachmentUrl: "", ticketFileName: "", fileRemoved: true }
                                      : item
                                  )
                                )
                              }
                              className="p-0.5 rounded hover:bg-gray-100 dark:hover:bg-slate-800 text-gray-500 hover:text-rose-600 shrink-0 transition-colors"
                              title="Xóa tệp đã chọn"
                              aria-label="Xóa tệp đã chọn"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <label className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-800 text-gray-700 dark:text-slate-200 text-xs font-medium cursor-pointer transition-colors">
                            {uploadingLegId === it.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500" />
                            ) : (
                              <Upload className="w-3.5 h-3.5 text-slate-500" />
                            )}
                            <span>{uploadingLegId === it.id ? "Đang tải..." : "Tải vé lên"}</span>
                            <input
                              type="file"
                              accept=".pdf,.png,.jpg,.jpeg,.webp"
                              className="sr-only"
                              disabled={uploadingLegId === it.id}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                handleLegFileSelect(it.id, file);
                                e.target.value = "";
                              }}
                            />
                          </label>
                        )}
                      </div>
                    </div>
                    {trip.participants.length > 1 && (
                      <div className="mt-3 pt-3 border-t border-border">
                        <label className="block text-muted font-medium mb-2 text-xs">
                          Hành khách đi chặng này (Chọn để gom nhóm — mặc định: tất cả):
                        </label>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-32 overflow-y-auto">
                          {trip.participants.map((p) => {
                            const email = (p.businessEmail || "").trim();
                            const emailLower = email.toLowerCase();
                            const isChecked =
                              it.passengerEmails?.some((e) => e.trim().toLowerCase() === emailLower) ?? false;
                            return (
                              <label
                                key={p.id}
                                className="flex items-center gap-2 text-xs cursor-pointer hover:bg-app/50 p-1.5 rounded"
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setItineraries((prev) =>
                                      prev.map((item) => {
                                        if (item.id !== it.id) return item;
                                        const current = item.passengerEmails || [];
                                        const updated = checked
                                          ? Array.from(new Set([...current, email]))
                                          : current.filter((em) => em.trim().toLowerCase() !== emailLower);
                                        return { ...item, passengerEmails: updated };
                                      })
                                    );
                                  }}
                                  className="w-4 h-4 rounded border-border text-turquoise focus:ring-1 focus:ring-turquoise shrink-0"
                                />
                                <span className="font-medium text-main truncate">{p.fullName}</span>
                                <span className="text-muted truncate min-w-0">({email})</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Section 2: Chỗ ở / Khách sạn */}
          {stays.length > 0 && (
            <div className="space-y-4">
              <h4 className="font-bold text-sm text-navy dark:text-turquoise flex items-center gap-2">
                <Hotel className="w-4 h-4" />
                2. Bố trí chỗ ở / Khách sạn
              </h4>
              <div className="space-y-3">
                {stays.map((st, idx) => (
                  <div
                    key={st.id}
                    className="p-4 rounded-xl bg-app border border-border space-y-3 text-xs"
                  >
                    <div className="font-bold text-main text-sm break-words">
                      Địa điểm {idx + 1}: {st.location} (
                      {st.stayType === "OFFICIAL_HOUSE" || st.stayType === "PUBLIC_HOUSE"
                        ? "Nhà công vụ"
                        : "Khách sạn ngoài"}
                      )
                    </div>
                    {(() => {
                      const rawEmails = (st.passengerEmails || [])
                        .map((e) => e?.toLowerCase().trim())
                        .filter(Boolean);
                      const allPax = trip.participants || [];
                      const matched =
                        rawEmails.length > 0
                          ? rawEmails.map((em) => {
                              const found = allPax.find(
                                (p) => p.businessEmail?.toLowerCase().trim() === em
                              );
                              return found?.fullName || em;
                            })
                          : allPax.map((p) => p.fullName || p.businessEmail).filter(Boolean);
                      if (matched.length === 0) return null;
                      return (
                        <div className="text-[11px] text-muted">
                          <span className="font-semibold">👤 Hành khách lưu trú ({matched.length}):</span>{" "}
                          <span className="font-semibold text-main">{matched.join(", ")}</span>
                        </div>
                      );
                    })()}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-muted font-medium mb-1">
                          {st.stayType === "OFFICIAL_HOUSE" || st.stayType === "PUBLIC_HOUSE"
                            ? "Tên Nhà công vụ / Nhà khách chốt"
                            : "Tên Khách sạn chốt"}
                        </label>
                        <input
                          type="text"
                          value={st.confirmedHotelName}
                          onChange={(e) => {
                            const val = e.target.value;
                            setStays((prev) =>
                              prev.map((item) =>
                                item.id === st.id ? { ...item, confirmedHotelName: val } : item
                              )
                            );
                          }}
                          placeholder="Tên KS / Nhà công vụ đã đặt"
                          className="w-full px-3 py-1.5 bg-surface border border-border rounded-lg text-main focus:outline-none focus:ring-1 focus:ring-turquoise"
                        />
                      </div>
                      <div>
                        <label className="block text-muted font-medium mb-1">
                          Mã đặt phòng (nếu có)
                        </label>
                        <input
                          type="text"
                          value={st.bookingCode}
                          onChange={(e) => {
                            const val = e.target.value;
                            setStays((prev) =>
                              prev.map((item) =>
                                item.id === st.id ? { ...item, bookingCode: val } : item
                              )
                            );
                          }}
                          placeholder="VD: BK-9021"
                          className="w-full px-3 py-1.5 bg-surface border border-border rounded-lg text-main font-mono uppercase focus:outline-none focus:ring-1 focus:ring-turquoise"
                        />
                      </div>
                      <div>
                        <label className="block text-muted font-medium mb-1">Tổng tiền phòng (VNĐ)</label>
                        <input
                          type="number"
                          min="0"
                          value={st.actualCost ?? 0}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setStays((prev) =>
                              prev.map((item) =>
                                item.id === st.id
                                  ? { ...item, actualCost: isNaN(val) ? 0 : Math.max(0, val) }
                                  : item
                              )
                            );
                          }}
                          placeholder="0 (Nhà công vụ)"
                          className="w-full px-3 py-1.5 bg-surface border border-border rounded-lg text-main focus:outline-none focus:ring-1 focus:ring-turquoise"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Section 3: Điều phối xe */}
          {carRequests.length > 0 && (
            <div className="space-y-4">
              <h4 className="font-bold text-sm text-navy dark:text-turquoise flex items-center gap-2">
                <Car className="w-4 h-4" />
                3. Điều phối xe công tác
              </h4>
              <div className="space-y-3">
                {carRequests.map((c, idx) => (
                  <div
                    key={c.id}
                    className="p-4 rounded-xl bg-app border border-border space-y-3 text-xs"
                  >
                    <div className="font-bold text-main text-sm">
                      Chuyến xe {idx + 1}: {c.pickupPoint} → {c.dropoffPoint}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-muted font-medium mb-1">Biển số xe</label>
                        <input
                          type="text"
                          value={c.assignedCarNumber}
                          onChange={(e) => {
                            const val = e.target.value.toUpperCase();
                            setCarRequests((prev) =>
                              prev.map((item) => (item.id === c.id ? { ...item, assignedCarNumber: val } : item))
                            );
                          }}
                          placeholder="51K-123.45"
                          className="w-full px-3 py-1.5 bg-surface border border-border rounded-lg text-main focus:outline-none focus:ring-1 focus:ring-turquoise"
                        />
                      </div>
                      <div>
                        <label className="block text-muted font-medium mb-1">Họ tên tài xế</label>
                        <input
                          type="text"
                          value={c.driverName}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCarRequests((prev) =>
                              prev.map((item) => (item.id === c.id ? { ...item, driverName: val } : item))
                            );
                          }}
                          placeholder="Tên tài xế phụ trách"
                          className="w-full px-3 py-1.5 bg-surface border border-border rounded-lg text-main focus:outline-none focus:ring-1 focus:ring-turquoise"
                        />
                      </div>
                      <div>
                        <label className="block text-muted font-medium mb-1">Số điện thoại tài xế</label>
                        <input
                          type="text"
                          value={c.driverPhone}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCarRequests((prev) =>
                              prev.map((item) => (item.id === c.id ? { ...item, driverPhone: val } : item))
                            );
                          }}
                          placeholder="0901234567"
                          className="w-full px-3 py-1.5 bg-surface border border-border rounded-lg text-main focus:outline-none focus:ring-1 focus:ring-turquoise"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tách dịch vụ: đơn không đăng ký dịch vụ nào -> hiển thị thông báo, vẫn cho hoàn tất */}
          {!hasAnyService && (
            <div className="p-5 rounded-xl border border-dashed border-border bg-app/60 text-sm text-muted text-center space-y-1">
              <div className="font-bold text-main">Đơn không đăng ký dịch vụ nào</div>
              <p className="text-xs">
                Chuyến công tác này không yêu cầu vé máy bay hay lưu trú.
                Bạn vẫn có thể xác nhận hoàn tất để đóng vòng đời cấp dịch vụ.
              </p>
            </div>
          )}

          {/* Ghi chú hoàn tất */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-muted mb-1.5">
              Ghi chú của Hành chính gửi Đoàn công tác:
            </label>
            <textarea
              rows={2}
              value={adminComment}
              onChange={(e) => setAdminComment(e.target.value)}
              placeholder="Thông báo về thủ tục check-in, đón trả hoặc dặn dò..."
              className="w-full px-3 py-2 bg-app border border-border rounded-xl text-sm text-main placeholder:text-muted/60 focus:outline-none focus:ring-2 focus:ring-turquoise/40 resize-none"
            />
          </div>

          {/* Cảnh báo chặn cứng nếu đơn Nước ngoài thiếu Phiếu công tác */}
          {missingForeignForm && (
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-xs text-red-700 dark:text-red-300 font-semibold leading-relaxed">
              ⚠️ Chuyến công tác Nước ngoài này chưa có <strong>Phiếu công tác đã duyệt</strong>. Vui lòng đóng hộp thoại và đính kèm Phiếu công tác trên trang chi tiết trước khi hoàn tất.
            </div>
          )}

          {/* Footer Submit */}
          <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 rounded-xl text-sm font-semibold border border-border text-main hover:bg-app transition-colors"
            >
              Hủy bỏ
            </button>
            <button
              type="submit"
              disabled={loading || missingForeignForm}
              title={
                missingForeignForm
                  ? "Vui lòng đính kèm Phiếu công tác đã duyệt trước khi hoàn tất chuyến đi Nước ngoài."
                  : undefined
              }
              className="px-6 py-2.5 rounded-xl text-sm font-bold text-white bg-navy hover:bg-navy-light shadow-md flex items-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4 text-turquoise" />}
              Xác nhận & Phát hành dịch vụ
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
