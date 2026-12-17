"use client";
/**
 * U-01 — Thư ký tạo yêu cầu cấp phát.
 *
 * Luồng theo BR-30 / BR-31:
 *   tra nhân viên → bảng đăng ký tự sinh theo rule → chọn size →
 *   "Thêm vào danh sách" → làm tiếp người khác → gửi
 *
 * 🔴 BR-33b: tra được bằng EMAIL, MÃ NHÂN VIÊN và HỌ TÊN — cả ba.
 *    25% nhân viên tuyển mới không có email nên ô tìm kiếm không được chỉ nhận email.
 * 🔴 BR-41: ô chọn size hiển thị bảng số đo tham chiếu ngay cạnh, vì thư ký chọn
 *    hộ người khác nên rất dễ sai.
 *
 * `?employee=k1,k2` (từ panel "vừa lên chính thức") ⇒ chọn sẵn người đầu tiên và
 * hiện danh sách còn lại để bấm chuyển — không bắt thư ký gõ lại tên.
 */
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Check, Search, Trash2 } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { GuideButton } from "@/components/uniform/guide/GuideDock";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/Toast";
import { EmployeeProfileCard } from "@/components/uniform/EmployeeProfileCard";
import { RegistrationTable, type RegistrationRow } from "@/components/uniform/RegistrationTable";
import { ReceiptHistory } from "@/components/uniform/ReceiptHistory";
import { BulkTopupTable, type BulkLine } from "@/components/uniform/BulkTopupTable";
import {
  uniformMutate,
  useEmployeeSearch,
  useUniformMe,
  useEntitlement,
  useTopupCandidates,
  useUniformItems,
} from "@/hooks/useUniform";
import { KHOI_LABELS, NO_CODE_LABEL, type UniformRequest } from "@/types/uniform";
import { cn } from "@/lib/utils";
import { confirmTicket } from "@/components/ui/confirm";
import { SubmitRequestSummary } from "@/components/uniform/SubmitRequestSummary";

interface DraftLine {
  employeeKey: string;
  employeeName: string;
  itemId: string;
  itemName: string;
  sizeId: string | null;
  sizeCode: string | null;
  qtyRequested: number;
  /** MSNV — chỉ để hiện trong hộp xác nhận gửi. */
  employeeCode?: string | null;
}

export default function NewUniformRequestPage() {
  return (
    <Suspense fallback={<div className="py-10 flex justify-center"><Spinner /></div>}>
      <NewUniformRequestForm />
    </Suspense>
  );
}

