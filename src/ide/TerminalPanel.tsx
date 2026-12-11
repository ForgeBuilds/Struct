/*
 * Bottom-panel terminal, VS Code-style: xterm.js renders the PTY that the
 * Electron main process spawns (`terminal_create`), streaming output back
 * over `neo:terminal-data`. Keystrokes go straight to the shell, so colours,
 * line editing and history all behave like a real terminal.
 */
import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { invoke, isNativeRuntime, listen } from "../native";

const MONO =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

// VS Code Dark+ terminal palette.
const THEME = {
  background: "#1e1e1e",
  foreground: "#cccccc",
  cursor: "#aeafad",
  cursorAccent: "#1e1e1e",
  selectionBackground: "#264f78",
  black: "#000000",
  red: "#cd3131",
  green: "#0dbc79",
  yellow: "#e5e510",
  blue: "#2472c8",
  magenta: "#bc3fbc",
  cyan: "#11a8cd",
  white: "#e5e5e5",
  brightBlack: "#666666",
  brightRed: "#f14c4c",
  brightGreen: "#23d18b",
  brightYellow: "#f5f543",
  brightBlue: "#3b8eea",
  brightMagenta: "#d670d6",
  brightCyan: "#29b8db",
  brightWhite: "#e5e5e5",
};

export interface TerminalPanelProps {
  cwd: string | null;
}

export function TerminalPanel({ cwd }: TerminalPanelProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const native = isNativeRuntime();

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !native) return;

    const term = new Terminal({
      theme: THEME,
      fontSize: 12,
      fontFamily: MONO,
      lineHeight: 1.25,
      cursorBlink: true,
      cursorStyle: "bar",
      scrollback: 5000,
      allowProposedApi: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    try {
      fit.fit();
    } catch {
      /* host not laid out yet — the ResizeObserver fits it */
    }

    let id: number | null = null;
    let disposed = false;
    let disposeData: (() => void) | null = null;
    let disposeExit: (() => void) | null = null;

    void (async () => {
      try {
        const created = await invoke<number>("terminal_create", {
          cwd: cwd || undefined,
          cols: term.cols,
          rows: term.rows,
        });
        if (disposed) {
          void invoke("terminal_kill", { id: created }).catch(() => undefined);
          return;
        }
        id = created;
        term.onData((data) => {
          void invoke("terminal_write", { id: created, data }).catch(() => undefined);
        });
      } catch (error) {
        term.write(
          `\x1b[31mFailed to start terminal: ${error instanceof Error ? error.message : String(error)}\x1b[0m\r\n`,
        );
      }
    })();

    void listen<{ id: number; data: string }>("neo:terminal-data", (event) => {
      if (event.payload.id === id) term.write(event.payload.data);
    }).then((dispose) => {
      disposeData = dispose;
    });
    void listen<{ id: number; exitCode: number | null }>("neo:terminal-exit", (event) => {
      if (event.payload.id === id) {
        term.write(
          `\r\n\x1b[90m[process exited${event.payload.exitCode == null ? "" : ` with code ${event.payload.exitCode}`}]\x1b[0m\r\n`,
        );
      }
    }).then((dispose) => {
      disposeExit = dispose;
    });

    const observer = new ResizeObserver(() => {
      try {
        fit.fit();
      } catch {
        /* ignore transient zero-size layouts */
      }
      if (id !== null) {
        void invoke("terminal_resize", { id, cols: term.cols, rows: term.rows }).catch(() => undefined);
      }
    });
    observer.observe(host);
    term.focus();

    return () => {
      disposed = true;
      observer.disconnect();
      disposeData?.();
      disposeExit?.();
      if (id !== null) void invoke("terminal_kill", { id }).catch(() => undefined);
      term.dispose();
    };
  }, [cwd, native]);

  if (!native) {
    return (
      <p className="p-3 text-[11.5px] leading-4 text-[var(--text-muted)]">
        The terminal runs in the Struct desktop app.
      </p>
    );
  }

  return <div ref={hostRef} className="h-full w-full bg-[#1e1e1e] px-2 py-1" />;
}

export default TerminalPanel;
