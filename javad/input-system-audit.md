# ممیزی سیستم ورودی موجود

**تاریخ ممیزی:** ۲۰۲۶-۱۲-۲۲  
**مخزن/شاخه:** `/workspaces/-Civil-Engineering-Solver` / `main`  
**مبنای بررسی:** کد و آزمون‌های موجود در working tree در زمان ممیزی. آزمون، build، نصب یا قالب‌بندی اجرا نشد؛ وضعیت «آزمون دارد» به معنی مشاهدهٔ فایل آزمون است، نه اجرای آن در این ممیزی.

## ۱. خلاصهٔ اجرایی

سامانه در حال حاضر دو مسیر متمایز دارد:

1. فرم‌ها و نمای مدل در ورک‌اسپیس‌های حل‌گر، دادهٔ مهندسی نوع‌دار می‌سازند و به مسیر حل همان خانواده متصل‌اند. صفحهٔ اصلی نمونهٔ خرپای ۲بعدی دارد و ورک‌اسپیس‌های جداگانهٔ CST و Q4 نیز وجود دارند. مدل خرپا شامل گره، عضو، بار گره‌ای و تکیه‌گاه است و قراردادهای پیوستهٔ CST/Q4 مواد، المان‌ها، قیود جابه‌جایی و بارهای اضافی المانی را نیز تعریف می‌کنند.
2. `InputWorkspace` یک بوم آزاد برای ترسیم، نوشتن، نمادگذاری و نگهداری فایل/سند است. این ورودی فعلاً به `Model` یا قراردادهای CST/Q4 تبدیل نمی‌شود. سند بوم مختصات منطقی دارد، نه متر یا مختصات FEM؛ نماد تکیه‌گاه و بار نیز صرفاً annotation است.

در نتیجه، «ورودی حرفه‌ای» به‌عنوان فرم مهندسی محدود، همین حالا در ورک‌اسپیس‌های حل‌گر بخشی از محصول است؛ اما یک فضای ورودی یکپارچه که متن/اسکیس/فایل را به مدل مهندسی بازبینی‌پذیر تبدیل کند وجود ندارد. در traceability، تبدیل زبان طبیعی و تبدیل اسکیس به مدل هر دو Gap هستند [ردیابی نیازمندی‌ها](../docs/civil-requirements-test-traceability.md:36).

Recognition نیز عمدتاً قرارداد و لایهٔ ورود/بازبینی نتایج بیرونی است: provider مشخصی پیاده نشده و پنل نتایج JSON می‌گیرد؛ حتی فرضیهٔ تأییدشده هم مدل یا دادهٔ Solver تولید نمی‌کند. آزمون‌های متعدد برای schema، عملیات و ذخیرهٔ بوم دیده می‌شود، ولی آزمون‌های نرم‌افزاری به‌تنهایی اعتبار علمی مدل‌سازی یا صحت فیزیکی مسئلهٔ واقعی را اثبات نمی‌کنند.

## ۲. معماری ورودی موجود

### الف) دادهٔ مهندسی و حل‌گر

`src/domain/model.ts` مرجع نوع‌های مدل است. خرپای ۲بعدی دارای `nodes`, `members`, `loads`, `supports` است؛ قراردادهای CST و Q4 هم `materials`, `elements`, `supports` و بارهای گره‌ای را دارند. واحدهای مدل در توضیح نوع‌ها SI تعریف شده‌اند: مختصات متر، مدول پاسکال، سطح مقطع مترمربع و نیرو نیوتن [مدل دامنه](../src/domain/model.ts:1) [مدل خرپا](../src/domain/model.ts:8) [مدل CST](../src/domain/model.ts:54) [مدل Q4](../src/domain/model.ts:119).

