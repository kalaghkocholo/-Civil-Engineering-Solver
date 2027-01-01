# ممیزی P0 و دستور اجرایی Codex — اتصال ورودی به مدل مهندسی

**تاریخ:** 2027-01-01  
**شاخه:** `main`  
**SHA ممیزی:** `6e623fdcf622ee9b0b9d389cafa03a186a9119ad`  
**نوع سند:** ممیزی کد جاری + مأموریت اجرایی بعدی  
**وضعیت:** ممیزی انجام شد؛ مأموریت اجرایی آماده تحویل به Codex است. هیچ کد محصولی در این ممیزی تغییر نکرده است.

## 1. خلاصه نتیجه

زیرساخت‌های اصلی مسیر ورودی و مهندسی در مخزن وجود دارند؛ بنابراین پروژه نباید با بازنویسی از صفر یا ساخت یک AI عمومی شروع کند. شکاف اصلی فعلی، **اتصال تجربه ورودی بوم به ساخت، بازبینی، تأیید و نگهداری یک Engineering Model واحد** است.

### اصلاح شماره‌گذاری رسمی

طبق `docs/civil-input-system-requirements-fa.md`:
- INPUT-00: نیازمندی‌ها و قرارداد ورودی.
- INPUT-01: بوم آزاد موبایل‌محور.
- INPUT-02: سازمان‌دهی بوم، گروه‌ها، z-order و source regions.
- INPUT-03: درک چندوجهی.
- INPUT-04: بازسازی مدل مهندسی.
- INPUT-05: بازبینی و اصلاح زمینه‌محور.
- INPUT-06: اعتبارسنجی و تأیید.
- INPUT-07: اتصال کنترل‌شده به حل‌گر.

بنابراین برچسب قبلی «INPUT-02 مرحله باقی‌مانده» در نقشه راه مدیریتی دقیق نبود. در کد فعلی INPUT-02 نیز schema V2 و قابلیت‌های مربوطه وجود دارند؛ پذیرش نهایی آن همچنان باید با تست‌های جاری تأیید شود.

## 2. شواهد ممیزی روی main

### 2.1 بوم و قرارداد ورودی

- `src/input/InputWorkspace.tsx`: بوم آزاد، ترسیم، متن، نماد، فایل، ذخیره‌سازی و تعاملات.
- `src/input/schema-v2.ts`: نسخه دوم سند بوم، شامل z-order، groups/groupMemberships، sourceRegions، spatialRelationships و provenance.
- `src/input/storage.ts` و `src/input/storage-v2.ts`: ذخیره سند و assetها.
- `src/input/PdfSourceRegionEditor.tsx` و `src/input/PdfAttachmentPreview.tsx`: پیش‌نمایش و انتخاب ناحیه PDF.
- `src/input/workspace-evidence-snapshot.ts`: snapshot قطعی و solver-neutral از workspaceهای V1/V2؛ در این برش فقط متن و stroke را به‌عنوان item فعال وارد snapshot می‌کند. symbol و asset-placement صریحاً در omittedItems ثبت می‌شوند. برای V2، زمینه z-order، گروه‌ها، source regions، روابط و provenance حفظ می‌شود.

**نتیجه:** بوم خام با مدل مهندسی یکی نیست؛ این جداسازی درست است. با این حال snapshot فعلی پوشش کامل تمام انواع آیتم‌های بوم را ندارد.

### 2.2 Recognition و OCR

- `src/input/workspace-evidence-recognition-adapter.ts`: درخواست provider-neutral از snapshot می‌سازد؛ متن و stroke غیرپاک‌شده را وارد می‌کند؛ بایت تصویر/PDF را وارد نمی‌کند؛ `assetPayloadsIncluded: false` را صریح ثبت می‌کند.
- `src/input/recognition-schema.ts`: قرارداد نسخه‌دار RecognitionResultSet، فرضیه‌ها، شواهد، alternatives، confidence، semantic assessment و review state.
- `src/input/recognition-session.ts`: نتیجه را به workspaceId و revision دقیق متصل می‌کند و stale/foreign result را رد می‌کند.
- `src/input/RecognitionReviewPanel.tsx`: پنل بازبینی؛ نتیجه را محلی نگهداری می‌کند؛ OCR محلی تصویر/PDF را اجرا می‌کند؛ semantic assessment صریح کاربر را جدا از OCR می‌گیرد.
- `src/input/ocr/parisa-ocr-client.ts` و `src/input/ocr/parisa-ocr-offline.ts`: اجرای OCR محلی با Worker و بسته آفلاین.
- `src/input/ocr/ocr-route-registry.ts`: مسیرهای دیگر مانند دست‌خط/فرمول/تشخیص نماد را غیرفعال یا پژوهشی نگه می‌دارد.
- `src/input/recognition-asset-payload.ts` و `src/input/recognition-provider-media-bundle.ts`: مسیر انتخابی asset و قرارداد بسته رسانه‌ای وجود دارد؛ قرارداد bundle صریحاً `transport: "not-sent"` دارد و به Provider واقعی وصل نیست.

