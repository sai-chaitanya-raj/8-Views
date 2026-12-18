ALTER TABLE "activity_logs" DROP CONSTRAINT IF EXISTS "fk_activity_logs_agency";
ALTER TABLE "activity_logs" ADD CONSTRAINT "fk_activity_logs_agency" FOREIGN KEY ("agency_id") REFERENCES "agencies"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "activity_logs" DROP CONSTRAINT IF EXISTS "fk_activity_logs_client";
ALTER TABLE "activity_logs" ADD CONSTRAINT "fk_activity_logs_client" FOREIGN KEY ("client_id", "agency_id") REFERENCES "clients"("id", "agency_id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "activity_logs" DROP CONSTRAINT IF EXISTS "fk_activity_logs_actor";
ALTER TABLE "activity_logs" ADD CONSTRAINT "fk_activity_logs_actor" FOREIGN KEY ("actor_id", "agency_id") REFERENCES "users"("id", "agency_id") ON DELETE SET NULL ON UPDATE NO ACTION;
