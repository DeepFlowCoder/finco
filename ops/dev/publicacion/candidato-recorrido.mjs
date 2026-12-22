#!/usr/bin/env node
// candidato-recorrido — what the journey workflow needs when it runs OUTSIDE a release (the daily run on main and a
// manual run on a branch), where no notes file and no version number exist yet:
//   version <previa>                     the label the candidate build carries: the next version after the published one.
//                                        The update engine refuses a version that is not newer than the installed one, so the
//                                        candidate can only be offered over the previous version with a higher label.
//   notas --version vX.Y --desde vA.B --sha <commit> --fecha AAAA-MM-DD
//                                        notes the previous version's reader accepts as the page of that version.
// Usage: node ops/dev/publicacion/candidato-recorrido.mjs version v1.9
import { parseArgs } from "node:util";
import { siguienteVersion } from "../../../scripts/lib/version.mjs";
import { notasParaPersonas } from "../../../scripts/lib/novedades.mjs";

export function notasDeCandidato({ version, desde, sha, fecha }) {
  const texto = `---
version: ${version}
desde: ${desde}
hasta: ${sha}
fecha: ${fecha}
---

# ${version}

## What's new

- A build of the main branch, offered only to the journey that rehearses the update.

## Fixes

- None.

Under the hood: 0 changes you don't see.
`;
  // The reader skips notes it cannot read (`sin-notas`): fail here instead of in the middle of the journey.
  notasParaPersonas(texto);
  return texto;
}

if (import.meta.main) {
  const [orden, ...resto] = process.argv.slice(2);
  if (orden === "version" && resto.length === 1) console.log(siguienteVersion(resto[0]));
  else if (orden === "notas") {
    const { values: v } = parseArgs({ args: resto, options: { version: { type: "string" }, desde: { type: "string" }, sha: { type: "string" }, fecha: { type: "string" } }, strict: true });
    if (!v.version || !v.desde || !/^[0-9a-f]{40}$/.test(v.sha ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(v.fecha ?? "")) { console.error("uso: candidato-recorrido notas --version vX.Y --desde vA.B --sha <commit> --fecha AAAA-MM-DD"); process.exit(2); }
    process.stdout.write(notasDeCandidato(v));
  } else { console.error("uso: candidato-recorrido version <previa> | notas --version … --desde … --sha … --fecha …"); process.exit(2); }
}
