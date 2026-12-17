import { describe, expect, it } from "vitest";
import {
  cleanHeaderValue,
  getAllowedProxyMethods,
  isPublicApiPath,
  isSafeProxyPath,
  isTextLike,
  normalizeIdempotencyKey,
  RESPONSE_HEADER_ALLOWLIST,
  VALID_PROXY_ROLES,
} from "@/lib/api-proxy-policy";

describe("api proxy policy", () => {
  it("allows only intended public API roots and methods", () => {
    expect(isPublicApiPath("POST", ["public", "requests"])).toBe(true);
    expect(isPublicApiPath("post", ["Public", "Requests"])).toBe(true);
    expect(isPublicApiPath("GET", ["public", "requests"])).toBe(true);
    expect(isPublicApiPath("POST", ["public", "requests", "track-link"])).toBe(true);
    expect(isPublicApiPath("POST", ["public", "csat", "submit"])).toBe(true);
    expect(isPublicApiPath("POST", ["public", "unknown"])).toBe(false);
    expect(isPublicApiPath("GET", ["public", "csat", "submit"])).toBe(false);
    expect(isPublicApiPath("GET", ["health"])).toBe(true);
    expect(isPublicApiPath("GET", ["Health"])).toBe(true);
    expect(isPublicApiPath("get", ["health"])).toBe(true);
    expect(isPublicApiPath("HEAD", ["catalog"])).toBe(true);
    expect(isPublicApiPath("POST", ["catalog"])).toBe(false);
    expect(isPublicApiPath("GET", ["catalog", "members"])).toBe(false);
    expect(isPublicApiPath("GET", ["requests"])).toBe(false);
    expect(isPublicApiPath("GET", [])).toBe(false);
  });

  it("returns path-specific proxy methods for OPTIONS", () => {
    expect(Array.from(getAllowedProxyMethods(["health"]))).toEqual(["GET", "HEAD"]);
    expect(getAllowedProxyMethods(["health"]).has("DELETE")).toBe(false);
    expect(getAllowedProxyMethods(["public", "csat", "submit"]).has("POST")).toBe(true);
    expect(getAllowedProxyMethods(["public", "csat", "submit"]).has("GET")).toBe(false);
    expect(getAllowedProxyMethods(["requests", "req_1", "accept"]).has("POST")).toBe(true);
    expect(getAllowedProxyMethods(["requests", "req_1", "request-approval"]).has("POST")).toBe(true);
    expect(getAllowedProxyMethods(["requests", "req_1", "audit"]).has("DELETE")).toBe(false);
    expect(getAllowedProxyMethods(["catalog", "members"]).has("GET")).toBe(true);
    expect(getAllowedProxyMethods(["catalog", "members"]).has("POST")).toBe(true);
    expect(getAllowedProxyMethods(["catalog", "members", "reset"]).has("POST")).toBe(true);
    expect(getAllowedProxyMethods(["catalog", "members", "some-id"]).has("PATCH")).toBe(true);
    expect(getAllowedProxyMethods(["catalog", "members", "some-id"]).has("DELETE")).toBe(true);
    expect(getAllowedProxyMethods(["stationery", "me"]).has("GET")).toBe(true);
    expect(getAllowedProxyMethods(["stationery", "items"]).has("GET")).toBe(true);
    expect(getAllowedProxyMethods(["stationery", "items"]).has("POST")).toBe(true);
    expect(getAllowedProxyMethods(["stationery", "items", "item_1", "toggle-available"]).has("POST")).toBe(true);
    expect(getAllowedProxyMethods(["stationery", "requests"]).has("POST")).toBe(true);
    expect(getAllowedProxyMethods(["unknown"]).size).toBe(0);
  });

  it("forwards the download filename header", () => {
    expect(RESPONSE_HEADER_ALLOWLIST).toContain("content-disposition");
  });

  it("lets HC delete a uniform campaign but not its sub-resources", () => {
    expect(getAllowedProxyMethods(["uniform", "campaigns", "abc"]).has("DELETE")).toBe(true);
    expect(getAllowedProxyMethods(["uniform", "campaigns", "abc", "delete-preview"]).has("GET")).toBe(true);
    expect(getAllowedProxyMethods(["uniform", "campaigns", "abc", "delete-preview"]).has("DELETE")).toBe(false);
    expect(getAllowedProxyMethods(["uniform", "campaigns", "abc", "units", "u1"]).has("DELETE")).toBe(false);
    expect(getAllowedProxyMethods(["uniform", "campaigns", "audience"]).has("DELETE")).toBe(false);
    expect(getAllowedProxyMethods(["uniform", "campaigns", "suppliers"]).has("DELETE")).toBe(false);
  });

  it("rejects unsafe proxy path segments", () => {
    expect(isSafeProxyPath(["requests"])).toBe(true);
    expect(isSafeProxyPath([])).toBe(false);
    expect(isSafeProxyPath(["..", "internal"])).toBe(false);
    expect(isSafeProxyPath(["."])).toBe(false);
    expect(isSafeProxyPath(["public/requests"])).toBe(false);
    expect(isSafeProxyPath(["public\\requests"])).toBe(false);
    expect(isSafeProxyPath(["bad segment"])).toBe(false);
  });

  it("normalizes and bounds idempotency keys", () => {
    expect(normalizeIdempotencyKey("  abcdefghijklmnop  ")).toBe("abcdefghijklmnop");
    expect(normalizeIdempotencyKey("bad key with spaces")).toBe("");
    expect(normalizeIdempotencyKey("short")).toBe("");
    expect(normalizeIdempotencyKey(null)).toBeNull();
  });

  it("cleans identity header values without allowing CRLF injection", () => {
    expect(cleanHeaderValue("  user_123  ")).toBe("user_123");
    expect(cleanHeaderValue("user\r\nx-admin: true")).toBe("");
    expect(cleanHeaderValue("a".repeat(129), 128)).toBe("");
    expect(VALID_PROXY_ROLES.has(cleanHeaderValue(" agent ", 32).toUpperCase())).toBe(true);
  });

  it("classifies text-like payload content types", () => {
    expect(isTextLike("application/json; charset=utf-8")).toBe(true);
    expect(isTextLike("Application/JSON; charset=utf-8")).toBe(true);
    expect(isTextLike("text/plain")).toBe(true);
    expect(isTextLike("application/octet-stream")).toBe(false);
  });

  it("maps uniform module routes to the methods the API actually exposes", () => {
    const allowed = (path: string[]) => [...getAllowedProxyMethods(path)].sort();

    // catalog
    expect(allowed(["uniform", "catalog", "items"])).toEqual(["GET", "HEAD", "POST"]);
    expect(allowed(["uniform", "extra-issues"])).toEqual(["GET", "HEAD", "POST"]);
    expect(allowed(["uniform", "extra-issues", "abc123", "cancel"])).toEqual(["POST"]);
    expect(allowed(["uniform", "extra-issues", "abc123"])).toEqual([]);
    expect(allowed(["uniform", "extra-issues", "last-sizes"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "catalog", "items", "abc123"])).toEqual(["PATCH"]);
    expect(allowed(["uniform", "catalog", "sizes"])).toEqual(["POST"]);
    expect(allowed(["uniform", "catalog", "sizes", "abc123"])).toEqual(["DELETE", "PATCH"]);
    // Combo đã bị gỡ khỏi module (Thy chốt 23/09/2026) — phải KHÔNG còn đi qua proxy.
    expect(allowed(["uniform", "catalog", "combos"])).toEqual([]);
    expect(allowed(["uniform", "catalog", "unknown"])).toEqual([]);

    // documents — tai lieu tham khao HC tai len (29/10/2026)
    expect(allowed(["uniform", "documents"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "documents", "upload"])).toEqual(["POST"]);
    expect(allowed(["uniform", "documents", "abc123"])).toEqual([]);
    expect(allowed(["uniform", "documents", "abc123", "file"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "documents", "abc123", "replace"])).toEqual(["POST"]);
    expect(allowed(["uniform", "documents", "abc123", "remove"])).toEqual(["POST"]);
    expect(allowed(["uniform", "documents", "abc123", "delete"])).toEqual([]);

    // policies — /:id doc duoc, con adjustments la nhanh rieng
    expect(allowed(["uniform", "policies"])).toEqual(["GET", "HEAD", "POST"]);
    expect(allowed(["uniform", "policies", "abc123"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "policies", "abc123", "activate"])).toEqual(["POST"]);
    expect(allowed(["uniform", "policies", "abc123", "archive"])).toEqual(["POST"]);
    // Xoá BẢN NHÁP (API chỉ cho xoá DRAFT, cần quyền HC) — bản đã kích hoạt không xoá được.
    expect(allowed(["uniform", "policies", "abc123", "delete"])).toEqual(["POST"]);
    expect(allowed(["uniform", "policies", "adjustments"])).toEqual(["POST"]);
    expect(allowed(["uniform", "policies", "adjustments", "NV001"])).toEqual(["GET", "HEAD"]);

    // employees
    // đổi size
    expect(allowed(["uniform", "requests", "exchanges"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "requests", "exchanges", "ex1", "resolve"])).toEqual(["POST"]);
    expect(allowed(["uniform", "requests", "exchanges", "ex1", "other"])).toEqual([]);

    // audit: chỉ đọc
    expect(allowed(["uniform", "audit"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "audit", "sync-runs"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "audit", "abc123"])).toEqual([]);

    expect(allowed(["uniform", "employees", "search"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "employees", "topup"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "employees", "workday-pull"])).toEqual(["POST"]);
    expect(allowed(["uniform", "employees", "NV001", "entitlement"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "employees", "NV001", "dossier"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "employees", "NV001", "history"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "employees", "NV001", "sizes"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "employees", "NV001", "luong"])).toEqual([]);
    expect(allowed(["uniform", "employees", "external"])).toEqual(["POST"]);
    expect(allowed(["uniform", "employees", "external", "list"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "employees", "external", "abc123"])).toEqual(["PATCH"]);

    // requests — chuyen trang thai chi qua POST
    expect(allowed(["uniform", "requests"])).toEqual(["GET", "HEAD", "POST"]);
    expect(allowed(["uniform", "requests", "abc123"])).toEqual(["GET", "HEAD"]);
    // Cấp theo đợt (một OM cho nhiều yêu cầu) + hàng chờ cấp của HC.
    expect(allowed(["uniform", "requests", "issue-batch"])).toEqual(["POST"]);
    expect(allowed(["uniform", "requests", "issue-queue"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "requests", "follow-up-pending"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "requests", "om-codes"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "requests", "site-commanders"])).toEqual(["POST"]);
    expect(allowed(["uniform", "stock", "documents"])).toEqual(["GET", "HEAD", "POST"]);
    expect(allowed(["uniform", "stock", "issuance"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "stock", "issuance.xlsx"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "stock", "fy.xlsx"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "policies", "drafts"])).toEqual(["POST"]);
    expect(allowed(["uniform", "policies", "ai-suggest"])).toEqual(["POST"]);
    expect(allowed(["uniform", "policies", "template.xlsx"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "policies", "cmabc", "save"])).toEqual(["POST"]);
    expect(allowed(["uniform", "policies", "cmabc", "attachments", "cmatt"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "policies", "cmabc", "attachments", "cmatt", "delete"])).toEqual(["POST"]);
    expect(allowed(["uniform", "policies", "cmabc", "attachments", "cmatt", "x"])).toEqual([]);
    expect(allowed(["uniform", "stock", "suppliers"])).toEqual(["GET", "HEAD", "POST"]);
    expect(allowed(["uniform", "stock", "documents", "cmabc"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "stock", "documents", "cmabc", "void"])).toEqual(["POST"]);
    expect(allowed(["uniform", "stock", "documents", "cmabc", "export.xlsx"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "stock", "documents", "cmabc", "delete"])).toEqual([]);
    for (const action of ["submit", "approve", "issue", "receive", "cancel", "close"]) {
      expect(allowed(["uniform", "requests", "abc123", action])).toEqual(["POST"]);
    }
    expect(allowed(["uniform", "requests", "abc123", "delete"])).toEqual([]);

    // stock — doc va ghi tach bach
    expect(allowed(["uniform", "stock", "balance"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "stock", "transactions"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "stock", "report"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "stock", "report.csv"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "stock", "fy"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "stock", "receipt"])).toEqual(["POST"]);
    expect(allowed(["uniform", "stock", "return"])).toEqual(["POST"]);
    expect(allowed(["uniform", "stock", "adjust"])).toEqual(["POST"]);
    expect(allowed(["uniform", "stock"])).toEqual([]);

    // permissions — phân quyền module đồng phục
    expect(allowed(["uniform", "permissions"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "permissions", "search-users"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "permissions", "orgs"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform", "permissions", "roles"])).toEqual(["POST"]);
    expect(allowed(["uniform", "permissions", "scopes"])).toEqual(["POST"]);
    expect(allowed(["uniform-permissions"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform-permissions", "search-users"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform-permissions", "orgs"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform-permissions", "explain"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform-permissions", "explain-suggest"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform-permissions", "roles"])).toEqual(["POST"]);
    expect(allowed(["uniform-permissions", "scopes"])).toEqual(["POST"]);
    expect(allowed(["uniform-permissions", "unknown"])).toEqual([]);
    // admin phòng ban theo đơn vị (31/10/2026)
    expect(allowed(["uniform-permissions", "org-people"])).toEqual(["GET", "HEAD"]);
    expect(allowed(["uniform-permissions", "assign-dept-secretary"])).toEqual(["POST"]);
    // mail nhóm (30/10/2026)
    expect(allowed(["uniform-permissions", "mail-groups"])).toEqual(["GET", "HEAD", "POST"]);
    expect(allowed(["uniform-permissions", "mail-groups", "u1", "sync"])).toEqual(["POST"]);
    expect(allowed(["uniform-permissions", "mail-groups", "u1", "remove"])).toEqual(["POST"]);
    expect(allowed(["uniform-permissions", "mail-groups", "u1"])).toEqual([]);

    // nhanh la khong ton tai
    expect(allowed(["uniform"])).toEqual([]);
    expect(allowed(["uniform", "khong-ton-tai"])).toEqual([]);

    // khong route dong phuc nao la public — deu phai dang nhap
    expect(isPublicApiPath("GET", ["uniform", "catalog", "items"])).toBe(false);
    expect(isPublicApiPath("GET", ["uniform", "policies"])).toBe(false);
    expect(isPublicApiPath("POST", ["uniform", "requests"])).toBe(false);
    expect(isPublicApiPath("GET", ["uniform-permissions"])).toBe(false);
  });

  it("accepts the uniform employee key shape but still blocks traversal", () => {
    // Khoa nhan vien la "PA:<id>" / "MB:<id>" — dau hai cham phai di qua duoc.
    expect(isSafeProxyPath(["uniform", "employees", "PA:EE24001404", "entitlement"])).toBe(true);
    expect(isSafeProxyPath(["uniform", "employees", "MB:MB-001", "dossier"])).toBe(true);
    // ... nhung thoat thu muc va ky tu duong dan van bi chan nhu cu.
    expect(isSafeProxyPath(["uniform", "employees", "..", "dossier"])).toBe(false);
    expect(isSafeProxyPath(["uniform", "employees", "PA:../../etc"])).toBe(false);
    expect(isSafeProxyPath(["uniform", "employees", "PA:a/b"])).toBe(false);
    expect(isSafeProxyPath(["uniform", "employees", "PA:a\\b"])).toBe(false);
    expect(isSafeProxyPath(["uniform", "employees", "PA:a\nb"])).toBe(false);
  });
});
