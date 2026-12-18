# MOTIF TorobPay CPG

Reference [CPG v1.3.31](https://storage.torobpay.com/backend/cpg_documents/TorobPayCPG.pdf).
No live requests, secrets or production data are required for tests.

## Release gate

1. Confirm backup and migration history. Run Prisma generate at build. Apply the additive TorobPayment migration before starting this version, including when disabled. Check for pending unrelated migrations before migrate deploy. Do not use db push on a deployed database.
2. Keep MOTIF_COMMERCE_V2 and MOTIF_CHECKOUT_PUBLIC enabled for public checkout. Configure the exact HTTPS MOTIF_ACCOUNT_ORIGIN without trailing slash. Enter TOROBPAY_CLIENT_ID, TOROBPAY_SECRET, TOROBPAY_USERNAME and TOROBPAY_PASSWORD in the server secret store. TOROBPAY_TOKEN_KEY must be an independent random 32-byte key encoded as 64 hex characters. Back up this key securely. Never rotate it while stored tokens still need it without re-encryption.
3. Default MOTIF_TOROBPAY_ENABLED is off. Leave credentials absent on non-payment environments. Confirm the provider accepts POST /api/torobpay/callback at the configured origin. Check CPG egress, paymentPageUrl HTTPS host under torobpay.com, accessibility of the public callback, and test with provider sandbox access before enabling. Do not log gateway headers, URLs, request bodies, tokens, cookies or Prisma parameters.
4. Only after owner approval deploy and enable with MOTIF_TOROBPAY_ENABLED=true. Turning this flag off stops new starts. Keep the updated worker, callback, database and secrets running until all existing attempts are resolved. Existing orders must never be retried through another method.
5. The existing immutable invoice records full sale value and recipient. Never add a credit surcharge. The successful Payment transition feeds the existing notification trigger for account holders. Guest tracking uses the usual authenticated tracking flow. CPG settle finalizes the order and is distinct from merchant payout.

## Operations

The callback is a hint. Every sale needs a matching status amount in rials, transaction ID and SETTLE. PENDING can include an unpaid IPG session, so prepayment verify errors leave inventory reserved. The worker retries independently. A missing issuance token or inconsistent evidence needs operator review. Compare the transaction ID in OMS with the merchant panel. Do not release stock, switch methods or ship on ambiguity. If the token is missing contact provider support and escalate for audited reconciliation. Never use a fabricated refund or a direct transfer.

Only initiate a full cancellation after confirming with the customer and verifying the current panel state. After shipping require physical return before refund. Report returns within 24 hours. Normal edits/cancellations have a 30-day contract window. For delivered partial returns submit a quantity from one line at a time, wait for a confirmed reduction and inspect returned items before manually restocking. If an adjustment is ambiguous, discounted, not allowed or unsupported, coordinate immediately with the provider. Do not retry blindly. Only TorobPay refunds the buyer. Check both panels after any external change and use the OMS inquiry action. The original sale invoice remains intact.

## Isolated test

Use an empty disposable local PostgreSQL database named motif_torob_test, with a loopback DATABASE_URL. Generate Prisma Client, install the schema in the isolated database and install the invoice notification function and triggers from the customer commerce migration. Run node --test test/torobpay-postgres.cjs. Tests use synthetic records, an injected in-memory HTTP transport and a loopback Express listener. They leave fixtures in the disposable database. Do not run notification workers there.
