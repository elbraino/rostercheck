import { describe, expect, it } from "vitest";
import { applyClubCheck, type ClubCheck } from "@/lib/clubcheck";
import type { ContactResult } from "@/lib/types";

const cc: ClubCheck = { status: "club", club: "Fenerbahçe SK", onLoanFrom: null, since: "2024-08", confidence: "medium", sources: ["https://www.transfermarkt.com/x/profil/spieler/1"], checkedAt: "2026-10-01T00:00:00Z" };
const base = (sources: string[]): ContactResult => ({ ref: "1", name: "X", category: "tm_profile", profile: "player", confidence: 1, currentClub: "Charlotte", statusText: "Joueur – Charlotte", sources, statusCheckedAt: "2026-12-20T00:00:00Z" });

describe("applyClubCheck", () => {
  it("ignores the old AI check while AI is off", () => {
    expect(applyClubCheck(base(["wikidata"]), cc, false).currentClub).toBe("Charlotte");
  });
  it("never overrides API-Football, even with AI on", () => {
    expect(applyClubCheck(base(["wikidata", "api-football"]), cc, true).currentClub).toBe("Charlotte");
  });
  it("still fills in players API-Football did not match when AI is on", () => {
    expect(applyClubCheck(base(["wikidata"]), cc, true).currentClub).toBe("Fenerbahçe SK");
  });
});
