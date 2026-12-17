-- Bot integration: Teams + Zalo inbound events, identity binding, tokens, and reply outbox.

ALTER TABLE "Request" ADD COLUMN "botInboundEventId" TEXT;

CREATE TABLE "BotIdentityMapping" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "displayName" TEXT,
    "verifiedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BotIdentityMapping_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BotInboundEvent" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "externalEventId" TEXT NOT NULL,
    "messageHash" VARCHAR(64) NOT NULL,
    "senderId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "processingStartedAt" TIMESTAMP(3),
    "processorId" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" VARCHAR(500),
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BotInboundEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BotBindPending" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastAttemptAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BotBindPending_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BotChannelToken" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "refreshToken" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "refreshExpiresAt" TIMESTAMP(3),
    "keyVersion" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BotChannelToken_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BotSideEffect" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "requestId" TEXT,
    "channel" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "processorId" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "lastAttemptAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "lastError" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BotSideEffect_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Request_botInboundEventId_key" ON "Request"("botInboundEventId");
CREATE UNIQUE INDEX "BotIdentityMapping_channel_externalId_key" ON "BotIdentityMapping"("channel", "externalId");
CREATE UNIQUE INDEX "BotInboundEvent_channel_externalEventId_key" ON "BotInboundEvent"("channel", "externalEventId");
CREATE INDEX "BotInboundEvent_channel_senderId_messageHash_receivedAt_idx" ON "BotInboundEvent"("channel", "senderId", "messageHash", "receivedAt");
CREATE INDEX "BotInboundEvent_status_leaseUntil_idx" ON "BotInboundEvent"("status", "leaseUntil");
CREATE UNIQUE INDEX "BotBindPending_channel_externalId_key" ON "BotBindPending"("channel", "externalId");
CREATE UNIQUE INDEX "BotChannelToken_channel_key" ON "BotChannelToken"("channel");
CREATE UNIQUE INDEX "BotSideEffect_idempotencyKey_key" ON "BotSideEffect"("idempotencyKey");
CREATE INDEX "BotSideEffect_status_createdAt_idx" ON "BotSideEffect"("status", "createdAt");
CREATE INDEX "BotSideEffect_status_leaseUntil_idx" ON "BotSideEffect"("status", "leaseUntil");

ALTER TABLE "Request" ADD CONSTRAINT "Request_botInboundEventId_fkey" FOREIGN KEY ("botInboundEventId") REFERENCES "BotInboundEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BotIdentityMapping" ADD CONSTRAINT "BotIdentityMapping_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BotBindPending" ADD CONSTRAINT "BotBindPending_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BotSideEffect" ADD CONSTRAINT "BotSideEffect_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE SET NULL ON UPDATE CASCADE;
