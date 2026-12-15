import { q } from "./db";
import type { ContactResult } from "./types";

type Payload = Omit<ContactResult, "ref" | "name">;

function ttlHours(): number {
  const n = Number(process.env.CACHE_TTL_HOURS ?? 24);
  return Number.isFinite(n) && n > 0 ? n : 24;
}

export const dbCache = {
  async cacheGet(key: string): Promise<Payload | null> {
    const rows = await q<{ payload: Payload }>(
      "SELECT payload FROM rc_cache WHERE key = $1 AND fetched_at > now() - make_interval(hours => $2::int)",
      [key, Math.ceil(ttlHours())],
    );
    return rows[0]?.payload ?? null;
  },
  async cacheSet(key: string, value: Payload): Promise<void> {
    await q(
      "INSERT INTO rc_cache (key, payload, fetched_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, fetched_at = now()",
      [key, JSON.stringify(value)],
    );
  },
};
