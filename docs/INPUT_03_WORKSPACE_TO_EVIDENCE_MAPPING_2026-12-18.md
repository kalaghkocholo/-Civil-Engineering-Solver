# تطبیق قرارداد فعلی Input Workspace با Evidence
تاریخ: 2026-12-18
مبنای بررسی: `main` در commit `b3c8026fdecf0c3cf8a0088d35b9110ea91f4a47`
وضعیت: بررسی ایستا و طرح نگاشت؛ هیچ کد محصولی تغییر نکرده است.

## 1. هدف و مرز این سند

این سند مشخص می‌کند داده‌های واقعی موجود در `src/input/schema.ts` و `src/input/schema-v2.ts` چگونه می‌توانند بدون از دست دادن منبع اصلی به لایه Evidence منتقل شوند.

این سند:
- قرارداد فعلی را مستند می‌کند؛ قرارداد تازه‌ای را به‌عنوان پیاده‌سازی معرفی نمی‌کند.
- تبدیل‌های قطعی و بی‌خطر را از تفسیر معنایی جدا می‌کند.
- هیچ مختصات بوم را به متر یا واحد فیزیکی تبدیل نمی‌کند.
- به‌معنای اجازهٔ پیاده‌سازی یا تغییر solver نیست.

## 2. یافته‌های قطعی از کد فعلی

### 2.1 قرارداد V1

فایل `src/input/schema.ts` این موارد را تعریف می‌کند:

- `InputStrokeItem`: مسیر آزاد شامل نقاط `x,y`، نوع اشاره‌گر، رنگ، ضخامت و زمان ایجاد.
- `InputTextItem`: متن تایپ‌شده، موقعیت، و حالت اختیاری `plain | latex`.
- `InputAssetPlacementItem`: جای‌گذاری یک فایل پیوست روی بوم با موقعیت، اندازه و دوران.
- `InputSymbolItem`: یکی از نمادهای `support-pinned`، `support-fixed`، `support-roller`، `load-force` یا `load-moment`.
- `InputAssetReference`: شناسه و مشخصات فایل؛ بایت‌های فایل در سند JSON ذخیره نمی‌شوند و در مخزن جداگانه نگهداری می‌شوند.

دستگاه مختصات سند V1 صریحاً چنین است:
- kind: `logical-canvas`
- unit: `logical-unit`
- origin: `top-left`

پس مختصات آیتم‌ها مختصات منطقی بوم‌اند؛ نه پیکسل صفحه‌نمایش، نه پیکسل تصویر اصلی و نه مختصات فیزیکی سازه.

### 2.2 قرارداد V2

فایل `src/input/schema-v2.ts` بدون تغییر معنای آیتم‌های V1، قابلیت‌های سازمان‌دهی و ارجاع را اضافه می‌کند:

- `zOrder`: ترتیب نمایش آیتم‌ها از پایین به بالا.
- `groups` و `groupMemberships`: گروه‌بندی آیتم‌ها.
- `sourceRegions`: چندضلعی ناحیه‌ای از فایل اصلی، با مختصات نرمال‌شده.
- `spatialRelationships`: روابط مکانی `contains`، `overlaps`، `adjacent-to` و `points-to`.
- `provenance`: ثبت منشأ و فعالیت‌هایی مانند `captured`، `imported`، `annotated`، `transcribed`، `recognized`، `transformed` و `derived`.

ناحیهٔ منبع دو دستگاه مختصات مشخص دارد:
- تصویر: `image-pixels` با ابعاد پیکسلی اصلی و مبدأ بالا-چپ.
- PDF: `pdf-visible-page` با شمارهٔ صفحه، محدودهٔ قابل‌مشاهده، دوران، `userUnit` و مبدأ بالا-چپ.

چندضلعی ناحیهٔ منبع در بازهٔ نرمال‌شدهٔ `[0,1]` و نسبت به همان `sourceFrame` است؛ این چندضلعی مختصات بوم نیست.

### 2.3 رفتار واقعی ذخیرهٔ ترسیم‌ها

در `InputWorkspace.tsx` شکل فعال ابزار هنگام ترسیم موقتاً نگهداری می‌شود. هنگام پایان ترسیم:
- ابزار support به یک `InputSymbolItem` تبدیل می‌شود.
- خط، بیضی و پیکان و ترسیم آزاد در نهایت به `InputStrokeItem` تبدیل می‌شوند.
- فیلد موقت shape در نوع ذخیره‌شدهٔ `InputStrokeItem` وجود ندارد.
- نمونه‌های زمانی نقاط در مسیر ذخیره‌شده حذف می‌شوند.

بنابراین شکل اولیهٔ ابزار رسم برای خط/بیضی/پیکان پس از ذخیره از قرارداد پایدار قابل بازیابی قطعی نیست. نباید آن را در Evidence به‌عنوان نوع هندسی قطعی ثبت کرد.

## 3. جدول نگاشت Workspace به Evidence

| دادهٔ Workspace | Evidence قابل استخراج بدون حدس | ارجاع به منبع | محدودیت و منع تفسیر |
|---|---|---|---|
| `text` با `mathMode=plain` | متن خام، موقعیت بوم، شناسهٔ آیتم، بازهٔ نویسه‌ای در صورت استخراج قطعه | `canvas-item` یا `text-range` | عدد، واحد، نماد یا جملهٔ مهندسی را فقط با دیدن متن نباید به معنا/پارامتر قطعی تبدیل کرد. |
| `text` با `mathMode=latex` | رشتهٔ LaTeX اصلی، موقعیت بوم، شناسهٔ آیتم | `canvas-item` یا `text-range` | رشتهٔ LaTeX به‌تنهایی تضمین نمی‌کند که فرمول از نظر مهندسی درست یا کامل است. |
| `stroke` | نقاط خام، ترتیب نقاط، ضخامت/رنگ/نوع اشاره‌گر، جعبهٔ محدودکننده و ویژگی‌های هندسی مشتق‌شده | `canvas-item` یا `stroke-range` | معنای خط، عضو سازه‌ای، محور، مرز، نمودار یا دست‌نوشته از نوع stroke معلوم نیست. |
| `symbol` | نوع نماد انتخاب‌شده، موقعیت، اندازه، دوران، رنگ و شناسه | `canvas-item` | نماد تکیه‌گاه/بار هنوز شرط مرزی یا بار حل‌گر نیست؛ گرهٔ اتصال، مقدار، راستا و دستگاه مرجع ممکن است نامعلوم باشند. |
| `asset-placement` | شناسهٔ فایل، موقعیت/اندازه/دوران قرارگیری روی بوم، مشخصات فایل | `asset` و در صورت وجود `asset-region` | محل قرارگیری تصویر روی بوم با مختصات محتوای تصویر یکی نیست. بایت فایل نباید به‌جای شناسه/منبع تکرار شود. |
| `sourceRegion` در V2 | چندضلعی نرمال‌شده، شناسهٔ فایل، نوع دستگاه مختصات و در PDF شمارهٔ صفحه/مشخصات صفحه | `asset-region` با `sourceRegionId` | تبدیل آن به مختصات بوم یا متر فقط با تبدیل صریح و مستند دستگاه مختصات ممکن است. |
| `groupMembership` | عضویت صریح آیتم در گروه | ارجاع به شناسه‌های group و item | گروه صرفاً سازمان‌دهی است؛ به‌خودی‌خود مفهوم عضو، جسم، گره یا مجموعهٔ اجزای سازه‌ای ندارد. |
| `spatialRelationship` | رابطهٔ مکانی صریح ثبت‌شده و دو سر رابطه | شناسهٔ item/group/source-region | `points-to` یا `contains` رابطهٔ معنایی مهندسی یا اتصال توپولوژیک solver را اثبات نمی‌کند. |
| `zOrder` | ترتیب لایه‌های بصری | شناسهٔ آیتم‌ها | ترتیب رسم، ترتیب اتصال یا ترتیب تحلیل نیست. |
| `provenance` | منشأ، فعالیت و عامل ثبت‌شده | شناسه‌های entity/source | منشأ باید حفظ شود؛ این فیلد به‌تنهایی کیفیت یا صحت نتیجه را اثبات نمی‌کند. |

