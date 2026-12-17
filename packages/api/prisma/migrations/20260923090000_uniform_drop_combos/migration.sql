-- Go han combo khoi module dong phuc (Thy chot 23/09/2026: "xoa han giup toi").
--
-- Combo la "goi dung san, mot cu bam ra nhieu dong" — phim tat nhap lieu tu ban
-- dau. Sau khi man hinh tao yeu cau doi thanh BANG DANG KY tu sinh theo rule
-- (loai ao loc theo gioi tinh, so luong bang dinh muc con lai, so tay/VPP tick
-- san theo khoi), combo khong con viec gi: bang da ra dung bo mon cua tung
-- nguoi roi, them mot danh sach goi nua chi lam thu ky phan van.
--
-- Xoa duoc that vi module chua chay production — khong ban ghi lich su nao tro
-- vao hai bang nay. Khac han cac mon da ngung dung (AOTHUN, GIAYBH...) chi bi
-- tat isActive, vi yeu cau da tao con tro vao chung.
DROP TABLE IF EXISTS "uniform_combo_lines";
DROP TABLE IF EXISTS "uniform_combos";
