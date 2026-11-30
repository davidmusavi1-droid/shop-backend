# MOTIF OMS backend

The current admin session (including Origin and CSRF checks on writes) protects
`/api/admin/oms/orders`. No gateway or external carrier call occurs here.
Amounts in this API are tomans. Zibal inquiry amounts in evidence are rials.

| Operation | Preconditions and actor | Atomic result |
| --- | --- | --- |
| Create / PENDING | Existing checkout, stock available | Checkout deducts sellable stock and creates the reservation |
| PENDING → PAID | Existing verified Zibal flow or admin card review, matching amount | Record payment and allocate the reserved units |
| PENDING → CANCELED | Existing guarded unpaid expiry, rejection, or cancellation with no payment | Restore stock once in the existing transaction |
| PAID → PROCESSING | Admin, confirmed matching payment | Start preparation |
| PROCESSING → READY | Admin, confirmed matching payment | Stamp readyAt, public status remains PROCESSING |
| READY → SHIPPED | Admin, confirmed matching payment, carrier, tracking code and agreed method | Set dispatch metadata and public tracking code |
| SHIPPED → DELIVERED | Admin, confirmed matching payment | Record delivery |
| Payment review | Inconsistent evidence, unresolved attempt or amount mismatch | Read-only flag; blocks OMS advancement |

All transitions are forward-only. The existing panel retains its two-step
dispatch (mark shipped from processing, then enter tracking). The new route
requires complete dispatch data. Shipment transitions never adjust payment,
stock, shipping settings, tariff or checkout fees. Replaying the same current
stage succeeds; conflicting shipment metadata or a stale command returns 409.
Cancellation of a paid order and refunds require a future commercial policy.

* GET collection: optional q (order UUID fragment, recipient name, phone or
  MOTIF product code), stage, paid=true/false, after (opaque order UUID returned
  as next). Up to 30 records, newest first.
* GET /:id: checkout recipient snapshot, frozen unit prices, catalog images and
  variant attributes (current catalog), recorded fee/method, payment references,
  Zibal attempts and latest inquiry/alert, card review metadata and timelines.
  Existing authenticated receipt endpoint serves the receipt separately.
* PATCH /:id/stage accepts {"stage":"PROCESSING"}, READY or DELIVERED. For SHIPPED
  also send method (POST_PISHTAZ or COORDINATED_COURIER), carrier and trackingCode.
  Unknown fields are rejected. The order row is locked in a transaction.
* Payment review, callback, inquiry, expiry and tracking continue through the
  existing handlers. A policy flag is informational; it cannot settle a payment.

**Storage and rollout.** The additive Prisma migration adds three nullable
Order fields and OrderEvent. A PostgreSQL trigger records creation, stage and
tracking changes by every existing writer in the same transaction. Identical
updates produce no event. ADMIN identifies the shared management account,
APPLICATION denotes the existing application paths. No session tokens are logged.
Shipped/delivered timestamps come from the recorded transitions. There is no
backfill: legacy orders retain their actual current state, and missing historical
timestamps are returned as null. Never infer them from updatedAt.
Apply the reviewed SQL migration before deploying the new backend. Prisma db push
alone does not install triggers. Roll back application code first and retain
additive history. Phase 2 does not require enabling checkout, SMS or card settings.
