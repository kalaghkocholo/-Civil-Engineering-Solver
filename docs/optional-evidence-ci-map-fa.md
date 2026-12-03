# نقشه اجرای آزمون‌های شواهد اختیاری در CI

## هدف

هفت آزمون سنگین/وابسته به محیط در اجرای عادی `npm test` عمداً opt-in هستند. بنابراین عدد `skipped` در CI اصلی به‌تنهایی به معنی بی‌آزمون‌بودن قابلیت نیست؛ هر خانواده باید از گردش‌کار تخصصی خودش اجرا شود. این سند مسیر قابل‌ردیابی اجرای آن‌ها را مشخص می‌کند.

## نگاشت آزمون به گردش‌کار

| آزمون opt-in | متغیر فعال‌سازی | گردش‌کار تخصصی |
|---|---|---|
| Q4 Inglis production | `RUN_INGLIS_PRODUCTION=1` | `.github/workflows/inglis-benchmark.yml` |
| Inglis achieved-DOF budget | `RUN_INGLIS_DOF_BUDGET_PRODUCTION=1` | `.github/workflows/inglis-dof-budget.yml` |
| Q4 locking production study | `RUN_Q4_LOCKING_STUDY=1` | `.github/workflows/q4-locking-evidence.yml` |
| Q4 sparse solver comparison | `RUN_Q4_SOLVER_COMPARISON=1` | `.github/workflows/q4-sparse-solver-comparison.yml` |
| Q4 sparse ordering production | `RUN_Q4_ORDERING_PRODUCTION=1` | `.github/workflows/q4-sparse-ordering.yml` |
| SuiteSparse AMD WASM integration | `RUN_SUITE_SPARSE_AMD_INTEGRATION=1` | `.github/workflows/suitesparse-amd-wasm.yml` |
| Q4 + SuiteSparse AMD integration | `RUN_SUITE_SPARSE_AMD_INTEGRATION=1` | `.github/workflows/suitesparse-amd-wasm.yml` |

## نحوه اجرا

- گردش‌کارها از تب **Actions** مخزن و با گزینه **Run workflow** قابل اجرای دستی هستند.
- گردش‌کارهای Inglis، locking، sparse comparison و sparse ordering تنظیمات منابع/تکرار را در ورودی‌های workflow می‌گیرند.
- گردش‌کار SuiteSparse AMD ابتدا وابستگی‌های native و Emscripten را نصب می‌کند، WASM را می‌سازد، سپس integration واقعی و smoke مرورگر Chromium را اجرا می‌کند. اجرای صرف تست Vitest بدون ساخت ماژول WASM جایگزین این مسیر نیست.
- گردش‌کارهای تخصصی، لاگ و داده‌های عددی را به‌عنوان Artifact نگه می‌دارند؛ مدت نگهداری در تنظیمات فعلی ۹۰ روز است.

## سیاست CI

1. CI اصلی باید سریع و قابل‌تکرار بماند؛ آزمون‌های پرهزینه در آن به‌صورت پیش‌فرض فعال نمی‌شوند.
2. هر متغیر opt-in باید دقیقاً در گردش‌کار تخصصی متناظر فعال شود؛ فعال‌سازی سراسری همه متغیرها در CI اصلی مجاز نیست.
3. وضعیت `skipped` در CI اصلی باید همراه با وضعیت آخرین اجرای گردش‌کار تخصصی تفسیر شود.
4. نتیجه‌ی یک اجرای قدیمی، موفقیت commit جدید را اثبات نمی‌کند. برای پذیرش هر تغییر مؤثر بر این خانواده‌ها، گردش‌کار متناظر باید روی همان commit یا commit بعدیِ شامل اصلاح اجرا و سبز شود.
5. قبولی این آزمون‌ها فقط شواهد همان مطالعه و دامنه‌ی آن است؛ به‌تنهایی مجوز ارتقای solver یا ادعای صلاحیت عمومی/Production نیست.

## محدودیت فعلی

گردش‌کارهای تخصصی در مخزن موجودند و triggerهای push محدود به مسیرهای مرتبط و اجرای دستی دارند. این سند آن‌ها را به CI اصلی تبدیل نمی‌کند و تضمین نمی‌کند که هر push همه‌ی مطالعات سنگین را اجرا کند. مسئولیت اجرای دستی/مبتنی بر تغییر مسیر و ثبت لینک Artifact باید در فرایند qualification حفظ شود.
