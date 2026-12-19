# Notebook storage performance

Run `node measure.mjs` from the app directory. The script runs one fresh Node process per storage design, builds a disposable fixture under the app directory and removes only that fixture. It never opens the user's profile.

Measured on Windows 10.0.26100, Intel Core i7-6600U, 8 GiB RAM, Node 24.21.0. These are local observations, not a guarantee for another machine.

| Operation | Previous archive | Journal and Jokes |
| --- | ---: | ---: |
| First combined read after setup, ms | 26.0 | 15.9 |
| Memory capture, median / p95 ms | 55.45 / 76.15 | 51.00 / 64.00 |
| Joke capture, median / p95 ms | 80.40 / 99.43 | 34.92 / 39.45 |
| Memory search, median / p95 ms | 0.40 / 0.78 | 6.71 / 8.05 |
| Joke search, median / p95 ms | 0.34 / 0.36 | 1.82 / 2.97 |
| Idle Node working set, MiB | 162.5 | 122.6 |

Each fixture starts with 1,000 memories and 1,000 jokes of roughly 200 characters each, without images. The current fixture imports those same synthetic rows through the migration APIs. Each capture writes another short sentence to SQLite. Each search checks that the keyword returns exactly ten hits. Two warmups precede twenty timed iterations. The median averages the middle pair and p95 uses nearest rank. RSS was sampled after 750 ms idle and explicit garbage collection. First read excludes loading modules, creating fixtures and migration.

Search does more work in the new design. The old baseline is a lower bound computed by filtering cached body strings by type in memory. The journal now queries SQLite and returns summaries. Jokes searches cached material across fields and versions. New search times therefore should not be described as a speedup. Results exclude renderer, IPC, device integration, app startup and photo payloads. Recheck with representative attachments before scaling up the notebooks.

Packaged 0.2.1 hidden Electron walkthrough reached Today in 2,012 ms after packaging finished. Both input dispatch probes took 6 ms. During concurrent installer compression a separate run took 19,293 ms to Today. These are single observations under different load conditions. Dispatch timing excludes paint. Cold boot and whole-app idle memory need independent runs.
