# Engineering walkthrough

## A 90-second offline demo

Start in the demo profile, never a daily notebook. Use fictional text only. Preflight the display and skip device integrations.

| Seconds | What to show | What to say |
| --- | --- | --- |
| 0–10 | Today and the left rail | “I built FloorBoard to get from a thought to a useful next action without switching tools.” |
| 10–25 | Quick capture a memory. Type “The library printer asked for a day off.” Save, then open Journal. | “I can start without choosing a title. The entry stays local.” |
| 25–40 | Select the sentence in Edit, choose Turn selection into joke, check the preview and continue. | “Only my selected line is copied. The memory keeps its own history.” |
| 40–58 | In Jokes, open the seeded material and compare two endings. | “A version is separate from the original and performance feedback follows the version.” |
| 58–70 | Rehearse the demo set. Reveal a punchline with Space and exit with Escape. | “Stage mode keeps the next line out of sight until I want it.” |
| 70–80 | Review Reading hour and confirm its timer. | “A command proposes a workflow. The main process checks the plan before effects.” |
| 80–90 | In Study, search a term from the demo course and open its page text. | “The source stays visible so I can check what the app found.” |

## Trace one Journal save

1. The React editor in `journal.tsx` keeps editable state. A draft carries a stable UUID, local day and revision. The day represents the writer’s calendar choice independently of the creation timestamp.
2. `preload.ts` exposes a typed function that invokes `desk:journal`. Page code receives no general filesystem or shell capability. TypeScript helps callers, but an IPC payload is still untrusted.
3. `desk-main.mts` checks the sender frame and argument count. `journal-store.mts` validates the operation with Zod. A save checks the stored revision inside a transaction, preserves creation time, updates summary and entry, records previous content, manages media and bounds history.
4. SQLite commits before the UI can acknowledge success. A stale save must preserve the local text for recovery. Verify by reopening the synthetic entry, comparing its selected date and reading its earlier revision. A commit and a recoverable draft are different states.

## Five decisions to defend in an interview

1. **Keep privileged operations in Electron main.** Native dialogs, SQLite and launch adapters need Windows access. A narrow preload lets a renderer ask for specific actions. Runtime validation costs extra code and limits what a compromised renderer can request. Review navigation, sender checks and every new IPC operation together.
2. **Require exact launch approval.** `intent.mts` maps names and aliases locally, suggests small spelling corrections and returns choices on ambiguity. `runner.mts` builds an ordered preview. `editor-trust.mts` records the canonical path and a file identity derived from Windows metadata. `execution.mts` rechecks the plan and dispatches applications with an empty argument list and shell disabled. A file replacement can require another approval. Metadata is not a publisher signature. A handoff cannot guarantee the destination loaded.
3. **Use separate local stores.** A stable ID joins related content without duplicating full private entries. Transactions and revision checks protect individual edits. Cross-database operations require reconciliation, so a deleted linked item may become unavailable. A local file is easy to back up and still requires access controls.
4. **Rank before quoting.** `knowledge.mts` parses PDFs in a worker, indexes overlapping chunks with SQLite FTS5 and scopes the query to one course. Lower default FTS rank sorts first, with row ID breaking ties. Quoted phrases constrain adjacency. Page filters apply before limiting results. A displayed extract must occur in a ranked passage. Text overlap does not establish truth. See [measured limits](benchmarks.md).
5. **Restore to a separate destination.** `backup.mts` copies closed SQLite stores through the SQLite backup API, checks integrity and foreign keys, and records user versions and SHA-256 digests. A temporary sibling becomes visible at the destination only after checks succeed. This uses extra disk space and avoids replacing the original. A checksum detects accidental changes, not malicious re-signing of a manifest.

## Three observed improvements

- **Finding a workflow.** Local requests such as “please open LA” and “vibecode shuru karo” now resolve. Holdout target matches improved from 0/8 to 8/8 in the synthetic corpus.
- **Finding a page.** PDF.js extraction now joins lowercase continuations after line-end hyphens. Page constraints and quoted phrases raised first-page accuracy from 21/27 to 27/27.
- **Refusing false positives.** The earlier query treated “queue priority” in quotation marks as unordered terms. The revised absent-result score rose from 4/5 to 5/5. The same small fixture cannot establish accuracy on real textbooks.

## Reproducible checks

From app, run `node --test intent.test.mjs knowledge.test.mjs cloud.test.mjs backup.test.mjs` and `node knowledge.bench.mjs`. See [backup and privacy](privacy.md), [third-party review](licenses.md) and [physical checks](hardware.md).
