# Neo v1.21.0 — Release Notes

**Release:** v1.21.0
**Range:** `Release_v1.17.0..HEAD` (52 commits)
**Generated:** 2026-12-24T02:50:53.905Z

This file is generated from Git history and changed-file metadata. Run `npm run release:notes -- <version>` to regenerate it.

## Added

- Addition : More automated checks (`ad170fc`)
- Addition : Added MessageQueues/Seperate background selector for the textinput in the main chat interface (`6caf134`)
- Addition : Token and request calling compaction ( basically as efficient as we can get with token and request conservation) benchmarks show a 50% drop in usage cost from previous versions of struct (`ddff9d6`)
- Additions : Test.ts and Test.tsx files will be used to test out components or functions before deployment, Functions added for / and @ in the promptbar (`54cf2e9`)
- Ui Additions and a few more tools added (`db0e2c5`)
- Changes : OLLAMA runtime uses less vram and that can be changed by changing the ctx window size in the ai providers section (`32ca221`)
- Changes : Addition of a more dynamic background color selection without obscuring any other colors for things such as the texts, buttons and such (`d93fd0b`)
- Changes : SettingsPanel UI revisions and more features added for a better control and customization (`78a9ff2`)
- Changes : A better and more organized hierarchial navbar inside the media editor/ seperate Agent dock added (`6ce8e38`)
- Changes : Users can now add their own api keys from image or video models instead of having to rely on higgsfield apis/Few ui changes inside the media editor (`7b6f209`)
- Mediaeditor inside for agentic workflows regarding video and image generations (`e10e6cc`)
- Chanes : UI changes inside the VNC viewer/Fallback code added for screenshots for agent swarm code( if an agent cant process images it will refuse to screenshot which prevents premature task end) (`18d529f`)
- Auto installs ollamaruntimes in workstations that dont have it for instant localmodel usage (`72fae8c`)
- Addition : Agent swarms and Orchestration (`4de2443`)
- Addition : self-contained bridge that the agent can use for more clarity. everything from screenshots, mouse clicks, and other functions. (`af60098`)
- Preview addition of the create your own plugin feature (`93450f7`)
- Add LICENSE file (`43f9b5e`)
- FreeCad plugin addition (`78a1513`)

## Improvements

- Changes and deletions : Seasonal themes depercated (`8534977`)
- UI revisions inside the plugins section (`36c9599`)
- Monaco editor as the New Inbuilt IDE (`f5dc0db`)
- FEw ui changes (`44d9250`)
- UI changes inside the daashboard panel (`b99221b`)
- Few ui changes (`732dd38`)

## Fixes

- Addition/CHanges : Addition of more fallback functions in the main processess since we had a huge bug in the windows and macos versions (`a2f4c9b`)
- Debugs : Idle ram usage hopefully lowered down for slower devices (`8cc6234`)
- Debugs : Es lint errors stashed and removed (`48eee19`)
- Changes : FIxes to the add_files and the transcribing animation inside the ai-prompt-composer.tsx. THe texts inside the animations tended to spill out the pills (`044423a`)
- Additions and fixes into agent swarms, subagents, VNC viewer for users to see agent swarm activities (`822c8af`)
- Few ui changes and  agentic activity indicator hierarchy fixes (`ba27a24`)
- Voice transcribing added/Ui fixes inside the brandmarks for each provider (`e48d4e8`)
- Few ai fixes and an addition of a more informative ctx window (`9bd2a96`)
- UI fixes and addition of a new icon under every chat based on each provider (`e3ab452`)
- Fixes to the auto updater download module (`de8f95c`)
- Few ui fixes (`daa4939`)
- Addition : X11input.py bugs fixes (`8e50160`)
- FEw ui fixes, Added a qna tool for agents to ask users if they are unsure (`21ef6a1`)
- Few ui changes and hierachy fixes inside the gguf huggingface localmodels feature (`f19d5e1`)
- FIxes : Few ui tweaks inside the settingspanel.tsx and plugins.tsx. and demo build outputs added (`60789a3`)
- Fixes to the freecad plugin (`ab02562`)

## Documentation & maintenance

- Update license section for end-user terms reference (`b490945`)
- Remove End User License Agreement (EULA) content (`d2ef20a`)
- Update license information from Struct to MIT (`5af86d7`)
- Comment out video element in README (`d563e17`)

