# دفتر ممیزی، اصلاح و احراز صلاحیت Rust/WASM

**تاریخ ممیزی:** ۲ دسامبر ۲۰۲۶  
**مخزن:** `kalaghkocholo/-Civil-Engineering-Solver`  
**شاخه‌ی کاری:** `main` — بدون ایجاد شاخه‌ی جدید  
**وضعیت کلی:** نمونه‌ی Rust/WASM برای ارزیابی کنترل‌شده؛ خارج از حل‌گر تولیدی و خارج از ثبت Production در Solver Registry.

این سند مرجع اجراییِ وضعیت Rust/WASM است. این سند جایگزین مبانی علمی و برنامه‌ی کلان پروژه نیست؛ آن‌ها را به کد، آزمون، شواهد CI و موانع پذیرش پیوند می‌دهد.

## ۱. تصمیم‌های حاکم

1. هدف از Rust/WASM، داشتن یک پیاده‌سازی مستقل برای مقایسه‌ی عددی و کارایی است؛ نه صرفاً ساخت موفق WASM.
2. قرارداد `Solver Contract v1` مرز تبادل داده است. هیچ اشاره‌گر، کلاس، شیء Worker یا view حافظه‌ی WASM نباید از این مرز عبور کند.
3. Rust/WASM تا عبور از دروازه‌های Verification، مقایسه‌ی مستقل، سازگاری قرارداد، امنیت استقرار و qualification منابع، در حل‌گر تولیدی ثبت نمی‌شود.
4. اجرای موفق CI یا همگرایی حل‌گر به‌تنهایی اثبات صحت فیزیکی، اعتبارسنجی تجربی یا صلاحیت برای طراحی سازه نیست.
5. تغییرات این مسیر مستقیم روی `main` ثبت می‌شوند؛ شاخه‌ی کاری جداگانه ساخته نمی‌شود.

## ۲. یافته‌های ممیزی و اقدام اصلاحی

