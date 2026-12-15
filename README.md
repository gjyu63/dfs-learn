# DFS Learn

**Follow a question as far as you need, then pick up where you left off.**

DFS Learn keeps related questions and answers in a tree. Use it inside your coding agent or open the local browser app.

## Branch inside your coding agent

Open this trusted checkout as a local project with Node.js 24.15+ available. In a fresh chat, invoke the [DFS skill](.agents/skills/dfs/SKILL.md) with `$dfs` in Codex or `/dfs` in Claude Code and GitHub Copilot. The separate `dfs-learn` skill still launches the browser.

| Client                                     | Open a branch                                                                                   | Return or jump                                                           |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Codex Desktop                              | Creates a sidebar chat when the app tools are available                                         | Switches directly or gives a chat link                                   |
| Claude Code Desktop                        | Follow the new-chat link, choose the same local checkout and submit                             | Use the original tab or the supplied `claude --desktop --resume` command |
| GitHub Copilot app                         | Follow the new-session link, choose **Current checkout** and submit                             | Find the original chat in Chats by topic or its DFS marker               |
| Codex, Claude Code and GitHub Copilot CLIs | Run the supplied `codex`, `claude` or `copilot -i` command in a fresh terminal in this checkout | Switch tabs or run the supplied resume command for a saved session       |

1. Try `/dfs How does recursion remember where to return?` (in Codex, `$dfs How does recursion remember where to return?`). If a link doesn't open, paste the provided join prompt into a new local chat with the same client. The branch appears in the tree when linked.
2. Ask normally to stay in that chat. Use `/dfs What is a stack frame?` to branch again.
3. Try `/dfs blackbox` to accept an assumption for now, `/dfs resolve` when you understand, or `/dfs back` to leave the status alone. Each points back one level.
4. Use `/dfs tree` to see the questions, `/dfs goto 1.1` to revisit one, `/dfs reopen` to clear its status, and `/dfs goto 0` for the original chat. `/dfs synthesize` explains the current topic using notes from resolved and blackboxed children.

Each provider keeps its own trees. The skill needs a local session UUID, shell access and the same writable home directory in each chat. It stores IDs, questions, selected context, statuses and notes in `~/.dfs-learn/threads/dfs.sqlite`. The host retains the transcripts and may charge for model use. Deleting a chat can leave a broken reference. Keep join prompts private. The skill never starts the web server.

