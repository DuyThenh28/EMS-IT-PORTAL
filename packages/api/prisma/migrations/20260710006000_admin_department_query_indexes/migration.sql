CREATE INDEX IF NOT EXISTS "asset_orgs_parentId_name_idx"
  ON "asset_orgs" ("parentId", "name");

CREATE INDEX IF NOT EXISTS "asset_employees_orgStructureId_dateQuit_idx"
  ON "asset_employees" ("orgStructureId", "dateQuit");
