# DFS Learn reference

For a first session, start with the [README](../README.md). Run the commands here from a built checkout unless indicated otherwise.

## How book search works

For PDFs, **Ask the book** uses the reader’s PDF engine to extract selectable text in batches on this computer. The session database keeps normalized text by PDF page number and resumes incomplete preparation when you reopen the form. Deleting a session removes its PDF and extracted text. Search supports up to 10,000 pages, 64,000 characters per page and 40 million normalized characters overall. These limits are independent of the 500 MB PDF upload limit. Images, scans without OCR and copying restrictions can prevent text extraction.

For EPUBs, Foliate.js parses the reading order and table of contents. DFS Learn renders reflowable text and local raster illustrations in a scrolling view. It skips embedded scripts, publisher styles, remote resources and interactive content. DRM and fixed layouts are unsupported. The 500 MB file limit also applies to EPUBs. The reader allows up to 20,000 archive entries and 1 GiB of declared uncompressed data. Individual text resources can be up to 8 MiB and images up to 24 MiB.

An EPUB location combines the section with a character offset. **Ask the book** splits each section into overlapping passages of up to 3,000 characters, with at most 10,000 passages per book. The same local tools use passage numbers in place of page numbers. A clickable chapter title jumps to the start of the cited passage. Deleting a session removes the saved book and its search text.

Each submitted question in a search branch starts one provider CLI process. It can make several model requests and use account quota. A temporary local MCP server exposes two read-only tools scoped to this book.

- `search_book` finds a literal phrase, ignoring case, from an optional starting page. Each of five searches can return up to four matching pages with one 200-character snippet each.
- `read_page` returns up to 3,000 characters at a time. Continuing a long page counts toward the six reads.

That allows up to 22,000 characters of newly retrieved book text per answer, in addition to the question, title and branch history. DFS Learn saves the search terms and page numbers with the answer. Page links are enabled only for pages that returned text. Check the passage yourself to confirm the claim. PDF page numbers count from the first page, including any front matter.

To test with signed-in Codex and Claude accounts, run `DFS_BOOK_LIVE=1 npx playwright test book-real.spec.ts` on macOS or Linux. This uses a synthetic PDF and up to two launches per provider. Set `DFS_BOOK_FORMAT=epub` alongside `DFS_BOOK_LIVE=1` to test a synthetic EPUB instead. Add `--grep codex` or `--grep claude` to run one provider.

## Install Codex alongside another version

The double-click launchers look for a private copy of Codex CLI `0.157.x` before checking your PATH. These commands leave your global installation in place. Skip them if you already have a compatible version on PATH and are signed in.

**macOS (Terminal)**

```sh
npm install --prefix "$HOME/.local/share/dfs-learn-cli" @openai/codex@0.157.0
"$HOME/.local/share/dfs-learn-cli/node_modules/.bin/codex" login
```

**Windows (Command Prompt)**

```bat
npm install --prefix "%USERPROFILE%\.local\share\dfs-learn-cli" @openai/codex@0.157.0
"%USERPROFILE%\.local\share\dfs-learn-cli\node_modules\.bin\codex.cmd" login
```

Finish signing in, then double-click **DFS Learn.command** in Finder or **DFS Learn.cmd** in File Explorer. If you use the command-line launcher directly on macOS or Linux, first run `export PATH="$HOME/.local/share/dfs-learn-cli/node_modules/.bin:$PATH"`. In Windows Command Prompt, use `set "PATH=%USERPROFILE%\.local\share\dfs-learn-cli\node_modules\.bin;%PATH%"`. For a custom installation, `DFS_CODEX_BIN` takes precedence and must point to an absolute executable path (use `codex.exe` on Windows).

Run `npm run dfs-learn -- doctor` to check the build, executable, version, flags, and login status without using model quota.

## Use Claude Code

