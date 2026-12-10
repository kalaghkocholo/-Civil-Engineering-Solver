# نقشه‌راه پژوهش و اجرای ترسیم دست‌آزاد تا مدل مهندسی در Civil

تاریخ مبنا: 2026-12-09  
وضعیت: نقشه‌ی تخصصی زیرمسیر ترسیم دست‌آزاد؛ اجرای آن تابع سند مادر ورودی یکپارچه است. قابلیت تشخیص هنوز پیاده‌سازی یا تأیید نشده است.

سند مادر و ترتیب اجرایی کل سیستم ورودی: [`civil-input-system-requirements-fa.md`](civil-input-system-requirements-fa.md). این نقشه فقط جزئیات capture/recognition ترسیم را پوشش می‌دهد و نباید به‌عنوان مسیر مستقل یا جایگزین بوم آزاد چندرسانه‌ای تلقی شود.

## 1. چشم‌انداز

کاربر با انگشت یا قلم روی بوم دوبعدی، مسئله را آزادانه رسم می‌کند: اعضا و مرزهای هندسه، نقاط/گره‌ها، نیروها و جهت آن‌ها، بارهای گسترده، تکیه‌گاه‌ها، ابعاد، اعداد و توضیحات. Civil نقاشی را تحلیل می‌کند، فرضیه‌های ساختاری را با شواهد و سطح اطمینان پیشنهاد می‌دهد، مدل مهندسی قابل‌ویرایش می‌سازد و تا وقتی کاربر نسخه‌ی مشخصی را صریحاً تأیید نکرده و کنترل‌های اعتبارسنجی پاس نشده‌اند، حل را آغاز نمی‌کند.

این قابلیت Sketch-to-Engineering-Model است؛ نه OCR ساده، نه تشخیص چند نماد مستقل و نه تبدیل تصویر مستقیم به مش.

## 2. اصول غیرقابل‌مذاکره

1. نقاشی خام هرگز دور ریخته نمی‌شود. Strokeها، ترتیب زمانی، مختصات، فشار قلم در صورت دسترسی، تصویر رندرشده و نسخه‌های ویرایش‌شده حفظ می‌شوند.
2. مدل مهندسی از نقاشی جداست. هیچ پیکسل یا stroke مستقیماً ورودی حل‌گر نیست.
3. تشخیص، فرضیه است نه حقیقت؛ confidence به‌تنهایی مجوز حل نیست.
4. هر جزء/رابطه وضعیت proposed، needs_review، confirmed یا rejected دارد.
5. کاربر مرجع نهایی معنای مهندسی است؛ اصلاح جزء، نوع، اتصال، مقدار، واحد و مختصات باید ممکن باشد.
6. اعتبارسنجی مستقل از AI است: هندسه، توپولوژی، واحدها، درجات آزادی، شرایط مرزی و سازگاری بارها با قواعد قطعی بررسی می‌شوند.
7. حل فقط پس از تأیید صریح revision مشخص انجام می‌شود؛ هر تغییر پس از تأیید، آن تأیید را باطل می‌کند.
8. فرم، متن و واردکردن فایل حذف نمی‌شوند؛ اما تجربه‌ی پیش‌فرض جدید بوم دست‌آزاد است.
9. موبایل اول است: لمس، قلم، pan/zoom، نمایشگر کوچک و ذخیره‌ی آفلاین در طراحی لحاظ می‌شوند.
10. دامنه علمی مرحله‌بندی می‌شود؛ ابتدا مسائل دوبعدی محدود با آزمون مرجع، سپس گسترش.

## 3. یافته‌های پژوهشی اولیه

### 3.1 نزدیک‌ترین پژوهش به مسئله Civil

Joffe et al. (2024), A Computer Vision Framework for Structural Analysis of Hand-Drawn Engineering Sketches, Sensors 24(9), 2923, DOI: 10.3390/s24092923.
- چارچوب چهارمرحله‌ای: تشخیص/مکان‌یابی اجزا، خواندن اعداد دست‌نویس، association روابط، ساخت مدل و تحلیل با OpenSees.
- مقاله روی نمودارهای تیر و یک پیاده‌سازی مشخص تمرکز دارد؛ تعمیم آماده به همه سازه‌ها یا مسائل پیوسته را ثابت نمی‌کند.
- با وجود عملکرد بالای بعضی مراحل، فقط 45.0% تصاویر در کل کاملاً درست تحلیل شده‌اند و 55.0% دیگر تا حدی درست بوده‌اند.
- نتیجه: دقت جزءبه‌جزء معادل صحت مدل کامل نیست؛ association و توپولوژی گلوگاه مهم‌اند و اصلاح تعاملی ضروری است.
- منبع: https://www.mdpi.com/1424-8220/24/9/2923

