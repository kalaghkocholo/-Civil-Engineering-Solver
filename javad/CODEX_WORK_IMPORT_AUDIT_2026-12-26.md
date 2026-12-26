# گزارش انتقال جامع کارهای Codex از مخزن همکار — ۲۶ دسامبر ۲۰۲۶

## تصمیم انتقال

در این انتقال، قبولی یا شکست آزمون‌ها شرط ورود فایل‌ها نبوده است. تمام تغییرات ثبت‌شده‌ای که در درخت فعلی `main` مخزن مقصد وجود نداشتند، از شاخه‌های کاری موجود جمع‌آوری شده‌اند. تغییرات تکراری یا نسخه‌های قدیمی‌تر که در `main` مقصد موجود بودند دوباره جایگزین نشده‌اند.

## مخازن و commitها

- مقصد: `kalaghkocholo/-Civil-Engineering-Solver`
- والد commit مقصد: `89d08949f116946c021b6c1aa30cb9384e6fb809`
- منبع: `jsakhaei61/-Civil-Engineering-Solver`
- شاخهٔ EAS5 Phase IV: `eas5-phase4-macneal-trapezoid-qualification` — `d999fbdb232ac44f2182d36e3701f369e50bf70a`
- شاخهٔ EAS5/CalculiX/Cook: `eas5-phase3-cook-calculix-execution` — `92a924e030d5fcd4980aca1478149ff45fc62dfd`
- شاخهٔ hardening: `eas5-verification-gate-hardening` — `3b69f0a4b5bd3a4bdb31907074d277db00e71962`

## بسته‌های منتقل‌شده

1. **EAS5 Phase I — میدان‌های تبدیل‌یافته:** خروجی TypeScript و verifier مستقل NumPy برای میدان‌های تنش/کرنش در هندسه‌های affine، skew و اعوجاج‌یافته، تحت چرخش، انتقال و مقیاس؛ کنترل‌های منفی و گزارش شواهد.
2. **Phase II — چندالمانی و همگرایی:** بهبود مطالعهٔ mesh convergence، پایداری QoI غیرتک‌نوا و probe تنش در مختصات فیزیکی.
3. **Phase III — مقایسهٔ مستقل و CalculiX:** workflowها، تست‌ها، گزارش‌ها و اسکریپت‌های اجرای cross-engine برای EAS5/CPS8 و Cook membrane/CPS8.
4. **Phase III — ممیزی مهندسی و قرارداد Cook:** گزارش‌های ممیزی قرارداد فیزیکی، پروتکل اجرا، خلاصهٔ نتایج و کنترل‌های بار/هندسه.
5. **Phase IV — MacNeal trapezoid:** سند وظیفهٔ qualification با تفکیک منبع MacNeal از مقالهٔ Hamadi؛ سند عمداً benchmark contract را تعریف می‌کند و ادعای قبولی EAS5 یا مقدار مرجع تأییدنشده نمی‌کند.
6. **EAS5 verification gate hardening:** شاخه بررسی شد؛ تغییرات مرتبط آن در main موجود یا با نسخهٔ جدیدتر Phase IV پوشش داده شده بود. workflow موجود main حفظ شد، چون علاوه بر gateها، اجرای verifier مستقل Phase I را نیز داشت.

## فهرست ۳۳ مسیر کد و مدرک واردشده

### از شاخهٔ EAS5 Phase IV (۲۰ مسیر)

- `.github/workflows/eas5-phase1-field-validation.yml`
- `docs/verification/EAS5-phase1-field-validation-report-fa.md`
- `docs/verification/EAS5-phase4-macneal-trapezoid-task.md`
- `src/PlaneStressQ4Workspace.tsx`
- `src/fem/benchmarks/q4-eas5-reference.test.ts`
- `src/fem/plane-stress-q4-sparse.test.ts`
- `src/fem/plane-stress-q4.test.ts`
- `src/fem/q4-eas5.ts`
- `src/fem/q4-formulation-advisor.test.ts`
- `src/fem/q4-formulation-advisor.ts`
- `src/fem/q4-mesh-convergence.test.ts`
- `src/fem/q4-mesh-convergence.ts`
- `src/fem/q4-path-probe.test.ts`
- `src/fem/q4-path-probe.ts`
- `src/project.test.ts`
- `src/project.ts`
- `verification/eas5/results/eas5-phase1-field-validation.json`
- `verification/eas5/test_independent_validation.py`
- `verification/eas5/verify_eas5_element_reference.py`
- `verification/eas5/verify_eas5_independent_validation.py`

### از شاخهٔ EAS5/CalculiX/Cook (۱۳ مسیر)

