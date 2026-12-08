// tanda: rapida
// Tests de la QUINTA causa del carril manual, `direccion-mal-leida` (SPEC-F2§MANUAL, recibo 0222),
// por la INTERFAZ PÚBLICA: el CLI `ingesta-pdf --manual` de verdad, con stdin, sobre un PDF con
// capa de texto fabricado desde una fixture SINTÉTICA y una base de descarte en un temporal.
//   node --test scripts/lib/correccion-direccion-cli.test.mjs
//
// El material: un estado de TARJETA (santander-crédito) cuyo abono es una devolución de comercio
// que ninguna ancla de crédito reconoce, así que cae al default de la tabla de composición — un
// ABONO leído como CARGO, la forma del defecto más frecuente del historial. Su hermana además
// pierde un cargo entero, para medir la combinación con `fila-ausente`.
//
// Es la versión de CI del bloque 8 de `tests/herramientas/falsar-correccion-manual.sh`: el CI
// corre sólo `node --test`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "./ledger.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const FIX = join(AQUI, "..", "..", "tests", "fixtures", "pdf-estado");
const CLI = join(AQUI, "..", "ingesta-pdf.mjs");
const MIGRATIONS = join(AQUI, "..", "..", "db", "migrations");

// Referencias MEDIDAS sobre las fixtures (las imprime la vista local del modo manual).
const REF_DEVOLUCION = "p2:11";      // el abono leído como cargo
const REF_OTRA = "p2:5";             // un cargo legítimo
const REF_DEVOLUCION_Y_FALTA = "p2:10";

