"use client";
import useSWR, { mutate as globalMutate } from "swr";
import { fetcher } from "@/lib/fetcher";
import type { Request } from "@/types";

export interface PaginatedRequests {
  data: Request[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  counts?: { all: number; mine: number; unassigned: number; sla: number };
}

interface UseRequestsOptions {
  status?: string;
  category?: string;
  priority?: string;
  assignedToMe?: boolean;
  unassigned?: boolean;
  slaBreached?: boolean;
  departmentId?: string;
  search?: string;
  page?: number;
  limit?: number;
  refreshInterval?: number;
}

export function useRequests(opts: UseRequestsOptions = {}) {
  const params = new URLSearchParams();
  if (opts.status) params.set("status", opts.status);
  if (opts.category) params.set("category", opts.category);
  if (opts.priority) params.set("priority", opts.priority);
  if (opts.assignedToMe) params.set("assignedToMe", "1");
  if (opts.unassigned) params.set("unassigned", "1");
  if (opts.slaBreached) params.set("slaBreached", "1");
  if (opts.departmentId) params.set("departmentId", opts.departmentId);
  if (opts.search) params.set("search", opts.search);
  if (opts.page) params.set("page", String(opts.page));
  if (opts.limit) params.set("limit", String(opts.limit));

  const key = `/api/requests?${params.toString()}`;
  const refreshInterval = opts.refreshInterval ?? 60_000;
  const { data, error, isLoading, mutate } = useSWR<PaginatedRequests>(key, fetcher, {
    refreshInterval,
    revalidateOnFocus: true,
    onError: (err) => console.error("[useRequests]", err),
    shouldRetryOnError: (err) => err?.status !== 401 && err?.status !== 403,
  });

  return {
    requests: data?.data ?? [],
    total: data?.total ?? 0,
    totalPages: data?.totalPages ?? 1,
    page: data?.page ?? 1,
    counts: data?.counts ?? { all: 0, mine: 0, unassigned: 0, sla: 0 },
    error,
    isLoading,
    mutate,
  };
}

export function useRequest(id: string | null) {
  const { data, error, isLoading, mutate } = useSWR<Request>(
    id ? `/api/requests/${id}` : null,
    fetcher,
    {
      onError: (err) => console.error("[useRequest]", err),
      shouldRetryOnError: (err) => err?.status !== 401 && err?.status !== 403,
    }
  );
  return { request: data, error, isLoading, mutate };
}

export async function refreshRequests() {
  await globalMutate(
    (key: string) => typeof key === "string" && key.startsWith("/api/requests")
  );
}
