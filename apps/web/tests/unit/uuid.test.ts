import { describe, expect, it } from "vitest";
import { isUuid, normalizeBarcode, offFoodId, uuidv5 } from "@/lib/uuid";

describe("uuidv5", () => {
  it("stimmt mit dem Referenzwert aus der Spezifikation überein", () => {
    const dnsNamespace = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
    expect(uuidv5("www.example.com", dnsNamespace)).toBe("2ed6657d-e927-568b-95e1-2665a8aea6a2");
  });

  it("ist deterministisch und liefert gültige UUIDs", () => {
    expect(offFoodId("7610200337450")).toBe(offFoodId("7610200337450"));
    expect(offFoodId("7610200337450")).not.toBe(offFoodId("7610200337451"));
    expect(isUuid(offFoodId("7610200337450"))).toBe(true);
  });
});

describe("normalizeBarcode", () => {
  it("entfernt Fremdzeichen und füllt wie Open Food Facts auf", () => {
    expect(normalizeBarcode("7610 2003-37450")).toBe("7610200337450");
    expect(normalizeBarcode("036000291452")).toBe("0036000291452");
    expect(normalizeBarcode("1234567")).toBe("01234567");
    expect(normalizeBarcode("12345678")).toBe("12345678");
  });

  it("lehnt unplausible Eingaben ab", () => {
    expect(normalizeBarcode("abc")).toBeNull();
    expect(normalizeBarcode("12345")).toBeNull();
    expect(normalizeBarcode("123456789012345")).toBeNull();
  });
});
