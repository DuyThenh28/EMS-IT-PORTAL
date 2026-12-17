/**
 * Ghi file .xlsx gọn nhẹ bằng jszip — không kéo thư viện Excel nặng vào.
 * Chuỗi ghi inline (không dùng sharedStrings) nên file nhỏ và dễ kiểm.
 *
 * ── Định dạng theo KIỂU DÒNG (30/09/2026 — "kẻ bảng, tiêu đề cho đẹp") ─────
 * Nơi xuất file chỉ nói mỗi dòng LÀ GÌ, còn trông ra sao do file này quyết định
 * — mọi báo cáo cùng một kiểu, không mỗi file tự chọn màu:
 *   title   tiêu đề lớn, chữ xanh đậm, gộp ô ngang bằng chiều rộng bảng
 *   meta    dòng thông tin "Nhãn | Giá trị" (kỳ, ngày xuất, số phiếu…)
 *   header  dòng tiêu đề cột: nền xanh navy, chữ trắng, kẻ ô, xuống dòng được
 *   data    dòng dữ liệu kẻ ô; số có dấu phân cách, số âm tô đỏ
 *   group   dòng nhóm (vd. loại áo, bên dưới là từng size) — nền xám nhạt, đậm
 *   total   dòng tổng — đậm, nền xám, kẻ trên đậm
 *   section tiêu đề một khối nhỏ trong sheet (vd. "THEO ĐƠN VỊ")
 *   note    ghi chú nghiêng, chữ xám
 *   logo    dòng đặt logo Coteccons (ô trống, cao hơn — ảnh neo ở cột A)
 * Dòng tiêu đề cột đầu tiên được CỐ ĐỊNH khi cuộn; sheet có `autoFilter` thì bật
 * bộ lọc trên bảng đó. Trang in: ngang, vừa chiều rộng một trang.
 */
import JSZip from "jszip";
import { BRAND_LOGO_PNG_BASE64, BRAND_LOGO_SIZE } from "./brand-logo";

export type Cell = string | number | null | undefined;
export type RowKind = "title" | "meta" | "header" | "data" | "group" | "total" | "section" | "note" | "logo" | "grand" | "subtotal" | "point";
export interface SheetRow {
  cells: Cell[];
  kind?: RowKind;
  /** Thụt ô đầu tiên (vd. dòng size nằm dưới dòng loại áo). */
  indent?: boolean;
  /** Cũ — tương đương kind "group". Chỗ gọi mới dùng `kind`. */
  bold?: boolean;
  /**
   * Gộp ô bắt đầu từ dòng này (20/10/2026 — tiêu đề cột 2 tầng "Thun nam" trên "Size | SL"):
   * col = cột bắt đầu (0-based), span = số cột (mặc định 1), down = số dòng (mặc định 1).
   */
  merges?: { col: number; span?: number; down?: number }[];
  /**
   * Kiểu RIÊNG từng ô (ghi đè `kind` của dòng) — đặt hai bảng cạnh nhau trên cùng các dòng
   * (Tổng hợp: bảng Site | bảng BO, 20/10/2026). "blank" = ô trống không kẻ (cột ngăn, bảng đã hết).
   */
  cellKinds?: (RowKind | "blank" | null | undefined)[];
}