## Other changes

- Changes : commented small undefined things (`7aeb275`)
- IDE SCRAP (`163b404`)
- Changes to the css inside the pills and the model choosing card in the promptbar (`b55e17a`)
- One little thing killing the entire github actions (`a9ebfef`)
- little tweak (`d73e629`)
- . (`0bbf945`)
- Llama.cpp models update (`540cd33`)
- Version bumping (`609bb92`)

## Changed files

- `.github/workflows/platform-builds.yml`
- `.github/workflows/verify.yml`
- `.gitignore`
- `EULA.md`
- `LICENSE`
- `README.md`
- `RELEASE_NOTES_v1.17.0.md`
- `RELEASE_NOTES_v1.18.0.md`
- `RELEASE_NOTES_v1.19.0.md`
- `RELEASE_NOTES_v1.20.0.md`
- `TestProduct.FCStd`
- `TestProduct1.FCStd`
- `components/BlurText.preview.tsx`
- `components/BlurText.tsx`
- `components/BrandMark.preview.tsx`
- `components/BrandMark.tsx`
- `components/CallChip.preview.tsx`
- `components/CallChip.tsx`
- `components/ChatHistorySidebar.tsx`
- `components/ErrorTab.preview.tsx`
- `components/ErrorTab.tsx`
- `components/InfoPanel.tsx`
- `components/LocalModels.tsx`
- `components/PrivacyPolicy.tsx`
- `components/PromptBar.tsx`
- `components/RateNotification.tsx`
- `components/StarBorder.preview.tsx`
- `components/Tab2.tsx`
- `components/TextType.preview.tsx`
- `components/ThinkingIndicator.preview.tsx`
- `components/ThinkingIndicator.tsx`
- `components/UpdateNotification.preview.tsx`
- `components/UpdateNotification.tsx`
- `components/plugins.tsx`
- `discord_screenshot.png`
- `electron/computerUse.cjs`
- `electron/computerUseAtspi.py`
- `electron/computerUseInput.py`
- `electron/freecad-mcp.cjs`
- `electron/freecad.cjs`
- `electron/llamacpp.cjs`
- `electron/main.cjs`
- `electron/mcpScan.cjs`
- `electron/vnc.cjs`
- `electron/x11Input.py`
- `eslint.config.js`
- `licenses/freecad-mcp-MIT.txt`
- `package-lock.json`
- `package.json`
- `preview.html`
- `scripts/build-freecad.mjs`
- `scripts/desktop-build.mjs`
- `scripts/notify/.env.example`
- `scripts/notify/.gitignore`
- `scripts/notify/README.md`
- `scripts/notify/emails/README.md`
- `scripts/notify/emails/windows-bug-alert.html`
- `scripts/notify/emails/windows-bug-alert.txt`
- `scripts/notify/recipients.example.csv`
- `scripts/notify/send-email.mjs`
- `scripts/notify/windows-bug-alert.md`
- `scripts/smoke-launch.mjs`
- `src/App.tsx`
- `src/DesktopWindow.tsx`
- `src/agentBrand.ts`
- `src/agentic.ts`
- `src/aiMedia.ts`
- `src/assets/images/fd.webp`
- `src/assets/images/higgs.svg`
- `src/assets/images/higgs.webp`
- `src/brandIcons.ts`
- `src/canvasjs-react-charts.d.ts`
- `src/components/AccountActivityGraph.tsx`
- `src/components/AccountSection.tsx`
- `src/components/AgentGate.preview.tsx`
- `src/components/AgentGate.tsx`
- `src/components/AgentRelay.preview.tsx`
- `src/components/AgentRelay.tsx`
- `src/components/AgenticActivity.preview.tsx`
- `src/components/AgenticActivity.tsx`
- `src/components/BrowserPreview.tsx`
- `src/components/LoginModal.tsx`
- `src/components/Markdown.preview.tsx`
- `src/components/Markdown.tsx`
- `src/components/MediaEditor.tsx`
- `src/components/PermissionMenu.tsx`
- `src/components/ReasoningPanel.tsx`
- `src/components/SettingsPanel.tsx`
- `src/components/TrimRange.tsx`
- `src/components/VirtualDesktopViewer.tsx`
- `src/components/VncView.tsx`
- `src/components/seasonal/SeasonalEffects.tsx`
- `src/components/ui/ai-prompt-composer.preview.tsx`
- `src/components/ui/ai-prompt-composer.tsx`
- `src/components/ui/interactive-llm-token-context-window-visualizer.tsx`
- `src/components/ui/matte-scrub-slider.tsx`
- `src/components/ui/slider-number-flow.tsx`
- `src/contextLimits.ts`
- `src/editor.css`
- `src/freecad.ts`
- `src/gmail.ts`
- `src/higgsfield.ts`
- `src/historyCompaction.ts`
- `src/index.css`
- `src/lib/attachments.ts`
- `src/lib/auth.ts`
- `src/lib/byok.ts`
- `src/lib/chatActivity.ts`
- `src/lib/pluginBootstrap.ts`
- `src/lib/pluginCloud.ts`
- `src/lib/ratePrompt.ts`
- `src/lib/updateCheck.ts`
- `src/llamacpp.ts`
- `src/localModels.ts`
- `src/locales/de.json`
- `src/locales/en.json`
- `src/locales/es.json`
- `src/locales/fr.json`
- `src/locales/hi.json`
- `src/locales/ja.json`
- `src/locales/ko.json`
- `src/locales/pt.json`
- `src/locales/ru.json`
- `src/locales/zh.json`
- `src/main.tsx`
- `src/mcp.ts`
- `src/mediaEditorState.ts`
- `src/modelCatalog.ts`
- `src/novnc.d.ts`
- `src/permissions.ts`
- `src/preview/PreviewShell.tsx`
- `src/preview/README.md`
- `src/preview/main.tsx`
- `src/providerConnection.ts`
- `src/providers.ts`
- `src/speech.ts`
- `src/store.ts`
- `src/swarm.ts`
- `src/themes/registry.ts`
- `src/themes/seasonal/README.md`
- `src/themes/seasonal/christmas/config.ts`
- `src/themes/seasonal/christmas/theme.css`
- `src/themes/seasonal/fall/FallEffects.tsx`
- `src/themes/seasonal/fall/config.ts`
- `src/themes/seasonal/fall/theme.css`
- `src/themes/seasonal/halloween/HalloweenEffects.tsx`
- `src/themes/seasonal/halloween/config.ts`
- `src/themes/seasonal/halloween/theme.css`
- `src/themes/seasonal/shared/FallingLeaves.tsx`
- `src/themes/seasonal/shared/RisingMotes.tsx`
- `src/themes/seasonal/shared/Snowfall.tsx`
- `src/themes/seasonal/shared/effects.css`
- `src/themes/seasonal/shared/random.ts`
- `src/themes/seasonal/thanksgiving/ThanksgivingEffects.tsx`
- `src/themes/seasonal/thanksgiving/config.ts`
- `src/themes/seasonal/thanksgiving/theme.css`
- `src/themes/seasonal/types.ts`
- `src/types.ts`
- `src/uiSettings.ts`
- `src/utils/QNA.preview.tsx`
- `src/utils/QNA.tsx`
- `supabase/functions/api-keys/index.ts`
- `supabase/queries/retention.sql`
- `test/Markdown.test.tsx`
- `test/UpdateNotification.test.tsx`
- `test/agentic.test.ts`
- `test/contextLimits.test.ts`
- `test/diff.test.ts`
- `test/historyCompaction.test.ts`
- `test/permissions.test.ts`
- `test/providerContracts.test.ts`
- `test/setup.ts`
- `test/staticChecks.test.ts`
- `test/store.test.ts`
- `test/toolContracts.test.ts`
- `test/updateCheck.test.ts`
- `test/utils.test.ts`
- `vitest.config.ts`

