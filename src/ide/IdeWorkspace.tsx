/*
 * Struct IDE workspace, modelled on VS Code.
 *
 * Layout: menu bar, activity bar, resizable sidebar (explorer / search /
 * source control / chat history), editor tabs + breadcrumbs + Monaco, a
 * resizable (and maximizable) bottom panel, and a status bar. The agent dock
 * is rendered by App.tsx next to this component and shares the editor state.
 */
import { Fragment, lazy, Suspense, useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  IoBugOutline,
  IoChatbubblesOutline,
  IoChevronDownOutline,
  IoChevronUpOutline,
  IoCloseCircleOutline,
  IoCodeSlashOutline,
  IoFolderOpenOutline,
  IoGitBranchOutline,
  IoSaveOutline,
  IoSearchOutline,
  IoTerminalOutline,
  IoWarningOutline,
} from "react-icons/io5";
import { invoke, isNativeRuntime } from "../native";
import FileExplorer from "./FileExplorer";
import SearchPanel from "./SearchPanel";
import GitPanel from "./GitPanel";
import ProblemsPanel from "./ProblemsPanel";
import ResizeHandle from "./ResizeHandle";
import FileGlyph from "./FileGlyph";
import IdeMenuBar from "./IdeMenuBar";
import type { IdeMenu } from "./IdeMenuBar";
import { languageLabel } from "./fileMeta";
import { useFileTree } from "./useFileTree";
import "./ide.css";

const MonacoEditor = lazy(() => import("./MonacoEditor"));
const TerminalPanel = lazy(() => import("./TerminalPanel"));

export interface IdeTab {
  path: string;
  content: string;
  dirty: boolean;
}

export interface IdeWorkspaceProps {
  tabs: IdeTab[];
  activePath: string | null;
  workspaceRoot: string | null;
  /** Paths with unsaved edits (amber dots in the explorer and tabs). */
  dirtyPaths: string[];
  onOpenFile: (path: string, line?: number) => void;
  onSelectTab: (path: string) => void;
  onCloseTab: (path: string) => void;
  onCloseAllTabs: () => void;
  onChangeTab: (path: string, content: string) => void;
  onSaveTab: (path: string) => void;
  onAddToChat: (text: string, path: string | null, startLine: number) => void;
  onOpenWorkspace: () => void;
  /** Native file picker for opening files in the IDE. */
  onOpenFileDialog: () => void;
  onOpenCommandPalette?: () => void;
  /** Chat history panel hosted in the IDE sidebar (rendered by App). */
  chatsPanel?: ReactNode;
  /** Auto-save is App-level UI state; the toolbar toggles it. */
  autoSave: boolean;
  onToggleAutoSave: () => void;
}

type SidebarTab = "explorer" | "search" | "git" | "chats";
type BottomTab = "terminal" | "problems";

const fileLabel = (path: string) => path.split(/[\\/]/).pop() ?? path;

function IconButton({
  label,
  onClick,
  active,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`rounded p-1 transition-colors disabled:opacity-30 disabled:hover:bg-transparent ${
        active
          ? "bg-(--fill-2) text-[var(--text-primary)]"
          : "text-[var(--ide-text-dim)] hover:bg-(--ide-hover) hover:text-(--ide-text)"
      }`}
    >
      {children}
    </button>
  );
}

function ActivityButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`relative flex h-10 w-10 items-center justify-center transition-colors ${
        active
          ? "text-white"
          : "text-[#9d9d9d] hover:text-white"
      }`}
    >
      {active && (
        <span className="absolute bottom-1 left-0 top-1 w-[2px] rounded-r-full bg-(--ide-accent)" aria-hidden />
      )}
      {children}
    </button>
  );
}

