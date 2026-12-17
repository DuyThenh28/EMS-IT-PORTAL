"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { ArrowLeft, Boxes, Building2, GitBranch, MapPin, Ticket, UserRound, UsersRound } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { FetchError, fetcher } from "@/lib/fetcher";
import { cn, formatDateOnly } from "@/lib/utils";

type NodeType = "asset" | "user" | "employee" | "department" | "location" | "org" | "request";

interface GraphNode {
  id: string;
  type: NodeType;
  label: string;
  data: Record<string, unknown>;
}

interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
}

interface GraphResponse {
  assetId: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  summary: {
    nodes: number;
    edges: number;
    linkedRequests: number;
    hasEmployeeMatch: boolean;
  };
}

const NODE_STYLE: Record<NodeType, { label: string; className: string; Icon: typeof Boxes }> = {
  asset: {
    label: "Asset",
    className: "border-[#0B1F3B] bg-app text-[#0B1F3B]",
    Icon: Boxes,
  },
  user: {
    label: "User",
    className: "border-sky-200 bg-sky-50 text-sky-800",
    Icon: UserRound,
  },
  employee: {
    label: "Employee",
    className: "border-cyan-200 bg-cyan-50 text-cyan-800",
    Icon: UsersRound,
  },
  department: {
    label: "Phòng ban",
    className: "border-violet-200 bg-violet-50 text-violet-800",
    Icon: Building2,
  },
  location: {
    label: "Location",
    className: "border-emerald-200 bg-emerald-50 text-emerald-800",
    Icon: MapPin,
  },
  org: {
    label: "Org",
    className: "border-amber-200 bg-amber-50 text-amber-800",
    Icon: GitBranch,
  },
  request: {
    label: "Request",
    className: "border-rose-200 bg-rose-50 text-rose-800",
    Icon: Ticket,
  },
};

const cardStyle = {
  border: "1px solid rgb(var(--color-border))",
  boxShadow: "0 1px 3px rgba(22,49,94,0.06), 0 4px 12px rgba(22,49,94,0.04)",
};

