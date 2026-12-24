<div align="center">

# 💚 Jade StudyBoard

### A local-first study suite for professional certification exams

[![Electron](https://img.shields.io/badge/Electron-45-47848F?style=flat-square&logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Expo](https://img.shields.io/badge/Expo-58-000020?style=flat-square&logo=expo&logoColor=white)](https://expo.dev/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vitest](https://img.shields.io/badge/Vitest-5-6E9F18?style=flat-square&logo=vitest&logoColor=white)](https://vitest.dev/)

*Multiple-choice cards drafted by a model in the style of the exam, reviewed with spaced repetition, on desktop and Android.*

[About](#-about) • [Features](#-features) • [Installation](#-installation-and-setup) • [Architecture](#-architecture) • [Technology](#technology-stack)

</div>

---

## 📖 About

Jade StudyBoard is a study suite built around multiple-choice cards. Capture a block of content from a web page, get cards drafted by a model in the style of the exam, approve them, and review with spaced repetition (FSRS). Around the cards sit the tools of a study session: a Board with the work of the day, a study browser, exam simulations, a notebook, a calendar, sticky notes, a Pomodoro timer and study music.

The same features run on desktop (Electron) and Android (Expo), synced through a file in the user's own cloud folder. There is no backend, no account, no analytics and no telemetry. Users bring their own API key (Anthropic, OpenAI or Google), or use the chat of their assistant by copy and paste.

MVPs 1 to 6 are built. What is not verified yet is listed in [`docs/suite.md`](docs/suite.md).

## ✨ Features

- 🗂️ **Board** with the work of the day: cards due, reviews done, focus minutes, streak and agenda
- 🃏 **Cards** captured from a web page, drafted in the style of the exam and approved before they enter a collection
- 🔁 **Spaced repetition** with FSRS, stats and readiness by exam domain
- 🤖 **Autonomous mode** that turns the pages of a course into drafts in one run
- 📝 **Exam simulation** with a time limit, no feedback until the end and a report by domain
- 🌐 **Study browser** with the lesson and an assistant chat side by side
- 📓 **Notebook** with typed text, pen, highlighter and eraser on the same sheet
- 📅 **Calendar**, sticky notes and a Pomodoro timer that feeds the Board
- 🎵 **Study music** from YouTube Music and Spotify playlists
- 🎬 **Video and audio** on cards, with package export and import
- 🔑 **Three model providers** (Anthropic, OpenAI, Google) by API key or by chat, with the key kept only in the system vault
- 🔄 **Sync without a server**, through a file in the user's own cloud folder
- 🌍 **Interface** in English and Brazilian Portuguese

## 🚀 Installation and Setup

### ✅ Prerequisites

- Node.js 22.13 or later
- pnpm 10
- For Android builds: an [Expo](https://expo.dev/) account and EAS CLI

### ⚙️ Initial Setup

```bash
git clone https://github.com/jguerradasilva/Jade_StudyBoard.git
cd Jade_StudyBoard
pnpm install
pnpm --filter @jade/desktop dev
```

The desktop app opens with hot reload. On first launch, choose a model provider in **Settings** and enter your own API key, or use the chat mode, which needs no key.

Installers for Windows and macOS and the Android builds are described in [`docs/release.md`](docs/release.md).

<a id="-architecture"></a>

## 🏗️ Architecture

A TypeScript monorepo with one shared core and two thin apps:

- **`packages/core`** holds every business rule: schema, FSRS scheduling, prompts, model clients, the capture script, the sync merge and the view-models shared by both apps. It may not import Node, Electron, React, React Native or Expo modules; the TypeScript config and an ESLint rule enforce this boundary.
- **`apps/desktop`** and **`apps/mobile`** only add the interface and the platform integration. Both have the same features; only the layout changes (Workspace on desktop, Focus on Android).
- **Sync-ready data model:** ULID ids, `updatedAt` on every row, `deletedAt` instead of deletion, and an append-only review log from which the FSRS state is recalculated.
- **Secure Electron:** `contextIsolation` on, `nodeIntegration` off, the capture browser isolated in its own session, and the API key used only in the main process.

Each architecture decision is recorded as an ADR in [`docs/adr/`](docs/adr/).

## 📁 Project Structure

```text
Jade_StudyBoard/
├── packages/
│   └── core/          # Business logic shared by both apps
├── apps/
│   ├── desktop/       # Electron app (Workspace layout)
│   └── mobile/        # Expo / React Native app for Android (Focus layout)
├── docs/
│   ├── brief.md       # Project brief (source of truth)
│   ├── suite.md       # The suite at a glance
│   ├── adr/           # Architecture decision records
│   ├── prototype/     # Screens for desktop and Android
│   ├── brand/         # Logo and app icon
│   └── release.md     # Release builds
├── scripts/           # Repository scripts (licence check, code generation)
├── spikes/            # Throwaway code outside the workspace
└── README.md
```

<a id="technology-stack"></a>

## 🛠️ Technology Stack

| Technology | Purpose |
|---|---|
| TypeScript (strict) | Language of the core and both apps |
| Electron and electron-vite | Desktop app for Windows and macOS |
| Expo and React Native | Android app |
| React | Interface on both platforms |
| SQLite and Drizzle ORM | Local database and migrations |
| ts-fsrs | Spaced-repetition scheduling |
| Zod | Card schema and validation |
| Vitest | Unit and end-to-end tests |
| ESLint and Prettier | Code quality and formatting |
| GitHub Actions, electron-builder and EAS Build | CI and release builds |

## 💻 Development

```bash
pnpm typecheck        # TypeScript strict, including the core platform boundary
pnpm lint             # ESLint and Prettier
pnpm test             # Vitest in core and in the desktop app, plus the repository scripts
pnpm check:licenses   # Dependency licence policy (docs/adr/001-build-and-distribution-strategy.md)
```

Desktop app:

```bash
pnpm --filter @jade/desktop dev        # Run the app with hot reload
pnpm --filter @jade/desktop test:e2e   # Build the app and run the Electron smoke test
```

On Linux without a display, run the smoke test under `xvfb-run -a`.

## 📚 Documentation and Resources

- [Project brief](docs/brief.md) (source of truth)
- [The suite at a glance](docs/suite.md)
- [Screens](docs/prototype/)
- [Architecture decisions](docs/adr/)
- [Release builds](docs/release.md)
- [Instructions for Claude Code](CLAUDE.md)
- [FSRS algorithm](https://github.com/open-spaced-repetition/fsrs4anki/wiki/The-Algorithm)

## 🤝 Contributing

Contributions are welcome. Please open an issue to discuss substantial changes, use Conventional Commits with one feature per branch, and run the type check, linting and tests before opening a pull request.

## 📄 License

No license has been specified yet. All rights are reserved unless the repository owner adds a license file.

Not affiliated with or endorsed by Anthropic, OpenAI or Google. Works with their APIs using the user's own key.

## 👤 Author

**Developed by:** [@jguerradasilva](https://github.com/jguerradasilva)

- LinkedIn: [jguerradasilva](https://www.linkedin.com/in/jguerradasilva/)
- GitHub: [@jguerradasilva](https://github.com/jguerradasilva)

## 📊 Project Status

![Status](https://img.shields.io/badge/Status-Active-success?style=flat-square)
![Platforms](https://img.shields.io/badge/Platforms-Desktop%20%7C%20Android-00A86B?style=flat-square)

<div align="center">

### ⭐ If this project was useful, consider giving it a star!

**Version:** MVP 6 | **Last Update:** December 2026

</div>
