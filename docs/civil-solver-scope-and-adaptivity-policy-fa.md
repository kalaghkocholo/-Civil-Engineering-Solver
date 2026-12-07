# سیاست دامنه‌ی حل‌گر، انتخاب موتور و اعتبار تخمین خطا در Civil

**تاریخ تصویب فنی:** ۳ دسامبر ۲۰۲۶  
**شاخه:** `main`  
**دامنه:** سیاست حاکم بر تحلیل‌های پشتیبانی‌شده، انتخاب حل‌گر و تطبیق موضعی Q4  
**اسناد مرتبط:** ماتریس قابلیت‌ها، رجیستر Qualification، الزامات علمی و برنامه‌ی V&V

---

## ۱. اصل بنیادین

Civil باید پیش از شروع حل، مشخص کند مسئله در دامنه‌ی فیزیکی و عددی کدام قابلیت قرار می‌گیرد. وجود یک حل‌گر یا کتابخانه به معنی پشتیبانی از هر مسئله‌ای نیست.

سه تصمیم مستقل هستند و نباید با هم اشتباه شوند:

1. **مدل فیزیکی و نوع تحلیل:** مثلاً الاستیسیته‌ی خطی دوبعدی، مودال یا غیرخطی.
2. **فرمول‌بندی المان:** مثلاً CST، Q4 Standard، Q4 B-bar، EAS5 یا Pian–Sumihara.
3. **الگوریتم عددی:** مثلاً dense direct، PCG، sparse Cholesky یا sparse LU.

هیچ شکست عددی نباید باعث تغییر خاموش فیزیک یا فرمول‌بندی مسئله شود. هیچ موتور جایگزین نباید معنای فیزیکی متفاوتی را بدون تأیید صریح کاربر حل کند.

## ۲. دامنه‌ی فعلی که باید همیشه حفظ شود

### ۲.۱ قابلیت‌های موجود، با دامنه‌ی محدود و شواهد موردی

- **Truss 2D linear-static:** خرپای دوبعدی pin-jointed با اعضای محوری و حل‌گر مستقیم متراکم؛ نه قاب خمشی، تیر یا عضو دارای برش/خمش.
- **CST 2D linear elasticity:** تنش صفحه‌ای و کرنش صفحه‌ای برای مدل همسانگرد خطی و کرنش کوچک؛ تنش/کرنش هر المان ثابت است.
- **Q4 2D Standard:** المان چهارگرهی bilinear با انتگرال‌گیری کامل ۲×۲ برای تنش/کرنش صفحه‌ای؛ قفل‌شدگی و اعوجاج باید در دامنه‌ی مسئله بررسی شوند.
- **Q4 plane-strain B-bar:** فرمول‌بندی مشخص B-bar برای کرنش صفحه‌ای؛ این فرمول‌بندی با Q4 Standard یکی نیست و مسیر Rust/WASM فعلی آن مستقل و آزمایشی است.
- **Q4 EAS5 و Pian–Sumihara:** مسیرهای جایگزین TypeScript برای ارزیابی کنترل‌شده؛ experimental و opt-in، بدون ادعای برتری عمومی.
- **Q8 2D:** هسته‌ی پژوهشی/آزمایشی با دو درجه آزادی انتقالی در هر گره؛ Workspace عمومی و Qualification تولیدی ندارد.
- **Q9:** مطالعات محدود MMS و حساسیت quadrature؛ حل‌گر عمومی یا قابلیت کاربری نیست.
- **Q4 adaptive refinement:** Dörfler marking، red refinement، 2:1 closure، انتقال داده و hanging-node MPC در توپولوژی‌های آزموده‌شده؛ تخمین‌گر فعلی فقط heuristic است.
- **Rust/WASM Q4:** adapter آن در Registry مشترک با وضعیت experimental و priority پایین‌تر ثبت شده است؛ انتخاب صریح engine و opt-in لازم است. این ثبت به معنی production qualification یا default بودن نیست.

این وضعیت‌ها به معنی تأیید عمومی برای طراحی سازه یا validation فیزیکی نیستند. وضعیت دقیق هر مورد فقط از رجیستر Qualification و شواهد همان نسخه خوانده شود.

