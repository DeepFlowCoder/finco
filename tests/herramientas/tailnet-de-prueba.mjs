// tailnet-de-prueba — a stand-in `tailscale` program for tests that run finco's real readers of it: the door's
// `quienEsHogar` (`whois --json <ip>`) and «Aparatos»' `cuentasEnLaRed` (`status --json`). Both answers come from ONE
// invented tailnet in the shape `tailscale status --json` prints (ipnstate.Status), so a device's owner in `whois`
// is always the owner `status` lists. `whois` prints the WhoIsResponse of the device that holds the address; an
// address no device holds exits 1 with Tailscale's own message.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The administrator's tailnet with both households' people: the captain, the partner, two siblings, an invited cousin on no list, a tagged server. */
export const TAILNET_DOS_HOGARES = fileURLToPath(new URL("../fixtures/tailscale/tailnet-dos-hogares.json", import.meta.url));

/** The WhoIsResponse (`Node` is a tailcfg.Node, `UserProfile` the owner's profile) Tailscale prints for one device of `status`. */
function whoisDe(status, nodo, numero) {
  return {
    Node: { ID: numero, StableID: nodo.ID, Name: nodo.DNSName, User: nodo.UserID, Key: nodo.PublicKey,
      Addresses: nodo.TailscaleIPs.map((ip) => `${ip}/${ip.includes(":") ? 128 : 32}`), Hostinfo: { OS: nodo.OS, Hostname: nodo.HostName },
      ...(nodo.Tags ? { Tags: nodo.Tags } : {}), Created: nodo.Created, Online: nodo.Online, MachineAuthorized: true,
      ComputedName: nodo.HostName, ComputedNameWithHost: nodo.HostName },
    UserProfile: status.User[String(nodo.UserID)],
    CapMap: {},
  };
}

/**
 * Writes the stand-in under `dir` and returns its `bin` folder, to put first on PATH.
 * @param {string} dir  an empty temporary folder of the test.
 */
export function tailscaleDePrueba(dir, ruta = TAILNET_DOS_HOGARES) {
  const status = JSON.parse(readFileSync(ruta, "utf8"));
  const bin = join(dir, "bin"), whois = join(dir, "whois"), salida = join(dir, "status.json");
  mkdirSync(bin, { recursive: true });
  mkdirSync(whois, { recursive: true });
  writeFileSync(salida, JSON.stringify(status));
  [status.Self, ...Object.values(status.Peer ?? {})].forEach((nodo, i) => {
    for (const ip of nodo.TailscaleIPs) writeFileSync(join(whois, `${ip}.json`), JSON.stringify(whoisDe(status, nodo, 1000 + i)));
  });
  writeFileSync(join(bin, "tailscale"), `#!/bin/sh
case "$1 $2" in
  "status --json") exec cat '${salida}' ;;
  "whois --json") f='${whois}'/"$3".json; [ -f "$f" ] && exec cat "$f"; echo "no match for IP $3" >&2; exit 1 ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 });
  return bin;
}
