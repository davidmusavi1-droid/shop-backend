BEGIN;
-- Older releases installed these two tables through additive SQL scripts.
-- Make the new triggers and policy reference safe on a fresh migration chain too.
CREATE TABLE IF NOT EXISTS "CardTransfer" (
 "paymentId" TEXT PRIMARY KEY REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "receipt" BYTEA, "bankTrackingCode" TEXT UNIQUE, "receiptDigest" TEXT UNIQUE,
 "reviewedAt" TIMESTAMP(3), "rejected" BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS "ShippingTariff" (
 "id" TEXT PRIMARY KEY,"source" TEXT NOT NULL,"carrier" TEXT NOT NULL,"originProvince" TEXT NOT NULL,"originCity" TEXT NOT NULL,
 "validFrom" TIMESTAMP(3) NOT NULL,"validUntil" TIMESTAMP(3) NOT NULL,"rules" JSONB NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE "Order" ADD COLUMN "accountPhone" TEXT;
CREATE INDEX "Order_accountPhone_createdAt_idx" ON "Order"("accountPhone", "createdAt");
CREATE TABLE "CustomerChallenge" (
 "id" TEXT PRIMARY KEY, "phone" TEXT NOT NULL, "clientHash" TEXT NOT NULL, "tokenHash" TEXT NOT NULL,
 "attempts" INTEGER NOT NULL DEFAULT 0, "expiresAt" TIMESTAMP(3) NOT NULL,
 "consumedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "CustomerChallenge_phone_createdAt_idx" ON "CustomerChallenge"("phone","createdAt");
CREATE INDEX "CustomerChallenge_clientHash_createdAt_idx" ON "CustomerChallenge"("clientHash","createdAt");
CREATE TABLE "CustomerSession" ("tokenHash" TEXT PRIMARY KEY,"phone" TEXT NOT NULL,"expiresAt" TIMESTAMP(3) NOT NULL);
CREATE INDEX "CustomerSession_expiresAt_idx" ON "CustomerSession"("expiresAt");
CREATE TABLE "OrderInvoice" ("orderId" TEXT PRIMARY KEY REFERENCES "Order"("id") ON DELETE RESTRICT,"snapshot" JSONB NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE "CustomerNotification" ("id" TEXT PRIMARY KEY,"orderId" TEXT NOT NULL,"phone" TEXT NOT NULL,"kind" TEXT NOT NULL,"state" TEXT NOT NULL DEFAULT 'PENDING',"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"sentAt" TIMESTAMP(3));
CREATE INDEX "CustomerNotification_state_createdAt_idx" ON "CustomerNotification"("state","createdAt");
-- Transactional outbox: no SMS is sent inside a payment transaction.
CREATE FUNCTION motif_invoice_notification() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_order TEXT; recipient TEXT; event_kind TEXT;
BEGIN
 IF TG_TABLE_NAME = 'Payment' THEN
  IF NEW."isSuccessful" IS NOT TRUE OR OLD."isSuccessful" IS TRUE THEN RETURN NEW; END IF;
  target_order := NEW."orderId"; event_kind := 'PAID';
 ELSE
  SELECT "orderId" INTO target_order FROM "Payment" WHERE "id" = NEW."paymentId";
  event_kind := 'AWAITING_REVIEW';
 END IF;
 SELECT "accountPhone" INTO recipient FROM "Order" WHERE "id" = target_order;
 IF recipient IS NOT NULL AND EXISTS (SELECT 1 FROM "OrderInvoice" WHERE "orderId" = target_order) THEN
  INSERT INTO "CustomerNotification"("id","orderId","phone","kind")
   VALUES (target_order || ':' || event_kind,target_order,recipient,event_kind) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER motif_invoice_paid AFTER UPDATE ON "Payment" FOR EACH ROW EXECUTE FUNCTION motif_invoice_notification();
CREATE TRIGGER motif_invoice_evidence AFTER INSERT ON "CardTransfer" FOR EACH ROW EXECUTE FUNCTION motif_invoice_notification();
INSERT INTO "ShippingTariff"("id","source","carrier","originProvince","originCity","validFrom","validUntil","rules")
VALUES ('motif-prepaid-post-pishtaz','MOTIF approved shipping policy','POST_PISHTAZ','البرز','کرج',CURRENT_TIMESTAMP,'2099-01-01','[]') ON CONFLICT DO NOTHING;
COMMIT;
