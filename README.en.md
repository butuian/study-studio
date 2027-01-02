<p align="right">
  <strong>English</strong> &nbsp;|&nbsp; <a href="./README.md">简体中文</a>
</p>

# Study Studio

> **A local-first, minimalist, customizable desktop study workbench.**
>
> Built for exam prep, online/local video courses, and deep self-study · Electron 36 · React 19 · TypeScript · Tailwind CSS v4 · Zero telemetry · MIT License.

<p align="center">
  <a href="https://www.bilibili.com/video/BV1xE2tzoEfa" target="_blank">
    <img src="./docs/preview-cover.png" alt="Study Studio Demo Video" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://www.bilibili.com/video/BV1xE2tzoEfa"><strong>▶ Watch 73s Demo Video (Bilibili)</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/butuian/study-studio/releases/download/v1.0.0-beta/StudyStudio-Intro-1080p.mp4"><strong>Download 1080p Demo (MP4)</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/butuian/study-studio/issues"><strong>Beta Feedback &amp; Issues</strong></a>
</p>

Study Studio brings **Notion-style study scheduling, connected block-based notes (`[[Wiki-Links]]` + offline LaTeX + screenshots), a unified distraction-free Bilibili & local cinema, a dual-pane PDF reader, FSRS spaced repetition, a pluggable AI companion with optional Study Memory, and a modular plugin workshop** into one quiet, local-first desktop window.

Drop in a Bilibili playlist link, a local course folder, or a Markdown outline to generate daily plans automatically. Watch local or Bilibili lectures in one unified immersive fullscreen theater with persistent Picture-in-Picture, `Ctrl+Shift+S` region snips (to AI / Notes / Review), and `Alt+N` floating Quick Notes. Capture structured notes with `[[bi-directional links]]`, scale typography & page width cleanly, sync Toggle flashcards automatically to FSRS review, and let the optional **AI Study Memory** plugin remember your study profile and weak points locally.

> **Status**: Public Beta (`v1.0.0-beta`). Full **English** and **Simplified Chinese** UI supported — switch anytime under **Settings → Appearance → Language** (or right on the welcome screen).

---

## Core Modules

| Module | In one line | Highlights |
|---|---|---|
| **Plan** | Notion-style study schedule database | Today execution view (inline edits, `+ New Task`, `COUNT / DONE / SUM`), All Plans (Table / Board / Grouped views), Calendar view, right-hand **Side-Peek** detail drawer, and one-click reschedule with undo |
| **Notes** | Connected block editor + zoomable layout | Resizable nested page tree, Standard/Wide/Full width & `90%–120%` scale, 14 block types (**Toggle Flashcards**, **offline LaTeX**, **`Ctrl+V` images**, PDF/video anchors), **`[[Wiki-Links]]` & Backlinks**, auto-synced FSRS toggles, `/ai` & `Ctrl+Shift+A` inline AI |
| **Cinema** | Unified local + Bilibili immersive theater | Shared top bar, seamless fullscreen HUD & 1-Esc exit, persistent PiP across tabs, `Ctrl+Shift+S` region snips (AI / Notes / Review), `Alt+N` lesson-aware Quick Notes, ambient lighting & focus mode |
| **Docs & PDF** | Local PDF study reader | Organized by Handouts / Exercises / Drills / Solutions / Cheat Sheets; single or dual-pane view, exact page jump & "Pin Page to Note", drag-to-snip with clickable source page backlinks |
| **Review** | **FSRS-4.5 spaced repetition & recall deck** | 4-level recall ratings with live interval previews, immersive single-card study mode (`Space`, `1–4`, `Esc`), and one-click jump back to source note blocks, PDF pages, or video timestamps |

> Every sidebar item — core modules, custom boards, pinned web tools, user plugins, and bottom controls — supports **vertical drag-and-drop reordering** with automatic local persistence.

---

## Quick Start (30 Seconds)

Requires **Node.js >= 20** only — no database, Python runtime, or local LLM setup required:

```bash
git clone https://github.com/butuian/study-studio.git
cd study-studio
npm install
npm start
```

> `npm start` automatically runs the production build on first launch and clears conflicting IDE environment variables (`ELECTRON_RUN_AS_NODE`), working cleanly across Windows, macOS, and Linux.

### Connect AI (Recommended: Cloud API Key)

Type **`/ai`** or press **`Ctrl+Shift+A`** in Notes, open the **AI Drawer** (`Ctrl+J`), or go to **Settings (`Ctrl+,`) → AI Assistant**:

1. **Cloud API Key (Recommended · Zero Local Setup)**: Built-in presets for **OpenAI, OpenRouter, DeepSeek, Kimi, Qwen, Zhipu GLM, Volcengine Ark, and SiliconFlow**, plus any custom OpenAI-compatible endpoint. Includes a built-in **Test Connection** button. Keys are encrypted locally via Electron `safeStorage`.
2. **Embedded Web AI (No Key Needed)**: Open ChatGPT, DeepSeek Web, Kimi, etc. directly in the right-hand companion drawer.
3. **Local AI (Ollama · Optional)**: Point to `http://127.0.0.1:11434/v1` for 100% offline inference.

---

## Modular Plugin Workshop

Open **Workshop** in the bottom-left sidebar to toggle built-in extensions — including the optional **AI Study Memory** plugin (local `data/ai-memory.json` with pinned + relevance-ranked prompt injection), custom checklist boards, keep-alive web tools (AnkiWeb, Cambridge Dictionary, Excalidraw, GitHub), and optional timestamp notes — or build your own **zero-compile HTML plugin**:

Drop a folder into `data/plugins/<your-plugin-id>/` containing `manifest.json` + `index.html` — it hot-loads straight into the sidebar inside a restricted sandbox iframe with automatic light/dark theme variable syncing.

---

## Development & Packaging

```bash
npm run dev          # Hot-reload Vite renderer + Electron main
npm run typecheck    # TypeScript checks for renderer & Electron
npm test             # Core unit tests (Node built-in test runner)
npm run build        # Production build (renderer + Electron)

npm run dist:win     # Windows NSIS installer & zip
npm run dist:mac     # macOS DMG
npm run dist:linux   # Linux AppImage
```

---

## Privacy & Security

- **100% Local-First**: All schedules, notes, progress, and review entries are stored in plain JSON inside local `data/` (override with `STUDY_STUDIO_DATA_DIR`). Zero analytics, zero telemetry, zero cloud lock-in.
- **Encrypted Credentials**: API keys are encrypted via OS keychain (`Electron safeStorage`) and automatically stripped when exporting backups.
- **Sandboxed Extensions**: User HTML widgets run in restricted sandbox iframes without Node or filesystem access.

---

## License

[MIT](./LICENSE)
