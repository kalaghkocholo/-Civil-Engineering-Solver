# Rust/WASM Q4 — ممیزی علمی و فنی بارگذاری و اعتبارسنجی

تاریخ ممیزی: ۲ دسامبر ۲۰۲۶  
محدوده: هسته‌ی Rust Q4 چندالمانی، بار حجمی، بار کششی لبه‌ای، تعادل، MMS و قرارداد TypeScript/WASM

## ۱. مبنای علمی

فرم ضعیف الاستیسیته‌ی خطی در حالت استاتیکی به‌صورت زیر است:

\[
\int_\Omega \boldsymbol\varepsilon(\mathbf v):
\mathsf C:
\boldsymbol\varepsilon(\mathbf u)\,d\Omega
=
\int_\Omega \mathbf v\cdot\mathbf b\,d\Omega
+
\int_{\Gamma_t}\mathbf v\cdot\bar{\mathbf t}\,d\Gamma
+
\sum_i \mathbf v_i\cdot\mathbf P_i.
\]

در مدل دوبعدی با ضخامت ثابت هر المان:
- بار حجمی \(\mathbf b\) با واحد N/m³ است؛ سهم معادل گره‌ای از انتگرال \(N_i\mathbf b\,t\,d\Omega\) به دست می‌آید.
- کشش مرزی \(\bar{\mathbf t}\) با واحد Pa یا N/m² است؛ سهم معادل گره‌ای از انتگرال \(N_i\bar{\mathbf t}\,t\,d\Gamma\) به دست می‌آید.
- بار گره‌ای مستقیماً با واحد N وارد بردار بار می‌شود.

این تفکیک و فرم‌بندی با آموزش الاستیسیته‌ی deal.II و فرم دوخطی MFEM هم‌خوان است. راهنمای Verification نرم‌افزار Abaqus نیز آزمون‌های بار ساده، جواب تحلیلی و Patch Test را جزو شواهد اصلی صحت المان معرفی می‌کند.

## ۲. ارزیابی پیاده‌سازی فعلی

### ۲.۱ بار حجمی ثابت

پیاده‌سازی فعلی از رابطه‌ی زیر در هر نقطه‌ی گاوس استفاده می‌کند:

\[
f_{i,\alpha}^{(e)}
\mathrel{+}=
N_i(\xi_g,\eta_g)\,
b_\alpha\,
\det J_g\,
t_e\,
w_g.
\]

برای Q4 با نگاشت ایزوپارامتریک، انتگرال‌گیری ۲×۲ انتخاب طبیعی برای این بار ثابت است. تست جدید روی چهارضلعی اعوجاج‌یافته، برآیند نیرو و گشتاور را با مساحت و مرکز هندسی چندضلعی مقایسه می‌کند؛ بنابراین آزمون دیگر محدود به مربع منظم نیست.

### ۲.۲ کشش لبه‌ای ثابت

در قرارداد فعلی، \(t_x,t_y\) مؤلفه‌های بردار کشش در دستگاه مختصات سراسری هستند؛ این داده **فشار عمود بر سطح نیست**.

برای لبه‌ی مستقیم Q4 و کشش ثابت، انتگرال سازگار دوگرهی به شکل زیر ساده می‌شود:

\[
\mathbf f_a=\mathbf f_b
=\frac{L_e t_e}{2}\bar{\mathbf t}.
\]

پس فرمول فعلی از نظر انتگرال‌گیری برای همین فرض‌ها درست است. با این حال، اعمال کشش خارجی روی لبه‌ی داخلی شبکه از نظر معنای قرارداد مبهم و بدون مدل‌سازی جفت‌سطحی نامعتبر است. اعتبارسنجی جدید، کشش را فقط روی لبه‌ای می‌پذیرد که دقیقاً به یک المان تعلق داشته باشد؛ لبه‌ی غیرمانیفولد نیز رد می‌شود.

### ۲.۳ اعتبار هندسه و دترمینان ژاکوبین

