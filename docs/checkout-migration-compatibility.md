# Checkout migration compatibility

The ninth Prisma migration brings the separately installed checkout, shipping, tracking and payment tables into the recorded migration history. It preserves rows and historical foreign keys. A conflict in the receipt evidence backfill or a lock timeout aborts the transaction for review.

## Foreign keys to review before production

On an isolated PostgreSQL 18 schema created from the nine migrations, `prisma migrate diff` reported the following differences when compared with `schema.prisma`.

| Difference | Table and column |
|---|---|
| Database foreign key has no corresponding Prisma relation | CourierOffer.requestId, CourierRequest.orderId, ShippingMeasurement.variantId |
| Foreign key exists in both, but referential definition differs | OrderInvoice.orderId, OrderShippingSnapshot.orderId, OrderShippingSnapshot.tariffId, ShippingTariffState.activeTariffId, SmartApproval.dossierId, SmartCode.dossierId, SmartImage.dossierId, ZibalAttemptEvent.attemptId, ZibalPaymentAttempt.paymentId, ZibalRetryGate.orderId |

Before any production rollout, inventory applicable live constraints using read-only queries after production access is approved. Record each constraint name and its `ON DELETE` and `ON UPDATE` actions. Compare with the application retention rules and review the resulting plan on a restored copy. Do not apply a generated diff to reconcile this list automatically.
