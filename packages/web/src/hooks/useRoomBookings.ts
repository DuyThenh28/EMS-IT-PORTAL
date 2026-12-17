"use client";
import { useCallback } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import type { Booking, Room, CreateBookingDto, BookingStatus } from "@/types";

/**
 * Payload for `POST /api/bookings/sync` — creates a Teams-enabled Microsoft
 * Graph calendar event and mirrors it as a booking in our database.
 * The Next.js API proxy (`/api/[...path]/route.ts`) automatically injects the
 * Azure AD `Authorization: Bearer` header from the active NextAuth session.
 */
export interface CreateSyncedBookingDto {
  /** Event/meeting title shown in Teams & Outlook. */
  subject: string;
  /** ISO-8601 with UTC offset (e.g. from `Date.toISOString()`). */
  startTime: string;
  endTime: string;
  /** Exchange resource-mailbox address of the room (e.g. "room101@contoso.com"). */
  roomEmail: string;
  /** List of attendee email addresses (optional, max 50). */
  attendees: string[];
  attendeesNumber?: number;
  /** Whether teabreak was requested for the booking */
  isTeabreakRequested?: boolean;
  requiresTeabreak?: boolean;
  confirmLunchMeeting?: boolean;
}

// ─── Fetcher ──────────────────────────────────────────────────────────────────
// Surfaces the API's `{ error }` body as the thrown message so callers can toast it.
async function jsonFetcher<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || "Không tải được dữ liệu");
  }
  return res.json() as Promise<T>;
}

async function sendJson<T>(url: string, method: string, payload: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error((body as { error?: string } | null)?.error || "Thao tác thất bại");
  return body as T;
}

// ─── Key builders ─────────────────────────────────────────────────────────────
export interface RoomFilters {
  minCapacity?: number;
  roomType?: "Normal" | "VIP";
  amenities?: string[];
}

export function roomsKey(filters?: RoomFilters): string {
  const p = new URLSearchParams();
  if (filters?.minCapacity) p.set("minCapacity", String(filters.minCapacity));
  if (filters?.roomType) p.set("roomType", filters.roomType);
  if (filters?.amenities?.length) p.set("amenities", filters.amenities.join(","));
  const qs = p.toString();
  return qs ? `/api/rooms?${qs}` : "/api/rooms";
}

export function bookingsKey(from: string, to: string, roomId?: string): string {
  const p = new URLSearchParams({ from, to });
  if (roomId) p.set("roomId", roomId);
  return `/api/bookings?${p.toString()}`;
}

/** Local-day [00:00, 24:00) window as ISO strings for a given local date. */
export function dayRange(date: Date): { from: string; to: string } {
  const from = new Date(date);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 1);
  return { from: from.toISOString(), to: to.toISOString() };
}

// Revalidate every mounted /api/bookings query (any date/room) after a write.
function revalidateAllBookings() {
  return globalMutate((key: unknown) => typeof key === "string" && key.startsWith("/api/bookings"), undefined, {
    revalidate: true,
  });
}

// ─── Hooks ────────────────────────────────────────────────────────────────────

/** Fetch the room catalog (optionally filtered). */
export function useRooms(filters?: RoomFilters) {
  const { data, error, isLoading, mutate } = useSWR<{ data: Room[] }>(roomsKey(filters), jsonFetcher, {
    revalidateOnFocus: false,
  });
  return { rooms: data?.data ?? [], isLoading, error: error as Error | undefined, mutate };
}

/**
 * Fetch bookings for an arbitrary [fromISO, toISO) window (Day / Week / Month)
 * and expose mutations that revalidate the calendar via SWR `mutate`.
 * SWR re-fetches automatically whenever the range key changes (tab switch / nav).
 */
export function useBookings(fromISO: string, toISO: string, roomId?: string) {
  const key = bookingsKey(fromISO, toISO, roomId);

  const { data, error, isLoading, isValidating, mutate } = useSWR<{ data: Booking[] }>(key, jsonFetcher, {
    revalidateOnFocus: true,
    keepPreviousData: true,
    // Near real-time: pick up other users' bookings without a manual reload.
    refreshInterval: 30_000,
  });

  const createBooking = useCallback(
    async (dto: CreateBookingDto): Promise<Booking> => {
      const booking = await sendJson<Booking>("/api/bookings", "POST", dto);
      await mutate();
      await revalidateAllBookings();
      return booking;
    },
    [mutate],
  );

  /**
   * Create a Teams-enabled booking via Microsoft Graph (`POST /api/bookings/sync`).
   * The API proxy injects the user's Azure AD access token automatically.
   * Throws if the user's Azure AD token is absent/expired (non-SSO login)
   * or if the room's Exchange email is not configured.
   */
  const createSyncedBooking = useCallback(
    async (dto: CreateSyncedBookingDto): Promise<Booking> => {
      const booking = await sendJson<Booking>("/api/bookings/sync", "POST", dto);
      await mutate();
      await revalidateAllBookings();
      return booking;
    },
    [mutate],
  );

  const updateBookingStatus = useCallback(
    async (
      id: string,
      status: Extract<BookingStatus, "APPROVED" | "REJECTED" | "CANCELLED">,
      reason?: string,
    ): Promise<Booking> => {
      const payload: { status: typeof status; reason?: string } = { status };
      if (reason !== undefined) {
        payload.reason = reason;
      }
      const booking = await sendJson<Booking>(`/api/bookings/${id}/status`, "PATCH", payload);
      await mutate();
      await revalidateAllBookings();
      return booking;
    },
    [mutate],
  );

  return {
    bookings: data?.data ?? [],
    isLoading,
    isValidating,
    error: error as Error | undefined,
    mutate,
    createBooking,
    createSyncedBooking,
    updateBookingStatus,
  };
}

/** Convenience wrapper: a single local day. */
export function useRoomBookings(date: Date, roomId?: string) {
  const { from, to } = dayRange(date);
  return useBookings(from, to, roomId);
}
