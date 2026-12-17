<#
.SYNOPSIS
    Script xuất và gom toàn bộ mã nguồn liên quan đến phân hệ Đồng Phục (Uniform Management Module)
    từ EMS-IT-Portal sang thư mục 'uniform-code' (hoặc đồng bộ sang GitLab EMS).

.DESCRIPTION
    Script này sẽ:
    1. Tạo thư mục 'uniform-code' (mặc định tại thư mục hiện tại hoặc đường dẫn được chỉ định).
    2. Sao chép toàn bộ các file đặc thù (Dedicated) và file dùng chung (Shared) của Uniform:
       - UX/UI Frontend (Pages, Components, Hooks, Libs, Types).
       - API Backend (Routes, Services, Workers, Libs, Middlewares, Schemas, Selfchecks).
       - Database & Prisma (17 Migrations, Seed Scripts, Snapshot Data, Data Tools).
       - Tài liệu nghiệp vụ & kỹ thuật (docs/uniform/ đầy đủ 12 files).
       - Script dựng môi trường dev (scripts/uniform-dev-up.sh).
    3. Trích xuất sẵn phần schema Uniform thành file 'packages/api/prisma/uniform_schema_part.prisma'
       để dễ dàng append vào schema.prisma của EMS.
    4. Tự động sinh file README_HUONG_DAN_INTEGRATE.md hướng dẫn chi tiết từng bước merge, migration, seed và selfcheck.
    5. Tùy chọn tự động đồng bộ sang thư mục GitLab EMS (nếu tồn tại) hoặc sao chép trực tiếp (-DirectToGitLab).

.EXAMPLE
    .\export-uniform.ps1
    .\export-uniform.ps1 -TargetDir "D:\SourceCode\gitlab\ems\uniform-code"
    .\export-uniform.ps1 -CopyToGitLab
    .\export-uniform.ps1 -DirectToGitLab
#>

param (
    [string]$TargetDir = (Join-Path $PSScriptRoot "uniform-code"),
    [switch]$CopyToGitLab = $false,
    [string]$GitLabPath = "D:\SourceCode\gitlab\ems",
    [switch]$DirectToGitLab = $false
)

$SourceRoot = $PSScriptRoot

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "   UNIFORM MODULE EXPORT & TRANSFER TOOL" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "Nguon   : $SourceRoot" -ForegroundColor Yellow
Write-Host "Dich    : $TargetDir" -ForegroundColor Yellow
if (Test-Path -LiteralPath $GitLabPath) {
    Write-Host "GitLab  : $GitLabPath (Phat hien)" -ForegroundColor Green
}
else {
    Write-Host "GitLab  : $GitLabPath (Khong tim thay)" -ForegroundColor DarkGray
}

