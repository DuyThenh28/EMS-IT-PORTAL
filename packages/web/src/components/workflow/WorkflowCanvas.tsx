"use client";
import { useCallback, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  addEdge,
  type Connection,
  type Edge,
  type Node,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { NodePanel }   from "./NodePanel";
import { ConfigPanel } from "./ConfigPanel";
import { StartNode }     from "./nodes/StartNode";
import { EndNode }       from "./nodes/EndNode";
import { ApprovalNode }  from "./nodes/ApprovalNode";
import { ConditionNode } from "./nodes/ConditionNode";
import { NotifyNode }    from "./nodes/NotifyNode";
import { AssignNode }    from "./nodes/AssignNode";
import type { WorkflowNode, WorkflowEdge, WorkflowNodeData, WorkflowNodeType } from "@/types/workflow";

const nodeTypes = {
  start:     StartNode,
  end:       EndNode,
  approval:  ApprovalNode,
  condition: ConditionNode,
  notify:    NotifyNode,
  assign:    AssignNode,
};

const DEFAULT_NODE_DATA: Record<WorkflowNodeType, WorkflowNodeData> = {
  start:     { label: "Bắt đầu" },
  end:       { label: "Kết thúc" },
  approval:  { label: "Phê duyệt", approverType: "role", approverRole: "AGENT" },
  condition: { label: "Điều kiện", field: "priority", operator: "eq", value: "" },
  notify:    { label: "Thông báo", recipientType: "role", channels: ["email"] },
  assign:    { label: "Gán assignee", assigneeType: "role", assigneeRole: "AGENT" },
};

let nodeCounter = 1;
function genId() { return `node-${Date.now()}-${nodeCounter++}`; }

interface WorkflowCanvasProps {
  initialNodes?: WorkflowNode[];
  initialEdges?: WorkflowEdge[];
  onSave: (nodes: WorkflowNode[], edges: WorkflowEdge[]) => void;
  saving?: boolean;
}

export function WorkflowCanvas({ initialNodes = [], initialEdges = [], onSave, saving = false }: WorkflowCanvasProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes as Node[]);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges as Edge[]);
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const reactFlowWrapper = useRef<HTMLDivElement>(null);

  const selectedNode = nodes.find(n => n.id === selectedNodeId) ?? null;

  const onConnect = useCallback((conn: Connection) => {
    setEdges(eds => addEdge({ ...conn, animated: true }, eds));
  }, [setEdges]);

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  }, []);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const rawType = e.dataTransfer.getData("application/reactflow-type");
    if (!rawType || !rfInstance || !reactFlowWrapper.current) return;
    if (!Object.hasOwn(DEFAULT_NODE_DATA, rawType)) return;
    const nodeType = rawType as WorkflowNodeType;

    const bounds = reactFlowWrapper.current.getBoundingClientRect();
    const position = rfInstance.screenToFlowPosition({
      x: e.clientX - bounds.left,
      y: e.clientY - bounds.top,
    });

    const newNode: Node = {
      id:   genId(),
      type: nodeType,
      position,
      data: { ...DEFAULT_NODE_DATA[nodeType] },
    };
    setNodes(ns => [...ns, newNode]);
    setSelectedNodeId(newNode.id);
  }, [rfInstance, setNodes]);

  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    setSelectedNodeId(node.id);
  }, []);

  const onPaneClick = useCallback(() => {
    setSelectedNodeId(null);
  }, []);

  const updateNodeData = useCallback((nodeId: string, data: WorkflowNodeData) => {
    setNodes(ns => ns.map(n => n.id === nodeId ? { ...n, data: data as Record<string, unknown> } : n));
  }, [setNodes]);

  function handleSave() {
    onSave(nodes as WorkflowNode[], edges as WorkflowEdge[]);
  }

  return (
    <div className="flex h-full w-full overflow-hidden">
      <NodePanel />

      <div ref={reactFlowWrapper} className="flex-1 relative">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onDragOver={onDragOver}
          onDrop={onDrop}
          onNodeClick={onNodeClick}
          onPaneClick={onPaneClick}
          onInit={setRfInstance}
          fitView
          deleteKeyCode="Delete"
          className="bg-app"
        >
          <Background color="#cbd5e1" gap={20} />
          <Controls />
          <div aria-hidden="true">
            <MiniMap
              nodeColor={n => {
                const t = n.type as WorkflowNodeType;
                return { start: "#10b981", end: "#ef4444", approval: "#7c3aed", condition: "#d97706", notify: "#0284c7", assign: "#0d9488" }[t] ?? "#94a3b8";
              }}
              className="!bg-surface !border !border-border"
            />
          </div>

          {/* Save button */}
          <div role="region" aria-label="Điều khiển workflow" aria-busy={saving} className="absolute top-3 right-3 z-10">
            <button
              onClick={handleSave}
              disabled={saving}
              aria-label={saving ? "Đang lưu workflow" : "Lưu workflow"}
              className="px-4 py-2 text-sm font-semibold bg-[#0B6F6C] hover:bg-[#095B58] text-white rounded-lg shadow-sm disabled:opacity-50 transition-colors"
            >
              {saving ? "Đang lưu..." : "Lưu workflow"}
            </button>
            <span role="status" aria-live="polite" className="sr-only">
              {saving ? "Đang lưu workflow" : ""}
            </span>
          </div>
        </ReactFlow>
      </div>

      {selectedNode && (
        <ConfigPanel
          nodeId={selectedNode.id}
          nodeType={selectedNode.type as WorkflowNodeType}
          data={selectedNode.data as WorkflowNodeData}
          onUpdate={updateNodeData}
          onClose={() => setSelectedNodeId(null)}
        />
      )}
    </div>
  );
}
