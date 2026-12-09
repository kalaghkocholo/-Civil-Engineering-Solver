# دفتر ممیزی، اصلاح و احراز صلاحیت Rust/WASM

**تاریخ ممیزی:** ۲ دسامبر ۲۰۲۶  
**مخزن:** `kalaghkocholo/-Civil-Engineering-Solver`  
**شاخه‌ی کاری:** `main` — بدون ایجاد شاخه‌ی جدید  
**وضعیت کلی تا 2026-12-09:** دروازه‌ی live Production browser و مقایسه‌ی کامل Q4 QoI در هفت سناریو با TypeScript برای دامنه‌ی ثبت‌شده موفق شده‌اند. Rust/WASM همچنان experimental/opt-in است؛ مقایسه با حل‌گر خارجی، تعمیم B-bar به توپولوژی‌های بیشتر/مش نزدیک وارونگی و تصمیم intended-use هنوز بازند.

این سند مرجع اجراییِ وضعیت Rust/WASM است. این سند جایگزین مبانی علمی و برنامه‌ی کلان پروژه نیست؛ آن‌ها را به کد، آزمون، شواهد CI و موانع پذیرش پیوند می‌دهد.

## ۱. تصمیم‌های حاکم

1. هدف از Rust/WASM، داشتن یک پیاده‌سازی مستقل برای مقایسه‌ی عددی و کارایی است؛ نه صرفاً ساخت موفق WASM.
2. قرارداد `Solver Contract v1` مرز تبادل داده است. هیچ اشاره‌گر، کلاس، شیء Worker یا view حافظه‌ی WASM نباید از این مرز عبور کند.
3. Rust/WASM تا عبور از دروازه‌های Verification، مقایسه‌ی مستقل، سازگاری قرارداد، امنیت استقرار و qualification منابع، به‌عنوان موتور production-qualified یا پیش‌فرض ارتقا نمی‌یابد؛ ثبت فعلی آن فقط experimental/opt-in است.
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
- **Contract-v1 differential on real browser Workers:** Rust run [47353146979](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47353146979), commit `dd6fc1a060202f9dd6c5fc0c6c07287125928eb2`, completed successfully. The same JSON request was sent through the TypeScript bridge into the Rust WASM Worker and compared against the TypeScript solver for seven plane-stress Q4 cases (nodal, edge, body and combined loads; regular/distorted 2×2 meshes; two-material interface). Maximum normalized difference was 0.0145519 of the predeclared tolerance. Larger matched 8×8, 16×16 and 24×24 meshes compared 2,553, 10,089 and 22,617 quantities with maximum normalized differences 0.0027285, 0.0039790 and 0.0110845. Chromium, Firefox and WebKit Worker comparisons passed. These normalized values are tolerance fractions, not physical percent errors. Plane-strain B-bar remains a convergence-order comparison only against TypeScript standard Q4; no pointwise equality is claimed. This does not constitute a matched CalculiX/Abaqus/ANSYS comparison or experimental Validation.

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
4. **QoI مستقل:** مقایسه‌ی کامل میدان‌ها با TypeScript در هفت سناریوی Q4 تنش صفحه‌ای موفق شده است (run `48381400514`؛ جزئیات در بخش ۱۸). این differential دو پیاده‌سازی داخلی است؛ مقایسه با حل‌گر خارجی مانند CalculiX/Code_Aster و Validation تجربی همچنان بازند.
5. **قرارداد بین دو موتور:** differential در Chromium، Firefox و WebKit اکنون پنج سناریو را پوشش می‌دهد: سه حالت تک‌المانی (nodal load، edge traction، body force)، مش منظم ۲×۲ و مش اعوجاج‌یافته‌ی ۲×۲. هر سناریو جابه‌جایی، واکنش، مساحت، detJ، تنش/کرنش نقاط گاوس، von Mises، انرژی و تعادل نیرو/گشتاور را مقایسه می‌کند. آزمون سه‌مرورگری روی commit `5c46bd6` در Rust run `47006906269` و CI `47006906344` موفق شد. مش‌های بزرگ‌تر، چند نوع/ترکیب بارگذاری هم‌زمان و مقایسه‌ی pointwise با B-bar (فرمول‌بندی متفاوت) همچنان باز است.
6. **استقرار مرورگر و Vercel:** Production-style preview با base path غیرریشه‌ای `/civil-q4-preview/` و CSP دقیق `vercel.json` در Chromium، Firefox و WebKit اجرا شد؛ module Worker، WASM، Plane Stress، Plane Strain B-bar و differential دو موتور موفق شدند (Rust run `46974131486`). build script برای محیط واقعی Vercel اصلاح شد و Vercel-style bootstrap در CI اجباری و موفق است. **Deployment واقعی Vercel هنوز تأیید نشده:** API درخواست Preview را با 402 به‌علت اتمام سهمیه‌ی ۱۰۰ deployment روزانه رد کرد؛ `retryAfter=86400`. نیازمند صبر تا آزادشدن سهمیه یا اقدام حساب است.
7. **منابع:** برآورد working-set، سقف کاری 384 MiB، حداکثر حافظه‌ی خطی WASM برابر 512 MiB، high-water و deadline/termination در Worker تأیید شده‌اند. `maxRuntimeMs` از زمان submit و با احتساب queue wait محاسبه می‌شود؛ درخواست منقضی‌شده در صف Worker ایجاد نمی‌کند. این رفتار در CI run `46972049461` با ۶۳۴ تست موفق تأیید شد؛ Rust/WASM run `46971305172` نیز ۳۹ تست native، WASM release، Node Worker، Production Preview/CSP و Chromium را سبز کرد. بنچمارک Chromium run `46969963313` برای 48×48 (4802 DOF): solve median/P95 `36/61 ms`، wall-clock `406/439 ms`، estimate `384,327,776 bytes`، WASM high-water `74,448,896 bytes`، main-page JS heap حدود `60.6 MB`، PSS حدود `454 MB` و RSS sum حدود `766 MB` بود. JS heap فقط main-page isolate است، نه Worker heap؛ RSS sum ممکن است صفحات مشترک را دوباره بشمارد. 384 MiB سقف allocator یا OS نیست؛ maximum سخت WASM 512 MiB است. cancellation مشارکتی داخل faer factorization پیاده‌سازی نشده است.
8. **مدیریت وابستگی — بسته شد:** `Cargo.lock` در commit `c7bdeedbc512c8fb452b03b55b8481e5f3367c41` ثبت شد؛ Rust run 46935220132 هر دو `cargo test --locked` و `cargo build --locked` را اجرا کرد. SHA-256: `4b90f28eaaf295c4a930ae16aca3c24db05463d2442db03ad067e5a9c0febec4`. Rust run 46935491360 نیز اسکریپت build محلی را با همین lockfile اجرا کرد و موفق شد.
9. **تصمیم Promotion:** پس از تکمیل موارد بالا، مرور مستقل علمی/عددی و تصمیم صریح درباره‌ی محدوده‌ی intended use. تا آن زمان promotion به وضعیت production-qualified یا default ممنوع می‌ماند؛ ثبت فعلی به‌عنوان adapter آزمایشی حفظ می‌شود.

## ۶. سیاست تفسیر نتیجه

- **Implemented** به معنی وجود کد است.
- **Verified for stated cases** به معنی عبور آزمون‌های نام‌برده برای همان موارد است.
- **Solution-verified for stated cases** به معنی عبور معیار خطای جواب برای QoI و شبکه‌های مشخص است.
- **Validated** نیازمند داده‌ی تجربی کنترل‌شده و عدم‌قطعیت اندازه‌گیری است؛ MMS یا مقایسه‌ی دو کد جای آن را نمی‌گیرد.
- **Qualified for intended use** تنها پس از عبور تمام دروازه‌های متناسب با دامنه‌ی استفاده مجاز است.

هیچ نتیجه‌ی این دفتر، تأییدیه‌ی طراحی سازه، انطباق آیین‌نامه‌ای یا گواهی ایمنی محسوب نمی‌شود.

## ۷. مسیر جداگانه‌ی SuiteSparse AMD WASM (غیر Rust)

مخزن یک WASM مستقل دیگر در `wasm/suitesparse-amd/` دارد که با C/Emscripten ساخته می‌شود و AMD 3.3.4 را برای ordering به‌کار می‌گیرد. این مسیر بخشی از crate Rust Q4 نیست و نباید شواهد یا وضعیت qualification آن با Rust/WASM ادغام شود. سورس، toolchain و نسخه‌های upstream در README و build script پین شده‌اند. اولین اجراهای workflow اختصاصی به runner واقعی رسیدند اما در CMake متوقف شدند: `BLA_VENDOR` در مسیر optional no-BLAS تعریف نشده بود. build script با `BLA_VENDOR=Generic` به‌عنوان metadata-only workaround اصلاح شد، درحالی‌که BLAS همچنان غیرفعال است؛ پنج اجرای اصلی `46936225955`، `46936832825`، `46937591606`، `46938409389` و `46938764742` و سه اجرای تکمیلی `46939895075`، `46940130849` و `46940539221` native/WASM build، Node integration، Q4 cantilever و Chromium Worker را با موفقیت گذراندند؛ اجرای چهارم و پنجم هر کدام ۱۰ فایل Vitest و ۵۶ تست را با سه آزمون مرز پیام Worker پاس کردند. در پنج اجرای اصلی Q4 12×4، زمان AMD به‌ترتیب 13.664، 12.405، 9.023، 7.597 و 8.010 ms بود، درحالی‌که RCM به‌ترتیب 10.022، 7.066، 8.983، 8.959 و 4.959 ms بود. سه اجرای تکمیلی AMD/RCM را به‌ترتیب 18.751/8.052، 8.806/10.178 و 11.466/9.360 ms ثبت کردند؛ در مجموع AMD در شش اجرا کندتر و در دو اجرا سریع‌تر بود، اما در هر هشت اجرا fill بیشتری داشت. برتری زمانی در fixture گرافی نیز بین اجراها پایدار نبود. بنابراین default تغییر نمی‌کند. این شواهد فقط برای همان fixtures معتبرند و AMD WASM همچنان experimental/opt-in است تا qualification استقرار، حافظه، اندازه‌های بزرگ و پایداری کامل شود.

