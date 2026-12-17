"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { TopBar } from "@/components/layout/TopBar";
import { useToast } from "@/components/ui/Toast";
import { fetcher } from "@/lib/fetcher";
import { getInitials } from "@/lib/utils";
import type { User } from "@/types";
import {
  Monitor, Users, Banknote, Building2, Scale, ShieldCheck,
  Megaphone, Globe, Briefcase, Heart, Settings, Truck,
  CheckCircle, ChevronRight, ChevronLeft, Loader2,
} from "lucide-react";

// ── Icon palette ───────────────────────────────────────────────────────────────
const ICONS = [
  { name: "monitor",    Icon: Monitor,    label: "IT / Tech" },
  { name: "users",      Icon: Users,      label: "Nhân sự" },
  { name: "banknote",   Icon: Banknote,   label: "Tài chính" },
  { name: "building2",  Icon: Building2,  label: "Cơ sở vật chất" },
  { name: "scale",      Icon: Scale,      label: "Pháp chế" },
  { name: "shield-check",Icon: ShieldCheck,label: "An ninh" },
  { name: "megaphone",  Icon: Megaphone,  label: "Marketing" },
  { name: "globe",      Icon: Globe,      label: "Kinh doanh" },
  { name: "briefcase",  Icon: Briefcase,  label: "Hành chính" },
  { name: "heart",      Icon: Heart,      label: "Y tế" },
  { name: "settings",   Icon: Settings,   label: "Vận hành" },
  { name: "truck",      Icon: Truck,      label: "Logistics" },
] as const;

type IconName = (typeof ICONS)[number]["name"];

// ── SLA defaults (hours) ───────────────────────────────────────────────────────
// State stores raw strings so the input can hold a temporary empty value while
// the user clears and re-types; numeric values are validated only at submit.
interface SlaRow { respondH: string; resolveH: string }
type SlaConfig = Record<"CRITICAL" | "HIGH" | "MEDIUM" | "LOW", SlaRow>;

const SLA_DEFAULTS: SlaConfig = {
  CRITICAL: { respondH: "4",   resolveH: "8"   },
  HIGH:     { respondH: "8",   resolveH: "24"  },
  MEDIUM:   { respondH: "24",  resolveH: "72"  },
  LOW:      { respondH: "72",  resolveH: "168" },
};

const PRIORITY_LABELS: Record<string, string> = {
  CRITICAL: "Khẩn cấp",
  HIGH:     "Cao",
  MEDIUM:   "Trung bình",
  LOW:      "Thấp",
};

// ── Helpers ────────────────────────────────────────────────────────────────────
const inputCls = "w-full px-3 py-2 text-sm border border-border rounded-lg bg-surface text-main outline-none focus:border-turquoise focus:ring-2 focus:ring-turquoise/15 placeholder:text-muted";
const numInputCls = `${inputCls} text-center`;

