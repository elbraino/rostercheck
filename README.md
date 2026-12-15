# RosterCheck

Back office + agent portal for FIFA player agents: contacts entered in the back office are classified (Transfermarkt profile, latest status), the agent reads them through a private link — 5 free contacts, then single-use codes (pack / full access).

- Transfermarkt link: Wikidata P2446 (player) / P2447 (staff) IDs, CC0. transfermarkt.com is never called.
- Status: Wikidata career spells (coach, employer, club); optional API-Football enrichment (`API_FOOTBALL_KEY`).
- Back office: `/admin` (ADMIN_TOKEN). Agent portal: `/a/<token>`.
- Daily refresh: `GET /api/cron/refresh` with `Authorization: Bearer $CRON_SECRET`.

Env: see `.env.example`. `npm i && npm test && npm run build`.
