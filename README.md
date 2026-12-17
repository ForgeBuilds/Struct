<div align="center">

<img src="src/assets/images/icon.png" alt="Struct" width="96" />

# Struct

**A fast, local-first AI coding agent — in a single native window.**

Struct is a desktop chat interface for AI coding agents. It brings its own agent loop,
a workspace-aware tool set, local model support, and an encrypted key store — all in
one lightweight Electron app. No IDE, no bloat: just you and the model.

[Download](https://forgebuilds.github.io/ForgeHQ/downloads) ·
[Documentation](https://forgebuilds.github.io/ForgeHQ/documentation) ·
[Report an issue](https://github.com/ForgeBuilds/Struct/issues)
<!-- <video width="640" height="360" controls >
  <source src="src/assets/Recording_11_17_2026_4_44_06_PM.mp4" type="video/mp4">
</video>
</div>


<div align="center">
<img src="src/assets/showcase.gif" style="display:block; border-radius:12px; width:100%; max-width:900px;" />
</div> -->


## What is Struct?

Struct is a standalone desktop chat app for talking to frontier and local AI models with
real tools. Point it at a folder or tell it about one and it reads, searches, edits, and runs commands in
that workspace — with a full tool-call activity feed and per-action approval so you
always see what the agent is doing.

Everything runs on your machine. Your API keys are encrypted in your own account and
never shipped with the app; local models (Ollama) never leave your device at all.

## Highlights

- **Agentic chat** — a built-in tool loop lets the model read files, search a codebase,
  write and edit files, run shell commands, inspect Git state, and search the web to
  complete multi-step tasks. Every tool call is shown as a live activity row, and
  destructive actions wait for your approval.
- **Any provider** — OpenAI, Anthropic, Google, Groq, Mistral, xAI, OpenRouter, DeepSeek,
  Ollama (local), and any OpenAI-compatible endpoint. Switch models right from the composer.
- **Local models** — manage Ollama models or search Hugging Face for GGUFs, check
  hardware fit, download with progress, and run them through the managed llama.cpp
  server. A system scan also finds models you already have (Ollama store, LM Studio,
  Hugging Face cache, Downloads/Models folders) and loads them in place. Local
  inference stays on your device.
- **Media editor** — a built-in image and video editor (the Media view): adjustments,
  presets, crop, brush, text layers, shapes, mosaic redaction, borders, frames,
  before/after compare, and AI edits for images; video playback, filmstrip, trim,
  effects (denoise, stabilize, deinterlace, boomerang, loop), captions, audio tools
  and MP4/GIF/MP3/WAV exports. You edit by hand; a vision-capable agent edits the
  same canvas through shared tools and verifies with rendered snapshots.
- **Media generation** — the agent can generate images and videos from text with
  whichever backend is connected (Higgsfield, OpenAI image/Sora, Google Gemini image
  models, OpenRouter image models) and immediately keep editing the result.
- **In-app browser preview** — open websites and local development servers in browser
  tabs inside Struct, either from the Browser view or by asking the agent to preview a URL.
- **MCP support** — connect Model Context Protocol servers over `http` or `stdio` and
  their tools become available to the agent alongside the built-ins.
- **Agent swarms & virtual desktops** — `spawn_agents` runs independent sub-agents in
  parallel; with `desktop="virtual"` each gets its own isolated Xvfb desktop (pointer,
  window manager, apps) so their GUI actions never collide. The live viewer (VNC)
  opens in its own window only when you ask for it or the agent explicitly shows it.
- **Plugins** — Gmail, Spotify, Google Calendar, GitHub, FreeCAD and Higgsfield
  (image/video generation API) connect in Settings → PlugIns and sync with your account.
- **Workspace context** — open a folder and Struct builds a project map and injects relevant
  files/pins into the prompt automatically. Pin any file to keep it in every turn.
- **Chat history** — conversations are saved locally and synced to your account when
  signed in, so your history follows you across devices.
- **Command palette** — `Ctrl+P` to jump to any command or file.
- **Secure by default** — BYOK keys are encrypted in your account, never persisted in
  plaintext on disk.

## Built-in agent tools

| Category | Tools |
| --- | --- |
| Files | `read_file`, `read_file_range`, `write_file`, `append_file`, `replace_in_file`, `edit_file_lines`, `rename`, `copy_file`, `delete_file`, `list_dir`, `create_dir`, `delete_dir`, `file_info` |
| Search | `search_files`, `analyze_project_structure` |
| Shell | `run_command`, `env_info` |
| Git | `git_status`, `git_diff`, `git_commit` |
| Web | `web_search`, `web_fetch`, `http_request` |
| Desktop | `computer_info`, `computer_screenshot`, `computer_move`, `computer_click`, `computer_scroll`, `computer_type`, `computer_key`, `computer_open_app`, `desktop_show_viewer` |
| Media | `media_editor_open`, `media_editor_snapshot`, `media_editor_apply`, `media_ai_edit`, `media_generate`, `media_probe`, `media_frame`, `media_trim`, `media_convert`, `higgsfield_generate_image`, `higgsfield_generate_video`, `higgsfield_job_status` |
| Swarms | `spawn_agents` (optionally with per-agent virtual desktops) |
| Plugins | `gmail_*`, `spotify_*`, `github_*` (when connected) |
| MCP | `mcp_<server>_<tool>` (any connected server's tools) |

For website previews, agents can start a development server with `run_command`'s
`background: true` option, then open its localhost URL in the in-app browser.

Provider presets include OpenAI, OpenRouter, Groq, NVIDIA NIM, DeepSeek, Mistral,
Together AI, Fireworks AI, Cerebras, Perplexity, xAI, DeepInfra, SambaNova,
Anthropic, Google Gemini, Ollama, llama.cpp, and FreeLLMAPI. The router is bundled
in the Struct desktop app. In AI settings, choose FreeLLMAPI, open its setup
dashboard, add your own upstream provider keys, then copy its unified API key
into Struct. Routing and failover use only the providers you configured, and
their quotas and availability vary. Other OpenAI-compatible services can use
the Custom provider with their API base URL, model ID, and key.

FreeLLMAPI is MIT-licensed software by Tashfeen Ahmed. Its license is included
at [`licenses/freellmapi-MIT.txt`](licenses/freellmapi-MIT.txt).
Its source is downloaded from the pinned
[upstream commit `2ce0f4f`](https://github.com/tashfeenahmed/freellmapi/tree/2ce0f4fefce75bfe133a23f5a34d5fd2e6f707d4)
only during builds, so the upstream repository does not appear in Struct's
source control.

## Tech stack

- **Electron** — the desktop shell, with a native OS window frame (system minimize /
  maximize / close — no custom titlebar).
- **Vite + React + TypeScript** — the renderer.
- **electron-builder** — packaging into macOS (dmg), Windows (nsis), and Linux (AppImage).
- **Supabase** — optional account, encrypted BYOK key storage, and cross-device chat sync.

## Getting started

### Prerequisites

- [Node.js](https://nodejs.org/) 20 or newer

### Run in development

```bash
npm install

# Browser dev server (Vite)
npm run dev

# Full Electron app with hot reload
npm run dev:electron
```

### Build

```bash
# Type-check + build the renderer
npm run build

# Package the desktop app (installers for the current OS)
npm run build:desktop
```

Linux desktop builds support AppImage, deb, and rpm packages. macOS produces
DMG installers, and Windows produces NSIS `.exe` installers. FreeLLMAPI's
compiled router and MIT license are included in each desktop package.

## Project layout

```
electron/      Electron main + preload (native frame, IPC, updater)
src/           React renderer: chat UI, agent loop, tools, storage, MCP
components/    Shared UI (TopMenu, PromptBar, chat history, panels)
scripts/       Dev + packaging scripts (electron-dev, desktop-build, release notes)
```

## Security

- Provider API keys are resolved at runtime from your encrypted account store (BYOK) and
  are never written to disk in plaintext or bundled into the app.
- Local (Ollama) requests stay entirely on your machine.
- Destructive tool calls require explicit approval unless you enable auto-approve.

## License

Released under the [MIT](LICENSE). See the website for end-user terms.
