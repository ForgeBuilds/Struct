# Struct v1.18.0 — Release Notes

**Release:** v1.18.0
**Range:** `Release_v1.17.0..HEAD` (18 commits)
**Generated:** 2026-12-06T22:51:34.761Z

This file is generated from Git history and changed-file metadata. Run `npm run release:notes -- <version>` to regenerate it.

## Added

- Addition : Agent swarms and Orchestration (`4de2443`)
- Addition : self-contained bridge that the agent can use for more clarity. everything from screenshots, mouse clicks, and other functions. (`af60098`)
- Preview addition of the create your own plugin feature (`93450f7`)
- Add LICENSE file (`43f9b5e`)
- FreeCad plugin addition (`78a1513`)

## Improvements

- FEw ui changes (`44d9250`)
- UI changes inside the daashboard panel (`b99221b`)
- Few ui changes (`732dd38`)

## Fixes

- Addition : X11input.py bugs fixes (`8e50160`)
- FEw ui fixes, Added a qna tool for agents to ask users if they are unsure (`21ef6a1`)
- Few ui changes and hierachy fixes inside the gguf huggingface localmodels feature (`f19d5e1`)
- FIxes : Few ui tweaks inside the settingspanel.tsx and plugins.tsx. and demo build outputs added (`60789a3`)
- Fixes to the freecad plugin (`ab02562`)

## Other changes

- One little thing killing the entire github actions (`a9ebfef`)
- little tweak (`d73e629`)
- . (`0bbf945`)
- Llama.cpp models update (`540cd33`)
- Version bumping (`609bb92`)

## Changed files

- `.gitignore`
- `LICENSE`
- `RELEASE_NOTES_v1.17.0.md`
- `TestProduct.FCStd`
- `TestProduct1.FCStd`
- `components/BrandMark.tsx`
- `components/LocalModels.tsx`
- `components/PromptBar.tsx`
- `components/RateNotification.tsx`
- `components/Tab2.tsx`
- `components/ThinkingIndicator.preview.tsx`
- `components/ThinkingIndicator.tsx`
- `components/UpdateNotification.tsx`
- `components/plugins.tsx`
- `electron/computerUse.cjs`
- `electron/computerUseInput.py`
- `electron/freecad-mcp.cjs`
- `electron/freecad.cjs`
- `electron/llamacpp.cjs`
- `electron/main.cjs`
- `electron/x11Input.py`
- `licenses/freecad-mcp-MIT.txt`
- `package-lock.json`
- `package.json`
- `preview.html`
- `scripts/build-freecad.mjs`
- `scripts/desktop-build.mjs`
- `src/App.tsx`
- `src/agentic.ts`
- `src/assets/images/fd.webp`
- `src/brandIcons.ts`
- `src/components/AccountSection.tsx`
- `src/components/AgenticActivity.tsx`
- `src/components/Markdown.tsx`
- `src/components/SettingsPanel.tsx`
- `src/freecad.ts`
- `src/lib/ratePrompt.ts`
- `src/locales/en.json`
- `src/modelCatalog.ts`
- `src/preview/PreviewShell.tsx`
- `src/preview/README.md`
- `src/preview/main.tsx`
- `src/providers.ts`
- `src/store.ts`
- `src/swarm.ts`
- `src/types.ts`
- `src/utils/QNA.preview.tsx`
- `src/utils/QNA.tsx`

## Diff summary

