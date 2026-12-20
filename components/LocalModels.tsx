/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/Lumorix-studios/Struct) for more information on permissions to use this code.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IoAlertCircle,
  IoCheckmarkCircle,
  IoClose,
  IoCloudDownloadOutline,
  IoCube,
  // IoHardwareChipOutline,
  IoRefresh,
  IoSearch,
  // IoServer,
  IoStop,
  IoTrash,
} from "react-icons/io5";
import * as llama from "../src/llamacpp";
import { isNativeRuntime } from "../src/native";
import type { LocalModelSelection } from "../src/localModels";
import {
  FIT_LABELS,
  MODEL_CATALOG,
  TIER_LABELS,
  chooseFile,
  estimateFit,
  matchesQuery,
  recommendModel,
  type CatalogModel,
  type FitEstimate,
  type FitStatus,
  type ModelTier,
} from "../src/modelCatalog";
import { useTranslation } from "../src/i18n";
import BrandMark from "./BrandMark";

interface Props {
  onClose: () => void;
  /** Returns an error message, or null on success (may be async). */
  onSelectModel: (selection: LocalModelSelection) => void | Promise<string | null>;
  /** Model id currently configured for the chat (unused for visual state). */
  selectedModel: string;
}

type LibraryFilter = "all" | "fits" | ModelTier;

const FILTERS: { id: LibraryFilter; label: string }[] = [
  { id: "all", label: "All models" },
  { id: "fits", label: "Fits my machine" },
  { id: "tiny", label: TIER_LABELS.tiny },
  { id: "small", label: TIER_LABELS.small },
  { id: "medium", label: TIER_LABELS.medium },
  { id: "large", label: TIER_LABELS.large },
];

function fitTone(status: FitStatus): string {
  if (status === "ok") return "border-emerald-500/25 bg-emerald-500/10 text-[var(--success)]";
  if (status === "tight" || status === "risky")
    return "border-amber-500/25 bg-amber-500/10 text-[var(--warning)]";
  if (status === "impossible") return "border-red-500/25 bg-red-500/10 text-[var(--danger)]";
  return "border-(--border) bg-(--fill-2) text-[var(--text-muted)]";
}

function FitPill({ fit }: { fit: FitEstimate }) {
  return (
    <span
      title={fit.reason ?? undefined}
      className={`whitespace-nowrap rounded-full px-1.5 py-0.5 text-[9.5px] font-medium ${fitTone(fit.status)}`}
    >
      {FIT_LABELS[fit.status]}
    </span>
  );
}

