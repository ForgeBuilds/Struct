import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Tests are separate from the app build: `npm run build` never runs them.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
    include: ["test/**/*.test.{ts,tsx}"],
  },
});
