const RTL_LETTER = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
const LTR_LETTER = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u;
const LETTER = /\p{Letter}/u;

/**
 * Resolve the paragraph direction from its first strong-script letter.
 * Digits, punctuation and mathematical symbols do not determine direction.
 */
export function getTextDirection(value: string): "rtl" | "ltr" {
  for (const character of value) {
    if (!LETTER.test(character)) continue;
    if (RTL_LETTER.test(character)) return "rtl";
    if (LTR_LETTER.test(character)) return "ltr";
  }
  return "ltr";
}