## 4. تبدیل‌های قطعی مجاز در نخستین برش اجرایی

نخستین برش باید روی داده‌های دیجیتال و قطعی موجود تمرکز کند؛ نه OCR و نه تشخیص تصویر.

### 4.1 متن تایپ‌شده

مجاز:
1. کپی عین رشتهٔ `text` در یک Evidence از نوع متن.
2. حفظ `itemId`، شناسهٔ workspace و `revisionId`.
3. حفظ موقعیت متن در دستگاه مختصات logical-canvas.
4. ثبت `mathMode` به‌عنوان metadata منبع.
5. ساخت قطعهٔ متنی با `startChar/endChar` فقط وقتی بازه دقیقاً در رشتهٔ اصلی قابل تعیین باشد.

غیرمجاز بدون مرحلهٔ تفسیر:
- تبدیل خودکار هر رشتهٔ عددی به مقدار مهندسی.
- حدس واحد از متن مجاور یا نام متغیر.
- تبدیل رشتهٔ plain به فرمول.
- تبدیل LaTeX به پارامتر solver بدون parsing، اعتبارسنجی و بازبینی مستقل.

### 4.2 Stroke

مجاز:
1. حفظ کامل آرایهٔ نقاط و ترتیب آن‌ها.
2. حفظ شناسهٔ stroke و ارجاع به کل آیتم یا بازهٔ نقطه‌ها.
3. محاسبهٔ ویژگی‌های هندسی مشتق‌شده مانند bounding box، طول تقریبی مسیر و نقاط ابتدا/انتها، به شرط ثبت آن‌ها به‌عنوان derived evidence و حفظ منبع اصلی.
4. تشخیص هندسهٔ ساده فقط به‌عنوان hypothesis با روش و نسخهٔ الگوریتم مشخص؛ نه جایگزین دادهٔ خام.

غیرمجاز:
- تبدیل stroke به عضو تیر/خرپا یا مرز دامنه صرفاً با توجه به ظاهر.
- بازسازی shape اولیهٔ ابزار line/ellipse/arrow از قرارداد ذخیره‌شده، چون shape در آیتم نهایی ذخیره نشده است.
- تبدیل طول logical به متر بدون مقیاس فیزیکی تأییدشده.

### 4.3 Symbol

مجاز:
1. انتقال `symbolType` به یک Evidence/فرضیهٔ نماد با حفظ شناسه و هندسهٔ بوم.
2. نمایش برچسبی مانند «نماد تکیه‌گاه مفصلی انتخاب‌شده» یا «نماد نیروی انتخاب‌شده» با حفظ این قید که این برچسب فقط نوع نماد UI است.

غیرمجاز:
- ایجاد خودکار گره یا اتصال تکیه‌گاه به گره.
- ساخت مقدار نیرو، گشتاور یا مؤلفه‌های بردار از روی نماد.
- تعیین DOF مقید یا مختصات محور جهانی فقط از نوع نماد.
- فرض‌کردن اینکه نماد دقیقاً روی عضو/گره موردنظر کاربر قرار گرفته است، مگر رابطهٔ اتصال جداگانه تعریف و تأیید شود.

### 4.4 Asset و source region

مجاز:
1. نگهداری asset ID و metadata؛ بایت‌ها در storage اصلی باقی بمانند.
2. پیوند ناحیهٔ منبع به asset ID و frame واقعی آن.
3. برای PDF، حفظ pageIndex و مشخصات visible page.
4. ثبت هر OCR/vision آینده به‌عنوان فعالیت مشتق‌شده از asset یا source region، با نسخهٔ موتور.

غیرمجاز:
- تلقی موقعیت/اندازهٔ placement روی بوم به‌عنوان محدودهٔ اصلی تصویر.
- حذف یا بازنویسی فایل اصلی با خروجی OCR.
- ادغام مختصات PDF، پیکسل تصویر و logical-canvas بدون transform ثبت‌شده و قابل وارسی.

## 5. مرزبندی سه دستگاه مختصات

| دستگاه | تعریف فعلی | کاربرد مجاز |
|---|---|---|
| Logical canvas | logical-unit، مبدأ بالا-چپ؛ بوم پایه در sizing برابر 1600×1000 | موقعیت آیتم‌های Workspace و هندسهٔ ترسیم کاربر |
| Image source | پیکسل‌های اصلی تصویر، مبدأ بالا-چپ | ارجاع ناحیهٔ تصویری و خروجی OCR/vision |
| PDF visible page | محدودهٔ قابل مشاهده پس از دوران، همراه userUnit و pageIndex | ارجاع دقیق به محتوای یک صفحهٔ PDF |

در `src/input/canvas-sizing.ts` تبدیل CSS pixel به logical-unit صرفاً برای نمایش و کنترل اندازهٔ آیتم در بوم انجام می‌شود. این تبدیل، مقیاس مهندسی یا کالیبراسیون فیزیکی نیست.

در `src/domain/model.ts`، مدل مهندسی فعلی مختصات گره را بر حسب متر، مدول را بر حسب پاسکال، سطح مقطع را بر حسب متر مربع و نیروهای گره‌ای را بر حسب نیوتن تعریف می‌کند. هیچ نگاشت خودکار و معتبر از logical-unit به این واحدها در مسیر بررسی‌شده مشاهده نشد.

**قاعده:** تا وقتی کاربر مقیاس/دستگاه مهندسی را تعیین و تأیید نکرده، Evidence فقط مختصات منبع را حفظ می‌کند و Engineering Model نباید مختصات فیزیکی حدس بزند.

## 6. استفادهٔ درست از Recognition Result موجود

فایل `src/input/recognition-schema.ts` هم‌اکنون انواع فرضیهٔ text، number، formula، point، line، shape، symbol، diagram، table، graph، relationship و unknown را تعریف کرده است.

Evidence referenceهای فعلی آن عبارت‌اند از:
- `canvas-item`
- `stroke-range`
- `text-range`
- `asset`
- `asset-region`

هر Recognition Result به `workspaceId` و `inputRevisionId` دقیق مقید است. validator اختلاف شناسه یا revision را رد می‌کند. این رفتار باید حفظ شود.

وضعیت `confirmed` در RecognitionHypothesis فقط وضعیت بازبینی همان فرضیهٔ تشخیص است؛ این وضعیت معادل تأیید مدل مهندسی، تأیید واحدها یا مجوز اجرای solver نیست.

## 7. نگاشت پیشنهادی برای نخستین vertical slice

ترتیب کم‌ریسک:

