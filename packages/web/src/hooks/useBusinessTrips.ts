"use client";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import type {
  BusinessTripRequest,
  OfficialHouse,
  BtBudgetPolicy,
} from "@/types/business-trip";

export interface PaginatedBusinessTrips {
  data: BusinessTripRequest[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface UseBusinessTripsOptions {
  page?: number;
  limit?: number;
  status?: string;
  departmentId?: string;
  departureRegion?: string;
  administrativeRegion?: string;
  service?: "FLIGHT" | "STAY" | "";
  search?: string;
  from?: string;
  to?: string;
  tab?: "all" | "my_requests" | "pending_approvals" | "admin_queue";
  refreshInterval?: number;
}

export function useBusinessTrips(opts: UseBusinessTripsOptions = {}) {
  const params = new URLSearchParams();
  if (opts.page) params.set("page", String(opts.page));
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.status) params.set("status", opts.status);
  if (opts.departmentId) params.set("departmentId", opts.departmentId);
  if (opts.departureRegion) params.set("departureRegion", opts.departureRegion);
  if (opts.administrativeRegion) params.set("administrativeRegion", opts.administrativeRegion);
  if (opts.service) params.set("service", opts.service);
  if (opts.search) params.set("search", opts.search);
  if (opts.from) params.set("from", opts.from);
  if (opts.to) params.set("to", opts.to);
  if (opts.tab) params.set("tab", opts.tab);

  const key = `/api/business-trips?${params.toString()}`;
  const refreshInterval = opts.refreshInterval ?? 60_000;

  const { data, error, isLoading, mutate } = useSWR<PaginatedBusinessTrips>(key, fetcher, {
    refreshInterval,
    revalidateOnFocus: true,
    dedupingInterval: 5_000,
  });

  return {
    trips: data?.data ?? [],
    meta: data?.meta ?? { total: 0, page: 1, limit: 20, totalPages: 1 },
    error,
    isLoading,
    mutate,
  };
}

export function useBusinessTrip(id: string | null | undefined) {
  const key = id ? `/api/business-trips/${id}` : null;
  const { data, error, isLoading, mutate } = useSWR<{ data: BusinessTripRequest }>(key, fetcher, {
    revalidateOnFocus: true,
  });

  return {
    trip: data?.data ?? null,
    error,
    isLoading,
    mutate,
  };
}

export function useBusinessTripTrack(id: string | null | undefined) {
  const key = id ? `/api/business-trips/track/${id}` : null;
  const { data, error, isLoading, mutate } = useSWR<{ data: BusinessTripRequest }>(key, fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 10_000,
  });

  return {
    trip: data?.data ?? null,
    error,
    isLoading,
    mutate,
  };
}

export function useOfficialHouses() {
  const { data, error, isLoading } = useSWR<{ data: OfficialHouse[] }>(
    "/api/business-trips/master/official-houses",
    fetcher,
    {
      revalidateOnFocus: false,
      dedupingInterval: 60_000,
    }
  );

  return {
    officialHouses: data?.data ?? [],
    error,
    isLoading,
  };
}

export function useBudgetPolicies() {
  const { data, error, isLoading } = useSWR<{ data: BtBudgetPolicy[] }>(
    "/api/business-trips/master/budget-policies",
    fetcher,
    {
      revalidateOnFocus: false,
      revalidateIfStale: false,
      dedupingInterval: 300_000,
    }
  );

  return {
    budgetPolicies: data?.data ?? [],
    error,
    isLoading,
  };
}
