import { z } from "zod";

// ─── Enum value arrays ────────────────────────────────────────────────────────

export const STATUS_VALUES = [
  "PENDING_APPROVAL", "OPEN", "IN_PROGRESS", "ON_HOLD",
  "RESOLVED", "CLOSED", "REJECTED", "CANCELLED",
] as const;

export const CATEGORY_VALUES = [
  "Hardware", "WorkDay", "Application", "Connection", "Office Software",
  "User account & Group", "License", "Others",
] as const;

export const PRIORITY_VALUES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;

export const ROLE_VALUES = ["USER", "AGENT", "IT", "SECURITY", "DEPT_ADMIN", "ADMIN", "ROOM_APPROVER", "APPROVER"] as const; // IT = legacy alias for AGENT
export const APPROVAL_SCOPE_TOKENS = [
  "APPROVER:BOOKING",
  "APPROVER:STATIONERY",
  "APPROVER:DOCUMENT",
  "APPROVER:ASSET",
  "APPROVER:REQUEST",
] as const;
export const EXTRA_ROLE_VALUES = [
  "USER",
  "AGENT",
  "IT",
  "SECURITY",
  "DEPT_ADMIN",
  "ADMIN",
  "ROOM_APPROVER",
  "APPROVER",
  ...APPROVAL_SCOPE_TOKENS,
] as const;

export const DEPT_SLUGS = ["IT", "HR", "FINANCE", "FACILITIES", "LEGAL", "SECURITY"] as const;

export function normalizeAllowedDomains(raw: string): string[] {
  return raw
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .map((d) => d.replace(/^@+/, "").replace(/\.+$/, ""))
    .filter(Boolean);
}

const domainLabelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export function isValidAllowedDomain(domain: string): boolean {
  const labels = domain.split(".");
  return labels.length >= 2 && labels.every((label) => domainLabelPattern.test(label));
}

const configuredAllowedDomains = normalizeAllowedDomains(process.env.ALLOWED_EMAIL_DOMAINS ?? "coteccons.vn");
const invalidAllowedDomains = configuredAllowedDomains.filter((d) => !isValidAllowedDomain(d));
if (!configuredAllowedDomains.length || invalidAllowedDomains.length) {
  throw new Error(`ALLOWED_EMAIL_DOMAINS không hợp lệ: ${invalidAllowedDomains.join(", ") || "empty"}`);
}

export const ALLOWED_DOMAINS = configuredAllowedDomains;
const PLUS_ALIAS_DOMAINS = new Set(normalizeAllowedDomains(process.env.PLUS_ALIAS_EMAIL_DOMAINS ?? ""));

export function canonicalEmail(raw: string): string {
  const parts = raw.trim().toLowerCase().split("@");
  if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error("Email không hợp lệ");
  const [local, domain] = parts;
  return `${PLUS_ALIAS_DOMAINS.has(domain) ? local.split("+")[0] : local}@${domain}`;
}

export function isAllowedInternalEmail(email: string): boolean {
  if (process.env.NODE_ENV !== "production") {
    if (email === "admin@coteccons.vn" || email === "minhnn@coteccons.vn") return true;
    return false;
  }
  return ALLOWED_DOMAINS.some((d) => email.endsWith(`@${d}`));
}

const trimmedRequiredString = (message: string, max: number) => z.string().trim().min(1, message).max(max);
const optionalTrimmedString = (max: number) => z.string().trim().max(max).transform((v) => v || undefined).optional();
const formDataValueSchema = z.union([z.string().max(2000), z.number().finite(), z.boolean()]);
const formDataSchema = z.record(z.string().max(50), formDataValueSchema)
  .refine((v) => Object.keys(v).length <= 20, { message: "formData không được vượt quá 20 trường" });
const publicPhoneSchema = z.string()
  .trim()
  .max(20)
  .refine((v) => !v || /^\+?[0-9\s().-]{6,20}$/.test(v), "Số điện thoại không hợp lệ")
  .transform((v) => v || undefined)
  .optional();

