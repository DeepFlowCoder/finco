// ventana-mac-contratos.test — contracts of the package that the Mac window reads as text. What the window draws on
// screen is measured by the window's harness (`tests/herramientas/ventana-mac`) on a Mac; here we only check that the
// window's Go menu keeps the four destinations every household role sees in the app's top bar; the owner-only CFO is not in it.
// A shared book's four, and the header its pages carry, are checked against its pages in `libro-mac.test.mjs`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { pagina } from "./app-local/pantallas/marco.mjs";
import { destinosDeLaVentana } from "../../tests/herramientas/ventana-mac/destinos.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SWIFT = join(RAIZ, "scripts", "ventana-mac");

test("The native menu uses the four shared navigation shortcuts, never the owner-only CFO", () => {
  const html = pagina({ titulo: "t", encabezado: "e", cuerpo: "c" });
  const barra = [...html.matchAll(/<a [^>]*href="(\/[a-z]+)"[^>]*>\s*(?:<svg[\s\S]*?<\/svg>)?\s*<span[^>]*>([^<]+)</g)]
    .slice(0, 4).map((m) => [m[2], m[1]]);
  assert.equal(barra.length, 4);
  assert.deepEqual(destinosDeLaVentana("destinos"), barra);
});

test("Novelties is the route the app serves", async () => {
  const { RUTAS } = await import("./app-local/contrato.mjs");
  assert.match(readFileSync(join(SWIFT, "Destino.swift"), "utf8"), new RegExp(`static let novedades = "${RUTAS.novedades}"`));
});
