export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: { ...(init?.json !== undefined ? { "Content-Type": "application/json" } : {}), ...(init?.headers ?? {}) },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const d = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.includes("/api/admin/login")) {
    if (typeof window !== "undefined" && !location.pathname.endsWith("/admin")) location.href = "/admin";
    throw new Error("Session expirée.");
  }
  if (!res.ok) throw new Error((d as { error?: string }).error ?? `Erreur ${res.status}`);
  return d as T;
}
