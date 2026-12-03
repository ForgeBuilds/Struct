import { openExternalUrl as openUrl } from "../src/lib/external";
import { IoClose, IoStar, IoThumbsUpSharp } from "react-icons/io5";
import { useTranslation } from "../src/i18n";
import { RATE_URL } from "../src/lib/ratePrompt";

interface RateNotificationProps {
  /** Hide the prompt for good (the user said "No thanks"). */
  onDismiss: () => void;
  /** The user rated the project — the page has already been opened. */
  onRate: () => void;
  /** Hide the prompt for a while (the user said "Maybe later"). */
  onMaybeLater: () => void;
}

export default function RateNotification({
  onDismiss,
  onRate,
  onMaybeLater,
}: RateNotificationProps) {
  const { t } = useTranslation();

  const handleRate = () => {
    void openUrl(RATE_URL);
    onRate();
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 mx-auto max-w-3xl px-4 py-3 sm:px-6 sm:py-4">
      <div
        role="region"
        aria-label={t("rate.title")}
        className="panel-in pointer-events-auto flex flex-col gap-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] p-3 shadow-xl sm:flex-row sm:items-center"
      >
        {/* Icon + copy */}
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent)]/15 text-[var(--accent)]">
            <IoStar size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-[var(--text-primary)]">
              {t("rate.title")}
            </p>
            <p className="mt-0.5 text-[12px] leading-5 text-[var(--text-secondary)]">
              {t("rate.message")}
            </p>
          </div>
        </div>

        {/* Actions */}
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRate}
            className="flex h-8 items-center justify-center gap-2 rounded-md bg-[var(--accent)] px-3 text-[12.5px] font-medium text-[var(--on-accent)] transition hover:opacity-90"
          >
            <IoThumbsUpSharp size={14} />
            <span>{t("rate.loveIt")}</span>
          </button>
          <button
            type="button"
            onClick={onMaybeLater}
            className="flex h-8 items-center justify-center rounded-md border border-[var(--border)] px-3 text-[12.5px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--fill-2)] hover:text-[var(--text-primary)]"
          >
            {t("rate.maybeLater")}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="flex h-8 items-center justify-center gap-1 rounded-md px-2 text-[11px] text-[var(--text-muted)] transition hover:text-[var(--text-secondary)]"
          >
            <IoClose size={13} />
            <span>{t("rate.noThanks")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
