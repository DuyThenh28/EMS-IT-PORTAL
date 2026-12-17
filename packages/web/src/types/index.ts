export type Role = "USER" | "AGENT" | "IT" | "ADMIN" | "SECURITY" | "DEPT_ADMIN" | "ROOM_APPROVER" | "APPROVER";
export type ApprovalScopeToken =
  | "APPROVER:BOOKING"
  | "APPROVER:STATIONERY"
  | "APPROVER:DOCUMENT"
  | "APPROVER:ASSET"
  | "APPROVER:REQUEST";
export type ExtraRoleToken = Role | ApprovalScopeToken;
export type Category = "Hardware" | "WorkDay" | "Application" | "Connection" | "Office Software" | "User account & Group" | "License" | "Others" | "FACILITIES";
export type Priority = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type Status = "PENDING_APPROVAL" | "OPEN" | "IN_PROGRESS" | "ON_HOLD" | "RESOLVED" | "CLOSED" | "REJECTED" | "CANCELLED" | "APPROVED";

export interface User {
  id: string;
  azureId: string | null;
  email: string;
  name: string;
  role: Role;
  departmentId: string | null;
  department?: Pick<Department, "id" | "slug" | "displayName"> | null;
  employeeDepartment?: {
    department: string | null;
    orgStructureId: string | null;
  } | null;
  notifPref: string;
  createdAt: string;
  updatedAt: string;
}

export interface Department {
  id: string;
  slug: string;
  displayName: string;
  icon: string;
}

