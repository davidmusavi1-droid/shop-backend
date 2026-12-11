BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "Order" ADD COLUMN "publicNumber" TEXT;
CREATE UNIQUE INDEX "Order_publicNumber_key" ON "Order"("publicNumber");
ALTER TABLE "Order" ADD CONSTRAINT "Order_publicNumber_format"
  CHECK ("publicNumber" IS NULL OR "publicNumber" ~ '^MTF[0-9]{8}$');
-- Monotonic, non-cycling allocation also works for old application writers.
-- Gaps after rolled-back transactions are intentional; numbers are never reused.
CREATE SEQUENCE motif_order_public_number_seq AS BIGINT
  START WITH 10000000 MINVALUE 10000000 MAXVALUE 99999999 NO CYCLE;
CREATE FUNCTION motif_order_public_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."publicNumber" IS NOT NULL
     AND NEW."publicNumber" IS DISTINCT FROM OLD."publicNumber" THEN
    RAISE EXCEPTION 'Public order number is immutable';
  END IF;
  IF NEW."publicNumber" IS NULL THEN
    NEW."publicNumber" := 'MTF' || nextval('motif_order_public_number_seq')::text;
  ELSIF TG_OP = 'INSERT' THEN
    -- Public references must come from this allocator, never client input.
    RAISE EXCEPTION 'Public order number must be allocated by the database';
  ELSIF OLD."publicNumber" IS NULL THEN
    RAISE EXCEPTION 'Use the database allocator for historical order numbers';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER motif_order_public_number
  BEFORE INSERT OR UPDATE OF "publicNumber" ON "Order"
  FOR EACH ROW EXECUTE FUNCTION motif_order_public_number();

-- Preserve existing outbox IDs and states. Do not enqueue historical messages.
CREATE OR REPLACE FUNCTION motif_invoice_notification() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_order TEXT; recipient TEXT; event_kind TEXT;
BEGIN
  IF TG_TABLE_NAME = 'Payment' THEN
    IF NEW."isSuccessful" IS NOT TRUE THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND OLD."isSuccessful" IS TRUE THEN RETURN NEW; END IF;
    target_order := NEW."orderId"; event_kind := 'PAID';
  ELSE
    SELECT "orderId" INTO target_order FROM "Payment" WHERE "id" = NEW."paymentId";
    event_kind := 'AWAITING_REVIEW';
  END IF;
  SELECT COALESCE(o."accountPhone", c.phone) INTO recipient
    FROM "Order" o LEFT JOIN "CheckoutReservation" c ON c."orderId" = o.id
    WHERE o.id = target_order;
  IF recipient ~ '^09[0-9]{9}$'
     AND EXISTS (SELECT 1 FROM "OrderInvoice" WHERE "orderId" = target_order) THEN
    INSERT INTO "CustomerNotification"("id", "orderId", "phone", "kind")
      VALUES (target_order || ':' || event_kind, target_order, recipient, event_kind)
      ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER motif_invoice_paid ON "Payment";
CREATE TRIGGER motif_invoice_paid AFTER INSERT OR UPDATE ON "Payment"
  FOR EACH ROW EXECUTE FUNCTION motif_invoice_notification();
COMMIT;
