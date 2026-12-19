# FloorBoard
**A local Windows desk for writing, rehearsal, study and repeatable work.**

A sentence collected on the bus can become a journal entry, a joke with two endings or the start of a longer story. FloorBoard keeps the original, shows which version reached the stage and leaves private notes out of the audience copy. The same app helps students find a source page and developers resume a saved workspace.

![Journal timeline, writing column and illustrated tram memory](docs/screenshots/journal.png)

## Try the portfolio build

On Windows x64, open **Demo.cmd** beside this file after building. The demo has its own storage, approvals, fictional memories, illustrated photo, two-joke set, a three-page PDF and a timer workflow. The demo does not use cloud interpretation or capture devices. The old daily launcher in the parent folder still points to the previous build.

1. Press **Ctrl+N**. Write one line, press **Ctrl+Enter** and choose **Open**. **Ctrl+S** saves edits. Escape keeps a local quick draft.
2. Select a sentence and choose **Turn selection into joke**. Check the preview and save. Use **Ctrl+K** to jump to Jokes.
3. Open the laptop joke and compare two endings. Rehearse with **Space**, the arrow keys and **Esc**. Reorder a focused set item with **Alt+Up/Down**.
4. In Study, search for *kernel*. Open page 1 and save the excerpt. In Workflows, review Reading hour before starting its timer.

[90-second script, interview walkthrough and three measured changes](docs/engineering.md) · [All evidence and release gates](docs/release.md)

![Two versions of a joke with the preferred ending highlighted](docs/screenshots/compare.png)

## Run locally

PowerShell commands below start in this directory, the Git root named app. Development uses Node 24.21.0, npm 11.19.0, Electron 42 and the built-in Node SQLite module. The current machine already has dependencies. For a new checkout, review the lockfile and use npm ci. The Electron binary download and the Squirrel host architecture selector are needed to build.

~~~powershell
npm.cmd ci --no-fund --no-audit
npm.cmd run demo
npm.cmd run verify
npm.cmd run make -- --skip-package
~~~

The verification script typechecks, runs all test files, packages the app and runs hidden Electron checks with generated data. Use --skip-package only immediately after the current build. To package and make together, use npm.cmd run make. No lint command exists. The Windows CI job is configured but has not run remotely.

**Portable build** — keep the full out/windows/FloorBoard-win32-x64 folder together. Run Demo.cmd for fictional data or Open Clean Profile.cmd for a separate initially empty notebook. Neither shortcut opens the owner's existing profile. Both keep data under out, so back it up before cleaning builds. A normal installed launch uses Electron's per-user directory instead. A fresh empty demo can be obtained by closing the demo and renaming only its out/Demo Profile folder. The next demo launch creates new sample data.

**Installer** — the local x64 Setup executable is unsigned. Use the [release checklist](docs/release.md) in a disposable Windows account or VM. Verify the hash first. Do not override Windows protection or treat a portable check as an install test.

## Architecture

~~~text
React desk and editors
   │ typed requests, no renderer Node integration
   ▼
preload.ts / contextBridge
   │ channel-specific IPC
   ▼
main.ts ── desk-main.mts ── journal-store.mts ── private.sqlite
   │                └────── jokes.mts ────────── jokes.sqlite
   ├─ workspace-ipc.mts → workspaces.mts → SQLite
   ├─ intent.mts → runner.mts → confirmation → execution.mts
   └─ knowledge.mts → PDF.js worker → course-scoped SQLite FTS5
~~~

| Area | Where to start | Design choice |
| --- | --- | --- |
| Navigation and capture | desk.tsx, desk.css | Local drafts survive dismissal. Global results omit private prose. |
| Journal | journal.tsx, journal-model.mts | Calendar days and creation timestamps serve different purposes. Stable IDs allow linked drafts and revision restore. |
| Jokes | jokes.tsx, jokes-model.mts | Versions retain original wording. Set slots and feedback point to version indices. |
| Workflows | views.tsx, execution.mts, editor-trust.mts | No shell arguments. Validate canonical target and identity again before dispatch. Review and revoke in Settings. |
| Search and study | knowledge.mts, study.mts, study-clock.mts | Local lexical retrieval has predictable costs and cannot infer every synonym. |
| Recovery | backup.mts | Validate SQLite snapshots in a new destination. Never replace a running database. |

## Evidence and limits

The original checkout passed 110 tests. The expanded suite covers old-schema imports, stale writes, failed checkpoints, privacy boundaries and synthetic OS effects. The packaged restart check adds actual window closure, photo persistence, version restore and export. It substitutes file destination dialogs and the timer confirmation.

| Synthetic benchmark | Before | Current |
| --- | ---: | ---: |
| Held-out command target | 0/8 | 8/8 |
| Incorrect single-target suggestions | 0/66 | 0/66 |
| Correct PDF page ranked first | 21/27 | 27/27 |
| Absent questions with no results | 4/5 | 5/5 |

[Benchmark method and paraphrase failures](docs/benchmarks.md) · [Storage timing on 2,000 fictional records](docs/performance.md) · [Journal walkthrough](docs/journal.md)

## Privacy and rollback

Writing, local drafts, indexes, photos and exports are **not encrypted by FloorBoard**. Hiding previews protects against casual viewing only. Never record the daily profile. The new notebooks copy older entries without deleting legacy copies. Deleting a new entry leaves any old archive copy and previous backups intact. The original archive remains available in Settings. Do not treat its export as a backup of both new notebooks.

Before trying a real migration, close the app and follow the [backup and rollback drill](docs/privacy.md) on a copy. Save the full closed profile separately for browser drafts, pins, preferences and credential files that the SQLite snapshot excludes. Keep passwords, keys, local paths and personal screenshots out of shared material.

[Hardware and VM checks](docs/hardware.md) · [Third-party inventory](docs/licenses.md) · [Changelog](CHANGELOG.md)