در بازبینی مسیرهای محلی و سراسری، مشخص شد اعتبارسنجی B-bar فقط در نقاط گاوس انجام می‌شد. این کافی نیست: برای نگاشت دوخطی Q4، دترمینان ژاکوبین روی مربع مرجع تابعی affine است و ممکن است در یک گوشه منفی باشد، درحالی‌که هر چهار نقطه گاوس هنوز دترمینان مثبت داشته باشند. این وضعیت یک المان تاخورده/نامعتبر را از کنترل عبور می‌داد.

اصلاح انجام‌شده: تابع مشترک `validate_q4_jacobian_domain` اکنون چهار گوشه و چهار نقطه گاوس را با تلرانس مقیاس‌مند بررسی می‌کند. مسیر Q4 استاندارد و مسیر B-bar، هم در سختی المانی و هم در حل سراسری، از همین کنترل مشترک استفاده می‌کنند. آزمون رگرسیون یک هندسه‌ی مشخص را به‌کار می‌برد که هر چهار نقطه گاوس آن مثبت‌اند اما دترمینان گوشه‌ی `(1,-1)` منفی است؛ هر دو فرمول‌بندی باید آن را رد کنند.

### ۲.۳ تعادل

پس از حل، واکنش‌ها از باقیمانده‌ی \(K\mathbf u-\mathbf f\) روی درجات آزادی مقید استخراج می‌شوند. برآیند نیرو و گشتاور بارهای اعمالی به‌علاوه‌ی واکنش‌ها محاسبه و در معیار همگرایی دخالت داده می‌شود. تست‌ها باید هم بار حجمی و هم هر چهار جهت لبه را پوشش دهند.

### ۲.۴ مقیاس‌بندی تشخیص‌های تعادل

در ممیزی، استفاده از `max(1.0)` در مخرج معیارهای موسوم به «نسبی» شناسایی شد. این کار برای بارهای کوچک‌تر از یک نیوتن، معیار را به باقیمانده‌ای وابسته به مقیاس واحد تبدیل می‌کرد. اصلاح انجام‌شده:
- باقیمانده‌ی حل دستگاه با نرم بردار سمت راست نرمال می‌شود؛ تلورانس مطلق نیوتن جداگانه باقی می‌ماند.
- عدم‌تعادل نیرو با مجموع قدرمطلق مؤلفه‌های بردار بار خارجی سازگار و واکنش‌ها نرمال می‌شود.
- عدم‌تعادل گشتاور با مقیاس نیرو ضرب‌در قطر مستطیل محاطی شبکه نرمال می‌شود.
- این تعریف با مقیاس‌بندی تشخیص تعادل Q4 در TypeScript هم‌راستا است و به آستانه‌ی قراردادی ۱ N یا ۱ N·m وابسته نیست.
- آزمون رگرسیون برای ناوردایی این نسبت‌ها تحت مقیاس‌کردن هم‌زمان نیرو و واکنش افزوده شد.

## ۳. اصلاح معیار مقایسه‌ی بین حل‌گرها

در MMS کرنش صفحه‌ای، حل‌گر Rust از Q4 با اصلاح حجمی B-bar استفاده می‌کند؛ حل‌گر TypeScript در مطالعه‌ی فعلی از Q4 استاندارد با انتگرال‌گیری کامل استفاده می‌کند. این دو فرمول‌بندی ماتریس سختی یکسانی ندارند، بنابراین برابر دانستن خطای جابه‌جایی آن‌ها با تلورانس بسیار کوچک، معیار علمی مناسبی نیست.

اصلاح انجام‌شده:
- برای Plane Stress که فرمول‌بندی دو طرف یکسان است، مقایسه‌ی مستقیم خطای L2 و مرتبه‌ی همگرایی حفظ می‌شود.
- برای Plane Strain، خطاهای نقطه‌ای با هم برابر فرض نمی‌شوند؛ کاهش یکنواخت خطا، تعادل و مرتبه‌ی همگرایی مقایسه می‌شوند.
- این آزمون، «هم‌ارزی عددی دو فرمول‌بندی» را ادعا نمی‌کند؛ فقط رفتار همگرایی مرتبه‌دوم را در دو پیاده‌سازی مستقل بررسی می‌کند.

## ۴. آزمون‌های لازم و وضعیت

