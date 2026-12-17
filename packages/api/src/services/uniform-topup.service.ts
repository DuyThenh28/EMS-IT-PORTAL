/**
 * "VỪA PASS THỬ VIỆC — CÒN ÁO CHƯA NHẬN".
 *
 * HC hỏi trong buổi họp 22/09/2026: *"Nhân viên đó lúc pass thử việc để vào chính
 * thức bạn làm sao đó để nhận biết cần cấp tiếp áo cho họ, tại vì nhân viên đó đã
 * nhận đủ lúc thử việc rồi thì cũng request đó vẫn cấp áo cho chính thức cho họ
 * luôn."*
 *
 * ── Phép tính thì ĐÃ ĐÚNG SẴN ────────────────────────────────────────────────
 * Engine dùng mô hình BÙ CHO ĐỦ: định mức của nhóm chính thức là TỔNG cả năm,
 * phần đã nhận lúc thử việc được trừ vào đó (BR-22). Ví dụ Công trường · Nam:
 *
 *   thử việc     định mức 2 thun + 1 sơ mi → nhận đủ → còn 0
 *   pass thử việc định mức 2 thun + 3 sơ mi → đã nhận 2 thun + 1 sơ mi → CÒN 2 sơ mi
 *
 * Đúng bằng cột "pass TV" trong sổ tay HC. Cái thiếu không phải phép tính, mà là
 * việc CHỦ ĐỘNG PHÁT HIỆN: hôm nay ai vừa lên chính thức và còn nợ áo.
 *
 * ── Định nghĩa "ứng viên cần cấp tiếp" ───────────────────────────────────────
 * Ba điều kiện, cố ý hẹp để danh sách còn dùng được:
 *   1. Hiện đang là CHÍNH THỨC và còn làm việc
 *   2. Ngày chính thức rơi trong NĂM TÀI CHÍNH đang xét — tức vừa pass trong năm
 *   3. Còn định mức chưa nhận (remaining > 0)
 *
 * ⚠️ Vì sao phải có điều kiện 2: bỏ nó ra thì đầu mỗi năm tài chính danh sách sẽ
 *    gồm gần như TOÀN BỘ công ty (định mức reset, ai cũng "còn được nhận"), và
 *    một danh sách 4000 người thì không ai mở. Việc "cả công ty chưa cấp gì" là
 *    câu hỏi khác, đã có báo cáo hiện trạng cấp phát trả lời.
 *
 * ── Hai giai đoạn, CÙNG một bộ lọc ─────────────────────────────────────────
 *   stage=OFFICIAL  (mặc định) — "vừa lên chính thức": mốc = NGÀY CHÍNH THỨC
 *                   trên Workday, nhóm HĐ = chính thức. Cấp BÙ phần còn thiếu.
 *   stage=PROBATION — "nhân viên mới vào làm": mốc = NGÀY ONBOARD, nhóm HĐ =
 *                   thử việc. Cấp đồ thử việc lần đầu (hoặc phần còn thiếu).
 *   Chung: còn làm việc · thuộc PHẠM VI thư ký (đơn vị / tên phòng ban) · tra
 *   được định mức (có khối, giới tính) · còn món chưa nhận. Người chưa được gán
 *   đơn vị thì không suy ra được khối ⇒ bị loại, không thư ký nào thấy.
 *
 * Cờ `hasIssued` phân biệt hai nhóm trong cùng danh sách:
 *   true  — đã nhận phần thử việc, giờ cần cấp NỐT phần còn lại (đúng ca HC hỏi)
 *   false — pass thử việc nhưng chưa nhận gì, cần cấp TỪ ĐẦU
 */
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { fiscalYearOf, fiscalYearRange } from "../lib/uniform-fiscal-year";
import { computeEntitlement } from "./uniform-entitlement.service";
import { resolvePolicyBulk } from "./uniform-policy.service";
import { employeePeriodAt, inPeriod, type EntitlementPeriod } from "../lib/uniform-period";
import { zeroQuotaPolicy } from "../lib/uniform-settings";
import { getProfilesByKeys, paKey } from "./uniform-employee.service";
import { resolveEmployeeScope, type EmployeeScopeFilter } from "../lib/uniform-authz";
import { expandProjectScopes } from "../lib/uniform-scope";
import { isShirtItem, newHireCheckDays, upcomingHireDays, type Region } from "../lib/uniform-constants";

export interface TopupItemRow {
  itemId: string;
  itemCode: string;
  itemName: string;
  remaining: number;
  /**
   * Size lần gần nhất người này nhận CHÍNH món này (bất kỳ năm nào) — gợi ý sẵn
   * cho bảng cấp hàng loạt. Người vừa pass thử việc đã nhận áo thử việc, nên
   * thư ký thường không phải chọn lại. null = chưa từng nhận ⇒ phải chọn.
   */
  suggestedSizeId: string | null;
  suggestedSizeCode: string | null;
}

