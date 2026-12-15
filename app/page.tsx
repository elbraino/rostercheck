export default function Page() {
  return (
    <>
      <header className="topbar"><div className="topbar-inner"><div className="brand"><span className="brand-mark" /> RosterCheck <small className="hide-sm">pour agents FIFA</small></div></div></header>
      <main className="wrap">
        <section className="hero">
          <h1>Votre carnet de contacts, classé par joueur et à jour.</h1>
          <p>Nous identifions les joueurs parmi vos contacts, les relions à leur fiche Transfermarkt et suivons leur statut : club actuel, dernier transfert, blessure.</p>
        </section>
        <section className="card">
          <h2>Accès agent</h2>
          <p className="sub" style={{ margin: 0 }}>Votre espace s'ouvre avec le lien privé qui vous a été envoyé. Les 5 premiers contacts sont offerts. Un code d'accès débloque la suite.</p>
        </section>
      </main>
    </>
  );
}