export default function AssetGraphPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, isLoading, mutate } = useSWR<GraphResponse>(
    id ? `/api/assets/${encodeURIComponent(id)}/graph` : null,
    fetcher
  );

  const nodeById = new Map((data?.nodes ?? []).map((node) => [node.id, node]));
  const assetNode = data?.nodes.find((node) => node.type === "asset");
  const assetName = assetNode?.data.name ? String(assetNode.data.name) : "";
  const errorStatus = error instanceof FetchError ? error.status : undefined;
  const isAuthError = errorStatus === 401 || errorStatus === 403;

  return (
    <div className="flex h-full flex-col">
      <TopBar title="CMDB Relationship Map">
        <Link
          href="/assets"
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm font-semibold text-main hover:bg-app focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          Kho tài sản
        </Link>
      </TopBar>

      <main className="flex-1 overflow-auto p-6">
        <h1 className="sr-only">CMDB Relationship Map</h1>
        {isLoading ? (
          <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
            <Skeleton className="h-56 rounded-xl" />
            <Skeleton className="h-56 rounded-xl" />
          </div>
        ) : error ? (
          <div role="alert" className="rounded-xl border border-red-100 bg-red-50 p-4 text-sm font-semibold text-red-700">
            {isAuthError ? "Bạn không có quyền xem relationship map của tài sản này." : "Không tải được relationship map."}
            {!isAuthError && (
              <button type="button" onClick={() => mutate()} className="ml-2 underline">
                Tải lại
              </button>
            )}
          </div>
        ) : !data || data.nodes.length === 0 ? (
          <EmptyState title="Chưa có quan hệ CMDB" description="Asset này chưa có dữ liệu assignee, phòng ban, vị trí hoặc request liên quan." />
        ) : (
          <div className="space-y-5">
            <section className="rounded-xl bg-surface p-4" style={cardStyle} aria-labelledby="graph-summary-title">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 id="graph-summary-title" className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Asset trung tâm</h2>
                  <h3 className="text-lg font-semibold text-main">
                    {assetNode?.label ?? data.assetId}
                  </h3>
                  {assetName && <p className="mt-1 text-sm text-muted">{assetName}</p>}
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <SummaryPill label="Nodes" value={data.summary.nodes} />
                  <SummaryPill label="Edges" value={data.summary.edges} />
                  <SummaryPill label="Requests" value={data.summary.linkedRequests} />
                </div>
              </div>
            </section>

            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(360px,0.8fr)]">
              <section aria-labelledby="nodes-title" className="space-y-3">
                <h3 id="nodes-title" className="text-sm font-semibold text-main">
                  CI nodes
                </h3>
                <div className="grid gap-3 md:grid-cols-2">
                  {data.nodes.map((node) => (
                    <NodeCard key={node.id} node={node} />
                  ))}
                </div>
              </section>

              <section aria-labelledby="edges-title" className="space-y-3">
                <h3 id="edges-title" className="text-sm font-semibold text-main">
                  Quan hệ
                </h3>
                <div className="rounded-xl bg-surface p-3" style={cardStyle}>
                  {data.edges.length === 0 ? (
                    <p className="px-2 py-8 text-center text-sm font-medium text-main">Chưa có quan hệ nào.</p>
                  ) : (
                    <ul className="space-y-2">
                      {data.edges.map((edge) => (
                        <EdgeItem key={edge.id} edge={edge} source={nodeById.get(edge.source)} target={nodeById.get(edge.target)} />
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function SummaryPill({ label, value }: { label: string; value: number }) {
  return (
    <div className="min-w-20 rounded-lg border border-border bg-app px-3 py-2">
      <p className="text-lg font-semibold tabular-nums text-main">{value}</p>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</p>
    </div>
  );
}

function NodeCard({ node }: { node: GraphNode }) {
  const style = NODE_STYLE[node.type] ?? NODE_STYLE.asset;
  const Icon = style.Icon;
  const details = nodeDetails(node);

  return (
    <article className="rounded-xl bg-surface p-4" style={cardStyle}>
      <div className="mb-3 flex items-start gap-3">
        <span className={cn("inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border", style.className)}>
          <Icon size={17} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{style.label}</p>
          <h4 className="break-words text-sm font-semibold text-main">{node.label}</h4>
        </div>
      </div>
      {details.length > 0 && (
        <dl className="grid gap-2">
          {details.map(([label, value], index) => (
            <div key={`${node.id}-${label}-${index}`} className="grid grid-cols-[112px_minmax(0,1fr)] gap-2 text-xs">
              <dt className="font-semibold text-muted">{label}</dt>
              <dd className="min-w-0 break-words text-main">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </article>
  );
}

function EdgeItem({ edge, source, target }: { edge: GraphEdge; source?: GraphNode; target?: GraphNode }) {
  const sourceLabel = source?.label ?? edge.source;
  const targetLabel = target?.label ?? edge.target;
  return (
    <li className="rounded-lg border border-border bg-app px-3 py-2">
      <p className="text-xs font-semibold text-muted">{edge.label}</p>
      <p className="sr-only">{sourceLabel} {edge.label} {targetLabel}</p>
      <p aria-hidden="true" className="mt-1 text-sm text-main">
        <span className="font-semibold">{sourceLabel}</span>
        <span aria-hidden="true" className="mx-2 text-muted">→</span>
        <span className="font-semibold">{targetLabel}</span>
      </p>
    </li>
  );
}

function nodeDetails(node: GraphNode): Array<[string, string]> {
  const data = node.data;
  const pairs: Array<[string, unknown]> = [
    ["Name", data.name],
    ["Status", data.status],
    ["Category", data.category],
    ["Type", data.type],
    ["Serial", data.serialNumber],
    ["RFID", data.rfidTag],
    ["Email", data.email ?? data.businessEmail],
    ["Code", data.code],
    ["Job", data.jobTitle],
    ["Phòng ban", data.department],
    ["BU", data.businessUnit],
    ["Priority", data.priority],
    ["Created", typeof data.createdAt === "string" ? formatDateOnly(data.createdAt) : undefined],
    ["Address", data.address],
  ];

  return pairs.flatMap(([label, value]) => {
    if (value === null || value === undefined || value === "") return [];
    return [[label, String(value)]];
  });
}
