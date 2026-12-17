-- CreateTable
CREATE TABLE "request_steps" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "assigneeId" TEXT,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "completedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT,

    CONSTRAINT "request_steps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "request_steps_requestId_idx" ON "request_steps"("requestId");

-- CreateIndex
CREATE INDEX "request_steps_assigneeId_idx" ON "request_steps"("assigneeId");

-- AddForeignKey
ALTER TABLE "request_steps" ADD CONSTRAINT "request_steps_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_steps" ADD CONSTRAINT "request_steps_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
