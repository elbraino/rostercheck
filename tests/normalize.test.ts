import { describe, expect, it } from "vitest";
import { nameSimilarity, normalizeName, searchTerm } from "@/lib/normalize";

describe("normalizeName", () => {
  it("strips accents, punctuation and hyphens", () => {
    expect(normalizeName("Youssef En-Nesyri")).toBe("youssef en nesyri");
    expect(normalizeName("Kylian Mbappé")).toBe("kylian mbappe");
    expect(normalizeName("Martin Ødegaard")).toBe("martin odegaard");
  });
});

describe("nameSimilarity", () => {
  it("matches same player with accents/order variations", () => {
    expect(nameSimilarity("Kylian Mbappe", "Kylian Mbappé")).toBeGreaterThan(0.95);
    expect(nameSimilarity("Hakimi Achraf", "Achraf Hakimi")).toBeGreaterThan(0.95);
    expect(nameSimilarity("Achraf Hakimi", "Achraf Hakimi Mouh")).toBeGreaterThan(0.82);
  });
  it("rejects different players sharing a first name", () => {
    expect(nameSimilarity("Achraf Bencharki", "Achraf Hakimi")).toBeLessThan(0.5);
    expect(nameSimilarity("Maman", "Mamadou Sakho")).toBeLessThan(0.82);
  });
  it("tolerates small typos", () => {
    expect(nameSimilarity("Sofian Boufal", "Sofiane Boufal")).toBeGreaterThan(0.82);
  });
});

describe("searchTerm", () => {
  it("uses the last name when long enough", () => {
    expect(searchTerm("Achraf Hakimi")).toBe("hakimi");
    expect(searchTerm("Heung-min Son")).toBe("heung");
    expect(searchTerm("Ali Ba")).toBeNull();
  });
});
