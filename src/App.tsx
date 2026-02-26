import React, { useEffect, useState } from "react";
import { Landing } from "./pages/Landing";
import { Callback } from "./pages/Callback";
import { Dashboard } from "./pages/Dashboard";
import { loadConfig } from "./config";
import { isAccessTokenValid } from "./auth/tokenStore";
import { refreshTokensIfNeeded } from "./auth/oauth";

type Route = "landing" | "callback" | "dashboard";

function getRoute(): Route {
  const p = window.location.pathname;
  if (p.startsWith("/callback")) return "callback";
  if (p.startsWith("/dashboard")) return "dashboard";
  return "landing";
}

export function App() {
  const [route, setRoute] = useState<Route>(getRoute());
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);

  useEffect(() => {
    const onPop = () => setRoute(getRoute());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await loadConfig();
        if (!isAccessTokenValid()) {
          await refreshTokensIfNeeded();
        }
        setReady(true);
      } catch (e: any) {
        setBootError(e?.message ?? "Errore inizializzazione");
      }
    })();
  }, []);

  function goto(path: string) {
    window.history.pushState({}, "", path);
    setRoute(getRoute());
  }

  if (bootError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-surface-muted">
        <div className="bg-surface border border-border rounded-lg shadow-card p-6 max-w-md w-full">
          <div className="flex items-center gap-2 mb-3">
            <div className="h-8 w-8 rounded-full bg-status-danger-muted flex items-center justify-center flex-shrink-0">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#dc2626" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
            <h2 className="text-base font-semibold text-fg">Errore di inizializzazione</h2>
          </div>
          <p className="text-sm text-fg-muted whitespace-pre-wrap">{bootError}</p>
          <p className="mt-3 text-xs text-fg-subtle">
            Suggerimento: esegui lo script di deploy che genera <code className="rounded bg-surface-muted px-1 py-0.5 text-fg-muted">/config.json</code>.
          </p>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 p-6 bg-surface-muted">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-brand-500" />
        <span className="text-sm text-fg-muted">Avvio...</span>
      </div>
    );
  }

  if (route === "dashboard" && !isAccessTokenValid()) {
    goto("/");
    return null;
  }

  if (route === "callback") {
    return <Callback onDone={() => goto("/dashboard")} />;
  }

  if (route === "dashboard") {
    return <Dashboard />;
  }

  return <Landing />;
}
