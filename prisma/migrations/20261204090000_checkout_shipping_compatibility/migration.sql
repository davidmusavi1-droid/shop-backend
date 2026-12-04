-- Bring the separately installed checkout and shipping schema into Prisma history.
-- Existing rows remain in place; duplicate receipt evidence aborts and rolls back.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Based on db/add-guest-checkout.sql.
CREATE TABLE IF NOT EXISTS "ShippingSettings" (
  "id" TEXT PRIMARY KEY,
  "fee" INTEGER NOT NULL CHECK ("fee" >= 0)
);
CREATE TABLE IF NOT EXISTS "CheckoutReservation" (
  "orderId" TEXT PRIMARY KEY REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "requestKey" TEXT NOT NULL UNIQUE,
  "requestHash" TEXT NOT NULL,
  "fullName" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "province" TEXT NOT NULL,
  "city" TEXT NOT NULL,
  "postalCode" TEXT NOT NULL,
  "shippingFee" INTEGER NOT NULL CHECK ("shippingFee" >= 0),
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS "CheckoutReservation_expiresAt_idx" ON "CheckoutReservation"("expiresAt");

-- Based on db/add-card-transfer.sql.
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "shipmentTrackingCode" TEXT;
CREATE TABLE IF NOT EXISTS "CardTransferSettings" (
  "id" TEXT PRIMARY KEY,
  "cardNumber" TEXT NOT NULL,
  "accountHolder" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS "CardTransfer" (
  "paymentId" TEXT PRIMARY KEY REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "receipt" BYTEA NOT NULL,
  "reviewedAt" TIMESTAMP(3),
  "rejected" BOOLEAN NOT NULL DEFAULT false
);

-- Based on db/add-order-tracking.sql.
CREATE TABLE IF NOT EXISTS "OrderTrackingChallenge" (
  "id" TEXT PRIMARY KEY,
  "orderId" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "OrderTrackingChallenge_createdAt_idx" ON "OrderTrackingChallenge"("createdAt");
CREATE INDEX IF NOT EXISTS "OrderTrackingChallenge_phone_createdAt_idx" ON "OrderTrackingChallenge"("phone", "createdAt");

-- Based on db/add-zibal-attempt.sql.
CREATE TABLE IF NOT EXISTS "ZibalAttempt" (
  "paymentId" TEXT PRIMARY KEY REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "trackId" TEXT UNIQUE,
  "state" TEXT NOT NULL DEFAULT 'STARTING' CHECK ("state" IN ('STARTING', 'OPEN', 'VERIFYING', 'REVIEW', 'PAID'))
);
ALTER TABLE "ZibalAttempt" ADD COLUMN IF NOT EXISTS "trackIssuedAt" TIMESTAMP(3);
ALTER TABLE "ZibalAttempt" DROP CONSTRAINT IF EXISTS "ZibalAttempt_state_check";
ALTER TABLE "ZibalAttempt" ADD CONSTRAINT "ZibalAttempt_state_check"
  CHECK ("state" IN ('STARTING', 'OPEN', 'VERIFYING', 'REVIEW', 'PAID', 'EXPIRED'));

-- Based on db/add-zibal-retries.sql.
-- Additive, explicit deployment step. Never run from application startup.
CREATE TABLE IF NOT EXISTS "ZibalRetryGate" (
  "orderId" TEXT PRIMARY KEY REFERENCES "Order"("id"),
  "busyToken" TEXT,
  "blocked" BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS "ZibalPaymentAttempt" (
  "id" TEXT PRIMARY KEY,
  "paymentId" TEXT NOT NULL REFERENCES "Payment"("id"),
  "sequence" INTEGER NOT NULL CHECK ("sequence" BETWEEN 1 AND 3),
  "trackId" TEXT UNIQUE,
  "state" TEXT NOT NULL,
  "issuedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("paymentId", "sequence")
);
CREATE TABLE IF NOT EXISTS "ZibalAttemptEvent" (
  "id" TEXT PRIMARY KEY,
  "attemptId" TEXT NOT NULL REFERENCES "ZibalPaymentAttempt"("id"),
  "operation" TEXT NOT NULL,
  "response" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "ZibalAttemptEvent_attemptId_createdAt_idx"
  ON "ZibalAttemptEvent"("attemptId", "createdAt");
-- A second chargeable attempt is forbidden, including indeterminate requests.
CREATE UNIQUE INDEX IF NOT EXISTS "ZibalPaymentAttempt_one_unresolved"
  ON "ZibalPaymentAttempt"("paymentId")
  WHERE "state" IN ('STARTING','OPEN','UNKNOWN','REVIEW');
-- Audit observations are append-only, including for the application DB owner.
CREATE OR REPLACE FUNCTION motif_zibal_event_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Zibal audit events are append-only'; END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'motif_zibal_event_immutable' AND tgrelid = '"ZibalAttemptEvent"'::regclass) THEN
    CREATE TRIGGER motif_zibal_event_immutable BEFORE UPDATE OR DELETE ON "ZibalAttemptEvent"
      FOR EACH ROW EXECUTE FUNCTION motif_zibal_event_immutable();
  END IF;
END $$;

-- Based on db/add-destination-shipping.sql.
-- Additive only. Review/backup/approval required before production execution.
CREATE TABLE IF NOT EXISTS "ShippingTariff" (
  "id" TEXT PRIMARY KEY, "source" TEXT NOT NULL, "carrier" TEXT NOT NULL,
  "originProvince" TEXT NOT NULL, "originCity" TEXT NOT NULL,
  "validFrom" TIMESTAMP(3) NOT NULL, "validUntil" TIMESTAMP(3) NOT NULL,
  "rules" JSONB NOT NULL CHECK (jsonb_typeof("rules")='array'),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("validUntil" > "validFrom")
);
CREATE TABLE IF NOT EXISTS "ShippingTariffState" (
  "id" TEXT PRIMARY KEY, "activeTariffId" TEXT REFERENCES "ShippingTariff"("id") ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS "OrderShippingSnapshot" (
  "orderId" TEXT PRIMARY KEY REFERENCES "Order"("id") ON DELETE RESTRICT,
  "tariffId" TEXT NOT NULL REFERENCES "ShippingTariff"("id") ON DELETE RESTRICT,
  "fee" INTEGER NOT NULL CHECK ("fee">0), "details" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE OR REPLACE FUNCTION motif_shipping_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Shipping tariff and order quote history is immutable'; END;
$$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='motif_shipping_tariff_immutable' AND tgrelid='"ShippingTariff"'::regclass) THEN
    CREATE TRIGGER motif_shipping_tariff_immutable BEFORE UPDATE OR DELETE ON "ShippingTariff" FOR EACH ROW EXECUTE FUNCTION motif_shipping_immutable();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='motif_shipping_order_immutable' AND tgrelid='"OrderShippingSnapshot"'::regclass) THEN
    CREATE TRIGGER motif_shipping_order_immutable BEFORE UPDATE OR DELETE ON "OrderShippingSnapshot" FOR EACH ROW EXECUTE FUNCTION motif_shipping_immutable();
  END IF;
END $$;

-- Based on db/add-parcel-courier.sql.
-- ADDITIVE; never run by production startup. Requires separate production approval.
CREATE TABLE IF NOT EXISTS "ShippingOperations" (
 "id" TEXT PRIMARY KEY, "settings" JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS "ShippingMeasurement" (
 "variantId" TEXT PRIMARY KEY REFERENCES "Variant"("id") ON DELETE RESTRICT,
 "grams" INTEGER NOT NULL CHECK ("grams">0 AND "grams"<=100000), "approvedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE IF NOT EXISTS "ShippingPackingPlan" (
 "id" TEXT PRIMARY KEY, "items" JSONB NOT NULL,
 "tareGrams" INTEGER NOT NULL CHECK ("tareGrams">0),
 "lengthMm" INTEGER NOT NULL CHECK ("lengthMm">0),
 "widthMm" INTEGER NOT NULL CHECK ("widthMm">0),
 "heightMm" INTEGER NOT NULL CHECK ("heightMm">0),
 "approvedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE IF NOT EXISTS "CourierRequest" (
 "id" TEXT PRIMARY KEY, "requestKey" TEXT NOT NULL UNIQUE, "requestHash" TEXT NOT NULL,
 "tokenHash" TEXT NOT NULL, "clientHash" TEXT NOT NULL, "phoneHash" TEXT NOT NULL, "payload" JSONB NOT NULL,
 "state" TEXT NOT NULL CHECK ("state" IN ('AWAITING_COORDINATION','OFFERED','ACCEPTED')),
 "revision" INTEGER NOT NULL DEFAULT 0, "offer" JSONB,
 "orderId" TEXT UNIQUE REFERENCES "Order"("id") ON DELETE RESTRICT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS "CourierRequest_phoneHash_createdAt_idx" ON "CourierRequest"("phoneHash","createdAt");
CREATE TABLE IF NOT EXISTS "CourierOffer" (
 "requestId" TEXT NOT NULL REFERENCES "CourierRequest"("id") ON DELETE RESTRICT,
 "revision" INTEGER NOT NULL, "details" JSONB NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("requestId","revision")
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='motif_courier_offer_immutable' AND tgrelid='"CourierOffer"'::regclass) THEN
  CREATE TRIGGER motif_courier_offer_immutable BEFORE UPDATE OR DELETE ON "CourierOffer" FOR EACH ROW EXECUTE FUNCTION motif_shipping_immutable();
 END IF;
END $$;

-- Based on db/add-payment-evidence.sql.
-- Manual additive upgrade. Requires owner-approved production rollout.
ALTER TABLE "CardTransfer" ALTER COLUMN "receipt" DROP NOT NULL;
ALTER TABLE "CardTransfer" ADD COLUMN IF NOT EXISTS "bankTrackingCode" TEXT;
ALTER TABLE "CardTransfer" ADD COLUMN IF NOT EXISTS "receiptDigest" TEXT;
-- Backfill historical normalized receipt hashes. Existing duplicates deliberately
-- abort the transaction for human review; never delete or merge payment history.
UPDATE "CardTransfer" SET "receiptDigest"=encode(sha256("receipt"),'hex')
WHERE "receipt" IS NOT NULL AND "receiptDigest" IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "CardTransfer_bankTrackingCode_key" ON "CardTransfer"("bankTrackingCode");
CREATE UNIQUE INDEX IF NOT EXISTS "CardTransfer_receiptDigest_key" ON "CardTransfer"("receiptDigest");
ALTER TABLE "CardTransfer" DROP CONSTRAINT IF EXISTS "CardTransfer_evidence_check";
ALTER TABLE "CardTransfer" ADD CONSTRAINT "CardTransfer_evidence_check" CHECK (
 ("receipt" IS NOT NULL AND octet_length("receipt")>0) OR
 ("bankTrackingCode" IS NOT NULL AND "bankTrackingCode" ~ '^[0-9]{6,40}$')
);

-- Based on db/add-waist-width.sql.
-- Additive deployment prerequisite. No existing measurements are converted.
ALTER TABLE "Variant" ADD COLUMN IF NOT EXISTS "waistWidthCm" DOUBLE PRECISION;

-- Based on db/add-always-free-postal.sql.
-- Apply after add-free-shipping-policy.sql and before the new application release.
-- Retain existing snapshot rules and allow the new always-free postal snapshots.

ALTER TABLE "OrderShippingSnapshot" DROP CONSTRAINT IF EXISTS "OrderShippingSnapshot_fee_check";
ALTER TABLE "OrderShippingSnapshot" ADD CONSTRAINT "OrderShippingSnapshot_fee_check" CHECK (
  "fee">0 OR ("fee"=0
    AND ("details"->>'method') IN ('POST_PISHTAZ_POSTPAID','COORDINATED_COURIER')
    AND ("details"->'shippingFee') IS NOT DISTINCT FROM '0'::jsonb
    AND ("details"->'customerAccepted') IS NOT DISTINCT FROM 'true'::jsonb
    AND (
      ("details"->>'shippingChargeMode')='RECIPIENT_AT_DELIVERY'
      OR (
        ("details"->>'shippingChargeMode')='MERCHANT_PAYS'
        AND ("details"->'freeShipping')='true'::jsonb
        AND ("details"->'shippingDueAtDelivery')='0'::jsonb
        AND jsonb_typeof("details"->'freeShippingThreshold')='number'
        AND jsonb_typeof("details"->'goodsTotal')='number'
        AND ("details"->'freeShippingThreshold')>'0'::jsonb
        AND ("details"->'goodsTotal')>=("details"->'freeShippingThreshold')
        AND ("details"->'totalPrice')=("details"->'goodsTotal')
        AND CASE "details"->>'method'
          WHEN 'COORDINATED_COURIER' THEN ("details"->'courierDueAtDelivery')='0'::jsonb
          ELSE "tariffId"='motif-prepaid-post-pishtaz'
        END
      )
    )
  ) IS TRUE
  OR (
    "fee"=0 AND "tariffId"='motif-prepaid-post-pishtaz'
    AND ("details"->>'method')='POST_PISHTAZ'
    AND ("details"->>'shippingChargeMode')='MERCHANT_PAYS'
    AND ("details"->'shippingFee')='0'::jsonb
    AND ("details"->'customerAccepted')='true'::jsonb
    AND ("details"->'freeShipping')='true'::jsonb
    AND jsonb_typeof("details"->'freeShippingThreshold')='number'
    AND ("details"->'freeShippingThreshold')>='0'::jsonb
    AND ("details"->'goodsTotal')>=("details"->'freeShippingThreshold')
    AND ("details"->'shippingDueAtDelivery')='0'::jsonb
    AND jsonb_typeof("details"->'goodsTotal')='number'
    AND ("details"->'goodsTotal')>'0'::jsonb
    AND ("details"->'totalPrice')=("details"->'goodsTotal')
  ) IS TRUE
) NOT VALID;

DO $$
BEGIN
  ALTER TABLE "OrderShippingSnapshot" VALIDATE CONSTRAINT "OrderShippingSnapshot_fee_check";
EXCEPTION WHEN check_violation THEN
  RAISE NOTICE 'Legacy snapshots retained; the constraint is enforced on new rows';
END $$;

COMMIT;
