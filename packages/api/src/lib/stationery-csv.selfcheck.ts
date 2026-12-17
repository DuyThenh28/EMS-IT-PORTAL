/**
 * Self-check cho các hàm parse dữ liệu PowerApps của module VPP.
 * Chạy: npm run check:stationery-csv
 */
import assert from "node:assert/strict";
import { fixMojibake, inspectStock, parseVnDateTime, mapRequestStatus, mapArea } from "./stationery-csv";

let passed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed++;
  } catch (e) {
    console.error(`✗ ${name}`);
    throw e;
  }
}

// fixMojibake
check("mojibake latin1 E1", () => assert.equal(fixMojibake("GIáº¤Y"), "GIẤY"));
check("mojibake cp1252", () => assert.equal(fixMojibake("Há»†"), "HỆ"));
check("mojibake C3", () => assert.equal(fixMojibake("VÄ‚N PHÃ’NG"), "VĂN PHÒNG"));
check("giữ nguyên NHÃN", () => assert.equal(fixMojibake("GIẤY NOTE/ NHÃN TOMY"), "GIẤY NOTE/ NHÃN TOMY"));
check("giữ nguyên Đà", () => assert.equal(fixMojibake("Đà"), "Đà"));
check("giữ nguyên ASCII", () => assert.equal(fixMojibake("VPP"), "VPP"));
check("giữ nguyên chuỗi rỗng", () => assert.equal(fixMojibake(""), ""));

// inspectStock
check("stock int", () => assert.deepEqual(inspectStock("12"), { value: 12, error: null }));
check("stock nhóm nghìn", () => assert.deepEqual(inspectStock("2.995"), { value: 2995, error: null }));
check("stock thập phân phẩy", () => assert.equal(inspectStock("2,88").error, "decimal"));
check("stock âm", () => assert.equal(inspectStock("-3").error, "negative"));
check("stock rỗng", () => assert.deepEqual(inspectStock(""), { value: null, error: null }));

// parseVnDateTime (giờ VN → UTC)
check("CH chiều", () => assert.equal(parseVnDateTime("26/07/2023 3:42 CH")?.toISOString(), "2023-07-26T08:42:00.000Z"));
check("SA 12 giờ", () => assert.equal(parseVnDateTime("05/09/2023 12:10 SA")?.toISOString(), "2023-09-04T17:10:00.000Z"));
check("chỉ ngày", () => assert.equal(parseVnDateTime("20/09/2023")?.toISOString(), "2023-09-19T17:00:00.000Z"));
check("ngày không tồn tại", () => assert.equal(parseVnDateTime("31/02/2023"), null));

// enum
check("Comleted", () => assert.equal(mapRequestStatus("Comleted").value, "COMPLETED"));
check("North", () => assert.equal(mapArea("North").value, "Miền Bắc"));

console.log(`stationery-csv selfcheck: ${passed} passed`);