/** Một lần đã nhận — để thư ký thấy áo thử việc đã nhận gì, size gì, khi nào. */
export interface TopupReceivedRow {
  itemName: string;
  sizeCode: string | null;
  quantity: number;
  issuedAt: Date;
  /** Ngày giao HC nhập lúc cấp (bỏ trống ⇒ ngày cấp) — cùng số với "Ngày giao" ở khung xem nhanh. */
  deliveryDate: Date;
  /** Ngày thư ký xác nhận đã nhận cả yêu cầu — null nếu chưa xác nhận (26/10/2026). */
  receivedAt: Date | null;
  fiscalYear: number;
  requestId: string;
  requestCode: string;
}

export type TopupStage = "OFFICIAL" | "PROBATION";

export interface TopupCandidate {
  employeeKey: string;
  code: string | null;
  /** MSNV cũ (file Excel HC, BR-83). */
  oldCodes: string[];
  fullName: string;
  email: string | null;
  department: string | null;
  /** Chức danh trên Workday (30/10/2026). */
  jobTitle: string | null;
  khoi: string | null;
  region: Region | null;
  officialDate: Date | null;
  /** Ngày onboard (vào làm). */
  hireDate: Date | null;
  /** Giai đoạn của danh sách chứa người này. */
  stage: TopupStage;
  /** Số ngày kể từ MỐC của giai đoạn (chính thức / onboard) — để sắp người mới lên đầu. */
  daysSincePassed: number | null;
  /** Đã nhận món nào trong năm tài chính này chưa. */
  hasIssued: boolean;
  items: TopupItemRow[];
  totalRemaining: number;
  /** Mọi lần đã nhận (mọi năm), mới nhất trước — thường chính là áo thử việc. */
  received: TopupReceivedRow[];
  /**
   * Hồ sơ TẠM (CCN-… / CTD-…, từ file Excel HC) CÙNG TÊN đã nhận đồ — có thể chính người này nhưng
   * lúc nhập file không khớp được Workday (vd Nguyễn Lê Thanh Trúc: file ghi P. CNTT 28/09, Workday
   * DATA & AI 05/10). HC kiểm tra trước khi cấp, tránh cấp trùng (Thy 08/10/2026).
   */
  sameNameRecords: { employeeKey: string; department: string | null; hireDate: Date | null; issuedQty: number }[];
  /**
   * Danh sách của HC: vào làm quá UNIFORM_NEW_HIRE_CHECK_DAYS ngày mà app chưa thấy nhận ⇒ nhiều khả năng đã
   * được phát ngày onboard nhưng không ghi lại ⇒ HC kiểm tra trước, không cấp ngay (Thy 08/10/2026).
   */
  needsCheck?: boolean;
  /**
   * Đợt cấp MỚI NHẤT của người này trong file Excel HC ghi "CẦN BỔ SUNG" (Thy 09/10/2026) — hiện trong danh
   * sách dù mốc ngày đã ngoài cửa sổ, để thư ký (hoặc HC nếu không có thư ký) cấp bù.
   */
  fileNeedsMore?: boolean;
}

export interface TopupOptions {
  /** Phạm vi nhìn nhân viên của người gọi (BR-01). Bỏ trống = không giới hạn. */
  scope?: EmployeeScopeFilter;
  fiscalYear?: number;
  now?: Date;
  /** Chỉ lấy người có mốc (chính thức / onboard) trong chừng này ngày gần đây. Bỏ trống = cả năm tài chính. */
  withinDays?: number;
  /** OFFICIAL (mặc định) = vừa lên chính thức · PROBATION = mới vào làm. */
  stage?: TopupStage;
  limit?: number;
  /** Bỏ người thuộc phạm vi này — dùng để lấy người CHƯA thư ký nào phụ trách (danh sách của HC). */
  excludeScope?: EmployeeScopeFilter;
}

function daysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / 86_400_000);
}

