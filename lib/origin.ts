// Defense in depth against cross-site request forgery: state-changing API
// requests must come from our own pages. (The session cookie is already
// SameSite=Lax, which blocks most of this on its own.)

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function isCrossSiteWrite(
  method: string,
  headers: { origin: string | null; secFetchSite: string | null; host: string | null },
  extraAllowedHosts: string[] = []
): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return false;
  if (headers.secFetchSite === 'cross-site') return true;
  // Browsers always send Origin on cross-origin POST/PATCH/DELETE. No Origin means
  // a non-browser client, which can't carry the user's cookie anyway.
  if (!headers.origin) return false;
  let originHost: string;
  try {
    originHost = new URL(headers.origin).host.toLowerCase();
  } catch {
    return true; // "null" or garbage origin
  }
  const allowed = [headers.host, ...extraAllowedHosts]
    .filter((h): h is string => !!h)
    .map((h) => h.toLowerCase());
  return !allowed.includes(originHost);
}
