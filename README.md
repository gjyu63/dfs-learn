# DFS Learn

**Follow a question as far as you need, then pick up where you left off.**

DFS Learn is a local browser app for exploring a topic or a codebase with Codex. It keeps your questions and answers in a tree.

## Why a tree?

Say you ask how depth-first search works. The explanation makes sense until you get to this line.

> Return to the parent when the branch ends.

_How does the program remember where to return?_ The answer mentions the call stack. _What's a stack frame?_ A few questions later, you're reading about memory allocation and scrolling back through a long chat to find the sentence that started it all.

DFS Learn borrows its name and its approach from **depth-first search**. Select the sentence that caught your attention and ask a question about it. That opens a branch. When you return, the sentence is highlighted in the original answer.

![DFS Learn showing a tree of follow-up questions on the left and the original passage highlighted on the right](docs/dfs-learn.png)

_Back at the original question, with the call stack explored and the question about cycles saved for later._

## You decide how deep to go

Maybe you now understand how a stack frame keeps track of where to return. Do you also need to know where the stack lives in memory? For today's question, probably not.

**Resolve & return** means “I understand this.” **Blackbox & return** means “I can use this idea for now and look inside it later.” You can reopen either branch. Only you decide when the original question is answered.

## Try it

You'll need Git, Node.js 24.15 or newer, and npm 11 on macOS or Linux.

```sh
git clone https://github.com/gjyu63/dfs-learn.git
cd dfs-learn
npm ci
npm run build
```

**Try the interface without an account.** The demo opens in your browser and returns the same sample answer for every question. It makes no model calls.

```sh
DFS_LEARN_HOME="$HOME/.dfs-learn-demo" npm run dfs-learn -- open --provider mock
```

**Ask your own questions.** This build requires Codex CLI `0.157.x`. If you already use Codex, check `codex --version` first. If you need that version, [install it separately](docs/reference.md#install-codex-alongside-another-version).

```sh
codex login                          # Skip if already signed in
npm run dfs-learn -- doctor          # Check setup without using model quota
npm run dfs-learn -- open
```

### Your first session

1. Ask _How does depth-first search work?_ Leave the workspace blank and click **Start learning**.
2. Select a sentence in the answer. Choose **Ask about this** for a deeper explanation, or **Attach passage** to type _How does it remember where to return?_ and click **Add child**.
3. Follow another unfamiliar term, or use **Resolve & return** to pick up where you left off. You can also jump to any question in the tree.
4. Back at the original question, try **Synthesize**. Codex explains it again using what you've resolved along the way. The revision menu keeps the earlier answer available.

Opening the app, reading, navigating, and marking progress use no model quota. With Codex, each question, retry, regeneration, or synthesis can consume quota and may incur costs.

### Explore a codebase

Once the app is open, you can switch projects entirely in the browser. Try asking DFS Learn about its own code.

1. Click **New session** → **Choose folder**. Open the folder where you cloned `dfs-learn`, then click **Use this folder**. You can also pick a recent project.
2. Ask _When I ask a follow-up, how does DFS Learn decide what to send to Codex?_
3. Click **Start learning**, review the full folder path, and approve it.

Open a source reference to see the cited lines, then choose **Ask about this code** to start a branch from the excerpt. A verified reference means DFS Learn checked the file and line range. You still get to judge the explanation.

To switch projects in an existing session, open **Session settings**, choose a folder, and click **Save**. Earlier answers keep their original source links.

**Your sessions live on your computer.** Codex may send questions and source excerpts to its model service. Use only trusted repositories you're allowed to share. Read-only mode limits writes. Codex may still read files outside the selected folder.

## Come back later

Run `npm run dfs-learn -- open` again and choose a saved session from the menu. Questions, answers, and progress are stored in `~/.dfs-learn`. The sample command above keeps its sessions separate in `~/.dfs-learn-demo`.

To stop the background server, run `npm run dfs-learn -- stop`. For the sample, use `DFS_LEARN_HOME="$HOME/.dfs-learn-demo" npm run dfs-learn -- stop`.

## Further reading

- [Launcher, settings, backups, and troubleshooting](docs/reference.md)
- [Start a session from a coding agent](docs/reference.md#launch-from-a-coding-agent)
- [How DFS Learn works](docs/dfs-learn-tech-spec.md) · [Run the tests](docs/reference.md#testing) · [Acceptance results](docs/acceptance.md)
