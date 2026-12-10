# جمع‌بندی Qualification هفت‌آزمونی Q4 — Plane Stress / Plane Strain

**تاریخ جمع‌بندی:** ۱۰ دسامبر ۲۰۲۶  
**نتیجه:** هر هفت محور آزمون، شواهد اجرایی PASS دارند؛ وضعیت کلی CI مخزن به‌علت یک شکست قدیمی و خارج از دامنه در Sketch همچنان FAIL است. این دو وضعیت نباید با هم اشتباه شوند.

## جدول نهایی هفت آزمون

| # | آزمون | شواهد و معیار اصلی | وضعیت |
|---:|---|---|---|
| 1 | Patch تک‌المانی | Q4 تنش صفحه‌ای، 72 مقایسه‌ی عددی با مرجع مستقل؛ جابه‌جایی/واکنش/میدان نقاط انتگرال‌گیری | PASS |
| 2 | Patch چندالمانی | مش 2×2، 284 مقایسه در گزارش CalculiX؛ تطابق patch affine، تعادل و انرژی | PASS |
| 3 | خمش تیر یک‌سرگیردار | OpenSeesPy FourNodeQuad Plane Stress؛ 264 مقایسه، صفر شکست، اختلاف جابه‌جایی و واکنش در حد گردکردن | PASS |
| 4 | Cook’s membrane | چهار مش 2×2، 4×4، 8×8 و 10×10؛ مجموع 5696 مقایسه‌ی OpenSees، صفر شکست؛ روند همگرایی به مرجع ادبیاتی | PASS |
| 5 | چهارضلعی اعوجاج‌یافته | Patch چهارالمانی 2×2 با یک گره‌ی داخلی آزاد؛ بازسازی میدان affine، تنش/کرنش ثابت در 16 نقطه‌ی گاوس، ژاکوبین مثبت و کنترل کیفیت | PASS |
| 6 | Mesh refinement / convergence | MMS تنش صفحه‌ای و کرنش صفحه‌ای B-bar، مش‌های منظم و اعوجاج‌یافته، مرتبه‌ی همگرایی؛ GCI و پایداری مرتبه؛ Q4/Q8 matched-DOF Cook | PASS |
| 7 | Rigid-body modes | تشخیص قیود و مکانیزم‌های جسم صلب در sparse Q4؛ تشخیص انتقال‌های آزاد، مود دورانی باقیمانده، گره‌ی منفصل و مقیاس طول محلی | PASS |

## جزئیات و مراجع اجرایی

### 1. Patch تک‌المانی

- Workflow: [47520476118](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47520476118)
- 72 مقایسه‌ی اسکالر برای fixture تک‌المانی تنش صفحه‌ای.
- این آزمون Verification همان المان و fixture است؛ به‌تنهایی Validation فیزیکی نیست.

### 2. Patch چندالمانی

- گزارش: [CalculiX Q4 multi-element patch](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/blob/main/docs/calculix-q4-multielement-patch-fa.md)
- Workflow: [48383902714](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48383902714)
- Artifact: 16326630142
- 284 مقایسه‌ی گزارش‌شده؛ patch affine، واکنش‌ها، انرژی و تعادل کنترل شدند.

### 3. Cantilever bending

- Workflow: [48445956729](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48445956729)
- Artifact: 16353972016
- OpenSeesPy 3.8.0، FourNodeQuad، Plane Stress؛ 264/264 مقایسه PASS.
- اختلاف CalculiX CPS4/CPS4R در این مسئله به‌عنوان ایراد اثبات‌شده‌ی Civil ثبت نشد؛ مرجع دوبعدی مستقل با Civil تطابق داشت.

### 4. Cook’s membrane

- گزارش: [cook-membrane-q4-baseline-fa.md](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/blob/main/docs/cook-membrane-q4-baseline-fa.md)
- Workflow: [48446588268](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48446588268)
- Artifact: 16355251531
- چهار سطح مش، 5696 مقایسه‌ی OpenSeesPy، بدون شکست.
- \(u_y(Q)\) از 11.84518 در مش 2×2 به 22.69650 در مش 10×10 رسید؛ خطا نسبت به مرجع همگرای 23.9642 از 50.57% به 5.29% کاهش یافت.
- سقف فعلی حل‌گر dense برابر 300 DOF است؛ مش 10×10 دارای 242 DOF است. مش‌های بزرگ‌تر تا Qualification مسیر sparse جداگانه وارد مقایسه‌ی Civil نشدند.