export async function listTopupCandidates(opts: TopupOptions = {}): Promise<TopupCandidate[]> {
  const now = opts.now ?? new Date();
  const fiscalYear = opts.fiscalYear ?? fiscalYearOf(now);
  const range = fiscalYearRange(fiscalYear);
  const limit = Math.min(Math.max(opts.limit ?? 200, 1), 1000);
  const stage: TopupStage = opts.stage ?? "OFFICIAL";

  // Mốc dưới: muộn hơn giữa "đầu năm tài chính" và "N ngày gần đây".
  const windowStart =
    opts.withinDays != null
      ? new Date(Math.max(range.from.getTime(), now.getTime() - opts.withinDays * 86_400_000))
      : range.from;
  if (windowStart > now) return [];

  const scopeWhere: Prisma.AssetEmployeeWhereInput[] = [];
  if (opts.scope && !opts.scope.all) {
    const or: Prisma.AssetEmployeeWhereInput[] = [];
    if (opts.scope.orgIds.length > 0) or.push({ orgStructureId: { in: opts.scope.orgIds } });
    if (opts.scope.deptNames.length > 0) or.push({ department: { in: opts.scope.deptNames } });
    // Phạm vi rỗng ⇒ không thấy ai. Mặc định đóng, giống searchEmployees.
    if (or.length === 0) return [];
    scopeWhere.push({ OR: or });
  }
  if (opts.excludeScope) {
    if (opts.excludeScope.all) return [];
    const not: Prisma.AssetEmployeeWhereInput[] = [];
    if (opts.excludeScope.orgIds.length > 0) not.push({ orgStructureId: { in: opts.excludeScope.orgIds } });
    if (opts.excludeScope.deptNames.length > 0) not.push({ department: { in: opts.excludeScope.deptNames } });
    // NOT(orgStructureId IN …) loại cả dòng orgStructureId NULL ⇒ giữ lại người chưa gán đơn vị bằng OR.
    if (not.length > 0) scopeWhere.push({ OR: [{ NOT: { OR: not } }, { orgStructureId: null }] });
  }

  const rows = await prisma.assetEmployee.findMany({
    where: {
      AND: [
        ...scopeWhere,
        stage === "PROBATION"
          // Gồm cả người SẮP vào làm trong N ngày tới (đã nạp trước từ Workday) — cấp áo kịp ngày onboard.
          ? { dateEmployment: { gte: windowStart, lte: new Date(now.getTime() + upcomingHireDays() * 86_400_000) } }
          : {
              OR: [
                { officialDate: { gte: windowStart, lte: now } },
                // Workday trống ngày chính thức nhưng file HC cấp theo diện chính thức (09/10/2026) —
                // lọc lại theo ngày "coi như chính thức" ở bước dựng hồ sơ bên dưới.
                { officialDate: null, dateEmployment: { gte: range.from, lte: now }, id: { in: await fileOfficialIds(range.from, now) } },
                // Chuyển công ty CTD ↔ UNC (02/11/2026): ngày chính thức coi như NGÀY CHUYỂN (= dateEmployment mới) —
                // hồ sơ (lib/uniform-transfer.ts) lọc lại đúng người chuyển ở bước dưới.
                { originalHireDate: { not: null }, dateEmployment: { gte: windowStart, lte: now } },
              ],
            },
        { OR: [{ dateQuit: null }, { dateQuit: { gt: now } }] },
      ],
    },
    select: { id: true },
    orderBy: stage === "PROBATION" ? { dateEmployment: "desc" } : { officialDate: "desc" },
    take: limit,
  });
  // Người file HC ghi "CẦN BỔ SUNG" ở đợt mới nhất — thêm vào bất kể mốc ngày (09/10/2026).
  const fileStatus = await fileLatestStatus();
  const fileMore = new Set([...fileStatus].filter(([, v]) => v.more).map(([k]) => k));
  // File HC ghi người đã CHÍNH THỨC từ trước cửa sổ mà đợt mới nhất (trong cửa sổ) lại nhận bộ THỬ VIỆC
  // (vd Đồng Thanh Tùng: chính thức 30/05/2026, file ghi nhận thử việc 23/09/2026) ⇒ vẫn nợ phần chính thức
  // nhưng mốc ngày chính thức nằm ngoài cửa sổ nên trước đây không ai được báo (Thy 03/11/2026).
  const fileProbation = new Set(
    stage === "OFFICIAL"
      ? [...fileStatus].filter(([, v]) => v.group === "THU_VIEC" && v.at >= windowStart && v.at <= now).map(([k]) => k)
      : [],
  );
  const fileExtra = [...new Set([...fileMore, ...fileProbation])];
  const extra = fileExtra.length === 0 ? [] : await prisma.assetEmployee.findMany({
    where: { AND: [...scopeWhere, { id: { in: fileExtra } }, { OR: [{ dateQuit: null }, { dateQuit: { gt: now } }] }] },
    select: { id: true },
  });
  const seen = new Set(rows.map((r) => r.id));
  for (const e of extra) if (!seen.has(e.id)) { rows.push(e); seen.add(e.id); }
  if (rows.length === 0) return [];

  const keys = rows.map((r) => paKey(r.id));
  const profiles = await getProfilesByKeys(keys, now);
  const profileList = [...profiles.values()];

  // 05/10/2026: định mức theo KỲ 12 tháng từ ngày vào làm của từng người (lib/uniform-period.ts).
  const periodOf = new Map(profileList.map((p) => [p.employeeKey, employeePeriodAt(p, now)]));
  const [policies, issuedMap, pendingMap, adjustmentMap, receivedMap] = await Promise.all([
    resolvePolicyBulk(profileList, fiscalYearOf(now)),
    loadIssuedBulk(keys, periodOf),
    loadPendingBulk(keys),
    loadAdjustmentsBulk(keys, periodOf),
    loadReceivedBulk(keys),
  ]);
  // Kỳ thâm niên — người đã nhận ở kỳ trước thì định mức kỳ 2+ = 0 (không còn đợt cấp thâm niên).
  const firstIssued = new Map(
    (await prisma.uniformIssue.findMany({
      where: { requestLine: { employeeKey: { in: keys } } },
      select: { issuedAt: true, requestLine: { select: { employeeKey: true } } },
      orderBy: { issuedAt: "asc" },
    })).reverse().map((r) => [r.requestLine.employeeKey, r.issuedAt]),
  );

  const sameName = await loadSameNameStubs(profileList.map((p) => ({ key: p.employeeKey, name: p.fullName })));

  const out: TopupCandidate[] = [];
  for (const profile of profileList) {
    const fromFile = fileMore.has(profile.employeeKey.slice(3));
    // Ngày chính thức theo file HC phải nằm trong cửa sổ, như ngày Workday (trừ người file ghi cần bổ sung).
    if (!fromFile && !fileProbation.has(profile.employeeKey.slice(3)) && stage === "OFFICIAL" && (!profile.officialDate || profile.officialDate < windowStart || profile.officialDate > now)) continue;
    // Đúng giai đoạn đang xét: danh sách cấp tiếp chỉ lấy người ĐANG chính thức;
    // danh sách người mới chỉ lấy người ĐANG thử việc (onboard rồi lên chính thức
    // luôn trong cùng cửa sổ thì thuộc danh sách cấp tiếp, không lặp ở đây).
    if (profile.employmentGroup !== (stage === "PROBATION" ? "THU_VIEC" : "CHINH_THUC")) continue;

    const issued = issuedMap.get(profile.employeeKey) ?? {};
    const period = periodOf.get(profile.employeeKey)!;
    const first = firstIssued.get(profile.employeeKey);
    const locked = period.index >= 1 && !!first && first < period.start;
    const resolved = policies.get(profile.employeeKey) ?? null;
    const result = computeEntitlement({
      profile,
      fiscalYear: period.fiscalYear,
      policy: resolved && locked ? zeroQuotaPolicy(resolved) : resolved,
      issued,
      pending: pendingMap.get(profile.employeeKey) ?? {},
      adjustments: adjustmentMap.get(profile.employeeKey) ?? {},
    });
    // Bị chặn (thiếu giới tính, không tra được khối…) thì không kết luận được —
    // những ca đó đã có cảnh báo riêng ở màn hình tra cứu, đừng lẫn vào đây.
    if (result.blocked) continue;

    const items = result.perItem
      .filter((row) => row.remaining > 0)
      .map((row) => ({
        itemId: row.itemId,
        itemCode: row.itemCode,
        itemName: row.itemName,
        remaining: row.remaining,
        ...suggestedSize(receivedMap.get(profile.employeeKey) ?? [], row.itemId),
      }));
    if (items.length === 0) continue;
    // File HC ghi DONE cho đợt mới nhất, cùng nhóm HĐ hiện tại, và chỉ còn thiếu sổ tay / VPP (áo đã đủ)
    // ⇒ HC đã chốt xong đợt này, không nhắc nữa (Thy 09/10/2026). Lên chính thức (khác nhóm) thì hiện lại;
    // định mức giữ nguyên nên thư ký vẫn gửi yêu cầu được.
    const st = fileStatus.get(profile.employeeKey.slice(3));
    if (st && !st.more && st.group === profile.employmentGroup && items.every((i) => !isShirtItem(i.itemCode))) continue;

    out.push({
      employeeKey: profile.employeeKey,
      code: profile.code,
      oldCodes: profile.aliasCodes,
      fullName: profile.fullName,
      email: profile.email,
      department: profile.department,
      jobTitle: profile.jobTitle ?? null,
      khoi: profile.khoi,
      region: profile.region,
      officialDate: profile.officialDate,
      hireDate: profile.hireDate,
      stage,
      daysSincePassed: (() => {
        const anchor = stage === "PROBATION" ? profile.hireDate : profile.officialDate;
        return anchor ? daysBetween(anchor, now) : null;
      })(),
      hasIssued: Object.values(issued).some((qty) => qty > 0),
      items,
      totalRemaining: items.reduce((sum, i) => sum + i.remaining, 0),
      received: (receivedMap.get(profile.employeeKey) ?? []).map(({ itemId: _itemId, sizeId: _sizeId, ...row }) => row),
      sameNameRecords: sameName.get(profile.employeeKey) ?? [],
      fileNeedsMore: fromFile,
    });
  }

  // Người mới pass lên trước — họ là người đang chờ áo lâu nhất mà chưa ai để ý.
  return out.sort((a, b) => (a.daysSincePassed ?? 9999) - (b.daysSincePassed ?? 9999));
}

