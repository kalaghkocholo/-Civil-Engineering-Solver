# گزارش اعتبارسنجی مستقل EAS5 — فاز ۱

> اصلاح دامنه‌ی شواهد در ۲۴ دسامبر ۲۰۲۶: نسخه‌ی این گزارش که پیش‌تر ثبت شده بود، ماتریس‌های پایه‌ی TypeScript را بررسی می‌کرد، اما ماتریس‌های دوران، انتقال و مقیاس را در Python دوباره می‌ساخت. بنابراین نتایج ناوردایی آن نسخه، آزمون مستقیم خروجی TypeScript نبودند. آزمون‌های جهش آن نسخه نیز مرجع Python را تغییر می‌دادند. این محدودیت تاریخی حفظ شده و ادعاهای آن به‌عنوان شواهد TypeScript محسوب نمی‌شوند. شرح اصلاح و نتایج بازاجرا در [گزارش رفع شکاف‌ها](EAS5-phase1-validation-gap-fixes-report-fa.md) ثبت شده است.

تاریخ اجرا: ۲۴ دسامبر ۲۰۲۶

دامنه: مودهای جسم صلب، طیف ویژه، ناوردایی چارچوب/دوران، انتقال مختصات، مقیاس هندسه و حساسیت آزمون به جهش کنترل‌شده. سند مبنای [بازبینی مستقل EAS5](EAS5-deep-review-2026-12-24-fa.md) دست‌نخورده باقی مانده است. هیچ فرمول FEM، تنظیم پیش‌فرض، tolerance تولیدی یا مسیر انتخاب Production تغییر نکرده است.

## روش و معیارهای پذیرش

آزمون مستقل NumPy روی سه هندسه‌ی affine، skew و محدبِ شدیداً اعوجاج‌یافته اجرا شد؛ هر سه هندسه در Plane Stress و Plane Strain بررسی شدند. شش ماتریس سختی صادرشده از آزمون TypeScript به‌عنوان داده ورودی بررسی شدند. NumPy آن‌ها را با بازسازی مستقل ۳×۳ مقایسه کرد و طیف ویژه و مودهای صلب را مستقلاً محاسبه کرد.

برای طیف، از مقادیر ویژه‌ی خامِ بخش متقارن ماتریس استفاده شد؛ هیچ مقدار ویژه‌ای clamp نشد. مقیاس نرمال‌سازی `max(abs(eigenvalues))` است. سه مقدار با قدرمطلق ≤ 1e-10 برابر مقیاس، مود صلب محسوب می‌شوند؛ پنج مقدار > 1e-10 برابر مقیاس باید مثبت باشند.

| بررسی | آستانه |
|---|---:|
| مقدار ویژه‌ی مود صلب، نسبی به بزرگ‌ترین مقدار ویژه | `abs(lambda / scale) ≤ 1e-10` |
| مود تغییرشکل مثبت، نسبی به بزرگ‌ترین مقدار ویژه | `lambda / scale > 1e-10` |
| خطای کوواریانس سختی و خطای انرژی دوران | ≤ 1e-10 |
| خطای سختی و میدان پس از انتقال مختصات | ≤ 1e-8 |
| خطای سختی و میدان پس از تغییر مقیاس هندسه | ≤ 1e-10 |
| تطابق ماتریس TypeScript با بازسازی NumPy | ≤ 1e-10 |
| جهش منفی کنترل | باقیمانده مود صلب پس از جهش > 1e-6 |

چهار زاویه‌ی دوران `17°`, `31°`, `67°`, `123°` اعمال شدند. مختصات با دو offset بزرگ `(1e6, -2e6)` و `(-3e6, 1.5e6)` منتقل شدند. هندسه در ضرایب `1e-2` و `1e2` مقیاس شد؛ جابه‌جایی نیز به همان ضریب تغییر کرد تا کرنش فیزیکی ثابت بماند. ضخامت `0.2` در مقیاس‌دادن مختصات ثابت ماند؛ ناوردایی سختی 2D در این آزمون وابسته به همین فرض است.

جهش منفی، فقط `K[0,0]` را ۱٪ افزایش می‌دهد. این یک کنترل محدود برای حساسیت verifier است، نه پوشش جامع جهش‌های کد.

## نتایج

