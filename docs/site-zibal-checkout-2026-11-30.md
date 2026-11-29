# Site-driven Zibal checkout

The prior v59 pilot successfully created a live Zibal track, but it did not
exercise the storefront checkout. An order outside the static pilot allowlist
silently hid the payment button; losing the original tab also lost the order
request key needed to continue a reserved order.

This change adds an explicit online payment choice and “pay and redirect”
button after shipping confirmation and order creation. Server order totals and
the existing exact-rial conversion, allowlist, callbacks and settlement engines
remain authoritative. Only the official HTTPS Zibal start URL is navigated.
Unavailable payment and ambiguous responses keep the order number visible;
an uncertain request disables further clicks rather than encouraging a new order.

An authenticated admin can recover only the configured pilot reservation using
`GET /api/payment/pilot-order`, including its original request key and price
snapshot. The route has no selectable order ID, no-store caching, and no
recipient, card or merchant data in its response. Public mode has no recovery
record. A reserved product links back to that existing order from its product
page; returning to the cart cannot reserve or deduct it again. Expired orders
without a payment cannot start payment. An existing payment can continue only
through the unchanged server retry engine, which checks every prior track and
requires proven unpaid expiry before any retry; uncertain results stay blocked.

Validation: the browser fixture intercepts all network traffic and starts at a
product page. It covers product -> cart -> recipient -> shipping acceptance ->
online payment selection -> authenticated POST -> automatic official gateway
navigation, unavailable allowlisting, an ambiguous response, reserved-order
recovery without a new checkout POST, and expiry without a payment POST.
Node tests also cover recovery isolation/admin access and the existing gateway
URL, amount, reconciliation and replay safeguards.

No migration or production deployment is included. Before production approval,
check this branch's CI, available database backup and v59 rollback. Keep public
checkout closed and the existing pilot order/cap unchanged. In production, first
recheck the existing track; do not generate a replacement while its outcome is
uncertain. Run the site-driven flow from the product page, then let the owner
enter card details. A live payment and its callback remain unverified until the
owner completes payment and server reconciliation confirms it.
