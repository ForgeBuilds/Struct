import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'

/**
 * Standalone config for the benchmark GUI (`npm run bench:ui`).
 *
 * Mirrors vite.config.ts (same plugins/port conventions) but pins its own
 * port and rewrites `/` to `/benchmark.html` — otherwise the root URL serves
 * the main Struct app (index.html), which is confusing when the benchmark
 * server is the one running. Only used by bench:ui; the Electron/main dev
 * servers keep using vite.config.ts untouched.
 */
export default defineConfig({
  base: './',
  envDir: '.',
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    {
      name: 'benchmark-root-rewrite',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url === '/') req.url = '/benchmark.html'
          next()
        })
      },
    },
  ],
  clearScreen: false,
  server: {
    port: 5174,
    strictPort: true,
    open: '/benchmark.html',
  },
})
