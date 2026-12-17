/**
 * GỘP NHÂN VIÊN MẮT BÃO NHẬP TAY VÀO ĐÚNG NGƯỜI TRÊN WORKDAY (Thy 05/10/2026).
 *
 *   pnpm --filter @ctd/api db:merge-matbao-to-workday              # chạy thử, xuất CSV
 *   pnpm --filter @ctd/api db:merge-matbao-to-workday -- --apply   # gộp thật
 *
 * Chính sách mới: Mắt Bão nhận định mức GIỐNG CTD / UNC (có sổ tay, mốc thử việc / chính thức theo
 * HỢP ĐỒNG) ⇒ không cần khối riêng nữa. Phần lớn người Mắt Bão đã có trên Workday (loại "CTD
 * Partner" hoặc đã thành "Regular"), nằm đúng công trường ⇒ thư ký công trường thấy họ, định mức
 * tính như mọi người. Danh sách nhập tay (uniform_external_employees, từ file Excel HC) chỉ còn giữ
 * người KHÔNG có trên Workday.
 *
 * Ghép (giống db:import-uniform-legacy, trên dữ liệu đã nạp bằng db:sync-workday-employees):
 *   1. CHẮC   trùng họ tên + một trong các ngày Workday (vào làm, vào làm gốc, thâm niên, hết thử
 *             việc) lệch ≤ 7 ngày so với ngày vào làm trong file, đúng MỘT người
 *   2. TÊN    trùng họ tên DUY NHẤT trên Workday, ngày lệch ≤ 1 năm (hoặc file không có ngày)
 * Còn lại (trùng tên nhiều người, ngày lệch xa, không có trên Workday) ⇒ CSV cho HC xác nhận.
 *
 * Gộp = chuyển mọi dòng cấp phát / size / điều chỉnh / MSNV cũ từ "MB:<id>" sang "PA:<mã Workday>",
 * MSNV trên dòng cấp phát = mã Workday, mã Mắt Bão (S…/MB…) lưu làm MSNV cũ. Hồ sơ nhập tay KHÔNG
 * xoá — đánh dấu ngừng dùng kèm ghi chú "đã gộp vào EE…" để tra lại.
 */
import "dotenv/config";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { PrismaClient } from "@prisma/client";
import { NO_CODE_PREFIX } from "../src/lib/uniform-constants";

const prisma = new PrismaClient();
const APPLY = process.argv.includes("--apply");
const MERGE_NOTE = "[Gộp vào Workday]";
const DAY = 86_400_000;
const nameKey = (v: unknown) => String(v ?? "").normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
const toDay = (s: string | null | undefined) => (s ? Date.parse(`${s.slice(0, 10)}T00:00:00Z`) : null);

