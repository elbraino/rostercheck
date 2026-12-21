import { describe, expect, it } from "vitest";
import { applyOverride, parseOverride } from "@/lib/override";
import type { ContactResult } from "@/lib/types";

const r = (lt: string | null): ContactResult => ({ ref: "1", name: "X", category: "tm_profile", profile: "player", confidence: 1, currentClub: "Fenerbahçe", statusText: "Joueur – Fenerbahçe", sources: ["api-football"], statusCheckedAt: "2026-12-20T00:00:00Z", lastTransfer: lt ? { date: lt, from: "A", to: "Fenerbahçe", type: null } : null });
const ov = { club: "Ajax", free: false, by: "admin", at: "2026-12-21T10:00:00Z" };

describe("club override", () => {
  it("shows the team's club", () => {
    const x = applyOverride(r("2024-08-01"), ov);
    expect(x.currentClub).toBe("Ajax");
    expect(x.statusText).toBe("Joueur – Ajax");
    expect(x.sources).toContain("team");
  });
  it("gives way once API-Football records a newer transfer", () => {
    expect(applyOverride(r("2027-01-15"), ov).currentClub).toBe("Fenerbahçe");
  });
  it("reads empty or 'libre' as free agent", () => {
    expect(parseOverride("", null).free).toBe(true);
    expect(parseOverride("Libre", null).free).toBe(true);
    expect(applyOverride(r(null), parseOverride("libre", null)).statusText).toBe("Libre, sans club");
  });
});
