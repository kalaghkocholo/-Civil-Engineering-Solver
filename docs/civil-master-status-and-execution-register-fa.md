# دفتر ثبت مرکزی وضعیت و اجرای Civil

**نسخه سند:** 1.0  
**تاریخ ممیزی:** 2026-12-07  
**مخزن:** `kalaghkocholo/-Civil-Engineering-Solver`  
**شاخه توسعه:** فقط `main`  
**مبنای وضعیت:** شاخه `main` روی commit کد `0e679a9d` (محدودسازی حافظهٔ fallback خودکار Q4)؛ commit قبلی `88ca0460` دارای CI موفق 2326 با 774 تست پاس‌شده، 9 تست skip، typecheck و build موفق است. اجرای CI روی commit جدید `0e679a9d` در زمان این ثبت هنوز در حال اجراست. تنها شاخهٔ مخزن `main` است.
**هدف سند:** مرجع اجرایی واحد برای پاسخ به چهار پرسش: چه چیزی ساخته شده، چه چیزی واقعاً آزموده شده، چه چیزی از نظر مهندسی احراز شده و قدم بعدی چیست.

> این سند جایگزین اسناد تخصصی V&V، نقشه راه، ماتریس قابلیت یا گزارش بنچمارک نیست. نقش آن جمع‌کردن وضعیت فعلی، پیوند شواهد و تعیین ترتیب اجرای کارهاست. هر ادعا باید در سند تخصصی و artifact مربوطه قابل ردیابی باشد.

---

## 1. خلاصه مدیریتی

Civil یک برنامه مستقل تحلیل مهندسی مبتنی بر مرورگر است که اکنون از یک نمونه ساده خرپا فراتر رفته و چند مسیر تحلیل دوبعدی، مش‌بندی، حل تنک، پس‌پردازش، ذخیره محلی، گزارش و بنچمارک دارد. با این حال، هنوز نرم‌افزار عمومی تحلیل اجزای محدود برای همه خانواده‌های سازه‌ای و فیزیکی نیست و هیچ خانواده‌ای در اسناد فعلی «Qualified for intended use» یا «Validated for stated use» اعلام نشده است.

### جایگاه دقیق پروژه

- **مرحله اصلی:** بین Stage 1 و Stage 2 نقشه راه؛ یعنی تثبیت و گسترش احراز پایه الاستیسیته خطی دوبعدی و هم‌زمان تکمیل معماری حل‌گرهای تنک.
- **مرحله فرعی:** Rust/WASM Q4 اکنون به‌عنوان adapter آزمایشی با اولویت پایین‌تر در Solver Registry مشترک ثبت شده و از مسیر قرارداد/Worker قابل انتخاب است؛ هنوز Production-qualified نیست.
- **محصول:** دارای Workspaceهای خرپا، CST، Q4، مسیر آزمایشی Q8، ابزارهای پروژه محلی و گزارش است. Workspace بنچمارک S235 نیز به برنامه متصل شده است.
- **اعتبارسنجی فیزیکی:** ناکافی؛ نتایج S235 برای بازتولید نرم‌افزاری قابل استفاده‌اند، اما به دلیل محدودیت داده/عدم‌قطعیت/استقلال Hold-out، اعتبارسنجی علمی مستقل را اثبات نمی‌کنند.
- **توسعه‌های بزرگ بعدی:** سه‌بعدی، تیر و قاب عمومی، پوسته، مودال، دینامیک، کمانش، غیرخطی، تماس و شکست هنوز قابلیت محصول نیستند.

### وضعیت اجرای قابل اتکا

