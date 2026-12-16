# الزامات و معماری سیستم ورودی یکپارچه Civil

وضعیت: مبنای طراحی ورودی؛ قابلیت‌های تشخیص هنوز پیاده‌سازی یا تأیید نشده‌اند.
تاریخ: 2026-12-11
مخزن مرجع: `kalaghkocholo/-Civil-Engineering-Solver`
شاخه کاری: `main` בלבד.

## 1. اصل بنیادین تجربه کاربر

کاربر باید بتواند مسئله مهندسی را به روش طبیعی خودش در یک محیط واحد ارائه کند. او نباید مجبور باشد پیش از ورود اطلاعات، مسئله را به «متن»، «نمودار»، «جدول»، «عدد»، «تصویر» یا «ترسیم»های جداگانه تقسیم کند.

**واحد اصلی ورود، یک صفحه/بوم مسئله است؛ نه یک فرم چندمرحله‌ای و نه فهرستی از آیتم‌های اجباری.**

در همان بوم، کاربر می‌تواند آزادانه و با هر ترتیبی:
- با انگشت، قلم یا ماوس بنویسد و ترسیم کند؛
- متن تایپ کند یا دست‌نویس بنویسد؛
- شکل سازه، هندسه، دیاگرام و نمودار رسم کند؛
- اعداد، ابعاد، واحدها و فرمول‌ها را در هر جای صفحه درج کند؛
- جدول را رسم یا وارد کند؛
- عکس، اسکن، PDF و فایل‌های پشتیبانی‌شده را به صفحه اضافه کند؛
- محتوای موجود را جابه‌جا، بزرگ‌نمایی، گروه‌بندی یا اصلاح کند.

این محتواها می‌توانند درهم‌تنیده، هم‌پوشان یا مرتبط با یکدیگر باشند. هیچ انتخاب نوع ورودی نباید شرط شروع کار باشد.

## 2. اصول غیرقابل‌مذاکره

1. **یک بوم، ورودی آزاد:** متن، دست‌نوشته، عدد، شکل، نمودار، جدول و فایل اجزای هم‌زمان یک مسئله‌اند؛ نه مسیرهای انحصاری.
2. **ابزارها اختیاری‌اند:** شبکه، snap، ابزار هندسی، قلم، پاک‌کن و ابزارهای مهندسی برای کمک‌اند؛ کاربر برای شروع مجبور به انتخاب ابزار تخصصی نیست.
3. **حفظ اصل ورودی:** strokeها، متن خام، فایل‌ها، تصاویر، ترتیب و موقعیت اجزا و تاریخچه تغییرات غیرمخرب حفظ شوند.
4. **جدایی ورودی از مدل:** آنچه کاربر روی بوم می‌کشد یا می‌نویسد، مستقیماً مدل حل‌گر نیست. مدل مهندسی جداگانه و قابل ردیابی ساخته می‌شود.
5. **درک یکپارچه:** تشخیص هر جزء باید با توجه به کل صفحه و ارتباطش با سایر اجزا انجام شود؛ OCR یا تشخیص نماد به‌تنهایی کافی نیست.
6. **فرضیه، نه حقیقت:** خروجی AI یک پیشنهاد همراه با شواهد، منشأ، نسخه مدل و وضعیت بازبینی است. confidence به‌تنهایی تأیید مهندسی نیست.
7. **اصلاح در همان محیط:** کاربر بتواند جزء یا رابطه را انتخاب کند و ابزارهای زمینه‌محور مناسب را همان‌جا ببیند؛ بدون بازترسیم یا ورود مجدد کل مسئله.
8. **عدم حدس داده بحرانی:** نوع تکیه‌گاه، اتصال، مقدار، واحد، مقیاس، جهت بار یا فرض فیزیکی مبهم نباید بی‌صدا قطعی شود.
9. **حل پس از تأیید:** فقط یک revision مشخص از مدل که اعتبارسنجی قطعی را گذرانده و صریحاً تأیید شده است می‌تواند به Solver Adapter برسد.
10. **اولویت موبایل و local-first:** ثبت، ویرایش، undo/redo و ذخیره محلی باید مستقل از در دسترس بودن سرویس تشخیص کار کنند. وضعیت آفلاین/آنلاین تشخیص باید شفاف باشد.

## 3. تجربه کاربر و رفتار صفحه