# ─────────────────────────────────────────────────────────────────────────────
# 1. DANH SÁCH FILE ĐẶC THÙ (DEDICATED) - AN TOÀN COPY THẲNG VÀO EMS
# ─────────────────────────────────────────────────────────────────────────────
$DedicatedFiles = @(
    # --- WEB FRONTEND: Pages ---
    "packages/web/src/app/(portal)/uniform/layout.tsx",
    "packages/web/src/app/(portal)/uniform/page.tsx",
    "packages/web/src/app/(portal)/uniform/audit/page.tsx",
    "packages/web/src/app/(portal)/uniform/catalog/page.tsx",
    "packages/web/src/app/(portal)/uniform/employees/page.tsx",
    "packages/web/src/app/(portal)/uniform/extra/page.tsx",
    "packages/web/src/app/(portal)/uniform/guide/page.tsx",
    "packages/web/src/app/(portal)/uniform/new/page.tsx",
    "packages/web/src/app/(portal)/uniform/permissions/page.tsx",
    "packages/web/src/app/(portal)/uniform/policies/page.tsx",
    "packages/web/src/app/(portal)/uniform/policies/[id]/page.tsx",
    "packages/web/src/app/(portal)/uniform/reports/page.tsx",
    "packages/web/src/app/(portal)/uniform/requests/[id]/page.tsx",
    "packages/web/src/app/(portal)/uniform/settings/page.tsx",
    "packages/web/src/app/(portal)/uniform/stock/page.tsx",
    "packages/web/src/app/(portal)/uniform/stock/documents/[id]/page.tsx",

    # --- WEB FRONTEND: Components ---
    "packages/web/src/components/uniform/AdjustmentPanel.tsx",
    "packages/web/src/components/uniform/BatchIssueBar.tsx",
    "packages/web/src/components/uniform/BulkTopupTable.tsx",
    "packages/web/src/components/uniform/CatalogItems.tsx",
    "packages/web/src/components/uniform/CloseRequestButton.tsx",
    "packages/web/src/components/uniform/CompanySwitcher.tsx",
    "packages/web/src/components/uniform/EmployeeDossierView.tsx",
    "packages/web/src/components/uniform/EmployeeLookup.tsx",
    "packages/web/src/components/uniform/EmployeeProfileCard.tsx",
    "packages/web/src/components/uniform/EntitlementCard.tsx",
    "packages/web/src/components/uniform/EvidencePhotos.tsx",
    "packages/web/src/components/uniform/ExchangePanel.tsx",
    "packages/web/src/components/uniform/ExternalEmployees.tsx",
    "packages/web/src/components/uniform/ExtraEventAllocation.tsx",
    "packages/web/src/components/uniform/ExtraIssueHistory.tsx",
    "packages/web/src/components/uniform/ExtraIssues.tsx",
    "packages/web/src/components/uniform/FiscalYearPicker.tsx",
    "packages/web/src/components/uniform/FulfillmentBadge.tsx",
    "packages/web/src/components/uniform/guide-content.ts",
    "packages/web/src/components/uniform/HcWorkPanel.tsx",
    "packages/web/src/components/uniform/ImageLightbox.tsx",
    "packages/web/src/components/uniform/OmCodeInput.tsx",
    "packages/web/src/components/uniform/PermissionGuide.tsx",
    "packages/web/src/components/uniform/policy-state.ts",
    "packages/web/src/components/uniform/PolicyGrid.tsx",
    "packages/web/src/components/uniform/ReceiptHistory.tsx",
    "packages/web/src/components/uniform/ReceiptModal.tsx",
    "packages/web/src/components/uniform/RegistrationTable.tsx",
    "packages/web/src/components/uniform/RequestDetailDrawer.tsx",
    "packages/web/src/components/uniform/RequestPreviewModal.tsx",
    "packages/web/src/components/uniform/RequestProgress.tsx",
    "packages/web/src/components/uniform/RequestShortageNotice.tsx",
    "packages/web/src/components/uniform/SecretarySuggestions.tsx",
    "packages/web/src/components/uniform/SettingsTabs.tsx",
    "packages/web/src/components/uniform/SiteCommanderList.tsx",
    "packages/web/src/components/uniform/SizeExchangeModal.tsx",
    "packages/web/src/components/uniform/SizeOptions.tsx",
    "packages/web/src/components/uniform/StockDocumentModal.tsx",
    "packages/web/src/components/uniform/StockItemDocsModal.tsx",
    "packages/web/src/components/uniform/SubmitRequestSummary.tsx",
    "packages/web/src/components/uniform/TopupPanel.tsx",
    "packages/web/src/components/uniform/UniformAccessGuard.tsx",
    "packages/web/src/components/uniform/UniformStatusBadge.tsx",
    "packages/web/src/components/uniform/warehouse/ReportTabs.tsx",
    "packages/web/src/components/uniform/warehouse/StockTab.tsx",

    # --- WEB FRONTEND: Hooks, Libs & Types ---
    "packages/web/src/hooks/useUniform.ts",
    "packages/web/src/hooks/useUniformCompany.tsx",
    "packages/web/src/lib/uniform-stock-level.ts",
    "packages/web/src/lib/uniform-substitute.ts",
    "packages/web/src/types/uniform.ts",

    # --- API BACKEND: Routes ---
    "packages/api/src/routes/uniform-catalog.ts",
    "packages/api/src/routes/uniform-policy.ts",
    "packages/api/src/routes/uniform-employees.ts",
    "packages/api/src/routes/uniform-requests.ts",
    "packages/api/src/routes/uniform-stock.ts",
    "packages/api/src/routes/uniform-extra-issues.ts",
    "packages/api/src/routes/uniform-audit.ts",
    "packages/api/src/routes/uniform-permissions.route.ts",

    # --- API BACKEND: Services ---
    "packages/api/src/services/uniform-employee.service.ts",
    "packages/api/src/services/uniform-entitlement.service.ts",
    "packages/api/src/services/uniform-entitlement.selfcheck.ts",
    "packages/api/src/services/uniform-extra-issue.service.ts",
    "packages/api/src/services/uniform-policy-admin.service.ts",
    "packages/api/src/services/uniform-policy.service.ts",
    "packages/api/src/services/uniform-policy.selfcheck.ts",
    "packages/api/src/services/uniform-report.service.ts",
    "packages/api/src/services/uniform-request.service.ts",
    "packages/api/src/services/uniform-secretary-suggest.service.ts",
    "packages/api/src/services/uniform-stock-document.service.ts",
    "packages/api/src/services/uniform-stock.service.ts",
    "packages/api/src/services/uniform-stock.selfcheck.ts",
    "packages/api/src/services/uniform-topup.service.ts",
    "packages/api/src/services/workday-sync.service.ts",

    # --- API BACKEND: Libs, Middlewares, Schemas & Workers ---
    "packages/api/src/middleware/uniform-auth.ts",
    "packages/api/src/schemas-uniform.ts",
    "packages/api/src/schemas-uniform.selfcheck.ts",
    "packages/api/src/lib/uniform-audit.ts",
    "packages/api/src/lib/uniform-authz.ts",
    "packages/api/src/lib/uniform-authz.selfcheck.ts",
    "packages/api/src/lib/uniform-company.ts",
    "packages/api/src/lib/uniform-constants.ts",
    "packages/api/src/lib/uniform-fiscal-year.ts",
    "packages/api/src/lib/uniform-notify.ts",
    "packages/api/src/lib/uniform-period.ts",
    "packages/api/src/lib/uniform-period.selfcheck.ts",
    "packages/api/src/lib/uniform-project.ts",
    "packages/api/src/lib/uniform-region.ts",
    "packages/api/src/lib/uniform-region.selfcheck.ts",
    "packages/api/src/lib/uniform-reminder.ts",
    "packages/api/src/lib/uniform-reminder.selfcheck.ts",
    "packages/api/src/lib/uniform-scope.ts",
    "packages/api/src/lib/uniform-settings.ts",
    "packages/api/src/lib/uniform-status.ts",
    "packages/api/src/lib/uniform-status.selfcheck.ts",
    "packages/api/src/lib/mail-safety.ts",
    "packages/api/src/lib/mail-safety.selfcheck.ts",
    "packages/api/src/workers/uniform.worker.ts",

    # --- SCRIPTS & TOOLS ---
    "packages/api/scripts/uniform-data-audit.ts",
    "packages/api/scripts/uniform-smoke.ts",
    "scripts/uniform-dev-up.sh",

    # --- PRISMA SEEDS, SNAPSHOT DATA & DATA TOOLS ---
    "packages/api/prisma/seed-uniform.ts",
    "packages/api/prisma/seed-uniform-snapshot.ts",
    "packages/api/prisma/seed-uniform-snapshot.data.ts",
    "packages/api/prisma/seed-uniform-testdata.ts",
    "packages/api/prisma/clear-uniform-testdata.ts",
    "packages/api/prisma/export-uniform-snapshot.ts",
    "packages/api/prisma/fetch-workday-workers.ts",
    "packages/api/prisma/import-uniform-legacy.ts",
    "packages/api/prisma/merge-matbao-to-workday.ts",
    "packages/api/prisma/merge-uniform-ccn-duplicates.ts",
    "packages/api/prisma/normalize-uniform-places.ts",
    "packages/api/prisma/reconcile-uniform-legacy.ts",
    "packages/api/prisma/sync-workday-employees.ts",

    # --- PRISMA MIGRATIONS (17 BẢN MIGRATION THEO TRÌNH TỰ THỜI GIAN) ---
    "packages/api/prisma/migrations/20260921100000_add_uniform_module/migration.sql",
    "packages/api/prisma/migrations/20260921100000_add_uniform_module/rollback.sql",
    "packages/api/prisma/migrations/20260922120000_uniform_hc_220926/migration.sql",
    "packages/api/prisma/migrations/20260922120000_uniform_hc_220926/rollback.sql",
    "packages/api/prisma/migrations/20260922130000_uniform_unaccent_search/migration.sql",
    "packages/api/prisma/migrations/20260922130000_uniform_unaccent_search/rollback.sql",
    "packages/api/prisma/migrations/20260923090000_uniform_drop_combos/migration.sql",
    "packages/api/prisma/migrations/20260923090000_uniform_drop_combos/rollback.sql",
    "packages/api/prisma/migrations/20260925100000_uniform_actual_size_and_batch_om/migration.sql",
    "packages/api/prisma/migrations/20260925100000_uniform_actual_size_and_batch_om/rollback.sql",
    "packages/api/prisma/migrations/20260928100000_uniform_site_commanders/migration.sql",
    "packages/api/prisma/migrations/20260928100000_uniform_site_commanders/rollback.sql",
    "packages/api/prisma/migrations/20260928140000_uniform_stock_documents/migration.sql",
    "packages/api/prisma/migrations/20260928140000_uniform_stock_documents/rollback.sql",
    "packages/api/prisma/migrations/20260928160000_uniform_stocktake_lines/migration.sql",
    "packages/api/prisma/migrations/20260928160000_uniform_stocktake_lines/rollback.sql",
    "packages/api/prisma/migrations/20260929090000_uniform_policy_versions/migration.sql",
    "packages/api/prisma/migrations/20260929090000_uniform_policy_versions/rollback.sql",
    "packages/api/prisma/migrations/20260929150000_uniform_permissions_granted_by/migration.sql",
    "packages/api/prisma/migrations/20260929150000_uniform_permissions_granted_by/rollback.sql",
    "packages/api/prisma/migrations/20260929170000_uniform_audit_and_sync_runs/migration.sql",
    "packages/api/prisma/migrations/20260929170000_uniform_audit_and_sync_runs/rollback.sql",
    "packages/api/prisma/migrations/20260930090000_uniform_size_exchanges/migration.sql",
    "packages/api/prisma/migrations/20260930090000_uniform_size_exchanges/rollback.sql",
    "packages/api/prisma/migrations/20261005090000_uniform_settings/migration.sql",
    "packages/api/prisma/migrations/20261012100000_uniform_region_auto_receipt/migration.sql",
    "packages/api/prisma/migrations/20261013100000_uniform_substitute_note/migration.sql",
    "packages/api/prisma/migrations/20261020100000_uniform_extra_issue/migration.sql",
    "packages/api/prisma/migrations/20261022100000_uniform_extra_issue_recipients/migration.sql",

    # --- DOCUMENTATION (12 FILES ĐẶC TẢ NGHIỆP VỤ & KỸ THUẬT) ---
    "docs/uniform/00-uniform-business-spec.md",
    "docs/uniform/01-codebase-survey.md",
    "docs/uniform/03-technical-design.md",
    "docs/uniform/04-employee-data-source.md",
    "docs/uniform/05-policy-data.md",
    "docs/uniform/06-implementation-plan.md",
    "docs/uniform/08-hc-decisions.md",
    "docs/uniform/09-hc-meeting-220926-request-flow.md",
    "docs/uniform/10-test-accounts.md",
    "docs/uniform/workday_catalog.txt",
    "docs/uniform/workday_segments.txt",
    "docs/uniform/workday_structure.txt"
)

