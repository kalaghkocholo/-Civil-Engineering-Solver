# قرارداد پیشنهادی Evidence و Engineering Model Graph
تاریخ: 2026-12-18
مبنای طراحی: main پس از ثبت نقشه INPUT-03
وضعیت: پیشنهاد طراحی؛ هنوز پیاده‌سازی نشده است.

## 1. تصمیم اصلی

چهار لایه باید مستقل باشند:

1. Input Workspace: منبع خام کاربر؛ قرارداد فعلی V1/V2.
2. Recognition Result: فرضیه‌های تشخیص؛ قرارداد فعلی نسخه 1.
3. Evidence Document: متن OCR، tokenها، خطوط، نقاط، سلول‌های جدول، محور و نقاط نمودار.
4. Engineering Model Graph: مدل مهندسی پیشنهادی و قابل ویرایش، مستقل از solver.

این جداسازی مانع تبدیل ناخواسته OCR به داده قطعی مهندسی می‌شود.

## 2. قراردادهای موجود که حفظ می‌شوند

- schema-v2.ts: مختصات منطقی بوم، گروه‌ها، نواحی منبع، روابط فضایی و provenance.
- recognition-schema.ts: فرضیه، evidence refs، confidence، alternatives، conflicts و reviewState.
- recognition-session.ts: اتصال نتیجه به workspaceId و inputRevisionId دقیق و رد خروجی دیررس.
- recognition-storage.ts: ذخیره محلی نتیجه جدا از سند خام.
- RecognitionReviewPanel.tsx: ورود JSON فرضیه‌ها و بازبینی آن‌ها؛ نه OCR زنده و نه ساخت مدل.
- src/domain/model.ts: مدل‌های solver-specific و SI؛ مقصد مستقیم داده خام یا مختصات بوم نیست.

هیچ تغییر سازگاری‌شکن در Schema V1/V2 یا Recognition Result v1 پیشنهاد نمی‌شود. قراردادهای تازه باید مستقل و versioned باشند.

## 3. قرارداد Evidence Document

### 3.1 هویت سند

```ts
type EvidenceDocument = {
  format: "CIVIL_EVIDENCE";
  schemaVersion: 1;
  id: string;
  workspaceId: string;
  inputRevisionId: string;
  recognitionResultSetId: string;
  createdAt: string;
  extractor: {
    provider: string;
    model: string;
    modelVersion: string;
    adapterVersion: string;
    task: "text" | "layout" | "geometry" | "symbol" | "table" | "chart" | "hybrid";
    languageHints: string[];
    preprocessingProfile?: string;
  };
  items: ExtractedEvidenceItem[];
  issues: EvidenceIssue[];
};
```

هر اجرای استخراج، سند immutable جدید می‌سازد. سند به یک workspace revision و یک RecognitionResultSet دقیق مقید است.

### 3.2 دستگاه مختصات

```ts
type EvidenceCoordinateFrame =
  | { kind: "logical-canvas"; workspaceId: string; inputRevisionId: string }
  | { kind: "image-pixels"; assetId: string; widthPx: number; heightPx: number; origin: "top-left" }
  | { kind: "pdf-visible-page"; assetId: string; pageIndex: number;
      visibleBox: { x: number; y: number; width: number; height: number };
      rotationDeg: 0 | 90 | 180 | 270; userUnit: number; origin: "top-left" };
```

مختصات مهندسی/فیزیکی عمداً در این نوع وجود ندارد. بوم منطقی، pixel تصویر و صفحه PDF با هم یا با متر یکی نیستند. تبدیل فقط با transform صریح و provenance، در مرحله مدل‌سازی و با تأیید لازم انجام می‌شود.

### 3.3 Evidence itemها