// ─── Nạp hàng loạt ───────────────────────────────────────────────────────────

const foldName = (name: string) =>
  name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").replace(/\s+/g, " ").trim().toLowerCase();

/** Hồ sơ tạm (CCN-/CTD-) cùng tên, đã nhận ít nhất một món — xem TopupCandidate.sameNameRecords. */
async function loadSameNameStubs(people: { key: string; name: string }[]): Promise<Map<string, TopupCandidate["sameNameRecords"]>> {
  const out = new Map<string, TopupCandidate["sameNameRecords"]>();
  if (people.length === 0) return out;
  const stubs = await prisma.assetEmployee.findMany({
    where: { OR: [{ id: { startsWith: "CCN-" } }, { id: { startsWith: "CTD-" } }] },
    select: { id: true, name: true, department: true, dateEmployment: true },
  });
  const byName = new Map<string, typeof stubs>();
  for (const st of stubs) {
    const k = foldName(st.name);
    byName.set(k, [...(byName.get(k) ?? []), st]);
  }
  const hits = people.flatMap((p) => (byName.get(foldName(p.name)) ?? []).map((st) => ({ person: p.key, st })));
  if (hits.length === 0) return out;
  const issued = await prisma.uniformRequestLine.groupBy({
    by: ["employeeKey"],
    where: { employeeKey: { in: hits.map((h) => paKey(h.st.id)) }, qtyIssued: { gt: 0 } },
    _sum: { qtyIssued: true },
  });
  const qty = new Map(issued.map((g) => [g.employeeKey, g._sum.qtyIssued ?? 0]));
  for (const { person, st } of hits) {
    const n = qty.get(paKey(st.id)) ?? 0;
    if (n === 0 || paKey(st.id) === person) continue;
    out.set(person, [...(out.get(person) ?? []), { employeeKey: paKey(st.id), department: st.department, hireDate: st.dateEmployment, issuedQty: n }]);
  }
  return out;
}