Run `node --test tests/integration/dfs-skill.test.ts` to exercise the helper with temporary databases and simulated chat IDs. To check a real client, follow the steps above, reopen the original session and confirm the saved tree. See the host guides for [Codex sessions](https://learn.chatgpt.com/docs/developer-commands?surface=cli), [Claude Code Desktop](https://code.claude.com/docs/en/desktop), [Copilot app links](https://docs.github.com/en/copilot/how-tos/github-copilot-app/open-with-deep-links) and [Copilot CLI sessions](https://docs.github.com/en/copilot/how-tos/copilot-cli/use-copilot-cli/chronicle).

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

After a one-time setup, double-click the launcher in the project folder. It starts DFS Learn and opens your default browser. Open it again whenever you want to come back.

| On      | How to start                       |
| ------- | ---------------------------------- |
| macOS   | **DFS Learn.command** in Finder    |
| Windows | **DFS Learn.cmd** in File Explorer |
| Linux   | Run `npm run dfs-learn -- open`    |

You can keep a Finder alias or Windows shortcut on your desktop. Leave the original file in the project folder. A terminal window may appear during startup. Once the browser opens you can close it.

### One-time setup

Install Git, Node.js 24.15 or newer, and npm 11. Run these commands in Terminal on Mac or Command Prompt on Windows.

```sh
git clone https://github.com/gjyu63/dfs-learn.git
cd dfs-learn
npm ci
npm run build
```

`npm ci` uses your configured npm registry. The lockfile pins versions and integrity hashes without pinning a registry host, so the same checkout works with a corporate mirror or the public feed. When updating dependencies, choose versions already available in the corporate mirror.

Set up whichever provider you want to use. You can have more than one installed.

- **Codex** (default) uses Codex CLI `0.157.x`. If you need a compatible version, [install it separately and sign in](docs/reference.md#install-codex-alongside-another-version).
- **Claude** uses [Claude Code](https://code.claude.com/docs/en/overview). Sign in once with `claude auth login`. See [Claude setup](docs/reference.md#use-claude-code) for details.
- **Agency CP** uses the headless `agency cp` command. Install Agency CLI and sign in from a terminal. See [Agency CP setup](docs/reference.md#use-agency-cp).

**Just curious?** [Try the demo without an account](docs/reference.md#try-the-demo). It returns a fixed sample answer and makes no model calls.

### Your first session

Choose a provider below the question box. That choice stays with the session, even if you change project folders. Start a **New session** to use a different provider.

Leave **Model** and **Reasoning effort** at their defaults, or pick a model and then choose how much effort it should spend on each answer. The options come from your selected provider. You can change both in **Session settings** for future answers.

1. Ask _How does depth-first search work?_ Leave the workspace blank and click **Start learning**.
2. Select a sentence in the answer. Choose **Ask about this** for a deeper explanation, or **Attach passage** to type _How does it remember where to return?_ and click **Add child**.
3. Follow another unfamiliar term, or use **Resolve & return** to pick up where you left off. You can also jump to any question in the tree.
4. Back at the original question, try **Synthesize**. Your chosen provider explains it again using what you've resolved along the way. The revision menu keeps the earlier answer available.

Look for **Explore next** under each answer. Your provider suggests three questions in the same run that writes the answer. Click one to ask it as a child. If you've already asked it, **Open** takes you back to that branch. Older answers have a **Suggest three follow-ups** button that runs your provider once and leaves the original answer intact.

Opening the app, reading, navigating, and marking progress use no model quota. Each question, retry, regeneration, or synthesis can consume quota and may incur costs.

### Explore a codebase

Once the app is open, you can switch projects entirely in the browser. Try asking DFS Learn about its own code.

1. Click **New session** → **Choose folder**. Open the folder where you cloned `dfs-learn`, then click **Use this folder**. You can also pick a recent project.
2. Ask _When I ask a follow-up, how does DFS Learn decide what to send to the model?_
3. Click **Start learning**, review the full folder path, and approve it.

Open a source reference to see the cited lines, then choose **Ask about this code** to start a branch from the excerpt. A verified reference means DFS Learn checked the file and line range. You still get to judge the explanation.

To switch projects in an existing session, open **Session settings**, choose a folder, and click **Save**. Earlier answers keep their original source links.

**Your sessions live on your computer.** Your provider may send questions and source excerpts to its model service. Use only trusted repositories you're allowed to share. Read-only mode limits writes. The CLI may still read files outside the selected folder.

## Read a PDF or EPUB

In **New session**, choose **Read a book**, drop in a book (up to 500 MB), pick a provider, and click **Open book**. Reading needs no model calls. DFS Learn saves a local copy and your reading position in the session database. Deleting the session removes that copy and leaves the original file alone.

PDFs keep their page layout. For a DRM-free, reflowable EPUB, use the chapter menu and arrows to move through the book. Open **Reading appearance** to adjust text size, line spacing, or the Paper, Sepia and Night themes. Your position and highlights follow the text as it reflows.

**For a passage**, select a few lines and click **Ask AI**. Check the quotation, type your question or choose **Explain this passage**, then click **Ask AI** to send it. The provider gets the book title, page numbers or chapter name, quoted text and your question. Follow-ups include the discussion on that branch. Each new quotation starts its own branch. The original file stays on your computer.

**For a question across chapters**, click **Ask the book**. Try *Where does the author first define consistency, and which example later shows it breaking down?* The reader prepares a searchable copy of the text locally the first time. You can type while it works. No AI call happens until you click **Search book**.

The agent picks search terms, follows clues, and reads relevant excerpts. Each answer gets up to five searches and six reads. The provider receives your question, title, branch context and retrieved text. Click a PDF page or EPUB chapter citation to jump to the source, or expand **Book search** below the answer to check the searches and passages consulted. Search can miss things, especially in diagrams or unusual layouts. Follow-ups in this branch can search again.

Expand the discussion for more room, or click **Go to quote** to find the passage. **Resolve & return** takes you up one level and eventually back to the book. Click a yellow highlight or open **Question tree** to revisit a discussion.

Both kinds of questions need selectable text. For a scanned PDF, run OCR first. EPUBs use a simplified layout that skips publisher styles, scripts and remote resources. You can quote up to 4,000 characters at a time.

## Come back later

Double-click the launcher again and choose a saved session from the menu. Questions, answers, and progress are stored in `.dfs-learn` in your home folder.

To stop the background server, run `npm run dfs-learn -- stop`.

## Further reading

- [Launcher, settings, backups, and troubleshooting](docs/reference.md)
- [Start a session from a coding agent](docs/reference.md#launch-from-a-coding-agent)
- [How DFS Learn works](docs/dfs-learn-tech-spec.md) · [Run the tests](docs/reference.md#testing) · [Acceptance results](docs/acceptance.md)