در هر ۶ حالت، دقیقاً ۳ مقدار ویژه‌ی نزدیک صفر و ۵ مقدار ویژه‌ی تغییرشکل مثبت ثبت شدند. بیشینه باقیمانده‌ی نرمال‌شده‌ی مودهای جسم صلب `6.942e-17` بود. بیشینه‌ی اختلاف نسبی بین ماتریس TypeScript و بازسازی مستقل NumPy `5.538e-16` بود.

| سنجه | بیشینه مشاهده‌شده | آستانه | نتیجه |
|---|---:|---:|---|
| خطای کوواریانس سختی دوران | `5.402e-16` | `1e-10` | PASS |
| اختلاف انرژی پس از دوران | `2.624e-15` | `1e-10` | PASS |
| اختلاف سختی پس از انتقال | `1.542e-10` | `1e-8` | PASS |
| اختلاف کرنش پس از انتقال | `3.418e-10` | `1e-8` | PASS |
| اختلاف تنش پس از انتقال | `6.329e-10` | `1e-8` | PASS |
| اختلاف سختی پس از مقیاس هندسه | `4.097e-16` | `1e-10` | PASS |
| اختلاف کرنش پس از مقیاس هندسه | `5.079e-16` | `1e-10` | PASS |
| اختلاف تنش پس از مقیاس هندسه | `1.027e-15` | `1e-10` | PASS |
| باقیمانده مود صلب پس از جهش ۱٪ | `2.691e-4` تا `4.433e-4` | باید `> 1e-6` باشد | ۶/۶ جهش شناسایی شد؛ PASS |

نتیجه‌ی کلی مستقل: **PASS، شش حالت از شش حالت**. مقادیر ویژه‌ی خام، مقیاس نرمال‌سازی، آستانه‌ها و نتیجه‌ی هر زاویه/offset/ضریب در [eas5-independent-validation-phase1.json](../../verification/eas5/eas5-independent-validation-phase1.json) موجودند.

## آزمون‌ها و گردش‌کار

| فرمان | نتیجه |
|---|---|
| `npx vitest run src/fem/q4-eas5.test.ts` | PASS، ۱ فایل و ۲۳ آزمون |
| `npx vitest run src/fem/q4-eas5.test.ts src/fem/benchmarks/q4-eas5-reference.test.ts src/fem/benchmarks/q4-eas5-multi-element-reference.test.ts src/fem/benchmarks/q4-eas5-nonaffine-boundary-value.test.ts src/fem/benchmarks/q4-eas5-mesh-convergence.test.ts` | PASS، ۵ فایل و ۳۸ آزمون |
| `/usr/bin/python3.12 -m unittest discover -s verification/eas5 -p 'test*.py' -v` | PASS، ۸ آزمون |
| `/usr/bin/python3.12 verification/eas5/verify_eas5_independent_validation.py --typescript-json artifacts/q4-locking/eas5-typescript-reference.json --output verification/eas5/eas5-independent-validation-phase1.json` | PASS، ۳ هندسه × ۲ حالت ماده؛ ۶ ماتریس TypeScript بررسی شدند |
| `/usr/bin/python3.12 verification/eas5/run_eas5_quadrature_conditioning_study.py --output artifacts/q4-locking/eas5-quadrature-conditioning-study.json` | PASS، ۹ حالت؛ مرجع مرتفع همگرا در ۶ حالت |
| `/usr/bin/python3.12 verification/eas5/run_eas5_mesh_quadrature_study.py --output artifacts/q4-locking/eas5-mesh-quadrature-study.json` | PASS، ۴۸ مقایسه‌ی لازم، ۰ شکست و ۰ مورد نامعین؛ ۱۲ استثنا فقط به‌علت نداشتن سطح refinement بعدی در ریزترین شبکه |
| `/usr/bin/python3.12 verification/eas5/verify_eas5_element_reference.py --typescript-json artifacts/q4-locking/eas5-typescript-reference.json --output artifacts/q4-locking/eas5-independent-reference-summary.json` | PASS، ۶ حالت؛ بیشینه خطای ماتریس `5.560e-16`، نمونه‌ی میدان `8.408e-12`، شرط H برابر `792.201` |
| `/usr/bin/python3.12 verification/eas5/verify_eas5_multi_element_patch.py --typescript-json artifacts/q4-locking/eas5-multi-patch-typescript-reference.json --output artifacts/q4-locking/eas5-multi-patch-independent-reference-summary.json` | PASS، ۲ حالت |
| `/usr/bin/python3.12 verification/eas5/verify_eas5_nonaffine_boundary_value.py --typescript-json artifacts/q4-locking/eas5-nonaffine-typescript-reference.json --output artifacts/q4-locking/eas5-nonaffine-independent-reference-summary.json` | PASS، ۲ حالت |
| `/usr/bin/python3.12 verification/eas5/verify_eas5_mesh_convergence_opensees.py --typescript-jsonl artifacts/q4-locking/eas5-mesh-convergence-typescript-reference.jsonl --output artifacts/q4-locking/eas5-mesh-convergence-opensees-summary.json --csv artifacts/q4-locking/eas5-mesh-convergence-opensees-summary.csv` | PASS، ۸ حالت OpenSees؛ Q4 استاندارد با OpenSees در حد دقت ماشین تطبیق داشت |
| `/usr/bin/python3.12 verification/eas5/diagnose_eas5_mesh_gauss9_roundoff.py --typescript-jsonl artifacts/q4-locking/eas5-mesh-gauss9-typescript-reference.jsonl --output artifacts/q4-locking/eas5-mesh-gauss9-roundoff-diagnostic.json` | اجرا شد؛ تشخیصی است و gate پذیرش را تغییر نمی‌دهد |
| `/usr/bin/python3.12 verification/eas5/verify_eas5_mesh_gauss9_fields.py --typescript-jsonl artifacts/q4-locking/eas5-mesh-gauss9-typescript-reference.jsonl --output artifacts/q4-locking/eas5-mesh-gauss9-field-summary.json --csv artifacts/q4-locking/eas5-mesh-gauss9-fields.csv` | PASS در رکوردهای گزارش‌شده |
| `npm run typecheck` | PASS |
| `npm run build` | PASS؛ Vite هشدار اندازه‌ی chunkهای بزرگ‌تر از ۵۰۰ kB را چاپ کرد |

