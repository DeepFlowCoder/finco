// The environment a rehearsal gives the finco package it opens, so «Tu registro» reads nothing of the Mac's user: a private HOME (no
// plist), the flag that makes this version's launchd reads answer «not loaded», and a Tailscale that is missing.
// A package older than the flag still asks the system's launchd by itself; only its Tailscale and files are covered here.
import { join } from "node:path";
import { crearCarpetaPrivada } from "./permisos-hogar.mjs";

export function entornoDeEnsayo(tmp) {
  const casa = join(tmp, "casa-de-ensayo");
  crearCarpetaPrivada(casa);
  // A candidate that does not exist is how the package's launcher (instalador/tailscale.sh) is told «Tailscale is not installed»: the page
  // degrades and nothing of the person's Tailscale is asked. It is a path, never program text.
  return { HOME: casa, FC_ENSAYO_DE_VERSION: "1", FC_TAILSCALE_CANDIDATES: join(casa, "sin-tailscale") };
}
