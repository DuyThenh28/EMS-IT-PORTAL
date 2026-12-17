"use client";
/**
 * CẤP PHÁT SINH — trang riêng (Thy 20/10/2026, tách khỏi Kho & báo cáo).
 * HC nhập / huỷ phiếu; Quản lý (xem báo cáo) chỉ xem. Năm tài chính chọn ở đầu trang.
 */
import { useState } from "react";
import { TopBar } from "@/components/layout/TopBar";
import { UniformAccessGuard } from "@/components/uniform/UniformAccessGuard";
import { FiscalYearPicker, effectiveFiscalYears, fiscalYearOptions } from "@/components/uniform/FiscalYearPicker";
import { ExtraIssueList } from "@/components/uniform/ExtraIssues";
import { EmployeeLookup } from "@/components/uniform/EmployeeLookup";
import { GuideButton } from "@/components/uniform/guide/GuideDock";
import { useFiscalStock, useUniformMe } from "@/hooks/useUniform";

/** Năm tài chính bắt đầu 01/07: tháng 7/2026 – 6/2027 = FY2027. */
const fyOf = (d: Date) => (d.getMonth() >= 6 ? d.getFullYear() + 1 : d.getFullYear());

export default function UniformExtraIssuePage() {
  return (
    <UniformAccessGuard need="REPORTS" title="Cấp phát sinh">
      <ExtraIssueContent />
    </UniformAccessGuard>
  );
}

function ExtraIssueContent() {
  const currentFy = fyOf(new Date());
  // [] = năm hiện tại; nhiều năm = một kỳ liền (như Kho & báo cáo).
  const [fyYears, setFyYears] = useState<number[]>([]);
  // Lùi về năm có giao dịch kho đầu tiên (cùng mốc trang Kho & báo cáo) — sang FY2030 vẫn chọn được FY2027.
  const { report } = useFiscalStock();
  const options = fiscalYearOptions(currentFy, report?.firstFiscalYear);
  const { me } = useUniformMe();
  return (
    <>
      <TopBar title="Cấp phát sinh">
        {/* Tra nhanh hồ sơ một nhân viên trước khi cấp thêm — như trang Tiếp nhận yêu cầu (26/10/2026). */}
        {/* Điện thoại: ô tra nhân viên rộng hết hàng như trang Tiếp nhận yêu cầu (Thy 05/11/2026). */}
        {(me?.isHc || me?.isHcHead || me?.isSecretary) && <EmployeeLookup className="w-72 max-md:w-full" />}
        <FiscalYearPicker options={options} currentFy={currentFy} selected={fyYears} onChange={setFyYears} />
        {me?.isHc && <GuideButton topic="phat-sinh" />}
      </TopBar>
      {/* Điện thoại (Thy 05/11/2026): lề p-3 cho danh sách thẻ phiếu. */}
      <div className="p-6 max-md:p-3">
        <ExtraIssueList fiscalYears={effectiveFiscalYears(fyYears, currentFy)} />
      </div>
    </>
  );
}