```ts
type Point2 = { x: number; y: number };
type Polygon2 = { points: Point2[]; frame: EvidenceCoordinateFrame };

type EvidenceSourceRef =
  | { kind: "canvas-item"; itemId: string }
  | { kind: "stroke-range"; itemId: string; startPointIndex: number; endPointIndex: number }
  | { kind: "text-range"; itemId: string; startChar: number; endChar: number }
  | { kind: "asset"; assetId: string }
  | { kind: "source-region"; sourceRegionId: string; assetId: string; pageIndex?: number };

type ConfidenceRecord = {
  value: number; // finite, 0..1
  calibration: "uncalibrated" | "calibrated";
  calibrationProfileId?: string;
};

type ExtractedEvidenceItem =
  | { id: string; kind: "text-span"; rawText: string; normalizedText?: string;
      polygon?: Polygon2; source: EvidenceSourceRef; confidence?: ConfidenceRecord;
      readingOrder?: number; language?: string }
  | { id: string; kind: "token"; text: string; parentTextSpanId?: string;
      polygon?: Polygon2; source: EvidenceSourceRef; confidence?: ConfidenceRecord }
  | { id: string; kind: "number-candidate"; rawText: string; parsedValue?: number;
      decimalSeparator?: "." | "," | "unknown"; polygon?: Polygon2; source: EvidenceSourceRef }
  | { id: string; kind: "formula-candidate"; rawText: string; latexCandidate?: string;
      polygon?: Polygon2; source: EvidenceSourceRef }
  | { id: string; kind: "line-segment"; points: Point2[]; frame: EvidenceCoordinateFrame;
      source: EvidenceSourceRef; confidence?: ConfidenceRecord }
  | { id: string; kind: "point-candidate"; point: Point2; frame: EvidenceCoordinateFrame;
      source: EvidenceSourceRef; confidence?: ConfidenceRecord }
  | { id: string; kind: "symbol-candidate"; labels: string[]; polygon: Polygon2;
      source: EvidenceSourceRef; confidence?: ConfidenceRecord }
  | { id: string; kind: "table-cell"; tableId: string; row: number; column: number;
      rowSpan?: number; columnSpan?: number; text: string; polygon?: Polygon2;
      source: EvidenceSourceRef; confidence?: ConfidenceRecord }
  | { id: string; kind: "chart-axis"; axis: "x" | "y" | "unknown";
      label?: string; unitText?: string; scaleCandidate?: string;
      points?: Point2[]; frame?: EvidenceCoordinateFrame; source: EvidenceSourceRef }
  | { id: string; kind: "chart-point"; xRaw: string; yRaw: string;
      point?: Point2; frame?: EvidenceCoordinateFrame; source: EvidenceSourceRef };

type EvidenceIssue = {
  id: string;
  code: string;
  severity: "info" | "warning" | "error";
  message: string;
  evidenceItemIds?: string[];
  source?: EvidenceSourceRef;
};
```

این union طرح اولیه است؛ پیش از کدنویسی باید روی نمونه‌های واقعی OCR، دست‌خط، PDF و بوم تثبیت شود. متن خام، متن نرمال‌شده و تفسیر معنایی باید جدا بمانند. نرمال‌سازی اعداد فارسی/عربی، ممیز، علامت منفی، درجه و حروف یونانی نباید متن اصلی را حذف کند. جدول باید geometry سلول، row/column، span و ارتباط header را حفظ کند.

Confidence کالیبره‌نشده فقط برای مرتب‌سازی صف بازبینی است؛ حتی confidence کالیبره‌شده هم مجوز خودکار تأیید تکیه‌گاه، بار یا اتصال نیست.

## 4. قرارداد EngineeringModelDocument

### 4.1 هویت و revision

```ts
type EngineeringModelDocument = {
  format: "CIVIL_ENGINEERING_MODEL";
  schemaVersion: 1;
  id: string;
  workspaceId: string;
  inputRevisionId: string;
  evidenceDocumentIds: string[];
  revision: { id: string; number: number; parentRevisionId?: string };
  status: "draft" | "in_review" | "blocked" | "ready_for_validation"
        | "validated" | "approved" | "superseded";
  createdAt: string;
  updatedAt: string;
  entities: EngineeringEntity[];
  relations: EngineeringRelation[];
  coordinateFrames: EngineeringCoordinateFrame[];
  validationSummary?: ModelValidationSummary;
  approval?: ModelApproval;
};
```

هر ویرایش، revision جدید می‌سازد. approval به revision قبلی تعلق دارد و با هر تغییر بعدی باطل است.

### 4.2 موجودیت‌ها و ویژگی‌ها

```ts
type EngineeringEntityKind =
  | "node" | "member" | "element" | "support" | "load"
  | "material" | "section" | "geometry" | "dimension"
  | "analysis-intent" | "unknown";

type EngineeringEntity = {
  id: string;
  kind: EngineeringEntityKind;
  label?: string;
  properties: EngineeringProperty[];
  geometry?: EngineeringGeometry;
  provenance: ProvenanceLink[];
};

type EngineeringPropertyState =
  | "explicit" | "inferred" | "missing" | "invalid" | "user-confirmed";

type QuantityValue = {
  rawValue?: string;
  numericValue?: number;
  rawUnit?: string;
  normalizedValue?: number;
  normalizedUnit?: string;
  dimension?: "length" | "force" | "stress" | "area" | "angle"
            | "temperature" | "time" | "dimensionless" | "unknown";
  conversionProfileId?: string;
};

type EngineeringProperty = {
  id: string;
  key: string;
  state: EngineeringPropertyState;
  value?: string | number | boolean | QuantityValue | Record<string, unknown>;
  alternatives?: Array<{ value: unknown; evidenceIds: string[]; note?: string }>;
  evidenceIds: string[];
  provenance: ProvenanceLink[];
  reviewNote?: string;
};
```

