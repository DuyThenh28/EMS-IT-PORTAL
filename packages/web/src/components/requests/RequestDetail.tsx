"use client";
import { useState, useRef, useEffect } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import { useSession } from "next-auth/react";
import { Button } from "@/components/ui/Button";
import { StatusBadge, PriorityBadge, CategoryBadge, SourceBadge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { RequestMilestone } from "@/components/requests/RequestMilestone";
import { AuditTimeline } from "@/components/requests/AuditTimeline";
import { formatDate, getInitials, renderTextWithLinks } from "@/lib/utils";
import { refreshRequests } from "@/hooks/useRequests";
import { safeAttachmentUrl } from "@/lib/attachment-url";
import { CATEGORY_LABELS, PRIORITY_LABELS, type Request, type RequestStep } from "@/types";
import { getUniqueAssignees } from "@/app/(portal)/it/it-utils";


interface RequestDetailProps {
  request: Request;
  onUpdate?: (updated: Request) => void;
}

interface AssignableUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  department?: { id: string; displayName: string; slug: string } | null;
}

interface CommentItem {
  id: string;
  body: string;
  isInternal: boolean;
  createdAt: string;
  author: { id: string; name: string; email: string };
}

function AssigneePickerModal({ users, selectedId, onSelect, onClose, loading }: {
  users: AssignableUser[];
  selectedId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  loading?: boolean;
}) {
  const [q, setQ] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const filtered = users.filter(u =>
    !q.trim() ||
    u.name.toLowerCase().includes(q.trim().toLowerCase()) ||
    u.email.toLowerCase().includes(q.trim().toLowerCase()) ||
    (u.department?.displayName ?? "").toLowerCase().includes(q.trim().toLowerCase())
  );

  useEffect(() => { inputRef.current?.focus(); }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div className="w-80 rounded-xl bg-surface shadow-2xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="px-4 pt-4 pb-2">
          <p className="text-xs font-semibold text-muted mb-2">Chọn người xử lý</p>
          <input
            ref={inputRef}
            type="search"
            placeholder="Tìm theo tên, email..."
            value={q}
            onChange={e => setQ(e.target.value)}
            className="h-9 w-full rounded-md border border-border bg-app px-3 text-sm text-main outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15"
          />
        </div>
        <ul className="max-h-60 overflow-y-auto py-1">
          {loading ? (
            <li className="px-4 py-3 text-sm text-muted">Đang tải...</li>
          ) : filtered.length === 0 ? (
            <li className="px-4 py-3 text-sm text-muted">Không tìm thấy</li>
          ) : filtered.map(u => (
            <li key={u.id}>
              <button
                type="button"
                onClick={() => { onSelect(u.id); onClose(); }}
                className={`w-full text-left px-4 py-2.5 text-sm hover:bg-turquoise/10 transition-colors flex flex-col gap-0.5 ${u.id === selectedId ? "bg-turquoise/10" : ""}`}
              >
                <span className={`font-medium ${u.id === selectedId ? "text-teal-700" : "text-main"}`}>{u.name}</span>
                {u.email && <span className="text-xs text-muted">{u.email}</span>}
                {u.phone && <span className="text-xs text-muted">{u.phone}</span>}
                {u.department?.displayName && <span className="text-xs text-muted">{u.department.displayName}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function MultiAssigneePickerModal({ users, selectedIds, onSelect, onClose, loading }: {
  users: AssignableUser[];
  selectedIds: string[];
  onSelect: (ids: string[]) => void;
  onClose: () => void;
  loading?: boolean;
}) {
  const [q, setQ] = useState("");
  const [currentSelected, setCurrentSelected] = useState<string[]>(selectedIds);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = users.filter(u =>
    !q.trim() ||
    u.name.toLowerCase().includes(q.trim().toLowerCase()) ||
    u.email.toLowerCase().includes(q.trim().toLowerCase()) ||
    (u.department?.displayName ?? "").toLowerCase().includes(q.trim().toLowerCase())
  );

  useEffect(() => { inputRef.current?.focus(); }, []);

  const toggleUser = (id: string) => {
    setCurrentSelected(prev =>
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div className="w-88 rounded-xl bg-surface shadow-2xl flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="px-4 pt-4 pb-2">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-semibold text-muted">Chọn người xử lý (nhiều người)</p>
            <span className="text-xs text-turquoise font-medium">Đã chọn: {currentSelected.length}</span>
          </div>
          <input
            ref={inputRef}
            type="search"
            placeholder="Tìm theo tên, email..."
            value={q}
            onChange={e => setQ(e.target.value)}
            className="h-9 w-full rounded-md border border-border bg-app px-3 text-sm text-main outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15"
          />
        </div>
        <ul className="max-h-60 overflow-y-auto py-1 px-1">
          {loading ? (
            <li className="px-4 py-3 text-sm text-muted">Đang tải...</li>
          ) : filtered.length === 0 ? (
            <li className="px-4 py-3 text-sm text-muted">Không tìm thấy</li>
          ) : filtered.map(u => {
            const isChecked = currentSelected.includes(u.id);
            return (
              <li key={u.id}>
                <label
                  className={`w-full text-left px-3 py-2 text-sm rounded-lg hover:bg-turquoise/10 transition-colors flex items-center gap-3 cursor-pointer ${isChecked ? "bg-turquoise/10" : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleUser(u.id)}
                    className="w-4 h-4 rounded border-border text-turquoise focus:ring-turquoise/20 accent-teal-600"
                  />
                  <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                    <span className={`font-medium text-xs ${isChecked ? "text-teal-700 dark:text-teal-300" : "text-main"}`}>{u.name}</span>
                    {u.email && <span className="text-[11px] text-muted truncate">{u.email}</span>}
                    {u.department?.displayName && <span className="text-[10px] text-muted truncate">{u.department.displayName}</span>}
                  </div>
                </label>
              </li>
            );
          })}
        </ul>
        <div className="p-3 border-t border-border flex justify-end gap-2 bg-app/30">
          <button type="button" onClick={onClose} className="px-3 py-1.5 text-xs font-medium text-muted hover:text-main">
            Huỷ
          </button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => { onSelect(currentSelected); onClose(); }}
          >
            Xác nhận ({currentSelected.length})
          </Button>
        </div>
      </div>
    </div>
  );
}

export function RequestDetail({ request, onUpdate }: RequestDetailProps) {
  const { data: session } = useSession();
  const { toast } = useToast();
  const { data: comments = [] } = useSWR<CommentItem[]>(
    request.id ? `/api/requests/${request.id}/comments` : null,
    fetcher
  );
  const [completeOpen, setCompleteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [requestingApproval, setRequestingApproval] = useState(false);
  const [assignableLoading, setAssignableLoading] = useState(false);
  const [assignableUsers, setAssignableUsers] = useState<AssignableUser[]>([]);
  const [assigneeId, setAssigneeId] = useState("");
  const [assigneePickerOpen, setAssigneePickerOpen] = useState(false);
  const [handoverNote, setHandoverNote] = useState("");
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [phones, setPhones] = useState<{
    requesterPhone: string | null;
    assigneePhone: string | null;
    requesterJobTitle?: string | null;
    assigneeJobTitle?: string | null;
  }>({
    requesterPhone: request.requesterPhone,
    assigneePhone: request.assigneePhone,
    requesterJobTitle: request.requesterJobTitle ?? null,
    assigneeJobTitle: request.assigneeJobTitle ?? null,
  });

  // Steps state
  const [steps, setSteps] = useState<RequestStep[]>([]);
  const [stepsLoading, setStepsLoading] = useState(false);
  const [addStepOpen, setAddStepOpen] = useState(false);
  const [addStepForm, setAddStepForm] = useState<{ title: string; assigneeIds: string[]; note: string; isApproval: boolean }>({ title: "", assigneeIds: [], note: "", isApproval: false });
  const [addStepLoading, setAddStepLoading] = useState(false);
  const [advanceOpen, setAdvanceOpen] = useState<string | null>(null); // stepId
  const [advanceForm, setAdvanceForm] = useState<{ note: string; newTitle: string; newAssigneeIds: string[]; approverId?: string }>({ note: "", newTitle: "", newAssigneeIds: [] });
  const [advanceLoading, setAdvanceLoading] = useState(false);
  const [claimingStep, setClaimingStep] = useState<string | null>(null);
  const [editStepOpen, setEditStepOpen] = useState<string | null>(null); // stepId
  const [editStepForm, setEditStepForm] = useState<{ title: string; assigneeIds: string[]; note: string }>({ title: "", assigneeIds: [], note: "" });
  const [editStepLoading, setEditStepLoading] = useState(false);
  const [deletingStep, setDeletingStep] = useState<string | null>(null);
  const [addStepAssigneePicker, setAddStepAssigneePicker] = useState(false);
  const [stepUsers, setStepUsers] = useState<AssignableUser[]>([]);
  const [stepUsersLoading, setStepUsersLoading] = useState(false);
  const [editStepAssigneePicker, setEditStepAssigneePicker] = useState(false);
  const [advanceAssigneePicker, setAdvanceAssigneePicker] = useState(false);
  const [advanceApproverPicker, setAdvanceApproverPicker] = useState(false);

  useEffect(() => {
    setPhones({
      requesterPhone: request.requesterPhone,
      assigneePhone: request.assigneePhone,
      requesterJobTitle: request.requesterJobTitle ?? null,
      assigneeJobTitle: request.assigneeJobTitle ?? null,
    });
    let alive = true;
    fetch(`/api/requests/${request.id}`)
      .then(res => res.ok ? res.json() : null)
      .then(body => {
        if (!alive || !body) return;
        setPhones(prev => ({
          requesterPhone: body.requesterPhone ?? prev.requesterPhone,
          assigneePhone: body.assigneePhone ?? prev.assigneePhone,
          requesterJobTitle: body.requesterJobTitle ?? prev.requesterJobTitle,
          assigneeJobTitle: body.assigneeJobTitle ?? prev.assigneeJobTitle,
        }));
      })
      .catch(() => { });
    return () => { alive = false; };
  }, [request.id, request.requesterPhone, request.assigneePhone, request.requesterJobTitle, request.assigneeJobTitle]);

  const role = typeof session?.user?.role === "string" ? session.user.role.normalize("NFKC").trim().toUpperCase() : "";
  const currentUserId = session?.user?.id;
  const canWorkRequest = role === "IT" || role === "AGENT" || role === "ADMIN";
  const canAssignRequest = canWorkRequest || role === "DEPT_ADMIN";
  const canClaim = canWorkRequest && request.status === "OPEN";
  const canHold = canWorkRequest && request.status === "IN_PROGRESS";
  const canResume = canWorkRequest && request.status === "ON_HOLD";
  const canComplete = canWorkRequest && request.status === "IN_PROGRESS";
  const activeStep = steps.find(s => s.status === "ACTIVE");
  const isActiveStepAssignee = !!activeStep && (activeStep.assigneeId === currentUserId || (activeStep.assignees?.some(a => a.id === currentUserId) ?? false));
  const hasBeenApproved = request.approvals?.some(a => a.status === "APPROVED") ?? false;
  const canRequestApproval = !hasBeenApproved && (request.status === "OPEN" || request.status === "IN_PROGRESS") && request.source !== "PUBLIC" && (activeStep ? isActiveStepAssignee : canWorkRequest);
  const canAccept = request.status === "RESOLVED" && request.requesterId === currentUserId;
  const canClose = canWorkRequest && request.status === "RESOLVED" && !canAccept;
  const canCancel = (request.status === "PENDING_APPROVAL" || request.status === "OPEN" || request.status === "IN_PROGRESS") && (request.requesterId === currentUserId || canWorkRequest);
  const canAssign = canAssignRequest && (request.status === "OPEN" || request.status === "IN_PROGRESS") && !activeStep;
  const requesterName = request.publicRequesterName || request.publicRequesterEmail || request.requester?.name || "User";
  const canEditInfo = role === "ADMIN" || (canWorkRequest && request.assigneeId === currentUserId);

  useEffect(() => {
    if (!canAssign) {
      setAssignableUsers([]);
      setAssigneeId("");
      setAssignableLoading(false);
      return;
    }
    let alive = true;
    setAssigneeId(request.assigneeId ?? "");
    setAssignableLoading(true);
    fetch(`/api/requests/${request.id}/assignable-users`)
      .then(async (res) => {
        const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
        if (!res.ok) throw new Error(body?.error || "Không tải được danh sách người xử lý");
        return body?.data ?? [];
      })
      .then((users: AssignableUser[]) => {
        if (!alive) return;
        setAssignableUsers(users);
        if (!request.assigneeId && users.length === 1) setAssigneeId(users[0].id);
      })
      .catch(() => {
        if (!alive) return;
        setAssignableUsers([]);
      })
      .finally(() => {
        if (!alive) return;
        setAssignableLoading(false);
      });
    return () => { alive = false; };
  }, [canAssign, request.id, request.assigneeId]);

  async function handleHold() {
    if (loading) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/requests/${request.id}/hold`, { method: "POST" });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
      if (!res.ok) throw new Error(body?.error || "Lỗi khi tạm giữ yêu cầu");
      toast("Yêu cầu đã được tạm giữ.", "success");
      onUpdate?.(body);
      await refreshRequests();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi tạm giữ", "error");
    } finally { setLoading(false); }
  }

  async function handleResume() {
    if (loading) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/requests/${request.id}/resume`, { method: "POST" });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
      if (!res.ok) throw new Error(body?.error || "Lỗi khi tiếp tục yêu cầu");
      toast("Yêu cầu đã được tiếp tục xử lý.", "success");
      onUpdate?.(body);
      await refreshRequests();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi tiếp tục", "error");
    } finally { setLoading(false); }
  }

  async function handleClaim() {
    if (loading) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/requests/${request.id}/claim`, { method: "POST" });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
      if (!res.ok) throw new Error(body?.error || "Lỗi khi nhận yêu cầu");
      toast("Đã nhận yêu cầu.", "success");
      onUpdate?.(body);
      await refreshRequests();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi nhận yêu cầu", "error");
    } finally {
      setLoading(false);
    }
  }

  async function handleAssign() {
    if (assigning || loading) return;
    if (!assigneeId) {
      toast("Chọn người xử lý trước khi phân công.", "error");
      return;
    }
    setAssigning(true);
    try {
      const res = await fetch(`/api/requests/${request.id}/assign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assigneeId, ...(handoverNote.trim() ? { note: handoverNote.trim() } : {}) }),
      });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
      if (!res.ok) throw new Error(body?.error || "Lỗi khi phân công yêu cầu");
      toast("Đã phân công yêu cầu.", "success");
      setHandoverNote("");
      onUpdate?.(body);
      await refreshRequests();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi phân công yêu cầu", "error");
    } finally {
      setAssigning(false);
    }
  }

  async function handleRequestApproval() {
    if (requestingApproval || loading) return;
    setRequestingApproval(true);
    try {
      const res = await fetch(`/api/requests/${request.id}/request-approval`, { method: "POST" });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
      if (!res.ok) throw new Error(body?.error || "Lỗi khi gửi yêu cầu duyệt");
      toast("Đã gửi yêu cầu duyệt.", "success");
      onUpdate?.(body);
      await refreshRequests();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi gửi yêu cầu duyệt", "error");
    } finally {
      setRequestingApproval(false);
    }
  }

  async function handleComplete() {
    if (!notes.trim()) {
      toast("Vui lòng nhập ghi chú giải pháp trước khi hoàn thành yêu cầu", "error");
      return;
    }
    if (loading) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/requests/${request.id}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes: notes.trim() }),
      });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
      if (!res.ok) throw new Error(body?.error || "Lỗi khi hoàn thành yêu cầu");
      toast("Yêu cầu đã được đánh dấu hoàn thành.", "success");
      setCompleteOpen(false);
      setNotes("");
      onUpdate?.(body);
      fetchSteps();
      await refreshRequests();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi hoàn thành yêu cầu", "error");
    } finally {
      setLoading(false);
    }
  }

  // If user owns the ACTIVE step: advance through steps rather than directly completing the request.
  // Only falls through to the normal complete modal when there are no steps at all.
  async function handleCompleteOrAdvance() {
    if (!activeStep || activeStep.assigneeId !== currentUserId) {
      // No step pipeline — use the regular complete modal
      setCompleteOpen(true);
      return;
    }
    if (loading || advanceLoading) return;
    setAdvanceLoading(true);
    try {
      // Always fetch fresh steps from server to avoid stale-state race where a newly added
      // PENDING step isn't reflected in local state yet and action="finish" would skip it.
      const freshRes = await fetch(`/api/requests/${request.id}/steps`);
      const freshBody = freshRes.ok ? await freshRes.json() : { data: steps };
      const freshSteps: RequestStep[] = freshBody.data ?? steps;
      const freshActive = freshSteps.find(s => s.status === "ACTIVE");
      const nextPending = freshActive
        ? freshSteps.find(s => s.status === "PENDING" && s.order > freshActive.order)
        : undefined;
      
      if (!nextPending) {
        setCompleteOpen(true);
        setAdvanceLoading(false);
        return;
      }

      setAdvanceOpen(activeStep.id);
      setAdvanceForm({ note: "", newTitle: "", newAssigneeIds: [] });
      setAdvanceLoading(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi kiểm tra bước", "error");
      setAdvanceLoading(false);
    }
  }

  async function handleClose() {
    if (loading) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/requests/${request.id}/close`, { method: "POST" });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
      if (!res.ok) throw new Error(body?.error || "Lỗi khi đóng yêu cầu");
      toast("Yêu cầu đã được đóng.", "success");
      onUpdate?.(body);
      await refreshRequests();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi đóng yêu cầu", "error");
    } finally {
      setLoading(false);
    }
  }

  async function handleAccept() {
    if (loading) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/requests/${request.id}/accept`, { method: "POST" });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
      if (!res.ok) throw new Error(body?.error || "Lỗi khi xác nhận hoàn thành");
      toast("Đã xác nhận yêu cầu hoàn thành.", "success");
      onUpdate?.(body);
      await refreshRequests();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi xác nhận hoàn thành", "error");
    } finally {
      setLoading(false);
    }
  }

  async function handleCancel() {
    if (loading) return;
    if (!confirm("Bạn có chắc chắn muốn hủy yêu cầu này? Trạng thái sẽ được đổi thành Đã hủy và không thể khôi phục.")) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/requests/${request.id}/cancel`, { method: "POST" });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
      if (!res.ok) throw new Error(body?.error || "Lỗi khi hủy yêu cầu");
      toast("Yêu cầu đã được hủy thành công.", "success");
      onUpdate?.(body);
      await refreshRequests();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi hủy yêu cầu", "error");
    } finally {
      setLoading(false);
    }
  }

  async function fetchSteps(signal?: AbortSignal) {
    setStepsLoading(true);
    try {
      const res = await fetch(`/api/requests/${request.id}/steps`, { signal });
      if (!res.ok || (signal && signal.aborted)) return;
      const body = await res.json();
      if (signal && signal.aborted) return;
      setSteps(body.data ?? []);
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") return;
    } finally {
      if (!signal?.aborted) setStepsLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    fetchSteps(controller.signal);
    setStepUsers([]);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request.id]);

  async function handleAddStep() {
    if (addStepLoading || !addStepForm.title.trim()) return;
    setAddStepLoading(true);
    try {
      const res = await fetch(`/api/requests/${request.id}/steps`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: addStepForm.title.trim(),
          assigneeId: addStepForm.assigneeIds[0] || null,
          assigneeIds: addStepForm.assigneeIds,
          note: addStepForm.note.trim() || null,
        }),
      });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
      if (!res.ok) throw new Error(body?.error || "Lỗi khi thêm bước");
      if (addStepForm.isApproval && addStepForm.assigneeIds[0]) {
        try {
          const appRes = await fetch(`/api/requests/${request.id}/request-approval`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ approverId: addStepForm.assigneeIds[0] }),
          });
          const appBody = appRes.headers.get("content-type")?.includes("application/json") ? await appRes.json() : {};
          if (!appRes.ok) throw new Error(appBody?.error || "Lỗi khi gửi yêu cầu duyệt");
          toast("Đã thêm bước và gửi yêu cầu duyệt.", "success");
        } catch (appErr) {
          toast("Thêm bước thành công nhưng gửi duyệt thất bại: " + (appErr instanceof Error ? appErr.message : ""), "error");
        }
      } else {
        toast("Đã thêm bước xử lý.", "success");
      }

      setAddStepForm({ title: "", assigneeIds: [], note: "", isApproval: false });
      setAddStepOpen(false);
      await fetchSteps();
      await refreshRequests();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi thêm bước", "error");
    } finally {
      setAddStepLoading(false);
    }
  }

  async function handleAdvanceStep(stepId: string, options?: { requestApproval?: boolean; approverId?: string }) {
    if (advanceLoading) return;
    setAdvanceLoading(true);
    try {
      const payload: Record<string, unknown> = {
        action: "complete",
        note: advanceForm.note.trim() || null,
      };
      if (advanceForm.newTitle.trim()) {
        payload.nextStep = {
          title: advanceForm.newTitle.trim(),
          assigneeId: advanceForm.newAssigneeIds[0] || null,
          assigneeIds: advanceForm.newAssigneeIds,
        };
      }
      const res = await fetch(`/api/requests/${request.id}/steps/${stepId}/advance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
      if (!res.ok) throw new Error(body?.error || "Lỗi khi chuyển tiếp bước");
      const chosenApproverId = options?.approverId || advanceForm.approverId;
      setAdvanceOpen(null);
      setAdvanceForm({ note: "", newTitle: "", newAssigneeIds: [], approverId: undefined });

      if (options?.requestApproval) {
        try {
          const appRes = await fetch(`/api/requests/${request.id}/request-approval`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(chosenApproverId ? { approverId: chosenApproverId } : {}),
          });
          const appBody = appRes.headers.get("content-type")?.includes("application/json") ? await appRes.json() : {};
          if (!appRes.ok) throw new Error(appBody?.error || "Lỗi khi gửi yêu cầu duyệt");
          toast("Đã hoàn thành bước và gửi yêu cầu duyệt.", "success");
        } catch (appErr) {
          toast(appErr instanceof Error ? appErr.message : "Hoàn thành bước thành công nhưng gửi yêu cầu duyệt thất bại", "error");
        }
      } else if (body.done) {
        toast("Đã hoàn thành bước cuối — yêu cầu được đánh dấu hoàn thành.", "success");
      } else {
        toast("Đã hoàn thành bước, chuyển sang bước tiếp theo.", "success");
      }

      await fetchSteps();
      const reqRes = await fetch(`/api/requests/${request.id}`);
      if (reqRes.ok) onUpdate?.(await reqRes.json());
      await refreshRequests();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi chuyển tiếp", "error");
    } finally {
      setAdvanceLoading(false);
    }
  }

  async function handleClaimStep(stepId: string) {
    if (claimingStep) return;
    setClaimingStep(stepId);
    try {
      const res = await fetch(`/api/requests/${request.id}/steps/${stepId}/claim`, { method: "POST" });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
      if (!res.ok) throw new Error(body?.error || "Lỗi khi nhận bước");
      toast("Đã nhận bước xử lý.", "success");
      await fetchSteps();
      const reqRes = await fetch(`/api/requests/${request.id}`);
      if (reqRes.ok) onUpdate?.(await reqRes.json());
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi nhận bước", "error");
    } finally { setClaimingStep(null); }
  }

  async function handleEditStep(stepId: string) {
    if (editStepLoading) return;
    setEditStepLoading(true);
    try {
      const res = await fetch(`/api/requests/${request.id}/steps/${stepId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editStepForm.title.trim() || undefined,
          assigneeId: editStepForm.assigneeIds[0] || null,
          assigneeIds: editStepForm.assigneeIds,
          note: editStepForm.note.trim() || null,
        }),
      });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
      if (!res.ok) throw new Error(body?.error || "Lỗi khi sửa bước");
      toast("Đã cập nhật bước.", "success");
      setEditStepOpen(null);
      await fetchSteps();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi sửa bước", "error");
    } finally { setEditStepLoading(false); }
  }

  async function handleDeleteStep(stepId: string) {
    if (deletingStep) return;
    setDeletingStep(stepId);
    try {
      const res = await fetch(`/api/requests/${request.id}/steps/${stepId}`, { method: "DELETE" });
      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
      if (!res.ok) throw new Error(body?.error || "Lỗi khi xóa bước");
      toast("Đã xóa bước.", "success");
      await fetchSteps();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi xóa bước", "error");
    } finally { setDeletingStep(null); }
  }

  if (!request) return null;

  return (
    <div className="flex flex-col h-full overflow-y-auto overflow-x-hidden w-full max-w-full pb-12">
      {/* Header */}
      <div className="px-6 py-5 border-b border-border dark:border-slate-700 bg-surface dark:bg-slate-800">
        <div className="flex items-start justify-between gap-3 mb-3">
          <h2 className="font-display text-lg font-semibold text-navy dark:text-white leading-snug flex-1">{request.title}</h2>
          <div className="flex items-center gap-2">
            {canEditInfo && (
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="text-xs text-turquoise hover:text-teal-600 dark:hover:text-cyan-300 font-medium px-2 py-1 rounded border border-turquoise/35 hover:border-turquoise bg-transparent transition-all flex items-center gap-1"
              >
                <span>✏️ Sửa</span>
              </button>
            )}
            <StatusBadge status={request.status as any} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <CategoryBadge category={request.category as any} />
          <PriorityBadge priority={request.priority as any} />
          <SourceBadge source={request.source} />
        </div>
      </div>

      {/* Meta */}
      <div className="px-6 py-4 border-b border-border dark:border-slate-700 bg-app/50 dark:bg-slate-900/50 grid grid-cols-2 gap-3 text-sm">
        <div>
          <p className="text-[11px] text-muted font-medium mb-0.5">Người tạo</p>
          <div className="flex items-center gap-1.5">
            <span className="w-6 h-6 rounded-md bg-navy flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
              {getInitials(requesterName)}
            </span>
            <div className="min-w-0">
              <div className="font-medium text-main dark:text-slate-200 leading-tight">{requesterName}</div>
              {(phones.requesterJobTitle || request.requesterJobTitle) && (
                <div className="text-[11px] text-muted font-medium truncate">{phones.requesterJobTitle || request.requesterJobTitle}</div>
              )}
              {(request.publicRequesterEmail ?? request.requester?.email) && (
                <div className="flex items-center gap-1 text-[11px] truncate">
                  <a
                    href={`https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(request.publicRequesterEmail ?? request.requester?.email ?? "")}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-muted hover:text-turquoise hover:underline truncate inline-flex items-center gap-1"
                    title="Nhắn tin qua Microsoft Teams"
                  >
                    <span className="truncate">{request.publicRequesterEmail ?? request.requester?.email}</span>
                    <svg className="w-3 h-3 fill-[#464EB8] flex-shrink-0" viewBox="0 0 24 24">
                      <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-6.5 13.5h-2v-7h2v7zm-1-8.3c-.6 0-1.1-.5-1.1-1.1 0-.6.5-1.1 1.1-1.1s1.1.5 1.1 1.1c0 .6-.5 1.1-1.1 1.1zm6.5 8.3h-2v-4h-1.5v4h-2v-7h4.5c.8 0 1.5.7 1.5 1.5v5.5z" />
                    </svg>
                  </a>
                </div>
              )}
              {phones.requesterPhone && (
                <div className="text-[11px] text-muted truncate">{phones.requesterPhone}</div>
              )}
            </div>
          </div>
        </div>
        <div>
          <p className="text-[11px] text-muted font-medium mb-0.5">Phụ trách</p>
          {(() => {
            const uniqueAssignees = getUniqueAssignees({ ...request, steps: steps.length > 0 ? steps : request.steps });
            return uniqueAssignees.length > 0 ? (
              <div className="flex flex-col gap-2">
                {uniqueAssignees.map((assignee) => (
                  <div key={assignee.id} className="flex items-center gap-1.5">
                    <span className="w-6 h-6 rounded-md bg-turquoise flex items-center justify-center text-navy text-xs font-bold flex-shrink-0">
                      {getInitials(assignee.name)}
                    </span>
                    <div className="min-w-0">
                      <div className="font-medium text-main dark:text-slate-200 leading-tight">{assignee.name}</div>
                      {assignee.email && (
                        <div className="text-[11px] text-muted truncate">{assignee.email}</div>
                      )}
                    </div>
                  </div>
                ))}
                {phones.assigneePhone && (
                  <div className="text-[11px] text-muted truncate pl-7.5">{phones.assigneePhone}</div>
                )}
              </div>
            ) : (
              <span className="text-muted">Chưa phân công</span>
            );
          })()}
        </div>
        <div>
          <p className="text-[11px] text-muted font-medium mb-0.5">Ngày tạo</p>
          <span className="text-main dark:text-muted">{formatDate(request.createdAt)}</span>
        </div>
        {request.completedAt && (
          <div>
            <p className="text-[11px] text-muted font-medium mb-0.5">Hoàn thành</p>
            <span className="text-emerald-600 font-medium">{formatDate(request.completedAt)}</span>
          </div>
        )}
      </div>
      {/* Description */}
      <div className="px-6 py-4 flex-1 border-b border-border dark:border-slate-700 dark:bg-slate-800">
        <p className="text-[11px] text-muted font-medium mb-2">Mô tả</p>
        <p className="text-sm text-main dark:text-muted leading-relaxed whitespace-pre-wrap break-normal">{renderTextWithLinks(request.description)}</p>

        {request.attachments?.length > 0 && (
          <div className="mt-4">
            <p className="text-[11px] text-muted font-medium mb-2">
              Đính kèm ({request.attachments.length})
            </p>
            <div className="flex flex-wrap gap-2">
              {request.attachments.map((a) => {
                const safeUrl = safeAttachmentUrl(a.url);
                if (!safeUrl) return null;
                return a.type === "video" ? (
                  <video
                    key={a.id}
                    src={safeUrl}
                    controls
                    className="max-h-48 rounded-lg border border-border bg-black"
                    style={{ maxWidth: "100%" }}
                  />
                ) : (
                  <button
                    key={a.id}
                    type="button"
                    title={a.filename}
                    onClick={() => setLightboxUrl(safeUrl)}
                    className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2 rounded-lg"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- Attachment URLs are dynamic API media */}
                    <img
                      src={safeUrl}
                      alt={a.filename}
                      className="h-28 w-auto object-cover rounded-lg border border-border hover:opacity-85 transition-opacity cursor-zoom-in"
                    />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {lightboxUrl && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm"
            onClick={() => setLightboxUrl(null)}
          >
            <button
              type="button"
              aria-label="Đóng ảnh"
              onClick={() => setLightboxUrl(null)}
              className="absolute top-4 right-4 text-white/80 hover:text-white text-3xl font-light leading-none focus-visible:outline-none"
            >
              ✕
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightboxUrl}
              alt="Xem ảnh đính kèm"
              className="max-h-[90vh] max-w-[90vw] rounded-lg shadow-2xl object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        )}

      </div>

      {/* Solution / Completion / Comment Notes */}
      {(request.notes || comments.length > 0) && (
        <div className="px-6 py-4 border-b border-border dark:border-slate-700 dark:bg-slate-800">
          <p className="text-[11px] text-muted font-medium mb-3">
            Ghi chú / Giải pháp xử lý {comments.length > 0 && `(${comments.length + (request.notes ? 1 : 0)})`}
          </p>
          <div className="flex flex-col gap-2.5">
            {request.notes && (
              <div className="p-3 rounded-lg border border-border/70 bg-app/40 text-xs leading-relaxed">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-semibold text-main">Ghi chú hoàn thành</span>
                  {request.completedAt && (
                    <span className="text-[11px] text-muted">{formatDate(request.completedAt)}</span>
                  )}
                </div>
                <div className="whitespace-pre-wrap break-words text-main/90">{renderTextWithLinks(request.notes)}</div>
              </div>
            )}
            {comments.map((c) => (
              <div key={c.id} className="p-3 rounded-lg border border-border/70 bg-app/40 text-xs leading-relaxed">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-semibold text-main">{c.author?.name ?? "Nội bộ"}</span>
                  <span className="text-[11px] text-muted">{formatDate(c.createdAt)}</span>
                </div>
                <div className="whitespace-pre-wrap break-words text-main/90">{renderTextWithLinks(c.body)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      {/* Milestone */}
      <div className="px-6 pt-4 pb-2 border-b border-border dark:border-slate-700 bg-surface dark:bg-slate-800">
        <p className="text-[11px] text-muted font-medium mb-1">Tiến trình</p>
        <RequestMilestone
          status={request.status as any}
          assignee={activeStep ? (activeStep.assignees && activeStep.assignees.length > 0 ? activeStep.assignees : activeStep.assignee) : (request.assignees && request.assignees.length > 0 ? request.assignees : request.assignee)}
          steps={steps}
        />
      </div>

      <div className="border-b border-border dark:border-slate-700 bg-surface dark:bg-slate-800">
        <AuditTimeline requestId={request.id} />
      </div>

      {/* Step Pipeline */}
      <div className="px-6 py-4 border-b border-border dark:border-slate-700 bg-surface dark:bg-slate-800">
        <div className="flex items-center justify-between mb-3">
          <p className="text-[11px] text-muted font-medium">Các bước xử lý {steps.length > 0 && `(${steps.length})`}</p>
          {canWorkRequest && request.status !== "RESOLVED" && request.status !== "CLOSED" && (
            <button
              type="button"
              onClick={() => {
                setAddStepOpen(v => !v);
                if (stepUsers.length === 0 && !stepUsersLoading) {
                  setStepUsersLoading(true);
                  fetch(`/api/requests/${request.id}/assignable-users?forStep=true`)
                    .then(r => r.ok ? r.json() : { data: [] })
                    .then(b => setStepUsers(b?.data ?? []))
                    .catch(() => { })
                    .finally(() => setStepUsersLoading(false));
                }
              }}
              className="text-[11px] text-turquoise hover:underline font-medium"
            >
              + Thêm bước
            </button>
          )}
        </div>

        {stepsLoading && <p className="text-xs text-muted">Đang tải...</p>}

        {!stepsLoading && steps.length === 0 && (
          <p className="text-xs text-muted italic">Chưa có bước xử lý nào.</p>
        )}

        {steps.length > 0 && (
          <ol className="flex flex-col gap-2">
            {steps.map((step) => {
              const isActive = step.status === "ACTIVE";
              const isDone = step.status === "DONE";
              const isSkip = step.status === "SKIPPED";
              const isPending = step.status === "PENDING";
              const isStepAssignee = (step.assignees && step.assignees.length > 0)
                ? step.assignees.some(a => a.id === currentUserId)
                : step.assigneeId === currentUserId;
              const canAdvance = isActive && (canWorkRequest || isStepAssignee);
              const canClaim = isPending && (
                (step.assignees && step.assignees.length > 0) || step.assigneeId
                  ? isStepAssignee
                  : canWorkRequest
              );
              const canEdit = (isPending || isActive) && (canWorkRequest || isStepAssignee);
              const canDelete = isPending && canWorkRequest;
              const isEditOpen = editStepOpen === step.id;
              const stepAssignees = step.assignees && step.assignees.length > 0
                ? step.assignees
                : step.assignee ? [step.assignee] : [];
              return (
                <li key={step.id} id={`step-${step.id}`} className={`rounded-lg border px-3 py-2.5 text-sm transition-colors ${isActive ? "border-turquoise/60 bg-turquoise/5" :
                  isDone ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-800 dark:bg-emerald-950/20" :
                    isSkip ? "border-border/40 opacity-50" :
                      "border-border/60 bg-app/40"
                  }`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <span className={`mt-0.5 w-5 h-5 rounded-full flex-shrink-0 flex items-center justify-center text-[10px] font-bold border ${isActive ? "bg-turquoise border-turquoise text-navy" :
                        isDone ? "bg-emerald-500 border-emerald-500 text-white" :
                          isSkip ? "bg-slate-200 border-slate-300 text-slate-400" :
                            "border-slate-300 text-slate-400"
                        }`}>
                        {isDone ? "✓" : isSkip ? "–" : step.order}
                      </span>
                      <div className="min-w-0">
                        <p className={`font-medium leading-snug ${isDone || isSkip ? "text-muted" : "text-main dark:text-slate-200"}`}>
                          {step.title}
                        </p>
                        {stepAssignees.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 mt-1">
                            <span className="text-[11px] text-muted font-medium">Người xử lý:</span>
                            {stepAssignees.map((a) => (
                              <span key={a.id} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-turquoise/15 text-[11px] font-medium text-teal-800 dark:text-teal-200">
                                <span className="w-3.5 h-3.5 rounded-full bg-turquoise text-navy text-[9px] font-bold inline-flex items-center justify-center shrink-0">
                                  {getInitials(a.name)}
                                </span>
                                {a.name}
                              </span>
                            ))}
                          </div>
                        )}
                        {step.department && (
                          <p className="text-[11px] text-muted/70 mt-0.5">{step.department.displayName}</p>
                        )}
                        {step.note && (
                          <div className="mt-2 flex items-start gap-2 rounded-lg border border-teal-200 dark:border-teal-800/60 bg-teal-50/50 dark:bg-teal-950/30 px-3 py-2 text-xs text-main">
                            <span className="font-bold text-teal-800 dark:text-teal-300 shrink-0">Ghi chú xử lý:</span>
                            <span className="break-words text-main leading-relaxed">{renderTextWithLinks(step.note)}</span>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex-shrink-0 flex items-center gap-1.5 flex-wrap justify-end">
                      <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${isActive ? "bg-turquoise/20 text-teal-700 dark:text-teal-300" :
                        isDone ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400" :
                          isSkip ? "bg-slate-100 text-slate-400" :
                            "bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400"
                        }`}>
                        {isActive ? "Đang làm" : isDone ? "Xong" : isSkip ? "Bỏ qua" : "Chờ"}
                      </span>
                      {canClaim && (
                        <button
                          type="button"
                          onClick={() => handleClaimStep(step.id)}
                          disabled={claimingStep === step.id}
                          className="text-[11px] text-turquoise hover:underline font-medium disabled:opacity-50"
                        >
                          {claimingStep === step.id ? "..." : "Nhận"}
                        </button>
                      )}
                      {canAdvance && (() => {
                        const nextPending = steps.find(s => s.status === "PENDING" && s.order > step.order);
                        return (
                          <button
                            type="button"
                            onClick={() => {
                              if (!nextPending) {
                                setCompleteOpen(true);
                              } else {
                                setEditStepOpen(null);
                                setAdvanceOpen(step.id);
                                setAdvanceForm({ note: "", newTitle: "", newAssigneeIds: [] });
                              }
                            }}
                            className="text-[11px] text-turquoise hover:underline font-medium"
                          >
                            {nextPending ? "Chuyển tiếp" : "Hoàn thành bước"}
                          </button>
                        );
                      })()}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => {
                            setAdvanceOpen(null);
                            setEditStepOpen(isEditOpen ? null : step.id);
                            const initialAssigneeIds = step.assignees && step.assignees.length > 0
                              ? step.assignees.map(a => a.id)
                              : step.assigneeId ? [step.assigneeId] : [];
                            setEditStepForm({ title: step.title, assigneeIds: initialAssigneeIds, note: step.note ?? "" });
                            if (!isEditOpen && stepUsers.length === 0 && !stepUsersLoading) {
                              setStepUsersLoading(true);
                              fetch(`/api/requests/${request.id}/assignable-users?forStep=true`)
                                .then(r => r.ok ? r.json() : { data: [] })
                                .then(b => setStepUsers(b?.data ?? []))
                                .catch(() => { })
                                .finally(() => setStepUsersLoading(false));
                            }
                          }}
                          className="text-[11px] text-muted hover:text-main font-medium"
                        >
                          Sửa
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDeleteStep(step.id)}
                          disabled={deletingStep === step.id}
                          className="text-[11px] text-red-400 hover:text-red-600 font-medium disabled:opacity-50"
                        >
                          {deletingStep === step.id ? "..." : "Xóa"}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Edit inline form */}
                  {isEditOpen && (
                    <div className="mt-3 pt-3 border-t border-border/50 flex flex-col gap-2">
                      <input
                        type="text"
                        placeholder="Tiêu đề bước *"
                        value={editStepForm.title}
                        onChange={e => setEditStepForm(f => ({ ...f, title: e.target.value }))}
                        maxLength={200}
                        className="h-8 w-full rounded-md border border-border bg-app px-3 text-xs text-main outline-none focus:border-turquoise"
                      />
                      <div className="relative flex items-center">
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => setEditStepAssigneePicker(true)}
                          onKeyDown={e => e.key === "Enter" && setEditStepAssigneePicker(true)}
                          className="min-h-8 w-full rounded-md border border-border bg-app px-3 py-1 text-xs text-left flex items-center flex-wrap gap-1 hover:border-turquoise transition-colors cursor-pointer pr-7"
                        >
                          {editStepForm.assigneeIds.length > 0 ? (
                            editStepForm.assigneeIds.map(id => {
                              const u = stepUsers.find(user => user.id === id);
                              return (
                                <span key={id} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-turquoise/20 text-[10px] font-bold text-teal-700">
                                  {u?.name ?? id}
                                </span>
                              );
                            })
                          ) : (
                            <span className="text-muted">{stepUsersLoading ? "Đang tải..." : "Chọn người xử lý (nhiều người)"}</span>
                          )}
                        </div>
                        {editStepForm.assigneeIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setEditStepForm(f => ({ ...f, assigneeIds: [] }))}
                            className="absolute right-2 text-muted hover:text-red-500 text-[11px]"
                          >✕</button>
                        )}
                      </div>
                      {editStepAssigneePicker && (
                        <MultiAssigneePickerModal
                          users={stepUsers}
                          selectedIds={editStepForm.assigneeIds}
                          onSelect={ids => setEditStepForm(f => ({ ...f, assigneeIds: ids }))}
                          onClose={() => setEditStepAssigneePicker(false)}
                          loading={stepUsersLoading}
                        />
                      )}
                      <textarea
                        placeholder="Ghi chú (tuỳ chọn)..."
                        value={editStepForm.note}
                        onChange={e => setEditStepForm(f => ({ ...f, note: e.target.value }))}
                        rows={2}
                        maxLength={2000}
                        className="w-full rounded-md border border-border bg-app px-3 py-1.5 text-xs text-main outline-none resize-none focus:border-turquoise"
                      />
                      <div className="flex gap-2 justify-end">
                        <button type="button" onClick={() => setEditStepOpen(null)} className="text-xs text-muted hover:text-main">Huỷ</button>
                        <Button type="button" variant="primary" size="sm" onClick={() => handleEditStep(step.id)} loading={editStepLoading} disabled={!editStepForm.title.trim()}>
                          Lưu
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Advance inline form */}
                  {advanceOpen === step.id && (() => {
                    const nextPending = steps.find(s => s.status === "PENDING" && s.order > step.order);
                    const openAdvPicker = () => {
                      if (!stepUsersLoading && stepUsers.length === 0) {
                        setStepUsersLoading(true);
                        fetch(`/api/requests/${request.id}/assignable-users?forStep=true`, { credentials: "include" })
                          .then(r => r.ok ? r.json() : { data: [] })
                          .then(d => setStepUsers(d.data ?? []))
                          .catch(() => { })
                          .finally(() => setStepUsersLoading(false));
                      }
                      setAdvanceAssigneePicker(true);
                    };
                    return (
                      <div className="mt-3 pt-3 border-t border-border/50 flex flex-col gap-2">
                        {nextPending ? (
                          <div className="flex items-center gap-2 px-2 py-1.5 bg-teal-50 border border-teal-200 rounded-md">
                            <span className="w-4 h-4 rounded-full bg-turquoise flex items-center justify-center text-[9px] font-bold text-navy flex-shrink-0">{nextPending.order}</span>
                            <div className="min-w-0">
                              <p className="text-[11px] font-semibold text-teal-700 truncate">{nextPending.title}</p>
                              {nextPending.assignee && <p className="text-[10px] text-teal-600">{nextPending.assignee.name}</p>}
                            </div>
                            <span className="text-[10px] text-teal-600 ml-auto flex-shrink-0">sẽ được kích hoạt</span>
                          </div>
                        ) : (
                          <>
                            <p className="text-[11px] text-muted">Tạo bước tiếp theo (tuỳ chọn):</p>
                            <input
                              type="text"
                              placeholder="Tiêu đề bước tiếp theo..."
                              value={advanceForm.newTitle}
                              onChange={e => setAdvanceForm(f => ({ ...f, newTitle: e.target.value }))}
                              maxLength={200}
                              className="h-8 w-full rounded-md border border-border bg-app px-3 text-xs text-main outline-none focus:border-turquoise"
                            />
                            <div className="relative flex items-center">
                              <div
                                role="button"
                                tabIndex={0}
                                onClick={openAdvPicker}
                                onKeyDown={e => e.key === "Enter" && openAdvPicker()}
                                className="min-h-8 w-full rounded-md border border-border bg-app px-3 py-1 text-xs text-left flex items-center flex-wrap gap-1 hover:border-turquoise transition-colors cursor-pointer pr-7"
                              >
                                {advanceForm.newAssigneeIds.length > 0 ? (
                                  advanceForm.newAssigneeIds.map(id => {
                                    const u = stepUsers.find(user => user.id === id);
                                    return (
                                      <span key={id} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-turquoise/20 text-[10px] font-bold text-teal-700">
                                        {u?.name ?? id}
                                      </span>
                                    );
                                  })
                                ) : (
                                  <span className="text-muted">Người xử lý bước tiếp theo (tuỳ chọn)</span>
                                )}
                              </div>
                              {advanceForm.newAssigneeIds.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setAdvanceForm(f => ({ ...f, newAssigneeIds: [] }))}
                                  className="absolute right-2 text-muted hover:text-red-500 text-[11px]"
                                >✕</button>
                              )}
                            </div>
                            {advanceAssigneePicker && (
                              <MultiAssigneePickerModal
                                users={stepUsers}
                                selectedIds={advanceForm.newAssigneeIds}
                                onSelect={ids => { setAdvanceForm(f => ({ ...f, newAssigneeIds: ids })); setAdvanceAssigneePicker(false); }}
                                onClose={() => setAdvanceAssigneePicker(false)}
                                loading={stepUsersLoading}
                              />
                            )}
                          </>
                        )}
                        {canRequestApproval && (
                          <div className="relative flex items-center">
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() => {
                                if (!stepUsersLoading && stepUsers.length === 0) {
                                  setStepUsersLoading(true);
                                  fetch(`/api/requests/${request.id}/assignable-users?forStep=true`, { credentials: "include" })
                                    .then(r => r.ok ? r.json() : { data: [] })
                                    .then(d => setStepUsers(d.data ?? []))
                                    .catch(() => { })
                                    .finally(() => setStepUsersLoading(false));
                                }
                                setAdvanceApproverPicker(true);
                              }}
                              onKeyDown={e => e.key === "Enter" && setAdvanceApproverPicker(true)}
                              className="min-h-8 w-full rounded-md border border-amber-300 dark:border-amber-700/60 bg-amber-50/50 dark:bg-amber-950/20 px-3 py-1 text-xs text-left flex items-center flex-wrap gap-1 hover:border-amber-400 transition-colors cursor-pointer pr-7"
                            >
                              {advanceForm.approverId ? (
                                (() => {
                                  const u = stepUsers.find(user => user.id === advanceForm.approverId);
                                  return (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                                      Duyệt bởi: {u?.name ?? advanceForm.approverId}
                                    </span>
                                  );
                                })()
                              ) : (
                                <span className="text-amber-800/70 dark:text-amber-300/70">Người duyệt (mặc định: tự động tìm quản lý)</span>
                              )}
                            </div>
                            {advanceForm.approverId && (
                              <button
                                type="button"
                                onClick={() => setAdvanceForm(f => ({ ...f, approverId: undefined }))}
                                className="absolute right-2 text-amber-700 hover:text-red-500 text-[11px]"
                              >✕</button>
                            )}
                          </div>
                        )}
                        {advanceApproverPicker && (
                          <AssigneePickerModal
                            users={stepUsers}
                            selectedId={advanceForm.approverId ?? ""}
                            onSelect={id => { setAdvanceForm(f => ({ ...f, approverId: id })); setAdvanceApproverPicker(false); }}
                            onClose={() => setAdvanceApproverPicker(false)}
                            loading={stepUsersLoading}
                          />
                        )}
                        <textarea
                          placeholder="Mô tả / Ghi chú xử lý..."
                          value={advanceForm.note}
                          onChange={e => setAdvanceForm(f => ({ ...f, note: e.target.value }))}
                          rows={2}
                          maxLength={2000}
                          className="w-full rounded-md border border-border bg-app px-3 py-1.5 text-xs text-main outline-none resize-none focus:border-turquoise"
                        />
                        <div className="flex gap-2 justify-end flex-wrap items-center">
                          <button type="button" onClick={() => setAdvanceOpen(null)} className="text-xs text-muted hover:text-main">Huỷ</button>
                          {canRequestApproval && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => handleAdvanceStep(step.id, { requestApproval: true, approverId: advanceForm.approverId })}
                              loading={advanceLoading || requestingApproval}
                              className="text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100"
                            >
                              Hoàn thành & Yêu cầu duyệt
                            </Button>
                          )}
                          <Button type="button" variant="primary" size="sm" onClick={() => handleAdvanceStep(step.id)} loading={advanceLoading}>
                            Hoàn thành bước
                          </Button>
                        </div>
                      </div>
                    );
                  })()}
                </li>
              );
            })}
          </ol>
        )}

        {/* Add step form */}
        {addStepOpen && (
          <div className="mt-3 flex flex-col gap-2 rounded-lg border border-border/60 bg-app/40 p-3">
            <p className="text-[11px] font-semibold text-muted">Thêm bước xử lý</p>
            <input
              type="text"
              placeholder="Tiêu đề bước *"
              value={addStepForm.title}
              onChange={e => setAddStepForm(f => ({ ...f, title: e.target.value }))}
              maxLength={200}
              className="h-8 w-full rounded-md border border-border bg-surface px-3 text-xs text-main outline-none focus:border-turquoise"
            />
            <div className="relative flex items-center">
              <div
                role="button"
                tabIndex={0}
                onClick={() => setAddStepAssigneePicker(true)}
                onKeyDown={e => e.key === "Enter" && setAddStepAssigneePicker(true)}
                className="min-h-8 w-full rounded-md border border-border bg-surface px-3 py-1 text-xs text-left flex items-center flex-wrap gap-1 hover:border-turquoise transition-colors cursor-pointer pr-7"
              >
                {addStepForm.assigneeIds.length > 0 ? (
                  addStepForm.assigneeIds.map(id => {
                    const u = stepUsers.find(user => user.id === id);
                    return (
                      <span key={id} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-turquoise/20 text-[10px] font-bold text-teal-700">
                        {u?.name ?? id}
                      </span>
                    );
                  })
                ) : (
                  <span className="text-muted">{stepUsersLoading ? "Đang tải..." : "Chọn người xử lý (nhiều người) *"}</span>
                )}
              </div>
              {addStepForm.assigneeIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setAddStepForm(f => ({ ...f, assigneeIds: [] }))}
                  className="absolute right-2 text-muted hover:text-red-500 text-[11px]"
                >✕</button>
              )}
            </div>
            {addStepAssigneePicker && (
              <MultiAssigneePickerModal
                users={stepUsers}
                selectedIds={addStepForm.assigneeIds}
                onSelect={ids => setAddStepForm(f => ({ ...f, assigneeIds: ids }))}
                onClose={() => setAddStepAssigneePicker(false)}
                loading={stepUsersLoading}
              />
            )}
            <textarea
              placeholder="Ghi chú (tuỳ chọn)..."
              value={addStepForm.note}
              onChange={e => setAddStepForm(f => ({ ...f, note: e.target.value }))}
              rows={2}
              maxLength={2000}
              className="w-full rounded-md border border-border bg-surface px-3 py-1.5 text-xs text-main outline-none resize-none focus:border-turquoise"
            />
            <label className="flex items-center gap-2 text-xs text-main cursor-pointer select-none">
              <input
                type="checkbox"
                checked={addStepForm.isApproval}
                onChange={e => setAddStepForm(f => ({ ...f, isApproval: e.target.checked }))}
                className="accent-turquoise w-3.5 h-3.5"
              />
              Bước phê duyệt <span className="text-muted text-[10px]">(gửi yêu cầu duyệt cho người được chọn)</span>
            </label>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setAddStepOpen(false)} className="text-xs text-muted hover:text-main">Huỷ</button>
              <Button type="button" variant="primary" size="sm" onClick={handleAddStep} loading={addStepLoading} disabled={!addStepForm.title.trim() || addStepForm.assigneeIds.length === 0}>
                {addStepForm.isApproval ? "Thêm bước & Yêu cầu duyệt" : "Thêm bước"}
              </Button>
            </div>
          </div>
        )}
      </div>



      {/* Actions */}
      {(canAssign || canRequestApproval || canClaim || canHold || canResume || canComplete || canClose || canAccept || canCancel) && (
        <div className="px-6 py-4 bg-surface dark:bg-slate-800 flex gap-2 flex-wrap items-center">
          {canAssign && (
            <div className="flex min-w-[200px] flex-1 flex-col gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAssigneePickerOpen(true)}
                  disabled={assigning || loading || assignableLoading || assignableUsers.length === 0}
                  className="h-9 min-w-0 flex-1 rounded-md border border-border bg-surface px-3 text-left text-sm outline-none transition-colors hover:border-border focus-visible:border-turquoise focus-visible:ring-2 focus-visible:ring-turquoise/15 disabled:opacity-60 truncate"
                >
                  {assignableLoading
                    ? <span className="text-muted">Đang tải...</span>
                    : assigneeId
                      ? <span className="text-main">{assignableUsers.find(u => u.id === assigneeId)?.name ?? "Đã chọn"}</span>
                      : <span className="text-muted">{assignableUsers.length === 0 ? "Không có người xử lý" : "Chọn người xử lý..."}</span>
                  }
                </button>
                <Button type="button" variant="secondary" size="sm" onClick={handleAssign} loading={assigning} disabled={!assigneeId || assignableLoading || assignableUsers.length === 0}>
                  Phân công
                </Button>
                {assigneePickerOpen && (
                  <AssigneePickerModal
                    users={assignableUsers}
                    selectedId={assigneeId}
                    onSelect={(id) => setAssigneeId(id)}
                    onClose={() => setAssigneePickerOpen(false)}
                    loading={assignableLoading}
                  />
                )}
              </div>
              {assigneeId && assigneeId !== request.assigneeId && (
                <textarea
                  value={handoverNote}
                  onChange={(e) => setHandoverNote(e.target.value)}
                  rows={2}
                  placeholder="Ghi chú chuyển giao (tuỳ chọn)..."
                  maxLength={500}
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-xs text-main placeholder-slate-400 outline-none resize-none focus-visible:border-turquoise focus-visible:ring-2 focus-visible:ring-turquoise/15"
                />
              )}
            </div>
          )}
          {canClaim && (
            <Button type="button" variant="secondary" size="sm" onClick={handleClaim} loading={loading}>
              Nhận yêu cầu
            </Button>
          )}
          {canRequestApproval && request.status === "OPEN" && (
            <Button type="button" variant="ghost" size="sm" onClick={handleRequestApproval} loading={requestingApproval}>
              Yêu cầu duyệt
            </Button>
          )}
          {canHold && (
            <Button type="button" variant="ghost" size="sm" onClick={handleHold} loading={loading}>
              ⏸ Tạm giữ
            </Button>
          )}
          {canResume && (
            <Button type="button" variant="secondary" size="sm" onClick={handleResume} loading={loading}>
              ▶ Tiếp tục
            </Button>
          )}
          {canComplete && (
            <Button type="button" variant="primary" size="sm" onClick={handleCompleteOrAdvance} loading={advanceLoading || loading}>
              {activeStep && activeStep.assigneeId === currentUserId
                ? steps.find(s => s.status === "PENDING" && s.order > activeStep.order)
                  ? "Hoàn thành bước"
                  : "Hoàn thành"
                : "Hoàn thành"}
            </Button>
          )}
          {canClose && (
            <Button type="button" variant="primary" size="sm" onClick={handleClose} loading={loading}>
              Đóng yêu cầu
            </Button>
          )}
          {canAccept && (
            <Button type="button" variant="primary" size="sm" onClick={handleAccept} loading={loading}>
              Xác nhận hoàn thành
            </Button>
          )}
          {canCancel && (
            <Button type="button" variant="ghost" size="sm" onClick={handleCancel} loading={loading} className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/20">
              Huỷ yêu cầu
            </Button>
          )}
        </div>
      )}

      {/* Complete modal */}
      <Modal open={completeOpen} onClose={() => setCompleteOpen(false)} title="Hoàn thành yêu cầu">
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted">
            Mô tả giải pháp đã thực hiện <span className="text-rose-500 font-bold">*</span> (Bắt buộc — nội dung này sẽ được đính kèm trong email gửi cho người yêu cầu).
          </p>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Mô tả giải pháp đã thực hiện (Bắt buộc)..."
            rows={4}
            className="w-full px-3.5 py-2.5 text-sm border border-border rounded-lg bg-surface text-main transition-all duration-200 outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15 placeholder:text-muted resize-none"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setCompleteOpen(false)}>Huỷ</Button>
            <Button type="button" variant="primary" size="sm" onClick={handleComplete} loading={loading} disabled={!notes.trim() || loading}>
              Xác nhận hoàn thành
            </Button>
          </div>
        </div>
      </Modal>

      {editOpen && (
        <EditRequestModal
          request={request}
          role={role}
          onClose={() => setEditOpen(false)}
          onUpdate={onUpdate}
        />
      )}
    </div>
  );
}