| RUST-12 | مقایسه‌ی differential بین موتور Rust/WASM و حل‌گر مرجع TypeScript برای پاسخ‌های واقعی محدود بود. | در Chromium، Firefox و WebKit، پنج سناریو (سه تک‌المانی، یک مش منظم ۲×۲ و یک مش اعوجاج‌یافته‌ی ۲×۲) با مقایسه‌ی جابه‌جایی، واکنش، مساحت، detJ، تنش/کرنش نقاط گاوس، von Mises، انرژی و تعادل نیرو/گشتاور اجرا می‌شوند. | **Verified for stated cases:** Rust run `47006906269` و CI `47006906344` روی commit `5c46bd6` موفق؛ پنج سناریو در سه مرورگر عبور کردند. مش بزرگ‌تر، بارگذاری ترکیبی گسترده و مقایسه‌ی pointwise برای B-bar همچنان بازند. |

| RUST-13 | build واقعی Vercel هنگام bootstrap کردن `wasm-bindgen` شکست می‌خورد؛ checksum path با محل ذخیره‌ی آرشیو هم‌خوان نبود و در محیط Vercel مسیر `$HOME/.cargo/bin` وجود نداشت. | آرشیو در مسیر `gh-release/` مطابق checksum upstream ذخیره و بررسی می‌شود؛ پیش از نصب CLI مسیر `$HOME/.cargo/bin` ساخته و به PATH اضافه می‌شود. CI با `CIVIL_FORCE_WASM_BINDGEN_BOOTSTRAP=1` مسیر bootstrap واقعی را حتی در صورت نصب قبلی ابزار اجباری اجرا می‌کند. | **Code fix verified in CI:** Rust run `46974131486` شامل Vercel-style build و Node Worker موفق؛ CI `46974131465` با ۶۳۴ تست موفق/۷ skip. **Actual Vercel preview pending:** درخواست deployment با خطای `402 payment_required` و resource `api-deployments-free-per-day` رد شد؛ سهمیه‌ی ۱۰۰ deployment روزانه تمام شده و `retryAfter=86400` اعلام شده است. پس از آزادشدن سهمیه یا اقدام حساب، preview واقعی باید دوباره ساخته شود. |

## ۸. بازبینی زنده‌ی شش ایراد ممیزی و وضعیت استقرار — ۳ دسامبر ۲۰۲۶

این بخش، وضعیت گزارش ممیزی شش‌گانه‌ی ۲ دسامبر را با کد و شواهد موجود روی `main` در ۳ دسامبر تطبیق می‌دهد. سوابق قبلی در بخش‌های بالا حفظ شده‌اند و این بخش وضعیت جدیدتر را ثبت می‌کند.

| مورد ممیزی | وضعیت زنده در `main` | شواهد و محدودیت |
|---|---|---|
| ۱. قرارداد انتقال بارهای گسترده | **رفع‌شده و برای مسیرهای مشخص تأییدشده** | `ContractQ4Model` از `serde(rename_all = "camelCase", deny_unknown_fields)` استفاده می‌کند. آزمون `contract_v1_json_boundary_maps_camel_case_element_actions_into_the_physical_solution` درخواست JSON با `edgeTractions` و `bodyForces` را از مرز Deserialize عبور می‌دهد و تغییر جواب فیزیکی را نسبت به baseline بررسی می‌کند. این آزمون، مسیر نام‌گذاری و اعمال بار را برای سناریوهای مشخص پوشش می‌دهد. |
| ۲. حافظه، زمان و لغو | **تا حد زیادی مهار شده؛ تضمین مطلق نیست** | برآورد working-set پیش از حل، سقف کاری 384 MiB، حداکثر حافظه‌ی خطی WASM برابر 512 MiB، بررسی high-water، صف یک اجرای فعال و دو منتظر، deadline از زمان submit با احتساب صف و terminate کردن Worker در پایان مهلت پیاده‌سازی شده‌اند. با این حال cancellation مشارکتی داخل فاکتورگیری `faer` وجود ندارد؛ terminate مرز توقف سخت است. برآورد working-set سقف allocator یا OS نیست و اندازه‌گیری JS heap/مصرف کل دستگاه کامل نیست. |
| ۳. محدودیت LLT | **بهبود کدی انجام شد؛ Qualification نهایی در انتظار CI است** | مسیر پیش‌فرض همچنان `faer-sparse-llt` و مخصوص SPD است. مسیر صریح `sparse-direct-lu` با ماتریس کامل و sparse LU اضافه شد تا دستگاه وارون‌پذیر عمومی را حل کند؛ این مسیر خودکار نیست، ماتریس را SPD اعلام نمی‌کند (`matrixClass=unknown`) و هشدار پایداری سازه‌ای می‌دهد. آزمون ماتریس متقارن نامعین ۲×۲ و parity حل Q4 اضافه شده‌اند. تغییرات در commitهای `d10a3d8`, `0ca1620`, `d652e4d`, `7eb8f59` ثبت شده‌اند؛ مسیر LLT پیش‌فرض و LU صریح حفظ شده است. CI عمومی run `47069674712` و Rust/WASM run `47069674591` (شامل Browser Worker در Chromium، Firefox و WebKit) موفق‌اند. این موفقیت، محدودیت‌های عدد شرطی و صلاحیت دامنه‌های نامعین را حذف نمی‌کند. LU singularity/conditioning را به‌تنهایی تشخیص قطعی نمی‌دهد؛ کنترل finite result و residual لازم است و qualification دامنه‌های نامعین همچنان باز است. |
| ۴. شواهد Q4 B-bar | **برای خانواده‌های آزموده‌شده تقویت و تأیید شده؛ تعمیم عمومی باز است** | طیف مستقل ماتریس 8×8 و آزمون rank/energy پنج هندسه و `nu=0.30, 0.45, 0.49, 0.499` را پوشش می‌دهد. MMS تحلیلی divergence-free روی خانواده‌های strong-shear، trapezoid و skew-trapezoid در سطوح مش 2/4/8/16 و QoIهای جابه‌جایی، کرنش، تنش و انرژی اجرا شده است. مش‌های نزدیک وارونگی، خانواده‌های توپولوژیک بیشتر و cross-check مستقل با نرم‌افزار دیگر هنوز لازم‌اند؛ این شواهد معادل Validation تجربی یا صلاحیت عمومی نیستند. |
| ۵. اعتبارسنجی خروجی | **برای قرارداد Q4 فعلی به‌طور قابل‌توجهی تکمیل و آزموده شده** | اعتبارسنجی TypeScript شناسه‌ها و تعداد نتایج، مقادیر متناهی، چهار نقطه‌ی گاوس، مختصات طبیعی/فیزیکی، ژاکوبین، سازگاری تنش معادل، داده‌های تخت‌شده، انرژی و ناوردایی‌های تعادل را بررسی می‌کند؛ پاسخ ناسازگار باعث قرنطینه و خاتمه‌ی Worker می‌شود. آزمون‌های منفی برای خروجی ناقص/غیرمتناهی و invariantهای ناسازگار موجودند. این تأیید به خروجی‌های همین قرارداد و فرمول‌بندی Q4 محدود است. |
| ۶. استقرار WASM | **باینری و glue در Production منتشر شده‌اند؛ ادغام در مسیر حل‌گر برنامه انجام نشده است** | deployment با SHA برابر `8f98faf99a78fa195bd4b30ad5b16416e8d379e1` و سپس commit مستندسازی `388f9c9` در Vercel با وضعیت `READY` ثبت شده است. در دامنه‌ی Production، فایل glue و باینری WASM به‌ترتیب HTTP 200 با اندازه‌ی 9,581 و 744,534 بایت دارند؛ فراخوانی مستقیم Node از همین باینری یک Q4 plane-stress را با `completed`، چهار جابه‌جایی، چهار تنش و چهار نقطه‌ی گاوس حل کرد. در ممیزی ۳ دسامبر، `createCivilSolverRegistry()` فقط adapterهای TypeScript را ثبت می‌کرد؛ از آن زمان `RustQ4WasmSolverAdapter` به Registry مشترک اضافه شده و Q4 workspace آن را با `engineId` صریح و opt-in انتخاب می‌کند؛ این مسیر هنوز production-qualified نیست. صفحه‌ی مستقل Browser Smoke نیز در build معمول Production منتشر نشده و مسیر بررسی‌شده HTTP 404 داد. CI جداگانه، preview تولیدی با `CIVIL_Q4_SMOKE_BUILD=1` و CSP را در Chromium/Firefox/WebKit با موفقیت آزموده است؛ این مدرک، اجرای Rust از UI واقعی Production نیست. |

### شواهد زنده‌ی استقرار و CI

