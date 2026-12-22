# MOTIF – Torob Product API v3

Once deployed, POST https://motifdress.com/torob_api/v3/products with JSON and the official signed X-Torob-Token and X-Torob-Token-Version: 1. No browser login or TorobPay secrets are used for feed authentication. A GET is not a valid test. Unsigned POST must return 401. Staging and isolated smart test do not expose the feed.

The existing canonical URL and product_group_id use the product UUID. Each page_unique is the product UUID. Return one entry per URL with the cheapest available size and its price. Bulk notifications use the same product ID once per batch. Ask Torob to confirm mapping to existing crawled pages before switching, especially when multiple sizes share a URL. Verify one in-stock and one unavailable listing plus a multi-size item with Torob. Never publish duplicate entries manually. An unavailable item reports current_price 0 per v3. Inactive products disappear. Date ordering follows Product timestamps. Use full or cursor polling to include stock-only updates. No polling inside MOTIF.

## Outbound notifications

Only after Torob enables the feed and issues the separate webhook credential for shop 574370, set TOROB_PRODUCT_WEBHOOK_TOKEN privately in Liara and MOTIF_TOROB_WEBHOOK_ENABLED=true. Keep NODE_ENV=production, MOTIF_ACCOUNT_ORIGIN=https://motifdress.com and staging off. Restart the app. No migrations. There is no replay of batches made before opt-in. The existing crawler can continue until Torob confirms transition.

Only committed bulk price changes and reversals enqueue new jobs. Ordinary edits and reservations are reflected when Torob fetches, without proactive notifications. Old prices are not advertised as discounts. The worker uses one chunk of up to 100 items per tick. The queue lives in PriceBatch.payload.torob. Refresh admin history to check acceptance. A crash after delivery may repeat an idempotent refresh. Check remote visibility separately. Failed jobs need operator review and the next full fetch. Disable the flag to pause the worker. Never paste a token into logs, tickets or a repository.

References: https://github.com/torob/Torob-Sync/blob/main/product_api_v3.md and https://github.com/torob/Torob-Sync/blob/main/product_webhook.md

## Read-only comparison

The admin-only POST /api/admin/prices/torob-report uses the existing admin session and CSRF header. Set TOROB_SHOP_TOKEN only in the production secret store. It is separate from the webhook and installment credentials. The server calls only POST products/ (read-only lookup) and GET clicks/ on api.torob.com/shop-api/v1/. It does not expose a generic proxy. Check the report from the pricing page after the crawler has had time to fetch updates. A matching price alone does not confirm public visibility. Older crawler identifiers can match a single-size product by canonical URL. Multi-size pages require matching variant IDs. Click totals use Tehran time and exclude separate buy-box fees.