export interface Sheet {
  name: string;
  rows: SheetRow[];
  colWidths?: number[];
  /** Bật bộ lọc trên bảng bắt đầu từ dòng tiêu đề cột ĐẦU TIÊN. */
  autoFilter?: boolean;
  /** Không cố định dòng tiêu đề (vd. sheet hướng dẫn, sheet nhiều bảng nhỏ). */
  noFreeze?: boolean;
  /**
   * Dòng "meta" (Nhãn | Giá trị): nhãn gộp bao nhiêu cột đầu — dùng khi cột A hẹp
   * (vd. cột STT của phiếu kho) để nhãn không bị cắt. Giá trị đặt ngay sau.
   */
  metaSpan?: number;
  /** Cột (0-based) căn GIỮA ở dòng dữ liệu / tổng — vd cột Size | SL của từng món (20/10/2026). */
  centerCols?: number[];
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function colName(i: number): string {
  let n = i + 1;
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Một sheet — giữ cho chỗ gọi cũ. */
export function buildXlsx(sheetName: string, rows: SheetRow[], colWidths: number[] = []): Promise<Buffer> {
  return buildXlsxBook([{ name: sheetName, rows, colWidths }]);
}

// Chỉ số trong <cellXfs> — xem STYLES_XML bên dưới, giữ đúng thứ tự.
const XF = {
  default: 0,
  bold: 1,
  title: 2,
  metaLabel: 3,
  metaValue: 4,
  header: 5,
  dataText: 6,
  dataNum: 7,
  groupText: 8,
  groupNum: 9,
  totalText: 10,
  totalNum: 11,
  note: 12,
  dataIndent: 13,
  section: 14,
  dataTextCenter: 15,
  dataNumCenter: 16,
  totalTextCenter: 17,
  totalNumCenter: 18,
  grandText: 19,
  grandNum: 20,
  subtotalText: 21,
  subtotalNum: 22,
  pointText: 23,
  pointNum: 24,
} as const;

function styleOf(kind: RowKind, isNum: boolean, col: number, indent: boolean, center = false): number {
  if (kind === "subtotal") return isNum ? XF.subtotalNum : XF.subtotalText;
  if (kind === "point") return isNum ? XF.pointNum : XF.pointText;
  if (center && (kind === "data" || kind === "group")) return isNum ? XF.dataNumCenter : XF.dataTextCenter;
  if (center && kind === "total") return isNum ? XF.totalNumCenter : XF.totalTextCenter;
  switch (kind) {
    case "title": return XF.title;
    case "meta": return col === 0 ? XF.metaLabel : XF.metaValue;
    case "header": return XF.header;
    case "group": return isNum ? XF.groupNum : XF.groupText;
    case "total": return isNum ? XF.totalNum : XF.totalText;
    case "grand": return isNum ? XF.grandNum : XF.grandText;
    case "section": return XF.section;
    case "note": return XF.note;
    default: return isNum ? XF.dataNum : col === 0 && indent ? XF.dataIndent : XF.dataText;
  }
}

/** Bảng kẻ ô trải đủ bề ngang: ô trống trong dòng bảng vẫn phải có viền. */
const TABLE_KINDS = new Set<RowKind>(["header", "data", "group", "total", "grand", "subtotal", "point"]);

function sheetXml(sheet: Sheet): { xml: string; filterRef: string | null; printTitles: [number, number] | null; logoRows: number[] } {
  const rows = sheet.rows;
  const colWidths = sheet.colWidths ?? [];
  const kindOf = (row: SheetRow): RowKind | "blank" =>
    row.kind === "logo" ? "logo" : row.cells.length === 0 ? "blank" : row.kind ?? (row.bold ? "group" : "data");
  const metaSpan = Math.max(1, sheet.metaSpan ?? 1);
  const centerCols = new Set(sheet.centerCols ?? []);

  // Chiều rộng bảng = số cột của dòng tiêu đề cột dài nhất (tiêu đề lớn gộp ngang bằng đó).
  const headerIdx = rows.findIndex((r) => kindOf(r) === "header");
  // Tiêu đề cột nhiều tầng = các dòng header liền nhau — cố định / lọc / in lặp tới hết tầng cuối.
  let headerEnd = headerIdx;
  while (headerEnd >= 0 && headerEnd + 1 < rows.length && kindOf(rows[headerEnd + 1]) === "header") headerEnd++;
  const isTable = (k: RowKind | "blank"): k is RowKind => k !== "blank" && TABLE_KINDS.has(k);
  const logoRows: number[] = [];
  const tableWidth = Math.max(1, ...rows.filter((r) => isTable(kindOf(r))).map((r) => r.cells.length), colWidths.length ? 2 : 1);

  // Mỗi khối bảng (liên tiếp các dòng header/data/group/total) kẻ ô theo bề ngang của dòng header gần nhất.
  let blockWidth = tableWidth;
  const merges: string[] = [];
  const sheetRows = rows
    .map((row, r) => {
      const kind0 = kindOf(row);
      if (kind0 === "blank") return `<row r="${r + 1}"/>`;
      if (kind0 === "logo") {
        logoRows.push(r);
        return `<row r="${r + 1}" ht="40" customHeight="1"/>`;
      }
      const kind = kind0;
      if (kind === "header") blockWidth = row.cells.length;
      // Meta: nhãn chiếm metaSpan cột đầu (gộp ô), giá trị dời ra sau.
      const src = kind === "meta" && metaSpan > 1 ? [row.cells[0], ...new Array(metaSpan - 1).fill(""), ...row.cells.slice(1)] : row.cells;
      if (kind === "meta" && metaSpan > 1) merges.push(`A${r + 1}:${colName(metaSpan - 1)}${r + 1}`);
      const width = isTable(kind) ? Math.max(blockWidth, src.length) : src.length;
      const cells: string[] = [];
      for (let c = 0; c < width; c++) {
        const v = src[c];
        const ref = `${colName(c)}${r + 1}`;
        const isNum = typeof v === "number";
        const own = row.cellKinds?.[c];
        if (own === "blank") continue;
        const cellKind = own ?? kind;
        const s = styleOf(cellKind, isNum, c, !!row.indent, centerCols.has(c));
        if (v === null || v === undefined || v === "") {
          if (isTable(cellKind)) cells.push(`<c r="${ref}" s="${s}"/>`);
          continue;
        }
        if (isNum) cells.push(`<c r="${ref}" s="${s}"><v>${v}</v></c>`);
        else cells.push(`<c r="${ref}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`);
      }
      // Chỉ gộp tiêu đề lớn. Ghi chú / tiêu đề khối để TRÀN sang ô trống bên phải —
      // ô gộp không tự giãn dòng nên chữ dài sẽ bị cắt.
      if (kind === "title" && tableWidth > 1) merges.push(`A${r + 1}:${colName(tableWidth - 1)}${r + 1}`);
      for (const m of row.merges ?? []) {
        const span = Math.max(1, m.span ?? 1);
        const down = Math.max(1, m.down ?? 1);
        if (span > 1 || down > 1) merges.push(`${colName(m.col)}${r + 1}:${colName(m.col + span - 1)}${r + down}`);
      }
      const ht = kind === "title" ? ' ht="26" customHeight="1"' : kind === "header" ? ' ht="32" customHeight="1"' : "";
      return `<row r="${r + 1}"${ht}>${cells.join("")}</row>`;
    })
    .join("");

  const cols = colWidths.length
    ? `<cols>${colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`
    : "";

  // Cố định tới hết dòng tiêu đề cột đầu tiên — cuộn xuống vẫn thấy tên cột.
  const freeze = !sheet.noFreeze && headerIdx >= 0
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${headerEnd + 1}" topLeftCell="A${headerEnd + 2}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${headerEnd + 2}" sqref="A${headerEnd + 2}"/></sheetView></sheetViews>`
    : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;

  let autoFilter = "";
  let filterRef: string | null = null;
  if (sheet.autoFilter && headerIdx >= 0) {
    let last = headerEnd;
    while (last + 1 < rows.length && ["data", "group"].includes(kindOf(rows[last + 1]) as string)) last++;
    const lastCol = colName(Math.max(...rows.slice(headerIdx, headerEnd + 1).map((r) => r.cells.length)) - 1);
    filterRef = `$A$${headerEnd + 1}:$${lastCol}$${last + 1}`;
    autoFilter = `<autoFilter ref="A${headerEnd + 1}:${lastCol}${last + 1}"/>`;
  }

  const mergeXml = merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : "";

  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
    + `<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`
    + freeze
    + `<sheetFormatPr defaultRowHeight="16"/>`
    + cols
    + `<sheetData>${sheetRows}</sheetData>`
    + autoFilter
    + mergeXml
    + `<printOptions horizontalCentered="1"/>`
    + `<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>`
    + `<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>`
    + (logoRows.length ? `<drawing r:id="rIdLogo"/>` : "")
    + `</worksheet>`;
  // In nhiều trang: lặp lại dòng tiêu đề cột ở đầu mỗi trang (sheet một bảng).
  return { xml, filterRef, printTitles: !sheet.noFreeze && headerIdx >= 0 ? [headerIdx + 1, headerEnd + 1] : null, logoRows };
}

/** Logo cao ~0,42 inch (vừa dòng cao 40pt), giữ đúng tỉ lệ ảnh. EMU: 914400 / inch. */
function logoDrawingXml(rows: number[]): string {
  const cy = Math.round(0.42 * 914400);
  const cx = Math.round((cy * BRAND_LOGO_SIZE.width) / BRAND_LOGO_SIZE.height);
  const anchors = rows
    .map((r, k) => `<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${r}</xdr:row><xdr:rowOff>38100</xdr:rowOff></xdr:from><xdr:ext cx="${cx}" cy="${cy}"/>`
      + `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${k + 2}" name="Logo Coteccons" descr="Coteccons — Building Futures"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>`
      + `<xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>`
      + `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anchors}</xdr:wsDr>`;
}

const NAVY = "FF16315E";
const BORDER = "FFCBD5E1";
const thin = `<left style="thin"><color rgb="${BORDER}"/></left><right style="thin"><color rgb="${BORDER}"/></right><top style="thin"><color rgb="${BORDER}"/></top><bottom style="thin"><color rgb="${BORDER}"/></bottom><diagonal/>`;

// Thứ tự <xf> PHẢI khớp bảng XF ở trên.
const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0;[Red]\\-#,##0;0"/></numFmts>
<fonts count="8">
<font><sz val="11"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><name val="Calibri"/></font>
<font><b/><sz val="15"/><color rgb="${NAVY}"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><i/><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/></font>
<font><sz val="11"/><color rgb="FF6B7280"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="${NAVY}"/><name val="Calibri"/></font>
<font><b/><sz val="12"/><color rgb="${NAVY}"/><name val="Calibri"/></font>
</fonts>
<fills count="8">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="${NAVY}"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F7"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFDE68A"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFBFDBFE"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="3">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border>${thin}</border>
<border><left style="thin"><color rgb="${BORDER}"/></left><right style="thin"><color rgb="${BORDER}"/></right><top style="medium"><color rgb="${NAVY}"/></top><bottom style="thin"><color rgb="${BORDER}"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="25">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="164" fontId="1" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="164" fontId="1" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment indent="2" vertical="center"/></xf>
<xf numFmtId="0" fontId="6" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="bottom"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="1" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="7" fillId="5" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="164" fontId="7" fillId="5" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="6" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="164" fontId="6" fillId="6" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="6" fillId="7" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="6" fillId="7" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/** Nhiều sheet trong một file (VD báo cáo: Tổng hợp + Chi tiết). */
export async function buildXlsxBook(sheets: Sheet[]): Promise<Buffer> {
  const zip = new JSZip();
  const built = sheets.map((sh) => sheetXml(sh));
  const sheetName = (sh: Sheet) => esc(sh.name.slice(0, 31));
  // Vùng lọc phải khai tên _FilterDatabase ở workbook, không thì Excel báo "sửa file".
  const quoted = (i: number) => `'${sheetName(sheets[i]).replace(/'/g, "''")}'`;
  const defined = built
    .map((b, i) =>
      (b.filterRef ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${quoted(i)}!${b.filterRef}</definedName>` : "")
      + (b.printTitles ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${quoted(i)}!$${b.printTitles[0]}:$${b.printTitles[1]}</definedName>` : ""))
    .join("");
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
<Default Extension="png" ContentType="image/png"/>
${built.map((b, i) => (b.logoRows.length ? `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>` : "")).join("")}
</Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
  );
  zip.file(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>${sheets.map((sh, i) => `<sheet name="${sheetName(sh)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>
${defined ? `<definedNames>${defined}</definedNames>` : ""}
</workbook>`,
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}
<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
  );
  zip.file("xl/styles.xml", STYLES_XML);

  // Logo: một ảnh dùng chung, mỗi sheet có dòng logo một drawing neo vào dòng đó.
  const withLogo = built.map((b, i) => ({ b, i })).filter((x) => x.b.logoRows.length > 0);
  if (withLogo.length) zip.file("xl/media/logo.png", Buffer.from(BRAND_LOGO_PNG_BASE64, "base64"));
  for (const { b, i } of withLogo) {
    const n = i + 1;
    zip.file(`xl/worksheets/_rels/sheet${n}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${n}.xml"/></Relationships>`);
    zip.file(`xl/drawings/_rels/drawing${n}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.png"/></Relationships>`);
    zip.file(`xl/drawings/drawing${n}.xml`, logoDrawingXml(b.logoRows));
  }
  built.forEach((b, i) => zip.file(`xl/worksheets/sheet${i + 1}.xml`, b.xml));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

// ─── Đọc ─────────────────────────────────────────────────────────────────────

const unesc = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

function colIndex(ref: string): number {
  const letters = ref.replace(/\d+/g, "");
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/**
 * Đọc sheet (mặc định sheet đầu) thành mảng dòng × ô (chuỗi đã cắt khoảng trắng).
 * Đủ cho file mẫu do chính hệ thống xuất ra hoặc HC sửa lại trong Excel: chuỗi dùng
 * chung (sharedStrings), chuỗi inline, số. Không đọc công thức — lấy giá trị đã tính.
 */
export async function readXlsxSheet(buf: Buffer, sheetName?: string): Promise<{ sheet: string; rows: string[][] }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buf);
  } catch {
    throw new Error("File không phải Excel .xlsx hợp lệ");
  }
  const workbook = await zip.file("xl/workbook.xml")?.async("string");
  if (!workbook) throw new Error("File không phải Excel .xlsx hợp lệ");
  const sheets = [...workbook.matchAll(/<sheet\b[^>]*name="([^"]*)"[^>]*r:id="([^"]*)"/g)].map((m) => ({ name: unesc(m[1]), rid: m[2] }));
  const rels = (await zip.file("xl/_rels/workbook.xml.rels")?.async("string")) ?? "";
  const target = (rid: string) => rels.match(new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"`))?.[1] ?? rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${rid}"`))?.[1];
  const chosen = (sheetName && sheets.find((s) => s.name.trim().toLowerCase() === sheetName.toLowerCase())) || sheets[0];
  if (!chosen) throw new Error("File Excel không có sheet nào");
  const path = (target(chosen.rid) ?? "worksheets/sheet1.xml").replace(/^\/?(xl\/)?/, "xl/");
  const xml = await zip.file(path)?.async("string");
  if (!xml) throw new Error(`Không đọc được sheet "${chosen.name}"`);

  const sst = await zip.file("xl/sharedStrings.xml")?.async("string");
  const shared = sst
    ? [...sst.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unesc([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")))
    : [];

  const rows: string[][] = [];
  for (const rm of xml.matchAll(/<row\b[^>]*?(?:r="(\d+)")?[^>]*>([\s\S]*?)<\/row>/g)) {
    const r = rm[1] ? Number(rm[1]) - 1 : rows.length;
    const row: string[] = [];
    for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1];
      const ref = attrs.match(/r="([A-Z]+\d+)"/)?.[1];
      const type = attrs.match(/t="([^"]+)"/)?.[1];
      const body = cm[2] ?? "";
      let value = "";
      if (type === "s") value = shared[Number(body.match(/<v>([^<]*)<\/v>/)?.[1] ?? -1)] ?? "";
      else if (type === "inlineStr") value = unesc([...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(""));
      else value = unesc(body.match(/<v>([^<]*)<\/v>/)?.[1] ?? "");
      row[ref ? colIndex(ref) : row.length] = value.trim();
    }
    rows[r] = Array.from(row, (v) => v ?? "");
  }
  return { sheet: chosen.name, rows: Array.from(rows, (r) => r ?? []) };
}
