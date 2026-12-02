# Workspaces and exercise execution

## Preparing the environment

A study plan can prepare its selected environment in the background. Opening a workspace also prepares it on demand. The [sandbox](../../server/sandbox.ts) shares in-progress image builds, and a prepared project starter is reused for the same plan and recipe. The [project toolchain](../../server/project-runtime.ts) defines how to prepare npm or Composer projects. The choice of tests or browser preview comes from the prepared environment.

## Opening and saving files

The [workspace file store](../../server/workspace-files.ts) owns the workspace directory and its metadata. Each exercise keeps its own workspace underneath `data/workspaces`. A new workspace starts with the starter and any files supplied by the exercise. Reopening uses the files already on disk. Restoring the starter asks for confirmation, waits for pending saves and prepares a working container before replacing the draft. The editor and terminal share a pending startup of the same workspace container.

The [workspace editor](../../src/composables/useSandboxWorkspace.ts) tracks unsaved buffers and writes them per file. A successful write for one file clears that file's error. Opening the same workspace again waits for saves from its previous editor. A slow file read cannot replace a more recent selection. External file changes are picked up when the file has no unsaved local edits.

## Running exercises

The [execution coordinator](../../src/composables/useWorkspaceExecution.ts) saves edited files before it starts a test run, script, preview build or dispatch of a command to the terminal. If a save fails, the operation stops and the editor keeps the unsaved buffer. The terminal queues an IDE command if its socket is still connecting. The server buffers initial terminal messages while Docker starts the shell.

Language and server-framework exercises use local commands or tests. Static project previews build a temporary copy of the saved workspace and serve the assets through Electron. Browser checks use Chromium. On build errors the last successful preview stays visible. Size updates from a closed preview are discarded, and the active preview keeps its own bounds.

## Checks

| Scenario | Check |
| --- | --- |
| Opening errors, pending saves and reopening a draft | [Workspace tests](../../tests/unit/sandbox-workspace.test.ts), [sandbox API tests](../../tests/integration/state-api.test.ts) |
| Saving before execution and sending terminal commands | [IDE tests](../../tests/components/sandbox-ide.test.ts), [terminal tests](../../tests/components/terminal.test.ts) |
| Docker unavailable and the choice to continue with available features | [Setup and sandbox E2E](../../tests/e2e/setup-and-settings.spec.ts), [ML workspace E2E](../../tests/e2e/ml-workspace.spec.ts) |
| Vue and React build offline, Laravel runs a local HTTP test, and all reuse their prepared environment | [Docker project smoke](../../tests/smoke/project-environments.mjs) |
| A generated Vue exercise reopens its edited file, and a legacy Vue lesson reopens its existing draft after migration | [Desktop project smoke](../../tests/smoke/vue-lesson.cjs), with `THINKLING_SMOKE_LEGACY=1` for the legacy scenario |
