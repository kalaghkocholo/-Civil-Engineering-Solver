# طراحی D6-B — ناحیه‌های منبع در صفحات PDF

تاریخ بررسی: 2026-12-16  
شاخه: `main`  
HEAD بررسی‌شده: `61fa98e220ce28ac8a909f8622c6dbb12051c7f8`  
وضعیت: **ممیزی فقط‌خواندنی و طراحی اولیه تکمیل شد؛ پیاده‌سازی هنوز شروع نشده است.**

## 1) یافته‌های ممیزی کد موجود

### آنچه از قبل وجود دارد
- `InputAssetReference` در `src/input/schema.ts` فیلد اختیاری `pageCount` دارد.
- `InputSourceFrameV2` در `src/input/schema-v2.ts` از نوع `pdf-visible-page` پشتیبانی اولیه دارد: `pageIndex`، `mediaBox`، `cropBox`، `rotationDeg`، `userUnit` و مبدأ بالا-چپ.
- اعتبارسنجی V2 شماره صفحه را در صورت وجود `asset.pageCount` کنترل می‌کند و مشخصات هندسی جعبه‌ها و دوران را می‌سنجد.
- آزمون واحد موجود فقط یک نمونهٔ ساختگی از metadata صفحه PDF را اعتبارسنجی می‌کند؛ آزمون رندر PDF یا انتخاب ناحیه در مرورگر وجود ندارد.
- عملیات عمومی `add-source-region`، `update-source-region` و `remove-source-region` از قبل وجود دارند. ذخیرهٔ این عملیات و Undo/Redo از مسیر revision-safe و تراکنش metadata-only انجام می‌شود؛ فروشگاه `ASSETS` در این عملیات باز نمی‌شود.

### آنچه هنوز وجود ندارد
- در `package.json` هیچ وابستگی PDF renderer/parser وجود ندارد.
- ورودی فایل در V1 فایل PDF را فقط به‌عنوان Blob ضمیمه می‌کند؛ تعداد صفحات استخراج و در `pageCount` ثبت نمی‌شود.
- پنل V2 ناحیهٔ منبع فقط دارایی‌های `image/*` را نمایش می‌دهد؛ انتخاب صفحه، رندر PDF، overlay صفحه و ذخیرهٔ ناحیهٔ PDF پیاده‌سازی نشده است.
- تابع ذخیرهٔ ناحیه فعلی فقط `image-pixels` و `pixelSize` را می‌پذیرد.
- تست مرورگر فعلی PDF را فقط به‌عنوان کارت پیوست می‌بیند؛ هیچ تست واقعی برای بازکردن یا رندرکردن PDF ندارد.

## 2) تصمیم معماری پیشنهادی

### موتور PDF
استفاده از `pdfjs-dist@6.5.438` (نسخهٔ پایدار فعلی PDF.js در زمان بررسی) به‌صورت lazy/dynamic import؛ worker باید از همان نسخه و به‌صورت فایل محلی bundle شود، نه CDN. برای مسیر مرورگر از build سازگارتر `legacy` استفاده شود تا Safari نیز در محدودهٔ پشتیبانی اعلام‌شده قرار گیرد. حجم PDF.js نباید به bundle اولیهٔ برنامه اضافه شود؛ فقط هنگام بازکردن PDF بارگذاری شود.

به‌دلیل شرط Node اعلام‌شده برای نسخهٔ جدید PDF.js، حداقل نسخهٔ Node پروژه باید با metadata همان نسخه هماهنگ شود (حداقل 22.13 در اطلاعات بسته؛ CI باید روی Node 22 جدید اجرا شود). نسخهٔ API و worker باید دقیقاً یکسان باشند.

### منبع مختصات و نکتهٔ مهم دربارهٔ Boxها
API عمومی PDF.js برای هر صفحه `page.view` را به‌عنوان محدودهٔ قابل‌مشاهدهٔ صفحه در مختصات PDF ارائه می‌کند؛ همچنین `page.rotate`، `page.userUnit` و `page.getViewport(...)` را در اختیار می‌گذارد. `getViewport` ماتریس تبدیل مختصات PDF (مبدأ پایین-چپ و محور y رو به بالا) به viewport نمایشی (مبدأ بالا-چپ) را با دوران و مقیاس اعمال می‌کند.