ورک‌اسپیس اصلی `src/App.tsx` فرم/عملیات خرپا و اجرای حل در Worker را دارد؛ ورودی به `solveTrussWithContractInWorker` داده می‌شود [حل خرپا](../src/App.tsx:155). `PlaneStressWorkspace.tsx` و `PlaneStressQ4Workspace.tsx` رابط‌های مستقل دیگری با مدل‌های continuum و مسیر حل متناظر هستند. این‌ها هر کدام تجربهٔ ورودی خود را دارند؛ از کد بررسی‌شده نشانه‌ای از یک form builder یا لایهٔ مشترک ورودی میان آن‌ها و بوم آزاد دیده نشد.

### ب) بوم ورودی و مدارک

`src/input/InputWorkspace.tsx` رابط بوم و منطق تعامل، انتخاب ابزار، فایل‌ها، ذخیره و بازیابی را در خود جمع کرده است. ابزارهای قابل مشاهده قلم آزاد، خط، بیضی، فلش، نماد، پاک‌کن، متن، انتخاب و جابه‌جایی صفحه‌اند [ابزارها](../src/input/InputWorkspace.tsx:3012). فایل‌گزین از تصویر، PDF، HEIC و تعدادی فرمت اداری/متنی پشتیبانی می‌خواهد [ورودی فایل](../src/input/InputWorkspace.tsx:2999). این قابلیت‌ها «ساخت سند و شواهد» هستند، نه CAD/mesh یا ورودی مستقیم تحلیل.

Schema نسخهٔ ۱ صریحاً مختصات بوم را `logical-unit` و مبدأ را گوشهٔ بالا-چپ می‌داند؛ شکل‌های stroke/text/asset-placement/symbol را نگه می‌دارد و bytes فایل را جدا از سند ذخیره می‌کند [schema v1](../src/input/schema.ts:1) [نوع سند](../src/input/schema.ts:121). Schema v2 ترتیب لایه، گروه، ناحیهٔ منبع، روابط مکانی و provenance را اضافه می‌کند، اما کامنت و قرارداد آن تصریح می‌کنند که inference و نگاشت FEM انجام نمی‌شود [schema v2](../src/input/schema-v2.ts:1) [افزوده‌های v2](../src/input/schema-v2.ts:74).

### ج) تشخیص و زبان طبیعی

قرارداد recognition می‌تواند فرضیه‌هایی از جنس متن، عدد، فرمول، نقطه، خط، نماد، جدول و رابطه توصیف کند [نوع فرضیه](../src/input/recognition-schema.ts:13). این فقط قالب نتیجه و اتصال آن به شواهد است. در پنل، کاربر JSON را وارد می‌کند، اعتبارسنجی می‌شود و وضعیت فرضیه را بازبینی می‌کند؛ UI می‌گوید مدل مهندسی یا دادهٔ Solver ساخته نشده است [پنل بازبینی](../src/input/RecognitionReviewPanel.tsx:85). قرارداد provider صریحاً می‌گوید provider concrete اینجا پیاده نشده [مرز provider](../src/input/recognition-provider-contract.ts:129).

در محدودهٔ کد بررسی‌شده parser زبان طبیعیِ مسئله که جمله را به هندسه، مصالح، قیود و بار تبدیل کند پیدا نشد. پارس JSON برای فایل پروژه و نتیجهٔ recognition موجود است، اما نباید با فهم زبان طبیعی یا استخراج مدل مهندسی اشتباه شود. در سند نیازمندی‌ها MOD-08 و MOD-09 نیز بدون شواهد end-to-end علامت Gap هستند [MOD-08/09](../docs/civil-requirements-test-traceability.md:37).

## ۳. ماتریس قابلیت و وضعیت

معنای ستون‌ها: **برنامه‌ریزی‌شده** یعنی در مستندات/قرارداد به‌عنوان هدف یا قابلیت آینده مطرح است؛ **پیاده‌سازی‌شده** یعنی کد حاضر دارد؛ **آزمون‌دار** یعنی آزمون مرتبط در مخزن دیده شد (نه اینکه این ممیزی آن را اجرا کرده باشد)؛ **اعتبارسنجی‌شده** یعنی شواهد مستقل و متناسب با ادعای مهندسی وجود دارد. «محدود» دامنهٔ واقعی قابلیت را مشخص می‌کند.

