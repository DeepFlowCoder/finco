// A stand-in `launchctl` for tests that open «Tu registro» through a real receiver process: the page reads
// launchd for the «Lo que corre solo» block, and a test must never ask this Mac's launchd. The stand-in
// answers every `print` the way launchd does for a service it does not know (exit 113) and refuses the rest.
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** `{HOME, PATH}` for a child process: a temporary home and a PATH whose first entry holds the stand-in. */
export function entornoConLaunchctlDeUtileria(carpeta, pathBase = process.env.PATH ?? "") {
  const bin = join(carpeta, "bin-utileria"), home = join(carpeta, "home-utileria");
  mkdirSync(bin, { recursive: true }); mkdirSync(home, { recursive: true });
  writeFileSync(join(bin, "launchctl"), '#!/bin/sh\ncase "$1" in print) exit 113 ;; *) exit 1 ;; esac\n');
  chmodSync(join(bin, "launchctl"), 0o755);
  return { HOME: home, PATH: `${bin}:${pathBase}` };
}

const ETIQUETAS_DE_AGENTES = ["com.finanzas-control.avisos", "com.finanzas-control.cfo", "com.finanzas-control.cfo-junta"];

/**
 * A stand-in `launchctl` that writes every call it gets to a log and answers `print` as launchd does for a service it does not
 * know. Put its `bin` first on the PATH of whatever is being installed or imported: that code cannot reach this Mac's launchd.
 */
export function launchctlQueRegistra(carpeta) {
  const bin = join(carpeta, "bin-registra"), log = join(carpeta, "llamadas-launchctl.log");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "launchctl"), `#!/bin/sh\necho "$*" >> "${log}"\ncase "$1" in print) exit 113 ;; *) exit 1 ;; esac\n`);
  chmodSync(join(bin, "launchctl"), 0o755);
  return { bin, log };
}

/**
 * What an install or an import may not leave behind: a call that loads or starts a job, or a plist of one of the three agents of
 * «Lo que corre solo» under `home`. `[]` when nothing was turned on. Shared by the install and the import tests, so one rule judges both.
 */
export function agentesEncendidos({ home, log }) {
  const found = [];
  const calls = existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : [];
  for (const c of calls) if (/^(bootstrap|load|enable|kickstart|submit)\b/.test(c)) found.push(`launchctl ${c}`);
  for (const label of ETIQUETAS_DE_AGENTES) {
    const plist = join(home, "Library", "LaunchAgents", `${label}.plist`);
    if (existsSync(plist)) found.push(plist);
  }
  return found;
}

/**
 * A stand-in finco package: `finco.app/Contents/Resources/bin/node` (this process's node) beside an `Info.plist` that carries the
 * identity `ops/dev/empaquetar.sh` writes. Put the returned `bin` first on the PATH: it is the node a job installed from there may
 * run on, the same one the app finds. Returns that `bin`.
 */
export function paqueteDeUtileria(carpeta) {
  const contents = join(carpeta, "paquete-utileria", "finco.app", "Contents"), bin = join(contents, "Resources", "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(contents, "Info.plist"), '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>local.finco.instalable</string></dict></plist>\n');
  if (!existsSync(join(bin, "node"))) symlinkSync(process.execPath, join(bin, "node"));
  return bin;
}

/**
 * A stand-in for macOS's `plutil`, for the tests of the wrappers that must run where there is none: set the returned path as
 * `FINCO_PLUTIL`. It prints the `CFBundleIdentifier` string it finds in the file named by its LAST argument and ignores the
 * operation and the key it was asked for, so it only serves the one-line stand-in packages (`paqueteDeUtileria`) and lets the
 * tests that pick a package reach their own assertions on any machine. What the real reader accepts and refuses is tested on a Mac.
 */
export function plistReaderStandIn(folder) {
  const reader = join(folder, "plist-reader-stand-in");
  if (!existsSync(reader)) {
    writeFileSync(reader, `#!/bin/sh\nfor last; do :; done\nsed -n 's|.*<key>CFBundleIdentifier</key><string>\\([^<]*\\)</string>.*|\\1|p' "$last" | grep .\n`);
    chmodSync(reader, 0o755);
  }
  return reader;
}
