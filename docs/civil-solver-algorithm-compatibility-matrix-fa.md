# ماتریس سازگاری حل‌گرها — Civil

**وضعیت سند:** مبنای طراحی و ممیزی Stage 2؛ بخش «وضعیت فعلی» از کد و قرارداد فعلی استخراج شده است، درحالی‌که «سیاست هدف» هنوز کامل در Solver Manager enforce نشده است.  
**اصل:** الگوریتم، کلاس ماتریس، خانواده المان، formulation و سقف منابع تصمیم‌های جداگانه‌اند. انتخاب یک الگوریتم نباید به‌طور ضمنی formulation یا فیزیک مدل را عوض کند.

## 1. وضعیت اجرایی فعلی

| خانواده | الگوریتم / مسیر | سازگاری ریاضی فعلی | سقف / محدودیت | وضعیت |
|---|---|---|---|---|
| Truss 2D | Dense direct از مسیر adapter | مسیر فعلی برای مدل محوری؛ ادعای حل‌گر عمومی نامتقارن/نامعین ندارد | محدودیت‌های موتور و قرارداد | Implemented؛ دامنه محدود |
| CST 2D | Dense direct | ماتریس سختی کاهش‌یافته در فرض قیود کافی SPD است؛ حل مستقیم کوچک‌مقیاس | حداکثر 300 DOF برای kernel متراکم | Implemented |
| CST 2D | Jacobi-PCG | فقط SPD؛ کنترل مودهای جسم صلب و مثبت‌بودن قطر/انحنای تکرار | حداکثر 10,000 DOF؛ بدون sparse-direct در موتور فعلی | Implemented؛ sparse مسیر محدود |
| Q4 2D | Dense direct | حل مستقیم pivoted برای دستگاه کوچک؛ singular/ill-conditioned رد می‌شود | حداکثر 300 DOF | Implemented |
| Q4 2D | IC(0)-PCG و fallback به Jacobi-PCG | فقط SPD؛ residual واقعی پس از همگرایی بازسنجی می‌شود | حداکثر 10,000 DOF و preflight حافظه | Implemented؛ مسیر sparse هنوز در سطح qualification محدود |
| Q4 2D / TypeScript | Sparse Cholesky مبتنی بر Map | فقط SPD؛ بدون pivoting | حداکثر 2,000 DOF آزاد به‌علاوه preflight اختصاصی TypeScript با فرض fill تا مثلث پایین کامل و بودجه پیش‌فرض 384 MiB؛ هر کدام زودتر محدود کند | Implemented؛ برآورد محافظه‌کارانه است، نه اندازه‌گیری واقعی V8 heap |
| Q4 2D / TypeScript | fallback خودکار PCG به Cholesky | فقط وقتی انتخاب الگوریتم خودکار است؛ PCG صریح هرگز بی‌اجازه عوض نمی‌شود | حداکثر 512 DOF آزاد، علاوه بر preflight حافظه اختصاصی TypeScript | Implemented؛ تست سقف 512 در CI روی 0e679a9d موفق |
| Q4 2D / Rust-WASM | sparse-direct LLT/LU | LLT فقط SPD؛ LU مسیر جداگانه آزمایشی | برآورد Rust/faer مستقل، سقف منابع WASM و کنترل حافظه خطی | Experimental؛ برآورد Rust نباید به مسیر Map-based TypeScript تعمیم داده شود |
| Q4 2D | SuiteSparse AMD + Cholesky | SPD؛ ordering فقط، نه حل‌گر مستقل | مسیر async و محدودیت‌های artifact/WASM | Experimental؛ موفقیت build و browser Worker smoke به‌تنهایی qualification عددی عمومی نیست |
| Q4 2D | Rust sparse LU | برای ماتریس‌های عمومی‌تر بالقوه مناسب‌تر از Cholesky؛ فعلاً فقط مسیر صریح Rust | مستقل از سقف‌های TypeScript؛ تابع قرارداد و منابع Rust | Experimental؛ opt-in |
| Q8 2D | Sparse direct Cholesky | SPD | محدودیت‌های موتور Q8 | Experimental؛ مسیر قرارداد/adapter، نه ادعای qualification گسترده |

**یادآوری:** «SPD بودن» از formulation خطی الاستیک و قیود کافی انتظار می‌رود، اما این فرض به‌تنهایی گواهی SPD برای هر ماتریس مونتاژشده نیست. آزمون مودهای جسم صلب، کیفیت المان، residual و رفتار factorization همچنان لازم‌اند. گزارش matrix class باید basis آن را نیز مشخص کند: formulation-assumption، factorization-observed یا structural-verification.


**تفکیک مهم تخمین منابع:** TypeScript Q4 sparse-direct از Mapهای TypeScript برای ماتریس، work و factor استفاده می‌کند؛ بنابراین اکنون `typescript-sparse-direct-llt` با برآورد full-fill اختصاصی خودش ارزیابی می‌شود. Rust adapter همچنان `sparse-direct-llt` / `sparse-direct-lu` را با برآورد faer/WASM استفاده می‌کند. این دو عدد قابل جایگزینی یا مقایسه مستقیم نیستند و هیچ‌یک RAM واقعی مرورگر را تضمین نمی‌کنند.

