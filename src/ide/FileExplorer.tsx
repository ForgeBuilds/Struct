/*
 * Workspace file tree for the IDE sidebar, VS Code style.
 *
 * Presentational: all tree state (entries, expanded dirs, pending create) comes
 * from `useFileTree` in IdeWorkspace, so the File menu and keyboard shortcuts
 * can drive New File / New Folder without remounting the tree.
 */
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import {
  IoChevronForward,
  IoChevronUpOutline,
  IoDocumentTextOutline,
  IoFolderOpenOutline,
  IoFolderOutline,
  IoRefreshOutline,
} from "react-icons/io5";
import type { FileTree } from "./useFileTree";
import FileGlyph from "./FileGlyph";

const IGNORED = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "out",
  "target",
  ".next",
  ".turbo",
  ".cache",
  ".venv",
  "venv",
  "__pycache__",
  "release",
  ".svelte-kit",
  "coverage",
  ".DS_Store",
]);

export interface FileExplorerProps {
  tree: FileTree;
  activePath: string | null;
  /** Paths with unsaved edits, shown with an amber dot. */
  dirtyPaths: string[];
  onOpenFile: (path: string) => void;
  onOpenWorkspace: () => void;
  onOpenFileDialog: () => void;
}

export function FileExplorer({
  tree,
  activePath,
  dirtyPaths,
  onOpenFile,
  onOpenWorkspace,
  onOpenFileDialog,
}: FileExplorerProps) {
  const { root, entries, expanded, error, creating } = tree;
  const [showIgnored, setShowIgnored] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; dir: string; file?: string } | null>(
    null,
  );
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dirty = new Set(dirtyPaths);

  // Follow the active file: expand its ancestors, then scroll its row into view.
  useEffect(() => {
    if (activePath) void tree.revealPath(activePath);
  }, [activePath, tree.revealPath]);

  useEffect(() => {
    if (!activePath) return;
    const row = scrollRef.current?.querySelector(`[data-path="${CSS.escape(activePath)}"]`);
    row?.scrollIntoView({ block: "nearest" });
  }, [activePath, entries, expanded]);

  // Dismiss the context menu on any outside press or Escape.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  const openMenu = (event: ReactMouseEvent, dir: string, file?: string) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ x: event.clientX, y: event.clientY, dir, file });
  };

  const visible = (list: FsEntryList) =>
    list
      .filter((entry) => showIgnored || !IGNORED.has(entry.name))
      .sort((a, b) =>
        a.is_dir === b.is_dir
          ? a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
          : a.is_dir
            ? -1
            : 1,
      );

  const submit = async () => {
    const created = await tree.submitCreate();
    if (created) onOpenFile(created);
  };

  const renderDir = (dir: string): ReactNode => {
    const list = visible(entries[dir] ?? []);
    return list.map((entry) => {
      const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
      const full = dir.endsWith(sep) ? `${dir}${entry.name}` : `${dir}${sep}${entry.name}`;
      const isOpen = expanded.has(full);
      const isActive = activePath === full;
      const isDirty = dirty.has(full);
      return (
        <div key={full}>
          <button
            type="button"
            data-path={full}
            onClick={() => (entry.is_dir ? tree.toggleDir(full) : onOpenFile(full))}
            onContextMenu={(event) =>
              openMenu(event, entry.is_dir ? full : dir, entry.is_dir ? undefined : full)
            }
            title={full}
            className={`group flex h-[24px] w-full items-center gap-1.5 rounded-sm pr-1.5 text-left text-[12.5px] leading-[24px] transition-colors ${
              isActive ? "bg-[#04395e] text-white" : "text-[#cccccc] hover:bg-(--ide-hover)"
            }`}
            style={{ paddingLeft: 8 }}
          >
            {entry.is_dir ? (
              <IoChevronForward
                size={10}
                className={`shrink-0 text-[#8a8a8a] transition-transform ${isOpen ? "rotate-90" : ""}`}
              />
            ) : (
              <span className="w-[10px] shrink-0" />
            )}
            {entry.is_dir ? (
              isOpen ? (
                <IoFolderOpenOutline size={14} className="shrink-0 text-[#dcb67a]" />
              ) : (
                <IoFolderOutline size={14} className="shrink-0 text-[#dcb67a]" />
              )
            ) : (
              <FileGlyph name={entry.name} size={14} />
            )}
            <span className="min-w-0 flex-1 truncate">{entry.name}</span>
            {isDirty && (
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#e2c08d]" title="Unsaved changes" />
            )}
          </button>
          {entry.is_dir && isOpen && (
            <div className="ide-tree-guide ml-[17px] pl-1">{renderDir(full)}</div>
          )}
        </div>
      );
    });
  };

  const createDirLabel =
    creating && root && creating.dir !== root
      ? creating.dir.slice(root.length).replace(/^[\\/]+/, "")
      : null;

  type MenuEntry = { label?: string; action?: () => void; separator?: boolean };
  const menuItems: MenuEntry[] = menu
    ? menu.file
      ? [
          { label: "Open", action: () => onOpenFile(menu.file!) },
          { label: "Open File…", action: onOpenFileDialog },
          { separator: true },
          { label: "Refresh", action: tree.refresh },
        ]
      : [
          ...(menu.dir
            ? [
                { label: "New File", action: () => tree.startCreate("file", menu.dir) },
                { label: "New Folder", action: () => tree.startCreate("folder", menu.dir) },
                { separator: true },
              ]
            : []),
          { label: "Open File…", action: onOpenFileDialog },
          { label: "Open Folder…", action: onOpenWorkspace },
          { separator: true },
          { label: "Refresh", action: tree.refresh },
        ]
    : [];

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Section title row */}
      <div className="flex h-7 shrink-0 items-center pl-3 pr-1.5">
        <span className="min-w-0 flex-1 truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-[#bbbbbb]">
          Explorer
        </span>
        <button
          type="button"
          title={showIgnored ? "Hide ignored folders" : "Show ignored folders"}
          aria-label={showIgnored ? "Hide ignored folders" : "Show ignored folders"}
          aria-pressed={showIgnored}
          onClick={() => setShowIgnored((value) => !value)}
          className={`rounded px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide transition-colors ${
            showIgnored
              ? "bg-(--fill-2) text-white"
              : "text-[#bbbbbb] hover:bg-(--ide-hover)"
          }`}
        >
          All
        </button>
        <button
          type="button"
          title="Refresh explorer"
          aria-label="Refresh explorer"
          onClick={tree.refresh}
          className="rounded p-1 text-[#cccccc] transition-colors hover:bg-(--ide-hover) hover:text-white"
        >
          <IoRefreshOutline size={13} />
        </button>
      </div>

      {/* Workspace section header */}
      <div className="flex h-6 shrink-0 items-center gap-1 pl-1.5 pr-1">
        <IoChevronForward size={9} className="shrink-0 rotate-90 text-[#8a8a8a]" />
        <span className="min-w-0 flex-1 truncate text-[11px] font-bold uppercase tracking-[0.06em] text-[#cccccc]">
          {root ? root.split(/[\\/]/).filter(Boolean).pop() : "No folder"}
        </span>
        {root && (
          <>
            <button
              type="button"
              title="New file (Ctrl+N)"
              aria-label="New file"
              onClick={() => tree.startCreate("file")}
              className="rounded p-1 text-[#cccccc] transition-colors hover:bg-(--ide-hover) hover:text-white"
            >
              <IoDocumentTextOutline size={12} />
            </button>
            <button
              type="button"
              title="New folder (Ctrl+Shift+N)"
              aria-label="New folder"
              onClick={() => tree.startCreate("folder")}
              className="rounded p-1 text-[#cccccc] transition-colors hover:bg-(--ide-hover) hover:text-white"
            >
              <IoFolderOutline size={12} />
            </button>
            <button
              type="button"
              title="Collapse all folders"
              aria-label="Collapse all folders"
              onClick={tree.collapseAll}
              className="rounded p-1 text-[#cccccc] transition-colors hover:bg-(--ide-hover) hover:text-white"
            >
              <IoChevronUpOutline size={12} />
            </button>
          </>
        )}
      </div>

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto px-1 pb-2"
        onContextMenu={(event) => openMenu(event, root ?? "")}
      >
        {root && creating && (
          <div className="mb-1 flex items-center gap-1 rounded-sm border border-[#0078d4] bg-[#3c3c3c] px-1.5 py-0.5">
            {creating.kind === "folder" ? (
              <IoFolderOutline size={12} className="shrink-0 text-[#dcb67a]" />
            ) : (
              <IoDocumentTextOutline size={12} className="shrink-0 text-[#cccccc]" />
            )}
            <input
              autoFocus
              value={creating.value}
              onChange={(event) => tree.setCreateValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void submit();
                if (event.key === "Escape") tree.cancelCreate();
              }}
              onBlur={() => tree.cancelCreate()}
              placeholder={`${creating.kind === "folder" ? "New folder" : "New file"}${createDirLabel ? ` in ${createDirLabel}` : ""}…`}
              aria-label={creating.kind === "folder" ? "New folder name" : "New file name"}
              className="min-w-0 flex-1 bg-transparent text-[12.5px] text-white outline-none placeholder:text-[#8a8a8a]"
            />
          </div>
        )}

        {!root && (
          <div className="px-2 py-3 text-[12px] text-[#bbbbbb]">
            <p>No folder open.</p>
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="mt-2 rounded-md bg-[#04395e] px-2.5 py-1 text-[11.5px] text-white transition-colors hover:bg-[#0a4d7a]"
            >
              Open folder…
            </button>
          </div>
        )}
        {root && error && (
          <p className="px-2 py-2 text-[11.5px] leading-4 text-[#bbbbbb]">
            {error.includes("outside Electron") ? "File browsing runs in the desktop app." : error}
          </p>
        )}
        {root && renderDir(root)}
        {root && !entries[root] && !error && (
          <p className="px-2 py-2 text-[11.5] text-[#bbbbbb]">Loading…</p>
        )}
      </div>

      {menu && (
        <div
          role="menu"
          onMouseDown={(event) => event.stopPropagation()}
          className="fixed z-[100] w-56 rounded-md border border-(--ide-border-soft) bg-(--ide-sidebar) py-1 text-[12px] text-(--ide-text) shadow-2xl shadow-black/60"
          style={{
            left: Math.min(menu.x, window.innerWidth - 232),
            top: Math.min(menu.y, window.innerHeight - 240),
          }}
        >
          {menuItems.map((item, index) =>
            item.separator ? (
              <div key={`sep-${index}`} className="my-1 h-px bg-(--ide-border-soft)" />
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                onClick={() => {
                  item.action?.();
                  setMenu(null);
                }}
                className="flex w-full items-center px-3 py-[5px] text-left transition-colors hover:bg-(--ide-accent) hover:text-white"
              >
                {item.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

type FsEntryList = Array<{ name: string; is_dir: boolean }>;

export default FileExplorer;