# ─────────────────────────────────────────────────────────────────────────────
# 2. DANH SÁCH FILE DÙNG CHUNG (SHARED) CẦN THAM KHẢO & MERGE VÀO EMS
# ─────────────────────────────────────────────────────────────────────────────
$SharedFiles = @(
    "packages/api/prisma/schema.prisma",
    "packages/api/src/index.ts",
    "packages/api/src/lib/queue.ts",
    "packages/api/package.json",
    "packages/web/src/components/layout/Sidebar.tsx",
    "packages/web/src/lib/api-proxy-policy.ts"
)

$FilesToCopy = $DedicatedFiles + $SharedFiles

# Tạo thư mục đích
if (Test-Path -LiteralPath $TargetDir) {
    Write-Host "`nThu muc dich da ton tai, tien hanh cap nhat..." -ForegroundColor DarkYellow
}
else {
    New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null
    Write-Host "`nDa tao thu muc dich: $TargetDir" -ForegroundColor Green
}

$copiedCount = 0
$missingCount = 0

foreach ($relPath in $FilesToCopy) {
    $normalizedRelPath = $relPath -replace '/', '\'
    $srcFullPath = Join-Path $SourceRoot $normalizedRelPath
    $dstFullPath = Join-Path $TargetDir $normalizedRelPath

    if (Test-Path -LiteralPath $srcFullPath) {
        $dstParentDir = [System.IO.Path]::GetDirectoryName($dstFullPath)
        if (-not [System.IO.Directory]::Exists($dstParentDir)) {
            [System.IO.Directory]::CreateDirectory($dstParentDir) | Out-Null
        }
        Copy-Item -LiteralPath $srcFullPath -Destination $dstFullPath -Force
        Write-Host " [OK] $relPath" -ForegroundColor Green
        $copiedCount++
    }
    else {
        Write-Host " [SKIP - Not Found] $relPath" -ForegroundColor DarkGray
        $missingCount++
    }
}

