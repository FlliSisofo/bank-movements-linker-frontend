import React, { useEffect, useRef, useState } from "react";
import { Card } from "../components/Card";
import { Button } from "../components/Button";
import { Input } from "../components/Input";
import { Table } from "../components/Table";
import { StatusBadge } from "../components/StatusBadge";
import { Spinner } from "../components/Spinner";
import { logout } from "../auth/oauth";
import {
  Elaborazione,
  ImportSection,
  ImportedFile,
  Erogazione,
  Ordinante,
  Promessa,
  Riconciliazione,
  createOrdinante,
  downloadImportedFile,
  listErogazioni,
  listElaborazioni,
  listImportedFiles,
  listOrdinanti,
  listPromesse,
  listRiconciliazioni,
  patchErogazione,
  runCommand,
  uploadImportFile
} from "../api/ordinantiApi";

/* ── Types ─────────────────────────────────────────────────── */

type Tab = "ordinanti" | "promesse" | "erogazioni" | "riconciliazioni";
type ImportCommandAction = "import-erogazioni" | "import-promesse" | "import-ordinanti";
type ImportActionBySection = Record<ImportSection, ImportCommandAction>;
type ImportFileProgress = { faseImportazione: string; statoImportazione: string };
type PendingValidationAction = {
  action: "VALIDA" | "ASSOCIA_MANUALE" | "ESCLUDI";
  idPromessa?: string;
};
type ElaborazioneTableRow = {
  fase: string;
  operazione: string;
  inizio: string;
  fine: string;
  stato: string;
  errore: string;
};

/* ── Constants ─────────────────────────────────────────────── */

const importActionBySection: ImportActionBySection = {
  erogazioni: "import-erogazioni",
  promesse: "import-promesse",
  ordinanti: "import-ordinanti"
};

const importSections: ImportSection[] = ["erogazioni", "promesse", "ordinanti"];
const defaultImportProgress: ImportFileProgress = { faseImportazione: "-", statoImportazione: "-" };
const importPhaseLabel = "Fase 1 - Importazione Excel Movimenti";
const erogazioniImportBufferMs = 2 * 60 * 1000;

const initialOrd = { nome: "", cognome: "", telefono: "", email: "", gruppoAppartenenza: "" };

const tabItems: { key: Tab; label: string }[] = [
  { key: "ordinanti", label: "Ordinanti" },
  { key: "promesse", label: "Promesse" },
  { key: "erogazioni", label: "Erogazioni" },
  { key: "riconciliazioni", label: "Riconciliazioni" }
];

/* ── Helpers ───────────────────────────────────────────────── */

function toTimestamp(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : 0;
}

function toMovementTimestamp(value: string | null | undefined): number {
  const parsed = toTimestamp(value);
  if (parsed > 0) return parsed;
  if (!value) return 0;

  const datePart = String(value).trim().split(" ")[0];
  const match = datePart.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/);
  if (!match) return 0;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const rawYear = Number(match[3]);
  const year = rawYear < 100 ? 2000 + rawYear : rawYear;
  const ts = Date.UTC(year, Math.max(0, month - 1), day);
  return Number.isFinite(ts) ? ts : 0;
}

function pickLatestElaborazione(items: Elaborazione[]): Elaborazione | null {
  if (items.length === 0) return null;
  return [...items].sort((a, b) => {
    const aTs = Math.max(toTimestamp(a.updatedAt), toTimestamp(a.createdAt));
    const bTs = Math.max(toTimestamp(b.updatedAt), toTimestamp(b.createdAt));
    return bTs - aTs;
  })[0];
}

function matchElaborazioneToImportedFile(
  file: ImportedFile,
  section: ImportSection,
  elaborazioni: Elaborazione[]
): Elaborazione | null {
  const byS3Key = elaborazioni.filter(
    (item) => item.importKind === section && item.importS3Key === file.key
  );
  const byFileName = elaborazioni.filter(
    (item) => item.importKind === section && item.importFileName === file.fileName
  );
  return pickLatestElaborazione(byS3Key) || pickLatestElaborazione(byFileName);
}

function resolveImportProgress(
  file: ImportedFile,
  section: ImportSection,
  elaborazioni: Elaborazione[]
): ImportFileProgress {
  const match = matchElaborazioneToImportedFile(file, section, elaborazioni);
  if (!match) return defaultImportProgress;
  return {
    faseImportazione: importPhaseLabel,
    statoImportazione: match.fase1ImportazioneExcelMovimenti?.statoOperazione || "-"
  };
}

function toCellValue(value: string | null | undefined): string {
  return value && String(value).trim().length > 0 ? String(value) : "-";
}

function toErrorValue(error: { code: string; message: string } | null | undefined): string {
  if (!error) return "-";
  return JSON.stringify(error);
}