| آزمون | هدف | وضعیت در این ممیزی |
|---|---|---|
| Q4 affine patch | بازتولید کرنش/تنش ثابت | قبلاً موجود |
| Body-force resultant | برآیند نیرو و گشتاور بار حجمی | تست هندسه‌ی اعوجاج‌یافته افزوده شد |
| Scale-invariant diagnostics | استقلال معیار نسبی از مقیاس مطلق نیرو | اصلاح و آزمون رگرسیون افزوده شد |
| Edge traction all sides | جهت‌گذاری و انتگرال‌گیری هر چهار لبه | قبلاً موجود |
| Reject interior traction | جلوگیری از بار خارجی روی لبه‌ی داخلی | تست و اعتبارسنجی افزوده شد |
| MMS plane stress | خطای L2 و مرتبه‌ی همگرایی | مقایسه‌ی مستقیم حفظ شد |
| MMS plane strain B-bar | رفتار همگرایی B-bar | مقایسه‌ی خطا اصلاح شد |
| B-bar near-incompressible distorted MMS | پایداری و مرتبه‌ی خطای جابه‌جایی در `nu=0.30–0.499` روی smooth-warp meshes | Rust run 46956793115؛ ۴ نسبت پواسون × ۴ سطح مش؛ نسبت خطای fine-mesh `nu=0.499/0.30=0.99535` |
| B-bar rank/energy modes | سه مود صلب و مثبت‌معین بودن زیرفضای تغییرشکل | آزمون Cholesky روی مکمل متعامد برای ۳ هندسه (مربع و دو چهارضلعی اعوجاج‌یافته) و `nu=0.30,0.45,0.49`؛ Rust run 46956793115 نیز ۳۸ تست native را گذراند |
| Full-domain Q4 Jacobian | رد وارونگی ژاکوبین در گوشه حتی اگر نقاط گاوس مثبت باشند | helper مشترک و آزمون رگرسیون در مسیر محلی/سراسری Plane Stress و B-bar افزوده شد؛ CI Rust `46935220132` موفق؛ ۳۳ تست native |
| Browser Worker | اجرای واقعی قرارداد در Worker | Rust/WASM run `46958011893`؛ Node Worker و Chromium واقعی برای Plane Stress و Plane Strain B-bar موفق |
| Production Preview / CSP / base path | سازگاری محیط استقرار | **Verified for stated cases:** bundle تولیدی در مسیر `/civil-q4-preview/` با CSP مطابق `vercel.json` در Chromium، Firefox و WebKit اجرا شد؛ Rust run `46974131486` موفق است. در ۳ دسامبر، deployment واقعی Vercel نیز با وضعیت `READY` تأیید شد و فایل‌های glue/WASM از دامنه‌ی Production با HTTP 200 دریافت شدند. بااین‌حال این تأیید به معنی production qualification یا تأیید استقرار آخرین UI نیست. `RustQ4WasmSolverAdapter` در Registry مشترک به‌صورت experimental ثبت شده و Q4 workspace آن را با انتخاب صریح engine و opt-in اجرا می‌کند؛ deployment جاری Vercel همچنان باید جداگانه تأیید شود. |

## ۵. محدودیت‌های باقی‌مانده

