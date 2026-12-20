# گزارش ممیزی تشخیصی مخزن Civil Engineering Solver

تاریخ ممیزی: ۲۰۲۶-۱۲-۲۰. این بررسی فقط خواندنی بود؛ هیچ build، test، typecheck، lint، benchmark یا نصب وابستگی اجرا نشد.

## 1. خلاصه مدیریتی

- **CONFIRMED — شدت متوسط:** در آغاز، branch برابر `main` و HEAD برابر `d286ce3108774e55446a2ff8cbaedc6b073828e6` بود. وضعیت Git تمیز نبود: سه تغییر از قبل staged و دو مسیر untracked دیده شد. شاهد: خروجی `git status --short` در بخش ۲.
- **CONFIRMED — شدت کم:** تغییر staged در `package-lock.json` فقط ترتیب دو dependency را عوض کرده و نسخه یا مجموعه‌ی dependencyها را تغییر نمی‌دهد؛ اثر قابل‌اثباتی بر نصب یا bundle از این diff دیده نمی‌شود.
- **CONFIRMED — شدت متوسط:** `dist/` موجود، ۴٬۴۴۰٬۱۳۸ بایت (۴٫۴۴ MB ده‌دهی؛ ۴٫۲۳ MiB دودویی) است. فایل اصلی JS برابر ۷۴۸٬۲۹۳ بایت است و مجموع چهار فایل `.js` برابر ۱٬۵۱۹٬۸۵۵ بایت. این اندازه فقط artifact موجود را توصیف می‌کند و baseline تاریخی در دسترس نیست.
- **CONFIRMED — شدت متوسط:** manifest فعلی تمام entryهای Vite را enumerate می‌کند، از جمله dynamic PDF chunk و worker assetهای `.mjs`; بنابراین install precache آن‌ها را از manifest می‌گیرد. قاعده‌ی runtime cache جداگانه `.mjs` را قبول نمی‌کند. وضعیت واقعی Cache Storage مرورگر قابل‌اثبات نیست.
- **CONFIRMED — شدت بالا:** Rust Q4 در Registry ثبت شده اما adapter آن را `experimental/opt-in` معرفی می‌کند؛ منابع، deadline و نتیجه بررسی می‌شوند. JSON contract در Rust camelCase و deny-unknown-fields دارد و آزمون‌های قرارداد برای انتقال بارهای edge/body در سورس موجودند.
- **UNVERIFIED — شدت متوسط:** ادعاهای CI تاریخی در اسناد محلی‌اند و این ممیزی هیچ workflow را اجرا یا GitHub را query نکرد. گزارش CI تازه‌ی staged به SHA دیگری اشاره می‌کند و نمی‌توان آن را شاهد CI برای HEAD فعلی دانست.

## 2. وضعیت دقیق Git و commit

**CONFIRMED — شدت متوسط**

- مسیر: ریشه‌ی مخزن، `/workspaces/-Civil-Engineering-Solver`.
- branch: `main` (tracking: `origin/main`).
- HEAD: `d286ce3108774e55446a2ff8cbaedc6b073828e6`.
- آخرین commit: `2026-12-18T04:05:41+03:30`, پیام `Test freehand stroke sample validation`.
- خروجی کامل اولیه‌ی `git status --short`:

```text
A  CI_AUDIT_REPORT_2026.md
M  package-lock.json
A  tsconfig.app.tsbuildinfo
?? AUDIT_TASK.md
?? javad/
```

- خلاصه: سه مورد staged (دو مورد افزوده‌شده و یک ویرایش)، هیچ unstaged tracked change در snapshot اولیه، دو مسیر untracked. در نتیجه working tree clean نبود. `javad/` یک directory untracked بود و `check.md` در آن وجود داشت.
- **NOT FOUND — شدت کم:** فایل نام‌برده‌شده در دستور کار `javad/CODEX_DIAGNOSTIC_TASK.md` در workspace نبود؛ `javad/check.md` حاوی متن دستور ممیزی بود و مبنای این بررسی قرار گرفت.