const publicAttachmentSchema = z.object({
  url: z.string().regex(/^\/uploads\/[0-9a-f]{32}$/),
  type: z.enum(["image", "video"]),
  filename: z.string().min(1).max(200).refine((v) => !/[<>\\/\r\n\0]/.test(v), "Tên file không hợp lệ"),
  mimeType: z.string().max(100).regex(/^(image|video)\//).optional(),
  sizeBytes: z.number().int().positive().max(20 * 1024 * 1024).optional(),
}).strict();

// ─── Request schemas ──────────────────────────────────────────────────────────

export const createRequestSchema = z.object({
  title: z.string().max(200).trim().optional(),
  description: trimmedRequiredString("Mô tả không được để trống", 2000),
  category: z.enum(CATEGORY_VALUES).default("Others"),
  priority: z.enum(PRIORITY_VALUES),
  catalogItemId: z.string().or(z.literal("")).transform((v) => v || undefined).optional(),
  formData: formDataSchema.optional(),
  attachments: z.array(publicAttachmentSchema).max(5).optional(),
  uploadToken: z.string().uuid().optional(),
  targetDepartmentId: z.string().or(z.literal("")).transform((v) => v || undefined).optional(),
}).strict();

export const completeRequestSchema = z.object({
  notes: z
    .string()
    .trim()
    .min(1, "Bắt buộc nhập ghi chú khi hoàn thành yêu cầu")
    .max(5000, "Ghi chú không được vượt quá 5000 ký tự"),
});

// ─── Public request (no auth) ─────────────────────────────────────────────────

export const publicRequestSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Email không hợp lệ")
    .transform(canonicalEmail)
    .refine(
      isAllowedInternalEmail,
      "Chỉ chấp nhận email nội bộ"
    ),
  name: optionalTrimmedString(100),
  phone: publicPhoneSchema,
  title: z.string().max(200).trim().optional(),
  description: trimmedRequiredString("Mô tả không được để trống", 2000),
  category: z.enum(CATEGORY_VALUES).default("Others"),
  priority: z.enum(PRIORITY_VALUES).default("MEDIUM"),
  catalogItemId: z.string().optional(),
  formData: formDataSchema.optional(),
  attachments: z.array(publicAttachmentSchema).max(5).optional(),
  uploadToken: z.string().uuid().optional(),
  targetDepartmentId: z.string().cuid({ message: "Phòng ban không hợp lệ" }).optional(),
  recaptchaToken: z.string().max(2048).optional(),
  website: z.string().max(0, "bot").optional(), // honeypot — must stay empty
}).strict();

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});

// ─── User schemas ─────────────────────────────────────────────────────────────

export const updateUserRoleSchema = z.object({
  role: z.enum(ROLE_VALUES),
});

export const updateUserExtraRolesSchema = z.object({
  extraRoles: z.array(z.enum(EXTRA_ROLE_VALUES)).max(20),
});

export const createUserSchema = z.object({
  email: z.string().trim().email().transform((v) => canonicalEmail(v)),
  name: z.string().min(1).max(100).trim().optional(),
  role: z.enum(ROLE_VALUES),
  departmentId: z.string().nullable().optional(),
  password: z.string().min(8).max(128).optional(),
  extraRoles: z.array(z.enum(EXTRA_ROLE_VALUES)).max(20).optional(),
}).strict();

export const updateUserSchema = z.object({
  role: z.enum(ROLE_VALUES).optional(),
  name: z.string().min(1).max(100).trim().optional(),
  email: z.string().trim().email().transform((v) => canonicalEmail(v)).optional(),
  departmentId: z.string().nullable().optional(),
  managerId: z.string().nullable().optional(),
  isDeptHead: z.boolean().optional(),
  notifPref: z.enum(["EMAIL", "TEAMS", "BOTH"]).optional(),
}).strict();

export const updatePreferencesSchema = z.object({
  notifPref: z.enum(["EMAIL", "TEAMS", "BOTH"]),
});

// ─── Comment schemas ──────────────────────────────────────────────────────────

