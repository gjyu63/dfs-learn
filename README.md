# DFS Learn

Explore questions depth first in a local browser. See [the specification](docs/dfs-learn-tech-spec.md) for the acceptance plan.

Use Node 24.15+ and npm 11 on macOS or Linux. Run `npm ci`, `npm run build`, then `npm start`. Open the one-use loopback link printed in the terminal. Keep it private. Stop with Ctrl-C. Data lives in `~/.dfs-learn`; set `DFS_LEARN_HOME` to a dedicated private directory for a separate instance.

For M0, run `npm test` and `npm run test:e2e:mock` after building. The tests use temporary databases and no model calls. Browser tests default to installed Google Chrome. For bundled Chromium run `npx playwright install chromium` and set `DFS_BROWSER=chromium`.

## Exploring a tree (M1)

Start a session, ask follow-ups, and use the tree or breadcrumbs to revisit any branch. Drag the dotted background to pan. Use the tree controls to zoom, fit or collapse branches. Resolve or accept a blackbox to return to the parent. Reopen a node to keep exploring. The trash icon removes a branch with undo. Session settings allow permanent session deletion. The mock provider returns a fixed DFS example.

Run `npm run build && npm test && npm run test:e2e:mock` for M01, M02, M04 and M05, including a real restart.
