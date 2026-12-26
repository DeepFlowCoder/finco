// compilar-arnes — builds the window's harness: the window's sources, the ones the package build compiles
// (`ops/dev/empaquetar.sh`), minus the window's own `main.swift`, with this folder's `main.swift` in its place. Only a Mac
// has AppKit to compile it. Returns `spawnSync`'s result; the binary is at `destino` when its status is 0.
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const VENTANA = join("scripts", "ventana-mac");

export function compilarArnes(destino) {
  const fuentes = readdirSync(join(RAIZ, VENTANA)).filter((n) => n.endsWith(".swift") && n !== "main.swift").sort().map((n) => join(VENTANA, n));
  return spawnSync("swiftc", ["-O", "-swift-version", "5", ...fuentes, join("tests", "herramientas", "ventana-mac", "main.swift"), "-o", destino], { cwd: RAIZ, encoding: "utf8" });
}
