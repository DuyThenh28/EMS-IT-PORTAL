import assert from "node:assert/strict";
import { getDaysAgo, getThirtyDaysAgo } from "../lib/date-utils";

function buildClosedFilterClause(now: Date = new Date("2026-09-15T09:00:00Z")) {
  return {
    NOT: {
      status: "CLOSED",
      updatedAt: { lt: getThirtyDaysAgo(now) },
    },
  };
}

function matchesFilter(request: { status: string; updatedAt: Date }, now: Date = new Date("2026-09-15T09:00:00Z")): boolean {
  const thirtyDaysAgo = getThirtyDaysAgo(now);
  const isClosedOlderThan30Days = request.status === "CLOSED" && request.updatedAt.getTime() < thirtyDaysAgo.getTime();
  return !isClosedOlderThan30Days;
}

function runSelfCheck() {
  const now = new Date("2026-09-15T09:00:00Z");

  // getDaysAgo test
  assert.equal(getDaysAgo(1, now).toISOString(), "2026-09-14T09:00:00.000Z");

  // OPEN request -> included
  assert.equal(matchesFilter({ status: "OPEN", updatedAt: new Date("2026-06-01T00:00:00Z") }, now), true);

  // CLOSED request < 30 days ago -> included
  assert.equal(matchesFilter({ status: "CLOSED", updatedAt: new Date("2026-09-01T00:00:00Z") }, now), true);

  // CLOSED request > 30 days ago -> excluded
  assert.equal(matchesFilter({ status: "CLOSED", updatedAt: new Date("2026-08-01T00:00:00Z") }, now), false);

  const clause = buildClosedFilterClause(now);
  assert.equal(clause.NOT.status, "CLOSED");
  assert.equal(clause.NOT.updatedAt.lt.toISOString(), "2026-08-16T09:00:00.000Z");

  console.log("✓ Closed filter selfcheck with date-utils passed successfully.");
}

runSelfCheck();
