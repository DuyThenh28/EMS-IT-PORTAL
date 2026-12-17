-- Chiến dịch đồng phục: đồng thư ký (thư ký cùng phạm vi gộp một đơn vị) — Thy 04/11/2026

ALTER TABLE "uniform_campaign_units" ADD COLUMN     "coSecretaryIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "coSecretaryEmails" TEXT[] DEFAULT ARRAY[]::TEXT[];
