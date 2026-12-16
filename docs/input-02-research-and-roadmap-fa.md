# تحقیق مستند و نقشه راه INPUT-02 — تصمیم‌های معماری بوم آزاد

**تاریخ تحقیق:** 2026-12-15  
**مخزن:** `kalaghkocholo/-Civil-Engineering-Solver`  
**شاخه مجاز:** فقط `main`  
**وضعیت:** تحقیق و پیشنهاد اصلاحی ثبت شده؛ قرارداد نهایی هنوز نیازمند تأیید کاربر است.  
**سند پایه:** `docs/input-02-data-contract-proposal-fa.md`  
**دامنه:** گروه‌بندی، z-order، نواحی منبع تصویر/PDF، روابط فضایی و مهاجرت schema v1 به v2.  
**محدودیت قطعی:** هیچ تغییری در هسته FEM، الگوریتم‌های حل، پیش‌فرض‌ها، مسیریابی حل‌گر یا شواهد EAS5 انجام نمی‌شود.

---

## 1. هدف و روش تحقیق

هدف، تبدیل پیشنهاد اولیه INPUT-02 به قراردادی است که هم با پیاده‌سازی فعلی بوم سازگار باشد و هم مسیر رشد به یک سامانه ورودی مهندسی جدی را مسدود نکند.

در این یادداشت سه نوع گزاره از هم تفکیک شده‌اند:

- **واقعیت مستند:** چیزی که استاندارد یا مستند رسمی نرم‌افزار صریحاً بیان می‌کند.
- **استنباط معماری:** نتیجه‌ای که از تطبیق آن شواهد با نیازهای Civil Engineering Solver به دست می‌آید.
- **تصمیم نیازمند تأیید:** انتخابی که باید پیش از تثبیت قرارداد داده به تأیید کاربر برسد.

این تحقیق به معنی پیاده‌سازی قابلیت‌ها یا تأیید خودکار همه پیشنهادها نیست.

## 2. گروه‌بندی: گروه ویرایشی با مجموعه مهندسی یکی نیست

### 2.1 شواهد مستند

1. **AutoCAD — Groups:** مستند رسمی Autodesk می‌گوید گروه برای انتخاب و دست‌کاری چند شیء به‌عنوان یک واحد است. همچنین اشیا می‌توانند عضو بیش از یک گروه باشند و گروه‌ها می‌توانند تو‌در‌تو باشند. این قابلیت، گروه را از یک رابطه ساده و انحصاری `groupId` فراتر می‌برد.
   - https://help.autodesk.com/cloudhelp/2026/ENU/AutoCAD-Core/files/GUID-C20C24AD-81F5-4E4A-A414-B1A2BC71E041.htm

2. **ANSYS Mechanical — Named Selections:** مستندات ANSYS، Named Selection را برای مجموعه‌ای از موجودیت‌های هندسی/مش معرفی می‌کنند. این مجموعه می‌تواند با انتخاب مستقیم یا معیارهایی مانند نوع، اندازه و موقعیت ساخته شود و در گردش‌کار مدل مهندسی کاربرد دارد.
   - https://ansyshelp.ansys.com/public/Views/Secured/corp/v261/en/wb_sim/ds_selection_name_ns.html
   - https://ansyshelp.ansys.com/public/Views/Secured/corp/v242/en/mech_obj/ds_Named_Selections_o_r.html

3. **Abaqus/CAE:** مفهوم Set برای گروه‌بندی نواحی هندسی، گره‌ها و المان‌ها در گردش‌کار مدل‌سازی و تحلیل استفاده می‌شود. Set مهندسی را نباید با گروه بصریِ اشیای یک بوم یکی دانست.
   - راهنمای رسمی Abaqus: https://help.3ds.com/

### 2.2 استنباط معماری برای Civil

دو موجودیت جدا لازم است:

- **Canvas Group:** برای انتخاب، جابه‌جایی و سازمان‌دهی بصری خط، متن، تصویر و annotation.
- **Engineering Set / Semantic Selection:** در فاز مدل معنایی، برای انتخاب گره‌ها، لبه‌ها، المان‌ها، سطوح یا نواحی مدل مهندسی.

گروه بوم نباید مستقیماً به بار، تکیه‌گاه، اتصال یا قید FEM تبدیل شود. مجموعه مهندسی باید بعداً با قواعد معنایی و ارجاع به مدل مهندسی مستقل تعریف شود.

