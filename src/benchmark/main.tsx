import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import BenchmarkApp from "./BenchmarkApp";

// Standalone benchmark GUI (benchmark.html) — deliberately separate from the
// main app entry so it never ships in the Electron bundle.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BenchmarkApp />
  </StrictMode>,
);