1. **Workspace snapshot adapter:** فقط از سند V1/V2 معتبر، یک snapshot خواندنی بسازد؛ هیچ تغییری در Workspace ایجاد نکند.
2. **Text evidence adapter:** متن تایپ‌شده را بدون تفسیر معنایی به Evidence تبدیل کند.
3. **Stroke evidence adapter:** مسیر خام و ویژگی‌های هندسی مشتق‌شده را با ارجاع دقیق به stroke حفظ کند.
4. **Symbol evidence adapter:** نوع نماد انتخاب‌شده را به‌صورت annotation evidence ثبت کند؛ نه به‌عنوان شرط مرزی/بار solver.
5. **Asset/source-region adapter:** شناسه و ناحیهٔ منبع را بدون کپی بایت و بدون تغییر دستگاه مختصات پیوند دهد.
6. **Evidence validator:** وجود منبع، محدودهٔ index/character، سازگاری revision و صحت frame را بررسی کند.
7. **نمایش منشأ:** هر Evidence باید امکان بازگشت به آیتم/فایل/ناحیهٔ اصلی را داشته باشد.

پس از این برش، می‌توان parser معنایی متن، OCR، تشخیص دست‌نوشته، نماد و اتصال نمودار را جداگانه اضافه کرد؛ هرکدام با hypothesis، confidence، alternatives و review state.

## 8. نکات معماری که پیش از پیاده‌سازی باید حل شوند

1. **یکپارچگی نسخه:** Workspace V1 و V2 هر دو باید پشتیبانی شوند؛ adapter نباید V1 را صرفاً برای استفاده از sourceRegions به V2 مهاجرت اجباری کند.
2. **محدودهٔ بازه‌ها:** اعتبارسنجی Recognition فعلی بازهٔ stroke/text را با indexهای موجود کنترل می‌کند؛ Evidence باید همین قرارداد را رعایت کند.
3. **شناسهٔ منبع:** شناسهٔ آیتم و شناسهٔ asset دو موجودیت متفاوت‌اند؛ نباید در یک فضای شناسه بدون نوع منبع تفسیر شوند.
4. **مختصات:** نوع دستگاه مختصات باید کنار هر هندسه ذخیره شود؛ عددهای x/y بدون frame کافی نیستند.
5. **منشأ مشتق‌ها:** هر feature یا token مشتق‌شده باید به منبع و عملیات تولیدکننده متصل باشد.
6. **ویرایش منبع:** اگر Workspace revision عوض شد، Evidence و Recognition متصل به revision قدیمی نباید بی‌صدا به revision جدید منتقل شوند.
7. **تأیید نهایی:** وضعیت review فرضیه‌ها، وضعیت اعتبارسنجی Engineering Model و مجوز اجرای solver سه مفهوم جدا هستند.

## 9. وضعیت فعلی در برابر طرح

| قابلیت | وضعیت مشاهده‌شده |
|---|---|
| قرارداد Workspace V1/V2 | موجود |
| متن تایپ‌شده و LaTeX | موجود به‌عنوان محتوای خام |
| مسیرهای آزاد و نقاط stroke | موجود |
| نمادهای انتخابی support/load | موجود به‌عنوان annotation |
| پیوست تصویر/PDF و storage جداگانه | موجود |
| ناحیهٔ منبع تصویر/PDF در V2 | موجود |
| گروه‌بندی و روابط مکانی | موجود |
| Recognition hypotheses و review state | قرارداد و پنل بازبینی موجود |
| OCR/vision provider زنده در مسیر بررسی‌شده | مشاهده نشد |
| استخراج خودکار معنای سازه‌ای از متن/ترسیم | مشاهده نشد |
| Evidence Document کامل و adapter واقعی | هنوز پیاده‌سازی نشده |
| Engineering Model Graph قابل ویرایش | هنوز اثبات/پیاده‌سازی نشده |
| approval gate نهایی متصل به solver | در زیرسیستم ورودی بررسی‌شده مشاهده نشد |

## 10. منابع کد بررسی‌شده

- `src/input/schema.ts`
- `src/input/schema-v2.ts`
- `src/input/InputWorkspace.tsx`
- `src/input/canvas-sizing.ts`
- `src/input/recognition-schema.ts`
- `src/domain/model.ts`
- `package.json`

## 11. نتیجه و گام بعد

اولین گام پیاده‌سازی کم‌خطر باید یک adapter فقط‌خواندنی برای **متن تایپ‌شده و strokeهای ذخیره‌شده** باشد؛ زیرا این دو نوع داده بدون نیاز به OCR یا سرویس خارجی در دسترس‌اند. اما قبل از ساخت adapter باید قرارداد Evidence پیشنهادی با الگوی validatorهای دستی فعلی در مخزن تطبیق داده شود؛ در `package.json` وابستگی Zod یا Valibot دیده نشد و قراردادهای بررسی‌شده از typeهای TypeScript و validatorهای دستی استفاده می‌کنند.

این مرحله هنوز انجام نشده است. هیچ فایل محصولی، schema موجود، solver یا دادهٔ کاربر تغییر نکرده است. هیچ تست، build، typecheck، lint یا benchmark اجرا نشده است.


## 12. تطبیق با معماری ذخیره‌سازی و اعتبارسنجی موجود

بررسی تکمیلی این فایل‌ها انجام شد:
- `src/input/recognition-session.ts`
- `src/input/recognition-storage.ts`
- `src/input/recognition-schema.ts`
- `src/input/storage.ts`
- `src/input/editor-state.ts`

### 12.1 الگوی اعتبارسنجی

در قراردادهای بررسی‌شده، اعتبارسنجی با typeهای TypeScript و توابع دستی انجام می‌شود:
- `validateInputWorkspaceDocument`
- `validateInputWorkspaceDocumentV2`
- `validateRecognitionResultSet`
- parserهای JSON که ابتدا parse می‌کنند و سپس validator را اجرا می‌کنند.

در `package.json` وابستگی Zod یا Valibot دیده نشد. بنابراین Evidence نباید بدون دلیل یک کتابخانهٔ schema جدید وارد کند. پیشنهاد فعلی: همان الگوی typeهای discriminated union، guardهای کوچک `unknown` و validator دستی با issueهای دارای `code/severity/message` حفظ شود. این یک تصمیم سازگاری معماری است، نه الزام همیشگی برای تمام بخش‌های آینده.

### 12.2 الگوی revision-bound

Recognition موجود سه رفتار مهم دارد:
1. نتیجه به زوج دقیق `workspaceId + inputRevisionId` متصل است.
2. نتیجهٔ متعلق به workspace دیگر یا revision قدیمی با وضعیت مشخص رد می‌شود؛ به revision جدید منتقل نمی‌شود.
3. ذخیرهٔ Recognition سند اصلی Workspace را تغییر نمی‌دهد.

همچنین ذخیره‌سازی Recognition در IndexedDB جداگانه با کلید مرکب `[workspaceId, inputRevisionId]` انجام می‌شود. بارگذاری فقط sidecar همان revision را می‌خواند و پیش از ذخیره، انطباق نتیجه با منبع بررسی می‌شود.

این الگو برای Evidence مناسب است؛ اما بهتر است helperهای Recognition بی‌دلیل به Evidence وابسته نشوند. Evidence می‌تواند قرارداد هویت revision-bound مستقل و هم‌معنا داشته باشد، یا بعداً یک helper عمومی و واقعاً مشترک طراحی شود.

### 12.3 جداسازی دادهٔ خام و sidecar

Workspace در پایگاه `civil-input-workspaces` ذخیره می‌شود و فایل‌های binary در store جداگانهٔ asset با مسیر OPFS/IndexedDB مدیریت می‌شوند. Recognition نیز sidecar مستقل دارد.