### 2.3 اصلاح پیشنهادی نسبت به پیش‌نویس اولیه

پیش‌نویس اولیه با `groupId?` روی هر آیتم، عضویت یکتای اجباری را در خود schema تثبیت می‌کرد. این با قابلیت‌های مستند AutoCAD (عضویت چندگانه و گروه تو‌در‌تو) هم‌ارز نیست.

**پیشنهاد اصلاح‌شده:**

- در مدل داده v2، عضویت گروه به‌صورت رابطه مستقل `groupMemberships` ثبت شود؛ نه یک `groupId` منفرد روی آیتم.
- هر رابطه عضویت، شناسه گروه و شناسه آیتم را نگه دارد؛ فهرست موازی اعضا در خود گروه ذخیره نشود تا دو منبع حقیقت ایجاد نشود.
- مدل داده بتواند چند عضویت را نمایش دهد؛ اما رابط کاربری مرحله اول می‌تواند فقط گروه‌های تخت و عضویت انحصاری را ایجاد کند.
- گروه تو‌در‌تو و انتخاب/تبدیل گروه‌های هم‌پوشان تا زمانی که semantics آن‌ها دقیق طراحی نشده، در UI فعال نشوند.
- اگر بعداً گروه‌های تو‌در‌تو افزوده شدند، رابطه گروه-به-گروه باید جداگانه با کنترل چرخه و سیاست تبدیل تعریف شود.

**چرا این تفکیک؟** محدودیت رابط کاربری نسخه اول نباید بی‌دلیل به محدودیت دائمی schema تبدیل شود. در عین حال، پشتیبانی داده‌ای از عضویت چندگانه به معنی فعال‌کردن رفتار پیچیده آن در نسخه اول نیست.

### 2.4 رفتارهای لازم برای آزمون

- انتخاب گروه و انتخاب عضو منفرد باید دو رفتار مجزا باشند.
- گروه‌بندی به‌تنهایی نباید مختصات یا z-order عضوها را تغییر دهد.
- تبدیل یک گروه باید هر آیتم را حداکثر یک‌بار جابه‌جا کند.
- اگر عضو مشترک چند گروه در UI آینده قابل‌ویرایش شد، رفتار جابه‌جایی/ویرایش باید صریح باشد؛ هیچ تبدیل دوباره یا ناخواسته مجاز نیست.
- حذف عضو و حذف گروه باید روابط عضویت وابسته را به‌صورت یک عملیات سندی مدیریت کند.
- Engineering Set از Canvas Group مستقل بماند.

## 3. ترتیب لایه‌ها: zOrder مستقل از sequence

### 3.1 شواهد مستند

1. **W3C SVG 2 — Rendering Model:** مدل painters و ترتیب رسم سندی را تعریف می‌کند. در حالت معمول، عنصرهای دیرتر در ترتیب سند روی عنصرهای قبلی رسم می‌شوند؛ ترتیب رسم تعیین می‌کند کدام عنصر در جلو دیده می‌شود و کدام عنصر هدف رویداد اشاره‌گر خواهد بود.
   - https://www.w3.org/TR/SVG/render.html

2. **CVAT — Annotation Format:** برای اشکال تصویری، فیلد صریح `z_order` دارد تا ترتیب رسم اشیای هم‌پوشان مشخص باشد.
   - https://docs.cvat.ai/docs/dataset_management/formats/format-cvat/

3. **AutoCAD — Draw Order:** فرمان‌های Draw Order برای جلو/عقب بردن اشیا ترتیب ترسیم را مستقل از زمان ایجاد شیء کنترل می‌کنند.
   - https://help.autodesk.com/view/ACD/2026/ENU/

### 3.2 نتیجه

پیشنهاد `zOrder: string[]` از پشت به جلو، برای نسخه فعلی Civil مناسب است. هر شناسه آیتم باید دقیقاً یک‌بار حضور داشته باشد. `sequence` فقط metadata ترتیب ایجاد/شناسه توالی باقی می‌ماند و هرگز با z-order ادغام نمی‌شود.

### 3.3 قاعده مهاجرت غیرقابل مذاکره

در schema v1، ترتیب واقعی رسم از ترتیب آرایه `document.items` به دست می‌آید. بنابراین:

```ts
zOrder = document.items.map((item) => item.id);
```

مرتب‌سازی بر اساس `sequence` ممنوع است؛ حتی اگر مقادیر sequence معمولاً صعودی باشند. داده موجود و ترتیب آرایه مرجع مهاجرت است.