### 3.1 حالت ورود آزاد

- یک فضای کاری بزرگ و قابل pan/zoom، با پس‌زمینه ساده و ابزارهای کم‌مزاحمت.
- نوار ابزار عمومی برای قلم، پاک‌کن، انتخاب، جابه‌جایی، undo/redo و افزودن محتوا؛ ابزارهای تخصصی در لایه ثانویه.
- ورودی‌های صریح و در دسترس برای «بارگذاری فایل»، «انتخاب عکس» و «گرفتن عکس با دوربین»؛ این‌ها فقط روش افزودن محتوا به همان بوم‌اند، نه صفحه یا نوع مسئله جداگانه.
- در موبایل، مسیر دوربین باید با قابلیت‌های واقعی مرورگر/سیستم‌عامل سازگار باشد: دسترسی مستقیم به دوربین در صورت پشتیبانی و مجوز کاربر، و در غیر این صورت فراخوانی دوربین/انتخابگر تصویر سیستم‌عامل به‌عنوان fallback. عدم پشتیبانی نباید مانع افزودن عکس از گالری شود.
- امکان افزودن چند فایل و چند عکس به یک مسئله، حفظ فایل اصلی، نمایش پیش‌نمایش و چیدمان/تغییر اندازه آن‌ها روی بوم.
- نوشتن و ترسیم با touch، stylus و mouse از طریق Pointer Events.
- تایپ متن و ورود عدد در هر جای بوم، بدون تغییر اجباری حالت کلی صفحه.
- امکان قرار دادن چند تصویر/فایل و ترسیم روی یا کنار آن‌ها.
- grid و snap خاموش/روشن‌شدنی؛ هیچ‌کدام نباید کاربر را مجبور به مدل‌سازی CAD کند.

### 3.2 حالت درک و بازبینی

پس از درخواست کاربر یا تحلیل خودکار، Civil می‌تواند لایه‌های تشخیص را روی همان بوم نمایش دهد:
- محدوده متن و فرمول تشخیص‌داده‌شده؛
- خطوط، نقاط، مرزها و اجزای هندسی؛
- نیروها، گشتاورها، بارهای گسترده و تکیه‌گاه‌های پیشنهادی؛
- اعداد، واحدها، ابعاد، محورهای نمودار و سلول‌های جدول؛
- رابطه پیشنهادی میان هر مقدار و جزء مربوط؛
- ابهام‌ها، تعارض‌ها و اطلاعات مفقود.

اصل ورودی خام نباید با overlay تشخیص پوشانده یا جایگزین شود؛ نمایش لایه‌ها باید قابل خاموش/روشن کردن باشد.

### 3.3 ابزارهای اصلاح زمینه‌محور

با انتخاب یک فرضیه یا جزء، ابزار مرتبط ظاهر می‌شود. برای مثال:
- تکیه‌گاه: گیردار، مفصلی، غلتکی، فنر یا نوع پشتیبانی‌شده دیگر؛
- بار: نقطه‌ای، گسترده، گشتاور، جهت، محل اثر، مقدار و واحد؛
- هندسه: اتصال، مختصات، طول، زاویه، سطح یا ضخامت؛
- نمودار: محور، مقیاس، واحد، نقاط و نوع منحنی؛
- جدول: عنوان ستون، ردیف، مقدار و واحد.

این ابزارها راه اصلاح و تأییدند؛ نباید به فرم اجباری اولیه تبدیل شوند. اصلاح صریح کاربر بر فرضیه AI مقدم است و تشخیص مجدد نباید آن را overwrite کند.

## 4. معماری داده پیشنهادی

قرارداد نهایی باید نسخه‌دار و مستقل از موتور تشخیص و حل‌گر باشد. اجزای مفهومی:

- **InputWorkspaceDocument:** شناسه، نسخه schema، عنوان، زمان ایجاد/ویرایش، تنظیمات صفحه و فهرست منابع.
- **CanvasItem:** شناسه پایدار، نوع محتوای خام/واردشده، ترتیب z، تبدیل مختصات، محدوده و metadata.
- **Stroke:** نقاط، زمان، فشار/قلم در صورت پشتیبانی، نوع pointer، ویژگی قلم، ترتیب و وضعیت پاک‌شدن؛ داده خام غیرمخرب.
- **Text/Annotation:** متن تایپ‌شده یا متن خام تشخیص‌داده‌شده، زبان/جهت نوشتار در صورت معلوم بودن، موقعیت و محدوده منبع.
- **SourceAsset:** تصویر/عکس دوربین/عکس گالری/PDF/فایل، نوع MIME، ابعاد، checksum، روش دریافت (file-picker/photo-library/camera/clipboard/import)، زمان دریافت و شناسه ذخیره‌سازی؛ بایت فایل جدا از JSON سند نگهداری می‌شود.
- **RecognitionHypothesis:** نوع پیشنهادی، مقدار/واحد احتمالی، محدوده شواهد، confidence، مدل/نسخه، alternatives و review state.
- **EngineeringEntity/Relation:** موجودیت‌ها و ارتباط‌های مهندسی ساختاریافته، با شناسه پایدار و provenance به محدوده یا منبع اصلی.
- **ModelRevision:** نسخه immutable مدل، نتیجه validator، وضعیت تأیید و parent revision.

مختصات صفحه، مختصات بوم و مختصات فیزیکی/مهندسی باید از هم جدا باشند. تبدیل از پیکسل یا مختصات صفحه به متر نباید بدون مقیاس مرجع یا تأیید کاربر انجام شود.

## 5. جریان پردازش هوشمند

1. ذخیره امن و غیرمخرب محتوای خام بوم.
2. قطعه‌بندی و گروه‌بندی strokeها، متن‌ها و نواحی تصویری.
3. استخراج primitiveهای هندسی، متن، اعداد، واحدها، نمودارها و جدول‌ها.
4. تشخیص نمادها و موجودیت‌های مهندسی به‌صورت فرضیه.
5. استخراج رابطه و ارجاع متقابل بین تمام بخش‌های صفحه.
6. ساخت گراف مهندسی با provenance و وضعیت بازبینی.
7. شناسایی تعارض میان منابع و داده‌های مفقود.
8. پرسش هدفمند درباره ابهام‌هایی که بر مدل یا حل اثر دارند.
9. نمایش مدل و ابزارهای اصلاح در همان محیط.
10. اعتبارسنجی قطعی و تأیید revision؛ سپس تحویل از طریق adapter موجود به حل‌گر واجد صلاحیت.

مدل زبانی یا بینایی حق ندارد مختصات، واحد، شرایط مرزی یا مقدار بحرانی را بدون شواهد بسازد. اگر شواهد کافی نیست، خروجی باید unknown/needs_review باشد.

## 6. معیارهای پذیرش

### تجربه و ثبت
- کاربر بتواند در یک سند واحد متن، دست‌نوشته، شکل، نمودار، عدد، جدول و فایل را با هر ترتیبی ترکیب کند.
- کاربر بتواند از فایل‌گزین دستگاه فایل اضافه کند، از گالری عکس انتخاب کند و در دستگاه‌های مجاز از دوربین عکس مستقیم بگیرد؛ همه در همان سند و بوم نمایش داده شوند.
- چند عکس/فایل در یک مسئله پشتیبانی شوند؛ اصل asset و روش دریافت آن قابل ردیابی باشد.
- هیچ دسته‌بندی یا انتخاب نوع ورودی برای شروع الزامی نباشد.
- touch، قلم و ماوس پشتیبانی شوند؛ pan/zoom، undo/redo، پاک‌کن و انتخاب بدون تغییر مختصات ذخیره‌شده درست کار کنند.
- autosave، بازیابی پس از refresh و export/import نسخه‌دار آزموده شوند.
- ثبت و اصلاح خام در حالت آفلاین کار کند.

### درک و ردیابی
- هر فرضیه به محدوده/منبع دقیق در ورودی اصلی قابل ردیابی باشد.
- ارزیابی جداگانه برای OCR، primitive، نماد، رابطه، مقدار/واحد و exact engineering model انجام شود.
- confidence تا پیش از calibration معتبر، فقط امتیاز اولویت‌بندی بازبینی تلقی شود؛ نه احتمال تضمین‌شده صحت.
- تعارض منابع به‌صورت آشکار گزارش شود و هیچ منبعی بی‌صدا بر دیگری غالب نشود.
- اصلاح کاربر در اجرای مجدد تشخیص حفظ شود.

