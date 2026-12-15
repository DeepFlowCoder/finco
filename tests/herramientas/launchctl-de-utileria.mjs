// A stand-in `launchctl` for tests that open «Tu registro» through a real receiver process: the page reads
// launchd for the «Lo que corre solo» block, and a test must never ask this Mac's launchd. The stand-in
// answers every `print` the way launchd does for a service it does not know (exit 113) and refuses the rest.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** `{HOME, PATH}` for a child process: a temporary home and a PATH whose first entry holds the stand-in. */
export function entornoConLaunchctlDeUtileria(carpeta, pathBase = process.env.PATH ?? "") {
  const bin = join(carpeta, "bin-utileria"), home = join(carpeta, "home-utileria");
  mkdirSync(bin, { recursive: true }); mkdirSync(home, { recursive: true });
  writeFileSync(join(bin, "launchctl"), '#!/bin/sh\ncase "$1" in print) exit 113 ;; *) exit 1 ;; esac\n');
  chmodSync(join(bin, "launchctl"), 0o755);
  return { HOME: home, PATH: `${bin}:${pathBase}` };
}