| قابلیت | برنامه‌ریزی‌شده | پیاده‌سازی‌شده | آزمون‌دار | اعتبارسنجی‌شده | مشاهده |
|---|---|---|---|---|---|
| فرم/مدل خرپای ۲بعدی در صفحهٔ اصلی | بله، بخشی از محصول | بله، محدود به مدل خرپا | بله، آزمون‌های دامنه و adapter وجود دارند | برای ادعاهای محدود kernel شواهد عددی جداگانه وجود دارد؛ نه برای مدل واقعی دلخواه | گره/عضو/بار/تکیه‌گاه و حل Worker؛ حداکثر اندازهٔ dense در UI ذکر شده [App](../src/App.tsx:283) |
| فرم مدل CST و مواد/المان/بار/قید | بله | بله، در ورک‌اسپیس مستقل | بله، آزمون‌های solver/model موجودند | فقط benchmarkهای مشخص؛ انتخاب فیزیک و نمایندگی مسئله همچنان نیازمند مهندس است | مدل continuum مستقل از بوم input [model](../src/domain/model.ts:94) |
| فرم مدل Q4 و بار لبه/نیروی حجمی | بله | بله، در ورک‌اسپیس مستقل | بله، آزمون‌های Q4 موجودند | برای benchmarkهای مشخص؛ نه تأیید عمومی همهٔ مدل‌ها | نوع‌های Q4 و بارهای المانی [model](../src/domain/model.ts:119) |
| بوم آزاد، رسم، متن، نمادگذاری و انتخاب | بله | بله | بله: `src/input/stroke-render.test.ts`, `stroke-eraser.test.ts`, `viewport.test.ts`, `canvas-sizing.test.ts` و آزمون‌های دیگر | اعتبار تعامل نرم‌افزاری؛ محتوای رسم تفسیر مهندسی نشده | نمادهای تکیه‌گاه/بار معنای solver ندارند [schema](../src/input/schema.ts:81) |
| جدول دادهٔ مهندسی قابل‌ویرایش و فرم واحدمحور مشترک | بله/نیاز محصولی | جزئی و پراکنده در ورک‌اسپیس‌ها؛ جدول canonical مشترک دیده نشد | آزمون‌های مدل/solver، نه پوشش جامع UI مشترک | محدود به مدل‌های نوع‌دار و قراردادهای واحد | پروژه‌ها فقط SI قبول می‌کنند [project parser](../src/project.ts:314) |
| اعتبارسنجی ساختاری پروژه | بله | بله، برای schemaهای شناخته‌شده | بله: `src/project.test.ts` | اعتبارسنجی ساختاری؛ نه کفایت علمی/فیزیکی تمام مدل‌ها | روابط ID، اعداد و هندسه در validatorها [validatorها](../src/project.ts:51) |
| زبان طبیعی به مدل قابل بازبینی | بله، در roadmap/نیازمندی | خیر | خیر، end-to-end ندارد | خیر | MOD-08 Gap [traceability](../docs/civil-requirements-test-traceability.md:37) |
| Recognition/OCR از تصویر، اسکیس یا PDF | بله، به‌عنوان مسیر/قرارداد توسعه | قرارداد، درخواست و واردکردن JSON فرضیه‌ها؛ provider واقعی و اجرای تشخیص حاضر نیست | بله، قراردادها و adapter آزمون دارند | خیر؛ confidence حتی صریحاً کالیبره‌نشده است [پنل](../src/input/RecognitionReviewPanel.tsx:144) | هیچ تبدیل خودکار به solver model وجود ندارد |
| تبدیل اسکیس به مدل مهندسی و mesh قابل ویرایش | بله | خیر | خیر end-to-end | خیر | MOD-09 Gap [traceability](../docs/civil-requirements-test-traceability.md:38) |
| واردکردن عکس/گرفتن عکس/پیوست PDF و فایل | بله | بله به‌عنوان asset و preview/region؛ محتوای PDF/تصویر به FEM تبدیل نمی‌شود | بله: image preview/PDF frame/media package آزمون دارند | صحت preview/storage برای حالات آزموده؛ نه دقت استخراج هندسه | file picker محدودیت نوع دارد [InputWorkspace](../src/input/InputWorkspace.tsx:2999) |
| ذخیره، بازکردن و export/import پروژهٔ مهندسی | بله | بله؛ CESPROJ نسخه‌های ۱ تا ۴، SI، IndexedDB و JSON | بله: `src/project.test.ts`, `src/project-storage.test.ts` | آزمون چرخهٔ نرم‌افزاری؛ ماتریس دستگاه/سهمیه/بازیابی سراسری کامل نیست | [schema و parse](../src/project.ts:5) [storage](../src/project-storage.ts:38) |
| ذخیره و بازیابی بوم ورودی و backup فایل‌های پیوست | بله | بله، IndexedDB و مسیر asset جداگانه؛ v1/v2 | بله: `src/input/storage.test.ts`, `storage-v2.test.ts`, `editor-persistence.test.ts` | محدود به رفتار آزموده؛ دوام بلندمدت و تفاوت مرورگرها ادعای تضمین‌شده نیست | نسخهٔ جاری مسیر ذخیرهٔ خود را دارد |
| اتصال مستقیم بوم/recognition به solver | بله به‌عنوان هدف سیستم؛ نیازمند تأیید انسانی | خیر | خیر end-to-end | خیر | گزارش پنل صریحاً عدم تولید solver data را اعلام می‌کند [RecognitionReviewPanel](../src/input/RecognitionReviewPanel.tsx:91) |
| import عمومی CAD/BIM (STEP/IGES/IFC/DXF و مانند آن) | نیاز محصولی ثبت شده | خیر | خیر عمومی | خیر | در traceability Gap است [MOD-07](../docs/civil-requirements-test-traceability.md:36) |

