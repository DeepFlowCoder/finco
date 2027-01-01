// The Mac window's Go menu as `scripts/ventana-mac/Destino.swift` declares it, read as text: the tests compare it with the
// app's own pages and with what the window's harness shows, all from this one reading.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SWIFT = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "scripts", "ventana-mac", "Destino.swift"), "utf8");

/** The `[nombre, ruta]` pairs of the list `static let <lista>` declares, in the order of ⌘1 to ⌘4. */
export function destinosDeLaVentana(lista) {
  const cuerpo = new RegExp(`static let ${lista}: \\[\\(nombre: String, ruta: String\\)\\] = \\[([^\\]]*)\\]`).exec(SWIFT)?.[1];
  if (!cuerpo) throw new Error(`Destino.swift declares no list ${lista}`);
  return [...cuerpo.matchAll(/\("([^"]+)", "([^"]+)"\)/g)].map((m) => [m[1], m[2]]);
}

/** The text `static let <nombre> = "…"` declares. */
export function constanteDeLaVentana(nombre) {
  const valor = new RegExp(`static let ${nombre} = "([^"]*)"`).exec(SWIFT)?.[1];
  if (valor === undefined) throw new Error(`Destino.swift declares no text ${nombre}`);
  return valor;
}
