---
receipt: 0503
clauses: [SPEC-app-local§lo-que-corre-solo]
code_sha: 79a3cca
verifier: code
novedad: The Mac window's Tu registro shows «Lo que corre solo»: avisos, CFO and the weekly meeting, each on, off or unknown, and you turn each one on or off after a confirmation that says what it does and how often it runs.
---

# 0503 — Lo que corre solo: the agents switches in the app

## red

Turning avisos, CFO or the weekly meeting on or off meant running a terminal command. The app could not show whether an agent was on, and a change could land on an agent installed from another folder without anyone noticing.

## green

- `node --test scripts/lib/agentes-app.test.mjs => 46 pass, 0 fail @ 79a3cca`. The confirmation is tied to the state that was read, a second read decides, an agent from another folder is named, and a refused save names its author.
- `node --test scripts/lib/agentes-terminal.test.mjs scripts/lib/nada-se-enciende-solo.test.mjs => 11 pass, 0 fail @ 79a3cca`; two Mac-only tests are skipped on the Linux crew machine. The terminal test pins the wrappers and the rules the app shares (`scripts/lib/agentes-disco.mjs`) under a stand-in launchctl and a temporary HOME. `nada-se-enciende-solo.test.mjs` pins only installing: nothing turns on after it. No test pins importing a folder or a zip; the import code never calls launchctl, but nothing checks that.

## note

The commit that carries this change is fbcc411, merged as pull request #31. It had no receipt; this one records it so the release notes can name it.
