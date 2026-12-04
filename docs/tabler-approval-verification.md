# Tabler product approval and publication — 2026-12-04

## گزارش اصلاح و پذیرش مسیر عملیاتی Tabler

مبنای مقایسه کامیت `548deaa` در PR شمارهٔ ۴۵ است. بازتولید با مرورگر Chrome، نشست واقعی برنامه و PostgreSQL مستقل روی همان رایانه انجام شد. محصول‌ها ساختگی بودند. سرویس‌های تحلیل و ذخیره‌سازی در آزمون‌های اتصال با نمونهٔ محلی جایگزین شدند.

| موضوع | مشاهده روی 548deaa | نتیجهٔ آزمون نسخهٔ اصلاحی |
|---|---|---|
| استقلال عملیات | انتخاب «فعال» در پیش‌نویس و سپس تأیید، پنجرهٔ انتشار را باز کرد. رکورد تأییدی ساخته نشد. | روی فرم تغییرکرده، تأیید و تحقیق هر دو ذخیرهٔ جداگانه می‌خواهند. ذخیره محصول را غیرفعال نگه داشت. تأیید تنها رکورد تأیید را ساخت. انتشار بعد از آن به اقدام مستقل نیاز داشت. |
| محیط تحقیق | مرورگر بخش اندازه‌ها، فروش و ناوبری پنل قبلی را در سند تحقیق پیدا کرد. در حالت نشست منقضی، فرم ورود داخلی نمایان شد. | فقط تصاویر تحقیق، تحلیل و تحقیق در سند اختصاصی همان محصول بارگیری شدند. شناسهٔ نامنطبق پیام خطا داد. پس از حذف کوکی آزمایشی، ورود اصلی Tabler نمایش داده شد. |
| یک مرجع تأیید | مسیر قدیمی وضعیت approved برگرداند، ولی بررسی تأیید مورد نیاز انتشار برای همان محصول false بود. | همان درخواست قدیمی ۴۰۹ گرفت. تأیید از API محصول با نشست مدیر انجام شد. تکرار تأیید روی همان نسخه فقط یک رکورد ایجاد کرد. |
| وضعیت انتشار | محصول منتشر شد، ولی پرونده برای publication مقدار none داشت. | بعد از انتشار، پاسخ پرونده هم published بود. تغییر مؤثر بعدی، اعتبار تأیید را برداشت و وضعیت انتشار فعلی را حفظ کرد. |
| داده‌های عملیاتی | تصویر، اندازهٔ آستین و کد در محصول ثبت بودند ولی در دادهٔ فرم قدیمی پرونده خالی بودند. | پرونده به همان محصول و گونه‌ها ارجاع می‌دهد. قیمت، گالری، شناسه و اندازه‌ها بازخوانی شدند. در نمونهٔ شلوار دو سایزی، دور کمر، عرض کمر، قیمت گونه و موجودی مستقل حفظ شدند. جابه‌جایی ترتیب تصاویر نیاز به تأیید مجدد ایجاد کرد. |
| هماهنگی فهرست‌ها | پیش‌نویس تازه در محصولات بود ولی در پرونده‌ها دیده نمی‌شد. حتی پس از ساخت پرونده، بازگشت به iframe فهرست کش‌شده را نشان داد. | فهرست پرونده‌ها از همان فهرست محصول Tabler استفاده می‌کند. پیش‌نویس بدون رکورد تحقیق دیده شد و پس از بازگشت، محصول ثبت‌شده در نشست دیگر نیز ظاهر شد. |
| اعتبار تأیید هنگام تحقیق | تغییر عمق تحقیق، تأیید معتبر محصول را باطل کرد. | تغییر عمق و تأیید متن پژوهشی، تأیید محصول را حفظ کردند. تغییر قیمت، اندازه، گالری یا برند در محصول، تأیید مجدد خواست. ذخیرهٔ همان مقادیر تأیید را حفظ کرد. |
| سیاست محصول منتشرشده | ویرایش عادی محصول فعال طبق رفتار قبلی، آن را از فروش خارج نمی‌کرد. | همین رفتار آزموده شد. انتشار صریح مجدد با داده‌های تغییریافته تا تأیید مدیر با پاسخ ۴۰۹ متوقف شد. |

**شواهد قابل تکرار.** آزمون اصلی در `test/tabler-approval-integration.cjs`، آزمون داده و انتقال تحقیق در `test/daily-readiness-integration.cjs` و آزمون نشست و درستی انتقال محتوا در `test/c22-store-integration.cjs` قرار دارند. درخواست بدون نشست با پاسخ ۴۰۱ و درخواست نسخهٔ قدیمی با ۴۰۹ رد شدند. آزمون واحد ۱۷۷ از ۱۷۷ و مجموعهٔ اتصال تحقیق با مرورگر فعال ۶ از ۶ گذشتند. گردش مدیریت محصول در پنج عرض نمایش نیز با API شبیه‌سازی‌شده بررسی شد.

**استقرار آزمایشی.** این تغییر مهاجرت، متغیر محیطی، بستهٔ جدید یا تبدیل داده ندارد. نتیجهٔ اجرای محلی و CI به همین کد مربوط است. بررسی روی Liara پس از اجازهٔ استقرار و با یک محصول ساختگی در `motif-test` انجام می‌شود. در صورت مشکل، استقرار قبلی آزمایشی با کامیت `548deaa` را می‌توان مجدداً انتخاب کرد. این بازگشت فقط کد را برمی‌گرداند و ذخیره‌های مدیر را معکوس نمی‌کند.

---

## Previous verification at 548deaa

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