### 3.4 قرارداد اجرایی

- اولین شناسه: پشت‌ترین؛ آخرین شناسه: جلویی‌ترین.
- افزودن آیتم: append به انتهای zOrder.
- حذف آیتم: حذف شناسه از zOrder.
- جلو/عقب/ابتدا/انتها: تغییر فقط zOrder.
- `sequence` در تمام عملیات لایه‌بندی ثابت بماند.
- zOrder هم در rendering و هم در hit-testing مرجع واحد باشد.
- ترتیب نسبی اعضای گروه هنگام جابه‌جایی دسته‌ای حفظ شود.
- در v1 رفتار قبلی بدون تغییر باقی بماند.

## 4. نواحی منبع: polygon باید به دستگاه مختصات منبع متصل باشد

### 4.1 شواهد مستند

1. **W3C Web Annotation Data Model — SvgSelector:** برای انتخاب ناحیه غیرمستطیلی، SVG Selector را تعریف می‌کند. ابعاد SVG باید نسبت به ابعاد منبع باشند تا با مقیاس‌کردن شکل به ابعاد کامل تصویر، ناحیه صحیح باقی بماند.
   - https://www.w3.org/TR/annotation-model/#svg-selector

2. **Adobe PDF Reference — Coordinate Systems:** دستگاه مختصات پیش‌فرض PDF را توضیح می‌دهد. CropBox محدوده قابل‌مشاهده را تعیین می‌کند؛ محورهای x و y، Rotate و UserUnit بر تفسیر و تبدیل مختصات مؤثرند.
   - https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/pdfreference1.7old.pdf#page=201

3. **ISO 32000-2 (PDF 2.0):** مرجع استاندارد PDF برای تعریف page boxes، چرخش صفحه و دستگاه مختصات محتوای PDF است. پیاده‌سازی باید با نسخه PDF واقعی و کتابخانه رندر انتخاب‌شده آزموده شود؛ این یادداشت جایگزین متن کامل استاندارد نیست.

### 4.2 نتیجه

مختصات نرمال‌شده `u,v` بین صفر و یک برای ذخیره مستقل از وضوح پیکسل و zoom مناسب است؛ اما برای PDF باید معلوم باشد نسبت به کدام محدوده و جهت صفحه نرمال شده‌اند.

**پیشنهاد اصلاح‌شده:**

- برای تصویر: نسبت به ابعاد ذاتی تصویر اصلی.
- برای PDF: نسبت به viewport مرجع صفحه پس از اعمال CropBox و چرخش مؤثر صفحه؛ این قرارداد باید دقیق و ثابت باشد.
- هنگام ایجاد ناحیه، اطلاعات مرجع لازم برای بازسازی تبدیل ذخیره شود؛ حداقل page index، نوع/حدود box مرجع، rotation مؤثر و UserUnit یا معادل نرمال‌شده‌ای که renderer استفاده می‌کند.
- مختصات نمایش بوم، مختصات منبع و مختصات مهندسی سه فضای مستقل بمانند.
- zoom، pan، resize یا rotation نمای بوم نباید مختصات منبع را تغییر دهد.
- Blob اصلی تغییر نکند؛ crop فقط یک نمایش مشتق‌شده باشد، نه جایگزین منبع.

### 4.3 تصمیم پیاده‌سازی که باید قبل از کدنویسی بسته شود

باید یک قرارداد دقیق تبدیل بین این فضاها نوشته و با تست مرجع تثبیت شود:

1. PDF default user space؛
2. صفحه قابل‌مشاهده بعد از CropBox و Rotate؛
3. مختصات نرمال‌شده `u,v`؛
4. مختصات پیکسل تصویر رندرشده؛
5. مختصات منطقی بوم.

تست‌ها باید صفحات با Rotateهای مختلف، CropBox غیرپیش‌فرض، اندازه‌های متفاوت و zoom/pan را پوشش دهند. اگر اطلاعات لازم از PDF renderer در زمان ذخیره یا بازیابی در دسترس نباشد، نباید با حدس تبدیل انجام شود.

## 5. روابط: هندسه، ارجاع و منشأ داده باید از هم جدا باشند

### 5.1 شواهد مستند