type PerEmployee = Map<string, Record<string, number>>;

function bump(map: PerEmployee, key: string, itemId: string, qty: number): void {
  const inner = map.get(key) ?? {};
  inner[itemId] = (inner[itemId] ?? 0) + qty;
  map.set(key, inner);
}

/** Đã cấp trong KỲ đang chạy của từng người — xếp kỳ theo ngày cấp. */
async function loadIssuedBulk(employeeKeys: string[], periodOf: Map<string, EntitlementPeriod>): Promise<PerEmployee> {
  const rows = await prisma.uniformIssue.findMany({
    where: { requestLine: { employeeKey: { in: employeeKeys } } },
    select: { quantity: true, issuedAt: true, requestLine: { select: { employeeKey: true, itemId: true } } },
  });
  const map: PerEmployee = new Map();
  for (const row of rows) {
    const period = periodOf.get(row.requestLine.employeeKey);
    if (period && inPeriod(period, row.issuedAt)) bump(map, row.requestLine.employeeKey, row.requestLine.itemId, row.quantity);
  }
  return map;
}

/** Đang chờ cấp — mọi dòng còn treo (sẽ cấp trong kỳ đang chạy). */
async function loadPendingBulk(employeeKeys: string[]): Promise<PerEmployee> {
  const rows = await prisma.uniformRequestLine.findMany({
    where: {
      employeeKey: { in: employeeKeys },
      uniformRequest: { status: { not: "CANCELLED" } },
      status: { in: ["PENDING", "APPROVED", "PARTIALLY_ISSUED"] },
    },
    select: { employeeKey: true, itemId: true, qtyRequested: true, qtyApproved: true, qtyIssued: true, status: true },
  });
  const map: PerEmployee = new Map();
  for (const row of rows) {
    // Giống loadPendingByItem của uniform-request.service: phần còn treo = số HC
    // đã chốt (nếu đã chốt) hoặc số thư ký đề xuất, trừ phần đã cấp.
    const target = row.status === "PENDING" ? row.qtyRequested : row.qtyApproved;
    const outstanding = Math.max(target - row.qtyIssued, 0);
    if (outstanding > 0) bump(map, row.employeeKey, row.itemId, outstanding);
  }
  return map;
}