export const createCommentSchema = z.object({
  body: z.string().min(1).max(5000).trim(),
  isInternal: z.boolean().default(false),
});

export const updateCommentSchema = z.object({
  body: z.string().min(1).max(5000).trim(),
});

// ─── Approval schemas ─────────────────────────────────────────────────────────

export const approvalDecisionSchema = z.object({
  comment: z.string().max(500).trim().optional(),
});

// ─── CSAT schemas ─────────────────────────────────────────────────────────────

export const csatSubmitSchema = z.object({
  token: z.string().min(1),
  score: z.number().int().min(1).max(5),
  comment: z.string().max(1000).trim().optional(),
});

// ─── Department schemas ───────────────────────────────────────────────────────

export const createDepartmentSchema = z.object({
  slug: z.string().min(1).max(20).toUpperCase(),
  displayName: z.string().min(1).max(100).trim(),
  icon: z.string().max(50).default("building"),
  showInPicker: z.boolean().optional(),
  sla: z.object({
    criticalRespondH: z.number().int().positive().default(4),
    criticalResolveH: z.number().int().positive().default(8),
    highRespondH: z.number().int().positive().default(8),
    highResolveH: z.number().int().positive().default(24),
    mediumRespondH: z.number().int().positive().default(24),
    mediumResolveH: z.number().int().positive().default(72),
    lowRespondH: z.number().int().positive().default(72),
    lowResolveH: z.number().int().positive().default(120),
  }).optional(),
  agentIds: z.array(z.string()).max(100).transform((ids) => Array.from(new Set(ids))).optional(),
}).strict();

export const updateDepartmentSchema = createDepartmentSchema.partial().omit({ slug: true }).extend({
  depthOverride: z.number().int().min(2).max(3).nullable().optional(),
});

// ─── Service Catalog schemas ──────────────────────────────────────────────────

const formFieldSchema = z.object({
  key: z.string().min(1).max(50),
  label: z.string().min(1).max(100),
  type: z.enum(["text", "textarea", "select", "checkbox", "date"]),
  options: z.array(z.string()).optional(),
  required: z.boolean().default(false),
  placeholder: z.string().optional(),
});

export const createCatalogItemSchema = z.object({
  slug: z.string().min(1).max(50),
  name: z.string().min(1).max(200).trim(),
  description: z.string().max(500).trim().optional(),
  icon: z.string().max(50).optional(),
  category: z.enum(CATEGORY_VALUES).default("Others"),
  defaultPriority: z.enum(PRIORITY_VALUES).default("MEDIUM"),
  formSchema: z.array(formFieldSchema).default([]),
  requiresApproval: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
});

export const updateCatalogItemSchema = createCatalogItemSchema.partial();

// ─── Knowledge Base schemas ───────────────────────────────────────────────────

export const createArticleSchema = z.object({
  title: z.string().min(1).max(300).trim(),
  content: z.string().min(1).max(50_000).trim(),
  departmentId: z.string().nullable().optional(),
  tags: z.array(z.string().max(30)).max(10).default([]),
  isPublished: z.boolean().default(false),
  isPendingReview: z.boolean().default(false),
});

export const articlePreconditionSchema = z.object({
  updatedAt: z.string().datetime(),
});

export const updateArticleSchema = createArticleSchema.partial().merge(articlePreconditionSchema);

// ─── Journey schemas ──────────────────────────────────────────────────────────

function parseDateInput(v: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [year, month, day] = v.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
      return new Date(Number.NaN);
    }
    return date;
  }
  return new Date(v);
}

const dateInputSchema = z.string()
  .refine((v) => !Number.isNaN(parseDateInput(v).getTime()), "Invalid date")
  .transform(parseDateInput);

const journeyStepInput = z.object({
  title: z.string().min(1).max(200).trim(),
  description: z.string().max(500).trim().optional(),
  departmentId: z.string().optional(),
  assigneeId: z.string().optional(),
  order: z.number().int().min(0),
  dueDate: dateInputSchema.optional(),
});

