import { loadConfig } from "../config";
import { getAccessToken, isAccessTokenValid } from "../auth/tokenStore";
import { refreshTokensIfNeeded } from "../auth/oauth";

export type Ordinante = {
  idOrdinante: string;
  nome: string;
  cognome: string;
  telefono: string;
  email: string;
  gruppoAppartenenza?: string;
  listaPioAssociati: string[];
};

export type Promessa = {
  idPromessa: string;
  idOrdinante: string;
  tipoPromessa: "DECIMA";
  attiva: "SI" | "NO";
  importo: number;
  periodicitaMesi: number;
  giornoDelMese: number;
  tolleranzaGiorni: number;
  contattoEmail: "SI" | "NO";
  contattoWhatsApp: "SI" | "NO";
  note?: string;
  dataOraCompilazione?: string;
  prontoAContribuire?: string;
  modalitaPagamento?: string;
  modalitaAvvisoVersamenti?: string;
  sceltaAttuale?: string;
  quandoPensaDiEsserePronto?: string;
  vuoleColloquioChiarimento?: string;
  vuoleComunicareQualcosa?: string;
  consensoImpegnoVolontario?: string;
  consensoTrattamentoDati?: string;
};

export type Erogazione = {
  idErogazione: string;
  idPromessa?: string | null;
  dataMovimento: string;
  causale: string;
  descrizioneOperazione: string;
  importo: number;
  modalitaVersamento?: string;
  dataImportazione: string;
  sap: "Associato" | "Proposto" | "Escluso da associazione" | null;
  statoValidazioneSap:
    | "Da validare"
    | "Validato"
    | "Da associare manualmente"
    | "Associato manualmente"
    | null;
  sar: "Non associata" | "Associata";
};

export type ErogazioneAssoc = {
  idErogazione: string;
  importoRiconciliato: number;
  importoEccedente: number;
  dataRiconciliazioneErogazione: string;
};

export type Riconciliazione = {
  idRiconciliazione: string;
  idPromessa: string;
  dataGenerazione: string;
  progressivo: number;
  periodoDal: string;
  periodoAl: string;
  labelPeriodo: string;
  dataLimiteAdempimento: string;
  dataUltimoAggiornamento: string;
  importoPromesso: number;
  importoCumulato: number;
  importoAtteso: number;
  erogazioniAssociate: ErogazioneAssoc[];
  statoRiconciliazioneTotale: "Non riconciliato" | "Riconciliato";
  dataRiconciliazioneTotale: string | null;
  adempimentoPromessa: "Attesa" | "Adempiuta" | "Inadempiuta";
  regolarizzazioneInadempimento: "Non necessario" | "Da regolarizzare" | "Regolarizzato";
  inviaNotificaInadempiente: "NO" | "SI";
};

export type ImportSection = "erogazioni" | "promesse" | "ordinanti";

export type ImportedFile = {
  key: string;
  fileName: string;
  size: number;
  lastModified: string;
};

export type OperazioneFase = {
  dataOraInizio: string | null;
  dataOraFine: string | null;
  statoOperazione: "IN ATTESA" | "IN ESECUZIONE" | "COMPLETATO" | "FALLITO";
  error: { code: string; message: string } | null;
};

export type Elaborazione = {
  idElaborazione: string;
  importKind?: ImportSection;
  importS3Key?: string;
  importFileName?: string;
  fase1ImportazioneExcelMovimenti: OperazioneFase;
  fase2RiconoscimentoOrdinante: OperazioneFase;
  fase3ValidazioneEsitoRiconoscimento: OperazioneFase;
  fase4RiconciliazioneErogazioniPromesse: OperazioneFase;
  fase5NotificaInadempienti: OperazioneFase;
  createdAt: string;
  updatedAt: string;
};

async function authFetch(input: string, init?: RequestInit) {
  const cfg = await loadConfig();

  if (!isAccessTokenValid()) await refreshTokensIfNeeded();
  const req = async () => {
    const token = getAccessToken();
    if (!token) throw new Error("Not authenticated");
    const headers: Record<string, string> = {
      ...(init?.headers as Record<string, string> | undefined),
      Authorization: `Bearer ${token}`
    };
    if (init?.body !== undefined && !Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) {
      headers["Content-Type"] = "application/json";
    }
    return fetch(cfg.apiUrl + input, {
      ...init,
      headers
    });
  };

  let res = await req();
  if (res.status === 401) {
    const ok = await refreshTokensIfNeeded();
    if (ok) res = await req();
  }
  return res;
}