API عمومی `PDFPageProxy`، `MediaBox` خام و `CropBox` خام را به‌صورت دو مقدار مستقل در اختیار UI نمی‌گذارد؛ `page.view` محدودهٔ قابل‌مشاهده را می‌دهد. بنابراین نباید با دادهٔ `page.view`، دو فیلد خام `mediaBox` و `cropBox` را جعل یا برابر فرض کرد. پیش از پیاده‌سازی، شکل PDF در schema باید به یک محدودهٔ دقیق و صادقانه مانند `visibleBox` تغییر کند (یا سازگاری صریح برای دادهٔ قدیمی حفظ شود). مختصات چندضلعی در فضای قابل‌مشاهدهٔ صفحه و پس از دوران نرمال می‌شوند؛ نه در مختصات CSS، صفحه‌نمایش، یا بوم آزاد.

فیلد پیشنهادی source frame:
- `kind: "pdf-visible-page"`
- `pageIndex`: اندیس صفرمبنا برای ذخیره؛ هنگام فراخوانی PDF.js به `pageIndex + 1` تبدیل شود، چون API شمارهٔ صفحه را یک‌مبنا می‌گیرد.
- `visibleBox`: چهار مقدار `page.view` به شکل x/y/width/height در PDF default user space.
- `rotationDeg`: دوران ساعت‌گرد مؤثر صفحه، یکی از 0/90/180/270.
- `userUnit`: مقدار مثبت `page.userUnit`.
- `normalizedAgainst: "visible-box-after-rotation"` و `origin: "top-left"`.

برای ثبت و نمایش polygon، از همان `PageViewport` ساخته‌شده با rotation ذخیره‌شده استفاده شود. مختصات اشاره‌گر ابتدا با تبدیل معکوس SVG/overlay به مختصات viewport برگردد، سپس با عرض و ارتفاع viewport به [0,1] نرمال شود. هنگام بازگشایی، همان viewport و همان rotation برای تبدیل [0,1] به overlay استفاده شود. تبدیل دستی چرخش یا حدس از ابعاد صفحه مجاز نیست.

## 3) جریان رابط کاربری پیشنهادی
1. از میان PDFهای پیوست‌شده، یک فایل مرجع انتخاب شود.
2. PDF فقط در زمان بازکردن ابزار ناحیه بارگذاری شود؛ تعداد صفحات از `PDFDocumentProxy.numPages` خوانده شود.
3. یک صفحه در هر لحظه نمایش داده شود و کاربر با کنترل صفحهٔ قبل/بعد یا انتخاب شمارهٔ صفحه جابه‌جا شود.
4. ناحیه‌ها فقط برای ترکیب `assetId + pageIndex` نمایش داده شوند؛ ناحیه‌های صفحات دیگر در overlay جاری ظاهر نشوند.
5. ساخت/ویرایش polygon با همان تعامل تصویر انجام شود. هر ناحیه به همان asset و همان pageIndex متصل بماند.
6. هنگام تعویض فایل/صفحه یا خروج، render قبلی لغو و منابع PDF.js آزاد شوند. فقط صفحهٔ فعال رندر شود؛ thumbnail همهٔ صفحات یا رندر تمام سند در حافظه انجام نشود.