1. فشار عمود بر لبه هنوز نوع بار مستقل نیست؛ باید با قرارداد روشن علامت و نرمال تعریف شود.
2. کشش و بار حجمی مکانی‌متغیر هنوز پشتیبانی نمی‌شوند.
3. آزمون‌های بارگذاری اعوجاج‌یافته اکنون برآیند و گشتاور را بررسی می‌کنند؛ مطالعه‌ی آماری گسترده‌ی کیفیت مش و اعوجاج هنوز لازم است.
4. B-bar کرنش صفحه‌ای از مسیر contract-v1 نیز قابل اجراست؛ برای جلوگیری از اشتباه با Q4 استاندارد، درخواست باید صریحاً `elementFormulation: "bbar"` داشته باشد و پاسخ نیز فرمول‌بندی واقعی را بازمی‌گرداند.
5. آزمون رتبه/انرژی برای Q4 B-bar سه مود صلب را می‌سازد و زیرفضای متعامد پنج‌بعدی را با Cholesky بررسی می‌کند. یک Jacobi symmetric-eigenvalue solver صرفاً test-only نیز طیف کامل ماتریس 8×8 را مستقل بررسی می‌کند: سه eigenvalue نزدیک صفر و پنج eigenvalue مثبت، روی پنج هندسه شامل مربع، دو اعوجاج، skew و trapezoidal و `nu=0.30,0.45,0.49,0.499`. Rust run [46965160846](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46965160846) با ۳۸ تست native موفق شد. سپس global divergence-free quadratic MMS برای B-bar روی سه خانواده‌ی strong-shear، trapezoid و skew-trapezoid با چهار سطح مش و `nu=0.30,0.49,0.499` اجرا شد؛ Rust run [46967106298](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46967106298) با ۳۹ تست native موفق شد. مرتبه‌ی نهایی L2 در هر سه خانواده تقریباً 2.0 بود؛ نسبت خطای fine-mesh `nu=0.499` به `nu=0.30` به‌ترتیب 1.000، 1.032 و 1.013 بود. MMS از مرجع تحلیلی مستقل برای جابه‌جایی، تنش/کرنش و انرژی استفاده می‌کند. مش‌های نزدیک وارونگی، خانواده‌های توپولوژیک بیشتر و مقایسه‌ی مستقل با نرم‌افزار دیگر همچنان لازم‌اند؛ نتایج به همه‌ی مش‌ها تعمیم داده نمی‌شوند.
6. کنترل منابع چندلایه است: Rust پیش از حل برآورد working-set و بودجه‌ی `maxMemoryBytes` را بررسی می‌کند؛ سقف کاری تخمینی 384 MiB است و باینری WASM با maximum خطی 512 MiB ساخته می‌شود. `maxRuntimeMs` از زمان submit و با احتساب صف محاسبه می‌شود؛ درخواست منقضی در صف بدون ساخت Worker رد می‌شود؛ پس از شروع، Worker با زمان باقی‌مانده deadline می‌گیرد و در پایان بودجه terminate می‌شود. صف یک اجرای فعال و دو درخواست منتظر دارد. این رفتار در CI [46972049461](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46972049461) با ۶۳۴ تست موفق تأیید شد؛ Rust/WASM run [46971305172](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46971305172) نیز موفق شد. بنچمارک Chromium run [46969963313](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46969963313) برای 48×48 (4802 DOF)، زمان حل median/P95 برابر 36/61 ms، زمان wall-clock median/P95 برابر 406/439 ms، برآورد working-set برابر 384,327,776 bytes، WASM linear-memory high-water برابر 74,448,896 bytes، peak page JS heap حدود 60.6 MB، PSS مجموع پردازه‌های Chromium حدود 454 MB و RSS sum حدود 766 MB بود. PSS/RSS شامل process tree مرورگر است؛ RSS ممکن است صفحات مشترک را دوباره بشمارد و JS heap فقط main-page isolate است، نه Worker heap. این شواهد benchmark محیط Chromium هستند، نه ضمانت همه‌ی دستگاه‌ها. 384 MiB سقف allocator یا OS نیست؛ maximum سخت WASM 512 MiB است. cancellation مشارکتی داخل faer وجود ندارد و Worker termination مرز توقف سخت است.
7. Worker پس از حل، `peakWasmLinearMemoryBytes` را از `WebAssembly.Memory.buffer.byteLength` گزارش می‌کند؛ این مقدار ظرفیت فعلی/بیشینه‌ی رشد‌یافته‌ی حافظه‌ی خطی در طول عمر همان Worker است، نه تعداد بایت‌های واقعاً تخصیص‌یافته توسط allocator و نه مصرف اختصاصی همان درخواست. JS heap و RSS هنوز به‌طور کامل اندازه‌گیری نمی‌شوند؛ benchmark فقط main-page JS heap و process-tree PSS/RSS را گزارش می‌کند. صف حل‌ها سریالی و محدود به یک اجرای فعال و دو درخواست منتظر است؛ درخواست اضافه با backpressure رد می‌شود. `maxRuntimeMs` از زمان submit و با احتساب queue wait محاسبه می‌شود؛ درخواست منقضی در صف بدون ساخت Worker رد می‌شود و Worker فعال نیز با پایان deadline terminate می‌شود. cancellation مشارکتی درون factorization کتابخانه‌ی faer وجود ندارد.
8. CI Rust run [46974131486](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46974131486) شامل ۳۹ تست native، ساخت WASM، تأیید سقف حافظه، Vercel-style bootstrap اجباری، Node Worker، Production Preview، differential واقعی دو موتور در Chromium/Firefox/WebKit و benchmark منابع بود. CI عمومی run [46974131465](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46974131465) با ۶۳۴ تست موفق، ۷ skip و production bundle موفق شد.
9. آزمون مرورگر در Production Preview انجام شده است: Rust run [46974131486](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46974131486) bundle تولیدی را زیر base path غیرریشه‌ای `/civil-q4-preview/`، با CSP استخراج‌شده از `vercel.json`، در Chromium، Firefox و WebKit اجرا کرد؛ module Worker، WASM، Plane Stress، Plane Strain B-bar، edge/body loads، differential دو موتور و benchmark منابع موفق شدند. **وضعیت به‌روزشده در ۳ دسامبر:** پس از رفع مانع سهمیه، deployment واقعی Vercel روی `main` با وضعیت `READY` ثبت شد. دامنه‌ی Production صفحه‌ی اصلی را با HTTP 200 و فایل‌های `/wasm/rust-q4/civil_rust_wasm_q4_prototype.js` و `/wasm/rust-q4/civil_rust_wasm_q4_prototype_bg.wasm` را با HTTP 200 ارائه کرد. باینری مستقرشده در Node مقداردهی شد و یک Q4 plane-stress تک‌المانی را با `completed` حل کرد. اما در وضعیت فعلی `createCivilSolverRegistry()` علاوه بر دو adapter TypeScript، `RustQ4WasmSolverAdapter` را نیز با وضعیت experimental و priority پایین‌تر ثبت می‌کند؛ Q4 workspace انتخاب صریح و opt-in دارد. این تغییر کدی، اثبات اجرای نسخه‌ی جاری در deployment واقعی Vercel نیست؛ deployment و browser E2E مستقر همچنان جداگانه باید تأیید شوند. مسیر Browser Smoke عمومی نیز در build عادی Production موجود نیست؛ آزمون مرورگر سه‌موتوره فقط در CI production-style preview اجرا شده است.
8. بازتولیدپذیری وابستگی‌های Rust قبلاً ضعیف بود: `Cargo.lock` فقط در CI تولید و در artifact نگهداری می‌شد. lockfile در مرحله‌ی remediation با commit مستقل روی `main` ثبت شد. Workflow نهایی با دسترسی read-only فقط tracked بودن آن را بررسی می‌کند و تمام build/testها را با `--locked` اجرا می‌کند؛ CI دیگر به مخزن push نمی‌کند. commit واقعی lockfile: `c7bdeedbc512c8fb452b03b55b8481e5f3367c41`؛ SHA-256 فایل: `4b90f28eaaf295c4a930ae16aca3c24db05463d2442db03ad067e5a9c0febec4`. Rust workflow `46935220132` با ۳۳ تست native موفق، WASM release build موفق و Chromium Worker موفق تمام شد. پس از هم‌راستاسازی validation قرارداد (تکراری نبودن quantity و بازه‌ی tolerance)، Rust workflow `46935491360` با ۳۴ تست native، WASM release build، اجرای build script محلی و Chromium Worker موفق شد. سپس workflow نهایی با دسترسی read-only در run `46935733936` نیز هر دو job را با موفقیت گذراند.
9. این هسته تا تکمیل شواهد بالا نباید به‌عنوان حل‌گر تولیدی پیش‌فرض ثبت شود.

