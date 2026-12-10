import { describe, expect, it } from "vitest";
import { getTextDirection } from "./text-direction";

describe("freeform canvas text direction", () => {
  it("uses RTL for Persian and Arabic-first text", () => {
    expect(getTextDirection("تیر با نیروی ۲۰ کیلونیوتن")).toBe("rtl");
    expect(getTextDirection("الحمل = 25 kN")).toBe("rtl");
  });

  it("uses LTR for formulas and Latin-first mixed content", () => {
    expect(getTextDirection("P = 20 kN")).toBe("ltr");
    expect(getTextDirection("P = ۲۰ kN و نیروی قائم")).toBe("ltr");
  });

  it("ignores leading digits and punctuation when finding the first strong letter", () => {
    expect(getTextDirection("۱۲۳ - تکیه‌گاه گیردار")).toBe("rtl");
    expect(getTextDirection("۲۰ × P = ۴۰")).toBe("ltr");
  });

  it("defaults to LTR when no strong-script letter exists", () => {
    expect(getTextDirection("۱۲۳ × ۴۵۶")).toBe("ltr");
    expect(getTextDirection("")).toBe("ltr");
  });
});
