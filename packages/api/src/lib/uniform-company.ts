/**
 * CÔNG TY của nhân viên — HC xem riêng CTD / UNC (Thy 13/10/2026: trang HC lẫn lộn hai bên).
 *
 * Suy từ hồ sơ Workday, không nhập thêm:
 *   · businessUnit UNC / BU-UNC ⇒ UNC; CTD ⇒ CTD
 *   · COVESTCONS có email @coteccons.vn ⇒ gộp CTD (HC chốt 13/10/2026); không có ⇒ không thuộc bên nào
 *   · thiếu businessUnit ⇒ theo tiền tố tên đơn vị "CTD|…" / "UNC|…"
 * Kho dùng chung hai bên ⇒ bộ lọc này không áp cho kho.
 */
import type { Request } from "express";
import { prisma } from "./prisma";
import { AppError } from "./app-error";

export const COMPANIES = ["CTD", "UNC"] as const;
export type Company = (typeof COMPANIES)[number];

export function companyOf(e: { businessUnit: string | null; businessEmail: string | null; department: string | null }): Company | null {
  const bu = (e.businessUnit ?? "").trim().toUpperCase();
  if (bu === "UNC" || bu === "BU-UNC") return "UNC";
  if (bu === "CTD") return "CTD";
  if (bu === "COVESTCONS") return /@coteccons\.vn$/i.test(e.businessEmail ?? "") ? "CTD" : null;
  const prefix = (e.department ?? "").split("|")[0].trim().toUpperCase();
  return prefix === "CTD" || prefix === "UNC" ? prefix : null;
}

/** ?company=CTD|UNC — trống = cả hai. */
export function parseCompany(req: Request): Company | null {
  const v = String(req.query.company ?? "").trim().toUpperCase();
  if (!v) return null;
  if (!(COMPANIES as readonly string[]).includes(v)) throw new AppError("Công ty không hợp lệ (CTD / UNC)", 400);
  return v as Company;
}

// Danh sách khoá nhân viên theo công ty — đọc ~5.000 hồ sơ, giữ 5 phút (đồng bộ Workday chạy 1 lần/ngày).
const TTL_MS = 5 * 60 * 1000;
let cache: { at: number; byCompany: Map<Company, Set<string>> } | null = null;

async function load(): Promise<Map<Company, Set<string>>> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.byCompany;
  const rows = await prisma.assetEmployee.findMany({ select: { id: true, businessUnit: true, businessEmail: true, department: true } });
  const byCompany = new Map<Company, Set<string>>(COMPANIES.map((c) => [c, new Set<string>()]));
  for (const r of rows) {
    const c = companyOf(r);
    if (c) byCompany.get(c)!.add(`PA:${r.id}`);
  }
  cache = { at: Date.now(), byCompany };
  return byCompany;
}

/** Khoá "PA:<id>" của mọi nhân viên thuộc công ty (cả người đã nghỉ — để lịch sử vẫn lọc đúng). */
export async function companyEmployeeKeys(company: Company): Promise<Set<string>> {
  return (await load()).get(company)!;
}

/** Giao phạm vi người xem (null = tất cả) với công ty (null = cả hai). */
export async function intersectCompany(keys: string[] | null, company: Company | null): Promise<string[] | null> {
  if (!company) return keys;
  const set = await companyEmployeeKeys(company);
  return keys ? keys.filter((k) => set.has(k)) : [...set];
}