برای Evidence:
- بایت تصویر/PDF و دادهٔ خام Workspace نباید دوباره کپی شوند.
- Evidence فقط derived data و reference به منبع را نگه دارد.
- هر رکورد Evidence باید workspace ID و revision ID دقیق داشته باشد.
- تغییر revision نباید Evidence قدیمی را به سند جدید منتقل کند.
- اگر Evidence قابل بازتولید است، حذف/بازسازی sidecar نباید به فایل اصلی یا Workspace صدمه بزند.

### 12.4 انتخاب persistence برای نخستین برش

دو گزینهٔ قابل بررسی وجود دارد:

**گزینه A — محاسبهٔ موقت و بدون persistence**
- adapter روی snapshot فعلی اجرا می‌شود.
- Evidence فقط در حافظه برای ساخت Recognition hypothesis یا نمایش استفاده می‌شود.
- هیچ پایگاه داده یا مسیر مهاجرت تازه‌ای اضافه نمی‌شود.
- برای اثبات mapping و اجرای vertical slice کم‌ریسک‌تر است.

**گزینه B — sidecar محلی مستقل**
- پایگاه دادهٔ جداگانه و کلید مرکب workspace/revision ایجاد می‌شود.
- فایل‌های binary و Workspace دوباره ذخیره نمی‌شوند.
- برای cache یا خروجی مشتق‌شدهٔ قابل استفادهٔ مجدد مناسب است.
- چرخهٔ versioning، quota، stale records و پاک‌سازی باید جداگانه طراحی شود.

پیشنهاد مرحله‌ای: نخست گزینه A برای adapter قطعی متن و stroke؛ فقط پس از اثبات نیاز به cache پایدار، گزینه B. ارتقای نسخهٔ دیتابیس Recognition صرفاً برای افزودن Evidence توصیه نمی‌شود، چون sidecar فعلی می‌تواند بدون تغییر schema خود باقی بماند.

### 12.5 قرارداد ورودی/خروجی adapter

امضای مفهومی پیشنهادی، نه کد نهایی:

- ورودی: `InputWorkspaceDocumentAny` معتبر.
- خروجی: `EvidenceDocument` نسخه‌دار و فقط‌خواندنی، مقید به `workspaceId` و `inputRevisionId`.
- هر evidence item: شناسهٔ پایدار در محدودهٔ همان snapshot، نوع داده، source reference، coordinate frame در صورت وجود، و منشأ/روش استخراج.
- adapter نباید Workspace را mutate کند، revision بسازد، فایل binary را بخواند مگر آنکه آن مرحله صریحاً لازم باشد، یا solver را فراخوانی کند.
- اجرای مجدد روی همان ورودی باید خروجی قطعی و قابل مقایسه تولید کند؛ برای این منظور تولید ID تصادفی در مسیر استخراج باید یا حذف شود یا از شناسه/محتوای منبع به‌صورت deterministic مشتق گردد.

### 12.6 آزمون‌های آینده (فعلاً اجرا نمی‌شوند)

وقتی کاربر اجرای آزمون‌ها را مجاز کند، آزمون‌های واحد adapter باید دست‌کم این موارد را پوشش دهند:
- متن plain با Unicode فارسی/لاتین و متن چندخطی.
- متن LaTeX و حفظ عین رشته.
- stroke با نقاط و بازه‌های معتبر/نامعتبر.
- strokeهای خط/بیضی/پیکان ذخیره‌شده بدون فرض‌کردن shape اولیه.
- نمادهای support/load بدون تولید خودکار شرط مرزی یا مقدار نیرو.
- سند V1 و V2.
- revision mismatch و workspace mismatch.
- حفظ source reference پس از edit/undo/redo و عدم rebind.
- نبود هرگونه تبدیل logical-unit به SI.

هیچ‌یک از این آزمون‌ها در این مرحله اجرا نشده‌اند.


## 13. مشخصات اجرایی دقیق‌تر برای adapter نخست

این بخش پس از تطبیق مستقیم typeها و validatorهای فعلی اضافه شده است.

### 13.1 نوع ورودی و dispatch

adapter باید ورودی را از نوع `InputWorkspaceDocumentAny` بگیرد و بر اساس `schemaVersion` فقط خواندن سند معتبر را بپذیرد. هیچ migration ضمنی انجام ندهد.

برای هر آیتم:
- `kind=text`: یک evidence خام متنی.
- `kind=stroke`: یک evidence خام مسیر.
- `kind=symbol`: فعلاً خارج از نخستین برش متن/stroke؛ بعداً به‌عنوان annotation evidence.
- `kind=asset-placement`: فعلاً فقط ارجاع به asset؛ استخراج محتوای فایل خارج از برش اول.

### 13.2 پیشنهاد خروجی اولیه

قرارداد Evidence نهایی هنوز باید با تصمیم‌های schema proposal تطبیق داده شود؛ اما حداقل داده‌های لازم برای هر رکورد عبارت‌اند از:

- `id`: شناسهٔ evidence در همان سند خروجی.
- `kind`: حداقل `text-source` یا `stroke-source`.
- `source`: ارجاع discriminated به `itemId` و نوع آیتم.
- `workspaceId` و `inputRevisionId`: هویت دقیق سند منبع.
- `coordinateSpace`: برای هندسهٔ stroke مقدار صریح `logical-canvas`، با واحد `logical-unit` و مبدأ `top-left`.
- `payload`: متن/حالت ریاضی یا نقاط خام مسیر؛ بدون حذف دادهٔ اصلی.
- `derivation`: برای ویژگی‌های مشتق‌شده، نام عملیات و نسخهٔ آن؛ برای کپی مستقیم، عملیات `identity-copy`.

Evidence از متن نباید مختصات هندسی ساختگی بگیرد؛ Evidence از stroke نیز نباید متن تشخیص‌داده‌شده یا نوع سازه‌ای ساختگی داشته باشد.

### 13.3 نگاشت دقیق متن

از `InputTextItem` این داده‌ها عیناً منتقل شوند:
- `id`
- `text`
- `mathMode`؛ اگر مقدار وجود ندارد، معنای legacy متن معمولی حفظ شود و مقدار منبع به‌صورت «غایب» ثبت شود، نه اینکه سند اصلی mutate شود.
- `position`
- `rotationDeg`، `fontSize` و `color` فقط به‌عنوان metadata نمایش/منبع، نه ویژگی مهندسی.

در نخستین adapter، متن به token، عدد، واحد، فرمول یا پارامتر مهندسی شکسته نشود. چنین شکستی متعلق به parser/recognition مرحلهٔ بعد است.

### 13.4 نگاشت دقیق stroke

از `InputStrokeItem` این داده‌ها حفظ شوند:
- `id` و `sequence`
- آرایهٔ کامل `points` با ترتیب اصلی
- فیلدهای اختیاری هر نقطه مانند `t`، `pressure`، `tiltX` و `tiltY`
- `pointer`، `color`، `width` و `createdAt`
- فیلد `erased` در صورت وجود

تا زمانی که رفتار نمایش/حذف آیتم‌های `erased` در تمام مسیرهای Workspace به‌طور کامل بررسی نشده، adapter نباید آن‌ها را بی‌صدا حذف کند یا به‌عنوان محتوای فعال قطعی تلقی کند. در برش نخست، وضعیت erased باید بدون تغییر منتقل شود و مصرف‌کننده بتواند آن را از مسیر فعال جدا کند.

