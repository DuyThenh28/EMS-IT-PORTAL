/**
 * TẢI DANH SÁCH NHÂN VIÊN TỪ WORKDAY (SOAP Get_Workers v46.1) RA FILE JSON.
 *
 *   pnpm --filter @ctd/api db:fetch-workday-workers            # → <tmp>/workday-workers.json
 *
 * Dùng cho db:sync-workday-employees (nạp vào app) và db:reconcile-uniform-legacy (ghép mã).
 * Phần gọi Workday nằm ở src/services/workday-sync.service.ts (dùng chung với job hằng ngày).
 * File ra nằm ở thư mục tạm của máy, không trong repo.
 */
import "dotenv/config";
import { writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { fetchWorkdayWorkers } from "../src/services/workday-sync.service";

export type { WorkdayWorker } from "../src/services/workday-sync.service";

async function main() {
  const list = await fetchWorkdayWorkers((page, totalPages, count, total) =>
    console.log(`  · trang ${page}/${totalPages}: ${count} người (tổng ${total})`),
  );
  const path = join(tmpdir(), "workday-workers.json");
  writeFileSync(path, JSON.stringify(list, null, 1), "utf8");
  console.log(`\n  ✓ ${list.length} người · có email ${list.filter((w) => w.email).length} · đang làm ${list.filter((w) => w.active).length}`);
  console.log(`  Công ty: ${[...new Set(list.map((w) => `${w.companyId} ${w.company}`))].map((c) => `${c} (${list.filter((w) => `${w.companyId} ${w.company}` === c).length})`).join(" · ")}`);
  console.log(`  File: ${path}`);
}

if (require.main === module) {
  main().catch((e) => {
    console.error("❌", e.message ?? e);
    process.exit(1);
  });
}