export const createJourneySchema = z.object({
  type: z.enum(["ONBOARDING", "OFFBOARDING", "TRANSFER"]),
  employeeName: z.string().min(1).max(200).trim(),
  employeeEmail: z.string().email().optional(),
  departmentId: z.string().optional(),
  startDate: dateInputSchema,
  steps: z.array(journeyStepInput).min(1).max(50),
});

// ─── Reports schema ───────────────────────────────────────────────────────────

export const reportQuerySchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  departmentId: z.string().optional(),
  ids: z.string().optional(),
  format: z.enum(["json", "csv"]).default("csv"),
});

export const bulkActionSchema = z.object({
  action: z.enum(["assign", "close"]),
  ids: z.array(z.string()).min(1).max(100),
  assigneeId: z.string().optional(),
});

// ─── Room & Booking schemas ───────────────────────────────────────────────────

export const ROOM_TYPE_VALUES = ["Normal", "VIP"] as const;
export const ROOM_STATUS_VALUES = ["Available", "Unavailable"] as const;
export const BOOKING_STATUS_VALUES = ["PENDING", "PENDING_TEABREAK", "APPROVED", "REJECTED", "CANCELLED"] as const;
export const AMENITY_VALUES = [
  "Video Conferencing Facilities",
  "Projector and Screen",
  "Audio-Visual Equipment",
  "Catering Services (if available)",
  "Electrical Outlets",
  "Whiteboard or Flipchart",
] as const;

/** Max duration of a single booking, in hours. */
export const MAX_BOOKING_HOURS = 12;
/** Max window a calendar query may span, in days. */
const MAX_BOOKING_QUERY_DAYS = 62;

export const roomQuerySchema = z.object({
  minCapacity: z.coerce.number().int().min(0).max(10000).optional(),
  roomType: z.enum(ROOM_TYPE_VALUES).optional(),
  status: z.enum(ROOM_STATUS_VALUES).optional(),
  amenities: z.string().max(200).optional(), // comma-separated list, e.g. "TV,PROJECTOR"
});

// Room IDs come from a fixed admin-managed catalog (not necessarily cuid).
const roomIdSchema = z.string().trim().min(1).max(64);

export const bookingQuerySchema = z.object({
  from: z.string().datetime({ offset: true }),
  to: z.string().datetime({ offset: true }),
  roomId: roomIdSchema.optional(),
})
  .refine((v) => new Date(v.to) > new Date(v.from), { message: "Khoảng thời gian không hợp lệ", path: ["to"] })
  .refine(
    (v) => new Date(v.to).getTime() - new Date(v.from).getTime() <= MAX_BOOKING_QUERY_DAYS * 24 * 3600 * 1000,
    { message: `Khoảng thời gian tối đa ${MAX_BOOKING_QUERY_DAYS} ngày`, path: ["to"] },
  );

export const createBookingSchema = z.object({
  roomId: roomIdSchema,
  title: z.string().trim().min(1, "Tiêu đề cuộc họp là bắt buộc").max(200),
  purpose: z.string().trim().max(2000).optional(),
  attendeesNumber: z.coerce.number().int().min(1).max(10000).optional(),
  startTime: z.string().datetime({ offset: true }),
  endTime: z.string().datetime({ offset: true }),
  departmentId: z.string().optional(),
  detail: z.string().optional().nullable(),
  cc: z.any().optional().nullable(),
  ccEmails: z.any().optional().nullable(),
  attendees: z.any().optional(),
  msTeamsMeeting: z.string().optional().nullable(),
  external: z.any().optional(),
  isTeabreakRequested: z.boolean().optional(),
  externalEmails: z.array(z.string().email()).optional().default([]),
  requiresTeabreak: z.boolean().optional(),
  teabreakBudgetPerPerson: z.union([z.string(), z.number()]).optional(),
  confirmLunchMeeting: z.boolean().optional(),
}).strict()
  .refine((v) => new Date(v.endTime) > new Date(v.startTime), { message: "Giờ kết thúc phải sau giờ bắt đầu", path: ["endTime"] })
  // Allow a 60s grace so a booking created "for now" isn't rejected by clock skew.
  .refine((v) => new Date(v.startTime).getTime() > Date.now() - 60_000, { message: "Không thể đặt phòng trong quá khứ", path: ["startTime"] })
  .refine(
    (v) => new Date(v.endTime).getTime() - new Date(v.startTime).getTime() <= MAX_BOOKING_HOURS * 3600 * 1000,
    { message: `Thời lượng đặt tối đa ${MAX_BOOKING_HOURS} giờ`, path: ["endTime"] },
  );