## 3. فهرست فایل‌ها و حجم آن‌ها

فهرست زیر فایل‌های Markdown، TXT و JSON مرتبط در ریشه و زیرشاخه‌های مستقیم/مهم را از فایل‌سیستم موجود نشان می‌دهد. وضعیت tracking در ستون آخر بر اساس Git snapshot؛ `tracked` یعنی در HEAD، `staged add`/`staged mod` یعنی تغییر index موجود، و `untracked` یعنی خارج از index. برای جلوگیری از تکرار فهرست کامل منابع داده، همه‌ی اسناد Markdown در `docs/` در ردیف تجمیعی آمده‌اند؛ حجم‌های بزرگ و نام‌های مهم جدا مشخص شده‌اند.

| مسیر | اندازه (بایت) | وضعیت |
|---|---:|---|
| `AUDIT_TASK.md` | 993 | untracked |
| `CI_AUDIT_REPORT_2026.md` | 15,312 | staged add |
| `CODEX_CIVIL_REPAIR_ROADMAP_FA.md` | 26,207 | tracked |
| `PRODUCT_ROADMAP.md` | 8,430 | tracked |
| `PROJECT_STATE.md` | 258,551 | tracked |
| `README.md` | 1,388 | tracked |
| `SECURITY.md` | 1,599 | tracked |
| `package.json` | 915 | tracked |
| `package-lock.json` | 59,728 | staged mod |
| `tsconfig.json` | 58 | tracked |
| `tsconfig.app.json` | 434 | tracked |
| `vercel.json` | 735 | tracked |
| `dist/manifest.json` | 1,557 | tracked |
| `docs/*.md` | 70+ سند؛ از 3,168 تا 94,602 بایت | tracked |
| `javad/check.md` | 12,557 | untracked |
| `javad/DIAGNOSTIC_REPORT.md` | در پایان ثبت می‌شود | این گزارش |
| `tsconfig.app.tsbuildinfo` | 15,398 | staged add، در HEAD tracked نیست |
| `rust/wasm-q4-prototype/README.md`، `Cargo.toml` و `Cargo.lock` | موجود؛ بدون تغییر | tracked |
| فایل‌های manifest در `public/` | `manifest.webmanifest` 374 بایت؛ `icon.svg` 518 بایت | tracked |

در جستجوی فایل‌های عمق دو، TXT مستقلی پیدا نشد. ریشه شامل چند گزارش/roadmap تکرارشونده با موضوع audit، remediation و وضعیت پروژه است، اما نام‌های متفاوت یا اندازه‌ی زیاد به‌تنهایی duplicate یا خطا را ثابت نمی‌کنند. `PROJECT_STATE.md` و چند سند جامع `docs/` بزرگ‌اند اما خارج از bundle runtime هستند.

## 4. بررسی تغییرات Staged و Unstaged

| مسیر | وضعیت و اندازه | خلاصه diff / نوع | اثر برنامه و منشأ |
|---|---|---|---|
| `CI_AUDIT_REPORT_2026.md` | staged add، 15,312 B | 100 خط گزارش Markdown؛ محتوای شامل ادعای CI برای SHA `5751c149…` | وارد bundle نمی‌شود. محتوای فعلی قابل‌مشاهده است؛ منشأ نویسنده از Git قابل تعیین نیست. گزارش ادعا می‌کند 833 تست pass/11 skip و workflowهای خاص pass، ولی این‌ها شاهد محلی گزارش‌اند نه اجرای این ممیزی. |
| `package-lock.json` | staged mod، 59,728 B | diff کامل: در root dependencies `pdfjs-dist` جابه‌جا شده و `vite` جابه‌جا شده؛ هیچ dependency/version add/remove/update در diff نیست | فایل نصب dependency است؛ همین diff صرفاً reorder است و dependency graph/size را تغییر نمی‌دهد. |
| `tsconfig.app.tsbuildinfo` | staged add، 15,398 B | یک خط JSON TypeScript incremental metadata | metadata تولیدی typecheck/build است، نه runtime؛ در HEAD tracked نیست. هیچ history از فایل در HEAD وجود ندارد. |
| `AUDIT_TASK.md` | untracked، 993 B | سند task؛ untracked و بدون diff نسبت به HEAD | runtime اثر ندارد. Git history ندارد؛ overwritingهای قبلی قابل اثبات/بازیابی نیستند. |
| `javad/check.md` | untracked، 12,557 B | متن دستور ممیزی | runtime اثر ندارد؛ Git history ندارد. |

