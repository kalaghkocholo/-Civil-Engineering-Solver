# گزارش اعتبارسنجی مستقل EAS5 — فاز ۱

تاریخ اجرا: ۲۴ دسامبر ۲۰۲۶

دامنه: ناوردایی دوران صلب، سه مود جسم صلب و حساسیت آزمون به جهش کنترل‌شده در سختی. این اعتبارسنجی صرفاً در harness و آزمون‌ها انجام شده است؛ فرمول‌های FEM، تنظیمات پیش‌فرض، تحمل‌ها و مسیر Production تغییر نکرده‌اند. سند مبنای [بازبینی مستقل EAS5](EAS5-deep-review-2026-12-24-fa.md) حفظ شده است.

## روش و معیارهای پذیرش

یک بازسازی NumPy مستقل با انتگرال‌گیری سختی ۳×۳ روی سه هندسه affine، skew و محدبِ شدیداً اعوجاج‌یافته اجرا شد. هر هندسه در Plane Stress و Plane Strain بررسی شد؛ در مجموع ۶ حالت ماده/هندسه.

| بررسی | معیار از پیش تعیین‌شده |
|---|---:|
| باقیمانده نسبی مودهای جسم صلب | ≤ 1e-10 |
| خطای نسبی Frobenius در کوواریانس سختی دوران | ≤ 1e-10 |
| اختلاف نسبی انرژی پس از دوران | ≤ 1e-10 |
| تشخیص جهش سختی | باقیمانده مود صلب پس از جهش > 1e-6 |

دوران آزمون ۳۱ درجه است. جهش حساسیت، فقط `K[0,0]` را ۱٪ افزایش می‌دهد؛ آزمون باید نسخه جهش‌یافته را با باقیمانده مود صلب رد کند.

## نتایج مستقل

| شاخص | کمینه | بیشینه | نتیجه |
|---|---:|---:|---|
| باقیمانده نسبی سه مود صلب | 3.483e-17 | 8.471e-17 | PASS |
| خطای کوواریانس سختی | 2.255e-16 | 5.402e-16 | PASS |
| اختلاف نسبی انرژی دوران‌یافته | 2.016e-16 | 3.096e-15 | PASS |
| باقیمانده مود صلب پس از جهش ۱٪ | 2.691e-4 | 4.433e-4 | جهش در هر ۶ حالت شناسایی شد؛ PASS |

نتیجه کلی: **PASS، ۶ از ۶ حالت**. داده‌های کامل و مقادیر هر حالت در [eas5-independent-validation-phase1.json](../../verification/eas5/eas5-independent-validation-phase1.json) ثبت شده‌اند.

## اجرای آزمون‌ها و گردش‌کار

| فرمان | نتیجه |
|---|---|
| `npx vitest run src/fem/q4-eas5.test.ts` | PASS، ۱ فایل و ۲۳ آزمون |
| `npx vitest run src/fem/benchmarks/q4-eas5-reference.test.ts src/fem/benchmarks/q4-eas5-multi-element-reference.test.ts src/fem/benchmarks/q4-eas5-nonaffine-boundary-value.test.ts src/fem/benchmarks/q4-eas5-mesh-convergence.test.ts --reporter=verbose --no-color` | PASS، ۴ فایل و ۱۵ آزمون؛ JSON مرجع TypeScript صادر شد |
| `/usr/bin/python3.12 -m unittest discover -s verification/eas5 -p 'test*.py' -v` | PASS، ۷ آزمون |
| `/usr/bin/python3.12 verification/eas5/verify_eas5_independent_validation.py --output verification/eas5/eas5-independent-validation-phase1.json` | PASS، ۶ حالت |
| `/usr/bin/python3.12 verification/eas5/run_eas5_quadrature_conditioning_study.py --output artifacts/q4-locking/eas5-quadrature-conditioning-study.json` | PASS، ۹ حالت؛ مرجع مرتفع همگرا: ۶/۹ |
| `/usr/bin/python3.12 verification/eas5/run_eas5_mesh_quadrature_study.py --output artifacts/q4-locking/eas5-mesh-quadrature-study.json` | PASS، ۴۸ مقایسه لازم، ۰ شکست، ۰ مورد نامعین؛ ۱۲ استثنای انتهای دنباله به دلیل نبود سطح refinement بعدی |
| `/usr/bin/python3.12 verification/eas5/verify_eas5_element_reference.py --typescript-json artifacts/q4-locking/eas5-typescript-reference.json --output artifacts/q4-locking/eas5-independent-reference-summary.json` | PASS، ۶ حالت؛ بیشینه خطای ماتریسی 5.560e-16، بیشینه خطای نمونه میدان 8.408e-12، بیشینه شرط H برابر 792.201 |
| `/usr/bin/python3.12 verification/eas5/verify_eas5_multi_element_patch.py --typescript-json artifacts/q4-locking/eas5-multi-patch-typescript-reference.json --output artifacts/q4-locking/eas5-multi-patch-independent-reference-summary.json` | PASS، ۲ حالت؛ خطاهای ماتریس/میدان تا مرتبه 1e-14 |
| `/usr/bin/python3.12 verification/eas5/verify_eas5_nonaffine_boundary_value.py --typescript-json artifacts/q4-locking/eas5-nonaffine-typescript-reference.json --output artifacts/q4-locking/eas5-nonaffine-independent-reference-summary.json` | PASS، ۲ حالت؛ خطای بیشینه میدان 1.362e-11 |
| `/usr/bin/python3.12 verification/eas5/verify_eas5_mesh_convergence_opensees.py --typescript-jsonl artifacts/q4-locking/eas5-mesh-convergence-typescript-reference.jsonl --output artifacts/q4-locking/eas5-mesh-convergence-opensees-summary.json --csv artifacts/q4-locking/eas5-mesh-convergence-opensees-summary.csv` | PASS، ۸ حالت OpenSees؛ تطابق Q4 استاندارد با OpenSees در حد دقت ماشین |
| `/usr/bin/python3.12 verification/eas5/diagnose_eas5_mesh_gauss9_roundoff.py --typescript-jsonl artifacts/q4-locking/eas5-mesh-gauss9-typescript-reference.jsonl --output artifacts/q4-locking/eas5-mesh-gauss9-roundoff-diagnostic.json` | اجرا شد؛ تشخیصی است و معیار پذیرش را تغییر نمی‌دهد |
| `/usr/bin/python3.12 verification/eas5/verify_eas5_mesh_gauss9_fields.py --typescript-jsonl artifacts/q4-locking/eas5-mesh-gauss9-typescript-reference.jsonl --output artifacts/q4-locking/eas5-mesh-gauss9-field-summary.json --csv artifacts/q4-locking/eas5-mesh-gauss9-fields.csv` | PASS در همه رکوردهای خلاصه‌ی میدان |
| `npm run typecheck` | PASS |
| `npm run build` | PASS؛ Vite هشدار اندازه‌ی chunkهای بزرگ‌تر از ۵۰۰ kB را چاپ کرد |

