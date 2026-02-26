import React from "react";

type BadgeVariant = "success" | "warning" | "danger" | "info" | "neutral";

const variantMap: Record<string, BadgeVariant> = {
  completato: "success",
  "completato con successo": "success",
  validato: "success",
  "associato manualmente": "success",
  associata: "success",
  attivo: "success",
  "in esecuzione": "warning",
  "in attesa": "neutral",
  "da validare": "warning",
  proposto: "info",
  fallito: "danger",
  escluso: "danger",
  "escluso da associazione": "danger",
};

function resolveVariant(value: string): BadgeVariant {
  const lower = (value || "").toLowerCase().trim();
  return variantMap[lower] ?? "neutral";
}

export function StatusBadge(props: {
  value: string;
  variant?: BadgeVariant;
}) {
  const variant = props.variant ?? resolveVariant(props.value);
  const display = props.value && props.value !== "-" ? props.value : "-";
  if (display === "-") return <span className="text-fg-subtle">{display}</span>;

  const cls = `status-badge-${variant}`;

  return <span className={cls}>{display}</span>;
}
