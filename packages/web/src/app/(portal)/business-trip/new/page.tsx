"use client";
import React, { useState, useMemo, useEffect, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { useSWRConfig } from "swr";
import { useBusinessTripPermissions } from "@/hooks/useBusinessTripPermissions";
import {
  Plane,
  ArrowLeft,
  Plus,
  Trash2,
  Users,
  Hotel,
  Save,
  Send,
  Loader2,
  AlertCircle,
  AlertTriangle,
  Building2,
  Mail,
  Upload,
  FileText,
  CheckCircle2,
  Split,
  Sparkles,
  Check,
  Search,
  ArrowLeftRight,
  Moon,
  Crown,
  Armchair,
} from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import {
  AirportCityCombobox,
  type ComboboxOption,
} from "@/components/business-trip/AirportCityCombobox";
import {
  BT_AIRPORTS,
  getAirportsByRegion,
  formatAirportDisplay,
  getWorldAirports,
  sortAirportsWithVNFirst,
  estimateFlightSchedule,
  type AirportLocation,
} from "@/lib/business-trip-locations";
import {
  parseAirportDisplayParts,
  formatCompactFlightDuration,
  extractVnDateTimeParts,
  parseEstimatedDateTimeParts,
  computeCalendarDayOffset,
  formatLocalArrivalHint,
  calculateStayNights,
} from "@/lib/business-trip-flight-ui";
import {
  STAY_PROVINCE_OPTIONS,
  getProvinceLabelByCode,
  getDefaultProvinceByRegion,
  normalizeStayType,
  inferProvinceCodeFromLocation,
  applyAutoFillToStays,
  buildGroupedStaysFromItineraries,
  buildStayLocationOptions,
  type StayDirtyFlag,
} from "@/lib/business-trip-stay-autofill";
import type {
  BtRegion,
  BtTicketClass,
  BtStayType,
  BtStayProvince,
  BusinessTripParticipant,
  BusinessTripEmployeeLookupResult,
  BusinessTripItinerary,
  BusinessTripStay,
  BusinessTripRequest,
} from "@/types/business-trip";

type ParticipantFormItem = BusinessTripParticipant & {
  _clientKey?: string;
};

type FlightTripType = "ONE_WAY" | "ROUND_TRIP" | "MULTI_CITY";

const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";

function getVnDateParts(d: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: VN_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value || "00";
  const rawHour = pick("hour");
  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour: rawHour === "24" ? "00" : rawHour,
    minute: pick("minute"),
  };
}

/** Chuyển ISO/Date từ server sang `YYYY-MM-DDTHH:mm` theo múi giờ Việt Nam (+07:00) cho `<input type="datetime-local">` */
function toVnDatetimeLocal(val: string | Date | null | undefined): string {
  if (!val) return "";
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return "";
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  }
  const d = val instanceof Date ? val : new Date(val);
  if (isNaN(d.getTime())) return "";
  const { year, month, day, hour, minute } = getVnDateParts(d);
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

/** Chuyển ISO/Date từ server sang `YYYY-MM-DD` theo múi giờ Việt Nam (+07:00) cho `<input type="date">` */
function toVnDateInput(val: string | Date | null | undefined): string {
  if (!val) return "";
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  }
  const d = val instanceof Date ? val : new Date(val);
  if (isNaN(d.getTime())) return "";
  const { year, month, day } = getVnDateParts(d);
  return `${year}-${month}-${day}`;
}

