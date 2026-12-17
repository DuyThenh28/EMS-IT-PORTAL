import assert from "node:assert/strict";
import { calcNextRun, parseReportFilters, parseReportIds, safeCsvValue } from "../lib/report-utils";
import { reportQuerySchema } from "../schemas";
import { getPerformanceStats } from "../services/performance.service";

assert.equal(safeCsvValue("=HYPERLINK(\"http://x\")"), "\"'=HYPERLINK(\"\"http://x\"\")\"");
assert.equal(safeCsvValue(" \t+cmd"), "\"' \t+cmd\"");
assert.equal(safeCsvValue("plain"), "\"plain\"");

assert.deepEqual(parseReportIds("cm00000000000000000000000,cm00000000000000000000000"), {
  ok: true,
  ids: ["cm00000000000000000000000"],
});
assert.equal(parseReportIds("bad").ok, false);

const parsedFilters = parseReportFilters({
  from: "2026-07-01T00:00:00.000Z",
  to: "2026-07-10T00:00:00.000Z",
});
assert.equal(parsedFilters.ok, true);
assert.equal(parseReportFilters({ extra: "x" }).ok, false);
assert.equal(parseReportFilters({
  from: "2026-07-10T00:00:00.000Z",
  to: "2026-07-01T00:00:00.000Z",
}).ok, false);

const query = reportQuerySchema.parse({ ids: "cm00000000000000000000000" });
assert.equal(query.format, "csv");

const base = new Date(2026, 6, 6, 7, 30);
const nextDaily = calcNextRun({ frequency: "DAILY", hour: 8 }, base);
assert.equal(nextDaily.getFullYear(), 2026);
assert.equal(nextDaily.getMonth(), 6);
assert.equal(nextDaily.getDate(), 6);
assert.equal(nextDaily.getHours(), 8);
assert.equal(calcNextRun({ frequency: "DAILY", hour: 7 }, base).getDate(), 7);
assert.equal(calcNextRun({ frequency: "WEEKLY", dayOfWeek: 1, hour: 7 }, base).getDate(), 13);
const nextMonthly = calcNextRun({ frequency: "MONTHLY", dayOfMonth: 31, hour: 8 }, new Date(2026, 1, 1, 9, 0));
assert.equal(nextMonthly.getFullYear(), 2026);
assert.equal(nextMonthly.getMonth(), 1);
assert.equal(nextMonthly.getDate(), 28);
assert.equal(nextMonthly.getHours(), 8);

async function main() {
  await assert.rejects(
    () => getPerformanceStats("2026-02-31", "2026-03-01"),
    /Invalid date value/,
  );
}

main().then(() => process.exit(0));