function toElaborazioneTableRows(elaborazione: Elaborazione): ElaborazioneTableRow[] {
  return [
    {
      fase: "1",
      operazione: "Importazione Excel Movimenti",
      inizio: toCellValue(elaborazione.fase1ImportazioneExcelMovimenti?.dataOraInizio),
      fine: toCellValue(elaborazione.fase1ImportazioneExcelMovimenti?.dataOraFine),
      stato: toCellValue(elaborazione.fase1ImportazioneExcelMovimenti?.statoOperazione),
      errore: toErrorValue(elaborazione.fase1ImportazioneExcelMovimenti?.error)
    },
    {
      fase: "2",
      operazione: "Riconoscimento Ordinante",
      inizio: toCellValue(elaborazione.fase2RiconoscimentoOrdinante?.dataOraInizio),
      fine: toCellValue(elaborazione.fase2RiconoscimentoOrdinante?.dataOraFine),
      stato: toCellValue(elaborazione.fase2RiconoscimentoOrdinante?.statoOperazione),
      errore: toErrorValue(elaborazione.fase2RiconoscimentoOrdinante?.error)
    },
    {
      fase: "3",
      operazione: "Validazione Esito Riconoscimento",
      inizio: toCellValue(elaborazione.fase3ValidazioneEsitoRiconoscimento?.dataOraInizio),
      fine: toCellValue(elaborazione.fase3ValidazioneEsitoRiconoscimento?.dataOraFine),
      stato: toCellValue(elaborazione.fase3ValidazioneEsitoRiconoscimento?.statoOperazione),
      errore: toErrorValue(elaborazione.fase3ValidazioneEsitoRiconoscimento?.error)
    },
    {
      fase: "4",
      operazione: "Riconciliazione Erogazioni Promesse",
      inizio: toCellValue(elaborazione.fase4RiconciliazioneErogazioniPromesse?.dataOraInizio),
      fine: toCellValue(elaborazione.fase4RiconciliazioneErogazioniPromesse?.dataOraFine),
      stato: toCellValue(elaborazione.fase4RiconciliazioneErogazioniPromesse?.statoOperazione),
      errore: toErrorValue(elaborazione.fase4RiconciliazioneErogazioniPromesse?.error)
    },
    {
      fase: "5",
      operazione: "Notifica a Inadempienti",
      inizio: toCellValue(elaborazione.fase5NotificaInadempienti?.dataOraInizio),
      fine: toCellValue(elaborazione.fase5NotificaInadempienti?.dataOraFine),
      stato: toCellValue(elaborazione.fase5NotificaInadempienti?.statoOperazione),
      errore: toErrorValue(elaborazione.fase5NotificaInadempienti?.error)
    }
  ];
}

/* ── Icons ─────────────────────────────────────────────────── */

function ChevronIcon(props: { open: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={"transition-transform duration-200 text-fg-muted " + (props.open ? "rotate-180" : "")}
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="23 4 23 10 17 10" />
      <path d="M20.49 15a9 9 0 11-2.12-9.36L23 10" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" />
    </svg>
  );
}

function XIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

/* ── Dashboard Component ───────────────────────────────────── */

