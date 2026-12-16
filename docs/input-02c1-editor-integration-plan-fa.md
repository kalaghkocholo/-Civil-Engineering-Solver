# INPUT-02C1 — طرح یکپارچه‌سازی وضعیت و تاریخچهٔ ویرایشگر V2

تاریخ: 2026-12-16  
وضعیت: طراحی و ممیزی فقط‌خواندنی؛ هنوز هیچ کنترل V2 در رابط کاربری فعال نیست.

## 1) یافته‌های ممیزی کد فعلی

- `InputWorkspace.tsx` وضعیت سند را به شکل `InputWorkspaceDocument | null` نگه می‌دارد؛ این نوع، سند V1 است.
- بارگذاری از `loadLatestInputWorkspace()` انجام می‌شود؛ این تابع عمداً سند V2 را رد می‌کند تا ویرایشگر قدیمی فیلدهای جدید را هنگام ذخیره حذف نکند.
- تاریخچهٔ فعلی با دو آرایهٔ `past` و `future` از نوع V1 نگهداری می‌شود.
- توابع `revise`، `undo` و `redo` مستقیماً revision جدید V1 می‌سازند و فقط `items` و `assets` را در مسیر ویرایش جاری تغییر می‌دهند.
- در مقابل، `schema-v2.ts` قرارداد discriminated با `InputWorkspaceDocumentAny = V1 | V2` و اعتبارسنج مستقل V2 را فراهم کرده است.
- `operations-v2.ts` عملیات immutable و تاریخچهٔ V2 با ساختار `{ past, present, future }`، سقف ۴۰ snapshot و undo/redo به‌صورت revision جدید را فراهم می‌کند.
- بنابراین صرفاً عوض‌کردن نوع state از V1 به union کافی نیست: تمام مسیرهای edit، undo/redo، validation، load و save باید بر اساس نسخه dispatch شوند.

## 2) تصمیم معماری پیشنهادی

از یک state discriminated واحد استفاده شود؛ دو state مستقل برای V1 و V2 نسازید، چون احتمال ناسازگاری و دو منبع حقیقت ایجاد می‌کند.

الگوی مفهومی:

- `{ mode: "v1", document: InputWorkspaceDocumentV1, past: V1[], future: V1[] }`
- `{ mode: "v2", history: InputWorkspaceV2History }`

نسخهٔ سند منبع حقیقت است. هیچ تابع ویرایش V1 اجازه ندارد سند V2 را بپذیرد. هیچ تابع ویرایش V2 اجازه ندارد سند V1 را بدون عبور از مسیر مهاجرت first-use دریافت کند.

### بارگذاری و ذخیره

1. بارگذاری از `loadLatestInputWorkspaceAny()` استفاده کند.
2. V1 در حالت V1 باز شود؛ رفتار فعلی و قالب دادهٔ آن حفظ شود.
3. V2 در حالت V2 باز شود؛ هرگز از مسیر `loadLatestInputWorkspace()` یا ذخیره‌ساز V1 عبور نکند.
4. ذخیرهٔ V1 از `saveInputWorkspace()` با baseline revision موجود ادامه یابد.
5. ذخیرهٔ V2 از `saveInputWorkspaceAny()` با همان کنترل baseline revision و صف FIFO استفاده کند.
6. خطای parse، validation یا conflict نباید با سند خالی جایگزین شود؛ رفتار fail-closed فعلی حفظ شود.
7. بازکردن پروژه به‌تنهایی نباید مهاجرت ایجاد کند. اولین فرمان واقعاً V2-only باید در صف همان ویرایشگر، پس از drain شدن ذخیره‌های قبلی، سند را با revision مورد انتظار به V2 تبدیل کند و عملیات را اتمیک انجام دهد.

## 3) تاریخچه و Undo/Redo

