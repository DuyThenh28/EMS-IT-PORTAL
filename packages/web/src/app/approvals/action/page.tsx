"use client";
import { useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, XCircle, Loader2, AlertTriangle } from "lucide-react";

function ApprovalAction() {
  const searchParams = useSearchParams();
  const token    = searchParams.get("token") ?? "";
  const decision = searchParams.get("decision") as "approve" | "reject" | null;

  const [comment, setComment] = useState("");
  const [state,   setState]   = useState<"idle" | "submitting" | "done" | "error">("idle");
  const [errMsg,  setErrMsg]  = useState("");
  const submittingRef = useRef(false);

  const isApprove = decision === "approve";
  const isReject  = decision === "reject";
  const validDecision = isApprove || isReject;

  async function submit() {
    if (!token || !validDecision || submittingRef.current) return;
    submittingRef.current = true;
    setState("submitting");
    try {
      const res = await fetch("/api/approvals/decide", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, decision, comment: comment.trim() || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Có lỗi xảy ra");
      setState("done");
    } catch (err: any) {
      setErrMsg(err?.message ?? "Có lỗi xảy ra");
      setState("error");
      submittingRef.current = false;
    }
  }

  // Auto-submit on mount if token and decision are present (one-click from email)
  useEffect(() => {
    if (token && validDecision && state === "idle") {
      submit();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!token || !validDecision) {
    return (
      <Card>
        <AlertTriangle className="text-amber-500 mx-auto mb-4" size={48} />
        <h1 className="text-xl font-bold text-slate-800 mb-2">Link không hợp lệ</h1>
        <p className="text-slate-500 text-sm">Link phê duyệt không đúng hoặc đã hết hạn. Vui lòng vào portal để thực hiện.</p>
        <a href="/approvals/pending" className="inline-block w-full py-3 rounded-xl bg-[#10CFC9] text-[#0F172A] font-bold text-sm text-center mt-6 hover:bg-[#0eb8b3] transition-colors">Vào portal phê duyệt</a>
      </Card>
    );
  }

  if (state === "submitting") {
    return (
      <Card>
        <Loader2 className="text-turquoise animate-spin mx-auto mb-4" size={48} />
        <h1 className="text-xl font-bold text-slate-800 mb-2">{isApprove ? "Đang phê duyệt..." : "Đang từ chối..."}</h1>
        <p className="text-slate-500 text-sm">Vui lòng chờ trong giây lát.</p>
      </Card>
    );
  }

  if (state === "done") {
    return (
      <Card>
        {isApprove ? (
          <CheckCircle2 className="text-emerald-500 mx-auto mb-4" size={52} />
        ) : (
          <XCircle className="text-red-500 mx-auto mb-4" size={52} />
        )}
        <h1 className="text-2xl font-bold text-slate-800 mb-2">
          {isApprove ? "Đã phê duyệt!" : "Đã từ chối!"}
        </h1>
        <p className="text-slate-500 text-sm mb-6">
          {isApprove
            ? "Yêu cầu đã được phê duyệt và sẽ được chuyển sang xử lý."
            : "Yêu cầu đã được từ chối. Người tạo sẽ nhận thông báo."}
        </p>
        <a href="/approvals/pending" className="inline-block w-full py-3 rounded-xl bg-[#10CFC9] text-[#0F172A] font-bold text-sm text-center hover:bg-[#0eb8b3] transition-colors">Xem danh sách chờ duyệt</a>
      </Card>
    );
  }

  if (state === "error") {
    return (
      <Card>
        <AlertTriangle className="text-amber-500 mx-auto mb-4" size={48} />
        <h1 className="text-xl font-bold text-slate-800 mb-2">Không thể thực hiện</h1>
        <p className="text-red-600 text-sm bg-red-50 border border-red-200 rounded-lg px-4 py-3 mb-6">{errMsg}</p>
        <a href="/approvals/pending" className="inline-block w-full py-3 rounded-xl bg-[#10CFC9] text-[#0F172A] font-bold text-sm text-center hover:bg-[#0eb8b3] transition-colors">Vào portal để thực hiện</a>
      </Card>
    );
  }

  return null;
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-lg p-10 max-w-md w-full text-center">
        {/* Logo */}
        <div className="mb-8">
          <div className="text-2xl font-black text-navy tracking-tight">
            COTECCO<span className="text-turquoise">N</span>S
          </div>
          <div className="text-xs text-slate-400 uppercase tracking-widest mt-1">IT Support Portal</div>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function ApprovalActionPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="text-turquoise animate-spin" size={32} />
      </div>
    }>
      <ApprovalAction />
    </Suspense>
  );
}