## ۴. فایل‌ها و وابستگی‌های مهم

| مسیر | نقش فعلی |
|---|---|
| `src/App.tsx` | ناوبری workspaceها، مدل خرپا، ذخیره/بازکردن پروژه و اجرای حل خرپا؛ `InputWorkspace` به‌شکل lazy وارد می‌شود [lazy loading](../src/App.tsx:12). |
| `src/input/InputWorkspace.tsx` | صفحهٔ بوم؛ هماهنگی ابزارها، assetها، persistence، backup، انتقال v1/v2 و UI. فایل بزرگ و چندمسئولیتی است. |
| `src/input/schema.ts`, `schema-v2.ts` | قراردادهای versioned بوم، نواحی منبع، گروه/رابطه/provenance و validation ساختاری. |
| `src/input/operations-v2.ts`, `v2-editor-actions.ts`, `editor-state.ts`, `first-v2-action.ts` | عملیات سند، reducer/history و انتقال اولین عملیات v2. مسیر پیچیده و جدا از مدل مهندسی است. |
| `src/input/storage.ts`, `editor-persistence.ts`, `recognition-storage.ts` | IndexedDB، asset persistence، revision checks، backup/save lifecycle و ذخیرهٔ recognition. |
| `src/input/recognition-schema.ts`, `recognition-provider-contract.ts`, `workspace-evidence-recognition-adapter.ts`, `recognition-session.ts`, `RecognitionReviewPanel.tsx` | قالب فرضیه، مرز provider، ساخت request از شواهد، اتصال نتیجه به revision و بازبینی دستی. provider اجرایی concrete وجود ندارد. |
| `src/input/PdfSourceRegionEditor.tsx`, `PdfAttachmentPreview.tsx`, `pdfjs-loader.ts`, `image-preview.ts`, `recognition-media-package.ts` | ناحیه‌گذاری/پیش‌نمایش PDF و مدیریت رسانه؛ این مسیر هندسه را به مدل FEM تبدیل نمی‌کند. |
| `src/domain/model.ts` | نوع‌های canonical مدل خرپا، CST، Q4، مواد، قیود و بارهای پشتیبانی‌شده. |
| `src/project.ts`, `src/project-storage.ts` | قرارداد CESPROJ، parser/validator و ذخیرهٔ محلی پروژهٔ مهندسی. |
| `src/fem/solver-contract.ts`, `solver-manager.ts`, `solver-client.ts`, `typescript-truss-solver-adapter.ts` | قرارداد و orchestration حل و adapter خرپا؛ ورودی باید مدل solver-compatible باشد. |
| `src/PlaneStressWorkspace.tsx`, `src/PlaneStressQ4Workspace.tsx`, `src/PlaneStressQ8Workspace.tsx` | رابط‌های تخصصی continuum؛ مسیرهای مستقل از بوم آزاد و با دامنهٔ الگوریتمی مشخص. |
| `docs/civil-input-system-requirements-fa.md`, `docs/INPUT_03_WORKSPACE_TO_EVIDENCE_MAPPING_2026-12-18.md`, `docs/input-02-data-contract-proposal-fa.md`, `docs/civil-requirements-test-traceability.md` | نیازمندی، نقشهٔ شواهد، پیشنهاد قرارداد و وضعیت traceability. اسناد پیشنهاد/نقشه را با قابلیت پیاده‌شده یکی نگیریم. |
| `src/input/*.test.ts`, `src/project.test.ts`, `src/project-storage.test.ts`, `src/fem/*test.ts` | آزمون قراردادهای ورودی/ذخیره و solver. وجود فایل تست در این ممیزی به معنی اجرای آن نیست. |

