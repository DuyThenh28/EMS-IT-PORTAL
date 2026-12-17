"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { StatusBadge, CategoryBadge } from "@/components/ui/Badge";
import { Spinner } from "@/components/ui/Spinner";
import { RequestMilestone } from "@/components/requests/RequestMilestone";
import { formatDate } from "@/lib/utils";
import { STATUS_LABELS, VALID_CATEGORIES, VALID_STATUSES } from "@/types";
import type { Category, Request, RequestStep, Status } from "@/types";

type PublicTrackRequest = Pick<Request,
  "id" | "title" | "description" | "category" | "priority" | "status" | "source" | "createdAt" | "updatedAt" | "completedAt" | "department"
> & {
  assignee: { id?: string; name: string; email?: string | null } | null;
  steps?: (Pick<RequestStep, "id" | "order" | "title" | "status" | "assigneeId"> & { note?: string | null; assignee: { id?: string; name: string; email?: string | null } | null })[];
  comments?: { id: string; body: string; isInternal: boolean; createdAt: string; author: { id?: string; name: string; role?: string } }[];
};

function dedupeRequests(items: PublicTrackRequest[]) {
  const byId = new Map<string, PublicTrackRequest>();
  for (const item of items) {
    const current = byId.get(item.id);
    if (!current || Date.parse(item.updatedAt) >= Date.parse(current.updatedAt)) byId.set(item.id, item);
  }
  return Array.from(byId.values());
}

function isDepartment(value: unknown) {
  if (value === null) return true;
  if (!value || typeof value !== "object") return false;
  const department = value as { id?: unknown; slug?: unknown; displayName?: unknown };
  return typeof department.id === "string" && typeof department.slug === "string" && typeof department.displayName === "string";
}

function isStatus(value: unknown): value is Status {
  return typeof value === "string" && (VALID_STATUSES as readonly string[]).includes(value);
}

function isCategory(value: unknown): value is Category {
  return typeof value === "string" && (VALID_CATEGORIES as readonly string[]).includes(value);
}

function isTrackRequest(value: unknown): value is PublicTrackRequest {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<PublicTrackRequest>;
  return (
    typeof item.id === "string" &&
    typeof item.title === "string" &&
    typeof item.description === "string" &&
    isCategory(item.category) &&
    typeof item.priority === "string" &&
    isStatus(item.status) &&
    typeof item.createdAt === "string" &&
    typeof item.updatedAt === "string" &&
    isDepartment(item.department) &&
    (item.completedAt === null || typeof item.completedAt === "string") &&
    (item.assignee === null || (typeof item.assignee === "object" && typeof item.assignee?.name === "string"))
  );
}

async function readJson(res: Response) {
  const text = await res.text();
  if (!text) return {};
  try { return JSON.parse(text); } catch { return {}; }
}