| شناسه | یافته | اقدام | وضعیت |
|---|---|---|---|
| RUST-01 | مسیر B-bar دترمینان ژاکوبین را فقط در نقاط گاوس بررسی می‌کرد؛ هندسه‌ای ممکن است در هر چهار نقطه‌ی گاوس مثبت ولی در گوشه‌ی مرجع منفی باشد. | تابع مشترک `validate_q4_jacobian_domain` برای چهار گوشه و چهار نقطه‌ی گاوس اضافه شد؛ مسیرهای Q4 استاندارد و B-bar از آن استفاده می‌کنند. آزمون رگرسیون هم در سطح المان و هم حل‌گر سراسری اضافه شد. | **Verified** در Rust run 46935220132؛ ۳۳ تست native پاس شدند. |
| RUST-02 | `Cargo.lock` فقط داخل CI تولید و در artifact نگهداری می‌شد؛ وابستگی‌های انتقالی در مخزن تثبیت نشده بودند. | در مرحله‌ی remediation، lockfile از اجرای کنترل‌شده‌ی CI تولید و با commit مستقل روی `main` ثبت شد. Workflow نهایی فقط وجود و tracked بودن lockfile را با دسترسی read-only بررسی می‌کند و تمام test/buildها را با `--locked` اجرا می‌کند؛ دیگر هیچ push خودکاری از CI انجام نمی‌شود. | **Verified** lockfile در commit `c7bdeedbc512c8fb452b03b55b8481e5f3367c41` ثبت شد؛ Rust run 46935220132 با `--locked` موفق بود. Workflow نهایی به `contents: read` برگشته و صرفاً lockfile ثبت‌شده را assert می‌کند؛ commit این hardening در `a22971e38df5c284b0551683a9b9c92d514563f2` است و Rust run `46935733936` با دسترسی read-only، ۳۴ تست native، WASM release و Chromium Worker موفق شد. SHA-256: `4b90f28eaaf295c4a930ae16aca3c24db05463d2442db03ad067e5a9c0febec4`. |
| RUST-03 | اسناد مختلف از نظر وضعیت Plane-Strain MMS هماهنگ نبودند؛ fixture و آزمون مقایسه وجود داشت ولی برخی اسناد آن را هنوز «باز» می‌دانستند. | Benchmark Evidence Index، Capability Register، Traceability و Roadmap با شواهد موجود به‌روز شدند. | اصلاح اسناد ثبت شده است. |
| RUST-04 | رفتار اولیه‌ی بودجه‌های runtime/memory با قرارداد عمومی هم‌راستا نبود. | رفتار در RUST-09 اصلاح، در bridge دوباره اعتبارسنجی و در README توضیح داده شده است. | **Superseded by RUST-09; verified for the stated cases** در CI run `46959850592` و Rust/WASM run `46958011893`. |
| RUST-05 | وجود Worker و قرارداد می‌توانست با «ادغام Production» اشتباه گرفته شود. | صریحاً ثبت شد که Rust در Registry تولیدی ثبت نشده و فقط API آزمایشی opt-in دارد. | مرز معماری حفظ و در اسناد روشن شد. |
| RUST-07 | نسخه‌ی کامپایلر Rust در CI روی `stable` شناور بود؛ lockfile به‌تنهایی نسخه‌ی compiler را تثبیت نمی‌کند. | فایل ریشه‌ی `rust-toolchain.toml` با Rust `1.100.1` و هدف `wasm32-unknown-unknown` اضافه شد؛ Workflow از action installer پین‌شده به commit `df2a88e9fe4098bad09cb42c3dec7187f15861fc` با ورودی `toolchain: 1.100.1` استفاده می‌کند. | **Verified** در Rust run 46936970960: Rust 1.100.1، ۳۴ تست native، WASM release و هر دو Chromium Worker job موفق شدند. |
| RUST-06 | دو اختلاف قرارداد میان TypeScript و Rust وجود داشت: پذیرش toleranceهای نسبی خارج از `(0,1)` و quantity تکراری در Rust. | Rust اکنون همان بازه‌ی tolerance و یکتایی quantityهای TypeScript را enforce می‌کند؛ آزمون‌های منفی برای residual، force-balance، absolute residual و quantity تکراری اضافه شد. | **Verified** در Rust run 46935491360؛ ۳۴ تست native، WASM release، build script محلی و Chromium Worker موفق شدند. |
| RUST-08 | مسیر JSON بارهای توزیع‌شده باید با قرارداد camelCase برنامه آزموده می‌شد و خطاهای نام‌گذاری نباید بی‌صدا حذف می‌شدند. | `deny_unknown_fields` برای DTOهای قرارداد افزوده شد؛ آزمون JSON-string برای `edgeTractions` و `bodyForces` اثر هر بار را روی جابه‌جایی حل‌شده بررسی می‌کند و نام‌های snake_case/تایپی را رد می‌کند. آزمون Chromium نیز همین بارها را از API TypeScript تا WASM اجرا می‌کند. | **Verified for the stated cases** در Rust/WASM run `46952518043`. نگاشت camelCase از قبل در `ContractQ4Model` وجود داشت؛ اصلاح فعلی پوشش و fail-fast را کامل می‌کند. |
| RUST-09 | کنترل منابع Rust/WASM ناقص بود و timeout یک درخواست می‌توانست Worker مشترک و همه‌ی درخواست‌های هم‌زمان را متوقف کند؛ صف نیز بدون backpressure و حافظه‌ی WASM بدون maximum ثابت بود. | برآورد محافظه‌کارانه‌ی working-set در Rust و TypeScript مستقل محاسبه می‌شود؛ سقف کاری 384 MiB پیش از حل enforce می‌شود؛ WASM با maximum خطی 512 MiB ساخته و در CI از روی باینری assert می‌شود؛ Worker مقدار `peakWasmLinearMemoryBytes` را به‌عنوان ظرفیت high-water گزارش می‌کند؛ deadline واقعی از زمان submit و با احتساب queue wait شروع می‌شود؛ درخواست منقضی در صف بدون ساخت Worker رد می‌شود؛ حل‌ها سریالی و صف یک فعال + دو منتظر با backpressure است. | **Verified:** CI run `46972049461` با ۶۳۴ تست موفق، ۷ skip و production bundle؛ Rust/WASM run `46971305172` با ۳۹ تست native، WASM release، Node Worker، Production Preview/CSP و Chromium موفق. در benchmark Chromium run `46969963313` برای 48×48 (4802 DOF): solve median/P95 `36/61 ms`، wall-clock `406/439 ms`، working-set estimate `384,327,776 bytes`، WASM linear-memory high-water `74,448,896 bytes`، page main-thread JS heap حدود `60.6 MB`، PSS process tree حدود `454 MB` و RSS sum حدود `766 MB`. 384 MiB برآورد preflight است، نه سقف OS؛ WASM maximum سخت 512 MiB است. JS heap شامل Worker heap نیست و RSS ممکن است صفحات مشترک را دوباره بشمارد. |
| RUST-10 | پاسخ Worker صرفاً با envelope و diagnostics سطحی پذیرفته می‌شد؛ طول/شناسه‌ی آرایه‌ها، نقاط گاوس، مقادیر finite و سازگاری کمیت‌های درخواستی مستقلاً کنترل نمی‌شد. | اعتبارسنج مستقل TypeScript برای تطبیق node/element IDs، تعداد جابه‌جایی/واکنش‌ها، چهار نقطه‌ی گاوس، مختصات طبیعی، ژاکوبین و نگاشت ایزوپارامتریک، مساحت المان، تنش معادل فون‌مایزز، سازگاری آرایه‌های تخت و per-element، انرژی و تعادل اضافه شد. پاسخ نامعتبر یا telemetry ناقص باعث quarantine و terminate شدن Worker می‌شود. | **Verified:** CI run `46969963408` با ۶۳۳ تست موفق، ۷ skip و production bundle؛ Rust/WASM run `46969963313` با ۳۹ تست native، WASM release، Node Worker، Production Preview/CSP و Chromium موفق. |
| RUST-11 | qualification سراسری B-bar برای مش‌های اعوجاج‌یافته و رفتار نزدیک تراکم‌ناپذیری محدود بود؛ MMS قبلی فقط smooth-warp را پوشش می‌داد. | آزمون divergence-free quadratic MMS روی smooth-warp و سه خانواده‌ی سراسری جدید (`strong-shear`, `trapezoid`, `skew-trapezoid`) با mesh levels `2/4/8/16` و `nu=0.30,0.49,0.499`؛ خطای L2 جابه‌جایی، کرنش/تنش نقاط گاوس، انرژی، کرنش حجمی، residual، تعادل نیرو/گشتاور و حداقل detJ گزارش می‌شود. آزمون مستقل Jacobi eigenvalue برای ماتریس کامل 8×8، دقیقاً سه مود صلب و پنج مود مثبت را روی پنج هندسه‌ی المانی و `nu=0.30,0.45,0.49,0.499` کنترل می‌کند. | **Verified for stated cases:** Rust run `46969963313` با ۳۹ تست native، WASM release، Node Worker، Production Preview/CSP و Chromium موفق. در سه خانواده‌ی skew/trapezoid، مرتبه‌ی نهایی L2 تقریباً 2.0 بود؛ نسبت خطای fine-mesh جابه‌جایی `nu=0.499` به `nu=0.30` برای strong-shear/trapezoid/skew-trapezoid به‌ترتیب `1.000/1.032/1.013` بود. مش‌های نزدیک وارونگی، دامنه‌ی آماری گسترده‌تر و مقایسه‌ی مستقل با نرم‌افزار دیگر همچنان بازند. |