export const updateBookingStatusSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED", "CANCELLED"]),
  // Lý do từ chối / hủy phòng — bắt buộc khi REJECTED hoặc CANCELLED.
  reason: z.string().trim().max(500, "Lý do tối đa 500 ký tự").optional(),
}).strict().superRefine((v, ctx) => {
  if (v.status === "REJECTED" && !v.reason) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Vui lòng nhập lý do từ chối",
      path: ["reason"],
    });
  }
  if (v.status === "CANCELLED" && !v.reason) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Vui lòng nhập lý do hủy phòng",
      path: ["reason"],
    });
  }
});

export const bookingApprovedJobSchema = z.object({
  bookingId: z.string().optional(),
  to: z.string().optional(),
  userEmail: z.string().optional(),
  email: z.string().optional(),
  title: z.string().optional(),
  subject: z.string().optional(),
  userName: z.string().optional(),
  organizerName: z.string().optional(),
  roomName: z.string().optional().default("Phòng họp"),
  meetingTime: z.string().optional().default(""),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  isTeabreakRequested: z.boolean().optional(),
  teabreakBudget: z.string().optional().nullable(),
  attendeesNumber: z.number().optional().nullable(),
  description: z.string().optional().nullable(),
  detail: z.string().optional().nullable(),
  cc: z.any().optional().nullable(),
  ccEmails: z.any().optional().nullable(),
  data: z.any().optional(),
}).passthrough();

export const bookingRejectedJobSchema = z.object({
  bookingId: z.string().optional(),
  userId: z.string().optional(),
  to: z.string().optional(),
  userEmail: z.string().optional(),
  email: z.string().optional(),
  title: z.string().optional(),
  subject: z.string().optional(),
  userName: z.string().optional(),
  organizerName: z.string().optional(),
  organizerEmail: z.string().optional(),
  roomName: z.string().optional().default("Phòng họp"),
  meetingTime: z.string().optional().default(""),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  isTeabreakRequested: z.boolean().optional(),
  teabreakBudget: z.string().optional().nullable(),
  attendeesNumber: z.number().optional().nullable(),
  description: z.string().optional().nullable(),
  detail: z.string().optional().nullable(),
  cc: z.any().optional().nullable(),
  ccEmails: z.any().optional().nullable(),
  reason: z.string().optional().nullable(),
  data: z.any().optional(),
}).passthrough();

export type BookingApprovedJobData = z.infer<typeof bookingApprovedJobSchema>;
export type BookingRejectedJobData = z.infer<typeof bookingRejectedJobSchema>;


const internalEmail = z.string().trim().toLowerCase().email().refine(
  (e) => isAllowedInternalEmail(e),
  { message: `Email phải thuộc domain: ${configuredAllowedDomains.join(", ")}` },
);

