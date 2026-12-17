import assert from "node:assert/strict";
import { buildJourneyWhere } from "./journeys.service";

assert.deepEqual(buildJourneyWhere({}, { id: "admin-1", role: "ADMIN" }), {});

assert.deepEqual(buildJourneyWhere({ status: "IN_PROGRESS" }, {
  id: "agent-1",
  role: "AGENT",
  departmentId: "dept-a",
}), {
  status: "IN_PROGRESS",
  steps: {
    some: {
      OR: [
        { assigneeId: "agent-1" },
        { assigneeId: null, departmentId: null, status: "IN_PROGRESS" },
        { assigneeId: null, departmentId: "dept-a", status: "IN_PROGRESS" },
      ],
    },
  },
});

assert.deepEqual(buildJourneyWhere({}, {
  id: "it-1",
  role: "IT",
  departmentId: null,
}), {});

process.exit(0);