## ۳. نقشه‌ی دروازه‌های فنی و شواهد

| Gate | دامنه | شواهد موجود | وضعیت |
|---|---|---|---|
| P0 | sparse LLT، هدف wasm32، غیرفعال بودن Rayon | native probe، wasm32 release build، feature check | موفق در اجراهای ثبت‌شده |
| P0b | Node Worker و ABI/JSON contract | حل sparse probe و یک Q4 contract request در Node Worker | موفق در run 46841015636 |
| P0c | مرورگر و Worker واقعی | اجرای Chromium در Vite development server، بارگذاری web-target WASM، حل Plane Stress/Plane Strain B-bar و اعمال edge traction/body force از API TypeScript تا Rust | موفق در Rust run 46953215748؛ Production CSP، Preview و base path غیرریشه هنوز باز |
| P1 | صحت المان Q4 | توابع شکل، مشتقات، ژاکوبین، سختی، انرژی، مودهای صلب، rank و نبود hourglass در هندسه‌های منظم/اعوجاج‌یافته | آزمون‌های B-bar المانی ۳ هندسه × `nu=0.3,0.45,0.49` را پوشش می‌دهند؛ آزمون گوشه‌ی ژاکوبین در Rust run 46935220132 پاس شد |
| P2 | affine patch تک‌المانی | کرنش/تنش ثابت و نیروهای داخلی سازگار | موفق در gateهای Rust ثبت‌شده |
| P3 | مونتاژ و حل سراسری sparse Q4 | دو المان، قیود جابه‌جایی غیرصفر، واکنش، residual، انرژی، تعادل، بار حجمی و traction چهار لبه | موفق در run 46844715748 |
| P4 | JSON adapter مطابق Contract v1 | SI، node/material/element، nodal/body/edge loads، supports، quantity filtering، diagnostics و اعتبارسنجی مستقل خروجی | Verified در Rust run 46953215748 و CI run 46953509528؛ محدود به Q4 اعلام‌شده |
| P5-PS | Plane-stress MMS و مقایسه با TypeScript | چهار شبکه‌ی 2/4/8/16؛ خطای L2 و مرتبه‌ی همگرایی | Rust run 46845771676؛ مقایسه‌ی cross-engine در CI run 46930314752 |
| P5-PE | Plane-strain B-bar MMS | چهار شبکه‌ی منظم با `nu=0.3` و مقایسه‌ی روند/مرتبه با TypeScript standard Q4؛ جداگانه divergence-free MMS روی مش warped با `nu=0.30–0.499` | Rust run 46848253943 و cross-engine CI 46930314752؛ مطالعه‌ی اعوجاج‌یافته/نزدیک تراکم‌ناپذیری در Rust run 46956793115 و artifact 15646986998؛ فقط برای خانواده‌ی smooth-warp آزموده‌شده |

