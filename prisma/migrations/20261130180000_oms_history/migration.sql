BEGIN;
ALTER TABLE "Order" ADD COLUMN "readyAt" TIMESTAMP(3),
  ADD COLUMN "dispatchMethod" TEXT, ADD COLUMN "carrier" TEXT;

CREATE TABLE "OrderEvent" (
  id SERIAL PRIMARY KEY,
  "orderId" TEXT NOT NULL REFERENCES "Order"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  kind TEXT NOT NULL, previous TEXT, current TEXT NOT NULL, actor TEXT NOT NULL,
  "trackingCode" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "OrderEvent_orderId_id_idx" ON "OrderEvent"("orderId", id);

-- Capture every writer, including checkout expiry, card review and the legacy panel.
CREATE FUNCTION motif_order_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  source TEXT := COALESCE(NULLIF(current_setting('motif.oms_actor', true), ''), 'APPLICATION');
  before_stage TEXT;
  after_stage TEXT;
  event_kind TEXT;
BEGIN
  after_stage := CASE WHEN NEW.status = 'PROCESSING' AND NEW."readyAt" IS NOT NULL
                      THEN 'READY' ELSE NEW.status::text END;
  IF TG_OP = 'INSERT' THEN
    event_kind := 'CREATED';
  ELSE
    before_stage := CASE WHEN OLD.status = 'PROCESSING' AND OLD."readyAt" IS NOT NULL
                         THEN 'READY' ELSE OLD.status::text END;
    IF before_stage <> after_stage THEN
      event_kind := 'STATUS';
    ELSIF (to_jsonb(OLD)->>'shipmentTrackingCode') IS DISTINCT FROM (to_jsonb(NEW)->>'shipmentTrackingCode') THEN
      event_kind := 'TRACKING';
    ELSE
      RETURN NEW;
    END IF;
  END IF;
  INSERT INTO "OrderEvent" ("orderId", kind, previous, current, actor, "trackingCode")
  VALUES (NEW.id, event_kind, before_stage, after_stage, source, (to_jsonb(NEW)->>'shipmentTrackingCode'));
  RETURN NEW;
END;
$$;
CREATE TRIGGER motif_order_history_write AFTER INSERT OR UPDATE
  ON "Order" FOR EACH ROW EXECUTE FUNCTION motif_order_history();
COMMIT;