## 2. سیاست هدف بر اساس کلاس ماتریس

| کلاس دستگاه کاهش‌یافته | الگوریتم‌های مناسب از نظر ریاضی | سیاست فعلی Civil |
|---|---|---|
| SPD | Cholesky/LLT، CG/PCG با preconditioner SPD؛ dense direct برای دستگاه کوچک | مسیرهای CST/Q4 فعلی در این محدوده‌اند؛ انتخاب sparse فقط پس از کنترل قیود و منابع |
| Symmetric indefinite | Pivoted LDLᵀ؛ MINRES با preconditioner سازگار | هنوز پیاده‌سازی/qualification عمومی ندارد؛ PCG و Cholesky ممنوع |
| Nonsymmetric | Pivoted LU؛ GMRES/BiCGStab با preconditioner سازگار | مسیر عمومی TypeScript ندارد؛ Rust Q4 sparse LU آزمایشی است و نباید به موتورهای دیگر تعمیم داده شود |
| Singular / mechanism | ابتدا تشخیص و اصلاح مدل/قیود؛ solver fallback جایگزین اصلاح مدل نیست | رد حل و ارائه diagnostics؛ از افزودن shift یا تغییر قیود به‌عنوان اصلاح خاموش خودداری شود |
| Unknown | تا زمان تعیین ساختار، از الگوریتم‌های متکی بر SPD استفاده نشود | درخواست خودکار باید fail-closed باشد یا به مسیر کوچک dense فقط در صورت مجاز بودن و گزارش صریح عدم قطعیت محدود شود |

## 3. قواعد انتخاب و fallback

1. ابتدا scope و formulation اعتبارسنجی شود؛ سپس ماتریس و قیود/مودهای صلب بررسی شوند؛ بعد الگوریتم انتخاب شود.
2. DOF به‌تنهایی معیار کافی نیست. الگوریتم باید با کلاس ماتریس، خانواده المان، formulation، قیود، ordering و بودجه حافظه سازگار باشد.
3. PCG فقط برای SPD و preconditioner مثبت‌معین مجاز است. شکست IC(0) می‌تواند به Jacobi منجر شود؛ شکست هر دو باید فقط در مسیر خودکار و داخل سقف fallback ثبت‌شده، به Cholesky منتقل شود.
4. انتخاب صریح کاربر بر fallback خودکار مقدم است: درخواست صریح PCG نباید به Cholesky تبدیل شود.
5. Cholesky بدون pivoting برای ماتریس نامعین/نامتقارن استفاده نشود.
6. MINRES، GMRES، LDLᵀ و LU عمومی تا زمان پیاده‌سازی و شواهد مستقل در فهرست قابلیت‌های موجود قرار نگیرند.
7. هر fallback باید الگوریتم واقعی، علت، تعداد تکرار/فاکتور، residual و سقف منابع را در diagnostics ثبت کند.
8. خطای همگرایی، singularity یا resource-limit نباید با تغییر خاموش formulation، قیود یا مدل فیزیکی پنهان شود.

## 4. گام‌های باز Stage 2

- [ ] اعمال سیاست کلاس ماتریس در Solver Manager، نه صرفاً ثبت capability در contract.
- [ ] جداکردن انتخاب engine از انتخاب algorithm درون engine و گزارش هر دو.
- [ ] افزودن memory/runtime admission estimate متناسب با backend واقعی؛ تخمین TypeScript Map نباید با تخمین Rust/WASM یکی فرض شود.
- [ ] ممیزی اینکه preconditioner انتخاب‌شده واقعاً SPD است و شروط PCG را حفظ می‌کند.
- [ ] بررسی مسیرهای CST از نظر resource preflight و fallback؛ فعلاً CST sparse فقط Jacobi-PCG است.
- [ ] طراحی LDLᵀ/MINRES برای symmetric-indefinite فقط در صورت ورود مسئلهٔ واقعی که به آن نیاز دارد.
- [ ] طراحی LU/GMRES برای nonsymmetric فقط در صورت نیاز و با benchmark مرجع.
- [ ] تکمیل Auto / Assisted / Expert modes با rationale قابل‌ممیزی.
- [ ] افزودن تست‌های fail-closed برای کلاس ماتریس ناسازگار، بدون ادعای اینکه طبقه‌بندی ماتریس از قبل در تمام مسیرها پیاده شده است.

## 5. معیار خروج Stage 2

Stage 2 تنها وقتی بسته می‌شود که ماتریس سازگاری در کد enforce شود، انتخاب خودکار صرفاً بر DOF متکی نباشد، resource admission با موتور واقعی هم‌خوان باشد، fallbackها audit شوند و benchmarkهای نماینده برای هر الگوریتم/کلاس ماتریسِ ادعاشده معیارهای از پیش تعیین‌شده را پاس کنند.