### شواهد MMS

- Plane Stress: خطای نسبی L2 در چهار شبکه به‌صورت یکنواخت کاهش می‌یابد و مرتبه‌ی مشاهده‌شده‌ی نهایی حدود ۲ است. اختلاف نسبی خطای Rust و TypeScript در چهار شبکه‌ی یکسان در آزمون ثبت‌شده حداکثر حدود (3.8\times10^{-13}) بوده است.
- Plane Strain: Rust از B-bar و TypeScript از standard fully-integrated Q4 استفاده می‌کند. چون این دو فرمول‌بندی یکسان نیستند، آزمون فقط کاهش یکنواخت خطا، تعادل و مرتبه‌ی همگرایی را مقایسه می‌کند؛ برابری pointwise error ادعا نمی‌شود.
- CI cross-engine run 46930314752: تعداد 614 آزمون موفق و 7 آزمون gated/skip؛ این شواهد مربوط به baseline پیش از اصلاحات RUST-01 و RUST-02 است. اصلاحات RUST-01 و RUST-02 در Rust run 46935220132 و اصلاح RUST-06 و اسکریپت build محلی در Rust run 46935491360 با موفقیت آزموده شدند: 34 تست native، wasm32 release build، build script محلی و Chromium Worker موفق.

## ۴. پیوند به ریل‌گذاری علمی و اسناد حاکم

