import { describe, expect, it } from "vitest";
import { prepareCivilText } from "./multilingual-text";

describe("Civil multilingual text preparation", () => {
  it("keeps original Persian-English input and canonicalizes Persian digits and punctuation", () => {
    const raw = "بار P = ۱۲٫۵ kN، گره A−B";
    const prepared = prepareCivilText(raw);

    expect(prepared.rawText).toBe(raw);
    expect(prepared.normalizedText).toBe("بار P = 12.5 kN, گره A-B");
    expect(prepared.direction).toBe("rtl");
    expect(prepared.containsPersianOrArabic).toBe(true);
    expect(prepared.containsLatin).toBe(true);
    expect(prepared.containsNonLatinDigits).toBe(true);
  });

  it("normalizes Arabic-Indic digits and common Arabic letter variants", () => {
    const prepared = prepareCivilText("ي = ١٢٣ كيلومتر");
    expect(prepared.normalizedText).toBe("ی = 123 کیلومتر");
  });

  it("preserves engineering notation and formula operators", () => {
    const raw = "σx = E × εx; φ=۳۰°; ∅20";
    const prepared = prepareCivilText(raw);
    expect(prepared.normalizedText).toBe("σx = E × εx; φ=30°; ∅20");
    expect(prepared.containsEngineeringSymbols).toBe(true);
  });

  it("removes directional formatting controls only from the analysis copy", () => {
    const raw = "‏بار ۱۲ kN";
    const prepared = prepareCivilText(raw);
    expect(prepared.rawText).toBe(raw);
    expect(prepared.normalizedText).toBe("بار 12 kN");
  });

  it("detects Latin-first mixed content without changing the source", () => {
    const raw = "Node A نیروی ۲۰ kN";
    const prepared = prepareCivilText(raw);
    expect(prepared.direction).toBe("ltr");
    expect(prepared.normalizedText).toBe("Node A نیروی 20 kN");
  });

  it("does not rewrite decimal dots, commas or engineering symbols", () => {
    const raw = "M = 12.5 kN·m, σ = 200 MPa";
    const prepared = prepareCivilText(raw);
    expect(prepared.normalizedText).toBe(raw);
    expect(prepared.containsEngineeringSymbols).toBe(true);
  });
});