1. **buildingSMART IFC — Spatial Containment:** رابطه دربرگیری فضایی را برای قرار دادن عناصر فیزیکی در ساختار فضایی تعریف می‌کند. IFC همچنین رابطه aggregation را برای جزء و کل در assembly از containment فضایی جدا می‌کند.
   - https://standards.buildingsmart.org/IFC/RELEASE/IFC4_3/HTML/concepts/Object_Connectivity/Spatial_Structure/Spatial_Containment/content.html

2. **W3C PROV-O:** منشأ داده را با مفاهیم Entity، Activity و Agent مدل می‌کند. `prov:wasDerivedFrom` رابطه‌ای بین موجودیت‌هاست که نشان می‌دهد یک موجودیت از تبدیل یا ساخت بر مبنای موجودیت دیگر حاصل شده است؛ این رابطه صرفاً هندسی یا فضایی نیست.
   - https://www.w3.org/TR/prov-o/

### 5.2 اصلاح دسته‌بندی

پنج رابطه پیشنهادی اولیه نباید در یک enum واحد با برچسب «روابط فضایی» قرار بگیرند.

**دسته A — روابط هندسی/فضایی اولیه:**

- `contains`: دربرگیری/containment؛ جهت‌دار و با semantics مشخص.
- `overlaps`: هم‌پوشانی؛ متقارن.
- `adjacent-to`: مجاورت؛ متقارن، ولی تعریف معیار مجاورت باید در سطح نوع داده روشن باشد.
- `points-to`: اشاره/ارجاع از یک annotation یا عنصر به عنصر دیگر؛ جهت‌دار. این رابطه لزوماً رابطه هندسی توپولوژیک نیست.

**دسته B — منشأ و تبار داده:**

- `derived-from`: جدا از روابط فضایی نگهداری شود؛ در آینده می‌تواند به مدل provenance شامل منبع، فعالیت ایجادکننده، عامل مسئول، زمان و شواهد گسترش یابد.

### 5.3 مرز ایمنی معنایی

هیچ‌یک از این رابطه‌ها به‌تنهایی مجوز ساخت قید FEM نیستند. برای مثال:

- `adjacent-to` به معنی اتصال سازه‌ای نیست.
- `overlaps` به معنی اتصال گره‌ها یا اشتراک المان نیست.
- `points-to` به معنی اعمال بار یا شرط مرزی نیست.
- `contains` به معنی تعلق به یک عضو سازه‌ای نیست.

هر تبدیل به مدل مهندسی باید در یک مرحله معنایی مستقل، با نوع رابطه مهندسی، واحدها، شواهد و تأیید کاربر انجام شود.

## 6. مهاجرت و ذخیره‌سازی

### 6.1 شواهد مستند

- **Martin Fowler — Evolutionary Database Design:** تغییرات داده باید به‌صورت migrationهای نسخه‌بندی‌شده و قابل‌آزمون ثبت شوند؛ الگوی expand/migrate/contract برای تغییرات سازگار مرحله‌ای مفید است.
  - https://www.martinfowler.com/articles/evodb.html
  - https://martinfowler.com/bliki/ParallelChange.html
- **W3C Indexed Database API 3.0:** تغییرات یک تراکنش IndexedDB اتمیک هستند؛ در صورت abort، تغییرات انجام‌شده در آن تراکنش rollback می‌شوند.
  - https://www.w3.org/TR/IndexedDB/

### 6.2 سیاست پیشنهادی Civil

- بازکردن یک سند v1 به‌تنهایی نباید باعث مهاجرت یا بازنویسی آن شود.
- قابلیت‌های جاری v1 تا وقتی به قابلیت v2 نیاز ندارند، باید بتوانند سند v1 را بخوانند و ذخیره کنند.
- اولین عملیات واقعاً نیازمند قابلیت v2، مسیر مهاجرت صریح را فعال کند.
- مهاجرت تابع خالص و deterministic باشد؛ revision جدید و زمان آن ورودی‌های کنترل‌شده باشند.
- ذخیره سند مهاجرت‌یافته در یک تراکنش IndexedDB مناسب انجام شود. اگر داده سند و Blob در یک عملیات تغییر نمی‌کنند، Blobها اصلاً لمس نشوند.
- اگر روزی سند و asset metadata باید با هم تغییر کنند، همه object storeهای لازم در یک تراکنش readwrite مشترک قرار گیرند؛ اتمیک بودن فقط در محدوده همان تراکنش تضمین می‌شود.
- اگر migration یا commit شکست خورد، سند v1 و Blobهای اصلی باید دست‌نخورده بمانند.
- ارتقای JSON schema به‌تنهایی دلیل کافی برای افزایش نسخه دیتابیس IndexedDB نیست؛ نسخه IndexedDB فقط وقتی تغییر کند که object store یا index تغییر کند.

