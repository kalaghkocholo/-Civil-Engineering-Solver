# گزارش پیاده‌سازی مسیر پژوهشی Bina در Civil

تاریخ: ۲۰۲۶-۱۲-۲۸

## جمع‌بندی وضعیت

| مرحله | وضعیت | نتیجه |
|---|---|---|
| تأیید ریشه مخزن، remote و شاخه | PASS | `/workspaces/Civil-Main`، remote برابر `kalaghkocholo/-Civil-Engineering-Solver`، شاخه `main` |
| بررسی معماری OCR و Evidence | PASS | مسیر ParisaOCR و قراردادهای عمومی شواهد/بازبینی بررسی شدند؛ مسیر اجرایی ParisaOCR دست‌نخورده ماند |
| اصلاح ابزار استخراج قرارداد Bina | PASS | ابعاد NCHW از `inference.yml` خوانده می‌شوند؛ در نبود shape معتبر خطا داده می‌شود |
| تست واحد استخراج قرارداد | PASS | ۳ تست با YAML موقت؛ shape و transform، shape گمشده و dimension نامعتبر |
| تبدیل واقعی Paddle به ONNX | BLOCKED | PaddlePaddle، Paddle2ONNX و فایل‌های مدل در محیط حاضر نیستند؛ تبدیل سنگین اجرا نشد |
| بررسی ONNX و بارگذاری ONNX Runtime CPU | BLOCKED | `onnx` و `onnxruntime` نصب نیستند و فایل ONNX تولید نشده است |
| مقایسه عددی Paddle و ONNX | BLOCKED | نیازمند runtimeها و مدل دریافت‌شده از revision ثابت است؛ هیچ مقدار خطایی جعل یا تخمین زده نشده |
| تست‌های TypeScript موجود | BLOCKED | `npm test` نتوانست آغاز شود چون `vitest` در محیط نصب نیست |
| اتصال اجرایی Bina به Evidence/پنل | NOT RUN | قرارداد عمومی Civil از متن OCR پیشنهادی، confidence غیرکالیبره و مختصات منبع پشتیبانی می‌کند، اما worker/خروجی اجرایی Bina حاضر نیست تا اتصال واقعی را اجرا و اعتبارسنجی کند |
| آمادگی Bina برای اجرا در Civil | NOT RUN | Bina همچنان `research` است و هیچ runtime یا مدل ONNX در محصول اعلام نشده است |
| Commit محلی | PASS | `05724ca8` — `Improve pinned Bina ONNX conversion validation` |
| Push به remote | BLOCKED | `git push origin main` با HTTP 403 رد شد: مجوز push برای کاربر احرازشده `jsakhaei61` به مخزن داده نشد |

## معماری اولیه بررسی‌شده

- `src/input/ocr/ocr-route-registry.ts` مسیر ParisaOCR را برای متن چاپی available و Bina را برای دست‌خط research نگه می‌دارد؛ مسیر فرمول جداگانه planned است.
- ParisaOCR از worker یک‌بارمصرف و بستهٔ آفلاین مختص خودش استفاده می‌کند. این ابزار/بسته به Bina تعمیم داده نشد.
- `src/input/ocr-result-adapter.ts` خروجی خطی OCR را به فرضیه‌های متن پیشنهادی تبدیل می‌کند، مختصات crop را به تصویر/PDF منبع نگاشت می‌کند و confidence را uncalibrated ثبت می‌کند.
- `recognition-schema.ts` و `RecognitionReviewPanel.tsx` نتایج را از معنای مهندسی جدا می‌کنند و بازبینی/ویرایش کاربر را فراهم می‌کنند. شناسایی OCR به‌خودی‌خود SolverRequest یا مدل فیزیکی نمی‌سازد.
- Bina در revision خواسته‌شده یک recognizer خطی PP-OCRv6 CTC است. خروجی آن به‌تنهایی detector صفحه، crop سازگار یا ترتیب خواندن صفحه را تأمین نمی‌کند.

## تغییرات انجام‌شده

### ابزار تبدیل

`scripts/ocr/convert_bina_to_onnx.py` بازنویسی شد تا:

- فقط snapshot مدل `Reza2kn/Bina-0.2-Rizeh` در revision `4e8cf8806c08442276dcb5ed4a112329945a9bbe` را بگیرد.
- وجود یکتای `inference.yml` و جفت فایل‌های `inference.json`/`inference.pdiparams` را بررسی کند.
- تنظیم `RecResizeImg.image_shape` و زنجیرهٔ preprocessing/postprocessing را از YAML استخراج کند؛ shape را حدس نزند.
- مدل را با Paddle2ONNX تبدیل کند، گراف را با ONNX checker بررسی و با ONNX Runtime CPU بارگذاری کند.
- در صورت `--compare-paddle` یک tensor مصنوعی قطعی با shape استخراج‌شده به هر دو runtime بدهد و shape، بیشینه و میانگین خطای مطلق را گزارش کند. این parity عددی benchmark دقت OCR نیست.
- checksum SHA-256 مدل ONNX و فایل‌های اصلی منبع و نسخه ابزارهای نصب‌شده را در گزارش ثبت کند.
- گزارش ماشینی `.verification.json` و گزارش انسانی `.verification.md` بسازد و فایل‌های مجوز/اعلان upstream را در کنار artifact کپی کند.
- خطاهای فایل ناقص، YAML نامعتبر، shape ناسازگار، ابزار غایب، گراف ناسالم و اختلاف خروجی را متوقف و گزارش کند.