## Diff summary

```text
.github/workflows/platform-builds.yml              |   20 +-
 .github/workflows/verify.yml                       |   80 +
 .gitignore                                         |    6 +
 EULA.md                                            |  157 -
 LICENSE                                            |  190 +-
 README.md                                          |   30 +-
 RELEASE_NOTES_v1.17.0.md                           |  199 ++
 RELEASE_NOTES_v1.18.0.md                           |  189 ++
 RELEASE_NOTES_v1.19.0.md                           |  389 +++
 RELEASE_NOTES_v1.20.0.md                           |  508 ++++
 TestProduct.FCStd                                  |  Bin 0 -> 4337 bytes
 TestProduct1.FCStd                                 |  Bin 0 -> 8505 bytes
 components/BlurText.preview.tsx                    |   11 +
 components/BlurText.tsx                            |    7 +-
 components/BrandMark.preview.tsx                   |   17 +
 components/BrandMark.tsx                           |   77 +
 components/CallChip.preview.tsx                    |   21 +
 components/CallChip.tsx                            |   11 +-
 components/ChatHistorySidebar.tsx                  |   16 +-
 components/ErrorTab.preview.tsx                    |   22 +
 components/ErrorTab.tsx                            |    2 +-
 components/InfoPanel.tsx                           |    2 +-
 components/LocalModels.tsx                         | 1529 +++++-----
 components/PrivacyPolicy.tsx                       |    2 +-
 components/PromptBar.tsx                           |   11 +-
 components/RateNotification.tsx                    |   78 +
 components/StarBorder.preview.tsx                  |   21 +
 components/Tab2.tsx                                |   17 +-
 components/TextType.preview.tsx                    |   15 +
 components/ThinkingIndicator.preview.tsx           |   71 +
 components/ThinkingIndicator.tsx                   |  283 +-
 components/UpdateNotification.preview.tsx          |   29 +
 components/UpdateNotification.tsx                  |   18 +-
 components/plugins.tsx                             |  732 ++++-
 discord_screenshot.png                             |  Bin 0 -> 24718 bytes
 electron/computerUse.cjs                           | 1615 ++++++++++
 electron/computerUseAtspi.py                       |  290 ++
 electron/computerUseInput.py                       |  307 ++
 electron/freecad-mcp.cjs                           |  586 ++++
 electron/freecad.cjs                               |  347 +++
 electron/llamacpp.cjs                              |  700 ++++-
 electron/main.cjs                                  |  398 ++-
 electron/mcpScan.cjs                               |  308 ++
 electron/vnc.cjs                                   |  190 ++
 electron/x11Input.py                               |  682 +++++
 eslint.config.js                                   |   15 +-
 licenses/freecad-mcp-MIT.txt                       |   21 +
 package-lock.json                                  | 1342 ++++++++-
 package.json                                       |   68 +-
 preview.html                                       |   12 +
 scripts/build-freecad.mjs                          |   96 +
 scripts/desktop-build.mjs                          |   11 +
 scripts/notify/.env.example                        |   12 +
 scripts/notify/.gitignore                          |    5 +
 scripts/notify/README.md                           |   69 +
 scripts/notify/emails/README.md                    |   75 +
 scripts/notify/emails/windows-bug-alert.html       |   80 +
 scripts/notify/emails/windows-bug-alert.txt        |   23 +
 scripts/notify/recipients.example.csv              |    3 +
 scripts/notify/send-email.mjs                      |  206 ++
 scripts/notify/windows-bug-alert.md                |   32 +
 scripts/smoke-launch.mjs                           |   75 +
 src/App.tsx                                        | 2148 +++++++++++--
 src/DesktopWindow.tsx                              |   16 +
 src/agentBrand.ts                                  |   62 +
 src/agentic.ts                                     | 2032 ++++++++++++-
 src/aiMedia.ts                                     |  396 +++
 src/assets/images/fd.webp                          |  Bin 0 -> 8358 bytes
 src/assets/images/higgs.svg                        |   11 +
 src/assets/images/higgs.webp                       |  Bin 0 -> 7028 bytes
 src/brandIcons.ts                                  |   91 +
 src/canvasjs-react-charts.d.ts                     |   21 +
 src/components/AccountActivityGraph.tsx            |  183 ++
 src/components/AccountSection.tsx                  |  630 ++--
 src/components/AgentGate.preview.tsx               |  103 +
 src/components/AgentGate.tsx                       |  266 ++
 src/components/AgentRelay.preview.tsx              |   17 +
 src/components/AgentRelay.tsx                      |  258 ++
 src/components/AgenticActivity.preview.tsx         |   96 +
 src/components/AgenticActivity.tsx                 |  592 +++-
 src/components/BrowserPreview.tsx                  |   36 +-
 src/components/LoginModal.tsx                      |   18 +-
 src/components/Markdown.preview.tsx                |   40 +
 src/components/Markdown.tsx                        |   27 +-
 src/components/MediaEditor.tsx                     | 3158 ++++++++++++++++++++
 src/components/PermissionMenu.tsx                  |  145 +
 src/components/ReasoningPanel.tsx                  |  106 +
 src/components/SettingsPanel.tsx                   | 2409 +++++++++------
 src/components/TrimRange.tsx                       |  521 ++++
 src/components/VirtualDesktopViewer.tsx            |  460 +++
 src/components/VncView.tsx                         |  180 ++
 src/components/seasonal/SeasonalEffects.tsx        |   24 -
 src/components/ui/ai-prompt-composer.preview.tsx   |   28 +
 src/components/ui/ai-prompt-composer.tsx           | 2387 +++++++++++++++
 ...ractive-llm-token-context-window-visualizer.tsx |  404 +++
 src/components/ui/matte-scrub-slider.tsx           |   68 +
 src/components/ui/slider-number-flow.tsx           |   65 +
 src/contextLimits.ts                               |  226 ++
 src/editor.css                                     |   25 +-
 src/freecad.ts                                     |  117 +
 src/gmail.ts                                       |    2 +-
 src/higgsfield.ts                                  |  338 +++
 src/historyCompaction.ts                           |  262 ++
 src/index.css                                      |  194 +-
 src/lib/attachments.ts                             |    5 +
 src/lib/auth.ts                                    |    4 +-
 src/lib/byok.ts                                    |    2 +
 src/lib/chatActivity.ts                            |   82 +
 src/lib/pluginBootstrap.ts                         |    5 +-
 src/lib/pluginCloud.ts                             |    2 +-
 src/lib/ratePrompt.ts                              |  105 +
 src/lib/updateCheck.ts                             |  103 +-
 src/llamacpp.ts                                    |   29 +
 src/localModels.ts                                 |   59 +-
 src/locales/de.json                                |    1 +
 src/locales/en.json                                |  289 +-
 src/locales/es.json                                |    1 +
 src/locales/fr.json                                |    1 +
 src/locales/hi.json                                |    1 +
 src/locales/ja.json                                |    1 +
 src/locales/ko.json                                |    1 +
 src/locales/pt.json                                |    1 +
 src/locales/ru.json                                |    1 +
 src/locales/zh.json                                |    1 +
 src/main.tsx                                       |    9 +-
 src/mcp.ts                                         |   52 +-
 src/mediaEditorState.ts                            |  299 ++
 src/modelCatalog.ts                                |  395 +++
 src/novnc.d.ts                                     |   37 +
 src/permissions.ts                                 |   82 +
 src/preview/PreviewShell.tsx                       |   94 +
 src/preview/README.md                              |   42 +
 src/preview/main.tsx                               |   26 +
 src/providerConnection.ts                          |   49 +-
 src/providers.ts                                   |  414 ++-
 src/speech.ts                                      |   75 +
 src/store.ts                                       |   66 +-
 src/swarm.ts                                       |  747 +++++
 src/themes/registry.ts                             |   58 -
 src/themes/seasonal/README.md                      |   48 -
 src/themes/seasonal/christmas/config.ts            |   10 -
 src/themes/seasonal/christmas/theme.css            |  193 --
 src/themes/seasonal/fall/FallEffects.tsx           |   15 -
 src/themes/seasonal/fall/config.ts                 |   10 -
 src/themes/seasonal/fall/theme.css                 |  113 -
 src/themes/seasonal/halloween/HalloweenEffects.tsx |   76 -
 src/themes/seasonal/halloween/config.ts            |   10 -
 src/themes/seasonal/halloween/theme.css            |  116 -
 src/themes/seasonal/shared/FallingLeaves.tsx       |   98 -
 src/themes/seasonal/shared/RisingMotes.tsx         |   48 -
 src/themes/seasonal/shared/Snowfall.tsx            |   45 -
 src/themes/seasonal/shared/effects.css             |  529 ----
 src/themes/seasonal/shared/random.ts               |    9 -
 .../seasonal/thanksgiving/ThanksgivingEffects.tsx  |   38 -
 src/themes/seasonal/thanksgiving/config.ts         |   10 -
 src/themes/seasonal/thanksgiving/theme.css         |  118 -
 src/themes/seasonal/types.ts                       |   42 -
 src/types.ts                                       |   83 +
 src/uiSettings.ts                                  |  230 +-
 src/utils/QNA.preview.tsx                          |   92 +
 src/utils/QNA.tsx                                  |  235 ++
 supabase/functions/api-keys/index.ts               |    2 +-
 supabase/queries/retention.sql                     |   88 +
 test/Markdown.test.tsx                             |   22 +
 test/UpdateNotification.test.tsx                   |   43 +
 test/agentic.test.ts                               |   15 +
 test/contextLimits.test.ts                         |   50 +
 test/diff.test.ts                                  |   15 +
 test/historyCompaction.test.ts                     |  170 ++
 test/permissions.test.ts                           |   21 +
 test/providerContracts.test.ts                     |   52 +
 test/setup.ts                                      |    7 +
 test/staticChecks.test.ts                          |   45 +
 test/store.test.ts                                 |   31 +
 test/toolContracts.test.ts                         |   53 +
 test/updateCheck.test.ts                           |   71 +
 test/utils.test.ts                                 |   18 +
 vitest.config.ts                                   |   12 +
 178 files changed, 32054 insertions(+), 4458 deletions(-)
 create mode 100644 .github/workflows/verify.yml
 create mode 100644 RELEASE_NOTES_v1.17.0.md
 create mode 100644 RELEASE_NOTES_v1.18.0.md
 create mode 100644 RELEASE_NOTES_v1.19.0.md
 create mode 100644 RELEASE_NOTES_v1.20.0.md
 create mode 100644 TestProduct.FCStd
 create mode 100644 TestProduct1.FCStd
 create mode 100644 components/BlurText.preview.tsx
 create mode 100644 components/BrandMark.preview.tsx
 create mode 100644 components/BrandMark.tsx
 create mode 100644 components/CallChip.preview.tsx
 create mode 100644 components/ErrorTab.preview.tsx
 create mode 100644 components/RateNotification.tsx
 create mode 100644 components/StarBorder.preview.tsx
 create mode 100644 components/TextType.preview.tsx
 create mode 100644 components/ThinkingIndicator.preview.tsx
 create mode 100644 components/UpdateNotification.preview.tsx
 create mode 100644 discord_screenshot.png
 create mode 100644 electron/computerUse.cjs
 create mode 100644 electron/computerUseAtspi.py
 create mode 100644 electron/computerUseInput.py
 create mode 100644 electron/freecad-mcp.cjs
 create mode 100644 electron/freecad.cjs
 create mode 100644 electron/mcpScan.cjs
 create mode 100644 electron/vnc.cjs
 create mode 100644 electron/x11Input.py
 create mode 100644 licenses/freecad-mcp-MIT.txt
 create mode 100644 preview.html
 create mode 100644 scripts/build-freecad.mjs
 create mode 100644 scripts/notify/.env.example
 create mode 100644 scripts/notify/.gitignore
 create mode 100644 scripts/notify/README.md
 create mode 100644 scripts/notify/emails/README.md
 create mode 100644 scripts/notify/emails/windows-bug-alert.html
 create mode 100644 scripts/notify/emails/windows-bug-alert.txt
 create mode 100644 scripts/notify/recipients.example.csv
 create mode 100644 scripts/notify/send-email.mjs
 create mode 100644 scripts/notify/windows-bug-alert.md
 create mode 100644 scripts/smoke-launch.mjs
 create mode 100644 src/DesktopWindow.tsx
 create mode 100644 src/agentBrand.ts
 create mode 100644 src/aiMedia.ts
 create mode 100644 src/assets/images/fd.webp
 create mode 100644 src/assets/images/higgs.svg
 create mode 100644 src/assets/images/higgs.webp
 create mode 100644 src/brandIcons.ts
 create mode 100644 src/canvasjs-react-charts.d.ts
 create mode 100644 src/components/AccountActivityGraph.tsx
 create mode 100644 src/components/AgentGate.preview.tsx
 create mode 100644 src/components/AgentGate.tsx
 create mode 100644 src/components/AgentRelay.preview.tsx
 create mode 100644 src/components/AgentRelay.tsx
 create mode 100644 src/components/AgenticActivity.preview.tsx
 create mode 100644 src/components/Markdown.preview.tsx
 create mode 100644 src/components/MediaEditor.tsx
 create mode 100644 src/components/PermissionMenu.tsx
 create mode 100644 src/components/ReasoningPanel.tsx
 create mode 100644 src/components/TrimRange.tsx
 create mode 100644 src/components/VirtualDesktopViewer.tsx
 create mode 100644 src/components/VncView.tsx
 delete mode 100644 src/components/seasonal/SeasonalEffects.tsx
 create mode 100644 src/components/ui/ai-prompt-composer.preview.tsx
 create mode 100644 src/components/ui/ai-prompt-composer.tsx
 create mode 100644 src/components/ui/interactive-llm-token-context-window-visualizer.tsx
 create mode 100644 src/components/ui/matte-scrub-slider.tsx
 create mode 100644 src/components/ui/slider-number-flow.tsx
 create mode 100644 src/contextLimits.ts
 create mode 100644 src/freecad.ts
 create mode 100644 src/higgsfield.ts
 create mode 100644 src/historyCompaction.ts
 create mode 100644 src/lib/chatActivity.ts
 create mode 100644 src/lib/ratePrompt.ts
 create mode 100644 src/mediaEditorState.ts
 create mode 100644 src/modelCatalog.ts
 create mode 100644 src/novnc.d.ts
 create mode 100644 src/permissions.ts
 create mode 100644 src/preview/PreviewShell.tsx
 create mode 100644 src/preview/README.md
 create mode 100644 src/preview/main.tsx
 create mode 100644 src/speech.ts
 create mode 100644 src/swarm.ts
 delete mode 100644 src/themes/registry.ts
 delete mode 100644 src/themes/seasonal/README.md
 delete mode 100644 src/themes/seasonal/christmas/config.ts
 delete mode 100644 src/themes/seasonal/christmas/theme.css
 delete mode 100644 src/themes/seasonal/fall/FallEffects.tsx
 delete mode 100644 src/themes/seasonal/fall/config.ts
 delete mode 100644 src/themes/seasonal/fall/theme.css
 delete mode 100644 src/themes/seasonal/halloween/HalloweenEffects.tsx
 delete mode 100644 src/themes/seasonal/halloween/config.ts
 delete mode 100644 src/themes/seasonal/halloween/theme.css
 delete mode 100644 src/themes/seasonal/shared/FallingLeaves.tsx
 delete mode 100644 src/themes/seasonal/shared/RisingMotes.tsx
 delete mode 100644 src/themes/seasonal/shared/Snowfall.tsx
 delete mode 100644 src/themes/seasonal/shared/effects.css
 delete mode 100644 src/themes/seasonal/shared/random.ts
 delete mode 100644 src/themes/seasonal/thanksgiving/ThanksgivingEffects.tsx
 delete mode 100644 src/themes/seasonal/thanksgiving/config.ts
 delete mode 100644 src/themes/seasonal/thanksgiving/theme.css
 delete mode 100644 src/themes/seasonal/types.ts
 create mode 100644 src/utils/QNA.preview.tsx
 create mode 100644 src/utils/QNA.tsx
 create mode 100644 supabase/queries/retention.sql
 create mode 100644 test/Markdown.test.tsx
 create mode 100644 test/UpdateNotification.test.tsx
 create mode 100644 test/agentic.test.ts
 create mode 100644 test/contextLimits.test.ts
 create mode 100644 test/diff.test.ts
 create mode 100644 test/historyCompaction.test.ts
 create mode 100644 test/permissions.test.ts
 create mode 100644 test/providerContracts.test.ts
 create mode 100644 test/setup.ts
 create mode 100644 test/staticChecks.test.ts
 create mode 100644 test/store.test.ts
 create mode 100644 test/toolContracts.test.ts
 create mode 100644 test/updateCheck.test.ts
 create mode 100644 test/utils.test.ts
 create mode 100644 vitest.config.ts
```

## Uncommitted changes in this build

These files are edited in the working tree, so they are part of the bundled
binaries even though they are outside the commit range above. Commit them
before tagging the release so the tag matches the shipped build:

- `M` `package-lock.json`
- `M` `package.json`

Tracked working-tree diff:

```text
package-lock.json | 4 ++--
 package.json      | 2 +-
 2 files changed, 3 insertions(+), 3 deletions(-)
```