# ─────────────────────────────────────────────────────────────────────────────
# 3. TRÍCH XUẤT PHẦN SCHEMA PRISMA RIÊNG CỦA UNIFORM (TIỆN LỢI MERGE)
# ─────────────────────────────────────────────────────────────────────────────
$schemaPath = Join-Path $SourceRoot "packages\api\prisma\schema.prisma"
if (Test-Path -LiteralPath $schemaPath) {
    $schemaLines = Get-Content -LiteralPath $schemaPath -Encoding UTF8
    $uniformStart = -1
    $uniformEnd = -1

    for ($i = 0; $i -lt $schemaLines.Count; $i++) {
        if ($schemaLines[$i].StartsWith("// UNIFORM")) {
            $uniformStart = [Math]::Max(0, $i - 1)
        }
        if ($schemaLines[$i].Contains("BUSINESS TRIP MANAGEMENT MODULE")) {
            $uniformEnd = [Math]::Max(0, $i - 3)
            break
        }
    }

    if ($uniformStart -ge 0 -and $uniformEnd -gt $uniformStart) {
        $extractedLines = $schemaLines[$uniformStart..$uniformEnd]
        $extractedContent = $extractedLines -join "`r`n"
        $partPath = Join-Path $TargetDir "packages\api\prisma\uniform_schema_part.prisma"
        [System.IO.File]::WriteAllText($partPath, $extractedContent, [System.Text.UTF8Encoding]::new($false))
        Write-Host " [EXTRACT OK] Da trich xuat 29 Uniform Models ra: packages/api/prisma/uniform_schema_part.prisma" -ForegroundColor Magenta
    }
}

# ─────────────────────────────────────────────────────────────────────────────
# 4. TẠO README HƯỚNG DẪN TÍCH HỢP TOÀN DIỆN
# ─────────────────────────────────────────────────────────────────────────────
$readmePath = Join-Path $TargetDir "README_HUONG_DAN_INTEGRATE.md"
$readmeContent = @'
# HƯỚNG DẪN TÍCH HỢP TOÀN DIỆN PHÂN HỆ ĐỒNG PHỤC (UNIFORM) VÀO EMS (GITLAB)

Gói thư mục này chứa đầy đủ toàn bộ mã nguồn, UX/UI, APIs, Services, Workers, Schemas, Migrations, Seeds, Snapshot Data và Tài liệu kỹ thuật của **Module Quản lý Đồng phục (Uniform Management)** từ repo **EMS-IT-Portal** (cập nhật mới nhất tháng 10/2026).

---

## 1. Cấu Trúc Tổng Quan Các Thành Phần Đã Xuất