### Registry و مستندات

- توصیف Bina در Registry به recognizer خطی و revision دقیق تغییر کرد. blockerهای خروجی OCR واقعی، تشخیص صفحه/ترتیب خواندن، موبایل و بسته‌بندی آفلاین صریح‌تر شدند؛ وضعیت همچنان research است.
- `docs/ocr/BINA_ONNX_CONVERSION.md` با CLI جدید، استخراج خودکار قرارداد، گزارش‌ها و مرز ادغام فعلی به‌روز شد.
- تست‌های بدون دانلود مدل در `scripts/ocr/test_convert_bina_to_onnx.py` اضافه شدند.

## جزئیات مدل، ابزار و نتیجه واقعی

- مخزن: `Reza2kn/Bina-0.2-Rizeh`
- revision: `4e8cf8806c08442276dcb5ed4a112329945a9bbe`
- نقش: recognizer خطی؛ نه تشخیص کامل صفحه
- ابعاد: در تبدیل از `inference.yml` استخراج می‌شوند. چون snapshot در محیط حاضر دریافت/باز نشده، ابعاد این اجرا ثبت نشده‌اند.
- نسخه‌های ابزار تبدیل: Python موجود `3.14.2`؛ PyYAML `6.0.3`. `huggingface_hub`, PaddlePaddle, Paddle2ONNX, ONNX و ONNX Runtime در محیط حاضر موجود نیستند.
- نتیجهٔ ONNX واقعی: تولید نشده.
- نتیجهٔ parity Paddle/ONNX: اجرا نشده؛ شکل خروجی و MAE/max error واقعی در دسترس نیست.
- وزن مدل به Git اضافه نشده است.

## تست‌ها

- PASS — `python3 -m py_compile convert_bina_to_onnx.py test_convert_bina_to_onnx.py`
- PASS — `python3 -m unittest -v test_convert_bina_to_onnx.py` (۳ تست)
- BLOCKED — تست‌های `parisa-ocr-client`, `ocr-result-adapter`, `recognition-preview`: فرمان Vitest اجرا نشد چون executable `vitest` موجود نیست.
- BLOCKED — تبدیل واقعی/ONNX checker/ORT CPU/Paddle parity: وابستگی‌های مدل و runtime نصب نیستند.
- NOT RUN — نمونه‌های مجاز واقعی دست‌خط، حفظ ZWNJ و ترتیب RTL، تشخیص صفحه و ترتیب خواندن.
- NOT RUN — اندازهٔ مدل، WASM، cache آفلاین Bina، حافظه/سرعت و iOS Safari.

## محدودیت و کار باقیمانده

1. در محیطی با فضای کافی، وابستگی‌های مستند نصب و دستور تبدیل اجرا شود؛ JSON/Markdown خروجی باید به گزارش نهایی افزوده شود.
2. parity مصنوعی به‌تنهایی معیار قبولی نیست؛ خروجی reference wrapper و ONNX با نمونه‌های واقعیِ مجاز مقایسه و برای فارسی/لاتین/اعداد/ZWNJ بررسی شود.
3. detector و layout باید جداگانه بررسی شوند؛ تا وقتی سازگاری، مجوز و کیفیتشان اثبات نشده، وارد مسیر Civil نشوند.
4. worker مرورگر، پشتیبانی WASM، ذخیرهٔ آفلاین، محدودیت حافظه و رفتار Safari/iOS هنوز پیاده‌سازی/اندازه‌گیری نشده‌اند.
5. خروجی واقعی Bina هنوز به `RecognitionReviewPanel` وصل و با Evidence منبع‌دار آزموده نشده است. قرارداد فعلی برای این اتصال نقطهٔ ادغام دارد، اما ادعای اتصال انجام‌شده نمی‌شود.
6. تا عبور از پذیرش واقعی، Registry باید وضعیت `research` را حفظ کند.

## فایل‌های این تغییر

- اصلاح‌شده: `scripts/ocr/convert_bina_to_onnx.py`
- اصلاح‌شده: `src/input/ocr/ocr-route-registry.ts`
- اصلاح‌شده: `docs/ocr/BINA_ONNX_CONVERSION.md`
- جدید: `scripts/ocr/test_convert_bina_to_onnx.py`
- جدید: `javad/bina-ocr-implementation-report.md`

## ثبت مخزن

- مبدأ: `/workspaces/Civil-Main`
- remote تأییدشده: `https://github.com/kalaghkocholo/-Civil-Engineering-Solver.git`
- شاخه: `main`
- commit محلی: `05724ca8`
- push: BLOCKED با HTTP 403 (مجوز مخزن برای کاربر احرازشده وجود ندارد).
- آخرین `origin/main` پس از رد شدن push با `git ls-remote` برابر `cb2b2caa5c270890567d8bd61dab6a64d21e10b6` بود؛ commit محلی و remote یکسان نیستند و تغییرات هنوز منتشر نشده‌اند.