`package.json` dependencyهای root را با lockfile جدید از نظر نام و نسخه‌ی مستقیم همسان نشان می‌دهد: `@vitejs/plugin-react 6.3.0`, `lucide-react 1.84.0`, React/DOM `19.3.1`, Vite `8.4.0`, PDF.js `6.5.438`. این فقط سازگاری اعلامی ریشه را نشان می‌دهد، نه صحت کامل lockfile با npm resolver (بدون نصب/اعتبارسنجی اجراشده). `tsconfig.app.tsbuildinfo` در `.git` تاریخچه ندارد چون در HEAD نبود.

## 5. تحلیل اختلاف حجم برنامه

**CONFIRMED — شدت متوسط:** فایل‌های Markdown از جمله `AUDIT_TASK.md`، `check.md` و این گزارش مستقیماً به graph ورودی Vite اضافه نشده‌اند؛ با فایل‌های موجود، edit کردن مکرر آن‌ها نمی‌تواند علت مستقیم افزایش JS bundle باشد. اثر غیرمستقیم فقط در صورت تغییر اسکریپت/کد build یا مصرف محتوا توسط برنامه ممکن است؛ چنین رابطه‌ای در اینجا مشاهده نشد.

**CONFIRMED — شدت کم:** تغییر lockfile حاضر فقط ترتیب کلیدها را تغییر می‌دهد. در حالت کلی تغییر نسخه/درخت dependency می‌تواند خروجی را عوض کند، ولی diff کنونی شاهد آن نیست. `tsconfig.app.tsbuildinfo` metadata کامپایل است و runtime وارد نمی‌شود؛ ممکن است رفتار incremental compiler را تحت‌تأثیر بگذارد، اما شاهدی از اثر بر خروجی فعلی نداریم.

**UNVERIFIED — شدت متوسط:** artifactهای `dist/` ممکن است اندازه‌ی دو گزارش را متفاوت نشان دهند اگر آن‌ها از commit/buildهای متفاوت یا از معیارهای متفاوت باشند. بدون artifact تاریخی و دستور اندازه‌گیری قبلی نمی‌توان اختلاف قبلی را بازسازی کرد. هیچ مقایسه‌ی before/after معتبر یا gzip انجام نشد.

## 6. تفکیک حجم Bundle، Assets و dist

اندازه‌ی خام از فایل‌های موجود؛ KB/MB ده‌دهی (`1 KB=1000 B`, `1 MB=1,000,000 B`).

