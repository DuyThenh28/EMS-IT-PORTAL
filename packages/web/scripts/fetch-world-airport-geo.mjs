/**
 * Bổ sung tọa độ (`lat`, `lng`) và múi giờ IANA (`timeZone`) cho TOÀN BỘ sân bay
 * trong `packages/web/src/data/world-airports.json`.
 *
 * Nguồn: OpenFlights airports.dat (public domain, ODbL) —
 * https://github.com/jpatokal/openflights/blob/master/data/airports.dat
 *
 * Chạy:
 *   node packages/web/scripts/fetch-world-airport-geo.mjs
 *   node packages/web/scripts/fetch-world-airport-geo.mjs --strict   # exit 1 nếu còn thiếu
 *
 * File đầu ra:
 *   1. src/data/world-airport-geo.json  — map iata -> { lat, lng, timeZone } (dùng cho estimateFlightSchedule)
 *   2. src/data/world-airports.json     — cập nhật tại chỗ, thêm lat/lng/timeZone vào từng sân bay
 *
 * Script KHÔNG bịa dữ liệu: sân bay không tra được trong nguồn sẽ được báo thiếu,
 * và có thể ép build fail bằng --strict / STRICT_AIRPORT_GEO=1.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const WORLD_JSON = path.resolve(ROOT, "src/data/world-airports.json");
const GEO_JSON = path.resolve(ROOT, "src/data/world-airport-geo.json");
const SOURCE_URL =
  "https://raw.githubusercontent.com/jpatokal/openflights/master/data/airports.dat";

const strict = process.argv.includes("--strict");

/** Tách một dòng CSV có field bọc ngoặc kép (tên sân bay chứa dấu phẩy). */
function parseCsvLine(line) {
  const fields = [];
  let current = "";
  let quoted = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];

    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        current += char;
      }
      continue;
    }

    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      fields.push(current);
      current = "";
    } else {
      current += char;
    }
  }

  fields.push(current);
  return fields;
}

/** `\N` là giá trị rỗng của OpenFlights. */
function clean(value) {
  const text = String(value ?? "").trim();
  return text === "\\N" ? "" : text;
}

async function loadSource() {
  const response = await fetch(SOURCE_URL);
  if (!response.ok) {
    throw new Error(`Không tải được ${SOURCE_URL} (HTTP ${response.status})`);
  }
  return response.text();
}

async function main() {
  if (!fs.existsSync(WORLD_JSON)) {
    throw new Error(`Không tìm thấy ${WORLD_JSON}`);
  }

  const worldAirports = JSON.parse(fs.readFileSync(WORLD_JSON, "utf-8"));
  if (!Array.isArray(worldAirports)) {
    throw new Error("world-airports.json không phải mảng");
  }

  console.log(`⏳ Đang tải nguồn OpenFlights...`);
  const raw = await loadSource();
  const rows = raw.split(/\r?\n/).filter((line) => line.trim().length > 0);

  /** @type {Map<string, {lat:number; lng:number; timeZone:string}>} */
  const byIata = new Map();

  for (const line of rows) {
    const cols = parseCsvLine(line);
    // OpenFlights: 0=ID 1=Name 2=City 3=Country 4=IATA 5=ICAO 6=Lat 7=Lon 8=Alt 9=Offset 10=DST 11=Tz
    const iata = clean(cols[4]).toUpperCase();
    if (!/^[A-Z]{3}$/.test(iata)) continue;

    const lat = Number(clean(cols[6]));
    const lng = Number(clean(cols[7]));
    const timeZone = clean(cols[11]);

    // Thiếu lat/lng hoặc múi giờ IANA thì bỏ qua (không đoán bằng timezone offset).
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !timeZone) continue;
    if (byIata.has(iata)) continue;

    byIata.set(iata, { lat, lng, timeZone });
  }

  console.log(`📚 Nguồn có ${byIata.size} sân bay kèm tọa độ + múi giờ`);

  /** @type {Record<string, {lat:number; lng:number; timeZone:string}>} */
  const geoIndex = {};
  const missing = [];
  const updated = [];

  for (const airport of worldAirports) {
    const code = String(airport?.iata || "").toUpperCase();
    const geo = byIata.get(code);

    if (geo) {
      geoIndex[code] = geo;
      updated.push({ ...airport, ...geo });
    } else {
      missing.push(code || "(không mã)");
      updated.push({ ...airport });
    }
  }

  const sortedGeo = Object.fromEntries(
    Object.keys(geoIndex)
      .sort()
      .map((code) => [code, geoIndex[code]])
  );

  fs.writeFileSync(GEO_JSON, `${JSON.stringify(sortedGeo, null, 2)}\n`, "utf-8");
  fs.writeFileSync(WORLD_JSON, `${JSON.stringify(updated, null, 2)}\n`, "utf-8");

  const total = worldAirports.length;
  const covered = total - missing.length;
  console.log(`✅ ${covered}/${total} sân bay đã có tọa độ & múi giờ`);
  console.log(`   -> ${path.relative(ROOT, GEO_JSON)}`);
  console.log(`   -> ${path.relative(ROOT, WORLD_JSON)}`);

  if (missing.length > 0) {
    console.warn(`⚠️ ${missing.length} sân bay chưa tra được: ${missing.join(", ")}`);
    if (strict) {
      console.error("❌ --strict: yêu cầu phủ 100% tọa độ.");
      process.exit(1);
    }
  }
}

main().catch((error) => {
  console.error("❌", error.message);
  process.exit(1);
});