معنای وضعیت‌ها:
- explicit: مقدار مستقیماً در منبع آمده، اما هنوز ممکن است نیازمند تأیید مهندسی باشد.
- inferred: استنتاج موتور؛ قابل بازبینی و رد.
- missing: مقدار لازم هنوز مشخص نیست.
- invalid: مقدار/رابطه با قواعد مستند ناسازگار است.
- user-confirmed: کاربر آن مقدار را در مدل مهندسی تأیید کرده است.

واحد خام و مقدار خام همیشه حفظ شوند. normalizedValue فقط با واحد مبدا، بعد فیزیکی و قاعده تبدیل معتبر ساخته شود. مقدار بدون واحد یا واحد مبهم نباید بی‌صدا به SI تبدیل شود.

### 4.3 هندسه و دستگاه مختصات

```ts
type EngineeringCoordinateFrame = {
  id: string;
  kind: "local-engineering" | "global-engineering" | "source-derived";
  axes: "cartesian-2d" | "cartesian-3d";
  unit?: string;
  origin?: number[];
  transformFromFrameId?: string;
  transform?: number[]; // matrix dimensions/order must be specified in final contract
  calibrationEvidenceIds?: string[];
  calibrationState: "unknown" | "proposed" | "user-confirmed";
};

type EngineeringGeometry =
  | { kind: "point"; coordinates: number[]; frameId: string }
  | { kind: "polyline"; coordinates: number[][]; frameId: string }
  | { kind: "polygon"; coordinates: number[][]; frameId: string };
```

مختصات بوم یا pixel مستقیماً متر نیستند. transform باید ابعاد، ترتیب و convention روشن داشته باشد و با نمونه‌های مشخص ارزیابی شود.

### 4.4 روابط نوع‌دار

```ts
type EngineeringRelationKind =
  | "connects-to" | "supported-at" | "applied-to"
  | "has-material" | "has-section" | "dimension-of"
  | "part-of" | "derived-from" | "constrained-by";

type EngineeringRelation = {
  id: string;
  kind: EngineeringRelationKind;
  fromEntityId: string;
  toEntityId: string;
  properties?: EngineeringProperty[];
  evidenceIds: string[];
  provenance: ProvenanceLink[];
  state: "explicit" | "inferred" | "user-confirmed" | "unresolved";
};
```

مجاورت دو خط در تصویر اثبات اتصال سازه‌ای نیست. relation استنتاجی باید unresolved بماند تا evidence یا کاربر آن را تعیین کند.

### 4.5 Provenance

```ts
type ProvenanceLink = {
  sourceKind: "input-item" | "asset" | "source-region"
            | "recognition-hypothesis" | "evidence-item" | "user-edit";
  sourceId: string;
  activity: "captured" | "imported" | "recognized" | "interpreted"
          | "transformed" | "user-corrected" | "validated";
  agent?: { kind: "user" | "software" | "provider"; id: string; version?: string };
  createdAt: string;
};
```

این الگو با Entity/Activity/Agent در W3C PROV-O هم‌راستاست؛ لازم نیست ontology کامل W3C وارد runtime شود.

## 5. مرز Evidence، Hypothesis و Model

| لایه | نمونه | نتیجه مجاز |
|---|---|---|
| Evidence | OCR متن «20 kN» در یک ناحیه | ثبت متن و محل آن |
| Hypothesis | «شاید بار 20 kN رو به پایین باشد» | ثبت گزینه‌ها و ابهام |
| Model Draft | Load با مقدار/جهت unresolved | نمایش و درخواست اصلاح |
| Approved Model | مقدار و جهت با منبع و تأیید کاربر | فقط واجد شرایط عبور به دروازه INPUT-07 |

## 6. نگاشت ورودی‌ها

| منبع | Evidence مورد انتظار | وضعیت فعلی |
|---|---|---|
| متن تایپ‌شده | text-span/token با بازه نویسه | parser معنایی کامل نشان داده نشده |
| دست‌خط بوم | stroke و stroke-range | OCR دست‌خط نشان داده نشده |
| خط/شکل بوم | line/point/shape در logical-canvas | تشخیص نماد و topology ناقص/اثبات‌نشده |
| تصویر | source-region و asset | OCR/vision زنده نشان داده نشده |
| PDF | page frame و source-region | layout/OCR صفحه نشان داده نشده |
| جدول | cell با row/column و bounds | جدول‌خوانی خودکار نشان داده نشده |
| نمودار | axis و point candidates | محور/مقیاس/واحد خودکار نشان داده نشده |

## 7. اعتبارسنجی

