import assert from "node:assert/strict";
import { evaluateRules } from "./automation-engine";

const request = {
  id: "req-1",
  priority: "HIGH",
  status: "OPEN",
  category: "HARDWARE",
  departmentId: "dept-a",
  catalogItemId: null,
  requesterId: "user-1",
};

assert.deepEqual(evaluateRules([{
  id: "rule-1",
  trigger: "REQUEST_CREATED",
  scope: "DEPARTMENT",
  departmentId: "dept-a",
  conditions: [{ field: "priority", operator: "EQUALS", value: "HIGH" }],
  actions: [{ type: "SET_PRIORITY", priority: "CRITICAL" }],
}], request), {
  matched: true,
  actions: [{ type: "SET_PRIORITY", priority: "CRITICAL" }],
});

assert.deepEqual(evaluateRules([{
  id: "rule-2",
  trigger: "REQUEST_CREATED",
  scope: "DEPARTMENT",
  departmentId: "dept-b",
  conditions: [],
  actions: [{ type: "SET_PRIORITY", priority: "LOW" }],
}], request), { matched: false, actions: [] });

assert.deepEqual(evaluateRules([{
  id: "rule-3",
  trigger: "REQUEST_CREATED",
  scope: "ALL",
  departmentId: null,
  conditions: [{ field: "category", operator: "IN", value: ["NETWORK", "HARDWARE"] }],
  actions: [{ type: "ADD_WATCHER", watcherId: "watcher-1" }],
}], request), {
  matched: true,
  actions: [{ type: "ADD_WATCHER", watcherId: "watcher-1" }],
});

assert.deepEqual(evaluateRules([{
  id: "rule-4",
  trigger: "REQUEST_CREATED",
  scope: "DEPARTMENT",
  departmentId: null,
  conditions: [],
  actions: [{ type: "SET_PRIORITY", priority: "LOW" }],
}], request), { matched: false, actions: [] });

assert.deepEqual(evaluateRules([{
  id: "rule-5",
  trigger: "REQUEST_CREATED",
  scope: "CATALOG_ITEM",
  departmentId: null,
  conditions: [],
  actions: [{ type: "SET_PRIORITY", priority: "LOW" }],
}], request), { matched: false, actions: [] });

assert.deepEqual(evaluateRules([{
  id: "rule-6",
  trigger: "REQUEST_CREATED",
  scope: "ALL",
  departmentId: null,
  conditions: { field: "priority", operator: "EQUALS", value: "HIGH" },
  actions: [{ type: "SET_PRIORITY", priority: "LOW" }],
}], request), { matched: false, actions: [] });

assert.deepEqual(evaluateRules([{
  id: "rule-7",
  trigger: "REQUEST_CREATED",
  scope: "ALL",
  departmentId: null,
  conditions: [],
  actions: { type: "SET_PRIORITY", priority: "LOW" },
}], request), { matched: false, actions: [] });

assert.deepEqual(evaluateRules([{
  id: "rule-8",
  trigger: "REQUEST_CREATED",
  scope: "ALL",
  departmentId: null,
  conditions: [null],
  actions: [{ type: "SET_PRIORITY", priority: "LOW" }],
}], request), { matched: false, actions: [] });

assert.deepEqual(evaluateRules([{
  id: "rule-9",
  trigger: "REQUEST_CREATED",
  scope: "ALL",
  departmentId: null,
  conditions: [],
  actions: [null],
}], request), { matched: false, actions: [] });
