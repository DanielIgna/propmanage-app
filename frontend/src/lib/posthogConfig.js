// PostHog pornește doar cu o cheie validă din env (NEXT_PUBLIC_POSTHOG_KEY).
// Fără cheie (sau cu una greșită) nu se încarcă niciun script și nu pleacă nicio cerere.
const KEY_RE = /^phc_[A-Za-z0-9]{20,}$/;
const HOST_RE = /^https:\/\/[a-z0-9.-]+\.posthog\.com$/;

export function posthogConfig(env = {}) {
  const key = String(env.NEXT_PUBLIC_POSTHOG_KEY || "").trim();
  if (!KEY_RE.test(key)) return null;
  const host = String(env.NEXT_PUBLIC_POSTHOG_HOST || "").trim().replace(/\/$/, "");
  return { key, host: HOST_RE.test(host) ? host : "https://us.i.posthog.com" };
}
