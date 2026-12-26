# Contributing to finco

Thank you for wanting to improve finco. It is a personal tool for keeping a household's finances from its
bank statements, and it lives in this repository: day-to-day work, discussion and releases happen here, in
public. That has one consequence that matters more than everything else:

**never paste real data into an issue, a pull request, a comment or a commit.** That means no bank
statements, no figures from your ledger, and no accounts, names or emails from your household. To reproduce a
problem, use a synthetic fixture (`tests/fixtures/`) or describe the shape of the data without its value.
What is published here cannot be undone: deleting the comment or the branch does not remove it from history
or from copies already made.

## Before you write code

- **Does it fit?** [`STRATEGY.md`](STRATEGY.md#vision) states the project's vision and the lines a change must align with or resist; it is
  the public test for accepting or declining a contribution.
- **A small change** (a typo, a one-line fix, a missing test) can go straight into a pull request.
- **A big change** (a new screen, another bank, another statement format, touching the ledger model or the
  installer) needs an issue **first**, where we agree whether it fits and how. A big pull request without a
  prior issue is closed with an invitation to open one.
- A question or a loose idea? There are issue forms for a **problem**, an **idea** and a **question**.
  Security problems do not go in an issue: see `SECURITY.md`.

## Preparing the change

1. Fork the repository and create a branch with a short name (`fix-payment-rounding`).
2. Read `AGENTS.md`, the `docs/agentes/` file for the area you touch and any skill under `.agents/skills/`
   that `AGENTS.md` points to for it: they are the project's rules and their reasons.
3. Run the tests, which need neither real data nor a network:

   ```sh
   node --test $(node scripts/tandas.mjs rapidas)
   node --test $(node scripts/tandas.mjs lentas)
   ```

4. If your change calls for a receipt (the proof that you verified something), mint its number with
   `node scripts/recibo.mjs nuevo <slug>`; never type it by hand.
5. Turn on the hooks from your main checkout with
   `git config core.hooksPath "$(git rev-parse --show-toplevel)/.githooks"`. The path is absolute so that every
   worktree of your clone runs the same hooks, whatever its own branch holds. On your fork the pre-push checks that
   what you push descends from finco's history and runs the privacy detector on it; it is a mechanical floor, not a
   permission to paste data. The pre-commit also runs the fast test batch (about a minute and a half) and refuses
   the commit when it fails; `git commit --no-verify` skips it, and CI runs the batch either way.
6. Commit messages and pull request titles use the form `type(scope): summary` (`fix`, `feat`, `docs`, `test`,
   `refactor`, `chore`), in English.
7. Raise the pull request through [no-mistakes](https://github.com/kunchenguid/no-mistakes): push with
   `git push no-mistakes` instead of `git push`, let its pipeline finish, and keep the Pipeline section it
   writes in the pull request description. A pull request raised any other way fails the
   `PR must be raised via no-mistakes` check and is not reviewed until it passes.

## How a contribution is handled

- The maintainer's AI agents read each issue and pull request, answer it, and review the whole diff against the
  issue or the description. Their replies say so at the top. They ask for changes or recommend accepting.
- A pull request from an account that has not contributed before waits for the maintainer to **approve the
  CI run**; nothing runs until then. You do not need to ask.
- CI runs on GitHub's machines, never on the maintainer's: the fast suite, the privacy detector on every commit the
  pull request adds (its lines, its message and any binary file outside a short closed list) and on the pull request's
  title and body, and the no-mistakes check. The slow suite runs when the change is merged into `main`. The detector
  judges each commit on its own, so a later commit that removes the value does not clear the check: rewrite the commit
  that added it. If it flags something you already pushed, say so through the private channel in `SECURITY.md`
  before going on.
- **Only the maintainer merges**, with a squash. What does not fit is closed with the reason.
- A new rule or a change in behavior comes with the test that would fail without it.

## Limits so that review stays possible

- **At most 3 open pull requests per account** at a time. Close or finish one to open another.
- **After 14 days without activity** a reminder is left on the pull request; if 14 more days pass without a
  reply, it is closed, and you can reopen it when you pick it up again.
- There is no CLA and no assignment form: your contribution is published under the project's MIT license
  (`LICENSE`).

## What is not accepted

Real data of any person; npm dependencies (the project has no `package.json`; the only exception is
`.github/tipos/package.json`, used only by CI for type checking); changes that send household data off the Mac;
and changes that turn off or work around the privacy detector.
