#!/bin/bash
# Finder doesn't always inherit the same PATH as a developer shell.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin"
private_bin="$HOME/.local/share/dfs-learn-cli/node_modules/.bin"
if [ -x "$private_bin/codex" ]; then export PATH="$private_bin:$PATH"; fi
cd -- "$(dirname -- "$0")" || exit 1
if ! command -v node >/dev/null; then
  echo "DFS Learn needs Node.js 24.15 or newer. See the setup steps in README.md."
  exit 1
fi
exec node packages/cli/dfs-learn.mjs open