### A. Web Frontend (`packages/web`)
- **Pages (`src/app/(portal)/uniform`)**:
  - `page.tsx`: Dashboard / Bảng danh sách yêu cầu đồng phục, lọc theo trạng thái, kỳ tài chính, khối/văn phòng.
  - `new/page.tsx`: Form tạo yêu cầu cấp phát đồng phục (thư ký chọn nhân viên, hệ thống tự tính định mức bù-cho-đủ).
  - `requests/[id]/page.tsx`: Chi tiết yêu cầu cấp phát (xem tiến độ, phê duyệt, cấp phát nhiều đợt, giao nhận, in phiếu).
  - `stock/page.tsx`: Quản lý kho tổng và kho vùng, tồn kho theo size, xuất/nhập kho.
  - `stock/documents/[id]/page.tsx`: Chi tiết chứng từ kho (phiếu nhập, xuất, điều chuyển, kiểm kê).
  - `extra/page.tsx`: Cấp phát sinh ngoài định mức (sự kiện, tài trợ, bổ sung đặc biệt).
  - `policies/page.tsx` & `policies/[id]/page.tsx`: Quản lý bảng định mức cấp phát theo năm tài chính (Fiscal Year).
  - `catalog/page.tsx`: Quản lý danh mục sản phẩm (áo sơ mi, áo thun, bảo hộ, nón, v.v.) và bảng size.
  - `permissions/page.tsx`: Phân quyền thư ký theo phạm vi dự án / phòng ban / BU và vai trò HC.
  - `employees/page.tsx`: Tra cứu hồ sơ nhân viên, lịch sử cấp phát, size đã đăng ký.
  - `reports/page.tsx`: Báo cáo tổng hợp số liệu cấp phát và tồn kho.
  - `settings/page.tsx`: Cài đặt thời gian mở cổng đăng ký, email nhắc nhở, cấu hình hệ thống.
  - `audit/page.tsx`: Nhật ký kiểm toán mọi hành động chỉnh sửa định mức, tồn kho, cấp phát.
  - `guide/page.tsx`: Hướng dẫn quy trình nghiệp vụ cho thư ký và hành chính.
- **Components đặc thù (`src/components/uniform/`)**:
  - Gồm 45+ components chuyên biệt: `AdjustmentPanel`, `BatchIssueBar`, `BulkTopupTable`, `CatalogItems`, `CompanySwitcher`, `EmployeeDossierView`, `EntitlementCard`, `ExchangePanel`, `ExtraIssues`, `HcWorkPanel`, `ReceiptModal`, `RegistrationTable`, `RequestDetailDrawer`, `SecretarySuggestions`, `SizeExchangeModal`, `StockDocumentModal`, v.v.
- **Hooks, Libs & Types**:
  - `useUniform.ts`, `useUniformCompany.tsx`: React hooks gọi APIs phân hệ đồng phục.
  - `uniform-stock-level.ts`, `uniform-substitute.ts`: Logic tính ngưỡng cảnh báo tồn kho và hàng thay thế.
  - `types/uniform.ts`: Hệ thống Typescript interfaces đầy đủ 1000+ dòng.

### B. API Backend (`packages/api`)
- **Routes (`src/routes/`)**:
  - `uniform-catalog.ts`, `uniform-policy.ts`, `uniform-employees.ts`, `uniform-requests.ts`, `uniform-stock.ts`, `uniform-extra-issues.ts`, `uniform-audit.ts`, `uniform-permissions.route.ts`.
- **Services (`src/services/`)**:
  - `uniform-entitlement.service.ts`: Engine cốt lõi tính toán định mức bù-cho-đủ (BY_FISCAL_YEAR).
  - `uniform-request.service.ts`: Nghiệp vụ vòng đời yêu cầu (tạo, duyệt, cấp đợt, nhận hàng, hủy).
  - `uniform-stock.service.ts` & `uniform-stock-document.service.ts`: Quản lý thẻ kho và chứng từ kho.
  - `uniform-policy.service.ts` & `uniform-policy-admin.service.ts`: Quản lý chính sách định mức.
  - `uniform-employee.service.ts`: Tra cứu nhân viên, tiền sử cấp phát, size gợi ý.
  - `uniform-extra-issue.service.ts`: Xử lý cấp phát sinh.
  - `uniform-topup.service.ts`: Đề xuất thư ký cấp tiếp cho nhân sự vừa lên chính thức.
  - `uniform-secretary-suggest.service.ts`: Đề xuất phân quyền thư ký tự động.
  - `uniform-report.service.ts`: Báo cáo số liệu.
  - `workday-sync.service.ts`: Đồng bộ dữ liệu nhân sự Workday.
- **Workers & Background Jobs (`src/workers/`)**:
  - `uniform.worker.ts`: Worker BullMQ xử lý nhắc nhở thư ký, kiểm tra quá hạn, đồng bộ Workday hàng ngày.