- [ممیزی علمی و فنی بارگذاری، ژاکوبین و تعادل](rust-q4-wasm-verification-audit-fa.md)
- [Benchmark & Evidence Index](civil-benchmark-evidence-index.md)
- [Requirements-to-Test Traceability](civil-requirements-test-traceability.md)
- [Capability Qualification Register](civil-capability-qualification-register.md)
- [Solver Contract v1](solver-contract-v1.md)
- [Master Development Roadmap](civil-master-development-roadmap.md)
- [Known Limitations](known-limitations.md)
- [Second-engine technology screening](second-engine-technology-screening-2026-12-02.md)

مبنای علمی شامل فرم ضعیف الاستیسیته و الگوهای مونتاژ/انتگرال‌گیری MFEM و deal.II، رفتار بارهای مرزی در مستندات Abaqus/CalculiX، آزمون‌های Verification و Patch Test در منابع NAFEMS و چارچوب V&V مکانیک جامدات است. این منابع، معیار و الگوی فنی هستند؛ به‌خودی‌خود صحت پیاده‌سازی Civil یا صلاحیت Production را تأیید نمی‌کنند.

## ۵. دروازه‌های باز پیش از Production

1. **اجرای اصلاحات فعلی — بسته شد:** Rust run 46935220132 آزمون منفی گوشه‌ی ژاکوبین را در مسیر محلی و سراسری B-bar اجرا کرد؛ Cargo.lock روی `main` ثبت شد. سپس Rust run 46935491360، 34 تست native، wasm32 release build، اجرای build script محلی بدون بازتولید lockfile، Node Worker و Chromium Worker را با موفقیت اجرا کرد. Rust compiler 1.100.1 و target wasm32 در `rust-toolchain.toml` پین شدند؛ installer action نیز با SHA ثابت شد و Rust run 46936970960 با 34 تست native، locked WASM build، Node Worker و Chromium Worker موفق شد.
2. **هندسه‌ی اعوجاج‌یافته:** smooth-warp در run `46956793115` و سه خانواده‌ی سراسری strong-shear، trapezoid و skew-trapezoid در run `46967106298` آزموده شدند. هر خانواده در mesh levels `2/4/8/16` و `nu=0.30/0.49/0.499` بررسی شد؛ مرتبه‌ی نهایی L2 حدود 2.0 و نسبت خطای fine-mesh نزدیک‌تراکم‌ناپذیر به baseline به‌ترتیب 1.000، 1.032 و 1.013 بود. min detJ در سطح 16 برای این سه خانواده حدود `6.25e-4`، `9.84e-4` و `9.84e-4 m²` بود. مش‌های نزدیک وارونگی، توزیع آماری کیفیت مش و مقایسه‌ی مستقل با نرم‌افزار دیگر بازند.
3. **B-bar:** آزمون رتبه‌ی Cholesky و طیف مستقل Jacobi اکنون پنج هندسه و `nu=0.30,0.45,0.49,0.499` را پوشش می‌دهد؛ طیف کامل 8×8 باید سه مود نزدیک صفر و پنج مود مثبت داشته باشد. MMS تحلیلی divergence-free برای smooth-warp و سه خانواده‌ی skew/trapezoid، displacement/strain/stress/energy QoI و volumetric strain را بررسی می‌کند. این موارد در Rust run `46967106298` موفق شدند. topologyهای بیشتر، مش‌های نزدیک وارونگی و مقایسه‌ی مستقل با کد تجاری/دانشگاهی دیگر همچنان لازم‌اند.
4. **QoI مستقل:** مقایسه‌ی stress tensor و strain energy با مرجع مستقل و قرارداد یکسان؛ مقایسه‌ی جابه‌جایی به‌تنهایی کافی نیست.
5. **قرارداد بین دو موتور:** برای plane-stress standard Q4 تک‌المانی، differential در Chromium در سه سناریوی nodal load، edge traction و body force بسته شد؛ در هر سناریو ۵۴ کمیت (جابه‌جایی، واکنش، مساحت، detJ، Gauss stress/strain، von Mises، انرژی و تعادل نیرو/گشتاور) مقایسه شد. بیشترین اختلاف نرمال‌شده `0.0145519` از تلرانس مجاز بود؛ Rust run `46969963313` و CI `46969963408` سبز شدند. differential چندالمانی، مش‌های بزرگ، چند نوع/ترکیب بار هم‌زمان و مقایسه‌ی pointwise با B-bar (فرمول‌بندی متفاوت) همچنان باز است.
6. **استقرار مرورگر:** بسته شد در سطح Production Preview: Rust run `46969963313` خروجی Production را با base path غیرریشه‌ای `/civil-q4-preview/`، CSP دقیق `vercel.json`، module Worker، WASM و differential دو موتور در Chromium واقعی اجرا کرد. استقرار روی دامنه‌ی واقعی Vercel و مرورگرهای غیر Chromium هنوز نیازمند تأیید است.
7. **منابع:** برآورد working-set، سقف کاری 384 MiB، حداکثر حافظه‌ی خطی WASM برابر 512 MiB، high-water و deadline/termination در Worker تأیید شده‌اند. `maxRuntimeMs` از زمان submit و با احتساب queue wait محاسبه می‌شود؛ درخواست منقضی‌شده در صف Worker ایجاد نمی‌کند. این رفتار در CI run `46972049461` با ۶۳۴ تست موفق تأیید شد؛ Rust/WASM run `46971305172` نیز ۳۹ تست native، WASM release، Node Worker، Production Preview/CSP و Chromium را سبز کرد. بنچمارک Chromium run `46969963313` برای 48×48 (4802 DOF): solve median/P95 `36/61 ms`، wall-clock `406/439 ms`، estimate `384,327,776 bytes`، WASM high-water `74,448,896 bytes`، main-page JS heap حدود `60.6 MB`، PSS حدود `454 MB` و RSS sum حدود `766 MB` بود. JS heap فقط main-page isolate است، نه Worker heap؛ RSS sum ممکن است صفحات مشترک را دوباره بشمارد. 384 MiB سقف allocator یا OS نیست؛ maximum سخت WASM 512 MiB است. cancellation مشارکتی داخل faer factorization پیاده‌سازی نشده است.
8. **مدیریت وابستگی — بسته شد:** `Cargo.lock` در commit `c7bdeedbc512c8fb452b03b55b8481e5f3367c41` ثبت شد؛ Rust run 46935220132 هر دو `cargo test --locked` و `cargo build --locked` را اجرا کرد. SHA-256: `4b90f28eaaf295c4a930ae16aca3c24db05463d2442db03ad067e5a9c0febec4`. Rust run 46935491360 نیز اسکریپت build محلی را با همین lockfile اجرا کرد و موفق شد.
9. **تصمیم Promotion:** پس از تکمیل موارد بالا، مرور مستقل علمی/عددی و تصمیم صریح درباره‌ی محدوده‌ی intended use. تا آن زمان ثبت در Production Registry ممنوع می‌ماند.

