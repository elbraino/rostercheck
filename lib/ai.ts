import { q } from "./db";

/**
 * AI web checks (Unlid) are off unless AI_ENABLED=1 and OSINT_API_KEY are both set.
 * Off: statuses come from API-Football (and Wikidata) only; no AI calls, no AI buttons in the back office.
 */
export function aiEnabled(): boolean {
  return process.env.AI_ENABLED === "1" && Boolean(process.env.OSINT_API_KEY);
}

/** The AI provider refused a call because the account has no credit left. */
export class AiNoCredit extends Error {}

const FLAG = "ai:nocredit";
/** After a "no credit" answer, background jobs skip AI calls this long, then try one run again. */
const PAUSE_MIN = 30;

export function isNoCredit(status: number, message: string): boolean {
  return status === 402 || /insufficient (balance|credit|funds)|top up|out of credit/i.test(message);
}

/**
 * Turns a failed AI response into an error. When the account is out of credit, remembers it
 * (so the background jobs pause their AI calls and the admin panel shows it) and throws AiNoCredit.
 */
export async function aiFail(status: number, body: unknown): Promise<never> {
  const message = String((body as { error?: { message?: unknown } } | null)?.error?.message ?? status);
  if (isNoCredit(status, message)) {
    await q("INSERT INTO rc_cache (key, payload, fetched_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, fetched_at = now()",
      [FLAG, JSON.stringify({ message: message.slice(0, 500) })]).catch(() => undefined);
    throw new AiNoCredit(`Crédit IA épuisé : ${message}`.slice(0, 600));
  }
  throw new Error(`IA : ${message}`);
}

export type AiCredit = { since: string; message: string };

/** Last "no credit" answer still on record (cleared by the next run whose AI calls go through), or null. */
export async function aiCreditProblem(): Promise<AiCredit | null> {
  const [r] = await q<{ fetched_at: Date; payload: { message?: string } }>("SELECT fetched_at, payload FROM rc_cache WHERE key = $1", [FLAG]);
  return r ? { since: r.fetched_at.toISOString(), message: r.payload?.message ?? "" } : null;
}

/** True while background jobs should not spend AI calls (credit ran out less than PAUSE_MIN ago). */
export async function aiPaused(): Promise<boolean> {
  const [r] = await q<{ x: number }>("SELECT 1 AS x FROM rc_cache WHERE key = $1 AND fetched_at > now() - make_interval(mins => $2)", [FLAG, PAUSE_MIN]);
  return Boolean(r);
}

/** Forgets the "no credit" state if nothing refused for lack of credit since `since` (the run's start). */
export async function clearAiCreditIfOk(since: Date): Promise<void> {
  await q("DELETE FROM rc_cache WHERE key = $1 AND fetched_at < $2", [FLAG, since]).catch(() => undefined);
}
