# DFS Learn acceptance · 2026-12-11

The full acceptance command passed on macOS with Google Chrome, Node.js 26.0.0 and Codex CLI 0.157.0. The final tested Git tree matches implementation commit `fb7b22d`. The CLI used its default model and did not report a model ID.

| Check                                         | Result                                           |
| --------------------------------------------- | ------------------------------------------------ |
| TypeScript and production build               | PASS                                             |
| Unit and integration tests                    | PASS · 7 tests                                   |
| Mock browser scenarios M01–M11                | PASS · 7 Playwright tests                        |
| Controlled executable browser tests           | PASS · 2 tests                                   |
| Real browser scenarios L01–L04                | PASS · 4 distinct Codex processes                |
| Skill validation and isolated Codex discovery | PASS                                             |
| Real host-driven skill invocation             | NOT RUN · optional. Copilot CLI was unavailable. |

Independent review and browser testing covered each implementation milestone. The M3 live check used the M4 fixture workflow. Both complete live suites discovered the fresh marker, opened a verified source reference and preserved the four file hashes, Git HEAD and clean status. The child explanation connected negative inputs to a zero result before scaling. The synthesis incorporated that behavior in the service flow. The original answer and passage anchor survived a server restart.

## Live evidence

The table shows CLI-reported usage. Counts can include repeated context. They do not establish a price. The three acceptance stages used nine launches in all. Run-level JSON, fixture-only answers and screenshots stay under the ignored local `artifacts/` directory.

| Stage | Check | Run ID                                 | Input tokens | Output tokens | Seconds |
| ----- | ----- | -------------------------------------- | -----------: | ------------: | ------: |
| M2    | L01   | `ca4e27c4-8029-44bf-8c3b-0d49f2e00600` |        11600 |            78 |     5.4 |
| M3–M4 | L01   | `fb2ac6cc-3bdc-464c-9d2a-a8ea2b3f274f` |        11647 |            79 |     5.4 |
| M3–M4 | L02   | `e87ccc0f-50fb-48ec-b594-c40ad30fe3fe` |        35517 |           407 |    13.9 |
| M3–M4 | L03   | `da1a2ec7-07bf-4b55-964b-bd064f880845` |        36354 |           389 |    15.9 |
| M3–M4 | L04   | `f51bb86a-7aca-4d76-9780-c23620c84a74` |        37211 |           453 |    15.1 |
| M5    | L01   | `5a889c3b-18a1-4339-b10d-6a3d922f2d7b` |        11643 |            79 |     8.2 |
| M5    | L02   | `2fc18c31-d389-4fdd-b660-fbb55af67454` |        35611 |           403 |    14.1 |
| M5    | L03   | `26228ec3-26a4-48e8-909a-70852670c8cc` |        36277 |           409 |    13.9 |
| M5    | L04   | `bb131d34-8ef0-46ec-8f8b-19ec76b32320` |        37287 |           467 |    15.3 |

Run the [acceptance command](../README.md#acceptance-and-extension) to reproduce these checks with a new temporary repository. Each full run requires live authorization. These tests cover trusted local fixtures. They do not establish filesystem isolation for hostile repositories.