## ۶. سیاست تفسیر نتیجه

- **Implemented** به معنی وجود کد است.
- **Verified for stated cases** به معنی عبور آزمون‌های نام‌برده برای همان موارد است.
- **Solution-verified for stated cases** به معنی عبور معیار خطای جواب برای QoI و شبکه‌های مشخص است.
- **Validated** نیازمند داده‌ی تجربی کنترل‌شده و عدم‌قطعیت اندازه‌گیری است؛ MMS یا مقایسه‌ی دو کد جای آن را نمی‌گیرد.
- **Qualified for intended use** تنها پس از عبور تمام دروازه‌های متناسب با دامنه‌ی استفاده مجاز است.

هیچ نتیجه‌ی این دفتر، تأییدیه‌ی طراحی سازه، انطباق آیین‌نامه‌ای یا گواهی ایمنی محسوب نمی‌شود.

## ۷. مسیر جداگانه‌ی SuiteSparse AMD WASM (غیر Rust)

مخزن یک WASM مستقل دیگر در `wasm/suitesparse-amd/` دارد که با C/Emscripten ساخته می‌شود و AMD 3.3.4 را برای ordering به‌کار می‌گیرد. این مسیر بخشی از crate Rust Q4 نیست و نباید شواهد یا وضعیت qualification آن با Rust/WASM ادغام شود. سورس، toolchain و نسخه‌های upstream در README و build script پین شده‌اند. اولین اجراهای workflow اختصاصی به runner واقعی رسیدند اما در CMake متوقف شدند: `BLA_VENDOR` در مسیر optional no-BLAS تعریف نشده بود. build script با `BLA_VENDOR=Generic` به‌عنوان metadata-only workaround اصلاح شد، درحالی‌که BLAS همچنان غیرفعال است؛ پنج اجرای اصلی `46936225955`، `46936832825`، `46937591606`، `46938409389` و `46938764742` و سه اجرای تکمیلی `46939895075`، `46940130849` و `46940539221` native/WASM build، Node integration، Q4 cantilever و Chromium Worker را با موفقیت گذراندند؛ اجرای چهارم و پنجم هر کدام ۱۰ فایل Vitest و ۵۶ تست را با سه آزمون مرز پیام Worker پاس کردند. در پنج اجرای اصلی Q4 12×4، زمان AMD به‌ترتیب 13.664، 12.405، 9.023، 7.597 و 8.010 ms بود، درحالی‌که RCM به‌ترتیب 10.022، 7.066، 8.983، 8.959 و 4.959 ms بود. سه اجرای تکمیلی AMD/RCM را به‌ترتیب 18.751/8.052، 8.806/10.178 و 11.466/9.360 ms ثبت کردند؛ در مجموع AMD در شش اجرا کندتر و در دو اجرا سریع‌تر بود، اما در هر هشت اجرا fill بیشتری داشت. برتری زمانی در fixture گرافی نیز بین اجراها پایدار نبود. بنابراین default تغییر نمی‌کند. این شواهد فقط برای همان fixtures معتبرند و AMD WASM همچنان experimental/opt-in است تا qualification استقرار، حافظه، اندازه‌های بزرگ و پایداری کامل شود.

| RUST-12 | مقایسه‌ی differential بین موتور Rust/WASM و حل‌گر مرجع TypeScript برای پاسخ‌های واقعی محدود بود. | در Chromium Production، همان مدل plane-stress standard Q4 به هر دو موتور داده می‌شود و ۵۴ کمیت در هر سناریو مقایسه می‌شوند: جابه‌جایی‌ها، واکنش‌ها، مساحت و ژاکوبین، تنش/کرنش چهار نقطه‌ی گاوس، von Mises، انرژی کرنشی، تعادل نیرو و گشتاور. سناریوها: nodal loads، edge traction و body force. گزارش evidence اختلاف را بر تلرانس ترکیبی absolute/relative نرمال می‌کند. | **Verified for stated cases:** Rust run `46969963313` و CI `46969963408` موفق؛ هر سه سناریو ۵۴ مقایسه داشتند و بیشترین normalized difference برابر `0.0145519` (حدود 1.46% تلرانس مجاز) بود. مقایسه‌ی pointwise برای B-bar plane strain با TypeScript standard Q4 انجام نمی‌شود چون فرمول‌بندی‌ها متفاوت‌اند؛ differential چندالمانی/مش بزرگ و مدل‌های پیچیده‌تر هنوز بازند. |