| دسته | مسیر | بایت | KB | MB |
|---|---|---:|---:|---:|
| Main JS entry | `dist/assets/index-kF8avObg.js` | 748,293 | 748.293 | 0.748 |
| JS کل (۴ فایل `.js`) | entry + `pdf-BtDmaPWW.js` + `solver.worker-XT_Q775M.js` + `rust-q4-wasm.worker-Ebus5KWE.js` | 1,519,855 | 1,519.855 | 1.520 |
| PDF dynamic JS | `dist/assets/pdf-BtDmaPWW.js` | 500,135 | 500.135 | 0.500 |
| Solver worker | `dist/assets/solver.worker-XT_Q775M.js` | 270,167 | 270.167 | 0.270 |
| Rust Q4 worker JS | `dist/assets/rust-q4-wasm.worker-Ebus5KWE.js` | 1,260 | 1.260 | 0.001 |
| CSS | `dist/assets/index-sHFpRCZF.css` | 54,020 | 54.020 | 0.054 |
| PDF renderer module | `dist/assets/pdf.renderer-CZr4fmgn.mjs` | 424,215 | 424.215 | 0.424 |
| PDF worker module | `dist/assets/pdf.worker-BFJULut3.mjs` | 2,436,164 | 2,436.164 | 2.436 |
| Rust WASM binary | در `dist/` فعلی فایل `.wasm` نیست | — | — | — |
| کل `dist/` | 11 فایل | 4,440,138 | 4,440.138 | 4.440 |

جمع تمام JavaScript به‌علاوه‌ی `.mjs`ها 4,380,234 بایت است؛ PDF-related سه فایل `pdf*.js/.mjs` مجموعاً 3,360,514 بایت. manifest Vite موجود `dist/manifest.json` است؛ source map و گزارش bundle جداگانه‌ای در فهرست artifact مشاهده نشد. gzip محاسبه نشد تا خروجی جانبی/فایل جدید ساخته نشود. PWA precache source set از manifest در زمان نصب محاسبه می‌شود؛ اندازه‌ی خام همان assetهای فهرست‌شده (با overlapهای احتمالی) معادل storage واقعی نیست. فضای نصب مرورگر قابل اندازه‌گیری از repo نیست.

## 7. بررسی PDF.js و Workerها

**CONFIRMED — شدت متوسط:** `src/input/pdfjs-runtime.ts:1-3, 37-44` و `src/input/pdfjs-loader.ts:1-2, 57+` به‌صورت dynamic import PDF.js و URLهای worker اشاره می‌کنند. Manifest نشان می‌دهد PDF.js renderer و worker به‌صورت `.mjs` asset جداگانه خارج می‌شوند؛ فایل‌های پرحجم PDF فعلی همان worker `2,436,164 B`, renderer `424,215 B` و dynamic JS `500,135 B` هستند. این‌ها برترین عوامل اندازه‌ی artifact موجودند؛ انتساب به PDF.js با نام و مسیر manifest پشتیبانی می‌شود.

**CONFIRMED — شدت کم:** `package.json` وابستگی `pdfjs-dist` دارد؛ هیچ HEIC dependency در `package.json` دیده نشد. نبود dependency به معنی نبود همه‌ی مسیرهای decode دستی نیست، اما ارجاع HEIC موردی در ورودی bundle شناسایی نشد.

## 8. بررسی PWA و Service Worker

**CONFIRMED — شدت متوسط:** `public/sw.js:1-18` fetch می‌کند `manifest.json`, سپس `entry.file`، همه‌ی `css` و `assets` را از تمام entryهای manifest جمع می‌کند. چون تمام entryها پیمایش می‌شوند، static و dynamic Vite entries هر دو وارد فهرست می‌شوند؛ `dist/manifest.json` entry اصلی PDF را در `dynamicImports` دارد، و assetهای PDF worker/renderer و solver worker تحت `assets` هستند. این روش وابسته به manifest کامل build است.

**CONFIRMED — شدت متوسط:** `public/sw.js:60-62` runtime allowlist پسوندهای js/css/font/image را می‌پذیرد و `.mjs` را شامل نمی‌کند. اما در build حاضر PDF `.mjs`ها در precache manifest هستند؛ بنابراین رد runtime caching به‌تنهایی دلیل عدم دسترسی offline برای این build نیست. نصب precache با `cache.addAll` روی همه‌ی فهرست اجرا می‌شود. تفاوت مهم: فایل‌هایی که precache شده‌اند offline قابل دسترس‌اند؛ فایل‌های runtime asset که فقط قبلاً fetch شده‌اند، اگر از allowlist بیرون باشند تضمین cache ندارند.

