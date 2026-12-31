// The environment a rehearsal gives the finco package it opens, so «Tu registro» reads nothing of the Mac's user: a private HOME (no
// plist), the flag that makes this version's launchd reads answer «not loaded», and a Tailscale that is missing and records every ask.
// A package older than the flag still asks the system's launchd by itself; only its Tailscale and files are covered here.
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crearCarpetaPrivada } from "./permisos-hogar.mjs";

export function entornoDeEnsayo(tmp) {
  const casa = join(tmp, "casa-de-ensayo");
  crearCarpetaPrivada(casa);
  const tailscale = join(casa, "tailscale-de-ensayo");
  const consultas = join(casa, "tailscale.consultas");
  // 127 is how the package reads «Tailscale is not installed», so the page degrades instead of asking the person's Tailscale.
  writeFileSync(tailscale, `#!/bin/sh\necho "$*" >> '${consultas}'\nexit 127\n`, { mode: 0o700 });
  chmodSync(tailscale, 0o700);
  return { HOME: casa, FC_ENSAYO_DE_VERSION: "1", FC_TAILSCALE_CANDIDATES: tailscale, consultasDeTailscale: consultas };
}
