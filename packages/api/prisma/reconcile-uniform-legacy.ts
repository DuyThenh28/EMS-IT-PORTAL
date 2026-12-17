/**
 * ĐỐI CHIẾU MÃ NHÂN VIÊN MỚI cho người đã nhập từ file Excel HC (BR-81 → BR-83).
 *
 *   pnpm --filter @ctd/api db:fetch-workday-workers                 # tải danh sách Workday
 *   pnpm --filter @ctd/api db:reconcile-uniform-legacy              # chạy thử, xuất CSV
 *   pnpm --filter @ctd/api db:reconcile-uniform-legacy -- --apply   # gộp thật
 *
 * Nguồn người thật: file <tmp>/workday-workers.json (db:fetch-workday-workers) —
 * hoặc `--workday <đường dẫn>`. Người cần đối chiếu là người import-uniform-legacy.ts
 * tạo ra:
 *   · Unicons tạm trong asset_employees: id = mã file HC (đơn vị LEGACY-ORG-…) hoặc CCN-…
 *   · Mắt Bão trong uniform_external_employees do script nhập tạo (note có dấu nhập)
 *
 * Thứ tự ghép (Workday UAT chỉ có mã mới EE…, không có mã cũ):
 *   1. MÃ          mã trong file HC = Employee_ID trên Workday
 *   2. TÊN + NGÀY  trùng họ tên và đúng ngày vào làm, chỉ MỘT người
 *   3. TÊN + NGÀY GẦN  trùng họ tên, ngày vào làm lệch ≤ 7 ngày, chỉ MỘT người
 * Còn lại (chỉ trùng tên, ngày lệch xa) ⇒ GỢI Ý trong CSV cho HC xác nhận, không tự gộp.
 *
 * Gộp:
 *   · Unicons: tạo/cập nhật hồ sơ thật id = mã Workday (họ tên, giới tính, ngày vào làm,
 *     ngày chính thức = hết thử việc, ngày nghỉ, công ty), chuyển mọi dòng cấp phát /
 *     size / điều chỉnh / mã cũ sang khoá đó, MSNV trên dòng cấp phát = mã mới, xoá người tạm.
 *     Hồ sơ PA đã có sẵn cùng id thì chỉ chuyển dữ liệu sang, KHÔNG ghi đè.
 *   · Mắt Bão: vẫn là khối nhập tay (định mức riêng) — chỉ đổi MSNV sang mã Workday,
 *     mã MB… giữ làm MSNV cũ.
 */
import "dotenv/config";
import { createHash } from "crypto";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { PrismaClient } from "@prisma/client";
import { NO_CODE_PREFIX } from "../src/lib/uniform-constants";
import type { WorkdayWorker } from "./fetch-workday-workers";

const prisma = new PrismaClient();
const LEGACY_ORG_PREFIX = "LEGACY-ORG-";
const IMPORT_MARK = "[Nhập từ Excel HC]";
const NEAR_DAYS = 7;
/** Trùng tên DUY NHẤT ở Unicons: chấp nhận ngày vào làm lệch tối đa chừng này ngày. */
const UNIQUE_MAX_DAYS = 365;
/** Company_Reference_ID của Unicons trên Workday. */
const UNC_COMPANY = "CTDGROUP_0002";

