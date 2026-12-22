---
receipt: 0515
clauses: [SPEC-privacy-finanzas§1]
code_sha: 6da3472
verifier: code
---

# 0515 — The server judges each commit

## red

The `privacidad` job squashed a pull request to its net diff (`git reset --soft`, then `privacy-gate.mjs --staged`), so a value
added in one commit and removed in a later one passed and stayed in public history; a push to `main` was not judged at all.
`privacy-gate.mjs` read only added text lines, so a binary passed unread, and its `catch` skipped a file when git failed. A fresh
clone has no `core.hooksPath`, so `.githooks/pre-push` did not run there. All reproductions used invented values.

## green

- `node --test scripts/lib/juzgar-commits.test.mjs scripts/lib/privacy-gate.test.mjs scripts/lib/hooks-ruta.test.mjs scripts/lib/self-audit-hooks.test.mjs => 21 pass, 0 fail` @ 6da3472.
  The per-commit judge refuses an invented 18-digit run added in a middle commit and removed in the last, while the net diff
  of the range no longer holds the file; a binary carrying one is refused outside the closed list (`site/media/*.png|mp4`,
  `site/fonts/*.woff2`) and passes inside it; text that replaces a binary file is read whole; a git failure refuses naming the
  commit or the file; an unset, relative or hook-less `core.hooksPath` is an alarm in `self-audit` that fails the audit, skipped on the server; names with a space or a non-ASCII character are read, and a patch that adds fewer lines than git counts refuses.
- Mutants (each applied to the code, seen failing, then reverted; their output was kept outside the repository): reading only the tip commit, dropping the binary refusal,
  swallowing a git failure in the judge and in the gate, letting a binary pass the gate, reading a relative or unset path as ok,
  and treating every changed binary as unreadable each fail the test that owns the fact.
- Who signed is judged on the server too (the maintainer's choice): `--identidad completa` for pull requests from this repository (author and committer must be the publishing account, GitHub's own committer is accepted), `--identidad committer` for pushes to `main`, nothing for a fork; findings name the commit and the role, never the address. Only the private marker list stays local.
- The job runs `node scripts/juzgar-commits.mjs --desde <base> --hasta HEAD` on `pull_request` and on each push to `main`; the
  recognizer's identifier classes are unchanged, and the private marker list stays off the runner.

## note

- `scripts/lib/frescura-html.mjs` held a literal NUL byte, so git called the file binary and no gate ever read it; the NUL is now the
  `\0` escape, with the same value.
- Residual: the job runs the pull request's own copy of the judge, so a pull request that weakens it is judged by the weakened copy;
  review and the rule on `main`, which requires the `gate de privacidad (forward-only)` check, are what cover that.
- An allowlisted binary is not read: its path is the whole control.
- No real household data was opened.
