import { q } from "@/lib/db";

export const dynamic = "force-dynamic";

type Stats = { total: number; tm: number; coaches: number; officials: number; agents: number; reachable: number };

async function stats(): Promise<Stats | null> {
  try {
    const [s] = await q<Stats>(`
      SELECT COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE result->>'transfermarktUrl' IS NOT NULL)::int AS tm,
        COUNT(*) FILTER (WHERE result->>'profile' = 'coach')::int AS coaches,
        COUNT(*) FILTER (WHERE role IN ('director','scout','staff') OR result->>'profile' = 'official')::int AS officials,
        COUNT(*) FILTER (WHERE role = 'agent')::int AS agents,
        COUNT(*) FILTER (WHERE cardinality(phones) > 0)::int AS reachable
      FROM rc_contacts WHERE NOT private`);
    return s ?? null;
  } catch {
    return null;
  }
}

const fmt = (n: number) => n.toLocaleString("fr-FR");

export default async function Page() {
  const s = await stats();
  const wa = `https://wa.me/212638817905?text=${encodeURIComponent("Bonjour, je souhaite un accès à Mercato.help.")}`;
  const mail = `mailto:rachidh74@gmail.com?subject=${encodeURIComponent("Demande d'accès Mercato.help")}`;

  return (
    <div className="lp">
      <header className="lp-top">
        <div className="lp-in lp-nav">
          <div className="brand"><span className="brand-mark" /> Mercato.help</div>
          <a className="lp-btn sm" href={wa} target="_blank" rel="noopener">Demander un accès</a>
        </div>
      </header>

      <section className="lp-hero">
        <div className="lp-in lp-hero-grid">
          <div>
            <p className="lp-kicker">Pour agents de joueurs</p>
            <h1>Le carnet du mercato.<br /><span>À jour chaque matin.</span></h1>
            <p className="lp-lead">
              Joueurs, entraîneurs, directeurs sportifs et agents, reliés à leur fiche Transfermarkt.
              Le club actuel et le statut de chacun sont revérifiés chaque jour. Un clic pour appeler ou écrire sur WhatsApp.
            </p>
            <div className="lp-cta">
              <a className="lp-btn" href={wa} target="_blank" rel="noopener">Demander un accès sur WhatsApp</a>
              <a className="lp-alt" href={mail}>ou par e-mail</a>
            </div>
            <p className="lp-note">5 contacts offerts pour essayer</p>
          </div>

          <div className="lp-demo" aria-hidden="true">
            <div className="ccard demo">
              <div className="avatar p-coach">JD</div>
              <div className="demo-body">
                <div className="demo-head"><b>Entraîneur principal</b><span className="tm-btn">Transfermarkt ↗</span></div>
                <div className="sub">52 ans · Portugal</div>
                <div className="cstatus"><span className="dot p-coach" /> En poste · Primeira Liga · depuis 2025</div>
                <div className="reach"><span className="mono blur">+351 9•• ••• •••</span><span className="wa">WhatsApp</span></div>
              </div>
            </div>
            <div className="ccard demo">
              <div className="avatar p-player">MK</div>
              <div className="demo-body">
                <div className="demo-head"><b>Milieu offensif</b><span className="tm-btn">Transfermarkt ↗</span></div>
                <div className="sub">24 ans · Maroc</div>
                <div className="cstatus"><span className="dot p-player" /> Joueur · Botola Pro · fin de contrat 2027</div>
                <div className="reach"><span className="mono blur">+212 6•• ••• •••</span><span className="wa">WhatsApp</span></div>
              </div>
            </div>
            <div className="ccard demo locked">
              <div className="avatar p-none">🔒</div>
              <div className="demo-body"><b>Directeur sportif</b><div className="sub">Débloquez avec un code d'accès</div></div>
            </div>
          </div>
        </div>
      </section>

      {s && s.total > 0 && (
        <section className="lp-in lp-stats">
          <div><b>{fmt(s.total)}</b><span>contacts football</span></div>
          <div><b>{fmt(s.tm)}</b><span>reliés à Transfermarkt</span></div>
          <div><b>{fmt(s.agents + s.officials + s.coaches)}</b><span>agents, coachs, dirigeants</span></div>
          <div><b>{fmt(s.reachable)}</b><span>joignables directement</span></div>
        </section>
      )}

      <section className="lp-in lp-feats">
        <article>
          <h3>Classé</h3>
          <p>Chaque contact est identifié : joueur, ancien joueur, entraîneur, dirigeant, scout ou agent. Filtrez en un geste.</p>
        </article>
        <article>
          <h3>Vérifié</h3>
          <p>Lien direct vers la fiche Transfermarkt. Club actuel et statut recalculés chaque nuit, pour ne pas appeler un joueur parti il y a deux saisons.</p>
        </article>
        <article>
          <h3>Joignable</h3>
          <p>Téléphone et WhatsApp en un clic depuis le mobile. Le carnet s'enrichit en continu.</p>
        </article>
      </section>

      <section className="lp-in lp-how">
        <h2>Comment ça marche</h2>
        <ol>
          <li><b>Demandez un accès.</b> Vous recevez un lien privé, sans mot de passe.</li>
          <li><b>Essayez.</b> 5 contacts sont ouverts tout de suite, le reste du carnet est visible mais verrouillé.</li>
          <li><b>Débloquez.</b> Un code ouvre un pack de contacts ou l'accès complet pour la durée choisie.</li>
        </ol>
        <div className="lp-cta">
          <a className="lp-btn" href={wa} target="_blank" rel="noopener">Demander un accès sur WhatsApp</a>
          <a className="lp-alt dark" href={mail}>ou par e-mail</a>
        </div>
      </section>

    </div>
  );
}