const nameKey = (v: unknown) => String(v ?? "").normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
const toDate = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`) : null);
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);
const placeKey = (v: unknown) =>
  String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]/g, "");
/** Cùng công thức với import-uniform-legacy.ts ⇒ cùng người (tên + nơi làm) ra cùng mã giữ chỗ. */
const placeholderOf = (name: string, place: string | null) =>
  NO_CODE_PREFIX + createHash("sha1").update(`${nameKey(name)}|${placeKey(place)}`).digest("hex").slice(0, 8).toUpperCase();

interface Person {
  kind: "PA" | "MB";
  key: string; // PA:<id> | MB:<id>
  rowId: string;
  name: string;
  place: string | null;
  hireDate: Date | null;
  currentCode: string | null;
  oldCodes: string[];
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const wdPath = args[args.indexOf("--workday") + 1] && args.includes("--workday") ? args[args.indexOf("--workday") + 1] : join(tmpdir(), "workday-workers.json");
  if (!existsSync(wdPath)) {
    console.error(`❌ Không thấy ${wdPath} — chạy db:fetch-workday-workers trước.`);
    process.exit(1);
  }
  const workers: WorkdayWorker[] = JSON.parse(readFileSync(wdPath, "utf8"));
  const wdById = new Map(workers.map((w) => [w.id.toUpperCase(), w]));
  const wdByName = new Map<string, WorkdayWorker[]>();
  for (const w of workers) wdByName.set(nameKey(w.name), [...(wdByName.get(nameKey(w.name)) ?? []), w]);

  // ── Người cần đối chiếu ──────────────────────────────────────────────────
  const paStubs = await prisma.assetEmployee.findMany({
    where: { OR: [{ id: { startsWith: NO_CODE_PREFIX } }, { orgStructureId: { startsWith: LEGACY_ORG_PREFIX } }] },
  });
  const mbRows = await prisma.uniformExternalEmployee.findMany({ where: { note: { startsWith: IMPORT_MARK } } });
  const keys = [...paStubs.map((e) => `PA:${e.id}`), ...mbRows.map((e) => `MB:${e.id}`)];
  const aliasOf = new Map<string, string[]>();
  for (const a of await prisma.uniformEmployeeAlias.findMany({ where: { employeeKey: { in: keys } } })) {
    aliasOf.set(a.employeeKey, [...(aliasOf.get(a.employeeKey) ?? []), a.aliasCode]);
  }
  const people: Person[] = [
    ...paStubs.map((e) => ({
      kind: "PA" as const, key: `PA:${e.id}`, rowId: e.id, name: e.name, place: e.department, hireDate: e.dateEmployment,
      currentCode: e.id.startsWith(NO_CODE_PREFIX) ? null : e.id, oldCodes: aliasOf.get(`PA:${e.id}`) ?? [],
    })),
    ...mbRows.map((e) => ({
      kind: "MB" as const, key: `MB:${e.id}`, rowId: e.id, name: e.fullName, place: e.orgName, hireDate: e.hireDate,
      currentCode: e.code.startsWith(NO_CODE_PREFIX) ? null : e.code, oldCodes: aliasOf.get(`MB:${e.id}`) ?? [],
    })),
  ];
  // Đã mang mã Workday từ lần chạy trước (Unicons: id = mã Workday; Mắt Bão: code = mã Workday) ⇒ bỏ qua.
  const enriched = new Set(paStubs.filter((e) => e.jobTitle !== null || e.officialDate !== null).map((e) => e.id));
  const pending = people.filter((p) => {
    const w = p.currentCode ? wdById.get(p.currentCode.toUpperCase()) : undefined;
    if (!w) return true;
    return p.kind === "PA" && !enriched.has(p.rowId); // đúng mã nhưng chưa lấy thông tin Workday
  });

  // Ai đang mang sẵn mã Workday nào (hồ sơ đã ghép ở lần trước) — để nhận ra HC ghi
  // MỘT người hai lần (vd Đặng Hồng Lực: dòng Unicons + dòng Mắt Bão MB03581).
  const owner = new Map<string, { key: string; name: string }>();
  for (const e of await prisma.assetEmployee.findMany({ where: { id: { in: workers.map((w) => w.id) } }, select: { id: true, name: true } })) {
    owner.set(e.id, { key: `PA:${e.id}`, name: e.name });
  }
  for (const e of await prisma.uniformExternalEmployee.findMany({ where: { code: { in: workers.map((w) => w.id) } }, select: { id: true, code: true, fullName: true } })) {
    owner.set(e.code, { key: `MB:${e.id}`, name: e.fullName });
  }
  // Ngày các đợt cấp theo phiếu OM của Coteccons (CTD…) — người nhận lúc đó đã thuộc Coteccons.
  const ctdIssueDates = new Map<string, string[]>();
  for (const i of await prisma.uniformIssue.findMany({
    where: { omCode: { startsWith: "CTD" }, requestLine: { employeeKey: { in: pending.map((x) => x.key) } } },
    select: { issuedAt: true, deliveryDate: true, requestLine: { select: { employeeKey: true } } },
  })) {
    const k = i.requestLine.employeeKey;
    ctdIssueDates.set(k, [...(ctdIssueDates.get(k) ?? []), day(i.deliveryDate ?? i.issuedAt)]);
  }
  /** Mọi ngày vào làm của người Workday: hiện tại, ĐẦU TIÊN (giữ khi chuyển công ty / tuyển lại), thâm niên. */
  const datesOf = (x: WorkdayWorker) => [x.hireDate, x.originalHireDate, x.continuousServiceDate].filter((d): d is string => !!d);
  const closest = (x: WorkdayWorker, hire: string) => Math.min(...datesOf(x).map((d) => daysApart(d, hire)), Infinity);
  const firstDay = (x: WorkdayWorker) => datesOf(x).sort()[0] ?? null;

  // ── Ghép ─────────────────────────────────────────────────────────────────
  type Result = { p: Person; w: WorkdayWorker | null; method: string; hint: string; mergeInto?: string };
  const results: Result[] = [];
  const taken = new Map<string, Person>();
  for (const p of pending) {
    const codes = [...new Set([p.currentCode, ...p.oldCodes].filter((c): c is string => !!c))];
    let w = codes.map((c) => wdById.get(c.toUpperCase())).find(Boolean) ?? null;
    let method = w ? "MÃ" : "";
    const sameName = wdByName.get(nameKey(p.name)) ?? [];
    // Thy 02/10/2026: file HC là TOÀN BỘ người làm cho Unicons (kể cả Mắt Bão — hợp đồng
    // Mắt Bão, làm ở Unicons; phiếu OM UNC…) ⇒ ghép theo tên chỉ nhận người thuộc công
    // ty Unicons trên Workday. Trùng tên với người Coteccons KHÔNG tự ghép (vd Nguyễn
    // Khánh Duy: EE25002140 Unicons đúng, EE25002291 Coteccons là người khác).
    const uncSame = sameName.filter((x) => x.companyId === UNC_COMPANY);
    const hire = day(p.hireDate);
    if (!w && hire) {
      const exact = uncSame.filter((x) => closest(x, hire) === 0);
      if (exact.length === 1) { w = exact[0]; method = "TÊN + NGÀY VÀO LÀM"; }
      else if (exact.length === 0) {
        const near = uncSame.filter((x) => closest(x, hire) <= NEAR_DAYS);
        if (near.length === 1) { w = near[0]; method = `TÊN + NGÀY GẦN (≤${NEAR_DAYS} ngày)`; }
      }
    }
    // Chỉ MỘT người Unicons trùng họ tên ⇒ là người đó, dù ngày vào làm trong file HC lệch
    // (HC hay ghi ngày về công trường). Lệch quá 1 năm thì nhiều khả năng là người khác
    // trùng tên (vd file 2025 · Workday Project Director từ 2013) ⇒ để HC xác nhận.
    if (!w && uncSame.length === 1 && (!hire || !uncSame[0].hireDate || daysApart(uncSame[0].hireDate, hire) <= UNIQUE_MAX_DAYS)) {
      w = uncSame[0];
      method = "TÊN + DUY NHẤT Ở UNICONS";
    }
    // Người thuộc công ty KHÁC Unicons (Thy 02/10/2026: "có thể là điều động qua bên CTD"):
    // Workday giữ NGÀY VÀO LÀM ĐẦU TIÊN khi chuyển công ty / tuyển lại ⇒ dùng làm bằng chứng.
    //   a. ngày vào làm đầu tiên (hoặc hiện tại / thâm niên) khớp ngày trong file HC ±7 ngày
    //      (vd Lê Văn Trọng MB02987: file 01/04/2025, Workday gốc 01/04/2025, nay ở Coteccons)
    //   b. đợt cấp theo phiếu OM CTD… và lúc cấp người đó đã vào Coteccons, chưa nghỉ
    //      (vd Phan Văn Quang: nhận áo phiếu CTDHCM 20/11/2025, Workday vào Coteccons 05/11/2025)
    // Chỉ nhận khi đúng MỘT ứng viên thoả.
    const otherSame = sameName.filter((x) => x.companyId !== UNC_COMPANY);
    if (!w && hire) {
      const byDate = otherSame.filter((x) => closest(x, hire) <= NEAR_DAYS);
      if (byDate.length === 1) { w = byDate[0]; method = "TÊN + NGÀY VÀO LÀM ĐẦU TIÊN (đã chuyển công ty)"; }
    }
    const ctd = ctdIssueDates.get(p.key) ?? [];
    if (!w && ctd.length && hire) {
      const atIssue = otherSame.filter((x) => {
        const f = firstDay(x);
        // …và vào Coteccons SAU khi bắt đầu làm theo file HC (đến Unicons / Mắt Bão trước,
        // chuyển sang sau). Không có điều kiện này thì gặp người trùng tên đã ở Coteccons từ
        // lâu (vd Lê Văn Trung MB03272 vào 10/2025 ≠ Project Director từ 2015).
        return x.companyId === "CTDGROUP_0001" && !!f && f >= addDays(hire, -NEAR_DAYS) && ctd.some((d) => f <= d && (!x.terminationDate || x.terminationDate >= d));
      });
      if (atIssue.length === 1) { w = atIssue[0]; method = "TÊN + PHIẾU OM CTD (đã ở Coteccons lúc cấp)"; }
    }
    // HC ghi MỘT người hai lần (cùng tên, cùng mã Workday) ⇒ gộp vào hồ sơ đã có.
    const prior = w ? (taken.has(w.id) && taken.get(w.id)!.key !== p.key ? { key: taken.get(w.id)!.key, name: taken.get(w.id)!.name, inRun: true } : owner.has(w.id) && owner.get(w.id)!.key !== p.key ? { ...owner.get(w.id)!, inRun: false } : null) : null;
    if (w && prior) {
      if (nameKey(prior.name) === nameKey(p.name)) {
        const into = prior.inRun ? (taken.get(w.id)!.kind === "PA" ? `PA:${w.id}` : prior.key) : prior.key;
        results.push({ p, w, method: "TRÙNG NGƯỜI — gộp vào hồ sơ đã có", hint: "", mergeInto: into });
      } else {
        results.push({ p, w: null, method: "", hint: `Mã ${w.id} đã ghép cho ${prior.name} — kiểm tra trùng người` });
      }
      continue;
    }
    if (w) taken.set(w.id, p);
    const hint = w
      ? ""
      : sameName.length
        ? `Chỉ trùng tên: ${sameName.slice(0, 5).map((x) => `${x.id} (vào ${x.hireDate ?? "?"}, ${x.company ?? "?"}${x.active ? "" : ", đã nghỉ"})`).join("; ")}`
        : "Không có trên Workday";
    results.push({ p, w, method, hint });
  }

  const matched = results.filter((r) => r.w && !r.mergeInto);
  const merges = results.filter((r) => r.mergeInto);
  const reportPath = join(tmpdir(), "uniform-legacy-reconcile.csv");
  const csv = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  writeFileSync(
    reportPath,
    "﻿" +
      [
        ["Khối", "Họ và tên", "MSNV cũ (file HC)", "Nơi làm (file HC)", "Ngày vào làm (file HC)", "MSNV mới (Workday)", "Tên Workday", "Ngày vào làm Workday", "Công ty Workday", "Đơn vị Workday", "Ghép theo", "Ghi chú"].map(csv).join(","),
        ...results.map((r) =>
          [
            r.p.kind === "MB" ? "Mắt Bão" : "Unicons", r.p.name, r.p.oldCodes.join(", ") || "Chưa cập nhật", r.p.place, day(r.p.hireDate),
            r.w?.id ?? "", r.w?.name ?? "", r.w ? [r.w.hireDate, r.w.originalHireDate && r.w.originalHireDate !== r.w.hireDate ? `đầu tiên ${r.w.originalHireDate}` : null].filter(Boolean).join(" · ") : "", r.w?.company ?? "", r.w?.orgName ?? "", r.method, r.hint,
          ].map(csv).join(","),
        ),
      ].join("\r\n"),
    "utf8",
  );
  const count = (pred: (r: Result) => boolean) => results.filter(pred).length;
  console.log(`
  Workday                   : ${workers.length} người (${wdPath})
  Cần đối chiếu             : ${pending.length}  (Unicons ${count((r) => r.p.kind === "PA")} · Mắt Bão ${count((r) => r.p.kind === "MB")})
  Ghép theo mã              : ${count((r) => r.method === "MÃ")}
  Ghép tên + ngày vào làm   : ${count((r) => r.method === "TÊN + NGÀY VÀO LÀM")}
  Ghép tên + ngày gần       : ${count((r) => r.method.startsWith("TÊN + NGÀY GẦN"))}
  Ghép tên duy nhất Unicons : ${count((r) => r.method === "TÊN + DUY NHẤT Ở UNICONS")}
  Đã chuyển công ty (ngày gốc): ${count((r) => r.method.startsWith("TÊN + NGÀY VÀO LÀM ĐẦU TIÊN"))}
  Phiếu OM CTD              : ${count((r) => r.method.startsWith("TÊN + PHIẾU OM CTD"))}
  HC ghi 1 người 2 lần ⇒ gộp: ${merges.length}
  Chưa ghép — chỉ trùng tên : ${count((r) => !r.w && r.hint.startsWith("Chỉ"))}  ⇒ HC xác nhận
  Chưa ghép — khác          : ${count((r) => !r.w && !r.hint.startsWith("Chỉ"))}
  Báo cáo                   : ${reportPath}`);

  if (!apply) {
    console.log("\n  (Chạy thử — chưa gộp. Thêm --apply để gộp.)");
    return;
  }

  // ── Gộp ──────────────────────────────────────────────────────────────────
  let merged = 0;
  for (const { p, w } of matched) {
    const wd = w!;
    await prisma.$transaction(async (tx) => {
      if (p.kind === "MB") {
        const clash = await tx.uniformExternalEmployee.findUnique({ where: { code: wd.id } });
        if (clash && clash.id !== p.rowId) return; // mã đã thuộc người khác — để HC xem
        await tx.uniformExternalEmployee.update({
          where: { id: p.rowId },
          data: { code: wd.id, gender: wd.gender === "nu" ? "NU" : wd.gender === "nam" ? "NAM" : undefined, endDate: toDate(wd.terminationDate) },
        });
        await tx.uniformRequestLine.updateMany({ where: { employeeKey: p.key }, data: { employeeCode: wd.id } });
        merged++;
        return;
      }
      const stub = paStubs.find((s) => s.id === p.rowId)!;
      const to = `PA:${wd.id}`;
      const existing = await tx.assetEmployee.findUnique({ where: { id: wd.id } });
      // Hồ sơ có sẵn cùng mã mà KHÁC TÊN (vd hồ sơ test seed đặt bừa mã EE…) ⇒ không gộp nhầm người.
      if (existing && existing.id !== stub.id && nameKey(existing.name) !== nameKey(wd.name)) {
        console.log(`  ⚠️ ${wd.id}: hồ sơ có sẵn tên "${existing.name}", Workday là "${wd.name}" — bỏ qua, kiểm tra tay`);
        return;
      }
      if (!existing) {
        await tx.assetEmployee.create({
          data: {
            id: wd.id, code: wd.id, name: wd.name || stub.name, gender: wd.gender ?? stub.gender,
            // Khối VP/Site giữ theo file HC (đơn vị LEGACY-ORG) cho tới khi đồng bộ PA gắn đơn vị thật.
            department: stub.department, orgStructureId: stub.orgStructureId,
            dateEmployment: toDate(wd.hireDate) ?? stub.dateEmployment,
            officialDate: toDate(wd.probationEnd) ?? stub.officialDate,
            dateQuit: toDate(wd.terminationDate),
            businessEmail: wd.email, jobTitle: wd.title,
            businessUnit: wd.companyId === UNC_COMPANY ? "UNC" : "CTD",
          },
        });
      }
      if (to !== p.key) {
        await tx.uniformRequestLine.updateMany({ where: { employeeKey: p.key }, data: { employeeKey: to, employeeCode: wd.id } });
        await tx.uniformEntitlementAdjustment.updateMany({ where: { employeeKey: p.key }, data: { employeeKey: to } });
        for (const s of await tx.employeeUniformSize.findMany({ where: { employeeKey: p.key } })) {
          const has = await tx.employeeUniformSize.findUnique({ where: { employeeKey_itemId: { employeeKey: to, itemId: s.itemId } } });
          if (has) await tx.employeeUniformSize.delete({ where: { id: s.id } });
          else await tx.employeeUniformSize.update({ where: { id: s.id }, data: { employeeKey: to } });
        }
        await tx.uniformEmployeeAlias.updateMany({ where: { employeeKey: p.key }, data: { employeeKey: to, verifiedAt: new Date() } });
        await tx.assetEmployee.delete({ where: { id: stub.id } });
      } else {
        // Mã trong file HC đã là mã Workday ⇒ chính người tạm này là người thật: bổ sung thông tin.
        await tx.assetEmployee.update({
          where: { id: stub.id },
          data: {
            name: wd.name || stub.name, gender: wd.gender ?? stub.gender,
            dateEmployment: toDate(wd.hireDate) ?? stub.dateEmployment,
            officialDate: toDate(wd.probationEnd) ?? stub.officialDate,
            dateQuit: toDate(wd.terminationDate), businessEmail: wd.email ?? stub.businessEmail, jobTitle: wd.title,
            businessUnit: wd.companyId === UNC_COMPANY ? "UNC" : "CTD",
          },
        });
        await tx.uniformRequestLine.updateMany({ where: { employeeKey: p.key }, data: { employeeCode: wd.id } });
      }
      merged++;
    });
  }
  console.log(`\n  ✓ đã đổi sang mã Workday: ${merged} người`);

  // HC ghi MỘT người hai lần ⇒ dồn dòng cấp phát / size / điều chỉnh / mã cũ về hồ sơ
  // đã có, xoá hồ sơ thừa. Lịch sử cấp phát giữ nguyên (khối trên từng dòng là ảnh chụp lúc cấp).
  let folded = 0;
  for (const { p, mergeInto } of merges) {
    const to = mergeInto!;
    if (to === p.key) continue;
    await prisma.$transaction(async (tx) => {
      const target = to.startsWith("PA:")
        ? await tx.assetEmployee.findUnique({ where: { id: to.slice(3) }, select: { code: true, id: true, businessEmail: true } })
        : await tx.uniformExternalEmployee.findUnique({ where: { id: to.slice(3) }, select: { code: true, id: true, email: true } });
      if (!target) return;
      const code = target.code ?? target.id;
      await tx.uniformRequestLine.updateMany({ where: { employeeKey: p.key }, data: { employeeKey: to, employeeCode: code.startsWith(NO_CODE_PREFIX) ? null : code } });
      await tx.uniformEntitlementAdjustment.updateMany({ where: { employeeKey: p.key }, data: { employeeKey: to } });
      for (const s of await tx.employeeUniformSize.findMany({ where: { employeeKey: p.key } })) {
        const has = await tx.employeeUniformSize.findUnique({ where: { employeeKey_itemId: { employeeKey: to, itemId: s.itemId } } });
        if (has) await tx.employeeUniformSize.delete({ where: { id: s.id } });
        else await tx.employeeUniformSize.update({ where: { id: s.id }, data: { employeeKey: to } });
      }
      await tx.uniformEmployeeAlias.updateMany({ where: { employeeKey: p.key }, data: { employeeKey: to, verifiedAt: new Date() } });
      if (p.currentCode && !p.currentCode.startsWith(NO_CODE_PREFIX) && !(await tx.uniformEmployeeAlias.findUnique({ where: { aliasCode: p.currentCode } }))) {
        await tx.uniformEmployeeAlias.create({ data: { aliasCode: p.currentCode, employeeKey: to, source: "HC_EXCEL", matchMethod: "CODE", note: IMPORT_MARK } });
      }
      if (p.kind === "PA") await tx.assetEmployee.delete({ where: { id: p.rowId } });
      else await tx.uniformExternalEmployee.delete({ where: { id: p.rowId } });
    });
    folded++;
  }
  console.log(`  ✓ HC ghi 1 người 2 lần ⇒ đã gộp: ${folded} người`);

  // Bổ sung email / họ tên còn thiếu cho MỌI người đã mang mã Workday (kể cả lần gộp trước).
  const wdIds = workers.map((w) => w.id);
  let filled = 0;
  for (const e of await prisma.assetEmployee.findMany({ where: { id: { in: wdIds } } })) {
    const w = wdById.get(e.id.toUpperCase())!;
    const data: { businessEmail?: string; name?: string } = {};
    if (!e.businessEmail && w.email) data.businessEmail = w.email;
    if (!e.name.trim() && w.name) data.name = w.name;
    if (Object.keys(data).length) {
      await prisma.assetEmployee.update({ where: { id: e.id }, data });
      filled++;
    }
  }
  const extByWd = new Map<string, string>();
  for (const e of await prisma.uniformExternalEmployee.findMany({ where: { code: { in: wdIds } } })) {
    extByWd.set(e.code, e.id);
    const w = wdById.get(e.code.toUpperCase())!;
    // Thiếu ngày vào làm (vd sau khi gộp hai dòng của một người) ⇒ không xác định được nhóm
    // HĐ, engine chặn tính định mức — lấy ngày vào làm đầu tiên trên Workday.
    const data: { email?: string; hireDate?: Date } = {};
    if (!e.email && w.email) data.email = w.email;
    if (!e.hireDate && (w.originalHireDate ?? w.hireDate)) data.hireDate = toDate(w.originalHireDate ?? w.hireDate)!;
    if (Object.keys(data).length) {
      await prisma.uniformExternalEmployee.update({ where: { id: e.id }, data });
      filled++;
    }
  }
  // Dòng cấp phát giữ ảnh chụp email lúc cấp — điền cho dòng còn trống.
  for (const w of workers) {
    if (!w.email) continue;
    const keys = [`PA:${w.id}`, ...(extByWd.has(w.id) ? [`MB:${extByWd.get(w.id)}`] : [])];
    await prisma.uniformRequestLine.updateMany({ where: { employeeKey: { in: keys }, employeeEmail: null }, data: { employeeEmail: w.email } });
  }
  console.log(`  ✓ bổ sung email / họ tên từ Workday: ${filled} người`);

  // ── Thư ký phụ trách: file HC lúc ghi email, lúc chỉ ghi tên ⇒ bổ sung phần còn thiếu ──
  // Tên → email: ưu tiên email đã xuất hiện trong file HC (vd 2 "Nguyễn Hoài Thu" ở Unicons,
  // file có thu.nh@unicons.vn), rồi người DUY NHẤT đang làm ở Unicons. Email → tên: tra thẳng.
  const legacyReqs = await prisma.uniformRequest.findMany({
    where: { source: "LEGACY_IMPORT" },
    select: { id: true, secretaryName: true, secretaryEmail: true },
  });
  const knownEmails = new Set(legacyReqs.map((r) => r.secretaryEmail?.toLowerCase()).filter(Boolean));
  const wdByEmail = new Map(workers.filter((w) => w.email).map((w) => [w.email!.toLowerCase(), w]));
  let secFilled = 0;
  for (const r of legacyReqs) {
    if (r.secretaryEmail && !r.secretaryName) {
      const w = wdByEmail.get(r.secretaryEmail.toLowerCase());
      if (w) { await prisma.uniformRequest.update({ where: { id: r.id }, data: { secretaryName: w.name } }); secFilled++; }
    } else if (!r.secretaryEmail && r.secretaryName) {
      const cands = (wdByName.get(nameKey(r.secretaryName)) ?? []).filter((w) => w.email);
      const known = cands.filter((w) => knownEmails.has(w.email!.toLowerCase()));
      const unc = cands.filter((w) => w.companyId === UNC_COMPANY && w.active);
      const pick = known.length === 1 ? known[0] : unc.length === 1 ? unc[0] : null;
      if (pick) { await prisma.uniformRequest.update({ where: { id: r.id }, data: { secretaryEmail: pick.email!.toLowerCase() } }); secFilled++; }
    }
  }
  console.log(`  ✓ thư ký phụ trách: bổ sung email / tên cho ${secFilled} yêu cầu`);

  // ── Chưa có mã Workday ⇒ MSNV "Chưa cập nhật", mã file HC chỉ là MSNV cũ ─────
  // Thy 01/10/2026: "mã nhân viên mới từ WD phải có chữ EE ở đầu" — cột MSNV chỉ chứa
  // mã Workday. Người không tìm thấy trên Workday trước đây giữ mã file HC (103118,
  // MB03…) ở cột MSNV, cột MSNV cũ lại trống ⇒ chuyển sang mã giữ chỗ CCN-… (hiển thị
  // "Chưa cập nhật"), mã file HC nằm ở uniform_employee_aliases (MSNV cũ). Lần đối
  // chiếu sau vẫn ghép được qua MSNV cũ / họ tên + ngày vào làm.
  const isWd = (c: string | null | undefined) => !!c && wdById.has(c.toUpperCase());
  let parked = 0;
  for (const stub of await prisma.assetEmployee.findMany({ where: { orgStructureId: { startsWith: LEGACY_ORG_PREFIX } } })) {
    if (isWd(stub.id) || stub.id.startsWith(NO_CODE_PREFIX)) continue;
    const from = `PA:${stub.id}`;
    const ccn = placeholderOf(stub.name, stub.department);
    const to = `PA:${ccn}`;
    await prisma.$transaction(async (tx) => {
      if (!(await tx.assetEmployee.findUnique({ where: { id: ccn } }))) {
        const { id: _id, createdAt: _c, updatedAt: _u, ...fields } = stub;
        await tx.assetEmployee.create({ data: { ...fields, id: ccn, code: null, manualOverride: true } });
      }
      await tx.uniformRequestLine.updateMany({ where: { employeeKey: from }, data: { employeeKey: to, employeeCode: null } });
      await tx.uniformEntitlementAdjustment.updateMany({ where: { employeeKey: from }, data: { employeeKey: to } });
      for (const s of await tx.employeeUniformSize.findMany({ where: { employeeKey: from } })) {
        const has = await tx.employeeUniformSize.findUnique({ where: { employeeKey_itemId: { employeeKey: to, itemId: s.itemId } } });
        if (has) await tx.employeeUniformSize.delete({ where: { id: s.id } });
        else await tx.employeeUniformSize.update({ where: { id: s.id }, data: { employeeKey: to } });
      }
      await tx.uniformEmployeeAlias.updateMany({ where: { employeeKey: from }, data: { employeeKey: to } });
      // Mã cũ chính là id người tạm — bảo đảm còn lưu làm MSNV cũ.
      if (!(await tx.uniformEmployeeAlias.findUnique({ where: { aliasCode: stub.id } }))) {
        await tx.uniformEmployeeAlias.create({ data: { aliasCode: stub.id, employeeKey: to, source: "HC_EXCEL", matchMethod: "CODE", note: IMPORT_MARK } });
      }
      await tx.assetEmployee.delete({ where: { id: stub.id } });
    });
    parked++;
  }
  for (const e of await prisma.uniformExternalEmployee.findMany({ where: { note: { startsWith: IMPORT_MARK } } })) {
    if (isWd(e.code) || e.code.startsWith(NO_CODE_PREFIX)) continue;
    let ccn = placeholderOf(e.fullName, e.orgName);
    if (await prisma.uniformExternalEmployee.findUnique({ where: { code: ccn } })) ccn = `${ccn}-${e.id.slice(-4).toUpperCase()}`;
    const key = `MB:${e.id}`;
    await prisma.$transaction(async (tx) => {
      if (!(await tx.uniformEmployeeAlias.findUnique({ where: { aliasCode: e.code } }))) {
        await tx.uniformEmployeeAlias.create({ data: { aliasCode: e.code, employeeKey: key, source: "HC_EXCEL", matchMethod: "CODE", note: IMPORT_MARK } });
      }
      await tx.uniformExternalEmployee.update({ where: { id: e.id }, data: { code: ccn } });
      await tx.uniformRequestLine.updateMany({ where: { employeeKey: key }, data: { employeeCode: null } });
    });
    parked++;
  }
  console.log(`  ✓ chưa có mã Workday ⇒ MSNV "Chưa cập nhật", mã file HC chuyển sang MSNV cũ: ${parked} người`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