export const graphBookingSyncSchema = z.object({
  subject: z.string().trim().min(1, "Tiêu đề cuộc họp là bắt buộc").max(200),
  startTime: z.string().datetime({ offset: true }),
  endTime: z.string().datetime({ offset: true }),
  roomId: z.string().trim().min(1),
  attendeesNumber: z.coerce.number().int().min(1).max(10000).optional(),
  attendees: z.array(internalEmail).max(50).default([]),
  detail: z.string().optional().nullable(),
  purpose: z.string().optional().nullable(),
  cc: z.any().optional().nullable(),
  ccEmails: z.any().optional().nullable(),
  msTeamsMeeting: z.string().optional().nullable(),
  external: z.any().optional(),
  isTeabreakRequested: z.boolean().optional(),
  externalEmails: z.array(z.string().email()).optional().default([]),
  requiresTeabreak: z.boolean().optional(),
  confirmLunchMeeting: z.boolean().optional(),
}).strict()
  .refine((v) => new Date(v.endTime) > new Date(v.startTime), { message: "Giờ kết thúc phải sau giờ bắt đầu", path: ["endTime"] })
  .refine(
    (v) => new Date(v.endTime).getTime() - new Date(v.startTime).getTime() <= MAX_BOOKING_HOURS * 3600 * 1000,
    { message: `Thời lượng đặt tối đa ${MAX_BOOKING_HOURS} giờ`, path: ["endTime"] },
  );
export const updateBookingDetailSchema = z.object({
  roomId: roomIdSchema,
  title: z.string().trim().min(1, "Tiêu đề cuộc họp là bắt buộc").max(200),
  purpose: z.string().trim().max(2000).optional(),
  attendeesNumber: z.coerce.number().int().min(1).max(10000).optional(),
  startTime: z.string().datetime({ offset: true }),
  endTime: z.string().datetime({ offset: true }),
  departmentId: z.string().optional(),
  detail: z.string().optional().nullable(),
  cc: z.any().optional().nullable(),
  ccEmails: z.any().optional().nullable(),
  attendees: z.any().optional(),
  msTeamsMeeting: z.string().optional().nullable(),
  external: z.any().optional(),
  isTeabreakRequested: z.boolean().optional(),
  externalEmails: z.array(z.string().email()).optional().default([]),
  requiresTeabreak: z.boolean().optional(),
  confirmLunchMeeting: z.boolean().optional(),
}).strict()
  .refine((v) => new Date(v.endTime) > new Date(v.startTime), { message: "Giờ kết thúc phải sau giờ bắt đầu", path: ["endTime"] })
  .refine((v) => new Date(v.startTime).getTime() > Date.now() - 60_000, { message: "Không thể dời lịch họp về thời gian trong quá khứ", path: ["startTime"] })
  .refine(
    (v) => new Date(v.endTime).getTime() - new Date(v.startTime).getTime() <= MAX_BOOKING_HOURS * 3600 * 1000,
    { message: `Thời lượng đặt tối đa ${MAX_BOOKING_HOURS} giờ`, path: ["endTime"] },
  );

export const updateGraphBookingSyncSchema = z.object({
  subject: z.string().trim().min(1, "Tiêu đề cuộc họp là bắt buộc").max(200),
  startTime: z.string().datetime({ offset: true }),
  endTime: z.string().datetime({ offset: true }),
  roomId: z.string().trim().min(1),
  attendeesNumber: z.coerce.number().int().min(1).max(10000).optional(),
  attendees: z.array(internalEmail).max(50).default([]),
  detail: z.string().optional().nullable(),
  purpose: z.string().optional().nullable(),
  cc: z.any().optional().nullable(),
  ccEmails: z.any().optional().nullable(),
  msTeamsMeeting: z.string().optional().nullable(),
  external: z.any().optional(),
  isTeabreakRequested: z.boolean().optional(),
  externalEmails: z.array(z.string().email()).optional().default([]),
  requiresTeabreak: z.boolean().optional(),
  confirmLunchMeeting: z.boolean().optional(),
}).strict()
  .refine((v) => new Date(v.endTime) > new Date(v.startTime), { message: "Giờ kết thúc phải sau giờ bắt đầu", path: ["endTime"] })
  .refine((v) => new Date(v.startTime).getTime() > Date.now() - 60_000, { message: "Không thể dời lịch họp về thời gian trong quá khứ", path: ["startTime"] })
  .refine(
    (v) => new Date(v.endTime).getTime() - new Date(v.startTime).getTime() <= MAX_BOOKING_HOURS * 3600 * 1000,
    { message: `Thời lượng đặt tối đa ${MAX_BOOKING_HOURS} giờ`, path: ["endTime"] },
  );