- GitHub Actions — Rust/WASM Q4: [run 46974131486](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46974131486) — موفق.
- GitHub Actions — CI عمومی: [run 46974131465](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46974131465) — موفق.
- Vercel deployment: [deployment HGvRWXao2yFHQ5whMLuRyj9C9mGT](https://vercel.com/kalaghkochak-9847/civil-circleci-bridge/HGvRWXao2yFHQ5whMLuRyj9C9mGT) — `READY`, `production`, commit `8f98faf`.
- URL مستقرشده: [civil-circleci-bridge.vercel.app](https://civil-circleci-bridge.vercel.app).

**تصمیم Qualification:** این شش مورد نباید همگی «بسته» علامت بخورند. مورد ۱ برای مسیرهای بارگذاری ثابت آزموده‌شده بسته است؛ مورد ۲ با سقف منابع و خاتمه‌ی سخت Worker مهار شده، ولی cancellation مشارکتی داخل `faer` و اندازه‌گیری کامل مصرف حافظه همچنان محدودیت‌اند؛ مورد ۳ با مسیر اختیاری Sparse LU بهبود یافته و منتظر CI/Qualification است؛ مورد ۴ برای خانواده‌های MMS آزموده‌شده شواهد دارد، اما cross-check مستقل خارجی و دامنه‌های هندسی بیشتر باز است؛ مورد ۵ برای قرارداد فعلی Q4 پوشش دارد؛ مورد ۶ از نظر انتشار asset در Vercel تأیید شده، اما ادغام Rust در Registry و اجرای آن از UI اصلی عمداً تا تکمیل دروازه‌های Qualification مسدود است. differential چندالمانی ۲×۲ و اعوجاج‌یافته بسته شده، ولی مش‌های بزرگ‌تر و QoI مستقل هنوز بازند.

## ۹. آزمون مستقیم باینری مستقرشده و تفکیک استقرار از ادغام برنامه — ۳ دسامبر ۲۰۲۶

### شواهد مستقیم از دامنه‌ی Production

- صفحه‌ی اصلی `https://civil-circleci-bridge.vercel.app/` با HTTP 200 پاسخ داد و CSP شامل `script-src 'self' 'wasm-unsafe-eval'`، `worker-src 'self'` و `connect-src 'self'` بود.
- `/wasm/rust-q4/civil_rust_wasm_q4_prototype.js`: HTTP 200، نوع `application/javascript`، 9,581 بایت.
- `/wasm/rust-q4/civil_rust_wasm_q4_prototype_bg.wasm`: HTTP 200، نوع `application/wasm`، 744,534 بایت.
- glue و باینری از همان دامنه‌ی Production دریافت و در Node.js مقداردهی شدند. `faer_sparse_spd_smoke()` بردار مرجع `[1/11, 7/11, 0]` را برگرداند. سپس `solve_q4_contract` برای مدل Q4 تک‌المانی plane-stress با وضعیت `completed` اجرا شد؛ چهار جابه‌جایی، چهار تنش، چهار نقطه‌ی گاوس و residual نسبی حدود `2.72e-16` گزارش شد. این یک آزمون مستقیم ABI/باینری مستقرشده در Node است، نه آزمون مرورگر.
- مسیر `/rust/wasm-q4-prototype/browser-smoke.html` روی دامنه‌ی Production با HTTP 404 پاسخ داد؛ بنابراین صفحه‌ی آزمایش مرورگر به‌عنوان route عمومی Production منتشر نشده است.

### مرز ادغام در کد برنامه

- `src/fem/solver.worker.ts` برای `solve-contract`، `executeSolverRequest(createCivilSolverRegistry(), ...)` را فراخوانی می‌کند.
- `src/fem/solver-orchestrator.ts` در `createCivilSolverRegistry()` سه adapter شامل `TypeScriptTrussSolverAdapter`، `TypeScriptContinuumSolverAdapter` و `RustQ4WasmSolverAdapter` را ثبت می‌کند؛ Rust با priority پایین‌تر و `experimental: true` ثبت شده است.
- `src/fem/rust-q4-wasm.ts` bridge آزمایشی و opt-in را پیاده می‌کند؛ خود bridge یک Registry entry نیست، بلکه از طریق `RustQ4WasmSolverAdapter` ثبت‌شده فراخوانی می‌شود.
- `vite.config.ts` ورودی HTML آزمایشی Rust را فقط وقتی `CIVIL_Q4_SMOKE_BUILD=1` باشد به build اضافه می‌کند. Workflow اختصاصی همین متغیر را برای preview آزمایشی تنظیم می‌کند؛ build معمول Vercel این ورودی را ندارد.

### نتیجه و اقدام بعدی

**WASM asset deployment: Verified for the historical deployment evidence. Direct binary/ABI smoke from deployed asset: Passed in Node. Browser Worker qualification: Passed in CI production-style preview on Chromium, Firefox and WebKit. Application Registry integration: Implemented in code; the Q4 workspace selects the registered Rust adapter explicitly and requires opt-in. CI #2319 passed TypeScript validation, 770 tests and the production bundle. Live UI-to-Rust execution on the latest deployed Vercel version: Not verified; the current deployment status remains pending.**

این جداسازی با Gate 9 و تصمیم Promotion بخش ۵ سازگار است: تا تکمیل QoI مستقل، differential روی مش‌های بزرگ‌تر، مقایسه‌ی خارجی و تصمیم صریح درباره‌ی intended use، Rust نباید به‌عنوان موتور production-qualified یا default ارتقا یابد؛ ثبت فعلی آن در Registry صرفاً experimental و opt-in است. differential مش ۲×۲ منظم و اعوجاج‌یافته در run `47006906269` بسته شد. مسیر Sparse LU همچنان انتخاب صریح و opt-in است؛ موفقیت CI به معنی اثبات پایداری سازه‌ای یا صلاحیت عمومی LU نیست. اقدام بعدی، افزودن مقایسه‌ی مستقل، آزمون مکانیزم‌های داخلی و بررسی stability/conditioning روی خانواده‌های وسیع‌تر است، نه فعال‌سازی خاموش یا خودکار موتور Rust در UI.


## ۱۰. تخمین Fill-in و عدد شرطی برای LLT/LU — ۳ دسامبر ۲۰۲۶

### پیاده‌سازی

در commit `ee92ce73223bbdee947ccc6f70db1ea4f98fc8ee`، سپس اصلاح دسترسی CSC در `40e2d9ac6c8b972558b82d95df8fbe6a93e655bb`، تشخیص‌های زیر به خروجی حل‌گر Q4 افزوده شدند:

1. **برآورد ساختاری Fill-in:** پس از اعمال قیود و تشکیل دستگاه کاهش‌یافته، گراف sparsity ساخته می‌شود. الگوریتم حذف Minimum Degree با شکستن تساوی بر اساس شماره‌ی گره، همسایگان فعال را به clique تبدیل می‌کند و تعداد درایه‌های فاکتور را تخمین می‌زند. خروجی شامل `estimatedFactorNonzeros`، `inputMatrixNonzeros`، `estimatedFillRatio` و شناسه‌ی روش است. تعریف شمارش برای LLT از مثلث پایین و برای LU از دو مثلث به‌علاوه‌ی قطر استفاده می‌کند.
2. **تخمین عدد شرطی:** روش تکراری Hager–Higham برای `κ₁(A)=||A||₁ ||A⁻¹||₁` به‌کار رفته است. نرم یک‌هنجاری ماتریس از ستون‌های CSC محاسبه می‌شود و برآورد نرم معکوس با حل‌های `A x=b` و `Aᵀ x=b`، حداکثر در ۸ تکرار، به‌دست می‌آید. اگر برآورد نامعتبر باشد، مقدار `conditionEstimate1` برابر null خواهد بود. مقدار تخمینی حداقل `1e12` هشدار تشخیصی ایجاد می‌کند؛ این آستانه معیار رد خودکار حل نیست.
3. **اعتبارسنجی مرز TypeScript:** فیلدهای جدید، روش تخمین و حداقل مقدار مجاز در bridge بررسی می‌شوند؛ پاسخ با نسبت Fill-in نامعتبر رد می‌شود.
4. **آزمون‌ها:** تست گراف مسیر و چرخه، Fill-in مورد انتظار را بررسی می‌کند؛ برای چرخه‌ی چهارگرهی، فاکتور LLT تخمینی ۹ در برابر ۸ درایه‌ی الگوی ورودی و نسبت ۱٫۱۲۵ به‌دست می‌آید. تست ماتریس قطری `diag(1, 1e-6)` تخمین عدد شرطی `1e6` را کنترل می‌کند. تست قرارداد و تست منفی TypeScript نیز فیلدهای جدید را پوشش می‌دهند.

### محدودیت‌های مهم و مرز ادعا

- تخمین گرافی Fill-in، ordering واقعی `faer` را بازتولید نمی‌کند. برای LU، تخمین بر پایه‌ی گراف متقارن است، در حالی که مسیر LU از COLAMD و pivoting عددی استفاده می‌کند؛ بنابراین `estimatedFactorNonzeros` همچنان تخمین است و نباید به‌عنوان شمارش واقعی یا سقف حافظه تفسیر شود.
- wrapper سطح بالای `faer 0.24.4` ساختار داخلی فاکتور را مستقیماً در اختیار مصرف‌کننده نمی‌گذارد. برای ممیزی، از APIهای عمومی پایین‌سطح استفاده شد: `factorize_symbolic_cholesky` و `SymbolicCholeskyRaw` برای الگوی LLT، و `factorize_symbolic_lu` به‌همراه `SimplicialLu` برای شمارش فاکتور عددی LU. این کار نیازمند دست‌کاری حافظه‌ی private یا parsing خروجی Debug نیست.
- تخمین Hager–Higham شاخص عددی تکراری است، **کران قطعی عدد شرطی نیست** و جایگزین تحلیل مقیاس‌بندی، خطای پسرو/پیشرو، آزمون حساسیت یا بررسی مکانیزم سازه نمی‌شود.
- عدد شرطی بالا به‌تنهایی به معنای ناپایداری فیزیکی نیست؛ عدد شرطی پایین نیز پایداری سازه‌ای را اثبات نمی‌کند. هیچ fallback خودکار LLT به LU فعال نشده است.
- تخمین Fill-in و حافظه دو مفهوم مستقل‌اند: برآورد working-set محافظه‌کارانه‌ی پیش‌حل همچنان سقف کاری قبلی را کنترل می‌کند و Fill-in تخمینی فعلاً جایگزین آن نشده است.

### شواهد CI

- Commit پیاده‌سازی: `ee92ce73223bbdee947ccc6f70db1ea4f98fc8ee`؛ خطای اولیه‌ی API `col_iter` با استفاده از دسترسی CSC اصلاح شد.
- Commit آزمون و اعتبارسنجی: `a26ea0d2e62c3c55babb2e0a0731b1f028f33871`.
- CI عمومی run [47069674712](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47069674712) — موفق.
- Rust/WASM run [47069674591](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47069674591) — هر دو job `verify` و `browser-worker` موفق؛ اجرای differential و benchmark در Chromium و differential در Firefox و WebKit نیز موفق.

**تصمیم فعلی:** تخمین گرافی Fill-in و تخمین شرطی همچنان diagnostics آزمایشی هستند. شمارش فاکتور LLT و LU در مسیر Simplicial در شش حالت مش انجام شده و حافظه‌ی پایدار مسیر Supernodal نیز در سه توپولوژی نامنظم با API پایین‌سطح و آستانه‌ی صریح اندازه‌گیری شده است (بخش‌های ۱۱ و ۱۲). این اندازه‌گیری، انتخاب خودکار wrapper در همه‌ی اندازه‌ها یا workspace و peak memory را Qualification نمی‌کند؛ بنابراین estimator فعلی همچنان سقف قطعی حافظه نیست.


## ۱۱. ممیزی تجربی Fill-in در مش‌های Q4 منظم و اعوجاج‌یافته — ۳ دسامبر ۲۰۲۶

### روش ممیزی

آزمون `compares_fill_estimates_with_faer_factor_patterns_on_regular_and_distorted_meshes` به‌صورت test-only اضافه شد؛ در حل‌گر production هزینه‌ی فاکتورگیری دوم یا instrumentation اضافی اجرا نمی‌شود.

1. شش مش Q4 از خانواده‌ی manufactured plane-stress ساخته شدند: تقسیم‌بندی‌های ۴×۴، ۸×۸ و ۱۲×۱۲، هرکدام در حالت منظم و اعوجاج‌یافته. اعوجاج به مختصات گره‌های داخلی اعمال شد و اتصال المان‌ها ثابت ماند.
2. ماتریس کاهش‌یافته‌ی سختی با همان ترتیب DOF و مونتاژ Q4 ساخته شد. سپس حل‌گر LLT و LU اجرا شدند تا تخمین‌های موجود در پاسخ حل‌گر ثبت شوند.
3. **LLT:** الگوی واقعی symbolic از API پایین‌سطح `factorize_symbolic_cholesky` با AMD استخراج شد. برای simplicial، تعداد nonzeroهای CSC فاکتور مستقیماً شمارش شد؛ برای supernodal، تعداد ساختاری از بلوک مثلثی قطری و الگوی سطرهای خارج از supernode محاسبه شد. این شمارش structural nonzeros است، نه تعداد slotهای dense ذخیره‌سازی supernodal.
4. **LU:** از `factorize_symbolic_lu` برای گرفتن همان ترتیب‌دهی ستونی COLAMD و از `factorize_simplicial_numeric_lu` برای اجرای فاکتورگیری عددی Simplicial استفاده شد. تعداد nonzeroهای L و U شمرده و قطر مشترک یک‌بار منظور شد. این اندازه‌گیری، فاکتور عددی Simplicial با ترتیب COLAMD است؛ ادعای مشاهده‌ی مستقیم فاکتور supernodal داخلی wrapper تولیدی نیست.

### نتایج اندازه‌گیری

درصد خطا برابر است با `abs(estimate - actual) / actual × 100`.

| تقسیم‌بندی | DOF آزاد | LLT تخمین | LLT واقعی symbolic | خطای LLT | LU تخمین | LU واقعی numeric | خطای LU |
|---|---:|---:|---:|---:|---:|---:|---:|
| ۴×۴ | ۱۸ | ۱۱۱ | ۱۱۱ | ۰٫۰۰٪ | ۲۰۴ | ۲۴۴ | ۱۶٫۳۹٪ |
| ۸×۸ | ۹۸ | ۱٬۴۳۱ | ۱٬۲۶۷ | ۱۲٫۹۴٪ | ۲٬۷۶۴ | ۲٬۹۲۴ | ۵٫۴۷٪ |
| ۱۲×۱۲ | ۲۴۲ | ۴٬۷۵۱ | ۴٬۷۰۳ | ۱٫۰۲٪ | ۹٬۲۶۰ | ۱۱٬۷۰۰ | ۲۰٫۸۵٪ |

حالت اعوجاج‌یافته دقیقاً همین اعداد را تولید کرد؛ این نتیجه با ثابت‌ماندن توپولوژی سازگار است: تغییر مختصات بدون تغییر اتصال گره/المان، الگوی sparsity و Fill-in ساختاری را عوض نمی‌کند.

### تفسیر مهندسی

- در LLT، تخمین Minimum Degree در این خانواده‌ی مش، از تطابق کامل در مش کوچک تا خطای حدود ۱۳٪ در مش متوسط و حدود ۱٪ در مش بزرگ‌تر رسید. تخمین در ۸×۸ محافظه‌کارانه و در دو اندازه‌ی دیگر نزدیک به الگوی واقعی بود.
- در LU، تخمین در هر سه اندازه کمتر از شمارش numeric Simplicial بود؛ میزان کم‌برآورد از حدود ۵٫۵٪ تا ۲۰٫۹٪ تغییر کرد. این رفتار با تفاوت ordering و pivoting سازگار است و نشان می‌دهد تخمین فعلی LU برای پیش‌بینی قطعی مصرف حافظه کافی نیست.
- یک ضریب ایمنی ثابت بر اساس فقط سه اندازه‌ی یک خانواده‌ی مش، از نظر مهندسی توجیه کافی ندارد؛ بنابراین عمداً multiplier تجربی یا تضمین conservative به کد اضافه نشد.
- این آزمون، مقایسه‌ی LU عددی را برای مسیر Simplicial انجام می‌دهد. برای بستن کامل Qualification، باید آمار storage واقعی مسیر supernodal production نیز از API instrumentation رسمی یا تغییر upstream قابل پشتیبانی به‌دست آید.
- Fill-in هنوز به estimator حافظه‌ی preflight تبدیل نشده است. محدودیت حافظه‌ی فعلی باید مستقل از این تخمین باقی بماند.

### شواهد CI

- Commit آزمون و ممیزی: `e3768f8f59054ff59b39af1537af9121804276a3`.
- آزمون Rust native: **۴۶ passed، صفر failed**؛ شش ردیف ممیزی در خروجی test با پیشوند `FILL_AUDIT` ثبت شدند.
- CI عمومی run [47075165610](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47075165610) — موفق.
- Rust/WASM run [47075165899](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47075165899) — هر دو job `verify` و `browser-worker` موفق؛ اجرای Worker، differential و resource benchmark در Chromium و differential در Firefox و WebKit موفق.

**تصمیم:** این بخش، مقایسه‌ی Fill-in برای LLT و LU Simplicial را روی خانواده‌ی مش‌های آزموده‌شده می‌بندد. اندازه‌گیری حافظه‌ی مسیر Supernodal و مش‌های دارای تغییر توپولوژی در بخش ۱۲ تکمیل شده است؛ محدودیت‌های تعمیم و تمایز آن با انتخاب خودکار مسیر production در همان بخش ثبت شده‌اند. هیچ تغییری در انتخاب پیش‌فرض LLT، انتخاب صریح LU یا ثبت موتور Rust در Production Registry ایجاد نشده است.


## ۱۲. ممیزی حافظه‌ی Supernodal LU روی توپولوژی‌های نامنظم Q4 — ۳ دسامبر ۲۰۲۶

### روش اندازه‌گیری

این ممیزی کاملاً test-only است و هیچ instrumentation یا تخصیص حافظه‌ی اضافه‌ای به مسیر حل production وارد نمی‌کند.

1. سه مدل Q4 با شبکه‌ی پایه‌ی ۱۶×۱۶ ساخته شدند و چهار المان در هر مدل حذف شد تا سه توپولوژی متفاوت ایجاد شود: حفره‌ی مرکزی، بریدگی کناری و بریدگی پلکانی. گره‌های بدون المان و قیود متناظر آن‌ها از مدل آزمون حذف شدند تا orphan node باقی نماند.
2. برای مسیر Supernodal، API پایین‌سطح factorize_symbolic_lu با SupernodalThreshold::FORCE_SUPERNODAL فراخوانی شد و سپس NumericLu::factorize_numeric_lu فاکتور عددی را ساخت. موفقیت فاکتور عددی و انتخاب variant سوپرنودال در آزمون بررسی شد.
3. یک Global Allocator فقط در پیکربندی cfg(test)، تخصیص‌های زنده و اوج تخصیص‌های زنده‌ی heap در همان thread را ثبت می‌کند. اندازه‌گیری از شروع symbolic factorization تا پایان numeric factorization فعال است؛ بنابراین high-water mark شامل تخصیص‌های موقت از جمله MemBuffer workspace و ساختارهای پایدار symbolic/numeric می‌شود. در پایان operation، heap زنده‌ی پایدار نیز جداگانه ثبت می‌شود.
4. peak_factorization_heap_bytes اوج مجموع اندازه‌ی درخواست‌شده‌ی allocationهای زنده در همان thread است؛ نه RSS فرایند، نه حافظه‌ی فیزیکی واقعی allocator و نه لزوماً peak کل فرایند. peak_over_persistent_bytes اختلاف high-water mark با heap زنده‌ی انتهای factorization است؛ این اختلاف شاخصی از تخصیص‌های موقت/گذراست و اندازه‌گیری خالص scratch buffer به‌تنهایی نیست. ویژگی Rayon برای faer غیرفعال است و ممیزی با Par::Seq اجرا می‌شود. ماتریس ورودی و تخصیص‌های threadهای دیگر خارج از شمارش‌اند. تخمین estimatedFactorNonzeros تعداد ساختاری/تخمینی است و واحد آن با بایت اندازه‌گیری‌شده یکسان نیست.

### نتایج

| توپولوژی | المان | DOF آزاد | nnz ماتریس کاهش‌یافته | تخمین Fill-in LU | heap پایدار Supernodal | peak heap Supernodal |
|---|---:|---:|---:|---:|---:|---:|
| حفره‌ی مرکزی | ۲۵۲ | ۴۴۸ | ۷٬۲۹۶ | ۲۱٬۸۲۴ | ۴٬۶۱۲٬۲۴۰ بایت (۴٫۳۹۹ MiB) | ۵٬۹۳۷٬۶۱۶ بایت (۵٫۶۶۱ MiB) |
| بریدگی کناری | ۲۵۲ | ۴۴۸ | ۷٬۳۳۶ | ۲۲٬۲۲۴ | ۴۵۰٬۵۴۴ بایت (۰٫۴۳۰ MiB) | ۱٬۷۷۶٬۵۶۰ بایت (۱٫۶۹۴ MiB) |
| بریدگی پلکانی | ۲۵۲ | ۴۵۰ | ۷٬۳۰۸ | ۲۱٬۶۵۲ | ۳۸۹٬۸۴۰ بایت (۰٫۳۷۲ MiB) | ۱٬۷۱۵٬۵۳۶ بایت (۱٫६३६ MiB) |

### صحت عددی و مقایسه‌ی حل‌گرها

| توپولوژی | residual نسبی LU | residual نسبی LLT | نتیجه |
|---|---:|---:|---|
| حفره‌ی مرکزی | ۱٫۰۱۰۶×۱۰⁻¹⁵ | ۸٫۱۶۹۲×۱۰⁻¹⁶ | هر دو همگرا |
| بریدگی کناری | ۸٫۲۰۸۴×۱۰⁻¹⁶ | ۷٫۳۵۹۹×۱۰⁻¹⁶ | هر دو همگرا |
| بریدگی پلکانی | ۸٫۸۹۹۰×۱۰⁻¹⁶ | ۸٫۲۸۶۰×۱۰⁻¹⁶ | هر دو همگرا |

### تفسیر و مرز ادعا

- با تعداد المان یکسان و DOF تقریباً یکسان، حافظه‌ی پایدار Supernodal بین حدود ۰٫۳۷۲ تا ۴٫۳۹۹ MiB تغییر کرد؛ حالت حفره‌ی مرکزی بیش از ۱۰ برابر بریدگی کناری حافظه‌ی پایدار گرفت. پس DOF، تعداد المان و nnz ورودی به‌تنهایی برای پیش‌بینی حافظه‌ی Supernodal کافی نیستند؛ شکل گراف، ترتیب‌دهی و ادغام supernodeها اثر تعیین‌کننده دارند.
- در سه توپولوژی، peak heap از حدود ۱٫۶۴ تا ۵٫۶۶ MiB تغییر کرد. اختلاف peak با heap پایدار حدود ۱٫۲۶ MiB بود؛ این مقدار high-water تخصیص‌های گذراست و نباید به‌عنوان اندازه‌ی خالص workspace تعبیر شود.
- آزمون، مسیر Supernodal را با آستانه‌ی صریح FORCE_SUPERNODAL فعال کرد. رفتار مسیر پیش‌فرض faer در اندازه‌های مختلف و همین توپولوژی‌ها در بخش ۱۳ بررسی شده است.
- اندازه‌گیری، حافظه‌ی درخواست‌شده‌ی heap را از allocator آزمایشی می‌گیرد، نه RSS یا حافظه‌ی فیزیکی allocator. بنابراین این اعداد سقف peak کل فرایند یا preflight limit نیستند.
- نتایج سه توپولوژی برای اثبات یک ضریب ایمنی عمومی یا یک مدل حافظه‌ی تعمیم‌پذیر کافی نیستند. تخمین Fill-in فعلی همچنان diagnostics است و وارد کنترل قطعی حافظه نشده است.
- هیچ تغییری در policy انتخاب خودکار LLT، انتخاب صریح LU، fallback حل‌گر یا ثبت Rust/WASM در Production Registry ایجاد نشده است.

### شواهد آزمون و CI

- Commit پیاده‌سازی ممیزی و آزمون Supernodal: 88075b56c5f5a97c78fb1772c97ea8b601b7748a.
- آزمون Rust native: **۴۷ passed، صفر failed**؛ سه ردیف با پیشوند SUPERNODAL_LU_AUDIT در log ثبت شدند.
- CI عمومی run [47077515324](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47077515324) — موفق.
- Rust/WASM run [47077515317](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47077515317) — هر دو job verify و browser-worker موفق؛ اجرای production Worker و differential/resource benchmark در Chromium و differential در Firefox و WebKit موفق.

**تصمیم:** اندازه‌گیری heap پایدار و peak heap مسیر Supernodal روی سه توپولوژی نامنظم Q4 انجام شد. ممیزی مسیر پیش‌فرض faer LU و مقایسه‌ی انتخاب Simplicial/Supernodal در شبکه‌های منظم و نامنظم در بخش ۱۳ ثبت شده است. این نتایج هنوز مدل حافظه‌ی تعمیم‌پذیر یا سقف peak کل فرایند ایجاد نمی‌کنند.


## ۱۳. ممیزی peak heap و انتخاب پیش‌فرض Simplicial/Supernodal در LU — ۳ دسامبر ۲۰۲۶

### روش ممیزی

- allocator آزمایشی cfg(test) به‌روزرسانی شد تا علاوه بر heap زنده در انتهای فاکتورگیری، high-water mark تخصیص‌های زنده‌ی همان thread را نیز ثبت کند.
- برای شبکه‌های منظم Q4 plane-stress، مسیر داخلی پیش‌فرض faer 0.24.4 با LuSymbolicParams::default() در تقسیم‌بندی‌های ۱۲، ۱۶، ۲۰، ۲۴، ۲۸، ۳۲، ۳۶ و ۴۰ اندازه‌گیری شد. در این آزمون، LU صریحاً درخواست شده و فقط انتخاب داخلی faer بین Simplicial و Supernodal مشاهده می‌شود؛ این آزمون به معنای تغییر policy سطح برنامه‌ی automatic نیست.
- برای سه توپولوژی نامنظم بخش ۱۲، همان مسیر پیش‌فرض با مسیر اجباری FORCE_SUPERNODAL مقایسه شد. هر دو مسیر از همان ماتریس کاهش‌یافته و Par::Seq استفاده کردند.
- persistent heap حافظه‌ی زنده‌ی symbolic/numeric در پایان factorization است. peak heap high-water mark کل allocationهای زنده در طول operation است؛ اختلاف این دو فقط شاخص تخصیص‌های گذراست و معادل اندازه‌گیری خالص workspace نیست.

### نتایج مسیر پیش‌فرض faer روی شبکه‌های منظم

| شبکه | المان | DOF آزاد | nnz ماتریس | مسیر پیش‌فرض faer LU | heap پایدار | peak heap | peak منهای پایدار |
|---|---:|---:|---:|---|---:|---:|---:|
| ۱۲×۱۲ | ۱۴۴ | ۲۴۲ | ۳٬۸۴۴ | Simplicial | ۳۰۶٬۵۴۴ B | ۹۰۴٬۳۰۴ B | ۵۹۷٬۷۶۰ B |
| ۱۶×۱۶ | ۲۵۶ | ۴۵۰ | ۷٬۳۹۶ | Simplicial | ۶۱۱٬۴۴۰ B | ۱٬۸۰۵٬۶۸۰ B | ۱٬۱۹۴٬۲۴۰ B |
| ۲۰×۲۰ | ۴۰۰ | ۷۲۲ | ۱۲٬۱۰۰ | Simplicial | ۱٬۲۱۴٬۳۲۰ B | ۳٬۵۹۶٬۹۱۲ B | ۲٬۳۸۲٬۵۹۲ B |
| ۲۴×۲۴ | ۵۷۶ | ۱٬۰۵۸ | ۱۷٬۹۵۶ | Simplicial | ۲٬۴۱۰٬۰۹۶ B | ۴٬۸۰۳٬۴۴۰ B | ۲٬۳۹۳٬۳۴۴ B |
| ۲۸×۲۸ | ۷۸۴ | ۱٬۴۵۸ | ۲۴٬۹۶۴ | Simplicial | ۲٬۴۲۹٬۲۹۶ B | ۷٬۱۹۴٬۷۳۶ B | ۴٬۷۶۵٬۴۴۰ B |
| ۳۲×۳۲ | ۱٬۰۲۴ | ۱٬۹۲۲ | ۳۳٬۱۲۴ | Simplicial | ۴٬۸۱۰٬۸۶۴ B | ۱۴٬۳۰۹٬۷۴۴ B | ۹٬۴۹۸٬۸۸۰ B |
| ۳۶×۳۶ | ۱٬۲۹۶ | ۲٬۴۵۰ | ۴۲٬۴۳۶ | Supernodal | ۷٬۷۵۴٬۹۰۴ B | ۱۸٬۰۲۸٬۸۲۴ B | ۱۰٬۲۷۳٬۹۲۰ B |
| ۴۰×۴۰ | ۱٬۶۰۰ | ۳٬۰۴۲ | ۵۲٬۹۰۰ | Supernodal | ۶٬۸۴۰٬۱۵۲ B | ۱۷٬۳۱۹٬۵۱۲ B | ۱۰٬۴۷۹٬۳۶۰ B |

در این خانواده‌ی منظم، تغییر variant بین ۱٬۹۲۲ و ۲٬۴۵۰ DOF آزاد مشاهده شد. این بازه فقط یک مشاهده‌ی تجربی برای این خانواده، نسخه‌ی faer و تنظیمات آزموده‌شده است؛ آستانه‌ی عمومی برای سایر گراف‌ها یا نسخه‌ها نیست.

### مقایسه‌ی مسیر پیش‌فرض و Supernodal اجباری روی توپولوژی‌های نامنظم

| توپولوژی | DOF آزاد | انتخاب پیش‌فرض faer | heap پایدار پیش‌فرض | peak پیش‌فرض | heap پایدار Supernodal اجباری | peak Supernodal اجباری |
|---|---:|---|---:|---:|---:|---:|
| حفره‌ی مرکزی | ۴۴۸ | Simplicial | ۶۱۱٬۳۴۴ B | ۱٬۸۰۵٬۳۲۸ B | ۴٬۶۱۲٬۲۴۰ B | ۵٬۹۳۷٬۶۱۶ B |
| بریدگی کناری | ۴۴۸ | Simplicial | ۶۱۱٬۳۴۴ B | ۱٬۸۰۵٬۳۲۸ B | ۴۵۰٬۵۴۴ B | ۱٬۷۷۶٬۵۶۰ B |
| بریدگی پلکانی | ۴۵۰ | Simplicial | ۶۱۱٬۴۴۰ B | ۱٬۸۰۵٬۶۸۰ B | ۳۸۹٬۸۴۰ B | ۱٬۷۱۵٬۵۳۶ B |

### تفسیر مهندسی و محدودیت‌ها

- مسیر پیش‌فرض داخلی faer در هر سه توپولوژی نامنظم با حدود ۴۵۰ DOF، Simplicial بود؛ در شبکه‌ی منظم، این مسیر در ۳۶×۳۶ و ۴۰×۴۰ به Supernodal تغییر کرد. بنابراین تصمیم داخلی faer صرفاً تابع DOF نیست و ساختار گراف/ordering نیز مهم است.
- در شبکه‌ی منظم، peak heap با افزایش اندازه رشد کرد و در نمونه‌های Supernodal به حدود ۱۷ تا ۱۸ MB رسید. اختلاف peak با heap پایدار نیز از حدود ۰٫۶ MB تا بیش از ۱۰ MB تغییر کرد؛ پس نادیده‌گرفتن تخصیص‌های گذرا می‌تواند تصویر ناقصی از نیاز حافظه بدهد.
- در توپولوژی حفره‌ی مرکزی، Supernodal اجباری نسبت به مسیر پیش‌فرض Simplicial heap پایدار بسیار بیشتری داشت؛ اما در بریدگی کناری و پلکانی، heap پایدار Supernodal اجباری کمتر از مسیر پیش‌فرض بود. این تفاوت نشان می‌دهد برتری حافظه‌ای یک variant را نمی‌توان بدون توجه به topology و ordering تعمیم داد.
- peak heap اندازه‌ی درخواست‌شده‌ی allocationهای زنده در یک thread است؛ overhead داخلی allocator، حافظه‌ی threadهای دیگر، RSS و peak کل فرایند را اندازه نمی‌گیرد. از این اعداد نباید سقف حافظه یا ضریب ایمنی عمومی استخراج کرد.
- انتخاب خودکار سطح برنامه همچنان automatic -> LLT باقی می‌ماند؛ sparse-direct-lu انتخاب صریح کاربر است. این ممیزی هیچ fallback خودکار LLT به LU یا تغییر Production Registry ایجاد نمی‌کند.

### شواهد آزمون و CI

- Commit اندازه‌گیری peak heap و انتخاب داخلی faer تا مش ۴۰×۴۰: 36fe5f2be151a6a9f8f8dff2ffa7b6c35f1452bd.
- Commit مقایسه‌ی مسیر پیش‌فرض و Supernodal اجباری روی توپولوژی‌های نامنظم: 81272ceba5f3a5d89594481616189ebc1327cb33.
- آزمون Rust native: **۴۸ passed، صفر failed**؛ هشت ردیف AUTO_LU_AUDIT و سه ردیف SUPERNODAL_LU_AUDIT ثبت شدند.
- CI عمومی run [47079801162](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47079801162) — موفق.
- Rust/WASM run [47079801101](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47079801101) — هر دو job verify و browser-worker موفق؛ اجرای production Worker و differential/resource benchmark در Chromium و differential در Firefox و WebKit موفق.

**تصمیم:** ممیزی test-only heap پایدار، peak heap و انتخاب داخلی Simplicial/Supernodal در هشت اندازه‌ی منظم و سه توپولوژی نامنظم تکمیل شد. این شواهد برای توصیف رفتار آزموده‌شده مناسب‌اند، اما هنوز Qualification حافظه برای همه‌ی سازه‌ها، peak کل فرایند، یا تمام نسخه‌ها و توپولوژی‌ها نیستند. estimator حافظه‌ی preflight و policy حل‌گر production تغییر نکرده‌اند.


## ۱۴. اعتبارسنجی تکمیلی تخمین عدد شرطی Hager–Higham — ۳ دسامبر ۲۰۲۶

### مسئله‌ی کشف‌شده و اصلاح

آزمون اولیه فقط یک ماتریس قطری را بررسی می‌کرد. افزودن ماتریس SPD کوچک با درایه‌های خارج‌قطر نشان داد که معیار توقف اولیه می‌تواند پس از بردار یکنواخت اولیه متوقف شود؛ در این حالت جمع مؤلفه‌های معکوس به‌علت خنثی‌شدن علامت‌ها کوچک است و تخمین عدد شرطی کمتر از مقدار واقعی به‌دست می‌آید.

اصلاح انجام‌شده در تابع تخمین عدد شرطی این است که الگوریتم پیش از اعمال معیار توقف، دست‌کم یک بردار پایه‌ی واحد را نیز probe کند. این تغییر در الگوریتم تشخیص/تخمین عدد شرطی است و هیچ تغییری در انتخاب حل‌گر، ماتریس مونتاژشده یا سیاست fallback ایجاد نمی‌کند.

### مجموعه‌ی آزمون مرجع

آزمون جدید سه حالت مستقل را بررسی می‌کند:

| ماتریس | ویژگی | عدد شرطی دقیق ۱-هنجار | نتیجه |
|---|---|---:|---|
| [[1, 100], [0, 1]] | نامتقارن و دارای کوپل‌شدگی خارج‌قطر | ۱۰٬۲۰۱ | تطابق در تلرانس آزمون |
| [[2, 1], [1, 2]] | متقارن مثبت‌معین | ۳ | تطابق در تلرانس آزمون |
| 10^-8 × [[2, 1], [1, 2]] | همان ماتریس SPD با مقیاس کوچک‌تر | ۳ | ناوردایی نسبت به مقیاس در تلرانس آزمون |

آزمون قطری قبلی با عدد شرطی ۱۰^۶ نیز حفظ شده است. در آزمون‌های جدید، حل مستقیم و حل ترانهاده به‌صورت جداگانه به estimator داده می‌شوند تا مسیر ماتریس نامتقارن نیز بررسی شود.

### تفسیر و حدود اعتبار

- آزمون SPD، نقص توقف زودهنگام را آشکار کرد؛ این نقص با probe اجباری یک بردار پایه اصلاح شد.
- مجموعه‌ی آزمون اکنون ماتریس قطری، نامتقارن کوپل‌شده، SPD و تغییر مقیاس یکنواخت را پوشش می‌دهد.
- این آزمون‌ها اعتبار پیاده‌سازی را برای نمونه‌های کوچک مرجع افزایش می‌دهند؛ اما تخمین Hager–Higham همچنان یک **تخمین تکراری** است، نه کران قطعی عدد شرطی و نه گواه پایداری سازه‌ای.
- آزمون جامع‌تر روی ماتریس‌های بزرگ FEM، کنتراست شدید خواص مصالح، مش‌های بدشکل و مقایسه با عدد شرطی مرجع مستقل همچنان لازم است. آستانه‌ی هشدار 10^12 نیز فعلاً diagnostic است و معیار رد/قبول سازه یا حل نیست.

### شواهد آزمون و CI

- Commit آزمون‌های مرجع: d1d83cf65a66d8e6f5d67542ddd5c769346e1b0f؛ آزمون SPD نشان داد معیار توقف اولیه یک مورد را کم‌برآورد می‌کند.
- Commit اصلاح معیار توقف: e2769bbacee3d27254344c771814de3da6519708.
- آزمون Rust native: **۴۹ passed، صفر failed**؛ هر دو آزمون تخمین شرطی diagonal و coupled-matrix موفق شدند.
- CI عمومی run [47081514588](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47081514588) — موفق؛ **۶۳۸ تست موفق، ۷ مورد skipped**.
- Rust/WASM run [47081514683](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47081514683) — هر دو job verify و browser-worker موفق؛ build باینری WASM، آزمون Worker و differential/resource benchmark در Chromium، و differential در Firefox و WebKit موفق.

**تصمیم:** نقص توقف زودهنگام در تخمین‌گر با آزمون مرجع بازتولید و اصلاح شد. تخمین شرطی همچنان صرفاً یک شاخص تشخیصی است؛ این مرحله آن را به کران قطعی، معیار پایداری یا Qualification عمومی برای همه‌ی ماتریس‌های FEM تبدیل نمی‌کند.


## ۱۵. مقایسه‌ی تخمین Hager–Higham با مرجع dense روی ماتریس‌های FEM — ۳ دسامبر ۲۰۲۶

### روش اعتبارسنجی

برای بررسی رفتار تخمین‌گر روی ماتریس‌های واقعی‌تر FEM، آزمون test-only با نام `validates_hager_higham_against_dense_reference_on_q4_fem_matrices` اضافه شد. مرجع مستقل آزمون، ماتریس sparse کاهش‌یافته را به dense تبدیل می‌کند، وارون‌سازی را با Gauss–Jordan و partial pivoting انجام می‌دهد و سپس مقدار دقیق محاسبه‌شده‌ی یک‌هنجار ماتریس و وارون آن را در حاصل‌ضرب `||A||₁ ||A⁻¹||₁` به‌کار می‌برد. این مرجع فقط برای اندازه‌های متوسط و در تست اجرا می‌شود و در مسیر حل production فراخوانی نمی‌شود.

### نتایج ثبت‌شده

| حالت FEM | DOF آزاد | nnz ماتریس کاهش‌یافته | Hager–Higham | مرجع dense | نسبت تخمین/مرجع |
|---|---:|---:|---:|---:|---:|
| مش منظم ۴×۴ | ۱۸ | ۱۹۶ | 1.00400911e1 | 1.00400911e1 | 1.000000 |
| مش منظم ۸×۸ | ۹۸ | ۱٬۴۴۴ | 4.08568421e1 | 4.08568421e1 | 1.000000 |
| مش منظم ۱۲×۱۲ | ۲۴۲ | ۳٬۸۴۴ | 9.26349343e1 | 9.26349343e1 | 1.000000 |
| مش منظم ۱۶×۱۶ | ۴۵۰ | ۷٬۳۹۶ | 1.65230011e2 | 1.65230011e2 | 1.000000 |
| مش اعوجاج‌یافته ۱۲×۱۲ | ۲۴۲ | ۳٬۸۴۴ | 9.51133021e1 | 9.51133021e1 | 1.000000 |
| کنتراست مدول الاستیسیته ۱۰⁶، مش ۸×۸ | ۹۸ | ۱٬۴۴۴ | 2.10966989e7 | 2.10966989e7 | 1.000000 |

در هر شش حالت، نسبت چاپ‌شده برابر ۱٫۰۰۰۰۰۰ بوده است. این برابری، نتیجه‌ی همین خانواده‌ی آزموده‌شده است و نباید به‌عنوان تضمین برابری برای ماتریس‌های عمومی یا بزرگ‌تر تعمیم داده شود. مرجع dense از نظر روش حل وارون مستقل از iterationهای Hager–Higham است، اما هر دو از همان ماتریس کاهش‌یافته‌ی مونتاژشده استفاده می‌کنند؛ بنابراین این آزمون، خطای مونتاژ FEM را مستقلاً اعتبارسنجی نمی‌کند.

### آزمون و شواهد CI

- Commit افزودن مرجع dense و شش حالت FEM: `ec50bae548c2f90de1d44441830f266254c59a1d`.
- آزمون Rust native: **۵۰ passed، صفر failed**؛ آزمون جدید `validates_hager_higham_against_dense_reference_on_q4_fem_matrices` موفق شد.
- CI عمومی run [47106848970](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47106848970) — موفق؛ اعتبارسنجی TypeScript، unit/integration tests و production bundle موفق.
- Rust/WASM run [47106848963](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47106848963) — هر دو job `verify` و `browser-worker` موفق؛ native Rust tests، build WASM، isolated Node Worker، و آزمون production-style Worker و differential در Chromium، Firefox و WebKit موفق.

### حدود اعتبار و کار باقی‌مانده

- بزرگ‌ترین نمونه‌ی این ممیزی ۴۵۰ DOF آزاد و ۷٬۳۹۶ درایه‌ی غیرصفر داشت؛ این آزمون هنوز مقیاس‌های بزرگ صنعتی را پوشش نمی‌دهد.
- مش اعوجاج‌یافته فقط یک شدت اعوجاج و کنتراست مصالح فقط یک الگوی تقسیم‌بندی با نسبت مدول ۱۰⁶ را پوشش می‌دهد.
- مرجع dense برای ماتریس‌های متوسط مناسب است و نباید در مسیر production یا برای اندازه‌های بزرگ استفاده شود.
- برابری مشاهده‌شده در این شش مورد، Hager–Higham را به کران قطعی تبدیل نمی‌کند. تخمین همچنان diagnostic است و آستانه‌ی هشدار ۱۰¹² معیار رد/قبول سازه یا اثبات پایداری نیست.
- گام‌های بعدی Qualification: ماتریس‌های نزدیک به تکین با قیود مرزی متنوع، حساسیت نسبت به تعداد iteration، اعوجاج هندسی شدیدتر، کنتراست‌های چندناحیه‌ای و بزرگ‌تر، و مقایسه با مرجع مستقل در اندازه‌هایی که محاسبه‌ی dense هنوز عملی باشد.

**تصمیم:** اعتبارسنجی FEM در اندازه‌ی متوسط برای شش حالت ثبت‌شده موفق است و هر دو workflow CI سبز هستند. تخمین شرطی در وضعیت diagnostic باقی می‌ماند؛ هیچ آستانه‌ی production، انتخاب حل‌گر، fallback یا ثبت Rust/WASM در Production Registry در این مرحله تغییر نکرده است.


## ۱۶. حساسیت تخمین Hager–Higham به تعداد iteration در دستگاه‌های نزدیک به تکین — ۳ دسامبر ۲۰۲۶

### روش آزمون

برای جدا کردن اثر بودجه‌ی iteration از سایر عوامل، یک ورودی داخلی test-only با پارامتر `max_iterations` اضافه شد. تابع Production `estimate_condition_number_1` بدون تغییر قرارداد، همچنان تابع داخلی را با سقف ثابت ۸ iteration فراخوانی می‌کند؛ بنابراین این قابلیت برای تنظیم پویای Production یا تغییر سیاست solver معرفی نشده است.

آزمون `validates_hager_higham_iteration_sensitivity_for_near_singular_diagonal_systems` سه ماتریس قطری کنترل‌شده با مقادیر قطری `diag(1, epsilon)` و `epsilon = 10^-6, 10^-10, 10^-14` را بررسی می‌کند. عدد شرطی یک‌هنجار مرجع در هر حالت برابر `1/epsilon` است. بودجه‌های ۱، ۲، ۴ و ۸ iteration ارزیابی شدند؛ بودجه‌ی صفر نیز باید به‌عنوان ورودی نامعتبر رد شود.

### نتایج واقعی لاگ Rust native

| epsilon | عدد شرطی دقیق | ۱ iteration | ۲ iteration | ۴ iteration | ۸ iteration |
|---:|---:|---:|---:|---:|---:|
| ۱۰⁻⁶ | ۱٫۰×۱۰⁶ | ۵٫۰۰۰۰۰۵×۱۰⁵ | ۱٫۰×۱۰⁶ | ۱٫۰×۱۰⁶ | ۱٫۰×۱۰⁶ |
| ۱۰⁻¹⁰ | ۱٫۰×۱۰¹⁰ | ۵٫۰۰۰۰۰۰×۱۰⁹ | ۱٫۰×۱۰¹⁰ | ۱٫۰×۱۰¹⁰ | ۱٫۰×۱۰¹⁰ |
| ۱۰⁻¹⁴ | ۱٫۰×۱۰¹⁴ | ۵٫۰۰۰۰۰۰×۱۰¹³ | ۱٫۰×۱۰¹⁴ | ۱٫۰×۱۰¹⁴ | ۱٫۰×۱۰¹⁴ |

در این نمونه‌ی ساختاریافته، بردار شروع یکنواخت در iteration اول نیمی از جمع غالب ستون معکوس را می‌بیند؛ probe بردار پایه در iteration دوم مقدار مرجع را بازیابی می‌کند. آزمون همچنین غیرکاهشی‌بودن تخمین در بودجه‌های متوالی را برای این موارد کنترل کرده است.

### شواهد آزمون و CI

- Commit آزمون و wrapper با بودجه‌ی قابل تنظیم در محدوده‌ی داخلی: `2b6a740eb0ea9638869e4614fd05158687a78f8c`.
- آزمون Rust native: **۵۱ passed، صفر failed**؛ آزمون جدید iteration sensitivity موفق شد.
- CI عمومی run [47107919470](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47107919470) — موفق؛ TypeScript validation، unit/integration tests و production bundle همگی موفق.
- Rust/WASM run [47107919609](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47107919609) — هر دو job `verify` و `browser-worker` موفق؛ native tests، WASM build و memory ceiling، Node binding، Vercel-style production build، isolated Node Worker، اجرای production-style Rust Q4 Worker و differential/resource checks در Chromium، Firefox و WebKit موفق.
- لاگ native شامل سه ردیف `CONDITION_ITERATION_AUDIT` است که اعداد جدول بالا از آن استخراج شده‌اند.

### حدود اعتبار و تفسیر

- این آزمون، حساسیت iteration را برای سه ماتریس قطری کنترل‌شده نشان می‌دهد؛ ماتریس قطری نزدیک به تکین، نماینده‌ی همه‌ی ماتریس‌های FEM نزدیک به تکین یا دارای کوپل‌شدگی نیست.
- بازیابی دقیق در iteration دوم را نمی‌توان به دستگاه‌های عمومی، ماتریس‌های نامتقارن، گراف‌های sparse پیچیده یا حل‌های دارای خطای عددی تعمیم داد.
- آزمون FEM با مرجع dense در بخش ۱۵ همچنان یک مجموعه‌ی جداگانه است و این بخش آن را جایگزین نمی‌کند.
- آستانه‌ی هشدار عدد شرطی همچنان diagnostic است و معیار رد سازه، اثبات پایداری یا مجوز پذیرش پاسخ نیست.

**تصمیم:** آزمون iteration sensitivity و هر دو workflow CI برای commit فوق موفق‌اند. مسیر Production همچنان با سقف ۸ iteration ثابت باقی مانده است. Qualification برای ماتریس‌های نزدیک به تکینِ دارای کوپل‌شدگی، شرایط مرزی متنوع و ماتریس‌های FEM بزرگ‌تر همچنان باز است.


## ۱۷. حساسیت تخمین Hager–Higham روی دستگاه‌های SPD نزدیک به تکین با کوپل‌شدگی خارج‌قطر — ۳ دسامبر ۲۰۲۶

### هدف و ساختار آزمون

برای پوشش محدودیت بخش ۱۶، آزمون test-only با نام `validates_hager_higham_on_coupled_near_singular_spd_systems` افزوده شد. برخلاف ماتریس قطری بخش قبل، این آزمون ماتریس متقارن مثبت‌معینِ کوپل‌شده‌ی زیر را بررسی می‌کند:

`A = [[1, 1], [1, 1 + delta]]`

برای `delta > 0`، دترمینان ماتریس برابر `delta` و عدد شرطی دقیق یک‌هنجار آن برابر `(2 + delta)^2 / delta` است. حل و حل ترانهاده با وارون تحلیلی همین ماتریس انجام می‌شوند. بودجه‌های یک و دو iteration با مقدار دقیق مقایسه شده‌اند؛ مسیر Production و سقف ثابت هشت iteration تغییر نکرده است.

### نتایج واقعی

| delta | عدد شرطی دقیق | تخمین پس از ۱ iteration | تخمین پس از ۲ iteration | خطای نسبی پس از ۲ iteration |
|---:|---:|---:|---:|---:|
| ۱۰⁻⁶ | 4.00000400×10⁶ | 1.00000050 | 4.00000400×10⁶ | 1.110×10⁻¹⁶ |
| ۱۰⁻⁹ | 4.00000000×10⁹ | 1.00000008 | 4.00000000×10⁹ | ۰ |
| ۱۰⁻¹² | 4.00000000×10¹² | 1.00008890 | 4.00000000×10¹² | 1.110×10⁻¹⁶ |

این نتایج نشان می‌دهند در این خانواده‌ی ۲×۲، iteration نخست به‌علت ساختار کوپل‌شده تخمین بسیار کم‌تری می‌دهد و iteration دوم مقدار مرجع را در دقت ماشین بازیابی می‌کند. این رفتار مختص همین ماتریس و روش آزمون است و نباید به همه‌ی دستگاه‌های sparse یا FEM تعمیم داده شود.

### شواهد آزمون و CI

- Commit آزمون: `e21c01fd57d3e5e34ad55dbcda220ae553bf44e6`.
- آزمون Rust native: **۵۲ passed، صفر failed**؛ آزمون coupled near-singular با موفقیت اجرا شد.
- CI عمومی run [47108693282](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47108693282) — job `verify` موفق؛ TypeScript validation، unit/integration tests و production bundle موفق.
- Rust/WASM run [47108693259](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47108693259) — jobهای `verify` و `browser-worker` هر دو موفق؛ build و memory ceiling باینری WASM، isolated Node Worker، production-style Rust Q4 Worker و آزمون‌های differential در Chromium، Firefox و WebKit موفق.
- لاگ native شامل سه ردیف `CONDITION_COUPLED_AUDIT` است که اعداد جدول از آن استخراج شده‌اند.

### حدود اعتبار و کار باقی‌مانده

- ماتریس آزموده‌شده فقط ۲×۲ و تحلیلی است؛ این آزمون، ماتریس مونتاژشده‌ی FEM یا مونتاژ/قیود مرزی را اعتبارسنجی نمی‌کند.
- تنها یک الگوی کوپل‌شدگی و سه مقدار `delta` بررسی شده‌اند؛ ماتریس‌های بزرگ sparse، چندناحیه‌ای، نامتقارن، مش‌های بدشکل و دستگاه‌های نزدیک مکانیزم هنوز به آزمون مستقل نیاز دارند.
- بازیابی مقدار مرجع در iteration دوم برای این نمونه‌ها، تضمین همگرایی دو iteration برای ماتریس عمومی نیست.
- تخمین عدد شرطی همچنان diagnostic است؛ آستانه‌ی هشدار ۱۰¹² معیار رد/قبول سازه، اثبات پایداری یا مجوز پذیرش پاسخ نیست.

**تصمیم:** آزمون coupled near-singular و هر دو workflow CI برای commit فوق موفق‌اند. این نتیجه شکاف آزمون کوپل‌شدگی را در سطح یک ماتریس تحلیلی کوچک کاهش می‌دهد، اما Qualification روی دستگاه‌های واقعی FEM با قیود متنوع و اندازه‌ی بزرگ‌تر همچنان باز است. هیچ تغییری در انتخاب حل‌گر، fallback policy یا ثبت Rust/WASM در Production Registry ایجاد نشده است.


## ۱۸. مقایسه‌ی کامل کمیت‌های خروجی Rust/WASM و TypeScript روی مش‌های بزرگ‌تر — ۹ دسامبر ۲۰۲۶

### روش و دامنه

آزمون `scripts/benchmarks/rust-q4-qoi.integration.test.ts` همان درخواست Solver Contract v1 را به `TypeScriptContinuumSolverAdapter` و تابع واقعی `solve_q4_contract` در باینری browser-target WASM می‌دهد. حل‌گر TypeScript با `sparse-direct` و Rust با sparse LLT اجرا می‌شود. تطبیق نتایج با شناسه‌ی گره، المان و مختصات طبیعی نقاط گاوس انجام می‌شود.

هفت سناریو اجرا شدند: مش منظم 1×1، 2×1، 4×4، 8×8 و 16×16؛ مش اعوجاج‌یافته‌ی 8×8؛ و مش 4×4 با edge traction و body force هم‌زمان.

کمیت‌های مقایسه‌شده: جابه‌جایی هر DOF، واکنش‌ها، مؤلفه‌های تنش و کرنش در تمام نقاط گاوس، فون‌مایزز، مساحت و هندسه‌ی نقاط گاوس، انرژی کرنشی انتگرال‌گیری‌شده از میدان‌ها، residual و تعادل نیرو/لنگر.

تلرانس‌ها پیش از اجرا تعیین شدند: جابه‌جایی L∞ و L2 و سایر میدان‌ها L∞ برابر `5e-8`؛ هندسه و مساحت `1e-11`؛ تعادل نیرو و لنگر `1e-8`؛ residual نسبی هر حل‌گر `1e-8`.

### نتایج

| سناریو | گره | المان | DOF | خطای جابه‌جایی | خطای واکنش | خطای تنش | خطای کرنش | خطای فون‌مایزز | خطای انرژی |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| منظم 1×1 | 4 | 1 | 8 | 2.239e-15 | 2.501e-15 | 2.389e-15 | 2.212e-15 | 2.039e-15 | 3.949e-15 |
| منظم 2×1 | 6 | 2 | 12 | 2.519e-15 | 3.752e-15 | 4.234e-15 | 2.478e-15 | 3.287e-15 | 4.729e-15 |
| منظم 4×4 | 25 | 16 | 50 | 1.173e-14 | 7.664e-15 | 1.101e-14 | 1.605e-14 | 1.103e-14 | 2.197e-14 |
| منظم 8×8 | 81 | 64 | 162 | 1.222e-13 | 1.405e-13 | 1.419e-13 | 1.416e-13 | 1.436e-13 | 2.430e-13 |
| منظم 16×16 | 289 | 256 | 578 | 3.062e-13 | 3.486e-13 | 3.526e-13 | 3.524e-13 | 3.556e-13 | 6.126e-13 |
| اعوجاج‌یافته 8×8 | 81 | 64 | 162 | 8.819e-14 | 9.633e-14 | 9.679e-14 | 9.688e-14 | 9.786e-14 | 1.747e-13 |
| بار گسترده 4×4 | 25 | 16 | 50 | 1.098e-14 | 7.829e-15 | 1.069e-14 | 1.391e-14 | 1.096e-14 | 2.162e-14 |

بیشینه‌ی اختلاف نسبی مشاهده‌شده در میدان جابه‌جایی `3.062e-13`، واکنش `3.486e-13`، تنش `3.526e-13`، کرنش `3.524e-13`، فون‌مایزز `3.556e-13` و انرژی `6.126e-13` بود. بیشینه‌ی خطای نسبی هندسه‌ی گاوس `3.419e-16` و مساحت المان `1.777e-15` بود. عدم‌تعادل نسبی نیرو حداکثر `7.923e-13` و لنگر حداکثر `5.289e-13` بود.

### شواهد CI و artifact

- Workflow [48381400514](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48381400514)، run 62، روی commit `64d592345814f69ccc7deedee7302f389f056f9c`: **SUCCESS**. Build WASM، آزمون QoI، build برنامه، Production Preview و browser E2E همگی موفق شدند.
- Artifact `rust-q4-browser-e2e-and-qoi`، شناسه‌ی `16324605810`، شامل `results.json` کامل، `summary.csv`، گزارش فارسی و screenshot مرورگر است.
- گزارش پایدار: `docs/rust-q4-qoi-comparison-fa.md`; خلاصه‌ی CSV: `docs/rust-q4-qoi-comparison-summary.csv`.
- General CI run [48381400513](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48381400513) در همان commit شکست خورد، اما TypeScript validation موفق بود؛ تنها شکست در تست مستقل `src/sketch/schema.test.ts` بود که انتظار `ENTITY_REVIEW_REQUIRED` داشت. 112 فایل تست موفق، 1 فایل ناموفق و 11 فایل skip شدند. این شکست به Rust/Q4 QoI مربوط نیست؛ مسیر Sketch همچنان paused است و در این مرحله تغییر نکرد.

### حدود نتیجه و تصمیم

این نتیجه فقط برای Q4 استاندارد، تحلیل خطی استاتیکی دوبعدی تنش صفحه‌ای، واحد SI و هفت سناریوی فوق معتبر است. این آزمون، مقایسه با حل‌گر خارجی، Validation آزمایشگاهی، تأیید B-bar، Plane Strain، غیرخطی، دینامیک، سه‌بعدی یا qualification عمومی Production نیست.

**تصمیم:** دروازه‌ی cross-engine QoI برای دامنه‌ی تعریف‌شده **PASSED / Verified for stated cases**. TypeScript همچنان مرجع Production و Rust/WASM همچنان experimental/opt-in باقی می‌ماند. گام علمی بعدی، گسترش آزمون موجود CalculiX 2.21 CPS4 از patch تک‌المانی به مش‌های چندالمانی و اعوجاج‌یافته است؛ پیش از مقایسه‌ی pointwise تنش/کرنش باید نگاشت شماره‌ی نقاط گاوس CalculiX به مختصات طبیعی Q4 مستقلاً تثبیت شود.

## ۱۹. گام فعال — گسترش cross-check خارجی CalculiX به میدان تنش غیر یکنواخت

### خط مبنای موجود و زیرگام موفق

- حل‌گر خارجی: CalculiX 2.21، المان CPS4 plane-stress با انتگرال‌گیری کامل.
- زیرگام `RUST-EXT-04A` با مدل منظم 2×2 موفق شد: ۴ المان، ۹ گره، ۱۸ DOF و بارگذاری تک‌محوری affine با تنش یکنواخت `sigma_x = 1 MPa`.
- Workflow [48383902714](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48383902714)، run 9، روی commit `aca74cf4357063a3b6512481b54f9f90dd8958a1`: **SUCCESS**.
- CalculiX برای هر CPS4 هشت رکورد نقطه‌ی انتگرال‌گیری تولید کرد (۳۲ رکورد برای چهار المان). مختصات فیزیکی `COORD` هر رکورد به یکی از چهار نقطه‌ی درون‌صفحه‌ای Q4 همان المان نگاشت شد؛ برای هر نقطه‌ی Q4 دقیقاً دو نقطه‌ی ضخامت کنترل شد.
- ۲۸۴ مقایسه‌ی scalar شامل جابه‌جایی، واکنش، تنش/کرنش نقاط انتگرال‌گیری، فون‌مایزز، انرژی و تعادل نیرو/لنگر انجام شد و همه پاس شدند. بیشترین نسبت اختلاف به حد مجاز `0.3000000009` بود؛ بدترین اختلاف `E22` برابر `4.286e-13` در برابر حد `1.429e-12` بود.
- Artifact `16326630142` شامل ورودی `.inp`، خروجی‌های `.dat/.frd/.sta`، مرجع TypeScript و JSON کامل مقایسه است. گزارش پایدار: `docs/calculix-q4-multielement-patch-fa.md`.

### محدودیت باقی‌مانده

این patch میدان تنش affine و یکنواخت دارد. بنابراین نگاشت مختصاتی و رفتار چندالمانی را کنترل می‌کند، اما هنوز چالش واقعی برای تطبیق نقطه‌به‌نقطه در میدان تنش متغیر مکانی یا مش اعوجاج‌یافته نیست.

### گام بعدی RUST-EXT-04

1. ساخت fixture خمش تیر طره‌ای با میدان تنش غیر یکنواخت و بار گره‌ای؛ مقایسه‌ی جابه‌جایی، واکنش و تمام نقاط گاوس با نگاشت فیزیکی `COORD`.
2. پس از موفقیت آن، افزایش مش به 4×4 و 8×8 و افزودن یک مش اعوجاج‌یافته‌ی معتبر.
3. افزودن edge traction و body force به‌عنوان fixtureهای مستقل پس از تثبیت میدان غیر یکنواخت.
4. حفظ ورودی `.inp`، خروجی `.dat/.frd`، JSON مرجع، CSV اختلاف‌ها و گزارش تفسیر در artifact مستقل.

**وضعیت:** **ACTIVE — RUST-EXT-04**. زیرگام affine 2×2 بسته شده؛ fixture تنش غیر یکنواخت هنوز اجرا نشده است. این cross-check خارجی نیز به‌تنهایی Validation آزمایشگاهی یا صلاحیت عمومی Production نیست.