### ایمنی مهندسی
- هیچ داده بحرانی صرفاً به اتکای confidence تأیید نشود.
- false acceptance خطاهای blocking در مجموعه آزمون پذیرش باید صفر باشد.
- بدون رفع خطاهای blocking و تأیید revision مشخص، فراخوانی حل‌گر ممکن نباشد.
- ورودی خارج از دامنه حل‌گر واجد صلاحیت، به‌وضوح به‌عنوان پشتیبانی‌نشده اعلام شود.

اهداف عددی دقت تشخیص پس از ساخت مجموعه داده نماینده و اندازه‌گیری baseline تعیین می‌شوند؛ درصد دقت از پیش و بدون داده اعلام نمی‌شود.

## 7. مرزبندی نسخه اول

- معماری و قالب سند از ابتدا چندرسانه‌ای و چندنوعی است.
- تجربه ورود از ابتدا آزاد و ترکیبی است؛ نه چند فرم یا شش مسیر مستقل.
- دامنه تشخیص و تبدیل به مدل در نسخه اول می‌تواند مرحله‌ای باشد، اما محدودیت باید شفاف باشد و به‌عنوان محدودیت موتور تشخیص اعلام شود، نه محدودیت بوم ورودی.
- دامنه اولیه حل‌گر فقط بر اساس قابلیت‌های واقعاً پیاده‌سازی‌شده و واجد شواهد انتخاب می‌شود. این سند هیچ دامنه حل‌نشده‌ای را Production-ready اعلام نمی‌کند.
- موتور Rust/WASM، تنظیمات حل‌گر و پیش‌فرض‌های عددی موضوع این workstream نیستند.

## 8. گام‌های اجرایی ورودی

این گام‌ها با پنج لایه معماری محصول هم‌راستا هستند و جایگزین آن‌ها نیستند:

1. **INPUT-00 — تثبیت نیازمندی‌ها و قرارداد سند ورودی:** دامنه تجربه، schema نسخه‌دار، provenance، نسخه‌بندی و معیارهای پذیرش.
2. **INPUT-01 — بوم آزاد موبایل‌محور:** قلم/لمس/ماوس، تایپ، pan/zoom، undo/redo، ابزارهای پایه، افزودن منبع، autosave و بازیابی محلی.
3. **INPUT-02 — لایه‌بندی و سازمان‌دهی غیرتحمیلی:** selection، grouping، z-order، نواحی منبع و ارتباط فضایی بدون اجبار به دسته‌بندی ورودی.
4. **INPUT-03 — درک چندوجهی:** متن و OCR، هندسه، نماد، نمودار، جدول، واحدها و استخراج روابط با شواهد.
5. **INPUT-04 — بازسازی مدل مهندسی:** ساخت graph/domain model قابل‌ویرایش و ردیابی‌شده از کل صفحه.
6. **INPUT-05 — بازبینی و اصلاح زمینه‌محور:** overlay، انتخاب جزء، ابزارهای اصلاح، پرسش‌های هدفمند و تاریخچه revision.
7. **INPUT-06 — اعتبارسنجی و تأیید:** کنترل قطعی، مدیریت تعارض و تأیید صریح revision.
8. **INPUT-07 — اتصال کنترل‌شده به حل‌گر:** فقط یک مسیر تحلیل موجود و واجد شواهد در هر vertical slice؛ بدون تغییر پیش‌فرض یا ارتقای حل‌گر.

### نگاشت به پنج لایه معماری
- Free Engineering Canvas ← INPUT-00 تا INPUT-02
- Multimodal Understanding ← INPUT-03
- Engineering Model Reconstruction ← INPUT-04
- Interactive Model Review ← INPUT-05
- Engineering Validation & Approval ← INPUT-06؛ سپس INPUT-07 برای تحویل به حل‌گر

## 9. شکاف‌های فعلی مخزن که پیش از پیاده‌سازی باید لحاظ شوند

