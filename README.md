<p align="center"><img src="public/logo.svg" width="112" alt="Thinkling logo" /></p>

<h1 align="center">Thinkling</h1>

<p align="center">
  <strong>Learn to code in short, gamified lessons, built for you by the AI subscription you already have.</strong>
</p>

<p align="center">
  <a href="https://thinkling.org"><strong>Website</strong></a> ·
  <a href="https://thinkling.org/#download"><strong>Download</strong></a> ·
  <a href="https://github.com/thinkling-org/thinkling/releases">Releases</a> ·
  <strong>English</strong> · <a href="README.pl.md">Polski</a>
</p>

Thinkling is a free, open-source app that turns **Claude Code** or **Codex** into a personal programming
tutor. Tell it what you already know and what you want to learn, and it builds a course for you: modules,
lessons, exercises and a skill assessment. You learn in short sessions with XP, streaks and flashcards,
write real code in the editor behind VS Code, and get feedback on every answer.

Your plan, progress and project files are stored on your computer. Thinkling uses your signed-in
**Claude Code or Codex CLI** to generate lessons and give feedback through your AI subscription.

![Vue exercise in Thinkling showing the project files, Monaco editor and a Chromium preview of the reading list](docs/screenshots/vue-workspace.png)

*A Vue exercise in the development build.*

## Quick start

The fastest way to start is the desktop app.

