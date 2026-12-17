DELETE FROM bookings;

CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "bookings" 
ADD CONSTRAINT "bookings_no_overlap" 
EXCLUDE USING gist (
  "roomId" WITH =, 
  tstzrange("startTime", "endTime") WITH &&
) 
WHERE (status IN ('PENDING', 'APPROVED'));
