/*
 * VS Code-style IDE menu bar: File / View / Terminal dropdowns on the left,
 * a command-centre pill in the middle. Menus are plain data so IdeWorkspace
 * can wire them to its own panel state.
 */
import { useEffect, useRef, useState } from "react";
import { IoSearch } from "react-icons/io5";

export interface IdeMenuItem {
  label?: string;
  action?: () => void;
  shortcut?: string;
  checked?: boolean;
  disabled?: boolean;
  separator?: boolean;
}

export interface IdeMenu {
  label: string;
  items: IdeMenuItem[];
}

export interface IdeMenuBarProps {
  menus: IdeMenu[];
  /** Text shown in the centred command-centre pill. */
  center: string;
  onCenterClick?: () => void;
}

export function IdeMenuBar({ menus, center, onCenterClick }: IdeMenuBarProps) {
  const [open, setOpen] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!barRef.current?.contains(event.target as Node)) setOpen(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={barRef}
      className="relative flex h-8 shrink-0 items-center border-b border-(--ide-border) bg-(--ide-chrome) pl-1 pr-1"
    >
      <div className="flex items-center gap-0.5">
        {menus.map((menu) => (
          <div key={menu.label} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={open === menu.label}
              onClick={() => setOpen(open === menu.label ? null : menu.label)}
              onMouseEnter={() => open && setOpen(menu.label)}
              className={`rounded px-2 py-[3px] text-[11.5px] transition-colors ${
                open === menu.label
                  ? "bg-[#ffffff1f] text-[var(--ide-text)]"
                  : "text-[var(--ide-text-dim)] hover:bg-[#ffffff12] hover:text-[var(--ide-text)]"
              }`}
            >
              {menu.label}
            </button>
            {open === menu.label && (
              <div
                role="menu"
                className="absolute left-0 top-full z-50 mt-0.5 w-64 rounded-md border border-(--ide-border-soft) bg-(--ide-sidebar) py-1 shadow-2xl shadow-black/60"
              >
                {menu.items.map((item, index) =>
                  item.separator ? (
                    <div key={`sep-${index}`} className="my-1 h-px bg-(--ide-border-soft)" />
                  ) : (
                    <button
                      key={item.label}
                      type="button"
                      role="menuitem"
                      disabled={item.disabled}
                      onClick={() => {
                        item.action?.();
                        setOpen(null);
                      }}
                      className="flex w-full items-center justify-between gap-6 px-2.5 py-[5px] text-left text-[12px] text-[var(--ide-text)] transition-colors hover:bg-(--ide-accent) hover:text-white disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-[var(--ide-text)]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="w-3 shrink-0 text-[10.5px] text-[var(--ide-text-dim)]">
                          {item.checked ? "✓" : ""}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.shortcut && (
                        <span className="shrink-0 text-[10.5px] text-[var(--ide-text-faint)]">
                          {item.shortcut}
                        </span>
                      )}
                    </button>
                  ),
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={onCenterClick}
        title="Open command palette"
        className="absolute left-1/2 flex h-[22px] w-[min(38%,380px)] -translate-x-1/2 items-center justify-center gap-2 rounded-md border border-(--ide-border-soft) bg-[#ffffff12] px-3 text-[11.5px] text-(--ide-text-dim) transition-colors hover:bg-[#ffffff1c] hover:text-(--ide-text)"
      >
        <IoSearch size={11} className="shrink-0" />
        <span className="truncate">{center}</span>
      </button>
    </div>
  );
}

export default IdeMenuBar;