## 4) ذخیره‌سازی و حفاظت از داده
- PDF اصلی همان Blob موجود در `ASSETS` باقی می‌ماند؛ هیچ صفحه‌ای به PNG تبدیل و جایگزین PDF نمی‌شود.
- PDF.js فقط از یک کپی حافظه‌ای از بایت‌های Blob برای parsing/rendering استفاده کند؛ هیچ مسیر نوشتن به Blob اصلی وجود نداشته باشد.
- polygon و source frame فقط در metadata سند V2 ذخیره شوند و عملیات فعلی revision-safe برای Undo/Redo استفاده شود.
- حذف ناحیه فقط metadata را حذف می‌کند؛ حذف PDF پیوست یا بایت‌های آن جزو D6-B نیست.
- حذف ناحیهٔ ارجاع‌شده به رابطهٔ مکانی یا provenance باید همچنان مسدود بماند.
- هیچ OCR، استخراج متن، تشخیص بار/تکیه‌گاه، تبدیل به هندسه یا اتصال به FEM در این مرحله انجام نشود.

## 5) الزامات آزمون پیش از فعال‌سازی
- PDF چندصفحه‌ای با اندازه‌های متفاوت و شماره‌گذاری صفرمبنا/یک‌مبنا.
- صفحات با دوران 0، 90، 180 و 270 درجه.
- Crop/visible box با مبدأ غیرصفر و نسبت ابعاد غیرمعمول.
- آزمون round-trip مختصات: نقاط نزدیک چهار گوشه و نقاط داخلی پس از ذخیره، تغییر اندازه/zoom، تعویض صفحه و reload باید دقیقاً روی همان محل صفحه قرار گیرند.
- چند ناحیه در یک صفحه و ناحیه‌های مستقل در صفحات دیگر.
- ساخت، ویرایش، Undo، Redo، reload و حذف؛ همچنین جلوگیری از حذف ناحیهٔ دارای ارجاع.
- برابری byte-for-byte فایل PDF اصلی پیش و پس از تمام عملیات.
- رندر فقط صفحهٔ فعال، لغو render قبلی، مدیریت PDF خراب/رمزدار و خطای worker بدون از دست‌رفتن پیوست.
- Playwright Chromium و WebKit؛ سپس پذیرش دستی روی Safari واقعی iPhone، چون مستندات PDF.js برای Safari 18+ build قدیمی/سازگار را «Mostly» پشتیبانی‌شده توصیف می‌کند و آن را در ماتریس تست خودکار اصلی قرار نداده است.

## 6) محدودهٔ پیاده‌سازی بعدی
1. اصلاح دقیق source-frame schema برای استفاده از `visibleBox` بدون جعل MediaBox/CropBox و افزودن آزمون‌های اعتبارسنجی.
2. افزودن helper مستقل PDF.js با lazy import، worker محلی و lifecycle صریح.
3. استخراج page count هنگام بازکردن سند و کنترل runtime محدودهٔ pageIndex؛ `pageCount` در schema همچنان اختیاری بماند تا PDFهای قدیمی نیز قابل بازشدن باشند.
4. افزودن UI انتخاب PDF/صفحه و overlay چندضلعی فقط در V2.
5. افزودن unit tests برای transform و browser E2E برای چندصفحه‌ای/rotation/reload/Blob preservation.
6. اجرای CI و E2E روی exact main head؛ فقط پس از موفقیت همهٔ gateها D6-B را DONE اعلام کنیم.

## منابع فنی
- [PDF.js API — PDFPageProxy](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFPageProxy.html): pageNumber یک‌مبنا، rotate، userUnit، view، getViewport و render.
- [PDF.js Examples](https://mozilla.github.io/pdf.js/examples/): بارگذاری async سند/صفحه و رندر با PageViewport؛ تبدیل مبدأ PDF به viewport.
- [PDF.js browser support FAQ](https://github.com/mozilla/pdf.js/wiki/Frequently-Asked-Questions): build legacy و وضعیت Safari 18+.
- [PDF.js releases](https://github.com/mozilla/pdf.js/releases) و [pdfjs-dist on npm](https://www.npmjs.com/package/pdfjs-dist): نسخهٔ پایدار و بستهٔ توزیع.
- [ISO 32000-1:2008](https://www.iso.org/standard/51502.html) و نسخهٔ مرجع منتشرشده توسط Adobe: تعریف MediaBox/CropBox، Rotate و UserUnit و جهت محورهای user space.