async function loadAdjustmentsBulk(employeeKeys: string[], periodOf: Map<string, EntitlementPeriod>): Promise<PerEmployee> {
  const rows = await prisma.uniformEntitlementAdjustment.findMany({
    where: { employeeKey: { in: employeeKeys } },
    select: { employeeKey: true, itemId: true, quantity: true, approvedAt: true },
  });
  const map: PerEmployee = new Map();
  for (const row of rows) {
    const period = periodOf.get(row.employeeKey);
    if (period && inPeriod(period, row.approvedAt)) bump(map, row.employeeKey, row.itemId, row.quantity);
  }
  return map;
}

type ReceivedInternal = TopupReceivedRow & { itemId: string; sizeId: string | null };

/** Mọi lần đã cấp của từng người, mới nhất trước. */
async function loadReceivedBulk(employeeKeys: string[]): Promise<Map<string, ReceivedInternal[]>> {
  const rows = await prisma.uniformIssue.findMany({
    where: { requestLine: { employeeKey: { in: employeeKeys } } },
    select: {
      quantity: true,
      issuedAt: true,
      deliveryDate: true,
      requestLine: {
        select: {
          employeeKey: true,
          itemId: true,
          item: { select: { name: true } },
          size: { select: { id: true, code: true } },
          actualSize: { select: { id: true, code: true, itemId: true } },
          uniformRequest: {
            select: { id: true, code: true, fiscalYear: true, receipts: { select: { confirmedAt: true }, orderBy: { confirmedAt: "desc" }, take: 1 } },
          },
        },
      },
    },
    orderBy: { issuedAt: "desc" },
  });
  const map = new Map<string, ReceivedInternal[]>();
  for (const row of rows) {
    const l = row.requestLine;
    // Size THỰC đã nhận (HC có thể đổi lúc chốt) — cũng là size gợi ý cho lần sau.
    // Cấp thay món khác giới (nữ nhận thun nam) ⇒ size đó không phải size của món này, lấy size đăng ký.
    const size = (l.actualSize && l.actualSize.itemId === l.itemId ? l.actualSize : null) ?? l.size;
    const list = map.get(l.employeeKey) ?? [];
    list.push({
      itemId: l.itemId,
      itemName: l.item.name,
      sizeId: size?.id ?? null,
      sizeCode: size?.code ?? null,
      quantity: row.quantity,
      issuedAt: row.issuedAt,
      deliveryDate: row.deliveryDate ?? row.issuedAt,
      receivedAt: l.uniformRequest.receipts[0]?.confirmedAt ?? null,
      fiscalYear: l.uniformRequest.fiscalYear,
      requestId: l.uniformRequest.id,
      requestCode: l.uniformRequest.code,
    });
    map.set(l.employeeKey, list);
  }
  return map;
}

/**
 * Size lần gần nhất từng người nhận mỗi món — điền sẵn size khi HC cấp sự kiện theo người (22/10/2026).
 * Kết quả: employeeKey → itemId → size.
 */
export async function lastSizesByEmployee(employeeKeys: string[]): Promise<Record<string, Record<string, { sizeId: string; sizeCode: string }>>> {
  const received = await loadReceivedBulk(employeeKeys);
  const out: Record<string, Record<string, { sizeId: string; sizeCode: string }>> = {};
  for (const [key, rows] of received) {
    const byItem: Record<string, { sizeId: string; sizeCode: string }> = {};
    // rows xếp mới → cũ: lần đầu gặp món là lần nhận gần nhất.
    for (const r of rows) if (r.sizeId && r.sizeCode && !byItem[r.itemId]) byItem[r.itemId] = { sizeId: r.sizeId, sizeCode: r.sizeCode };
    out[key] = byItem;
  }
  return out;
}

/** Size gợi ý = size lần gần nhất người này nhận CHÍNH món này. */
function suggestedSize(received: ReceivedInternal[], itemId: string) {
  const last = received.find((r) => r.itemId === itemId && r.sizeId);
  return { suggestedSizeId: last?.sizeId ?? null, suggestedSizeCode: last?.sizeCode ?? null };
}

/**
 * Mã Workday của người mà đợt cấp MỚI NHẤT trong file HC ghi "CẦN BỔ SUNG" (import ghi vào ghi chú lần cấp:
 * "HC ghi CẦN BỔ SUNG"). Đợt sau đã ghi DONE thì không tính.
 */
