CREATE UNIQUE INDEX IF NOT EXISTS "holiday_company_date_unique_idx"
  ON "holidays" ("date")
  WHERE "departmentId" IS NULL;