Bounding box یا طول مسیر، اگر اضافه شوند، مشتق و قابل بازتولیدند؛ نباید جایگزین نقاط اصلی شوند. در نسخهٔ نخست می‌توان این ویژگی‌ها را اصلاً تولید نکرد تا دامنهٔ تغییر کوچک بماند.

### 13.5 قرارداد بازه‌ها در Recognition

Recognition فعلی دو نوع range دارد:
- `text-range`: اعتبارسنجی اجازه می‌دهد `endChar === text.length` باشد؛ با شرط `endChar > startChar`. این با قرارداد بازهٔ نیمه‌باز `[startChar, endChar)` سازگار است.
- `stroke-range`: اعتبارسنجی اجازه می‌دهد `endPointIndex === points.length - 1` باشد؛ با شرط `endPointIndex > startPointIndex`. بنابراین endPointIndex عملاً می‌تواند index آخرِ شامل‌شده باشد.

در کد فعلی، نام فیلدها به‌تنهایی inclusive/exclusive بودن را مستند نمی‌کند. برای جلوگیری از خطای off-by-one:
1. adapter نخست باید ارجاع به کل `canvas-item` را ترجیح دهد.
2. اگر range لازم شد، قرارداد موجود Recognition را تغییر ندهد.
3. هر helper جدید range باید صریحاً convention خود را در نام/مستندات تعیین کند.
4. تغییر احتمالی convention موجود فقط با migration/versioning و تست مستقل مجاز است.

### 13.6 شناسه‌سازی و قطعی‌بودن

شناسهٔ Evidence نباید در هر بار اجرای adapter تصادفی عوض شود؛ زیرا خروجی تکراری روی یک revision باید قابل مقایسه باشد. راهکار پیشنهادی برای طراحی:
- شناسه از revision منبع + نوع evidence + شناسهٔ آیتم + نسخهٔ adapter به‌صورت deterministic مشتق شود؛ یا
- اگر ID تصادفی برای storage لازم است، یک کلید طبیعی پایدار جداگانه برای deduplication نگهداری شود.

این انتخاب باید پیش از persistence تثبیت شود. در حالت موقت/بدون persistence، استفاده از شناسهٔ پایدار مشتق‌شده ساده‌تر است.

### 13.7 خطاها و validator

Evidence validator باید دست‌کم این موارد را کنترل کند:
- فرمت و schemaVersion شناخته‌شده.
- workspaceId و inputRevisionId غیرخالی.
- وجود source item با همان ID و همان kind در snapshot مبنا.
- متن payload دقیقاً با منبع مطابقت داشته باشد، یا در صورت وجود مشتق، رابطهٔ مشتق با منبع صریح باشد.
- تمام مختصات و ویژگی‌های عددی finite باشند.
- برای stroke، حداقل نقاط و indexهای معتبر بر اساس validator Workspace حفظ شوند.
- coordinate frame با نوع داده سازگار باشد.
- هر Evidence فقط یک منبع معتبر و قابل حل داشته باشد؛ مگر اینکه قرارداد مشتق چندمنبعی را صریحاً پشتیبانی کند.

Issueها با الگوی فعلی مخزن `code`، `severity` و `message` داشته باشند و در صورت لزوم `itemId`/شناسهٔ Evidence را ذکر کنند.

### 13.8 خروجی مورد انتظار از نخستین برش

برای یک سند نمونه، اجرای adapter باید:
- برای هر text item دقیقاً یک text-source Evidence بسازد.
- برای هر stroke item دقیقاً یک stroke-source Evidence بسازد.
- تعداد و ترتیب نقاط را تغییر ندهد.
- هیچ واحد فیزیکی یا معنی سازه‌ای تولید نکند.
- هیچ asset binary را بارگذاری یا کپی نکند.
- هیچ revision، history یا workspace را تغییر ندهد.
- برای ورودی یکسان و نسخهٔ یکسان adapter، خروجی معادل و deterministic بسازد.

## 14. مواردی که هنوز نیازمند تصمیم/بازرسی‌اند

1. رفتار دقیق `erased` در نمایش و تعامل با strokeها باید در مسیرهای کامل UI بررسی شود؛ تا آن زمان فیلد حفظ شود و حذف خودکار انجام نشود.
2. قرارداد نهایی شناسهٔ Evidence و نسخهٔ adapter باید پیش از persistence تعیین شود.
3. rangeهای stroke موجود احتمالاً end-inclusive هستند؛ باید در مستندات خود schema شفاف شوند، ولی در این مرحله schema تغییر نمی‌کند.
4. adapter باید برای V1 و V2 با type مشترک کار کند؛ نباید migration ضمنی ایجاد کند.
5. این مشخصات هنوز design-only است؛ هیچ فایل source تغییر نکرده است.


## 15. اصلاح مرز معماری: Source Snapshot با Evidence استخراج‌شده یکی نیست

بازبینی هم‌زمان قرارداد پیشنهادی Evidence و Recognition یک ناسازگاری مهم را آشکار کرد که باید پیش از پیاده‌سازی رفع شود:

- قرارداد پیشنهادی `EvidenceDocument` در سند `INPUT_EVIDENCE_AND_ENGINEERING_GRAPH_SCHEMA_PROPOSAL_2026-12-18.md` فیلد اجباری `recognitionResultSetId` دارد.
- اما نخستین adapter موردنظر فقط داده‌های خام متن و stroke را از Workspace می‌خواند؛ این مرحله OCR، تشخیص دست‌خط یا استخراج معنایی انجام نمی‌دهد و به‌تنهایی RecognitionResultSet تولید نمی‌کند.
- بنابراین نامیدن خروجی نخستین adapter به‌عنوان `EvidenceDocument` نهایی، یا پرکردن ساختگی `recognitionResultSetId`، از نظر معنایی نادرست است.

### 15.1 تفکیک پیشنهادی دو مرحله

**مرحله A — Workspace Evidence Snapshot (موقت و فقط‌خواندنی)**

یک ساختار داخلی و غیرماندگار، متصل به `workspaceId + inputRevisionId`، برای دسترسی کنترل‌شده به محتوای خام ایجاد شود. این snapshot:
- برای هر text item محتوای عیناً ذخیره‌شده و metadata منبع را ارائه می‌کند.
- برای هر stroke item تمام نقاط و metadata خام را ارائه می‌کند.
- source referenceهای قابل حل به Workspace اصلی را نگه می‌دارد.
- وضعیت اختیاری `erased` را حفظ می‌کند؛ آن را نه حذف می‌کند و نه فعال/قابل‌مصرف فرض می‌کند.
- هیچ OCR، tokenization، تفسیر عدد/واحد، تشخیص شکل یا معنای سازه‌ای انجام نمی‌دهد.
- در برش نخست در حافظه می‌ماند و پایگاه داده یا فرمت export جدید نمی‌سازد.

این snapshot «Evidence استخراج‌شده» نیست؛ صرفاً نمایی تایپ‌شده و امن از منبع خام برای مصرف‌کنندهٔ بعدی است. اگر Recognition schema بتواند مستقیماً با ارجاع‌های `canvas-item`، `text-range` و `stroke-range` به Workspace متصل شود، نباید payload خام را بی‌دلیل دوباره کپی کرد.

**مرحله B — Extracted Evidence Document (پس از Recognition)**

فقط وقتی یک RecognitionResultSet معتبر و مقید به همان workspace/revision موجود باشد، مرحلهٔ استخراج می‌تواند EvidenceDocument پیشنهادی را بسازد و `recognitionResultSetId` واقعی را ثبت کند. هر متن OCR، token، خط، نقطه، نماد یا جدول باید به منبع دقیق و عملیات استخراج پیوند داشته باشد.