**CONFIRMED — شدت کم:** cache name `civil-shell-v5` است؛ `activate` cacheهای قدیمی با prefix `civil-shell-` را حذف می‌کند (`public/sw.js:27-33`). Navigation شبکه‌اول است و در قطع شبکه cache `/` fallback می‌شود (`40-53`). نصب و activation واقعی یا Cache Storage مرورگر در این ممیزی مشاهده نشده است.

## 9. بررسی Rust/WASM و قرارداد بارها

**CONFIRMED — شدت متوسط:** در `rust/wasm-q4-prototype/src/contract.rs` (حدود خطوط 24-164) مدل‌های contract از Serde `rename_all = "camelCase"` و در چند struct `deny_unknown_fields` استفاده می‌کنند؛ `edge_tractions` و `body_forces` در Rust به نام JSONهای `edgeTractions` و `bodyForces` نگاشت می‌شوند. آزمون‌های همان فایل (حدود 767-887) JSON با همین نام‌ها را deserialize کرده و اثر فیزیکی load را بررسی می‌کنند؛ همچنین snake_case/misspelled را رد می‌کنند. `smoke-worker.cjs` نیز درخواست‌های camelCase برای هر دو load می‌سازد. ریسک گزارش‌شده‌ی عدم تطبیق نام در کد فعلی تأیید نشد.

**CONFIRMED — شدت متوسط:** Rust قرارداد و تست‌های انتقال بار edge/body دارد. `src/fem/rust-q4-wasm.ts` envelopeها، شناسه‌ها، آرایه‌های displacement/reaction و تعداد/مقادیر Gauss point را validate می‌کند؛ شاخه‌ی نتایج خطا/لغو/resource-limit نیز کنترل می‌شود. این بررسی ایستا است و آزمون‌ها اجرا نشدند.

**CONFIRMED — شدت بالا:** Registry در `src/fem/solver-orchestrator.ts:248-252` adapter Rust را با priority 200 ثبت می‌کند؛ خود `src/fem/rust-q4-wasm-adapter.ts` آن را experimental/opt-in معرفی می‌کند. Rust LLT مخصوص SPD است؛ مسیر sparse LU جدا و صریح با matrix class نامعلوم وجود دارد. خطا/failure و resource limits رد می‌شوند، ولی fallback خودکار به solver دیگر را نباید از وجود registry نتیجه گرفت.

**CONFIRMED — شدت متوسط:** Bridge از سقف DOF و memory preflight استفاده می‌کند؛ حداکثر working set و WASM linear memory در بررسی نتیجه اعمال می‌شود. deadline زمان صف را نیز دربر می‌گیرد و در timeout Worker خاتمه می‌یابد؛ لغو مشارکتی درون factorization تضمین نشده و terminate Worker توقف سخت است. این محدودیت در README prototype ثبت است.

## 10. وضعیت FEM و شواهد اعتبارسنجی

**CONFIRMED — شدت متوسط:** کد و اسناد تست برای Q4/CST MMS، patch، بارگذاری، تعادل، قیود MPC/hanging-node، sparse solver، Kirsch، Inglis، L-shape، CalculiX و EAS5 موجودند. وجود fixture/test یا گزارش نتیجه‌ی موردی به‌تنهایی اعتبارسنجی تجربی یا qualification همه‌ی دامنه‌ها را ثابت نمی‌کند. `docs/civil-requirements-test-traceability.md` و `docs/known-limitations.md` دامنه‌های partial/gap را فهرست می‌کنند.

**HISTORICAL — شدت متوسط:** اسناد qualification محلی شامل نتایج مستقل/محدود برای Rust-Q4 cross-engine، MMS و browser preview هستند، ولی بخشی از شواهد به SHA/workflowهای قدیمی تعلق دارند. نتیجه را باید به همان مورد آزموده‌شده محدود کرد.

