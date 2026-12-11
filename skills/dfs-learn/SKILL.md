---
name: dfs-learn
description: Launch a local browser session for depth-first learning when the user wants to explore a concept or a repository through branching follow-up questions and track understanding.
---

# DFS Learn

Identify the root question. Include a workspace only if the learner wants local code context. Resolve the intended absolute folder on the learner's machine. Ask for clarification if the folder is ambiguous.

Check for `dfs-learn` on PATH. If missing, point to the DFS Learn checkout instructions in README.md. A remote shell cannot open the learner's local app.

Launch `dfs-learn open --provider codex --question "$question"` with the learner's question as one argument. For repository learning, also pass `--workspace "$absolute_folder"`. Use an argument array or safely quoted variables. Never evaluate question text as shell code.

If the browser did not open, share the printed one-use loopback link privately with the learner. They review the folder and start generation in the browser. Leave the learning tree and subsequent model calls to the app. Do not edit the workspace.