Install the [Claude Code CLI](https://code.claude.com/docs/en/overview) and run `claude auth login` once. Use `claude auth status` to check the CLI login. The app uses your local sign-in. It never asks for credentials in the learning interface.

In **New session**, choose **Claude**. If the app was already running during login, click **Check again**. If you changed your PATH, restart the server. DFS Learn looks for `claude` or `claude.exe` on PATH and in your home folder's `.local/bin` directory. You can also set `DFS_CLAUDE_BIN` to the absolute path of a trusted executable.

The adapter checks for [restricted mode](https://code.claude.com/docs/en/cli-reference) and [structured output](https://code.claude.com/docs/en/headless). It starts in a temporary directory, disables session persistence, hooks and slash commands, and uses strict MCP configuration. Only a session with an approved workspace enables the Read, Glob and Grep tools. The app validates citations against that workspace.

## Use Agency CP

Install Agency CLI and run `agency cp` in a terminal to install Copilot and complete sign-in. In **New session**, select **Agency CP**. DFS Learn checks both CLIs without installing an engine or making a model call. It uses `AGENCY_COPILOT_PATH` if set, otherwise the `AGENCY_COPILOT_VERSION` directory or newest installed stable version under `~/.copilot-cli`. Sign-in and quota errors are reported when you ask a question. Leave **Model** blank for the CLI default or enter an ID your account can use.

Each answer uses one fresh headless invocation. DFS Learn passes the lesson context via stdin and reads the final answer from the CLI’s JSON event stream. It uses an empty Agency profile and does not give the model shell or write tools. Keep `DFS_LEARN_HOME` outside Git checkouts. For workspace questions, a local read-only MCP server can list folders and read numbered excerpts using the source viewer’s restrictions. Copilot does not run inside or trust the repository, and attaching a folder does not change the account or model configuration. The CLI may keep local logs; the Git account used to clone a repository does not select the model account.

## Try the demo

The demo opens a separate library in `.dfs-learn-demo` in your home folder. It uses a fixed answer for every question. Run the first command to start it and the second when you're finished.

**macOS or Linux**

```sh
DFS_LEARN_HOME="$HOME/.dfs-learn-demo" npm run dfs-learn -- open --provider mock
DFS_LEARN_HOME="$HOME/.dfs-learn-demo" npm run dfs-learn -- stop
```

**Windows (Command Prompt)**

```bat
set "DFS_LEARN_HOME=%USERPROFILE%\.dfs-learn-demo"
npm run dfs-learn -- open --provider mock
npm run dfs-learn -- stop
set "DFS_LEARN_HOME="
```

## Launcher

`npm run dfs-learn -- open` starts a background server or reuses the instance for the same data directory. The launcher sends the initial question and folder over a private Unix socket on Mac and Linux or a named pipe authenticated with a random token on Windows. Keep the data folder private to your user account. Command-line arguments may be visible to your local system and shell history. Enter sensitive questions directly in the browser.

On macOS and Linux, to run `dfs-learn` from any directory, link the executable from this checkout and keep the checkout in place. Add the `export` line to your shell profile if needed.

```sh
mkdir -p "$HOME/.local/bin"
ln -s "$PWD/packages/cli/dfs-learn.mjs" "$HOME/.local/bin/dfs-learn"
export PATH="$HOME/.local/bin:$PATH"
dfs-learn doctor
dfs-learn open
```

| Task                                       | Command                                                                       |
| ------------------------------------------ | ----------------------------------------------------------------------------- |
| Open a session for the current project     | `dfs-learn open --workspace "$PWD" --question "How does this project start?"` |
| Print a private browser link               | `dfs-learn open --no-browser`                                                 |
| Stop the current instance                  | `dfs-learn stop`                                                              |
| Run in the foreground on an available port | `dfs-learn serve --port 0 --no-browser` or `npm start` from the checkout      |

Keep launch links private. Each works once and expires after ten minutes. The server listens on loopback for a single local user. Avoid forwarding its port or exposing it through a tunnel.

## Launch from a coding agent

Install the launcher on your PATH first. A shell-capable agent running on the same machine can then use the [DFS Learn skill](../skills/dfs-learn/SKILL.md) to open a question in your browser. You approve the workspace and start generation there. You choose the provider in the browser, regardless of which agent opened the app.

For a personal installation, run these commands from the DFS Learn checkout.

```sh
mkdir -p "$HOME/.agents/skills"
cp -R skills/dfs-learn "$HOME/.agents/skills/"
```

For a project installation, copy the folder to `.agents/skills/dfs-learn` or Copilot's `.github/skills/dfs-learn`. Restart the host and ask it to open a DFS Learn session. See [Codex skill discovery](https://developers.openai.com/codex/skills/) and [Copilot skill locations](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills) for host-specific details. The [acceptance report](acceptance.md) records which hosts were checked.

## Settings and troubleshooting

Each new session defaults to **Codex**. Choose **Claude** or **Agency CP** before clicking **Start learning** to switch. All branches, retries and revisions use the saved provider. Start a new session to switch providers. Choose a **Model** and **Reasoning effort** below the provider, or leave either at its CLI default. Changing the model resets effort. Models without reported effort levels disable that menu. If the CLI cannot list models, you can still enter a model ID or leave it blank.

Choose your answer language in **Preferences**. Use **Session settings** to rename a session, change its workspace, model, effort, or language, or delete the whole session. New model and effort choices apply to future requests. Queued runs and earlier revisions keep their original settings. Deleting a branch has an undo action. Deleting a session is permanent.

| Environment variable | Default          | Purpose                                                                      |
| -------------------- | ---------------- | ---------------------------------------------------------------------------- |
| `DFS_LEARN_HOME`     | `~/.dfs-learn`   | Private SQLite data and server state                                         |
| `DFS_PROVIDER`       | `codex`          | Normal mode offers all real providers. Use `mock` for demo answers only.     |
| `DFS_NO_BROWSER`     | unset            | Set to `1` to print the private link without opening a browser               |
| `DFS_CLAUDE_BIN`     | `claude` on PATH | Absolute path to Claude Code                                                 |
| `DFS_AGENCY_BIN`     | `agency` on PATH | Absolute path to the Agency CLI executable                                   |
| `DFS_CODEX_BIN`      | `codex` on PATH  | Absolute path to a trusted local executable                                  |
| `DFS_TIMEOUT_MS`     | `180000`         | Maximum generation time in milliseconds                                      |
| `DFS_PROMPT_LIMIT`   | `48000`          | Character budget for the assembled prompt. Older excerpts are clipped first. |

- **Browser didn't open?** Use the printed link. Double-click the launcher again for a fresh one.
- **Installed Codex after opening DFS Learn?** If **Start learning** stays disabled after setup, run `npm run dfs-learn -- stop` from the project folder and double-click the launcher again. This lets the server pick up your new installation.
- **Wrong provider or settings?** A running server keeps its startup environment. Stop it with the same `DFS_LEARN_HOME` and start again, or choose a separate directory. A session keeps the provider it was created with.
- **Generation failed or was interrupted?** The previous successful answer stays available. Check the error and use **Retry** when ready. DFS Learn never automatically resubmits an interrupted question.
- **Need a backup?** Stop the server and copy the entire data directory to secure storage. Only one server can use a directory at a time. Large trees and long revision histories increase the cost of loading and saving a session.

## Workspace access and sources

In **New session** or **Session settings**, click **Choose folder**. Pick a recent project or browse from your home folder. The filter searches the current folder by name. Open the project and click **Use this folder**. For hidden folders, symlinks, or projects outside your home folder, enter the absolute path directly in the browser.

Browsing lists folder names one level at a time. It makes no model calls. Confirm the resolved path when you click **Start learning** or **Save**. To disconnect a project, click **Clear folder** beside the path, then **Save** and confirm.

Wait for active runs to finish or cancel them before switching folders. Changes apply to future generations. Earlier citations still open against the folder used for that answer.

The app rejects overlapping data and workspace folders and checks for project Codex configuration and hooks. It runs Codex with read-only permissions, ignores user configuration and rules, and disables web search, hooks, plugins, apps, and subagents. Review your installation and any managed settings. Use only trusted local projects. The working directory is a starting point for reads, and the model service may receive source excerpts.

The source viewer accepts ordinary UTF-8 files up to 512 KiB. Each excerpt is limited to 200 lines and 24,000 characters. The viewer excludes symlinks, hidden paths, and common credential files. Those filters apply to the viewer. They cannot limit every file the model can inspect. When the current file hash differs from the recorded hash, the viewer marks the source stale and shows the current text. It doesn't archive historical file contents.

## Testing

After `npm ci` and `npm run build`, run the deterministic checks. They use temporary databases and make no real model calls.

```sh
npm test
npm run test:e2e:mock
npm run test:e2e:cli
```

Run `npm run test:e2e:desktop` to exercise the double-click launcher with a temporary data folder. The desktop workflow runs on macOS and Windows. The other suites use Unix fixtures.

To check the installed Agency wrapper without spending model quota on macOS or Linux, set `DFS_TEST_REAL_AGENCY_BIN` to the absolute `agency` executable and run `npm test`. The wrapper launches a synthetic Copilot engine that checks the received permissions and echoes a fresh marker from stdin.

Browser tests default to installed Google Chrome. To use bundled Chromium, run `npx playwright install chromium` and set `DFS_BROWSER=chromium`.

### Live acceptance

To exercise the real Agency CP provider, set `DFS_LEARN_AGENCY_LIVE=1` and run `npm run test:e2e:agency`. This authorizes two launches: a grounded fixture question and a follow-up without the workspace. It uses your Agency account and may incur costs.

To check Claude with two real launches against a temporary repository and a follow-up, use `DFS_LEARN_CLAUDE_LIVE=1 npm run test:e2e:claude` on macOS or Linux. This uses your signed-in Claude Code account and may incur costs.

The Codex acceptance tests consume Codex quota. They resolve the installed CLI from PATH, use one worker, and make no automatic retries. Set `DFS_LEARN_TEST_MODEL` for a specific available model and `DFS_LEARN_TEST_EFFORT` for a supported reasoning level. One CLI invocation can involve multiple model requests.

Choose one command depending on the scope you want. The full acceptance command rebuilds and runs all deterministic checks before the live suite.

```sh
# General question only, after deterministic checks
DFS_LEARN_LIVE=1 DFS_LEARN_MAX_LIVE_RUNS=1 npm run test:e2e:live

# General question and temporary Git repository, after deterministic checks
DFS_LEARN_LIVE=1 DFS_LEARN_MAX_LIVE_RUNS=4 npm run test:e2e:live

# Full acceptance, including the four live launches
DFS_LEARN_LIVE=1 DFS_LEARN_MAX_LIVE_RUNS=4 npm run test:acceptance
```

Before release, check that L01–L04 passed with four distinct runs. Record the commit or staged tree, review the answers for grounding and synthesis, and compare the fixture hashes and Git status. A blocked or unrequested live suite leaves acceptance open.

Keep the ignored `artifacts/` directory private. Live evidence includes screenshots, bounded fixture answers, and run summaries. Raw live Playwright traces are disabled to avoid retaining credentials. Mock and fake-CLI failure traces stay local.

## Adding a provider

Implement [AgentProvider](../packages/agent-providers/index.ts) and register it in [server startup](../apps/server/main.ts) and the [session contract](../packages/contracts/index.ts). Update the browser's provider label. Translate provider output into normalized events and validate final answers with the [shared schema](../packages/contracts/index.ts). Keep provider-specific logic out of learning-core. Test cancellation, size limits, missing terminal events, and browser delivery.