1. **Download Thinkling** from **[thinkling.org](https://thinkling.org/#download)**. Choose Windows (`.exe`),
   macOS (Apple Silicon or Intel `.dmg`), or Linux (`.AppImage` or `.deb`).
2. **Install an AI engine and log in**: [Claude Code](https://code.claude.com/docs/en/quickstart) (`claude`)
   with a Claude subscription, **or** [Codex CLI](https://github.com/openai/codex) (`codex`) with a ChatGPT
   subscription.
3. **Open Thinkling.** The [setup wizard](#first-run-wizard) finds your CLI, checks that you are logged in, and
   can set up Docker and dictation. Then describe what you want to learn.

For a first lesson, try “I know JavaScript basics and want to practise functions with short coding exercises.”
Browser-based JavaScript and TypeScript exercises run without Docker.

On Windows and on Linux with AppImage, Thinkling can install updates from [GitHub Releases](https://github.com/thinkling-org/thinkling/releases)
when you click **Restart and update**. For macOS and the Linux `.deb`, download the new package from Releases.

### Requirements

| | |
|---|---|
| **Required** | Claude Code (`claude`) **or** Codex (`codex`), logged in. Thinkling looks for the binary in `PATH`, `~/.local/bin`, VS Code/Cursor extensions and the Codex install directory. You can also set the path in Settings. |
| **For project and container exercises** | **Docker** for runnable framework projects, the sandbox and the terminal. The first run may download images and project dependencies. |
| **For dictation** | **Python 3.10 or later**. Versions 3.10–3.13 are recommended. |
| **From source only** | **Node.js 24.15.0** or newer. [`.nvmrc`](.nvmrc) pins Node.js 24 LTS. The packaged desktop app includes its runtime. |

If you get stuck or find an issue with a lesson, [open an issue](https://github.com/thinkling-org/thinkling/issues/new)
with your operating system, Thinkling version, AI provider and the step you were on.

## Features

- **A plan made for you.** Describe your situation and the model builds modules, lessons and a skill
  assessment. The plan streams in live as it is generated.
- **A learning path that keeps you going.** Lessons, XP, daily streaks, a daily goal and a 0–1000 score.
- **Varied exercises:**
  - **open questions**: the model grades your answer (0–10) and explains what was right and what was wrong,
  - **"what does this code print?"**: a quiz with an explanation and a "walk me through it step by step" button,
  - **coding tasks in the Monaco editor**: JS/TS tests run in a Web Worker, and the model's review shows up as
    comments pinned to lines, with an "apply fix" button.
- **Framework lessons in real projects.** Edit Vue components and build a Chromium preview in the
  desktop app, or change a Laravel route and run its tests. Docker prepares the project environment for the learning plan.
- **A sandbox with a terminal.** With Docker, tasks in PHP, C++, Python, Go, Rust, Java, C#, Ruby and SQL run in isolated
  containers with a file tree and a terminal.
- **Flashcards** with spaced repetition for lesson material and selected mistakes.
- **Follow-up questions** about the current exercise.
- **Local dictation** with Faster Whisper: speak your answers instead of typing them.
- Interface in **12 languages**: English, German, Spanish, French, Italian, Polish, Portuguese, Russian,
  Ukrainian, Japanese, Korean and Chinese (Simplified). Thinkling picks your system or browser language on first launch, and new AI
  responses follow it. Change it any time under **Settings → Language**.

![Thinkling learning path showing the first Vue module and the card for starting its first lesson](docs/screenshots/learning-path.png)

## Run from source

Clone the repository and install dependencies:

```bash
git clone https://github.com/thinkling-org/thinkling.git
cd thinkling
npm ci
```

Then pick how you want to run it.

### Desktop app (Electron)

```bash
npm run desktop            # builds the app and opens the Electron window
npm run desktop:package    # optional: builds an installer for the current OS in release/
                           # (Windows .exe, macOS .dmg/.zip, Linux AppImage/.deb)
```

If PowerShell blocks npm scripts, use `npm.cmd` instead of `npm`.

Electron runs the local server for as long as the window is open. On Windows, your data is stored in
`%APPDATA%\Thinkling\data`.

### In the browser

```bash
npm start                  # builds the app and starts the server
```

Then open **http://localhost:3141**. Your data is stored in `data/` inside the repository.

### Development mode

```bash
npm run dev                # API on :3141 + Vite with hot reload on http://localhost:5173
```

### Moving data between the browser and desktop versions

The browser and desktop versions keep separate data. To open your browser plan, progress and local
environments in the desktop app, stop the browser server and point `THINKLING_DATA` at its data directory.
From the repository root in PowerShell:

```powershell
$env:THINKLING_DATA = (Resolve-Path .\data).Path
npm.cmd run desktop
```

## First-run wizard

On first launch the app walks you through setup (`/setup`, later available under **Settings → Setup wizard**):

1. **AI engine**: detects Claude Code and Codex, checks that you are logged in (`claude auth status`, `codex login status`)
   and shows install or login commands if needed. This is where you pick the model and **effort** (reasoning effort).
2. **Docker**: checks that Docker is installed, running and usable without sudo. It can install Docker
   (Linux: `get.docker.com` via `pkexec`, macOS: Homebrew, Windows: winget) or start it. When you start a study
   plan that uses Docker, Thinkling prepares the plan's environment in the background.
3. **Dictation**: creates `data/whisper/venv`, installs Faster Whisper and downloads the `small` model.

Installs run in the background on the server, so reloading the page doesn't interrupt them.

## Model and effort

In **Settings**, each provider has its own model and effort choice (remembered when you switch between Claude and Codex):

- **Claude Code**: the aliases `fable`, `opus`, `sonnet`, `haiku` (or a full model ID) and `--effort low…max`.
- **Codex**: Thinkling reads the model list and supported effort levels from `codex debug models`, with a fallback
  to the local model cache. The selected model and effort are passed as `-m <model> -c model_reasoning_effort=<level>`.

## Dictation

Install it from **Settings → Dictation**.

In a text or search field, click the microphone or press **Alt+Shift+M**. Click again to stop recording, and the
recognized text is inserted at the cursor. Thinkling transcribes locally with Faster Whisper
(`small` model, CPU int8).

Under Thinkling's data directory, dictation uses `whisper/venv/Scripts/python.exe` on Windows and
`whisper/venv/bin/python` on macOS and Linux. The model weights are in `whisper/model`. For a manual installation,
install the packages from `server/whisper-requirements.txt` into a virtual environment, download the
[small model](https://huggingface.co/Systran/faster-whisper-small) and set `WHISPER_PYTHON` and `WHISPER_MODEL`
to your paths.

## How it works

```
Vue 3 (Vite, Pinia, Monaco)  ──fetch NDJSON──▶  Local Express  ──spawn──▶  claude -p … --json-schema
                                                   │                       codex exec … --output-schema
                                                   └── data/db.json (plan, progress, flashcards, settings)
```

- Each AI request launches a separate CLI process in a temporary directory. Claude Code runs with tools disabled
  and session persistence off. Codex runs in its read-only sandbox with `--ephemeral`. Tasks that need structured
  responses pass a JSON schema to the CLI.
- Thinkling removes the selected provider's API key from the CLI environment so it can use the existing subscription login.
- Plan and lesson prompts live in [server/learning-prompts.ts](server/learning-prompts.ts). Assessment, repair and tutor prompts live in [server/prompts.ts](server/prompts.ts). CLI execution lives in [server/providers.ts](server/providers.ts).
- Browser JS/TS exercises use a [Web Worker](src/lib/runner.worker.ts) with `test`, `expect`, `mockFn` and `sleep`.
  Monaco's TypeScript worker transpiles the code first. Exercises configured for Docker use the sandbox below.

## Sandbox (Docker): a real editor and terminal

For framework courses, the study plan can specify a project starter from npm or Composer. Thinkling
prepares its dependencies once per plan and opens real project files in each exercise. Projects that
build static web assets have a Chromium preview in the desktop app. PHP projects run local tests in Docker.

When Docker is running, tasks in PHP, C++, Python, Go, Rust, Java, C#, Ruby and SQL (and optionally JS/TS) run in real
containers. The code is in [server/sandbox.ts](server/sandbox.ts).

- **Workspace:** each task gets its own `data/workspaces/<id>` directory, mounted in the container as `/workspace`.
  The Monaco editor with a file tree saves changes straight to disk.
- **Terminal:** a real `bash` inside the container (xterm.js over WebSocket).
- **Isolation and limits:** code runs as a non-root user, with all Linux capabilities dropped and
  `no-new-privileges` set. Exercise containers run offline with 2 CPUs, up to 512 processes and 1 GiB of RAM
  by default (2 GiB for machine learning). Idle containers are removed after 20 minutes. Docker builds the image
  when needed and reuses it on later runs.
- **Tests:** a small harness per language prints `PASS name` or `FAIL name :: description` and exits with code 1 when
  something fails. The `go test -v` format is understood too.
- **Task verification:** Thinkling checks that the reference solution passes and the starter fails at least one
  check. Docker exercises use a separate workspace for verification, and frontend projects run their browser checks
  in Chromium. Thinkling can ask the model for one repair and labels exercises whose checks could not be verified.
- **Sandbox in the menu** is a free-form editor with a terminal in the language of your choice, with no task.

Standalone language exercises can fall back to model feedback when a runner is unavailable. Runnable framework
projects need Docker.

Keyboard shortcuts: `Enter` checks the answer or moves on, `1–4` picks an answer, and `Ctrl+Enter` works in text fields
and the editor. In flashcards, `Space` reveals the answer and `1–4` rates it.

## Security

Thinkling is meant to run on your own machine. Keep the server on its default loopback address, `127.0.0.1`.
The API rejects non-local browser origins, and the desktop app also authorizes requests from its own window.

## Development

The [architecture overview](docs/architecture/overview.md) maps the main flows, their tests and saved-data compatibility.

Run `npm run typecheck` to check the Vue, server and Electron TypeScript sources. The production build emits the
renderer to `dist/` and the Node and Electron entry points to `dist-node/`.

Interface strings use English source messages in `t()`. Add their translations to every catalog in
[`src/locales/`](src/locales/); `tests/unit/locales.test.ts` lists any message a catalog is missing.

### Tests

```bash
npm test                 # unit, component and API integration tests
npm run test:coverage    # coverage report in coverage/index.html
npm run typecheck        # application and test TypeScript checks
```

Browser E2E tests run the production build with Playwright:

```bash
npx playwright install chromium  # once, after npm install
npm run test:e2e                 # build and run Chromium scenarios
npm run test:e2e:ui              # interactive debugging
npm run test:e2e:report          # open the latest HTML report
npx playwright install firefox webkit
npm run test:e2e:all             # Chromium, Firefox, WebKit and mobile Chromium
```

Each scenario starts its own real Express server on an ephemeral port and uses a temporary
data directory. Real HTTP state persistence, routing, Monaco and browser code workers are
exercised. A deterministic child-process CLI replaces Claude/Codex; Docker transport and
host command discovery are isolated in the test harness. The suite does not require a login
or modify your saved learning data. CI runs all four browser projects and uploads HTML reports,
failure traces, videos, screenshots and server logs.

See [the E2E coverage map](docs/e2e-tests.md) for scenarios and remaining environment-dependent
checks. Browser scenario coverage is separate from code coverage: these tests do not establish
100% line or branch coverage. `test:coverage` measures the existing unit/component/API suite.

CI runs the coverage command and enforces global minimums of 80% statements, 65% branches,
75% functions and 80% lines across `src/`, `server/` and `electron/`.
The tests cover lesson and review flows, plan and settings screens, learning blocks, code execution,
workspace persistence, dictation and local API behavior. Browser adapters such as Monaco, Web Audio,
microphone recording and terminal sockets are simulated in component tests. Real Docker/CLI execution
needs a configured environment. Desktop packaging and installer updates have dedicated smoke tests
described below.

### Desktop updates and releases

Thinkling is the new name of Codenoms. Existing desktop installations keep using their
`%APPDATA%\Codenoms\data` directory automatically when the new Thinkling data directory has no saved
database. Data stays in place to preserve Python environments and Docker mounts. `THINKLING_DATA`
overrides the data directory; the previous `CODENOMS_DATA` variable remains supported as a fallback.
The internal Windows application ID and Docker resource names also remain stable for compatibility.

Installed Windows builds and Linux AppImages check public [GitHub Releases](https://github.com/thinkling-org/thinkling/releases)
at startup and every six hours. A startup update opens a popup with **Download update** and **Later**.
Dismiss it with Later or Escape; it appears once per app session. Periodic and manual checks use the
header without interrupting the current activity. The header offers a download when a newer stable version is available,
shows download progress, and then offers **Restart and update**. Downloading and restarting both require
a click. Closing the app normally does not install a pending update. Settings shows the current version,
a manual update check, and release notes. Update controls are hidden in the browser; development desktop
builds show the version but do not contact the update feed.

Before restarting, the app must successfully save progress. The existing Electron shutdown sequence then
flushes state and closes the local backend before the process exits. User data remains in the current data directory.

To prepare a release, commit the changes on `main`, then run:

```bash
npm version patch
git push origin main --follow-tags
```

The [Desktop release workflow](.github/workflows/release.yml) checks that the `v*` tag matches `package.json`,
runs type checks and tests, and uploads the Windows, macOS and Linux packages to one **draft** release. Download
and test the packages before publishing the draft. Keep the installers together with the generated update metadata
and blockmaps. Installed apps check for published stable releases.
The release repository must be public so installed apps can read it without credentials. The publishing
token stays in GitHub Actions and is not bundled into the app.

For Windows Authenticode signing, configure repository secrets `WINDOWS_CSC_LINK` (a certificate URL or
base64 PFX supported by electron-builder) and `WINDOWS_CSC_KEY_PASSWORD`. Without these, the workflow
produces unsigned installers. Configure signing before broad public distribution; the updater can then
validate the publisher of downloaded updates. Do not disable signature verification.

The first build containing the updater must be installed manually. Before publishing, test an actual
installed version A upgrading to a higher version B from a published test release: check discovery,
download progress, retry after a network failure, explicit restart, and preserved plan/progress/settings.
Use a separate test repository with a local `build.publish` override for this test, so test releases do
not reach production users. Also verify that a normal quit never installs a downloaded update.
`npm run desktop:package` builds locally without publishing; `npm run desktop:release:win` (and `:mac`, `:linux`) uploads to a draft
using `GH_TOKEN` and is intended for the release workflow. Full installer-to-installer verification cannot
be replaced by development mode or unit tests.

After packaging on Windows, `npm run test:desktop-updates` exercises the main process, sandboxed preload, update controls,
download progress, a simulated save failure and retry, and graceful shutdown. The release workflow runs it with
an isolated profile and a fake update transport. A UI screenshot is saved to `release/update-smoke.png`.
On Linux, use `npm run test:desktop-updates -- .` after `npm run build` to test the local build.

On Windows, `npm run test:installer-lifecycle` additionally builds two small apps with a separate test
identity and the production NSIS launch hook. It verifies a real fresh install, an update through
`electron-updater`, automatic relaunch, and preservation of saved state, then uninstalls the test app.
The release workflow runs this check too. Test data, logs and installers stay under `release/`.
Normal per-user installs launch the executable directly; elevated installs use the desktop user's token.

## Author

Thinkling was created by [Konrad Ciurkiewicz](https://github.com/konradciurkiewicz). Bug reports, ideas and pull
requests are welcome.

## License

Thinkling is free and open source under the [Apache License 2.0](LICENSE). You may use, modify and distribute it,
including commercially, as long as you keep the copyright and license notices (see [NOTICE](NOTICE)).
The license does not grant rights to the project's name or logo.