اگر در آینده لازم شد Evidence مستقل از Recognition نیز ذخیره شود، باید یک قرارداد جداگانه با هویت و چرخهٔ عمر روشن طراحی شود؛ نباید فیلد اجباری Recognition را با شناسهٔ ساختگی دور زد یا آن را بدون تصمیم versioning اختیاری کرد.

### 15.2 اثر بر نخستین vertical slice

ترتیب اصلاح‌شده:
1. اعتبارسنجی سند Workspace V1/V2 و ساخت snapshot فقط‌خواندنی در حافظه.
2. نگاشت text/stroke به رکوردهای source snapshot با ارجاع مستقیم به آیتم اصلی.
3. امکان مصرف snapshot توسط recognition provider یا مسیر ورود دستی RecognitionResultSet.
4. اعتبارسنجی RecognitionResultSet نسبت به همان revision.
5. ساخت EvidenceDocument مشتق‌شده فقط در مرحله‌ای که RecognitionResultSet واقعی در دسترس است.

در نتیجه، «یک رکورد برای هر text/stroke» در بخش 13.8 به رکوردهای **source snapshot** اشاره دارد، نه به فرضیهٔ تشخیص یا Evidence استخراج‌شده. این اصلاح مانع از آن می‌شود که کپی دادهٔ خام به‌اشتباه به‌عنوان OCR یا semantic extraction گزارش شود.

## 16. نتایج بازرسی تکمیلی رفتار Stroke و rangeها

بازبینی مسیر پاک‌کن و validatorها، تصمیم‌های بخش‌های 13 و 14 را دقیق‌تر می‌کند:

- نوع `InputStrokeItem` فیلد اختیاری `erased?: boolean` دارد؛ اما مسیر فعلی پاک‌کن در `InputWorkspace.tsx` عمدتاً با `eraseStrokeSegments` نقاط را حذف/قطعه‌قطعه می‌کند و strokeهای کاملاً پاک‌شده را از آرایهٔ آیتم‌ها کنار می‌گذارد. پس وجود فیلد `erased` به‌تنهایی به معنای آن نیست که UI فعلی همهٔ strokeهای پاک‌شده را به شکل tombstone نگه می‌دارد.
- اگر آیتمی با `erased: true` از دادهٔ ورودی دیده شد، snapshot باید همان مقدار را حفظ کند و تفسیر فعال/غیرفعال را به مصرف‌کننده واگذار کند. adapter نباید فیلد را حذف یا مقدار آن را تغییر دهد.
- validator فعلی `text-range` شرط `endChar <= text.length` و `endChar > startChar` دارد؛ پس بازه نیمه‌باز `[startChar, endChar)` است.
- validator فعلی `stroke-range` شرط `endPointIndex < points.length` و `endPointIndex > startPointIndex` دارد؛ پس اندیس انتهایی یک نقطهٔ معتبر و شامل‌شده است. ارجاع به کل `canvas-item` همچنان انتخاب ساده‌تر و کم‌خطاتر برای برش نخست است.

این موارد از بازرسی ایستای کد به دست آمده‌اند؛ هیچ آزمون یا اجرای UI برای تأیید runtime انجام نشده است.

## 17. وضعیت پس از این بازبینی

- مرز بین دادهٔ خام Workspace، Recognition hypothesis و Extracted Evidence روشن‌تر شد.
- نخستین adapter به‌عنوان snapshot موقت و فقط‌خواندنی تعریف می‌شود، نه تولیدکنندهٔ Recognition یا OCR.
- قرارداد Evidence نهایی همچنان به RecognitionResultSet واقعی و revision دقیق آن وابسته می‌ماند.
- هیچ schema موجود، کد محصول، solver، دادهٔ کاربر یا فایل binary تغییر نکرده است.
- هیچ تست، build، typecheck، lint، benchmark یا CI اجرا نشده است.

## 18. قرارداد دقیق پیشنهادی WorkspaceEvidenceSnapshot v1

این بخش قرارداد اجرایی snapshot را با typeهای واقعی مخزن منطبق می‌کند. هنوز پیشنهاد طراحی است و نباید بدون اجازه به فایل source منتقل شود.

### 18.1 مسئولیت و مرز

تابع پیشنهادی `createWorkspaceEvidenceSnapshot(value: unknown)` فقط یک نمای موقت و فقط‌خواندنی از سند معتبر Workspace می‌سازد. این تابع:
- V1/V2 را بدون migration و با validator رسمی همان نسخه می‌پذیرد.
- فقط text و stroke را به‌عنوان source itemهای برش اول وارد `items` می‌کند.
- برای symbol و asset-placement رکورد omission صریح تولید می‌کند تا حذف از این برش پنهان نماند.
- هیچ OCR، tokenization، parsing عدد/واحد، تشخیص هندسه، تولید Recognition hypothesis یا solver mapping انجام نمی‌دهد.
- هیچ فایل binary را نمی‌خواند و هیچ IndexedDB/OPFS یا storage دیگری را لمس نمی‌کند.
- سند Workspace، revision، history، آرایه‌ها یا pointها را mutate نمی‌کند.
- در هر اجرا خروجی هم‌ارز و قطعی برای همان ورودی می‌دهد؛ ID تصادفی یا timestamp تازه تولید نمی‌کند.

### 18.2 نوع خروجی مفهومی

```ts
type WorkspaceEvidenceSnapshot = {
  format: "CIVIL_WORKSPACE_EVIDENCE_SNAPSHOT";
  snapshotVersion: 1;
  source: {
    workspaceId: string;
    inputRevisionId: string;
    workspaceSchemaVersion: 1 | 2;
  };
  coordinateSpace: {
    kind: "logical-canvas";
    unit: "logical-unit";
    origin: "top-left";
  };
  sourceAssets: readonly InputAssetReference[];
  items: readonly WorkspaceSourceSnapshotItem[];
  omittedItems: readonly {
    itemId: string;
    sourceKind: "symbol" | "asset-placement";
    sourceOrder: number;
    paintOrder: number;
    reason: "not-in-first-slice";
  }[];
  v2Context?: {
    zOrder: readonly string[];
    groups: readonly InputCanvasGroupV2[];
    groupMemberships: readonly InputGroupMembershipV2[];
    sourceRegions: readonly InputSourceRegionV2[];
    spatialRelationships: readonly InputSpatialRelationshipV2[];
    provenance: readonly InputProvenanceRecordV2[];
  };
};

type WorkspaceSourceSnapshotBase = {
  sourceRef: { kind: "canvas-item"; itemId: string };
  sourceOrder: number;
  paintOrder: number;
  sequence: number;
  createdAt: string;
};

type WorkspaceTextSourceSnapshot = WorkspaceSourceSnapshotBase & {
  kind: "text-source";
  payload: {
    text: string;
    mathMode?: "plain" | "latex";
    position: { x: number; y: number };
    fontSize?: number;
    color?: string;
    rotationDeg?: number;
  };
};

type WorkspaceStrokeSourceSnapshot = WorkspaceSourceSnapshotBase & {
  kind: "stroke-source";
  payload: {
    points: readonly InputStrokePoint[];
    pointer: "touch" | "pen" | "mouse" | "unknown";
    color: string;
    width: number;
    erased?: boolean;
  };
};

type WorkspaceSourceSnapshotItem =
  | WorkspaceTextSourceSnapshot
  | WorkspaceStrokeSourceSnapshot;

type WorkspaceEvidenceSnapshotResult =
  | {
      ok: true;
      snapshot: WorkspaceEvidenceSnapshot;
      issues: readonly InputWorkspaceValidationIssue[];
    }
  | {
      ok: false;
      issues: readonly InputWorkspaceValidationIssue[];
    };
```

