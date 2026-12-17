import type { UniformPolicy } from "@/types/uniform";

/** Nhãn trạng thái phiên bản định mức theo thời gian thực (không chỉ theo cột status). */
export function policyState(p: UniformPolicy): { label: string; tone: string } {
  if (p.status === "DRAFT") return { label: "Bản nháp", tone: "bg-amber-50 text-amber-800 ring-amber-200" };
  if (p.status === "ARCHIVED") return { label: "Đã lưu trữ", tone: "bg-app text-muted ring-border" };
  const now = Date.now();
  if (p.effectiveTo && new Date(p.effectiveTo).getTime() < now) return { label: "Đã hết hiệu lực", tone: "bg-app text-muted ring-border" };
  if (new Date(p.effectiveFrom).getTime() > now) return { label: "Sắp áp dụng", tone: "bg-sky-50 text-sky-700 ring-sky-200" };
  return { label: "Đang áp dụng", tone: "bg-emerald-50 text-emerald-700 ring-emerald-200" };
}
