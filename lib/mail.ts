/**
 * Admin notifications by e-mail through Resend (https://resend.com), plain fetch, no SDK.
 * Needs RESEND_API_KEY and NOTIFY_EMAIL. Without them it does nothing.
 * MAIL_FROM defaults to Resend's test sender, which can only deliver to the Resend account's own address.
 */
export function mailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.NOTIFY_EMAIL);
}

export async function notifyAdmin(subject: string, text: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.NOTIFY_EMAIL;
  if (!key || !to) return false;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.MAIL_FROM || "Mercato.help <onboarding@resend.dev>", to: [to], subject: subject.slice(0, 200), text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) console.error("notifyAdmin failed", r.status, (await r.text().catch(() => "")).slice(0, 300));
    return r.ok;
  } catch (e) {
    console.error("notifyAdmin error", e);
    return false;
  }
}