### ۲.۲ خانواده‌ها و پدیده‌های خارج از دامنه‌ی فعلی

تا زمان پیاده‌سازی و Qualification مستقل، Civil نباید ادعای حل این موارد را داشته باشد:

- جامدات سه‌بعدی HEX/TET و تحلیل 3D continuum؛
- تیر، قاب، صفحه و پوسته به‌عنوان خانواده‌ی المان سازه‌ای؛
- تحلیل مودال، فرکانس طبیعی و شکل‌مود؛
- دینامیک گذرا، پاسخ هارمونیک و تاریخچه‌ی زمانی زلزله؛
- کمانش خطی مقدارویژه‌ای و پس‌کمانش؛
- غیرخطی هندسی، دوران بزرگ و مسیر تعادل غیرخطی؛
- پلاستیسیته، آسیب، بتن ترک‌خورده، خزش و رفتار وابسته به تاریخچه؛
- تماس، جدایش، اصطکاک و انتقال نیرو در فصل مشترک تماس؛
- شکست، ترک، XFEM و خستگی؛
- محورمتقارن، انتقال حرارت، تنش حرارتی و فیزیک کوپل‌شده؛
- اندرکنش خاک و سازه و تحلیل‌های ژئوتکنیکی کوپل‌شده؛
- کنترل آیین‌نامه‌ای و تأیید ایمنی/صلاحیت طراحی.

**قاعده‌ی محصول:** اگر تحلیل یا خانواده‌ی المان در این فهرست خارج از دامنه باشد، نتیجه باید `unsupported` باشد؛ نه اینکه یک خانواده‌ی نزدیک به آن به‌عنوان جانشین خاموش استفاده شود.

## ۳. رفتار اجباری دروازه‌ی preflight و انتخاب موتور

پیاده‌سازی اولیه در این commitها ثبت شده است:

- `2f7241e` — ارزیابی دامنه‌ی تحلیل و قابلیت الگوریتم؛
- `bb0aed0` — طبقه‌بندی وضعیت انتخاب حل‌گر؛
- `73b685e` — جلوگیری از dispatch تحلیل خارج از دامنه؛
- `1a75d28` — ارائه‌ی preflight از طریق Worker.

### ۳.۱ ترتیب ارزیابی

1. بررسی شکل و کامل‌بودن تعریف تحلیل؛
2. بررسی نوع تحلیل، بعد فضا، خانواده‌ی المان و formulation؛
3. طبقه‌بندی scope به implemented-case-bounded، experimental، unsupported یا invalid؛
4. اعتبارسنجی هندسه، مصالح، اتصال المان‌ها، بارگذاری‌ها و قیود؛
5. مقایسه‌ی درخواست با capabilityهای engine؛
6. بررسی algorithm preference به تفکیک خانواده‌ی المان؛
7. بررسی DOF و محدودیت‌های منابع؛
8. بررسی experimental opt-in و فعال/غیرفعال بودن engine؛
9. dispatch تنها پس از عبور از تمام gateها.

### ۳.۲ خروجی‌های انتخاب

Registry باید یکی از این وضعیت‌ها را به‌صورت صریح گزارش کند:

- `selected`
- `experimental-opt-in-required`
- `unsupported`
- `engine-disabled`
- `engine-not-registered`

برای تحلیل خارج از scope، orchestrator باید `unsupported-analysis-scope` بدهد و هیچ engineی را فراخوانی نکند. الگوریتم صریحی که در capability همان خانواده اعلام نشده نیز باید پیش از dispatch رد شود.

### ۳.۳ محدودیت‌های فعلی preflight

دروازه‌ی فعلی scope metadata را طبقه‌بندی می‌کند؛ هنوز یک تشخیص‌گر کامل مهندسی نیست. موارد زیر همچنان نیازمند بررسی جداگانه‌اند:

- سازگاری و کامل‌بودن بارها و قیود با مسئله‌ی فیزیکی؛
- پایداری سازه، مکانیزم و قیود صلب؛
- کیفیت مش، اعوجاج و تکینگی‌های هندسی؛
- conditioning و کلاس واقعی ماتریس؛
- حساسیت جواب به formulation، quadrature و mesh؛
- اعتبار و معنای QoI و post-processing.