- **Libs & Middleware (`src/lib/` & `src/middleware/`)**:
  - `uniform-auth.ts`, `uniform-authz.ts`: Middleware kiểm tra quyền theo phạm vi (Scope-based Access Control).
  - `uniform-reminder.ts`: Tính toán hạn nhắc nhở.
  - `uniform-fiscal-year.ts`: Xử lý năm tài chính (1/4 - 31/3).
  - `uniform-company.ts`: Hỗ trợ đa công ty (Coteccons CTD, Unicons UNC).
  - `uniform-notify.ts`: Gửi email thông báo, nhắc nhở định kỳ.
  - `mail-safety.ts`: Chốt an toàn chống gửi mail thật cho lãnh đạo/thư ký khi ở môi trường dev/staging.
- **Selfchecks (Bộ 10 file kiểm thử tự động không cần database)**:
  - `check:uniform` kiểm tra tự động toàn bộ logic engine định mức, phân quyền, trạng thái, kho và an toàn email.

### C. Database & Migrations (`packages/api/prisma`)
- **29 Models**:
  - `UniformItem`, `UniformSize`, `UniformPolicy`, `UniformPolicyAttachment`, `UniformPolicyGroup`, `UniformPolicyLine`, `UniformEntitlementAdjustment`, `UniformExternalEmployee`, `UniformEmployeeAlias`, `UniformBuRegion`, `UniformSiteCommander`, `UniformRoleAssignment`, `UniformSecretaryScope`, `UniformRequest`, `UniformRequestLine`, `UniformIssue`, `UniformExtraIssue`, `UniformExtraIssueLine`, `UniformExtraIssueRecipient`, `UniformReceipt`, `UniformStatusHistory`, `UniformSupplier`, `UniformStockDocument`, `UniformStockDocumentLine`, `UniformStockTransaction`, `UniformAuditLog`, `UniformSyncRun`, `UniformSizeExchange`, `UniformSetting`.
- **17 Migrations**:
  - Thứ tự từ `20260921100000_add_uniform_module` đến `20261022100000_uniform_extra_issue_recipients`.
- **Seeds & Data Tools**:
  - `seed-uniform.ts`: Seed danh mục sản phẩm, bảng size thực tế, chính sách mẫu.
  - `seed-uniform-snapshot.data.ts`: Snapshot dữ liệu đồng phục thật (240KB) phục vụ chạy offline.
  - `seed-uniform-snapshot.ts`: Nạp dữ liệu snapshot vào DB.
  - `seed-uniform-testdata.ts`: Sinh bộ dữ liệu test đầy đủ mọi luồng cho thư ký và hành chính.

### D. Documentation (`docs/uniform/`)
- Đầy đủ 12 file tài liệu: `00-uniform-business-spec.md` (Quy tắc BR-xx), `03-technical-design.md`, `05-policy-data.md`, `06-implementation-plan.md`, `10-test-accounts.md`, cấu trúc Workday, v.v.

---

## 2. Các Bước Tích Hợp Vào GitLab EMS (`D:\SourceCode\gitlab\ems`)

### Bước 1: Sao chép các file đặc thù (Dedicated Files)
Chạy script với cờ `-DirectToGitLab` để tự động sao chép toàn bộ file đặc thù vào repo GitLab:
```powershell
.\export-uniform.ps1 -DirectToGitLab
```

---

### Bước 2: Merge các file dùng chung (Shared Files)

#### 1. `packages/api/prisma/schema.prisma`
- Bổ sung quan hệ trong `model User`:
  ```prisma
  uniformRoles         UniformRoleAssignment[] @relation("UniformRoleUser")
  grantedUniformRoles  UniformRoleAssignment[] @relation("UniformRoleGrantedBy")
  uniformScopes        UniformSecretaryScope[] @relation("UniformScopeUser")
  grantedUniformScopes UniformSecretaryScope[] @relation("UniformScopeGrantedBy")
  ```
- Bổ sung quan hệ trong `model Request`:
  ```prisma
  uniformRequest     UniformRequest?
  uniformExtraIssue  UniformExtraIssue?
  ```
- Copy toàn bộ nội dung từ file `packages/api/prisma/uniform_schema_part.prisma` dán vào cuối file `schema.prisma`.

#### 2. `packages/api/src/index.ts`
- Thêm imports router:
  ```typescript
  import { uniformCatalogRouter } from "./routes/uniform-catalog";
  import { uniformPolicyRouter } from "./routes/uniform-policy";
  import { uniformEmployeesRouter } from "./routes/uniform-employees";
  import { uniformRequestsRouter } from "./routes/uniform-requests";
  import { uniformStockRouter } from "./routes/uniform-stock";
  import { uniformExtraIssuesRouter } from "./routes/uniform-extra-issues";
  import { uniformAuditRouter } from "./routes/uniform-audit";
  import { uniformPermissionsRouter } from "./routes/uniform-permissions.route";
  import { scheduleUniformReminders, startUniformWorker } from "./workers/uniform.worker";
  ```
