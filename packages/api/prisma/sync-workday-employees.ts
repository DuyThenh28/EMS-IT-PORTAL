/**
 * NẠP NHÂN VIÊN WORKDAY VÀO asset_employees / asset_orgs — nguồn tra cứu của module đồng phục.
 *
 *   pnpm --filter @ctd/api db:fetch-workday-workers                 # tải → <tmp>/workday-workers.json
 *   pnpm --filter @ctd/api db:sync-workday-employees -- --dry-run   # xem trước số thêm / sửa
 *   pnpm --filter @ctd/api db:sync-workday-employees                # ghi
 *   … -- --keep-org   # người ĐÃ CÓ giữ đơn vị cũ (mặc định: đơn vị theo Workday)
 *
 * Quy tắc nạp: xem src/services/workday-sync.service.ts. Job 05:00 hằng ngày chạy cùng hàm.
 */
import "dotenv/config";
import { readFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { prisma } from "../src/lib/prisma";
import { syncWorkdayWorkers, type WorkdayWorker } from "../src/services/workday-sync.service";

const DRY = process.argv.includes("--dry-run");
const KEEP_ORG = process.argv.includes("--keep-org");
const file = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? join(tmpdir(), "workday-workers.json");

async function main() {
  const workers = JSON.parse(readFileSync(file, "utf8")) as WorkdayWorker[];
  if (!workers.some((w) => "locationType" in w)) {
    throw new Error("File chưa có locationType — chạy lại db:fetch-workday-workers (bản 03/10/2026) trước");
  }
  const r = await syncWorkdayWorkers(workers, { keepOrg: KEEP_ORG, dryRun: DRY });
  console.log(`  File: ${file} (${workers.length} người)`);
  console.log(`  Đơn vị : thêm ${r.newOrgs} (phòng ban ${r.newOffices} · công trường ${r.newOrgs - r.newOffices}) · cập nhật ${r.updatedOrgs}`);
  console.log(`  Nhân viên: thêm ${r.created} · cập nhật ${r.updated} (${KEEP_ORG ? "giữ đơn vị cũ" : `${r.movedOrg} người đổi đơn vị theo Workday`}) (${r.createdInactive} người đã nghỉ) · bỏ qua ${r.skippedOverride} khoá sửa tay`);
  console.log(DRY ? "  --dry-run: chưa ghi gì." : "  ✓ Đã ghi.");
}

main()
  .catch((e) => {
    console.error("❌", e.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