### 6.3 ترتیب مهاجرت v1 به v2

1. حفظ همه metadata و itemها؛
2. حفظ دقیق ترتیب آرایه `items`؛
3. ساخت `zOrder` از ترتیب فعلی آرایه، نه `sequence`؛
4. ساخت مجموعه‌های جدید خالی؛
5. عدم تغییر Blobها؛
6. ایجاد revision جدید با parent صحیح؛
7. اعتبارسنجی v2؛
8. ذخیره اتمیک؛
9. پس از reload، مقایسه snapshot و نمایش بصری.

## 7. جمع‌بندی تصمیم‌ها پس از تحقیق

| موضوع | نتیجه تحقیق | پیشنهاد فعلی |
|---|---|---|
| گروه‌ها | AutoCAD چندعضوی و تو‌در‌تو را پشتیبانی می‌کند؛ ANSYS Named Selection مفهوم دیگری است | مدل عضویت مستقل در schema؛ UI مرحله اول تخت و انحصاری؛ Engineering Set جدا |
| z-order | W3C SVG و CVAT ترتیب رسم صریح دارند | تأیید `zOrder` مستقل از `sequence` |
| source regions | W3C انتخاب نسبی به منبع را پشتیبانی می‌کند؛ PDF دارای CropBox/Rotate/UserUnit است | polygon نرمال‌شده با دستگاه مختصات مرجع PDF صریح |
| relationships | IFC containment/aggregation و PROV derivation را تفکیک می‌کنند | چهار رابطه هندسی/ارجاعی + provenance مستقل |
| migration | Fowler و IndexedDB بر migration نسخه‌بندی‌شده و rollback اتمیک پشتیبانی می‌کنند | مهاجرت هنگام اولین نیاز به قابلیت v2؛ عدم مهاجرت در صرفاً بازکردن |

این جدول پیشنهاد معماری است، نه تأیید نهایی کاربر.

## 8. نقشه راه اجرایی INPUT-02

**اصل اجرا:** هر مرحله کوچک، قابل‌آزمون و قابل بازگشت باشد. فقط پس از عبور از دروازه پذیرش همان مرحله به مرحله بعد برویم. کار روی `main`؛ بدون branch جدید.

### INPUT-02R — تثبیت قرارداد و تصمیم‌ها (اکنون)

- [x] ممیزی schema v1، ترتیب رندر، history و IndexedDB
- [x] تدوین پیشنهاد اولیه
- [x] تحقیق مستند در W3C، Autodesk، ANSYS، CVAT، IFC، PROV-O، PDF و IndexedDB
- [x] شناسایی اصلاحات لازم: جداسازی Canvas Group از Engineering Set، عضویت گروه مستقل، دستگاه مختصات PDF، جداسازی provenance
- [ ] تأیید نهایی کاربر روی تصمیم‌های اصلاح‌شده
- [ ] به‌روزرسانی سند پایه و ثبت قرارداد نهایی

**دروازه:** هیچ schema یا UI code تا بسته‌شدن تصمیم‌ها تغییر نکند.

### INPUT-02A — قرارداد نوع‌ها، validator و مهاجرت خالص

- تعریف نوع‌های v2 بدون تغییر type/validator v1.
- تعریف zOrder و قواعد permutation.
- تعریف گروه و رابطه عضویت مطابق تصمیم نهایی.
- تعریف SourceRegion و coordinate reference.
- جداسازی spatial/annotation relationships از provenance.
- parser/serializer نسخه‌محور.
- تابع خالص v1→v2 با ترتیب آرایه محفوظ.
- تست‌های round-trip، داده قدیمی، داده نامعتبر و migration deterministic.

**خارج از دامنه:** UI، تغییر solver، تغییر IndexedDB stores.

### INPUT-02B — عملیات سندی و تاریخچه

- انتخاب چندگانه UI-only.
- group/ungroup و تغییر عضویت به‌صورت عملیات سندی.
- z-order operations.
- snapshot undo/redo شامل همه فیلدهای v2.
- هر عملیات منطقی یک revision.
- تست حذف ارجاعات، undo/redo و عدم تغییر sequence.

