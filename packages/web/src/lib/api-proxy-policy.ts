export const UPSTREAM_TIMEOUT_MS = 30_000;
// content-disposition: giữ tên file khi tải (Thy 04/11 — trước bị bỏ ⇒ file tải về mang tên đường dẫn "order.xlsx").
// x-total-rows: số dòng dữ liệu của báo cáo xuất file (Business Trip đối soát) để FE phát hiện tháng rỗng.
export const RESPONSE_HEADER_ALLOWLIST = ["cache-control", "content-disposition", "content-type", "retry-after", "www-authenticate", "x-idempotent-replay", "x-total-rows"];
export const VALID_PROXY_ROLES = new Set(["USER", "AGENT", "IT", "SECURITY", "DEPT_ADMIN", "ADMIN", "ROOM_APPROVER", "APPROVER"]);

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{16,80}$/;
// Dau hai cham duoc phep vi khoa nhan vien cua module dong phuc co dang
// "PA:<id>" / "MB:<id>" (api/src/schemas-uniform.ts:117). Ky tu nay khong tao
// duoc duong dan thoat thu muc (chi "." va ".." lam duoc, da chan rieng ben duoi)
// va khong chen duoc xuong dong vao header. Bo no ra thi moi route ho so nhan
// vien tra 404 truoc khi cham toi API.
const SAFE_SEGMENT_RE = /^[A-Za-z0-9._~:-]+$/;
const EMPTY_METHODS = new Set<string>();
const READ_METHODS = new Set(["GET", "HEAD"]);
const POST_METHODS = new Set(["POST"]);
const COLLECTION_METHODS = new Set(["GET", "HEAD", "POST"]);
const ITEM_METHODS = new Set(["GET", "HEAD", "PATCH", "DELETE"]);
const FULL_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]);
const PUBLIC_API_ALLOWLIST: Record<string, ReadonlySet<string>> = {
  "public/requests": COLLECTION_METHODS,
  "public/requests/track-link": POST_METHODS,
  "public/requests/by-email": READ_METHODS,
  "public/requests/by-phrase": READ_METHODS,
  "public/csat/submit": POST_METHODS,
  "public/departments": READ_METHODS,
  "public/bookings/confirm-info": READ_METHODS,
  "public/bookings/confirm": POST_METHODS,
};

export function cleanHeaderValue(value: unknown, max = 256) {
  if (typeof value !== "string") return "";
  const clean = value.normalize("NFKC").trim();
  return clean && clean.length <= max && !/[\r\n]/.test(clean) ? clean : "";
}

export function isSafeProxyPath(path: string[] | undefined) {
  return !!path?.length && path.every((segment) =>
    segment !== "." &&
    segment !== ".." &&
    SAFE_SEGMENT_RE.test(segment) &&
    !segment.includes("/") &&
    !segment.includes("\\")
  );
}

export function isPublicApiPath(method: string, path: string[]) {
  if (!path.length) return false;
  const [root] = path.map((segment) => segment.toLowerCase());
  const m = method.toUpperCase();
  const isRead = m === "GET" || m === "HEAD";
  const publicMethods = PUBLIC_API_ALLOWLIST[path.map((segment) => segment.toLowerCase()).join("/")];
  if (publicMethods) return publicMethods.has(m);
  if (root === "health") return isRead;
  // catalog/admin-all and catalog/members require auth — do not expose as public
  if (root === "catalog" && (path[1]?.toLowerCase() === "admin-all" || path[1]?.toLowerCase() === "members")) return false;
  if (root === "catalog" || root === "knowledge") return isRead;
  if ((root === "business-trips" || root === "business-trip") && path[1]?.toLowerCase() === "track") return isRead;
  if (root === "upload") return m === "POST";
  return false;
}

