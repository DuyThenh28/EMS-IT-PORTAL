"use client";
import { useState, useEffect, useMemo, useRef } from "react";
import { useSession } from "next-auth/react";
import {
    AlertCircle,
    ChevronDown,
    Paperclip,
    Send,
    X,
    Bold,
    Italic,
    Underline,
    Link as LinkIcon,
    RemoveFormatting,
    List,
    ListOrdered,
    Loader2,
    Calendar,
    Clock
} from "lucide-react";
import { useRooms } from "@/hooks/useRoomBookings";
import { cn, formatRoomDisplayName } from "@/lib/utils";

export function safeRandomId() {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    if (globalThis.crypto?.getRandomValues) {
        const values = new Uint32Array(4);
        globalThis.crypto.getRandomValues(values);
        return Array.from(values, (v) => v.toString(16).padStart(8, "0")).join("-");
    }
    return `fallback-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export interface UserOption {
    id: string;
    name: string;
    email: string;
}

export interface CalendarRequestFormData {
    title: string;
    detail: string;
    external: string;
    externalEmails: string[];
    roomId: string;
    roomEmail: string;
    attendeesNumber: number;
    createMsTeams: boolean;
    msTeamsMeeting: string;
    attendees: UserOption[];
    ccUsers: UserOption[];
    resolvedStart: Date;
    resolvedEnd: Date;
    isTeabreakRequested?: boolean;
    requiresTeabreak?: boolean;
    teabreakBudgetPerPerson?: number | string;
    confirmLunchMeeting?: boolean;
}

function timeStrToMinutes(t: string): number {
    if (!t) return 0;
    if (t === "24:00" || t === "23:59") return 24 * 60;
    const [h, m] = t.split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
}

function minutesToTimeStr(mins: number): string {
    const clamped = Math.max(0, Math.min(24 * 60, mins));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    if (h === 24 && m === 0) return "24:00";
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function CalendarRequestForm({
    initialRoomId,
    initialStartDate,
    initialEndDate,
    initialData,
    initialConfirmLunch = false,
    onCancel,
    onSubmit,
    isSubmitting = false,
}: {
    initialRoomId?: string;
    initialStartDate?: Date;
    initialEndDate?: Date;
    initialData?: any;
    initialConfirmLunch?: boolean;
    onCancel: () => void;
    onSubmit: (data: CalendarRequestFormData) => Promise<void>;
    isSubmitting?: boolean;
}) {
    const { data: session } = useSession();
    const { rooms } = useRooms();

    // Date & Time states
    const [meetingDate, setMeetingDate] = useState("");
    const [startTime, setStartTime] = useState("08:00");
    const [endTime, setEndTime] = useState("09:00");

    // Form states
    const [title, setTitle] = useState("");
    const [detail, setDetail] = useState("");
    const [attendeesNumber, setAttendeesNumber] = useState<number>(0);
    const [isTeabreakRequested, setIsTeabreakRequested] = useState(false);
    const [teabreakBudgetPerPerson, setTeabreakBudgetPerPerson] = useState<string>("");
    const [createMsTeams, setCreateMsTeams] = useState(true);
    const [msTeamsMeeting, setMsTeamsMeeting] = useState("auto");
    const [roomId, setRoomId] = useState("");
    const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
    const [isDraggingFile, setIsDraggingFile] = useState(false);
    const [errorMsg, setErrorMsg] = useState("");
    const [requiresTeabreak, setRequiresTeabreak] = useState(false);
    const [confirmLunchMeeting, setConfirmLunchMeeting] = useState(initialConfirmLunch);
    const [showLunchPopup, setShowLunchPopup] = useState(false);

    const selectedRoom = useMemo(() => rooms.find((r) => r.id === roomId), [rooms, roomId]);

    // Attendees and CC tags
    const [attendees, setAttendees] = useState<UserOption[]>([]);
    const [ccUsers, setCcUsers] = useState<UserOption[]>([]);
    const [ccSearch, setCcSearch] = useState("");
    const [ccResults, setCcResults] = useState<UserOption[]>([]);
    const [ccSearchOpen, setCcSearchOpen] = useState(false);
    const [searchingCc, setSearchingCc] = useState(false);

    // Dynamic room availability states
    const [bookedRoomIds, setBookedRoomIds] = useState<Set<string>>(new Set());
    const [checkingAvailability, setCheckingAvailability] = useState(false);

    const fileInputRef = useRef<HTMLInputElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    // Init form when opened
    useEffect(() => {
        const formatIsoDate = (d: Date) =>
            `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

        const parseDateString = (val: any) => {
            if (!val) return null;
            const d = new Date(val);
            return isNaN(d.getTime()) ? null : d;
        };

        const startTarget = initialData ? parseDateString(initialData.startTime || initialData.startDate) : initialStartDate;
        const endTarget = initialData ? parseDateString(initialData.endTime || initialData.endDate) : initialEndDate;

        if (startTarget) {
            setMeetingDate(formatIsoDate(startTarget));
            const sh = String(startTarget.getHours()).padStart(2, "0");
            const sm = String(Math.floor(startTarget.getMinutes() / 15) * 15).padStart(2, "0");
            setStartTime(`${sh}:${sm}`);
        } else {
            const today = new Date();
            setMeetingDate(formatIsoDate(today));
            setStartTime("08:00");
        }

        if (endTarget) {
            let eh = String(endTarget.getHours()).padStart(2, "0");
            let em = String(Math.floor(endTarget.getMinutes() / 15) * 15).padStart(2, "0");
            if (eh === "00" && em === "00" && startTarget && endTarget > startTarget) {
                eh = "23";
                em = "59";
            }
            setEndTime(`${eh}:${em}`);
        } else if (startTarget) {
            const defaultEnd = new Date(startTarget);
            defaultEnd.setMinutes(defaultEnd.getMinutes() + 60);
            const eh = String(defaultEnd.getHours()).padStart(2, "0");
            const em = String(Math.floor(defaultEnd.getMinutes() / 15) * 15).padStart(2, "0");
            setEndTime(`${eh}:${em}`);
        } else {
            setEndTime("09:00");
        }

        if (initialData) {
            setTitle(initialData.title || "");
            setDetail(initialData.purpose || initialData.detail || "");
            setRoomId(initialData.roomId || "");
            setAttendeesNumber(initialData.attendeesNumber || 0);
            setIsTeabreakRequested(Boolean(initialData.isTeabreakRequested || initialData.booking?.isTeabreakRequested));
            setTeabreakBudgetPerPerson(initialData.teabreakBudget || initialData.booking?.teabreakBudget || "");
            const teamsLink = initialData.teamsMeetingUrl || initialData.msTeamsMeeting;
            if (teamsLink) {
                setCreateMsTeams(true);
                setMsTeamsMeeting(teamsLink);
            } else {
                setCreateMsTeams(false);
                setMsTeamsMeeting("");
            }
            if (Array.isArray(initialData.cc)) {
                setCcUsers(initialData.cc.map((c: any) => typeof c === "string" ? { id: c, name: c, email: c } : c));
            }
        } else {
            setTitle("");
            setDetail("");
            setRoomId(initialRoomId || "");
            setAttendeesNumber(0);
            setIsTeabreakRequested(false);
            setTeabreakBudgetPerPerson("");
            setCreateMsTeams(true);
            setMsTeamsMeeting("auto");
            setCcUsers([]);
        }

        setConfirmLunchMeeting(initialConfirmLunch);
        setShowLunchPopup(false);
        setErrorMsg("");
        setBookedRoomIds(new Set());
    }, [initialStartDate, initialEndDate, initialRoomId, initialData, initialConfirmLunch]);

    // Reset teabreak request if selected room does not allow it
    useEffect(() => {
        if (!selectedRoom?.allowTeabreak) {
            setIsTeabreakRequested(false);
            setRequiresTeabreak(false);
        }
    }, [selectedRoom]);

    // Construct full Date objects
    const resolvedStart = useMemo(() => {
        if (!meetingDate || !startTime) return null;
        const [y, m, d] = meetingDate.split("-").map(Number);
        const [sh, sm] = startTime.split(":").map(Number);
        if ([y, m, d, sh, sm].some(isNaN)) return null;
        return new Date(y, m - 1, d, sh, sm, 0);
    }, [meetingDate, startTime]);

    const resolvedEnd = useMemo(() => {
        if (!meetingDate || !endTime) return null;
        const [y, m, d] = meetingDate.split("-").map(Number);
        if ([y, m, d].some(isNaN)) return null;
        if (endTime === "24:00") {
            return new Date(y, m - 1, d + 1, 0, 0, 0);
        }
        const [eh, em] = endTime.split(":").map(Number);
        if ([eh, em].some(isNaN)) return null;
        return new Date(y, m - 1, d, eh, em, 0);
    }, [meetingDate, endTime]);

    // Validation: Duration in minutes
    const durationMinutes = useMemo(() => {
        if (!startTime || !endTime) return 0;
        return Math.max(0, timeStrToMinutes(endTime) - timeStrToMinutes(startTime));
    }, [startTime, endTime]);

    const isDurationValid = Boolean(meetingDate && resolvedStart && resolvedEnd && durationMinutes >= 30);

    // Check if meeting overlaps with lunch break: 12:00 (720m) - 13:00 (780m)
    const isLunchOverlap = useMemo(() => {
        if (!startTime || !endTime) return false;
        const sMin = timeStrToMinutes(startTime);
        const eMin = timeStrToMinutes(endTime);
        return sMin < 780 && eMin > 720;
    }, [startTime, endTime]);

    const checkAndPromptLunch = (s: string, e: string) => {
        const sMin = timeStrToMinutes(s);
        const eMin = timeStrToMinutes(e);
        if (sMin < 780 && eMin > 720 && !confirmLunchMeeting) {
            setShowLunchPopup(true);
        }
    };

    const handleStartTimeChange = (newStart: string) => {
        if (!newStart) return;
        setStartTime(newStart);

        const sMin = timeStrToMinutes(newStart);
        const eMin = timeStrToMinutes(endTime);
        let finalEnd = endTime;
        if (sMin >= eMin) {
            finalEnd = minutesToTimeStr(Math.min(24 * 60, sMin + 15));
            setEndTime(finalEnd);
        }
        checkAndPromptLunch(newStart, finalEnd);
    };

    const handleEndTimeChange = (newEnd: string) => {
        if (!newEnd) return;
        setEndTime(newEnd);
        checkAndPromptLunch(startTime, newEnd);
    };

    const handleTimeComponentChange = (
        type: "start" | "end",
        part: "hour" | "minute",
        value: string
    ) => {
        const timeStr = type === "start" ? startTime : endTime;
        const parts = timeStr.split(":");
        let newH = parseInt(parts[0]) || 0;
        let newM = parseInt(parts[1]) || 0;

        let numVal = parseInt(value);
        if (isNaN(numVal)) numVal = 0;

        if (part === "hour") {
            newH = Math.min(23, Math.max(0, numVal));
        } else {
            newM = Math.min(59, Math.max(0, numVal));
        }

        const newTimeStr = `${newH.toString().padStart(2, "0")}:${newM.toString().padStart(2, "0")}`;

        if (type === "start") {
            handleStartTimeChange(newTimeStr);
        } else {
            handleEndTimeChange(newTimeStr);
        }
    };

    const handleDurationChange = (durMins: number) => {
        const sMin = timeStrToMinutes(startTime);
        const nextEndMin = Math.min(24 * 60, sMin + durMins);
        const finalEnd = minutesToTimeStr(nextEndMin);
        setEndTime(finalEnd);
        checkAndPromptLunch(startTime, finalEnd);
    };

    const handleLunchDecline = () => {
        setShowLunchPopup(false);
        setConfirmLunchMeeting(false);
        // Tự động lùi giờ lại đến 12h trưa
        setEndTime("12:00");
        const sMin = timeStrToMinutes(startTime);
        if (sMin >= 720) {
            setStartTime("11:00");
        } else if (sMin > 720 - 30) {
            setStartTime("11:30");
        }
    };

    const timeOptions = useMemo(() => {
        const options = [];
        for (let h = 0; h < 24; h++) {
            for (let m = 0; m < 60; m += 15) {
                const hh = h.toString().padStart(2, "0");
                const mm = m.toString().padStart(2, "0");
                options.push(`${hh}:${mm}`);
            }
        }
        return options;
    }, []);

    const endTimeOptions = useMemo(() => {
        const options = [...timeOptions];
        options.push("23:59");
        return options;
    }, [timeOptions]);

    const startIso = resolvedStart ? resolvedStart.toISOString() : "";
    const endIso = resolvedEnd ? resolvedEnd.toISOString() : "";
    const initialDataId = initialData?.id;

    // Fetch booked rooms whenever valid start/end range changes
    useEffect(() => {
        if (!isDurationValid || !startIso || !endIso) {
            setBookedRoomIds(new Set());
            setCheckingAvailability(false);
            return;
        }

        let isCancelled = false;
        setCheckingAvailability(true);

        const fetchUrl = `/api/bookings?from=${encodeURIComponent(startIso)}&to=${encodeURIComponent(endIso)}`;

        fetch(fetchUrl)
            .then((res) => (res.ok ? res.json() : []))
            .then((data) => {
                if (isCancelled) return;
                const bookingsList: { id: string; roomId: string; status: string }[] = data?.data || (Array.isArray(data) ? data : []);
                const booked = new Set<string>();
                bookingsList.forEach((b) => {
                    if (initialDataId && b.id === initialDataId) return;
                    if (b.status === "PENDING" || b.status === "APPROVED") {
                        booked.add(b.roomId);
                    }
                });
                setBookedRoomIds(booked);
                setRoomId((curr) => (booked.has(curr) ? "" : curr));
            })
            .catch(() => {
                if (!isCancelled) setBookedRoomIds(new Set());
            })
            .finally(() => {
                if (!isCancelled) setCheckingAvailability(false);
            });

        return () => {
            isCancelled = true;
        };
    }, [isDurationValid, startIso, endIso, initialDataId]);

    // Available rooms list filtered by operational status, overlap conflicts, and capacity
    const availableRooms = useMemo(() => {
        return rooms.filter((r) =>
            r.isActive &&
            r.status !== "Unavailable" &&
            !bookedRoomIds.has(r.id) &&
            (!attendeesNumber || r.capacity >= attendeesNumber)
        );
    }, [rooms, bookedRoomIds, attendeesNumber]);

    // Reset selected room if attendees exceed capacity
    useEffect(() => {
        if (roomId && attendeesNumber) {
            const r = rooms.find((room) => room.id === roomId);
            if (r && r.capacity < attendeesNumber) {
                setRoomId("");
            }
        }
    }, [attendeesNumber, roomId, rooms]);

    // Search CC
    useEffect(() => {
        if (!ccSearch || ccSearch.trim().length < 2) {
            setCcResults([]);
            return;
        }
        const timer = setTimeout(async () => {
            setSearchingCc(true);
            try {
                const res = await fetch(`/api/users/search?q=${encodeURIComponent(ccSearch.trim())}`);
                if (res.ok) {
                    const data = await res.json();
                    setCcResults(data || []);
                }
            } catch {
                setCcResults([]);
            } finally {
                setSearchingCc(false);
            }
        }, 250);
        return () => clearTimeout(timer);
    }, [ccSearch]);

    const handleAddCc = (u: UserOption) => {
        if (ccUsers.some((c) => c.id === u.id)) {
            setCcUsers((prev) => prev.filter((c) => c.id !== u.id));
        } else {
            setCcUsers((prev) => [...prev, u]);
        }
        setCcSearch("");
    };

    const handleAddFreeTextCc = (text: string) => {
        const raw = text.trim();
        if (!raw) return;
        const parts = raw.split(/[,;\s]+/).map((p) => p.trim()).filter(Boolean);
        if (parts.length === 0) return;

        setCcUsers((prev) => {
            const next = [...prev];
            for (const email of parts) {
                const exists = next.some(
                    (c) => (c.email || c.id || "").toLowerCase() === email.toLowerCase()
                );
                if (!exists) {
                    next.push({ id: email, name: email, email });
                }
            }
            return next;
        });
        setCcSearch("");
        setCcSearchOpen(false);
    };

    const handleCcKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter" || e.key === "," || e.key === ";" || e.key === "Tab") {
            if (ccSearch.trim()) {
                e.preventDefault();
                handleAddFreeTextCc(ccSearch.trim());
            }
        } else if (e.key === "Backspace" && !ccSearch && ccUsers.length > 0) {
            handleRemoveCc(ccUsers[ccUsers.length - 1].id);
        }
    };

    const handleCcPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
        const pasted = e.clipboardData.getData("text");
        if (pasted && (pasted.includes(",") || pasted.includes(";") || pasted.includes("\n") || pasted.includes(" "))) {
            e.preventDefault();
            handleAddFreeTextCc(pasted);
        }
    };

    const handleCcBlur = () => {
        setTimeout(() => {
            if (ccSearch.trim()) {
                handleAddFreeTextCc(ccSearch.trim());
            }
            setCcSearchOpen(false);
        }, 200);
    };

    const handleRemoveCc = (id: string) => {
        setCcUsers((prev) => prev.filter((c) => c.id !== id));
    };

    const handleFormat = (prefix: string, suffix: string = "") => {
        if (!textareaRef.current) return;
        const el = textareaRef.current;
        const start = el.selectionStart;
        const end = el.selectionEnd;
        const selectedText = el.value.substring(start, end) || "văn bản";
        const replacement = `${prefix}${selectedText}${suffix}`;
        const newText = el.value.substring(0, start) + replacement + el.value.substring(end);
        setDetail(newText);
        setTimeout(() => {
            el.focus();
            el.setSelectionRange(start + prefix.length, start + prefix.length + selectedText.length);
        }, 0);
    };

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingFile(true);
    };

    const handleDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingFile(false);
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingFile(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            setSelectedFiles((prev) => [...prev, ...Array.from(e.dataTransfer.files)]);
        }
    };

    const handleLocalSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMsg("");

        if (!title.trim()) {
            setErrorMsg("Vui lòng nhập tiêu đề yêu cầu (*).");
            return;
        }

        if (resolvedStart && resolvedStart.getTime() < Date.now()) {
            setErrorMsg("Không thể chọn thời gian đặt phòng trong quá khứ!");
            return;
        }

        if (!meetingDate || !resolvedStart || !resolvedEnd || !isDurationValid) {
            setErrorMsg("Giờ kết thúc phải sau giờ bắt đầu và thời lượng đặt phòng tối thiểu 30 phút.");
            return;
        }

        if (isLunchOverlap && !confirmLunchMeeting) {
            setShowLunchPopup(true);
            setErrorMsg("Khung giờ họp nằm trong giờ nghỉ trưa (12:00 - 13:00). Vui lòng xác nhận họp xuyên trưa để tiếp tục.");
            return;
        }

        if (!roomId) {
            setErrorMsg("Vui lòng chọn phòng họp khả dụng trong mục Room Dispatch Information (*).");
            return;
        }

        // Flush any remaining text in CC search input
        let finalCcUsers = [...ccUsers];
        if (ccSearch.trim()) {
            const parts = ccSearch.trim().split(/[,;\s]+/).map((p) => p.trim()).filter(Boolean);
            for (const email of parts) {
                if (!finalCcUsers.some((c) => (c.email || c.id || "").toLowerCase() === email.toLowerCase())) {
                    finalCcUsers.push({ id: email, name: email, email });
                }
            }
            setCcUsers(finalCcUsers);
            setCcSearch("");
        }

        try {
            await onSubmit({
                title,
                detail: detail,
                external: "",
                externalEmails: [],
                roomId,
                roomEmail: rooms.find((r) => r.id === roomId)?.email || roomId,
                attendeesNumber,
                createMsTeams,
                msTeamsMeeting,
                attendees: [],
                ccUsers: finalCcUsers,
                resolvedStart,
                resolvedEnd,
                isTeabreakRequested,
                requiresTeabreak: isTeabreakRequested || requiresTeabreak,
                teabreakBudgetPerPerson: teabreakBudgetPerPerson ? Number(teabreakBudgetPerPerson) : undefined,
                confirmLunchMeeting,
            });
        } catch (err: any) {
            setErrorMsg(err.message || "Đã xảy ra lỗi");
        }
    };

    const userName = session?.user?.name || "";
    const userEmail = session?.user?.email || "";

    return (
        <form onSubmit={handleLocalSubmit} className="space-y-5 max-h-[80vh] overflow-y-auto pr-1 text-slate-700 dark:text-slate-200">
            {errorMsg && (
                <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs rounded-md flex items-center gap-2">
                    <AlertCircle size={15} className="flex-shrink-0" />
                    <span>{errorMsg}</span>
                </div>
            )}

            {/* ── TOP SECTION: DATE & INTERACTIVE TIME PICKER ─────────── */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-slate-200/80 dark:border-slate-700/80">
                    <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#16315E] dark:text-teal-400">
                        <Calendar size={14} className="text-teal-600 dark:text-teal-400" />
                        <span>Thời gian đặt phòng</span>
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr_1fr_auto] gap-3 pt-0.5">
                    {/* Cột 1: Ngày họp (Input date) */}
                    <div>
                        <label htmlFor="meeting-date-input" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            <span className="text-red-500 font-bold">*</span> Ngày họp
                        </label>
                        <div className="relative flex items-center">
                            <input
                                id="meeting-date-input"
                                type="date"
                                required
                                min={new Date().toISOString().split("T")[0]}
                                value={meetingDate}
                                onChange={(e) => setMeetingDate(e.target.value)}
                                className="w-full px-3 py-1.5 text-sm border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-teal-500 font-semibold cursor-pointer min-w-[140px]"
                            />
                        </div>
                    </div>
                    {/* Cột 2: Giờ bắt đầu (Input time) */}
                    <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            <span className="text-red-500 font-bold">*</span> Giờ bắt đầu
                        </label>
                        <div className="flex items-center h-[34px] w-full px-2 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 focus-within:border-teal-500 focus-within:ring-1 focus-within:ring-teal-500 transition-colors">
                            <input
                                type="number"
                                min="0"
                                max="23"
                                value={startTime.split(":")[0]}
                                onChange={(e) => handleTimeComponentChange("start", "hour", e.target.value)}
                                className="w-10 bg-transparent border-none outline-none p-0 text-center font-semibold text-slate-900 dark:text-slate-100 text-sm focus:ring-0"
                            />
                            <span className="font-semibold text-slate-900 dark:text-slate-100 text-sm pb-0.5 pr-3">:</span>
                            <input
                                type="number"
                                min="0"
                                max="59"
                                step="15"
                                value={startTime.split(":")[1]}
                                onChange={(e) => handleTimeComponentChange("start", "minute", e.target.value)}
                                className="w-10 bg-transparent border-none outline-none p-0 text-center font-semibold text-slate-900 dark:text-slate-100 text-sm focus:ring-0"
                            />
                            <Clock size={14} className="ml-auto text-slate-400 pointer-events-none" />
                        </div>
                    </div>

                    {/* Cột 3: Giờ kết thúc (Input time) */}
                    <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            <span className="text-red-500 font-bold">*</span> Giờ kết thúc
                        </label>
                        <div className="flex items-center h-[34px] w-full px-2 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 focus-within:border-teal-500 focus-within:ring-1 focus-within:ring-teal-500 transition-colors">
                            <input
                                type="number"
                                min="0"
                                max="23"
                                value={endTime.split(":")[0]}
                                onChange={(e) => handleTimeComponentChange("end", "hour", e.target.value)}
                                className="w-10 bg-transparent border-none outline-none p-0 text-center font-semibold text-slate-900 dark:text-slate-100 text-sm focus:ring-0"
                            />
                            <span className="font-semibold text-slate-900 dark:text-slate-100 text-sm pb-0.5 pr-3">:</span>
                            <input
                                type="number"
                                min="0"
                                max="59"
                                step="15"
                                value={endTime.split(":")[1]}
                                onChange={(e) => handleTimeComponentChange("end", "minute", e.target.value)}
                                className="w-10 bg-transparent border-none outline-none p-0 text-center font-semibold text-slate-900 dark:text-slate-100 text-sm focus:ring-0"
                            />
                            <Clock size={14} className="ml-auto text-slate-400 pointer-events-none" />
                        </div>
                    </div>
                    {/* Cột 4: Thời lượng (Input time) */}
                    <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            Thời lượng
                        </label>
                        <div className="flex items-center gap-2 w-full sm:w-fit h-[34px]">
                            <div className="flex items-center h-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded overflow-hidden focus-within:border-teal-500 focus-within:ring-1 focus-within:ring-teal-500 transition-colors">
                                <input
                                    type="number"
                                    min="0"
                                    value={Math.floor(durationMinutes / 60)}
                                    onChange={(e) => {
                                        const h = parseInt(e.target.value) || 0;
                                        handleDurationChange(Math.max(0, h * 60 + (durationMinutes % 60)));
                                    }}
                                    className="w-14 h-full bg-transparent border-none outline-none font-semibold text-slate-900 dark:text-slate-100 px-2 text-sm focus:ring-0 text-center"
                                />
                            </div>
                            <span className="text-slate-900 dark:text-slate-100 font-semibold text-sm">giờ</span>
                            <div className="flex items-center h-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded overflow-hidden focus-within:border-teal-500 focus-within:ring-1 focus-within:ring-teal-500 transition-colors">
                                <input
                                    type="number"
                                    step="15"
                                    value={durationMinutes % 60}
                                    onChange={(e) => {
                                        const m = parseInt(e.target.value) || 0;
                                        const currentHours = Math.floor(durationMinutes / 60);
                                        handleDurationChange(Math.max(0, currentHours * 60 + m));
                                    }}
                                    className="w-14 h-full bg-transparent border-none outline-none font-semibold text-slate-900 dark:text-slate-100 px-2 text-sm focus:ring-0 text-center"
                                />
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Popup xác nhận họp xuyên trưa trên Modal */}
            {showLunchPopup && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl max-w-md w-full p-5 space-y-4 animate-in fade-in zoom-in-95 duration-150">
                        <div className="flex items-start gap-3">
                            <div className="p-2.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 shrink-0">
                                <AlertCircle className="w-6 h-6" />
                            </div>
                            <div className="space-y-1">
                                <h4 className="text-base font-bold text-slate-900 dark:text-slate-100">
                                    Xác nhận họp xuyên trưa
                                </h4>
                                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                    Khung giờ bạn chọn trùng vào giờ nghỉ trưa <strong>(12:00 - 13:00)</strong>. Bạn có muốn tổ chức cuộc họp xuyên trưa không? (Nếu không sẽ lùi thời gian về 12:00)
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <button
                                type="button"
                                onClick={handleLunchDecline}
                                className="px-3.5 py-2 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                            >
                                Từ chối
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setConfirmLunchMeeting(true);
                                    setShowLunchPopup(false);
                                    setErrorMsg("");
                                }}
                                className="px-4 py-2 text-xs font-semibold rounded-md bg-[#16315E] hover:bg-[#16315E]/90 text-white transition-colors shadow-sm cursor-pointer"
                            >
                                Đồng ý
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── REQUEST INFORMATION ───────────────────────────────────────── */}
            <div className="border-b border-slate-200 dark:border-slate-800 pb-5">
                <div className="text-xs font-bold uppercase tracking-wider text-[#16315E] dark:text-teal-400 mb-4">
                    REQUEST INFORMATION
                </div>

                <div className="space-y-4 text-xs">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                Created by
                            </label>
                            <input
                                type="text"
                                disabled
                                value={`${userName} - (${userEmail})`}
                                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-300 cursor-not-allowed"
                            />
                        </div>
                        <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                Department
                            </label>
                            <input
                                type="text"
                                disabled
                                value="-"
                                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-300 cursor-not-allowed truncate"
                            />
                        </div>
                        <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                                Department Lead
                            </label>
                            <input
                                type="text"
                                disabled
                                value="-"
                                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-300 cursor-not-allowed truncate"
                            />
                        </div>
                    </div>

                    <div>
                        <label htmlFor="req-title" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            <span className="text-red-500 font-bold">*</span> Title
                        </label>
                        <input
                            id="req-title"
                            type="text"
                            required
                            placeholder="Enter title"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-teal-500 focus:border-teal-500"
                        />
                    </div>

                    {/* CC Section */}
                    <div className="relative">
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            CC
                        </label>
                        <div className="min-h-[34px] p-1.5 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 flex flex-wrap items-center gap-1.5">
                            {ccUsers.map((u) => (
                                <span
                                    key={u.id}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 text-[11px] border border-blue-200 dark:border-blue-800"
                                >
                                    <span className="truncate max-w-[180px]">{u.name || u.email}</span>
                                    <button
                                        type="button"
                                        onClick={() => handleRemoveCc(u.id)}
                                        className="hover:text-red-500"
                                    >
                                        <X size={12} />
                                    </button>
                                </span>
                            ))}
                            <input
                                type="text"
                                placeholder={ccUsers.length === 0 ? "Search & select CC..." : "Thêm CC..."}
                                value={ccSearch}
                                onFocus={() => setCcSearchOpen(true)}
                                onBlur={handleCcBlur}
                                onKeyDown={handleCcKeyDown}
                                onPaste={handleCcPaste}
                                onChange={(e) => {
                                    setCcSearch(e.target.value);
                                    setCcSearchOpen(true);
                                }}
                                className="flex-1 min-w-[120px] bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none px-1 py-0.5"
                            />
                            <ChevronDown size={14} className="text-slate-400 mr-1 cursor-pointer" onClick={() => setCcSearchOpen(!ccSearchOpen)} />
                        </div>

                        {ccSearchOpen && (ccSearch.trim().length > 0 || ccResults.length > 0 || searchingCc) && (
                            <div className="absolute z-20 left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md shadow-lg py-1">
                                {ccSearch.trim() && (
                                    <div
                                        onMouseDown={(e) => {
                                            e.preventDefault();
                                            handleAddFreeTextCc(ccSearch.trim());
                                        }}
                                        className="px-3 py-2 text-xs hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center justify-between text-teal-600 dark:text-teal-400 font-medium border-b border-slate-100 dark:border-slate-800"
                                    >
                                        <span>+ Thêm CC: <strong>&quot;{ccSearch.trim()}&quot;</strong></span>
                                        <span className="text-[10px] text-slate-400 font-normal">Nhấn Enter hoặc click</span>
                                    </div>
                                )}
                                {searchingCc && <div className="px-3 py-2 text-xs text-slate-400">Đang tìm kiếm...</div>}
                                {ccResults.map((u) => {
                                    const isSelected = ccUsers.some((c) => c.id === u.id);
                                    return (
                                        <div
                                            key={u.id}
                                            onMouseDown={(e) => {
                                                e.preventDefault();
                                                handleAddCc(u);
                                            }}
                                            className={`px-3 py-1.5 text-xs hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center justify-between ${isSelected ? "bg-blue-50 dark:bg-blue-950/50 font-medium" : ""}`}
                                        >
                                            <span className="font-medium text-slate-800 dark:text-slate-200">{u.name}</span>
                                            <div className="flex items-center gap-2">
                                                <span className="text-[11px] text-slate-400">{u.email}</span>
                                                {isSelected && <span className="text-blue-600 dark:text-blue-400 font-bold">✓</span>}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    <div className="flex flex-col md:flex-row items-start gap-4">
                        <div className="w-full md:w-[40%] shrink-0">
                            <label htmlFor="req-attendees-num" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                Number of Attendees
                            </label>
                            <input
                                id="req-attendees-num"
                                type="number"
                                min={0}
                                value={attendeesNumber}
                                onChange={(e) => setAttendeesNumber(parseInt(e.target.value, 10) || 0)}
                                className="w-full px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-teal-500 h-[34px]"
                            />
                        </div>
                        {Boolean(selectedRoom && selectedRoom.allowTeabreak) && (
                            <div className="w-full md:w-[60%] flex-1">
                                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                                    Dịch vụ Teabreak
                                </label>
                                <div className="space-y-2">
                                    <label
                                        htmlFor="req-teabreak"
                                        className="inline-flex items-center gap-2 cursor-pointer select-none text-xs font-medium text-slate-700 dark:text-slate-300 h-[34px]"
                                    >
                                        <input
                                            id="req-teabreak"
                                            type="checkbox"
                                            checked={isTeabreakRequested || requiresTeabreak}
                                            onChange={(e) => {
                                                setIsTeabreakRequested(e.target.checked);
                                                setRequiresTeabreak(e.target.checked);
                                            }}
                                            className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500 dark:border-slate-700 dark:bg-slate-900 cursor-pointer"
                                        />
                                        <span>Yêu cầu Teabreak (Admin sẽ liên hệ xác nhận)</span>
                                    </label>

                                    {(isTeabreakRequested || requiresTeabreak) && (
                                        <div className="p-3 bg-amber-50/70 dark:bg-amber-950/30 rounded-lg border border-amber-200 dark:border-amber-900/60 space-y-2 text-xs">
                                            <label htmlFor="req-teabreak-budget" className="block font-semibold text-amber-900 dark:text-amber-200">
                                                Ngân sách dự kiến /người (VNĐ):
                                            </label>
                                            <div className="flex items-center gap-2 w-full">
                                                <input
                                                    id="req-teabreak-budget"
                                                    type="number"
                                                    min={0}
                                                    step={5000}
                                                    placeholder="VD: 50000"
                                                    value={teabreakBudgetPerPerson}
                                                    onChange={(e) => setTeabreakBudgetPerPerson(e.target.value)}
                                                    className="w-full px-3 py-1.5 text-xs border border-amber-300 dark:border-amber-800 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-amber-500"
                                                />
                                                <span className="text-xs font-semibold text-amber-800 dark:text-amber-300 shrink-0">VNĐ / người</span>
                                            </div>
                                            {Boolean(teabreakBudgetPerPerson && attendeesNumber > 0) && (
                                                <div className="text-[11px] text-amber-800 dark:text-amber-300 font-medium pt-0.5">
                                                    👉 Tổng budget dự kiến: <strong className="text-amber-950 dark:text-amber-100">{(Number(teabreakBudgetPerPerson) * attendeesNumber).toLocaleString("vi-VN")} VNĐ</strong> ({attendeesNumber} người)
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Merged Booking Detail & Attachments */}
                    <div>
                        <div className="flex items-center justify-between mb-1">
                            <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                Booking Detail & Attachments
                            </label>
                            <span className="text-[10px] text-slate-400">Kéo thả tệp vào đây hoặc nhấn biểu tượng ghim</span>
                        </div>

                        <input
                            ref={fileInputRef}
                            type="file"
                            multiple
                            className="hidden"
                            onChange={(e) => {
                                if (e.target.files) {
                                    setSelectedFiles((prev) => [...prev, ...Array.from(e.target.files!)]);
                                }
                            }}
                        />

                        <div
                            onDragOver={handleDragOver}
                            onDragLeave={handleDragLeave}
                            onDrop={handleDrop}
                            className={cn(
                                "border rounded-md overflow-hidden bg-white dark:bg-slate-900 transition-colors relative",
                                isDraggingFile ? "border-teal-500 ring-2 ring-teal-500/20 bg-teal-50/10" : "border-slate-300 dark:border-slate-700"
                            )}
                        >
                            {/* Rich text format toolbar */}
                            <div className="flex items-center flex-wrap gap-1 px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                                <select
                                    onChange={(e) => {
                                        if (e.target.value === "h1") handleFormat("# ");
                                        if (e.target.value === "h2") handleFormat("## ");
                                        if (e.target.value === "quote") handleFormat("> ");
                                    }}
                                    className="text-xs bg-transparent border-none text-slate-700 dark:text-slate-200 py-0.5 px-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 focus:outline-none cursor-pointer"
                                >
                                    <option value="p">Format</option>
                                    <option value="h1">Heading 1</option>
                                    <option value="h2">Heading 2</option>
                                    <option value="quote">Trích dẫn</option>
                                </select>
                                <div className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-1" />
                                <button
                                    type="button"
                                    onClick={() => handleFormat("**", "**")}
                                    className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                                    title="Bold"
                                >
                                    <Bold size={13} />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleFormat("*", "*")}
                                    className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                                    title="Italic"
                                >
                                    <Italic size={13} />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleFormat("<u>", "</u>")}
                                    className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                                    title="Underline"
                                >
                                    <Underline size={13} />
                                </button>
                                <div className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-1" />
                                <button
                                    type="button"
                                    onClick={() => handleFormat("[", "](url)")}
                                    className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                                    title="Insert Link"
                                >
                                    <LinkIcon size={13} />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setDetail((prev) => prev.replace(/[*_~`>#]/g, ""))}
                                    className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                                    title="Clear formatting"
                                >
                                    <RemoveFormatting size={13} />
                                </button>
                                <div className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-1" />
                                <button
                                    type="button"
                                    onClick={() => handleFormat("\n- ")}
                                    className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                                    title="Bullet List"
                                >
                                    <List size={13} />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleFormat("\n1. ")}
                                    className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                                    title="Numbered List"
                                >
                                    <ListOrdered size={13} />
                                </button>
                                <div className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-1" />
                                <button
                                    type="button"
                                    onClick={() => fileInputRef.current?.click()}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-teal-600 dark:text-teal-400 font-medium text-[11px]"
                                    title="Đính kèm tệp"
                                >
                                    <Paperclip size={13} />
                                    <span>Đính kèm</span>
                                </button>
                            </div>

                            <textarea
                                ref={textareaRef}
                                rows={3}
                                placeholder="Nhập nội dung, chương trình cuộc họp... (Có thể kéo thả tệp trực tiếp vào đây hoặc nhấn icon ghim)"
                                value={detail}
                                onChange={(e) => setDetail(e.target.value)}
                                className="w-full p-2.5 text-xs bg-transparent text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none resize-y min-h-[80px]"
                            />

                            {/* Attached files list */}
                            {selectedFiles.length > 0 && (
                                <div className="p-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 flex flex-wrap gap-1.5">
                                    {selectedFiles.map((file, i) => (
                                        <span
                                            key={i}
                                            className="inline-flex items-center gap-1.5 py-1 px-2 rounded bg-white dark:bg-slate-900 text-[11px] border border-slate-200 dark:border-slate-700 shadow-xs"
                                        >
                                            <Paperclip size={11} className="text-teal-600 dark:text-teal-400 flex-shrink-0" />
                                            <span className="truncate max-w-[200px] font-medium text-slate-700 dark:text-slate-200">
                                                {file.name} ({(file.size / 1024).toFixed(1)} KB)
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setSelectedFiles((prev) => prev.filter((_, idx) => idx !== i))}
                                                className="text-red-500 hover:text-red-700 ml-0.5"
                                                title="Xóa tệp"
                                            >
                                                <X size={12} />
                                            </button>
                                        </span>
                                    ))}
                                </div>
                            )}

                            {isDraggingFile && (
                                <div className="absolute inset-0 bg-teal-500/10 backdrop-blur-[1px] border-2 border-dashed border-teal-500 rounded-md flex items-center justify-center pointer-events-none z-10 text-teal-700 dark:text-teal-300 font-semibold text-xs gap-2">
                                    <Paperclip size={16} />
                                    <span>Thả tệp vào đây để đính kèm</span>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* ── ROOM INFORMATION ─────────────────────────────────────────── */}
            <div className="pb-3">
                <div className="text-xs font-bold uppercase tracking-wider text-[#16315E] dark:text-teal-400 mb-4">
                    ROOM INFORMATION <span className="text-red-500 font-bold normal-case">*</span>
                </div>

                <div className="space-y-3 text-xs">
                    {!isDurationValid ? (
                        <div className="p-3.5 bg-orange-50/80 dark:bg-orange-950/20 border border-orange-200 dark:border-orange-900 rounded-md text-center text-xs text-orange-600 dark:text-orange-400 font-medium">
                            Giờ kết thúc phải sau giờ bắt đầu và thời lượng đặt phòng tối thiểu 30 phút.
                        </div>
                    ) : checkingAvailability ? (
                        <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-md flex items-center justify-center gap-2 text-xs text-slate-500">
                            <Loader2 size={14} className="animate-spin text-teal-600" />
                            <span>Đang kiểm tra phòng khả dụng trong khung giờ đã chọn...</span>
                        </div>
                    ) : availableRooms.length === 0 ? (
                        <div className="p-3.5 bg-red-50/80 dark:bg-red-950/20 border border-red-200 dark:border-red-900 rounded-md text-center text-xs text-red-600 dark:text-red-400 font-medium">
                            Không có phòng họp nào còn trống trong khung giờ {durationMinutes} phút đã chọn. Vui lòng chọn ngày/giờ khác.
                        </div>
                    ) : (
                        <div className="border border-slate-300 dark:border-slate-700 rounded-md overflow-hidden bg-white dark:bg-slate-900 focus-within:border-teal-500 focus-within:ring-1 focus-within:ring-teal-500 transition-colors">
                            <select
                                id="modal-room-select"
                                value={roomId}
                                required
                                onChange={(e) => setRoomId(e.target.value)}
                                className="w-full px-3 py-2.5 text-xs border-none bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-0 cursor-pointer"
                            >
                                <option value="">-- Chọn phòng họp khả dụng ({availableRooms.length} phòng trống) --</option>
                                {availableRooms.map((room) => (
                                    <option key={room.id} value={room.id}>
                                        {formatRoomDisplayName(room)} ({room.capacity} người)
                                    </option>
                                ))}
                            </select>

                            {roomId && (
                                (() => {
                                    const selectedRoom = availableRooms.find((r) => r.id === roomId);
                                    if (!selectedRoom) return null;
                                    return (
                                        <div key={selectedRoom.id}>
                                            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
                                                {selectedRoom.location ? `Địa điểm: ${selectedRoom.location}` : ""}
                                            </div>
                                            {(selectedRoom.requiresApproval || selectedRoom.roomType === "VIP") && (
                                                <div className="p-3 bg-orange-50/50 dark:bg-orange-900/10 border-t border-orange-200 dark:border-orange-800 flex items-start gap-2 text-orange-700 dark:text-orange-400 font-medium text-[11.5px]">
                                                    <AlertCircle size={14} className="mt-0.5 shrink-0" />
                                                    <span>Phòng này cần được phê duyệt bởi Quản trị viên trước khi sử dụng. Yêu cầu của bạn sẽ ở trạng thái chờ duyệt.</span>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })()
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* ── SUBMIT ACTIONS ────────────────────────────────────────────── */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="text-red-500 italic text-[11px]">
                    (*) are required fields
                </span>
                <div className="flex items-center gap-2">
                    <button
                        type="submit"
                        disabled={isSubmitting}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-[#10CFC9] hover:bg-[#0da5a0] text-white font-medium rounded text-xs transition-colors shadow-sm disabled:opacity-50"
                    >
                        <Send size={13} />
                        <span>{isSubmitting ? "Đang gửi..." : "Submit"}</span>
                    </button>
                    <button
                        type="button"
                        onClick={onCancel}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium rounded text-xs transition-colors"
                    >
                        <X size={13} />
                        <span>Close</span>
                    </button>
                </div>
            </div>
        </form>
    );
}