**UNVERIFIED — شدت متوسط:** عمومی بودن بارها، MPC غیرهمگن، تشخیص تمام rigid-body modes، هندسه‌ی CAD/curved، همه‌ی Q8/Q9/EAS، موبایل واقعی، iPhone Safari و end-to-end offline solve با این ممیزی ایستا تأیید نمی‌شود. این‌ها در اسناد roadmap/limitations مطرح‌اند؛ برای وضعیت دقیق هر معیار باید سند پذیرش و اجرای مرتبط بررسی شود.

## 11. وضعیت CI و آزمون‌های تاریخی

**CONFIRMED — شدت متوسط:** `.github/workflows/` شامل workflow عمومی و workflowهای تخصصی evidence است. فایل staged `CI_AUDIT_REPORT_2026.md` گزارش می‌دهد که runهای `48681284771` و `48681284776` مربوط به SHA `5751c149…` موفق بودند و 11 تست در CI معمول skip شدند. چون HEAD ممیزی `d286ce3…` است، این گزارش، حتی اگر دقیق باشد، شاهد دقیق-commit برای HEAD نیست. هیچ CI اجرا نشد.

**HISTORICAL — شدت متوسط:** گزارش‌های محلی به شکست hanging-node self-reference در commit `e4865a7` و run `46293855143` اشاره دارند. این ممیزی run را از GitHub تأیید نکرد و این مورد را failure فعلی نمی‌نامد. شواهد فعلی باید از تست/workflow روی SHA کنونی یا history دقیق استخراج شود.

**UNVERIFIED — شدت متوسط:** ادعاهای MMS برای Q4/CST، Inglis/Kirsch/L-shape، CalculiX، EAS5، dense/sparse و mobile/offline باید با commit، workflow run و artifact مشخص تطبیق داده شوند. test pass فقط رفتار fixture تعریف‌شده را نشان می‌دهد و به‌تنهایی اعتبار مهندسی عمومی نیست.

## 12. مشکلات تأییدشده فعلی

| وضعیت | مسیر/شاهد | اثر | شدت | اقدام بعدی |
|---|---|---|---|---|
| CONFIRMED | `public/sw.js:60-62` پسوند `.mjs` در runtime cache allowlist نیست؛ ولی manifest فعلی آن را precache می‌کند | asset جدید `.mjs` که در manifest assets وارد نشود، از runtime fallback cache نمی‌شود | متوسط | هنگام تغییر output PDF/Vite، manifest و اجرای offline را جداگانه بررسی کنید |
| CONFIRMED | HEAD با سه staged change و untracked inputs | گزارش یا عملیات commit معمولی می‌تواند ناخواسته همراه تغییرات دیگر منتشر شود | متوسط | پیش از انتشار، commit محتویات را به یک مسیر محدود و diff نهایی را بررسی کنید |
| CONFIRMED | Rust experimental/opt-in و LLT محدود به SPD | پوشش عمومی solver و production qualification محدود است | بالا | وضعیت qualification را پیش از تغییر انتخاب/پیش‌فرض بازبینی کنید |

## 13. مشکلات تاریخی یا تأییدنشده

- **HISTORICAL:** شکست hanging-node self-reference در `e4865a7`/`46293855143` طبق اسناد؛ وضعیت جاری اثبات نشده.
- **HISTORICAL:** بعضی نتایج WASM و FEM در اسناد به runها و SHAهای قدیمی وابسته‌اند.
- **UNVERIFIED:** نبود PDF `.mjs` در browser cache واقعی؛ کد نشان می‌دهد manifest precache فعلی آن را فهرست می‌کند، اما browser state در دسترس نیست.
- **UNVERIFIED:** افزایش قبلی bundle و علت آن؛ هیچ baseline عددی/آرتیفکت قبلی در این snapshot ارائه نشده است.
- **NOT FOUND:** تغییر نسخه‌ی dependency در diff lockfile حاضر.
- **NOT FOUND:** فایل WASM باینری در `dist/` موجود.