export async function listOrdinanti(): Promise<Ordinante[]> {
  const res = await authFetch("/ordinanti", { method: "GET" });
  if (!res.ok) throw new Error(await res.text());
  const out = await res.json();
  return out.items ?? [];
}

export async function createOrdinante(
  o: Pick<Ordinante, "nome" | "cognome" | "telefono" | "email" | "gruppoAppartenenza">
): Promise<Ordinante> {
  const res = await authFetch("/ordinanti", { method: "POST", body: JSON.stringify(o) });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function listPromesse(): Promise<Promessa[]> {
  const res = await authFetch("/promesse", { method: "GET" });
  if (!res.ok) throw new Error(await res.text());
  const out = await res.json();
  return out.items ?? [];
}

export async function createPromessa(
  p: Omit<Promessa, "idPromessa">
): Promise<Promessa> {
  const res = await authFetch("/promesse", { method: "POST", body: JSON.stringify(p) });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function listErogazioni(filters?: {
  sap?: string;
  statoValidazioneSap?: string;
  onlyUnreconciled?: boolean;
}): Promise<Erogazione[]> {
  const params = new URLSearchParams();
  if (filters?.sap) params.set("sap", filters.sap);
  if (filters?.statoValidazioneSap) params.set("statoValidazioneSap", filters.statoValidazioneSap);
  if (filters?.onlyUnreconciled) params.set("onlyUnreconciled", "true");
  const q = params.toString() ? `?${params.toString()}` : "";
  const res = await authFetch(`/erogazioni${q}`, { method: "GET" });
  if (!res.ok) throw new Error(await res.text());
  const out = await res.json();
  return out.items ?? [];
}

export async function listRiconciliazioni(): Promise<Riconciliazione[]> {
  const res = await authFetch("/riconciliazioni", { method: "GET" });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(await res.text());
  const out = await res.json();
  return out.items ?? [];
}

export async function patchErogazione(
  idErogazione: string,
  action: "VALIDA" | "ASSOCIA_MANUALE" | "ESCLUDI",
  idPromessa?: string
) {
  const res = await authFetch(`/erogazioni/${encodeURIComponent(idErogazione)}`, {
    method: "PATCH",
    body: JSON.stringify({ action, idPromessa })
  });
  if (!res.ok) throw new Error(await res.text());
}

export type CommandAction =
  | "import"
  | "llm-dispatch"
  | "reconcile"
  | "notify-plan"
  | "import-erogazioni"
  | "import-promesse"
  | "import-ordinanti"
  | "conclude-validation";

export async function runCommand(action: CommandAction, payload: Record<string, unknown> = {}) {
  const res = await authFetch(`/commands/${action}`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Errore lettura file"));
    reader.onload = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

export async function uploadImportFile(section: ImportSection, file: File): Promise<ImportedFile> {
  const contentBase64 = await fileToBase64(file);
  const res = await authFetch("/imports/files", {
    method: "POST",
    body: JSON.stringify({
      section,
      fileName: file.name,
      contentType: file.type || "application/octet-stream",
      contentBase64
    })
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function listImportedFiles(section: ImportSection): Promise<ImportedFile[]> {
  const res = await authFetch(`/imports/files?section=${encodeURIComponent(section)}`, { method: "GET" });
  if (!res.ok) throw new Error(await res.text());
  const out = await res.json();
  return out.items ?? [];
}

export async function listElaborazioni(): Promise<Elaborazione[]> {
  const res = await authFetch("/elaborazioni", { method: "GET" });
  if (!res.ok) throw new Error(await res.text());
  const out = await res.json();
  return out.items ?? [];
}

export async function downloadImportedFile(key: string, fileName: string) {
  const res = await authFetch(`/imports/file?key=${encodeURIComponent(key)}`, { method: "GET" });
  if (!res.ok) throw new Error(await res.text());
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
