-- CreateTable
CREATE TABLE IF NOT EXISTS "_RequestStepAssignees" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "_RequestStepAssignees_AB_unique" ON "_RequestStepAssignees"("A", "B");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "_RequestStepAssignees_B_index" ON "_RequestStepAssignees"("B");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = '_RequestStepAssignees_A_fkey'
    ) THEN
        ALTER TABLE "_RequestStepAssignees" ADD CONSTRAINT "_RequestStepAssignees_A_fkey" FOREIGN KEY ("A") REFERENCES "request_steps"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = '_RequestStepAssignees_B_fkey'
    ) THEN
        ALTER TABLE "_RequestStepAssignees" ADD CONSTRAINT "_RequestStepAssignees_B_fkey" FOREIGN KEY ("B") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- Populate existing assigneeId into _RequestStepAssignees
INSERT INTO "_RequestStepAssignees" ("A", "B")
SELECT "id", "assigneeId" FROM "request_steps" WHERE "assigneeId" IS NOT NULL
ON CONFLICT DO NOTHING;