### 3.2 مرور تشخیص دیاگرام‌های مهندسی

Jamieson, Moreno-García & Elyan (2024), A review of deep learning methods for digitisation of complex documents and engineering diagrams, Artificial Intelligence Review 57, 136.
- دیاگرام‌ها ترکیبی از نماد، متن و اتصال/خطوط هستند؛ هرکدام به روش مناسب خود نیاز دارند.
- چالش‌ها: تنوع شکل، هم‌پوشانی، کیفیت ورودی، عدم توازن کلاس‌ها، کمبود داده‌ی برچسب‌خورده و بازیابی توپولوژی/ارتباط.
- نتیجه: pipeline ترکیبی و ارزیابی جداگانه‌ی detection، OCR، relation extraction و graph reconstruction لازم است.
- منبع: https://link.springer.com/article/10.1007/s10462-024-10779-2

### 3.3 داده‌های کمکی

SketchGraphs شامل 15 میلیون sketch پارامتریک CAD با primitiveها و قیود هندسی است؛ برای هندسه و relationها الهام‌بخش است، اما دیتاست آماده‌ی نمادهای سازه‌ای دست‌آزاد نیست. https://arxiv.org/abs/2007.08506

Quick, Draw! شامل 50 میلیون doodle در 345 کلاس با داده‌ی stroke/vector است؛ برای آزمایش عمومی sketch مفید است، اما جایگزین دیتاست نمادها و روابط سازه‌ای نیست. https://github.com/googlecreativelab/quickdraw-dataset

### 3.4 نتیجه پژوهشی

مسیر توصیه‌شده online sketch understanding + vision fallback + deterministic engineering graph reconstruction + human-in-the-loop correction است. از داده‌ی زمانی strokeها استفاده می‌کنیم؛ ولی معماری باید در آینده عکس/اسکن فاقد اطلاعات زمانی را نیز پشتیبانی کند.

## 4. معماری هدف

### A. Sketch Capture Layer
- بوم برداری با Pointer Events و ثبت stroke به‌صورت داده‌ی خام: نقاط، زمان و فشار در صورت پشتیبانی.
- ذخیره‌ی غیرمخرب، autosave، Undo/Redo، پاک‌کن stroke، انتخاب و گروه‌بندی.
- تبدیل مختصات مستقل از پیکسل صفحه: screen/canvas/world coordinates.
- grid و snap اختیاری‌اند؛ کاربر مجبور به انتخاب نماد آماده نیست.

### B. Recognition Pipeline
1. Stroke segmentation و گروه‌بندی.
2. استخراج primitiveهای هندسی: خط، چندخطی، قوس، دایره، نقطه، گوشه و تقاطع.
3. فرضیه‌ی نماد: عضو/مرز صفحه، گره، نیروی متمرکز، بار گسترده، گشتاور، تکیه‌گاه مفصلی/غلتکی/گیردار/فنر، خط اندازه و متن.
4. OCR اعداد، واحدها و توضیحات فارسی/لاتین.
5. استخراج رابطه: اتصال عضو به گره، محل اثر نیرو، جهت بردار، تعلق عدد به بار یا بعد.
6. ساخت گراف مهندسی typed با شناسه پایدار، مختصات، واحد، روابط، confidence و provenance.
7. پرسش هدفمند فقط درباره ابهام مؤثر بر مدل یا حل.

### C. Engineering Model Builder
- تبدیل هندسه دوبعدی به مدل canonical مشترک Civil.
- نگاشت گره‌ها، اعضا، هندسه continuum، شرایط مرزی و بارها به مدل‌های دامنه موجود.
- موارد نامعین/ناسازگار به review می‌روند، نه حدس قطعی.
- تفاوت sketch geometry و analytical idealization (محور عضو در برابر سطح/ضخامت واقعی) باید آشکار و قابل ردیابی باشد.

### D. Review & Correction
- نقاشی خام و overlay تشخیص در لایه‌های جدا.
- انتخاب مستقیم هر جزء و ویرایش نوع/مقدار/واحد/اتصال/مختصات.
- confidence فقط confidence مدل است، نه احتمال صحت مهندسی کالیبره‌شده مگر calibration اثبات شود.
- فهرست موارد نیازمند بررسی، رنگ/نشانگر accessible، version history و Undo/Redo.
- اصلاح کاربر نباید با recognition مجدد overwrite شود.