در فایل‌های موجود نماد/کامپوننتی به نام `TrussStudio` پیدا نشد. رابط خرپا در `App.tsx` قرار دارد؛ `InputWorkspace` نام صفحهٔ بوم آزاد است. این تمایز برای طراحی مجدد نام‌ها و مرز مسئولیت‌ها مهم است.

## ۵. موارد ناقص و شکاف‌ها

1. **اتصال مدخل‌های مختلف به یک مدل:** هیچ قرارداد ورودی مشترکی برای فرم، متن، sketch، PDF و solver model دیده نشد. Schema بوم عامدانه دادهٔ بصری نگه می‌دارد؛ data conversion لازم هنوز وجود ندارد.
2. **ویرایش مهندسی داخل InputWorkspace:** در بوم جدول node/element/material/support/load با IDهای مرجع و واحدهای مشخص موجود نیست. نمادها تنها اشکال بصری‌اند.
3. **Parsing زبان طبیعی:** parser برای عبارت‌هایی مانند ابعاد، جهت بار، نوع تکیه‌گاه یا ابهام واحدها پیاده نشده است. هیچ مدیریت ambiguity، missing value یا پیشنهاد قابل‌تأیید مدل end-to-end وجود ندارد.
4. **OCR/vision اجرایی:** قراردادها و واردکردن نتایج آماده‌اند، ولی اجرای provider و مسیر دریافت/ارسال payload توسط provider concrete موجود نیست. recognition خارجی هم باید با revision شواهد سازگار بماند.
5. **تبدیل نقشه/تصویر/PDF به هندسه:** ناحیهٔ منبع و provenance نگهداری می‌شوند، اما کالیبراسیون مقیاس، تعیین محور/دستگاه مختصات، snap/topology و استخراج شبکه به مدل solver انجام نمی‌شود.
6. **واحدها:** پروژه‌های موجود SI هستند و بوم logical units دارد. تبدیل واحد، نمایش واحددار ورودی و جلوگیری از خلط canvas-unit با متر در مرز تبدیل آینده باید صریح و آزمون‌پذیر باشد.
7. **پوشش خانوادهٔ حل‌گر:** CESPROJ در parser نسخه‌های خرپا، CST و Q4 را می‌پذیرد، اما این به معنای پشتیبانی تمام انواع FEM یا ورودی در یک ورک‌اسپیس نیست. Q8 نوع/solver مستقل دارد ولی در فهرست schemaهای CESPROJ فعلی این parser نیست.
8. **ذخیرهٔ پروژه در برابر سند ورودی:** دو قرارداد و مسیر persistence مجزا داریم (`CESPROJ` و `CIVIL_INPUT_WORKSPACE`). پیوند provenance میان آن‌ها باید بدون کپی‌کاری/از دست‌دادن منبع و با سیاست نسخه‌بندی طراحی شود.
9. **تجربهٔ فرم و اعتبارسنجی:** فرم‌های تخصصی در هر workspace رشد کرده‌اند؛ قواعد مقدار/هندسه ممکن است بین UI، پروژه و solver تکرار شوند. بررسی خط‌به‌خط نشان می‌دهد validatorهای `project.ts` family-specific هستند و نباید بی‌دلیل با validatorهای بوم یکی شوند.
10. **تضمین ذخیره و بازگردانی:** کد برای persistence پیشرفته است، ولی آزمون‌های واحد/شبیه‌سازی مرورگر جای بررسی quota، eviction، مجوز OPFS/IndexedDB و چرخهٔ دستگاه واقعی را نمی‌گیرند. اسناد traceability هم برخی از این پوشش‌ها را partial ثبت می‌کنند [MOD-03](../docs/civil-requirements-test-traceability.md:32).

