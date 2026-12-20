/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/Lumorix-studios/Struct) for more information on permissions to use this code.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "../i18n";
import {
  PERMISSION_PRESETS,
  permissionPresetId,
} from "../permissions";
import type { ToolAllowance } from "../types";

interface PermissionMenuProps {
  toolAllowance?: ToolAllowance;
  autoApproveTools?: boolean;
  onChange: (next: { toolAllowance: ToolAllowance; autoApproveTools: boolean }) => void;
  /** Open Settings → Agent for the per-category matrix. */
  onOpenSettings?: () => void;
}

/**
 * Composer permission control: one pill showing the current preset and a
 * popover with the four modes explained, instead of a bare native select.
 */
export default function PermissionMenu({
  toolAllowance,
  autoApproveTools,
  onChange,
  onOpenSettings,
}: PermissionMenuProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ bottom: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const currentId = permissionPresetId(toolAllowance, autoApproveTools);
  const current = PERMISSION_PRESETS.find((preset) => preset.id === currentId) ?? PERMISSION_PRESETS[1];

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const toggle = () => {
    if (!open) {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (rect) {
        setPosition({
          // Anchored above the composer, which sits at the bottom of the window.
          bottom: window.innerHeight - rect.top + 6,
          left: Math.max(8, Math.min(rect.left, window.innerWidth - 264)),
        });
      }
    }
    setOpen((value) => !value);
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("app.agentPermissions")}
        className="flex min-w-0 items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
      >
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${current.dotClass}`} />
        <span className="max-w-[130px] truncate">{t(current.labelKey)}</span>
        <span aria-hidden className="text-[8px] opacity-60">
          ▼
        </span>
      </button>

      {open &&
        position &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[190]" onClick={() => setOpen(false)} />
            <div
              role="menu"
              aria-label={t("app.agentPermissions")}
              style={{ bottom: position.bottom, left: position.left }}
              className="fixed z-[200] w-64 rounded-lg border border-(--border) bg-[var(--bg-elevated)] p-1 shadow-xl"
            >
              {PERMISSION_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={preset.id === currentId}
                  onClick={() => {
                    onChange({
                      toolAllowance: preset.toolAllowance,
                      autoApproveTools: preset.autoApproveTools,
                    });
                    setOpen(false);
                  }}
                  className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition hover:bg-(--fill-1)"
                >
                  <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${preset.dotClass}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12px] font-medium text-[var(--text-primary)]">
                      {t(preset.labelKey)}
                    </span>
                    <span className="block text-[10.5px] leading-4 text-[var(--text-muted)]">
                      {t(preset.descKey)}
                    </span>
                  </span>
                  {preset.id === currentId && (
                    <span className="mt-0.5 text-[10px] text-(--accent)">✓</span>
                  )}
                </button>
              ))}
              {onOpenSettings && (
                <>
                  <div className="my-1 h-px bg-(--border)" />
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenSettings();
                    }}
                    className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
                  >
                    <span>{t("app.morePermissions")}</span>
                    <span aria-hidden className="text-[10px] opacity-60">
                      ›
                    </span>
                  </button>
                </>
              )}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
