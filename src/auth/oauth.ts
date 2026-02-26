import { loadConfig } from "../config";
import { pkceChallengeFromVerifier, randomString } from "./pkce";
import { setTokens, getRefreshToken, clearTokens } from "./tokenStore";

const VERIFIER_KEY = "ordinanti_pkce_verifier_v1";
const STATE_KEY = "ordinanti_oauth_state_v1";

function formUrlEncoded(data: Record<string, string>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(data)) p.set(k, v);
  return p.toString();
}

export async function startLogin() {
  const cfg = await loadConfig();
  const verifier = randomString(64);
  const challenge = await pkceChallengeFromVerifier(verifier);
  const state = randomString(32);

  sessionStorage.setItem(VERIFIER_KEY, verifier);
  sessionStorage.setItem(STATE_KEY, state);

  const authorizeUrl = new URL(cfg.cognitoDomain + "/oauth2/authorize");
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", cfg.userPoolClientId);
  authorizeUrl.searchParams.set("redirect_uri", cfg.redirectUri);
  authorizeUrl.searchParams.set("scope", "openid email profile");
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");
  authorizeUrl.searchParams.set("code_challenge", challenge);

  window.location.assign(authorizeUrl.toString());
}

export async function exchangeCodeForTokens(code: string, returnedState: string) {
  const cfg = await loadConfig();
  const storedState = sessionStorage.getItem(STATE_KEY);
  if (!storedState || storedState !== returnedState) {
    throw new Error("OAuth state mismatch");
  }

  const verifier = sessionStorage.getItem(VERIFIER_KEY);
  if (!verifier) throw new Error("Missing PKCE verifier");

  const tokenUrl = cfg.cognitoDomain + "/oauth2/token";
  const body = formUrlEncoded({
    grant_type: "authorization_code",
    client_id: cfg.userPoolClientId,
    code,
    redirect_uri: cfg.redirectUri,
    code_verifier: verifier
  });

  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token exchange failed: ${res.status} ${text}`);
  }

  const tokens = (await res.json()) as any;
  setTokens(tokens);

  sessionStorage.removeItem(VERIFIER_KEY);
  sessionStorage.removeItem(STATE_KEY);
}

export async function refreshTokensIfNeeded() {
  const cfg = await loadConfig();
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;

  const tokenUrl = cfg.cognitoDomain + "/oauth2/token";
  const body = formUrlEncoded({
    grant_type: "refresh_token",
    client_id: cfg.userPoolClientId,
    refresh_token: refreshToken
  });

  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });

  if (!res.ok) {
    clearTokens();
    return false;
  }

  const out = (await res.json()) as any;
  setTokens({
    ...out,
    refresh_token: refreshToken
  });

  return true;
}

export async function logout() {
  const cfg = await loadConfig();
  clearTokens();

  const url = new URL(cfg.cognitoDomain + "/logout");
  url.searchParams.set("client_id", cfg.userPoolClientId);
  url.searchParams.set("logout_uri", cfg.logoutUri);
  window.location.assign(url.toString());
}
