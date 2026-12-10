// Intención (pedido del capitán al hacer público finco sin su data): la lista privada de marcadores
// acusa por palabra entera, sin distinguir acentos ni mayúsculas, y jamás devuelve el texto que
// acusó. Los marcadores de abajo son inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { leerMarcadores, lineasConMarcador, rutaConMarcador, rutaListaPorOmision } from "./marcadores.mjs";

test("marcadores: palabra entera, sin distinguir acentos ni mayúsculas, y `~` para subcadena", () => {
  const m = leerMarcadores("# comentario\n\nAna\n~ejemplo.org\nÁgata\n");
  assert.equal(m.length, 3);
  assert.deepEqual(lineasConMarcador("hola\nla señora ANA vino\nbanana y mango\nmail: x@EJEMPLO.org\nproyecto agata", m), [2, 4, 5]);
  assert.equal(rutaConMarcador("tests/fixtures/agata/uno.json", m), true);
  assert.equal(rutaConMarcador("tests/fixtures/banana/uno.json", m), false);
});

test("marcadores: devuelve números de línea, nunca el texto que acusó", () => {
  const m = leerMarcadores("secreto-raro");
  assert.equal(JSON.stringify(lineasConMarcador("linea con secreto-raro adentro", m)), "[1]");
});

test("marcadores: la lista por omisión vive fuera de todo repo, bajo XDG_CONFIG_HOME o ~/.config", () => {
  assert.equal(rutaListaPorOmision({ XDG_CONFIG_HOME: "/x" }, "/h"), "/x/finco/marcadores-publicos.txt");
  assert.equal(rutaListaPorOmision({}, "/h"), "/h/.config/finco/marcadores-publicos.txt");
});