این قطعه قرارداد مفهومی است: importها و نام دقیق typeها باید هنگام پیاده‌سازی با exportهای واقعی فایل‌های `schema.ts` و `schema-v2.ts` تطبیق داده شوند. `InputWorkspaceValidationIssue` در V1/V2 هم‌اکنون تعریف شده و استفاده از همان issue shape ترجیح دارد.

### 18.3 اعتبارسنجی و dispatch نسخه

ترتیب اجرای تابع باید دقیقاً چنین باشد:

1. اگر ورودی object نیست، خروجی `ok: false` با issue کد `INVALID_DOCUMENT`.
2. اگر `schemaVersion === 1`، فقط `validateInputWorkspaceDocument(value)` اجرا شود.
3. اگر `schemaVersion === 2`، فقط `validateInputWorkspaceDocumentV2(value)` اجرا شود.
4. برای هر نسخهٔ ناشناخته، issue با کد `UNSUPPORTED_SCHEMA_VERSION` برگردد.
5. اگر هر issue با severity برابر `error` وجود داشت، snapshot ساخته نشود.
6. اگر خطای اعتبارسنجی وجود نداشت، تبدیل انجام شود و warningهای احتمالی در `issues` نتیجه حفظ شوند.

نباید برای dispatch ابتدا V1 را روی V2 اجرا کرد، نباید `schemaVersion` ورودی را موقتاً بازنویسی کرد، و نباید V1 را برای ساخت snapshot به V2 مهاجرت داد. validator خود V2 از قبل invariants پایه V1 را بدون mutate کردن سند بازاستفاده می‌کند.

### 18.4 ترتیب منبع و ترتیب نمایش

برای هر آیتم دو index مستقل نگهداری شود:

- `sourceOrder`: index آیتم در آرایهٔ اصلی `document.items`. این ترتیب برای بازتولید ترتیب منبع و خروجی قطعی حفظ می‌شود.
- `paintOrder`: ترتیب بصری واقعی آیتم در بوم.

قانون `paintOrder`:
- V1: برابر `sourceOrder`، چون ترتیب آرایهٔ آیتم‌ها ترتیب رندر موجود است.
- V2: index آیتم در `document.zOrder`؛ این آرایه ترتیب paint از پایین به بالا را تعیین می‌کند.

آرایهٔ snapshot همچنان به ترتیب `sourceOrder` باقی می‌ماند؛ مصرف‌کننده برای نمایش یا تحلیل هم‌پوشانی می‌تواند از `paintOrder` استفاده کند. مرتب‌سازی بر اساس `sequence` مجاز نیست؛ sequence metadata ایجاد آیتم است، نه جایگزین ترتیب سند یا paint order.

### 18.5 حفظ زمینهٔ V2

اگر ورودی V2 باشد، `v2Context` باید تمام داده‌های زمینه‌ای V2 را با copy مستقل حفظ کند:
- zOrder؛
- groups و groupMemberships؛
- sourceRegions و sourceFrameهای تصویر/PDF؛
- spatialRelationships؛
- provenance.

این داده‌ها در نخستین برش به معنای اتصال مهندسی یا topology solver تفسیر نمی‌شوند. حفظ آن‌ها برای جلوگیری از نابودی زمینه‌ای است که در مرحله‌های بعدی تشخیص و بازبینی ممکن است اهمیت داشته باشد. هیچ بایت asset به snapshot اضافه نمی‌شود؛ فقط metadata و ارجاع‌های موجود حفظ می‌شوند.

### 18.6 سیاست copy و عدم mutation

- آرایهٔ `items` خروجی باید تازه باشد.
- هر object خروجی تازه ساخته شود؛ از نگهداری reference مستقیم به item اصلی خودداری شود.
- `position` متن و هر نقطهٔ stroke با object تازه کپی شوند.
- آرایهٔ points نیز تازه باشد و ترتیب/تعداد نقاط ثابت بماند.
- optional field فقط در صورت وجود در منبع کپی شود؛ مقدار پیش‌فرضی که در منبع وجود ندارد ساخته نشود.
- رشتهٔ متن، از جمله Unicode و LaTeX، عیناً منتقل شود.
- از JSON stringify/parse به‌عنوان deep clone استفاده نشود؛ copy صریح type-aware قابل وارسی‌تر است.
- typeهای خروجی تا حد ممکن `readonly` باشند؛ freeze عمیق runtime در این برش الزام نیست.

در حال حاضر validator پایه اجازهٔ فیلدهای اضافی ناشناخته را رد نمی‌کند؛ adapter باید فقط فیلدهای شناخته‌شدهٔ قرارداد همان نسخه را کپی کند و نباید وجود فیلد ناشناخته را به معنای تفسیر یا پشتیبانی آن فرض کند.

### 18.7 omission صریح و asset metadata

- برای هر symbol و asset-placement، یک `omittedItems` با شناسه، kind، sourceOrder، paintOrder و دلیل ثابت ساخته شود.
- تعداد omittedها باید با تعداد آیتم‌های خارج از برش اول برابر باشد.
- `sourceAssets` فقط metadata نوع `InputAssetReference` را نگه می‌دارد؛ فایل/Blob یا URL موقت تصویر/PDF وارد snapshot نمی‌شود.
- asset-placement در این مرحله استخراج محتوا نمی‌شود؛ source region و metadata V2 صرفاً در `v2Context` باقی می‌مانند.

### 18.8 شناسه، قطعی‌بودن و چرخهٔ عمر

در snapshot شناسهٔ مستقل تازه برای text/stroke ساخته نمی‌شود؛ شناسهٔ اصلی آیتم در `sourceRef.itemId` کلید منبع است. کلید کامل منبع از زوج `workspaceId + inputRevisionId` و `itemId` تشکیل می‌شود. در نتیجه:
- دو workspace می‌توانند itemId یکسان داشته باشند، بدون برخورد معنایی.
- revision جدید، منبع snapshot جدید محسوب می‌شود؛ itemId به‌تنهایی مجوز انتقال Evidence به revision دیگر نیست.
- برای deduplication یا persistence آینده می‌توان یک natural key نسخه‌دار تعریف کرد؛ اما در snapshot موقت نیازی به تولید hash یا UUID نیست.

### 18.9 خطا و قرارداد مصرف‌کننده

تابع نباید در ورودی نامعتبر بخشی از snapshot را برگرداند. نتیجه یا snapshot کاملِ معتبر است یا issueهای خطا؛ partial success در برش نخست ممنوع است. مصرف‌کننده باید:
- فقط وقتی `ok === true` است snapshot را مصرف کند؛
- `workspaceId` و `inputRevisionId` را به Recognition/session بعدی منتقل کند؛
- قبل از ذخیره/مصرف نتیجهٔ Recognition، تطابق دقیق همان دو شناسه را بررسی کند؛
- هیچ source item را صرفاً به دلیل قرار گرفتن در snapshot، تأییدشده یا دارای معنای مهندسی تلقی نکند.

### 18.10 موارد خارج از قرارداد v1