بر اساس بررسی `main` در commit `fcbf1dc40c6c106728dee87e894b93e536d02a22`:
- `src/sketch/schema.ts` و تست آن وجود دارند؛ قرارداد فعلی شامل SketchDocument/Stroke و گراف مهندسی دوبعدی است.
- قرارداد فعلی عمدتاً حول مختصات کارتزین دوبعدی و موجودیت‌های سازه‌ای محدود مانند node، truss-member، load و support ساخته شده است.
- سند عمومی چندمنبعی برای یک صفحه آزاد، مدیریت انواع asset، متن تایپ‌شده، نواحی تصویر، نمودار/جدول و ارتباط cross-source هنوز در قرارداد فعلی دیده نمی‌شود.
- در `src/App.tsx` مسیر اصلی فعلی workspaceهای حل/فرم است؛ بوم آزاد یکپارچه در رابط اصلی وجود ندارد.
- roadmap ترسیم موجود، تشخیص را پیاده‌سازی‌نشده و تأییدنشده معرفی می‌کند.
- بنابراین schema فعلی را باید ارزیابی و در صورت لزوم به‌صورت سازگار توسعه داد؛ نباید فرض کرد قابلیت ترسیم یا تشخیص در محصول حاضر است.

## 10. محدودیت‌های این سند

این سند نیازمندی و معماری هدف است، نه ادعای پیاده‌سازی. هیچ مدل AI، دقت عددی، قابلیت OCR، نمودارخوانی، جدول‌خوانی، تشخیص سازه یا پشتیبانی حل‌گر را پیاده‌سازی‌شده تلقی نمی‌کند. انتخاب فناوری تشخیص، محل اجرای مدل، مدل‌های بینایی/OCR و روش persistence پس از prototype و benchmark انجام می‌شود.


## 11. پیشنهاد اولیه قرارداد داده پس از ممیزی کد فعلی

این بخش پیشنهاد طراحی برای بازبینی است؛ هنوز کد یا schema اجرایی محسوب نمی‌شود.

### 11.1 مرزبندی با قراردادهای فعلی

قرارداد `ProjectDocument` در `src/project.ts` مخصوص مدل حل‌گر است: نسخه‌های 1 تا 4، تعریف تحلیل و مدل دامنه را نگه می‌دارد و سقف فایل وارداتی آن 20 MB است. ذخیره‌سازی فعلی در `src/project-storage.ts` از IndexedDB با پایگاه `civil-engineering-solver`، نسخه DB برابر 1 و object store به نام `projects` استفاده می‌کند.

قرارداد `SketchDocument` فعلی در `src/sketch/schema.ts` فقط strokeها و یک تصویر اختیاری را در مختصات کارتزین دوبعدی با واحد متر نگه می‌دارد؛ فرض آن این است که مختصات جهان، هندسه مهندسی‌اند. این فرض برای بوم آزاد مناسب نیست، چون کاربر ممکن است بدون داشتن مقیاس فیزیکی، در یک صفحه یادداشت کند یا چند منبع را کنار هم قرار دهد.

**تصمیم پیشنهادی:** سند ورودی آزاد را با قرارداد مستقل و نسخه‌دار تعریف کنیم؛ نه اینکه داده خام بوم را داخل `ProjectDocument` یا `SketchDocument` فعلی جا بدهیم. قرارداد فعلی مدل حل‌گر و فایل‌های پروژه باید backward-compatible باقی بمانند.

### 11.2 ساختار مفهومی پیشنهادی

```ts
type InputWorkspaceDocument = {
  format: "CIVIL-INPUT";
  schemaVersion: 1;
  metadata: {
    id: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    revision: number;
    parentRevisionId?: string;
  };
  canvas: {
    coordinateSpace: "logical-canvas";
    origin: "top-left";
    // Canvas coordinates are not metres and are independent of device pixels.
  };
  items: InputCanvasItem[];
  assetRefs: string[];
};

type InputCanvasItem =
  | StrokeItem
  | TypedTextItem
  | AssetPlacementItem
  | ImportedDataItem;
```

این union صرفاً قرارداد ذخیره‌سازی است؛ UI نباید کاربر را وادار کند پیش از نوشتن یا ترسیم، نوع آیتم را انتخاب کند. دست‌نویسِ متن، عدد، نمودار و جدول همگی می‌توانند در ابتدا stroke خام باشند و بعداً توسط موتور درک به فرضیه‌های معنایی تبدیل شوند.

### 11.3 تفکیک دستگاه مختصات

- **Screen coordinates:** مختصات لحظه‌ای نمایشگر؛ هرگز منبع پایدار داده نیست.
- **Canvas coordinates:** مختصات منطقی پایدار آیتم‌ها روی بوم؛ مستقل از اندازه صفحه، zoom و pan.
- **Engineering coordinates:** مختصات فیزیکی/مدل مهندسی، با واحد و تبدیل مشخص.