## ۶. اجزای قابل‌بازیافت

- نوع‌های canonical مدل در `src/domain/model.ts` و قراردادهای project versioned در `src/project.ts` را مبنای مهندسی نگه دارید؛ مدل بوم را به جای آن به مدل solver تبدیل نکنید.
- validatorهای ساختاری و parser نسخه‌محور پروژه را از UI جدا نگه دارید. آن‌ها برای import، save و boundary check قابل استفاده‌اند.
- الگوی Worker و solver contract/adapter برای تبدیل نهایی مدل آماده مناسب است، مشروط به اینکه فقط مدل معتبر و تأییدشده به آن برسد.
- ابزارهای قلم/انتخاب/جابجایی، stroke rendering، eraser، viewport، sizing و keyboard/pointer behavior از بوم فعلی قابل حفظ‌اند.
- ذخیرهٔ revision-aware، مدیریت Blob و backup/restore در `src/input/storage.ts` و `editor-persistence.ts` را می‌توان برای حفظ شواهد و تاریخچه استفاده کرد.
- لایهٔ source-region، PDF preview، media package، provenance، recognition hypotheses، اتصال evidence و قفل revision برای ساخت workflow بازبینی منبع مفید است.
- تست‌های pure برای schema، operations، canvas math و storage semantics معماری خوبی برای افزودن آزمون قراردادهای conversion فراهم می‌کنند.

## ۷. ریسک‌ها و محدودیت‌های فنی