9. اعتبارسنجی قرارداد Rust با TypeScript: Rust اکنون بازه‌ی toleranceهای نسبی `(0,1)` و یکتایی quantityها را مانند TypeScript enforce می‌کند. آزمون‌های منفی در Rust run `46935491360` موفق شدند.
10. اسکریپت build محلی اکنون به lockfile ثبت‌شده نیاز دارد و دیگر `cargo generate-lockfile` را اجرا نمی‌کند؛ اجرای واقعی آن در Rust run `46935491360` موفق شد.


## ۶. مقایسه‌ی differential با حل‌گر TypeScript

در Rust run [46969963313](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46969963313)، bundle تولیدی در Chromium همان مدل plane-stress standard Q4 را با حل‌گر dense TypeScript و Rust/WASM حل کرد. سه سناریوی nodal loads، edge traction و body force اجرا شدند؛ در هر سناریو ۵۴ کمیت شامل جابه‌جایی، واکنش، مساحت، detJ، چهار نقطه‌ی گاوس تنش/کرنش، von Mises، انرژی کرنشی، باقیمانده‌ی نیرو و گشتاور مقایسه شد. بیشترین اختلاف نرمال‌شده برابر `0.0145519` از تلرانس ترکیبی absolute/relative (حدود ۱٫۴۶٪ تلرانس) بود. این مقایسه برای یک المان affine و همین سه حالت بارگذاری معتبر است؛ به مش بزرگ یا B-bar plane strain تعمیم داده نمی‌شود.

