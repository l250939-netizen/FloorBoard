# FloorBoard 0.2 release log
- [x] Baseline Windows x64, Node 24.21.0 npm 11.19.0 Electron 42.11.18. Git master without commits, untracked original files. TypeScript and 110/110 tests (zero skipped) passed before source edits. Isolated baseline smoke exited 0. See docs/screenshots/before.png.
- [x] Prior experience: views.tsx put writing under a tools disclosure after workflows, forced titles, treated Joke as a label, offered no draft recovery and immediately deleted entries. Old form → private:archive → archive.mts → JSON rows in private.sqlite → list and client filter. Preserve legacy tool and tables.
- [x] Integrated desk and notebooks. Typecheck passed.
- [x] Verified portable app, installer artifact, docs and automated checks.
- [x] Desk, capture, Journal, Jokes integrated in desk.tsx, desk-main.mts, journal*, jokes*, main.ts, bridge.ts, preload.ts. Kept legacy copies, no live migration. Study clock, deterministic retrieval, cancel and approval revocation added.
- [x] npm.cmd run typecheck clean. npm.cmd test 127/127 after repairing a positional test fixture. Dev Electron desktop walkthrough passed. Reviewed draft screenshots. Condensed joke editor and collapsed practice panel.
- [x] Forge portable package built. Squirrel failed during CreateZipFromDirectory because ignore-scripts omitted the local 7-Zip selector. Inspected and ran node script/select-7z-arch.js in node_modules/electron-winstaller.
- [x] Verified installer retry and node verify-windows.mjs. Automatic review quota stopped the first packaged smoke attempt. Retried after reset. See ../.run/desktop-windows.log and ../.run/installer-retry.log.

0.2.1 Windows x64. Typecheck and 127/127 tests passed. Forge installer built, unsigned. Two packaged walkthroughs and the three-launch restart test passed on synthetic profiles. See docs/release.md and docs/performance.md. Daily launcher unchanged. Next gate is isolated Windows install, upgrade and recovery per docs/hardware.md.