- **معنای کاذب:** اگر نماد ترسیمی «تکیه‌گاه مفصلی» مستقیماً support مهندسی فرض شود، خطر حل مدل اشتباه وجود دارد؛ annotation هندسه و قیود واقعی نیست.
- **دو منبع حقیقت:** نگهداری هم‌زمان یک مدل در JSON recognition، سند بوم، فرم workspace و project بدون mapping versioned، sync و provenance باعث drift می‌شود.
- **ابهام هندسی:** مختصات صفحه، تصویر، PDF و واحد فیزیکی دستگاه‌های مختصات متفاوت‌اند. تبدیل بدون calibration و ثبت transformation غیرقابل‌اعتماد است.
- **تکرار validation:** parser، UI و solver ممکن است قواعد متفاوتی اعمال کنند. مرز validation باید domain-level باشد و solver همچنان کنترل نهایی admissibility را انجام دهد.
- **دامنهٔ solver:** فرم ورودی نباید قابلیت‌هایی چون 3D، beam/shell، غیرخطی، contact یا فرمت CAD را القا کند؛ limitationهای علمی فعلی در [known limitations](../docs/known-limitations.md:27) آمده‌اند.
- **حجم و نگهداری کد:** `InputWorkspace.tsx` هم UI و هم منطق تعامل/ذخیره را در بر دارد؛ توسعهٔ بیشتر بدون شکستن به اجزای کوچک‌تر خطر regression و دشواری بازبینی را بالا می‌برد.
- **اعتبار recognition:** confidence فرضیه‌ها کالیبره نشده و نباید به‌عنوان احتمال صحت مهندسی عرضه شود [RecognitionReviewPanel](../src/input/RecognitionReviewPanel.tsx:144).
- **معنای «تأیید»:** تأیید فرضیه در پنل فقط review state است؛ به‌خودی‌خود تایید مهندسی، solver-readiness یا پذیرش مسئولانهٔ assumptions نیست.
- **تست در برابر اعتبارسنجی:** تست schema و round-trip، درستی parser را در نمونه‌های پوشش‌داده‌شده می‌سنجد؛ benchmarkهای FEM نیز تنها همان formulation/mesh/QOI را می‌سنجند. هیچ‌کدام به تنهایی مدل‌سازی مسئلهٔ واقعی را تأیید نمی‌کنند.

## ۸. ترتیب پیشنهادی توسعه

1. **تصمیم دامنه و قرارداد canonical:** تعیین کنید workspace جدید کدام تحلیل‌ها را در نسخهٔ اول می‌پذیرد؛ مدل مهندسی واحد، SI semantics، IDها، مواد، اعضا/المان‌ها، قیدها و انواع بار را مشخص کنید.
2. **تفکیک منبع از مدل:** هر دادهٔ استخراج‌شده را به source/evidence و confidence/assumption پیوند دهید؛ مختصات بوم/تصویر را صریحاً از مختصات مدل و transformation کالیبراسیون جدا کنید.
3. **فرم‌های قطعی و جدولی:** ابتدا ایجاد/ویرایش دستی مدل و جدول‌های node/element/material/support/load را بسازید؛ واحدها، خطاهای inline، reference integrity و پیش‌نمایش را پوشش دهید.
4. **Conversion بی‌اتلاف و validator واحد:** مسیر مدل فرم به project و برعکس را versioned بسازید و round-trip/invalid references/units را تست کنید. قبل از اتصال sketch، قرارداد مستقل conversion ارائه شود.
5. **بازبینی قبل از حل:** preview هندسه و شرایط مرزی، خلاصهٔ assumptions، warnings، انتخاب formulation، و تأیید کاربر را به عنوان gate صریح بسازید.
6. **اتصال solver محدود:** فقط خانواده‌هایی را فعال کنید که قرارداد ورودی و solver آن‌ها حاضر است؛ بقیه را غیرفعال یا با دلیل دقیق نشان دهید. از capability registry استفاده کنید، نه ادعای عمومی.
7. **Import پروژه و بازیابی:** CESPROJ را از workflow بوم جدا اما قابل‌پیوند کنید؛ schema migration، سازگاری نسخه و شکست ذخیره را پوشش دهید.
8. **متن و recognition به‌صورت افزایشی:** ابتدا parser محدود و grammar/units روشن با ورودی‌های ambiguity-bearing ایجاد کنید؛ خروجی فقط پیش‌نویس باشد. پس از آن providerهای OCR/vision را از طریق adapter اجرا و نتیجه را به evidence/revision وصل کنید.
9. **Sketch-to-model:** پس از تثبیت calibration و مدل هندسی، استخراج topology/اتصالات/قیدها را مرحله‌ای اضافه کنید؛ هیچ خروجی خودکار بدون بازبینی مهندس مستقیماً حل نشود.
10. **اعتبارسنجی کاربردی:** علاوه بر unit tests، آزمون UI end-to-end، cross-browser ذخیره، موارد شکست و benchmark مستقل conversion/solver را تعریف کنید؛ هر ادعا را در سطح همان شواهد نگه دارید.