/** Gắn offset `+07:00` rõ ràng cho chuỗi `datetime-local` trước khi gửi lên BE (tránh Docker UTC hiểu nhầm) */
function getVnTodayDate(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: VN_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value || "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function getVnNowDatetimeLocal(): string {
  const parts = getVnDateParts(new Date());
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function toVnIsoWithOffset(val: string | null | undefined): string {
  if (!val) return "";
  const trimmed = val.trim();
  if (!trimmed) return "";
  if (/[zZ]$|[+-]\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00+07:00`;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}+07:00`;
  }
  return trimmed;
}

function NewBusinessTripForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get("edit");
  const { toast } = useToast();
  const { data: session } = useSession();
  const { isSuperAdmin } = useBusinessTripPermissions();
  const { mutate: globalMutate } = useSWRConfig();

  const currentUserId = (session?.user as any)?.id;
  const canEditAsAdmin = isSuperAdmin;

  const toastRef = useRef(toast);
  toastRef.current = toast;
  const routerRef = useRef(router);
  routerRef.current = router;
  const hydratedTripIdRef = useRef<string | null>(null);
  const participantKeySeqRef = useRef(1);
  function nextParticipantKey() {
    participantKeySeqRef.current += 1;
    return `pax-${participantKeySeqRef.current}`;
  }

  const [loading, setLoading] = useState(false);
  const [editingTrip, setEditingTrip] = useState<BusinessTripRequest | null>(null);

  // Tách dịch vụ độc lập: bật dịch vụ nào mới render & validate khối đó, tắt thì gửi []
  // Edge case: Nước ngoài + tắt Vé máy bay -> không có dữ liệu chặng bay để auto-fill
  // địa điểm lưu trú => cho phép nhập tự do ô Tỉnh/TP (khóa cứng chỉ khi đang bật vé).
  const [svcFlight, setSvcFlight] = useState(true);
  const [svcStay, setSvcStay] = useState(true);
  const hasAnyService = svcFlight || svcStay;

  // 1. Thông tin chung
  const [title, setTitle] = useState("");
  const [purpose, setPurpose] = useState("");
  const [departureRegion, setDepartureRegion] = useState<BtRegion>("SOUTHERN");
  const [administrativeRegion, setAdministrativeRegion] = useState<BtRegion>("SOUTHERN");
  // Lazy-loaded danh sách sân bay quốc tế (chỉ tải khi region = ABROAD)
  const [worldAirports, setWorldAirports] = useState<AirportLocation[] | null>(null);
  const [note, setNote] = useState("");
  const [foreignTripFormUrl, setForeignTripFormUrl] = useState<string>("");
  const [foreignTripFormName, setForeignTripFormName] = useState<string>("");
  const [uploadingForeignForm, setUploadingForeignForm] = useState(false);

  // Auto-fill loading & suggestion states theo từng dòng hành khách
  const [lookupLoadingMap, setLookupLoadingMap] = useState<Record<number, boolean>>({});
  const [lookupBadgeMap, setLookupBadgeMap] = useState<
    Record<number, { label: string; source: "WORKDAY" | "HISTORY" | "MERGED" } | undefined>
  >({});
  const lastLookedUpEmailRef = useRef<Record<number, string>>({});
  const lookupDebounceTimersRef = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const [emailSuggestionsMap, setEmailSuggestionsMap] = useState<
    Record<
      number,
      Array<{
        email: string;
        name: string;
        code?: string | null;
        department?: string | null;
        jobTitle?: string | null;
      }>
    >
  >({});
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState<number | null>(null);

  // 2. Danh sách thành viên đoàn / người đi cùng
  const [participants, setParticipants] = useState<ParticipantFormItem[]>([
    {
      _clientKey: "pax-1",
      businessEmail: "",
      fullName: "",
      dateOfBirth: "",
      idCardNumber: "",
      passportNumber: "",
      cccdExpiryDate: "",
      jobTitle: "",
      departmentName: "",
      employeeRank: "Chuyên viên - 01",
      phoneNumber: "",
      haveVisa: false,
      lineManagerEmail: "",
      deptHeadEmail: "",
    },
  ]);
  const participantsRef = useRef<ParticipantFormItem[]>(participants);
  participantsRef.current = participants;

  // 3. Lịch trình di chuyển (Cố định Máy bay - FLIGHTS)
  const [flightTripType, setFlightTripType] = useState<FlightTripType>("ONE_WAY");
  const returnLegManualEditedRef = useRef(false);
  const [swapRotationMap, setSwapRotationMap] = useState<Record<number, number>>({});
  const [itineraries, setItineraries] = useState<BusinessTripItinerary[]>([
    {
      transport: "FLIGHTS",
      ticketClass: "ECONOMY",
      fromLocation: "Sân bay Quốc tế Tân Sơn Nhất (SGN) - TP. Hồ Chí Minh, Việt Nam",
      toLocation: "Sân bay Quốc tế Nội Bài (HAN) - Hà Nội, Việt Nam",
      departureTime: "",
      isReturnTrip: false,
      passengerEmails: [],
    },
  ]);

  // 4. Chỗ ở / Lưu trú
  const [stays, setStays] = useState<BusinessTripStay[]>([
    {
      stayType: "PUBLIC_HOUSE",
      province: "HN",
      location: "Tp.Hà Nội",
      checkInDate: "",
      checkOutDate: "",
      totalNights: 1,
      passengerEmails: [],
      hotelName: "",
      hotelPreferenceNote: "",
    },
  ]);

  // Dirty-flag tracking: theo dõi xem user có tự chỉnh sửa ngày / địa điểm hay không (tránh overwrite)
  const [stayDirtyFlags, setStayDirtyFlags] = useState<Record<number, StayDirtyFlag>>({});
  // Theo dõi các thẻ lưu trú đã được gán hành khách tường minh (phân biệt trạng thái mặc định ban đầu vs user chủ động bỏ tick)
  const [stayExplicitPax, setStayExplicitPax] = useState<Record<number, boolean>>({});

  // Key nhẹ để trigger auto-fill khi user đổi loại lưu trú hoặc thay đổi danh sách hành khách của từng thẻ
  const stayAutoFillTriggerKey = stays
    .map((s) => `${s.stayType}:${(s.passengerEmails || []).join(",")}`)
    .join("|");

  // Auto-fill địa điểm & ngày lưu trú theo đúng nhóm hành khách đã tick ở từng thẻ lưu trú
  useEffect(() => {
    if (!svcFlight || !svcStay || itineraries.length === 0 || stays.length === 0) return;

    setStays((prev) => {
      const result = applyAutoFillToStays({
        stays: prev,
        itineraries,
        participants,
        departureRegion,
        stayDirtyFlags,
        stayExplicitPax,
      });
      return result.changed ? result.stays : prev;
    });
  }, [svcFlight, svcStay, itineraries, participants, departureRegion, stayDirtyFlags, stayExplicitPax, stayAutoFillTriggerKey]);

  // Nạp dữ liệu chỉnh sửa (khi có ?edit=ID) — khóa hydrate đúng 1 lần theo editId, tránh re-fetch khi toast/router đổi reference
  useEffect(() => {
    if (!editId) {
      hydratedTripIdRef.current = null;
      return;
    }
    if (hydratedTripIdRef.current === editId) return;
    let isMounted = true;
    async function loadEditData() {
      try {
        const res = await fetch(`/api/business-trips/${editId}`);
        const data = await res.json();
        if (!res.ok || !data.data) {
          throw new Error(data.error || "Không tìm thấy chuyến công tác");
        }
        const t = data.data as BusinessTripRequest;
        if (!isMounted) return;
        const isEditableStatus =
          t.status === "DRAFT" ||
          t.status === "REQUEST_UPDATE" ||
          t.status === "REJECTED" ||
          (t.status === "WAITING_FOR_APPROVAL" && Number(t.currentStep) === 1);
        const isAuthorizedEditor =
          canEditAsAdmin ||
          t.requesterId === currentUserId ||
          t.createdById === currentUserId;
        if (!isAuthorizedEditor) {
          hydratedTripIdRef.current = editId;
          toastRef.current("Chỉ người tạo đơn hoặc Admin mới được chỉnh sửa đơn", "error");
          routerRef.current.replace(`/business-trip/${t.id || editId}`);
          return;
        }
        if (!isEditableStatus) {
          hydratedTripIdRef.current = editId;
          toastRef.current("Đơn đã được phê duyệt Cấp 1, không thể chỉnh sửa", "error");
          routerRef.current.replace(`/business-trip/${t.id || editId}`);
          return;
        }
        hydratedTripIdRef.current = editId;
        setEditingTrip(t);
        setTitle(t.title || "");
        setPurpose(t.purpose || "");
        setDepartureRegion(t.departureRegion || "NORTH");
        setAdministrativeRegion(t.administrativeRegion || "SOUTHERN");
        setNote(t.note || "");
        // Tách dịch vụ: bật/tắt khối theo dữ liệu thực tế của đơn đang sửa
        setSvcFlight(Array.isArray(t.itineraries) && t.itineraries.length > 0);
        setSvcStay(Array.isArray(t.stays) && t.stays.length > 0);
        if (t.foreignTripFormUrl) {
          setForeignTripFormUrl(t.foreignTripFormUrl);
          const parts = t.foreignTripFormUrl.split("/");
          setForeignTripFormName(parts[parts.length - 1] || "Phieu-Dang-Ki-Cong-Tac.pdf");
        }
        if (Array.isArray(t.participants) && t.participants.length > 0) {
          const loadedEmails: Record<number, string> = {};
          t.participants.forEach((p: any, i: number) => {
            const em = String(p.businessEmail || "").trim().toLowerCase();
            if (em) loadedEmails[i] = em;
          });
          lastLookedUpEmailRef.current = loadedEmails;
          setParticipants(
            t.participants.map((p: any) => ({
              _clientKey: p.id ? `db-${p.id}` : nextParticipantKey(),
              id: p.id,
              userId: p.userId || null,
              employeeCode: p.employeeCode || null,
              businessEmail: p.businessEmail || "",
              fullName: p.fullName || "",
              dateOfBirth: toVnDateInput(p.dateOfBirth),
              idCardNumber: p.idCardNumber || "",
              passportNumber: p.passportNumber || "",
              cccdExpiryDate: toVnDateInput(p.cccdExpiryDate),
              jobTitle: p.jobTitle || "",
              departmentName: p.departmentName || "",
              employeeRank: p.employeeRank || "Chuyên viên - 01",
              phoneNumber: p.phoneNumber || "",
              haveVisa: Boolean(p.haveVisa),
              lineManagerEmail: p.lineManagerEmail || "",
              deptHeadEmail: p.deptHeadEmail || "",
            }))
          );
        }
        if (Array.isArray(t.itineraries) && t.itineraries.length > 0) {
          const loadedItineraries: BusinessTripItinerary[] = t.itineraries.map((it: any) => ({
            id: it.id,
            transport: "FLIGHTS",
            ticketClass: it.ticketClass || "ECONOMY",
            fromLocation: it.fromLocation || "",
            toLocation: it.toLocation || "",
            departureTime: toVnDatetimeLocal(it.departureTime),
            isReturnTrip: Boolean(it.isReturnTrip),
            passengerEmails: Array.isArray(it.passengerEmails) ? it.passengerEmails : [],
          }));
          setItineraries(loadedItineraries);
          if (loadedItineraries.length === 1) {
            setFlightTripType("ONE_WAY");
            returnLegManualEditedRef.current = false;
          } else if (
            loadedItineraries.length === 2 &&
            (loadedItineraries[1].isReturnTrip ||
              (Boolean(loadedItineraries[0].fromLocation) &&
                loadedItineraries[0].fromLocation === loadedItineraries[1].toLocation &&
                loadedItineraries[0].toLocation === loadedItineraries[1].fromLocation))
          ) {
            setFlightTripType("ROUND_TRIP");
            const isExactReverse =
              loadedItineraries[1].fromLocation === loadedItineraries[0].toLocation &&
              loadedItineraries[1].toLocation === loadedItineraries[0].fromLocation;
            returnLegManualEditedRef.current = !isExactReverse;
          } else {
            setFlightTripType("MULTI_CITY");
            returnLegManualEditedRef.current = true;
          }
        }
        if (Array.isArray(t.stays) && t.stays.length > 0) {
          const isAbroadTrip = t.departureRegion === "ABROAD";
          const loadedStays = t.stays.map((st: any) => {
            const normType = normalizeStayType(st.stayType);
            // Nước ngoài hoặc Khách sạn: không suy ra mã tỉnh Nhà công vụ từ địa điểm
            const provCode =
              isAbroadTrip || normType === "HOTEL"
                ? ""
                : inferProvinceCodeFromLocation(st.province, st.location);
            return {
              id: st.id,
              stayType: normType,
              province: provCode,
              location: st.location || (provCode ? getProvinceLabelByCode(provCode) : ""),
              checkInDate: toVnDateInput(st.checkInDate),
              checkOutDate: toVnDateInput(st.checkOutDate),
              totalNights: st.totalNights || 1,
              passengerEmails: Array.isArray(st.passengerEmails) ? st.passengerEmails : [],
              hotelName: st.hotelName || "",
              hotelPreferenceNote: st.hotelPreferenceNote || st.note || "",
            };
          });
          setStays(loadedStays);
          // Đánh dấu dirty & explicit tất cả stay đã load để không bị auto-fill đè
          const dirtyMap: {
            [k: number]: { checkInDirty?: boolean; checkOutDirty?: boolean; locationDirty?: boolean };
          } = {};
          const explicitMap: Record<number, boolean> = {};
          loadedStays.forEach((st, idx) => {
            dirtyMap[idx] = { checkInDirty: true, checkOutDirty: true, locationDirty: true };
            if (Array.isArray(st.passengerEmails) && st.passengerEmails.length > 0) {
              explicitMap[idx] = true;
            }
          });
          setStayDirtyFlags(dirtyMap);
          setStayExplicitPax(explicitMap);
        }
      } catch (err: any) {
        toastRef.current(err.message || "Không thể tải dữ liệu chuyến công tác để sửa", "error");
      }
    }
    loadEditData();
    return () => {
      isMounted = false;
    };
  }, [editId]);

  // Kiểm tra Giờ bay khứ hồi cho cả đơn 2 chặng lẫn đơn tách nhiều chặng (>2 chặng) theo nhóm hành khách
  const invalidReturnLegIndices = useMemo(() => {
    const invalid = new Set<number>();
    if (!svcFlight || itineraries.length < 2) return invalid;

    const outboundLegs = itineraries
      .map((it, idx) => ({
        it,
        idx,
        time: it.departureTime ? new Date(it.departureTime).getTime() : NaN,
      }))
      .filter((x) => !x.it.isReturnTrip && !isNaN(x.time));

    if (outboundLegs.length === 0) return invalid;

    itineraries.forEach((leg, idx) => {
      if (!leg.isReturnTrip || !leg.departureTime) return;
      const retTime = new Date(leg.departureTime).getTime();
      if (isNaN(retTime)) return;

      const retPax = (leg.passengerEmails || []).map((e) => e.trim().toLowerCase()).filter(Boolean);
      const matchingOutbounds = outboundLegs.filter((o) => {
        const outPax = (o.it.passengerEmails || []).map((e) => e.trim().toLowerCase()).filter(Boolean);
        if (retPax.length === 0 || outPax.length === 0) return true;
        return retPax.some((e) => outPax.includes(e));
      });
      const compareOutbounds = matchingOutbounds.length > 0 ? matchingOutbounds : [outboundLegs[0]];
      const earliestOutTime = Math.min(...compareOutbounds.map((o) => o.time));
      if (retTime <= earliestOutTime) {
        invalid.add(idx);
      }
    });

    return invalid;
  }, [svcFlight, itineraries]);

  // Danh sách hành khách hợp lệ để gom nhóm chặng bay
  const passengerIdentityList = useMemo(() => {
    return participants.map((p, idx) => {
      const email = (p.businessEmail || "").trim();
      const label = p.fullName?.trim()
        ? `${p.fullName.trim()}${email ? ` (${email})` : ""}`
        : email || `Hành khách #${idx + 1}`;
      const token = email || `PAX_${idx + 1}`;
      return {
        idx,
        clientKey: p._clientKey || p.id || String(idx),
        email,
        token,
        label,
        shortName: p.fullName?.trim() || email || `HK #${idx + 1}`,
        departmentName: p.departmentName || "",
      };
    });
  }, [participants]);

  // Dọn dẹp các timer debounce lookup email khi unmount
  useEffect(() => {
    const timers = lookupDebounceTimersRef.current;
    return () => {
      Object.values(timers).forEach((timer) => clearTimeout(timer));
    };
  }, []);

  function clearLookupDebounce(idx: number) {
    const existing = lookupDebounceTimersRef.current[idx];
    if (existing) {
      clearTimeout(existing);
      delete lookupDebounceTimersRef.current[idx];
    }
  }

  function scheduleAutoFillByEmail(idx: number, rawVal: string) {
    clearLookupDebounce(idx);
    const normalized = rawVal.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized)) return;
    if (lastLookedUpEmailRef.current[idx] === normalized) return;
    lookupDebounceTimersRef.current[idx] = setTimeout(() => {
      delete lookupDebounceTimersRef.current[idx];
      handleAutoFillByEmail(idx, normalized);
    }, 550);
  }

  // ── AUTO-FILL THÔNG TIN NHÂN SỰ TỪ EMAIL (Kết hợp Workday + Lịch sử gần nhất) ──
  async function handleAutoFillByEmail(
    idx: number,
    rawEmail?: string,
    previousEmailOverride?: string
  ) {
    clearLookupDebounce(idx);
    const currentRow = participantsRef.current[idx];
    const targetClientKey = currentRow?._clientKey;
    const emailToQuery = (rawEmail ?? currentRow?.businessEmail ?? "").trim().toLowerCase();
    if (!emailToQuery || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailToQuery)) return;

    const lastResolvedEmail = lastLookedUpEmailRef.current[idx] || "";
    // Không gọi lại API / không ghi đè các ô user tự sửa tay khi email không thay đổi (kể cả khi đang load ?edit=ID)
    if (lastResolvedEmail && lastResolvedEmail === emailToQuery) return;

    const oldEmail = (previousEmailOverride ?? lastResolvedEmail ?? "").trim().toLowerCase();

    setLookupLoadingMap((prev) => ({ ...prev, [idx]: true }));
    try {
      const res = await fetch(
        `/api/business-trips/employees/by-email?email=${encodeURIComponent(emailToQuery)}`
      );
      if (!res.ok) {
        lastLookedUpEmailRef.current[idx] = emailToQuery;
        setLookupBadgeMap((prev) => {
          const next = { ...prev };
          delete next[idx];
          return next;
        });
        return;
      }
      const json = await res.json();
      const emp: BusinessTripEmployeeLookupResult | undefined = json?.data;
      if (!emp) return;

      const resolvedEmail = (emp.businessEmail || emp.email || emailToQuery).trim().toLowerCase();
      const isEmailChanged = Boolean(oldEmail && oldEmail !== resolvedEmail);

      // Xác định lại đúng index mới nhất từ ref (tránh stale closure khi user thêm/xóa hành khách trong lúc đang tra cứu)
      const latestParticipants = participantsRef.current;
      const resolvedIdx = targetClientKey
        ? latestParticipants.findIndex((item) => item._clientKey === targetClientKey)
        : idx;
      if (resolvedIdx < 0 || resolvedIdx >= latestParticipants.length) return;

      lastLookedUpEmailRef.current[resolvedIdx] = resolvedEmail;

      const pickStr = (incoming?: string | null, current?: string | null) =>
        isEmailChanged ? incoming || "" : current?.trim() ? current : incoming || "";
      const pickDate = (incoming?: string | null, current?: string | null) => {
        const formatted = incoming ? String(incoming).split("T")[0] : "";
        return isEmailChanged ? formatted : current?.trim() ? current : formatted;
      };

      const incomingIdCard = emp.cccd || emp.idCardNumber || emp.passportNumber || "";
      const incomingPassport = emp.passportNumber || emp.cccd || emp.idCardNumber || "";

      // Danh sách email hợp lệ của toàn bộ participants mới nhất sau khi cập nhật dòng `resolvedIdx`
      const activeParticipantEmails = latestParticipants
        .map((p, i) =>
          i === resolvedIdx ? resolvedEmail : (p.businessEmail || "").trim().toLowerCase()
        )
        .filter((e) => Boolean(e && e.includes("@")));
      const activeEmailSet = new Set(activeParticipantEmails);

      // 1. Chỉ cập nhật (replace) đúng phần tử theo `_clientKey` / `resolvedIdx` trên `prev` mới nhất
      //    - Đổi sang email khác: điền mới toàn bộ theo dữ liệu tra cứu
      //    - Lần đầu nhập email / email không đổi: chỉ điền các ô đang trống, không ghi đè ô user tự sửa tay
      setParticipants((prev) =>
        prev.map((item, i) => {
          const isTarget = targetClientKey
            ? item._clientKey === targetClientKey
            : i === resolvedIdx;
          if (!isTarget) return item;
          return {
            ...item,
            userId: isEmailChanged ? emp.userId || null : item.userId || emp.userId || null,
            employeeCode: isEmailChanged
              ? emp.employeeCode || null
              : item.employeeCode || emp.employeeCode || null,
            businessEmail: resolvedEmail,
            fullName: pickStr(emp.fullName, item.fullName),
            dateOfBirth: pickDate(emp.dateOfBirth, item.dateOfBirth),
            idCardNumber: pickStr(incomingIdCard, item.idCardNumber),
            passportNumber: pickStr(incomingPassport, item.passportNumber),
            cccdExpiryDate: pickDate(emp.cccdExpiryDate, item.cccdExpiryDate),
            jobTitle: pickStr(emp.jobTitle, item.jobTitle),
            departmentName: pickStr(emp.departmentName, item.departmentName),
            employeeRank: isEmailChanged
              ? emp.employeeRank || "Chuyên viên - 01"
              : item.employeeRank && item.employeeRank !== "Chuyên viên - 01"
              ? item.employeeRank
              : emp.employeeRank || item.employeeRank || "Chuyên viên - 01",
            phoneNumber: pickStr(emp.phoneNumber, item.phoneNumber),
            haveVisa: isEmailChanged
              ? Boolean(emp.haveVisa)
              : Boolean(item.haveVisa) || Boolean(emp.haveVisa),
            lineManagerEmail: pickStr(emp.lineManagerEmail, item.lineManagerEmail),
            deptHeadEmail: pickStr(emp.deptHeadEmail, item.deptHeadEmail),
          };
        })
      );

      // 2. Đồng bộ email hành khách vào chặng bay: thay thế email cũ tại dòng `resolvedIdx` và dọn sạch các email đã xóa khỏi `participants`
      setItineraries((prev) =>
        prev.map((leg, legIdx) => {
          const currentList = Array.isArray(leg.passengerEmails)
            ? leg.passengerEmails.map((e) => e.trim().toLowerCase())
            : [];

          const replaced = currentList
            .map((e) => (oldEmail && e === oldEmail ? resolvedEmail : e))
            .filter((e) => activeEmailSet.has(e) || e.startsWith("pax_"));

          if (legIdx === 0 && !replaced.includes(resolvedEmail)) {
            replaced.push(resolvedEmail);
          }

          return {
            ...leg,
            passengerEmails: Array.from(new Set(replaced)),
          };
        })
      );

      // 3. Đồng bộ danh sách lưu trú (stays) để không giữ lại email cũ đã xóa
      setStays((prev) =>
        prev.map((st) => {
          const currentList = Array.isArray(st.passengerEmails)
            ? st.passengerEmails.map((e) => e.trim().toLowerCase())
            : [];
          if (currentList.length === 0) return st;
          const cleaned = currentList
            .map((e) => (oldEmail && e === oldEmail ? resolvedEmail : e))
            .filter((e) => activeEmailSet.has(e));
          return {
            ...st,
            passengerEmails: Array.from(
              new Set(cleaned.length > 0 ? cleaned : activeParticipantEmails)
            ),
          };
        })
      );

      const source = emp.source || (emp.employeeCode ? "WORKDAY" : "HISTORY");
      const badgeLabel =
        source === "HISTORY"
          ? "Đã điền từ thông tin đã lưu"
          : "Đã tự động điền thông tin nhân sự";
      setLookupBadgeMap((prev) => ({
        ...prev,
        [resolvedIdx]: { label: badgeLabel, source },
      }));
      setActiveSuggestionIdx((curr) => (curr === resolvedIdx ? null : curr));
      toastRef.current(
        source === "HISTORY"
          ? `Đã điền thông tin đã lưu của ${emp.fullName || resolvedEmail}`
          : `Đã tự động điền thông tin của ${emp.fullName || resolvedEmail}${
              emp.departmentName ? ` (${emp.departmentName})` : ""
            }`,
        "success"
      );
    } catch {
      // Không chặn người dùng nhập thủ công nếu không tìm thấy
    } finally {
      setLookupLoadingMap((prev) => ({ ...prev, [idx]: false }));
    }
  }

  // Tìm kiếm gợi ý nhân sự từ Workday Uniform khi gõ Email / Tên
  async function handleSearchEmployeeSuggestions(idx: number, query: string) {
    const q = query.trim();
    if (q.length < 2) {
      setEmailSuggestionsMap((prev) => ({ ...prev, [idx]: [] }));
      return;
    }
    try {
      const res = await fetch(
        `/api/uniform/employees/search?q=${encodeURIComponent(q)}&limit=6`
      );
      if (!res.ok) return;
      const json = await res.json();
      const rows = Array.isArray(json?.data) ? json.data : [];
      const mapped = rows
        .filter((r: any) => r?.businessEmail || r?.email)
        .map((r: any) => ({
          email: String(r.businessEmail || r.email).trim(),
          name: String(r.name || r.fullName || "").trim(),
          code: r.code || null,
          department: r.department || null,
          jobTitle: r.jobTitle || null,
        }));
      setEmailSuggestionsMap((prev) => ({ ...prev, [idx]: mapped }));
    } catch {
      // Bỏ qua nếu không có quyền hoặc lỗi mạng
    }
  }

  // Upload file Phiếu Đăng Kí Công Tác (khi chọn khu vực Nước Ngoài)
  async function handleUploadForeignTripForm(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingForeignForm(true);
    try {
      const fd = new FormData();
      fd.append("file", file);

      const res = await fetch("/api/business-trips/upload-foreign-form", {
        method: "POST",
        body: fd,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Không thể tải lên Phiếu Đăng Kí Công Tác");
      }

      const uploadedUrl = data?.data?.url || data?.url || "";
      if (!uploadedUrl) {
        throw new Error("Máy chủ không trả về đường dẫn tệp sau khi tải lên");
      }

      setForeignTripFormUrl(uploadedUrl);
      setForeignTripFormName(file.name);
      toast(`Đã đính kèm Phiếu Đăng Kí Công Tác: ${file.name}`, "success");
    } catch (err: any) {
      toast(err?.message || "Lỗi khi tải lên Phiếu Đăng Kí Công Tác", "error");
    } finally {
      setUploadingForeignForm(false);
    }
  }

  function addParticipant() {
    setParticipants((prev) => [
      ...prev,
      {
        _clientKey: nextParticipantKey(),
        businessEmail: "",
        fullName: "",
        dateOfBirth: "",
        idCardNumber: "",
        passportNumber: "",
        cccdExpiryDate: "",
        jobTitle: "",
        departmentName: "",
        employeeRank: "Chuyên viên - 01",
        phoneNumber: "",
        haveVisa: false,
        lineManagerEmail: "",
        deptHeadEmail: "",
      },
    ]);
  }

  function removeParticipant(idx: number) {
    const currentList = participantsRef.current;
    if (currentList.length <= 1) return;
    const removedEmail = (currentList[idx]?.businessEmail || "").trim();
    // Hủy tất cả timer debounce từ idx trở đi để tránh closure giữ index cũ sau khi dịch mảng
    Object.keys(lookupDebounceTimersRef.current).forEach((k) => {
      const num = Number(k);
      if (num >= idx) clearLookupDebounce(num);
    });

    const shiftRecord = <T,>(rec: Record<number, T>): Record<number, T> => {
      const next: Record<number, T> = {};
      Object.entries(rec).forEach(([k, v]) => {
        const num = Number(k);
        if (num < idx) next[num] = v;
        else if (num > idx) next[num - 1] = v;
      });
      return next;
    };

    lastLookedUpEmailRef.current = shiftRecord(lastLookedUpEmailRef.current);
    lookupDebounceTimersRef.current = shiftRecord(lookupDebounceTimersRef.current);
    setLookupBadgeMap((prev) => shiftRecord(prev));
    setLookupLoadingMap((prev) => shiftRecord(prev));
    setEmailSuggestionsMap((prev) => shiftRecord(prev));

    setParticipants((prev) => prev.filter((_, i) => i !== idx));

    // Dọn sạch email đã xóa (không phân biệt hoa/thường) và dịch lại token tạm PAX_# cho cả Khối 3 & Khối 4
    const removedEmailLower = removedEmail.toLowerCase();
    const removedPaxNum = idx + 1;
    const cleanPassengerTokens = (list?: string[] | null): string[] => {
      const next: string[] = [];
      for (const raw of list || []) {
        const trimmed = raw.trim();
        if (!trimmed) continue;
        if (removedEmailLower && trimmed.toLowerCase() === removedEmailLower) continue;
        const paxMatch = trimmed.match(/^PAX_(\d+)$/i);
        if (paxMatch) {
          const num = Number(paxMatch[1]);
          if (num === removedPaxNum) continue;
          if (num > removedPaxNum) {
            next.push(`PAX_${num - 1}`);
            continue;
          }
        }
        next.push(trimmed);
      }
      return Array.from(new Set(next));
    };

    setItineraries((prev) =>
      prev.map((it) => ({
        ...it,
        passengerEmails: cleanPassengerTokens(it.passengerEmails),
      }))
    );
    setStays((prev) =>
      prev.map((st) => ({
        ...st,
        passengerEmails: cleanPassengerTokens(st.passengerEmails),
      }))
    );
  }

  // LAZY-LOAD: Chỉ tải dataset ~600 sân bay quốc tế khi user chọn "Nước Ngoài"
  useEffect(() => {
    if (departureRegion !== "ABROAD" || worldAirports) return;
    let cancelled = false;
    getWorldAirports().then((list) => {
      if (!cancelled) setWorldAirports(list);
    });
    return () => {
      cancelled = true;
    };
  }, [departureRegion, worldAirports]);

  // Combobox options cho Sân bay - HARD FILTER theo khu vực:
  // - Khu vực trong nước (NORTH/CENTRAL/SOUTHERN): chỉ 22 sân bay Việt Nam đúng vùng
  // - Nước Ngoài (ABROAD): toàn bộ ~600 sân bay quốc tế + 4 hub VN (SGN/HAN/DAD/CXR) lên đầu
  const airportComboboxOptions: ComboboxOption[] = useMemo(() => {
    if (departureRegion === "ABROAD") {
      // Dataset quốc tế chưa tải xong → trả về fallback VN airports trong lúc chờ
      const abroadList = worldAirports ?? BT_AIRPORTS.filter((a) => a.region === "ABROAD");
      const sorted = sortAirportsWithVNFirst([...abroadList, ...BT_AIRPORTS.filter((a) => a.region !== "ABROAD")]);
      return sorted.map((a) => ({
        value: a.displayName,
        label: `${a.name} (${a.iata})`,
        subLabel: `${a.city}, ${a.country}`,
        isPreferred: a.country === "Việt Nam",
        badge: a.country === "Việt Nam" ? "Hub Việt Nam" : undefined,
        iconType: "airport" as const,
      }));
    }

    // Khu vực trong nước: hiển thị toàn bộ sân bay nội địa Việt Nam
    return BT_AIRPORTS.filter((a) => a.region !== "ABROAD").map((a) => ({
      value: a.displayName,
      label: `${a.name} (${a.iata})`,
      subLabel: `${a.city}, ${a.country}`,
      isPreferred: true,
      badge: "Nội địa VN",
      iconType: "airport" as const,
    }));
  }, [departureRegion, worldAirports]);

  // Danh sách gợi ý Địa điểm lưu trú (Khách sạn) dùng chung từ dữ liệu Sân bay, lọc theo Trong nước / Nước ngoài
  const stayLocationOptions: ComboboxOption[] = useMemo(
    () => buildStayLocationOptions(departureRegion, worldAirports),
    [departureRegion, worldAirports]
  );

  // TỰ ĐỘNG CẬP NHẬT GỢI Ý KHI ĐỔI "KHU VỰC ĐẾN CÔNG TÁC"
  function handleRegionChange(newRegion: BtRegion) {
    setDepartureRegion(newRegion);

    // Tìm sân bay đại diện cho khu vực mới
    const targetAirports = getAirportsByRegion(newRegion);
    const defaultAirport = targetAirports[0] || BT_AIRPORTS[0];

    // Cập nhật chặng bay 1: giữ ga đi (mặc định SGN nếu bay ra Bắc/Trung/Abroad, hoặc HAN nếu bay vào Nam)
    const defaultOrigin =
      newRegion === "SOUTHERN"
        ? "Sân bay Quốc tế Nội Bài (HAN) - Hà Nội, Việt Nam"
        : "Sân bay Quốc tế Tân Sơn Nhất (SGN) - TP. Hồ Chí Minh, Việt Nam";

    setItineraries((prev) => {
      if (prev.length === 0) return prev;
      const updated = [...prev];
      updated[0] = {
        ...updated[0],
        fromLocation: updated[0].fromLocation || defaultOrigin,
        toLocation: defaultAirport.displayName,
      };

      // Nếu có chặng 2 (Chiều về) -> Tự động đảo chiều
      if (updated.length > 1) {
        returnLegManualEditedRef.current = false;
        updated[1] = {
          ...updated[1],
          fromLocation: defaultAirport.displayName,
          toLocation: updated[0].fromLocation || defaultOrigin,
          isReturnTrip: true,
        };
      }
      return updated;
    });

    // Cập nhật tỉnh thành lưu trú gợi ý tương ứng khu vực
    // Nước ngoài: mặc định loại hình Khách sạn (khóa Nhà công vụ), bỏ trống province/location nội địa để auto-fill theo sân bay quốc tế
    const isAbroadRegion = newRegion === "ABROAD";
    const defaultProv = getDefaultProvinceByRegion(newRegion);
    setStayDirtyFlags((prev) => {
      const next: Record<number, StayDirtyFlag> = {};
      Object.entries(prev).forEach(([k, v]) => {
        next[Number(k)] = { ...v, locationDirty: false };
      });
      return next;
    });
    setStays((prev) =>
      prev.map((s, idx) => ({
        ...s,
        stayType: isAbroadRegion ? "HOTEL" : s.stayType,
        province: isAbroadRegion ? "" : idx === 0 ? defaultProv.code : s.province,
        location: isAbroadRegion ? "" : idx === 0 ? defaultProv.label : s.location,
      }))
    );
  }

  // Chuyển chế độ loại hành trình (Một chiều | Khứ hồi | Nhiều chặng)
  function handleFlightTripTypeChange(nextType: FlightTripType) {
    setFlightTripType(nextType);

    if (nextType === "ONE_WAY") {
      returnLegManualEditedRef.current = false;
      setItineraries((prev) =>
        prev.length > 0 ? [{ ...prev[0], isReturnTrip: false }] : prev
      );
      return;
    }

    if (nextType === "ROUND_TRIP") {
      setItineraries((prev) => {
        if (prev.length === 0) return prev;
        const first: BusinessTripItinerary = { ...prev[0], isReturnTrip: false };
        if (prev.length === 1) {
          returnLegManualEditedRef.current = false;
          const returnLeg: BusinessTripItinerary = {
            transport: "FLIGHTS",
            ticketClass: first.ticketClass || "ECONOMY",
            fromLocation: first.toLocation || "",
            toLocation: first.fromLocation || "",
            departureTime: "",
            isReturnTrip: true,
            passengerEmails: [...(first.passengerEmails || [])],
          };
          return [first, returnLeg];
        }
        const secondRaw = prev[1];
        const second: BusinessTripItinerary = {
          ...secondRaw,
          fromLocation: secondRaw.fromLocation || first.toLocation || "",
          toLocation: secondRaw.toLocation || first.fromLocation || "",
          isReturnTrip: true,
        };
        return [first, second];
      });
      return;
    }

    // MULTI_CITY: giữ nguyên các chặng hiện có; nếu mới có 1 chặng thì thêm sẵn chặng 2 nối tiếp
    setItineraries((prev) => {
      if (prev.length !== 1) return prev;
      const first = prev[0];
      return [
        first,
        {
          transport: "FLIGHTS",
          ticketClass: first.ticketClass || "ECONOMY",
          fromLocation: first.toLocation || "",
          toLocation: "",
          departureTime: "",
          isReturnTrip: false,
          passengerEmails: [...(first.passengerEmails || [])],
        },
      ];
    });
  }

  // Cập nhật sân bay đi/đến và tự đồng bộ ngược chặng 2 khi ở chế độ Khứ hồi (nếu chặng 2 chưa bị sửa tay)
  function handleItineraryAirportChange(
    idx: number,
    field: "fromLocation" | "toLocation",
    val: string
  ) {
    if (idx === 1) {
      returnLegManualEditedRef.current = true;
    }
    setItineraries((prev) =>
      prev.map((item, i) => {
        if (i === idx) {
          return { ...item, [field]: val };
        }
        if (
          idx === 0 &&
          i === 1 &&
          flightTripType === "ROUND_TRIP" &&
          prev.length === 2 &&
          !returnLegManualEditedRef.current
        ) {
          return {
            ...item,
            [field === "fromLocation" ? "toLocation" : "fromLocation"]: val,
          };
        }
        return item;
      })
    );
  }

  // Đảo chiều Điểm đi ⇄ Điểm đến cho 1 chặng bay (kèm đồng bộ chặng 2 nếu đang Khứ hồi tự động)
  function handleSwapItineraryAirports(idx: number) {
    setSwapRotationMap((prev) => ({ ...prev, [idx]: (prev[idx] || 0) + 1 }));
    if (idx === 1) {
      returnLegManualEditedRef.current = true;
    }
    setItineraries((prev) =>
      prev.map((item, i) => {
        if (i === idx) {
          return {
            ...item,
            fromLocation: item.toLocation,
            toLocation: item.fromLocation,
          };
        }
        if (
          idx === 0 &&
          i === 1 &&
          flightTripType === "ROUND_TRIP" &&
          prev.length === 2 &&
          !returnLegManualEditedRef.current
        ) {
          return {
            ...item,
            fromLocation: item.toLocation,
            toLocation: item.fromLocation,
          };
        }
        return item;
      })
    );
  }

  // Quản lý chặng di chuyển (Tự động đảo chiều khi thêm chặng 2)
  function addItinerary() {
    const allEmails = participants
      .map((p) => (p.businessEmail || "").trim())
      .filter(Boolean);
    setItineraries((prev) => {
      const prevLeg = prev[prev.length - 1];
      const nextCount = prev.length + 1;
      const isReturn = prev.length >= 1;
      if (nextCount === 2 && flightTripType === "ONE_WAY") {
        setFlightTripType("ROUND_TRIP");
        returnLegManualEditedRef.current = false;
      } else if (nextCount >= 3) {
        setFlightTripType("MULTI_CITY");
      }
      return [
        ...prev,
        {
          transport: "FLIGHTS",
          ticketClass: prevLeg?.ticketClass || "ECONOMY",
          fromLocation: isReturn
            ? prevLeg?.toLocation || ""
            : "Sân bay Quốc tế Tân Sơn Nhất (SGN) - TP. Hồ Chí Minh, Việt Nam",
          toLocation: isReturn
            ? prevLeg?.fromLocation || ""
            : "Sân bay Quốc tế Nội Bài (HAN) - Hà Nội, Việt Nam",
          departureTime: "",
          isReturnTrip: isReturn,
          passengerEmails:
            prevLeg?.passengerEmails && prevLeg.passengerEmails.length > 0
              ? [...prevLeg.passengerEmails]
              : allEmails,
        },
      ];
    });
  }

  function removeItinerary(idx: number) {
    setItineraries((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (next.length <= 1) {
        setFlightTripType("ONE_WAY");
        returnLegManualEditedRef.current = false;
      }
      return next;
    });
  }

  // Bật / tắt chọn 1 hành khách trong chặng bay
  function togglePassengerInItinerary(legIdx: number, emailOrToken: string) {
    setItineraries((prev) =>
      prev.map((leg, idx) => {
        if (idx !== legIdx) return leg;
        const current = Array.isArray(leg.passengerEmails) ? leg.passengerEmails : [];
        const exists = current.includes(emailOrToken);
        const nextList = exists
          ? current.filter((item) => item !== emailOrToken)
          : [...current, emailOrToken];
        return {
          ...leg,
          passengerEmails: nextList,
        };
      })
    );
  }

  // Chọn toàn bộ hành khách vào chặng bay
  function selectAllPassengersInItinerary(legIdx: number) {
    const allTokens = passengerIdentityList
      .map((p) => p.email || p.token)
      .filter(Boolean);
    setItineraries((prev) =>
      prev.map((leg, idx) => (idx === legIdx ? { ...leg, passengerEmails: allTokens } : leg))
    );
  }

  // Tách 1 hoặc các hành khách khác lịch trình ra một khối chặng bay riêng
  function splitPassengerToSeparateLeg(legIdx: number, emailOrToken: string) {
    const sourceLeg = itineraries[legIdx];
    if (!sourceLeg) return;

    setItineraries((prev) => {
      const updated = prev.map((leg, idx) => {
        if (idx !== legIdx) return leg;
        const current = Array.isArray(leg.passengerEmails) && leg.passengerEmails.length > 0
          ? leg.passengerEmails
          : passengerIdentityList.map((p) => p.email || p.token);
        return {
          ...leg,
          passengerEmails: current.filter((e) => e !== emailOrToken),
        };
      });

      const newSeparateLeg: BusinessTripItinerary = {
        transport: "FLIGHTS",
        ticketClass: sourceLeg.ticketClass || "ECONOMY",
        fromLocation: sourceLeg.fromLocation,
        toLocation: sourceLeg.toLocation,
        departureTime: sourceLeg.departureTime || "",
        isReturnTrip: Boolean(sourceLeg.isReturnTrip),
        passengerEmails: [emailOrToken],
      };

      return [...updated, newSeparateLeg];
    });
    setFlightTripType("MULTI_CITY");

    toast("Đã tách hành khách sang khối chặng bay riêng!", "success");
  }

  // Tách tất cả hành khách chưa được chọn ở chặng hiện tại thành một khối chặng riêng
  function createSeparateLegForUnassignedPassengers(legIdx: number) {
    const sourceLeg = itineraries[legIdx];
    if (!sourceLeg) return;
    const assigned = new Set(sourceLeg.passengerEmails || []);
    const unassigned = passengerIdentityList
      .map((p) => p.email || p.token)
      .filter((t) => Boolean(t) && !assigned.has(t));

    if (unassigned.length === 0) {
      toast("Tất cả hành khách đã nằm trong chặng này. Bạn có thể bấm nút 'Tách chặng' trên từng hành khách!", "info");
      return;
    }

    setItineraries((prev) => [
      ...prev,
      {
        transport: "FLIGHTS",
        ticketClass: sourceLeg.ticketClass || "ECONOMY",
        fromLocation: sourceLeg.fromLocation,
        toLocation: sourceLeg.toLocation,
        departureTime: sourceLeg.departureTime || "",
        isReturnTrip: Boolean(sourceLeg.isReturnTrip),
        passengerEmails: unassigned,
      },
    ]);
    setFlightTripType("MULTI_CITY");
    toast(`Đã tạo chặng bay riêng cho ${unassigned.length} hành khách khác lịch trình!`, "success");
  }

  // Bật / tắt chọn 1 hành khách trong địa điểm lưu trú -> reset dirtyFlag của thẻ đó để auto-fill cập nhật đúng chặng bay của nhóm mới
  function togglePassengerInStay(stayIdx: number, emailOrToken: string) {
    setStayExplicitPax((prev) => ({ ...prev, [stayIdx]: true }));
    setStayDirtyFlags((prev) => ({
      ...prev,
      [stayIdx]: { checkInDirty: false, checkOutDirty: false, locationDirty: false },
    }));
    setStays((prev) =>
      prev.map((st, idx) => {
        if (idx !== stayIdx) return st;
        const current = Array.isArray(st.passengerEmails) ? st.passengerEmails : [];
        const exists = current.some(
          (item) => item.toLowerCase() === emailOrToken.toLowerCase()
        );
        const nextList = exists
          ? current.filter((item) => item.toLowerCase() !== emailOrToken.toLowerCase())
          : [...current, emailOrToken];
        return { ...st, passengerEmails: nextList };
      })
    );
  }

  // Chọn toàn bộ hành khách vào địa điểm lưu trú -> reset dirtyFlag để tính lại min/max ngày & địa điểm
  function selectAllPassengersInStay(stayIdx: number) {
    const allTokens = passengerIdentityList
      .map((p) => p.email || p.token)
      .filter(Boolean);
    setStayExplicitPax((prev) => ({ ...prev, [stayIdx]: true }));
    setStayDirtyFlags((prev) => ({
      ...prev,
      [stayIdx]: { checkInDirty: false, checkOutDirty: false, locationDirty: false },
    }));
    setStays((prev) =>
      prev.map((st, idx) => (idx === stayIdx ? { ...st, passengerEmails: allTokens } : st))
    );
  }

  // Bật / tắt công tắc dịch vụ Lưu trú:
  // Khi chuyển từ tắt -> bật (và không phải đang load ?edit=ID) mà Khối 3 đã có nhiều chặng bay tới các điểm khác nhau,
  // tự động sinh sẵn các thẻ lưu trú tương ứng với từng nhóm điểm đến & gán đúng hành khách.
  function handleToggleStayService() {
    setSvcStay((wasOn) => {
      const nextOn = !wasOn;
      if (nextOn && !editId && svcFlight && itineraries.length > 0) {
        const hasAnyDirtyStay = Object.values(stayDirtyFlags).some(
          (f) => f?.checkInDirty || f?.checkOutDirty || f?.locationDirty
        );
        if (!hasAnyDirtyStay) {
          const grouped = buildGroupedStaysFromItineraries({
            itineraries,
            participants,
            departureRegion,
          });
          if (grouped.length > 0) {
            setStays(grouped);
            const nextExplicit: Record<number, boolean> = {};
            grouped.forEach((_, i) => {
              nextExplicit[i] = true;
            });
            setStayExplicitPax(nextExplicit);
            setStayDirtyFlags({});
          }
        }
      }
      return nextOn;
    });
  }

  // Quản lý chỗ ở — khi bấm "+ Thêm nơi ở", tự động tick các hành khách chưa được gán ở các thẻ trước
  function addStay() {
    const isAbroad = departureRegion === "ABROAD";
    const defaultProv = getDefaultProvinceByRegion(departureRegion);
    const allTokens = passengerIdentityList
      .map((p) => p.email || p.token)
      .filter(Boolean);

    const assignedSet = new Set<string>();
    stays.forEach((st, idx) => {
      const list = Array.isArray(st.passengerEmails) ? st.passengerEmails : [];
      const isImplicitAll = !stayExplicitPax[idx] && list.length === 0;
      if (isImplicitAll) {
        allTokens.forEach((t) => assignedSet.add(t.toLowerCase()));
      } else {
        list.forEach((t) => assignedSet.add(t.trim().toLowerCase()));
      }
    });

    const unassignedTokens = allTokens.filter((t) => !assignedSet.has(t.toLowerCase()));
    const nextIdx = stays.length;

    setStayExplicitPax((prev) => ({ ...prev, [nextIdx]: true }));
    setStays((prev) => [
      ...prev,
      {
        stayType: "HOTEL",
        province: "",
        location: isAbroad ? "" : defaultProv.label,
        checkInDate: "",
        checkOutDate: "",
        totalNights: 1,
        passengerEmails: unassignedTokens,
        hotelName: "",
        hotelPreferenceNote: "",
      },
    ]);
  }

  function removeStay(idx: number) {
    setStays((prev) => prev.filter((_, i) => i !== idx));
    setStayDirtyFlags((prev) => {
      const next: typeof prev = {};
      Object.entries(prev).forEach(([k, v]) => {
        const num = Number(k);
        if (num < idx) next[num] = v;
        else if (num > idx) next[num - 1] = v;
      });
      return next;
    });
    setStayExplicitPax((prev) => {
      const next: Record<number, boolean> = {};
      Object.entries(prev).forEach(([k, v]) => {
        const num = Number(k);
        if (num < idx) next[num] = v;
        else if (num > idx) next[num - 1] = v;
      });
      return next;
    });
  }

  async function handleSubmit(isDraft: boolean) {
    if (!title.trim()) {
      toast("Vui lòng nhập tiêu đề chuyến công tác", "error");
      return;
    }

    // Kiểm tra hợp lệ thành viên / người đi cùng
    for (let i = 0; i < participants.length; i++) {
      const p = participants[i];
      if (i === 0 && !p.businessEmail.trim()) {
        toast("Vui lòng điền Email cho hành khách chính (#1)", "error");
        return;
      }
      if (!p.fullName.trim()) {
        toast(`Vui lòng điền Họ và tên cho hành khách #${i + 1}`, "error");
        return;
      }
      if (!p.cccdExpiryDate?.trim()) {
        toast(
          `Vui lòng nhập Hạn CCCD cho hành khách #${i + 1} (${p.fullName || p.businessEmail || ""})`,
          "error"
        );
        return;
      }
      if (!p.passportNumber?.trim() && !p.idCardNumber?.trim()) {
        toast(
          `Vui lòng nhập số CCCD / Passport cho hành khách #${i + 1} (${p.fullName || p.businessEmail || ""})`,
          "error"
        );
        return;
      }
    }

    if (!isDraft) {
      // Tách dịch vụ độc lập: submit chính thức bắt buộc chọn >= 1 dịch vụ
      if (!hasAnyService) {
        toast("Vui lòng chọn ít nhất 1 dịch vụ: Vé máy bay hoặc Lưu trú", "error");
        return;
      }
      if (svcFlight && invalidReturnLegIndices.size > 0) {
        const firstInvalid = Math.min(...Array.from(invalidReturnLegIndices));
        toast(
          `Thời gian khởi hành chiều về (Chặng ${firstInvalid + 1}) phải sau chiều đi tương ứng. Vui lòng kiểm tra lại!`,
          "error"
        );
        return;
      }
      const activeStays = svcStay ? stays : [];
      const todayVn = getVnTodayDate();
      const nowVn = new Date(getVnNowDatetimeLocal() + ":00+07:00");
      const invalidPastLeg = svcFlight
        ? itineraries.findIndex((it) => {
            const departure = it.departureTime ? new Date(toVnIsoWithOffset(it.departureTime)) : null;
            return departure && !Number.isNaN(departure.getTime()) && departure.getTime() <= nowVn.getTime();
          })
        : -1;
      if (invalidPastLeg >= 0) {
        toast(`Giờ khởi hành Chặng ${invalidPastLeg + 1} phải sau thời điểm hiện tại`, "error");
        return;
      }
      const invalidPastStay = activeStays.find((st) => st.checkInDate && st.checkInDate < todayVn);
      if (invalidPastStay) {
        toast("Ngày nhận phòng không được trước ngày hôm nay", "error");
        return;
      }
      const invalidStay = activeStays.find(
        (st) => st.checkInDate && st.checkOutDate && st.checkOutDate < st.checkInDate
      );
      if (invalidStay) {
        toast("Ngày Check-out phải sau hoặc cùng ngày Check-in", "error");
        return;
      }
      // Validate khối đang bật: vé phải có >= 1 chặng hợp lệ, lưu trú phải có >= 1 điểm hợp lệ
      if (svcFlight) {
        const hasValidLeg = itineraries.some(
          (it) => it.fromLocation && it.toLocation && it.departureTime
        );
        if (!hasValidLeg) {
          toast("Dịch vụ Vé máy bay cần ít nhất 1 chặng bay hợp lệ (điểm đi, điểm đến, giờ khởi hành)", "error");
          return;
        }
      }
      if (svcStay) {
        const hasValidStay = activeStays.some(
          (st) => (st.location || st.province) && st.checkInDate && st.checkOutDate
        );
        if (!hasValidStay) {
          toast("Dịch vụ Lưu trú cần ít nhất 1 địa điểm hợp lệ (tỉnh/thành + ngày Check-in/out)", "error");
          return;
        }
        // Bắt buộc mỗi địa điểm lưu trú có >= 1 hành khách được chọn
        const allValidEmailsSet = new Set(
          participants
            .map((p, i) => ((p.businessEmail || "").trim().toLowerCase() || `pax_${i + 1}`))
            .filter(Boolean)
        );
        for (let i = 0; i < activeStays.length; i++) {
          const st = activeStays[i];
          if (!((st.location || st.province) && st.checkInDate && st.checkOutDate)) continue;
          const selectedTokens = (st.passengerEmails || [])
            .map((e) => e.trim().toLowerCase())
            .filter((e) => allValidEmailsSet.has(e));
          const isExplicitEmpty = Boolean(stayExplicitPax[i]) && selectedTokens.length === 0;
          if (isExplicitEmpty) {
            toast(
              `Địa điểm lưu trú #${i + 1} bắt buộc phải chọn ít nhất 1 hành khách lưu trú`,
              "error"
            );
            return;
          }
        }
      }
    }

    setLoading(true);
    try {
      const allValidParticipantEmails = participants
        .map((p) => p.businessEmail?.trim().toLowerCase())
        .filter((e): e is string => Boolean(e && e.includes("@")));
      const validParticipantEmailSet = new Set(allValidParticipantEmails);

      const payload = {
        title: title.trim(),
        purpose: purpose.trim() || undefined,
        departureRegion,
        administrativeRegion,
        foreignTripFormUrl:
          departureRegion === "ABROAD" && foreignTripFormUrl.trim()
            ? foreignTripFormUrl.trim()
            : undefined,
        isDraft,
        // Kinh phí do Hành chính nhập ở màn hình Chi tiết; backend mặc định = 0
        hasCarBooking: false,
        note: note.trim() || undefined,
        participants: participants.map(({ _clientKey: _ignored, ...p }) => ({
          ...p,
          dateOfBirth: p.dateOfBirth?.trim() || undefined,
          cccdExpiryDate: p.cccdExpiryDate?.trim() || undefined,
          businessEmail: p.businessEmail?.trim() || "",
          haveVisa: Boolean(p.haveVisa),
          lineManagerEmail: p.lineManagerEmail?.trim() || undefined,
          deptHeadEmail: p.deptHeadEmail?.trim() || undefined,
        })),
        // Tách dịch vụ: khối tắt -> gửi mảng rỗng [], khối bật -> lọc dòng hợp lệ
        itineraries: svcFlight
          ? itineraries
              .filter((it) => it.fromLocation && it.toLocation && it.departureTime)
              .map((it) => {
                const validLegEmails = (it.passengerEmails || [])
                  .map((e) => e.trim().toLowerCase())
                  .filter((e) => e.includes("@") && validParticipantEmailSet.has(e));
                return {
                  ...it,
                  transport: "FLIGHTS" as const,
                  ticketClass: it.ticketClass || "ECONOMY",
                  departureTime: toVnIsoWithOffset(it.departureTime),
                  passengerEmails:
                    validLegEmails.length > 0 ? validLegEmails : allValidParticipantEmails,
                };
              })
          : [],
        stays: svcStay
          ? stays
              .map((st, idx) => ({ st, idx }))
              .filter(({ st }) => (st.location || st.province) && st.checkInDate && st.checkOutDate)
              .map(({ st, idx }) => {
                const isAbroadStay = departureRegion === "ABROAD";
                const normType = normalizeStayType(st.stayType);
                // Nước ngoài hoặc Khách sạn: không gắn mã tỉnh Nhà công vụ để Detail/Email không hiển thị lệch tỉnh
                const provCode =
                  isAbroadStay || normType === "HOTEL"
                    ? null
                    : ((st.province as BtStayProvince) || "HN");
                const provLabel = provCode ? getProvinceLabelByCode(provCode) : "";
                const validStayEmails = (st.passengerEmails || [])
                  .map((e) => e.trim().toLowerCase())
                  .filter((e) => e.includes("@") && validParticipantEmailSet.has(e));
                const resolvedEmails =
                  validStayEmails.length > 0
                    ? validStayEmails
                    : !stayExplicitPax[idx]
                    ? allValidParticipantEmails
                    : [];
                return {
                  ...st,
                  stayType: normalizeStayType(st.stayType),
                  province: provCode,
                  location: st.location || provLabel,
                  hotelPreferenceNote: st.hotelPreferenceNote?.trim() || undefined,
                  hotelName: st.hotelPreferenceNote?.trim() || st.hotelName?.trim() || undefined,
                  passengerEmails: resolvedEmails,
                };
              })
          : [],
        carRequests: [],
      };

      const isResubmitting = Boolean(
        editId &&
          !isDraft &&
          (editingTrip?.status === "REQUEST_UPDATE" || editingTrip?.status === "REJECTED")
      );
      const endpoint = isResubmitting
        ? `/api/business-trips/${editId}/resubmit`
        : editId
        ? `/api/business-trips/${editId}`
        : "/api/business-trips";
      const method = isResubmitting ? "POST" : editId ? "PATCH" : "POST";

      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error ||
            (editId
              ? "Không thể cập nhật chuyến công tác"
              : "Không thể tạo chuyến công tác")
        );
      }

      if (editId) {
        // Invalidate & cập nhật ngay SWR cache cho cả trang Chi tiết và Danh sách trước khi điều hướng
        await Promise.all([
          globalMutate(
            `/api/business-trips/${editId}`,
            data?.data ? { data: data.data } : undefined,
            { revalidate: true }
          ),
          globalMutate(
            (key) => typeof key === "string" && key.startsWith("/api/business-trips"),
            undefined,
            { revalidate: true }
          ),
        ]);
        toast(
          isDraft
            ? "Đã lưu bản nháp cập nhật thành công!"
            : isResubmitting
            ? "Đã gửi lại phê duyệt chuyến công tác thành công!"
            : "Đã cập nhật và gửi phê duyệt chuyến công tác thành công!",
          "success"
        );
        router.push(`/business-trip/${editId}`);
        router.refresh();
        return;
      }

      await globalMutate(
        (key) => typeof key === "string" && key.startsWith("/api/business-trips"),
        undefined,
        { revalidate: true }
      );
      toast(
        isDraft
          ? "Đã lưu bản nháp thành công!"
          : "Đã gửi yêu cầu phê duyệt chuyến công tác thành công!",
        "success"
      );
      if (data?.data?.id) {
        router.push(`/business-trip/${data.data.id}`);
      } else {
        router.push("/business-trip");
      }
    } catch (err: any) {
      toast(err.message || "Lỗi hệ thống", "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-full py-4 sm:py-6 md:py-8 px-4 sm:px-6 bg-app space-y-6 max-w-5xl mx-auto min-w-0">
      {/* Top Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href={editId ? `/business-trip/${editId}` : "/business-trip"}
          className="inline-flex items-center gap-2 text-xs font-bold text-muted hover:text-main transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          {editId ? "Quay lại chi tiết chuyến đi" : "Quay lại danh sách"}
        </Link>
        <div className="text-xs font-semibold text-turquoise">
          {editId
            ? `Chỉnh sửa đơn ${editingTrip?.code ? `#${editingTrip.code}` : ""}`
            : "Đăng ký mới"}
        </div>
      </div>

      {/* Header */}
      <div>
        <h1 className="text-2xl md:text-3xl font-extrabold text-main tracking-tight">
          {editId
            ? editingTrip?.status === "REQUEST_UPDATE"
              ? `Chỉnh sửa & Gửi lại phê duyệt (${editingTrip.code ? `#${editingTrip.code}` : ""})`
              : "Chỉnh sửa chuyến công tác"
            : "Tạo yêu cầu công tác mới"}
        </h1>
        <p className="text-sm text-muted mt-1">
          {editId
            ? "Cập nhật lại thông tin hành khách, lịch trình chuyến bay và nhu cầu lưu trú trước khi gửi lại phê duyệt."
            : "Khai báo hành khách (tự động điền từ Email Workday), gom nhóm chặng bay và đăng ký lưu trú Nhà công vụ / Khách sạn."}
        </p>
      </div>

      {/* Phase 13: Revision / Rejection Alert Banner when editing a trip in REQUEST_UPDATE or REJECTED */}
      {editId &&
        (editingTrip?.status === "REQUEST_UPDATE" ||
          editingTrip?.status === "REJECTED" ||
          editingTrip?.revisionReason) && (
        <div
          data-testid="edit-revision-reason-alert"
          className={`rounded-lg p-4 md:p-5 shadow-card flex items-start gap-3.5 border ${
            editingTrip?.status === "REJECTED"
              ? "bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800"
              : "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800"
          }`}
        >
          <AlertTriangle
            className={`w-5 h-5 mt-0.5 shrink-0 ${
              editingTrip?.status === "REJECTED"
                ? "text-red-600 dark:text-red-400"
                : "text-amber-600 dark:text-amber-400"
            }`}
          />
          <div className="space-y-1.5 flex-1">
            <div
              className={`font-semibold text-sm ${
                editingTrip?.status === "REJECTED"
                  ? "text-red-900 dark:text-red-200"
                  : "text-amber-900 dark:text-amber-200"
              }`}
            >
              {editingTrip?.status === "REJECTED"
                ? "Đơn công tác đã bị từ chối — Chỉnh sửa & Gửi lại từ đầu (Cấp 1)"
                : "Yêu cầu chỉnh sửa / bổ sung từ Cấp phê duyệt"}
            </div>
            <div
              className={`text-xs md:text-sm font-medium bg-white/80 px-3.5 py-2.5 rounded-md border ${
                editingTrip?.status === "REJECTED"
                  ? "text-red-950 dark:text-red-100 dark:bg-red-900/40 border-red-200 dark:border-red-700"
                  : "text-amber-950 dark:text-amber-100 dark:bg-amber-900/40 border-amber-200 dark:border-amber-700"
              }`}
            >
              <span
                className={`font-semibold ${
                  editingTrip?.status === "REJECTED"
                    ? "text-red-700 dark:text-red-300"
                    : "text-amber-700 dark:text-amber-300"
                }`}
              >
                {editingTrip?.status === "REJECTED"
                  ? "Lý do từ chối: "
                  : "Ý kiến / Lý do yêu cầu sửa: "}
              </span>
              &ldquo;
              {editingTrip?.status === "REJECTED"
                ? [...(editingTrip?.approvalLogs || [])]
                    .reverse()
                    .find((l) => l.action === "REJECTED")?.comment ||
                  "Đơn bị từ chối trước đó"
                : editingTrip?.revisionReason ||
                  [...(editingTrip?.approvalLogs || [])]
                    .reverse()
                    .find((l) => l.action === "REQUEST_UPDATE")?.comment ||
                  "Vui lòng rà soát và cập nhật lại thông tin theo yêu cầu"}
              &rdquo;
            </div>
            <p
              className={`text-xs ${
                editingTrip?.status === "REJECTED"
                  ? "text-red-800 dark:text-red-300"
                  : "text-amber-800 dark:text-amber-300"
              }`}
            >
              Sau khi chỉnh sửa các thông tin bên dưới, vui lòng bấm nút{" "}
              <strong>&ldquo;Gửi lại phê duyệt&rdquo;</strong> ở cuối trang để gửi đơn quay lại hàng đợi phê duyệt
              {editingTrip?.status === "REJECTED" ? " từ Cấp 1." : "."}
            </p>
          </div>
        </div>
      )}

      {/* ── KHỐI 1: THÔNG TIN CHUNG & KHU VỰC CÔNG TÁC ──────────────────────── */}
      <div className="bg-surface rounded-lg border border-border p-5 sm:p-6 shadow-card space-y-5">
        <h3 className="text-base font-bold text-main flex items-center gap-2 border-b border-border pb-3">
          <Plane className="w-4 h-4 text-navy dark:text-turquoise" />
          Khối 1: Thông tin chung &amp; Khu vực công tác
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Cột trái: Tiêu đề, Mục đích */}
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-muted mb-1.5">
                Tiêu đề chuyến công tác <span className="text-red-500">*</span>:
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ví dụ: Công tác kiểm tra tiến độ dự án Landmark & nghiệm thu móng..."
                className="w-full px-3.5 py-2.5 bg-app border border-border rounded-xl text-sm text-main placeholder:text-muted/60 focus:outline-none focus:ring-2 focus:ring-turquoise/40"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-muted mb-1.5">
                Mục đích &amp; Nội dung chi tiết:
              </label>
              <textarea
                rows={3}
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="Nêu tóm tắt mục tiêu làm việc, các cuộc họp dự kiến..."
                className="w-full px-3.5 py-2.5 bg-app border border-border rounded-xl text-sm text-main placeholder:text-muted/60 focus:outline-none focus:ring-2 focus:ring-turquoise/40 resize-none"
              />
            </div>
          </div>

          {/* Cột phải: Khu vực đến công tác + Bộ phận Hành chính + Khung Upload Nước ngoài */}
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-muted mb-1.5">
                Khu vực đến công tác (Smart Location Filter):
              </label>
              <select
                data-testid="departure-region-select"
                value={departureRegion === "ABROAD" ? "ABROAD" : "SOUTHERN"}
                onChange={(e) => handleRegionChange(e.target.value as BtRegion)}
                className="w-full px-3.5 py-2.5 bg-app border border-border rounded-xl text-sm font-bold text-navy dark:text-turquoise focus:outline-none focus:ring-2 focus:ring-turquoise/40 dark:[color-scheme:dark]"
              >
                <option value="SOUTHERN">Trong nước</option>
                <option value="ABROAD">Nước ngoài (Abroad)</option>
              </select>
              <p className="text-[11px] text-muted mt-1">
                ✨ Tự động lọc sân bay và tỉnh/thành tương ứng với khu vực bạn chọn.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-muted mb-1.5">
                Bộ phận Hành chính tiếp nhận:
              </label>
              <select
                value={administrativeRegion}
                onChange={(e) => setAdministrativeRegion(e.target.value as BtRegion)}
                className="w-full px-3.5 py-2.5 bg-app border border-border rounded-xl text-sm font-semibold text-main focus:outline-none focus:ring-2 focus:ring-turquoise/40 dark:[color-scheme:dark]"
              >
                <option value="SOUTHERN">Văn phòng TP.HCM (VPHCM)</option>
                <option value="NORTH">Văn phòng Hà Nội (VPHN)</option>
                <option value="CENTRAL">Văn phòng Đà Nẵng (VPĐN)</option>
              </select>
            </div>

            {/* Smart Location Filter: Khung Upload viền nét đứt khi chọn Nước Ngoài */}
            {departureRegion === "ABROAD" && (
              <div
                data-testid="foreign-trip-form-upload-box"
                className="p-4 rounded-xl border-2 border-dashed border-teal-300 dark:border-teal-700 bg-teal-50/40 dark:bg-teal-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fadeIn"
              >
                <div className="space-y-1">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-teal-800 dark:text-teal-300 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-turquoise" />
                    Phiếu ĐK Công Tác (Nước ngoài)
                  </div>
                  <p className="text-[11px] text-muted leading-relaxed">
                    🌏 Quy tắc phê duyệt Cấp 3: Chuyến công tác đi Nước ngoài bắt buộc phải qua bước phê duyệt của Giám Đốc QTNNL trước khi chuyển sang Hành Chính.
                  </p>
                  {foreignTripFormUrl && (
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-800 dark:text-teal-300 pt-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Đã đính kèm: {foreignTripFormName || foreignTripFormUrl}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <label className="cursor-pointer inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-navy hover:bg-navy-light shadow-sm transition-all">
                    {uploadingForeignForm ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-turquoise" />
                    ) : (
                      <Upload className="w-3.5 h-3.5 text-turquoise" />
                    )}
                    <span>Đính kèm phiếu</span>
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
                      onChange={handleUploadForeignTripForm}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── KHỐI 1.5: CHỌN DỊCH VỤ CẦN ĐĂNG KÝ (TÁCH DỊCH VỤ ĐỘC LẬP) ─────── */}
      <div className="bg-surface rounded-lg border border-border p-5 sm:p-6 shadow-card space-y-4">
        <div>
          <h3 className="text-base font-bold text-main flex items-center gap-2 border-b border-border pb-3">
            <Sparkles className="w-4 h-4 text-navy dark:text-turquoise" />
            Dịch vụ cần đăng ký <span className="text-red-500">*</span>
          </h3>
          <p className="text-xs text-muted mt-2">
            Chọn dịch vụ mà chuyến công tác này cần Hành chính hỗ trợ. Bạn chỉ cần chọn ít nhất 1 dịch vụ —
            các khối không chọn sẽ được bỏ qua và không gửi kèm yêu cầu.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Card: Vé máy bay */}
          <button
            type="button"
            data-testid="service-toggle-flight"
            aria-pressed={svcFlight}
            onClick={() => setSvcFlight((v) => !v)}
            className={`flex items-start gap-3 p-4 rounded-xl border-2 text-left transition-all ${
              svcFlight
                ? "border-turquoise bg-teal-50/60 dark:bg-teal-950/30 shadow-sm"
                : "border-border bg-app hover:border-turquoise/50 opacity-80 hover:opacity-100"
            }`}
          >
            <div
              className={`w-5 h-5 mt-0.5 rounded-md flex items-center justify-center border-2 shrink-0 transition-colors ${
                svcFlight ? "bg-navy border-navy dark:bg-turquoise dark:border-turquoise" : "border-muted/50"
              }`}
            >
              {svcFlight && <Check className="w-3.5 h-3.5 text-white dark:text-navy stroke-[3]" />}
            </div>
            <div className="min-w-0">
              <div className={`text-sm font-bold flex items-center gap-1.5 ${svcFlight ? "text-main" : "text-muted"}`}>
                <Plane className="w-4 h-4" />
                Đặt vé máy bay
              </div>
              <p className="text-[11px] text-muted mt-0.5 leading-relaxed">
                Đăng ký chặng bay khứ hồi / một chiều, gom nhóm hành khách theo lịch trình.
              </p>
            </div>
          </button>

          {/* Card: Lưu trú */}
          <button
            type="button"
            data-testid="service-toggle-stay"
            aria-pressed={svcStay}
            onClick={handleToggleStayService}
            className={`flex items-start gap-3 p-4 rounded-xl border-2 text-left transition-all ${
              svcStay
                ? "border-turquoise bg-teal-50/60 dark:bg-teal-950/30 shadow-sm"
                : "border-border bg-app hover:border-turquoise/50 opacity-80 hover:opacity-100"
            }`}
          >
            <div
              className={`w-5 h-5 mt-0.5 rounded-md flex items-center justify-center border-2 shrink-0 transition-colors ${
                svcStay ? "bg-navy border-navy dark:bg-turquoise dark:border-turquoise" : "border-muted/50"
              }`}
            >
              {svcStay && <Check className="w-3.5 h-3.5 text-white dark:text-navy stroke-[3]" />}
            </div>
            <div className="min-w-0">
              <div className={`text-sm font-bold flex items-center gap-1.5 ${svcStay ? "text-main" : "text-muted"}`}>
                <Hotel className="w-4 h-4" />
                Đăng ký lưu trú
              </div>
              <p className="text-[11px] text-muted mt-0.5 leading-relaxed">
                Đặt Nhà công vụ hoặc Khách sạn theo định mức, số đêm lưu trú tại điểm công tác.
              </p>
            </div>
          </button>
        </div>

        {!hasAnyService && (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Vui lòng chọn ít nhất 1 dịch vụ để gửi yêu cầu phê duyệt. Bạn vẫn có thể lưu bản nháp khi chưa chọn.
          </div>
        )}
      </div>

      {/* ── KHỐI 2: DANH SÁCH HÀNH KHÁCH (AUTO-FILL TỪ EMAIL) ───────────────── */}
      <div className="bg-surface rounded-2xl border border-border p-4 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-main flex items-center gap-2">
              <Users className="w-5 h-5 text-turquoise shrink-0" />
              Khối 2: Danh sách Hành khách &amp; Người đi cùng ({participants.length} người)
            </h3>
            <p className="text-xs text-muted mt-0.5">
              Nhập hoặc chọn <strong>Email</strong> trước để hệ thống tự động tra cứu và điền nhanh toàn bộ thông tin cá nhân.
            </p>
          </div>
          <button
            type="button"
            onClick={addParticipant}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap text-white bg-navy hover:bg-navy-light shadow-sm transition-all shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-turquoise" />
            Thêm người đi cùng
          </button>
        </div>

        <div className="space-y-4">
          {participants.map((p, idx) => {
            const isLookingUp = Boolean(lookupLoadingMap[idx]);
            const syncBadge = lookupBadgeMap[idx];
            const suggestions = emailSuggestionsMap[idx] || [];

            return (
              <div
                key={p._clientKey || p.id || idx}
                className="p-4 rounded-xl bg-app border border-border space-y-3 relative group"
              >
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs uppercase tracking-wider text-turquoise">
                      {idx === 0 ? "Hành khách chính (#1)" : `Người đi cùng #${idx + 1}`}
                    </span>
                    {syncBadge && (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                          syncBadge.source === "HISTORY"
                            ? "bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300"
                            : "bg-teal-50 text-teal-800 border-teal-700/20 dark:bg-teal-500/[0.12] dark:text-teal-300 dark:border-teal-400/25"
                        }`}
                      >
                        <Sparkles className="w-3 h-3" />
                        {syncBadge.label}
                      </span>
                    )}
                  </div>
                  {participants.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeParticipant(idx)}
                      className="text-red-500 hover:text-red-700 p-1 rounded transition-colors"
                      title="Xóa hành khách"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Hàng 1: Email tra cứu nổi bật */}
                <div className="relative">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-muted mb-1">
                    Email nhân sự (Tra cứu Workday) {idx === 0 && <span className="text-red-500">*</span>}
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-turquoise absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      data-testid={`participant-email-${idx}`}
                      required={idx === 0}
                      spellCheck={false}
                      value={p.businessEmail}
                      onFocus={() => setActiveSuggestionIdx(idx)}
                      onChange={(e) => {
                        const val = e.target.value;
                        setParticipants((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, businessEmail: val } : item))
                        );
                        setActiveSuggestionIdx(idx);
                        handleSearchEmployeeSuggestions(idx, val);
                        scheduleAutoFillByEmail(idx, val);
                      }}
                      onBlur={(e) => {
                        const val = e.target.value.trim();
                        clearLookupDebounce(idx);
                        setTimeout(() => {
                          setActiveSuggestionIdx((curr) => (curr === idx ? null : curr));
                        }, 180);
                        if (val && val.includes("@")) {
                          handleAutoFillByEmail(idx, val);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          clearLookupDebounce(idx);
                          handleAutoFillByEmail(idx, p.businessEmail);
                        }
                      }}
                      placeholder="Nhập email nhân sự để tra cứu tự động (vd: an.nguyen@coteccons.vn)..."
                      className="h-9 w-full pl-9 pr-9 py-1.5 bg-surface border border-border rounded-lg text-xs font-semibold text-main focus:outline-none focus:ring-2 focus:ring-turquoise transition-colors"
                    />
                    {isLookingUp && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-turquoise absolute right-3 top-1/2 -translate-y-1/2" />
                    )}
                  </div>

                  {/* Dropdown gợi ý nhân sự Workday */}
                  {activeSuggestionIdx === idx && suggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-surface border border-border rounded-xl shadow-lg max-h-52 overflow-y-auto divide-y divide-border">
                      {suggestions.map((sug) => (
                        <button
                          key={sug.email}
                          type="button"
                          onMouseDown={(ev) => {
                            ev.preventDefault();
                            clearLookupDebounce(idx);
                            const prevEmail =
                              lastLookedUpEmailRef.current[idx] || p.businessEmail;
                            setParticipants((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, businessEmail: sug.email } : item
                              )
                            );
                            setActiveSuggestionIdx(null);
                            handleAutoFillByEmail(idx, sug.email, prevEmail);
                          }}
                          className="w-full text-left px-3 py-2 hover:bg-app transition-colors flex flex-col gap-0.5"
                        >
                          <div className="font-bold text-xs text-main flex items-center justify-between">
                            <span>{sug.name || sug.email}</span>
                            {sug.code && (
                              <span className="text-[10px] text-turquoise font-semibold">
                                #{sug.code}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-muted truncate">
                            {sug.email}
                            {sug.department ? ` · ${sug.department}` : ""}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Hàng 2: Các thông tin cá nhân dạng Responsive Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-[10px] font-semibold text-muted mb-1 truncate">
                      Họ và tên <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      data-testid={`participant-fullname-${idx}`}
                      required
                      spellCheck={false}
                      value={p.fullName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setParticipants((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, fullName: val } : item))
                        );
                      }}
                      placeholder="Nguyễn Văn A"
                      className="h-8 w-full px-2.5 py-1 bg-slate-50 dark:bg-slate-800/40 border border-border rounded-md text-xs font-bold text-main focus:outline-none focus:ring-1 focus:ring-turquoise"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-muted mb-1 truncate">
                      Ngày sinh
                    </label>
                    <input
                      type="date"
                      value={p.dateOfBirth || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setParticipants((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, dateOfBirth: val } : item))
                        );
                      }}
                      className="h-8 w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/40 border border-border rounded-md text-xs text-main focus:outline-none focus:ring-1 focus:ring-turquoise dark:[color-scheme:dark]"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-muted mb-1 truncate">
                      CCCD / Passport <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      spellCheck={false}
                      value={p.idCardNumber || p.passportNumber || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setParticipants((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, idCardNumber: val, passportNumber: val } : item
                          )
                        );
                      }}
                      placeholder="12 số CCCD"
                      className="h-8 w-full px-2.5 py-1 bg-slate-50 dark:bg-slate-800/40 border border-border rounded-md text-xs text-main focus:outline-none focus:ring-1 focus:ring-turquoise"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-muted mb-1 truncate">
                      Hạn CCCD <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      data-testid={`participant-cccd-expiry-${idx}`}
                      value={p.cccdExpiryDate || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setParticipants((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, cccdExpiryDate: val } : item
                          )
                        );
                      }}
                      className="h-8 w-full px-2 py-1 bg-slate-50 dark:bg-slate-800/40 border border-border rounded-md text-xs text-main focus:outline-none focus:ring-1 focus:ring-turquoise dark:[color-scheme:dark]"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-muted mb-1 truncate">
                      Phòng ban
                    </label>
                    <input
                      type="text"
                      spellCheck={false}
                      value={p.departmentName || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setParticipants((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, departmentName: val } : item
                          )
                        );
                      }}
                      placeholder="Phòng ban"
                      className="h-8 w-full px-2.5 py-1 bg-slate-50 dark:bg-slate-800/40 border border-border rounded-md text-xs text-main focus:outline-none focus:ring-1 focus:ring-turquoise"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-muted mb-1 truncate">
                      Chức danh
                    </label>
                    <input
                      type="text"
                      spellCheck={false}
                      value={p.jobTitle || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setParticipants((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, jobTitle: val } : item))
                        );
                      }}
                      placeholder="Chức danh"
                      className="h-8 w-full px-2.5 py-1 bg-slate-50 dark:bg-slate-800/40 border border-border rounded-md text-xs text-main focus:outline-none focus:ring-1 focus:ring-turquoise"
                    />
                  </div>
                </div>

                {/* Hàng 3: Cấp duyệt Cấp 1 & Cấp 2 */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-1 border-t border-border/50">
                  <div>
                    <label className="block text-[10px] font-semibold text-muted mb-1">
                      Email Quản lý trực tiếp (Duyệt Cấp 1)
                    </label>
                    <input
                      type="email"
                      spellCheck={false}
                      value={p.lineManagerEmail || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setParticipants((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, lineManagerEmail: val } : item
                          )
                        );
                      }}
                      placeholder="manager@coteccons.vn"
                      className="h-8 w-full px-2.5 py-1 bg-surface border border-border rounded-md text-xs text-main focus:outline-none focus:ring-1 focus:ring-turquoise"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-muted mb-1">
                      Email Trưởng bộ phận / BOD (Duyệt Cấp 2)
                    </label>
                    <input
                      type="email"
                      spellCheck={false}
                      value={p.deptHeadEmail || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setParticipants((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, deptHeadEmail: val } : item
                          )
                        );
                      }}
                      placeholder="bod.approver@coteccons.vn"
                      className="h-8 w-full px-2.5 py-1 bg-surface border border-border rounded-md text-xs text-main focus:outline-none focus:ring-1 focus:ring-turquoise"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── KHỐI 3: LỊCH TRÌNH CHUYẾN BAY & GOM NHÓM HÀNH KHÁCH (chỉ hiện khi chọn dịch vụ Vé) ── */}
      {svcFlight && (
      <div className="bg-surface rounded-2xl border border-border p-4 sm:p-6 shadow-sm space-y-5">
        <div className="flex items-start justify-between border-b border-border pb-3.5 flex-wrap gap-3">
          <div>
            <h3 className="text-base font-bold text-main flex items-center gap-2">
              <Plane className="w-5 h-5 text-teal-600 dark:text-teal-300" />
              Khối 3: Lịch trình đặt vé Máy bay &amp; Gom nhóm hành khách ({itineraries.length} chặng)
            </h3>
            <p className="text-xs text-muted mt-0.5">
              Chọn nhanh loại hành trình, đảo chiều sân bay 1 chạm và gom nhóm hành khách theo chặng bay.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Segmented Control chọn loại hành trình: Một chiều | Khứ hồi | Nhiều chặng */}
            <div
              role="group"
              aria-label="Loại hành trình bay"
              data-testid="flight-trip-type-segmented"
              className="inline-flex items-center p-1 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80"
            >
              {(
                [
                  { id: "ONE_WAY", label: "Một chiều" },
                  { id: "ROUND_TRIP", label: "Khứ hồi" },
                  { id: "MULTI_CITY", label: "Nhiều chặng" },
                ] as const
              ).map((option) => {
                const isActive = flightTripType === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    data-testid={`trip-type-btn-${option.id.toLowerCase()}`}
                    aria-pressed={isActive}
                    onClick={() => handleFlightTripTypeChange(option.id)}
                    className={`px-3 h-8 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                      isActive
                        ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={addItinerary}
              className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl text-xs font-semibold text-slate-100 bg-slate-900 hover:bg-slate-800 dark:bg-teal-600/90 dark:hover:bg-teal-500 dark:text-slate-50 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Thêm chặng bay
            </button>
          </div>
        </div>

        <div className="space-y-4">
          {itineraries.map((it, idx) => {
            const validIdentityTokens = new Set(
              passengerIdentityList.flatMap((p) =>
                [p.email?.toLowerCase(), p.email, p.token].filter(Boolean)
              )
            );
            const rawAssignedList = Array.isArray(it.passengerEmails) ? it.passengerEmails : [];
            const assignedList = rawAssignedList.filter(
              (e) => validIdentityTokens.has(e) || validIdentityTokens.has(e.toLowerCase())
            );
            const isAllImplicit = assignedList.length === 0;

            const fromParts = parseAirportDisplayParts(it.fromLocation);
            const toParts = parseAirportDisplayParts(it.toLocation);
            const depParts = extractVnDateTimeParts(it.departureTime);
            const scheduleEstimate = estimateFlightSchedule(
              it.fromLocation,
              it.toLocation,
              it.departureTime ? toVnIsoWithOffset(it.departureTime) : null
            );
            const arrParts = scheduleEstimate
              ? parseEstimatedDateTimeParts(scheduleEstimate.estimatedArrivalTime)
              : null;
            const arrivalDayOffset =
              depParts && arrParts
                ? computeCalendarDayOffset(depParts.ymd, arrParts.ymd)
                : 0;
            const legRoleLabel =
              flightTripType === "ROUND_TRIP"
                ? idx === 0
                  ? "Chiều đi"
                  : "Chiều về"
                : it.isReturnTrip
                ? "Chiều về"
                : null;
            const swapDeg = (swapRotationMap[idx] || 0) * 180;

            return (
              <div
                key={idx}
                data-testid={`flight-leg-card-${idx}`}
                className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden shadow-xs"
              >
                {/* Header chặng gọn nhẹ, tương thích Light & Dark Mode */}
                <div className="bg-slate-50/90 dark:bg-slate-800/50 px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
                    <span className="px-2 py-0.5 rounded-md bg-slate-900/10 text-slate-800 dark:bg-slate-700 dark:text-slate-100 text-[10px] font-bold uppercase tracking-wider shrink-0">
                      Chặng {idx + 1}
                    </span>
                    {legRoleLabel && (
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 ${
                          idx === 0 && !it.isReturnTrip
                            ? "bg-teal-50/80 text-teal-700 border-teal-200/70 dark:bg-teal-950/35 dark:text-teal-300 dark:border-teal-800/50"
                            : "bg-sky-50/80 text-sky-700 border-sky-200/70 dark:bg-sky-950/35 dark:text-sky-300 dark:border-sky-800/50"
                        }`}
                      >
                        {legRoleLabel}
                      </span>
                    )}
                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 min-w-0">
                      <span className="truncate max-w-[200px] sm:max-w-[260px]">
                        {fromParts.iata || fromParts.fullText || "Điểm đi"}
                      </span>
                      <Plane className="w-3.5 h-3.5 text-teal-600 dark:text-teal-300 shrink-0 rotate-45" />
                      <span className="truncate max-w-[200px] sm:max-w-[260px]">
                        {toParts.iata || toParts.fullText || "Điểm đến"}
                      </span>
                    </span>
                    {depParts && (
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        · {depParts.full}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                      <Users className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                      {isAllImplicit ? passengerIdentityList.length : assignedList.length}/
                      {passengerIdentityList.length}
                    </span>
                    {participants.length > 1 && (
                      <button
                        type="button"
                        onClick={() => createSeparateLegForUnassignedPassengers(idx)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50/80 dark:bg-teal-950/35 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800/60 hover:bg-teal-100/70 dark:hover:bg-teal-950/60 text-[10px] font-semibold transition-colors"
                        title="Tạo một khối chặng bay riêng cho những hành khách đi khác lịch trình"
                      >
                        <Split className="w-3 h-3" />
                        Tách chặng cho HK khác lịch trình
                      </button>
                    )}
                    {itineraries.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeItinerary(idx)}
                        className="text-rose-500 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 p-1 rounded-md transition-colors"
                        title="Xóa chặng bay"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="p-4 space-y-4">
                  {/* Khối lọc & gom nhóm hành khách trong chặng bay */}
                  <div className="p-3 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-teal-600 dark:text-teal-300" />
                        Hành khách đi chung chặng bay #{idx + 1}:
                      </span>
                      <button
                        type="button"
                        onClick={() => selectAllPassengersInItinerary(idx)}
                        className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline"
                      >
                        Chọn tất cả ({passengerIdentityList.length} người)
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {passengerIdentityList.map((pax) => {
                        const keyToken = pax.email || pax.token;
                        const isSelected =
                          isAllImplicit ||
                          assignedList.some(
                            (e) =>
                              e === keyToken ||
                              e.toLowerCase() === keyToken.toLowerCase() ||
                              (pax.email ? e.toLowerCase() === pax.email.toLowerCase() : false)
                          );

                        return (
                          <div
                            key={`${idx}-${pax.clientKey}`}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors max-w-full ${
                              isSelected
                                ? "bg-slate-900 text-slate-100 border-slate-900 dark:bg-teal-950/50 dark:border-teal-700/80 dark:text-teal-200 font-semibold"
                                : "bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 opacity-80 hover:opacity-100"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                if (isAllImplicit) {
                                  const others = passengerIdentityList
                                    .filter((item) => item.idx !== pax.idx)
                                    .map((item) => item.email || item.token);
                                  setItineraries((prev) =>
                                    prev.map((leg, i) =>
                                      i === idx ? { ...leg, passengerEmails: others } : leg
                                    )
                                  );
                                } else {
                                  togglePassengerInItinerary(idx, keyToken);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 text-left min-w-0"
                              title={pax.label}
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${
                                  isSelected
                                    ? "bg-teal-500 border-teal-500 text-slate-950"
                                    : "border-slate-300 dark:border-slate-600"
                                }`}
                              >
                                {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                              </span>
                              <span className="truncate">{pax.label}</span>
                            </button>

                            {participants.length > 1 && isSelected && (
                              <button
                                type="button"
                                onClick={() => splitPassengerToSeparateLeg(idx, keyToken)}
                                className="ml-1 pl-1.5 border-l border-slate-600/50 dark:border-teal-700/60 text-[10px] font-semibold text-teal-300 hover:underline flex items-center gap-0.5 whitespace-nowrap shrink-0"
                                title={`Tách ${pax.shortName} ra khối chặng bay riêng`}
                              >
                                <Split className="w-2.5 h-2.5" />
                                Tách riêng
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Hàng 1: Điểm đi ⇄ Điểm đến kiểu ứng dụng đặt vé */}
                  <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-end text-xs">
                    <div className="flex flex-col justify-end min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap truncate">
                          Điểm đi <span className="text-rose-500">*</span>
                        </label>
                        {fromParts.iata && (
                          <span className="font-mono text-[11px] font-bold tracking-wider px-2 py-0.5 rounded-md bg-teal-50/90 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800/60 shrink-0">
                            {fromParts.iata}
                          </span>
                        )}
                      </div>
                      <AirportCityCombobox
                        value={it.fromLocation}
                        onChange={(val) =>
                          handleItineraryAirportChange(idx, "fromLocation", val)
                        }
                        options={airportComboboxOptions}
                        placeholder="Chọn hoặc nhập sân bay xuất phát..."
                        required
                      />
                    </div>

                    {/* Nút tròn đảo chiều ⇄ ở giữa */}
                    <div className="flex justify-center md:pb-0">
                      <button
                        type="button"
                        data-testid={`swap-airports-btn-${idx}`}
                        onClick={() => handleSwapItineraryAirports(idx)}
                        title="Đảo chiều Điểm đi ⇄ Điểm đến"
                        aria-label={`Đảo chiều sân bay chặng ${idx + 1}`}
                        className="w-10 h-10 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 hover:border-teal-400 dark:hover:border-teal-600 text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-300 shadow-xs transition-colors flex items-center justify-center shrink-0"
                      >
                        <ArrowLeftRight
                          className="w-4 h-4 transition-transform duration-300"
                          style={{ transform: `rotate(${swapDeg}deg)` }}
                        />
                      </button>
                    </div>

                    <div className="flex flex-col justify-end min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap truncate">
                          Điểm đến <span className="text-rose-500">*</span>
                        </label>
                        {toParts.iata && (
                          <span className="font-mono text-[11px] font-bold tracking-wider px-2 py-0.5 rounded-md bg-teal-50/90 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800/60 shrink-0">
                            {toParts.iata}
                          </span>
                        )}
                      </div>
                      <AirportCityCombobox
                        value={it.toLocation}
                        onChange={(val) =>
                          handleItineraryAirportChange(idx, "toLocation", val)
                        }
                        options={airportComboboxOptions}
                        placeholder="Chọn hoặc nhập sân bay đến..."
                        required
                      />
                    </div>
                  </div>

                  {/* Hàng 2: Thời gian khởi hành & Chọn Hạng vé dạng Pill Button */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end text-xs">
                    <div className="flex flex-col justify-end">
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5 whitespace-nowrap truncate">
                        Thời gian khởi hành <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="datetime-local"
                        required
                        min={getVnNowDatetimeLocal()}
                        value={it.departureTime}
                        onChange={(e) => {
                          const val = e.target.value;
                          setItineraries((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, departureTime: val } : item
                            )
                          );
                        }}
                        className="h-10 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm text-main focus:outline-none focus:ring-1 focus:ring-turquoise transition-colors dark:[color-scheme:dark]"
                      />
                    </div>

                    <div className="flex flex-col justify-end">
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5 whitespace-nowrap truncate">
                        Hạng vé (Ticket Class) <span className="text-rose-500">*</span>
                      </label>
                      <div
                        role="group"
                        aria-label={`Chọn hạng vé chặng ${idx + 1}`}
                        className="grid grid-cols-2 gap-1.5 p-1 h-10 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80"
                      >
                        {(
                          [
                            { value: "ECONOMY" as BtTicketClass, label: "Phổ thông" },
                            { value: "BUSINESS" as BtTicketClass, label: "Thương gia" },
                          ] as const
                        ).map((cls) => {
                          const isSelected = (it.ticketClass || "ECONOMY") === cls.value;
                          return (
                            <button
                              key={cls.value}
                              type="button"
                              data-testid={`ticket-class-${cls.value.toLowerCase()}-${idx}`}
                              aria-pressed={isSelected}
                              onClick={() => {
                                setItineraries((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, ticketClass: cls.value } : item
                                  )
                                );
                              }}
                              className={`inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-all ${
                                isSelected
                                  ? cls.value === "BUSINESS"
                                    ? "bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200/90 dark:border-amber-800/70 shadow-xs"
                                    : "bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs"
                                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                              }`}
                            >
                              {cls.value === "BUSINESS" ? (
                                <Crown className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <Armchair className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>{cls.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Thanh Preview đường bay mini khi đã đủ Sân bay đi + Sân bay đến + Giờ khởi hành */}
                  {it.fromLocation && it.toLocation && depParts && scheduleEstimate && arrParts && (
                    <div
                      data-testid={`flight-preview-timeline-${idx}`}
                      className="rounded-xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="flex flex-wrap items-center gap-2 sm:gap-3 flex-1 min-w-0">
                        {/* Khởi hành */}
                        <div className="flex items-baseline gap-1.5 tabular-nums shrink-0">
                          <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {depParts.time}
                          </span>
                          <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-300">
                            ({fromParts.iata || fromParts.airportName})
                          </span>
                        </div>

                        {/* Timeline giữa */}
                        <div className="flex items-center gap-1.5 flex-1 min-w-[110px] max-w-[240px]">
                          <span className="w-1.5 h-1.5 rounded-full bg-teal-600 dark:bg-teal-400 shrink-0" />
                          <span className="h-px flex-1 border-t border-dashed border-slate-300 dark:border-slate-600" />
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-700 text-[11px] font-medium text-teal-700 dark:text-teal-300 whitespace-nowrap tabular-nums">
                            <Plane className="w-3 h-3 rotate-45 shrink-0" />
                            ~{formatCompactFlightDuration(scheduleEstimate.durationMinutes)}
                          </span>
                          <span className="h-px flex-1 border-t border-dashed border-slate-300 dark:border-slate-600" />
                          <span className="w-1.5 h-1.5 rounded-full bg-teal-600 dark:bg-teal-400 shrink-0" />
                        </div>

                        {/* Điểm đến */}
                        <div className="flex flex-wrap items-baseline gap-1.5 tabular-nums shrink-0">
                          <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            ~{arrParts.time}
                          </span>
                          <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-300">
                            ({toParts.iata || toParts.airportName})
                          </span>
                          {arrivalDayOffset > 0 && (
                            <span className="px-1.5 py-0.5 rounded-md bg-amber-100/80 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 text-[10px] font-bold">
                              +{arrivalDayOffset} ngày
                            </span>
                          )}
                        </div>
                      </div>

                      {scheduleEstimate.localArrivalTime && (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                          {formatLocalArrivalHint(
                            scheduleEstimate.localArrivalTime,
                            scheduleEstimate.estimatedArrivalTime
                          )}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Cảnh báo Giờ bay khứ hồi (UI/UX) khi chặng về sớm hơn hoặc bằng chặng đi tương ứng */}
                  {invalidReturnLegIndices.has(idx) && (
                    <div
                      data-testid="return-flight-warning"
                      className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2.5"
                    >
                      <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <div>
                        <strong>Cảnh báo lịch trình bay:</strong> Thời gian khởi hành chiều về (Chặng {idx + 1}) đang sớm hơn hoặc bằng chiều đi tương ứng. Vui lòng kiểm tra lại thời gian bay!
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      )}

      {/* ── KHỐI 4: NHU CẦU LƯU TRÚ (NHÀ CÔNG VỤ / KHÁCH SẠN) — chỉ hiện khi chọn dịch vụ Lưu trú ── */}
      {svcStay && (
      <div className="bg-surface rounded-2xl border border-border p-4 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div>
            <h3 className="text-base font-bold text-main flex items-center gap-2">
              <Hotel className="w-5 h-5 text-turquoise shrink-0" />
              Khối 4: Nhu cầu lưu trú (Nhà công vụ / Khách sạn)
            </h3>
          </div>
          <button
            type="button"
            onClick={addStay}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap text-white bg-navy hover:bg-navy-light transition-all shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Thêm nơi ở
          </button>
        </div>

        <div className="space-y-4">
          {stays.map((st, idx) => {
            const validIdentityTokens = new Set(
              passengerIdentityList.flatMap((p) =>
                [p.email?.toLowerCase(), p.email, p.token].filter(Boolean)
              )
            );
            const rawAssignedStayList = Array.isArray(st.passengerEmails)
              ? st.passengerEmails
              : [];
            const assignedStayList = rawAssignedStayList.filter(
              (e) => validIdentityTokens.has(e) || validIdentityTokens.has(e.toLowerCase())
            );
            const isStayAllImplicit = !stayExplicitPax[idx] && assignedStayList.length === 0;
            const staySelectedCount = isStayAllImplicit
              ? passengerIdentityList.length
              : assignedStayList.length;
            const stayNights = calculateStayNights(st.checkInDate, st.checkOutDate);

            return (
              <div
                key={idx}
                className="p-4 rounded-xl bg-app border border-border space-y-3 relative"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs uppercase tracking-wider text-turquoise">
                      Địa điểm lưu trú #{idx + 1}
                    </span>
                    <span className="text-[11px] font-semibold text-muted">
                      ({staySelectedCount}/{passengerIdentityList.length} hành khách)
                    </span>
                  </div>
                  {stays.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeStay(idx)}
                      className="text-red-500 hover:text-red-700 p-1 rounded"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Khối chọn HÀNH KHÁCH LƯU TRÚ TẠI ĐÂY (đồng bộ UI với Khối 3) */}
                <div className="p-3 rounded-xl bg-surface border border-border space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-turquoise" />
                      Hành khách lưu trú tại đây: <span className="text-red-500">*</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => selectAllPassengersInStay(idx)}
                      className="text-[11px] font-bold text-turquoise hover:underline"
                    >
                      Chọn tất cả ({passengerIdentityList.length} người)
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {passengerIdentityList.map((pax) => {
                      const keyToken = pax.email || pax.token;
                      const isSelected =
                        isStayAllImplicit ||
                        assignedStayList.some(
                          (e) =>
                            e === keyToken ||
                            e.toLowerCase() === keyToken.toLowerCase() ||
                            (pax.email ? e.toLowerCase() === pax.email.toLowerCase() : false)
                        );

                      return (
                        <button
                          key={`stay-${idx}-${pax.clientKey}`}
                          type="button"
                          onClick={() => {
                            if (isStayAllImplicit) {
                              const others = passengerIdentityList
                                .filter((item) => item.idx !== pax.idx)
                                .map((item) => item.email || item.token);
                              setStayExplicitPax((prev) => ({ ...prev, [idx]: true }));
                              setStayDirtyFlags((prev) => ({
                                ...prev,
                                [idx]: { checkInDirty: false, checkOutDirty: false, locationDirty: false },
                              }));
                              setStays((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, passengerEmails: others } : item
                                )
                              );
                            } else {
                              togglePassengerInStay(idx, keyToken);
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-all text-left max-w-full ${
                            isSelected
                              ? "bg-navy text-white border-navy dark:bg-turquoise/20 dark:border-turquoise dark:text-turquoise font-semibold"
                              : "bg-app text-muted border-border opacity-75 hover:opacity-100"
                          }`}
                          title={pax.label}
                        >
                          <span
                            className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${
                              isSelected
                                ? "bg-turquoise border-turquoise text-navy"
                                : "border-muted/50"
                            }`}
                          >
                            {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                          </span>
                          <span className="truncate">{pax.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {staySelectedCount === 0 && (
                    <div className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                      ⚠️ Vui lòng chọn ít nhất 1 hành khách lưu trú tại địa điểm này.
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end text-xs">
                  {/* Segmented Control: Nhà công vụ | Khách sạn */}
                  <div className="flex flex-col justify-end">
                    <label className="block text-xs font-semibold text-muted mb-1.5 whitespace-nowrap truncate">
                      Nhu cầu lưu trú <span className="text-red-500">*</span>
                    </label>
                    {/* Hidden select để bảo toàn testid & form compatibility */}
                    <select
                      data-testid={`stay-type-select-${idx}`}
                      className="hidden"
                      value={normalizeStayType(st.stayType)}
                      onChange={(e) => {
                        const val = e.target.value as BtStayType;
                        setStays((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, stayType: val } : item))
                        );
                      }}
                    >
                      <option value="PUBLIC_HOUSE">🏢 Nhà công vụ</option>
                      <option value="HOTEL">🏨 Khách sạn</option>
                    </select>

                    <div className="grid grid-cols-2 p-1 bg-surface border border-border rounded-xl h-10">
                      <button
                        type="button"
                        data-testid={`stay-type-btn-public-${idx}`}
                        disabled={departureRegion === "ABROAD"}
                        title={
                          departureRegion === "ABROAD"
                            ? "Chuyến đi Nước ngoài chỉ áp dụng loại hình Khách sạn"
                            : undefined
                        }
                        onClick={() => {
                          if (departureRegion === "ABROAD") return;
                          setStays((prev) =>
                            prev.map((item, i) => {
                              if (i !== idx) return item;
                              const updated = { ...item, stayType: "PUBLIC_HOUSE" as BtStayType };
                              // Reset location nếu giá trị hiện tại không nằm trong 5 thành phố
                              const isValid = STAY_PROVINCE_OPTIONS.some(
                                (opt) => opt.label === item.location || opt.code === item.province
                              );
                              if (!isValid) {
                                const defaultProv = getDefaultProvinceByRegion(departureRegion);
                                updated.province = defaultProv.code;
                                updated.location = defaultProv.label;
                              }
                              return updated;
                            })
                          );
                        }}
                        className={`rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                          normalizeStayType(st.stayType) === "PUBLIC_HOUSE" &&
                          departureRegion !== "ABROAD"
                            ? "bg-navy text-white shadow-sm"
                            : "text-muted hover:text-main"
                        }`}
                      >
                        🏢 Nhà công vụ
                      </button>
                      <button
                        type="button"
                        data-testid={`stay-type-btn-hotel-${idx}`}
                        onClick={() => {
                          setStays((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, stayType: "HOTEL" as BtStayType, province: "" }
                                : item
                            )
                          );
                        }}
                        className={`rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 transition-all ${
                          normalizeStayType(st.stayType) === "HOTEL"
                            ? "bg-navy text-white shadow-sm"
                            : "text-muted hover:text-main"
                        }`}
                      >
                        🏨 Khách sạn
                      </button>
                    </div>
                  </div>

                  {/* Tỉnh / Thành phố lưu trú: dropdown 5 thành phố cho Nhà công vụ nội địa, free-text cho Khách sạn / Nước ngoài */}
                  <div className="flex flex-col justify-end">
                    <label className="block text-xs font-semibold text-muted mb-1.5 whitespace-nowrap truncate">
                      Tỉnh / Thành phố lưu trú <span className="text-red-500">*</span>
                    </label>
                    {normalizeStayType(st.stayType) === "PUBLIC_HOUSE" &&
                    departureRegion !== "ABROAD" ? (
                      <select
                        required
                        data-testid={`stay-province-select-${idx}`}
                        value={st.province || "HN"}
                        onChange={(e) => {
                          const code = e.target.value as BtStayProvince;
                          const opt = STAY_PROVINCE_OPTIONS.find((o) => o.code === code);
                          setStayDirtyFlags((prev) => ({
                            ...prev,
                            [idx]: { ...prev[idx], locationDirty: true },
                          }));
                          setStays((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, province: code, location: opt?.label || code }
                                : item
                            )
                          );
                        }}
                        className="h-10 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm font-semibold text-main focus:outline-none focus:ring-1 focus:ring-turquoise transition-colors dark:[color-scheme:dark]"
                      >
                        {STAY_PROVINCE_OPTIONS.map((opt) => (
                          <option key={opt.code} value={opt.code}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <AirportCityCombobox
                        dataTestId={`stay-province-input-${idx}`}
                        value={st.location || ""}
                        onChange={(val) => {
                          setStayDirtyFlags((prev) => ({
                            ...prev,
                            [idx]: { ...prev[idx], locationDirty: true },
                          }));
                          setStays((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, location: val, province: "" } : item
                            )
                          );
                        }}
                        options={stayLocationOptions}
                        placeholder={
                          departureRegion === "ABROAD"
                            ? "Tìm hoặc nhập thành phố / quốc gia (VD: Singapore, Tokyo...)"
                            : "Tìm hoặc nhập tỉnh / thành phố (VD: Tp. Hà Nội, Bình Dương...)"
                        }
                        required
                      />
                    )}
                  </div>

                  {/* Thanh Ngày Check-in & Check-out kèm badge số đêm tự động */}
                  <div className="md:col-span-2 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Ngày nhận / trả phòng
                      </span>
                      {stayNights !== null && (
                        <span
                          data-testid={`stay-nights-badge-${idx}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-teal-50/90 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800/60 text-[11px] font-semibold tabular-nums"
                        >
                          <Moon className="w-3 h-3 shrink-0" />
                          <span>{stayNights === 0 ? "Trong ngày" : `${stayNights} đêm`}</span>
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
                      {/* Ngày Check-in */}
                      <div className="flex flex-col justify-end">
                        <label className="block text-xs font-semibold text-muted mb-1.5 whitespace-nowrap truncate">
                          Ngày Check-in <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="date"
                          required
                          min={getVnTodayDate()}
                          value={st.checkInDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setStayDirtyFlags((prev) => ({
                              ...prev,
                              [idx]: { ...prev[idx], checkInDirty: true },
                            }));
                            setStays((prev) =>
                              prev.map((item, i) => {
                                if (i !== idx) return item;
                                const nextItem = { ...item, checkInDate: val };
                                if (item.checkOutDate && val && item.checkOutDate < val) {
                                  nextItem.checkOutDate = val;
                                }
                                if (nextItem.checkInDate && nextItem.checkOutDate) {
                                  const diffDays = Math.max(
                                    1,
                                    Math.round(
                                      (new Date(nextItem.checkOutDate).getTime() -
                                        new Date(nextItem.checkInDate).getTime()) /
                                        (1000 * 60 * 60 * 24)
                                    )
                                  );
                                  nextItem.totalNights = diffDays;
                                }
                                return nextItem;
                              })
                            );
                          }}
                          className="h-10 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm text-main focus:outline-none focus:ring-1 focus:ring-turquoise transition-colors dark:[color-scheme:dark]"
                        />
                      </div>

                      {/* Ngày Check-out */}
                      <div className="flex flex-col justify-end">
                        <label className="block text-xs font-semibold text-muted mb-1.5 whitespace-nowrap truncate">
                          Ngày Check-out <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="date"
                          required
                          min={st.checkInDate || getVnTodayDate()}
                          value={st.checkOutDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setStayDirtyFlags((prev) => ({
                              ...prev,
                              [idx]: { ...prev[idx], checkOutDirty: true },
                            }));
                            setStays((prev) =>
                              prev.map((item, i) => {
                                if (i !== idx) return item;
                                const nextItem = { ...item, checkOutDate: val };
                                if (nextItem.checkInDate && val) {
                                  const diffDays = Math.max(
                                    1,
                                    Math.round(
                                      (new Date(val).getTime() -
                                        new Date(nextItem.checkInDate).getTime()) /
                                        (1000 * 60 * 60 * 24)
                                    )
                                  );
                                  nextItem.totalNights = diffDays;
                                }
                                return nextItem;
                              })
                            );
                          }}
                          className="h-10 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm text-main focus:outline-none focus:ring-1 focus:ring-turquoise transition-colors dark:[color-scheme:dark]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Ô nhập "Ghi Chú" ngay bên dưới */}
                  <div className="md:col-span-2 flex flex-col justify-end">
                    <label className="block text-xs font-semibold text-muted mb-1.5 whitespace-nowrap truncate">
                      Ghi Chú
                    </label>
                    <input
                      type="text"
                      data-testid={`stay-hotel-preference-${idx}`}
                      value={st.hotelPreferenceNote || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setStays((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, hotelPreferenceNote: val, hotelName: val }
                              : item
                          )
                        );
                      }}
                      placeholder="Nhập ghi chú"
                      className="h-10 w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm text-main focus:outline-none focus:ring-1 focus:ring-turquoise transition-colors"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      )}

      {/* ── ACTION BUTTONS ─────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 pt-4 border-t border-border">
        <Link
          href="/business-trip"
          className="inline-flex items-center justify-center px-4 py-2 rounded-md font-medium text-sm border border-border bg-surface text-main hover:bg-app transition-colors"
        >
          Hủy bỏ
        </Link>

        <button
          type="button"
          disabled={loading}
          onClick={() => handleSubmit(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md font-medium text-sm border border-border text-main bg-surface hover:bg-app transition-colors disabled:opacity-50"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Lưu bản nháp
        </button>

        <button
          type="button"
          disabled={loading}
          onClick={() => handleSubmit(false)}
          className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-md font-semibold text-sm text-white bg-navy hover:bg-navy-light shadow-sm transition-colors disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
          {editId ? "Gửi lại phê duyệt" : "Gửi yêu cầu phê duyệt"}
        </button>
      </div>
    </div>
  );
}

export default function NewBusinessTripPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-full p-12 flex flex-col items-center justify-center text-muted gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-turquoise" />
          <p className="text-sm">Đang tải biểu mẫu chuyến công tác...</p>
        </div>
      }
    >
      <NewBusinessTripForm />
    </Suspense>
  );
}