- Đăng ký routes:
  ```typescript
  app.use("/api/uniform/catalog", apiRateLimit, uniformCatalogRouter);
  app.use("/api/uniform/policies", apiRateLimit, uniformPolicyRouter);
  app.use("/api/uniform/employees", apiRateLimit, uniformEmployeesRouter);
  app.use("/api/uniform/requests", apiRateLimit, uniformRequestsRouter);
  app.use("/api/uniform/stock", apiRateLimit, uniformStockRouter);
  app.use("/api/uniform/extra-issues", apiRateLimit, uniformExtraIssuesRouter);
  app.use("/api/uniform/audit", apiRateLimit, uniformAuditRouter);
  app.use("/api/uniform/permissions", apiRateLimit, uniformPermissionsRouter);
  app.use("/api/uniform-permissions", apiRateLimit, uniformPermissionsRouter);
  ```
- Bổ sung `startUniformWorker` vào mảng `workerStarters`:
  ```typescript
  const workerStarters = [..., startUniformWorker];
  ```
- Kích hoạt lịch nhắc nhở:
  ```typescript
  await scheduleUniformReminders().catch((err) => logger.warn({ err }, "[Startup] Uniform reminder scheduler failed"));
  ```

#### 3. `packages/api/src/lib/queue.ts`
- Khởi tạo queue cho uniform:
  ```typescript
  export const uniformQueue = new Queue("uniform", {
    connection: redis,
    defaultJobOptions: { removeOnComplete: 100, removeOnFail: 500 },
  });
  ```

#### 4. `packages/web/src/components/layout/Sidebar.tsx`
- Import hook:
  ```typescript
  import { useUniformMe } from "@/hooks/useUniform";
  ```
- Thêm navigation items vào menu:
  ```typescript
  { href: "/uniform", icon: Shirt, label: "Yêu cầu đồng phục", short: "Đồng phục", hcLabel: "Tiếp nhận yêu cầu", hcShort: "Tiếp nhận", roles: ["USER", "AGENT", "IT", "ADMIN", "SECURITY", "DEPT_ADMIN"] },
  { href: "/uniform/stock", icon: Boxes, label: "Kho & báo cáo", short: "Kho & BC", roles: ["USER", "AGENT", "IT", "ADMIN", "SECURITY", "DEPT_ADMIN"], uniform: "REPORTS", activeFor: ["/uniform/reports"] },
  { href: "/uniform/extra", icon: PackagePlus, label: "Cấp phát sinh", short: "Phát sinh", roles: ["USER", "AGENT", "IT", "ADMIN", "SECURITY", "DEPT_ADMIN"], uniform: "REPORTS" },
  { href: "/uniform/settings", icon: Settings2, label: "Thiết lập đồng phục", short: "Thiết lập", roles: ["USER", "AGENT", "IT", "ADMIN", "SECURITY", "DEPT_ADMIN"], uniform: "SETTINGS", activeFor: ["/uniform/policies", "/uniform/catalog", "/uniform/permissions", "/uniform/audit", "/uniform/guide"] },
  { href: "/uniform/guide", icon: BookOpen, label: "Hướng dẫn sử dụng", short: "Hướng dẫn", roles: ["USER", "AGENT", "IT", "ADMIN", "SECURITY", "DEPT_ADMIN"], uniform: "GUIDE" },
  ```
- Thêm hàm kiểm tra quyền `uniformAllowed` (tham khảo trong `packages/web/src/components/layout/Sidebar.tsx`).

#### 5. `packages/web/src/lib/api-proxy-policy.ts`
- Bổ sung cấu hình proxy cho uniform:
  ```typescript
  if (root === "uniform" || root === "uniform-permissions") {
    // Forward tới backend API
  }
  ```

#### 6. `packages/api/package.json`
- Thêm các scripts tiện ích:
  ```json
  "db:seed-uniform": "ts-node --project tsconfig.seed.json prisma/seed-uniform.ts",
  "db:seed-uniform-snapshot": "ts-node --transpile-only --project tsconfig.seed.json prisma/seed-uniform-snapshot.ts",
  "db:seed-uniform-testdata": "ts-node --project tsconfig.seed.json prisma/seed-uniform-testdata.ts",
  "uniform:smoke": "ts-node --transpile-only scripts/uniform-smoke.ts",
  "uniform:audit": "ts-node --transpile-only scripts/uniform-data-audit.ts",
  "check:uniform": "ts-node --transpile-only src/services/uniform-entitlement.selfcheck.ts && ts-node --transpile-only src/services/uniform-policy.selfcheck.ts && ts-node --transpile-only src/schemas-uniform.selfcheck.ts && ts-node --transpile-only src/lib/uniform-reminder.selfcheck.ts && ts-node --transpile-only src/lib/uniform-status.selfcheck.ts && ts-node --transpile-only src/lib/uniform-region.selfcheck.ts && ts-node --transpile-only src/lib/uniform-authz.selfcheck.ts && ts-node --transpile-only src/lib/uniform-period.selfcheck.ts && ts-node --transpile-only src/services/uniform-stock.selfcheck.ts && ts-node --transpile-only src/lib/mail-safety.selfcheck.ts"
  ```

---

### Bước 3: Áp Dụng Migration Database
Chạy trong thư mục `packages/api`:
```bash
cd packages/api
npx prisma migrate dev
npx prisma generate
```

---

### Bước 4: Seed Dữ Liệu Ban Đầu
1. **Seed danh mục và định mức chuẩn**:
   ```bash
   pnpm --filter @ctd/api db:seed-uniform
   ```
