-- HC 31/10/2026: "Văn phòng phẩm" gọi là "VPP - Welcome Kit" ở mọi chỗ (tên món chỉ lưu ở uniform_items).
UPDATE "uniform_items" SET "name" = 'VPP - Welcome Kit', "updatedAt" = NOW() WHERE "code" = 'VPP' AND "name" = 'Văn phòng phẩm';