## 14. علت‌های احتمالی اختلاف حجم

1. **ثابت‌شده برای artifact فعلی:** سه فایل PDF.js مجموعاً 3,360,514 B و worker solver برابر 270,167 B هستند؛ نام‌های manifest/source پشتیبانی می‌کنند که این assetها عوامل حجمی اصلی‌اند.
2. **ممکن، نه ثابت:** build artifact/commit متفاوت، و تفاوت raw/gzip, JS-only/whole-dist, یا شامل‌کردن workerها می‌تواند اعداد گزارش‌شده را عوض کند.
3. **ردشده برای تغییر فعلی:** edit کردن `AUDIT_TASK.md` یا اسناد `javad/` علت مستقیم bundle نیست؛ در graph Vite وارد نیستند.
4. **ردشده برای diff فعلی:** جابه‌جایی ترتیب `vite` و `pdfjs-dist` در lockfile dependency graph را عوض نکرده است.
5. **ردشده به‌عنوان runtime علت مستقیم:** `tsconfig.app.tsbuildinfo` فایل metadata است و در dist manifest نیست.

## 15. محدودیت‌های این ممیزی

این گزارش بر snapshot فایل‌سیستم و Git محلی تکیه دارد. شبکه/GitHub، browser Cache Storage، نصب واقعی، خروجی تاریخی build، gzip size و اجرای test/CI بررسی نشدند. نام task file داده‌شده موجود نبود و `javad/check.md` خوانده شد. هیچ ادعای runtime یا اعتبارسنجی گسترده از روی تست تعریف‌شده به‌تنهایی استنتاج نشده است.

## 16. پیشنهادهای اصلاحی اولویت‌بندی‌شده

1. **بالا:** تغییرات staged پیشین را از هر انتشار این گزارش جدا نگه دارید؛ قبل از publish، فهرست فایل‌های commit را بررسی کنید.
2. **متوسط:** اندازه‌گیری bundle را در build تکرارپذیرِ جداگانه با SHA، معیار raw/gzip و مجموع assetها ثبت کنید؛ این ممیزی عمداً build اجرا نکرد.
3. **متوسط:** اگر `.mjs`های جدیدی در manifest precache نمی‌شوند، سیاست runtime cache و offline تست را بررسی کنید.
4. **متوسط:** ادعاهای CI و FEM را به commit/run/artifact دقیق متصل کنید؛ CI معمولی را معادل qualification نگیرید.
5. **کم:** برای هر تغییر احتمالی در سیاست Rust production، دروازه‌ی qualification، solver class و محدوده‌ی resource را جداگانه ارزیابی کنید.

### تصمیم نهایی

- **حفظ شود:** staged و untracked تغییرات اولیه بدون دستکاری؛ manifest/build evidence موجود؛ محدودیت opt-in و قیدهای qualification Rust/WASM.
- **نیازمند بررسی بیشتر:** baselineهای قبلی bundle، runهای CI روی HEAD دقیق، وضعیت runtime Cache Storage و پذیرش واقعی mobile/offline.
- **فعلاً تغییر نکند:** source، config، lockfile، `tsconfig.app.tsbuildinfo`، service worker و الگوریتم‌های FEM.
- **نیازمند تأیید صریح پیش از تغییر کد:** هر تغییر solver/فرمول‌بندی، cache/offline policy، dependency/version، سقف منابع، Registry/default و CI qualification.

### بررسی ایمنی نهایی

در زمان ساخت این گزارش هیچ test/build/install/typecheck/lint/benchmark اجرا نشد. هیچ فایل برنامه یا config عمداً ویرایش نشد و فایل دیگری جز این گزارش توسط کار ممیزی ساخته/ویرایش نشد. snapshot اولیه‌ی Git بالا شامل تغییرات staged/untracked قبلی است؛ ممیزی آن‌ها را stage/unstage/commit/push نکرد.
