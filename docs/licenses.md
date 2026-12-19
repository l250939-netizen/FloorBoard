# Third-party inventory and review

Reviewed the app 0.2.0 npm lockfile. Counts include platform variants and development dependencies. The tracked lockfile describes installation inputs, not every binary or font in a released artifact.

| Direct dependencies | Locked version | License |
| --- | --- | --- |
| Electron | 42.11.18 | MIT plus bundled Chromium and component notices |
| Electron Forge CLI, Squirrel maker and Vite plugin | 7.11.2 | MIT |
| React and React DOM | 19.3.1 | MIT |
| TypeScript | 5.9.3 | Apache-2.0 |
| Vite | 6.4.6 | MIT |
| Zod | 4.6.7 | MIT |
| PDF.js distribution | 6.5.438 | Apache-2.0 with separate asset notices |
| Node, React and React DOM types | 24.19.5, 19.3.4, 19.3.0 | MIT |

Lock entries excluding the project root total 556. MIT 460, ISC 60, Apache-2.0 12, BSD-2-Clause 8, BSD-3-Clause 8, MIT OR CC0-1.0 3, BlueOak-1.0.0 2, CC-BY-4.0 1, CC-BY-3.0 1 and CC0-1.0 1. Check attribution for caniuse-lite and spdx-exceptions if redistributed.

Reproduce the metadata inventory from app.

```powershell
node -e "const p=require('./package-lock.json').packages; for(const [name,d] of Object.entries(p)) if(name) console.log(name,d.version,d.license)"
```

Before public distribution, inspect the actual portable directory, ASAR, unpacked PDF.js and native canvas dependencies, installer payload and Chromium notices. Include required license texts and acknowledgments for bundled JavaScript, images, fonts, maps and native code. Check transitive dependency advisories, including the historically deprecated tar and glob toolchain dependencies, with an authorized registry check. No online vulnerability scan or automated upgrade is claimed here. Do not ship optional Python, MediaPipe, speech binaries or model files without separate provenance and license checks. Treat signing and final notice completeness as release gates. This inventory does not grant a distribution license.

