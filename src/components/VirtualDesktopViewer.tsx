/*
 * Live view of a swarm agent's virtual desktop (Xvfb + XTEST).
 *
 * The desktop itself is headless by design, so this panel polls the native
 * `virtual_frame` bridge a few times a second and paints the frames with a
 * cursor overlay at the virtual pointer's position. Clicking the frame moves
 * that pointer; watching never touches the user's real screen.
 */
import { useEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import {
  IoClose,
  IoDesktopOutline,
  IoPause,
  IoPlay,
  IoPlayOutline,
  IoStopOutline,
} from "react-icons/io5";
import { invoke, listen } from "../native";
import VncView from "./VncView";

interface DesktopInfo {
  id: string;
  width: number;
  height: number;
  pointer?: { x: number; y: number };
  apps?: number;
  windowManager?: string | null;
}

interface Frame {
  display: string;
  width: number;
  height: number;
  dataUrl: string;
  pointer?: { x: number; y: number };
  desktop: { width: number; height: number };
  apps: number;
  capturedAt: number;
}

const FRAME_INTERVAL_MS = 650;
const IDLE_INTERVAL_MS = 1200;

export function VirtualDesktopViewer({
  onClose,
  embedded = false,
}: {
  onClose: () => void;
  /** Fill the main view (tab layout) instead of floating bottom-right. */
  embedded?: boolean;
}) {
  const [desktops, setDesktops] = useState<DesktopInfo[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vnc, setVnc] = useState<{ wsUrl: string; display: string } | null>(null);
  const [vncBusy, setVncBusy] = useState(false);
  const [vncError, setVncError] = useState<string | null>(null);
  /** When true, clicks/keys in the VNC mirror are forwarded to the desktop. */
  const [control, setControl] = useState(false);
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [launchValue, setLaunchValue] = useState("");
  const [launchError, setLaunchError] = useState<string | null>(null);
  const selectedRef = useRef<string | null>(null);
  const pausedRef = useRef(false);
  const vncRef = useRef<{ wsUrl: string; display: string } | null>(null);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    vncRef.current = vnc;
  }, [vnc]);

  // Tear the mirror down when the viewer closes.
  useEffect(
    () => () => {
      const current = vncRef.current;
      if (current) void invoke("vnc_stop", { id: current.display }).catch(() => undefined);
    },
    [],
  );

  // The Electron window tells us which desktop to watch when one starts.
  useEffect(() => {
    let dispose: (() => void) | null = null;
    void listen<{ id: string }>("desktop:focus", (event) => {
      const id = event.payload?.id;
      if (!id) return;
      selectedRef.current = id;
      setSelected(id);
      setFrame(null);
    }).then((fn) => {
      dispose = fn;
    });
    return () => dispose?.();
  }, []);

  // Poll loop: list desktops, capture the selected one, repeat. Every state
  // update happens after an await, so this stays a plain async callback.
  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const tick = async () => {
      if (cancelled) return;
      // The VNC mirror owns the desktop while it is live.
      if (vncRef.current) {
        if (!cancelled) timer = window.setTimeout(() => void tick(), IDLE_INTERVAL_MS);
        return;
      }
      if (!pausedRef.current) {
        try {
          const listing = await invoke<{ desktops: DesktopInfo[] }>("virtual_list");
          if (cancelled) return;
          setDesktops(listing.desktops);
          const target =
            selectedRef.current && listing.desktops.some((d) => d.id === selectedRef.current)
              ? selectedRef.current
              : listing.desktops[0]?.id ?? null;
          if (target !== selectedRef.current) {
            selectedRef.current = target;
            setSelected(target);
          }
          if (target) {
            const shot = await invoke<Frame>("virtual_frame", { id: target, maxWidth: 960 });
            if (cancelled || pausedRef.current) return;
            setFrame(shot);
            setError(null);
          } else {
            setFrame(null);
            setError(null);
          }
        } catch (e) {
          if (!cancelled) setError(e instanceof Error ? e.message : String(e));
        }
      }
      if (!cancelled) {
        timer = window.setTimeout(
          () => void tick(),
          pausedRef.current ? IDLE_INTERVAL_MS : FRAME_INTERVAL_MS,
        );
      }
    };
    void tick();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  const pickDesktop = (id: string) => {
    if (vncRef.current) {
      void invoke("vnc_stop", { id: vncRef.current.display }).catch(() => undefined);
      vncRef.current = null;
      setVnc(null);
      setControl(false);
    }
    selectedRef.current = id;
    setSelected(id);
    setFrame(null);
  };

  /** Upgrade the snapshot view to a real-time noVNC mirror. */
  const goLive = async () => {
    if (!selectedRef.current) return;
    setVncBusy(true);
    setVncError(null);
    try {
      const result = await invoke<{ wsUrl: string; display: string }>("vnc_start", {
        id: selectedRef.current,
      });
      setVnc(result);
    } catch (e) {
      setVncError(e instanceof Error ? e.message : String(e));
    } finally {
      setVncBusy(false);
    }
  };

  const stopLive = async () => {
    const current = vncRef.current;
    vncRef.current = null;
    setVnc(null);
    setControl(false);
    if (current) await invoke("vnc_stop", { id: current.display }).catch(() => undefined);
  };

  /** Launch an app on the virtual desktop (the agent may have failed to). */
  const launchApp = async () => {
    const app = launchValue.trim();
    if (!app || !selectedRef.current) return;
    setLaunchError(null);
    try {
      await invoke("virtual_open_app", { id: selectedRef.current, app });
      setLaunchValue("");
      setLauncherOpen(false);
    } catch (e) {
      setLaunchError(e instanceof Error ? e.message : String(e));
    }
  };

  /** Click the frame to park the virtual pointer there (viewer never clicks). */
  const onFrameClick = (event: ReactMouseEvent<HTMLImageElement>) => {
    if (!frame || !selectedRef.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.round(((event.clientX - rect.left) / rect.width) * frame.desktop.width);
    const y = Math.round(((event.clientY - rect.top) / rect.height) * frame.desktop.height);
    void invoke("virtual_move", { id: selectedRef.current, x, y }).catch(() => undefined);
  };

  const pointer = frame?.pointer;
  const pointerLeft = pointer && frame ? (pointer.x / Math.max(1, frame.desktop.width)) * 100 : 0;
  const pointerTop = pointer && frame ? (pointer.y / Math.max(1, frame.desktop.height)) * 100 : 0;

  return (
    <section
      aria-label="Live virtual desktop"
      className={
        embedded
          ? "flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--bg-base)]"
          : "fixed bottom-4 right-4 z-[90] flex w-[min(560px,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-(--border-strong) bg-[var(--bg-elevated)] shadow-[0_24px_70px_rgba(0,0,0,0.6)]"
      }
    >
      <header className="flex h-8 shrink-0 items-center gap-2 border-b border-(--border) bg-[var(--bg-panel)] px-2.5">
        <IoDesktopOutline size={13} className="text-[var(--text-muted)]" />
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
          Live desktop
        </span>
        {selected && (
          <span className="rounded bg-(--fill-1) px-1 text-[9.5px] tabular-nums text-[var(--text-faint)]">
            {selected}
          </span>
        )}
        {frame && (
          <span className="text-[10px] text-[var(--text-faint)]">
            {frame.desktop.width}×{frame.desktop.height}
          </span>
        )}
        <span className="ml-auto flex items-center gap-0.5">
          <button
            type="button"
            title="Launch an app on this desktop"
            aria-label="Launch app"
            onClick={() => setLauncherOpen((value) => !value)}
            className={`rounded px-1.5 py-1 text-[9.5px] font-semibold uppercase tracking-wide transition-colors ${
              launcherOpen
                ? "bg-(--fill-2) text-[var(--text-primary)]"
                : "text-[var(--text-muted)] hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
            }`}
          >
            + App
          </button>
          {vnc && (
            <button
              type="button"
              title={
                control
                  ? "Release control (clicks go back to viewing only)"
                  : "Take control: click and type in the desktop"
              }
              aria-label="Toggle control of the desktop"
              aria-pressed={control}
              onClick={() => setControl((value) => !value)}
              className={`rounded px-1.5 py-1 text-[9.5px] font-semibold uppercase tracking-wide transition-colors ${
                control
                  ? "bg-[#04395e] text-white"
                  : "text-[var(--text-muted)] hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
              }`}
            >
              Control
            </button>
          )}
          <button
            type="button"
            title={paused ? "Resume live view" : "Pause live view"}
            aria-label={paused ? "Resume live view" : "Pause live view"}
            onClick={() => setPaused((value) => !value)}
            className="rounded p-1 text-[var(--text-muted)] transition-colors hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
          >
            {paused ? <IoPlay size={12} /> : <IoPause size={12} />}
          </button>
          <button
            type="button"
            title="Close live view"
            aria-label="Close live view"
            onClick={onClose}
            className="rounded p-1 text-[var(--text-muted)] transition-colors hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
          >
            <IoClose size={13} />
          </button>
        </span>
      </header>

      {launcherOpen && (
        <div className="flex shrink-0 items-center gap-1.5 border-b border-(--border) bg-[var(--bg-panel)] px-2.5 py-1.5">
          <input
            autoFocus
            value={launchValue}
            onChange={(event) => setLaunchValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void launchApp();
              if (event.key === "Escape") setLauncherOpen(false);
            }}
            placeholder="App to launch on the desktop (e.g. xterm, firefox)…"
            aria-label="App to launch"
            className="min-w-0 flex-1 rounded border border-(--border) bg-(--fill-1) px-2 py-1 text-[11.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
          />
          <button
            type="button"
            onClick={() => void launchApp()}
            className="rounded bg-(--fill-2) px-2 py-1 text-[10.5px] text-[var(--text-primary)] transition-colors hover:bg-(--fill-3)"
          >
            Launch
          </button>
        </div>
      )}
      {launchError && (
        <p className="shrink-0 border-b border-(--border) bg-[var(--bg-panel)] px-2.5 py-1 text-[10.5px] leading-4 text-[var(--danger)]">
          {launchError}
        </p>
      )}

      {desktops.length > 1 && (
        <div className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-(--border) px-1.5 py-1">
          {desktops.map((desktop) => (
            <button
              key={desktop.id}
              type="button"
              onClick={() => pickDesktop(desktop.id)}
              className={`rounded px-1.5 py-0.5 text-[10px] tabular-nums transition-colors ${
                selected === desktop.id
                  ? "bg-(--fill-2) text-[var(--text-primary)]"
                  : "text-[var(--text-muted)] hover:bg-(--fill-1)"
              }`}
            >
              {desktop.id}
            </button>
          ))}
        </div>
      )}

      <div
        className={`relative flex min-h-0 flex-1 items-center justify-center bg-black/60 ${
          embedded ? "p-3" : "min-h-[140px] p-1.5"
        }`}
      >
        {vnc ? (
          <div
            className={`w-full overflow-hidden rounded border border-(--border) ${
              embedded ? "h-full min-h-[320px]" : "h-[min(46vh,360px)]"
            }`}
          >
            <VncView wsUrl={vnc.wsUrl} display={vnc.display} interactive={control} />
          </div>
        ) : frame ? (
          <div className="relative inline-block max-w-full">
            <img
              src={frame.dataUrl}
              alt={`Virtual desktop ${frame.display}`}
              onClick={onFrameClick}
              draggable={false}
              title="Click to move the virtual pointer"
              className={`block w-full cursor-crosshair select-none object-contain ${
                embedded ? "max-h-[62vh]" : "max-h-[52vh]"
              }`}
            />
            {pointer && (
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                aria-hidden
                className="pointer-events-none absolute drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]"
                style={{
                  left: `${pointerLeft}%`,
                  top: `${pointerTop}%`,
                  transform: "translate(-2px,-1px)",
                }}
              >
                <path
                  d="M5 3 L5 19.5 L9.3 15.8 L11.8 21.5 L14.4 20.3 L12 14.8 L17.6 14.2 Z"
                  fill="#ffffff"
                  stroke="#000000"
                  strokeWidth="1.3"
                  strokeLinejoin="round"
                />
              </svg>
            )}
            {frame.apps === 0 && (
              <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
                <span className="rounded-md bg-black/75 px-2 py-0.5 text-[10px] text-[#cccccc]">
                  No apps open on this desktop yet
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="px-5 py-8 text-center text-[11.5px] leading-5 text-[var(--text-muted)]">
            {error
              ? error.includes("outside Electron")
                ? "The live desktop runs in the Struct desktop app."
                : error
              : desktops.length === 0
                ? "No virtual desktop is running. Swarm agents start one automatically when they need a screen."
                : "Starting live view…"}
          </div>
        )}
      </div>

      {vncError && (
        <div className="max-h-20 shrink-0 overflow-y-auto border-t border-(--border) bg-[var(--bg-panel)] px-2.5 py-1 text-[10px] leading-4 whitespace-pre-wrap text-[var(--danger)]">
          {vncError}
        </div>
      )}

      <footer className="flex h-6 shrink-0 items-center gap-2 border-t border-(--border) bg-[var(--bg-panel)] px-2.5 text-[10px] text-[var(--text-faint)]">
        <span className="flex items-center gap-1">
          <span
            className={`h-1.5 w-1.5 rounded-full ${paused && !vnc ? "bg-[var(--warning)]" : "bg-[var(--success)]"}`}
          />
          {vnc ? "VNC" : paused ? "Paused" : "Live"}
        </span>
        {vnc ? (
          <span>real-time mirror · view only</span>
        ) : (
          <>
            {frame && pointer && (
              <span className="tabular-nums">
                pointer {pointer.x}, {pointer.y}
              </span>
            )}
            {frame && (
              <span>
                {frame.apps} app{frame.apps === 1 ? "" : "s"}
              </span>
            )}
          </>
        )}
        <button
          type="button"
          onClick={() => void (vnc ? stopLive() : goLive())}
          disabled={vncBusy || (!selected && !vnc)}
          className="flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:bg-(--fill-1) hover:text-[var(--text-secondary)] disabled:opacity-40"
        >
          {vnc ? <IoStopOutline size={10} /> : <IoPlayOutline size={10} />}
          {vnc ? "Stop live" : vncBusy ? "Starting…" : "Go live"}
        </button>
        <span className="ml-auto">
          {vnc
            ? "x11vnc · ws proxy"
            : `${desktops.find((d) => d.id === selected)?.windowManager ?? "no window manager"} · click to move pointer`}
        </span>
      </footer>
    </section>
  );
}

export default VirtualDesktopViewer;
