# Zibal opening readiness — 2026-11-29

Reviewed main `ca2997faad6d37af4f4e113c87208ee6c0a341b1` (PR38 merge).
This identifies repository code, not the active Liara release. Reported v56
could not be independently read from Liara.

## Current production observations (read-only HTTPS GET)

| Path | Status | Evidence |
| --- | --- | --- |
| `/health` | 200 | `ok:true, contentReady:true` |
| `/api/payment/availability` | 503 | `PAYMENT_NOT_CONFIGURED` |
| `/api/checkout/shipping` | 401 | `SESSION_REQUIRED` |
| `/api/checkout/tracking/availability` | 200 | `available:false` |

These observations support closed public checkout, unavailable payment and
disabled tracking SMS at review time. They do not prove specific environment
values, absence of a merchant credential, or merchant approval. No POST to the
production shop or gateway was made. Card-transfer settings were not changed.

## Code findings

- `zibal-live.js` requires production, checkout preview, live provider, a
  nonempty non-test merchant, and exact callback
  `https://motifdress.com/api/payment/verify`. Public mode additionally requires
  the retry engine; pilot mode requires a UUID order allowlist and amount cap.
  These are syntax/config gates, not proof of merchant validity or approval.
- Payment creation is `POST /api/payment/request/:orderId` -> `start()` ->
  gateway `/v1/request`; there is no function literally named `createPayment`.
  Transport uses a fixed HTTPS origin, no redirects and an eight-second timeout.
- Server-side order prices are stored in toman and converted once by integer
  multiplication by ten. Settlement compares the returned numeric rial amount
  exactly; client totals and callback success claims cannot establish payment.
- Checkout idempotency uses UUID request keys, a request hash and transactional
  inventory updates. Retry payments use a durable per-order gate and retain
  individual historical tracks plus sanitized audit events. Settlement changes
  one payment/order and does not deduct stock again.
- Unknown request responses retain the hold and block blind new requests.
  Status 2, missing/string/mismatched amounts, timeouts and unresolved 201
  responses cannot establish success. New retry-engine settlement requires a
  fresh amount-matched status-1 inquiry, including recovery after lost verify.
- Checkout reserves for 30 minutes. A valid retry track gets 30 minutes from
  issuance, at most three attempts in the original 90-minute window. Automatic
  cleanup only handles orders without payment attempts. Payment-related stock
  is held for reconciliation; expiration alone is not permission to release it.
  Retry-engine release requires all tracks expired with matching status -1.
  Status 11 after 30 minutes permits only the narrowly evidenced retry policy,
  not automatic release. That finality rule relies on the previously recorded
  owner-supplied Zibal support contract, not a new confirmation in this review.
- Unexpected process/database errors can intentionally retain a busy gate for
  manual reconciliation. This avoids duplicate charge attempts but requires an
  operational review path; do not clear gates or release stock blindly.

## Defect and isolated correction

The legacy engine remains reachable in live pilot mode when retry is disabled.
Its delayed/REVIEW callback could encounter amount-matched status 2 and never
verify the paid track. The correction verifies that existing track only, then
requires a fresh amount-matched status-1 inquiry. Lost responses or conflicting
unpaid evidence preserve REVIEW and inventory. No new payment request is made.

Network-free regression cases cover delayed OPEN/REVIEW, verify 201 and lost
responses, mismatched/missing amounts, concurrency/replay and no inventory
release on conflicting post-verification inquiry. An isolated PostgreSQL
regression extends `test/zibal-reconciliation.cjs`. No schema change is needed.

## Access limitations and required next action

No connected Liara/Zibal account tool or configured Liara CLI was available.
No LIARA/ZIBAL environment variable names were present in this execution
environment. The in-app browser attempt timed out; a later native-browser
attempt was stopped by the user with Escape. Browser control was then stopped.
Consequently merchant presence/validity, active Liara release/flags/schema,
domain binding and Zibal merchant approval remain unverified.

The official Zibal help endpoint timed out. The official Node SDK repository
was readable and corroborates merchant/callback configuration and request/verify
shape: https://github.com/zibalco/gateway-nodejs . It does not establish this
shop's approval or the current inquiry/finality contract.

**Next necessary action:** make an authenticated Liara `motif-backend` session
and the matching Zibal merchant dashboard available for read-only inspection.
Enter credentials only in the service's own login interface, never in chat.
Record only redacted existence/validity results, current release/commit,
callback/domain binding, disabled public/payment/SMS flags, required schema
presence and merchant approval status. Do not enable payment to test a key.

This PR must remain unmerged and undeployed pending separate authorization.
No live transaction, track creation, SMS, migration or paid service is part of
this review. A future real payment requires its own explicit authorization.
