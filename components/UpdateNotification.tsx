import { invoke } from "../src/native";
import { openExternalUrl as openUrl } from "../src/lib/external";
import { useCallback, useState } from "react";
import { IoClose, IoDownload, IoOpenOutline } from "react-icons/io5";
import type { UpdateCheckResult } from "../src/lib/updateCheck";
import { useTranslation } from "../src/i18n";

interface UpdateNotificationProps {
  /** Latest release info from the last check. */
  result: UpdateCheckResult;
  /** Whether the running app is behind the latest release. */
  available: boolean;
  /** Dismiss the banner for the current version. */
  onDismiss: () => void;
}

function formatDate(iso?: string): string | null {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return null;
  }
}

export default function UpdateNotification({
  result,
  available,
  onDismiss,
}: UpdateNotificationProps) {
  const { t } = useTranslation();
  const [downloading, setDownloading] = useState(false);
  const [launching, setLaunching] = useState(false);

  const release = result.release;
  const version = result.latestVersion;
  const date = formatDate(release.published_at);

  const handleDownload = useCallback(async () => {
    if (!available || !result.downloadUrl) return;
    setDownloading(true);
    try {
      const path = (await invoke<string>("download_file", {
        url: result.downloadUrl,
      })) as string;
      setDownloading(false);
      setLaunching(true);
      await invoke("launch_downloaded", { path });
      onDismiss();
    } catch (err) {
      setDownloading(false);
      // Tauri rejects `invoke` with the plain string returned by the Rust
      // command (not an Error), so normalise both shapes before matching.
      const message = err instanceof Error ? err.message : String(err);
      if (
        message.includes("download failed") ||
        message.includes("server returned") ||
        message.includes("cannot be launched")
      ) {
        // The in-app download path failed — hand the user off to the release
        // page so they can still get the installer.
        try {
          await openUrl(release.html_url);
        } catch {
          /* ignore */
        }
      }
    } finally {
      setLaunching(false);
    }
  }, [available, result, release.html_url, onDismiss]);

  const handleOpenReleases = useCallback(async () => {
    try {
      await openUrl(release.html_url);
    } catch {
      /* ignore */;
    }
  }, [release.html_url]);

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 mx-auto max-w-3xl px-4 py-3 sm:px-6 sm:py-4">
      <div className="panel-in flex items-start gap-3 rounded-lg  bg-(--bg-panel) p-3">

        {/* Content */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
              {t("update.available")}
            </span>
            <span className="text-[12px] text-[var(--text-primary)]">
              v{version}
            </span>
            {date && (
              <span className="text-[11px] text-[var(--text-muted)]">
                · {date}
              </span>
            )}
          </div>
          <p className="mt-1 text-[11.5px] leading-4 text-[var(--text-muted)]">
            {t("update.readyToInstall")}
          </p>
          {result.stale && (
            <p className="mt-0.5 text-[10.5px] leading-4 text-[var(--text-faint)]">
              {t("update.stale")}
            </p>
          )}
        </div>

        {/* Actions */}
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={result.downloadUrl ? handleDownload : handleOpenReleases}
            disabled={downloading || launching}
            className="flex h-7 items-center gap-1.5 rounded-md bg-(--text-primary) px-2.5 py-1 text-[12px] font-medium text-(--bg-base) transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {downloading && (
              <span className="flex h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white" />
            )}
            {launching ? (
              <span className="text-[12px]">{t("update.launching")}</span>
            ) : downloading ? (
              <span className="text-[12px]">{t("update.downloading")}</span>
            ) : (
              <>
                {result.downloadUrl ? <IoDownload size={12} /> : <IoOpenOutline size={12} />}
                <span>{result.downloadUrl ? t("update.install") : t("update.openRelease")}</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleOpenReleases}
            disabled={downloading || launching}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
            title={t("update.viewReleaseNotes")}
          >
            <IoOpenOutline size={14} />
          </button>
          <button
            type="button"
            onClick={onDismiss}
            disabled={downloading || launching}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition hover:text-[var(--text-secondary)] disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={t("update.dismiss")}
          >
            <IoClose size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}