function EditRequestModal({
  request,
  role,
  onClose,
  onUpdate,
}: {
  request: Request;
  role: string;
  onClose: () => void;
  onUpdate?: (updated: Request) => void;
}) {
  const { toast } = useToast();
  const [title, setTitle] = useState(request.title);
  const [description, setDescription] = useState(request.description || "");
  const [priority, setPriority] = useState(request.priority);
  const [departmentId, setDepartmentId] = useState<string>(request.departmentId || "");
  const [departments, setDepartments] = useState<Array<{ id: string; displayName: string; slug: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState<string>(request.category);

  const isAdmin = role === "ADMIN";

  useEffect(() => {
    if (isAdmin) {
      fetch("/api/departments/list")
        .then(res => res.ok ? res.json() : null)
        .then(body => {
          if (body?.data) setDepartments(body.data);
        })
        .catch(() => { });
    }
  }, [isAdmin]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      toast("Tiêu đề không được để trống", "error");
      return;
    }
    setLoading(true);
    try {
      const payload: any = {
        title: title.trim(),
        description: description.trim(),
        priority,
        category,
      };
      if (isAdmin) {
        payload.departmentId = departmentId || null;
      }

      const res = await fetch(`/api/requests/${request.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = res.headers.get("content-type")?.includes("application/json") ? await res.json() : {};
      if (!res.ok) throw new Error(body?.error || "Lỗi khi cập nhật thông tin");

      toast("Đã cập nhật thông tin yêu cầu.", "success");
      onUpdate?.(body);
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Lỗi khi cập nhật thông tin", "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Chỉnh sửa thông tin yêu cầu">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div>
          <label className="block text-[11px] font-semibold text-muted mb-1.5">
            Tiêu đề *
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            required
            className="w-full px-3.5 py-2.5 text-sm border border-border rounded-lg bg-surface text-main outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-muted mb-1.5">
            Mô tả
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={2000}
            rows={4}
            className="w-full px-3.5 py-2.5 text-sm border border-border rounded-lg bg-surface text-main outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15 resize-none"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-muted mb-1.5">
            Mức độ ưu tiên
          </label>
          <div className="flex flex-wrap gap-2">
            {(Object.entries(PRIORITY_LABELS) as [string, string][]).map(([v, l]) => (
              <button
                key={v}
                type="button"
                onClick={() => setPriority(v as any)}
                className={`px-4 py-1.5 rounded-full text-sm border transition-colors ${priority === v
                  ? "bg-teal-600 border-teal-600 text-white font-medium"
                  : "border-gray-300 text-gray-600 hover:border-teal-400 hover:text-teal-600 bg-surface"
                  }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-muted mb-1.5">Danh mục</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm border border-border rounded-lg bg-surface text-main outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15 resize-none"
          >
            <option value="">-- Chọn danh mục --</option>
            {(Object.entries(CATEGORY_LABELS) as [string, string][]).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>

        {isAdmin && (
          <div>
            <label className="block text-[11px] font-semibold text-muted mb-1.5">
              Phòng ban
            </label>
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="w-full h-10 px-3 border border-border rounded-lg bg-surface text-main outline-none focus:border-turquoise"
            >
              <option value="">-- Chọn phòng ban --</option>
              {departments.map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.displayName}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex justify-end gap-2 mt-2">
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={loading}>
            Huỷ
          </Button>
          <Button type="submit" variant="primary" size="sm" loading={loading} disabled={!title.trim()}>
            Lưu thay đổi
          </Button>
        </div>
      </form>
    </Modal>
  );
}
