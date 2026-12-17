import assert from "node:assert/strict";
import { drilldownQuery } from "./stats";
import { getThirtyDaysAgo } from "../lib/date-utils";

const scopeWhere = { departmentId: "dept-a" };
const now = new Date();
const ts = {
  thirtyDaysAgo: getThirtyDaysAgo(now),
  twoHoursLater: new Date(now.getTime() + 2 * 60 * 60 * 1000),
  fortyEightHAgo: new Date(now.getTime() - 48 * 60 * 60 * 1000),
};

assert.deepEqual(drilldownQuery("active", scopeWhere, ts).where, {
  departmentId: "dept-a",
  status: { in: ["OPEN", "IN_PROGRESS"] },
});

assert.deepEqual(drilldownQuery("unassigned", scopeWhere, ts).where, {
  departmentId: "dept-a",
  assigneeId: null,
  status: { in: ["OPEN", "IN_PROGRESS"] },
});

assert.equal(
  (drilldownQuery("pendingApproval", scopeWhere, ts).where as Record<string, unknown>).status,
  "PENDING_APPROVAL",
);

const slaBreachedQuery = drilldownQuery("slaBreached", scopeWhere, ts).where as any;
assert.deepEqual(slaBreachedQuery.createdAt, { gte: ts.thirtyDaysAgo });
assert.equal(slaBreachedQuery.OR[0].slaBreached, true);
assert.deepEqual(slaBreachedQuery.OR[1].status, { in: ["OPEN", "IN_PROGRESS", "PENDING_APPROVAL"] });
assert.ok(slaBreachedQuery.OR[1].slaDeadline.lte instanceof Date);