### E. Deterministic Validation Gate
- کنترل هندسه، توپولوژی، اتصال، واحدها و ابعاد.
- کنترل پشتیبانی درجات آزادی و rigid-body modes.
- کنترل سازگاری بار با محل اثر، نوع تحلیل و فرضیات مدل.
- بررسی کامل بودن ماده، ضخامت و فرض plane stress/plane strain.
- گزارش خطا/هشدار با مسیر اصلاح.
- فقط پس از رفع خطاهای blocking و تأیید revision مشخص، حل فعال شود.

### F. Solver Adapter
Recognition Engine به حل‌گر یا انتخاب فرمول‌بندی دسترسی مستقیم ندارد. مدل نهایی از قرارداد و adapterهای موجود Civil عبور می‌کند. این پروژه مجوز تغییر default solver یا ارتقای Rust/WASM نیست.

## 5. فناوری اولیه

- UI: React + TypeScript فعلی؛ SVG یا Canvas 2D پس از prototype و benchmark انتخاب شود.
- ورودی: Pointer Events برای mouse/touch/pen؛ نگهداری pressure/time در صورت وجود.
- داده: stroke log تغییرناپذیر + engineering graph نسخه‌دار + provenance.
- هندسه: الگوریتم قطعی برای snap، intersection، clustering و constraints؛ ML برای پیشنهاد primitive/symbol و relation.
- Recognition: ابتدا pipeline سبک روی strokeهای آنلاین؛ سپس detector/segmentation برای تصویر raster و handwriting OCR.
- مدل‌های سنگین on-device یا server-assisted فقط پس از benchmark حریم خصوصی، latency، هزینه و offline behavior.
- خروجی مدل‌ها schema-validated و فقط hypothesis است. LLM مجاز به حدس بی‌سند مختصات/شرایط مرزی نیست.
- ثبت و اصلاح sketch و مدل تأییدشده باید محلی کار کند؛ محدودیت inference آفلاین در نسخه نخست شفاف اعلام شود.

## 6. مراحل اجرایی و معیار پذیرش

### SKETCH-00 — معماری، دامنه و قرارداد داده (ACTIVE)
Deliverables: تعریف SketchDocument، Stroke، RecognitionHypothesis، EngineeringEntity، Relation، ReviewState، ValidationIssue و ModelRevision؛ ماتریس traceability از نماد تا نوع دامنه و مسیر حل.
Acceptance:
- هر entity شناسه پایدار و provenance دارد.
- هر پیشنهاد confidence، source model/version و review state دارد.
- مدل مهندسی از stroke مستقل و قابل serialize است.
- تغییر مدل بعد از تأیید، تأیید قبلی را باطل می‌کند.

### SKETCH-01 — بوم دست‌آزاد موبایل‌محور
ثبت stroke، touch/pen، pan/zoom، undo/redo، پاک‌کن، انتخاب و ذخیره محلی؛ تست iOS Safari و Android Chrome، pointercancel، تغییر جهت، pinch zoom.
Acceptance: مختصات پس از zoom/pan پایدار؛ autosave و بازیابی پس از refresh؛ عدم گم‌شدن/تکرار stroke؛ benchmark روی دستگاه واقعی.

### SKETCH-02 — Primitive extraction و graph geometry
تشخیص line/polyline/arc/circle/node-like point/intersection و relationهای هندسی؛ ابتدا قواعد قطعی و ML فقط در صورت برتری benchmark.
Acceptance: precision/recall هر primitive، خطای هندسی، اتصال کاذب و strokeهای روی‌هم روی holdout گزارش شود.

### SKETCH-03 — دیتاست اختصاصی و annotation
نمونه‌های واقعی با رضایت + synthetic rendering از مدل canonical؛ برچسب stroke grouping، symbol class، geometry، text، dimension، relation، topology و engineering ground truth.
Acceptance: جداسازی train/validation/test بر اساس نویسنده/مسئله؛ class balance، مجوز، privacy و exact-model accuracy ثبت شود.

