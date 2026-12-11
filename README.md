# DFS Learn

Explore questions depth first in a local browser. See [the specification](docs/dfs-learn-tech-spec.md) for the acceptance plan.

Use Node 24.15+ and npm 11 on macOS or Linux. Run `npm ci`, `npm run build`, then `npm start`. Open the one-use loopback link printed in the terminal. Keep it private. Stop with Ctrl-C. Data lives in `~/.dfs-learn`; set `DFS_LEARN_HOME` to a dedicated private directory for a separate instance.

For M0, run `npm test` and `npm run test:e2e:mock` after building. The tests use temporary databases and no model calls. Browser tests default to installed Google Chrome. For bundled Chromium run `npx playwright install chromium` and set `DFS_BROWSER=chromium`.

## Exploring a tree (M1)

Start a session, ask follow-ups, and use the tree or breadcrumbs to revisit any branch. Drag the dotted background to pan. Use the tree controls to zoom, fit or collapse branches. Resolve or accept a blackbox to return to the parent. Reopen a node to keep exploring. The trash icon removes a branch with undo. Session settings allow permanent session deletion. The mock provider returns a fixed DFS example.

Run `npm run build && npm test && npm run test:e2e:mock` for M01, M02, M04 and M05, including a real restart.

## Codex integration (M2)

The default provider uses a signed-in `codex-cli 0.157.x` on PATH. Run `codex login` separately. To use the deterministic sample instead, set `DFS_PROVIDER=mock` before starting the server. Use separate data folders for the two providers. The server checks CLI flags and login status before use. Set `DFS_TIMEOUT_MS` (default 180000) to bound each run. Use Cancel or Retry in the browser. Each new question, regeneration or explicit retry can consume quota. There are no automatic retries by the app.

Run the build, unit and mock tests first, then `npm run test:e2e:cli` for the fake process. The opt-in smoke test is `DFS_LEARN_LIVE=1 DFS_LEARN_MAX_LIVE_RUNS=1 npm run test:e2e:live`. It uses the installed CLI and an empty temporary directory. Set `DFS_LEARN_TEST_MODEL` only if needed. Evidence goes under ignored `artifacts/`. A CLI launch may involve multiple requests. No fixed price is assumed.

The adapter uses ephemeral, noninteractive read-only execution, ignores user configuration and rules, and disables web search, hooks, plugins, apps and subagents. Use only reviewed local installations and trusted settings. The model may see supplied context. The sandbox does not guarantee read isolation.

## Context and history (M3)

Select text in an explanation and choose **Ask about this**. Resolve and return to see the passage highlighted. **Synthesize** requests a new answer using resolved children and separately labeled blackboxes. Use the revision menu or the original-answer link to revisit earlier explanations. The 48,000-character prompt budget is configurable via `DFS_PROMPT_LIMIT`. Older excerpts are clipped first. SQLite stores the revision manifest and learning records. Raw prompts are not saved.

The browser tests now cover M03, M06, M07 and M10. Restart with the same data directory to recover interrupted work. Retry is explicit. Only one server may own a directory. For a backup, stop the server and copy the entire private directory to secure storage. Live child and synthesis coverage is shared with the M4 fixture suite.

## Repository learning (M4)

Enter an absolute path or select a recent folder. Review the canonical path in the approval dialog. The session settings can disconnect or change it after active runs finish. This only changes future generations. Earlier references remain attached to the original folder. Answers, paths and prompts may contain proprietary information. Only use trusted repositories you are allowed to share with the configured model service.

The server rejects overlapping data and workspace folders and checks for project Codex configuration and hooks on the way to the Git root. Review other managed settings, tools, repository instructions and your installation before use. Read-only mode limits ordinary writes. The working directory does not confine reads. Never use this with hostile repositories. Verified sources confirm a location and file hash, not the interpretation. The viewer accepts ordinary UTF-8 files up to 512 KiB, 200 lines and 24,000 excerpt characters. It excludes symlinks, hidden paths and common credential files. It marks changed files stale and never archives old file contents.

M09 runs in the mock browser suite. After deterministic suites pass, run `DFS_LEARN_LIVE=1 DFS_LEARN_MAX_LIVE_RUNS=4 npm run test:e2e:live` for L01–L04. This creates a temporary Git fixture with a random marker and records before/after hashes, bounded fixture answers, browser screenshots and run summaries. Review the explanations for grounding, negative input behavior and synthesis. Treat missing access, quota and connectivity as blocked. The test does not retry. Keep the local artifacts private.
