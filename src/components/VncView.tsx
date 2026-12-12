/*
 * noVNC (RFB over WebSocket) view of a virtual desktop.
 *
 * The desktop is mirrored by x11vnc and proxied to a localhost WebSocket by
 * the Electron main process (see electron/vnc.cjs), so this is a true
 * real-time view of the Xvfb screen. It is view-only: agents keep owning the
 * pointer and keyboard, and the viewer cannot click anything by accident.
 *
 * X11 cursors are not part of the framebuffer, so the remote mouse is drawn as
 * an overlay at the virtual pointer's position (polled from virtual_info and
 * mapped onto the actual canvas rectangle).
 */
import { useEffect, useRef, useState } from "react";
import RFB from "@novnc/novnc";
import { invoke } from "../native";

type VncStatus = "connecting" | "connected" | "disconnected" | "error";

const STATUS_META: Record<VncStatus, { label: string; color: string }> = {
  connecting: { label: "Connecting", color: "var(--warning)" },
  connected: { label: "Live", color: "var(--success)" },
  disconnected: { label: "Disconnected", color: "var(--text-faint)" },
  error: { label: "Connection failed", color: "var(--danger)" },
};

const POINTER_POLL_MS = 450;

export function VncView({
  wsUrl,
  display,
  interactive = false,
}: {
  wsUrl: string;
  display?: string;
  /** When true, pointer/keyboard input is forwarded to the virtual desktop. */
  interactive?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rfbRef = useRef<RFB | null>(null);
  const [status, setStatus] = useState<VncStatus>("connecting");
  const [detail, setDetail] = useState<string>("");
  const [cursor, setCursor] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.innerHTML = "";
    let rfb: RFB | null = null;
    try {
      rfb = new RFB(host, wsUrl, { shared: true });
      rfb.viewOnly = true;
      rfb.scaleViewport = true;
      rfb.resizeSession = false;
      rfb.focusOnClick = false;
      rfb.showDotCursor = false;
      rfb.background = "#000000";
      rfbRef.current = rfb;
    } catch (error) {
      // Defer the state update: the effect body itself must not setState
      // synchronously (react-hooks/set-state-in-effect).
      const message = error instanceof Error ? error.message : String(error);
      window.setTimeout(() => {
        setStatus("error");
        setDetail(message);
      }, 0);
      return;
    }

    const onConnect = () => {
      setStatus("connected");
      setDetail("");
    };
    const onDisconnect = (event: Event) => {
      const clean = (event as Event & { detail?: { clean?: boolean } }).detail?.clean;
      setStatus(clean ? "disconnected" : "error");
    };
    const onSecurity = (event: Event) => {
      setStatus("error");
      const reason = (event as Event & { detail?: { reason?: string } }).detail?.reason;
      setDetail(reason ?? "Security handshake failed");
    };
    rfb.addEventListener("connect", onConnect);
    rfb.addEventListener("disconnect", onDisconnect);
    rfb.addEventListener("securityfailure", onSecurity);

    return () => {
      rfb?.removeEventListener("connect", onConnect);
      rfb?.removeEventListener("disconnect", onDisconnect);
      rfb?.removeEventListener("securityfailure", onSecurity);
      try {
        rfb?.disconnect();
      } catch {
        /* already closed */
      }
      rfbRef.current = null;
      host.innerHTML = "";
    };
  }, [wsUrl]);

  // Take/release control without reconnecting the session.
  useEffect(() => {
    const rfb = rfbRef.current;
    if (!rfb) return;
    rfb.viewOnly = !interactive;
    rfb.focusOnClick = interactive;
    if (interactive) rfb.focus();
  }, [interactive]);

  // Track the virtual pointer and project it onto the rendered canvas.
  useEffect(() => {
    if (!display) return;
    let cancelled = false;
    let timer: number | undefined;
    const tick = async () => {
      try {
        const info = await invoke<{
          pointer?: { x: number; y: number };
          screen?: { width: number; height: number };
        }>("virtual_info", { id: display });
        if (cancelled) return;
        const host = hostRef.current;
        const canvas = host?.querySelector("canvas");
        const pointer = info.pointer;
        if (host && canvas && pointer) {
          const hostRect = host.getBoundingClientRect();
          const canvasRect = canvas.getBoundingClientRect();
          const screen = info.screen ?? { width: canvasRect.width, height: canvasRect.height };
          const width = Math.max(1, screen.width);
          const height = Math.max(1, screen.height);
          setCursor({
            left: canvasRect.left - hostRect.left + (pointer.x / width) * canvasRect.width,
            top: canvasRect.top - hostRect.top + (pointer.y / height) * canvasRect.height,
          });
        }
      } catch {
        /* desktop gone or native bridge unavailable */
      }
      if (!cancelled) timer = window.setTimeout(() => void tick(), POINTER_POLL_MS);
    };
    void tick();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [display]);

  const meta = STATUS_META[status];
  return (
    <div className="flex h-full min-h-0 flex-col bg-black">
      <div className="flex h-5 shrink-0 items-center gap-1.5 px-2 text-[9.5px] text-[var(--text-muted)]">
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: meta.color }} />
        <span>VNC · {meta.label}</span>
        {detail && <span className="truncate text-[var(--text-faint)]">{detail}</span>}
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div ref={hostRef} className="absolute inset-0" data-vnc-host />
        {cursor && (
          <svg
            viewBox="0 0 24 24"
            width="17"
            height="17"
            aria-hidden
            className="pointer-events-none absolute z-10 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]"
            style={{ left: cursor.left, top: cursor.top, transform: "translate(-2px,-1px)" }}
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
      </div>
    </div>
  );
}

export default VncView;
