export type Tokens = {
  access_token: string;
  id_token?: string;
  refresh_token?: string;
  expires_in: number;
  token_type: string;
};

type Stored = {
  refresh_token?: string;
  access_token?: string;
  id_token?: string;
  expires_at?: number;
};

const KEY = "ordinanti_tokens_v1";

let mem: Stored | null = null;

export function setTokens(t: Tokens) {
  const now = Date.now();
  const expires_at = now + t.expires_in * 1000 - 10_000;
  mem = {
    access_token: t.access_token,
    id_token: t.id_token,
    refresh_token: t.refresh_token,
    expires_at
  };

  const toStore: Stored = {
    refresh_token: t.refresh_token ?? getStored()?.refresh_token,
    access_token: t.access_token,
    id_token: t.id_token,
    expires_at
  };
  sessionStorage.setItem(KEY, JSON.stringify(toStore));
}

export function clearTokens() {
  mem = null;
  sessionStorage.removeItem(KEY);
}

export function getStored(): Stored | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Stored;
  } catch {
    return null;
  }
}

export function getAccessToken(): string | null {
  const m = mem ?? getStored();
  return m?.access_token ?? null;
}

export function getRefreshToken(): string | null {
  const m = mem ?? getStored();
  return m?.refresh_token ?? null;
}

export function isAccessTokenValid(): boolean {
  const m = mem ?? getStored();
  if (!m?.access_token || !m?.expires_at) return false;
  return Date.now() < m.expires_at;
}