بنابراین «scope پشتیبانی می‌شود» هرگز به معنی «این مدل سازه‌ای درست است» یا «نتیجه برای طراحی معتبر است» نیست.

## ۴. سیاست تخمین خطا و تطبیق Q4

### ۴.۱ نسخه‌ی پیاده‌سازی‌شده

شناسه: `q4-zz-spr-residual-v2`

ترکیب فعلی شاخص موضعی:
- اختلاف میدان تنش بازیابی‌شده‌ی ZZ/SPR با تنش خام نقاط گاوس در norm سازگاری؛
- residual تعادل داخل المان `div(σ_h)+b` با درون‌یابی bilinear تنش از چهار نقطه‌ی گاوس؛
- پرش traction روی edge داخلی بین دو المان هم‌جنس؛
- پرش traction روی فصل مشترک دو ماده، با مقیاس‌بندی مبتنی بر مدول و ضخامت هارمونیک؛
- residual کشش مرزی `t_N-σ_h n` روی edgeهای خارجی؛
- Dörfler marking و refinement موضعی بر اساس ترکیب مربعی سهم‌های موضعی.

**ملاحظات پیاده‌سازی و اعتبار:**
- همه‌ی سهم‌های residual با مقیاس‌بندی عملی `h_K` و `h_e` و norm مبتنی بر `1/E` ساخته شده‌اند؛ این انتخاب فعلاً heuristic است و ثابت reliability قابل محاسبه/اثبات‌شده‌ای ارائه نمی‌کند.
- در residual مرزی، مؤلفه‌هایی که در دو گره‌ی edge به‌صورت جابه‌جایی تجویزشده‌اند، به‌عنوان مؤلفه‌ی Neumann ارزیابی نمی‌شوند؛ مؤلفه‌ی آزاد باقی‌مانده جداگانه بررسی می‌شود.
- کشش مرزی ثبت‌نشده به‌صورت traction طبیعی صفر تفسیر می‌شود؛ بارهای متمرکز گره‌ای و تکینگی ناشی از آن‌ها هنوز با data oscillation یا مدل singularity پوشش داده نشده‌اند.
- residual تعادل با درون‌یابی bilinear تنش‌های نقاط گاوس محاسبه می‌شود؛ این بازسازی، میدان تنش H(div)-متعادل‌شده نیست.
- برای فصل مشترک مواد، پیوستگی traction با نرمال مشترک و مقیاس‌بندی harmonic بررسی می‌شود؛ این کار به معنی مدل‌سازی تماس، چسبندگی غیرخطی یا انتقال حرارت نیست.

خروجی estimator باید این metadata را حفظ کند:
- `evidenceStatus = heuristic-not-certified`
- `guaranteedUpperBound = false`
- `omittedContributions` شامل singularity/data oscillation، بازسازی تنش متعادل‌شده‌ی `H(div)` و ثابت reliability قابل محاسبه.

خروجی adaptive solve نیز:
- `accuracyAssessment` فقط رسیدن یا نرسیدن به هدف heuristic را گزارش می‌کند؛
- `errorBoundCertified = false` باقی می‌ماند.

این شاخص می‌تواند برای ranking و marking استفاده شود، اما نباید به «خطای واقعی»، «درصد دقت تضمین‌شده» یا «اثبات همگرایی» تبدیل شود.

### ۴.۲ برنامه‌ی ارتقا

**گام A — تکمیل و Qualification residual estimator:**
- سهم‌های اصلی residual داخل المان `div(σ_h)+b`، پرش traction داخلی/فصل مشترک و residual مرز Neumann در نسخه‌ی v2 پیاده‌سازی شده‌اند؛
- data oscillation و projection خطای بار/مصالح هنوز باید اضافه و مستقل آزموده شوند؛
- residual باید با MMS، patch و جواب‌های تحلیلی در چند خانواده‌ی مش و برای بارهای ترکیبی ارزیابی شود؛
- effectivity index، reliability/efficiency تجربی و مقایسه با uniform refinement تحت بودجه‌ی یکسان باید ثبت شوند؛
- حساسیت مقیاس‌بندی `h_K/h_e` و وابستگی به خواص مصالح باید بررسی شود.

