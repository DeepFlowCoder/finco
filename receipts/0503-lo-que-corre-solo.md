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
- The rules that the terminal scripts and the app share are pinned in the same library (`scripts/lib/agentes-disco.mjs`), with the stand-in launchctl under a temporary HOME; nothing turns on by itself after installing or importing.

## note

The commit that carries this change is fbcc411, merged as pull request #31. It had no receipt; this one records it so the release notes can name it.
