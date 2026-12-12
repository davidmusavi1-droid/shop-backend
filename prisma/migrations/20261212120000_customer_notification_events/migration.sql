BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE "RefundConfirmation" (
  "orderId" TEXT PRIMARY KEY REFERENCES "Order"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "paymentId" TEXT NOT NULL UNIQUE REFERENCES "Payment"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  "bankReference" TEXT NOT NULL UNIQUE CHECK ("bankReference" ~ '^[0-9]{8,40}$'),
  "confirmedBy" TEXT NOT NULL CHECK ("confirmedBy" ~ '^[A-Za-z0-9_-]{43}$'),
  "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE FUNCTION motif_enqueue_customer_event(target_order TEXT, event_kind TEXT) RETURNS void LANGUAGE plpgsql AS $$
DECLARE recipient TEXT;
BEGIN
  SELECT COALESCE(o."accountPhone", c.phone) INTO recipient
    FROM "Order" o LEFT JOIN "CheckoutReservation" c ON c."orderId" = o.id
    WHERE o.id = target_order AND o."publicNumber" ~ '^MTF[0-9]{8}$';
  IF recipient ~ '^09[0-9]{9}$'
     AND EXISTS (SELECT 1 FROM "OrderInvoice" WHERE "orderId" = target_order) THEN
    INSERT INTO "CustomerNotification"(id,"orderId",phone,kind)
      VALUES(target_order || ':' || event_kind,target_order,recipient,event_kind) ON CONFLICT DO NOTHING;
  END IF;
END $$;

CREATE FUNCTION motif_customer_order_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  IF NEW.status = 'SHIPPED' AND NEW."dispatchMethod" IN ('POST_PISHTAZ','COORDINATED_COURIER')
     AND length(trim(COALESCE(NEW.carrier,''))) > 0
     AND length(trim(COALESCE(NEW."shipmentTrackingCode",''))) >= 4
     AND NOT EXISTS (SELECT 1 FROM "RefundConfirmation" WHERE "orderId" = NEW.id)
     AND EXISTS (SELECT 1 FROM "Payment" WHERE "orderId" = NEW.id AND "isSuccessful" IS TRUE AND amount = NEW."totalPrice") THEN
    PERFORM motif_enqueue_customer_event(NEW.id,'SHIPPED');
  ELSIF NEW.status = 'CANCELED'
     AND NOT EXISTS (SELECT 1 FROM "Payment" WHERE "orderId" = NEW.id AND "isSuccessful" IS TRUE)
     AND NOT EXISTS (SELECT 1 FROM "CardTransfer" c JOIN "Payment" p ON p.id = c."paymentId" WHERE p."orderId" = NEW.id) THEN
    -- Receipt rejection cancels first, then records review. Its own trigger sends
    -- the rejection message; never also enqueue a cancellation for that order.
    PERFORM motif_enqueue_customer_event(NEW.id,'CANCELLED');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER motif_customer_order_event AFTER UPDATE OF status ON "Order"
  FOR EACH ROW EXECUTE FUNCTION motif_customer_order_event();

CREATE FUNCTION motif_customer_receipt_rejected() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_order TEXT;
BEGIN
  IF OLD."reviewedAt" IS NULL AND NEW."reviewedAt" IS NOT NULL AND NEW.rejected IS TRUE THEN
    SELECT p."orderId" INTO target_order FROM "Payment" p JOIN "Order" o ON o.id = p."orderId"
      WHERE p.id = NEW."paymentId" AND p."isSuccessful" IS FALSE
        AND p.amount = o."totalPrice" AND o.status = 'CANCELED';
    IF target_order IS NOT NULL THEN PERFORM motif_enqueue_customer_event(target_order,'RECEIPT_REJECTED'); END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER motif_customer_receipt_rejected AFTER UPDATE ON "CardTransfer"
  FOR EACH ROW EXECUTE FUNCTION motif_customer_receipt_rejected();

CREATE FUNCTION motif_validate_refund_confirmation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Refund confirmation is immutable'; END IF;
  IF NOT EXISTS (SELECT 1 FROM "Payment" p JOIN "Order" o ON o.id = p."orderId"
      WHERE p.id = NEW."paymentId" AND p."orderId" = NEW."orderId"
        AND p."isSuccessful" IS TRUE AND p.amount = NEW.amount AND o."totalPrice" = NEW.amount) THEN
    RAISE EXCEPTION 'Refund requires the same verified full payment';
  END IF;
  NEW."confirmedAt" := CURRENT_TIMESTAMP;
  RETURN NEW;
END $$;
CREATE TRIGGER motif_validate_refund_confirmation BEFORE INSERT OR UPDATE OR DELETE ON "RefundConfirmation"
  FOR EACH ROW EXECUTE FUNCTION motif_validate_refund_confirmation();

CREATE FUNCTION motif_customer_refund_confirmed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "OrderEvent"("orderId",kind,current,actor)
    VALUES(NEW."orderId",'REFUND_CONFIRMED','RETURNED','ADMIN');
  PERFORM motif_enqueue_customer_event(NEW."orderId",'REFUND_CONFIRMED');
  RETURN NEW;
END $$;
CREATE TRIGGER motif_customer_refund_confirmed AFTER INSERT ON "RefundConfirmation"
  FOR EACH ROW EXECUTE FUNCTION motif_customer_refund_confirmed();

-- Also protect a rollback to an older application that cannot read refund records.
CREATE FUNCTION motif_block_refunded_fulfillment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.status IS DISTINCT FROM OLD.status OR NEW."readyAt" IS DISTINCT FROM OLD."readyAt")
     AND NEW.status <> 'CANCELED'
     AND EXISTS (SELECT 1 FROM "RefundConfirmation" WHERE "orderId" = NEW.id) THEN
    RAISE EXCEPTION 'Refunded order cannot advance fulfillment';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER motif_block_refunded_fulfillment BEFORE UPDATE OF status,"readyAt" ON "Order"
  FOR EACH ROW EXECUTE FUNCTION motif_block_refunded_fulfillment();

-- Historical messages and orders are intentionally untouched. No SMS is sent.
COMMIT;