export default function LocalModels({ onClose, onSelectModel }: Props) {
  const { t } = useTranslation();
  const native = isNativeRuntime();

  const [hardware, setHardware] = useState<llama.LlamaCppHardware | null>(null);
  const [runtime, setRuntime] = useState<llama.LlamaCppRuntimeStatus | null>(null);
  const [server, setServer] = useState<llama.LlamaCppServerStatus | null>(null);
  const [installed, setInstalled] = useState<llama.LlamaCppLocalModel[]>([]);
  const [scanned, setScanned] = useState<llama.ScannedLocalModel[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(native);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<LibraryFilter>("all");

  const [progress, setProgress] = useState<llama.LlamaCppProgress | null>(null);
  /** Catalogue entry currently being resolved or downloaded. */
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [downloadId, setDownloadId] = useState<string | null>(null);
  const downloadIdRef = useRef<string | null>(null);

  const [installingRuntime, setInstallingRuntime] = useState(false);
  const [busyModelId, setBusyModelId] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);

  const [hfResults, setHfResults] = useState<llama.LlamaCppSearchResult[] | null>(null);
  const [hfBusy, setHfBusy] = useState(false);
  const [repo, setRepo] = useState<string | null>(null);
  const [repoFiles, setRepoFiles] = useState<llama.LlamaCppRepoFiles | null>(null);
  const [repoFile, setRepoFile] = useState<llama.LlamaCppFile | null>(null);
  const [repoFit, setRepoFit] = useState<FitEstimate | null>(null);

  const refresh = useCallback(async () => {
    const [hw, rt, srv, local] = await Promise.all([
      llama.hardware(),
      llama.runtimeStatus(),
      llama.serverStatus(),
      llama.listLocalModels(),
    ]);
    setHardware(hw);
    setRuntime(rt);
    setServer(srv);
    setInstalled(local);
  }, []);

  const runScan = useCallback(async () => {
    setScanning(true);
    try {
      setScanned(await llama.scanSystemModels());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    if (!native) return;
    // Deferred so the fetch's setState calls never run synchronously inside
    // the effect body.
    void Promise.resolve()
      .then(refresh)
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => setLoading(false));
  }, [native, refresh]);

  // Auto-scan the system once on open so already-downloaded models show up
  // without a manual step (the Scan button re-runs it).
  useEffect(() => {
    if (!native) return;
    // Deferred like the refresh effect above so setState never runs
    // synchronously inside the effect body.
    void Promise.resolve().then(runScan);
  }, [native, runScan]);

  useEffect(() => {
    if (!native) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    void llama
      .onProgress((next) => {
        if (!next.id || next.id === downloadIdRef.current) setProgress(next);
      })
      .then((unsubscribe) => {
        if (cancelled) unsubscribe();
        else stop = unsubscribe;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [native]);

  const recommended = useMemo(
    () => (hardware ? recommendModel(MODEL_CATALOG, hardware.ramBytes) : null),
    [hardware],
  );

  const fitOf = useCallback(
    (model: CatalogModel): FitEstimate =>
      estimateFit(model.approxSizeBytes, hardware, model.contextTokens),
    [hardware],
  );

  const visible = useMemo(() => {
    return MODEL_CATALOG.filter((entry) => matchesQuery(entry, query)).filter((entry) => {
      if (filter === "all") return true;
      if (filter === "fits") {
        const fit = estimateFit(entry.approxSizeBytes, hardware, entry.contextTokens);
        return fit.canRun && fit.status !== "risky";
      }
      return entry.tier === filter;
    });
  }, [query, filter, hardware]);

  const installedRepoIds = useMemo(
    () =>
      new Set(
        installed
          .map((model) => model.repoId)
          .filter((repoId): repoId is string => Boolean(repoId)),
      ),
    [installed],
  );

  const isInstalled = (entry: CatalogModel) => installedRepoIds.has(entry.repoId);

  const activeId = server?.running ? server.modelId : null;

  /* ── actions ─────────────────────────────────────────────────────── */

  const flashSuccess = (message: string) => {
    setSuccess(message);
    window.setTimeout(() => setSuccess((current) => (current === message ? null : current)), 4000);
  };

  const handleInstallRuntime = async () => {
    setInstallingRuntime(true);
    setError(null);
    setProgress({ phase: "downloading", received: 0, total: 0, percent: 0 });
    try {
      await llama.installRuntime();
      await refresh();
      flashSuccess(t("localModels.runtimeInstalled"));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("localModels.runtimeFailed"));
    }
    setInstallingRuntime(false);
    setProgress(null);
  };

  const handleDownload = async (entry: CatalogModel) => {
    if (pendingId) return;
    setPendingId(entry.id);
    setError(null);
    setSuccess(null);
    try {
      const files = await llama.listRepoFiles(entry.repoId);
      const file = chooseFile(files.files, entry.preferredQuant);
      if (!file) throw new Error(t("localModels.noGguf", { name: entry.name }));
      const fit = await llama.estimateFit(file.size, files.contextLength || entry.contextTokens);
      if (!fit.canRun) throw new Error(fit.reason ?? t("localModels.tooLarge"));

      const id = crypto.randomUUID();
      downloadIdRef.current = id;
      setDownloadId(id);
      setProgress({ id, phase: "downloading", received: 0, total: file.size, percent: 0 });
      await llama.downloadModel({
        id,
        repoId: entry.repoId,
        fileName: file.name,
        size: file.size,
        sha256: file.sha256,
        shards: file.shards,
      });
      await refresh();
      flashSuccess(t("localModels.downloaded", { name: entry.name }));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("localModels.downloadFailed", { name: entry.name }));
    }
    downloadIdRef.current = null;
    setDownloadId(null);
    setPendingId(null);
    setProgress(null);
  };

  const handleCancelDownload = async () => {
    if (!downloadId) return;
    try {
      await llama.cancelDownload(downloadId);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleUse = async (model: llama.LlamaCppLocalModel) => {
    setBusyModelId(model.id);
    setError(null);
    const message = await onSelectModel({ provider: "llamacpp", modelId: model.id });
    setBusyModelId(null);
    if (message) {
      setError(message);
    } else {
      // The parent closes this browser (and the settings panel) on success.
      flashSuccess(t("localModels.nowServing", { name: model.displayName }));
      await refresh();
    }
  };

  const handleScanUse = async (entry: llama.ScannedLocalModel) => {
    setBusyModelId(entry.id);
    setError(null);
    const message =
      entry.source === "ollama" && entry.modelName
        ? await onSelectModel({ provider: "ollama", model: entry.modelName })
        : await onSelectModel({ provider: "llamacpp", modelId: entry.path });
    setBusyModelId(null);
    if (message) {
      setError(message);
    } else {
      flashSuccess(t("localModels.nowServing", { name: entry.displayName }));
      await refresh();
    }
  };

  const handleStopServer = async () => {
    setStopping(true);
    setError(null);
    try {
      await llama.stopServer();
      await refresh();
      flashSuccess(t("localModels.serverStoppedToast"));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("localModels.stopFailed"));
    }
    setStopping(false);
  };

  const handleDelete = async (model: llama.LlamaCppLocalModel) => {
    if (model.id === activeId) {
      setError(t("localModels.deleteActive"));
      return;
    }
    setError(null);
    try {
      const deleted = await llama.deleteLocalModel(model.id);
      if (deleted.id !== model.id) throw new Error(t("localModels.deleteFailed", { name: model.displayName }));
      await refresh();
      flashSuccess(t("localModels.deleted", { name: model.displayName }));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("localModels.deleteFailed", { name: model.displayName }));
    }
  };

  const handleSearchHuggingFace = async () => {
    setHfBusy(true);
    setError(null);
    try {
      const results = await llama.searchModels(query.trim(), 20);
      setHfResults(results);
      if (results.length === 0) setError(t("localModels.noResults"));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("localModels.searchFailed"));
    }
    setHfBusy(false);
  };

  const handleOpenRepo = async (repoId: string) => {
    setRepo(repoId);
    setRepoFiles(null);
    setRepoFile(null);
    setRepoFit(null);
    setError(null);
    try {
      const files = await llama.listRepoFiles(repoId);
      setRepoFiles(files);
      const file = chooseFile(files.files, "Q4_K_M");
      setRepoFile(file);
      if (file) setRepoFit(estimateFit(file.size, hardware, files.contextLength));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("localModels.repoFailed", { name: repoId }));
    }
  };

  const handlePickRepoFile = (file: llama.LlamaCppFile) => {
    setRepoFile(file);
    setRepoFit(estimateFit(file.size, hardware, repoFiles?.contextLength));
  };

  const handleDownloadRepoFile = async () => {
    if (!repo || !repoFile) return;
    setError(null);
    setSuccess(null);
    try {
      const fit = await llama.estimateFit(repoFile.size, repoFiles?.contextLength);
      if (!fit.canRun) throw new Error(fit.reason ?? t("localModels.tooLarge"));
      const id = crypto.randomUUID();
      downloadIdRef.current = id;
      setDownloadId(id);
      setProgress({ id, phase: "downloading", received: 0, total: repoFile.size, percent: 0 });
      await llama.downloadModel({
        id,
        repoId: repo,
        fileName: repoFile.name,
        size: repoFile.size,
        sha256: repoFile.sha256,
        shards: repoFile.shards,
      });
      await refresh();
      flashSuccess(t("localModels.downloaded", { name: repoFile.name.split("/").at(-1) ?? repo }));
      setRepo(null);
      setRepoFiles(null);
      setRepoFile(null);
      setHfResults(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("localModels.downloadFailed", { name: repo }));
    }
    downloadIdRef.current = null;
    setDownloadId(null);
    setProgress(null);
  };

  const entryFor = (model: llama.LlamaCppLocalModel): CatalogModel | undefined =>
    MODEL_CATALOG.find((entry) => entry.repoId === model.repoId);

  /* ── render helpers ──────────────────────────────────────────────── */

  const renderProgress = (value: llama.LlamaCppProgress | null) => {
    if (!value) return null;
    const percent = Math.max(0, Math.min(100, value.percent || 0));
    const label =
      value.phase === "extracting"
        ? t("localModels.installingRuntime")
        : value.phase === "done"
          ? t("localModels.downloadComplete")
          : value.phase === "cancelled"
            ? t("localModels.cancelled")
            : t("localModels.downloading");
    return (
      <div className="rounded-lg  bg-(--fill-1) p-3">
        <div className="mb-2 flex items-center justify-between gap-2 text-[10.5px] text-[var(--text-secondary)]">
          <span>{label}</span>
          {value.total > 0 && (
            <span>
              {llama.formatBytes(value.received)} / {llama.formatBytes(value.total)}
            </span>
          )}
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-(--fill-2)">
          <div
            className="h-full rounded-full bg-(--accent) transition-[width]"
            style={{ width: `${percent}%` }}
          />
        </div>
        <div className="mt-1 flex items-center justify-between text-[9.5px] text-[var(--text-muted)]">
          <span>{percent}%</span>
          {downloadId && (
            <button
              type="button"
              onClick={() => void handleCancelDownload()}
              className="rounded px-1.5 py-0.5 text-[var(--danger)] transition hover:bg-red-500/10"
            >
              {t("localModels.cancelDownload")}
            </button>
          )}
        </div>
      </div>
    );
  };

  const cardAction = (entry: CatalogModel) => {
    if (pendingId === entry.id) {
      return (
        <button
          type="button"
          disabled
          className="rounded-md bg-(--fill-2) px-2.5 py-1.5 text-[10.5px] font-semibold text-[var(--text-secondary)] opacity-80"
        >
          {progress ? t("localModels.downloading") : t("localModels.preparing")}
        </button>
      );
    }
    if (isInstalled(entry)) {
      return (
        <span className="flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-1 text-[10px] font-medium text-[var(--success)]">
          <IoCheckmarkCircle size={12} />
          {t("localModels.installedBadge")}
        </span>
      );
    }
    const fit = fitOf(entry);
    return (
      <button
        type="button"
        onClick={() => void handleDownload(entry)}
        disabled={!fit.canRun || pendingId !== null}
        title={fit.reason ?? undefined}
        className="flex items-center gap-1.5 rounded-md bg-(--accent) px-2.5 py-1.5 text-[10.5px] font-semibold text-(--on-accent) transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <IoCloudDownloadOutline size={13} />
        {t("localModels.download")}
      </button>
    );
  };

  /* ── layout ──────────────────────────────────────────────────────── */

  return (
    <div className="flex h-full w-full flex-col bg-[var(--bg-panel)] text-[var(--text-primary)] rounded-lg">
      <header className="flex h-10 shrink-0 items-center justify-between px-3">
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
          {t("localModels.title")}
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            aria-label={t("localModels.refresh")}
            title={t("localModels.refreshStatus")}
            onClick={() => {
              setLoading(true);
              void refresh()
                .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
                .finally(() => setLoading(false));
            }}
            className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
          >
            <IoRefresh size={14} />
          </button>
          <button
            type="button"
            aria-label={t("localModels.close")}
            title={t("localModels.close")}
            onClick={onClose}
            className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
          >
            <IoClose size={15} />
          </button>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-4 px-4 py-4">
          {!native && (
            <div className="rounded-lg  bg-amber-500/10 px-3 py-2.5 text-[11.5px] leading-5 text-[var(--warning)]">
              {t("localModels.desktopOnly")}
            </div>
          )}

          {/* Machine + runtime */}
          <section className="rounded-xl  bg-(--fill-1) p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {/* <IoHardwareChipOutline className="text-(--accent)" size={15} /> */}
                <h3 className="m-0 text-[11px] font-semibold">Your workstation</h3>
              </div>
              {loading && <span className="text-[9.5px] text-[var(--text-muted)]">{t("localModels.scanning")}</span>}
            </div>

            {hardware ? (
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10px] text-[var(--text-secondary)]">
                <span className="truncate" title={hardware.cpuModel}>
                  {hardware.cpuModel}
                </span>
                <span>
                  {hardware.cpuCores} {t("localModels.cores")}
                  {hardware.hasAvx2 ? " · AVX2" : ""}
                </span>
                <span>{llama.formatBytes(hardware.ramBytes)} {t("localModels.ram")}</span>
                <span>{llama.formatBytes(hardware.freeDiskBytes)} {t("localModels.freeDisk")}</span>
              </div>
            ) : (
              !loading &&
              native && (
                <p className="m-0 text-[10.5px] text-[var(--text-muted)]">{t("localModels.noHardware")}</p>
              )
            )}

            <div className="mt-3 flex items-center justify-between gap-2 pt-3">
              <div className="min-w-0 text-[10.5px]">
                <span
                  className={`flex items-center gap-1.5 ${
                    runtime?.installed ? "text-[var(--success)]" : "text-[var(--text-muted)]"
                  }`}
                >
                  {/* <IoServer size={12} /> */}
                  {runtime?.installed
                    ? t("localModels.runtimeReady", { build: runtime.build })
                    : t("localModels.runtimeMissing")}
                </span>
                {runtime && !runtime.supported && (
                  <p className="mb-0 mt-1 text-[var(--danger)]">{t("localModels.runtimeUnavailable")}</p>
                )}
                {runtime &&
                  runtime.supported &&
                  !runtime.installed &&
                  runtime.backend === "vulkan" &&
                  runtime.installedBackend === "cpu" && (
                    <p className="mb-0 mt-1 text-[var(--text-muted)]">
                      {t("localModels.runtimeGpuAvailable")}
                    </p>
                  )}
              </div>
              {runtime && !runtime.installed && runtime.supported && (
                <button
                  type="button"
                  onClick={() => void handleInstallRuntime()}
                  disabled={installingRuntime}
                  className="shrink-0 rounded-md bg-(--accent) px-2.5 py-1.5 text-[10.5px] font-semibold text-(--on-accent) disabled:opacity-50"
                >
                  {installingRuntime ? t("localModels.installing") : t("localModels.installRuntime")}
                </button>
              )}
            </div>

            {server?.running && (
              <div className="mt-3 flex items-center justify-between gap-2  pt-3">
                <span className="flex min-w-0 items-center gap-1.5 text-[10.5px] text-[var(--success)]">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                  <span className="truncate">{t("localModels.servingOn", { url: server.url ?? "" })}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleStopServer()}
                  disabled={stopping}
                  className="flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1.5 text-[10.5px] font-medium text-[var(--danger)] transition hover:bg-red-500/10 disabled:opacity-50"
                >
                  <IoStop size={11} />
                  {stopping ? t("localModels.stopping") : t("localModels.stopServer")}
                </button>
              </div>
            )}

            {(installingRuntime || (progress && !downloadId)) && renderProgress(progress)}
          </section>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/20 bg-red-500/[0.08] px-3 py-2.5 text-[11.5px] leading-5 text-[var(--danger)]">
              <IoAlertCircle size={15} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.08] px-3 py-2.5 text-[11.5px] leading-5 text-[var(--success)]">
              {success}
            </div>
          )}

          {/* Installed */}
          <section>
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="m-0 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                <IoCube size={13} />
                {t("localModels.installed")}
                <span className="rounded-sm bg-(--fill-2) px-1.5 py-0.5 text-[9.5px] text-[var(--text-secondary)]">
                  {installed.length}
                </span>
              </h3>
            </div>

            {installed.length === 0 ? (
              <p className="rounded-lg border border-dashed border-(--border) px-3 py-4 text-center text-[10.5px] text-[var(--text-muted)]">
                {t("localModels.emptyInstalled")}
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {installed.map((model) => {
                  const entry = entryFor(model);
                  const isActive = activeId === model.id;
                  const busy = busyModelId === model.id;
                  return (
                    <div
                      key={model.id}
                      className={`flex items-center gap-2.5 rounded-lg px-3 py-2 transition ${
                        isActive
                          ? "border-(--border-strong) bg-(--fill-2)"
                          : "border-(--border) bg-(--fill-1)"
                      }`}
                    >
                      <BrandMark
                        brand={entry?.brand}
                        name={entry?.publisher ?? model.displayName}
                        size={34}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11.5px] font-medium" title={model.fileName}>
                          {entry?.name ?? model.displayName}
                        </div>
                        <div className="text-[9.5px] text-[var(--text-muted)]">
                          {model.quant ?? "GGUF"} · {llama.formatBytes(model.size)}
                          {model.shardCount ? ` · split ×${model.shardCount}` : ""}
                          {entry ? ` · ${entry.publisher}` : ""}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleUse(model)}
                        disabled={busy || isActive}
                        className={`shrink-0 rounded-md px-2.5 py-1.5 text-[10px] font-semibold transition disabled:opacity-60 ${
                          isActive
                            ? "bg-emerald-500/10 text-[var(--success)]"
                            : "bg-(--accent) text-(--on-accent) hover:opacity-90"
                        }`}
                      >
                        {isActive ? t("localModels.inUse") : busy ? t("localModels.startingModel") : t("localModels.use")}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(model)}
                        disabled={isActive}
                        aria-label={t("localModels.deleteModel", { name: model.displayName })}
                        title={isActive ? t("localModels.deleteActive") : t("localModels.deleteModel", { name: model.displayName })}
                        className="rounded-md p-1.5 text-[var(--text-muted)] transition hover:bg-red-500/10 hover:text-[var(--danger)] disabled:opacity-30"
                      >
                        <IoTrash size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* On this system (scanned: Ollama store, LM Studio, HF cache, user folders) */}
          <section>
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="m-0 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                <IoCube size={13} />
                {t("localModels.onSystem")}
                {scanned && (
                  <span className="rounded-sm bg-(--fill-2) px-1.5 py-0.5 text-[9.5px] text-[var(--text-secondary)]">
                    {scanned.length}
                  </span>
                )}
              </h3>
              <button
                type="button"
                onClick={() => void runScan()}
                disabled={scanning}
                className="rounded-md bg-(--fill-1) px-2.5 py-1 text-[10px] font-medium text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:opacity-60"
              >
                {scanning ? t("localModels.scanningSystem") : t("localModels.scanSystem")}
              </button>
            </div>
            <p className="m-0 mb-2 text-[10px] leading-4 text-[var(--text-faint)]">
              {t("localModels.scannedHint")}
            </p>
            {scanning && scanned === null ? (
              <p className="rounded-lg border border-dashed border-(--border) px-3 py-4 text-center text-[10.5px] text-[var(--text-muted)]">
                {t("localModels.scanningSystem")}
              </p>
            ) : scanned && scanned.length === 0 ? (
              <p className="rounded-lg border border-dashed border-(--border) px-3 py-4 text-center text-[10.5px] text-[var(--text-muted)]">
                {t("localModels.emptyScanned")}
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {(scanned ?? []).map((entry) => {
                  const isActive = server?.running && server.modelId === entry.path;
                  const busy = busyModelId === entry.id;
                  const sourceLabel =
                    entry.source === "ollama"
                      ? "Ollama"
                      : entry.source === "lmstudio"
                        ? "LM Studio"
                        : entry.source === "huggingface"
                          ? "HF cache"
                          : entry.source === "managed"
                            ? "Struct"
                            : "File";
                  return (
                    <div
                      key={entry.id}
                      className={`flex items-center gap-2.5 rounded-lg px-3 py-2 transition ${
                        isActive
                          ? "border-(--border-strong) bg-(--fill-2)"
                          : "border-(--border) bg-(--fill-1)"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11.5px] font-medium" title={entry.path}>
                          {entry.modelName ?? entry.displayName}
                        </div>
                        <div className="text-[9.5px] text-[var(--text-muted)]">
                          {sourceLabel} · {entry.quant ?? "GGUF"}
                          {entry.shardCount ? ` · split ×${entry.shardCount}` : ""} ·{" "}
                          {llama.formatBytes(entry.size)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleScanUse(entry)}
                        disabled={busy || isActive}
                        className={`shrink-0 rounded-md px-2.5 py-1.5 text-[10px] font-semibold transition disabled:opacity-60 ${
                          isActive
                            ? "bg-emerald-500/10 text-[var(--success)]"
                            : "bg-(--accent) text-(--on-accent) hover:opacity-90"
                        }`}
                      >
                        {isActive ? t("localModels.inUse") : busy ? t("localModels.startingModel") : t("localModels.use")}
                      </button>
                      {entry.source === "managed" && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleDelete({
                              id: entry.fileName,
                              displayName: entry.displayName,
                            } as unknown as llama.LlamaCppLocalModel)
                          }
                          disabled={isActive}
                          aria-label={t("localModels.deleteModel", { name: entry.displayName })}
                          className="rounded-md p-1.5 text-[var(--text-muted)] transition hover:bg-red-500/10 hover:text-[var(--danger)] disabled:opacity-30"
                        >
                          <IoTrash size={12} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Recommended banner */}
          {recommended && !isInstalled(recommended) && (
            <div className="rounded-xl bg-(--fill-1) px-3 py-2.5">
              <p className="m-0 text-[10px] uppercase tracking-[0.12em] text-[var(--text-muted)]">
                {t("localModels.bestFit")}
              </p>
              <div className="mt-1.5 flex items-center gap-2.5">
                <BrandMark brand={recommended.brand} name={recommended.publisher} size={30} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-medium">{recommended.name}</div>
                  <div className="text-[9.5px] text-[var(--text-muted)]">
                    {recommended.publisher} · {recommended.params} · {recommended.preferredQuant} ·{" "}
                    {llama.formatBytes(recommended.approxSizeBytes)}
                  </div>
                </div>
                {cardAction(recommended)}
              </div>
            </div>
          )}

          {/* Library */}
          <section>
            <h3 className="mb-2.5 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
              <IoCloudDownloadOutline size={13} />
              {t("localModels.library")}
            </h3>

            <div className="mb-2 flex gap-2">
              <div className="relative min-w-0 flex-1">
                <IoSearch
                  size={13}
                  className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-faint)]"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t("localModels.searchPlaceholder")}
                  spellCheck={false}
                  aria-label={t("localModels.searchPlaceholder")}
                  className="w-full rounded-md  bg-(--fill-1) py-2 pr-2.5 pl-8 text-[11.5px] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleSearchHuggingFace()}
                disabled={hfBusy}
                className="shrink-0 rounded-md  bg-(--fill-1) px-2.5 py-2 text-[10.5px] text-[var(--text-secondary)] transition hover:border-(--border-strong) hover:text-[var(--text-primary)] disabled:opacity-50"
              >
                {hfBusy ? "Searching" : "Search"}
              </button>
            </div>
          {/* Progress for a catalogue or Hugging Face download */}
            {(pendingId || downloadId) && progress?.id && (
              <div className="mt-2">{renderProgress(progress)}</div>
            )}

            {/* Hugging Face results */}
            {hfResults && (
              <div className="mt-4 rounded-xl bg-(--fill-1) p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[10.5px] font-semibold">
                    {t("localModels.hfResults", { count: String(hfResults.length) })}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setHfResults(null);
                      setRepo(null);
                      setRepoFiles(null);
                      setRepoFile(null);
                      setRepoFit(null);
                    }}
                    className="rounded px-1.5 py-0.5 text-[9.5px] text-[var(--text-muted)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                  >
                    {t("localModels.clear")}
                  </button>
                </div>

                <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
                  {hfResults.map((result) => (
                    <button
                      key={result.id}
                      type="button"
                      onClick={() => void handleOpenRepo(result.id)}
                      className={`rounded-md border px-2.5 py-1.5 text-left transition ${
                        repo === result.id
                          ? "border-(--border-strong) bg-(--fill-2)"
                          : "border-(--border) hover:border-(--border-strong)"
                      }`}
                    >
                      <span className="block truncate text-[10.5px] font-medium">{result.id}</span>
                      <span className="mt-0.5 block text-[9px] text-[var(--text-muted)]">
                        {result.architecture ?? result.pipelineTag ?? "GGUF"} ·{" "}
                        {result.downloads.toLocaleString()} {t("localModels.downloads")}
                        {result.license ? ` · ${result.license}` : ""}
                      </span>
                    </button>
                  ))}
                </div>

                {repo && !repoFiles && (
                  <p className="mt-2 mb-0 text-[10px] text-[var(--text-muted)]">{t("localModels.loadingFiles")}</p>
                )}
                {repo && repoFiles && repoFiles.files.length === 0 && (
                  <p className="mt-2 mb-0 text-[10px] leading-4 text-[var(--text-muted)]">
                    {t("localModels.noGgufFiles")}
                  </p>
                )}

                {repo && repoFiles && repoFile && (
                  <div className="mt-2.5 border-t border-(--border) pt-2.5">
                    <label className="mb-1 block text-[9.5px] text-[var(--text-muted)]">
                      {t("localModels.quantization")}
                    </label>
                    <select
                      value={repoFile.name}
                      onChange={(event) => {
                        const next = repoFiles.files.find((file) => file.name === event.target.value);
                        if (next) handlePickRepoFile(next);
                      }}
                      className="ui-select w-full text-[10.5px]"
                    >
                      {repoFiles.files.map((file) => (
                        <option key={file.name} value={file.name}>
                          {file.quant ?? "GGUF"} · {file.name.split("/").at(-1)} ·{" "}
                          {llama.formatBytes(file.size)}
                          {file.shardCount ? ` · split ×${file.shardCount}` : ""}
                        </option>
                      ))}
                    </select>

                    {repoFit && (
                      <div className="mt-2 flex items-center gap-2">
                        <FitPill fit={repoFit} />
                        {repoFit.reason && (
                          <span className="text-[9.5px] leading-4 text-[var(--text-muted)]">{repoFit.reason}</span>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleDownloadRepoFile()}
                      disabled={!repoFit?.canRun || downloadId !== null}
                      className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md bg-(--accent) px-3 py-2 text-[10.5px] font-semibold text-(--on-accent) disabled:opacity-45"
                    >
                      <IoCloudDownloadOutline size={13} />
                      {downloadId ? t("localModels.downloading") : t("localModels.downloadModel")}
                    </button>
                  </div>
                )}
              </div>
            )}
            
            <div className="mb-5 my-10 flex flex-wrap gap-1.5">
              
              {FILTERS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setFilter(option.id)}
                  className={`rounded-full px-2 py-0.5 text-[9.5px] transition ${
                    filter === option.id
                      ? "border-(--border-strong) bg-(--fill-2) text-[var(--text-primary)]"
                      : "border-(--border) text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            {visible.length === 0 ? (
              <p className="rounded-lg  px-3 py-4 text-center text-[10.5px] text-[var(--text-muted)]">
                {t("localModels.noCatalogueMatch")}
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {visible.map((entry) => {
                  const fit = fitOf(entry);
                  return (
                    <div
                      key={entry.id}
                      className={`flex items-start gap-2.5 rounded-lg px-3 py-2.5 transition ${
                        fit.status === "impossible"
                          ? "border-(--border) bg-(--fill-0) opacity-70 hover:bg-(--fill-1)"
                          : "border-(--border) bg-(--fill-0) hover:bg-(--fill-1))"
                      }`}
                    >
                      <BrandMark brand={entry.brand} name={entry.publisher} size={32} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="truncate text-[12px] font-medium">{entry.name}</span>
                          {recommended?.id === entry.id && (
                            <span className="rounded-full bg-(--fill-2) px-1.5 py-0.5 text-[8.5px] font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
                              {t("localModels.bestFitBadge")}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[9.5px] text-[var(--text-muted)]">
                          {entry.publisher} · {entry.params} · {entry.preferredQuant} ·{" "}
                          {llama.formatBytes(entry.approxSizeBytes)} · {entry.license}
                        </div>
                        <p className="mt-1 mb-0 text-[10.5px] leading-4 text-[var(--text-secondary)]">
                          {entry.blurb}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        <FitPill fit={fit} />
                        {cardAction(entry)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            
          </section>
        </div>
      </main>
    </div>
  );
}
