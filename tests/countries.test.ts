import { describe, expect, it } from "vitest";
import { countryFromNationality, countryFromPhones } from "@/lib/countries";

describe("countryFromNationality", () => {
  it("reads Wikidata and API-Football spellings", () => {
    expect(countryFromNationality("France")).toMatchObject({ code: "FR", flag: "🇫🇷", name: "France" });
    expect(countryFromNationality("Kingdom of the Netherlands")?.code).toBe("NL");
    expect(countryFromNationality("Côte d'Ivoire")?.code).toBe("CI");
    expect(countryFromNationality("Cote D'Ivoire")?.code).toBe("CI");
    expect(countryFromNationality("Congo DR")?.code).toBe("CD");
    expect(countryFromNationality("Korea Republic")?.code).toBe("KR");
    expect(countryFromNationality("Bosnia and Herzegovina")?.code).toBe("BA");
    expect(countryFromNationality("Turkey")?.code).toBe("TR");
    expect(countryFromNationality("Morocco")?.name).toBe("Maroc");
    expect(countryFromNationality("England")?.name).toBe("Angleterre");
  });
  it("returns null for unknown or empty values", () => {
    expect(countryFromNationality("")).toBeNull();
    expect(countryFromNationality("Atlantis")).toBeNull();
  });
});

describe("countryFromPhones", () => {
  it("uses the international calling code", () => {
    expect(countryFromPhones(["+33 6 12 34 56 78"])?.code).toBe("FR");
    expect(countryFromPhones(["0612345678", "+212 6 61 00 00 00"])?.code).toBe("MA");
    expect(countryFromPhones(["0044 7700 900000"])?.code).toBe("GB");
    expect(countryFromPhones(["+1 212 555 0100"])?.code).toBe("US");
    expect(countryFromPhones(["0612345678"])).toBeNull();
  });
});