فرمان `python` پیش‌فرض NumPy نداشت؛ آزمون‌های Python موفق با `/usr/bin/python3.12` و NumPy 2.2.3 اجرا شدند. OpenSeesPy در sandbox اجازه‌ی راه‌اندازی MPI/socket نداشت؛ اجرای همان فرمان با اجازه‌ی محیطی بالاتر موفق شد.

خروجی‌های مفصل گردش‌کار زیر `artifacts/q4-locking/` ساخته شدند و در CI نیز artifact می‌شوند. شواهد پایدار فاز ۱ در مسیر `verification/eas5/eas5-independent-validation-phase1.json` نگهداری می‌شود.

## فایل‌های تغییر‌یافته

- `.github/workflows/q4-locking-evidence.yml` — اجرای verifier جدید با ماتریس‌های TypeScript صادرشده و ذخیره‌ی JSON آن.
- `verification/eas5/verify_eas5_independent_validation.py` — تحلیل NumPy، طیف ویژه، دوران، انتقال، مقیاس و جهش منفی.
- `verification/eas5/test_independent_validation.py` — آزمون‌های پوشش، داده‌ی ناقص/غیرمتناهی و حساسیت verifier.
- `verification/eas5/eas5-independent-validation-phase1.json` — شواهد ماشین‌خوان.
- `docs/verification/EAS5-independent-validation-phase1-report-fa.md` — این گزارش فارسی.

## محدودیت‌های علمی حل‌نشده

این بررسی شواهد عددی برای سه هندسه و دو حالت ماده در الاستیسیته‌ی خطی کوچک‌کرنش فراهم می‌کند؛ اعتبار عمومی EAS5، صلاحیت برای تحلیل غیرخطی، تغییرشکل بزرگ یا تماس را ثابت نمی‌کند. پوشش شکل و خواص ماده محدود است. پایداری quadrature برای هندسه‌های شدیداً اعوجاج‌یافته و مقایسه‌ی quadrature با خطای refinement برای همه کمیت‌های مهندسی همچنان نیازمند مطالعه است. در conditioning study، مرجع مرتفع برای ۳ مورد از ۹ حالت همگرا نشد. صلاحیت‌سنجی مستقل تنش در نقاط نزدیک صفر، از جمله `sigma_yy`، نیز باز است. EAS5 همچنان experimental/opt-in و Q4 استاندارد همچنان baseline تولیدی است.

## شاخه و commit

شاخه: `eas5-independent-validation-phase1`. SHA commit پیاده‌سازی کامل: `0eb84714719680971cdc1c5baa11752595966dda`. SHA نهایی ثبت‌کننده‌ی این گزارش از Git log شاخه قابل مشاهده است.