### SKETCH-04 — تشخیص نماد، متن و رابطه
تشخیص اعضا، گره، بار نقطه‌ای/گسترده، گشتاور، تکیه‌گاه‌ها، فنر، ابعاد، OCR عدد و واحد، relation extraction.
Acceptance: confusion matrix، per-class precision/recall، calibration و end-to-end graph accuracy؛ موارد پرریسک به review هدایت شوند.

### SKETCH-05 — مدل‌ساز و صفحه اصلاح
Overlay ویرایش‌پذیر؛ اصلاح جزء/رابطه/مقدار/واحد؛ version history.
Acceptance: اصلاح خطاهای عمدی fixtureها بدون بازترسیم کل مسئله؛ تغییر کاربر توسط recognition overwrite نشود.

### SKETCH-06 — اعتبارسنجی و تأیید
Validator مستقل برای geometry، topology، constraints، units، supports، loads، material completeness و solver capability.
Acceptance: false acceptance خطاهای blocking در مجموعه آزمون تعریف‌شده صفر؛ حل تا تأیید revision غیرممکن.

### SKETCH-07 — اتصال محدود به حل‌گر
یک کلاس تحلیل دوبعدی که از قبل پشتیبانی و آزموده شده انتخاب شود؛ بدون تغییر حل‌گر.
Acceptance: مدل دست‌آزاد و مدل دستی معادل، ورودی یکسان و خروجی همسان در حل‌گر بدهند؛ benchmark، equilibrium و regression پاس شوند.

### SKETCH-08 — گسترش continuum و هندسه پیچیده
مرز صفحه، سوراخ، چند ناحیه، plane stress/plane strain و mesh generation.
Acceptance: هندسه مرجع، کیفیت مش و همگرایی با آزمون مستقل پذیرفته شود.

## 7. سنجه‌های کیفیت

1. Stroke/primitive: segmentation F1، primitive precision/recall و خطای هندسی.
2. Symbol: per-class precision/recall و confusion matrix.
3. Relations/topology: edge F1، اتصال صحیح، relation accuracy و graph edit distance.
4. Engineering end-to-end: exact-model accuracy، صحت مقدار/واحد، شرایط مرزی و نرخ مدل قابل‌حل بدون اصلاح.
5. عملکرد: latency موبایل، حافظه، انرژی، حجم مدل، نرخ نیاز به کمک و زمان اصلاح.

اهداف عددی پس از ساخت baseline و dataset معتبر تعیین می‌شوند، نه با حدس.

## 8. ریسک‌ها و کنترل‌ها

- ابهام فلش: نیرو، اندازه‌گذاری یا خط راهنما؛ relation/context و تأیید لازم.
- توپولوژی: نزدیکی خطوط الزاماً اتصال نیست.
- مقیاس/واحد: از تصویر به‌تنهایی طول واقعی استنتاج نمی‌شود؛ اندازه مرجع یا سؤال لازم.
- تکیه‌گاه: نمادهای دست‌آزاد متنوع‌اند؛ در عدم اطمینان سؤال شود.
- داده کم/عدم توازن: synthetic کافی نیست؛ holdout واقعی و نویسندگان مستقل لازم.
- confidence: تا calibration فقط برای اولویت‌بندی review است.
- خطای مهندسی پنهان: validator مستقل و تأیید revision الزامی.
- موبایل/آفلاین: capture و correction مستقل از inference سنگین کار کند.

## 9. دامنه فاز اول

یک vertical slice قابل‌اعتماد: بوم دست‌آزاد؛ خطوط/نقاط/فلش‌ها و چند نماد پایه؛ اعداد ساده در دامنه کنترل‌شده؛ گراف مهندسی قابل‌ویرایش؛ تأیید و validator؛ اتصال به یک کلاس تحلیل دوبعدی موجود و آزموده‌شده. تشخیص همه سازه‌ها، صفحات پیچیده و سه‌بعدی وعده فاز اول نیست.

## 10. مراجع اولیه

1. Joffe et al. (2024), Sensors 24(9), 2923. https://doi.org/10.3390/s24092923
2. Jamieson et al. (2024), Artificial Intelligence Review 57, 136. https://doi.org/10.1007/s10462-024-10779-2
3. Seff et al. (2020), SketchGraphs. https://arxiv.org/abs/2007.08506
4. Google Quick, Draw! https://github.com/googlecreativelab/quickdraw-dataset

این فهرست مرور نظام‌مند نهایی نیست. پیش از انتخاب مدل یا وابستگی باید نسخه، مجوز، هزینه، عملکرد موبایل و قابلیت تجاری‌سازی جداگانه بررسی شوند.
