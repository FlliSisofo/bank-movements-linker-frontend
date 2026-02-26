import React, { useMemo, useRef, useState } from "react";
import { Card } from "../components/Card";
import { Button } from "../components/Button";
import { Table } from "../components/Table";
import { StatusBadge } from "../components/StatusBadge";
import { Spinner } from "../components/Spinner";
import {
  Erogazione,
  ImportedFile,
  Elaborazione,
  Ordinante,
  Promessa,
  ImportSection,
  downloadImportedFile,
  uploadImportFile,
  runCommand,
} from "../api/ordinantiApi";

/* ── Types ─────────────────────────────────────────────────── */

type StatusFilter = "da_validare" | "validate" | "tutte";

type PeriodOption = {
  label: string;
  value: string;
  from: Date;
  to: Date;
};

type ImportFileProgress = {
  faseImportazione: string;
  statoImportazione: string;
};

type PendingValidationAction = {
  action: "VALIDA" | "ASSOCIA_MANUALE" | "ESCLUDI";
  idPromessa?: string;
};

/* ── Props ─────────────────────────────────────────────────── */

export type ErogazioniTabProps = {
  itemsErog: Erogazione[];
  itemsErogUnfiltered: Erogazione[];
  importFiles: ImportedFile[];
  importFilesLoading: boolean;
  importProgressByKey: Record<string, ImportFileProgress>;
  importElaborazioniByKey: Record<string, Elaborazione | null>;
  ordinantiById: Record<string, Ordinante>;
  promesseById: Record<string, Promessa>;
  loading: boolean;
  importing: boolean;
  err: string | null;
  setErr: (err: string | null) => void;
  setImporting: (v: boolean) => void;
  reloadAll: (overrides?: { sapFilter?: string; statoFilter?: string }) => Promise<void>;
  loadImportFiles: (section: ImportSection, sharedElab?: Elaborazione[], options?: { silent?: boolean }) => Promise<void>;
  patchErogazione: (id: string, action: "VALIDA" | "ASSOCIA_MANUALE" | "ESCLUDI", idPromessa?: string) => Promise<void>;
};

/* ── Constants ─────────────────────────────────────────────── */

const importPhaseLabel = "Fase 1 - Importazione Excel Movimenti";
const erogazioniImportBufferMs = 2 * 60 * 1000;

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

function formatImportedDate(iso: string) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("it-IT");
}

function getImportStatus(
  progress: ImportFileProgress
): "IN ATTESA" | "COMPLETATO" | "ERRORE" {
  const s = (progress.statoImportazione || "").toUpperCase().trim();
  if (s.includes("COMPLETATO") || s.includes("SUCCESSO")) return "COMPLETATO";
  if (s.includes("FALLITO") || s.includes("ERRORE")) return "ERRORE";
  return "IN ATTESA";
}

function buildPeriodOptions(erogazioni: Erogazione[]): PeriodOption[] {
  const now = new Date();
  const options: PeriodOption[] = [];

  // "Ultimi 30 giorni"
  const thirtyDaysAgo = new Date(now);
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  options.push({
    label: "Ultimi 30 giorni",
    value: "last30",
    from: thirtyDaysAgo,
    to: now,
  });

  // Last 3 months
  const monthNames = [
    "Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno",
    "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"
  ];

  for (let i = 0; i < 3; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const monthEnd = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
    options.push({
      label: `${monthNames[d.getMonth()]} ${d.getFullYear()}`,
      value: `month-${d.getFullYear()}-${d.getMonth()}`,
      from: d,
      to: monthEnd,
    });
  }

  return options;
}

function isErogazioneInPeriod(erog: Erogazione, period: PeriodOption): boolean {
  const ts = toTimestamp(erog.dataImportazione) || toMovementTimestamp(erog.dataMovimento);
  if (!ts) return false;
  return ts >= period.from.getTime() && ts <= period.to.getTime();
}

function isDaValidare(erog: Erogazione): boolean {
  return erog.statoValidazioneSap === "Da validare" || erog.statoValidazioneSap === "Da associare manualmente";
}

function isValidata(erog: Erogazione): boolean {
  return erog.statoValidazioneSap === "Validato" || erog.statoValidazioneSap === "Associato manualmente";
}

function countByStatusAndPeriod(
  erogazioni: Erogazione[],
  status: StatusFilter,
  period: PeriodOption
): number {
  return erogazioni.filter((e) => {
    if (!isErogazioneInPeriod(e, period)) return false;
    if (status === "da_validare") return isDaValidare(e);
    if (status === "validate") return isValidata(e);
    return true;
  }).length;
}

