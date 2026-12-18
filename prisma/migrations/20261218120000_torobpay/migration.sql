BEGIN;
CREATE TABLE "TorobPayment" (
 "paymentId" TEXT PRIMARY KEY REFERENCES "Payment"(id) ON UPDATE CASCADE ON DELETE RESTRICT,
 "transactionId" TEXT UNIQUE NOT NULL, token TEXT, state TEXT NOT NULL, reason TEXT, actor TEXT, adjustment JSONB,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "TorobPayment_state_checkedAt_idx" ON "TorobPayment"(state,"checkedAt");
COMMIT;