async function main() {
  const wdFile = join(tmpdir(), "workday-workers.json");
  const wdDates = new Map<string, number[]>();
  if (existsSync(wdFile)) {
    for (const w of JSON.parse(readFileSync(wdFile, "utf8")) as Array<Record<string, string | null>>) {
      wdDates.set(String(w.id), [w.hireDate, w.originalHireDate, w.continuousServiceDate, w.probationEnd].map(toDay).filter((x): x is number => x !== null));
    }
  }
  const workday = await prisma.assetEmployee.findMany({
    where: { code: { startsWith: "EE" } },
    select: { id: true, name: true, dateEmployment: true, officialDate: true },
  });
  const byName = new Map<string, { id: string; dates: number[] }[]>();
  for (const e of workday) {
    const dates = [e.dateEmployment?.getTime(), e.officialDate?.getTime(), ...(wdDates.get(e.id) ?? [])].filter((x): x is number => !!x);
    byName.set(nameKey(e.name), [...(byName.get(nameKey(e.name)) ?? []), { id: e.id, dates }]);
  }

  const externals = await prisma.uniformExternalEmployee.findMany({
    where: { NOT: { note: { startsWith: MERGE_NOTE } } },
    select: { id: true, code: true, fullName: true, hireDate: true, orgName: true },
  });
  type Plan = { extId: string; extCode: string; name: string; wdId: string; method: "CHẮC" | "TÊN" };
  const plans: Plan[] = [];
  const review: string[][] = [];
  for (const x of externals) {
    const list = byName.get(nameKey(x.fullName)) ?? [];
    const h = x.hireDate?.getTime() ?? null;
    const near = (w: { dates: number[] }, days: number) => h !== null && w.dates.some((d) => Math.abs(d - h) <= days * DAY);
    const strong = list.filter((w) => near(w, 7));
    if (strong.length === 1) { plans.push({ extId: x.id, extCode: x.code, name: x.fullName, wdId: strong[0].id, method: "CHẮC" }); continue; }
    if (list.length === 1 && (h === null || near(list[0], 365))) { plans.push({ extId: x.id, extCode: x.code, name: x.fullName, wdId: list[0].id, method: "TÊN" }); continue; }
    const reason = list.length === 0 ? "Không có trên Workday" : list.length > 1 ? `Trùng tên ${list.length} người trên Workday` : "Trùng tên 1 người nhưng ngày vào làm lệch quá 1 năm";
    review.push([x.code, x.fullName, x.orgName ?? "", x.hireDate?.toISOString().slice(0, 10) ?? "", reason, list.map((w) => w.id).join(" ")]);
  }

  // Hai hồ sơ Mắt Bão cùng ghép vào MỘT người Workday (vd ghi trùng ở hai file) — vẫn gộp, nhưng báo.
  const perTarget = new Map<string, number>();
  for (const p of plans) perTarget.set(p.wdId, (perTarget.get(p.wdId) ?? 0) + 1);

  const csvPath = join(tmpdir(), "matbao-merge-review.csv");
  const csv = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  writeFileSync(
    csvPath,
    "﻿" + [["Mã Mắt Bão", "Họ tên", "Nơi làm (file)", "Ngày vào làm (file)", "Vấn đề", "Ứng viên Workday"], ...review].map((r) => r.map(csv).join(",")).join("\r\n"),
    "utf8",
  );
  console.log(`  Mắt Bão nhập tay: ${externals.length}`);
  console.log(`  Gộp chắc (tên + ngày ±7)   : ${plans.filter((p) => p.method === "CHẮC").length}`);
  console.log(`  Gộp theo tên duy nhất      : ${plans.filter((p) => p.method === "TÊN").length}`);
  console.log(`  Hai hồ sơ → cùng 1 người   : ${[...perTarget.values()].filter((n) => n > 1).length}`);
  console.log(`  Chờ HC xác nhận / giữ nguyên: ${review.length}  → ${csvPath}`);
  if (!APPLY) { console.log("  (Chạy thử — thêm --apply để gộp.)"); return; }

  let moved = 0;
  for (const p of plans) {
    const from = `MB:${p.extId}`;
    const to = `PA:${p.wdId}`;
    await prisma.$transaction(async (tx) => {
      await tx.uniformRequestLine.updateMany({ where: { employeeKey: from }, data: { employeeKey: to, employeeCode: p.wdId } });
      await tx.uniformEntitlementAdjustment.updateMany({ where: { employeeKey: from }, data: { employeeKey: to } });
      // Size: người Workday đã có size món đó thì giữ size của họ, bỏ bản Mắt Bão.
      for (const sz of await tx.employeeUniformSize.findMany({ where: { employeeKey: from } })) {
        const has = await tx.employeeUniformSize.findUnique({ where: { employeeKey_itemId: { employeeKey: to, itemId: sz.itemId } } });
        if (has) await tx.employeeUniformSize.delete({ where: { id: sz.id } });
        else await tx.employeeUniformSize.update({ where: { id: sz.id }, data: { employeeKey: to } });
      }
      await tx.uniformEmployeeAlias.updateMany({ where: { employeeKey: from }, data: { employeeKey: to } });
      // Mã Mắt Bão (S00959 / MB03032) = MSNV cũ của người này.
      if (!p.extCode.startsWith(NO_CODE_PREFIX)) {
        const exists = await tx.uniformEmployeeAlias.findFirst({ where: { aliasCode: p.extCode } });
        if (!exists) {
          await tx.uniformEmployeeAlias.create({
            data: { aliasCode: p.extCode, employeeKey: to, source: "MAT_BAO", matchMethod: p.method === "CHẮC" ? "NAME_DATE" : "NAME", note: `${MERGE_NOTE} Mắt Bão → ${p.wdId}` },
          });
        }
      }
      await tx.uniformExternalEmployee.update({
        where: { id: p.extId },
        data: { isActive: false, note: `${MERGE_NOTE} ${p.wdId} (${p.method === "CHẮC" ? "tên + ngày vào làm" : "trùng tên duy nhất"}) — ${new Date().toISOString().slice(0, 10)}` },
      });
    });
    moved++;
  }
  console.log(`  ✓ đã gộp ${moved} người Mắt Bão vào hồ sơ Workday`);
}

main()
  .catch((e) => {
    console.error("❌", e.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
