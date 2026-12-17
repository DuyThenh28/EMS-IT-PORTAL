"use client";
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { CheckCircle2, XCircle, Loader2, Package, MapPin, AlertTriangle } from "lucide-react";

interface TransferDetail {
  id: string;
  requestNumber: string;
  status: string;
  origin: { name: string };
  destination: { name: string };
  createdBy: { name: string; email: string };
  notes?: string;
  items: { id: string; asset: { assetTag: string; name: string } }[];
  managerName?: string;
  approvedBy?: string;
  approvedAt?: string;
}

export default function Level2ApprovalPage() {
  const { token } = useParams<{ token: string }>();
  const searchParams = useSearchParams();
  const action = searchParams.get("action");

  const [transfer, setTransfer]     = useState<TransferDetail | null>(null);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState<string | null>(null);
  const [note, setNote]             = useState("");
  const [verifierEmail, setVerifierEmail] = useState("");
  const [verifierError, setVerifierError] = useState("");
  const [noteError, setNoteError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [submittingAction, setSubmittingAction] = useState<"approve" | "reject" | null>(null);
  const [result, setResult]         = useState<{ ok: boolean; message: string } | null>(null);
  const [showReject, setShowReject] = useState(false);

  async function loadTransfer(email?: string) {
    const qs = email ? `?email=${encodeURIComponent(email)}` : "";
    return fetch(`/api/assets/transfers/approval/it/${token}${qs}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.error) { setError(data.error); }
        else if (data.requiresVerification) { setTransfer(null); }
        else { setError(null); setTransfer(data); }
      })
      .catch(() => setError("Không thể tải thông tin phiếu."))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    loadTransfer();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function verifyEmail() {
    if (!verifierEmail.trim()) {
      setVerifierError("Vui lòng nhập email người duyệt cấp 2.");
      return;
    }
    setVerifierError("");
    setVerifying(true);
    setError(null);
    try {
      await loadTransfer(verifierEmail.trim());
    } finally {
      setVerifying(false);
    }
  }

  async function doAction(act: "approve" | "reject") {
    if (act === "reject" && !note.trim()) {
      setNoteError("Vui lòng nhập lý do từ chối.");
      return;
    }
    setNoteError("");
    setSubmittingAction(act);
    try {
      const res = await fetch(`/api/assets/transfers/approval/it/${token}/${act}`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify(act === "reject" ? { note, email: verifierEmail.trim() } : { email: verifierEmail.trim() }),
      });
      const data = await res.json();
      if (!res.ok) { setResult({ ok: false, message: data.error ?? "Có lỗi xảy ra." }); }
      else         { setResult({ ok: true,  message: data.message }); }
    } catch {
      setResult({ ok: false, message: "Không thể kết nối máy chủ." });
    } finally {
      setSubmittingAction(null);
    }
  }

  useEffect(() => {
    if (!transfer || result) return;
    if (action === "reject")  setShowReject(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transfer]);

  if (loading) return (
    <Shell><div className="flex justify-center py-20"><Loader2 size={28} className="animate-spin text-slate-400" /></div></Shell>
  );

  if (!transfer) return (
    <Shell>
      <div className="py-8">
        <p className="text-xs text-slate-400 uppercase tracking-widest font-semibold mb-1">Xác minh người duyệt cấp 2</p>
        <h1 className="text-xl font-bold text-slate-800 mb-3">Nhập email quản lý cấp 2</h1>
        <p className="text-sm text-slate-500 mb-5">Để bảo vệ phiếu chuyển tài sản, link duyệt cần xác minh email người nhận trước khi hiển thị chi tiết.</p>
        {error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2" htmlFor="level2-approval-email">Email người duyệt cấp 2</label>
        <input
          id="level2-approval-email"
          type="email"
          value={verifierEmail}
          onChange={(e) => { setVerifierEmail(e.target.value); if (verifierError) setVerifierError(""); if (error) setError(null); }}
          aria-invalid={!!verifierError}
          aria-describedby={verifierError ? "level2-approval-email-help level2-approval-email-error" : "level2-approval-email-help"}
          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
          placeholder="name@company.com"
        />
        <p id="level2-approval-email-help" className="mt-2 text-xs text-slate-500">Email phải trùng với email quản lý cấp 2 nhận từ Power Automate.</p>
        {verifierError && <p id="level2-approval-email-error" className="mt-2 text-xs font-medium text-red-600">{verifierError}</p>}
        <button
          onClick={verifyEmail}
          disabled={verifying}
          aria-busy={verifying}
          className="mt-4 w-full bg-[#16315E] hover:bg-[#10264A] text-white font-semibold py-3 px-4 rounded-lg text-sm flex items-center justify-center gap-2 disabled:bg-slate-500 disabled:text-white transition-colors"
        >
          {verifying ? <Loader2 size={15} className="animate-spin" /> : null}
          {verifying && <span role="status" aria-live="polite" className="sr-only">Đang tải phiếu</span>}
          {verifying ? "Đang tải phiếu..." : "Xem phiếu"}
        </button>
      </div>
    </Shell>
  );

  const isActionable = transfer?.status === "PENDING_IT_APPROVAL";

  if (result) return (
    <Shell>
      <div className="text-center py-12">
        {result.ok
          ? <CheckCircle2 size={48} className="mx-auto mb-4 text-emerald-500" />
          : <XCircle size={48} className="mx-auto mb-4 text-red-500" />}
        <p className="text-lg font-semibold text-slate-800">{result.message}</p>
        <p className="text-sm text-slate-500 mt-2">Bạn có thể đóng tab này.</p>
      </div>
    </Shell>
  );

  return (
    <Shell>
      <div className="mb-6">
        <div className="text-xs text-slate-400 uppercase tracking-widest font-semibold mb-1">Phê duyệt cấp 2</div>
        <h1 className="text-xl font-bold text-slate-800">Phiếu <span className="font-mono text-[#16315E]">{transfer?.requestNumber}</span></h1>
        {transfer?.createdBy && (
          <p className="text-sm text-slate-500 mt-1">Tạo bởi <strong>{transfer.createdBy.name}</strong></p>
        )}
        {transfer?.managerName && (
          <p className="mt-0.5 flex items-center gap-1.5 text-sm font-medium text-emerald-700">
            <CheckCircle2 size={14} aria-hidden="true" />
            Quản lý cấp 1 {transfer.managerName} đã phê duyệt
          </p>
        )}
      </div>
      {error && <p role="alert" className="mb-5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="grid grid-cols-2 gap-3 mb-6">
        <InfoCard label="Từ kho" value={transfer?.origin.name ?? ""} icon={<MapPin size={14} />} />
        <InfoCard label="Đến kho" value={transfer?.destination.name ?? ""} icon={<MapPin size={14} />} />
      </div>

      <div className="mb-5">
        <h2 className="text-xs text-slate-400 uppercase tracking-wider font-semibold mb-2">Thiết bị ({transfer?.items.length})</h2>
        <div className="rounded-lg border border-slate-100 divide-y divide-slate-100">
          {transfer?.items.map((it) => (
            <div key={it.id} className="flex items-center gap-3 px-4 py-2.5">
              <Package size={14} className="text-slate-400 flex-shrink-0" />
              <div>
                <p className="text-[13px] font-medium text-slate-700">{it.asset.name}</p>
                <p className="text-[11px] text-slate-400 font-mono">{it.asset.assetTag}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {transfer?.notes && (
        <div className="mb-5 p-3 bg-slate-50 rounded-lg border border-slate-100">
          <h2 className="text-xs text-slate-400 font-semibold mb-1">Ghi chú</h2>
          <p className="text-[13px] text-slate-600">{transfer.notes}</p>
        </div>
      )}

      {!isActionable ? (
        <div className="text-center py-4 bg-slate-50 rounded-lg border border-slate-100">
          <p className="text-sm text-slate-500">Phiếu này đã được xử lý (trạng thái: <strong>{transfer?.status}</strong>).</p>
        </div>
      ) : (
        <>
          {!showReject ? (
            <div role="group" aria-label="Hành động phê duyệt cấp 2" className="flex gap-3">
              <button
                onClick={() => doAction("approve")}
                disabled={!!submittingAction}
                aria-busy={submittingAction === "approve"}
                className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-3 px-4 rounded-lg text-sm flex items-center justify-center gap-2 disabled:bg-slate-500 disabled:text-white transition-colors"
              >
                {submittingAction === "approve" ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                {submittingAction === "approve" && <span role="status" aria-live="polite" className="sr-only">Đang gửi quyết định phê duyệt</span>}
                {submittingAction === "approve" ? "Đang gửi..." : action === "approve" ? "Xác nhận phê duyệt cấp 2" : "Phê duyệt cấp 2"}
              </button>
              <button
                onClick={() => setShowReject(true)}
                disabled={!!submittingAction}
                className="flex-1 border-2 border-red-700 text-red-700 hover:bg-red-50 font-semibold py-3 px-4 rounded-lg text-sm flex items-center justify-center gap-2 disabled:border-slate-500 disabled:bg-slate-100 disabled:text-slate-700 transition-colors"
              >
                <XCircle size={15} /> Từ chối
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider" htmlFor="level2-reject-note">Lý do từ chối *</label>
              <textarea
                id="level2-reject-note"
                value={note}
                onChange={(e) => { setNote(e.target.value); if (noteError) setNoteError(""); }}
                maxLength={500}
                rows={3}
                placeholder="Nhập lý do từ chối phiếu này..."
                aria-invalid={!!noteError}
                aria-describedby={noteError ? "level2-reject-note-error" : undefined}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100 resize-none"
              />
              {noteError && <p id="level2-reject-note-error" className="text-xs font-medium text-red-600">{noteError}</p>}
              <div className="flex gap-3">
                <button
                  onClick={() => setShowReject(false)}
                  className="flex-1 border border-slate-200 text-slate-600 py-2.5 rounded-lg text-sm font-medium hover:bg-slate-50 transition-colors"
                >
                  Huỷ
                </button>
                <button
                  onClick={() => doAction("reject")}
                  disabled={!!submittingAction}
                  aria-busy={submittingAction === "reject"}
                  className="flex-1 bg-red-600 hover:bg-red-700 text-white font-semibold py-2.5 px-4 rounded-lg text-sm flex items-center justify-center gap-2 disabled:bg-slate-500 disabled:text-white transition-colors"
                >
                  {submittingAction === "reject" ? <Loader2 size={14} className="animate-spin" /> : null}
                  {submittingAction === "reject" && <span role="status" aria-live="polite" className="sr-only">Đang gửi quyết định từ chối</span>}
                  {submittingAction === "reject" ? "Đang gửi từ chối..." : "Xác nhận từ chối"}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#EBEDF2] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-xl shadow-sm overflow-hidden">
        <div className="h-1.5 bg-indigo-500" />
        <div className="px-6 py-5 border-b border-slate-100 bg-[#16315E]">
          <p className="text-[10px] text-[#A5F3FC] font-bold tracking-[3px] uppercase">COTECCONS EMS</p>
        </div>
        <div className="p-6">{children}</div>
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-100">
          <p className="text-[11px] text-slate-400 text-center">Hệ thống quản lý tài sản thiết bị nội bộ &bull; Không trả lời email này</p>
        </div>
      </div>
    </div>
  );
}

function InfoCard({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="bg-slate-50 rounded-lg p-3 border border-slate-100">
      <div className="flex items-center gap-1.5 text-slate-400 mb-1">
        {icon}
        <span className="text-[11px] font-semibold uppercase tracking-wider">{label}</span>
      </div>
      <p className="text-[13px] font-semibold text-slate-700">{value}</p>
    </div>
  );
}
