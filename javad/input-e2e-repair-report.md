# گزارش ترمیم آزمون مرورگر ورودی

## خلاصه

سه اصلاح قبلی حفظ شدند. آزمون Chromium روی گروه‌بندی، انتخاب فایل و نگهداری اندازهٔ تصویر چند اشکال مستقل در locator و انتظارهای آزمون داشت. این موارد در آزمون اصلاح شدند؛ برای انتخاب فایل یک `data-testid` مشخص به ورودی فایل محصول اضافه شد. اجرای نهایی آزمون‌های Chromium، WebKit و smoke محصول موفق بود.

## وضعیت سه اصلاح اولیه

- وابستگی effect شنوندهٔ wheel در `src/input/InputWorkspace.tsx` برابر `[zoom, pan, loadStatus]` است.
- انتخاب اجزای گروه با تابع `selectV2Item` و `getByTestId(v2-layer-row-${id}).getByRole("checkbox")` انجام می‌شود. همهٔ محل‌های انتخاب گروه در آزمون از این تابع استفاده می‌کنند.
- بلافاصله پس از ساخت `v2Page`، مقدار `diagnosticPage = v2Page` ثبت می‌شود.

## علت خطاها و تغییرها

### Chromium

1. locator نام گروه `Primary set` در صفحه به‌صورت سراسری جست‌وجو می‌شد. نام همان گروه در دکمه‌های حذف عضویت هم وجود داشت و Playwright به سه دکمه می‌رسید. locator به فهرست دارای برچسب «فهرست گروه‌ها» محدود شد.
2. دکمه‌های تغییر نام نیز به‌صورت سراسری جست‌وجو می‌شدند و دو دکمه با نام «تغییر نام» پیدا می‌شد. locator به جزئیات گروه فعال محدود شد.
3. locator حذف عضویت از شناسهٔ داخلی آیتم در نام accessible استفاده می‌کرد؛ رابط کاربری نام نمایشی «third V2 layer» را می‌گذارد. آزمون اکنون دکمه را با نام نمایشی و در محدودهٔ جزئیات گروه پیدا می‌کند.
4. پس از رفع locatorها، آزمون ابعاد تصویر را `width > 400` و `height > 250` می‌خواست، در حالی که fixture تصویر ۲:۱ با اندازهٔ واقعی ۴۳۰×۲۱۵ بود. حد ارتفاع به بیش از ۱۵۰ تغییر کرد تا fixture موجود را بسنجد.
5. انتظار ذخیره در همان بخش، ابتدا الزام می‌کرد وضعیت گذرای `.saving` حتماً دیده شود. در اجرای مرورگر ممکن بود ذخیره تا زمان بررسی تمام شده باشد. این نقطه اکنون مستقیماً وضعیت نهایی «ذخیره‌شده روی دستگاه» را انتظار می‌کشد؛ آزمون پس از آن همچنان reload و بازیابی را بررسی می‌کند.

### WebKit و ورودی فایل

locator قدیمی selector زیر را به کار می‌برد: `input[type="file"][multiple]:not([accept])`. ورودی اصلی برنامه عمداً ویژگی `accept` دارد و PDF، تصویر و قالب‌های پشتیبانی‌شده را فهرست می‌کند؛ در نتیجه selector ورودی درست را حذف می‌کرد. ورودی اصلی یک `data-testid="input-file-picker"` گرفته و آزمون همان ورودی یکتا را بررسی می‌کند. assertionهای `multiple` و پذیرش PDF باقی هستند و ضعیف نشده‌اند. Chromium و WebKit هر دو از این locator عبور کردند.

در اجرای نخست WebKit، بعد از بررسی فایل، آزمون به‌خاطر انتظار دیدن `.saving` شکست خورد؛ وضعیت ذخیره پیش از آن به «ذخیره‌شده روی دستگاه» رسیده بود. اصلاح انتظار بالا این مورد را برطرف کرد. اجرای نهایی WebKit موفق شد. یک skip ثبت‌شده برای fixtureهای قدیمی V1/V2 باقی است: Playwright WebKit در این محیط seed کردن Blob در IndexedDB را با `UnknownError` رد می‌کند. آزمون اصلی workspace اجرا شد و پاس شد.

## فایل‌های تغییرکرده و دلیل

