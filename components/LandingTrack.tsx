"use client";

import { useEffect } from "react";

export function LandingTrack() {
  useEffect(() => { void fetch("/api/track", { method: "POST", keepalive: true }).catch(() => undefined); }, []);
  return null;
}