این estimator ابتدا باید از نظر reliability/efficiency با فرض‌های مشخص و ثابت‌های مربوط بررسی شود؛ residual estimator لزوماً به‌خودی‌خود guaranteed upper bound نیست.

**گام B — equilibrated stress / H(div):**
- بازسازی میدان تنش محلی با تعادل موضعی؛
- اعمال درست شرط مرزی طبیعی و traction پیوسته در فصل مشترک؛
- حل patch/local Neumann problems؛
- محاسبه‌ی سهم data oscillation؛
- استخراج bound فقط با فرض‌ها، ثابت‌های قابل محاسبه و اثبات ریاضی روشن.

**گام C — near-incompressibility:**
Estimatorهای residual ساده ممکن است با ثابت‌های Lamé وابسته شوند. ادعای robustness برای `ν→0.5` نیازمند formulation مختلط پایدار و estimator متناسب با displacement/pressure/stress است. نتایج یک زوج mixed مانند Taylor–Hood را نمی‌توان مستقیماً به Q4 displacement-only فعلی تعمیم داد.

**گام D — QoI و تکینگی:**
Energy norm، displacement، reaction، averaged stress و point stress کمیت‌های متفاوت‌اند. کران انرژی تضمین‌کننده‌ی خطای تنش نقطه‌ای در گوشه‌ی بازورود، بار نقطه‌ای یا crack tip نیست. DWR/goal-oriented و singularity-aware analysis باید برای QoI هدف به‌طور مستقل qualify شوند.

### ۴.۳ Gate پذیرش estimator

- خطای دقیق در manufactured solutions؛
- patch، affine و benchmarkهای تحلیلی؛
- چند سطح مش و خانواده‌های منظم/اعوجاج‌یافته؛
- بار گره‌ای، traction مرزی، pressure در صورت پشتیبانی، body force؛
- فصل مشترک مواد و پرش خواص؛
- قیود MPC/hanging nodes؛
- داده‌های نوسانی و سهم data oscillation؛
- effectivity index و بررسی reliability/efficiency؛
- مقایسه با uniform refinement تحت بودجه‌ی یکسان؛
- مقایسه با مرجع مستقل؛
- بررسی مستقل نظریه، فرض‌ها و ثابت‌های bound.

تا پیش از بسته‌شدن این Gate، estimator جدید نیز Experimental است و در UI نباید با عبارت «guaranteed» عرضه شود.

## ۵. منابع و مبنای علمی

