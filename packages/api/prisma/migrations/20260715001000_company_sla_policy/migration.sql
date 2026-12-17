-- Company-wide default SLA policy. The CHECK keeps this table singleton-like
-- while still letting Prisma use a normal primary key lookup.
CREATE TABLE "company_sla_policies" (
    "id" TEXT NOT NULL DEFAULT 'company',
    "criticalRespondH" INTEGER NOT NULL DEFAULT 4,
    "criticalResolveH" INTEGER NOT NULL DEFAULT 8,
    "highRespondH" INTEGER NOT NULL DEFAULT 8,
    "highResolveH" INTEGER NOT NULL DEFAULT 24,
    "mediumRespondH" INTEGER NOT NULL DEFAULT 24,
    "mediumResolveH" INTEGER NOT NULL DEFAULT 72,
    "lowRespondH" INTEGER NOT NULL DEFAULT 72,
    "lowResolveH" INTEGER NOT NULL DEFAULT 168,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_sla_policies_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "company_sla_policies_singleton" CHECK ("id" = 'company')
);
