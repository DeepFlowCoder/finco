---
name: privacy-gate
description: Use when changing the privacy gate (pre-push, recognizers, texto-pr, juzgar-commits, privacidad job) or when it flags a push or PR.
user-invocable: false
metadata:
  internal: true
---

## Privacy gate details (the rules that always apply stay in AGENTS.md, «This is the public home»)
This continues the hook rule there, quoted from its last sentences: A
tracking ref only excuses commits when it descends from the public root. **Turn it on from the main checkout with an
ABSOLUTE path**, `git config core.hooksPath "$(git rev-parse --show-toplevel)/.githooks"`: every worktree shares
that setting and a relative `.githooks` resolves in each worktree's own tree, so a branch without the hook runs no
guard at all. A destination that is not a `finco` repository passes untouched, except in a clone whose `origin` is
one (a local gate with an opaque path is judged by the origin); an annotated tag is judged like a commit, and in
someone else's fork the identity rule and the mandatory list do not apply. The **`pr-texto`** check reads each PR's
title and body as DATA (`scripts/texto-pr.mjs`, with `pull_request` and no secrets): it only runs the detector,
because the private list is not on the runner. The recognizer also flags what identifies a person or a machine (`finance-recognizers.mjs`: e-mail addresses,
home-folder paths, `*.ts.net` names), each judged against a CLOSED list of invented values and the noreply
hosts; the only exemptions by pattern are the reserved TLDs, the `@2x.png` image suffix and every account
under `users.noreply.github.com`, and a new legitimate string joins a list on purpose. Fixtures use only
invented data.
**The server judges too, so nothing depends on a hook**: the `privacidad` job runs `scripts/juzgar-commits.mjs` over
every commit a pull request or a push to `main` adds, one by one (a value added and later removed stays in public
history), with the pre-push's own reading (`scripts/lib/leer-commits.mjs`) and no marker list. A binary file outside the closed
list in `scripts/lib/binarios-permitidos.mjs` is refused unread, a git failure refuses naming the commit, and `self-audit`
flags a clone whose `core.hooksPath` is unset, relative or holds no pre-push hook.
Who signed is judged there too, for the account that publishes: author and committer on a pull request from this repository,
the committer alone on `main` (GitHub's own committer is accepted), never on a fork; the private marker list stays local.
The rule on `main` requires the check named `gate de privacidad (forward-only)`
(the `name:` of the `privacidad` job): renaming the job changes the rule.
