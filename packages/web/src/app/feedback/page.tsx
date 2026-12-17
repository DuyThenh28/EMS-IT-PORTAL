"use client";
import { useRef, useState, Suspense, type KeyboardEvent } from "react";
import { useSearchParams } from "next/navigation";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

function FeedbackForm() {
  const searchParams  = useSearchParams();
  const token         = searchParams.get("token") ?? "";

  const [score,   setScore]   = useState(0);
  const [hover,   setHover]   = useState(0);
  const [comment, setComment] = useState("");
  const [state,   setState]   = useState<"idle" | "submitting" | "done" | "error">("idle");
  const [errMsg,  setErrMsg]  = useState("");
  const submittingRef = useRef(false);

  async function submit() {
    if (!score || submittingRef.current) return;
    submittingRef.current = true;
    setState("submitting");
    try {
      const res = await fetch("/api/public/csat/submit", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ token, score, comment: comment || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Lỗi gửi đánh giá");
      setState("done");
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : "Lỗi");
      setState("error");
    } finally {
      submittingRef.current = false;
    }
  }

  function selectScore(nextScore: number) {
    const normalized = Math.min(5, Math.max(1, nextScore));
    setScore(normalized);
    setHover(0);
    requestAnimationFrame(() => document.getElementById(`feedback-score-${normalized}`)?.focus());
  }

  function handleScoreKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentScore: number) {
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      selectScore(currentScore + 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      selectScore(currentScore - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      selectScore(1);
    } else if (event.key === "End") {
      event.preventDefault();
      selectScore(5);
    } else if (event.key === "Enter" || event.key === " " || event.key === "Space" || event.key === "Spacebar" || event.code === "Space") {
      event.preventDefault();
      selectScore(currentScore);
    }
  }

  if (!token) {
    return (
      <p className="text-red-500 text-center">Link không hợp lệ.</p>
    );
  }

  if (state === "done") {
    return (
      <div className="text-center space-y-4">
        <div className="text-5xl">🎉</div>
        <h2 className="text-xl font-bold text-slate-800">Cảm ơn bạn!</h2>
        <p className="text-slate-500">Đánh giá của bạn giúp chúng tôi cải thiện dịch vụ.</p>
      </div>
    );
  }

  if (state === "error") {
    return (
      <div className="text-center space-y-4">
        <p className="text-red-600 font-medium">{errMsg}</p>
        <p className="text-slate-400 text-sm">Link có thể đã hết hạn hoặc đã được sử dụng.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-800 mb-1.5">Đánh giá hỗ trợ</h2>
        <p className="text-slate-500 text-sm">Yêu cầu của bạn đã được xử lý xong. Hãy cho chúng tôi biết trải nghiệm của bạn.</p>
      </div>

      {/* Star rating */}
      <div>
        <p id="feedback-score-label" className="text-sm font-semibold text-slate-600 mb-3">Mức độ hài lòng</p>
        <div className="flex gap-2" role="radiogroup" aria-labelledby="feedback-score-label">
          {[1, 2, 3, 4, 5].map((s) => (
            <button
              key={s}
              id={`feedback-score-${s}`}
              type="button"
              role="radio"
              aria-checked={score === s}
              tabIndex={score === s || (!score && s === 1) ? 0 : -1}
              onMouseEnter={() => setHover(s)}
              onMouseLeave={() => setHover(0)}
              onClick={() => selectScore(s)}
              onKeyDown={(event) => handleScoreKeyDown(event, s)}
              className="rounded transition-transform hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-turquoise focus-visible:ring-offset-2"
              aria-label={`${s} sao`}
            >
              <Star
                size={36}
                className={cn(
                  "transition-colors",
                  (hover || score) >= s
                    ? "fill-amber-400 text-amber-400"
                    : "fill-slate-100 text-slate-300"
                )}
              />
            </button>
          ))}
        </div>
        {score > 0 && (
          <p className="text-sm text-slate-500 mt-2">
            {["", "Rất không hài lòng", "Không hài lòng", "Bình thường", "Hài lòng", "Rất hài lòng"][score]}
          </p>
        )}
      </div>

      {/* Comment */}
      <div>
        <label htmlFor="feedback-comment" className="block text-sm font-semibold text-slate-600 mb-1.5">
          Nhận xét thêm <span className="font-normal text-slate-400">(tuỳ chọn)</span>
        </label>
        <textarea
          id="feedback-comment"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          rows={3}
          maxLength={1000}
          placeholder="Chia sẻ cảm nhận của bạn..."
          className="w-full text-sm border border-border rounded-input px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-turquoise/30 focus:border-turquoise"
        />
        <p className="text-[11px] text-slate-400 mt-1 text-right">{comment.length}/1000</p>
      </div>

      <button
        onClick={submit}
        disabled={!score || state === "submitting"}
        className={cn(
          "w-full py-3 rounded-input text-sm font-semibold transition-all",
          score
            ? "bg-turquoise text-white hover:bg-turquoise-dark active:scale-[0.99]"
            : "bg-slate-100 text-slate-400 cursor-not-allowed"
        )}
      >
        {state === "submitting" ? "Đang gửi..." : "Gửi đánh giá"}
      </button>
    </div>
  );
}

export default function FeedbackPage() {
  return (
    <div className="min-h-screen bg-off-white flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-card border border-border shadow-panel p-8">
        <div className="flex items-center gap-3 mb-6 pb-5 border-b border-border">
          <div className="w-9 h-9 rounded-lg bg-navy flex items-center justify-center flex-shrink-0">
            <span className="font-bold text-turquoise text-sm">C</span>
          </div>
          <div>
            <div className="text-xs font-bold text-navy tracking-wide">COTECCONS</div>
            <div className="text-[10px] text-slate-400 tracking-widest font-mono">EMS PORTAL</div>
          </div>
        </div>

        <Suspense fallback={<div className="text-center text-slate-400 text-sm">Đang tải...</div>}>
          <FeedbackForm />
        </Suspense>
      </div>
    </div>
  );
}
