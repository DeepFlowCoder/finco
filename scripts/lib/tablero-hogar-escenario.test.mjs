// tanda: rapida
// Intent: FINC-106 idea 3, small version. The board's recommendation (panel «Deuda por cuenta») links to
// «Armar escenario» and says which moves are kept; the read-only phone gets no link. Synthetic household only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { leerTableroHogar } from "./tablero-hogar-disco.mjs";
import { seccionDeuda } from "./tablero-hogar-pantalla.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("la recomendación del tablero lleva a «Armar escenario» y dice qué se guarda; el teléfono no la enlaza", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tablero-escenario-"));
  try {
    const db = join(dir, "l.sqlite");
    await sembrarHogar(db, { raiz: RAIZ, variante: "completo" });
    const ctx = {
      rutas: { db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
      raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {},
    };
    const html = manejar({ metodo: "GET", ruta: RUTAS.tablero, consulta: {}, ctx }).cuerpo;
    const i = html.indexOf('data-seccion="t-deuda"');
    assert.ok(i >= 0);
    const deuda = html.slice(i, html.indexOf("data-seccion=", i + 10));
    assert.match(deuda, /data-armar-escenario>[^]*?<a class="ir" href="\/escenario">Armar escenario →<\/a>/);
    assert.match(deuda, /sólo se conserva el nivel y cuánto de lo mixto y de lo sin categoría cuenta como necesario/);
    const t = leerTableroHogar({ dbPath: db, raiz: dir, hoy: HOY, bitacora: ctx.bitacora }).tablero;
    assert.doesNotMatch(seccionDeuda(t, { montos: true }), /Armar escenario/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