**نتیجه:** OCR محلی برای متن چاپی یک مسیر اجرایی محدود دارد؛ این معادل درک چندوجهی مهندسی نیست. Provider عمومی/ابری به برنامه متصل نشده و تشخیص نماد، توپولوژی، دست‌خط فارسی و فرمول هنوز اثبات‌شده نیستند.

### 2.3 شواهد مهندسی و مدل

- `src/engineering/evidence-document.ts`: RecognitionResultSet معتبر را به EvidenceDocument نسخه‌دار و revision-bound تبدیل می‌کند؛ observation، interpretation و conflict را جدا نگه می‌دارد.
- `src/engineering/model.ts`: EngineeringModelDocument نسخه‌دار، coordinate frames، points، geometries، materials، loads، constraints، analysis و extensions.
- `src/engineering/capabilities.ts` و `src/engineering/classification.ts`: registry قابلیت‌ها و طبقه‌بندی قطعی بر اساس factهای تأییدشده.
- `src/engineering/engineering-model-draft.ts`: draft، diff سطح فیلد، سؤال، conflict، validation و approval صریح با تطبیق revision.
- `src/engineering/engineering-workflow.ts`: آماده‌سازی EvidenceDocument + draft، gate تأیید، تصمیم expert، انتخاب سیاست عددی و آماده‌سازی درخواست Solver.
- `src/engineering/solver-request-bridge.ts`: پل fail-closed؛ مسیر پیاده‌سازی‌شده در این bridge فقط truss-2d، linear-static و global frame کالیبره‌شده را می‌پذیرد.

**نتیجه:** زیرساخت model/draft/approval/bridge وجود دارد؛ اما وجود APIها به معنی تکمیل مسیر محصول یا پوشش همه تحلیل‌ها نیست.

### 2.4 شکاف اتصال UI

دو مسیر فعلی از هم جدا هستند:

1. `RecognitionReviewPanel` فرضیه‌ها را بازبینی می‌کند و می‌تواند EvidenceDocument را در Analysis Dossier ثبت کند؛ این پنل در مسیر مشاهده‌شده، EngineeringModelDraft را برای کاربر نمی‌سازد و به UI تأیید فیلدهای مدل متصل نیست.
2. `TextEngineeringDraftPanel` یک مسیر متنی مستقل دارد؛ از `createTextEngineeringDraft` و `approveAndPrepareSolverRequest` استفاده می‌کند، workspace ثابت `civil-text-workspace` دارد و state خود را در localStorage نگه می‌دارد. این مسیر جایگزین گردش‌کار واحد بوم نیست.

تابع `prepareEngineeringReview` موجود است، اما candidateModel را از فراخواننده می‌گیرد؛ مولد عمومی و قابل‌ردیابی candidate model از EvidenceDocument/RecognitionResultSet در مسیر مشاهده‌شده وجود ندارد.

**این مهم‌ترین شکاف P0/P1 است:** اتصال قابل استفاده و قابل ذخیره از منبع بوم و شواهد بازبینی‌شده به draft مدل مهندسی.

## 3. مرزهای ایمنی که باید حفظ شوند

- هرگز symbol تکیه‌گاه/بار یا stroke را خودکار به قید/بار Solver تبدیل نکن.
- logical-canvas، source-page/pixel و engineering coordinates سه دستگاه مختصات جدا هستند.
- بدون scale/calibration تأییدشده، مختصات بوم به متر تبدیل نشود.
- confidence به‌تنهایی تأیید مهندسی نیست.
- هر نتیجه Recognition باید به workspaceId و inputRevisionId دقیق متصل بماند.
- تغییر source revision باید draft و approval قبلی را stale کند.
- هیچ SolverRequest بدون validation و approval صریح revision مشخص ساخته نشود.
- این مأموریت نباید هیچ حل‌گر، kernel، tolerance، default عددی یا وضعیت qualification را تغییر دهد.
- `typescript-truss-dense` و EAS5 همچنان Experimental / Not Production Qualified باقی بمانند.

