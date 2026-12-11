/*
 * Thin drag handle shared by the IDE's resizable panels (sidebar, bottom
 * panel, agent dock). Reports deltas in pixels while dragging.
 */
import { useRef } from "react";

export function ResizeHandle({
  orientation,
  onResize,
  className = "",
}: {
  orientation: "vertical" | "horizontal";
  onResize: (delta: number) => void;
  className?: string;
}) {
  const lastRef = useRef(0);
  return (
    <div
      role="separator"
      aria-orientation={orientation === "vertical" ? "vertical" : "horizontal"}
      onPointerDown={(event) => {
        event.preventDefault();
        lastRef.current = orientation === "vertical" ? event.clientX : event.clientY;
        const move = (moveEvent: PointerEvent) => {
          const current = orientation === "vertical" ? moveEvent.clientX : moveEvent.clientY;
          onResize(current - lastRef.current);
          lastRef.current = current;
        };
        const up = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
      }}
      className={`${
        orientation === "vertical"
          ? "w-[3px] shrink-0 cursor-col-resize"
          : "h-[3px] shrink-0 cursor-row-resize"
      } bg-(--border) transition-colors hover:bg-(--accent) ${className}`}
    />
  );
}

export default ResizeHandle;
