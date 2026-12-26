// Intent: FINC-218 part primera-cifra. With income, a card and a statement but no movements this month, the
// board's «Hoy» opens with the figures that exist and one dashed line instead of the dash block; the gap stays
// declared (sin dato no es cero). Fixture: the invented household variant «sin-actividad».
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("sin lo libre de hoy, las cifras que existen abren Hoy y una línea punteada dice por qué falta", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sin-libre-"));
  try {
    const db = join(dir, "l.sqlite");
    await sembrarHogar(db, { raiz: RAIZ, variante: "sin-actividad" });
    const ctx = {
      rutas: { db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json"), aplicado: join(dir, "aplicado.json"), etiquetas: join(dir, "etiquetas.json") },
      raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {},
    };
    const html = manejar({ metodo: "GET", ruta: RUTAS.tablero, consulta: {}, ctx }).cuerpo;
    const hoy = html.slice(html.indexOf('data-seccion="hoy"'));
    const iCifra = hoy.indexOf('data-kpi="a-deuda"');
    const iLinea = hoy.indexOf("data-sin-libre");
    assert.ok(iCifra > 0 && iLinea > iCifra, "«A deudas al mes» va antes que la línea de lo libre");
    assert.ok(hoy.includes('data-kpi="deuda"') && hoy.includes('data-kpi="libre"'));
    assert.doesNotMatch(hoy, /class="grande sin"/, "el guion grande ya no se dibuja");
    assert.match(hoy, /Lo libre de hoy aparece con tus movimientos del mes: cárgalos en «Actualizar hoy» o espera el estado de cuenta\./);
    assert.match(hoy, /no hay movimientos del mes en curso/, "la razón del hueco sigue dicha");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