### INPUT-02C — رابط بوم

- انتخاب افزایشی و انتخاب محدوده‌ای.
- کنترل‌های گروه/لغو گروه.
- کنترل جلو/عقب، بالاترین/پایین‌ترین.
- هماهنگی render و hit-testing با zOrder.
- تست E2E موبایل، لمس، قلم و ماوس.

### INPUT-02D — نواحی منبع

- انتخاب polygon روی تصویر و صفحه PDF.
- تبدیل مختصات دقیق و مستند بین PDF، viewport، raster و canvas.
- پشتیبانی از CropBox/Rotate و شرایط صفحه متنوع.
- حفظ Blob اصلی و provenance.
- تست round-trip و reload برای تصویر و PDF.

### INPUT-02E — روابط و provenance

- رابط ثبت رابطه‌های هندسی/ارجاعی.
- provenance جداگانه و ارجاع به منبع.
- اعتبارسنجی endpointها، تقارن، جهت‌داری، تکرار و ارجاع شکسته.
- جلوگیری از تبدیل خودکار به قید FEM.
- تست حذف endpoint و undo/redo.

### INPUT-02V — اعتبارسنجی نهایی

- اجرای TypeScript، unit/integration و production build.
- اجرای browser E2E روی commit دقیق.
- بررسی موبایل و storage.
- تأیید مهاجرت v1 و حفظ Blob.
- ثبت run ID، commit SHA و شواهد در `PROJECT_STATE.md`.
- فقط پس از شواهد واقعی، مرحله DONE/VERIFIED اعلام شود.

## 9. خطوط قرمز و حفاظت پروژه

- فقط `main`؛ branch جدید ایجاد نشود.
- فایل‌ها و داده‌های فعلی کاربر حفظ شوند.
- schema v1 قابل‌خواندن و قابل‌استفاده بماند.
- ترتیب آرایه v1 هرگز بر اساس sequence مرتب نشود.
- Blobهای اصلی در مهاجرت دست‌نخورده بمانند.
- provenance با spatial relations ادغام نشود.
- Canvas Group با Engineering Set ادغام نشود.
- هیچ رابطه بصری به اتصال سازه‌ای یا قید FEM تعبیر نشود.
- هیچ تغییر در solver kernels، solver defaults/routing، EAS5 qualification evidence یا محاسبات FEM بدون درخواست صریح کاربر انجام نشود.
- `PROJECT_STATE.md` فقط پس از رویداد مستند و قابل‌تأیید به‌روزرسانی شود.

## 10. منابع مرجع

### استانداردها و نهادهای رسمی

1. W3C, SVG 2 Rendering Model: https://www.w3.org/TR/SVG/render.html
2. W3C, Web Annotation Data Model — SVG Selector: https://www.w3.org/TR/annotation-model/#svg-selector
3. W3C, PROV-O: https://www.w3.org/TR/prov-o/
4. buildingSMART, IFC 4.3 Spatial Containment: https://standards.buildingsmart.org/IFC/RELEASE/IFC4_3/HTML/concepts/Object_Connectivity/Spatial_Structure/Spatial_Containment/content.html
5. W3C, Indexed Database API 3.0: https://www.w3.org/TR/IndexedDB/
6. Adobe PDF Reference 1.7, Coordinate Systems: https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/pdfreference1.7old.pdf#page=201

### نرم‌افزارهای مهندسی و annotation

7. Autodesk AutoCAD, About Groups: https://help.autodesk.com/cloudhelp/2026/ENU/AutoCAD-Core/files/GUID-C20C24AD-81F5-4E4A-A414-B1A2BC71E041.htm
8. ANSYS Mechanical, Geometry-Based Named Selections: https://ansyshelp.ansys.com/public/Views/Secured/corp/v261/en/wb_sim/ds_selection_name_ns.html
9. ANSYS Mechanical, Named Selections: https://ansyshelp.ansys.com/public/Views/Secured/corp/v242/en/mech_obj/ds_Named_Selections_o_r.html
10. CVAT, CVAT Annotation Format: https://docs.cvat.ai/docs/dataset_management/formats/format-cvat/
11. Abaqus Documentation portal: https://help.3ds.com/

### تکامل داده و مهاجرت

12. Martin Fowler, Evolutionary Database Design: https://www.martinfowler.com/articles/evodb.html
13. Martin Fowler / Danilo Sato, Parallel Change: https://martinfowler.com/bliki/ParallelChange.html

