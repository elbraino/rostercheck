import { Pool, type PoolClient, type QueryResultRow } from "pg";

declare global {
  // eslint-disable-next-line no-var
  var __rcPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __rcSchema: Promise<void> | undefined;
}

function pool(): Pool {
  if (!globalThis.__rcPool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL not configured");
    globalThis.__rcPool = new Pool({
      connectionString: url,
      max: 3,
      idleTimeoutMillis: 10_000,
      ssl: process.env.DATABASE_SSL === "require" ? { rejectUnauthorized: false } : undefined,
    });
  }
  return globalThis.__rcPool;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS rc_agents (
  id           uuid PRIMARY KEY,
  name         text NOT NULL,
  email        text,
  token        text UNIQUE NOT NULL,
  quota_extra  integer NOT NULL DEFAULT 0,
  full_until   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_view_at timestamptz
);

CREATE TABLE IF NOT EXISTS rc_contacts (
  id            uuid PRIMARY KEY,
  agent_id      uuid NOT NULL REFERENCES rc_agents(id) ON DELETE CASCADE,
  name          text NOT NULL,
  birth_year    integer,
  club          text,
  nationality   text,
  pin_wikidata  text,
  pin_af        integer,
  result        jsonb,
  classified_at timestamptz,
  last_error    text,
  unlocked      boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS label text;
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS role text;
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS phones text[] NOT NULL DEFAULT '{}';
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS enrichment jsonb;
ALTER TABLE rc_agents ADD COLUMN IF NOT EXISTS team boolean NOT NULL DEFAULT false;
ALTER TABLE rc_agents ADD COLUMN IF NOT EXISTS trusted boolean NOT NULL DEFAULT false;
ALTER TABLE rc_agents ADD COLUMN IF NOT EXISTS hide_agents boolean NOT NULL DEFAULT false;
ALTER TABLE rc_agents ADD COLUMN IF NOT EXISTS show_news boolean NOT NULL DEFAULT true;
DELETE FROM rc_unlocks u USING rc_contacts c WHERE u.contact_id = c.id AND (COALESCE(c.role, '') = 'agent' OR COALESCE(c.enrichment->>'role', '') = 'agent');
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS representation jsonb;
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS rep_checked_at timestamptz;
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS club_check jsonb;
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS club_override jsonb;
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS excluded_qids text[] NOT NULL DEFAULT '{}';
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS verified jsonb;
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS cleanup_ok boolean NOT NULL DEFAULT false;
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS private boolean NOT NULL DEFAULT false;
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS emails text[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS rc_contacts_agent ON rc_contacts (agent_id, created_at);
CREATE INDEX IF NOT EXISTS rc_contacts_stale ON rc_contacts (classified_at);

-- Shared catalogue: contacts belong to nobody; agent_id only records who imported them.
ALTER TABLE rc_contacts ALTER COLUMN agent_id DROP NOT NULL;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rc_contacts_agent_id_fkey' AND confdeltype = 'c') THEN
    ALTER TABLE rc_contacts DROP CONSTRAINT rc_contacts_agent_id_fkey;
    ALTER TABLE rc_contacts ADD CONSTRAINT rc_contacts_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES rc_agents(id) ON DELETE SET NULL;
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS rc_unlocks (
  agent_id   uuid NOT NULL REFERENCES rc_agents(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES rc_contacts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (agent_id, contact_id)
);
INSERT INTO rc_unlocks (agent_id, contact_id)
  SELECT agent_id, id FROM rc_contacts WHERE unlocked AND agent_id IS NOT NULL
  ON CONFLICT DO NOTHING;
UPDATE rc_contacts SET unlocked = false WHERE unlocked;

CREATE TABLE IF NOT EXISTS rc_reports (
  id          uuid PRIMARY KEY,
  contact_id  uuid NOT NULL REFERENCES rc_contacts(id) ON DELETE CASCADE,
  agent_id    uuid REFERENCES rc_agents(id) ON DELETE SET NULL,
  phone       text NOT NULL,
  note        text,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','removed','dismissed')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS rc_reports_open ON rc_reports (contact_id, phone, agent_id) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS rc_suggestions (
  id          uuid PRIMARY KEY,
  contact_id  uuid NOT NULL REFERENCES rc_contacts(id) ON DELETE CASCADE,
  agent_id    uuid REFERENCES rc_agents(id) ON DELETE SET NULL,
  source      text NOT NULL CHECK (source IN ('agent','ia')),
  kind        text NOT NULL CHECK (kind IN ('name','club','note')),
  value       text NOT NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','approved','rejected')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
ALTER TABLE rc_suggestions ADD COLUMN IF NOT EXISTS before text;
ALTER TABLE rc_suggestions DROP CONSTRAINT IF EXISTS rc_suggestions_kind_check;
ALTER TABLE rc_suggestions ADD CONSTRAINT rc_suggestions_kind_check CHECK (kind IN ('name','club','note','agent','verify'));
CREATE UNIQUE INDEX IF NOT EXISTS rc_suggestions_open ON rc_suggestions (contact_id, kind, value) WHERE status = 'open';
ALTER TABLE rc_suggestions ADD COLUMN IF NOT EXISTS auto boolean NOT NULL DEFAULT false;
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS news jsonb;
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS news_checked_at timestamptz;
ALTER TABLE rc_contacts ADD COLUMN IF NOT EXISTS org_ai jsonb;
CREATE TABLE IF NOT EXISTS rc_access_requests (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  org text,
  phone text,
  email text,
  referrer text,
  message text,
  ip text,
  ua text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','refused')),
  agent_id uuid REFERENCES rc_agents(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS rc_access_requests_time ON rc_access_requests (created_at DESC);
CREATE INDEX IF NOT EXISTS rc_access_requests_email ON rc_access_requests (lower(email)) WHERE status = 'open';
CREATE TABLE IF NOT EXISTS rc_job_runs (
  id bigserial PRIMARY KEY,
  job text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  ok boolean,
  summary jsonb,
  error text
);
CREATE INDEX IF NOT EXISTS rc_job_runs_job ON rc_job_runs (job, started_at DESC);
UPDATE rc_contacts SET news = NULL WHERE news IS NOT NULL AND (result->>'category' IS DISTINCT FROM 'tm_profile' OR COALESCE(role, 'unknown') IN ('agent','director','scout','staff'));
-- One-off backfill of the history: AI changes applied automatically before it was recorded.
INSERT INTO rc_suggestions (id, contact_id, source, kind, value, status, created_at, resolved_at, auto)
  SELECT gen_random_uuid(), c.id, 'ia', 'agent', c.representation::text, 'approved', COALESCE((c.representation->>'checkedAt')::timestamptz, now()), COALESCE((c.representation->>'checkedAt')::timestamptz, now()), true
  FROM rc_contacts c WHERE c.representation->>'origin' = 'web' AND NOT EXISTS (SELECT 1 FROM rc_suggestions s WHERE s.contact_id = c.id AND s.kind = 'agent' AND s.auto);
INSERT INTO rc_suggestions (id, contact_id, source, kind, value, status, created_at, resolved_at, auto)
  SELECT gen_random_uuid(), c.id, 'ia', 'club', 'Transfermarkt : ' || COALESCE(c.club_check->>'club', c.club_check->>'status', '?'), 'approved', COALESCE((c.club_check->>'checkedAt')::timestamptz, now()), COALESCE((c.club_check->>'checkedAt')::timestamptz, now()), true
  FROM rc_contacts c WHERE c.club_check IS NOT NULL AND c.club_check->>'confidence' IS DISTINCT FROM 'low' AND NOT EXISTS (SELECT 1 FROM rc_suggestions s WHERE s.contact_id = c.id AND s.kind = 'club' AND s.auto);

CREATE TABLE IF NOT EXISTS rc_events (
  id          bigserial PRIMARY KEY,
  agent_id    uuid REFERENCES rc_agents(id) ON DELETE CASCADE,
  kind        text NOT NULL,
  contact_id  uuid REFERENCES rc_contacts(id) ON DELETE SET NULL,
  detail      text,
  ip          text,
  ua          text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rc_events_agent ON rc_events (agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS rc_events_time ON rc_events (created_at DESC);
ALTER TABLE rc_events ADD COLUMN IF NOT EXISTS duration_s integer;
ALTER TABLE rc_agents ADD COLUMN IF NOT EXISTS terms_version text;
ALTER TABLE rc_agents ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz;

CREATE TABLE IF NOT EXISTS rc_devices (
  id          uuid PRIMARY KEY,
  agent_id    uuid NOT NULL REFERENCES rc_agents(id) ON DELETE CASCADE,
  device_hash text NOT NULL,
  label       text,
  ip          text,
  status      text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','pending','blocked')),
  first_seen  timestamptz NOT NULL DEFAULT now(),
  last_seen   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agent_id, device_hash)
);

CREATE TABLE IF NOT EXISTS rc_codes (
  id          uuid PRIMARY KEY,
  code_hash   text UNIQUE NOT NULL,
  code_hint   text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('quota','full')),
  quota       integer,
  days        integer,
  agent_id    uuid REFERENCES rc_agents(id) ON DELETE CASCADE,
  redeemed_by uuid REFERENCES rc_agents(id) ON DELETE SET NULL,
  redeemed_at timestamptz,
  label       text,
  revoked     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rc_cache (
  key        text PRIMARY KEY,
  payload    jsonb NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rc_redeem_attempts (
  key        text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rc_redeem_key ON rc_redeem_attempts (key, created_at);
`;

export async function ensureSchema(): Promise<void> {
  if (!globalThis.__rcSchema) {
    globalThis.__rcSchema = pool()
      .query(SCHEMA)
      .then(() => undefined)
      .catch((e) => {
        globalThis.__rcSchema = undefined;
        throw e;
      });
  }
  return globalThis.__rcSchema;
}

export async function q<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  await ensureSchema();
  const res = await pool().query<T>(sql, params);
  return res.rows;
}

export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema();
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}