این snapshot نسخهٔ نخست عمداً شامل موارد زیر نیست:
- OCR یا دست‌خط‌خوانی؛
- symbol به‌عنوان فرضیهٔ تشخیص یا شرط مرزی؛
- استخراج تصویر/PDF؛
- segmentation یا تشخیص line/shape از stroke؛
- semantic parsing متن و فرمول؛
- ساخت Engineering Model Graph؛
- ذخیرهٔ پایدار، export/import یا solver handoff.

افزودن هر یک از این قابلیت‌ها باید در قرارداد نسخه‌دار و مرحلهٔ جداگانه انجام شود.

## 19. وضعیت طراحی پس از تثبیت قرارداد Snapshot

- نوع‌های منبع به قراردادهای واقعی `InputTextItem`، `InputStrokeItem` و `InputWorkspaceDocumentAny` متصل شده‌اند.
- dispatch نسخه از validator رسمی V1/V2 استفاده می‌کند و migration ضمنی ندارد.
- ترتیب سند و ترتیب paint از هم جدا شده‌اند.
- زمینهٔ V2، metadata فایل‌ها و omission آیتم‌های خارج از برش حفظ/ثبت می‌شوند.
- خروجی موقت، فقط‌خواندنی، deterministic و بدون persistence تعریف شده است.
- هنوز هیچ فایل source یا solver تغییر نکرده و هیچ تست/build/typecheck/lint/benchmark/CI اجرا نشده است.

## 20. مرز اتصال Snapshot به Recognition فعلی

بازبینی مستقیم `recognition-session.ts`، `recognition-storage.ts` و `RecognitionReviewPanel.tsx` نشان می‌دهد که پروژه از قبل ابزارهای لازم برای کنترل هویت revision را دارد؛ اما هنوز provider زنده‌ای که Snapshot را مصرف کند در این مسیر دیده نمی‌شود.

### 20.1 قابلیت‌های موجود که باید بازاستفاده شوند

- `getRecognitionSourceIdentity(source)`: زوج دقیق `workspaceId + inputRevisionId` را می‌سازد.
- `isRecognitionSourceIdentityCurrent(identity, source)`: بررسی می‌کند کار async هنوز به همان سند/نسخه تعلق دارد.
- `assertRecognitionJobStillCurrent(identity, source)`: خروجی دیررس را پس از تغییر Workspace رد می‌کند.
- `assertRecognitionResultSetMatchesJob(candidate, identity)`: اطمینان می‌دهد خروجی موتور با هویت درخواست منطبق است.
- `inspectRecognitionResultSetForSource(candidate, source)` و `validateRecognitionResultSet`: ساختار و evidence referenceها را نسبت به سند واقعی بررسی می‌کنند.
- `saveRecognitionResultSetForSource`: فقط RecognitionResultSet معتبر همان revision را در sidecar مستقل ذخیره می‌کند.

### 20.2 جریان اتصال آینده

وقتی در مرحله‌ای جداگانه provider تشخیص مجاز و پیاده‌سازی شد، جریان باید چنین باشد:

1. از Workspace فعلی یک `WorkspaceEvidenceSnapshot` معتبر بساز.
2. با `getRecognitionSourceIdentity(source)` هویت درخواست را ثبت کن.
3. فقط snapshot و تنظیمات مجاز همان provider را ارسال کن؛ نه سند mutable یا Blobهای Workspace.
4. پس از پایان پاسخ async، با `assertRecognitionJobStillCurrent(identity, currentSource)` مطمئن شو سند عوض نشده است.
5. با `assertRecognitionResultSetMatchesJob(rawResult, identity)` انطباق خروجی با درخواست را بررسی کن.
6. خروجی را با `validateRecognitionResultSet(rawResult, currentSource)` اعتبارسنجی کن؛ هیچ error نباید باقی بماند.
7. فرضیه‌ها را برای بازبینی کاربر نمایش بده؛ هیچ فرضیه‌ای صرفاً به‌خاطر confidence یا پاسخ provider خودکار confirmed نشود.
8. ذخیرهٔ Recognition فقط پس از انطباق و اعتبارسنجی، با مسیر ذخیرهٔ فعلی و به‌عنوان sidecar مستقل انجام شود.

اگر Workspace حین کار عوض شد، نتیجه باید رد شود؛ نه اینکه به revision جدید rebind شود. این کنترل حتی اگر provider درخواست cancellation پشتیبانی کند باز هم الزامی است، چون cancellation به‌تنهایی تضمین نمی‌کند هیچ پاسخ دیررسی تحویل نشود.

### 20.3 قرارداد evidence reference

RecognitionResultSet باید همچنان به آیتم اصلی Workspace ارجاع دهد، نه به شناسهٔ موقتی Snapshot:
- متن تایپ‌شده: `canvas-item` یا `text-range` با همان item ID اصلی.
- stroke خام: `canvas-item` یا `stroke-range` با همان item ID اصلی.
- source itemهای خارج از برش اول: provider حق ندارد برای آن‌ها evidence ساختگی بسازد؛ ارجاع asset فقط وقتی معتبر است که خود asset در Workspace وجود داشته باشد و واقعاً در ورودی provider بوده باشد.

Snapshot منبع انتقال داده به provider است؛ Recognition reference همچنان باید در سند اصلی قابل حل باشد. schema فعلی Recognition همین قاعده را با `evidenceExists` اعمال می‌کند و نباید تغییر کند.

### 20.4 وضعیت فعلی UI و persistence

- `RecognitionReviewPanel` فعلی JSON تولیدشده توسط یک موتور خارجی را وارد می‌کند؛ provider یا OCR زنده را اجرا نمی‌کند.
- پنل نتیجه را فقط پس از parse/validation نسبت به `source` می‌پذیرد.
- بازبینی‌ها در sidecar IndexedDB با کلید مرکب workspace/revision ذخیره می‌شوند.
- Snapshot پیشنهادی هیچ persistence یا database version جدیدی لازم ندارد.
- افزودن provider به UI، اجرای خودکار recognition یا ذخیرهٔ Evidence، کارهای جداگانه‌اند و از این قرارداد مجوز ضمنی نمی‌گیرند.

### 20.5 عدم اختلاط سه وضعیت

این سه سطح باید مستقل بمانند:
1. `RecognitionReviewState.confirmed`: کاربر یک فرضیهٔ تشخیص را تأیید کرده است.
2. `EngineeringModelDocument.status`: وضعیت بازبینی/اعتبارسنجی مدل مهندسی.
3. مجوز اجرای Solver: دروازهٔ مستقل و آینده که باید به revision دقیق مدل مهندسی تأییدشده متصل باشد.

هیچ مسیر مستقیمی از confirmed فرضیه به solver مجاز نیست.

## 21. جمع‌بندی اتصال

قرارداد Snapshot اکنون با lifecycle واقعی Recognition هماهنگ شده است:
- هویت درخواست از helperهای موجود گرفته می‌شود.
- خروجی async با هویت اولیه و سند جاری دوباره تطبیق داده می‌شود.
- evidence به item ID اصلی Workspace ارجاع می‌دهد.
- Recognition sidecar فعلی حفظ می‌شود و schema/storage آن برای Snapshot تغییر نمی‌کند.
- تا زمان افزودن provider واقعی، پنل فعلی همچنان ورود دستی JSON باقی می‌ماند.

این بخش صرفاً نتیجهٔ بازرسی ایستا و طرح اتصال است؛ provider یا UI تغییر نکرده و هیچ تست یا اجرای runtime انجام نشده است.
