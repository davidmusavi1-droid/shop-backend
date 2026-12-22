CREATE TABLE "PriceBatch" (
  "id" TEXT PRIMARY KEY,
  "actor" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "undoOf" TEXT,
  "payload" JSONB NOT NULL
);
CREATE UNIQUE INDEX "PriceBatch_undoOf_key" ON "PriceBatch"("undoOf");
CREATE INDEX "PriceBatch_createdAt_idx" ON "PriceBatch"("createdAt");
