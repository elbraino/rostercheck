"use client";

import { useEffect, useState } from "react";

type BIP = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const KEY = "mh-install-dismissed";

/** Registers the service worker and offers "add to home screen" (Android button, iPhone instructions). */
export function InstallHint({ onInstalled }: { onInstalled?: () => void }) {
  const [evt, setEvt] = useState<BIP | null>(null);
  const [ios, setIos] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    let dismissed = false;
    try { dismissed = Number(localStorage.getItem(KEY) ?? 0) > Date.now() - 14 * 86400_000; } catch { /* storage unavailable */ }
    if (standalone || dismissed) return;
    const ua = navigator.userAgent;
    const isIos = /iPhone|iPad|iPod/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
    if (isIos) { setIos(true); setHidden(false); }
    const onBip = (e: Event) => { e.preventDefault(); setEvt(e as BIP); setHidden(false); };
    const onDone = () => { setHidden(true); onInstalled?.(); };
    window.addEventListener("beforeinstallprompt", onBip);
    window.addEventListener("appinstalled", onDone);
    return () => { window.removeEventListener("beforeinstallprompt", onBip); window.removeEventListener("appinstalled", onDone); };
  }, [onInstalled]);

  const dismiss = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* ignore */ } setHidden(true); };
  if (hidden || (!evt && !ios)) return null;
  return (
    <div className="install" role="region" aria-label="Installer l'app">
      <img src="/icons/icon-192.png" alt="" width={40} height={40} />
      <div className="install-text">
        <b>Mercato sur votre écran d&apos;accueil</b>
        {evt ? <span>Ouvrez le carnet en un geste, en plein écran.</span> : <span>Touchez <b>Partager</b> <span aria-hidden="true">⎋</span> puis <b>« Sur l&apos;écran d&apos;accueil »</b>.</span>}
      </div>
      {evt && <button className="btn" onClick={async () => { await evt.prompt(); const r = await evt.userChoice; if (r.outcome === "accepted") setHidden(true); setEvt(null); }}>Installer</button>}
      <button className="install-x" onClick={dismiss} aria-label="Plus tard">×</button>
    </div>
  );
}
