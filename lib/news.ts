import { q } from "./db";
import type { ContactRow } from "./contacts";

/** A headline about a contact (title + link only: the article itself stays on the publisher's site). */
export type NewsItem = { title: string; url: string; source: string | null; at: string };

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const tokens = (s: string) => fold(s).replace(/[^a-z0-9]+/g, " ").split(" ").filter((t) => t.length > 2);
const CLUB_NOISE = new Set(["club", "football", "sporting", "athletic", "united", "city", "real", "olympique", "calcio", "spor", "the"]);
const FOOTBALL = /\b(foot|football|soccer|futbol|fútbol|calcio|mercato|transfert|transfer|fichaje|club|ligue|liga|league|serie a|bundesliga|coach|entra[iî]neur|attaquant|d[ée]fenseur|milieu|gardien|but|goal|match|bless|injur|botola|caf|fifa|uefa|s[ée]lection)\b/i;

function decode(s: string): string {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/<[^>]+>/g, "").trim();
}

/** Google News search (RSS), last 7 days. */
async function search(query: string, lang: "fr" | "en"): Promise<Array<NewsItem & { text: string }>> {
  const loc = lang === "fr" ? "hl=fr&gl=FR&ceid=FR:fr" : "hl=en-GB&gl=GB&ceid=GB:en";
  const res = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:7d`)}&${loc}`, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; MercatoHelp/1.0)" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`news ${res.status}`);
  const xml = await res.text();
  const out: Array<NewsItem & { text: string }> = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const get = (tag: string) => { const x = it.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`)); return x ? decode(x[1]) : ""; };
    const url = get("link");
    const title = get("title");
    const at = get("pubDate");
    if (!url.startsWith("http") || !title) continue;
    const source = get("source") || null;
    out.push({ title: source && title.endsWith(` - ${source}`) ? title.slice(0, -(source.length + 3)) : title, url, source, at: at ? new Date(at).toISOString() : new Date().toISOString(), text: `${title} ${get("description")}` });
  }
  return out;
}

/**
 * Recent headlines for one player or coach. Kept only when the headline names him (full surname, and first
 * name or club) AND is about football (club named or football vocabulary): namesakes are the main risk.
 */
export async function newsFor(c: ContactRow): Promise<NewsItem[]> {
  const r = c.result;
  const name = (r?.matchedName ?? c.name).trim();
  const parts = tokens(name);
  if (parts.length < 2) return [];
  const last = parts[parts.length - 1];
  const first = parts[0];
  const club = r?.currentClub ?? null;
  const clubToks = club ? tokens(club).filter((t) => !CLUB_NOISE.has(t)) : [];
  const query = club ? `"${name}" "${club}"` : `"${name}" football`;
  const found = [...(await search(query, "fr")), ...(await search(`"${name}" football`, "en").catch(() => []))];
  const seen = new Set<string>();
  const keep: NewsItem[] = [];
  for (const n of found.sort((a, b) => b.at.localeCompare(a.at))) {
    const t = fold(n.text);
    const words = new Set(tokens(n.text));
    if (!new Set(tokens(n.title)).has(last)) continue; // surname must be in the headline itself
    const clubHit = clubToks.length > 0 && clubToks.some((k) => words.has(k));
    if (!words.has(first) && !clubHit) continue;
    if (!clubHit && !FOOTBALL.test(t)) continue;
    if (Date.now() - new Date(n.at).getTime() > 7 * 86400_000) continue;
    const key = fold(n.title).slice(0, 60);
    if (seen.has(key)) continue;
    seen.add(key);
    keep.push({ title: n.title.slice(0, 200), url: n.url, source: n.source, at: n.at });
    if (keep.length >= 3) break;
  }
  return keep;
}

/** Cron: refresh headlines for active players and coaches, each at most once a day. */
export async function refreshNews(limit: number): Promise<{ checked: number; withNews: number }> {
  const rows = await q<ContactRow>(
    `SELECT * FROM rc_contacts
     WHERE result->>'category' = 'tm_profile' AND result->>'profile' IN ('player','coach')
       AND COALESCE(role, 'unknown') NOT IN ('agent','director','scout','staff')
       AND (news_checked_at IS NULL OR news_checked_at < now() - interval '20 hours')
     ORDER BY news_checked_at NULLS FIRST, created_at LIMIT $1`,
    [limit],
  );
  let withNews = 0;
  if (!rows.length) return { checked: 0, withNews };
  for (const c of rows) {
    let items: NewsItem[];
    try { items = await newsFor(c); } catch { break; } // source unavailable: retry on next run
    await q("UPDATE rc_contacts SET news = $2, news_checked_at = now() WHERE id = $1", [c.id, items.length ? JSON.stringify(items) : null]);
    if (items.length) withNews++;
  }
  return { checked: rows.length, withNews };
}

/** Headlines younger than 7 days (older ones are dropped at display time). */
export function freshNews(news: unknown): NewsItem[] | null {
  if (!Array.isArray(news)) return null;
  const ok = (news as NewsItem[]).filter((n) => n?.url && Date.now() - new Date(n.at).getTime() <= 7 * 86400_000);
  return ok.length ? ok : null;
}
