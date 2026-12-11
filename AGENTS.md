# DFS Learn workflow

Create a focused Git commit for every meaningful milestone before moving on.
Review the staged diff and use a commit message that describes the outcome.

For each implementation milestone, run two independent checks before committing.

1. **Code review.** Have an agent who did not implement the change review the
   full milestone diff against the requirements. Fix confirmed issues and ask
   the reviewer to check the revised diff. Repeat until no blocking findings remain.
2. **End-to-end testing.** Have a separate agent exercise the affected workflows
   through the browser or launcher. Follow the acceptance criteria in
   [the technical specification](docs/dfs-learn-tech-spec.md) sections 10 and 11.
   Run deterministic tests first, then any required live tests. Fix failures and
   have the tester rerun the affected scenarios.

If a fix changes previously reviewed or tested behavior, repeat the affected
checks. Report the review outcome, tests run, and any blockers. Keep the
milestone open if a required check is blocked.
