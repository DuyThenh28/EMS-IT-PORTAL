UPDATE "Request" SET "catalogItemId" = NULL;
TRUNCATE TABLE service_catalog_items CASCADE;
