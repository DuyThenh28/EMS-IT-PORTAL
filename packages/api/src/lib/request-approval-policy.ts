export function decideInitialApproval(requiresApproval: boolean, approverId: unknown) {
  if (!requiresApproval) return { status: "OPEN" as const, approverId: null, fallbackReason: null };
  if (requiresApproval && approverId != null && typeof approverId !== "string") {
    throw new Error("invalid_approver_format");
  }
  if (typeof approverId === "string" && /[\uD800-\uDFFF]/u.test(approverId)) {
    throw new Error("invalid_approver_format");
  }
  let normalizedApproverId = "";
  try {
    normalizedApproverId = typeof approverId === "string"
      ? approverId.normalize("NFKC").replace(/[\p{Cf}\p{Cc}]/gu, "").trim()
      : "";
  } catch {
    throw new Error("invalid_approver_format");
  }
  if (normalizedApproverId) return { status: "PENDING_APPROVAL" as const, approverId: normalizedApproverId, fallbackReason: null };
  return { status: "OPEN" as const, approverId: null, fallbackReason: "missing_direct_manager" };
}