function StepDot({ n, current }: { n: number; current: number }) {
  const done = current > n;
  const active = current === n;
  return (
    <div className="flex items-center gap-2">
      <div className={[
        "w-7 h-7 rounded-full flex items-center justify-center text-[12px] font-bold transition-colors",
        done   ? "bg-turquoise text-navy" :
        active ? "bg-navy text-white" :
                 "bg-app text-muted",
      ].join(" ")}>
        {done ? <CheckCircle size={14} /> : n}
      </div>
      <span className={`text-xs font-medium ${active ? "text-navy" : "text-muted"}`}>
        {n === 1 ? "Thông tin" : n === 2 ? "Cấu hình SLA" : "Phân công"}
      </span>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function NewDepartmentPage() {
  const router = useRouter();
  const { toast } = useToast();

  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);

  // Step 1 state
  const [slug, setSlug] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [icon, setIcon] = useState<IconName>("building2");

  // Step 2 state — SLA_DEFAULTS contains strings so a shallow spread is safe
  const [sla, setSla] = useState<SlaConfig>(() => ({
    CRITICAL: { ...SLA_DEFAULTS.CRITICAL },
    HIGH:     { ...SLA_DEFAULTS.HIGH },
    MEDIUM:   { ...SLA_DEFAULTS.MEDIUM },
    LOW:      { ...SLA_DEFAULTS.LOW },
  }));

  // Step 3 state
  const [selectedAgents, setSelectedAgents] = useState<string[]>([]);

  // Fetch unassigned agents (AGENT role, no department)
  const { data: usersData } = useSWR<{ data: User[] }>(
    step === 3 ? "/api/users?role=AGENT&unassigned=true" : null,
    fetcher,
  );
  // Fallback: filter client-side from full users list
  const { data: allUsersData } = useSWR<{ data: User[] }>(
    step === 3 ? "/api/users" : null,
    fetcher,
  );
  const agents = (usersData?.data ?? allUsersData?.data ?? []).filter(
    (u) => (u.role === "AGENT" || u.role === "IT") && !u.departmentId,
  );

  // ── Step 1 validation ────────────────────────────────────────────────────────
  function validateStep1() {
    if (!slug.trim()) { toast("Nhập mã phòng ban", "error"); return false; }
    if (!/^[A-Z0-9_]{1,20}$/.test(slug)) { toast("Mã chỉ gồm chữ hoa, số, dấu gạch dưới (tối đa 20 ký tự)", "error"); return false; }
    if (!displayName.trim()) { toast("Nhập tên phòng ban", "error"); return false; }
    return true;
  }

  // ── SLA helper ───────────────────────────────────────────────────────────────
  // Allow any raw string so clearing-then-retyping works; validate at submit.
  function updateSla(priority: keyof SlaConfig, field: "respondH" | "resolveH", value: string) {
    setSla((prev) => ({ ...prev, [priority]: { ...prev[priority], [field]: value } }));
  }

  // ── Submit ───────────────────────────────────────────────────────────────────
  async function handleSubmit() {
    if (submitting) return;

    // Validate SLA string values before sending to API (1–8760h = 1 year max)
    for (const p of ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const) {
      const rH  = parseInt(sla[p].respondH, 10);
      const rlH = parseInt(sla[p].resolveH, 10);
      if (isNaN(rH) || rH < 1 || rH > 8760 || isNaN(rlH) || rlH < 1 || rlH > 8760) {
        toast(`Giá trị SLA không hợp lệ cho mức ${p} (1–8760 giờ)`, "error");
        return;
      }
    }

    setSubmitting(true);
    try {
      const body = {
        slug: slug.trim(),
        displayName: displayName.trim(),
        icon,
        sla: {
          criticalRespondH: parseInt(sla.CRITICAL.respondH, 10),
          criticalResolveH: parseInt(sla.CRITICAL.resolveH, 10),
          highRespondH:     parseInt(sla.HIGH.respondH,     10),
          highResolveH:     parseInt(sla.HIGH.resolveH,     10),
          mediumRespondH:   parseInt(sla.MEDIUM.respondH,   10),
          mediumResolveH:   parseInt(sla.MEDIUM.resolveH,   10),
          lowRespondH:      parseInt(sla.LOW.respondH,      10),
          lowResolveH:      parseInt(sla.LOW.resolveH,      10),
        },
        agentIds: selectedAgents,
      };

      const res = await fetch("/api/departments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const ct = res.headers.get("content-type") ?? "";
        let errMsg = "Tạo phòng ban thất bại";
        if (ct.includes("application/json")) {
          const data = await res.json().catch(() => null);
          if (data && typeof data === "object" && typeof data.error === "string") {
            errMsg = data.error;
          }
        } else {
          await res.text().catch(() => {}); // consume body to release connection
        }
        throw new Error(errMsg);
      }

      toast("Đã tạo phòng ban thành công!", "success");
      router.push("/workspaces");
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : "Lỗi không xác định", "error");
    } finally {
      setSubmitting(false);
    }
  }

  // ── Render ───────────────────────────────────────────────────────────────────
  const SelectedIcon = ICONS.find((i) => i.name === icon)?.Icon ?? Building2;

  return (
    <div className="flex flex-col h-full overflow-auto bg-[#f8fafc]">
      <TopBar title="Tạo phòng ban mới" />

      <div className="flex-1 p-6 max-w-2xl mx-auto w-full">
        {/* Step indicator */}
        <div className="flex items-center gap-4 mb-8">
          <StepDot n={1} current={step} />
          <div className="h-px flex-1 bg-app" />
          <StepDot n={2} current={step} />
          <div className="h-px flex-1 bg-app" />
          <StepDot n={3} current={step} />
        </div>

        <div className="bg-surface rounded-card border border-border shadow-card p-6">

          {/* ── STEP 1: Basic info ─────────────────────────────────────── */}
          {step === 1 && (
            <div className="space-y-5">
              <h2 className="text-base font-semibold text-navy">Thông tin cơ bản</h2>

              {/* Slug */}
              <div>
                <label className="block text-xs font-semibold text-muted mb-1.5">
                  Mã phòng ban <span className="text-red-500">*</span>
                </label>
                <input
                  className={inputCls}
                  placeholder="VD: MARKETING, LEGAL, R_D"
                  value={slug}
                  maxLength={20}
                  onChange={(e) => setSlug(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ""))}
                />
                <p className="text-[11px] text-muted mt-1">Chữ hoa, số, dấu gạch dưới — không thể thay đổi sau khi tạo</p>
              </div>

              {/* Display name */}
              <div>
                <label className="block text-xs font-semibold text-muted mb-1.5">
                  Tên hiển thị <span className="text-red-500">*</span>
                </label>
                <input
                  className={inputCls}
                  placeholder="VD: Bộ phận Marketing"
                  value={displayName}
                  maxLength={100}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>

              {/* Icon */}
              <div>
                <label className="block text-xs font-semibold text-muted mb-2">Biểu tượng</label>
                <div className="grid grid-cols-6 gap-2">
                  {ICONS.map(({ name, Icon, label }) => (
                    <button
                      key={name}
                      type="button"
                      title={label}
                      onClick={() => setIcon(name)}
                      className={[
                        "flex flex-col items-center gap-1 p-2 rounded-lg border-2 transition-all",
                        icon === name
                          ? "border-turquoise bg-turquoise/5 text-turquoise"
                          : "border-transparent bg-app text-muted hover:border-border",
                      ].join(" ")}
                    >
                      <Icon size={18} />
                      <span className="text-[9px] font-medium leading-tight text-center">{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Preview */}
              {(slug || displayName) && (
                <div className="flex items-center gap-3 p-3 rounded-lg bg-app border border-border">
                  <div className="w-9 h-9 rounded-lg bg-navy flex items-center justify-center flex-shrink-0">
                    <SelectedIcon size={18} className="text-turquoise" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-navy">{displayName || "Tên phòng ban"}</div>
                    <div className="text-[11px] font-mono text-muted">{slug || "MÃ"}</div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── STEP 2: SLA config ─────────────────────────────────────── */}
          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-base font-semibold text-navy">Cấu hình SLA</h2>
                <p className="text-xs text-muted mt-0.5">Thời gian tính theo <strong>giờ làm việc</strong> (08:00–17:30, trừ cuối tuần và ngày lễ)</p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="bg-app">
                      <th className="text-left px-3 py-2.5 text-xs font-semibold text-muted border border-border rounded-tl-lg">Mức độ ưu tiên</th>
                      <th className="text-center px-3 py-2.5 text-xs font-semibold text-muted border border-border w-36">Phản hồi (giờ)</th>
                      <th className="text-center px-3 py-2.5 text-xs font-semibold text-muted border border-border w-36 rounded-tr-lg">Giải quyết (giờ)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const).map((p, i) => {
                      const colors: Record<string, string> = {
                        CRITICAL: "text-red-600 font-bold",
                        HIGH:     "text-orange-500 font-semibold",
                        MEDIUM:   "text-amber-600 font-semibold",
                        LOW:      "text-muted",
                      };
                      return (
                        <tr key={p} className={i % 2 === 0 ? "bg-surface" : "bg-app/50"}>
                          <td className={`px-3 py-2.5 border border-border text-sm ${colors[p]}`}>
                            {PRIORITY_LABELS[p]}
                          </td>
                          <td className="px-2 py-1.5 border border-border">
                            <input
                              type="number"
                              min={1}
                              max={8760}
                              className={numInputCls}
                              value={sla[p].respondH}
                              onChange={(e) => updateSla(p, "respondH", e.target.value)}
                            />
                          </td>
                          <td className="px-2 py-1.5 border border-border">
                            <input
                              type="number"
                              min={1}
                              max={8760}
                              className={numInputCls}
                              value={sla[p].resolveH}
                              onChange={(e) => updateSla(p, "resolveH", e.target.value)}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <p className="text-[11px] text-muted">
                Mặc định theo tiêu chuẩn ITIL. Có thể điều chỉnh theo yêu cầu của phòng ban.
              </p>
            </div>
          )}

          {/* ── STEP 3: Assign agents ──────────────────────────────────── */}
          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-semibold text-navy">Phân công nhân viên</h2>
                <p className="text-xs text-muted mt-0.5">
                  Chọn Agent chưa thuộc phòng ban nào để phân công. Có thể bỏ qua và phân công sau.
                </p>
              </div>

              {agents.length === 0 ? (
                <div className="text-center py-8 text-muted text-sm border border-dashed border-border rounded-lg">
                  Không có Agent nào chưa được phân công.<br />
                  <span className="text-xs">Bạn có thể phân công trong trang Quản trị sau.</span>
                </div>
              ) : (
                <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                  {agents.map((u) => {
                    const checked = selectedAgents.includes(u.id);
                    return (
                      <label
                        key={u.id}
                        className={[
                          "flex items-center gap-3 p-2.5 rounded-lg border cursor-pointer transition-all select-none",
                          checked
                            ? "border-turquoise bg-turquoise/5"
                            : "border-border bg-surface hover:border-border",
                        ].join(" ")}
                      >
                        <input
                          type="checkbox"
                          className="rounded border-border text-turquoise focus:ring-turquoise"
                          checked={checked}
                          onChange={() => {
                            setSelectedAgents((prev) =>
                              checked ? prev.filter((id) => id !== u.id) : [...prev, u.id],
                            );
                          }}
                        />
                        <div className="w-8 h-8 rounded-full bg-navy flex items-center justify-center text-[11px] font-bold text-white flex-shrink-0">
                          {getInitials(u.name)}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-main truncate">{u.name}</div>
                          <div className="text-[11px] text-muted truncate">{u.email}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}

              {selectedAgents.length > 0 && (
                <p className="text-xs text-turquoise font-medium">
                  Đã chọn {selectedAgents.length} agent
                </p>
              )}
            </div>
          )}
        </div>

        {/* ── Navigation buttons ──────────────────────────────────────── */}
        <div className="flex justify-between mt-6">
          <button
            onClick={() => step > 1 ? setStep(step - 1) : router.back()}
            className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-muted hover:text-navy transition-colors"
          >
            <ChevronLeft size={16} /> {step > 1 ? "Quay lại" : "Hủy"}
          </button>

          {step < 3 ? (
            <button
              onClick={() => {
                if (step === 1 && !validateStep1()) return;
                setStep(step + 1);
              }}
              className="flex items-center gap-1.5 px-5 py-2 bg-navy text-white text-sm font-semibold rounded-lg hover:bg-navy-dark transition-colors"
            >
              Tiếp theo <ChevronRight size={16} />
            </button>
          ) : (
            <button
              onClick={handleSubmit}
              disabled={submitting}
              className="flex items-center gap-2 px-5 py-2 bg-turquoise text-navy text-sm font-semibold rounded-lg hover:bg-turquoise-dark transition-colors disabled:opacity-60"
            >
              {submitting ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle size={15} />}
              Tạo phòng ban
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
