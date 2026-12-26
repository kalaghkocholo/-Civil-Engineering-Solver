# گزارش اجرای فاز B1 دستیار هوش مصنوعی Civil

## مبنا و شاخه

- مخزن: `kalaghkocholo/-Civil-Engineering-Solver`
- PR مبنا: [PR #15](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/pull/15)
- وضعیت PR هنگام شروع: باز و Draft؛ head برابر `ebb2a38d34d0f201b986ea1ea8d6a7f38466aebf` و base برابر `main`؛ CI به نام `verify` موفق؛ Vercel preview موفق؛ وضعیت ادغام `CLEAN`.
- شاخهٔ فاز B1: `civil-ai-chat-ui-phase-b1`، بر پایهٔ دقیق head شاخهٔ PR #15.
- PR فاز B1: [Draft PR #16](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/pull/16)، باز و ادغام‌نشده.
- SHA نهایی پیاده‌سازی: پس از اجرای کامل آزمون‌های commit فعلی ثبت می‌شود. شاخه از fork احرازشدهٔ `jsakhaei61/-Civil-Engineering-Solver` به مخزن اصلی PR می‌فرستد؛ base همان شاخهٔ PR #15 است.

## فایل‌های تغییرکرده و دلیل

- `api/civil-ai.ts` — API هم‌مبدأ Vercel، اعتبارسنجی درخواست، consent، timeout/cancellation و خطاهای ساخت‌یافته؛ provider production ندارد.
- `src/ai/CivilChatPanel.tsx` و `src/ai/civil-chat.css` — رابط responsive فارسی‌اول، وضعیت‌های گفتگو، ارسال، لغو و جهت متن مختلط.
- `src/ai/civil-chat-ui.test.ts` — آزمون render سمت سرور برای empty, loading, unavailable, error, cancel، کنترل‌های دسترس‌پذیر و متن فارسی/فرمول مختلط.
- `src/ai/canvas-chat-session.ts` و `src/ai/canvas-chat-session.test.ts` — کنترل اتصال پاسخ به workspace و revision زنده و جلوگیری از نمایش پاسخ stale.
- `src/ai/civil-ai-gateway.test.ts` — آزمون اندازه/ساختار، consent، خطای provider، timeout، لغو و عدم ارسال دادهٔ پروژه.
- `src/input/InputWorkspace.tsx` — قراردادن پنل در فضای Canvas موجود با controller همان workspace.
- `docs/CIVIL_AI_ASSISTANT_ARCHITECTURE_FA.md` — وضعیت واقعی پیاده‌سازی، آزمون‌شده و برنامه‌ریزی‌شده.
- `javad/civil-ai-phase-b1-report-fa.md` — این گزارش.

هیچ فایل solver، فرمول FEM، qualification، registry یا dependency تغییر نکرده است.

## معماری و امنیت

مخزن از Vite برای کلاینت و Vercel برای استقرار استفاده می‌کند. `api/civil-ai.ts` به‌عنوان Node Function هم‌مبدأ Vercel تعریف شده است. CSP فعلی فقط `connect-src 'self'` را اجازه می‌دهد؛ API نیازی به مقصد خارجی ندارد.

مسیر production عمداً با `providerConfigured=false` ساخته شده است. هیچ SDK، credential، کلید، تماس AI خارجی یا اتصال billing اضافه نشده. API فقط `message` و دو مقدار boolean برای consent را می‌پذیرد؛ کلیدهای اضافی مثل context، project، drawing، image یا source file رد می‌شوند. متن پیام فقط به endpoint هم‌مبدأ برای گزارش وضعیت provider می‌رسد و پردازش مدل انجام نمی‌شود. پاسخ `provider_not_configured` پاسخ دستیار نیست و با وضعیت جدا نشان داده می‌شود.

در UI، controller موجود Canvas snapshot شامل workspace و revision را می‌دهد. درخواست و پیام به همین revision محدود هستند؛ هنگام تغییر workspace/revision درخواست لغو و پاسخ stale رد می‌شود. تاریخچه فقط در `sessionStorage` با کلید workspace و revision همان نشست مرورگر می‌ماند و با داده‌های پروژه یا فضای ابری ادغام نمی‌شود.

## قابلیت‌های واقعی و محدودیت‌ها

پیاده‌سازی‌شده: گفتگوی فارسی‌اول و انگلیسی‌پذیر در Canvas، جهت خودکار هر پیام برای متن RTL/LTR مختلط، ورود و ارسال، حالت خالی، loading، لغو، خطا و وضعیت نبود provider. هیچ پاسخ AI یا solver ساختگی تولید نمی‌شود و هیچ action مهندسی اجرا نمی‌شود.

در دسترس نیست: provider/model واقعی، پاسخ مدل، consent flow تعاملی برای پردازش remote، پیشنهاد یا action مدل از سوی AI، ذخیرهٔ ابری/بین‌دستگاهی و dossier پایدار پروژه.

## آزمون‌ها و ساخت

- آزمون‌های متمرکز: 7 فایل و 27 آزمون موفق، شامل render سمت سرور برای empty/loading/unavailable/error/cancel، متن مختلط فارسی/فرمول، consent، timeout، لغو، revision guard، AI context و جهت RTL/LTR.
- Vitest کامل: اجرای آخر پیش از اضافه‌شدن آزمون `.test.ts` جدید، 156 فایل موفق، 11 فایل skipped و 1,089 آزمون موفق، 11 آزمون skipped بود. اجرای نهایی کامل برای commit فعلی در حال انجام است و پس از پایان ثبت می‌شود.
- TypeScript: `npm run typecheck` موفق پس از آخرین اصلاح رابط.
- Production Vite build: `npm run build` موفق؛ 2,329 ماژول تبدیل شدند. هشدار موجود دربارهٔ chunkهای بیش از 500 kB باقی است.
- فرمان کامل build تنظیم‌شده برای Vercel (`npm run build:rust-q4-wasm && npm run build`): در محیط محلی متوقف شد، چون Rustup/Cargo نصب نیست؛ اسکریپت مخزن می‌گوید Vercel این ابزارها را bootstrap می‌کند. Vercel status در PR #16 به صفحهٔ authorization تیم هدایت شد و با state `FAILURE` برگشت؛ preview URL قابل دسترسی نبود، بنابراین build/deployment و route API در Vercel تأیید نشده‌اند.
- Browser/mobile E2E: runner در این محیط موجود نیست (`playwright`/`@playwright/test` نصب نشده‌اند)، پس هیچ نتیجهٔ مرورگری ادعا نمی‌شود. build و CSS responsive انجام شده‌اند، ولی مشاهدهٔ واقعی viewport موبایل نیازمند اجرای runner است.
- Node محلی `v24.22.2` است در حالی که repository، Node `>=26.15.1 <27` را اعلام می‌کند؛ build و تست‌های بالا با همین Node موفق شدند.

## بازبینی نهایی و ریسک‌های باقی‌مانده

- diff شامل 9 فایل و فقط تغییرات فاز B1 است؛ هیچ dependency یا secret افزوده نشده است.
- API deployment واقعی و CSP/route باید با Vercel preview تأیید شوند.
- API آینده فقط پس از provider review و consent صریح می‌تواند پردازش remote انجام دهد؛ در این کد provider production وجود ندارد.
- گفتگو به نشست مرورگر و revision فعال محدود است؛ تغییر revision گفتگوی تازه‌ای می‌سازد.
