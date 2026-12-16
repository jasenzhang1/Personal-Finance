@AGENTS.md

## Git workflow (the owner's standing instructions)

- **Work on `main` only.** Never create a branch, worktree branch or pull request, whether the session is local (VS Code) or remote (phone / Claude Code on the web). If a session starts on another branch, switch to `main` (bring the work along) before committing.
- **Commit and push every change to `origin/main` without asking.** Pull (`git pull --rebase origin main`) before pushing if the remote moved.
- Run `npm run typecheck` and `npm test` before committing; fix failures rather than pushing broken code.

## Never commit personal data (this repo is PUBLIC)

- `.env*` (Plaid keys, `APP_SECRET`), `data/` (the SQLite database, backups, reconciliation scripts and exports), `Example/`, and any `*.xlsx`, `*.xls`, `*.csv` statements or spreadsheets. They are git-ignored: keep it that way, and never force-add them.
- Don't put real names, amounts, account numbers or employer details from the owner's finances into code, tests, comments or commit messages. Use made-up examples.