- Grätsch & Bathe (2005), *A posteriori error estimation techniques in practical finite element analysis*, Computers & Structures, DOI: [10.1016/j.compstruc.2004.08.011](https://doi.org/10.1016/j.compstruc.2004.08.011). این مرور هشدار می‌دهد که بسیاری از estimatorهای عملی bound ریاضی اثبات‌شده نمی‌دهند.
- *A posteriori error estimators for nonconforming finite element methods of the linear elasticity problem* (2010), Journal of Computational and Applied Mathematics, DOI: [10.1016/j.cam.2010.05.032](https://doi.org/10.1016/j.cam.2010.05.032). مش‌های مثلثی/چهارضلعی و hanging nodes را بررسی می‌کند؛ guaranteed bound به فرض‌های inf-sup و data oscillation وابسته است.
- Starke et al. (2021), *Weakly symmetric stress equilibration and a posteriori error estimation for linear elasticity*, DOI: [10.1002/num.22741](https://doi.org/10.1002/num.22741). بازسازی H(div)-conforming برای زوج mixed پایدار و bound وابسته به ثابت‌های patch/shape regularity را بررسی می‌کند.
- ASME V&V 10-2019 (R2025), *Standard for Verification and Validation in Computational Solid Mechanics*: [ASME standard page](https://www.asme.org/codes-standards/find-codes-standards/standard-for-verification-and-validation-in-computational-solid-mechanics/2019).

## ۶. قاعده‌ی تغییر وضعیت قابلیت‌ها

وضعیت قابلیت فقط با commit کد یا CI سبز ارتقا نمی‌یابد. هر ارتقا باید در رجیستر Qualification، ماتریس قابلیت‌ها، UI و گزارش‌ها هم‌زمان منعکس شود. برای ادعای validation باید داده‌ی فیزیکی مناسب و عدم‌قطعیت آن بررسی شود؛ برای ادعای guaranteed error bound نیز اثبات و فرض‌های estimator باید مستند و بازبینی شوند.

**این سند مرجع پایدار دامنه‌ی حل Civil است. در هر توسعه‌ی جدید، قبل از انتخاب معماری یا نوشتن حل‌گر، دامنه‌ی این سند و ماتریس قابلیت‌ها بررسی شود.**


## ۷. به‌روزرسانی شواهد تطبیق Q4 — ۳ دسامبر ۲۰۲۶

این بخش شواهد commit `5c236160a8a276681f90a0ad812364339526565b` را ثبت می‌کند. اجرای CI شماره‌ی [47187428409](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47187428409) موفق شد: TypeScript، آزمون‌های واحد/یکپارچه و Production bundle همگی موفق؛ ۶۴۶ تست Pass و ۷ تست Skip شدند. تست‌های Skip شده تأییدشده محسوب نمی‌شوند.

### ۷.۱ کالیبراسیون effectivity با MMS

برای میدان ساختگی درجه‌دو plane-stress روی مش‌های منظم، شاخص effectivity تخمین‌گر به‌ترتیب زیر ثبت شد:

| تقسیم مش | خطای دقیق انرژی تنش | انرژی تخمین‌گر | Effectivity |
|---:|---:|---:|---:|
| ۲×۲ | 0.0102118 | 0.0467010 | 4.5732 |
| ۴×۴ | 0.0051059 | 0.0250122 | 4.8987 |
| ۸×۸ | 0.0025530 | 0.0129015 | 5.0536 |
| ۱۶×۱۶ | 0.0012765 | 0.0065474 | 5.1292 |

این نتیجه فقط کالیبراسیون یک خانواده‌ی منظم، همگن و تماماً Dirichlet است. کاهش خطای دقیق و تخمین‌گر در این مثال، اثبات reliability/efficiency عمومی یا upper bound تضمین‌شده نیست. صفر بودن residual فصل مشترک و مرز Neumann در این مدل، آزمون آن سهم‌ها محسوب نمی‌شود.

### ۷.۲ مقایسه‌ی QoI در مسئله‌ی Kirsch

در مقایسه‌ی یک چرخه‌ای global Dörfler، خطای QoI برای مدل پایه با ۶۴ DOF برابر 0.40962، برای تطبیق با ۱۱۴ DOF برابر 0.58742 و برای refinement یکنواخت با ۲۲۴ DOF برابر 0.38643 بود.

در آزمون marking ناحیه‌ی بحرانی، روش global چهار المان انتخاب کرد و خطای QoI آن 0.39083 با ۸۴ DOF بود. روش critical-zone پنج المان انتخاب کرد که هر پنج المان داخل ناحیه‌ی تعریف‌شده بودند؛ خطای QoI برابر 0.43921 با ۹۲ DOF شد. refinement یکنواخت در همان مقایسه خطای 0.36526 داشت.

بنابراین اولویت‌دهی مکانی، پوشش ناحیه‌ی هدف را افزایش داد، اما در این نمونه دقت QoI بهتر نشد. این مشاهده نه برتری عمومی global Dörfler را ثابت می‌کند و نه ضعف عمومی critical-zone marking را؛ صرفاً نشان می‌دهد indicator و وزن مکانی فعلی هنوز goal-oriented و تضمین‌کننده‌ی دقت QoI نیستند.

### ۷.۳ تصمیم Qualification و ادامه‌ی کار

وضعیت تخمین‌گر بدون تغییر باقی می‌ماند: `heuristic-not-certified`، `guaranteedUpperBound=false` و `errorBoundCertified=false`. هیچ ادعای guaranteed، goal-oriented یا برتری عمومی تطبیق مجاز نیست.

گام‌های بعدی شواهد عبارت‌اند از: MMS روی مش اعوجاج‌یافته با خطای دقیق تنش؛ آزمون مستقل residual فصل مشترک مواد و Neumann؛ چند هندسه و نوع بار؛ چند چرخه‌ی refinement؛ مقایسه‌ی بودجه‌ی DOF هم‌تراز؛ و بررسی مستقل نظریه، فرض‌ها، singularity و data oscillation.
