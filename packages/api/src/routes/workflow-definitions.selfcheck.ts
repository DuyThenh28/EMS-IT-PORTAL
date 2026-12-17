import assert from "node:assert/strict";
import { workflowDefSchema } from "./workflow-definitions";

const base = {
  name: "Hardware approval",
  departmentId: "clx0000000000000000000000",
  trigger: "ON_CREATE",
  nodes: [
    { id: "start", type: "start", position: { x: 0, y: 0 }, data: {} },
    { id: "assign", type: "assign", position: { x: 100, y: 0 }, data: { assigneeType: "role", assigneeRole: "IT" } },
  ],
  edges: [{ id: "edge-1", source: "start", target: "assign" }],
} as const;

assert.equal(workflowDefSchema.safeParse(base).success, true);

assert.equal(workflowDefSchema.safeParse({
  ...base,
  nodes: [{ id: "assign", type: "assign", position: { x: 0, y: 0 }, data: { assigneeType: "role", assigneeRole: "DEPT_ADMIN" } }],
}).success, false);

assert.equal(workflowDefSchema.safeParse({
  ...base,
  nodes: [{ id: "assign", type: "assign", position: { x: 0, y: 0 }, data: { assigneeType: "role", assigneeRole: "IT" } }],
}).success, false);

assert.equal(workflowDefSchema.safeParse({
  ...base,
  nodes: [
    ...base.nodes,
    { id: "start-2", type: "start", position: { x: 200, y: 0 }, data: {} },
  ],
}).success, false);

assert.equal(workflowDefSchema.safeParse({
  ...base,
  nodes: [{ id: "notify", type: "notify", position: { x: 0, y: 0 }, data: { recipientType: "role", recipientRole: "IT", channels: ["sms"] } }],
}).success, false);

assert.equal(workflowDefSchema.safeParse({
  ...base,
  nodes: [{ id: "condition", type: "condition", position: { x: 0, y: 0 }, data: { field: "priority", operator: "eq" } }],
}).success, false);