## 4. دستور دقیق اجرایی برای Codex

**شناسه مأموریت:** `INPUT-04A-01-CANVAS-TO-MODEL-REVIEW`  
**شاخه هدف:** فقط `main`  
**مبنای کار:** ابتدا HEAD واقعی را بخوان؛ این مأموریت روی SHA ثبت‌شده در بالا قفل نیست و باید روی آخرین main اجرا شود.  
**هدف:** یک vertical slice محدود و ایمن ایجاد کن که از RecognitionResultSet بازبینی‌شده در بوم، به EngineeringModelDraft قابل مشاهده و قابل تأیید برسد. این مأموریت هنوز مجاز به اجرای Solver نیست.

### Task 0 — پیش‌بررسی اجباری
1. HEAD شاخه main و وضعیت فایل‌ها را ثبت کن.
2. فایل‌های نام‌برده در این سند را دوباره بخوان؛ اگر ساختار از زمان ممیزی تغییر کرده، گزارش را با کد جاری تطبیق بده.
3. تست‌های موجود مرتبط را پیدا کن؛ تست یا fixture را حذف/skip نکن.
4. هیچ فایل کاربر یا تغییر نامرتبطی را بازنویسی نکن.

### Task 1 — قرارداد اتصال UI به workflow
1. از APIهای موجود `createEvidenceDocumentFromRecognition` و `prepareEngineeringReview` استفاده کن؛ سیستم موازی Evidence یا Draft نساز.
2. در UI بوم/پنل Recognition، مسیر مستقلی برای «آماده‌سازی پیش‌نویس مدل مهندسی» اضافه کن.
3. این مسیر فقط برای RecognitionResultSet معتبر و متعلق به revision دقیق جاری فعال باشد.
4. candidateModel باید در این مرحله به‌صورت صریح توسط کاربر وارد/ویرایش شود؛ از OCR، متن، نماد، stroke یا LLM برای پرکردن خودکار هندسه، بار، قید، واحد یا مقیاس استفاده نکن.
5. برای نخستین برش، فقط مدل `truss-2d` با `linear-static` و coordinate frame دو‌بعدی را پشتیبانی کن. هر نوع دیگر با پیام روشن unsupported بماند.
6. فرم/ویرایشگر مدل باید دست‌کم frame کالیبره، نقاط، اعضای truss، ماده و سطح مقطع، بارهای گره‌ای و قیود را با واحدهای صریح نشان دهد. ورودی ناقص یا مبهم باید draft را blocked/needs_clarification کند؛ مقدار پیش‌فرض فیزیکی اختراع نکن.
7. Evidence mapping برای هر تغییر باید به evidenceIdهای واقعی و موجود در EvidenceDocument اشاره کند. اگر شاهدی برای یک تغییر وجود ندارد، آن تغییر را به‌عنوان «ورود دستی کاربر» با provenance مشخص ثبت کن، نه اینکه evidence جعلی بسازی.

### Task 2 — نمایش و تأیید draft
1. تغییرات draft را با path، before/after، rationale و evidence IDs نشان بده.
2. سؤال‌ها، conflictها و validationErrors را جداگانه نمایش بده.
3. هیچ تغییر را خودکار approve نکن.
4. تأیید باید صریح و revision-bound باشد؛ اگر source revision یا base model revision تغییر کرد، draft stale شود.
5. اگر UI تأیید جزئی را پشتیبانی می‌کند، تغییرات ردشده/تأییدنشده نباید وارد مدل approved شوند. در غیر این صورت کل draft را تا تأیید همه تغییرات blocked نگه دار.

### Task 3 — persistence و بازیابی
1. از Analysis Dossier append-only architecture و توابع موجود persistence استفاده کن؛ سیستم موازی ذخیره‌سازی نساز.
2. evidence document، draft، approval و source/model revision identities باید قابل بازیابی و ممیزی باشند.
3. از دوباره‌ثبت شدن eventها با event ID ثابت جلوگیری کن.
4. در صورت conflict در headSequence، داده را overwrite نکن؛ reload/retry کنترل‌شده یا خطای قابل‌فهم بده.
5. هیچ داده خام یا Blob منبع را حذف یا mutate نکن.

