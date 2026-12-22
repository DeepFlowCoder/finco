---
receipt: 0534
clauses: [SPEC-app-local§registro]
code_sha: e55bf9af94c7bfbd7236893525c887a145ba4888 27d01b4b1f917d27745953faf20f4f7af459cb06
verifier: code
---

# 0534 — Two changes nobody sees on 1.8, kept out of the notes' fixes

## red

Commit e55bf9a un-exported the permission helpers that the household-mode code no longer needed, so a test that counted exports went green. Nothing on screen changed. Commit 27d01b4 kept the household header on pages that refuse an action, but the header had been lost only by d181f7f earlier in the same unreleased range, so 1.8 never showed the missing header. Neither change is something a person on 1.8 would notice, so neither belongs in the public «Fixes» list or in the app's «Arreglos».

## green

- `node --test scripts/lib/arnes-visual.test.mjs => 14 pass, 0 fail @ 55bf1f8`: the refusal pages keep the household header, the check that 27d01b4 added.
- `node --test scripts/lib/disco-cifrado.test.mjs scripts/lib/permisos-hogar.test.mjs => 11 pass, 0 fail @ 55bf1f8`: the permission helpers still set the household modes after e55bf9a removed their exports.
- `node --test scripts/lib/poda-continua.test.mjs => 8 pass, 0 fail @ 55bf1f8`: the prune check that e55bf9a edited.

## note

These two commits are covered by this receipt without a `novedad`, so the notes count them under «Under the hood» and print no bullet. The two line files they replaced were removed in the same change. Both commits are feat-or-fix subjects, and the release audit needs one receipt naming each code commit; this receipt names both.
