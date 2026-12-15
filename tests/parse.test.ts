import { describe, expect, it } from "vitest";
import { parseCsv, parsePaste, parseVcf, dedupe } from "@/lib/parse";

describe("parseCsv", () => {
  it("reads headers in French with first/last name split", () => {
    const csv = "Prénom;Nom;Date de naissance;Club;Téléphone\nAchraf;Hakimi;04/11/1998;PSG;+33600000000\nPlombier;;;;0611\n";
    const out = parseCsv(csv);
    expect(out[0].phones).toEqual(["+33600000000"]);
    expect(out).toMatchObject([
      { name: "Achraf Hakimi", birthYear: 1998, club: "PSG", nationality: null },
      { name: "Plombier", birthYear: null, club: null, nationality: null },
    ]);
  });
  it("handles headerless files", () => {
    expect(parseCsv("Sofiane Boufal,1993\nYoussef En-Nesyri,1997\n").map((c) => c.name)).toEqual(["Sofiane Boufal", "Youssef En-Nesyri"]);
  });
  it("skips phone-only and email rows", () => {
    expect(parseCsv("name\n+212 600 000 000\nfoo@bar.com\nBrahim Diaz\n").map((c) => c.name)).toEqual(["Brahim Diaz"]);
  });
});

describe("parseVcf", () => {
  it("reads FN, falls back to N, decodes quoted-printable, reads BDAY/ORG", () => {
    const vcf = [
      "BEGIN:VCARD", "VERSION:3.0", "FN:Achraf Hakimi", "BDAY:1998-11-04", "ORG:Paris SG;", "TEL:+33600000000", "END:VCARD",
      "BEGIN:VCARD", "VERSION:2.1", "N:Mbapp=C3=A9;Kylian;;;", "N;ENCODING=QUOTED-PRINTABLE;CHARSET=UTF-8:Mbapp=C3=A9;Kylian;;;", "END:VCARD",
      "BEGIN:VCARD", "VERSION:3.0", "FN:+33 6 00 00", "END:VCARD",
    ].join("\r\n");
    const out = parseVcf(vcf);
    expect(out[0]).toMatchObject({ name: "Achraf Hakimi", birthYear: 1998, club: "Paris SG", nationality: null });
    expect(out[1].name).toBe("Kylian Mbappé");
    expect(out[0].phones).toEqual(["+33600000000"]);
    expect(out).toHaveLength(2);
  });
});

describe("parsePaste", () => {
  it("accepts optional year and club", () => {
    expect(parsePaste("Achraf Hakimi; 1998; PSG\nYoussef En-Nesyri, 1997\nSofiane Boufal (1993)\n\n")).toMatchObject([
      { name: "Achraf Hakimi", birthYear: 1998, club: "PSG", nationality: null },
      { name: "Youssef En-Nesyri", birthYear: 1997, club: null, nationality: null },
      { name: "Sofiane Boufal", birthYear: 1993, club: null, nationality: null },
    ]);
  });
  it("dedupes", () => {
    expect(dedupe(parsePaste("Brahim Díaz\nbrahim diaz\n"))).toHaveLength(1);
  });
});
