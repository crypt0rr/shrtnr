# Repository instructions

These rules apply to every change in this repository.

## Open a pull request for every change

- Work on a dedicated branch. Never push changes directly to the default branch.
- Open a pull request (PR) for every feature, fix, refactor, dependency update, documentation change, or other modification. Open a draft PR for unfinished work. Update the existing PR when continuing the same change.
- Explain what changed, why, and how you verified it. Report any checks you skipped or that failed. Include the PR URL in your handoff.
- If you cannot open a PR, report the blocker and provide the branch, proposed title, and PR description. The work remains incomplete until the PR exists.

## Keep issues traceable

- Search open issues before starting. Reference every issue the change addresses in the PR description.
- For each issue fully resolved by a PR targeting the default branch, use a separate closing reference such as `Closes #42` or `Fixes #57`.
- For partial work, use `Refs #42` and explain what remains. If the PR targets another branch, reference the issue there and add the closing reference to the final PR into the default branch.
- Verify that the PR links to the correct issues. If no issue applies, explain the motivation in the PR.

## Keep README.md short and useful

- Write for someone deploying the app for the first time. Explain what it does, list prerequisites, and show the shortest tested path to creating a working short link.
- Use clear headings and copyable examples. Link to longer guides for advanced configuration, architecture, and troubleshooting.
- Update affected instructions in the same PR. Check commands and links, remove stale steps, and keep the README easy to scan.
