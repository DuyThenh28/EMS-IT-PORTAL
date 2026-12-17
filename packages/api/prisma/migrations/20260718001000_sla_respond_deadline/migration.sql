-- AddColumn slaRespondDeadline and slaRespondBreached to Request
ALTER TABLE "Request" ADD COLUMN "slaRespondDeadline" TIMESTAMP(3);
ALTER TABLE "Request" ADD COLUMN "slaRespondBreached" BOOLEAN NOT NULL DEFAULT false;