## ۹. تصمیم‌هایی که نیازمند معماری محصول‌اند

1. workspace جدید جایگزین بوم فعلی است، پوسته‌ای روی آن است، یا workflow جدا برای **مدل مهندسی** در کنار **شواهد ورودی**؟
2. canonical model در این مرحله فقط خرپاست، یا باید CST/Q4 هم در همان UX پوشش داده شود؟ Q8 چه جایگاهی دارد؟
3. آیا یک سند پروژه می‌تواند چند تحلیل/مدل مرتبط را در خود نگه دارد، یا برای هر family فایل جدا می‌ماند؟
4. واحد نمایشی چه باشد و کجا تبدیل انجام شود؟ آیا ورودی واحددار آزاد مجاز است یا فقط انتخاب unit system پروژه؟
5. برای تبدیل sketch به مدل، مرجع مقیاس و دستگاه مختصات چگونه تعیین/ثبت و چگونه قابل اصلاح می‌شود؟
6. کدام تصمیم‌ها را کاربر باید صریحاً تأیید کند (material، قید، load direction، formulation، اتصالات) و حالت‌های مبهم چگونه متوقف می‌شوند؟
7. providerهای OCR/AI محلی، remote یا hybrid هستند؟ چه داده‌ای ارسال می‌شود، consent چگونه است و نسخه/مدل provider چگونه ثبت می‌شود؟
8. چه وضعیت‌هایی برای تبدیل داده پذیرفته می‌شود: پیشنهادی، بازبینی‌شده، تأییدشده، ردشده؟ آیا تأیید یک فرضیه به‌تنهایی برای مدل‌سازی کافی است؟
9. آیا بوم و مدل مهندسی در یک فایل export شوند؟ اگر بله، چگونه attachmentهای بزرگ و migration schema مدیریت می‌شوند؟
10. خط مبنای پذیرش چیست: مدل‌های مرجع، فرمت‌های import، محدودیت حجم، مرورگرهای هدف، آفلاین، و معیارهای traceability/verification؟

## ۱۰. وضعیت Git دقیق پیش و پس از ممیزی

### پیش از ایجاد این گزارش

خروجی `git status --short --branch`:

```text
## main...origin/main
 M javad/check.md
 M package-lock.json
 M scripts/e2e/input-workspace.mjs
 M src/input/InputWorkspace.tsx
?? input-workspace-e2e-webkit.json
?? input-workspace-e2e-webkit.png
?? input-workspace-e2e.json
?? input-workspace-e2e.png
?? javad/input-e2e-repair-report.md
?? product-browser-e2e.json
?? product-browser-e2e.png
?? tsconfig.app.tsbuildinfo
```

### پس از ایجاد این گزارش

وضعیت مورد انتظار و مشاهده‌شده: تمام موارد بالا حفظ شده‌اند و تنها فایل افزوده‌شدهٔ این کار `javad/input-system-audit.md` است. هیچ application file، test، configuration یا dependency در این ممیزی ویرایش نشد؛ تغییرهای از قبل موجود در working tree دست‌نخورده ماندند. package-lock نیز دست‌نخورده ماند.

**محدودیت اثبات:** اجرای تست/build عمداً انجام نشد. بنابراین وضعیت آزمون‌ها در این گزارش از فایل‌ها و مستندات موجود استنباط شده، نه از اجرای تازه در working tree.
