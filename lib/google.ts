// Google sign-in (OpenID Connect authorization code flow), no extra dependencies.
// The ID token comes straight from Google's token endpoint over HTTPS in exchange
// for a one-time code plus our client secret, so per OpenID Connect Core 3.1.3.7
// TLS authenticates it; we still check issuer, audience, expiry and email_verified.

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

export function buildGoogleAuthUrl(clientId: string, redirectUri: string, state: string): string {
  const u = new URL(AUTH_URL);
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', 'openid email profile');
  u.searchParams.set('state', state);
  u.searchParams.set('prompt', 'select_account');
  return u.toString();
}

export function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    const obj = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return obj && typeof obj === 'object' ? (obj as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function checkIdTokenClaims(
  claims: Record<string, unknown>,
  clientId: string,
  nowSec = Math.floor(Date.now() / 1000)
): { email: string; name: string } | null {
  if (!ISSUERS.has(claims.iss as string)) return null;
  if (claims.aud !== clientId) return null;
  if (typeof claims.exp !== 'number' || claims.exp < nowSec) return null;
  if (claims.email_verified !== true) return null;
  if (typeof claims.email !== 'string' || !claims.email) return null;
  const email = claims.email.trim().toLowerCase();
  return { email, name: typeof claims.name === 'string' ? claims.name : email };
}

/** Swap the one-time code for an ID token and return the verified user, or null. */
export async function exchangeCodeForUser(
  code: string,
  clientId: string,
  clientSecret: string,
  redirectUri: string
): Promise<{ email: string; name: string } | null> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  if (!res.ok) {
    console.error('Google token exchange failed:', res.status);
    return null;
  }
  const data = (await res.json()) as { id_token?: string };
  if (!data.id_token) return null;
  const claims = decodeJwtPayload(data.id_token);
  return claims ? checkIdTokenClaims(claims, clientId) : null;
}
