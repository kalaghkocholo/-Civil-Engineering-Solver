# S235 DIC dataset — Stage I pilot integration

**Status:** importer, guarded Q8 pilot runner and automated reproducibility benchmark are implemented; the latest benchmark result is tracked by the S235 Validation workflow and its JSON artifact.  
**Dataset:** Tröger, Hartmann, Anton & Wessels (2024), *Digital image correlation measurement of linear elastic steel specimen*, Zenodo, DOI [10.5281/zenodo.11257192](https://doi.org/10.5281/zenodo.11257192), CC BY 4.0.  
**Related paper:** Anton et al. (2025), DOI [10.1186/s40323-025-00285-7](https://doi.org/10.1186/s40323-025-00285-7).

## 1. Scope and provenance

This is a static, linear-elastic, two-dimensional pilot dataset for the S235 steel specimen. The archive contains raw DIC displacements, interpolated displacements, Q8 node coordinates, Q8 element incidences, specimen/geometry images, a MATLAB interpolation script and MCMC calibration samples.

The archive is stored separately from the source repository. The importer accepts the four CSV texts as inputs; it does not embed or redistribute the dataset.

## 2. Import contract

Source CSV columns:

- Node coordinates: `node ID`, `x-coordinate [mm]`, `y-coordinate [mm]`.
- Q8 incidences: `element ID`, `node 1` through `node 8`.
- DIC displacement files: `x-coordinate [mm]`, `y-coordinate [mm]`, `x-displacement [mm]`, `y-displacement [mm]`.

The adapter in `src/fem/datasets/s235-dic.ts`:

1. checks required columns, finite numeric values, unique integer IDs and eight distinct valid connectivity nodes;
2. converts coordinates and displacements from mm to m for Civil's SI solver contract;
3. maps each interpolated DIC point to a Q8 node using the published coordinates (with a serialization tolerance of (10^{-8}) mm);
4. retains raw DIC points in the measured window (0\le x\le80) mm and (0\le y\le20) mm separately from interpolated data;
5. exposes source counts and does not infer boundary conditions or material constants.

## 3. Dataset audit already performed

The stored archive passed ZIP integrity checking. Its canonical CSV files contain:

| Quantity | Count |
|---|---:|
| Q8 mesh nodes | 1,332 |
| Q8 elements | 400 |
| Interpolated DIC points | 1,124 |
| Raw DIC points | 5,475 |
| Raw DIC points in the measured rectangular window | 5,244 |

The 1,124 interpolated coordinates coincide with Q8 mesh nodes in the measured region. Three copies of the interpolated CSV in the archive have identical content; the importer should be given the canonical `20231116_displacements_interpolated.csv` file only.

A preliminary topology audit found eight distinct nodes per element, valid connectivity, no orphan nodes, consistent shared midside nodes and no non-manifold edges. A 5×5 sampled Jacobian check was positive for every element; this sampled check is not a proof of positivity everywhere.

## 4. Boundary-condition gate — do not bypass

The paper describes the specimen as clamped on the left and pulled axially on the right, with free upper/lower boundaries and a free hole boundary. It transfers the traction to the right end of the parallel section under a homogeneous-through-height force assumption. The simplified model figure, specimen geometry image and Q8 mesh coordinates provide a consistent mapping: x = -20 mm is the left clamp (30 mm high), and x = 80 mm is the right traction boundary (20 mm high).

The general importer still requires explicit boundary conditions and has no hidden defaults. The S235 pilot module supplies a dataset-specific guarded mapping only after checking audited element-edge IDs, boundary-node counts and vertical extents. It fixes all 17 nodes on x = -20 mm in both in-plane DOFs and applies the reported +x traction to the eight Q8 edges on x = 80 mm.

The paper reports a maximum traction of 106.26 N/mm². This is 106.26 MPa, or (1.0626\times10^8) Pa in Civil's SI input. The specimen thickness reported in the dataset is 3.05 mm (0.00305 m). For the actual mapped mesh edge (20.00 mm high) and 3.05 mm thickness, the integrated resultant is 6,481.86 N (6.48186 kN). The 20.05 mm specimen-width estimate is not the load resultant for the mapped mesh edge.

Plane stress is a plausible first modeling assumption for the thin plate with free faces, but the experimental section does not explicitly identify its 2D formulation. Record plane stress as an assumption, not as an experimentally established fact.

## 5. Material and calibration data

The archive's MCMC samples are calibration/posterior samples, not independently certified material-property measurements. The importer does not silently choose their means as the Civil material input. Any selected (E), (\nu), and thickness must be recorded with provenance and a sensitivity study.

The paper's heuristic displacement-weight parameters are not actual instrument-noise certification. Do not label them as measured DIC uncertainty.

## 6. Validation protocol after boundary mapping

The first run should be a reproducibility benchmark against the published interpolated-data path, not independent validation. A stronger evaluation should keep spatially blocked raw DIC hold-out points out of calibration and compare Civil-predicted displacement at those locations. Random point splitting is not appropriate because nearby DIC observations are spatially correlated.

Report at least separate (u_x) and (u_y) MAE/RMSE, normalized displacement error, solver residual, force and moment balance, mesh-quality status, and sensitivity to boundary-condition, material and plane-formulation assumptions. Do not claim experimental stress validation: this dataset does not provide an independently measured stress field.

The dataset represents one final static loading stage. It does not validate dynamic response, plasticity, fracture, contact or large-deformation behavior.

## 7. Status labels

- **Implemented:** CSV import adapter, SI conversion, interpolated-point-to-node matching and explicit-BC Q8 model factory.
- **Test added:** synthetic adapter tests for units, coordinate mapping, raw-window filtering and explicit boundary-condition requirement.
- **Not yet tested in CI:** these new tests have not been run in this change.
- **Not yet validated:** no S235 Civil solution or experimental hold-out comparison has been completed.


## 8. مشاهدۀ مرزهای انتهایی در مش Q8

ممیزی مستقیم فایل‌های مختصات و اتصال المان‌ها، با قرارداد Q8 مخزن (گوشه‌های 1 تا 4 و گره‌های میانی 5 تا 8)، دو مرز انتهایی عمودی را در مش شناسایی می‌کند:

- انتهای چپ هندسی: x = -20 mm؛ شامل 8 قطعهٔ مرزی Q8. زوج‌های (element, edge) عبارت‌اند از (6,0)، (12,0)، (18,0)، (24,0)، (45,1)، (46,1)، (47,1)، (48,1).
- انتهای راست هندسی: x = 80 mm؛ شامل 8 قطعهٔ مرزی Q8. زوج‌های (element, edge) عبارت‌اند از (285,1)، (286,1)، (287,1)، (288,1)، (317,1)، (318,1)، (319,1)، (320,1).

این نتیجه از توپولوژی و مختصات CSV به دست آمده و شناسایی هندسی مرزهاست؛ به‌تنهایی اثبات نمی‌کند که هر دو مرز دقیقاً همان سطح بارگذاری/گیره در صورت‌بندی ساده‌شدهٔ مقاله هستند. شکل 4 مقاله، انتهای چپِ مدل ساده‌شده را با u_x = 0 و u_y = 0 و انتهای راست را با کشش محوری نشان می‌دهد؛ مقاله همچنین فرض انتقال یکنواخت نیرو در ارتفاع را تصریح می‌کند. پیش از ساخت مدل حل، باید تطبیق جهت و مبدأ مختصات شکل 4 با مختصات مش ثبت و بازبینی شود. تا آن زمان این زوج‌های (element, edge) فقط نامزدهای هندسی‌اند و نباید به‌طور خودکار به قید یا بار تبدیل شوند.

در صورت تأیید این نگاشت، کشش گزارش‌شده 106.26 N/mm² برابر با 1.0626×10^8 Pa است. ضخامت 3.05 mm برابر با 0.00305 m است. مرزهای بالایی/پایینی و مرز سوراخ در مقاله آزاد (traction-free) توصیف شده‌اند؛ در مدل FEM، بارگذاری روی آن‌ها نباید اعمال شود.


## 9. نگاشت اجرایی مرزها و اجرای پایلوت Q8

با تطبیق شکل 4 مقاله، تصویر هندسهٔ نمونه و مختصات/اتصال مش، نگاشت مدل ساده‌شده برای پایلوت ثبت شد:

- مرز گیردار چپ: x = -20 mm، ارتفاع 30 mm؛ 8 یال Q8 و 17 گره یکتا. هر دو درجه آزادی هر گره صفر هستند.
- مرز کششی راست: x = 80 mm، ارتفاع 20 mm؛ 8 یال Q8 و 17 گره یکتا. کشش یکنواخت در راستای +x برابر 106.26 MPa است.
- یال‌های دقیق مطابق قرارداد محلی حل‌گر: چپ (6,0)، (12,0)، (18,0)، (24,0)، (45,1)، (46,1)، (47,1)، (48,1)؛ راست (285,1)، (286,1)، (287,1)، (288,1)، (317,1)، (318,1)، (319,1)، (320,1).
- مرزهای بالایی، پایینی و سوراخ بدون بار باقی می‌مانند؛ قید اضافی روی آن‌ها اعمال نمی‌شود.

ماژول `src/fem/datasets/s235-pilot.ts` نگاشت را از روی مختصات و اتصال Q8 استخراج می‌کند و سپس آن را با زوج‌های المان/یال ممیزی‌شده و ابعاد مرزها تطبیق می‌دهد؛ در صورت هر اختلاف، ساخت مدل متوقف می‌شود. runner از حل‌گر Q8 موجود با 2,664 درجه آزادی، انتگرال‌گیری 3×3 و ترتیب‌دهی RCM استفاده می‌کند و خروجی را در 1,124 نقطهٔ درون‌یابی‌شدهٔ منطبق با گره‌ها مقایسه می‌کند.

برای اجرای بازتولیدپذیر اولیه، خواص مرجع ماده از میانگین نمونه‌های پسین فایل MCMC مشتق شده‌اند: E ≈ 185.864 GPa و ν ≈ 0.26098؛ ضخامت 3.05 mm است. این مقادیر خواص گواهی‌شدهٔ مستقل نیستند و باید همراه با منشأ کالیبراسیون و تحلیل حساسیت گزارش شوند. فرمول‌بندی plane stress نیز فرض مدل‌سازی این پایلوت است، نه گزاره‌ای صریح در بخش آزمایش مقاله.

**وضعیت اجرای واقعی:** workflow اختصاصی `S235 experimental reproducibility benchmark` روی شاخهٔ main اجرا می‌شود. این workflow چهار CSV اصلی Zenodo را دانلود و checksum آن‌ها را کنترل می‌کند، حل Q8 را بدون دور زدن گواهی مثبت بودن ژاکوبین اجرا می‌کند و گزارش JSON شامل خطای جابه‌جایی، باقیماندهٔ حل‌گر، تعادل نیرو/ممان و کیفیت مش را به‌عنوان artifact ذخیره می‌کند. نتیجهٔ نهایی فقط پس از موفقیت workflow و بررسی artifact قابل اعلام است. این benchmark بازتولیدپذیری روی دادهٔ درون‌یابی‌شده است؛ اعتبارسنجی مستقل با نقاط خامِ کنارگذاشته‌شده همچنان مرحله‌ای جداگانه است.
\n\n## 10. اجرای بازتولیدپذیر خودکار\n\nWorkflow مستقل `.github/workflows/s235-validation.yml` فقط با تغییر فایل‌های S235 یا اجرای دستی فعال می‌شود. داده‌ها از رکورد عمومی Zenodo دریافت و با MD5 منتشرشده کنترل می‌شوند؛ هیچ فایل داده‌ای در مخزن کپی نمی‌شود. گزارش عددی به‌صورت artifact با نام `s235-validation-report` منتشر می‌شود. در صورت نامعتبر یا نامطمئن بودن گواهی ژاکوبین، شکست حل‌گر، خطای تعادل یا خطای آزمون، workflow باید ناموفق بماند؛ گزینهٔ `allowUncertainJacobian` عمداً فعال نشده است.\n

## 11. نتیجهٔ اجرای عددی S235

اجرای واقعی workflow در GitHub Actions با دریافت چهار CSV اصلی از Zenodo و کنترل checksumهای MD5 موفق شد. گزارش JSON با نام artifact برابر `s235-validation-report` تولید شده است.

**ورودی و مدل:** فرمول‌بندی plane stress به‌عنوان فرض مدل؛ مدول یانگ 185.8636149 GPa و ضریب پواسون 0.26097727 از میانگین نمونه‌های پسین MCMC؛ ضخامت 3.05 mm؛ کشش 106.26 MPa. این خواص کالیبراسیون‌مبنا هستند و گواهی مستقل ماده محسوب نمی‌شوند.

**کنترل حل و مش:**

- 1,332 گره، 400 المان Q8 و 2,664 درجه آزادی کل؛ 34 درجه آزادی مقید و 2,630 درجه آزادی حل‌شده.
- وضعیت گواهی ژاکوبین: valid؛ تعداد المان‌های نامعتبر، نامطمئن یا ضعیف: صفر.
- کمینهٔ ژاکوبین نمونه‌برداری‌شده: 2.9119×10⁻⁷ m²؛ کمینهٔ scaled Jacobian برابر 0.6483 و بیشینهٔ condition number برابر 3.5750.
- حل sparse Cholesky؛ باقیماندهٔ نسبی حلگر 5.6352×10⁻¹³.
- عدم تعادل برآیند نیرو 2.8277×10⁻¹⁰ N و عدم تعادل ممان 4.4906×10⁻¹² N·m.
- برآیند بار خارجی 6,481.86 N؛ مقدار انتگرال‌گیری‌شده با مقدار تحلیلی مرز 20 mm × ضخامت 3.05 mm برابر است.

**مقایسه با 1,124 نقطهٔ درون‌یابی‌شدهٔ DIC:**

| مؤلفه | MAE (mm) | RMSE (mm) | Normalized L2 |
|---|---:|---:|---:|
| uₓ | 0.004670 | 0.005454 | 0.12972 |
| uᵧ | 0.001143 | 0.002194 | 0.83787 |
| ترکیبی | — | — | 0.13955 |

مقدار بالاتر Normalized L2 برای uᵧ باید در کنار خطای مطلق کوچک آن تفسیر شود؛ نُرم جابه‌جایی مرجع در این مؤلفه کوچک است و مخرج معیار را کوچک می‌کند. این اعداد به‌تنهایی معیار قبولی مهندسی یا اثبات دقت عمومی حلگر نیستند.

**نتیجهٔ معتبر:** حل ایستای خطی Q8 روی این شبکه با قیود و بارگذاری ثبت‌شده، از نظر گواهی کیفیت ژاکوبین، همگرایی حلگر و تعادل نیرو/ممان موفق بود و اختلاف جابه‌جایی آن با داده‌های درون‌یابی‌شده محاسبه شد. این یک benchmark بازتولیدپذیری است، نه اعتبارسنجی مستقل خارج از نمونه.

**موارد خارج از دامنهٔ این نتیجه:** اعتبارسنجی مستقل با نقاط خام DIC و تقسیم‌بندی مکانیِ کنارگذاشته‌شده؛ تحلیل حساسیت کامل نسبت به ماده، شرایط مرزی و plane stress/plane strain؛ اعتبارسنجی میدان تنش (چون میدان تنش تجربی مستقل در داده‌ها موجود نیست)؛ و هرگونه ادعا دربارهٔ رفتار دینامیکی، پلاستیسیته، شکست، تماس یا تغییرشکل بزرگ.