Python موجود در PATH اولیه NumPy نداشت؛ اجرای موفق Python با `/usr/bin/python3.12` و NumPy 2.2.3 انجام شد. اجرای OpenSeesPy نیازمند MPI/socket بود و پس از اجازه‌ی اجرای خارج از sandbox با موفقیت کامل شد.

خروجی‌های مفصل گردش‌کار زیر مسیر محلی `artifacts/q4-locking/` تولید شدند و در خروجی CI نیز از همین مسیر artifact می‌شوند. JSON پایدار آزمون جدید در مسیر `verification/eas5/` نگهداری شده است.

## فایل‌های تغییر‌یافته

- `.github/workflows/q4-locking-evidence.yml` — اجرای اعتبارسنجی جدید و ذخیره JSON در گردش‌کار EAS5.
- `verification/eas5/verify_eas5_independent_validation.py` — بازسازی NumPy و سنجه‌های دوران، مود صلب و جهش.
- `verification/eas5/test_independent_validation.py` — آزمون واحد PASS/FAIL و حساسیت به جهش.
- `verification/eas5/eas5-independent-validation-phase1.json` — شواهد ماشین‌خوان نتایج.
- `docs/verification/EAS5-independent-validation-phase1-report-fa.md` — این گزارش.

## محدودیت‌های علمی حل‌نشده

این آزمون‌ها، برای سه هندسه و دو حالت ماده‌ی محدود، ناوردایی جبری و وجود مودهای جسم صلب را در پیاده‌سازی مستقل تأیید می‌کنند؛ آن‌ها به‌تنهایی اعتبار فیزیکی عمومی EAS5 یا برتری آن بر Q4 را ثابت نمی‌کنند. پوشش هندسه‌ها و خواص ماده محدود است. پایداری در تحلیل غیرخطی، تغییرشکل بزرگ، تماس و بارگذاری‌های خارج از این مطالعه بررسی نشده است. محدودیت quadrature برای هندسه‌های شدیداً اعوجاج‌یافته، مقایسه‌ی خطای quadrature با خطای refinement برای همه کمیت‌های مهندسی، و صلاحیت‌سنجی مستقل تنش—به‌ویژه `sigma_yy` در نقاط نزدیک صفر—همچنان باز هستند. مرجع quadrature مرتفع برای ۳ مورد از ۹ حالت conditioning study همگرا نشد. EAS5 همچنان experimental/opt-in و Q4 استاندارد همچنان baseline تولیدی است.

## شاخه و انتشار

شاخه‌ی نهایی `eas5-independent-validation-phase1` است. شاخه پس از fetch از remote در دسترس قرار گرفت. SHA commit پیاده‌سازی و آزمون‌ها: `b22ad6fcd36100e7287c81f14b4a142c1f80cd44`. این گزارش فارسی در commit بعدی ثبت می‌شود؛ SHA نهایی آن در تاریخچه‌ی git و پاسخ تحویل درج خواهد شد. گزارش پایه تغییر داده نشده است.