- برای V1، تاریخچهٔ فعلی بدون تغییر معنایی حفظ شود.
- برای V2، از `createInputWorkspaceV2History`، `commitInputWorkspaceV2History`، `undoInputWorkspaceV2History` و `redoInputWorkspaceV2History` استفاده شود.
- هر تغییر V2 باید از `applyInputWorkspaceV2Operation` عبور کند و سپس به تاریخچه commit شود.
- Undo/Redo در V2 باید snapshot محتوایی را بازیابی کند اما revision تازه‌ای بسازد؛ revision قدیمی نباید دوباره به‌عنوان head ذخیره شود.
- هر ویرایش تازه پس از Undo باید future را پاک کند.
- سقف تاریخچهٔ V2 برابر ۴۰ snapshot باقی بماند.
- هنگام اولین مهاجرت، محتوای مهاجرت‌یافته و عملیات اول باید یک transition واحد در UI باشند؛ نباید یک snapshot نیمه‌مهاجرت‌شده در تاریخچه قرار گیرد.

## 4) جداسازی selection از مدل مهندسی

- انتخاب چندگانه یک state موقت رابط کاربری است، نه فیلد جدیدی در سند.
- شناسه‌های انتخاب‌شده باید در برابر حذف آیتم یا بارگذاری سند جدید پاک/فیلتر شوند.
- گروه Canvas صرفاً سازمان‌دهی بصری است. عضویت گروه، هم‌پوشانی گروه‌ها و zOrder نباید به قید FEM، تکیه‌گاه، بار، اتصال سازه‌ای یا رابطهٔ مهندسی تبدیل شوند.
- zOrder فقط ترتیب paint را تعیین می‌کند؛ ترتیب آرایهٔ items و sequence تاریخی را مرتب یا بازنویسی نکند.

## 5) توالی پیاده‌سازی و آزمون

### C1-A — لایهٔ state و dispatch
- تعریف typeهای state discriminated و reducer/transitionهای خالص.
- تست‌های واحد برای dispatch صحیح V1/V2 و رد ترکیب نسخه‌ها.
- بدون تغییر UI.

### C1-B — load/save و migration queue
- اتصال `loadLatestInputWorkspaceAny`.
- مسیر ذخیرهٔ نسخه‌محور و حفظ FIFO.
- first-use migration پس از اتمام ذخیره‌های قبلی، با expected revision ID.
- تست race: ویرایش V1 بلافاصله پیش از اولین فرمان V2؛ عملیات V2 نباید تغییرات ذخیره‌نشده را حذف کند.
- تست cross-tab conflict و reload پس از مهاجرت.

### C1-C — history و undo/redo
- adapterهای نسخه‌محور برای revise/undo/redo.
- تست حفظ فیلدهای V2 در چند چرخه edit/undo/redo/save/reload.
- تست revision chain و سقف ۴۰ snapshot.

### C1-D — selection و کنترل‌های قابل مشاهده
- ابتدا انتخاب چندگانهٔ موقت.
- سپس group/ungroup و z-order با عملیات اتمیک V2.
- کنترل‌ها فقط برای سند V2 نمایش داده شوند؛ V1 فقط پس از اولین فرمان V2-only و مهاجرت موفق وارد این مسیر شود.
- آزمون مرورگر برای ساخت گروه، عضویت چندگانه، تغییر ترتیب لایه‌ها، ذخیره و بازگشایی.

## 6) معیارهای پذیرش

- سند V1 پس از بازکردن/ویرایش V1 همچنان V1 باقی بماند.
- سند V2 در ویرایشگر کامل باز شود و هیچ فیلد V2 در edit یا undo/redo حذف نشود.
- هیچ عملیات V2 با baseline revision قدیمی commit نشود.
- ذخیره‌های debounced قبل از مهاجرت first-use drain شوند یا عملیات به شکل صریح با conflict متوقف شود؛ هرگز بی‌صدا دادهٔ جدیدتر را کنار نگذارد.
- Blob اصلی، asset IDها، ترتیب آرایهٔ items و sequence بدون تغییر باقی بمانند.
- تست CI و browser E2E روی همان SHA نهایی موفق باشند.
- هیچ تغییری در FEM kernel، solver defaults/routing یا شواهد EAS5 انجام نشود.

## 7) محدودهٔ این سند

این فایل طرح اجرایی و معیار آزمون است، نه ادعای پیاده‌سازی. در این مرحله هیچ کد و کنترل UI مربوط به C1 اضافه نشده است.