export function getAllowedProxyMethods(path: string[]): ReadonlySet<string> {
  const normalized = path.map((segment) => segment.toLowerCase());
  const [root, second, third] = normalized;
  const joined = normalized.join("/");

  const publicMethods = PUBLIC_API_ALLOWLIST[joined];
  if (publicMethods) return publicMethods;
  if (root === "health" || root === "stats") return READ_METHODS;
  if (root === "bot") {
    if (second === "chat" || second === "n8n") return POST_METHODS;
    if (second === "config-status") return READ_METHODS;
    return EMPTY_METHODS;
  }
  if (root === "upload") return second === "files" ? POST_METHODS : EMPTY_METHODS;
  if (root === "catalog") {
    if (second === "members") {
      if (third === "reset") return POST_METHODS;
      return FULL_METHODS;
    }
    return normalized.length === 1 ? COLLECTION_METHODS : normalized.length === 2 ? ITEM_METHODS : EMPTY_METHODS;
  }
  if (root === "knowledge") {
    if (normalized.length === 1) return COLLECTION_METHODS;
    if (second === "import") return POST_METHODS;
    return normalized.length === 2 ? ITEM_METHODS : EMPTY_METHODS;
  }
  if (root === "requests") {
    if (normalized.length === 1) return COLLECTION_METHODS;
    if (second === "bulk") return POST_METHODS;
    if (normalized.length === 2) return new Set(["GET", "HEAD", "PATCH"]);
    if (third === "assignable-users") return READ_METHODS;
    if (["claim", "assign", "request-approval", "complete", "close", "accept", "hold", "resume", "cancel"].includes(third)) return POST_METHODS;
    if (third === "comments") return COLLECTION_METHODS;
    if (third === "audit") return READ_METHODS;
    if (third === "watchers") return FULL_METHODS;
    if (third === "steps") {
      // GET /requests/:id/steps  POST /requests/:id/steps
      if (normalized.length === 3) return COLLECTION_METHODS;
      // PATCH /requests/:id/steps/:stepId  DELETE /requests/:id/steps/:stepId
      if (normalized.length === 4) return new Set(["PATCH", "DELETE"]);
      // POST /requests/:id/steps/:stepId/claim  POST /requests/:id/steps/:stepId/advance
      if (normalized.length === 5 && (normalized[4] === "claim" || normalized[4] === "advance")) return POST_METHODS;
    }
    return EMPTY_METHODS;
  }
  // Uniform — module quan ly dong phuc. Route that nam o
  // packages/api/src/index.ts:198-202; giu danh sach nay khop voi 5 router do.
  // Quen khai o day thi proxy tra 404 TRUOC khi cham toi API, khong phai 403.
  if (root === "uniform") {
    const fourth = normalized[3];
    if (second === "catalog") {
      // items: GET|POST · items/:id: PATCH · sizes: POST · sizes/:id: PATCH|DELETE · combos: GET|POST
      if (third === "items") return normalized.length === 3 ? COLLECTION_METHODS : normalized.length === 4 ? new Set(["PATCH"]) : EMPTY_METHODS;
      if (third === "sizes") return normalized.length === 3 ? POST_METHODS : normalized.length === 4 ? new Set(["PATCH", "DELETE"]) : EMPTY_METHODS;
      return EMPTY_METHODS;
    }
    if (second === "documents") {
      // Tài liệu tham khảo (29/10/2026) — /: GET · /upload: POST · /:id/file: GET · /:id/{replace,remove}: POST
      if (normalized.length === 2) return READ_METHODS;
      // /support: GET|POST — SĐT liên hệ hỗ trợ in cuối mail đồng phục (16/11/2026)
      if (normalized.length === 3) return third === "upload" ? POST_METHODS : third === "support" ? COLLECTION_METHODS : EMPTY_METHODS;
      if (normalized.length === 4) {
        if (fourth === "file") return READ_METHODS;
        return fourth === "replace" || fourth === "remove" ? POST_METHODS : EMPTY_METHODS;
      }
      return EMPTY_METHODS;
    }
    if (second === "policies") {
      // /: GET|POST · /:id: GET · /:id/activate|archive: POST
      // adjustments: POST · adjustments/:employeeKey: GET
      // drafts|parse-excel|ai-suggest: POST · template.xlsx|ai-status: GET
      // /:id/{save,delete,attachments}: POST · /:id/attachments/:attId: GET · …/:attId/delete: POST
      if (normalized.length === 2) return COLLECTION_METHODS;
      if (normalized.length === 3) {
        return ["adjustments", "drafts", "parse-excel", "ai-suggest"].includes(third ?? "") ? POST_METHODS : READ_METHODS;
      }
      if (normalized.length === 4) {
        if (third === "adjustments") return READ_METHODS;
        return ["activate", "archive", "save", "delete", "attachments"].includes(fourth ?? "") ? POST_METHODS : EMPTY_METHODS;
      }
      if (normalized.length === 5 && fourth === "attachments") return READ_METHODS;
      if (normalized.length === 6 && fourth === "attachments" && normalized[5] === "delete") return POST_METHODS;
      return EMPTY_METHODS;
    }
    if (second === "employees") {
      // search|secretary-lookup: GET · :key/{entitlement,dossier,history,sizes}: GET
      // external/list: GET · external: POST · external/:id: PATCH · workday-pull: POST (lấy người mới ngay, 31/10/2026)
      if (normalized.length === 3) {
        if (third === "search" || third === "topup" || third === "secretary-lookup") return READ_METHODS;
        if (third === "external" || third === "workday-pull") return POST_METHODS;
        return EMPTY_METHODS;
      }
      if (normalized.length === 4) {
        if (third === "external") return fourth === "list" ? READ_METHODS : new Set(["PATCH"]);
        return ["entitlement", "dossier", "history", "sizes"].includes(fourth ?? "") ? READ_METHODS : EMPTY_METHODS;
      }
      return EMPTY_METHODS;
    }
    if (second === "requests") {
      // /: GET|POST · /:id: GET · /:id/{submit,approve,issue,receive,exchange,cancel,close}: POST (exchange: thư ký đổi size sau khi nhận, 03/10/2026; close: HC đóng, 23/10/2026)
      // /issue-batch, /site-commanders: POST · /issue-queue, /om-codes, /me, /follow-up-pending: GET
      if (normalized.length === 2) return COLLECTION_METHODS;
      if (normalized.length === 3) return third === "issue-batch" || third === "site-commanders" ? POST_METHODS : READ_METHODS;
      // /handbacks/resolve: POST — HC xử lý cả bộ trả kho / chuyển (02/11/2026)
      if (normalized.length === 4 && third === "handbacks" && fourth === "resolve") return POST_METHODS;
      // /handbacks/held: GET — đồ thư ký đang giữ, chưa có người nhận (18/11/2026)
      if (normalized.length === 4 && third === "handbacks" && fourth === "held") return READ_METHODS;
      if (normalized.length === 4) {
        // handback: thư ký trả kho / chuyển người khác món đã nhận (02/11/2026)
        // remove-employee: HC xoá người có hồ sơ tuyển bị huỷ trên Workday (16/11/2026)
        return ["submit", "approve", "issue", "receive", "exchange", "handback", "cancel", "close", "remove-employee"].includes(fourth ?? "") ? POST_METHODS : EMPTY_METHODS;
      }
      // /exchanges: GET (length 3 ở trên) · /exchanges/:exId/resolve: POST — đổi size
      if (normalized.length === 5 && third === "exchanges" && normalized[4] === "resolve") return POST_METHODS;
      // /handbacks: GET · /handbacks/:hbId/resolve: POST — trả kho / chuyển người (02/11/2026)
      if (normalized.length === 5 && third === "handbacks" && normalized[4] === "resolve") return POST_METHODS;
      // /cancel-requests/:cid/{resolve,withdraw}: POST — P.HC duyệt / từ chối, thư ký rút đề nghị huỷ (17/11/2026)
      if (normalized.length === 5 && third === "cancel-requests" && ["resolve", "withdraw"].includes(normalized[4])) return POST_METHODS;
      return EMPTY_METHODS;
    }
    if (second === "campaigns") {
      // Chiến dịch đồng phục (04/11/2026) — packages/api/src/routes/uniform-campaigns.ts
      const n = normalized.length;
      const R = READ_METHODS, P = POST_METHODS;
      if (n === 2) return COLLECTION_METHODS; // GET list · POST tạo
      if (n === 3 && third === "hc-delivery") return new Set(["GET", "HEAD", "POST"]); // nơi nhận hàng của HC (16/11/2026)
      if (n === 3 && third === "special-todo") return R; // việc cần làm: cấp đặc biệt (23/11/2026)
      if (n === 4 && third === "audience" && fourth === "people") return R; // danh sách người đã lọc theo tiêu chí (18/11/2026)
      if (n === 3) return third === "suppliers" || third === "audience" ? R : new Set(["GET", "HEAD", "PUT", "DELETE"]); // /:id GET|PUT|DELETE (xoá: Nháp / Đang đăng ký)
      if (n === 4) {
        if (["open-preview", "delete-preview", "events", "close-preview", "summary", "shipping", "stock", "review-preview", "reviews"].includes(fourth)) return R;
        if (["open", "remind", "deadline", "close", "order", "eta", "files", "receive", "review-open", "review-refresh", "review-close", "new-hires"].includes(fourth)) return P; // new-hires: bật/tắt bổ sung người mới (20/11/2026)
        if (fourth === "reserves") return new Set(["PUT"]);
        if (fourth === "special") return new Set(["GET", "HEAD", "POST"]); // cấp đặc biệt: danh sách · tạo / đề nghị (23/11/2026)
        return EMPTY_METHODS;
      }
      if (n === 5) {
        if (fourth === "stock") return normalized[4] === "in" || normalized[4] === "out" ? P : EMPTY_METHODS;
        if (fourth === "special") return normalized[4] === "route" ? R : EMPTY_METHODS; // gợi ý đơn vị + thư ký nhận hàng
        return fourth === "files" || fourth === "units" || fourth === "export" ? R : EMPTY_METHODS;
      }
      if (n === 6 && fourth === "special") return ["approve", "reject", "withdraw", "cancel", "confirm", "receipts"].includes(normalized[5]) ? P : EMPTY_METHODS;
      if (n === 6 && fourth === "docs") return normalized[5] === "receive" || normalized[5] === "cancel" ? P : EMPTY_METHODS;
      if (n === 6 && fourth === "units") {
        const sixth = normalized[5];
        if (sixth === "entries") return new Set(["PUT"]);
        if (sixth === "suggest" || sixth === "shipment" || sixth === "move-targets" || sixth === "receive-list.xlsx") return R; // receive-list: danh sách nhận hàng (23/11/2026)
        if (["submit", "withdraw", "approve", "return", "assign", "reopen", "ship", "confirm", "return-slip", "receipts", "review-mark", "review-unmove", "review-confirm", "review-wait"].includes(sixth)) return P;
      }
      // /:id/units/:unitId/receipts/:fileId — xoá ảnh chứng từ ký nhận khi chưa xác nhận (Thy 09/11/2026)
      if (n === 7 && fourth === "units" && normalized[5] === "receipts") return new Set(["DELETE"]);
      return EMPTY_METHODS;
    }
    if (second === "audit") {
      // /: GET (nhật ký thay đổi) · /sync-runs: GET (lịch sử đồng bộ Workday) — chỉ đọc
      if (normalized.length === 2) return READ_METHODS;
      if (normalized.length === 3 && third === "sync-runs") return READ_METHODS;
      return EMPTY_METHODS;
    }
    if (second === "stock") {
      // balance|transactions|report|report.csv: GET · receipt|return|adjust: POST
      // suppliers, documents: GET|POST · documents/:id: GET · documents/:id/void: POST · documents/:id/export.xlsx: GET
      if (third === "documents" && normalized.length === 4) return READ_METHODS;
      if (third === "documents" && normalized.length === 5) {
        const action = normalized[4];
        return action === "void" ? POST_METHODS : action === "export.xlsx" ? READ_METHODS : EMPTY_METHODS;
      }
      if (normalized.length !== 3) return EMPTY_METHODS;
      if (third === "suppliers" || third === "documents") return COLLECTION_METHODS;
      if (["balance", "transactions", "report", "report.csv", "fy", "fy.xlsx", "issuance", "issuance.xlsx"].includes(third ?? "")) return READ_METHODS;
      if (["receipt", "return", "adjust"].includes(third ?? "")) return POST_METHODS;
      return EMPTY_METHODS;
    }
    if (second === "extra-issues") {
      // Cấp phát sinh HC nhập thẳng (20/10/2026) — /: GET|POST · /last-sizes: GET · /:id/cancel: POST
      if (normalized.length === 2) return COLLECTION_METHODS;
      if (normalized.length === 3 && third === "last-sizes") return READ_METHODS;
      if (normalized.length === 4 && fourth === "cancel") return POST_METHODS;
      return EMPTY_METHODS;
    }
    if (second === "permissions") {
      // /: GET · /search-users: GET · /orgs: GET · /roles: POST · /scopes: POST
      if (normalized.length === 2) return READ_METHODS;
      if (normalized.length === 3) {
        if (third === "search-users" || third === "orgs") return READ_METHODS;
        if (third === "roles" || third === "scopes") return POST_METHODS;
      }
      return EMPTY_METHODS;
    }
    return EMPTY_METHODS;
  }
  if (root === "uniform-permissions") {
    // /: GET · /search-users: GET · /orgs: GET · /roles: POST · /scopes: POST
    // /secretary-suggestions: GET · /secretary-suggestions/approve|auto-assign: POST
    // /project-people: GET · /assign-secretary: POST — gán tay thư ký cho dự án
    // /org-people: GET · /assign-dept-secretary: POST — admin phòng ban theo đơn vị (31/10/2026)
    if (normalized.length === 1) return READ_METHODS;
    if (normalized.length === 2) {
      // /explain, /explain-suggest: GET — tra "người này có quyền gì, vì sao" + gợi ý khi gõ (08/10/2026)
      if (second === "search-users" || second === "orgs" || second === "secretary-suggestions" || second === "project-people" || second === "org-people" || second === "explain" || second === "explain-suggest") return READ_METHODS;
      if (second === "roles" || second === "scopes" || second === "assign-secretary" || second === "assign-dept-secretary") return POST_METHODS;
    }
    // /secretary-suggestions/approve: POST — duyệt đề xuất thư ký (03/10/2026)
    if (normalized.length === 3 && second === "secretary-suggestions" && (third === "approve" || third === "auto-assign")) return POST_METHODS;
    // Mail nhóm (30/10/2026) — /mail-groups: GET|POST · /mail-groups/:userId/sync|remove: POST
    if (second === "mail-groups") {
      if (normalized.length === 2) return COLLECTION_METHODS;
      if (normalized.length === 4 && (normalized[3] === "sync" || normalized[3] === "remove")) return POST_METHODS;
    }
    return EMPTY_METHODS;
  }
  if (root === "approvals") return (second === "pending" || second === "history") ? READ_METHODS : POST_METHODS;
  if (root === "departments") {
    if (normalized.length === 1) return COLLECTION_METHODS;
    if (["me", "stats", "orgtree", "list", "all"].includes(second)) return READ_METHODS;
    if (second === "bulk-picker") return new Set(["PATCH"]);
    if (third === "stats") return READ_METHODS;
    if (third === "tree") return READ_METHODS;
    if (normalized.length === 4 && third === "agents") return new Set(["DELETE"]);
    if (third === "agents") return POST_METHODS;
    return normalized.length === 2 ? new Set(["PATCH"]) : EMPTY_METHODS;
  }
  if (root === "users") {
    if (normalized.length === 1) return COLLECTION_METHODS;
    if (second === "me" && third === "preferences") return new Set(["PATCH"]);
    if (second === "search") return READ_METHODS;
    if (third === "extra-roles") return new Set(["PUT"]);
    if (third === "set-password") return new Set(["PUT"]);
    return normalized.length === 2 ? new Set(["PATCH", "DELETE"]) : EMPTY_METHODS;
  }
  if (root === "journeys") {
    if (normalized.length === 1) return COLLECTION_METHODS;
    if (second === "steps" && normalized[3] === "complete") return POST_METHODS;
    return normalized.length === 2 ? READ_METHODS : EMPTY_METHODS;
  }
  if (root === "admin") {
    if (second && ["sla-policies", "users", "departments", "licenses", "automation-rules", "report-schedules", "holidays", "csat"].includes(second)) {
      return FULL_METHODS;
    }
    return READ_METHODS;
  }
  if (root === "reports") return READ_METHODS;
  if (["assets", "changes", "comments", "documents", "holidays", "licenses", "problems", "report-schedules", "workflow-definitions", "workflow-instances", "automation-rules", "rooms", "bookings", "business-trips", "stationery"].includes(root)) {
    return FULL_METHODS;
  }
  return EMPTY_METHODS;
}

export function isTextLike(contentType: string) {
  const ct = contentType.toLowerCase();
  return !ct
    || ct.includes("application/json")
    || ct.includes("application/x-www-form-urlencoded")
    || ct.startsWith("text/");
}

export function normalizeIdempotencyKey(value: string | null) {
  if (value === null) return null;
  const normalized = value.normalize("NFKC").trim();
  return IDEMPOTENCY_KEY_RE.test(normalized) ? normalized : "";
}