تبدیل Canvas به Engineering فقط وقتی مجاز است که مقیاس یا نقاط مرجع از داده معتبر استخراج و تأیید شده باشد. zoom/pan فقط view transform است و نباید مختصات خام یا مهندسی را تغییر دهد.

### 11.4 منبع فایل و ذخیره‌سازی

- بایت‌های تصویر، PDF و فایل‌های دیگر به‌صورت asset مستقل (ترجیحاً Blob) ذخیره شوند؛ نه به شکل data URL بزرگ در هر سند.
- سند فقط شناسه asset، MIME، اندازه، checksum و تبدیل/محدوده نمایش آن را نگه دارد.
- capture و autosave محلی باید بدون سرویس AI کار کند.
- پیشنهاد اولیه این است که ذخیره‌سازی بوم و assetها در پایگاه/مخزن جدا از `projects` فعلی انجام شود تا فرمت مدل حل‌گر و مهاجرت پروژه‌های قبلی بی‌دلیل تغییر نکند. تصمیم نهایی پس از prototype ذخیره‌سازی و آزمون quota/بازیابی گرفته شود.
- ارتباط سند ورودی با مدل حل‌گر از طریق شناسه و provenance برقرار شود؛ وجود یا نبود فایل ورودی نباید اعتبار یک ProjectDocument قدیمی را از بین ببرد.

### 11.5 شواهد و provenance عمومی

`evidenceStrokeIds` فعلی برای ورودی چندمنبعی کافی نیست. قرارداد جدید باید بتواند شواهد را به هر یک از این موارد ارجاع دهد:
- شناسه آیتم بوم؛
- بازه stroke یا شناسه stroke؛
- ناحیه مستطیلی/چندضلعی در تصویر یا صفحه PDF؛
- متن تایپ‌شده و بازه کاراکتری؛
- سلول/ردیف/ستون داده واردشده، در صورت وجود ساختار قابل اتکا.

هر RecognitionHypothesis باید مقدار/نوع پیشنهادی، واحد در صورت تشخیص، شواهد، منبع/نسخه مدل، confidence، گزینه‌های جایگزین و review state را داشته باشد. confidence کالیبره‌نشده فقط برای مرتب‌سازی صف بازبینی است.

### 11.6 مدل مهندسی و سند ورودی دو revision مستقل دارند

- ویرایش بوم، revision سند ورودی را تغییر می‌دهد.
- اجرای مجدد تشخیص، نسخه جدیدی از نتایج/فرضیه‌ها می‌سازد و نباید محتوای خام را overwrite کند.
- ویرایش کاربر روی مدل مهندسی، revision مدل جدید می‌سازد و تأیید revision قبلی را باطل می‌کند.
- هر entity/relation مدل باید به منبع ورودی قابل ردیابی باشد.
- `EngineeringGraph` فعلی را می‌توان از نظر قواعد validation reuse کرد، اما provenance باید از stroke-only به source-reference عمومی گسترش یابد؛ این کار باید با schema version جدید و تست مهاجرت انجام شود، نه با شکستن schema v1.

### 11.7 تصمیم‌هایی که پیش از کدنویسی باید تأیید شوند

1. قرارداد ورودی مستقل از `ProjectDocument` فعلی باشد.
2. مختصات بوم واحد فیزیکی نداشته باشد؛ تبدیل به متر/واحد مهندسی در مرحله مدل‌سازی و با شواهد انجام شود.
3. assetهای حجیم جدا از JSON سند ذخیره شوند.
4. provenance به جای stroke-only، هر نوع منبع و محدوده شواهد را پوشش دهد.
5. مدل حل‌گر فقط پس از ساخت revision مهندسی مستقل و تأییدشده ایجاد/به‌روزرسانی شود.


### 11.8 قرارداد ثبت فایل، عکس گالری و دوربین

در قرارداد پیاده‌سازی‌شده‌ی `src/input/schema.ts`، فایل باینری از JSON سند جداست. سند فقط metadata و شناسه asset را نگه می‌دارد و placement آن asset را روی همان بوم ثبت می‌کند.

مقادیر provenance برای روش دریافت:
- `file-picker`: فایل انتخاب‌شده از دستگاه؛
- `photo-library`: تصویر انتخاب‌شده از گالری؛
- `camera`: عکس گرفته‌شده از دوربین؛
- `clipboard`: محتوای تصویری الصاق‌شده؛
- `import`: فایل/منبع واردشده از مسیر دیگر.

