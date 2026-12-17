"use client";
/**
 * Hồ sơ nhân viên hiện ngay sau khi thư ký tra ra người.
 *
 * HC liệt kê đích danh các trường cần thấy (họp 22/09/2026, ảnh sổ tay #3 và #5):
 *   công ty · MSNV mới · MSNV cũ · email · họ tên · ngày onboard · nhóm HĐ ·
 *   giới tính · phòng ban/site · khối (BO/Site) · miền
 *
 * 🔑 MSNV cũ đứng ngay cạnh MSNV mới, không giấu trong chi tiết: khảo sát Workday
 *    cho thấy 80% nhân viên vẫn dùng mã cũ dạng số thuần, chỉ 4.6% có mã mới dạng
 *    EE. Thư ký cầm giấy tờ trong tay thường là mã cũ.
 *
 * Trường thiếu hiện "—" thay vì bỏ trống, để người xem phân biệt được
 * "hệ thống không có dữ liệu" với "chỗ này vốn không có gì".
 */
import { cn } from "@/lib/utils";
import {
  REGION_LABELS,
  EMPLOYMENT_GROUP_LABELS,
  GENDER_LABELS,
  KHOI_LABELS,
  missingFieldsNotes,
  type EmployeeProfile,
  NO_CODE_LABEL,
} from "@/types/uniform";

function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("vi-VN");
}

/** Nhãn nhỏ cạnh tên — repo không có Badge dùng chung nên dựng tại chỗ, giống FulfillmentBadge. */
function Tag({ tone, children }: { tone: "warn" | "ok" | "danger" | "muted"; children: React.ReactNode }) {
  const styles = {
    warn:   "bg-amber-50 text-amber-700 ring-amber-200",
    ok:     "bg-emerald-50 text-emerald-700 ring-emerald-200",
    danger: "bg-red-50 text-red-700 ring-red-200",
    muted:  "bg-slate-50 text-slate-600 ring-slate-200",
  } as const;
  return (
    <span className={cn("inline-flex items-center rounded-badge px-2 py-0.5 text-xs font-semibold ring-1", styles[tone])}>
      {children}
    </span>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-slate-800 [overflow-wrap:anywhere] md:truncate" title={typeof children === "string" ? children : undefined}>
        {children}
      </dd>
    </div>
  );
}

export function EmployeeProfileCard({ employee }: { employee: EmployeeProfile }) {
  const probation = employee.employmentGroup === "THU_VIEC";

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <header className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold text-slate-900">{employee.fullName}</h3>
        {employee.employmentGroup && (
          <Tag tone={probation ? "warn" : "ok"}>
            {EMPLOYMENT_GROUP_LABELS[employee.employmentGroup] ?? employee.employmentGroup}
          </Tag>
        )}
        {/* Thực tập sinh: không có nhóm hợp đồng, không được cấp đồng phục (08/10/2026). */}
        {(employee.workerType ?? "").toLowerCase() === "intern" && <Tag tone="muted">Thực tập sinh</Tag>}
        {!employee.isActive && <Tag tone="danger">{employee.hireRescinded ? "Huỷ tuyển" : "Đã nghỉ việc"}</Tag>}
        {employee.source === "MANUAL" && <Tag tone="muted">Nhập tay</Tag>}
      </header>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-4">
        <Field label="Công ty">
          {employee.legalEntity ?? "—"}
          {employee.transferredFrom && <span className="block text-[11px] text-sky-700">chuyển từ {employee.transferredFrom}</span>}
        </Field>
        <Field label="MSNV">{employee.code ?? NO_CODE_LABEL}</Field>
        <Field label="MSNV cũ">
          {employee.aliasCodes.length > 0 ? employee.aliasCodes.join(", ") : "—"}
          {/* Mã MB… là mã trong danh sách Mắt Bão HC nhập tay trước đây, đã gộp vào hồ sơ Workday. */}
          {employee.aliasCodes.some((c) => /^MB\d/i.test(c)) && <span className="block text-[11px] text-slate-500">mã Mắt Bão (danh sách HC cũ)</span>}
        </Field>
        <Field label="Email">{employee.email ?? "—"}</Field>
        <Field label="Ngày onboard">{formatDate(employee.hireDate)}</Field>
        <Field label="Ngày chính thức">
          {formatDate(employee.officialDate)}
          {/* Workday trống ngày ⇒ lấy theo file HC hoặc mặc định thử việc (09/10/2026). */}
          {employee.employmentGroupSource === "HC_FILE" && <span className="block text-[11px] text-slate-500">theo file HC (Workday trống)</span>}
          {employee.employmentGroupSource === "DEFAULT" && <span className="block text-[11px] text-amber-700">Workday trống — tạm tính thử việc</span>}
          {/* HC 02/11/2026: chuyển CTD ↔ UNC ⇒ chính thức từ ngày chuyển, cấp định mức mới (đồ ở công ty cũ không trừ). */}
          {employee.employmentGroupSource === "TRANSFER" && (
            <span className="block text-[11px] font-medium text-sky-700">Chuyển công ty — cấp định mức mới</span>
          )}
        </Field>
        <Field label="Giới tính">
          {employee.gender ? GENDER_LABELS[employee.gender] ?? employee.gender : "—"}
        </Field>
        <Field label="Phòng ban / Công trường">{employee.department ?? "—"}</Field>
        {/* Miền (Thy 18/11/2026) — theo tỉnh nơi làm việc trên Workday (luân chuyển dự án thì Workday đổi tỉnh, miền đổi theo). */}
        <Field label="Miền">
          {employee.region ? REGION_LABELS[employee.region] ?? employee.region : "Chưa rõ"}
          {employee.workProvince && <span className="block text-[11px] text-slate-500">{employee.workProvince}</span>}
        </Field>
        <Field label="Chức danh">{employee.jobTitle ?? "—"}</Field>
        <Field label="Khối">{employee.khoi ? KHOI_LABELS[employee.khoi] ?? employee.khoi : "—"}</Field>
      </dl>

      {missingFieldsNotes(employee.missingFields).map((note) => (
        <p key={note} className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{note}</p>
      ))}
    </section>
  );
}
