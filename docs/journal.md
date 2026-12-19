# Journal walkthrough

## Try it with fictional data

1. Enter the demo profile. Press Ctrl+N, select Memory, type a single line, then press Ctrl+Enter. Open the receipt. A title is optional.
2. Set a day in the past. Under Details, add a mood and tag. Paste, drop or choose a small PNG or JPEG, add a caption and press Ctrl+S. Leave the journal and return. Find the memory using the calendar and tag filter. The day is a local calendar string, independent of the creation timestamp.
3. Change the text, save, then open History. Restore the previous version. It becomes a new revision. The version you just left stays in history.
4. Select a sentence in Edit mode, choose Turn selection into joke and review the linked draft before saving. Create Director’s Cut instead to start a separate story with room for scenes, alternate endings and production notes.
5. Choose Export. With no list selections this uses the open page. With selections it uses the checked entries in selection order. Preview the output and choose a new destination. The default omits photos, captions, tags, mood, place, people, context, reminders, references and production notes. Dates, titles, body, scenes and alternate endings are part of the writing. Check the text itself for sensitive information. The folder option includes original images and any embedded metadata.

## Save and recovery path

- journal.tsx stores the current edit in memory. It schedules a SQLite draft checkpoint during typing and a serialized commit after 900 ms idle. Ctrl+S, Back, Ctrl+Enter, Escape, controlled close and route changes flush pending edits. The first Escape in focus mode leaves focus mode.
- The journal bridge passes a validated action through the main-frame-only desk IPC handler. journal-store.mts owns the main-process transaction. It verifies the expected revision, writes an independent recovery checkpoint, then updates the entry, photos, revision history and draft removal together. A failed commit rolls back the entry and leaves the checkpoint when the checkpoint itself succeeded. Stale writes fail instead of replacing new content. Save a copy gives the draft a new ID.
- private.sqlite holds notebook_schema v1, notebook, notebook_media, notebook_history and notebook_drafts. Existing private archive entries except jokes are copied once in a transaction. The separate original archive remains unchanged. The new and legacy copies do not synchronize. Deleting one does not delete the other or previous backups. The older .fbjournal archive format does not include the new tables. Use a complete SQLite-aware profile backup for recovery.
- Managed photo bytes stay in the database as validated data URLs. Old revisions share photo IDs. A photo removed from the current version may remain referenced by up to 20 prior revisions. Emptying an individual trash item permanently deletes its current and historical journal rows, managed photos and pending drafts. This does not securely erase disk bytes or delete original files. Linked jokes and stories are independent records.
- Journal data is local and unencrypted. Avoid shared profiles and untrusted links. Read mode renders a small Markdown subset as React text elements. Link markup is displayed without navigation. Print and export use separate native save dialogs, refuse to overwrite existing paths and never load remote media. Markdown exports are plain files. Review raw Markdown before opening it in external renderers.

## Evidence and remaining checks

Run node --test journal.test.mjs from app. Tests exercise the old schema, rollback on bad legacy data, exact mixed-script text, backdating, multiple entries per day, SQLite close/reopen, tags, captions, bounded revisions, trash, private export exclusions, stale edits, an injected failed commit and fictional artwork. These are storage and export-preview tests. They do not establish native file-picker behavior or a physical power-loss guarantee.

A crash before the first checkpoint can lose recent keystrokes. A full disk can prevent checkpointing too. Keep the window open on failed saves. Confirm recovered content before discarding a draft. Folder export can leave partial output if a later file fails. Check output before sharing. A PDF or study reference is text, not a live library relationship. The reminder is stored as a local date/time. No background alarm runs while FloorBoard is closed. Calendar anniversaries are opt-in for the current journal visit.

Limits are 200,000 characters per body, 12 photos per page, 5 MB per new JPEG or PNG, and 40 entries per export. Large media, printing, RTL editing and keyboard-only recovery should also be exercised manually on an isolated profile. Search scans text in the main process and the timeline displays 60 summaries at a time. This is a personal notebook, not an unbounded document index.

## Timings on this development machine

Run node journal.bench.mjs from app. A single Windows Node 24.21.0 run, while development was in progress, compared the preserved Archive path to JournalStore in separate disposable SQLite files. Both inserted 1,000 synthetic entries and then executed 30 exact substring queries for one known entry. The 95th percentile for insertion was 73.41 ms in Archive and 34.20 ms in JournalStore. The 95th percentile search was 55.30 ms and 33.11 ms respectively. Archive returns full validated entries and the benchmark filters those in JavaScript. JournalStore returns summaries from the matching records. These timings include synchronous storage work but exclude IPC, the editing debounce and rendering. They do not guarantee similar results on other devices.
