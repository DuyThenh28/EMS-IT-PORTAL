-- Chiến dịch đồng phục: địa chỉ giao nhận tách ô — người nhận, SĐT, tỉnh/thành, phường/xã, số nhà/đường (Thy 10/11/2026)

ALTER TABLE "uniform_campaign_units" ADD COLUMN "deliveryName" TEXT,
ADD COLUMN "deliveryPhone" TEXT,
ADD COLUMN "deliveryProvince" TEXT,
ADD COLUMN "deliveryWard" TEXT,
ADD COLUMN "deliveryStreet" TEXT;