export function PublicRequestList({ initialPhrase }: { initialPhrase?: string } = {}) {
  const [phrase, setPhrase] = useState(initialPhrase ?? "");
  const [submitted, setSubmitted] = useState("");
  const [requests, setRequests] = useState<PublicTrackRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<PublicTrackRequest | null>(null);
  const [filterQuery, setFilterQuery] = useState("");
  const [trackEmail, setTrackEmail] = useState("");
  const [trackEmailLoading, setTrackEmailLoading] = useState(false);
  const [trackEmailSuccess, setTrackEmailSuccess] = useState("");
  const [trackEmailError, setTrackEmailError] = useState("");

  async function handleSendTrackLink(e: React.FormEvent) {
    e.preventDefault();
    if (!trackEmail.trim()) return;
    setTrackEmailLoading(true);
    setTrackEmailError("");
    setTrackEmailSuccess("");
    try {
      const res = await fetch("/api/public/requests/track-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trackEmail.trim() }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body?.error || "Gửi link tra cứu thất bại");
      setTrackEmailSuccess("Đã gửi link tra cứu qua email! Vui lòng kiểm tra hộp thư.");
      setTrackEmail("");
    } catch (err) {
      setTrackEmailError(err instanceof Error ? err.message : "Lỗi gửi link tra cứu");
    } finally {
      setTrackEmailLoading(false);
    }
  }
  const loadedTokenRef = useRef("");
  const currentPhraseRef = useRef("");
  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const inFlightRef = useRef(new Set<string>());
  const selectedHeadingRef = useRef<HTMLHeadingElement>(null);
  const selectedBackButtonRef = useRef<HTMLButtonElement>(null);
  const selectedTriggerRef = useRef<HTMLButtonElement | null>(null);

  const loadByPhrase = useCallback(async (rawPhrase: string) => {
    const normalized = rawPhrase.trim().replace(/\s+/g, " ").normalize("NFC").toLowerCase();
    const key = `phrase:${normalized}`;
    if (!normalized || inFlightRef.current.has(key)) return;
    const requestId = ++requestSeqRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    inFlightRef.current.add(key);
    setLoading(true);
    setError("");
    setSelected(null);
    try {
      const res = await fetch(`/api/public/requests/by-phrase?phrase=${encodeURIComponent(normalized)}`, { signal: controller.signal });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body?.error || "Không tìm thấy yêu cầu nào với mã này");
      if (requestId !== requestSeqRef.current) return;
      const items = Array.isArray(body.requests) ? body.requests.filter(isTrackRequest) : [];
      setRequests(dedupeRequests(items));
      if (items.length >= 1) {
        setSelected(items[0]);
      }
      setSubmitted(normalized);
      setTotal(Number(body.total) || 0);
      setTotalPages(0);
      setPage(1);
    } catch (err) {
      if ((err as any)?.name === "AbortError") return;
      if (requestId !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : "Lỗi không xác định");
    } finally {
      inFlightRef.current.delete(key);
      if (requestId === requestSeqRef.current) setLoading(false);
    }
  }, []);

  const loadByToken = useCallback(async (rawToken: string, nextPage = 1) => {
    const token = rawToken.trim();
    const key = `${token}:${nextPage}`;
    if (!token || inFlightRef.current.has(key)) return;
    const requestId = ++requestSeqRef.current;
    const sameToken = loadedTokenRef.current === token;
    loadedTokenRef.current = token;
    if (!sameToken || nextPage === 1) abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    inFlightRef.current.add(key);
    setLoading(true);
    setError("");
    setSelected(null);
    try {
      const res = await fetch(`/api/public/requests?token=${encodeURIComponent(token)}&page=${nextPage}`, { signal: controller.signal });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body?.error || "Link tra cứu không hợp lệ");
      if (requestId !== requestSeqRef.current) return;
      const items = Array.isArray(body.requests) ? body.requests.filter(isTrackRequest) : [];
      const totalNum = Number(body.total);
      const pageNum = Number(body.page);
      const totalPagesNum = Number(body.totalPages);
      const safeTotal = Number.isFinite(totalNum) ? Math.max(0, totalNum) : items.length;
      const maxPage = Number.isInteger(totalPagesNum) && totalPagesNum > 0 ? totalPagesNum : undefined;
      const parsedPage = Number.isInteger(pageNum) && pageNum > 0 ? pageNum : nextPage;
      const safePage = maxPage ? Math.min(parsedPage, maxPage) : parsedPage;
      setRequests((prev) => nextPage === 1 ? dedupeRequests(items) : dedupeRequests([...prev, ...items]));
      setSubmitted(body.email ?? "email đã xác minh");
      setTotal(safeTotal);
      setTotalPages(maxPage ?? 0);
      setPage(safePage);
    } catch (err) {
      if ((err as any)?.name === "AbortError") return;
      if (requestId !== requestSeqRef.current) return;
      loadedTokenRef.current = "";
      setError(err instanceof Error ? err.message : "Lỗi không xác định");
    } finally {
      inFlightRef.current.delete(key);
      if (requestId === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (initialPhrase?.trim()) void loadByPhrase(initialPhrase);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const syncToken = () => {
      const token = new URLSearchParams(window.location.search).get("token");
      if (token && token !== loadedTokenRef.current) void loadByToken(token);
    };
    syncToken();
    window.addEventListener("popstate", syncToken);
    window.addEventListener("focus", syncToken);
    return () => {
      window.removeEventListener("popstate", syncToken);
      window.removeEventListener("focus", syncToken);
    };
  }, [loadByToken]);
  useEffect(() => () => {
    loadedTokenRef.current = "";
    inFlightRef.current.clear();
    abortRef.current?.abort();
  }, []);
  useEffect(() => {
    if (selected) selectedBackButtonRef.current?.focus();
  }, [selected]);

  function closeSelected() {
    setSelected(null);
    requestAnimationFrame(() => selectedTriggerRef.current?.focus());
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const normalized = phrase.trim().replace(/\s+/g, " ").toLowerCase();
    if (!normalized) return;
    currentPhraseRef.current = normalized;
    setRequests([]);
    setSubmitted("");
    await loadByPhrase(normalized);
  }

  const filteredRequests = requests.filter((r) => {
    if (!filterQuery.trim()) return true;
    const q = filterQuery.trim().toLowerCase();
    return (
      r.title.toLowerCase().includes(q) ||
      r.description.toLowerCase().includes(q) ||
      (r.assignee?.name && r.assignee.name.toLowerCase().includes(q))
    );
  });

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={handleSearch} className="flex flex-col gap-2">
        <p className="text-[11px] font-semibold text-muted">Tra cứu yêu cầu hỗ trợ</p>
        <div className="flex flex-col sm:flex-row gap-3">
          <label htmlFor="public-track-phrase" className="sr-only">Mã tra cứu (4 từ tiếng Việt)</label>
          <input
            id="public-track-phrase"
            type="text"
            autoComplete="off"
            value={phrase}
            onChange={(e) => { setPhrase(e.target.value); setError(""); }}
            placeholder="ví dụ: xanh mây bay nhẹ"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-describedby="public-track-help"
            required
            disabled={loading}
            className="flex-1 px-3.5 py-2.5 text-sm border border-border rounded-lg bg-surface text-main transition-all duration-200 outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15 placeholder:text-muted hover:border-border"
          />
          <Button type="submit" variant="secondary" loading={loading} disabled={loading} aria-busy={loading}>
            Tra cứu
          </Button>
        </div>
        <p id="public-track-help" className="text-xs text-muted">Nhập đúng mã 4 từ tiếng Việt có dấu được cấp khi tạo yêu cầu (ví dụ: <span className="font-mono">xanh mây bay nhẹ</span>).</p>
      </form>

      <form onSubmit={handleSendTrackLink} className="flex flex-col gap-2 pt-4 border-t border-border">
        <p className="text-[11px] font-semibold text-muted">Hoặc nhận link tra cứu qua email nội bộ</p>
        <div className="flex flex-col sm:flex-row gap-3">
          <label htmlFor="public-track-email" className="sr-only">Email nội bộ</label>
          <input
            id="public-track-email"
            type="email"
            value={trackEmail}
            onChange={(e) => { setTrackEmail(e.target.value); setTrackEmailError(""); }}
            placeholder="your.name@coteccons.vn"
            required
            disabled={trackEmailLoading}
            className="flex-1 px-3.5 py-2.5 text-sm border border-border rounded-lg bg-surface text-main transition-all duration-200 outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15 placeholder:text-muted hover:border-border"
          />
          <Button type="submit" variant="secondary" loading={trackEmailLoading} disabled={trackEmailLoading} aria-busy={trackEmailLoading}>
            Gửi link tra cứu
          </Button>
        </div>
        {trackEmailSuccess && (
          <p className="text-xs text-emerald-600 font-medium">{trackEmailSuccess}</p>
        )}
        {trackEmailError && (
          <p className="text-xs text-red-500 font-medium">{trackEmailError}</p>
        )}
      </form>

      {error && (
        <p id="public-track-error" role="alert" aria-live="assertive" aria-atomic="true" className="text-sm text-red-500 bg-red-50 border border-red-200 rounded px-3 py-2">{error}</p>
      )}

      {loading && (
        <div role="status" aria-live="polite" aria-atomic="true" className="flex justify-center py-8">
          <Spinner />
          <span className="sr-only">Đang tải dữ liệu tra cứu</span>
        </div>
      )}

      {!loading && submitted && (
        <>
          {requests.length === 0 ? (
            <p className="text-sm text-muted text-center py-8">
              Không tìm thấy yêu cầu nào với mã <span className="font-mono">{submitted}</span>
            </p>
          ) : selected ? (
            /* Detail view */
            <div className="border border-border rounded overflow-hidden">
              <div className="px-4 py-3 border-b border-border bg-app flex items-center justify-between">
                <h2 ref={selectedHeadingRef} tabIndex={-1} className="font-semibold text-sm text-main focus:outline-none">{selected.title}</h2>
                <button
                  ref={selectedBackButtonRef}
                  type="button"
                  onClick={closeSelected}
                  aria-label="Quay lại danh sách yêu cầu"
                  title="Quay lại"
                  className="text-main hover:text-slate-950 text-sm font-medium leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 focus-visible:ring-offset-white rounded px-2 py-1"
                >
                  <span aria-hidden="true">←</span> Quay lại
                </button>
              </div>
              <div className="p-4 flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={selected.status} />
                  <CategoryBadge category={selected.category} />
                  {selected.source && (
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border ${selected.source === "INTERNAL"
                      ? "bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                      : "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800"
                      }`}>
                      {selected.source === "INTERNAL" ? "Nội bộ" : "Public"}
                    </span>
                  )}
                </div>

                {/* Handler Information */}
                <div className="flex flex-wrap items-center justify-between gap-3 py-1">
                  <div>
                    <p className="text-[11px] font-semibold text-muted uppercase tracking-wider">Người đang xử lý ticket</p>
                    <p className="text-sm font-bold text-main mt-0.5">
                      {selected.assignee ? selected.assignee.name : "Chưa có người tiếp nhận (Đang chờ phân công)"}
                    </p>
                  </div>
                  {selected.assignee?.email && (
                    <a
                      href={`https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(selected.assignee.email)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#464EB8] text-white text-xs font-semibold rounded-md hover:bg-[#3b42a0] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#464EB8]"
                    >
                      <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                        <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-6.5 13.5h-2v-7h2v7zm-1-8.3c-.6 0-1.1-.5-1.1-1.1 0-.6.5-1.1 1.1-1.1s1.1.5 1.1 1.1c0 .6-.5 1.1-1.1 1.1zm6.5 8.3h-2v-4h-1.5v4h-2v-7h4.5c.8 0 1.5.7 1.5 1.5v5.5z" />
                      </svg>
                      Chat qua Teams
                    </a>
                  )}
                </div>

                {/* Milestone */}
                <div className="px-6 pt-4 pb-2">
                  <p className="text-[11px] text-muted font-medium mb-1">Tiến trình</p>
                  <RequestMilestone
                    status={selected.status as any}
                    assignee={selected.assignee ?? undefined}
                    steps={(selected.steps ?? []) as RequestStep[]}
                    interactive={false}
                  />
                </div>

                <div>
                  <p className="text-xs text-muted font-medium mb-1">Mô tả yêu cầu</p>
                  <p className="text-sm text-main whitespace-pre-wrap break-all">{selected.description}</p>
                </div>

                {/* Handler Notes & Comments Section */}
                {((selected.comments && selected.comments.length > 0) || (selected.steps && selected.steps.some(s => !!s.note))) && (
                  <div className="border-t border-border pt-4 flex flex-col gap-3">
                    <p className="text-xs font-bold text-main uppercase tracking-wider">
                      Ghi chú & Phản hồi từ người xử lý
                    </p>
                    <div className="space-y-3">
                      {selected.steps?.filter(s => !!s.note).map((s) => (
                        <div key={`step-note-${s.id}`} className="py-1 text-sm">
                          <div className="flex items-center justify-between text-xs text-muted mb-1">
                            <span className="font-semibold text-main">{s.assignee?.name || s.title}</span>
                            <span className="text-[10px] font-semibold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                              Ghi chú bước xử lý
                            </span>
                          </div>
                          <p className="text-main whitespace-pre-wrap leading-relaxed text-[13px]">{s.note}</p>
                        </div>
                      ))}
                      {selected.comments?.map((c) => (
                        <div key={c.id} className="py-1 text-sm">
                          <div className="flex items-center gap-3 text-xs text-muted mb-1">
                            <span className="font-semibold text-main">{c.author.name}</span>
                            <span>{formatDate(c.createdAt)}</span>
                          </div>
                          <p className="text-main whitespace-pre-wrap leading-relaxed text-[13px]">{c.body}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 text-sm text-muted border-t border-border pt-3">
                  <div>
                    <p className="text-xs text-muted font-medium mb-0.5">Ngày tạo</p>
                    <p>{formatDate(selected.createdAt)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted font-medium mb-0.5">Cập nhật lần cuối</p>
                    <p>{formatDate(selected.updatedAt)}</p>
                  </div>
                  {selected.completedAt && (
                    <div>
                      <p className="text-xs text-muted font-medium mb-0.5">Hoàn thành</p>
                      <p className="text-emerald-600 font-medium">{formatDate(selected.completedAt)}</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* List view */
            <div className="border border-border rounded overflow-hidden flex flex-col gap-0">
              <div className="px-4 py-2.5 border-b border-border bg-app flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <p className="text-xs font-semibold text-muted tabular-nums">
                  {filteredRequests.length}/{requests.length} yêu cầu — {submitted}
                </p>
                {requests.length > 1 && (
                  <input
                    type="text"
                    value={filterQuery}
                    onChange={(e) => setFilterQuery(e.target.value)}
                    placeholder="Tìm theo tiêu đề hoặc người xử lý..."
                    className="px-2.5 py-1 text-xs border border-border rounded bg-surface text-main outline-none focus:border-turquoise w-full sm:w-60"
                  />
                )}
              </div>
              <ul className="divide-y divide-border">
                {filteredRequests.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      aria-label={`Mở chi tiết yêu cầu ${r.title || "(Không có tiêu đề)"}, tạo ${formatDate(r.createdAt)}, trạng thái ${STATUS_LABELS[r.status]}`}
                      onClick={(event) => {
                        selectedTriggerRef.current = event.currentTarget;
                        setSelected(r);
                      }}
                      className="w-full text-left px-4 py-3 hover:bg-app transition-colors flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-turquoise/50 focus-visible:bg-app"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-main truncate">{r.title}</p>
                        <div className="flex items-center gap-3 text-xs text-muted mt-0.5">
                          <span>{formatDate(r.createdAt)}</span>
                          <span>•</span>
                          <span>Xử lý: <strong className="text-main font-normal">{r.assignee ? r.assignee.name : "Đang chờ phân công"}</strong></span>
                        </div>
                      </div>
                      <div className="flex gap-2 flex-shrink-0">
                        <StatusBadge status={r.status} />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

