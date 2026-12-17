/**
 * Cặp HỒ SƠ TẠM (file Excel HC) → NGƯỜI WORKDAY Thy đã duyệt là một người.
 * db:merge-uniform-ccn-duplicates gộp theo danh sách này; db:import-uniform-legacy đọc lại để nhập lại /
 * nhập bản mới của file HC thì dòng của người đã gộp về thẳng người Workday, không đẻ lại hồ sơ tạm
 * (Thy 31/10/2026: CCN-BFA918C9 bị tạo lại khi nhập file thay bản cũ). Không lưu mã CCN-… làm MSNV cũ.
 *
 * [hồ sơ tạm, mã Workday, nhóm] — Thy duyệt từ 06/10/2026.
 */
export const CCN_PAIRS: [string, string, "A" | "B"][] = [
  ["CCN-5B7119B1", "EE26003567", "A"], // Đõ Minh Tân → Đỗ Minh Tân · Champarama
  ["CCN-79DCA21F", "EE25002288", "A"], // Nguyễn Khăc Huy → Nguyễn Khắc Huy · APEC-CASINO
  ["CCN-679AC5F0", "EE25002331", "A"], // Võ Đình Pháp · APEC
  ["CCN-AD00BE4D", "EE25002330", "A"], // Đặng Võ Đức Vũ · APEC
  ["CCN-B92F978B", "EE26004168", "A"], // Bùi Phì Hùng → Bùi Phi Hùng
  ["CCN-F7BA012C", "EE25002286", "A"], // Lương MỊnh Công → Lương Minh Công
  ["CCN-54D9103F", "EE26003360", "A"], // Ôn Trà My
  ["CCN-14FE6AB2", "EE26004345", "A"], // Vũ Hoàng Nguyệt Minh · CVC
  ["CCN-01EB7A6A", "EE26004355", "A"], // Lê Trung Hiếu · CVC
  ["CCN-542A3C53", "EE26004356", "A"], // Hoàng Minh Tiến Hùng · CVC
  ["CCN-70CC695D", "EE26004354", "A"], // Huỳnh Ngọc Lương Chi · CVC
  ["CCN-5E20F90C", "EE26004236", "A"], // Nguyễn Thị Cẩm Vi · CVC
  ["CCN-00D7D018", "EE26004444", "A"], // Lê Thị Thanh Thỏa · Quản lý ngân sách
  ["CCN-4995CBEE", "EE22000915", "B"], // Lo Văn Huỳnh · Ecopark Vinh PK 7A
  ["CCN-48D45F5E", "EE21000810", "B"], // Trần Thái Hùng · Ecopark Vinh PK 7A
  ["CCN-D4BD9272", "EE15000279", "B"], // Đặng Nhật Trường · Làng Tây MEP
  ["CCN-6ED68A6D", "EE23001264", "B"], // Phạm Huyền Chiêu · Làng Tây MEP
  ["CCN-82D07F1C", "EE22001029", "B"], // Đậu Đức Hải · Văn Lang Skylake
  ["CCN-6AA82309", "EE23001258", "B"], // Lê Phụ Tuấn · A&B Nha Trang
  ["CCN-DBDC0584", "EE26003610", "B"], // Lê Vinh Sang → Lê Vĩnh Sang · GEO
  ["CCN-EDE300E7", "EE26004404", "B"], // Lê Văn Dũng · HSR Hà Nội – Quảng Ninh
  // Thy 08/10/2026 — đối chiếu file HC: tên trùng, ngày vào làm lệch vài tuần, cùng bộ phận ghi khác tên.
  ["CCN-BFA918C9", "EE26004454", "B"], // Nguyễn Lê Thanh Trúc · file: P. CNTT 28/09 · WD: DATA & AI 05/10
  ["CTD-008116", "EE26004224", "B"], // Trần Văn Thắng · file: HSINCHU TAIWAN 15/07 (MSNV 008116) · WD: HSR Hsinchu 01/08
  ["CCN-4021F192", "EE25002713", "B"], // Bùi Văn Hai · file: Giao thầu cơ điện 11/12/2025 · WD: MEP Subcontracting 01/12/2025
  ["CCN-0F4352B6", "EE25001670", "B"], // Phạm Thanh Sang · file: P. Đào tạo & PTTC 19/12/2024 · WD: Human Capital 06/01/2025
  // Thy 31/10/2026 — cùng người đã duyệt ở trên, file UNC mới ghi mã cũ nên lần nhập lại đẻ hồ sơ tạm theo mã.
  ["103206", "EE25002288", "A"], // Nguyễn Khăc Huy (trước là CCN-79DCA21F) · APEC-CASINO
  ["103502", "EE26003567", "A"], // Đõ Minh Tân (trước là CCN-5B7119B1) · Champarama
];
