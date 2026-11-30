import { describe, expect, it } from "vitest";
import { detectDefaultLang, LANGS, pickName } from "@/lib/lang";

describe("lang", () => {
  it("lists the launch languages", () => {
    expect(LANGS).toEqual(["el", "en", "tr"]);
  });
  it("pickName prefers lang, then en, then und, then any", () => {
    expect(pickName({ el: "Πύλη Αμμοχώστου", en: "Famagusta Gate" }, "tr")).toBe("Famagusta Gate");
    expect(pickName({ und: "Büyük Han" }, "el")).toBe("Büyük Han");
    expect(pickName({ el: "Α", en: "B", tr: "C" }, "tr")).toBe("C");
    expect(pickName({ und: "U", el: "Α" }, "tr")).toBe("U");
    expect(pickName({ el: "Α" }, "tr")).toBe("Α");
  });
  it("detectDefaultLang maps navigator language", () => {
    expect(detectDefaultLang("el-CY")).toBe("el");
    expect(detectDefaultLang("tr")).toBe("tr");
    expect(detectDefaultLang("de-DE")).toBe("en");
  });
});
