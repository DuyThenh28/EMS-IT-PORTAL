export type WorkflowNodeType =
  | "start" | "end" | "approval" | "condition" | "notify" | "assign";

export interface StartNodeData   { label?: string }
export interface EndNodeData     { label?: string }

export type DynamicSupervisorTarget = "directSupervisor" | "seniorManager" | "userManager";

export interface ApprovalNodeData {
  label?:        string;
  approverType:  "user" | "role" | "dynamic";
  approverId?:   string;
  approverRole?: string;
  dynamicPath?:  DynamicSupervisorTarget;
  deadlineHours?: number;
}

export interface ConditionNodeData {
  label?:   string;
  field:    "priority" | "category" | "departmentId";
  operator: "eq" | "neq" | "in";
  value:    string;
}

export interface NotifyNodeData {
  label?:           string;
  recipientType:    "role" | "user" | "dynamic";
  recipientId?:     string;
  recipientRole?:   string;
  dynamicPath?:     DynamicSupervisorTarget;
  channels:         ("email" | "teams")[];
  messageTemplate?: string;
}

export interface AssignNodeData {
  label?:        string;
  assigneeType:  "user" | "role" | "dynamic";
  assigneeId?:   string;
  assigneeRole?: string;
  dynamicPath?:  DynamicSupervisorTarget;
}

export type WorkflowNodeData =
  | StartNodeData | EndNodeData | ApprovalNodeData
  | ConditionNodeData | NotifyNodeData | AssignNodeData;

export interface WorkflowNode {
  id:       string;
  type:     WorkflowNodeType;
  position: { x: number; y: number };
  data:     WorkflowNodeData;
}

export interface WorkflowEdge {
  id:           string;
  source:       string;
  target:       string;
  label?:       string;
  sourceHandle?: string;
}

export interface WorkflowDefinition {
  id:                string;
  name:              string;
  description?:      string | null;
  departmentId:      string;
  trigger:           "ON_CREATE" | "ON_STATUS_CHANGE";
  triggerFromStatus?: string | null;
  triggerToStatus?:   string | null;
  nodes:             WorkflowNode[];
  edges:             WorkflowEdge[];
  isActive:          boolean;
  createdById:       string;
  createdAt:         string;
  updatedAt:         string;
}

export interface WorkflowStepLog {
  id:        string;
  instanceId: string;
  nodeId:    string;
  nodeType:  string;
  status:    "COMPLETED" | "FAILED" | "SKIPPED";
  actorId?:  string | null;
  output?:   unknown;
  error?:    string | null;
  executedAt: string;
}

export interface WorkflowApproval {
  id:         string;
  instanceId: string;
  nodeId:     string;
  approverId: string;
  approver?:  { id: string; name: string; email: string };
  status:     "PENDING" | "APPROVED" | "REJECTED";
  comment?:   string | null;
  decidedAt?: string | null;
  createdAt:  string;
}

export interface WorkflowInstance {
  id:            string;
  definitionId:  string;
  definition?:   { id: string; name: string; trigger: string };
  requestId:     string;
  status:        "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  currentNodeId?: string | null;
  context:       Record<string, unknown>;
  createdAt:     string;
  updatedAt:     string;
  logs:          WorkflowStepLog[];
  approvals:     WorkflowApproval[];
}