function countByStatusForFile(
  erogazioni: Erogazione[],
  file: ImportedFile,
  elaborazione: Elaborazione | null,
  status: StatusFilter
): number {
  const erogsForFile = getErogazioniForFile(erogazioni, file, elaborazione);
  if (status === "da_validare") return erogsForFile.filter(isDaValidare).length;
  if (status === "validate") return erogsForFile.filter(isValidata).length;
  return erogsForFile.length;
}

function getErogazioniForFile(
  allErogs: Erogazione[],
  file: ImportedFile,
  elaborazione: Elaborazione | null
): Erogazione[] {
  const timeWindow = resolveImportTimeWindow(file, elaborazione);
  if (!timeWindow) return [];
  const fromTs = timeWindow.start - erogazioniImportBufferMs;
  const toTs = timeWindow.end + erogazioniImportBufferMs;
  return allErogs.filter((item) => {
    const importedAtTs = toTimestamp(item.dataImportazione);
    return importedAtTs >= fromTs && importedAtTs <= toTs;
  });
}

function resolveImportTimeWindow(
  file: ImportedFile,
  elaborazione: Elaborazione | null
): { start: number; end: number } | null {
  const fase1 = elaborazione?.fase1ImportazioneExcelMovimenti;
  const fileTs = toTimestamp(file.lastModified);
  const startTs = toTimestamp(fase1?.dataOraInizio || elaborazione?.createdAt) || fileTs;
  const endTs = toTimestamp(fase1?.dataOraFine || elaborazione?.updatedAt || fase1?.dataOraInizio) || fileTs;
  if (!startTs || !endTs) return null;
  return { start: Math.min(startTs, endTs), end: Math.max(startTs, endTs) };
}

/* ── Icons ─────────────────────────────────────────────────── */

function UploadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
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

