export const BUSINESS_TRIP_PERMISSIONS = {
  APPROVER_L1: "BT_APPROVER_L1",
  APPROVER_L2: "BT_APPROVER_L2",
  APPROVER_L3: "BT_APPROVER_L3",
  /** [LEGACY_COMPAT] Duyệt đơn cũ bị lệch currentStep. */
  APPROVER_LEGACY_STEP: "BT_APPROVER_LEGACY_STEP",
  FULFILLMENT: "BT_FULFILLMENT",
  CHANGE_REVIEWER: "BT_CHANGE_REVIEWER",
  ANALYTICS_VIEWER: "BT_ANALYTICS_VIEWER",
  EXPORTER: "BT_EXPORTER",
  /** Thao tác vận hành: tạo Change Request / cập nhật Phiếu công tác hộ, xem chi phí mọi đơn. */
  OPERATOR: "BT_OPERATOR",
  /** Duyệt quyết toán công tác phí. */
  EXPENSE_REVIEWER: "BT_EXPENSE_REVIEWER",
  SUPER_ADMIN: "BT_SUPER_ADMIN",
} as const;

export type BusinessTripPermission =
  (typeof BUSINESS_TRIP_PERMISSIONS)[keyof typeof BUSINESS_TRIP_PERMISSIONS];

export const BUSINESS_TRIP_PERMISSION_CATALOG = new Set<BusinessTripPermission>(
  Object.values(BUSINESS_TRIP_PERMISSIONS)
);