2. *(Tùy chọn)* Nạp snapshot dữ liệu thực tế:
   ```bash
   pnpm --filter @ctd/api db:seed-uniform-snapshot
   ```
3. *(Tùy chọn)* Nạp dữ liệu test mẫu:
   ```bash
   pnpm --filter @ctd/api db:seed-uniform-testdata
   ```

---

### Bước 5: Kiểm Tra & Chạy Thử
1. **Chạy bộ kiểm tra logic cốt lõi (Selfcheck)**:
   ```bash
   pnpm --filter @ctd/api run check:uniform
   ```
   *Tất cả 10 kiểm tra phải báo `PASS`.*

2. **Chạy kiểm thử khói (Smoke test)**:
   ```bash
   pnpm --filter @ctd/api run uniform:smoke
   ```

3. **Khởi động ứng dụng**:
   ```bash
   pnpm dev
   ```
   Truy cập `http://localhost:3000/uniform` để trải nghiệm phân hệ Đồng phục.
'@

[System.IO.File]::WriteAllText($readmePath, $readmeContent, [System.Text.UTF8Encoding]::new($false))
Write-Host "`nDa tao file huong dan chi tiet: $readmePath" -ForegroundColor Cyan

# ─────────────────────────────────────────────────────────────────────────────
# 5. ĐỒNG BỘ SANG THƯ MỤC GITLAB\ems\uniform-code
# ─────────────────────────────────────────────────────────────────────────────
$GitLabTargetDir = Join-Path $GitLabPath "uniform-code"
$resolvedTarget = (Resolve-Path -LiteralPath $TargetDir -ErrorAction SilentlyContinue).Path
if (-not $resolvedTarget) {
    $resolvedTarget = [System.IO.Path]::GetFullPath($TargetDir)
}
$resolvedGitLabTarget = [System.IO.Path]::GetFullPath($GitLabTargetDir)

$isSameTarget = [string]::Equals($resolvedTarget.TrimEnd('\', '/'), $resolvedGitLabTarget.TrimEnd('\', '/'), [System.StringComparison]::OrdinalIgnoreCase)

if (-not $isSameTarget -and ($CopyToGitLab -or (Test-Path -LiteralPath $GitLabPath))) {
    Write-Host "`nDang dong bo thu muc sang GitLab tai: $GitLabTargetDir ..." -ForegroundColor Magenta
    if (-not (Test-Path -LiteralPath $GitLabTargetDir)) {
        New-Item -ItemType Directory -Path $GitLabTargetDir -Force | Out-Null
    }
    Get-ChildItem -LiteralPath $TargetDir | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $GitLabTargetDir -Recurse -Force
    }
    Write-Host " [OK] Da dong bo toan bo goi vao: $GitLabTargetDir" -ForegroundColor Green
}
elseif ($isSameTarget) {
    Write-Host "`n[INFO] Thu muc dich da trung voi thu muc GitLab uniform-code ($GitLabTargetDir), khong can sao chep lap." -ForegroundColor Cyan
}

# ─────────────────────────────────────────────────────────────────────────────
# 6. TÙY CHỌN SAO CHÉP TRỰC TIẾP VÀO CÂY MÃ NGUỒN GITLAB (-DirectToGitLab)
# ─────────────────────────────────────────────────────────────────────────────
if ($DirectToGitLab) {
    if (-not (Test-Path -LiteralPath $GitLabPath)) {
        Write-Warning "Khong tim thay thu muc GitLab tai: $GitLabPath! Huy thao tac DirectToGitLab."
    }
    else {
        Write-Host "`n[DirectToGitLab] Tien hanh sao chep truc tiep cac file dac thu vao GitLab: $GitLabPath ..." -ForegroundColor Cyan
        $directCopied = 0
        foreach ($relPath in $DedicatedFiles) {
            $normalizedRelPath = $relPath -replace '/', '\'
            $srcFullPath = Join-Path $SourceRoot $normalizedRelPath
            $gitlabDst = Join-Path $GitLabPath $normalizedRelPath

            if (Test-Path -LiteralPath $srcFullPath) {
                $dstParent = [System.IO.Path]::GetDirectoryName($gitlabDst)
                if (-not [System.IO.Directory]::Exists($dstParent)) {
                    [System.IO.Directory]::CreateDirectory($dstParent) | Out-Null
                }
                Copy-Item -LiteralPath $srcFullPath -Destination $gitlabDst -Force
                Write-Host " [DIRECT OK] $relPath" -ForegroundColor Green
                $directCopied++
            }
            else {
                Write-Host " [DIRECT SKIP - Not Found] $relPath" -ForegroundColor DarkGray
            }
        }
        Write-Host " [OK] Da sao chep truc tiep $directCopied files vao GitLab repo!" -ForegroundColor Green
    }
}

Write-Host "`n==================================================" -ForegroundColor Green
Write-Host " HOAN TAT! Da sao chep $copiedCount/$($FilesToCopy.Count) files vao '$TargetDir'." -ForegroundColor Green
Write-Host "==================================================" -ForegroundColor Green
