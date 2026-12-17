import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { parseVnPrice } from "../src/lib/stationery-csv";
import { syncStationeryFromPowerApps } from "./sync-stationery-powerapps";

const prisma = new PrismaClient();

// Re-export để giữ tương thích với nơi đang import parseVnPrice từ seed.
export { parseVnPrice };

/**
 * Seed kho VPP từ SM_Warehouse_New.csv — dùng chung logic với script đồng bộ PowerApps
 * (khóa theo `code`, không ghi đè tồn kho đã có biến động, tồn kho lỗi nguồn được giữ nguyên).
 */
export async function seedStationeryItems() {
  try {
    await syncStationeryFromPowerApps(prisma, { phases: ["items"], writeReport: false });
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("Không tìm thấy file CSV")) {
      console.warn("SM_Warehouse_New.csv not found, skipping stationery seed");
      return;
    }
    throw e;
  }
}

if (require.main === module) {
  seedStationeryItems()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
