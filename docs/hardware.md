# Owner verification checklist

No physical tests are implied by mocked adapters. Use a spare Windows account with synthetic data, no keys, no personal documents, and closed unrelated windows. Leave hardware off until the owner consents to each device. Record OS build, CPU, RAM, device model, driver, screen topology and scale, app version/hash, timestamp, result and redacted evidence.

## Input and layout

- [ ] Voice. Verify missing worker and missing model fail clearly. Only after separate approval supply trusted local voice/whisper-cli.exe and voice/ggml-base.en.bin in the documented runtime resources. Try denied permission, silence, room noise, short phrase, hold/release, Escape, disconnect and minimize. Expect no action before review. Verify capture ends and no recording remains.
- [ ] Gesture. Use only an authorized local gesture/Scripts/python.exe environment. Test denial first. With consent check neutral hand, jitter, slow movement, sustained scroll, cooldown, poor lighting, disconnect, Stop, focus loss and minimize. Verify only the app viewer scrolls and the device indicator clears.
- [ ] Windows layout. Use one disposable editor that FloorBoard launches. Test zero, one and two candidate windows, cancellation, minimized state, monitor removal, negative coordinates and mixed-DPI monitors. Inspect the destination before accepting. Ambiguity should skip safely. No unrelated window may move.
- [ ] Accessibility. Review keyboard focus and Escape return at 100%, 125% and 150% Windows scale and 200% text zoom. Check light, dark, high contrast, long English/Urdu lines, composition, screen reader labels and 390 px narrow mode. Distinguish simulated screenshot sizes from actual monitor tests.
- [ ] Timer and power. On an authorized test device check pause, resume, sleep/wake, clock shifts, restart and missed reminders with a fictional timer. Record unsupported controls separately. Never change power policy for this check.

## Release and recovery

- [ ] Compare installer SHA-256 with the recorded artifact. Verify signature status. Do not bypass Windows protections or run elevated to force success.
- [ ] Install as a standard user in a clean x64 VM. Test offline launch from a Unicode path containing spaces, demo, restart, PDF page lookup, note and joke persistence, export exclusion and a timer-only workspace.
- [ ] Follow the [rollback drill](privacy.md). Test upgrade from a prior installer if available. Record lack of prior installer separately from migration tests. Interrupt a disposable upgrade, verify recovery, uninstall retaining data, then reinstall.
- [ ] Record startup and idle memory over several independent launches after warm-up with no other FloorBoard process running. Repeat on a disposable large profile. Report distributions with screen scale and power conditions. Do not infer hardware behavior from Node timings.
- [ ] Keep live cloud checks off unless explicitly approved. Use synthetic commands only. Preview the outgoing catalog and budget. If authorization is absent, record mock results separately and leave this unchecked.