export function Dashboard() {
  const [tab, setTab] = useState<Tab>("ordinanti");
  const [itemsOrd, setItemsOrd] = useState<Ordinante[]>([]);
  const [itemsProm, setItemsProm] = useState<Promessa[]>([]);
  const [itemsErog, setItemsErog] = useState<Erogazione[]>([]);
  const [itemsErogUnfiltered, setItemsErogUnfiltered] = useState<Erogazione[]>([]);
  const [itemsRic, setItemsRic] = useState<Riconciliazione[]>([]);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pendingImportSection, setPendingImportSection] = useState<ImportSection | null>(null);
  const [downloadingFileKey, setDownloadingFileKey] = useState<string | null>(null);
  const [savingValidationFileKey, setSavingValidationFileKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importPanelOpen, setImportPanelOpen] = useState<Record<ImportSection, boolean>>({
    erogazioni: false,
    promesse: false,
    ordinanti: false
  });
  const [importFilesLoading, setImportFilesLoading] = useState<Record<ImportSection, boolean>>({
    erogazioni: false,
    promesse: false,
    ordinanti: false
  });
  const [importFilesBySection, setImportFilesBySection] = useState<Record<ImportSection, ImportedFile[]>>({
    erogazioni: [],
    promesse: [],
    ordinanti: []
  });
  const [importProgressBySection, setImportProgressBySection] = useState<
    Record<ImportSection, Record<string, ImportFileProgress>>
  >({
    erogazioni: {},
    promesse: {},
    ordinanti: {}
  });
  const [importElaborazioniBySection, setImportElaborazioniBySection] = useState<
    Record<ImportSection, Record<string, Elaborazione | null>>
  >({
    erogazioni: {},
    promesse: {},
    ordinanti: {}
  });
  const [expandedElaborazioneBySection, setExpandedElaborazioneBySection] = useState<
    Record<ImportSection, string | null>
  >({
    erogazioni: null,
    promesse: null,
    ordinanti: null
  });
  const [expandedValidationBySection, setExpandedValidationBySection] = useState<
    Record<ImportSection, string | null>
  >({
    erogazioni: null,
    promesse: null,
    ordinanti: null
  });
  const [pendingValidationByFile, setPendingValidationByFile] = useState<
    Record<string, Record<string, PendingValidationAction>>
  >({});

  const [ordForm, setOrdForm] = useState(initialOrd);
  const [sapFilter, setSapFilter] = useState<string>("");
  const [statoFilter, setStatoFilter] = useState<string>("");

  /* ── Modal state for manual association ── */
  const [associaModal, setAssociaModal] = useState<{ open: boolean; fileKey: string; idErogazione: string }>({
    open: false,
    fileKey: "",
    idErogazione: ""
  });
  const [associaPromessaId, setAssociaPromessaId] = useState("");

  /* ── Data fetching ─────────────────────── */

  async function reloadAll(overrides?: { sapFilter?: string; statoFilter?: string }) {
    setErr(null);
    setLoading(true);
    try {
      const sapToUse = overrides?.sapFilter ?? sapFilter;
      const statoToUse = overrides?.statoFilter ?? statoFilter;
      const hasFilters = sapToUse.trim().length > 0 || statoToUse.trim().length > 0;
      const erogazioniFilteredPromise = listErogazioni({
        sap: sapToUse || undefined,
        statoValidazioneSap: statoToUse || undefined
      });
      const erogazioniAllPromise = hasFilters ? listErogazioni() : erogazioniFilteredPromise;
      const [o, p, eFiltered, eAll, r] = await Promise.all([
        listOrdinanti(),
        listPromesse(),
        erogazioniFilteredPromise,
        erogazioniAllPromise,
        listRiconciliazioni()
      ]);
      setItemsOrd(o);
      setItemsProm(p);
      setItemsErog(eFiltered);
      setItemsErogUnfiltered(eAll);
      setItemsRic(r);
    } catch (e: any) {
      setErr(e?.message ?? "Errore caricamento");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    reloadAll();
  }, []);

  async function onCreateOrdinante() {
    try {
      const created = await createOrdinante(ordForm);
      setItemsOrd((prev) => [created, ...prev]);
      setOrdForm(initialOrd);
    } catch (e: any) {
      setErr(e?.message ?? "Errore creazione ordinante");
    }
  }

  async function onPatchErog(
    idErogazione: string,
    action: "VALIDA" | "ASSOCIA_MANUALE" | "ESCLUDI",
    idPromessa?: string
  ) {
    await patchErogazione(idErogazione, action, idPromessa);
  }

  function queueValidationAction(
    fileKey: string,
    idErogazione: string,
    action: "VALIDA" | "ASSOCIA_MANUALE" | "ESCLUDI",
    idPromessa?: string
  ) {
    const promessaId = idPromessa?.trim();
    setPendingValidationByFile((prev) => {
      const nextForFile = { ...(prev[fileKey] ?? {}) };
      nextForFile[idErogazione] = promessaId ? { action, idPromessa: promessaId } : { action };
      return {
        ...prev,
        [fileKey]: nextForFile
      };
    });
  }

  function onAssociateManuale(fileKey: string, idErogazione: string) {
    setAssociaModal({ open: true, fileKey, idErogazione });
    setAssociaPromessaId("");
  }

  function confirmAssociaManuale() {
    if (!associaPromessaId.trim()) return;
    queueValidationAction(
      associaModal.fileKey,
      associaModal.idErogazione,
      "ASSOCIA_MANUALE",
      associaPromessaId.trim()
    );
    setAssociaModal({ open: false, fileKey: "", idErogazione: "" });
    setAssociaPromessaId("");
  }

  async function onSaveValidation(fileKey: string) {
    const rowsToSave = Object.entries(
      pendingValidationByFile[fileKey] ?? {}
    ) as Array<[string, PendingValidationAction]>;
    if (rowsToSave.length === 0) return;

    try {
      setErr(null);
      setSavingValidationFileKey(fileKey);
      await Promise.all(
        rowsToSave.map(([idErogazione, pending]) =>
          onPatchErog(idErogazione, pending.action, pending.idPromessa)
        )
      );
      setPendingValidationByFile((prev) => {
        const next = { ...prev };
        delete next[fileKey];
        return next;
      });
      await Promise.all([reloadAll(), loadImportFiles("erogazioni")]);
    } catch (e: any) {
      setErr(e?.message ?? "Errore salvataggio validazione");
    } finally {
      setSavingValidationFileKey(null);
    }
  }

  async function loadImportFiles(
    section: ImportSection,
    sharedElaborazioni?: Elaborazione[],
    options?: { silent?: boolean }
  ) {
    const silent = Boolean(options?.silent);
    if (!silent) {
      setImportFilesLoading((prev) => ({ ...prev, [section]: true }));
    }
    try {
      const [items, elaborazioni] = await Promise.all([
        listImportedFiles(section),
        sharedElaborazioni ? Promise.resolve(sharedElaborazioni) : listElaborazioni()
      ]);
      setImportFilesBySection((prev) => ({ ...prev, [section]: items }));
      const progressByKey = items.reduce<Record<string, ImportFileProgress>>((acc, file) => {
        acc[file.key] = resolveImportProgress(file, section, elaborazioni);
        return acc;
      }, {});
      setImportProgressBySection((prev) => ({ ...prev, [section]: progressByKey }));
      const elaborazioniByKey = items.reduce<Record<string, Elaborazione | null>>((acc, file) => {
        acc[file.key] = matchElaborazioneToImportedFile(file, section, elaborazioni);
        return acc;
      }, {});
      setImportElaborazioniBySection((prev) => ({ ...prev, [section]: elaborazioniByKey }));
      setExpandedElaborazioneBySection((prev) => {
        const current = prev[section];
        if (!current) return prev;
        const stillExists = items.some((x) => x.key === current);
        if (stillExists) return prev;
        return { ...prev, [section]: null };
      });
      setExpandedValidationBySection((prev) => {
        const current = prev[section];
        if (!current) return prev;
        const stillExists = items.some((x) => x.key === current);
        if (stillExists) return prev;
        return { ...prev, [section]: null };
      });
      if (section === "erogazioni") {
        const validKeys = new Set(items.map((item) => item.key));
        setPendingValidationByFile((prev) => {
          const next: Record<string, Record<string, PendingValidationAction>> = {};
          for (const [key, value] of Object.entries(prev)) {
            if (validKeys.has(key)) next[key] = value;
          }
          return next;
        });
      }
    } catch (e: any) {
      setErr(e?.message ?? "Errore caricamento file importati");
    } finally {
      if (!silent) {
        setImportFilesLoading((prev) => ({ ...prev, [section]: false }));
      }
    }
  }

  useEffect(() => {
    const openSections = importSections.filter(
      (section) => section === "erogazioni" || importPanelOpen[section]
    );
    if (openSections.length === 0) return;

    let cancelled = false;
    let inFlight = false;
    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const elaborazioni = await listElaborazioni();
        if (cancelled) return;
        await Promise.all(
          openSections.map((section) => loadImportFiles(section, elaborazioni, { silent: true }))
        );
      } catch (e: any) {
        if (!cancelled) setErr(e?.message ?? "Errore aggiornamento stato import");
      } finally {
        inFlight = false;
      }
    };

    void poll();
    const intervalId = window.setInterval(() => {
      void poll();
    }, 3000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [importPanelOpen.promesse, importPanelOpen.ordinanti]);

  function toggleImportPanel(section: ImportSection) {
    setImportPanelOpen((prev) => {
      const nextOpen = !prev[section];
      return { ...prev, [section]: nextOpen };
    });
  }

  function requestExcelImport(section: ImportSection) {
    setErr(null);
    setPendingImportSection(section);
    if (!fileInputRef.current) return;
    fileInputRef.current.value = "";
    fileInputRef.current.click();
  }

  async function onExcelFileSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const section = pendingImportSection;
    const file = event.target.files?.[0];
    setPendingImportSection(null);
    event.target.value = "";
    if (!file || !section) return;

    try {
      setErr(null);
      setImporting(true);
      const uploaded = await uploadImportFile(section, file);
      const action = importActionBySection[section];
      await runCommand(action, { s3Key: uploaded.key, fileName: uploaded.fileName });
      await loadImportFiles(section);
      await reloadAll();
    } catch (e: any) {
      setErr(e?.message ?? "Errore import Excel");
    } finally {
      setImporting(false);
    }
  }

  async function onDownloadImportedFile(file: ImportedFile) {
    try {
      setErr(null);
      setDownloadingFileKey(file.key);
      await downloadImportedFile(file.key, file.fileName);
    } catch (e: any) {
      setErr(e?.message ?? "Errore download file");
    } finally {
      setDownloadingFileKey(null);
    }
  }

  function formatImportedSize(size: number) {
    if (!Number.isFinite(size) || size <= 0) return "-";
    const kb = size / 1024;
    if (kb < 1024) return `${kb.toFixed(1)} KB`;
    return `${(kb / 1024).toFixed(2)} MB`;
  }

  function formatImportedDate(iso: string) {
    if (!iso) return "-";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("it-IT");
  }

  const filteredOrd = itemsOrd;
  const filteredProm = itemsProm;
  const filteredErog = itemsErog;
  const erogazioniAssociateOrdinate = [...filteredErog]
    .filter((item) => item.sar === "Associata")
    .sort((a, b) => toMovementTimestamp(b.dataMovimento) - toMovementTimestamp(a.dataMovimento));
  const hasAnyErogFilter = sapFilter.trim().length > 0 || statoFilter.trim().length > 0;
  const ordinantiById = itemsOrd.reduce<Record<string, Ordinante>>((acc, item) => {
    acc[item.idOrdinante] = item;
    return acc;
  }, {});
  const promesseById = itemsProm.reduce<Record<string, Promessa>>((acc, item) => {
    acc[item.idPromessa] = item;
    return acc;
  }, {});

  function nominativoFromOrdinante(ordinante: Ordinante | undefined): string {
    if (!ordinante) return "-";
    return `${ordinante.nome} ${ordinante.cognome}`.trim() || "-";
  }

  function nominativoPromessa(promessa: Promessa): string {
    return nominativoFromOrdinante(ordinantiById[promessa.idOrdinante]);
  }

  function ordinanteErogazione(erogazione: Erogazione): string {
    const stato = erogazione.statoValidazioneSap;
    const isFase3Ready = stato === "Validato" || stato === "Associato manualmente";
    if (!isFase3Ready || !erogazione.idPromessa) return "-";
    const promessa = promesseById[erogazione.idPromessa];
    if (!promessa) return "-";
    return nominativoFromOrdinante(ordinantiById[promessa.idOrdinante]);
  }

  function ordinanteErogazioneValidazione(erogazione: Erogazione): string {
    if (!erogazione.idPromessa) return "-";
    const promessa = promesseById[erogazione.idPromessa];
    if (!promessa) return "-";
    return nominativoFromOrdinante(ordinantiById[promessa.idOrdinante]);
  }

  function ordinanteRiconciliazione(riconciliazione: Riconciliazione): Ordinante | undefined {
    const promessa = promesseById[riconciliazione.idPromessa];
    if (!promessa) return undefined;
    return ordinantiById[promessa.idOrdinante];
  }

  function clearErogFilters() {
    setSapFilter("");
    setStatoFilter("");
    void reloadAll({ sapFilter: "", statoFilter: "" });
  }

  function resolveImportTimeWindow(
    file: ImportedFile,
    elaborazione: Elaborazione | null
  ): { start: number; end: number } | null {
    const fase1 = elaborazione?.fase1ImportazioneExcelMovimenti;
    const fileTs = toTimestamp(file.lastModified);
    const startTs = toTimestamp(fase1?.dataOraInizio || elaborazione?.createdAt) || fileTs;
    const endTs =
      toTimestamp(fase1?.dataOraFine || elaborazione?.updatedAt || fase1?.dataOraInizio) || fileTs;
    if (!startTs || !endTs) return null;
    return { start: Math.min(startTs, endTs), end: Math.max(startTs, endTs) };
  }

  function listErogazioniDaValidarePerFile(
    file: ImportedFile,
    elaborazione: Elaborazione | null
  ): Erogazione[] {
    const timeWindow = resolveImportTimeWindow(file, elaborazione);
    if (!timeWindow) return [];
    const fromTs = timeWindow.start - erogazioniImportBufferMs;
    const toTs = timeWindow.end + erogazioniImportBufferMs;
    const sapPriority = (sap: Erogazione["sap"]): number => {
      if (sap === "Proposto") return 0;
      if (sap === "Associato") return 1;
      if (sap === "Escluso da associazione") return 2;
      return 3;
    };
    return itemsErogUnfiltered
      .filter((item) => item.statoValidazioneSap === "Da validare")
      .filter((item) => item.sar !== "Associata")
      .filter((item) => {
        const importedAtTs = toTimestamp(item.dataImportazione);
        return importedAtTs >= fromTs && importedAtTs <= toTs;
      })
      .sort((a, b) => {
        const bySap = sapPriority(a.sap) - sapPriority(b.sap);
        if (bySap !== 0) return bySap;
        return toTimestamp(b.dataImportazione) - toTimestamp(a.dataImportazione);
      });
  }

  /* ── Render: Import Panel ──────────────── */

  function renderImportPanel(section: ImportSection) {
    const isFixedPanel = section === "erogazioni";
    if (!isFixedPanel && !importPanelOpen[section]) return null;
    const items = importFilesBySection[section] ?? [];
    const loadingFiles = importFilesLoading[section];
    const progressByKey = importProgressBySection[section] ?? {};
    const elaborazioniByKey = importElaborazioniBySection[section] ?? {};
    const showValidationColumn = section === "erogazioni";
    const headers = showValidationColumn
      ? ["Nome file", "Data importazione", "Dimensione", "Stato importazione", "Elaborazione", "Validazione"]
      : ["Nome file", "Data importazione", "Dimensione", "Fase importazione", "Stato importazione"];
    const colSpan = showValidationColumn ? 6 : 5;
    const panelTitle = section === "erogazioni" ? "Importazioni" : "File Excel importati";
    const newButtonLabel = section === "erogazioni" ? "Nuova importazione" : "Importa Excel";

    return (
      <div className="mt-4 rounded-lg border border-border bg-surface-muted/50 p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-fg">{panelTitle}</h3>
          <Button
            variant="primary"
            onClick={() => requestExcelImport(section)}
            disabled={importing || loading}
          >
            <UploadIcon />
            {newButtonLabel}
          </Button>
        </div>

        <Table headers={headers} compact>
          {loadingFiles ? (
            <tr>
              <td className="px-4 py-6 text-center text-sm text-fg-muted" colSpan={colSpan}>
                <div className="flex items-center justify-center gap-2">
                  <Spinner size={16} />
                  <span>Caricamento file...</span>
                </div>
              </td>
            </tr>
          ) : items.length === 0 ? (
            <tr>
              <td className="px-4 py-6 text-center text-sm text-fg-muted" colSpan={colSpan}>
                Nessun file importato.
              </td>
            </tr>
          ) : (
            items.map((file) => {
              const progress = progressByKey[file.key] ?? defaultImportProgress;
              const elaborazione = elaborazioniByKey[file.key] ?? null;
              const erogazioniDaValidare = showValidationColumn
                ? listErogazioniDaValidarePerFile(file, elaborazione)
                : [];
              const isElaborazioneExpanded =
                showValidationColumn && expandedElaborazioneBySection[section] === file.key;
              const isValidationExpanded =
                showValidationColumn && expandedValidationBySection[section] === file.key;
              const pendingActionsForFile = pendingValidationByFile[file.key] ?? {};
              const pendingActionsCount = Object.keys(pendingActionsForFile).length;

              return (
                <React.Fragment key={file.key}>
                  <tr>
                    <td className="px-3 py-2">
                      <button
                        className="inline-flex items-center gap-1.5 text-sm text-brand-500 hover:text-brand-600 transition-colors font-medium"
                        onClick={() => onDownloadImportedFile(file)}
                        disabled={downloadingFileKey === file.key}
                      >
                        <DownloadIcon />
                        {file.fileName}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-sm text-fg-muted">{formatImportedDate(file.lastModified)}</td>
                    <td className="px-3 py-2 text-sm text-fg-muted">{formatImportedSize(file.size)}</td>
                    {!showValidationColumn ? (
                      <td className="px-3 py-2 text-sm text-fg-muted">{progress.faseImportazione}</td>
                    ) : null}
                    <td className="px-3 py-2">
                      <StatusBadge value={progress.statoImportazione} />
                    </td>
                    {showValidationColumn ? (
                      <td className="px-3 py-2">
                        <button
                          className="inline-flex items-center gap-1 text-xs font-medium text-brand-500 hover:text-brand-600 transition-colors"
                          onClick={() =>
                            setExpandedElaborazioneBySection((prev) => ({
                              ...prev,
                              [section]: prev[section] === file.key ? null : file.key
                            }))
                          }
                        >
                          <ChevronIcon open={isElaborazioneExpanded} />
                          Dettagli
                        </button>
                      </td>
                    ) : null}
                    {showValidationColumn ? (
                      <td className="px-3 py-2">
                        <button
                          className="inline-flex items-center gap-1 text-xs font-medium text-brand-500 hover:text-brand-600 transition-colors"
                          onClick={() =>
                            setExpandedValidationBySection((prev) => ({
                              ...prev,
                              [section]: prev[section] === file.key ? null : file.key
                            }))
                          }
                        >
                          <ChevronIcon open={isValidationExpanded} />
                          Validazione
                        </button>
                      </td>
                    ) : null}
                  </tr>

                  {/* Elaborazione expanded row */}
                  {showValidationColumn && isElaborazioneExpanded ? (
                    <tr>
                      <td className="px-4 py-3 bg-surface" colSpan={colSpan}>
                        {elaborazione ? (
                          <div className="rounded-lg border border-border overflow-auto">
                            <table className="min-w-full text-xs">
                              <thead>
                                <tr className="border-b border-border bg-surface-muted">
                                  <th className="text-left px-3 py-2 font-medium text-fg-muted uppercase tracking-wider">Fase</th>
                                  <th className="text-left px-3 py-2 font-medium text-fg-muted uppercase tracking-wider">Operazione</th>
                                  <th className="text-left px-3 py-2 font-medium text-fg-muted uppercase tracking-wider">Inizio</th>
                                  <th className="text-left px-3 py-2 font-medium text-fg-muted uppercase tracking-wider">Fine</th>
                                  <th className="text-left px-3 py-2 font-medium text-fg-muted uppercase tracking-wider">Stato</th>
                                  <th className="text-left px-3 py-2 font-medium text-fg-muted uppercase tracking-wider">Errore</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border">
                                {toElaborazioneTableRows(elaborazione).map((row) => (
                                  <tr key={`${file.key}-${row.fase}`} className="hover:bg-surface-raised transition-colors">
                                    <td className="px-3 py-2 font-medium text-fg">{row.fase}</td>
                                    <td className="px-3 py-2 text-fg">{row.operazione}</td>
                                    <td className="px-3 py-2 text-fg-muted">{row.inizio}</td>
                                    <td className="px-3 py-2 text-fg-muted">{row.fine}</td>
                                    <td className="px-3 py-2"><StatusBadge value={row.stato} /></td>
                                    <td className="px-3 py-2 text-fg-muted break-words max-w-xs">{row.errore}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <p className="text-sm text-fg-muted">Elaborazione non trovata.</p>
                        )}
                      </td>
                    </tr>
                  ) : null}

                  {/* Validation expanded row */}
                  {showValidationColumn && isValidationExpanded ? (
                    <tr>
                      <td className="px-4 py-3 bg-surface" colSpan={colSpan}>
                        <div className="flex flex-col gap-3">
                          {erogazioniDaValidare.length === 0 ? (
                            <p className="text-sm text-fg-muted">
                              Nessuna erogazione da validare per questo file.
                            </p>
                          ) : (
                            <div className="rounded-lg border border-border overflow-auto">
                              <table className="min-w-full text-xs">
                                <thead>
                                  <tr className="border-b border-border bg-surface-muted">
                                    <th className="text-left px-3 py-2 font-medium text-fg-muted uppercase tracking-wider">Ordinante</th>
                                    <th className="text-left px-3 py-2 font-medium text-fg-muted uppercase tracking-wider">Descrizione</th>
                                    <th className="text-left px-3 py-2 font-medium text-fg-muted uppercase tracking-wider">Assoc. promessa</th>
                                    <th className="text-left px-3 py-2 font-medium text-fg-muted uppercase tracking-wider">Valid. assoc.</th>
                                    <th className="text-left px-3 py-2 font-medium text-fg-muted uppercase tracking-wider">Riconciliazione</th>
                                    <th className="text-left px-3 py-2 font-medium text-fg-muted uppercase tracking-wider">
                                      <div className="flex items-center justify-between gap-2">
                                        <span>Azioni</span>
                                        <Button
                                          variant="primary"
                                          className="h-7 px-2 text-[11px] normal-case tracking-normal whitespace-nowrap"
                                          onClick={() => onSaveValidation(file.key)}
                                          disabled={
                                            pendingActionsCount === 0 ||
                                            savingValidationFileKey === file.key ||
                                            importing ||
                                            loading
                                          }
                                        >
                                          {savingValidationFileKey === file.key ? (
                                            <>
                                              <Spinner size={14} className="text-white" />
                                              Salvo...
                                            </>
                                          ) : (
                                            <>
                                              <CheckIcon />
                                              Salva validazione
                                            </>
                                          )}
                                        </Button>
                                      </div>
                                    </th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                  {erogazioniDaValidare.map((erogazione) => {
                                    const pendingAction = pendingActionsForFile[erogazione.idErogazione];
                                    const validaQueued = pendingAction?.action === "VALIDA";
                                    const associaQueued =
                                      pendingAction?.action === "ASSOCIA_MANUALE" ||
                                      (associaModal.open &&
                                        associaModal.fileKey === file.key &&
                                        associaModal.idErogazione === erogazione.idErogazione);
                                    const escludiQueued = pendingAction?.action === "ESCLUDI";
                                    const selectedActionClass =
                                      "bg-status-success text-white border-status-success hover:bg-status-success hover:text-white active:bg-status-success";

                                    return (
                                      <tr key={`${file.key}-${erogazione.idErogazione}`} className="hover:bg-surface-raised transition-colors">
                                        <td className="px-3 py-2 text-fg font-medium">{ordinanteErogazioneValidazione(erogazione)}</td>
                                        <td className="px-3 py-2 text-fg-muted max-w-xs truncate">{erogazione.descrizioneOperazione || "-"}</td>
                                        <td className="px-3 py-2"><StatusBadge value={erogazione.sap ?? "-"} /></td>
                                        <td className="px-3 py-2"><StatusBadge value={erogazione.statoValidazioneSap ?? "-"} /></td>
                                        <td className="px-3 py-2"><StatusBadge value={erogazione.sar} /></td>
                                        <td className="px-3 py-2">
                                          <div className="flex items-center gap-1">
                                            <Button
                                              variant="secondary"
                                              className={
                                                "h-7 px-2 text-xs " +
                                                (validaQueued
                                                  ? selectedActionClass
                                                  : "")
                                              }
                                              onClick={() => queueValidationAction(file.key, erogazione.idErogazione, "VALIDA")}
                                            >
                                              <CheckIcon />
                                              Validato
                                            </Button>
                                            <Button
                                              variant="secondary"
                                              className={
                                                "h-7 px-2 text-xs " +
                                                (associaQueued
                                                  ? selectedActionClass
                                                  : "")
                                              }
                                              onClick={() => onAssociateManuale(file.key, erogazione.idErogazione)}
                                            >
                                              <LinkIcon />
                                              Associato manualmente
                                            </Button>
                                            <Button
                                              variant="secondary"
                                              className={
                                                "h-7 px-2 text-xs " +
                                                (escludiQueued
                                                  ? selectedActionClass
                                                  : "text-status-danger hover:text-status-danger hover:bg-status-danger-muted border-status-danger/40")
                                              }
                                              onClick={() => queueValidationAction(file.key, erogazione.idErogazione, "ESCLUDI")}
                                            >
                                              <XIcon />
                                              Escludo da associazione
                                            </Button>
                                          </div>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </React.Fragment>
              );
            })
          )}
        </Table>
      </div>
    );
  }

  /* ── Render: Main ──────────────────────── */

  return (
    <div className="min-h-screen bg-surface-muted">
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
        className="hidden"
        onChange={onExcelFileSelected}
      />

      {/* Top header bar */}
      <header className="sticky top-0 z-30 border-b border-border bg-surface/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 lg:px-6">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-md bg-brand-500 flex items-center justify-center flex-shrink-0">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12V7H5a2 2 0 010-4h14v4" />
                <path d="M3 5v14a2 2 0 002 2h16v-5" />
                <path d="M18 12a2 2 0 000 4h4v-4h-4z" />
              </svg>
            </div>
            <div>
              <h1 className="text-sm font-semibold text-fg leading-tight">Ordinanti Dashboard</h1>
              <p className="text-xs text-fg-muted leading-tight hidden sm:block">Gestione erogazioni e riconciliazione</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => reloadAll()}
              disabled={loading || importing}
            >
              {loading ? <Spinner size={14} /> : <RefreshIcon />}
              <span className="hidden sm:inline">{loading ? "Carico..." : "Ricarica"}</span>
            </Button>
            <Button variant="ghost" className="text-fg-muted" onClick={() => logout()}>
              <LogoutIcon />
              <span className="hidden sm:inline">Esci</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Tab navigation */}
      <nav className="border-b border-border bg-surface">
        <div className="mx-auto max-w-7xl px-4 lg:px-6">
          <div className="flex gap-0" role="tablist">
            {tabItems.map((t) => (
              <button
                key={t.key}
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={
                  "relative px-4 py-3 text-sm font-medium transition-colors " +
                  (tab === t.key
                    ? "text-fg"
                    : "text-fg-muted hover:text-fg")
                }
              >
                {t.label}
                {tab === t.key ? (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-brand-500 rounded-t" />
                ) : null}
              </button>
            ))}
          </div>
        </div>
      </nav>

      {/* Content */}
      <main className="mx-auto max-w-7xl px-4 lg:px-6 py-6 flex flex-col gap-5">
        {/* Error banner */}
        {err ? (
          <div className="flex items-start gap-3 rounded-lg border border-status-danger/30 bg-status-danger-muted p-3">
            <div className="mt-0.5 h-5 w-5 flex-shrink-0 rounded-full bg-status-danger/10 flex items-center justify-center">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#dc2626" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </div>
            <div className="flex-1">
              <p className="text-sm font-medium text-status-danger">Errore</p>
              <p className="text-sm text-status-danger/80">{err}</p>
            </div>
            <button onClick={() => setErr(null)} className="text-status-danger/50 hover:text-status-danger transition-colors">
              <XIcon />
            </button>
          </div>
        ) : null}

        {/* ORDINANTI TAB */}
        {tab === "ordinanti" ? (
          <Card title="Ordinanti" subtitle={`${filteredOrd.length} record totali`}>
            <Table headers={["Nome", "Cognome", "Email", "Telefono", "Gruppo"]}>
              {filteredOrd.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-fg-muted">
                    {loading ? (
                      <div className="flex items-center justify-center gap-2">
                        <Spinner size={16} />
                        Caricamento...
                      </div>
                    ) : (
                      "Nessun ordinante trovato."
                    )}
                  </td>
                </tr>
              ) : (
                filteredOrd.map((o) => (
                  <tr key={o.idOrdinante}>
                    <td className="px-4 py-2.5 text-sm font-medium text-fg">{o.nome}</td>
                    <td className="px-4 py-2.5 text-sm text-fg">{o.cognome}</td>
                    <td className="px-4 py-2.5 text-sm text-fg-muted">{o.email}</td>
                    <td className="px-4 py-2.5 text-sm text-fg-muted">{o.telefono}</td>
                    <td className="px-4 py-2.5 text-sm text-fg-muted">{o.gruppoAppartenenza || "-"}</td>
                  </tr>
                ))
              )}
            </Table>
          </Card>
        ) : null}

        {/* PROMESSE TAB */}
        {tab === "promesse" ? (
          <Card title="Promesse" subtitle={`${filteredProm.length} record totali`}>
            <div className="flex justify-end mb-4">
              <Button variant="secondary" onClick={() => toggleImportPanel("promesse")} disabled={importing || loading}>
                <UploadIcon />
                Import Excel
              </Button>
            </div>
            {renderImportPanel("promesse")}
            <div className="mt-4">
              <Table
                headers={[
                  "Nominativo",
                  "Attiva",
                  "Importo min.",
                  "Periodicita",
                  "Giorno",
                  "Tolleranza",
                  "Email",
                  "WhatsApp",
                  "Note",
                  "Data compilazione",
                  "Pronto",
                  "Pagamento",
                  "Notifiche",
                  "Scelta",
                  "Quando pronto",
                  "Colloquio",
                  "Comunicare",
                  "Impegno vol.",
                  "Consenso dati"
                ]}
                compact
              >
                {filteredProm.length === 0 ? (
                  <tr>
                    <td colSpan={19} className="px-4 py-8 text-center text-sm text-fg-muted">
                      {loading ? (
                        <div className="flex items-center justify-center gap-2">
                          <Spinner size={16} />
                          Caricamento...
                        </div>
                      ) : (
                        "Nessuna promessa trovata."
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredProm.map((p) => (
                    <tr key={p.idPromessa}>
                      <td className="px-3 py-1.5 text-sm font-medium text-fg whitespace-nowrap">{nominativoPromessa(p)}</td>
                      <td className="px-3 py-1.5"><StatusBadge value={p.attiva} /></td>
                      <td className="px-3 py-1.5 text-sm text-fg tabular-nums">{p.importo}</td>
                      <td className="px-3 py-1.5 text-sm text-fg-muted">{p.periodicitaMesi}</td>
                      <td className="px-3 py-1.5 text-sm text-fg-muted">{p.giornoDelMese}</td>
                      <td className="px-3 py-1.5 text-sm text-fg-muted">{p.tolleranzaGiorni}</td>
                      <td className="px-3 py-1.5 text-sm text-fg-muted">{p.contattoEmail}</td>
                      <td className="px-3 py-1.5 text-sm text-fg-muted">{p.contattoWhatsApp}</td>
                      <td className="px-3 py-1.5 text-sm text-fg-muted max-w-[120px] truncate">{p.note || "-"}</td>
                      <td className="px-3 py-1.5 text-xs text-fg-muted whitespace-nowrap">{p.dataOraCompilazione || "-"}</td>
                      <td className="px-3 py-1.5 text-sm text-fg-muted">{p.prontoAContribuire || "-"}</td>
                      <td className="px-3 py-1.5 text-sm text-fg-muted">{p.modalitaPagamento || "-"}</td>
                      <td className="px-3 py-1.5 text-sm text-fg-muted">{p.modalitaAvvisoVersamenti || "-"}</td>
                      <td className="px-3 py-1.5 text-sm text-fg-muted">{p.sceltaAttuale || "-"}</td>
                      <td className="px-3 py-1.5 text-sm text-fg-muted">{p.quandoPensaDiEsserePronto || "-"}</td>
                      <td className="px-3 py-1.5 text-sm text-fg-muted">{p.vuoleColloquioChiarimento || "-"}</td>
                      <td className="px-3 py-1.5 text-sm text-fg-muted">{p.vuoleComunicareQualcosa || "-"}</td>
                      <td className="px-3 py-1.5 text-sm text-fg-muted">{p.consensoImpegnoVolontario || "-"}</td>
                      <td className="px-3 py-1.5 text-sm text-fg-muted">{p.consensoTrattamentoDati || "-"}</td>
                    </tr>
                  ))
                )}
              </Table>
            </div>
          </Card>
        ) : null}

        {/* EROGAZIONI TAB */}
        {tab === "erogazioni" ? (
          <Card title="Erogazioni" subtitle="Validazione SAP e riconciliazione">
            {renderImportPanel("erogazioni")}

            {/* Filters */}
            <div className="mt-4 flex flex-col sm:flex-row items-end gap-2">
              <div className="flex-1 w-full">
                <Input label="Filtro SAP" placeholder="es. Proposto, Associato..." value={sapFilter} onChange={(e) => setSapFilter(e.target.value)} />
              </div>
              <div className="flex-1 w-full">
                <Input label="Stato validazione" placeholder="es. Da validare, Validato..." value={statoFilter} onChange={(e) => setStatoFilter(e.target.value)} />
              </div>
              <div className="flex gap-2 flex-shrink-0">
                <Button
                  variant="secondary"
                  onClick={() => clearErogFilters()}
                  disabled={!hasAnyErogFilter}
                >
                  Pulisci
                </Button>
                <Button onClick={() => reloadAll()}>Applica</Button>
              </div>
            </div>

            {/* Data table */}
            <div className="mt-4">
              <Table
                headers={["#", "Ordinante", "Data movimento", "Descrizione operazione", "Importo versato"]}
              >
                {erogazioniAssociateOrdinate.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-sm text-fg-muted">
                      {loading ? (
                        <div className="flex items-center justify-center gap-2">
                          <Spinner size={16} />
                          Caricamento...
                        </div>
                      ) : (
                        "Nessuna erogazione associata trovata."
                      )}
                    </td>
                  </tr>
                ) : (
                  erogazioniAssociateOrdinate.map((e, index) => (
                    <tr key={e.idErogazione}>
                      <td className="px-4 py-2.5 text-sm text-fg-muted tabular-nums">{index + 1}</td>
                      <td className="px-4 py-2.5 text-sm font-medium text-fg">{ordinanteErogazione(e)}</td>
                      <td className="px-4 py-2.5 text-sm text-fg-muted whitespace-nowrap">{e.dataMovimento}</td>
                      <td className="px-4 py-2.5 text-sm text-fg-muted max-w-xs truncate">{e.descrizioneOperazione}</td>
                      <td className="px-4 py-2.5 text-sm font-medium text-fg tabular-nums">{e.importo}</td>
                    </tr>
                  ))
                )}
              </Table>
            </div>
          </Card>
        ) : null}

        {tab === "riconciliazioni" ? (
          <Card title="Riconciliazioni" subtitle={`${itemsRic.length} record totali`}>
            <Table
              headers={[
                "#",
                "Nome ordinante",
                "Cognome ordinante",
                "ID promessa",
                "Periodo",
                "Importo promesso",
                "Importo cumulato",
                "Importo atteso",
                "Stato",
                "Ultimo aggiornamento"
              ]}
            >
              {itemsRic.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-sm text-fg-muted">
                    {loading ? (
                      <div className="flex items-center justify-center gap-2">
                        <Spinner size={16} />
                        Caricamento...
                      </div>
                    ) : (
                      "Nessuna riconciliazione trovata."
                    )}
                  </td>
                </tr>
              ) : (
                itemsRic.map((ric, index) => {
                  const ordinante = ordinanteRiconciliazione(ric);
                  return (
                    <tr key={ric.idRiconciliazione}>
                      <td className="px-4 py-2.5 text-sm text-fg-muted tabular-nums">{index + 1}</td>
                      <td className="px-4 py-2.5 text-sm font-medium text-fg">{ordinante?.nome || "-"}</td>
                      <td className="px-4 py-2.5 text-sm font-medium text-fg">{ordinante?.cognome || "-"}</td>
                      <td className="px-4 py-2.5 text-sm text-fg-muted whitespace-nowrap">{ric.idPromessa}</td>
                      <td className="px-4 py-2.5 text-sm text-fg-muted whitespace-nowrap">{ric.labelPeriodo || "-"}</td>
                      <td className="px-4 py-2.5 text-sm text-fg tabular-nums">{ric.importoPromesso}</td>
                      <td className="px-4 py-2.5 text-sm text-fg tabular-nums">{ric.importoCumulato}</td>
                      <td className="px-4 py-2.5 text-sm text-fg tabular-nums">{ric.importoAtteso}</td>
                      <td className="px-4 py-2.5"><StatusBadge value={ric.statoRiconciliazioneTotale} /></td>
                      <td className="px-4 py-2.5 text-sm text-fg-muted whitespace-nowrap">
                        {formatImportedDate(ric.dataUltimoAggiornamento || ric.dataGenerazione)}
                      </td>
                    </tr>
                  );
                })
              )}
            </Table>
          </Card>
        ) : null}
      </main>

      {/* Modal: Associa manuale */}
      {associaModal.open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-fg/40 backdrop-blur-sm" onClick={() => setAssociaModal({ open: false, fileKey: "", idErogazione: "" })} />
          <div className="relative bg-surface border border-border rounded-lg shadow-dropdown p-6 w-full max-w-sm mx-4">
            <h3 className="text-base font-semibold text-fg mb-1">Associazione manuale</h3>
            <p className="text-sm text-fg-muted mb-4">Inserisci l'ID della promessa da associare a questa erogazione.</p>
            <Input
              placeholder="ID Promessa"
              value={associaPromessaId}
              onChange={(e) => setAssociaPromessaId(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") confirmAssociaManuale(); }}
              autoFocus
            />
            <div className="flex justify-end gap-2 mt-4">
              <Button variant="secondary" onClick={() => setAssociaModal({ open: false, fileKey: "", idErogazione: "" })}>
                Annulla
              </Button>
              <Button onClick={confirmAssociaManuale} disabled={!associaPromessaId.trim()}>
                Conferma
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
