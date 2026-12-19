# Privacy, backup and rollback

## Local data

Journal text, earlier revisions, recoverable drafts, attached photo bytes, jokes, performances, preferences, workspaces, run history, approved executable paths and indexed course text are stored locally. SQLite files and exported writing are **not encrypted by FloorBoard**. Hidden previews limit accidental display. People or software with access to the Windows account may read the files. An index can contain an entire extracted page. Removing an index leaves the selected original documents intact. Logical deletion cannot erase older backups or exported copies. Check any legacy archive separately.

The verification and demo profiles are separate from normal use. Use fictional data only. Never use the daily profile for screen recordings. Keep local profiles, crash reports, command logs, private paths and backups outside the repository. Protect storage with Windows account controls and owner-managed device encryption. Do not grant general folder access to fix a single missing file.

## Optional integrations

Local resolution needs no key. Cloud interpretation requires explicit configuration and per-request consent. The displayed request includes the command and workspace IDs and labels. Labels themselves may be sensitive. Never paste private writing into the command bar. Decline if uncertain. When enabled, secrets rely on Electron safeStorage and a local encrypted configuration. A failed request can consume budget. Test cancellation and invalid credentials with mocks. Do not enable a live provider to verify this release.

Grant only the exact executable you selected. Review the absolute path, revoke unused approvals, and confirm run details. Opening an approved website or file hands it to another program with its own privacy policy. The application cannot revoke content already sent. Microphone and camera are optional and require separate owner permission.

## Make a verified local copy

With Node 24 and locked dependencies, open PowerShell in app. **Close all FloorBoard windows and stop writers first.** Verify that the source is the exact intended profile. The historical project launcher uses `..\.run\FloorBoard-data`; an installed build can use a different userData path. Point the source only at that exact directory. For validation use a disposable local profile and a protected output directory outside the project.

```powershell
node backup.mts backup "D:\Fixture\Desk" "D:\Fixture\Snapshot-01"
node backup.mts restore "D:\Fixture\Snapshot-01" "D:\Fixture\Recovered-01"
```

Each destination must be new and its parent must exist. Do not create it below the source. Exit code zero and a nonzero database count indicate verified copies. For an existing owner profile compare the count and manifest names with the source before relying on the copy.

The CLI accepts workspaces.sqlite, runs.sqlite, courses.sqlite, editors.sqlite, private.sqlite and jokes.sqlite. Managed attachments live in SQLite. Cloud settings and reservations in intent.sqlite are deliberately excluded. Original PDFs, executable files, external exports, model weights, browser storage and other profile settings must be retained separately. The backup contains paths and executable approvals. Restore only a trusted snapshot to the same trusted environment. A restored search index may refresh against external files. Keep original fixtures available when testing it.

The manifest records format, timestamp, database names, SHA-256 digests and SQLite user versions. Some stores use internal schema tables instead of user_version. Digests are not signatures. Never restore untrusted snapshots. Symbolic links, hard-linked input files, unknown manifest names, SQLite sidecars and existing destinations are rejected. A validation failure leaves the original untouched. If sidecars persist, do not delete them. Preserve the entire directory and obtain SQLite recovery assistance.

## Safe rollback drill

1. Save a fictional entry with photo, a joke, a workflow and a searchable document in the old build. Quit cleanly and take a snapshot.
2. Restore into a new sibling. Use a disposable Windows account or VM with only fixture resources. Launch the test executable with `--user-data-dir="D:\Fixture\Recovered-01"`. Verify the profile location first. Compare record counts, photo, history, aliases and approvals. Do not launch real resources.
3. Upgrade that copy only. Quit and reopen. Compare the same data. Corrupt a duplicate snapshot and confirm a nonzero exit with no restored profile.
4. For rollback exit the new build and restore the original snapshot into another empty directory. Open only that version-compatible copy with the older executable. Never downgrade a migrated database in place. Reconfigure cloud separately only if authorized.
5. Keep failed or interrupted staging directories isolated until reviewed. Preserve originals. No automated cleanup should touch a working profile.