export interface Request {
  id: string;
  title: string;
  description: string;
  category: Category;
  priority: Priority;
  status: Status;
  source: "INTERNAL" | "PUBLIC" | null;
  slaDeadline: string | null;
  slaBreached: boolean;
  slaRespondDeadline: string | null;
  slaRespondBreached: boolean;
  attachments: { id: string; url: string; type: string; filename: string }[];
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  requesterId: string;
  requester: Pick<User, "id" | "name" | "email">;
  publicRequesterEmail: string | null;
  publicRequesterName: string | null;
  requesterPhone: string | null;
  assigneePhone: string | null;
  requesterJobTitle?: string | null;
  assigneeJobTitle?: string | null;
  assigneeId: string | null;
  assignee: Pick<User, "id" | "name" | "email"> | null;
  departmentId: string | null;
  department: Pick<Department, "id" | "slug" | "displayName"> | null;
  approvals?: { id: string; status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" }[];
  steps?: Pick<RequestStep, "id" | "order" | "title" | "status" | "assigneeId" | "assignee" | "assignees">[];
  // A request can have more than 1 assignee, calculated by the steps and assignees that perform those steps.
  notes?: string | null;
  assignees?: Pick<User, "id" | "name" | "email">[];
}

export interface BookingRequest extends Request {
  status: Status | "APPROVED" | any;
  detail?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  attendeesNumber?: number | null;
  attendees?: Pick<User, "id" | "name" | "email">[];
  room?: Pick<Room, "id" | "name"> | null;
  code?: string | null;
  systemApproved?: boolean;
  msTeamsMeeting?: string | null;
  cc?: Pick<User, "id" | "name" | "email">[];
}

export type RoomType = "Normal" | "VIP";
export type RoomStatus = "Available" | "Unavailable";
export type BookingStatus = "PENDING" | "PENDING_TEABREAK" | "APPROVED" | "REJECTED" | "CANCELLED" | "COMPLETED";
export type RoomSlotStatus = "FREE" | "PENDING" | "APPROVED" | "REJECTED" | "COMPLETED";

export const AMENITY_LABELS: Record<string, string> = {
  "Video Conferencing Facilities": "Họp trực tuyến",
  "Projector and Screen": "Máy chiếu & Màn hình",
  "Audio-Visual Equipment": "Thiết bị âm thanh hình ảnh",
  "Catering Services (if available)": "Phục vụ ăn uống (nếu có)",
  "Electrical Outlets": "Ổ cắm điện",
  "Whiteboard or Flipchart": "Bảng trắng",
};

export interface CreateBookingDto {
  roomId: string;
  title: string;
  purpose?: string;
  attendeesNumber?: number;
  startTime: string;
  endTime: string;
  departmentId?: string;
  isTeabreakRequested?: boolean;
  requiresTeabreak?: boolean;
  confirmLunchMeeting?: boolean;
}

export interface Room {
  id: string;
  name: string;
  floor?: number | null;
  capacity: number;
  location: string | null;
  roomType: RoomType;
  status: RoomStatus;
  area: number | null;
  amenities: string[];
  isActive: boolean;
  email?: string | null;
  allowTeabreak?: boolean;
  requiresApproval?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Booking {
  id: string;
  roomId: string;
  room?: Pick<Room, "id" | "name" | "requiresApproval" | "allowTeabreak">;
  title: string;
  purpose: string | null;
  attendeesNumber: number | null;
  attendees: { name: string; email: string }[];
  status: BookingStatus;
  teamsMeetingUrl?: string | null;
  isTeabreakRequested?: boolean;
  requiresTeabreak?: boolean;
  teabreakBudget?: string | null;
  startTime: string;
  endTime: string;
  createdById: string;
  createdBy?: Pick<User, "id" | "name" | "email">;
  departmentId: string | null;
  department?: Pick<Department, "id" | "displayName" | "slug"> | null;
  cc?: any;
  external?: any;
  msTeamsMeeting?: string | null;
  rejectReason?: string | null;
  checkedInAt?: string | null;
  checkedInById?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type StepStatus = "PENDING" | "ACTIVE" | "DONE" | "SKIPPED";

export interface RequestStep {
  id: string;
  order: number;
  title: string;
  assigneeId: string | null;
  assignee: Pick<User, "id" | "name" | "email"> | null;
  assigneeIds?: string[];
  assignees?: Pick<User, "id" | "name" | "email">[];
  departmentId: string | null;
  department: Pick<Department, "id" | "displayName"> | null;
  note: string | null;
  status: StepStatus;
  startedAt: string | null;
  completedAt: string | null;
  completedBy: string | null;
  createdAt: string;
  createdBy: string | null;
}

export interface ApprovalRequest {
  id: string;
  requestId: string;
  request: Request;
  approverId: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  comment: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface License {
  id: string;
  name: string;
  manufacturer: string;
  version: string | null;
  key: string | null;
  type: string;
  purchaseDate: string | null;
  expiryDate: string | null;
  renewalDate: string | null;
  status: "ACTIVE" | "INACTIVE" | "EXPIRED";
  paymentStatus: "PENDING" | "PAID" | "NOT_PAID";
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  quantity: number;
  cost?: number | null;
  vendor?: string | null;
  poNumber?: string | null;
  notes?: string | null;
  requesterId: string | null;
  requester: Pick<User, "id" | "name" | "email"> | null;
  approveAdminId: string | null;
  approveAdmin: Pick<User, "id" | "name" | "email"> | null;
  assigneeId: string | null;
  assignee: Pick<User, "id" | "name" | "email"> | null;
}

// ─── Labels ───────────────────────────────────────────────────────────────────

export const CATEGORY_LABELS: Record<Category, string> = {
  WorkDay: "WorkDay",
  Hardware: "Phần cứng",
  Application: "Ứng dụng",
  Connection: "Mạng / Internet",
  "Office Software": "Phần mềm",
  "User account & Group": "Tài khoản",
  License: "Bản quyền",
  Others: "Khác",
  FACILITIES: "Cơ sở vật chất",
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  LOW: "Cá nhân",
  MEDIUM: "Phòng ban",
  HIGH: "Công ty",
  CRITICAL: "Tập đoàn",
};

export const IT_PRIORITY_LABELS: Record<Priority, string> = {
  LOW: "Thấp",
  MEDIUM: "Trung bình",
  HIGH: "Cao",
  CRITICAL: "Khẩn cấp",
};

export const STATUS_LABELS: Record<Status, string> = {
  PENDING_APPROVAL: "Chờ phê duyệt",
  OPEN: "Chờ xử lý",
  IN_PROGRESS: "Đang xử lý",
  ON_HOLD: "Tạm dừng",
  RESOLVED: "Đã hoàn thành",
  CLOSED: "Đã đóng",
  REJECTED: "Từ chối",
  CANCELLED: "Đã hủy",
  APPROVED: "Đã duyệt",
};

export const PRIORITY_ORDER: Record<Priority, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export const VALID_CATEGORIES = Object.keys(CATEGORY_LABELS) as Category[];
export const VALID_PRIORITIES = Object.keys(PRIORITY_LABELS) as Priority[];
export const VALID_IT_PRIORITIES = Object.keys(IT_PRIORITY_LABELS) as Priority[];
export const VALID_STATUSES = Object.keys(STATUS_LABELS) as Status[];
export const VALID_ROLES: Role[] = ["USER", "AGENT", "IT", "ADMIN", "SECURITY", "DEPT_ADMIN", "ROOM_APPROVER", "APPROVER"];

export const STATUS_FILTERS = [
  { label: "Tất cả", value: "" },
  { label: "Chờ duyệt", value: "PENDING_APPROVAL" },
  { label: "Mới", value: "OPEN" },
  { label: "Đang xử lý", value: "IN_PROGRESS" },
  { label: "Tạm dừng", value: "ON_HOLD" },
  { label: "Đã xong", value: "RESOLVED" },
  { label: "Từ chối", value: "REJECTED" },
  { label: "Đã hủy", value: "CANCELLED" },
] as const;

export const CATEGORY_FILTERS = [
  { label: "Tất cả", value: "" },
  { label: "IT", value: "HARDWARE" },
  { label: "Phần mềm", value: "SOFTWARE" },
  { label: "Mạng", value: "NETWORK" },
  { label: "TK/Quyền", value: "ACCOUNT" },
  { label: "Nhân sự", value: "HR" },
  { label: "Tài chính", value: "FINANCE" },
  { label: "Cơ sở VC", value: "FACILITIES" },
  { label: "Pháp chế", value: "LEGAL" },
  { label: "An ninh", value: "SECURITY" },
  { label: "Khác", value: "Others" },
] as const;