Evidence validator:
- ID یکتا و source ref معتبر در snapshot دقیق؛
- مختصات finite و frame معتبر؛
- polygon حداقل سه نقطه، مساحت غیرصفر و بدون self-intersection؛
- pageIndex سازگار با pageCount؛
- confidence محدود به [0,1]؛
- عدم پذیرش نتیجه برای revision دیگر.

Model validator:
- ID یکتا و endpointهای موجود؛
- قواعد نوع‌دار و cardinality روابط؛
- فیلدهای الزامی missing/invalid به‌عنوان blocker؛
- geometry متصل به frame معتبر؛
- تبدیل بدون calibration معتبر blocker؛
- واحد مبهم و topology حل‌نشده مانع mapping به solver؛
- بررسی capability در INPUT-07، نه اجرای solver در INPUT-04.

## 8. lifecycle و gate

1. InputWorkspace revision تغییرناپذیر.
2. RecognitionJob مقید به همان revision.
3. RecognitionResultSet و EvidenceDocument جدید.
4. EngineeringModel draft.
5. ویرایش کاربر و ساخت model revision جدید.
6. validation report قطعی و متصل به همان revision.
7. تأیید صریح کاربر برای hash و revision مشخص.
8. هر ویرایش بعدی approval را باطل می‌کند.
9. فقط INPUT-07 اجازه تبدیل به مدل solver-specific را دارد.

Approval حداقل شامل modelId، modelRevisionId، modelContentHash، validationReportId، approvedAt و عامل تأیید باشد. hash باید از serialization canonical با ترتیب و قواعد روشن ساخته شود؛ JSON.stringify بدون قرارداد canonical کافی نیست.

## 9. اولین vertical slice

ورودی: یک مسئله متنی تایپ‌شده، چند خط/نقطه vector و یک مقدار مبهم.
خروجی:
- متن خام و geometry بدون تغییر حفظ شوند.
- Evidence به span و آیتم منبع ارجاع دهد.
- hypothesisها با alternatives ثبت شوند.
- مدل Draft با provenance ساخته شود.
- UI شواهد و ویژگی‌ها را کنار هم نشان دهد.
- فیلد مبهم missing/unresolved بماند.
- اصلاح کاربر revision جدید بسازد.
- validation آن را تا رفع blocker متوقف کند.
- هیچ solver call انجام نشود.

این مسیر ابتدا بدون OCR خارجی اجرا شود. پس از تثبیت آن، OCR چاپی PDF/image، سپس نماد و topology، و بعد دست‌خط/جدول/نمودار اضافه شوند.

## 10. ریسک‌ها و تصمیم‌های باز

- حجم token-level روی PDF ممکن است زیاد شود؛ Evidence به سقف مستقل، chunking و sidecar نیاز دارد.
- قرارداد PDF فعلی visibleBox/rotation دارد؛ adapter باید همان convention را حفظ کند.
- فارسی/عربی RTL، اعداد، ممیز، منفی، درجه، یونانی و فرمول‌ها باید در corpus ارزیابی باشند.
- layout extraction مساوی فهم مهندسی جدول/نمودار نیست.
- اتصال بصری مساوی اتصال سازه‌ای نیست؛ false positive توپولوژی بحرانی است.
- ارسال asset به provider بیرونی فقط با اطلاع و انتخاب صریح کاربر؛ ذخیره خام به‌طور پیش‌فرض محلی بماند.
- jobهای سنگین موبایل باید قابل لغو و بازیابی باشند و UI را مسدود نکنند.

## 11. فایل‌های پیشنهادی برای آینده

- src/input/evidence-schema.ts
- src/input/evidence-validation.ts
- src/input/recognition-adapter.ts
- src/input/recognition-job.ts
- src/engineering-model/schema.ts
- src/engineering-model/validation.ts
- src/engineering-model/revision.ts
- UI مستقل بازبینی مدل؛ RecognitionReviewPanel فعلی صرفاً پنل فرضیه‌ها باقی بماند.

این فهرست مجوز ایجاد فایل نیست.

## 12. اولویت اجرا

1. Evidence v1 و validator: متوسط.
2. adapter قطعی محلی برای متن و vector: متوسط.
3. EngineeringModelGraph و provenance: بزرگ.
4. revision و validation report: متوسط.
5. UI بازبینی موبایل‌محور: بزرگ.
6. OCR چاپی PDF/image: بزرگ.
7. نماد و topology: بزرگ و پرریسک.
8. دست‌خط، جدول و نمودار: بزرگ و نیازمند داده ارزیابی.

## 13. وضعیت

این سند طراحی است؛ کد محصولی تغییر نکرده؛ هیچ تست، build، typecheck، lint، benchmark یا CI اجرا نشده است. پیش از هر پیاده‌سازی، HEAD و scope باید دوباره بررسی و همان گام به‌صورت محدود تصویب شود.