## ۷. منابع مرجع

- deal.II 9.8, Step 8 — Linear elasticity and weak formulation: https://www.dealii.org/9.8.0/doxygen/deal.II/step_8.html
- MFEM 4.10, ElasticityIntegrator — weak bilinear form: https://docs.mfem.org/4.10/classmfem_1_1ElasticityIntegrator.html
- MFEM, Example 2 — Linear elasticity with boundary traction: https://mfem.org/examples/
- Abaqus 2025 Verification Guide — element verification, simple-load tests and patch tests: https://docs.software.vt.edu/abaqusv2025/English/SIMACAEVERRefMap/simaver-c-basicelemover.htm
- Abaqus 2025 Verification Guide — overview and independent benchmark evidence: https://docs.software.vt.edu/abaqusv2025/English/SIMACAEVERRefMap/simaver-c-ov.htm
- Applied Mechanics of Solids — B-bar mean-dilatation formulation: https://solidmechanics.org/Text/Chapter8_6/Chapter8_6.php
- B-bar finite elements and possible spurious zero-energy modes (2021): https://pmc.ncbi.nlm.nih.gov/articles/PMC8073637/

## ۸. تکمیل شواهد استقرار Vercel و مرز ادغام — ۳ دسامبر ۲۰۲۶

- Vercel deployment برای commit `8f98faf99a78fa195bd4b30ad5b16416e8d379e1` با target `production` و وضعیت `READY` تأیید شد؛ deployment مستندسازی بعدی نیز برای commit `388f9c9` با وضعیت `READY` ثبت شد.
- صفحه‌ی Production با HTTP 200 پاسخ داد و CSP فعال شامل مجوز same-origin Worker و WebAssembly بود.
- فایل glue به اندازه‌ی 9,581 بایت و باینری WASM به اندازه‌ی 744,534 بایت از مسیر `/wasm/rust-q4/` با HTTP 200 دریافت شدند. فراخوانی مستقیم Node از همین فایل‌ها با موفقیت یک Q4 plane-stress تک‌المانی را حل کرد؛ residual نسبی گزارش‌شده حدود `2.72e-16` بود.
- **مرز مهم:** این شواهد، انتشار asset و اجرای مستقیم ABI را ثابت می‌کند، نه ادغام موتور در UI. `createCivilSolverRegistry()` اکنون `TypeScriptTrussSolverAdapter`، `TypeScriptContinuumSolverAdapter` و `RustQ4WasmSolverAdapter` را ثبت می‌کند؛ Rust experimental و opt-in است و Q4 workspace آن را با engine ID صریح انتخاب می‌کند. مسیر `/rust/wasm-q4-prototype/browser-smoke.html` در build معمول Production با HTTP 404 پاسخ داد. آزمون Worker واقعی Rust در Chromium/Firefox/WebKit در CI production-style preview موفق است؛ اجرای نسخه‌ی جاری در deployment زنده‌ی Vercel هنوز تأیید نشده است.
- تصمیم: تا بسته‌شدن differential چندالمانی/مش بزرگ، QoI مستقل و تصمیم Promotion برای intended use، Rust به production-qualified/default ارتقا نیابد؛ ثبت فعلی در Registry مشترک experimental باقی بماند.
