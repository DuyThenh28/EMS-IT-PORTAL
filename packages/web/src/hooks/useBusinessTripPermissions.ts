"use client";

import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";

export const BUSINESS_TRIP_PERMISSION_KEYS = {
  APPROVER_L1: "BT_APPROVER_L1",
  APPROVER_L2: "BT_APPROVER_L2",
  APPROVER_L3: "BT_APPROVER_L3",
  FULFILLMENT: "BT_FULFILLMENT",
  CHANGE_REVIEWER: "BT_CHANGE_REVIEWER",
  ANALYTICS_VIEWER: "BT_ANALYTICS_VIEWER",
  EXPORTER: "BT_EXPORTER",
  OPERATOR: "BT_OPERATOR",
  EXPENSE_REVIEWER: "BT_EXPENSE_REVIEWER",
  SUPER_ADMIN: "BT_SUPER_ADMIN",
} as const;

export type BusinessTripPermission =
  (typeof BUSINESS_TRIP_PERMISSION_KEYS)[keyof typeof BUSINESS_TRIP_PERMISSION_KEYS];

interface BusinessTripPermissionsResponse {
  permissions: string[];
  isSuperAdmin: boolean;
}

export function useBusinessTripPermissions() {
  const { data, error, isLoading, mutate } = useSWR<BusinessTripPermissionsResponse>(
    "/api/business-trips/me/permissions",
    fetcher,
    { revalidateOnFocus: true, dedupingInterval: 30_000 }
  );
  const permissions = new Set(data?.permissions ?? []);
  const hasPermission = (permission: BusinessTripPermission | string) =>
    data?.isSuperAdmin === true || permissions.has(permission);

  return { permissions, hasPermission, isSuperAdmin: data?.isSuperAdmin === true, error, isLoading, mutate };
}
