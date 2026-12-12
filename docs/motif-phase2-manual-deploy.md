# استقرار دستی کنترل‌شده مرحله دوم — فقط motif-test

این راهنما به‌تنهایی مجوز اجرا نیست. در این بسته هیچ فرمانی روی Liara اجرا نشده است.

## پیش از اجرا — مدیر

- بک‌آپ قابل بازیابی motif-test-db و شناسه release فعلی Liara را ثبت کنید.
- پنل خط فرمان را فقط در برنامه motif-test باز کنید. سه پرچم MOTIF_ACCOUNT_SMS_ENABLED، MOTIF_TRACKING_SMS_ENABLED و MOTIF_CUSTOMER_SMS_ENABLED باید false باشند؛ MOTIF_ZIBAL_REQUESTS_DISABLED=true و MOTIF_FIRST_DEPLOY_MIGRATE=false بمانند.
- متغیرهای موجود MOTIF_TEST_DB_PRIVATE_HOST، MOTIF_TEST_DB_PRIVATE_PORT و MOTIF_TEST_DB_NAME باید دقیقاً با دیتابیس خصوصی آزمایشی تطبیق داشته باشند. هیچ راز یا رشته اتصال را کپی یا چاپ نکنید.
- نسخه فعلی برنامه و callback و مرچنت و حفاظت خصوصی را تغییر ندهید. تا پیش از موفقیت migration، کد جدید منتشر نشود.

## ۱. مهاجرت پیش از استقرار، در کنسول نسخه فعلی

فایل کمکی زیر از commit مشخص بسته خوانده می‌شود و hash آن بررسی می‌شود؛ فرمان دانلود را با SHA نهایی تأییدشده جایگزین کنید. فایل کمکی صرفاً با آرگومان صریح اجرا می‌شود، startup آن را فراخوانی نمی‌کند. خود فایل، schema و هر ده migration و backfill را از commit منتشرشده c021e1b4f6687064b7f09ef74be0681f0769bb58 (درخت یکسان با بسته محلی 6374962) دریافت می‌کند و SHA-256 تک‌تک فایل‌ها و checksum تاریخچه موجود را کنترل می‌کند. فایل‌ها زیر /tmp قرار می‌گیرند و /app و متغیرها تغییر نمی‌کنند. شماره‌گذاری و شمارش باقی‌مانده با SQL مستقیم انجام می‌شود تا Prisma Client نسخه قدیمی به فیلد جدید نیاز نداشته باشد.

```sh
node -e 'const fs=require("node:fs"),c=require("node:crypto");(async()=>{const r=await fetch("https://raw.githubusercontent.com/davidmusavi1-droid/shop-backend/RELEASE_COMMIT/scripts/staging-public-number-predeploy.cjs",{redirect:"error",signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error();const b=Buffer.from(await r.arrayBuffer());if(c.createHash("sha256").update(b).digest("hex")!=="2dc74e73bae34f1efea266411467c5f051ff58387a94d88ed8df0c63f3be7568")throw Error();fs.writeFileSync("/tmp/motif-phase2-predeploy.cjs",b);console.log("DOWNLOAD_OK")})().catch(()=>{console.error("DOWNLOAD_STOPPED");process.exit(1)})'
# فقط بعد از DOWNLOAD_OK:
node /tmp/motif-phase2-predeploy.cjs --apply-motif-test
```

خروجی لازم: migration=OK، numbers.missing=0، invalid=0، duplicates=0 و backfill.remaining=0، sms=ALL_OFF و paymentRequests=DISABLED. در خطا متوقف شوید؛ پرچم مهاجرت اولیه را روشن نکنید. اگر GitHub از کانتینر در دسترس نبود، انتشار متوقف بماند؛ به migrate deploy نسخه قدیمی اکتفا نکنید و SQL را بدون تاریخچه Prisma اجرا نکنید.

## ۲. انتشار توسط مدیر، پس از مجوز جداگانه و CI موفق

نسخه commit نهایی را از checkout تمیز و بدون .env و فایل‌های امنیتی محلی منتشر کنید. در پوشه همان release، با CLI رسمی Liara واردشده به حساب فعلی:

```sh
liara deploy --app motif-test --path . --no-app-logs
```

شناسه برنامه صریح است؛ فایل‌های Liara یا env تولید را کپی نکنید. build فعلی Prisma Client را تولید می‌کند. migration اولیه خاموش باقی می‌ماند؛ هیچ تنظیم SMS یا زیبال تغییر نکند.

## ۳. پذیرش و بازگشت توسط مدیر

- سلامت برنامه، شماره یکسان در حساب/پیگیری/Tabler/فاکتور، فاکتور مجاز و چاپ/ذخیره PDF را کنترل کنید. همان سوابق و نشست مجاز موجود استفاده شود؛ OTP و پرداخت واقعی تکرار نشوند.
- صف اعلان پیش از هر فعال‌سازی آینده دوباره خوانده شود؛ این استقرار مجوز ارسال آن نیست.
- در اشکال، release قبلی ثبت‌شده Liara را بازگردانید. ستون publicNumber، sequence، trigger و شماره‌های داده‌شده حذف یا reset نشوند؛ UUID و تاریخچه مالی حفظ شوند. نسخه قبلی ستون جدید را لازم ندارد و trigger به نویسندگان قبلی هم شماره می‌دهد.
- اگر migration نیمه‌کاره/failed شد، صرفاً لاگ خصوصی و _prisma_migrations بررسی شود؛ migrate resolve یا اجرای مجدد خودکار ممنوع است. اگر migration موفق و backfill ناتمام شد، پس از رفع علت همان فرمان صریح، دسته‌های باقی‌مانده را ادامه می‌دهد.

## حدود بررسی

کنترل مقصد، فایل‌ها و تطابق تاریخچه به صورت محلی با داده ساختگی آزمایش شده است؛ اجرای عملی این فرمان در Liara انجام نشده است. منبع دستور CLI: مستندات رسمی @liara/cli، https://www.npmjs.com/package/@liara/cli .
