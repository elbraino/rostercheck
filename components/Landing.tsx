"use client";

import { useEffect, useState } from "react";

const MAIL = "frouga@proton.me";

/** Public front door: closed tool, clear next step for invited users, and an access request that lands in the admin queue. */
export function Landing() {
  const [f, setF] = useState({ name: "", org: "", phone: "", email: "", referrer: "", message: "", hpw: "" });
  const [state, setState] = useState<"idle" | "busy" | "sent" | string>("idle");
  const [open, setOpen] = useState(false);
  useEffect(() => { void fetch("/api/track", { method: "POST", keepalive: true }).catch(() => undefined); }, []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setF({ ...f, [k]: e.target.value }); if (state !== "idle" && state !== "busy") setState("idle"); };
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setState("busy");
    try {
      const r = await fetch("/api/access-request", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "Envoi impossible, réessayez.");
      setState("sent");
    } catch (err) { setState(err instanceof Error ? err.message : "Envoi impossible, réessayez."); }
  };

  return (
    <main className="gate">
      <section className="gate-hero">
        <div className="brand gate-brand"><span className="brand-mark" /> Mercato.help</div>
        <h1>L&apos;outil privé d&apos;une équipe d&apos;agents de football.</h1>
        <p className="gate-lead">Accès réservé aux membres invités.</p>
      </section>

      <section className="gate-grid">
        <div className="gate-card">
          <h2><span aria-hidden="true">🔗</span> Vous avez reçu un lien ?</h2>
          <ol className="gate-steps">
            <li>Ouvrez-le <b>sur votre téléphone</b> : c&apos;est votre accès personnel.</li>
            <li>Lisez et acceptez les conditions d&apos;accès.</li>
            <li>Ajoutez l&apos;app à votre écran d&apos;accueil pour la retrouver en un geste.</li>
          </ol>
          <p className="gate-note">Le lien ne marche pas ou vous avez changé de téléphone ? Écrivez-nous : <a href={`mailto:${MAIL}?subject=${encodeURIComponent("Mon lien Mercato.help ne fonctionne pas")}`}>{MAIL}</a></p>
        </div>

        <div className="gate-card">
          <h2><span aria-hidden="true">✋</span> Demander un accès</h2>
          {state === "sent" ? (
            <div className="gate-sent" role="status">
              <p><b>Demande envoyée.</b></p>
              <p>Nous revenons vers vous par e-mail si elle est acceptée.</p>
            </div>
          ) : !open ? (
            <>
              <p className="gate-note" style={{ marginTop: 0 }}>Vous travaillez avec l&apos;équipe ou vous y êtes recommandé ? Présentez-vous, nous étudions chaque demande.</p>
              <div className="gate-actions">
                <button className="btn" onClick={() => setOpen(true)}>Remplir la demande</button>
              </div>
              <p className="gate-fine" style={{ marginTop: 10 }}>Ou par e-mail : <a href={`mailto:${MAIL}?subject=${encodeURIComponent("Demande d'accès à Mercato.help")}`}>{MAIL}</a></p>
            </>
          ) : (
            <form className="gate-form" onSubmit={send}>
              <label>Nom et prénom *<input className="field" required minLength={2} maxLength={100} autoComplete="name" value={f.name} onChange={set("name")} /></label>
              <label>Agence ou club<input className="field" maxLength={120} autoComplete="organization" value={f.org} onChange={set("org")} /></label>
              <div className="gate-two">
                <label>Téléphone<input className="field" type="tel" inputMode="tel" maxLength={30} placeholder="+212 6…" autoComplete="tel" value={f.phone} onChange={set("phone")} /></label>
                <label>E-mail *<input className="field" type="email" required maxLength={160} autoComplete="email" value={f.email} onChange={set("email")} /></label>
              </div>
              <label>Recommandé par<input className="field" maxLength={100} placeholder="Nom d'un membre de l'équipe" value={f.referrer} onChange={set("referrer")} /></label>
              <label>Message<textarea className="field" rows={3} maxLength={500} value={f.message} onChange={set("message")} /></label>
              <label className="gate-hp" aria-hidden="true">Laisser vide<input name="hpw" tabIndex={-1} autoComplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true" data-form-type="other" value={f.hpw} onChange={set("hpw")} /></label>
              {state !== "idle" && state !== "busy" && <p className="err" role="alert">{state}</p>}
              <div className="gate-actions">
                <button className="btn" disabled={state === "busy"}>{state === "busy" ? "Envoi…" : "Envoyer la demande"}</button>
                <button type="button" className="btn ghost" onClick={() => { setOpen(false); setState("idle"); }}>Annuler</button>
              </div>
              <p className="gate-fine">Nous répondons par e-mail. Vos informations servent uniquement à traiter la demande.</p>
            </form>
          )}
        </div>
      </section>
      <footer className="gate-foot">Mercato.help · accès sur invitation</footer>
    </main>
  );
}