function conTemporal(fn) {
  const tmp = mkdtempSync(join(tmpdir(), "direccion-mal-leida-"));
  try { return fn(tmp); } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/** Fabrica el PDF con capa de texto de la fixture, dentro del temporal. */
function fabricar(tmp, fixture) {
  const pdf = join(tmp, `${fixture}.pdf`);
  writeFileSync(pdf, pdfDeTexto(parseFixture(readFileSync(join(FIX, `estado-santander-credito-${fixture}.xhtml`), "utf8"))));
  return pdf;
}

/** Corre el CLI `--manual` con `stdin` contra `db`; devuelve {status, salida, db}. */
function correr(pdf, db, stdin) {
  const r = spawnSync(process.execPath, [CLI, "--file", pdf, "--institucion", "santander/likeu",
    "--periodo", "2026-01", "--db", db, "--manual"], { encoding: "utf8", input: stdin });
  return { status: r.status, salida: `${r.stdout}${r.stderr}`, db };
}

/** Fixture + base de descarte nueva + CLI. */
let n = 0;
const manual = (tmp, fixture, stdin) => correr(fabricar(tmp, fixture), join(tmp, `ledger-${++n}.sqlite`), stdin);

const leer = (db, sql) => { const h = new DatabaseSync(db, { readOnly: true }); try { return h.prepare(sql).all(); } finally { h.close(); } };
const sha = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");

test("invertir la fila del abono hace CUADRAR un mes que sólo tenía ese error, y escribe", () => conTemporal((tmp) => {
  const r = manual(tmp, "direccion-mal-leida", `5\n${REF_DEVOLUCION}\n\ns\n`);
  assert.equal(r.status, 0, r.salida);
  assert.match(r.salida, /Σcargos-detalle=sobra · Σpagos-detalle=falta/, "antes: un lado sobra y el otro falta");
  assert.doesNotMatch(r.salida, /importe \(sin signo|fecha corregida/, "la causa sólo pide la fila");
  assert.match(r.salida, new RegExp(`direccion-mal-leida @ ${REF_DEVOLUCION} · cargo→abono`));
  assert.match(r.salida, /cuadre_exacto=sí/);
  assert.match(r.salida, /composicion_cierra=sí/);
  const tx = leer(r.db, "SELECT monto_centavos FROM transaccion");
  assert.equal(tx.length, 4);
  assert.equal(tx.filter((t) => t.monto_centavos > 0).length, 1, "la devolución entró como ABONO");
  const ap = leer(r.db, "SELECT modo_fallo, operacion, direccion, fila_ref, n_cambios_glifo, delta_glifos, ancla_de_clase FROM aprendizaje_ingesta");
  assert.deepEqual(ap.map((e) => ({ ...e })), [{
    modo_fallo: "direccion-mal-leida", operacion: "sustituir", direccion: "abono",
    fila_ref: REF_DEVOLUCION, n_cambios_glifo: 0, delta_glifos: "[]", ancla_de_clase: 0,
  }]);
}));

test("invertir la fila EQUIVOCADA no cuadra y NO escribe nada (ledger byte a byte igual)", () => conTemporal((tmp) => {
  const db = join(tmp, "premigrada.sqlite");
  const h = new DatabaseSync(db); migrate(h, MIGRATIONS); h.close();
  const antes = sha(db);
  const { status, salida } = correr(fabricar(tmp, "direccion-mal-leida"), db, `5\n${REF_OTRA}\n\ns\n`);
  assert.equal(status, 1, salida);
  assert.match(salida, /\[sigue-sin-cuadrar\]/);
  assert.match(salida, /lados: cargos=sobra · pagos=falta/);
  assert.equal(sha(db), antes, "todo o nada: ni ledger ni aprendizaje");
}));

test("se combina con fila-ausente en la MISMA sesión; cada causa sola no alcanza", () => conTemporal((tmp) => {
  const sola = manual(tmp, "direccion-y-falta", `5\n${REF_DEVOLUCION_Y_FALTA}\n\ns\n`);
  assert.equal(sola.status, 1, sola.salida);
  assert.match(sola.salida, /lados: cargos=falta · pagos=cuadra/);
  const juntas = manual(tmp, "direccion-y-falta",
    `1\n2026-01-12\nTIENDA SINTETICA TRES\n300.00\ncargo\n5\n${REF_DEVOLUCION_Y_FALTA}\n\ns\n`);
  assert.equal(juntas.status, 0, juntas.salida);
  const ap = leer(juntas.db, "SELECT modo_fallo, direccion, fila_ref, ancla_de_clase FROM aprendizaje_ingesta ORDER BY id");
  assert.deepEqual(ap.map((e) => `${e.modo_fallo}/${e.direccion}/${e.fila_ref}/${e.ancla_de_clase}`),
    ["fila-ausente/cargo/m1/null", `direccion-mal-leida/abono/${REF_DEVOLUCION_Y_FALTA}/0`]);
}));

test("el aprendizaje de la inversión NO guarda importe, descripción ni fecha", () => conTemporal((tmp) => {
  const r = manual(tmp, "direccion-mal-leida", `5\n${REF_DEVOLUCION}\n\ns\n`);
  assert.equal(r.status, 0, r.salida);
  const todo = JSON.stringify(leer(r.db, "SELECT * FROM aprendizaje_ingesta"));
  for (const v of ["4000", "4,0", "DEVOLUCION", "TIENDA", "2026-01-20", "$"]) {
    assert.ok(!todo.includes(v), `se filtró '${v}' al aprendizaje`);
  }
  const resumen = spawnSync(process.execPath, [join(AQUI, "..", "aprendizaje-ingesta.mjs"), "--db", r.db], { encoding: "utf8" });
  assert.equal(resumen.status, 0, resumen.stderr);
  assert.match(resumen.stdout, /direccion-mal-leida {3}1 \(100%\) · cargo→abono=1 · abono→cargo=0 · con-ancla=0 · sin-ancla=1 · sin-tabla=0/);
  for (const v of ["4000", "DEVOLUCION", "2026-01-20", "$"]) assert.ok(!resumen.stdout.includes(v), `el resumen filtró '${v}'`);
}));
