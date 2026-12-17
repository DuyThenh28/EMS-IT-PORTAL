import assert from "node:assert/strict";
import { buildRequestGraph } from "./request-relationship-graph";

const request = {
  id: "req-1",
  title: "Laptop lỗi màn hình",
  category: "HARDWARE",
  status: "OPEN",
  requester: { id: "user-1", name: "Requester" },
  assignee: { id: "it-1", name: "IT One" },
  department: { id: "dept-1", displayName: "Phòng ban Công nghệ" },
  catalogItem: { id: "cat-1", name: "Hardware support" },
  linkedAssets: [{ asset: { id: "asset-1", assetTag: "LAP-001", name: "ThinkPad", type: "Laptop", status: "IN_USE" } }],
  linkedChanges: [{ change: { id: "chg-1", title: "Replace screen", riskLevel: "LOW", status: "APPROVED" } }],
  linkedProblems: [{ problem: { id: "prob-1", title: "Panel batch issue", status: "KNOWN_ERROR", isKnownError: true } }],
  approvals: [{ id: "apr-1", status: "PENDING", approver: { name: "Manager" } }],
};

const graphWithoutAssetLinks = buildRequestGraph(request, { assetLinks: false });
assert.equal(graphWithoutAssetLinks.nodes.some((node) => node.type === "request"), true);
assert.equal(graphWithoutAssetLinks.edges.some((edge) => edge.label === "LINKED_ASSET"), true);
assert.equal(graphWithoutAssetLinks.nodes.find((node) => node.type === "asset")?.url, null);

const graphWithAssetLinks = buildRequestGraph(request, { assetLinks: true });
assert.equal(graphWithAssetLinks.nodes.find((node) => node.type === "asset")?.url, "/assets/asset-1/graph");
assert.equal(graphWithAssetLinks.edges.length, 8);