```text
.gitignore                               |    6 +
 LICENSE                                  |  190 +---
 RELEASE_NOTES_v1.17.0.md                 |  199 +++++
 TestProduct.FCStd                        |  Bin 0 -> 4337 bytes
 TestProduct1.FCStd                       |  Bin 0 -> 8505 bytes
 components/BrandMark.tsx                 |   77 ++
 components/LocalModels.tsx               | 1384 +++++++++++++++---------------
 components/PromptBar.tsx                 |   11 +-
 components/RateNotification.tsx          |   78 ++
 components/Tab2.tsx                      |   21 +-
 components/ThinkingIndicator.preview.tsx |   71 ++
 components/ThinkingIndicator.tsx         |  283 +++++-
 components/UpdateNotification.tsx        |    2 +-
 components/plugins.tsx                   |  228 ++++-
 electron/computerUse.cjs                 | 1266 +++++++++++++++++++++++++++
 electron/computerUseInput.py             |  287 +++++++
 electron/freecad-mcp.cjs                 |  586 +++++++++++++
 electron/freecad.cjs                     |  344 ++++++++
 electron/llamacpp.cjs                    |  124 ++-
 electron/main.cjs                        |   11 +
 electron/x11Input.py                     |  641 ++++++++++++++
 licenses/freecad-mcp-MIT.txt             |   21 +
 package-lock.json                        |  148 +++-
 package.json                             |   40 +-
 preview.html                             |   12 +
 scripts/build-freecad.mjs                |   96 +++
 scripts/desktop-build.mjs                |   11 +
 src/App.tsx                              |  293 ++++++-
 src/agentic.ts                           |  597 ++++++++++++-
 src/assets/images/fd.webp                |  Bin 0 -> 8358 bytes
 src/brandIcons.ts                        |   66 ++
 src/components/AccountSection.tsx        |    2 +-
 src/components/AgenticActivity.tsx       |  132 ++-
 src/components/Markdown.tsx              |   11 +-
 src/components/SettingsPanel.tsx         |  161 ++--
 src/freecad.ts                           |  117 +++
 src/lib/ratePrompt.ts                    |  105 +++
 src/locales/en.json                      |   82 +-
 src/modelCatalog.ts                      |  395 +++++++++
 src/preview/PreviewShell.tsx             |   94 ++
 src/preview/README.md                    |   42 +
 src/preview/main.tsx                     |   26 +
 src/providers.ts                         |  139 ++-
 src/store.ts                             |   21 +-
 src/swarm.ts                             |  654 ++++++++++++++
 src/types.ts                             |    4 +
 src/utils/QNA.preview.tsx                |   92 ++
 src/utils/QNA.tsx                        |  235 +++++
 48 files changed, 8278 insertions(+), 1127 deletions(-)
 create mode 100644 RELEASE_NOTES_v1.17.0.md
 create mode 100644 TestProduct.FCStd
 create mode 100644 TestProduct1.FCStd
 create mode 100644 components/BrandMark.tsx
 create mode 100644 components/RateNotification.tsx
 create mode 100644 components/ThinkingIndicator.preview.tsx
 create mode 100644 electron/computerUse.cjs
 create mode 100644 electron/computerUseInput.py
 create mode 100644 electron/freecad-mcp.cjs
 create mode 100644 electron/freecad.cjs
 create mode 100644 electron/x11Input.py
 create mode 100644 licenses/freecad-mcp-MIT.txt
 create mode 100644 preview.html
 create mode 100644 scripts/build-freecad.mjs
 create mode 100644 src/assets/images/fd.webp
 create mode 100644 src/brandIcons.ts
 create mode 100644 src/freecad.ts
 create mode 100644 src/lib/ratePrompt.ts
 create mode 100644 src/modelCatalog.ts
 create mode 100644 src/preview/PreviewShell.tsx
 create mode 100644 src/preview/README.md
 create mode 100644 src/preview/main.tsx
 create mode 100644 src/swarm.ts
 create mode 100644 src/utils/QNA.preview.tsx
 create mode 100644 src/utils/QNA.tsx
```

## Uncommitted changes in this build

These files are edited in the working tree, so they are part of the bundled
binaries even though they are outside the commit range above. Commit them
before tagging the release so the tag matches the shipped build:

- `M` `components/ThinkingIndicator.tsx`
- `M` `package-lock.json`
- `M` `package.json`
- `M` `src/components/SettingsPanel.tsx`

Tracked working-tree diff:

```text
components/ThinkingIndicator.tsx | 283 +++++++++++++++++++++++++++++++++++----
 package-lock.json                |  27 ++--
 package.json                     |   4 +-
 src/components/SettingsPanel.tsx |   4 +-
 4 files changed, 274 insertions(+), 44 deletions(-)
```