function NewUniformRequestForm() {
  const router = useRouter();
  const { toast } = useToast();
  const searchParams = useSearchParams();

  /** Người được chỉ sẵn qua URL — thứ tự giữ nguyên như panel cấp tiếp. */
  const presetKeys = useMemo(
    () => (searchParams.get("employee") ?? "").split(",").map((k) => k.trim()).filter(Boolean),
    [searchParams],
  );

  const [query, setQuery] = useState("");
  const [showResults, setShowResults] = useState(true);
  // Một người ⇒ mở thẳng bảng của người đó. Cả đợt ⇒ bảng hàng loạt, chưa chọn ai.
  const [selectedKey, setSelectedKey] = useState<string | null>(presetKeys.length === 1 ? presetKeys[0] : null);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Danh sách đã có dòng mà lỡ tải lại / đóng tab ⇒ trình duyệt hỏi lại trước khi bỏ.
  useEffect(() => {
    if (lines.length === 0 || submitting) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [lines.length, submitting]);

  // HC 12/10/2026: BỎ "tạo giùm" (thư ký tạo giùm thư ký khác, nhân viên công trường soạn nháp giùm,
  // HC ghi tay người nhận) ⇒ người tạo luôn là thư ký phụ trách của yêu cầu.
  const { data: session } = useSession();
  const { me } = useUniformMe();
  const helper = !!me?.isSiteHelper;


  const { results, isLoading: searching } = useEmployeeSearch(query);
  const { entitlement, isLoading: loadingEntitlement } = useEntitlement(selectedKey);
  const { items } = useUniformItems();

  // Tên hiển thị cho danh sách chọn sẵn lấy từ chính nguồn của panel cấp tiếp.
  // Người được chỉ sẵn có thể đến từ panel "vừa lên chính thức" HOẶC "mới vào làm".
  const { candidates: officialList } = useTopupCandidates();
  const { candidates: probationList } = useTopupCandidates(undefined, true, "PROBATION");
  const candidates = useMemo(() => [...probationList, ...officialList], [probationList, officialList]);
  const presetEmployees = useMemo(() => {
    const byKey = new Map(candidates.map((c) => [c.employeeKey, c]));
    // Không có trong danh sách cấp tiếp (link cũ, đã cấp xong…) ⇒ hiện mã NV thay vì khoá nội bộ.
    return presetKeys.map((key) => {
      const c = byKey.get(key);
      return { key, name: c?.fullName ?? key.replace(/^PA:/, ""), code: c?.code ?? null };
    });
  }, [candidates, presetKeys]);

  /** Cả đợt cấp tiếp — chỉ những người còn nằm trong danh sách cấp tiếp. */
  const bulkCandidates = useMemo(() => {
    if (presetKeys.length < 2) return [];
    const byKey = new Map(candidates.map((c) => [c.employeeKey, c]));
    return presetKeys.flatMap((key) => byKey.get(key) ?? []);
  }, [candidates, presetKeys]);
  const bulkMode = bulkCandidates.length > 1;
  const addedKeys = useMemo(() => new Set(lines.map((l) => l.employeeKey)), [lines]);

  function addBulk(bulk: BulkLine[], skipped: string[]) {
    if (bulk.length === 0) return;
    const codeOf = new Map(bulkCandidates.map((c) => [c.employeeKey, c.code]));
    setLines((prev) => [...prev, ...bulk.map((l) => ({ ...l, employeeCode: codeOf.get(l.employeeKey) ?? null }))]);
    const people = new Set(bulk.map((l) => l.employeeKey)).size;
    toast(
      `Đã thêm ${bulk.length} dòng cho ${people === 1 ? bulk[0].employeeName : `${people} người`}`
        + (skipped.length > 0 ? ` · bỏ qua ${skipped.length} người thiếu size: ${skipped.join(", ")}` : ""),
      skipped.length > 0 ? "error" : "success",
    );
  }

  function editOne(key: string) {
    setSelectedKey(key);
    requestAnimationFrame(() =>
      document.getElementById("single-employee")?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  /** Số đã có trong giỏ của người đang chọn, theo món — để không xin vượt phần còn lại. */
  const draftedForSelected = useMemo(() => {
    const map: Record<string, number> = {};
    for (const line of lines) {
      if (line.employeeKey !== selectedKey) continue;
      map[line.itemId] = (map[line.itemId] ?? 0) + line.qtyRequested;
    }
    return map;
  }, [lines, selectedKey]);

  /**
   * Bảng đăng ký trả về NHIỀU dòng một lượt (thư ký tick xong bấm một nút).
   * Vẫn kiểm lại phần còn được nhận ở đây — server kiểm lần nữa, không tin client.
   */
  function addRows(rows: RegistrationRow[]) {
    if (!entitlement) return;
    const selected = entitlement.employee;

    const accepted: DraftLine[] = [];
    for (const row of rows) {
      const perItem = entitlement.perItem.find((r) => r.itemId === row.itemId);
      const remaining = perItem?.remaining ?? 0;
      const already = draftedForSelected[row.itemId] ?? 0;
      if (already + row.quantity > remaining) {
        // Cấp vượt định mức do HC nhập ở trang Cấp phát sinh (Thy 26/10/2026) — thư ký không xin ở đây nữa.
        toast(
          `${row.itemName}: chỉ còn được nhận ${remaining}, trong danh sách đã có ${already}. `
            + "Cần cấp thêm ngoài định mức thì gửi lý do + ảnh cho Hành chính để P.HC nhập Cấp phát sinh.",
          "error",
        );
        continue;
      }
      accepted.push({
        employeeKey: selected.employeeKey,
        employeeName: selected.fullName,
        employeeCode: selected.code ?? null,
        itemId: row.itemId,
        itemName: row.itemName,
        sizeId: row.sizeId,
        sizeCode: row.sizeCode,
        qtyRequested: row.quantity,
      });
    }

    if (accepted.length === 0) return;
    setLines((prev) => [...prev, ...accepted]);

    // Đang làm theo danh sách cấp tiếp ⇒ tự nhảy sang người kế tiếp chưa có trong
    // giỏ. Cả đợt 20–30 người thì thư ký chỉ còn chọn size rồi bấm thêm.
    const done = new Set([...lines.map((l) => l.employeeKey), selected.employeeKey]);
    const next = presetEmployees.find((p) => !done.has(p.key));
    if (!bulkMode && presetEmployees.some((p) => p.key === selected.employeeKey) && next) {
      setSelectedKey(next.key);
      toast(`Đã thêm ${accepted.length} dòng cho ${selected.fullName} · tiếp theo: ${next.name}`, "success");
    } else {
      toast(`Đã thêm ${accepted.length} dòng cho ${selected.fullName}`, "success");
    }
  }

  async function handleSubmit(sendNow: boolean) {
    if (lines.length === 0) {
      toast("Chưa có dòng nào trong danh sách", "error");
      return;
    }

    // Hộp xác nhận nói RÕ sắp gửi gì, cho ai, ai chịu trách nhiệm, rồi chuyện gì xảy ra
    // (Thy 06/10/2026). Thy 27/10/2026: dạng bảng CBNV / Loại áo / Size / SL như hộp xác nhận đã nhận.
    const body = (
      <SubmitRequestSummary
        lines={lines.map((l) => ({
          employeeKey: l.employeeKey,
          employeeName: l.employeeName,
          employeeCode: l.employeeCode,
          itemName: l.itemName,
          sizeCode: l.sizeCode,
          qty: l.qtyRequested,
        }))}
        secretaryName={session?.user?.name ?? null}
        secretaryEmail={session?.user?.email ?? null}
        note={note.trim() || null}
        draft={!sendNow}
      />
    );
    const ok = await confirmTicket({
      title: sendNow ? "Gửi yêu cầu cấp đồng phục cho Hành chính?" : "Lưu nháp yêu cầu?",
      body,
      confirmLabel: sendNow ? "Gửi cho P.HC" : "Lưu nháp",
      wide: true,
    });
    if (!ok) return;
    setSubmitting(true);
    try {
      const created = await uniformMutate<UniformRequest>("/api/uniform/requests", {
        note: note.trim() || null,
        lines: lines.map((l) => ({
          employeeKey: l.employeeKey,
          itemId: l.itemId,
          sizeId: l.sizeId,
          qtyRequested: l.qtyRequested,
        })),
      }, "POST", ok);
      if (sendNow) {
        // Server trả kèm kết quả gửi email. KHÔNG báo "đã gửi mail" khi thật ra
        // chưa gửi được — HC vẫn thấy yêu cầu trên hệ thống, nhưng thư ký phải
        // biết để còn báo miệng.
        const res = await uniformMutate<{ notification?: { sent: boolean; to: string | null; reason?: string } }>(
          `/api/uniform/requests/${created.id}/submit`,
          undefined,
          "POST",
          ok, // cùng lần xác nhận "Gửi cho HC" ở trên
        );
        const notif = (res as any)?.notification;
        if (notif && notif.sent === false) {
          toast(
            `Đã gửi yêu cầu ${created.code} — đang chờ Hành chính xử lý. `
              + `Nhưng CHƯA gửi được email: ${notif.reason ?? "không rõ lý do"}.`,
            "error",
          );
        } else {
          toast(
            `Đã gửi yêu cầu ${created.code} cho Hành chính`
              + (notif?.to ? ` · email đã gửi tới ${notif.to}` : ""),
            "success",
          );
        }
      } else {
        toast(`Đã lưu nháp ${created.code}`, "success");
      }
      router.push(`/uniform/requests/${created.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Không tạo được yêu cầu", "error");
    } finally {
      setSubmitting(false);
    }
  }

  const employeeCount = new Set(lines.map((l) => l.employeeKey)).size;

  return (
    <>
      <TopBar title="Tạo yêu cầu cấp phát đồng phục">
        {/* Quay lại danh sách — trước không có lối ra ngoài trừ menu trái (08/10/2026). */}
        <Link href="/uniform">
          <Button variant="ghost" size="sm"><ArrowLeft size={14} className="inline mr-1" />Quay lại</Button>
        </Link>
        <GuideButton topic="tao-tu-danh-sach" />
      </TopBar>

      <div className="p-6 grid gap-6 lg:grid-cols-[1fr_380px] items-start">
        <div className="space-y-6 min-w-0">
          {/* Người được chỉ sẵn từ panel "vừa lên chính thức" */}
          {bulkMode && (
            <BulkTopupTable
              candidates={bulkCandidates}
              items={items}
              addedKeys={addedKeys}
              onAdd={addBulk}
              onEditOne={editOne}
            />
          )}

          {!bulkMode && presetEmployees.length > 1 && (
            <section className="bg-surface border border-border rounded-xl p-5">
              <div className="flex items-center gap-3 mb-2">
                <p className="text-sm font-medium text-main">Nhân viên cần cấp tiếp</p>
                <span className="text-xs text-muted">
                  đã thêm {presetEmployees.filter((p) => lines.some((l) => l.employeeKey === p.key)).length}
                  /{presetEmployees.length}
                </span>
              </div>
              {/* Trần chiều cao: cả đợt tuyển vẫn không đẩy bảng đăng ký xuống quá xa. */}
              <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto">
                {presetEmployees.map((p) => {
                  const inCart = lines.some((l) => l.employeeKey === p.key);
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => setSelectedKey(p.key)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm transition-colors",
                        selectedKey === p.key
                          ? "border-turquoise bg-turquoise/10 text-main"
                          : "border-border text-muted hover:bg-app",
                      )}
                    >
                      {inCart && <Check size={13} className="text-emerald-600" />}
                      {p.name}
                      {p.code && <span className="text-[11px] text-muted">{p.code}</span>}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Tra cứu nhân viên */}
          <section className="bg-surface border border-border rounded-xl p-5">
            <label className="block text-sm font-medium text-main mb-2">Tìm nhân viên</label>
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setShowResults(true);
                }}
                placeholder="Email, mã nhân viên, hoặc họ tên…"
                className="w-full pl-9 pr-3 py-2 text-sm bg-app border border-border rounded-lg text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40"
              />
            </div>
            <p className="text-xs text-muted mt-1.5">
              Tra được bằng cả ba: email, mã nhân viên, họ tên — nhiều nhân viên mới chưa có email.
            </p>

            {searching && query.trim().length >= 2 && (
              <div className="py-4 flex justify-center"><Spinner /></div>
            )}

            {showResults && query.trim().length >= 2 && results.length > 0 && (
              <ul className="mt-3 divide-y divide-border border border-border rounded-lg overflow-hidden max-h-72 overflow-y-auto">
                {results.map((emp) => emp.outOfScope ? (
                  // Ngoài phạm vi: chỉ để biết người này thuộc đơn vị nào, ai phụ trách — không chọn được.
                  <li key={emp.employeeKey} className="bg-app/40 px-4 py-2.5">
                    <p className="text-sm font-medium text-muted">
                      {emp.fullName}
                      <span className="ml-2 rounded-badge bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">Ngoài phạm vi của bạn</span>
                    </p>
                    <p className="text-xs text-muted">
                      {emp.code ?? NO_CODE_LABEL}
                      {emp.aliasCodes.length > 0 ? ` · MSNV cũ ${emp.aliasCodes.join(", ")}` : ""}
                      {` · Đơn vị: ${emp.department ?? "chưa rõ"}`}
                      {` · Thư ký phụ trách: ${emp.responsibleSecretaries?.length ? emp.responsibleSecretaries.join(", ") : "chưa gán"}`}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      Nếu người này đã chuyển về đơn vị bạn mà hệ thống chưa cập nhật, nhờ Hành chính chuyển người này về đơn vị bạn (Điều động) rồi tạo lại.
                    </p>
                  </li>
                ) : (
                  <li key={emp.employeeKey}>
                    <button
                      type="button"
                      onClick={() => {
                        // Chọn xong ⇒ xoá chữ đang gõ, đóng danh sách kết quả (07/10/2026).
                        setSelectedKey(emp.employeeKey);
                        setQuery("");
                        setShowResults(false);
                      }}
                      className={cn(
                        "w-full text-left px-4 py-2.5 hover:bg-app transition-colors",
                        selectedKey === emp.employeeKey && "bg-app",
                      )}
                    >
                      <p className="text-sm font-medium text-main">{emp.fullName}</p>
                      <p className="text-xs text-muted">
                        {emp.code ?? NO_CODE_LABEL}
                        {emp.aliasCodes.length > 0 ? ` · MSNV cũ ${emp.aliasCodes.join(", ")}` : ""}
                        {emp.jobTitle ? ` · ${emp.jobTitle}` : ""}
                        {emp.email ? ` · ${emp.email}` : ""}
                        {emp.khoi ? ` · ${KHOI_LABELS[emp.khoi]}` : ""}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {!searching && query.trim().length >= 2 && results.length === 0 && (
              // Kết quả gồm cả người ngoài phạm vi thư ký ⇒ rỗng tức là không có ai khớp thật.
              <p className="text-sm text-muted mt-3">
                Không tìm thấy nhân viên nào khớp trong toàn công ty. Thử gõ mã nhân viên, email, hoặc họ tên không dấu.
              </p>
            )}
          </section>

          {/* Định mức + chọn món */}
          {selectedKey && (
            <section id="single-employee" className="space-y-4 scroll-mt-6">
              {loadingEntitlement ? (
                <div className="py-10 flex justify-center"><Spinner /></div>
              ) : entitlement ? (
                <>
                  <EmployeeProfileCard employee={entitlement.employee} />
                  <ReceiptHistory employeeKey={entitlement.employeeKey} />
                  <RegistrationTable
                    entitlement={entitlement}
                    items={items}
                    drafted={draftedForSelected}
                    onAdd={addRows}
                  />
                </>
              ) : null}
            </section>
          )}
        </div>

        {/* Giỏ yêu cầu */}
        <aside className="bg-surface border border-border rounded-xl md:sticky" style={{ top: "calc(var(--topbar-h, 0px) + 1.5rem)" }}>
          <div className="px-4 py-3 border-b border-border md:px-5 md:py-4">
            <h2 className="font-semibold text-main">Danh sách yêu cầu</h2>
            <p className="text-xs text-muted mt-0.5">
              {lines.length} dòng · {employeeCount} nhân viên
            </p>
          </div>

          {lines.length === 0 ? (
            <>
              {/* Điện thoại (Thy 05/11/2026): rỗng thì một câu, không chiếm nửa màn hình. */}
              <p className="px-4 py-4 text-center text-sm text-muted md:hidden">Chưa có dòng nào — chọn món ở Bảng đăng ký rồi bấm “Thêm vào danh sách”.</p>
              <div className="max-md:hidden"><EmptyState title="Chưa có dòng nào" description="Chọn nhân viên rồi thêm vật phẩm vào đây." /></div>
            </>
          ) : (
            <ul className="divide-y divide-border max-h-[420px] overflow-y-auto">
              {lines.map((line, index) => (
                <li key={`${line.employeeKey}-${line.itemId}-${line.sizeId}-${index}`} className="px-5 py-3 flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-main truncate">{line.employeeName}</p>
                    <p className="text-xs text-muted">
                      {line.itemName}
                      {line.sizeCode ? ` · size ${line.sizeCode}` : ""} · SL {line.qtyRequested}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                    className="text-muted hover:text-red-600 transition-colors shrink-0"
                    aria-label="Xoá dòng"
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="px-4 py-4 border-t border-border space-y-3 md:px-5">
            {/* Thư ký phụ trách = người tạo (HC 12/10/2026: bỏ tạo giùm). */}
            <p className="rounded-lg border border-border px-3 py-2 text-sm text-main">
              <span className="text-muted">Thư ký phụ trách: </span>
              {session?.user?.name ?? "bạn"}
              <span className="block text-xs text-muted mt-0.5">
                Yêu cầu gắn vào tài khoản của bạn — bạn nhận mail và xác nhận khi nhận hàng.
              </span>
            </p>

            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ghi chú cho Hành chính (không bắt buộc)"
              rows={2}
              className="w-full px-3 py-2 text-sm bg-app border border-border rounded-lg text-main placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-turquoise/40"
            />
            <div className="flex gap-2">
              {helper ? (
                <Button
                  size="sm"
                  className="flex-1"
                  loading={submitting}
                  disabled={submitting || lines.length === 0}
                  onClick={() => handleSubmit(false)}
                >
                  Lưu nháp &amp; báo thư ký
                </Button>
              ) : (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="flex-1"
                    disabled={submitting || lines.length === 0}
                    onClick={() => handleSubmit(false)}
                  >
                    Lưu nháp
                  </Button>
                  <Button
                    size="sm"
                    className="flex-1"
                    loading={submitting}
                    disabled={submitting || lines.length === 0}
                    onClick={() => handleSubmit(true)}
                  >
                    Gửi cho HC
                  </Button>
                </>
              )}
            </div>
            <p className="text-[11px] text-muted">
              Thư ký chỉ đề xuất số lượng. Hành chính là người chốt số thực cấp.
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}

