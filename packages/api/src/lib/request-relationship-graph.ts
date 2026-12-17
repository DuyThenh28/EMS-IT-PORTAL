export type RequestGraphNode = {
  id: string;
  type: "request" | "person" | "department" | "catalog" | "asset" | "change" | "problem" | "approval";
  label: string;
  subtitle?: string | null;
  status?: string | null;
  url?: string | null;
};

export type RequestGraphEdge = {
  from: string;
  to: string;
  label: string;
};

type GraphPerson = { id?: string | null; name?: string | null };
type RequestGraphInput = {
  id: string;
  title: string;
  category?: string | null;
  status?: string | null;
  requester?: GraphPerson | null;
  assignee?: GraphPerson | null;
  department?: { id: string; displayName: string } | null;
  catalogItem?: { id: string; name: string } | null;
  linkedAssets?: Array<{ asset?: { id: string; assetTag: string; name: string; type?: string | null; status?: string | null } | null }> | null;
  linkedChanges?: Array<{ change?: { id: string; title: string; riskLevel?: string | null; status?: string | null } | null }> | null;
  linkedProblems?: Array<{ problem?: { id: string; title: string; status?: string | null; isKnownError?: boolean | null } | null }> | null;
  approvals?: Array<{ id: string; status?: string | null; approver?: GraphPerson | null }> | null;
};

function personNodeId(kind: "requester" | "assignee", person: GraphPerson) {
  return `person:${kind}:${person.id ?? person.name ?? "unknown"}`;
}

export function buildRequestGraph(request: RequestGraphInput, opts: { assetLinks: boolean }): { nodes: RequestGraphNode[]; edges: RequestGraphEdge[] } {
  const requestNodeId = `request:${request.id}`;
  const nodes = new Map<string, RequestGraphNode>();
  const edges: RequestGraphEdge[] = [];
  const addNode = (node: RequestGraphNode) => nodes.set(node.id, node);
  const addEdge = (to: string, label: string) => edges.push({ from: requestNodeId, to, label });

  addNode({
    id: requestNodeId,
    type: "request",
    label: request.title,
    subtitle: request.category ?? null,
    status: request.status ?? null,
    url: `/it/queue?request=${encodeURIComponent(request.id)}`,
  });

  if (request.requester) {
    const id = personNodeId("requester", request.requester);
    addNode({ id, type: "person", label: request.requester.name ?? "Người yêu cầu", subtitle: "Người yêu cầu" });
    addEdge(id, "REQUESTED_BY");
  }
  if (request.assignee) {
    const id = personNodeId("assignee", request.assignee);
    addNode({ id, type: "person", label: request.assignee.name ?? "Người xử lý", subtitle: "Người xử lý" });
    addEdge(id, "ASSIGNED_TO");
  }
  if (request.department) {
    const id = `department:${request.department.id}`;
    addNode({ id, type: "department", label: request.department.displayName, subtitle: "Phòng ban" });
    addEdge(id, "OWNED_BY_KHOI");
  }
  if (request.catalogItem) {
    const id = `catalog:${request.catalogItem.id}`;
    addNode({ id, type: "catalog", label: request.catalogItem.name, subtitle: "Catalog item" });
    addEdge(id, "USES_CATALOG");
  }

  for (const link of request.linkedAssets ?? []) {
    const asset = link.asset;
    if (!asset) continue;
    const id = `asset:${asset.id}`;
    addNode({
      id,
      type: "asset",
      label: `${asset.assetTag} · ${asset.name}`,
      subtitle: asset.type ?? null,
      status: asset.status ?? null,
      url: opts.assetLinks ? `/assets/${encodeURIComponent(asset.id)}/graph` : null,
    });
    addEdge(id, "LINKED_ASSET");
  }

  for (const link of request.linkedChanges ?? []) {
    const change = link.change;
    if (!change) continue;
    const id = `change:${change.id}`;
    addNode({
      id,
      type: "change",
      label: change.title,
      subtitle: change.riskLevel ? `Risk ${change.riskLevel}` : "Change",
      status: change.status ?? null,
    });
    addEdge(id, "LINKED_CHANGE");
  }

  for (const link of request.linkedProblems ?? []) {
    const problem = link.problem;
    if (!problem) continue;
    const id = `problem:${problem.id}`;
    addNode({
      id,
      type: "problem",
      label: problem.title,
      subtitle: problem.isKnownError ? "Known error" : "Problem",
      status: problem.status ?? null,
    });
    addEdge(id, "LINKED_PROBLEM");
  }

  for (const approval of request.approvals ?? []) {
    const id = `approval:${approval.id}`;
    addNode({
      id,
      type: "approval",
      label: approval.approver?.name ?? "Approver",
      subtitle: "Approval",
      status: approval.status ?? null,
    });
    addEdge(id, "HAS_APPROVAL");
  }

  return { nodes: Array.from(nodes.values()), edges };
}