async function fileLatestStatus(): Promise<Map<string, { at: Date; more: boolean; group: string | null }>> {
  const rows = await prisma.uniformIssue.findMany({
    where: { requestLine: { employeeKey: { startsWith: "PA:" }, uniformRequest: { source: "LEGACY_IMPORT" } } },
    select: { issuedAt: true, note: true, requestLine: { select: { employeeKey: true, employmentGroup: true } } },
  });
  const latest = new Map<string, { at: Date; more: boolean; group: string | null }>();
  for (const r of rows) {
    const k = r.requestLine.employeeKey.slice(3);
    const more = /CẦN BỔ SUNG/.test(r.note ?? "");
    const cur = latest.get(k);
    if (!cur || r.issuedAt > cur.at) latest.set(k, { at: r.issuedAt, more, group: r.requestLine.employmentGroup });
    else if (r.issuedAt.getTime() === cur.at.getTime() && more) cur.more = true;
  }
  return latest;
}

/** Mã Workday của người có dòng cấp CHÍNH THỨC trong file HC, cấp trong khoảng [from, to]. */
async function fileOfficialIds(from: Date, to: Date): Promise<string[]> {
  const rows = await prisma.uniformRequestLine.findMany({
    where: {
      employmentGroup: "CHINH_THUC",
      employeeKey: { startsWith: "PA:" },
      uniformRequest: { source: "LEGACY_IMPORT", createdAt: { gte: from, lte: to } },
    },
    select: { employeeKey: true },
    distinct: ["employeeKey"],
  });
  return rows.map((r) => r.employeeKey.slice(3));
}

// ─── Phạm vi thư ký ──────────────────────────────────────────────────────────

/** Phạm vi nhìn nhân viên của một thư ký từ các dòng scope thô (PROJECT mở thành đơn vị). */
export async function secretaryScopeFilter(rows: { scopeType: string; scopeValue: string }[]): Promise<EmployeeScopeFilter> {
  return resolveEmployeeScope({ userId: "", coreRole: "", uniformRoles: [], scopes: await expandProjectScopes(rows) });
}

/** Hợp phạm vi của MỌI thư ký — người nằm trong đây đã có thư ký nhắc / tạo yêu cầu. */
export async function coveredBySecretaries(): Promise<EmployeeScopeFilter> {
  const rows = await prisma.uniformSecretaryScope.findMany({
    where: { scopeType: { not: "AUTO_OFF" }, user: { uniformRoles: { some: { role: "SECRETARY" } } } },
    select: { scopeType: true, scopeValue: true },
  });
  return secretaryScopeFilter(rows);
}

/**
 * Người MỚI VÀO LÀM chưa thư ký nào phụ trách (Thy 08/10/2026): khối văn phòng — file HC cho thấy HC tự
 * cấp thẳng (115/126 đợt VP không có tên thư ký) — và công trường chưa có thư ký. Trước đây không ai được nhắc.
 */
function mergeScopes(a: EmployeeScopeFilter, b: EmployeeScopeFilter): EmployeeScopeFilter {
  return { all: a.all || b.all, orgIds: [...new Set([...a.orgIds, ...b.orgIds])], deptNames: [...new Set([...a.deptNames, ...b.deptNames])] };
}

/**
 * Phạm vi Tuyển dụng trong việc CẤP ÁO = không còn (Thy 16/11/2026: Tuyển dụng báo không nhận việc cấp đồng phục,
 * mọi việc giao thư ký phòng ban; phòng ban chưa có thư ký ⇒ báo HC gán). Trả null ⇒ Tuyển dụng không nhận mail
 * người mới / nhắc tạo yêu cầu / mail tuần, và người mới khối VP chưa có thư ký được đẩy sang HC.
 * Vai trò Tuyển dụng vẫn còn để XEM (read-only). Trước đây: phạm vi = mọi đơn vị khối văn phòng.
 */
export async function coveredByRecruiters(): Promise<EmployeeScopeFilter | null> {
  return null;
}

export async function listUncoveredNewHires(opts: Omit<TopupOptions, "scope" | "stage" | "excludeScope"> = {}): Promise<TopupCandidate[]> {
  const excludeScope = await coveredBySecretaries();
  // 12/10/2026: người mới khối VP do Tuyển dụng lo ⇒ không đẩy sang HC. Từ 16/11/2026 coveredByRecruiters() = null.
  const recruiters = await coveredByRecruiters();
  const probationExclude = recruiters
    ? { all: excludeScope.all, orgIds: [...new Set([...excludeScope.orgIds, ...recruiters.orgIds])], deptNames: excludeScope.deptNames }
    : excludeScope;
  const [probation, official] = await Promise.all([
    listTopupCandidates({ ...opts, stage: "PROBATION", excludeScope: probationExclude }),
    // Chính thức: chỉ người file HC ghi "cần bổ sung" (09/10/2026) — HC xử lý vì không có thư ký.
    listTopupCandidates({ ...opts, stage: "OFFICIAL", excludeScope }).then((l) => l.filter((c) => c.fileNeedsMore)),
  ]);
  const list = [...probation, ...official];
  const days = newHireCheckDays();
  return list.map((c) => ({ ...c, needsCheck: !c.fileNeedsMore && (c.daysSincePassed ?? 0) > days }));
}

