# Tabler product approval and publication — 2026-12-04

## Scope

- The existing Tabler product form saves its own draft and approves the stored product, variants and image URLs directly. Opening research is optional.
- Final approval and publication remain separate administrator actions. The server requires an approval matching the stored product before activation or an explicit publication request in commerce v2.
- Approval uses a server-generated digest of product and variant scalar fields. Publication state, row identifiers and timestamps are excluded; image order, prices, measurements, text and stock are included.
- Effective edits through the product API clear the linked dossier approval. Previously published products retain their existing save behavior; this change does not automatically unpublish them. A subsequent explicit publication requires renewed approval.
- Existing dossier, approval and audit tables are reused. No new migration, infrastructure configuration or storage changes are required.
- Optional analysis/research uses the existing backend and renderer inside the Tabler shell. Legacy HTML entry URLs redirect to Tabler in commerce v2 and the local preview. Assets/API paths are retained for compatibility.
- Existing approvals without the new product digest do not authorize a new explicit publication. Existing published records are not modified by this code update.

## Local verification

- `npm test`: 177 tests passed, zero failures.
- `MOTIF_TABLER_BROWSER=1 node test/admin-browser.cjs`: passed; draft preservation, image replacement/order/retry, independent approval/publication and five viewport widths. API/storage fixtures only.
- `node test/tabler-approval-integration.cjs`: passed on a new loopback-only PostgreSQL database with the existing nine migrations. Chrome exercised direct Tabler approval, optional embedded research and publication using real HTTP/admin sessions and Prisma writes to synthetic records.
- Integration checks include unauthorized and stale approval rejection, publication rejection before approval with transaction rollback, unchanged stored image URLs, approval without publication, image-change invalidation, and successful reapproval.
- No legacy HTML page was requested by the approval/publication flow. Shared renderer assets remain in use.
- `MOTIF_DAILY_BROWSER=1 node test/daily-readiness-integration.cjs`: passed in both existing-view and Tabler modes on the dedicated local database. Analysis/research, reviewed text and gallery transfers, cancellation and quota concurrency use injected providers only. The harness now serves the embedded Tabler route in both modes.
- `node test/product-integration.cjs`: passed on a new isolated schema, including legacy order-route authorization, inventory conflicts, mobile editing, settings restore, cookie protection and session expiry. Stale fixture expectations were aligned with the previously approved font settings, category covers and settings-menu identifier; application behavior was not changed for those fixes. The legacy-order fixture explicitly uses development mode so its authentication requirement is identical across CI and local runs.

## Release boundary

The product workflow includes this integration test on the PR branch. GitHub Actions results must be checked on the resulting commit. This verification does not deploy to Liara or validate a newly deployed version. No production database, production image bucket, DNS setting, payment provider or SMS service was changed or called.