**یادداشت اعتبار:** مستندات رسمی نرم‌افزارها و استانداردها برای اثبات قابلیت‌ها/تعاریف استفاده شده‌اند. این منابع لزوماً schema داخلی نرم‌افزارهای تجاری را منتشر نمی‌کنند؛ بنابراین طراحی `groupMemberships` و مدل پیشنهادی Civil استنباط معماری است، نه ادعای کپی‌برداری از ساختار داخلی AutoCAD/ANSYS/Abaqus.


## Clarification after INPUT-02B source audit — runtime bridge before visible v2 controls

Source inspection of the current canvas and IndexedDB adapter found an important integration boundary that was not explicit enough in the original stage list:

- `InputWorkspace.tsx` still loads, validates, revises and renders only `InputWorkspaceDocument` schema v1. Its existing undo/redo snapshots are v1-typed.
- `storage.ts` currently reads and writes v1 documents through the existing IndexedDB v1 database and the `workspaces`/`assets` stores. It keeps original Blob bytes in the separate `assets` store and saves document plus asset records in one readwrite transaction.
- The v2 schema and pure operations exist, but the live editor cannot safely expose group or z-order mutations yet: a v2 document would be rejected by the v1 validator on the next load/save, or the new fields could be lost by a v1 reconstruction.

### Required sequencing refinement

Before adding visible group/z-order controls, insert **INPUT-02C0 — runtime v1/v2 storage compatibility and first-use migration**:

1. Add version-dispatching load/validation for persisted workspace JSON while keeping the legacy v1 parser and behavior intact.
2. Allow v1 and v2 document metadata to use the existing IndexedDB `workspaces` store; do not bump the IndexedDB database version because no object store/index change is required.
3. Keep the existing `assets` Blob store and atomic transaction boundary. A metadata-only v1→v2 migration must not read, copy, transform or delete Blob bytes.
4. Do not migrate merely by opening a v1 workspace. Keep it v1 until the user performs the first action that requires a v2-only field (grouping or z-order).
5. On that first action, migrate in memory using the already-tested pure migration function, apply the requested operation, validate v2, and persist the resulting document atomically. If validation or transaction commit fails, keep the old v1 document and original Blobs intact and show an actionable error.
6. Update editor document/history typing so normal edits, item insertion/deletion, undo and redo preserve schema version and keep v2 `zOrder` a complete permutation of current item IDs. New items append to paint order; deleted items are removed from paint order. Never sort by `sequence`.
7. Add tests for v1 open without migration, v1/v2 load-save round-trip, first-use migration, failed-save rollback, Blob identity/preservation, v2 undo/redo, and adding/removing items while v2 is active.

Only after C0 passes should **INPUT-02C1 — visible canvas UI** add transient multi-selection, group/ungroup, z-order commands, and paint-order/hit-testing consistency. The UI must not imply that visual groups or spatial relationships are engineering sets, physical connections or FEM constraints.

### Acceptance boundary

- Existing v1 documents remain byte/semantically unchanged when simply opened and edited using v1-compatible features.
- No automatic migration on open; first v2-only user action is the migration trigger.
- Existing original Blobs remain unchanged and associated with the same asset IDs.
- Existing single-selection, stroke drawing, text editing, resize, attachment recovery and v1 undo/redo browser checks remain green.
- No FEM solver or numerical code is in scope.

This is a sequencing refinement based on the actual current editor/storage implementation, not a change to the approved v2 data contract.


## 13. Storage architecture alignment update (2026-12-17)

The input workspace storage layer is maintained as a separate workstream from INPUT-02 schema migration and from the FEM solver. The implementation record is documented in `docs/civil-input-system-requirements-fa.md`. The current code includes IndexedDB metadata, OPFS binary assets with IndexedDB Blob fallback, explicit persistent-storage request, standalone backup/restore, workspace listing/deletion, conservative orphan cleanup, and a service-worker cache restricted to fingerprinted static assets.

Backup format version 2 adds per-asset SHA-256 integrity verification while retaining import compatibility for version 1 backups. Newly written local asset records also store optional SHA-256 digests and verify them on load when present. No IndexedDB database version bump is required because the changes do not add or modify object stores or indexes.

The code has not been marked verified until project-level TypeScript/build checks and real iOS Safari / Home Screen acceptance are completed. Do not infer persistence guarantees from quota estimates or from a successful `persist()` request.