| مورد | نتیجه ثبت‌شده | تفسیر |
|---|---|---|
| مخزن و شاخه‌ها | مخزن خصوصی؛ شاخه پیش‌فرض `main`؛ فهرست شاخه‌ها فقط `main` را نشان می‌دهد | سیاست تک‌شاخه رعایت شده است |
| CI عادی، Run #2320 | [47897907231](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47897907231) موفق روی `3bdcfa6e` | TypeScript validation، ۱۱۰ فایل تست، ۷۷۰ تست موفق، ۹ تست skip عمدی و production bundle موفق؛ مبنای کد جاری |
| CI عادی قبلی، Run #2319 | [47889352446](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47889352446) موفق روی `a454eabc` | شواهد قبلی؛ اکنون Run #2320 روی `3bdcfa6e` مبنای تازه‌تر است |
| S235، Run #48 | [47600276321](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47600276321) موفق | دریافت CSV عمومی Zenodo، آزمون بازتولیدپذیری و کالیبراسیون مکانی، بارگذاری گزارش‌ها موفق |
| آخرین commit مستنداتی پیش از ایجاد این دفتر | [bec91bd](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/bec91bd9199af3d6956101ce2376e1a7a90eaa43) | ثبت Snapshot واقعی S235 Run #45؛ تغییر مستنداتی |
| Vercel Production روی `main`، commit `e591b373` | [Deployment READY](https://vercel.com/kalaghkochak-9847/civil-circleci-bridge/8wU1NKUHbTeQDE5kSzJiqDg3Zmnj)؛ [URL](https://civil-circleci-bridge-mi0qxtwrq-kalaghkochak-9847.vercel.app) | `READY`؛ `build:rust-q4-wasm` و `build` موفق؛ TypeScript و production bundle تأیید شده‌اند |

CI #2320 و Product Browser E2E #1 روی commit کد `3bdcfa6e` اجرا و موفق شده‌اند. پس از آن، commit `e591b373` دو آزمون قرارداد بار/قید/مش و type annotationهای fixtureها را اضافه کرد. Vercel برای `e591b373` با اجرای `npm run build:rust-q4-wasm && npm run build` موفق شد؛ در این مسیر TypeScript (`tsc -b`) و production bundle تأیید شده‌اند، اما Vitest اجرا نشده است. GitHub Actions Run `47899523290` روی commit قبلی `41b50301` هنوز queued است و اجرای تست‌های جدید روی commit جاری تأیید نشده است. E2E محصول روی production preview محلی اجرا شده است، نه روی دامنه‌ی Vercel. هیچ‌یک از این آزمون‌ها Validation فیزیکی یا Qualification مهندسی را اثبات نمی‌کنند.

---

## 2. قرارداد وضعیت‌ها

برای جلوگیری از مخلوط‌شدن «وجود کد» با «صحت عددی» و «صلاحیت مهندسی»، وضعیت‌های زیر باید دقیقاً به همین معنا استفاده شوند:

| وضعیت | تعریف و شرط استفاده |
|---|---|
| **Planned** | در نیازمندی/نقشه راه آمده، اما پیاده‌سازی قابل استناد ندارد. |
| **In progress** | بخشی از کار انجام شده، اما خروجی یا معیار خاتمه هنوز کامل نیست. |
| **Implemented** | کد یا قابلیت در محصول/موتور وجود دارد؛ به‌تنهایی صحت را ثابت نمی‌کند. |
| **Tested** | آزمون مشخص برای آن وجود دارد و اجرای آن باید با Run/CI معین ثبت شود؛ وجود فایل تست به‌تنهایی کافی نیست. |
| **Verified for stated cases** | آزمون صحت کد برای موارد نام‌برده با مرجع مناسب قبول شده است. |
| **Solution-verified for stated cases** | خطای حل/گسسته‌سازی برای QoIها و پیکربندی‌های مشخص با معیار از پیش تعیین‌شده بررسی و قبول شده است. |
| **Validated for stated use** | شواهد فیزیکی/آزمایشگاهی مستقل، عدم‌قطعیت و دامنه کاربرد مشخص، ادعا را پشتیبانی می‌کنند. |
| **Qualified for intended use** | همه دروازه‌های تعریف‌شده برای کاربرد دقیق، از جمله Verification، Solution Verification، Validation موردنیاز، محدودیت‌ها و کنترل انتشار بسته شده‌اند. |
| **Experimental** | فقط برای ارزیابی کنترل‌شده؛ نباید به‌عنوان قابلیت عمومی یا پیش‌فرض معرفی شود. |
| **Unsupported** | در محصول/قرارداد تحلیل فعلی پیاده‌سازی نشده یا صریحاً خارج از دامنه است. |

**قاعده مهم:** «Tested» یا CI سبز، لزوماً به معنی Verified نیست؛ Verified هم به معنی Validated نیست؛ و هیچ‌یک به‌تنهایی Qualification را ثابت نمی‌کند.

---

## 3. نقشه قابلیت‌های محصول

### 3.1 قابلیت‌های پیاده‌سازی‌شده

| قابلیت | وضعیت فعلی | شواهد/مسیر | محدودیت اصلی |
|---|---|---|---|
| برنامه React + TypeScript + Vite و PWA | Implemented | `src/`، manifest و service worker نسخه‌دار؛ Production قبلی روی `0c0ddbc` READY؛ CI #2320 و Product Browser E2E #1 روی `3bdcfa6e` موفق؛ smoke test دستی offline نیز ثبت شده است | آزمون واقعی Safari/iOS، چرخه عمر ذخیره‌سازی و محدودیت‌های quota/eviction همچنان باز است |
| خرپای دوبعدی pin-jointed | Implemented؛ Verified برای موارد تحلیلی/واحد نام‌برده؛ dispatch از Registry/Worker | `src/solver.test.ts`، `src/fem/typescript-truss-solver-adapter.ts` و `src/fem/solver-client.ts` | اعضای محوری؛ adapter experimental و نیازمند opt-in؛ نه قاب خمشی، غیرخطی یا دینامیکی |
| CST دوبعدی، تنش صفحه‌ای و کرنش صفحه‌ای | Implemented؛ Solution-verified برای موارد مشخص | تست‌های CST، MMS، patch و بار گسترده | تنش/کرنش ثابت در هر مثلث؛ فرض الاستیسیته خطی همسانگرد |
| Q4 دوبعدی استاندارد | Implemented؛ Solution-verified برای موارد مشخص | Q4 patch، MMS، Cook، Kirsch، Inglis، Lamé، cantilever | شواهد محدود به خانواده‌های آزموده‌شده؛ اعوجاج شدید و رفتار عمومی تضمین نشده |
| Q4 B-bar کرنش صفحه‌ای | Implemented در مسیرهای مشخص؛ شواهد موردی | تست‌ها و MMS مربوط به B-bar، از جمله نمونه Rust | با Q4 استاندارد یکسان نیست؛ نتایج یک فرمول‌بندی به دیگری منتقل نمی‌شود |
| Q4 EAS5 و Pian–Sumihara | Implemented در TypeScript؛ Experimental | تست المانی/patch و بنچمارک‌های منتخب | صلاحیت عمومی و برتری همیشگی اثبات نشده |
| Q8 دوبعدی | هسته و مسیر قرارداد/Worker پیاده‌سازی شده؛ Experimental | تست‌های Q8 و برنامه پژوهش مش اعوجاج‌یافته | Workspace عمومی کامل و Qualification عمومی ندارد |
| Q4 تطبیقی | ابزارهای Dörfler، red refinement، 2:1، انتقال و hanging-node MPC پیاده‌سازی شده | `src/fem/q4-*` و گزارش اثرگذاری | شاخص `q4-zz-spr-residual-v2` ابتکاری/heuristic است، نه کران تضمینی خطا |
| حل مستقیم متراکم و مسیرهای تنک | Implemented با محدودیت‌های مشخص | Solver Manager و تست‌های sparse/dense | ماتریس سازگاری کامل و انتخاب‌گر Auto/Assisted/Expert هنوز کامل نیست |
| Rust/WASM Q4 | adapter ثبت‌شده در Registry مشترک؛ Experimental و opt-in | `src/fem/rust-q4-wasm-adapter.ts`، `src/fem/solver-orchestrator.ts` و `rust/wasm-q4-prototype/` | ثبت در Registry به معنی Production qualification نیست؛ CSP/base-path، منابع، E2E و Qualification محصول باز است |
| SuiteSparse AMD WASM | پیاده‌سازی اختیاری؛ Experimental | workflowهای AMD و بنچمارک Q4 | در ۸ نمونه Q4 از RCM کندتر در ۶ مورد و دارای fill بیشتر در همه نمونه‌ها؛ پیش‌فرض تغییر نکند |
| پس‌پردازش دوبعدی | Implemented | کانتور جابه‌جایی، تنش/کرنش المانی، تنش اصلی، von Mises، تغییرشکل و تعادل | بازیابی تنش و معنای نقاط خروجی به خانواده المان وابسته است |
| پروژه و ذخیره محلی | Implemented | CESPROJ v1 تا v4، IndexedDB، import/export | سقف Import برابر 20 MB؛ ذخیره مرورگر ممکن است پاک‌سازی شود |
| گزارش مهندسی | Implemented | گزارش چاپی و Print-to-PDF مرورگر | صفحه‌بندی و PDF به مرورگر/سیستم‌عامل وابسته است |
| Workspace بنچمارک S235 | Implemented و CI reproducibility آن اجرا شده | `src/fem/datasets/s235-run45-reference.ts` و Workspace S235 | ابزار بنچمارک/مقایسه است؛ به معنی اعتبارسنجی فیزیکی مستقل نیست |

### 3.2 قابلیت‌های فاقد شواهد پیاده‌سازی در ممیزی فعلی

| قابلیت | وضعیت | توضیح |
|---|---|---|
| ورودی زبان طبیعی برای ساخت مدل تحلیل | Planned / نیازمند بررسی مجدد | در README و ماتریس ردیابی فعلی به‌عنوان قابلیت پیاده‌سازی‌شده ثبت نشده است |
| صفحه ترسیم دستی مدل و تبدیل sketch به مدل قابل‌حل | Planned / نیازمند بررسی مجدد | جریان تبدیل ترسیم به مدل و تأیید/ویرایش مدل در شواهد جاری دیده نشد |
| راهنمای یکپارچه و مرحله‌ای هشت‌گانه FEM در رابط | Planned / نیازمند بررسی مجدد | هشت گام FEM هدف محصول است، اما وجود جریان UI کامل در مستندات جاری اثبات نشده |
| CAD/BIM عمومی و هندسه با سوراخ/مرز منحنی دلخواه | Unsupported | واردسازی عمومی و healing هندسه وجود ندارد |
| مش ترکیبی CST/Q4 و میدان اندازه مش دلخواه | Unsupported | مش‌بندی Q4 عمومی فعلاً مستطیل محور-هم‌راستا؛ CST چندضلعی ساده |
| تحلیل محورمتقارن و سه‌بعدی TET/HEX | Unsupported | Stage 4 شروع نشده |
| تیر/قاب عمومی، صفحه/پوسته | Unsupported | Stage 5 شروع نشده |
| مودال، ارتعاش، پاسخ زمانی، کمانش | Unsupported | Stage 5 شروع نشده |
| غیرخطی هندسی/مصالح و پلاستیسیته | Unsupported | Stage 6 شروع نشده |
| تماس، شکست و چندفیزیکی | Unsupported | Stage 7 شروع نشده |
| کنترل‌های طراحی آیین‌نامه‌ای دارای صلاحیت | Unsupported | هیچ تأییدیه طراحی آیین‌نامه‌ای یا intended-use qualification ثبت نشده |

این جدول وضعیت مخزن و مستندات ممیزی‌شده را بیان می‌کند؛ اگر قابلیتی خارج از این مسیرها ساخته شده باشد، پیش از ارتقای وضعیت باید مسیر کد، آزمون و اجرای آن به این دفتر ثبت اضافه شود.

---

## 4. وضعیت نقشه راه کلان

| مرحله | عنوان | وضعیت | معیار باقی‌مانده/مرز خروج |
|---|---|---|---|
| 0 | نیازمندی‌ها، SQA و حکمرانی شواهد | عمدتاً انجام شده | همگام‌سازی تاریخ/commit اسناد، یکپارچه‌کردن رجیستر وضعیت و انتشار |
| 1 | تثبیت و Qualification پایه دوبعدی خطی | در حال انجام؛ پیشرفت قابل‌توجه | تکمیل دامنه دقیق CST/Q4/Q8/Q9، خانواده‌های مش/اعوجاج، مقایسه‌های مستقل چندالمانی و داده آزمایشگاهی مناسب |
| 2 | جبر تنک و Solver Manager مقاوم | نیمه‌کامل | ماتریس سازگاری solver/matrix، روش‌های LDLᵀ/LU و MINRES/GMRES در صورت نیاز، پیش‌برآورد منابع، fallback و حالت‌های Auto/Assisted/Expert |
| 3 | ارزیابی و ادغام موتور دوم | نمونه مستقل موفق؛ ادغام تولیدی باز | تصمیم معماری/فناوری مبتنی بر مقایسه، مجوزها، CSP/base path، حافظه/زمان، benchmark بزرگ‌تر؛ Rust فعلاً Experimental |
| 4 | جامدات سه‌بعدی | شروع نشده | انتخاب و Qualification خانواده TET/HEX، مش، بارگذاری، قیود، پس‌پردازش و حل |
| 5 | تیر، قاب، پوسته، مودال، دینامیک و کمانش | شروع نشده | مدل فیزیکی و فرمول‌بندی مستقل برای هر خانواده و شواهد جداگانه |
| 6 | غیرخطی هندسی و مصالح | شروع نشده | مسیر همگرایی، کنترل گام، tangent، آزمون‌های مرجع و محدودیت‌های مدل |
| 7 | تماس، شکست، چندفیزیکی و مقیاس بزرگ | شروع نشده | فقط پس از تثبیت مراحل قبلی و تعریف نیاز/هزینه/شواهد |
| 8 | Qualification محصول و انتشار | زیرساخت اولیه موجود؛ Qualification نهایی باز | کاربرد هدف دقیق، Validation مستقل، بسته انتشار، مستندات کاربر، آزمون دستگاه/مرورگر و وضعیت استقرار |

### 4.1 دستاوردهای کلیدی Stage 1

- Stage E: بنچمارک‌های Kirsch، Inglis، Lamé، cantilever، Cook membrane و L-shaped domain برای موارد مستند قبول شده‌اند؛ CI [47516812750](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47516812750) و Q4 locking [47516812709](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47516812709).
- Stage F: آزمون‌های mesh/solution verification در CI [47518050240](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47518050240) با 104 فایل تست، 756 تست قبول‌شده و 7 مورد skip؛ workflow قفل‌شدگی Q4 [47518050264](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47518050264).
- Stage G: اثرگذاری تخمین‌گر Q4 بررسی شده است؛ effectivity ترکیبی حدود 4.57 تا 5.69، هم‌بستگی رتبه‌بندی Kirsch حدود 0.402 تا 0.756 و تشخیص ناقص خطا نزدیک سوراخ. نتیجه: تخمین‌گر heuristic باقی می‌ماند و ادعای کران تضمینی/قابلیت عمومی ندارد.
- Stage H: هفت مورد contract-v1 و سه مش بزرگ‌تر در مقایسه TypeScript↔Rust روی Workerهای Chromium/Firefox/WebKit قبول شده‌اند. مقایسه یک‌المانی Civil Q4 با CalculiX CPS4 نیز در [47520476118](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47520476118) شامل 72 کمیت اسکالر قبول شده است. برابری چندالمانی با CalculiX و مقایسه تجاری Abaqus/ANSYS هنوز باز است.
- Stage I: غربال داده آزمایشگاهی در حال انجام است؛ CLOVER PMMA چهار سوراخه گزینه پیشرو است، اما ممیزی فایل‌به‌فایل و مجوز استفاده هنوز کامل نیست. هیچ Validation آزمایشگاهی عمومی ادعا نمی‌شود.

### 4.2 Stage 3 و موتور Rust/WASM

- نمونه مستقل Rust/WASM برای Q4 استاندارد تنش صفحه‌ای و Q4 کرنش صفحه‌ای B-bar پیاده‌سازی شده و آزمون‌های native/WASM/Worker و مقایسه با TypeScript برای موارد مشخص دارد.
- مسیر Rust از نظر قرارداد، بارهای گسترده، قیود، نتایج Gauss، حافظه و timeout توسعه یافته است؛ گزارش قدیمی commit `d070c399` (فایل آپلودشده 44) یک Snapshot تاریخی است و ایرادهای آن را نباید بدون بررسی مجدد به‌عنوان وضعیت فعلی تکرار کرد.
- با وجود پیشرفت، Rust هنوز در Solver Registry تولیدی نیست. حافظه واقعی/heap، کارایی روی مش‌های بزرگ‌تر، لغو مشارکتی حل، CSP و استقرار با base path غیرریشه‌ای و ممیزی کامل مجوزهای توزیع باز هستند.
- MFEM، deal.II، DOLFINx و PETSc گزینه‌های بررسی‌اند؛ هیچ‌یک در اسناد فعلی به‌عنوان موتور سنگین نهایی انتخاب نشده‌اند. انتخاب قطعی پیش از نمونه مقایسه‌ای و ممیزی مجوزها مجاز نیست.

---

## 5. شواهد بنچمارک و S235

### 5.1 S235

S235 از مجموعه داده عمومی DIC فولاد S235 (Zenodo DOI: [10.5281/zenodo.11257192](https://doi.org/10.5281/zenodo.11257192)) و مقاله مرتبط استفاده می‌کند. Snapshot واقعی Run #45 با Artifact ID برابر `15965229777` وارد مخزن شده و در Workspace/گزارش قابل مشاهده است.

| شاخص | مقدار مرجع Run #45 |
|---|---:|
| نقاط ناحیه اندازه‌گیری | 5244 |
| نقاط ارزیابی‌شده | 5224 |
| نقاط نگاشت‌ناپذیر | 20 |
| Ux MAE | 0.0044816687 mm |
| Ux RMSE | 0.0051811237 mm |
| Ux Normalized L2 | 0.1221251638 |
| Uy MAE | 0.0008863472 mm |
| Uy RMSE | 0.0011471608 mm |
| Uy Normalized L2 | 0.6874399487 |
| Combined Normalized L2 | 0.1249861746 |

کالیبراسیون آموزش و تحلیل پارامترها در پروتکل S235 ثبت شده‌اند؛ اما Hold-out مکانی از همان نمونه و همان برداشت است، نه آزمایش مستقل. میدان تنش تجربی مستقل نیز در داده موجود نیست. بنابراین:

- **وضعیت نرم‌افزاری:** Snapshot و آزمون بازتولیدپذیری در برنامه ثبت شده؛ Run #48 موفق است.
- **وضعیت علمی:** `insufficient_evidence` برای Validation مستقل؛ نباید آن را «اعتبارسنجی موفق» معرفی کرد.
- **اقدام باز:** داده مستقل با شرایط مرزی/بار و عدم‌قطعیت قابل دفاع، مجوز استفاده و روش مقایسه از پیش تعیین‌شده.

### 5.2 IC6

مطالعه IC6 با CalculiX 2.21 روی بازسازی موقت پوسته S4 انجام شده و یک مقایسه اکتشافی خارجی است. اختلاف مقدار تنش و حساسیت شبکه ثبت شده، اما هندسه و دستگاه مختصات مدل اصلی NAFEMS/FEBSTA اثبات نشده‌اند. این مطالعه نه قابلیت بومی پوسته در Civil است و نه Qualification مسئله اصلی NAFEMS P07.

### 5.3 AMD

SuiteSparse AMD 3.3.4 در مسیر C/Emscripten WASM اختیاری است. نتایج هشت نمونه Q4 نشان داده‌اند AMD در شش مورد از RCM کندتر بوده و در همه موارد fill بیشتری داشته است. بنابراین تصمیم فعلی صحیح است: AMD اختیاری/آزمایشی باقی بماند و پیش‌فرض ordering تغییر نکند. بنچمارک‌های بزرگ‌تر، حافظه، Worker-inclusive timing و توپولوژی‌های نامنظم هنوز بازند.

---

## 6. اسناد حاکم و وضعیت همگام‌سازی

| سند | نقش | وضعیت نگهداری |
|---|---|---|
| [Scientific & Engineering Requirements](civil-scientific-engineering-requirements.md) | نیازمندی‌های علمی/محصول | سند حاکم |
| [Verification, Validation & Qualification Plan](civil-verification-validation-qualification-plan.md) | معیارهای V&V و Qualification | سند حاکم |
| [Master Development Roadmap](civil-master-development-roadmap.md) | ترتیب مراحل و دروازه‌های خروج | سند حاکم؛ جزئیات Stageها در آن است |
| [Current Solver Capability Matrix](civil-capability-matrix-fa.md) | خانواده‌ها، دامنه و محدودیت‌ها | همگام‌شده در 2026-12-07؛ Q4 estimator v2، CI #2320 و S235 #48 ثبت شده‌اند؛ UI/Registry gate و smoke test دستی و E2E خودکار محصول موفق‌اند؛ Safari/iOS و پوشش کامل capability باز است |
| [Capability Qualification Register](civil-capability-qualification-register.md) | intended use و وضعیت هر قابلیت | بازبینی 2026-12-07؛ هیچ ارتقای Validation یا Qualification انجام نشده است |
| [Requirements-to-Test Traceability](civil-requirements-test-traceability.md) | نگاشت نیازمندی به آزمون | همگام‌شده در 2026-12-07؛ CI #2302، S235 #48 و شکاف‌های زبان طبیعی/ترسیم/راهنمای ۸ مرحله‌ای ثبت شده‌اند |
| [Benchmark Evidence Index](civil-benchmark-evidence-index.md) | کاتالوگ بنچمارک و اجرای شواهد | مرور 2026-12-07؛ CI #2302 و S235 #48 اضافه شده‌اند |
| [Post-IC6 Verification Roadmap](post-ic6-verification-roadmap-fa.md) | صف اجرای پژوهش/Verification | صف اجرایی مرحله جاری |
| [Rust/WASM Remediation & Qualification Register](rust-wasm-remediation-and-qualification-register-fa.md) | وضعیت موتور Rust | مرجع موتور دوم |
| [S235 Training/Holdout Protocol](validation/S235_TRAINING_HOLDOUT_PROTOCOL.md) | پروتکل داده و محدودیت Validation | مرجع S235 |

اسناد آپلودشده در گفتگو نیز در این دفتر لحاظ شده‌اند:
- فایل (13): پیشنهاد معماری دو موتور و نقشه راه توسعه؛ اصل معماری حفظ می‌شود، اما انتخاب موتور سنگین هنوز قطعی نیست.
- فایل (14): شکست تاریخی self-reference در Q4 hanging-node و اصلاح commit `e4865a7`؛ این مورد با CIهای موفق بعدی، blocker جاری محسوب نمی‌شود.
- فایل (44): ممیزی تاریخی Rust/WASM روی commit `d070c399`; مشکلات آن باید با رجیستر جدید و شواهد بعدی خوانده شوند، نه به‌عنوان فهرست ایرادهای جاری.

---

## 7. صف اجرایی اولویت‌بندی‌شده

این صف، ترتیب پیشنهادی اجرای کار است؛ به معنی شروع خودکار همه موارد نیست. کار جدید نباید پیش از بررسی کد، آزمون و CI موجود، نسخه موازی از همان قابلیت بسازد.

### P0 — یکپارچه‌سازی وضعیت، capability gate و قابلیت بازتولید

1. **انجام شد 2026-12-07:** همگام‌سازی سربرگ و وضعیت Capability Matrix، Traceability، Qualification Register و Benchmark Evidence Index با شواهد جاری `main`.
2. **انجام شد 2026-12-07:** ثبت CI #2302 و S235 #48 و تفکیک commit کد `85824f2f7fe815a0b6a976632c13b5feb281fb92` از commitهای مستنداتی.
3. **انجام شد 2026-12-07:** ثبت قاعده‌ی عدم اجرای مجدد بنچمارک عددی برای تغییر مستنداتیِ صرف؛ پیوند شواهد قبلی حفظ می‌شود.
4. **انجام شد 2026-12-07:** افزودن Capability Gate به Workspaceهای Truss/CST/Q4/Q8؛ نمایش بلوغ scope و engine جداست و opt-in صریح برای موتور experimental و فرمول‌بندی experimental لازم است.
5. **انجام شد 2026-12-07:** اتصال Truss/CST/Q4/Q8 به مسیر قرارداد نسخه‌دار و Worker مشترک؛ Rust Q4 نیز با اولویت پایین‌تر به Registry اضافه شد و همچنان experimental/opt-in است.
6. **انجام شد 2026-12-07:** اجرای CI #2319 روی commit کد `a454eabc`؛ TypeScript، ۷۷۰ تست و production bundle موفق؛ ۹ تست عمدی skip شده‌اند.
7. **انجام شد 2026-12-07:** استقرار Production در پروژه `civil-circleci-bridge` روی `main` و commit `0c0ddbc`؛ deployment با وضعیت `READY` و Vercel status check برابر `success`.
8. **انجام شد 2026-12-07:** آزمون smoke دستی با Playwright روی Deployment واقعی: بارگذاری شش Workspace (Truss، CST، Q4، Q8، S235 و Integral Calculator)، نبود خطای JavaScript یا پاسخ ناموفق منابع، کنترل opt-in صریح پیش از حل در Truss/CST/Q4/Q8، اجرای starter modelهای چهار خانواده و کنترل نمایش نتایج؛ در viewport موبایل 390px هیچ overflow افقی مشاهده نشد.
9. **انجام شد 2026-12-07:** PWA shell پس از فعال‌شدن Service Worker با cache `civil-shell-v4` در حالت offline باز شد؛ ذخیره پروژه در IndexedDB و باقی‌ماندن رکورد پروژه پس از reload تأیید شد؛ در 24 ساعت اخیر Vercel Runtime Errors گزارش نشد.
10. **انجام شد 2026-12-07:** افزودن Product Browser E2E و اجرای موفق Run [47897907802](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47897907802) روی commit `3bdcfa6e`؛ آزمون ناوبری شش Workspace، opt-in صریح در CST/Q4/Q8، ذخیره و بازیابی IndexedDB، محاسبه انتگرال، خطاهای مرورگر/شبکه و چیدمان موبایل 390px برای Truss/CST/Q4.
11. **انجام شد 2026-12-07:** اصلاح سرریز افقی هدر اصلی در موبایل؛ پیش از اصلاح عرض مستند 741px در viewport 390px بود؛ پس از اصلاح آزمون موبایل در Truss/CST/Q4 موفق شد.
12. **انجام شد 2026-12-07:** Artifact خودکار E2E با نام `product-browser-e2e`، شناسه `16095236492`، hash `f0cb6b1e19efab54121dd12c9cc7c51dfa6aba917da121be4249d94b0ee98796` و تاریخ انقضای `2027-01-06` بارگذاری شد.
13. **باز:** نگهداری artifactهای بنچمارک علمی و سایر Workflowها با ثبت hash/ورودی/commit/run/artifact؛ نگهداری 30روزه‌ی فعلی فقط برای Artifact جدید E2E است.
14. **پیاده‌سازی شد؛ اجرای آزمون باز:** دو تست قرارداد در `src/fem/solver-contract.test.ts` برای ترکیب‌های nodal load، edge traction، pressure، body force، prescribed support، Q4 non-manifold و Q8 shared-midside/interior-pressure اضافه شد. TypeScript build روی `e591b373` موفق است؛ اجرای Vitest این تست‌ها هنوز شواهد موفق ندارد.

**وضعیت P0:** همگام‌سازی اسناد، یکپارچه‌سازی قرارداد/Worker، دروازه‌ی UI و enforce کردن opt-in در Registry انجام شده‌اند. CI #2320 و Product Browser E2E #1 روی `3bdcfa6e` موفق‌اند و سرریز هدر موبایل اصلاح شده است. پوشش قرارداد برای چند ترکیب بار/قید/مش گسترش یافته و TypeScript build روی `e591b373` موفق است، اما اجرای Vitest این دو تست هنوز تأیید نشده است. P0 هنوز کامل بسته نیست: اجرای تست‌های جدید، پوشش کامل capability، E2E روی دامنه‌ی مستقر Vercel، آزمون واقعی iOS/Safari و نگهداری Artifactهای همه‌ی Workflowهای علمی باز هستند.

**جزئیات آزمون مرورگر مستقر:**
- Deployment: `dpl_7dRCWHFMTs9KkKWrzDs5ZSdHaPB3`، `READY`، commit `0c0ddbc`؛ پاسخ اولیه HTTP 200.
- شش Workspace در Chromium/Playwright بارگذاری شدند؛ در مسیرهای آزموده‌شده خطای console/page و پاسخ HTTP ناموفق مشاهده نشد.
- Truss: `SOLVED`؛ بیشینه جابه‌جایی `0.010000 mm`، بیشینه تنش محوری `1.0000 MPa`، residual و force balance صفر.
- CST: relative residual برابر `6.90225e-17` و force imbalance برابر `1.13687e-16`.
- Q4: relative residual برابر `1.28510e-16` و force imbalance برابر `1.94e-17`.
- Q8: relative residual برابر `8.81399e-16` و force imbalance برابر `8.00486e-16`؛ ۹ نقطه خام انتگرال‌گیری نمایش داده شد.
- در چهار Workspace حل‌گر، دکمه حل تا opt-in صریح غیرفعال بود و پس از تأیید کاربر فعال شد.
- آزمون ذخیره‌سازی، ماندگاری رکورد در IndexedDB پس از reload و بارگذاری shell در حالت offline را نشان داد. این‌ها smoke test دستی‌اند، نه suite خودکار Playwright یا Qualification عددی مستقل.


**جزئیات آزمون خودکار محصول (Product Browser E2E #1):**
- Run: [47897907802](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47897907802)، commit `3bdcfa6e`؛ نتیجه `success`.
- اجرای آزمون روی production bundle با Vite Preview و Chromium انجام شد؛ این اجرای مرورگر روی Deployment دامنه‌ی Vercel نبود.
- Workspaceهای Truss، CST، Q4، Q8، S235 و Integral Calculator باز و کنترل شدند؛ صفحه‌ی مرجع S235 نمایش داده شد.
- در CST، Q4 و Q8، دکمه‌ی حل پیش از opt-in غیرفعال، پس از انتخاب فعال و پس از برداشتن انتخاب دوباره غیرفعال شد. حل FEM در این E2E اجرا نشده است.
- پروژه‌ی خرپا در IndexedDB ذخیره و پس از reload بازیابی شد.
- انتگرال نمونه ∫₀¹ x² dx با مقدار عددی `0.3333333333` محاسبه شد.
- در viewport موبایل 390×844، Truss، CST و Q4 بدون overflow افقی بودند.
- `pageErrors`، `consoleErrors`، `failedRequests` و `badResponses` همگی خالی بودند.
- Artifact: [product-browser-e2e #16095236492](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47897907802/artifacts/16095236492)، انقضا `2027-01-06`.

**جزئیات گسترش آزمون قرارداد بار/قید/مش (commit `e591b373`):**
- CST: بار گره‌ای، کشش لبه، نیروی حجمی و جابه‌جایی تجویزی جزئی؛ رد edge index خارج از دامنه.
- Q4: بار گره‌ای، کشش لبه، نیروی حجمی و support جزئی/غیرصفر؛ رد ارجاع body force به المان ناموجود و تشخیص مش non-manifold.
- Q8: بار گره‌ای، کشش لبه، فشار لبه و نیروی حجمی؛ رد فشار غیرمتناهی، support غیرمتناهی، midside node ناسازگار در لبه مشترک و فشار روی لبه داخلی.
- این تست‌ها قرارداد و اعتبارسنجی payload را بررسی می‌کنند؛ به معنی پشتیبانی عددی/حل صحیح همه‌ی این حالات در تمام موتورهای ثبت‌شده نیستند.
- [commit افزودن تست‌ها](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/e591b3730bdb96073fd610f6de6cb6d529eea5b4)؛ [Vercel build READY](https://vercel.com/kalaghkochak-9847/civil-circleci-bridge/8wU1NKUHbTeQDE5kSzJiqDg3Zmnj).
### P1 — بستن شکاف‌های پایه دوبعدی و Solver Manager

1. ادامه Stage I: ممیزی فایل‌ها و مجوز CLOVER PMMA؛ در صورت عدم کفایت، انتخاب داده مستقل جایگزین با بار/شرایط مرزی/عدم‌قطعیت روشن.
2. تکمیل مقایسه چندالمانی Civil Q4 با CalculiX؛ سپس مقایسه تجاری Abaqus/ANSYS فقط با مدل، مش، فرمول‌بندی، QoI و تنظیمات هم‌تراز.
3. تکمیل آزمون‌های Q8 و Q9؛ Q9 تا زمان تکمیل قرارداد عمومی، المان، مونتاژ، بار مرزی، کیفیت مش، پس‌پردازش و serialization فقط comparison kernel باقی بماند.
4. گسترش خانواده‌های مش Q4/Q8: skew/trapezoidal، اعوجاج شدید کنترل‌شده، مرز منحنی/موج‌دار و چند seed؛ نتیجه هر خانواده جداگانه گزارش شود.
5. تکمیل ماتریس سازگاری ماتریس/حل‌گر، تشخیص SPD/indefinite/singular، fallback، resource preflight و سیاست انتخاب Auto/Assisted/Expert.
6. اندازه‌گیری حافظه و زمان در سطح Worker برای مش‌های نماینده؛ از انتخاب حل‌گر صرفاً بر اساس DOF اجتناب شود.
7. تخمین‌گر Q4 فقط پس از آزمون داده‌پراکنی/پروجکشن، MMS، effectivity/reliability/efficiency و مقایسه با refinement هم‌بودجه ارتقا یابد؛ تا آن زمان برچسب heuristic حفظ شود.

**معیار بسته‌شدن P1:** هر ادعای جدید دامنه محدود، مرجع مستقل، معیار از پیش تعیین‌شده، CI و artifact قابل بازتولید داشته باشد؛ هیچ قابلیت Experimental بی‌دلیل به مسیر پیش‌فرض نرود.

### P2 — تکمیل تجربه محصول و ورودی مهندسی

1. طراحی قرارداد نسخه‌دار برای ورودی فرم، زبان طبیعی و ترسیم دستی؛ هر سه باید به یک مدل مهندسی واحد تبدیل شوند.
2. نمایش مدل استخراج‌شده به کاربر و الزام تأیید/ویرایش پیش از حل؛ ورودی مبهم یا ناسازگار باید رد یا برای اصلاح مشخص شود.
3. ساخت جریان آموزشی/اجرایی هشت‌مرحله‌ای FEM: تعریف مسئله، هندسه، مصالح، مش، بار و قیود، انتخاب تحلیل/حل‌گر، حل و کنترل، پس‌پردازش و گزارش. این مراحل باید با ساختار علمی واقعی برنامه منطبق باشند و نه صرفاً نوار پیشرفت نمایشی.
4. تعریف آزمون end-to-end برای ورودی طبیعی/ترسیمی تا مدل، حل، ذخیره، بازگشایی و گزارش.
5. اجرای ماتریس آزمون PWA/IndexedDB روی مرورگرهای دسکتاپ و iOS؛ بررسی quota، eviction، قطع شبکه، به‌روزرسانی service worker و backup/restore.

**معیار بسته‌شدن P2:** ورودی‌ها بدون حدس پنهان به مدل معتبر تبدیل شوند؛ کاربر بتواند مدل و فرضیات را قبل از حل ببیند؛ پروژه در دستگاه و پس از reload با محدودیت‌های مستند بازیابی شود.

### P3 — تصمیم موتور سنگین و گسترش فیزیک

1. پیش از انتخاب MFEM/deal.II/DOLFINx/PETSc، benchmark مشترک و مقایسه هزینه ادغام/نگهداری/مجوز/بسته‌بندی ساخته شود.
2. هیچ موتور جدیدی صرفاً به دلیل شهرت یا سرعت ادعایی انتخاب نشود؛ موتور TypeScript به‌عنوان baseline مستقل حفظ شود.
3. Stage 4 سه‌بعدی فقط پس از تثبیت قرارداد داده، solver manager و معیارهای V&V آغاز شود.
4. Stage 5 تا 7 به‌صورت قابلیت‌های جداگانه و با دروازه مستقل اجرا شوند؛ ورود هم‌زمان چند خانواده جدید ممنوع است.

**معیار بسته‌شدن P3:** تصمیم مستند و قابل بازبینی با کد نمونه، benchmark، ممیزی مجوز، مسیر اجرای محلی و شواهد مستقل وجود داشته باشد.

### P4 — Qualification و انتشار

1. تعیین intended use دقیق برای نسخه نخست دانشگاهی.
2. تکمیل Validation مستقل متناسب با همان کاربرد.
3. تولید گزارش‌های قابل بازبینی شامل مدل، فرضیات، مش، فرمول‌بندی، solver، residual، شواهد Verification/Validation و محدودیت‌ها.
4. اجرای آزمون انتشار و استقرار واقعی، تست امنیت زنجیره وابستگی و مجوزها.
5. عدم استفاده از عبارت‌های «معادل ANSYS/Abaqus»، «دارای تأییدیه» یا «مناسب طراحی ایمن» مگر با شواهد دقیق و دامنه مشخص.

---

## 8. قواعد تغییر و به‌روزرسانی این دفتر

هر تغییر معنادار در کد یا شواهد باید این موارد را به‌روزرسانی کند:

1. شناسه نیازمندی و قابلیت تحت تأثیر؛
2. وضعیت پیشین و وضعیت جدید؛
3. commit کامل و شاخه؛
4. مسیر تست و نتیجه اجرای واقعی؛
5. workflow run و artifact ID؛
6. معیار پذیرش و تلرانس از پیش تعیین‌شده؛
7. محدودیت‌ها، اختلاف‌ها و موارد skip؛
8. اسناد تخصصی مرتبط و این دفتر مرکزی.

**قواعد غیرقابل مذاکره پروژه:**
- فقط روی `main` کار شود؛ شاخه جدید نسازید.
- تغییرات کد و مستندات بی‌دلیل به commitهای متعدد تقسیم نشوند.
- تست‌ها برای سبزشدن تضعیف نشوند.
- شواهد یک فرمول‌بندی/موتور به دیگری تعمیم داده نشود.
- CI موفق، استقرار موفق یا Validation فیزیکی تلقی نشود.
- تا زمانی که Civil مستقل و پایدار نشده، اتصال به HAN انجام نشود.

---

## 9. پیوندهای اصلی

- [مخزن Civil](https://github.com/kalaghkocholo/-Civil-Engineering-Solver)
- [آخرین مبنای کد دارای CI موفق: `3bdcfa6e`](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/3bdcfa6e8c2cc620f2068ac2972b48b9b75d5831)
- [CI Run #2320](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47897907231)
- [Product Browser E2E #1](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47897907802)
- [آخرین commit قرارداد/مش: `e591b373`](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/e591b3730bdb96073fd610f6de6cb6d529eea5b4)
- [GitHub Actions queued روی commit قبلی `41b50301`](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47899523290)
- [آخرین commit همگام‌سازی اسناد حاکم: `2138665`](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/2138665ba9ea318b2c1e283998571b8c43336bea)
- [CI Run #2302](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47600276355)
- [S235 Run #48](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47600276321)
- [S235 Run #45 و Snapshot مرجع](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47598879670)
- [Stage E analytical benchmarks](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47516812750)
- [Stage F mesh/solution verification](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47518050240)
- [Stage H Civil Q4 / CalculiX patch](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47520476118)

**وضعیت نهایی این نسخه:** دفتر مرکزی ایجاد شده است؛ Stage 0 عمدتاً برقرار است؛ Stage 1 هنوز بسته نشده؛ Stage 2 ناقص است؛ Stage 3 فقط در سطح نمونه مستقل آزمایشی پیش رفته؛ Stageهای 4 تا 7 شروع نشده‌اند؛ Qualification نهایی محصول باز است.


## 10. سابقه ایجاد و کنترل نسخه این دفتر

- 2026-12-07: دو آزمون قرارداد بار/قید/مش به `solver-contract.test.ts` افزوده شدند؛ TypeScript و production build روی `e591b373` در Vercel READY شدند؛ Vitest اجرای نهاییِ تأییدشده ندارد.


- 2026-12-07: Product Browser E2E و اصلاح responsive header در commitهای `7b074180`، `798d88c7`، `5696c67f` و `3bdcfa6e`; CI #2320 و E2E #1 موفق؛ Artifact ID `16095236492`.


- مبنای ممیزی پیش از ایجاد دفتر: commit `bec91bd9199af3d6956101ce2376e1a7a90eaa43`.
- ایجاد این سند در `main`: commit `7536b8da319775d2d24a94adaa59f751ed2d6360`.
- افزودن پیوند از README: commit `9ca5525a18907d5d5e6bdeac924300f3fd032709`.
- همگام‌سازی اولیه 2026-12-07: Capability Matrix در `c67e75c`، Traceability در `22ae94e`، Qualification Register در `ebc240c`، Benchmark Evidence Index در `b6d15bd` و Roadmap در `3311608` و اصلاح سربرگ Capability Matrix در `2138665` ثبت شد.
- به‌روزرسانی کد و مستندات Registry/UI در 2026-12-07: کد Capability Gate و مسیر مشترک Truss/CST/Q4/Q8/Rust در commitهای `3a70629e` تا `e5fb672e`؛ CI #2319 روی `a454eabc` موفق شد؛ Capability Matrix، Traceability، Qualification Register و این دفتر در commitهای `8fb11085`، `cb4d4cf2`، `606d9b44` و `c4252416` همگام شدند.
- اصلاح تکمیلی اسناد Rust در commit `80bfb75a`: تمایز «ثبت experimental در Registry مشترک» از «production qualification» در دفتر Rust، ممیزی WASM، سیاست scope، محدودیت‌ها، roadmap و قرارداد v1 روشن شد.
- هنگام کنترل نهایی، فهرست شاخه‌ها همچنان فقط `main` را نشان می‌داد.
- Deployment Production روی commit `0c0ddbc` در 2026-12-07 با وضعیت `READY` و Vercel status check برابر `success` تأیید شد؛ smoke test دستی مرورگر و offline shell نیز موفق بود. E2E خودکار جامع، آزمون واقعی iOS/Safari و پوشش کامل capability هنوز باز هستند.

## 9. ادامهٔ Stage 2 — fallback محدود و صریح برای Q4 PCG

**تاریخ:** 2026-12-07 تا 2026-12-08

- commit `5deffe12`: fallback خودکار IC(0)-PCG → Jacobi-PCG → sparse-direct Cholesky اضافه شد.
- commit `88ca0460`: دو تست رفتار fallback خودکار و حفظ انتخاب صریح PCG افزوده شد.
- CI Run #2326 روی `88ca0460` موفق شد: 110 فایل تست، 774 تست پاس، 9 تست skip، typecheck و production build موفق.
- بررسی حافظه نشان داد سقف مستقیم صریح 2000 DOF آزاد نباید عیناً برای fallback خودکار TypeScript Map-based استفاده شود.
- commit `8b8ca638` سقف fallback خودکار را به 512 DOF آزاد محدود کرد؛ سقف 2000 فقط برای انتخاب صریح sparse-direct باقی ماند.
- commit `0e679a9d` تست مربوط به رد fallback خودکار بالاتر از 512 DOF آزاد را اضافه کرد.
- CI Run `47948750283` روی همین commit موفق شد: TypeScript validation و production bundle موفق؛ 110 فایل تست پاس، 775 تست پاس و 9 تست skip.
- در نتیجه، تست جدید سقف 512 DOF نیز در اجرای کامل CI روی `0e679a9d` اجرا شده و موفق است.

## 10. بررسی Actions و محدودسازی حافظهٔ fallback خودکار Q4

**تاریخ:** 2026-12-08

### شواهد CI روی commit قبلی

- CI Run `2326`، commit `88ca0460978c735b39d99cdacf6c7dd2b1670507`: موفق.
- TypeScript validation: موفق.
- Unit/integration: **110 فایل موفق، 774 تست موفق، 9 تست skip**.
- Production bundle: موفق؛ حجم JS اصلی `598.92 kB` (gzip `170.53 kB`) و هشدار Vite دربارهٔ chunk بزرگ‌تر از 500 kB ثبت شد. این هشدار شکست build نیست، اما code-splitting باید در backlog بهینه‌سازی محصول بماند.
- SuiteSparse AMD native + WASM Run: موفق؛ ساخت native/WASM، integration evidence و اجرای واقعی WASM در Chromium module Worker موفق.
- Artifact: `16098895078`، نام `suitesparse-amd-3.3.4-wasm-88ca0460978c735b39d99cdacf6c7dd2b1670507`، digest برابر `sha256:a45819e32aab98b88e0b6fa1cd2582542800f0a078317a861f348f6d16a4793b`، انقضا 2027-03-07.

### اصلاح تکمیلی در commitهای جاری

بازبینی مسیر fallback نشان داد که preflight قبلی حافظهٔ PCG را کنترل می‌کرد، ولی fallback احتمالی به Cholesky مبتنی بر Mapهای TypeScript می‌تواند fill-in بیشتری مصرف کند. برای جلوگیری از تبدیل سقف ۲۰۰۰ DOF حل‌گر مستقیم به fallback خودکار پرریسک:

- سقف حل مستقیم صریح همچنان ۲۰۰۰ DOF آزاد است.
- سقف fallback خودکار به **۵۱۲ DOF آزاد** محدود شد؛ این یک guard محافظه‌کارانه برای مسیر Map-based است، نه ادعای حد دقیق مصرف RAM.
- در صورت عبور از این سقف، مسیر خودکار خطای روشن می‌دهد و از تخصیص fallback بزرگ خودداری می‌کند.
- تست هدفمند برای Q4 با ۷۲۲ DOF آزاد اضافه شد تا این محدودیت را بررسی کند.

کد: `8b8ca63841c2378e535e7ae6aca1d7db2650180c`  
تست: `0e679a9dba476d88961cd5a5df973b39a17729dc`

### وضعیت اجرای نسخهٔ جدید

در زمان ثبت این یادداشت، CI روی `0e679a9d` در حال اجرا بود؛ TypeScript validation پاس شده و مرحلهٔ Unit/Integration در حال اجرا بود. نتیجهٔ نهایی این commit هنوز ثبت نشده است. اجرای CI قبلی روی `8b8ca638` به علت concurrency با push بعدی لغو شده و مبنای تأیید نیست.

### ادامهٔ Stage 2

پس از نتیجهٔ CI جاری، ماتریس سازگاری حل‌گرها باید به‌صورت صریح و قابل‌آزمون تکمیل شود: خانوادهٔ المان × کلاس ماتریس × الگوریتم × ordering × محدودیت DOF/RAM. فعلاً Cholesky و PCG فقط برای دستگاه‌های SPD معتبرند؛ LU، MINRES و GMRES تا وقتی نیاز عددی و پیاده‌سازی/شواهد مستقل ندارند، به‌عنوان قابلیت موجود معرفی نمی‌شوند.


## 11. ماتریس سازگاری حل‌گرها و وضعیت فعلی Actions

- سند [ماتریس سازگاری الگوریتم/کلاس ماتریس (FA)](civil-solver-algorithm-compatibility-matrix-fa.md) در commit `7c50b4f3` ایجاد شد و در roadmap با commit `4be9cc9d` پیوند خورد.
- سند، پشتیبانی اجرایی موجود را از سیاست هدف Stage 2 جدا می‌کند؛ هنوز ادعا نمی‌شود تمام قواعد کلاس ماتریس در Solver Manager enforce شده‌اند.
- CI Run [47948750283](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47948750283) روی commit `0e679a9d` موفق: 110 فایل تست، 775 تست پاس، 9 تست skip؛ TypeScript validation و production bundle موفق.
- SuiteSparse AMD Run [47948750306](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47948750306) روی همان commit موفق: native/WASM build، integration evidence و اجرای واقعی WASM در Chromium module Worker.
- Artifact: `16117007591`، نام `suitesparse-amd-3.3.4-wasm-0e679a9dba476d88961cd5a5df973b39a17729dc`، digest `sha256:cac5feb4883718e6a0a8d991a2eb9241a41a0839de058083a7ebc6861319c39f`، انقضا 2027-03-07.
- Production bundle هشدار chunk بزرگ دارد: فایل اصلی JS برابر `598.92 kB` (gzip `170.53 kB`)؛ build موفق است و code-splitting به‌عنوان backlog عملکردی باقی می‌ماند.
- چند benchmark روی commit `8b8ca638` (Inglis adaptive، Inglis DOF budget، Q4 locking، Q4 PCG-vs-Cholesky و Cook membrane) موفق شدند؛ CI آن commit به علت push بعدی لغو شد، بنابراین این benchmarkها را نباید به‌جای CI کامل تلقی کرد.
- آخرین commit ثبت‌شده در `main`: `94e3ff7d8ea7f9fdd73d240276247643d5760e86`؛ کد اجرایی بررسی‌شده `0e679a9dba476d88961cd5a5df973b39a17729dc`. تنها شاخهٔ مخزن `main` است.


## 12. جداسازی برآورد حافظهٔ Q4 برای TypeScript و Rust

**تاریخ:** 2026-12-08  
**وضعیت:** کد و تست‌های هدفمند به main ارسال شده‌اند؛ CI نهایی در حال اجراست.

### علت اصلاح
- مسیر TypeScript Q4 sparse-direct از Map<number, number> برای ماتریس، ماتریس permuted، Schur-complement work و factor استفاده می‌کند.
- مسیر Rust/WASM از faer و ساختار حافظهٔ متفاوت استفاده می‌کند.
- استفاده از برآورد Rust برای پذیرش حافظهٔ مسیر TypeScript، تطابق کافی با backend واقعی نداشت؛ بنابراین برآورد مشترک کنار گذاشته شد.

### تغییرات
- q4-resource-budget.ts: الگوریتم جدید typescript-sparse-direct-llt و برآورد full-fill اختصاصی اضافه شد. تخمین، مثلث پایین کامل را برای fill بالقوه در نظر می‌گیرد و هزینهٔ Map-based workspace، ورودی sparse، MPC، مش و بردارها را جداگانه لحاظ می‌کند.
- solver-manager.ts: مسیر TypeScript Q4 sparse-direct و مسیر async مربوط به SuiteSparse AMD از برآورد TypeScript استفاده می‌کنند.
- rust-q4-wasm-adapter.ts: بدون تغییر؛ همچنان از برآورد مستقل faer/WASM استفاده می‌کند.
- سقف صریح 2,000 DOF آزاد و سقف fallback خودکار 512 DOF آزاد حفظ شده‌اند؛ محدودیت حافظه می‌تواند پیش از سقف DOF حل را متوقف کند.
- این تخمین یک admission heuristic محافظه‌کارانه است، نه اندازه‌گیری V8 heap و نه تضمین RAM واقعی دستگاه.

### Commitها و تست‌های افزوده‌شده
- 1294c24b: افزودن نوع الگوریتم و تخمین حافظهٔ TypeScript sparse-direct.
- 108fdd4c: اتصال Solver Manager به برآورد backend-specific.
- 56d8a35e: افزایش ضریب محافظه‌کارانهٔ fill workspace به 224 bytes برای هر ورودی بالقوهٔ factor.
- 1c1e47d5: تست برآورد full-fill و تفکیک آن از برآورد Rust.
- 37eb0330: تست رد حل Q4 پیش از assembly در صورت عبور تخمین Map workspace از بودجه.
- سند ماتریس سازگاری به‌روزرسانی شد: commit 8c6262cf.

### وضعیت Actions
- CI Run [47951773116](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47951773116)، commit 37eb0330: در زمان ثبت این بخش در حال اجرا؛ TypeScript validation موفق و Unit/Integration در حال اجرا.
- SuiteSparse AMD Run [47951773208](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47951773208)، همان commit: در حال اجرا؛ نصب Emscripten و مراحل بعدی pending.
- تا تکمیل این دو اجرا، تست‌های جدید را Tested/Passed اعلام نمی‌کنیم.

### گام بعد
1. نتیجهٔ CI را بررسی و در صورت شکست فقط خطای همین تغییر را اصلاح کن.
2. پس از موفقیت، همین برآورد و رفتار رد پیش از assembly را در benchmarkهای نمایندهٔ Q4 با اندازه‌های نزدیک سقف حافظه بررسی کن؛ این benchmark باید اندازه‌گیری process/Worker را از برآورد preflight جدا نگه دارد.
3. سپس به resource preflight مسیر CST برگرد؛ اکنون این مسیر همچنان از محدودیت DOF استفاده می‌کند و پیش‌برآورد حافظهٔ اختصاصی ندارد.
