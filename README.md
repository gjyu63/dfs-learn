# DFS Learn

Explore questions depth first in a local browser. See [the specification](docs/dfs-learn-tech-spec.md) for the acceptance plan.

Use Node 24.15+ and npm 11 on macOS or Linux. Run `npm ci`, `npm run build`, then `npm start`. Open the one-use loopback link printed in the terminal. Keep it private. Stop with Ctrl-C. Data lives in `~/.dfs-learn`; set `DFS_LEARN_HOME` to a dedicated private directory for a separate instance.

For M0, run `npm test` and `npm run test:e2e:mock` after building. The tests use temporary databases and no model calls. Browser tests default to installed Google Chrome. For bundled Chromium run `npx playwright install chromium` and set `DFS_BROWSER=chromium`.
