# گزارش رفع شکاف‌های اعتبارسنجی EAS5 فاز ۱

تاریخ اجرا: ۲۴ دسامبر ۲۰۲۶  
شاخه: `eas5-phase1-validation-gap-fixes`  
مبنای شاخه: `eas5-independent-validation-phase1`  
SHA کامیت پیاده‌سازی و نتایج: `267118268d81a153cb720e9c95a7d1306bc8593c`

## تغییرات

مسیر صدور موجود در آزمون TypeScript توسعه یافت تا برای هر یک از سه هندسه و دو فرمول‌بندی، ماتریس سختی واقعی EAS5 را پس از دوران‌های ۱۷، ۳۱، ۶۷ و ۱۲۳ درجه، انتقال‌های بزرگ و مقیاس‌های `1e-2` و `1e2` صادر کند. همان خروجی، کنترل منفی‌ای دارد که در آن درایه‌ی `K[0,0]` ماتریس TypeScript یک درصد افزایش یافته است. هیچ فرمول حل‌گر یا رفتار تولیدی Q4 استاندارد تغییر نکرده و EAS5 آزمایشی و opt-in باقی می‌ماند.

verifier مستقل NumPy ماتریس‌های صادرشده را مصرف می‌کند. کوواریانس دوران و انرژی از ماتریس‌های TypeScript اصلی و چرخیده محاسبه می‌شوند. اختلاف سختی دوران، انتقال و مقیاس نیز از ماتریس‌های TypeScript متناظر محاسبه می‌شود. مقایسه‌ی ماتریس پایه با بازسازی NumPy همچنان برقرار است. verifier جهش را از ورودی صادرشده‌ی TypeScript می‌خواند و باقیمانده‌ی مود صلب آن از آستانه‌ی رد بیشتر می‌شود.

تحلیل میدان بازیابی‌شده پس از انتقال و مقیاس همچنان فقط با مرجع Python انجام می‌شود؛ این گزارش آن را شاهد اجرای TypeScript نمی‌شمارد. آزمون Python همچنین شناسه‌ی تکراری را صریحاً رد می‌کند، حتی وقتی هر شش شناسه‌ی مورد انتظار هم در ورودی حاضر باشند.

## نتایج راستی‌آزمایی

| فرمان | نتیجه |
|---|---|
| `EAS5_REFERENCE_EMIT=1 npx vitest run src/fem/benchmarks/q4-eas5-reference.test.ts --reporter=dot` | PASS، ۳ آزمون؛ ماتریس‌های پایه و تبدیل‌شده‌ی TypeScript و ماتریس جهش‌یافته را صادر کرد. |
| `npx vitest run src/fem/q4-eas5.test.ts src/fem/benchmarks/q4-eas5-reference.test.ts --reporter=dot` | PASS، ۲ فایل و ۲۶ آزمون. |
| `/usr/bin/python3.12 -m unittest discover -s verification/eas5 -p 'test_independent_validation.py' -v` | PASS، ۳ آزمون؛ شامل شناسه‌های تکراری همراه با مجموعه‌ی کامل شناسه‌های مورد انتظار. |
| `/usr/bin/python3.12 verification/eas5/verify_eas5_independent_validation.py --typescript-json /tmp/eas5-typescript-export.json --output /tmp/eas5-independent-validation.json` | PASS، ۳ هندسه و ۶ ترکیب هندسه/فرمول‌بندی. ورودی JSON در فرمان Vitest بالا صادر شد. |
| `npm run typecheck` | PASS. |
| `npm run build` | PASS؛ Vite هشدار موجود درباره‌ی chunkهای بزرگ‌تر از ۵۰۰ kB را چاپ کرد. |

بیشترین اختلاف نسبی کوواریانس دوران سختی `6.148e-16` و بیشترین اختلاف نسبی انرژی دوران `1.749e-15` بود. بیشترین اختلاف سختی پس از انتقال `1.922e-10` و پس از مقیاس `3.303e-16` بود. شش مورد از شش جهش ماتریس صادرشده رد شدند؛ آستانه‌ی باقیمانده‌ی مود صلب `1e-6` است. جزئیات تمام موارد، آستانه‌ها و فرمان‌ها در [نتایج JSON](../../verification/eas5/results/eas5-phase1-validation-gap-fixes.json) آمده است.

## حدود ادعا و سابقه

شواهد تازه فقط سه هندسه و دو فرمول‌بندی الاستیسیته‌ی خطی کوچک‌کرنش را می‌پوشاند. ناوردایی میدان بازیابی‌شده پس از انتقال و مقیاس در TypeScript هنوز اثبات نشده است. این نتایج صلاحیت عمومی EAS5، رفتار غیرخطی یا تغییرشکل بزرگ را اثبات نمی‌کنند.

گزارش تاریخی فاز ۱ و شکست‌ها/محدودیت‌های قبلی آن حذف یا بازنویسی نشده‌اند. به گزارش پیشین یادداشت اصلاح دامنه اضافه شد: ماتریس‌های تبدیل‌شده و جهش در آن نسخه از Python بودند و نباید به‌عنوان آزمون مستقیم TypeScript گزارش شوند. این گزارش جدید نتایج اصلاح‌شده را از سابقه جدا می‌کند.

## فایل‌های تغییرکرده

- `src/fem/benchmarks/q4-eas5-reference.test.ts` — صدور سختی‌های TypeScript برای هندسه‌های تبدیل‌شده و کنترل منفی.
- `verification/eas5/verify_eas5_independent_validation.py` — ارزیابی ماتریس‌های تبدیل‌شده و جهش صادرشده؛ تفکیک شواهد TypeScript از مرجع Python؛ رد شناسه‌ی تکراری.
- `verification/eas5/test_independent_validation.py` — آزمون رگرسیون شناسه‌های تکراری.
- `docs/verification/EAS5-independent-validation-phase1-report-fa.md` — اصلاح دامنه‌ی ادعاهای گزارش تاریخی، بدون پاک‌کردن سابقه.
- `docs/verification/EAS5-phase1-validation-gap-fixes-report-fa.md` — این گزارش.
- `verification/eas5/results/eas5-phase1-validation-gap-fixes.json` — فرمان‌ها و نتایج ماشین‌خوان.

