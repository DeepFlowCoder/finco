// ventana-mac-contratos.test — contracts of the package that the Mac window reads as text. What the window draws on
// screen is measured by the window's harness (`tests/herramientas/ventana-mac`) on a Mac; here we only check that the
// window's Go menu and the app's top bar point to the SAME destinations.
// Moved here from `ventana-mac.test.mjs` when the git engine was retired; same intent.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { pagina } from "./app-local/pantallas/marco.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SWIFT = join(RAIZ, "scripts", "ventana-mac");

test("⌘1 to ⌘4 lead to the SAME four destinations, in the same order, as the app's top bar", () => {
  const html = pagina({ titulo: "t", encabezado: "e", cuerpo: "c" });
  const barra = [...html.matchAll(/<a [^>]*href="(\/[a-z]+)"[^>]*>\s*(?:<svg[\s\S]*?<\/svg>)?\s*<span[^>]*>([^<]+)</g)]
    .slice(0, 4).map((m) => [m[2], m[1]]);
  assert.equal(barra.length, 4);
  const swift = readFileSync(join(SWIFT, "Destino.swift"), "utf8");
  const declarados = [...swift.matchAll(/\("([^"]+)", "(\/[a-z]+)"\)/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(declarados, barra);
});

test("Novelties is the route the app serves", async () => {
  const { RUTAS } = await import("./app-local/contrato.mjs");
  assert.match(readFileSync(join(SWIFT, "Destino.swift"), "utf8"), new RegExp(`static let novedades = "${RUTAS.novedades}"`));
});
