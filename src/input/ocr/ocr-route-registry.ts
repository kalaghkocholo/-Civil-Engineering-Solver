/**
 * Capability registry for local OCR routes.
 *
 * A route is exposed as runnable only after its model/runtime assets are
 * packaged and its execution contract is implemented. Research candidates
 * must never be selected as if they were installed engines.
 */
export type OcrTaskKind = "printed-text" | "handwriting" | "math-formula";

export type OcrRouteStatus = "available" | "research" | "planned";

export type OcrRouteDescriptor = Readonly<{
  id: string;
  task: OcrTaskKind;
  label: string;
  status: OcrRouteStatus;
  provider: string;
  model: string;
  description: string;
  blockers: readonly string[];
}>;

export const OCR_ROUTES: readonly OcrRouteDescriptor[] = [
  {
    id: "parisa-printed-fa",
    task: "printed-text",
    label: "متن چاپی فارسی و ترکیبی",
    status: "available",
    provider: "ParisaOCR",
    model: "ParisaOCR-fa-0.2 + PP-OCRv6 detector",
    description: "مسیر محلی موجود؛ پس از آماده‌سازی مدل قابلیت اجرا بدون اینترنت دارد.",
    blockers: [],
  },
  {
    id: "bina-handwriting-fa",
    task: "handwriting",
    label: "دست‌خط فارسی",
    status: "research",
    provider: "Bina",
    model: "Bina-0.2-Rizeh / PP-OCRv6_medium_rec / 4e8cf8806c08442276dcb5ed4a112329945a9bbe",
    description: "نامزد پژوهشیِ خط‌خوان؛ آشکارسازی صفحه و ترتیب خواندن را به‌تنهایی انجام نمی‌دهد و هنوز موتور اجرایی Civil نیست.",
    blockers: [
      "تبدیل revision ثابت و اعتبارسنجی ONNX و تطابق عددی Paddle با خروجی قابل تکرار",
      "اعتبارسنجی خروجی متن روی برش‌های مجاز فارسی با ترتیب منطقی، اعداد و نیم‌فاصله",
      "تعیین آشکارساز صفحه و ترتیب خواندن؛ مدل خط‌خوان به‌تنهایی کافی نیست",
      "اندازه‌گیری حافظه و زمان اجرا روی Safari و سخت‌افزار موبایل",
      "بسته‌بندی آفلاین، کنترل مجوز و ارزیابی روی نمونه‌های مهندسی واقعی",
    ],
  },
  {
    id: "math-formula-fa",
    task: "math-formula",
    label: "فرمول و نمادهای ریاضی/مهندسی",
    status: "planned",
    provider: "جداگانه انتخاب خواهد شد",
    model: "هنوز انتخاب نشده",
    description: "باید مسیر مستقلی برای ساختار فرمول، اندیس‌ها، بردارها و نمادها داشته باشد.",
    blockers: [
      "انتخاب مدل و نمایش میانی فرمول",
      "حفظ مختصات و پیوند هر نماد با ناحیهٔ منبع",
      "بازبینی ساختاری فرمول پیش از هر تفسیر مهندسی",
    ],
  },
] as const;

export function getOcrRoute(task: OcrTaskKind): OcrRouteDescriptor {
  const route = OCR_ROUTES.find(candidate => candidate.task === task);
  if (!route) throw new Error(`No OCR route is registered for task: ${task}`);
  return route;
}

export function isOcrRouteRunnable(route: OcrRouteDescriptor): boolean {
  return route.status === "available";
}