### Task 4 — مرز Solver
1. در این مأموریت Solver را اجرا نکن.
2. در صورت approval کامل، فقط از bridge موجود برای ارزیابی امکان ساخت SolverRequest استفاده کن؛ نتیجه را به‌صورت «آماده برای مرحله بعد» نشان بده.
3. هر bridge rejection را با علت واقعی نمایش بده؛ هیچ fallback به solver دیگر یا تبدیل تقریبی مجاز نیست.
4. bridge همچنان فقط truss-2d calibrated linear-static را بپذیرد.

### Task 5 — تست و معیار پذیرش
تست‌های unit/integration اضافه یا تکمیل کن تا این موارد پوشش داده شوند:
- recognition result با workspace/revision اشتباه رد شود؛
- source revision تغییرکرده draft را stale کند؛
- candidate model ناقص/غیرمعتبر به approval یا SolverRequest نرسد؛
- تغییر بدون evidence به‌عنوان manual provenance ثبت شود، نه evidence ساختگی؛
- هر تغییر مدل بدون approval صریح blocked بماند؛
- approval کامل تنها در صورت تطابق تمام change IDs و revisionها پذیرفته شود؛
- تکیه‌گاه/بار/هندسه از symbol یا stroke صرفاً به‌خاطر ظاهر ساخته نشود؛
- واحد/مقیاس نامشخص به مقدار SI تبدیل نشود؛
- dossier persistence در برابر duplicate event و stale head ایمن باشد؛
- Solver در این مأموریت فراخوانی نشود.

سپس اجرا کن:
- تست‌های متمرکز جدید و مرتبط؛
- `npm run typecheck`؛
- `npm run build`؛
- `git diff --check`؛
- CI و browser E2E مربوط به ورودی، اگر workflowهای مخزن برای این تغییر وجود دارند.

### فایل‌ها و محدوده احتمالی
ابتدا مسیر واقعی را کشف کن؛ این فهرست راهنماست، نه مجوز تغییر کور:
- `src/input/RecognitionReviewPanel.tsx`
- `src/input/schema-v2.ts`
- `src/input/recognition-schema.ts`
- `src/engineering/evidence-document.ts`
- `src/engineering/engineering-model-draft.ts`
- `src/engineering/engineering-workflow.ts`
- `src/engineering/model.ts`
- `src/engineering/solver-request-bridge.ts`
- تست‌های متناظر و یک component جدید در صورت نیاز.

### موارد ممنوع
- بازنویسی `InputWorkspace` یا schemaهای V1/V2 بدون ضرورت اثبات‌شده.
- حذف یا تغییر داده‌های ذخیره‌شده و migrationهای قبلی.
- ساخت Evidence/Dossier/Approval موازی.
- افزودن Provider ابری، API key، upload یا ارسال فایل.
- تولید خودکار بار، تکیه‌گاه، اتصال، واحد، scale یا هندسه از OCR/AI.
- تغییر FEM kernel، solver defaults، tolerances یا qualification.
- تغییر `docs/SANAD_ESLAH_JAVAD.md`.
- ادعای production-ready بودن موتور خرپا یا EAS5.
- تغییر expected numeric values برای سبز کردن تست‌ها.

### گزارش الزامی Codex
در پایان یک گزارش در `javad/INPUT-04A-01-CODEX-REPORT.md` بنویس که شامل این موارد باشد:
- initial/final HEAD و تمام commitها؛
- فایل‌های دقیق تغییرکرده و دلیل هرکدام؛
- جریان داده قبل/بعد؛
- تست‌ها و فرمان‌های دقیق با تعداد pass/fail/skip؛
- CI و browser E2E links؛
- هر مورد حل‌نشده و محدودیت‌ها؛
- تأیید صریح اینکه هیچ Solver اجرا نشده و هیچ numerical expected value تغییر نکرده است.

**شرط اتمام:** یک مسیر واقعی و قابل‌آزمون از recognition تأییدشدهٔ بوم تا EngineeringModelDraft بازبینی‌پذیر وجود داشته باشد؛ نه صرفاً چند API جدا. تا آن زمان INPUT-04A-01 باز می‌ماند.
