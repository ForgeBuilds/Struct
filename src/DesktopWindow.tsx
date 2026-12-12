/*
 * Standalone live-desktop window (?window=desktop).
 *
 * Opened automatically when an agent starts a virtual desktop (or from the
 * Desktop button in the main window). It hosts only the desktop mirror: no
 * chat, no editor, just the Xvfb screen with its cursor.
 */
import VirtualDesktopViewer from "./components/VirtualDesktopViewer";

export default function DesktopWindow() {
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[var(--bg-base)] text-[var(--text-primary)]">
      <VirtualDesktopViewer embedded onClose={() => window.close()} />
    </div>
  );
}
