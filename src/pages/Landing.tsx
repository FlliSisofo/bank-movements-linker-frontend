import React from "react";
import { Button } from "../components/Button";
import { startLogin } from "../auth/oauth";

export function Landing() {
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-surface-muted">
      <div className="w-full max-w-sm">
        {/* Brand mark */}
        <div className="flex flex-col items-center mb-8">
          <div className="h-11 w-11 rounded-lg bg-brand-500 flex items-center justify-center mb-4">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="white"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 12V7H5a2 2 0 010-4h14v4" />
              <path d="M3 5v14a2 2 0 002 2h16v-5" />
              <path d="M18 12a2 2 0 000 4h4v-4h-4z" />
            </svg>
          </div>
          <h1 className="text-xl font-semibold text-fg tracking-tight text-balance text-center">
            Ordinanti Dashboard
          </h1>
          <p className="mt-1 text-sm text-fg-muted text-center">
            Gestione erogazioni e riconciliazione
          </p>
        </div>

        {/* Login card */}
        <div className="bg-surface border border-border rounded-lg shadow-card p-6">
          <p className="text-sm text-fg-muted leading-relaxed">
            Accedi tramite Cognito Hosted UI con Authorization Code + PKCE.
          </p>

          <Button
            className="w-full mt-5"
            onClick={() => startLogin()}
          >
            Accedi
          </Button>
        </div>

        {/* Footer note */}
        <p className="mt-4 text-center text-xs text-fg-subtle leading-relaxed">
          Primo accesso? Usa &ldquo;Forgot password&rdquo; nella schermata
          Hosted UI per impostare la password definitiva.
        </p>
      </div>
    </div>
  );
}