- `.github/workflows/cook-calculix-cps8.yml`
- `.github/workflows/eas5-calculix-cps8.yml`
- `docs/verification/EAS5-phase3-calculix-cook-cross-engine-report-fa.md`
- `docs/verification/EAS5-phase3-calculix-cps8-cross-engine-report-fa.md`
- `docs/verification/EAS5-phase3-cook-calculix-execution-protocol-fa.md`
- `docs/verification/EAS5-phase3-cook-membrane-contract-audit-fa.md`
- `docs/verification/EAS5-phase3-independent-engineering-audit-fa.md`
- `docs/verification/eas5-phase3-calculix-cps8-summary.json`
- `src/fem/benchmarks/cook-calculix-cps8-reference.test.ts`
- `src/fem/benchmarks/eas5-calculix-cps8-reference.test.ts`
- `verification/calculix/cook-cps8/cook-cps8-summary.json`
- `verification/calculix/cook-cps8/run_calculix_cook_cps8.py`
- `verification/calculix/eas5-cps8/run_calculix_cps8_ic3.py`

### بررسی شاخهٔ hardening

فایل `.github/workflows/q4-locking-evidence.yml` به‌صورت نسخهٔ شاخه جایگزین نشد؛ نسخهٔ موجود در main کامل‌تر بود و مرحلهٔ اجرای `verify_eas5_independent_validation.py` را نیز داشت. نسخهٔ main حفظ شد تا آن مرحله از دست نرود.

## شاخه‌های دیگر

- معماری دستیار، Canvas integration، EAS5 independent validation، validation-gap fixes و qualification-safety-traceability در مقایسه با `main` مقصد کار جدیدِ غایب از درخت مقصد نداشتند یا تغییرشان در بسته‌های بالاتر پوشش داده شد.
- شاخه‌های phase1/phase2، CalculiX CPS8، Cook cross-engine، independent audit و qualification remediation در بسته‌های Phase IV و Cook پوشش داده شدند؛ نسخه‌های قدیمی‌ترشان دوباره اعمال نشد.
- فاز B1 دستیار Canvas پیش‌تر در commit `89d08949` وارد شده بود و در این انتقال دوباره جایگزین نشد.

## حفظ تغییرات موجود و مواردی که عمداً جایگزین نشدند

- فایل `src/input/InputWorkspace.tsx` در مقصد شامل اتصال B1 است؛ نسخهٔ شاخه‌های EAS5 این اتصال را ندارد، بنابراین فایل مقصد حفظ شد.
- `src/App.tsx` در شاخه‌های منبع نسخهٔ قدیمی‌تر از مقصد بود؛ نسخهٔ مقصد حفظ شد.
- هیچ branch جدیدی ساخته نشد و هیچ branchی حذف نشد.
- مخزن منبع هیچ تغییری نکرد.
- هیچ dependency یا package manifest در این انتقال تغییر نکرد.

## ایمنی و وضعیت مهندسی

- کد مشاور فرمول‌بندی در نسخهٔ منتقل‌شده، `standard` را به‌عنوان انتخاب خودکار نگه می‌دارد؛ متن آن تصریح می‌کند EAS5 آزمایشی و فقط با انتخاب صریح تحلیل‌گر قابل استفاده است.
- EAS5 به‌دلیل ورود این کدها production-qualified تلقی نمی‌شود.
- نتایج قبلی گزارش‌شده در فایل‌های فارسی حفظ شده‌اند، اما آن‌ها نتیجهٔ اجرای commitهای قبلی‌اند، نه اثبات CI برای این commit تلفیقی.
- برای commitهای فعلی شاخه‌های Phase IV، Cook و hardening در GitHub check-runs ثبت نشده بود. بنابراین هیچ ادعایی مبنی بر موفقیت آزمون‌های همین ترکیب جدید مطرح نمی‌شود.
- طبق درخواست، حتی آزمون‌های شکست‌خورده یا اجرا‌نشده حذف یا فیلتر نشده‌اند. اکنون باید CI روی `main` مقصد اجرا شود؛ هر شکست باید به‌عنوان کار باقی‌مانده ثبت و اصلاح شود، نه اینکه فایل مربوطه حذف شود.

## نتیجه

۳۳ مسیر کد/مدرک غایب از `main` مقصد به همراه این گزارش، در یک commit انتقال جمع‌آوری شدند. یک commit کوچک بعدی نیز workflow موجود را از نظر از دست نرفتن verifier مستقل بازگرداند؛ در وضعیت نهایی محتوای آن workflow همان نسخهٔ کامل قبلی main است. این commit یک انتقال جامع از کارهای ثبت‌شدهٔ قابل‌مشاهده در شاخه‌های GitHub است؛ تغییرات محلیِ commit‌نشده در Codespace دوست، از راه GitHub قابل مشاهده نبودند و در این انتقال ادعا نمی‌شود.
