import { q } from "./db";
import { notifyAdmin } from "./mail";

export type JobName = "refresh" | "enrich";

/** How often each job is expected to run (Railway cron services), and when it counts as late. */
export const JOBS: Record<JobName, { label: string; every: string; lateAfterMin: number }> = {
  enrich: { label: "Vérifications web, actu, portraits", every: "toutes les 10 min", lateAfterMin: 45 },
  refresh: { label: "Mise à jour quotidienne des statuts", every: "chaque jour à 4h17 UTC", lateAfterMin: 26 * 60 },
};

/** Step errors a job wants to report without failing the whole run. */
export class StepErrors {
  list: string[] = [];
  add(step: string, e: unknown) { this.list.push(`${step} : ${e instanceof Error ? e.message : String(e)}`.slice(0, 300)); }
}

/**
 * Runs a cron job and records the run (start, end, result or error) in rc_job_runs.
 * A failure, or step errors, sends one admin e-mail per job per 6 hours.
 */
export async function runJob<T extends object>(job: JobName, fn: (errs: StepErrors) => Promise<T>): Promise<T> {
  const [{ id }] = await q<{ id: string }>("INSERT INTO rc_job_runs (job) VALUES ($1) RETURNING id", [job]);
  const errs = new StepErrors();
  try {
    const out = await fn(errs);
    await q("UPDATE rc_job_runs SET finished_at = now(), ok = $2, summary = $3, error = $4 WHERE id = $1",
      [id, errs.list.length === 0, JSON.stringify(out).slice(0, 4000), errs.list.join("\n") || null]);
    if (errs.list.length) await alertOnce(`job:${job}`, `Mercato.help : erreurs dans « ${JOBS[job].label} »`, errs.list.join("\n"));
    return out;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await q("UPDATE rc_job_runs SET finished_at = now(), ok = false, error = $2 WHERE id = $1", [id, msg.slice(0, 2000)]).catch(() => undefined);
    await alertOnce(`job:${job}`, `Mercato.help : échec de « ${JOBS[job].label} »`, msg);
    throw e;
  } finally {
    await q("DELETE FROM rc_job_runs WHERE started_at < now() - interval '30 days'").catch(() => undefined);
  }
}

/** Sends an admin e-mail unless one with the same key went out in the last `hours`. */
export async function alertOnce(key: string, subject: string, text: string, hours = 6): Promise<void> {
  const k = `alert:${key}`;
  const [fresh] = await q<{ x: number }>("SELECT 1 AS x FROM rc_cache WHERE key = $1 AND fetched_at > now() - make_interval(hours => $2)", [k, hours]);
  if (fresh) return;
  await q("INSERT INTO rc_cache (key, payload, fetched_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, fetched_at = now()", [k, JSON.stringify({ subject })]);
  await notifyAdmin(subject, `${text}\n\nVoir le back office : ${process.env.APP_URL ?? "https://mercato.help"}/admin`);
}

export type JobStatus = { job: JobName; label: string; every: string; lastStart: string | null; lastOk: string | null; lastError: string | null; lastErrorAt: string | null; runs24h: number; failed24h: number; late: boolean; running: boolean };

export async function jobStatuses(): Promise<JobStatus[]> {
  const rows = await q<{ job: JobName; last_start: Date | null; last_ok: Date | null; last_error: string | null; last_error_at: Date | null; runs24h: number; failed24h: number; running: boolean }>(
    `SELECT j.job,
       (SELECT max(started_at) FROM rc_job_runs r WHERE r.job = j.job) AS last_start,
       (SELECT max(finished_at) FROM rc_job_runs r WHERE r.job = j.job AND r.ok) AS last_ok,
       (SELECT error FROM rc_job_runs r WHERE r.job = j.job AND r.error IS NOT NULL ORDER BY started_at DESC LIMIT 1) AS last_error,
       (SELECT started_at FROM rc_job_runs r WHERE r.job = j.job AND r.error IS NOT NULL ORDER BY started_at DESC LIMIT 1) AS last_error_at,
       (SELECT COUNT(*)::int FROM rc_job_runs r WHERE r.job = j.job AND r.started_at > now() - interval '24 hours') AS runs24h,
       (SELECT COUNT(*)::int FROM rc_job_runs r WHERE r.job = j.job AND r.started_at > now() - interval '24 hours' AND (r.ok = false OR r.finished_at IS NULL AND r.started_at < now() - interval '5 minutes')) AS failed24h,
       EXISTS (SELECT 1 FROM rc_job_runs r WHERE r.job = j.job AND r.finished_at IS NULL AND r.started_at > now() - interval '5 minutes') AS running
     FROM unnest($1::text[]) AS j(job)`, [Object.keys(JOBS)]);
  return rows.map((r) => {
    const cfg = JOBS[r.job];
    const ref = r.last_ok ?? null;
    return {
      job: r.job, label: cfg.label, every: cfg.every,
      lastStart: r.last_start?.toISOString() ?? null, lastOk: r.last_ok?.toISOString() ?? null,
      lastError: r.last_error, lastErrorAt: r.last_error_at?.toISOString() ?? null,
      runs24h: r.runs24h, failed24h: r.failed24h, running: r.running,
      // No run recorded yet (fresh deploy): not late until the job has had its first chance to run.
      late: r.last_start ? !ref || Date.now() - ref.getTime() > cfg.lateAfterMin * 60_000 : false,
    };
  });
}

/** Called from the frequent job: warns the admin when another job has not succeeded in time. */
export async function checkLateJobs(): Promise<void> {
  for (const s of await jobStatuses()) {
    if (s.late && s.lastStart) await alertOnce(`late:${s.job}`, `Mercato.help : « ${s.label} » en retard`, `Dernier succès : ${s.lastOk ?? "jamais"}. Attendu ${s.every}.`, 24);
  }
}