function ChevronDownIcon({ className }: { className?: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

/* ── Component ─────────────────────────────────────────────── */

export function ErogazioniTab({
  itemsErogUnfiltered,
  importFiles,
  importFilesLoading,
  importProgressByKey,
  importElaborazioniByKey,
  ordinantiById,
  promesseById,
  loading,
  importing,
  setErr,
  setImporting,
  reloadAll,
  loadImportFiles,
  patchErogazione,
}: ErogazioniTabProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("validate");
  const [periodDropdownOpen, setPeriodDropdownOpen] = useState(false);
  const [selectedFileKey, setSelectedFileKey] = useState<string | null>(null);
  const [downloadingFileKey, setDownloadingFileKey] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Period options
  const periodOptions = useMemo(
    () => buildPeriodOptions(itemsErogUnfiltered),
    [itemsErogUnfiltered]
  );
  const [selectedPeriodValue, setSelectedPeriodValue] = useState("last30");
  const selectedPeriod = periodOptions.find((p) => p.value === selectedPeriodValue) || periodOptions[0];

  // Close dropdown on outside click
  React.useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setPeriodDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  // Counts for status buttons
  const countDaValidare = useMemo(
    () => countByStatusAndPeriod(itemsErogUnfiltered, "da_validare", selectedPeriod),
    [itemsErogUnfiltered, selectedPeriod]
  );
  const countValidate = useMemo(
    () => countByStatusAndPeriod(itemsErogUnfiltered, "validate", selectedPeriod),
    [itemsErogUnfiltered, selectedPeriod]
  );
  const countTutte = useMemo(
    () => countByStatusAndPeriod(itemsErogUnfiltered, "tutte", selectedPeriod),
    [itemsErogUnfiltered, selectedPeriod]
  );

  // Filtered erogazioni
  const filteredErogazioni = useMemo(() => {
    let items = itemsErogUnfiltered.filter((e) => isErogazioneInPeriod(e, selectedPeriod));

    // Apply file filter
    if (selectedFileKey) {
      const file = importFiles.find((f) => f.key === selectedFileKey);
      const elaborazione = file ? (importElaborazioniByKey[file.key] ?? null) : null;
      if (file) {
        const erogsForFile = getErogazioniForFile(itemsErogUnfiltered, file, elaborazione);
        const erogsForFileIds = new Set(erogsForFile.map((e) => e.idErogazione));
        items = items.filter((e) => erogsForFileIds.has(e.idErogazione));
      }
    }

    if (statusFilter === "da_validare") items = items.filter(isDaValidare);
    else if (statusFilter === "validate") items = items.filter(isValidata);

    return items.sort(
      (a, b) => toMovementTimestamp(b.dataMovimento) - toMovementTimestamp(a.dataMovimento)
    );
  }, [itemsErogUnfiltered, statusFilter, selectedPeriod, selectedFileKey, importFiles, importElaborazioniByKey]);

  // Split into two tables
  const erogazioniDaValidare = useMemo(
    () => filteredErogazioni.filter(isDaValidare),
    [filteredErogazioni]
  );
  const erogazioniValidate = useMemo(
    () => filteredErogazioni.filter(isValidata),
    [filteredErogazioni]
  );

  // Decide what to display
  const showDaValidareTable = statusFilter === "da_validare" || statusFilter === "tutte";
  const showValidateTable = statusFilter === "validate" || statusFilter === "tutte";

  // Helpers
  function nominativoFromOrdinante(ordinante: Ordinante | undefined): string {
    if (!ordinante) return "-";
    return `${ordinante.nome} ${ordinante.cognome}`.trim() || "-";
  }

  function ordinanteErogazione(erogazione: Erogazione): string {
    if (!erogazione.idPromessa) return "-";
    const promessa = promesseById[erogazione.idPromessa];
    if (!promessa) return "-";
    return nominativoFromOrdinante(ordinantiById[promessa.idOrdinante]);
  }

  // Import file actions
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

  function requestExcelImport() {
    setErr(null);
    if (!fileInputRef.current) return;
    fileInputRef.current.value = "";
    fileInputRef.current.click();
  }

  async function onExcelFileSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    try {
      setErr(null);
      setImporting(true);
      const uploaded = await uploadImportFile("erogazioni", file);
      await runCommand("import-erogazioni", { s3Key: uploaded.key, fileName: uploaded.fileName });
      // Reset filters on new import
      setStatusFilter("da_validare");
      setSelectedPeriodValue("last30");
      setSelectedFileKey(null);
      await loadImportFiles("erogazioni");
      await reloadAll();
    } catch (e: any) {
      setErr(e?.message ?? "Errore import Excel");
    } finally {
      setImporting(false);
    }
  }

  function onFileRowClick(fileKey: string, status: StatusFilter) {
    setStatusFilter(status);
    setSelectedFileKey((prev) => (prev === fileKey && statusFilter === status ? null : fileKey));
  }

  // Import files sorted by date desc
  const sortedImportFiles = useMemo(
    () =>
      [...importFiles].sort(
        (a, b) => toTimestamp(b.lastModified) - toTimestamp(a.lastModified)
      ),
    [importFiles]
  );

  /* ── Render ──────────────────────────── */

  const displayColumns = [
    "Data movimento",
    "Causale",
    "Descrizione operazione",
    "Importo versato",
    "Modalita versamento",
    "Data importazione",
    "Stato associazione promessa",
    "Stato validazione associazione",
    "Stato associazione riconciliazione",
  ];

  function renderErogazioneRow(e: Erogazione, index: number) {
    return (
      <tr key={e.idErogazione}>
        <td className="px-3 py-2 text-sm text-fg-muted tabular-nums">{index + 1}</td>
        <td className="px-3 py-2 text-sm text-fg-muted whitespace-nowrap">{e.dataMovimento || "-"}</td>
        <td className="px-3 py-2 text-sm text-fg-muted max-w-[160px] truncate">{e.causale || "-"}</td>
        <td className="px-3 py-2 text-sm text-fg-muted max-w-[200px] truncate">{e.descrizioneOperazione || "-"}</td>
        <td className="px-3 py-2 text-sm font-medium text-fg tabular-nums">{e.importo}</td>
        <td className="px-3 py-2 text-sm text-fg-muted">{e.modalitaVersamento || "-"}</td>
        <td className="px-3 py-2 text-xs text-fg-muted whitespace-nowrap">{formatImportedDate(e.dataImportazione)}</td>
        <td className="px-3 py-2"><StatusBadge value={e.sap ?? "-"} /></td>
        <td className="px-3 py-2"><StatusBadge value={e.statoValidazioneSap ?? "-"} /></td>
        <td className="px-3 py-2"><StatusBadge value={e.sar ?? "-"} /></td>
      </tr>
    );
  }

  const statusButtons: { key: StatusFilter; label: string; count: number }[] = [
    { key: "da_validare", label: "Da validare", count: countDaValidare },
    { key: "validate", label: "Validate", count: countValidate },
    { key: "tutte", label: "Tutte", count: countTutte },
  ];

  return (
    <div className="flex flex-col gap-5">
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
        className="hidden"
        onChange={onExcelFileSelected}
      />

      {/* ── Filters row ────────────────────────── */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
        {/* Status filter buttons */}
        <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-1">
          {statusButtons.map((btn) => (
            <button
              key={btn.key}
              onClick={() => {
                setStatusFilter(btn.key);
                setSelectedFileKey(null);
              }}
              className={
                "relative flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-all duration-150 " +
                (statusFilter === btn.key
                  ? "bg-brand-500 text-white shadow-sm"
                  : "text-fg-muted hover:text-fg hover:bg-surface-muted")
              }
            >
              {btn.label}
              <span
                className={
                  "inline-flex items-center justify-center min-w-[20px] h-5 rounded-full px-1.5 text-xs font-semibold tabular-nums " +
                  (statusFilter === btn.key
                    ? "bg-white/20 text-white"
                    : "bg-surface-muted text-fg-muted")
                }
              >
                {btn.count}
              </span>
            </button>
          ))}
        </div>

        {/* Period dropdown */}
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => setPeriodDropdownOpen(!periodDropdownOpen)}
            className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-medium text-fg hover:bg-surface-muted transition-colors"
          >
            <span>
              {selectedPeriod.label}{" "}
              <span className="text-fg-muted">
                ({countByStatusAndPeriod(itemsErogUnfiltered, statusFilter, selectedPeriod)})
              </span>
            </span>
            <ChevronDownIcon
              className={"transition-transform duration-200 text-fg-muted " + (periodDropdownOpen ? "rotate-180" : "")}
            />
          </button>

          {periodDropdownOpen ? (
            <div className="absolute left-0 top-full mt-1 z-20 min-w-[240px] rounded-lg border border-border bg-surface shadow-dropdown py-1">
              {periodOptions.map((opt) => {
                const count = countByStatusAndPeriod(itemsErogUnfiltered, statusFilter, opt);
                const isSelected = opt.value === selectedPeriodValue;
                return (
                  <button
                    key={opt.value}
                    onClick={() => {
                      setSelectedPeriodValue(opt.value);
                      setPeriodDropdownOpen(false);
                      setSelectedFileKey(null);
                    }}
                    className={
                      "w-full flex items-center justify-between px-3 py-2 text-sm transition-colors " +
                      (isSelected
                        ? "bg-brand-50 text-brand-600 font-medium"
                        : "text-fg hover:bg-surface-muted")
                    }
                  >
                    <span>{opt.label}</span>
                    <span
                      className={
                        "text-xs tabular-nums " +
                        (isSelected ? "text-brand-500" : "text-fg-muted")
                      }
                    >
                      ({count})
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {selectedFileKey ? (
          <button
            onClick={() => setSelectedFileKey(null)}
            className="flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-fg-muted hover:text-fg hover:bg-surface-muted transition-colors"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
            Rimuovi filtro file
          </button>
        ) : null}
      </div>

      {/* ── Erogazioni tables ──────────────────── */}
      {showDaValidareTable ? (
        <Card title="Erogazioni da validare" subtitle={`${erogazioniDaValidare.length} erogazioni`} noPadding>
          <Table headers={["#", ...displayColumns]} compact>
            {erogazioniDaValidare.length === 0 ? (
              <tr>
                <td colSpan={displayColumns.length + 1} className="px-4 py-8 text-center text-sm text-fg-muted">
                  {loading ? (
                    <div className="flex items-center justify-center gap-2">
                      <Spinner size={16} />
                      Caricamento...
                    </div>
                  ) : (
                    "Nessuna erogazione da validare trovata."
                  )}
                </td>
              </tr>
            ) : (
              erogazioniDaValidare.map((e, i) => renderErogazioneRow(e, i))
            )}
          </Table>
        </Card>
      ) : null}

      {showValidateTable ? (
        <Card title="Erogazioni validate" subtitle={`${erogazioniValidate.length} erogazioni`} noPadding>
          <Table headers={["#", ...displayColumns]} compact>
            {erogazioniValidate.length === 0 ? (
              <tr>
                <td colSpan={displayColumns.length + 1} className="px-4 py-8 text-center text-sm text-fg-muted">
                  {loading ? (
                    <div className="flex items-center justify-center gap-2">
                      <Spinner size={16} />
                      Caricamento...
                    </div>
                  ) : (
                    "Nessuna erogazione validata trovata."
                  )}
                </td>
              </tr>
            ) : (
              erogazioniValidate.map((e, i) => renderErogazioneRow(e, i))
            )}
          </Table>
        </Card>
      ) : null}

      {/* ── File importati ────────────────────── */}
      <Card noPadding>
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <h2 className="text-base font-semibold text-fg">File importati</h2>
          <Button
            variant="primary"
            onClick={requestExcelImport}
            disabled={importing || loading}
          >
            {importing ? <Spinner size={14} className="text-white" /> : <UploadIcon />}
            Importa file
          </Button>
        </div>

        <Table
          headers={["Nome file", "Data importazione", "Stato importazione", "Erogazioni"]}
          compact
        >
          {importFilesLoading ? (
            <tr>
              <td colSpan={4} className="px-4 py-6 text-center text-sm text-fg-muted">
                <div className="flex items-center justify-center gap-2">
                  <Spinner size={16} />
                  <span>Caricamento file...</span>
                </div>
              </td>
            </tr>
          ) : sortedImportFiles.length === 0 ? (
            <tr>
              <td colSpan={4} className="px-4 py-6 text-center text-sm text-fg-muted">
                Nessun file importato.
              </td>
            </tr>
          ) : (
            sortedImportFiles.map((file) => {
              const progress = importProgressByKey[file.key] ?? { faseImportazione: "-", statoImportazione: "-" };
              const elaborazione = importElaborazioniByKey[file.key] ?? null;
              const importStatus = getImportStatus(progress);
              const isSelected = selectedFileKey === file.key;

              const countDaVal = countByStatusForFile(itemsErogUnfiltered, file, elaborazione, "da_validare");
              const countVal = countByStatusForFile(itemsErogUnfiltered, file, elaborazione, "validate");
              const countAll = countByStatusForFile(itemsErogUnfiltered, file, elaborazione, "tutte");

              return (
                <tr
                  key={file.key}
                  className={
                    "transition-colors " +
                    (isSelected ? "bg-brand-50 ring-1 ring-inset ring-brand-200" : "")
                  }
                >
                  <td className="px-3 py-2">
                    <button
                      className="inline-flex items-center gap-1.5 text-sm text-brand-500 hover:text-brand-600 transition-colors font-medium"
                      onClick={() => onDownloadImportedFile(file)}
                      disabled={downloadingFileKey === file.key}
                    >
                      {downloadingFileKey === file.key ? <Spinner size={14} /> : <DownloadIcon />}
                      {file.fileName}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-sm text-fg-muted whitespace-nowrap">
                    {formatImportedDate(file.lastModified)}
                  </td>
                  <td className="px-3 py-2">
                    <ImportStatusBadge status={importStatus} />
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1">
                      <FileErogazioniButton
                        label="Da validare"
                        count={countDaVal}
                        isActive={isSelected && statusFilter === "da_validare"}
                        highlight={countDaVal > 0}
                        onClick={() => onFileRowClick(file.key, "da_validare")}
                      />
                      <FileErogazioniButton
                        label="Validate"
                        count={countVal}
                        isActive={isSelected && statusFilter === "validate"}
                        highlight={false}
                        onClick={() => onFileRowClick(file.key, "validate")}
                      />
                      <FileErogazioniButton
                        label="Tutte"
                        count={countAll}
                        isActive={isSelected && statusFilter === "tutte"}
                        highlight={false}
                        onClick={() => onFileRowClick(file.key, "tutte")}
                      />
                    </div>
                  </td>
                </tr>
              );
            })
          )}
        </Table>
      </Card>
    </div>
  );
}

/* ── Sub-components ────────────────────────────────────────── */

function ImportStatusBadge({ status }: { status: "IN ATTESA" | "COMPLETATO" | "ERRORE" }) {
  const styles: Record<string, string> = {
    "IN ATTESA": "bg-surface-muted text-fg-muted",
    "COMPLETATO": "bg-status-success-muted text-status-success",
    "ERRORE": "bg-status-danger-muted text-status-danger",
  };

  return (
    <span
      className={
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium " +
        (styles[status] || styles["IN ATTESA"])
      }
    >
      {status}
    </span>
  );
}

function FileErogazioniButton({
  label,
  count,
  isActive,
  highlight,
  onClick,
}: {
  label: string;
  count: number;
  isActive: boolean;
  highlight: boolean;
  onClick: () => void;
}) {
  let className =
    "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-all duration-150 border ";

  if (isActive) {
    className += "bg-brand-500 text-white border-brand-500 shadow-sm";
  } else if (highlight) {
    className += "bg-status-danger-muted text-status-danger border-status-danger/40 hover:bg-status-danger/10";
  } else {
    className += "bg-surface text-fg-muted border-border hover:bg-surface-muted hover:text-fg";
  }

  return (
    <button className={className} onClick={onClick}>
      {label}
      <span
        className={
          "inline-flex items-center justify-center min-w-[16px] h-4 rounded-full px-1 text-2xs font-semibold tabular-nums " +
          (isActive ? "bg-white/20 text-white" : highlight ? "bg-status-danger/10 text-status-danger" : "bg-surface-muted text-fg-muted")
        }
      >
        {count}
      </span>
    </button>
  );
}
