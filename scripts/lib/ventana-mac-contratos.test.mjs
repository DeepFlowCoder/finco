// ventana-mac-contratos.test — contratos del paquete que la ventana de Mac lee como texto. Lo que la
// ventana hace en pantalla lo mide `tests/herramientas/falsar-ventana-mac.sh` en una Mac; acá sólo
// se fija que el menú «Ir» de la ventana y la barra de la app apuntan a los MISMOS destinos.
// Origen: los dos tests que vivían en `ventana-mac.test.mjs` antes de FINC-80 (retiro del motor
// de la carpeta con git), con la misma intención.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { pagina } from "./app-local/pantallas/marco.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SWIFT = join(RAIZ, "scripts", "ventana-mac");

test("⌘1 a ⌘4 llevan a los MISMOS cuatro destinos, en el mismo orden, que la barra de arriba de la app", () => {
  const html = pagina({ titulo: "t", encabezado: "e", cuerpo: "c" });
  const barra = [...html.matchAll(/<a [^>]*href="(\/[a-z]+)"[^>]*>\s*(?:<svg[\s\S]*?<\/svg>)?\s*<span[^>]*>([^<]+)</g)]
    .slice(0, 4).map((m) => [m[2], m[1]]);
  assert.equal(barra.length, 4);
  const swift = readFileSync(join(SWIFT, "Destino.swift"), "utf8");
  const declarados = [...swift.matchAll(/\("([^"]+)", "(\/[a-z]+)"\)/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(declarados, barra);
});

test("«Novedades» es la ruta que sirve la app", async () => {
  const { RUTAS } = await import("./app-local/contrato.mjs");
  assert.match(readFileSync(join(SWIFT, "Destino.swift"), "utf8"), new RegExp(`static let novedades = "${RUTAS.novedades}"`));
});