### 5. Distorted quadrilateral

- گزارش: [distorted-q4-patch-fa.md](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/blob/main/docs/distorted-q4-patch-fa.md)
- Test: src/fem/benchmarks/distorted-q4-patch.test.ts
- Workflow: [48447149731](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48447149731)
- میدان affine با هشت گره‌ی مرزی مقید و گره‌ی داخلی آزاد بازسازی شد. تمام 16 نقطه‌ی گاوس میدان ثابت را در تلرانس از پیش تعیین‌شده گذراندند.
- شاخص‌ها: min scaled Jacobian برابر 0.550459، max aspect ratio برابر 1.889129، max skewness برابر 0.834862 و صفر هشدار کیفیت.

### 6. Mesh refinement / convergence

آزمون‌های موجود و اجراشده:

- src/fem/benchmarks/q4-manufactured-solution.test.ts — جواب ساخته‌شده، تنش صفحه‌ای، کرنش صفحه‌ای B-bar، مش منظم و اعوجاج‌یافته؛ آزمون مرتبه‌ی همگرایی.
- src/fem/q4-mesh-convergence.test.ts — 9 آزمون شامل GCI و پایداری مرتبه روی نسبت‌های refinement.
- src/fem/q4-mesh-refinement.test.ts — 5 آزمون انتقال بار/قید و حفظ تعادل در refinement.
- src/fem/benchmarks/q4-q8-cook-membrane.test.ts — مقایسه‌ی Q4/Q8 با DOFهای نزدیک، مرجع مش ریز و خطای میدان تنش.
- src/fem/benchmarks/q4-locking-study.test.ts — مطالعه‌ی چندسطحی Cook، cantilever و cylinder برای Q4 استاندارد، Pian-Sumihara و EAS5.

این مجموعه برای محور mesh refinement شواهد اجرایی کافی دارد. با این حال، نتایج آن‌ها Verification عددی‌اند؛ مرجع مش ریزِ ساخته‌شده در همان کد را نباید معادل داده‌ی آزمایشگاهی یا Validation فیزیکی دانست.

### 7. Rigid-body modes

- src/fem/plane-stress-q4-sparse.test.ts — 18 آزمون، شامل کنترل قیود جسم صلب، رد مدل فاقد تکیه‌گاه کافی، تشخیص مود دورانی باقیمانده، گره‌ی منفصل و مقیاس‌های طول محلی.
- src/fem/q4-element.test.ts — آزمون صفر بودن نیروی داخلی برای انتقال جسم صلب.
- هر دو فایل در اجرای عمومی CI حاضر اجرا شدند و آزمون‌هایشان PASS بود.

## وضعیت کلی CI و تفسیر صحیح

اجرای عمومی [48447149731](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48447149731):

- TypeScript validation: PASS
- Unit/integration: 800 passed، 1 failed، 11 skipped
- آزمون Q4 اعوجاج‌یافته و آزمون‌های mesh refinement و rigid-body بالا PASS شدند.
- تنها شکست: آزمون قدیمی Sketch با عنوان  
  requires explicit review even when recognition confidence is high
- Sketch در این مسیر paused است و تغییری در آن انجام نشد؛ به‌علت این شکست، کل CI FAIL و Production bundle اجرا نشد.

بنابراین نتیجه‌ی دقیق این سند چنین است: **هفت محور Verification عددی Q4 دارای شواهد PASS هستند؛ اما وضعیت کلی pipeline مخزن سبز نیست و هیچ‌یک از این نتایج به‌تنهایی Validation آزمایشگاهی محسوب نمی‌شوند.**

## تصمیم بعدی

برنامه‌ی هفت‌آزمونی بسته شد. گام بعدی فقط ممیزی و Qualification فرمول‌بندی‌های جایگزین EAS/IM است. تا پایان آن ممیزی و آزمون مستقل، Q4 استاندارد باقی می‌ماند و هیچ default یا مسیر Production تغییر نمی‌کند.
