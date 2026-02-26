export type AppConfig = {
  region: string;
  apiUrl: string;
  cognitoDomain: string;
  userPoolClientId: string;
  redirectUri: string;
  logoutUri: string;
};

let cached: AppConfig | null = null;

export async function loadConfig(): Promise<AppConfig> {
  if (cached) return cached;
  const res = await fetch("/config.json", { cache: "no-store" });
  if (!res.ok) throw new Error("Impossibile caricare /config.json (deploy non completato?)");
  cached = (await res.json()) as AppConfig;
  return cached;
}
