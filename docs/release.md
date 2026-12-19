# FloorBoard 0.2.1 • Windows x64 release report

**Portfolio demo passes.** Run `.\Demo.cmd` from the app directory. Follow the [90-second walkthrough](engineering.md). For an empty, independent profile run `& ".\Open Clean Profile.cmd"`. The existing daily shortcut still launches the previous version.

**Windows release candidate passes the build and packaged journey gates.** Electron Forge produced the portable folder and Squirrel installer. Both use the existing Electron architecture. Squirrel supports per-user installation and keeps distribution within the Forge build.

**Production distribution withheld.** The installer has no signature. Installation, upgrade, retained-data uninstall, reinstallation and full recovery on a separate Windows system have yet to pass. Keep the earlier portable folder and closed-profile backup. Never point the demo at personal data.

## Artifact

Relative to the app directory, the installer is `out/windows/make/squirrel.windows/x64/FloorBoard-0.2.1-x64-Setup.exe`. Size 165,778,944 bytes. Authenticode returned NotSigned. SHA-256 follows.

    59B65DE9C6B9D8AF89E53BE26FCC020275D00F64F70619AB9E8CE13E44E29051

Verify locally with `Get-FileHash .\out\windows\make\squirrel.windows\x64\FloorBoard-0.2.1-x64-Setup.exe -Algorithm SHA256`. Hashes identify this particular build. The original 0.1.0 baseline had no installer. A local 0.2.0 build is available for a separate upgrade rehearsal.

## Evidence

- [Before](screenshots/before.png) · [Today](screenshots/today.png) · [Capture](screenshots/capture.png) · [Timeline](screenshots/timeline.png) · [Journal](screenshots/journal.png) · [Writing](screenshots/writing.png)
- [Workshop](screenshots/jokes.png) · [Compare](screenshots/compare.png) · [Rehearsal](screenshots/rehearsal.png) · [Reveal](screenshots/reveal.png) · [Workflow preview](screenshots/preview.png) · [Study](screenshots/study.png) · [PDF source](screenshots/source.png)
- [Command and PDF benchmarks](benchmarks.md) · [Notebook performance](performance.md) · [Privacy and restoration](privacy.md) · [Device and installation checklist](hardware.md) · [Dependency review](licenses.md) · [Changes](../CHANGELOG.md) · [Progress](../RELEASE_PROGRESS.md)

The original repository had no commit baseline. Work remains local and uncommitted. TypeScript passed. All 110 original tests passed before changes. The expanded suite passed 127 of 127 with zero skipped or cancelled. The 17 additional cases cover backup, notebook persistence, study timing, workflow cancellation and revocation, commands, retrieval and mocked cloud behavior. No lint script is configured. Windows CI awaits a remote run.

The first packaging attempt failed because a skipped install script left the 7-Zip architecture selector unconfigured. Running the local electron-winstaller selector fixed packaging. Inspection of 615 ASAR entries found no bundled profile databases, logs, private keys or test PDFs. The packaged SQLite and PDF worker paths worked. A standard font warning surfaced on the synthetic PDF. Invalid IPC payload tests deliberately generated validation errors.

The packaged walkthrough used generated profiles with spaces and Unicode, light and dark themes, narrow and desktop layouts and simulated zoom. Reviewed 23 current images. Three process launches verified Unicode photo captions, saved edits, revision recovery, linked joke creation, keyboard reveal, persistent set order and feedback tied to the performed version. Stage text excluded private feedback. The PDF check verified file format. File destinations and timer confirmation were simulated. No live app launches through saved personal workflows were tested.

## Reproduce

Use the [setup and verification commands](../README.md) first. For the extra restart check, run from app after packaging.

~~~powershell
npm.cmd install --prefix out/qa --no-audit --no-fund --ignore-scripts --save-exact playwright-core@1.66.1
node restart-check.mjs
~~~

## Remaining work

Follow the [owner checklist](hardware.md) before distribution. Real camera, microphone, display changes, sleep and wake, assistive technology and live providers remain unverified. Dedicated device calibration and diagnostics, global shortcut customization, background reminders and multiple rehearsal sets remain incomplete. Lexical retrieval still misses paraphrases. Notebook searches do more work and measured slower than the old cached filter. Legacy copies persist and writing is unencrypted. Test recovery on disposable copies before migrating any daily profile.
