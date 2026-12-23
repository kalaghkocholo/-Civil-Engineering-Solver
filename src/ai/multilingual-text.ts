/**
 * Loss-aware text preparation for Civil's multilingual input pipeline.
 *
 * The original string is always retained. The normalized form is only an
 * auxiliary representation for matching, parsing and model context; it must
 * never replace source text in the workspace or silently rewrite formulas.
 */

export type CivilTextDirection = "rtl" | "ltr" | "neutral";

export type PreparedCivilText = {
  readonly rawText: string;
  readonly normalizedText: string;
  readonly direction: CivilTextDirection;
  readonly containsPersianOrArabic: boolean;
  readonly containsLatin: boolean;
  readonly containsNonLatinDigits: boolean;
  readonly containsEngineeringSymbols: boolean;
};

const PERSIAN_ARABIC_DIGITS: Record<string, string> = {
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4",
  "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4",
  "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
};

const BIDI_FORMATTING_CONTROLS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const PERSIAN_ARABIC_LETTERS = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const LATIN_LETTERS = /[A-Za-z]/;
const ENGINEERING_SYMBOLS = /[σΣϵεϕφΦØø∅∇ΔδλμνπΩωαβγθτ∞≈≠≤≥±∓×÷·°′″∑∫√]/;

function firstStrongDirection(value: string): CivilTextDirection {
  for (const character of value) {
    if (PERSIAN_ARABIC_LETTERS.test(character)) return "rtl";
    if (LATIN_LETTERS.test(character)) return "ltr";
  }
  return "neutral";
}

/**
 * Canonicalizes common Persian/Arabic text variants and numeric punctuation
 * for analysis while preserving the exact original input alongside it.
 *
 * Mathematical and engineering symbols are deliberately preserved. This is
 * not a unit converter, OCR engine, equation parser or engineering validator.
 */
export function prepareCivilText(rawText: string): PreparedCivilText {
  const normalizedText = rawText
    .normalize("NFC")
    .replace(BIDI_FORMATTING_CONTROLS, "")
    .replace(/[\u0640]/g, "")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[۰-۹٠-٩]/g, digit => PERSIAN_ARABIC_DIGITS[digit] ?? digit)
    .replace(/٫/g, ".")
    .replace(/٬/g, ",")
    .replace(/،/g, ",")
    .replace(/؛/g, ";")
    .replace(/[−﹣－]/g, "-")
    .replace(/[＋]/g, "+")
    .replace(/[＝]/g, "=");

  return {
    rawText,
    normalizedText,
    direction: firstStrongDirection(rawText),
    containsPersianOrArabic: PERSIAN_ARABIC_LETTERS.test(rawText),
    containsLatin: LATIN_LETTERS.test(rawText),
    containsNonLatinDigits: /[۰-۹٠-٩]/.test(rawText),
    containsEngineeringSymbols: ENGINEERING_SYMBOLS.test(rawText),
  };
}
