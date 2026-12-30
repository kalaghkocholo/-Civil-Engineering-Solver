# گزارش پیاده‌سازی متن به Draft مهندسی

## نتیجه

- در بوم ورودی Civil پنل فارسی‌محور متن به Draft اضافه شد؛ نمایش موبایل و جهت متن خودکار دارد.
- parser قطعی برای جمله‌های صریح گره، عضو خرپا، تکیه‌گاه گیردار و بار گره‌ای ساخته شد. رقم‌های فارسی، عربی و لاتین، و واحدهای طول، سطح و نیرو پشتیبانی می‌شوند. واحد یا عبارت پشتیبانی‌نشده حفظ و به‌صورت مورد نیازمند رسیدگی نمایش داده می‌شود.
- داده‌ها به `EngineeringModelDocument`، سند شواهد و `EngineeringModelDraft` موجود متصل‌اند. هر تغییر مدل با شناسه شواهد خط متن پیوند می‌خورد. اطلاعات ضروری ناقص Draft را مسدود می‌کند.
- Draft در مرورگر ذخیره می‌شود. تأیید صریح کاربر تنها راه تبدیل Draft بازبینی‌شده به نسخه مدل تأییدشده است؛ اجرای Solver از پنل فعال نیست.

## فایل‌های تغییرکرده

- `src/engineering/text-to-draft.ts`
- `src/engineering/text-to-draft.test.ts`
- `src/engineering/TextEngineeringDraftPanel.tsx`
- `src/engineering/text-engineering-draft.css`
- `src/engineering/engineering-model-draft.ts`
- `src/input/InputWorkspace.tsx`

## بررسی‌ها

- `npm run typecheck` — موفق
- تست‌های مسیر متن و Draft و workflow — ۱۱ تست موفق
- `npm run build` — موفق؛ Vite هشدار chunk بزرگ موجود را چاپ کرد.
- اجرای کامل `npm test -- --pool=threads --maxWorkers=2 --reporter=dot` پایان یافت: ۱۷۰ فایل پاس، ۱۱ فایل skip، ۱ فایل fail؛ ۱۱۷۹ تست پاس، ۱۱ skip. تنها شکست، timeout ۱۸۰ ثانیه‌ای تست benchmark موجود `src/fem/benchmarks/q4-locking-study.test.ts` بود.

## محدودیت‌های باقی‌مانده

- پشتیبانی متن فعلاً به دستورهای صریح خرپای دوبعدی با دستور زبان نمونه در پنل محدود است؛ تفسیر معنایی Provider وصل نشده است.
- اتصال خروجی این پنل به classification، expert-decision و مسیر اجرای Solver تکمیل نشده؛ پنل عمداً نتیجه حل نمی‌سازد.
- اصلاح مدل از راه ویرایش متن و بازسازی Draft انجام می‌شود؛ ویرایش مستقیم فیلدهای مدل و تأیید جداگانه هر تغییر هنوز ارائه نشده است.