export function IdeWorkspace({
  tabs,
  activePath,
  workspaceRoot,
  dirtyPaths,
  onOpenFile,
  onSelectTab,
  onCloseTab,
  onCloseAllTabs,
  onChangeTab,
  onSaveTab,
  onAddToChat,
  onOpenWorkspace,
  onOpenFileDialog,
  onOpenCommandPalette,
  chatsPanel,
  autoSave,
  onToggleAutoSave,
}: IdeWorkspaceProps) {
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("explorer");
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = Number(localStorage.getItem("struct.ide.sidebarWidth"));
    return saved >= 160 && saved <= 480 ? saved : 248;
  });
  const [bottomTab, setBottomTab] = useState<BottomTab>("terminal");
  const [bottomVisible, setBottomVisible] = useState(false);
  const [bottomMaximized, setBottomMaximized] = useState(false);
  const [bottomHeight, setBottomHeight] = useState(() => {
    const saved = Number(localStorage.getItem("struct.ide.bottomHeight"));
    return saved >= 110 && saved <= 520 ? saved : 220;
  });
  const [terminalKey, setTerminalKey] = useState(0);
  const [cursor, setCursor] = useState<{ line: number; column: number } | null>(null);
  const [reveal, setReveal] = useState<{ path: string; line: number } | null>(null);
  const [markers, setMarkers] = useState({ errors: 0, warnings: 0 });
  const [branch, setBranch] = useState("");
  const native = isNativeRuntime();
  const activeTab = activePath ? tabs.find((tab) => tab.path === activePath) ?? null : null;
  // Shared with the explorer, the File menu and Ctrl+N so all three drive the
  // same tree without remounting it.
  const tree = useFileTree(workspaceRoot);

  const resizeSidebar = (delta: number) =>
    setSidebarWidth((width) => {
      const next = Math.min(480, Math.max(160, width + delta));
      localStorage.setItem("struct.ide.sidebarWidth", String(next));
      return next;
    });
  const resizeBottom = (delta: number) =>
    setBottomHeight((height) => {
      const next = Math.min(520, Math.max(110, height - delta));
      localStorage.setItem("struct.ide.bottomHeight", String(next));
      return next;
    });

  const openFile = (path: string, line?: number) => {
    if (line) setReveal({ path, line });
    else setReveal(null);
    onOpenFile(path, line);
  };

  const showBottom = (tab: BottomTab) => {
    setBottomTab(tab);
    setBottomVisible(true);
  };
  const toggleBottom = (tab: BottomTab) => {
    if (bottomVisible && bottomTab === tab) setBottomVisible(false);
    else showBottom(tab);
  };
  const showSidebar = (tab: SidebarTab) => {
    setSidebarTab(tab);
    setSidebarVisible(true);
  };

  /** New File / New Folder from the menu or a shortcut. */
  const requestCreate = (kind: "file" | "folder") => {
    if (!workspaceRoot) {
      onOpenWorkspace();
      return;
    }
    showSidebar("explorer");
    tree.startCreate(kind);
  };

  // Ctrl+` toggles the terminal; Ctrl+N / Ctrl+Shift+N create a file / folder.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "`") {
        event.preventDefault();
        setBottomTab("terminal");
        setBottomVisible((value) => !value);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        requestCreate(event.shiftKey ? "folder" : "file");
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "o") {
        event.preventDefault();
        if (event.shiftKey) onOpenWorkspace();
        else onOpenFileDialog();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // Current git branch for the status bar.
  useEffect(() => {
    if (!workspaceRoot || !native) return;
    void (async () => {
      try {
        const result = await invoke<{ exitCode: number | null; stdout: string }>("run_command", {
          command: "git branch --show-current",
          cwd: workspaceRoot,
        });
        setBranch(result.exitCode === 0 ? result.stdout.trim() : "");
      } catch {
        setBranch("");
      }
    })();
  }, [workspaceRoot, native]);

  const selectSidebar = (tab: SidebarTab) => {
    if (sidebarVisible && sidebarTab === tab) setSidebarVisible(false);
    else showSidebar(tab);
  };

  const menus: IdeMenu[] = [
    {
      label: "File",
      items: [
        { label: "New File", shortcut: "Ctrl+N", action: () => requestCreate("file") },
        { label: "New Folder", shortcut: "Ctrl+Shift+N", action: () => requestCreate("folder") },
        { separator: true },
        { label: "Open File…", shortcut: "Ctrl+O", action: onOpenFileDialog },
        { label: "Open Folder…", shortcut: "Ctrl+Shift+O", action: onOpenWorkspace },
        { separator: true },
        {
          label: "Save",
          shortcut: "Ctrl+S",
          action: () => activeTab && onSaveTab(activeTab.path),
          disabled: !activeTab,
        },
        {
          label: "Save All",
          action: () => tabs.forEach((tab) => onSaveTab(tab.path)),
          disabled: tabs.length === 0,
        },
        { label: "Auto Save", checked: autoSave, action: onToggleAutoSave },
        { separator: true },
        {
          label: "Close Editor",
          action: () => activePath && onCloseTab(activePath),
          disabled: !activeTab,
        },
        { label: "Close All Editors", action: onCloseAllTabs, disabled: tabs.length === 0 },
      ],
    },
    {
      label: "View",
      items: [
        { label: "Explorer", action: () => showSidebar("explorer") },
        { label: "Search", action: () => showSidebar("search") },
        { label: "Source Control", action: () => showSidebar("git") },
        { label: "Chat History", action: () => showSidebar("chats") },
        { separator: true },
        { label: "Problems", action: () => toggleBottom("problems") },
        { label: "Terminal", shortcut: "Ctrl+`", action: () => toggleBottom("terminal") },
        { separator: true },
        {
          label: sidebarVisible ? "Hide Sidebar" : "Show Sidebar",
          action: () => setSidebarVisible((value) => !value),
        },
      ],
    },
    {
      label: "Terminal",
      items: [
        { label: "Toggle Terminal", shortcut: "Ctrl+`", action: () => toggleBottom("terminal") },
        { label: "Restart Terminal", action: () => setTerminalKey((key) => key + 1) },
      ],
    },
  ];

  const markerTotal = markers.errors + markers.warnings;
  const workspaceName =
    (workspaceRoot ? workspaceRoot.split(/[\\/]/).filter(Boolean).pop() : null) ?? "Struct IDE";
  const relativePath = activeTab
    ? workspaceRoot && activeTab.path.startsWith(workspaceRoot)
      ? activeTab.path.slice(workspaceRoot.length).replace(/^[\\/]+/, "")
      : activeTab.path
    : "";
  const breadcrumbParts = relativePath.split(/[\\/]/).filter(Boolean);
  const panelOpen = bottomVisible;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-(--ide-editor)">
      <IdeMenuBar
        menus={menus}
        center={workspaceName}
        onCenterClick={onOpenCommandPalette}
      />

      <div className="flex min-h-0 flex-1">
        {/* Activity bar */}
        <div className="flex w-12 shrink-0 flex-col items-center border-r border-(--ide-border) bg-(--ide-activity) py-1">
          <ActivityButton
            label="Explorer"
            active={sidebarVisible && sidebarTab === "explorer"}
            onClick={() => selectSidebar("explorer")}
          >
            <IoFolderOpenOutline size={19} />
          </ActivityButton>
          <ActivityButton
            label="Search"
            active={sidebarVisible && sidebarTab === "search"}
            onClick={() => selectSidebar("search")}
          >
            <IoSearchOutline size={19} />
          </ActivityButton>
          <ActivityButton
            label="Source Control"
            active={sidebarVisible && sidebarTab === "git"}
            onClick={() => selectSidebar("git")}
          >
            <IoGitBranchOutline size={19} />
          </ActivityButton>
          <ActivityButton
            label="Chat history"
            active={sidebarVisible && sidebarTab === "chats"}
            onClick={() => selectSidebar("chats")}
          >
            <IoChatbubblesOutline size={19} />
          </ActivityButton>
          <div className="mt-auto flex flex-col items-center">
            <ActivityButton
              label="Problems"
              active={panelOpen && bottomTab === "problems"}
              onClick={() => toggleBottom("problems")}
            >
              <IoBugOutline size={19} />
            </ActivityButton>
            <ActivityButton
              label="Terminal (Ctrl+`)"
              active={panelOpen && bottomTab === "terminal"}
              onClick={() => toggleBottom("terminal")}
            >
              <IoTerminalOutline size={19} />
            </ActivityButton>
          </div>
        </div>

        {/* Sidebar */}
        {sidebarVisible && (
          <>
            <aside
              className="flex min-h-0 shrink-0 flex-col overflow-hidden border-r border-(--ide-border) bg-(--ide-sidebar)"
              style={{ width: sidebarWidth }}
            >
              {sidebarTab === "explorer" && (
                <FileExplorer
                  tree={tree}
                  activePath={activePath}
                  dirtyPaths={dirtyPaths}
                  onOpenFile={(path) => openFile(path)}
                  onOpenWorkspace={onOpenWorkspace}
                  onOpenFileDialog={onOpenFileDialog}
                />
              )}
              {sidebarTab === "search" && <SearchPanel root={workspaceRoot} onOpenFile={openFile} />}
              {sidebarTab === "git" && (
                <GitPanel key={workspaceRoot ?? "no-root"} root={workspaceRoot} onOpenFile={(path) => openFile(path)} />
              )}
              {sidebarTab === "chats" && <div className="h-full min-h-0">{chatsPanel}</div>}
            </aside>
            <ResizeHandle orientation="vertical" onResize={resizeSidebar} />
          </>
        )}

        {/* Editor column */}
        <div className="flex min-w-0 flex-1 flex-col bg-(--ide-editor)">
          {/* Tab strip + editor actions */}
          <div className="flex h-[35px] shrink-0 items-stretch bg-(--ide-sidebar)">
            <div className="flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {tabs.map((tab) => {
                const isActive = tab.path === activePath;
                const name = fileLabel(tab.path);
                return (
                  <div
                    key={tab.path}
                    role="tab"
                    aria-selected={isActive}
                    title={tab.path}
                    onMouseDown={(event) => {
                      if (event.button === 1) {
                        event.preventDefault();
                        onCloseTab(tab.path);
                      } else onSelectTab(tab.path);
                    }}
                    className={`group relative flex max-w-[200px] shrink-0 cursor-pointer items-center gap-1.5 border-r border-(--ide-border) pl-2.5 pr-1 text-[12px] transition-colors ${
                      isActive
                        ? "bg-(--ide-editor) text-white"
                        : "bg-(--ide-tab-inactive) text-[var(--ide-text-dim)] hover:bg-[#2a2d2e]"
                    }`}
                  >
                    {isActive && (
                      <span className="absolute inset-x-0 top-0 h-[1px] bg-(--ide-accent)" aria-hidden />
                    )}
                    <FileGlyph name={name} size={13} />
                    <span className="truncate">{name}</span>
                    {tab.dirty && !isActive ? (
                      <span
                        className="mr-1 h-2 w-2 shrink-0 rounded-full bg-[var(--ide-text)]"
                        title="Unsaved changes"
                      />
                    ) : (
                      <button
                        type="button"
                        aria-label={`Close ${name}`}
                        title="Close"
                        onClick={(event) => {
                          event.stopPropagation();
                          onCloseTab(tab.path);
                        }}
                        className={`rounded p-0.5 text-[13px] leading-none transition-opacity hover:bg-(--fill-2) ${
                          isActive ? "opacity-70 hover:opacity-100" : "opacity-0 group-hover:opacity-70"
                        }`}
                      >
                        ×
                      </button>
                    )}
                  </div>
                );
              })}
              {tabs.length === 0 && (
                <span className="flex items-center px-3 text-[11px] italic text-[var(--ide-text-faint)]">
                  No open editors
                </span>
              )}
            </div>

            {/* Editor actions */}
            <div className="flex shrink-0 items-center gap-0.5 pl-1 pr-1.5">
              <IconButton
                label="Save (Ctrl+S)"
                onClick={() => activeTab && onSaveTab(activeTab.path)}
                disabled={!activeTab}
              >
                <IoSaveOutline size={13} />
              </IconButton>
              <button
                type="button"
                title={autoSave ? "Auto-save is on" : "Auto-save is off"}
                aria-label="Toggle auto-save"
                aria-pressed={autoSave}
                onClick={onToggleAutoSave}
                className={`flex items-center gap-1 rounded px-1.5 py-1 text-[9px] font-semibold uppercase tracking-[0.06em] transition-colors ${
                  autoSave
                    ? "bg-[#04395e] text-white"
                    : "text-[var(--ide-text-dim)] hover:bg-(--ide-hover)"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${autoSave ? "bg-[#89d185]" : "bg-[var(--ide-text-faint)]"}`}
                  aria-hidden
                />
                Auto
              </button>
            </div>
          </div>

          {/* Breadcrumbs */}
          {activeTab && (
            <div className="flex h-[22px] shrink-0 items-center gap-0.5 overflow-hidden border-b border-(--ide-border) bg-(--ide-editor) px-2.5 text-[11px] text-[var(--ide-text-dim)]">
              {breadcrumbParts.map((part, index) => (
                <Fragment key={`${part}-${index}`}>
                  {index > 0 && (
                    <span className="shrink-0 text-[var(--ide-text-faint)]" aria-hidden>
                      ›
                    </span>
                  )}
                  <span
                    className={`truncate ${index === breadcrumbParts.length - 1 ? "text-[var(--ide-text)]" : ""}`}
                  >
                    {part}
                  </span>
                </Fragment>
              ))}
            </div>
          )}

          {/* Editor */}
          <div className={panelOpen && bottomMaximized ? "hidden" : "relative min-h-0 flex-1"}>
            {activeTab ? (
              <Suspense fallback={null}>
                <MonacoEditor
                  path={activeTab.path}
                  content={activeTab.content}
                  revealLine={reveal && reveal.path === activeTab.path ? reveal.line : null}
                  onChange={onChangeTab}
                  onSave={onSaveTab}
                  onAddToChat={onAddToChat}
                  onCursorChange={(line, column) => setCursor({ line, column })}
                  onMarkerCountsChange={setMarkers}
                />
              </Suspense>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-(--ide-border-soft) bg-(--fill-1)">
                  <IoCodeSlashOutline size={26} className="text-[var(--ide-text-dim)]" />
                </div>
                <div>
                  <p className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--ide-text)]">
                    Struct IDE
                  </p>
                  <p className="mx-auto mt-1 max-w-[340px] text-[12px] leading-5 text-[var(--ide-text-dim)]">
                    {workspaceRoot
                      ? "Pick a file in the explorer to start editing. The agent can read and edit the same workspace."
                      : "Open a folder to browse, edit, and search your workspace. The agent works in the same folder."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenWorkspace}
                  className="rounded-md bg-[#04395e] px-3 py-1.5 text-[12px] text-white transition-colors hover:bg-[#0a4d7a]"
                >
                  Open folder…
                </button>
                <div className="mt-1 grid grid-cols-2 gap-x-6 gap-y-1.5 text-[10.5px] text-[var(--ide-text-faint)]">
                  <span className="text-right">Ctrl+N</span>
                  <span className="text-left">New file</span>
                  <span className="text-right">Ctrl+S</span>
                  <span className="text-left">Save file</span>
                  <span className="text-right">Ctrl+`</span>
                  <span className="text-left">Toggle terminal</span>
                  <span className="text-right">Right-click</span>
                  <span className="text-left">Add selection to chat</span>
                </div>
              </div>
            )}
          </div>

          {/* Bottom panel */}
          {panelOpen && (
            <>
              {!bottomMaximized && <ResizeHandle orientation="horizontal" onResize={resizeBottom} />}
              <div
                className={bottomMaximized ? "flex min-h-0 flex-1 flex-col" : "shrink-0"}
                style={bottomMaximized ? undefined : { height: bottomHeight }}
              >
                <div className="flex h-8 shrink-0 items-center border-b border-(--ide-border) bg-(--ide-sidebar) pr-1">
                  {(
                    [
                      { id: "problems" as const, label: "Problems", icon: <IoWarningOutline size={12} /> },
                      { id: "terminal" as const, label: "Terminal", icon: <IoTerminalOutline size={12} /> },
                    ]
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setBottomTab(item.id)}
                      className={`relative flex h-full items-center gap-1.5 px-2.5 text-[11.5px] transition-colors ${
                        bottomTab === item.id
                          ? "text-[var(--ide-text)]"
                          : "text-[var(--ide-text-dim)] hover:text-[var(--ide-text)]"
                      }`}
                    >
                      {item.icon}
                      <span className="uppercase tracking-[0.04em]">{item.label}</span>
                      {item.id === "problems" && markerTotal > 0 && (
                        <span className="rounded-full bg-(--fill-2) px-1.5 text-[9.5px] tabular-nums">
                          {markerTotal}
                        </span>
                      )}
                      {bottomTab === item.id && (
                        <span className="absolute inset-x-2 bottom-0 h-[1.5px] bg-(--ide-accent)" aria-hidden />
                      )}
                    </button>
                  ))}
                  <div className="ml-auto flex items-center gap-0.5">
                    {bottomTab === "terminal" && (
                      <IconButton label="Restart terminal" onClick={() => setTerminalKey((key) => key + 1)}>
                        <IoTerminalOutline size={13} />
                      </IconButton>
                    )}
                    <IconButton
                      label={bottomMaximized ? "Restore panel size" : "Maximize panel"}
                      onClick={() => setBottomMaximized((value) => !value)}
                    >
                      {bottomMaximized ? <IoChevronDownOutline size={13} /> : <IoChevronUpOutline size={13} />}
                    </IconButton>
                    <IconButton
                      label="Close panel"
                      onClick={() => {
                        setBottomVisible(false);
                        setBottomMaximized(false);
                      }}
                    >
                      <span className="text-[14px] leading-none">×</span>
                    </IconButton>
                  </div>
                </div>
                <div className="min-h-0 flex-1 bg-(--ide-editor)">
                  {bottomTab === "terminal" ? (
                    <Suspense fallback={null}>
                      <TerminalPanel key={terminalKey} cwd={workspaceRoot} />
                    </Suspense>
                  ) : (
                    <ProblemsPanel root={workspaceRoot} onOpenFile={openFile} />
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Status bar */}
      <div className="flex h-[22px] shrink-0 items-center gap-3 overflow-hidden bg-[#1f1f1f] px-2 text-[11px] text-[#ffffffcc]">
        {branch && (
          <span className="flex min-w-0 items-center gap-1">
            <IoGitBranchOutline size={12} className="shrink-0" />
            <span className="truncate">{branch}</span>
          </span>
        )}
        <span className="flex shrink-0 items-center gap-2">
          <span className="flex items-center gap-0.5" title="Errors">
            <IoCloseCircleOutline size={11} /> {markers.errors}
          </span>
          <span className="flex items-center gap-0.5" title="Warnings">
            <IoWarningOutline size={11} /> {markers.warnings}
          </span>
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-3">
          {cursor && (
            <span className="tabular-nums">
              Ln {cursor.line}, Col {cursor.column}
            </span>
          )}
          <span>Spaces: 2</span>
          <span>UTF-8</span>
          <span>LF</span>
          {activeTab && <span>{languageLabel(activeTab.path)}</span>}
          <span className="flex items-center gap-1">
            <span
              className={`h-1.5 w-1.5 rounded-full ${native ? "bg-[#89d185]" : "bg-[#8a8a8a]"}`}
            />
            {native ? "Desktop" : "Browser"}
          </span>
        </span>
      </div>
    </div>
  );
}

export default IdeWorkspace;
