import type { ContactResult } from "./types";

export type VerifyLevel = "team" | "auto" | "none";

/** team = confirmed by a person; auto = club / nationality concordant or API-Football exact birth date; none = name only. */
export function verifyLevel(r: ContactResult | null | undefined, v: { ok: boolean; qid: string | null } | null | undefined): VerifyLevel {
  if (!r || !r.wikidataId) return "none";
  if (v?.ok && v.qid === r.wikidataId) return "team";
  if (r.sources?.includes("api-football") || /^(Élevée|Bonne)/.test(r.confidenceLabel ?? "")) return "auto";
  return "none";
}