- `scripts/e2e/input-workspace.mjs`: locatorهای گروه به فهرست/جزئیات گروه محدود شدند؛ helper انتخاب V2 با نام `selectV2Item` حفظ و استفاده شد؛ locator حذف عضویت با نام نمایشی اصلاح شد؛ selector ورودی فایل، انتظار ذخیره و حد ارتفاع تصویر با DOM و fixture واقعی هماهنگ شدند.
- `src/input/InputWorkspace.tsx`: `data-testid="input-file-picker"` برای انتخاب پایدار ورودی چندفایلی اضافه شد. وابستگی `loadStatus` در effect wheel حفظ شد.
- `javad/check.md`: این فایل از قبل درخت کاریِ تحویل‌شده تغییرکرده بود؛ به‌عنوان checklist باقی ماند و با گزارش جایگزین نشد.
- `package-lock.json`: از قبل تغییرکرده بود؛ در این کار دست‌کاری نشد.
- `javad/input-e2e-repair-report.md`: همین گزارش.

## بررسی Vitest

`npm run check` متوقف نشده بود؛ اجرای Vitest به‌دلیل اجرای ۱۵۷ worker برای ۱۵۷ فایل آزمون حدود ۳۳۳ ثانیه طول کشید و reporter پیش‌فرض در این بازه خروجی مرحله‌ای نداشت. خروجی Vitest پیشنهاد داد `isolate: false` دست‌کم حدود ۲۰٫۳۳ ثانیه از زمان اجرا کم می‌کند. چون اجرای کامل موفق شد و اشکال عملکردی یا صحتی دیده نشد، تنظیم Vitest تغییر نکرد.

## نتایج تأیید

| فرمان | نتیجه و کد خروج |
|---|---|
| `npm run check` | موفق، کد ۰؛ typecheck، ۱۴۶ فایل آزمون پاس، ۱۱ فایل skip، ۱۰۱۵ آزمون پاس، ۱۱ آزمون skip و build موفق. مدت Vitest: ۳۳۳٫۳۸ ثانیه. |
| `npm run build` | موفق، کد ۰؛ build تولیدی کامل شد. هشدار اندازهٔ chunkهای بزرگ‌تر از ۵۰۰ kB وجود داشت. |
| `BASE_URL=http://127.0.0.1:4174 node scripts/e2e/input-workspace.mjs` در Chromium | موفق، کد ۰؛ ۵۵ بررسی، بدون skip و بدون خطای page/console. |
| `BASE_URL=http://127.0.0.1:4174 PLAYWRIGHT_BROWSER=webkit node scripts/e2e/input-workspace.mjs` | موفق، کد ۰؛ ۲۹ بررسی پاس، یک skip مربوط به seed کردن Blob در IndexedDB WebKit، بدون خطای page/console. |
| `BASE_URL=http://127.0.0.1:4174 node scripts/e2e/product-smoke.mjs` | موفق، کد ۰؛ ۳۰ بررسی، بدون خطای page/console یا درخواست ناموفق. |

## محدودیت‌ها و وضعیت Git

محدودیت باقیمانده، skip محدود fixtureهای Blob در WebKit است که پیش از اجرای UI رخ می‌دهد. هشدار chunk بزرگ در build نیز باقی است. لاگ‌های آزمون ورودی Chromium شامل سناریوهای quota و ذخیرهٔ ناموفقِ مورد انتظارند؛ اجرای فرمان نهایی با کد ۰ تمام شد.

وضعیت Git پس از این کار:

```text
 M javad/check.md
 M package-lock.json
 M scripts/e2e/input-workspace.mjs
 M src/input/InputWorkspace.tsx
?? input-workspace-e2e-webkit.json
?? input-workspace-e2e-webkit.png
?? input-workspace-e2e.json
?? input-workspace-e2e.png
?? javad/input-e2e-repair-report.md
?? product-browser-e2e.json
?? product-browser-e2e.png
?? tsconfig.app.tsbuildinfo
```

موارد `javad/check.md`، `package-lock.json` و خروجی‌های untracked مربوط به آزمون پیش از این دور کاری در درخت کاری حضور داشتند. فایل‌های evidence آزمون ورودی با اجرای آزمون‌های این دور به‌روزرسانی شدند. هیچ commit یا push انجام نشد.
