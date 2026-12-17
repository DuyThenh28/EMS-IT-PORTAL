import { AppError } from "./app-error";

// All valid statuses including approval states
export const STATUS_VALUES = [
  "PENDING_APPROVAL",
  "OPEN",
  "IN_PROGRESS",
  "ON_HOLD",
  "RESOLVED",
  "CLOSED",
  "REJECTED",
  "CANCELLED",
] as const;

export type RequestStatus = (typeof STATUS_VALUES)[number];

const VALID_TRANSITIONS: Record<string, string[]> = {
  PENDING_APPROVAL: ["OPEN", "REJECTED", "CANCELLED"],
  OPEN:             ["PENDING_APPROVAL", "IN_PROGRESS", "REJECTED", "CANCELLED"],
  IN_PROGRESS:      ["ON_HOLD", "RESOLVED", "PENDING_APPROVAL", "CANCELLED"],
  ON_HOLD:          ["IN_PROGRESS", "CANCELLED"],
  RESOLVED:         ["CLOSED"],
  CLOSED:           [],
  REJECTED:         [],
  CANCELLED:        [],
};

export function validateTransition(from: string, to: string): void {
  const allowed = VALID_TRANSITIONS[from];
  if (!allowed) throw new AppError(`Unknown status: ${from}`, 400);
  if (!allowed.includes(to)) {
    throw new AppError(`Không thể chuyển trạng thái từ ${from} → ${to}`, 400);
  }
}

export function isTerminal(status: string): boolean {
  return status === "CLOSED" || status === "REJECTED" || status === "CANCELLED";
}
