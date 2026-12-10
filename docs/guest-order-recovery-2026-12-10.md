# MOTIF v11 guest order recovery - 2026-12-10

Baseline: PR #45, bffee6183db4724be14277f5f2e5697c5389d15d. No deployment is part of this change.

## Documented failure and scope
The owner reported that reloading after submitting bank evidence lost the order reference/review state and displayed an unavailable item and a zero active-basket total. A local Chrome/PostgreSQL reproduction with a valid order cookie, submitted evidence, a saved tab pointer and stale basket failed before changes: the order ID never became visible in checkoutMessage (5-second assertion timeout). Previous coverage reloaded BEFORE evidence and did not cover this combination or missing tab storage.

The storefront resumed only from tab-scoped sessionStorage. renderCart displayed the saved reference only when the basket was empty. On AWAITING_REVIEW, presentPaymentOptions hid the container holding paymentOrderSummary. An unavailable row also lacked the thumbnail assumed by the three-column CSS grid. The server reservation was not lost: the already-inspected Liara order remained pending with one held and zero sellable units after its initial deadline.

## Minimal correction
- GET /api/checkout/orders/current recovers only pending, guest-owned orders proven by the existing Secure/HttpOnly/SameSite guest cookie and server-side HMAC verification. No phone search, UUID-only recovery, administrator requirement, new token, or database write is introduced. At most 16 cookie-referenced candidates are considered. Expired orders without payment are excluded. Foreign-origin/cross-site requests are rejected; responses inherit no-store. Request keys are returned only to an already-proven owner and never placed in URLs.
- Cart initialization restores authoritative order lines/amount before rendering. Submitted-evidence states show the order reference outside hidden method controls. Lost tab storage can be rehydrated using the existing ownership cookie. An unrelated new basket is preserved.
- Public guest initialization no longer calls the administrator-only pilot recovery path. Legacy controlled pilot recovery remains available when public checkout is off.
- Text-only unavailable/recovered rows use a scoped two-column rule. Store JS and CSS asset versions are advanced. No redesign, stock settlement, payment confirmation, reservation expiry, invoice authorization, Basic gate or SMS behavior is changed.

## Evidence after correction (local only)
Focused Chrome/PostgreSQL test passed: stale basket after evidence; missing sessionStorage; new tab with the same valid cookie; no admin/pilot requests; one order item only; sellable stock stays zero; stranger, request-key-only and forged-cookie denial; foreign-origin denial; real staging Basic middleware still blocks unauthenticated access; 390px no-overflow; unrelated new basket preserved. Six existing network-free payment-browser scenarios and 12 targeted commerce/pilot/payment-result tests passed. The focused regression is included in the existing product-checks CI workflow.

## Basic Authentication distinction
Only staging-access emits WWW-Authenticate: Basic. Account/admin session rejection does not. The separate native Chrome window was observed at a Basic prompt with an empty username; no successful login or original failing HTTP request was captured there. Missing/rejected Basic credentials can prevent recovery HTTP calls, but this does not prove the cause of the earlier repeated prompt. Do not remove private protection or treat a manager login as a guest prerequisite. The UI/storage defect above is independently reproduced.

## Zibal preparation (read-only)
Liara motif-backend settings already contain a non-mock merchant, provider live, mode public and production callback https://motifdress.com/api/payment/verify. No secret value was exported, copied to staging or changed. Presence is not verification of current merchant validity. Staging has no merchant/callback/provider, keeps new real-payment requests disabled, and all three SMS flags false. Staging HTTPS reachability to gateway.zibal.ir was verified without a payment API request. Its static egress IP remains 185.208.181.150.
For a separately authorized pilot, use mode staging (not production public mode), exact test callback, one NEW synthetic order and a 5000-toman final amount cap. Resolve the still-enabled first-deploy migration guard before live-provider restart: it intentionally refuses live payment settings. Do not use the preserved bank-evidence order. No real API request, payment or SMS is authorized by this patch.

## Rollout, rollback and remaining checks
No Prisma migration or new environment variable is required. Existing database, buckets, domains and SSL stay unchanged. Deploy ONLY to motif-test after manager approval, then refresh the original order tab and independently verify the post-evidence state and new-tab recovery. Existing order recovery requires its still-valid host-specific ownership cookie; clearing cookies, switching browser/private profile or switching domains does not transfer ownership. Use the existing verified tracking/account process in that case; never weaken ownership checks.
Rollback application code to bffee61 on motif-test if acceptance fails; no data rollback is required. Production is unchanged. PR #45 remains unmerged. Liara acceptance of this correction and the original repeated Basic challenge remain unverified. One-hour/24-hour warnings retain their existing implementation and preserved order; do not alter its timestamps to fabricate live evidence.

Seven-phase impact: phases 2-3 receive the guest recovery correction; phase 4 inventory/evidence state is preserved; phase 5 security ownership is reused; phase 7 still requires staging acceptance and separately authorized live provider tests. Phases 1 and 6 have no design changes.