UI آینده باید سه اقدام قابل‌تشخیص داشته باشد: بارگذاری فایل، انتخاب عکس و گرفتن عکس. این اقدامات سند یا صفحه جداگانه نمی‌سازند؛ خروجی هرکدام به شکل asset در همان بوم قرار می‌گیرد. امکان افزودن چند asset در یک مسئله الزامی است.

در مرورگر موبایل، دسترسی مستقیم دوربین ممکن است به مجوز، secure context و پشتیبانی دستگاه وابسته باشد. بنابراین پیاده‌سازی باید مسیر مستقیم دوربین را در صورت امکان ارائه کند و در غیر این صورت از انتخابگر رسانه/دوربین سیستم‌عامل fallback بگیرد. اصل عکس و metadata منبع حفظ شود. نوع فایل قابل‌تحلیل و محدودیت حجم در مرحله ingestion و با توجه به quota واقعی دستگاه تعیین می‌شود؛ پیوست‌کردن فایل ناشناخته نباید به معنی ادعای پشتیبانی از تحلیل آن باشد.


## 12. INPUT-00 contract implementation status (2026-12-11)

The first version of the independent contract is now present in:
- `src/input/schema.ts`
- `src/input/schema.test.ts`

It defines a versioned `CIVIL_INPUT_WORKSPACE` document with:
- logical canvas coordinates separate from physical engineering coordinates;
- raw freehand strokes, typed text and asset placements coexisting in one ordered canvas;
- asset metadata with acquisition provenance for `file-picker`, `photo-library`, `camera`, `clipboard` and `import`;
- binary asset bytes explicitly kept outside the JSON document;
- revision identity and deterministic validation;
- JSON parse/serialize validation and tests for a mixed canvas containing handwriting, typed values, a camera image and an uploaded PDF.

The contract intentionally does not define separate semantic item modes for user entry. The `kind` discriminator is an internal persistence representation; the user may draw or write any content without preselecting a category.

The test suite includes mixed-source acceptance, round-trip serialization, camera/gallery/file provenance, missing asset references, duplicate IDs/order, invalid geometry/time, invalid metadata/revision, unknown item kind and malformed JSON.

**Verification status:** GitHub Actions CI run `48659005087` was observed on code commit `ae77ae7aaf45080b322d599c1810156f562abe99`. Dependency installation and TypeScript validation passed; unit/integration tests were still running at the last check, so the contract is not yet marked fully verified. Documentation-only camera requirements were subsequently clarified in this document.

**Implemented in the current input workspace:** the canvas UI, file/gallery/camera pickers, versioned IndexedDB workspace metadata, binary asset persistence using OPFS with IndexedDB Blob fallback, autosave, recovery, and standalone export/import backup. These capabilities are present in code but must not be described as fully verified on every browser until device-level acceptance is complete. **Not implemented:** OCR/vision, graph/table understanding, recognition overlays and model-review controls.


## 13. Storage architecture implementation update (2026-12-17)

The current implementation uses the following separation:
- IndexedDB stores versioned workspace documents and asset metadata.
- OPFS stores original binary asset bytes when available; IndexedDB Blob records remain the fallback. New binary asset records include an optional SHA-256 digest that is verified when the asset is loaded in a browser with Web Crypto support; if verification is unavailable, loading stops rather than silently trusting the bytes. Legacy records without a digest remain readable.
- The browser Storage API is used for quota estimates and an explicit persistent-storage request.
- A standalone `.civinput` backup stores the document and original binary assets. Version 2 backups include SHA-256 digests per asset; version 1 backups remain importable for backward compatibility.
- The storage panel lists saved workspaces, prevents deleting the currently open workspace, and offers explicit deletion of other workspaces.
- OPFS orphan cleanup is explicit and conservative: only unreferenced files older than 24 hours are eligible. Uncertain entries are retained.
- The service worker caches the app shell and fingerprinted static build assets only; arbitrary same-origin GET responses are not cached.

**Verification caveat:** these changes are implementation updates, not a claim of successful TypeScript/build or iOS Safari runtime verification. Browser quota estimates are advisory, persistent storage remains browser-controlled, and user-cleared site data still requires an external backup for recovery.
