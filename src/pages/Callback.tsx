import React, { useEffect, useState } from "react";
import { exchangeCodeForTokens } from "../auth/oauth";
import { Spinner } from "../components/Spinner";

export function Callback(props: { onDone: () => void }) {
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const url = new URL(window.location.href);
        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state");
        if (!code || !state) throw new Error("Missing code/state");

        await exchangeCodeForTokens(code, state);

        window.history.replaceState({}, document.title, "/dashboard");
        props.onDone();
      } catch (e: any) {
        setMsg(e?.message ?? "Errore callback");
      }
    })();
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-surface-muted">
      <div className="bg-surface border border-border rounded-lg shadow-card p-6 w-full max-w-sm text-center">
        {msg ? (
          <>
            <div className="mx-auto mb-3 h-10 w-10 rounded-full bg-status-danger-muted flex items-center justify-center">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#dc2626" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="15" y1="9" x2="9" y2="15" />
                <line x1="9" y1="9" x2="15" y2="15" />
              </svg>
            </div>
            <h2 className="text-base font-semibold text-fg">Errore di autenticazione</h2>
            <p className="mt-1 text-sm text-fg-muted">{msg}</p>
          </>
        ) : (
          <>
            <Spinner className="mx-auto mb-3" size={28} />
            <h2 className="text-base font-semibold text-fg">Completamento login</h2>
            <p className="mt-1 text-sm text-fg-muted">Attendere prego...</p>
          </>
        )}
      </div>
    </div>
  );
}
