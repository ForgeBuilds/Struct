import { createRoot } from "react-dom/client";
import "../index.css";
import PreviewShell, { type PreviewEntry } from "./PreviewShell";
import type { ComponentType } from "react";

/**
 * Auto-discovers every `*.preview.tsx` file under src/ and components/ and
 * renders the one named by `?c=`. Add a new preview by dropping a file next
 * to its component — no registry to edit.
 */
const modules = import.meta.glob<{ default: ComponentType }>(
  ["../**/*.preview.tsx", "../../components/**/*.preview.tsx"],
  { eager: true },
);

const previews: PreviewEntry[] = Object.entries(modules)
  .map(([path, module]) => ({
    name: path.split("/").pop()!.replace(/\.preview\.tsx$/, ""),
    path: path.replace(/^(\.\.\/)+/, ""),
    Component: module.default,
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

createRoot(document.getElementById("root")!).render(
  <PreviewShell previews={previews} />,
);