// ─── Gom theo thư ký để gửi email ────────────────────────────────────────────

export interface SecretaryDigest {
  userId: string;
  name: string;
  email: string;
  /** Vừa lên chính thức — cấp bù. */
  candidates: TopupCandidate[];
  /** Mới vào làm — chưa nhận (đủ) đồ thử việc. */
  newHires: TopupCandidate[];
}

/**
 * Gom danh sách theo TỪNG thư ký, mỗi người chỉ thấy phạm vi của mình (BR-01).
 *
 * Gửi gom một email cho mỗi thư ký thay vì bắn từng nhân viên: một công trường
 * vừa có 20 người lên chính thức thì 20 email rời sẽ bị bỏ qua hết.
 */
export async function buildSecretaryDigests(opts: TopupOptions = {}): Promise<SecretaryDigest[]> {
  const assignments = await prisma.uniformRoleAssignment.findMany({
    where: { role: { in: ["SECRETARY", "RECRUITER"] } },
    select: { userId: true, role: true },
  });
  if (assignments.length === 0) return [];
  // Tuyển dụng (12/10/2026): phạm vi tự động = khối văn phòng, chỉ nhận phần NGƯỜI MỚI (thử việc).
  const recruiterOnly = new Set(
    assignments.filter((a) => a.role === "RECRUITER" && !assignments.some((b) => b.userId === a.userId && b.role === "SECRETARY")).map((a) => a.userId),
  );
  const officeScope = recruiterOnly.size ? await coveredByRecruiters() : null;
  const recruiterToo = new Set(assignments.filter((a) => a.role === "RECRUITER" && !recruiterOnly.has(a.userId)).map((a) => a.userId));
  const officeAll = recruiterToo.size ? await coveredByRecruiters() : null;

  const userIds = [...new Set(assignments.map((a) => a.userId))];
  const [users, scopes] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } }),
    prisma.uniformSecretaryScope.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, scopeType: true, scopeValue: true },
    }),
  ]);

  const byUser = new Map<string, { scopeType: string; scopeValue: string }[]>();
  for (const scope of scopes) {
    const list = byUser.get(scope.userId) ?? [];
    list.push({ scopeType: scope.scopeType, scopeValue: scope.scopeValue });
    byUser.set(scope.userId, list);
  }

  const digests: SecretaryDigest[] = [];
  for (const user of users) {
    if (!user.email) continue;
    if (recruiterOnly.has(user.id)) {
      if (!officeScope) continue;
      try {
        const newHires = await listTopupCandidates({ ...opts, scope: officeScope, stage: "PROBATION" });
        if (newHires.length > 0) digests.push({ userId: user.id, name: user.name, email: user.email, candidates: [], newHires });
      } catch (err) {
        logger.error({ err: err instanceof Error ? err.message : String(err), userId: user.id }, "[Uniform] không dựng được danh sách người mới cho Tuyển dụng");
      }
      continue;
    }
    const userScopes = byUser.get(user.id) ?? [];
    // Thư ký chưa được gán phạm vi thì KHÔNG thấy ai — mặc định đóng, giống
    // resolveEmployeeScope. Gửi email rỗng cho họ chỉ gây nhiễu.
    if (userScopes.length === 0) continue;

    // Phạm vi "cả dự án / cụm" (PROJECT) phải mở ra thành các đơn vị — trước 08/10/2026 bị bỏ qua
    // ⇒ thư ký tự gán theo Workday (toàn PROJECT) không bao giờ nhận email này.
    const scope = await secretaryScopeFilter(userScopes);

    try {
      const [candidates, newHires] = await Promise.all([
        listTopupCandidates({ ...opts, scope, stage: "OFFICIAL" }),
        // Kiêm Tuyển dụng (30/10/2026): người mới khối VP cũng vào phần thử việc.
        listTopupCandidates({ ...opts, scope: recruiterToo.has(user.id) && officeAll ? mergeScopes(scope, officeAll) : scope, stage: "PROBATION" }),
      ]);
      if (candidates.length > 0 || newHires.length > 0) {
        digests.push({ userId: user.id, name: user.name, email: user.email, candidates, newHires });
      }
    } catch (err) {
      logger.error(
        { err: err instanceof Error ? err.message : String(err), userId: user.id },
        "[Uniform] không dựng được danh sách cấp tiếp cho thư ký",
      );
    }
  }
  return digests;
}
