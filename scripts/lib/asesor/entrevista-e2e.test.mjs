// `siguiente-pregunta` de punta a punta por el transmisor (`SPEC-finanzas§asesor-A8`): el sobre
// sólo lleva catálogo, vocabulario cerrado, seudónimos y huellas; la bitácora lo CUENTA contra el
// tope (D3); y el ledger no se toca. Todo sobre un ledger y una bitácora sintéticos.

import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crearLedgerSintetico, CRUDOS_SINTETICOS, HOY_SINTETICO, rutaEn } from "./ledger-sintetico.mjs";
import { hablarConServidor } from "./probar.mjs";
import { CATALOGO_TEXTOS, VOCABULARIO_DEL_CATALOGO } from "./cuestionario.mjs";
import { huellaDeIdentidad } from "./huella-identidad.mjs";
import { huellaDeSobre, lineaDeBitacora, TOPE_SOBRES_POR_MES } from "./bitacora.mjs";

const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const lineas = (bit) => readFileSync(join(bit, "bitacora.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));

function conTemporal(fn) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), "asesor-entrevista-"));
    try { await fn(dir, crearLedgerSintetico(rutaEn(dir))); }
    finally { rmSync(dir, { recursive: true, force: true }); }
  };
}

/** Cada hoja de texto del sobre, con la clave bajo la que va. */
function cadenas(valor, clave = null, out = []) {
  if (typeof valor === "string") out.push([clave, valor]);
  else if (Array.isArray(valor)) valor.forEach((v) => cadenas(v, clave, out));
  else if (valor && typeof valor === "object") Object.entries(valor).forEach(([k, v]) => cadenas(v, k, out));
  return out;
}

test("§A8-E2E · siguiente-pregunta sale con catálogo y seudónimos, y la bitácora CUENTA cada sobre", conTemporal(async (dir, db) => {
  const bit = join(dir, "bitacora");
  const antes = sha(db);
  const { codigo, respuestas } = await hablarConServidor({
    dbPath: db, bitacora: bit, hoy: HOY_SINTETICO,
    llamadas: [["siguiente-pregunta", {}], ["siguiente-pregunta", { bloque: "verificar", max: 12 }], ["siguiente-pregunta", { bloque: "inventado" }]],
  });
  assert.equal(codigo, 0);
  assert.equal(respuestas[1].result.tools.some((t) => t.name === "siguiente-pregunta"), true);
  const [uno, dos, tres] = respuestas.filter((r) => r.id >= 3).map((r) => r.result);
  for (const r of [uno, dos]) assert.equal(r.isError, undefined, r.content?.[0]?.text);
  assert.deepEqual(JSON.parse(tres.content[0].text), { error: "herramienta-rechazada" }, "un bloque fuera del vocabulario se niega");

  const bytes = JSON.stringify(respuestas);
  for (const c of CRUDOS_SINTETICOS) assert.equal(bytes.includes(c), false, "un crudo salió por el transmisor");

  const s1 = JSON.parse(uno.content[0].text);
  const s2 = JSON.parse(dos.content[0].text);
  assert.equal(s1.bloque, "ingreso", "el ledger sintético no tiene ingreso: es lo primero que se pregunta");
  assert.ok(s2.preguntas.length >= 2 && s2.preguntas.length <= 12);
  // TODO string del sobre pertenece al catálogo o a un vocabulario cerrado con forma.
  for (const [clave, v] of [...cadenas(s1), ...cadenas(s2)]) {
    const ok = (["texto", "porque"].includes(clave) && CATALOGO_TEXTOS.has(v))
      || VOCABULARIO_DEL_CATALOGO.has(v) || ["siguiente-pregunta", "C"].includes(v)
      || (clave === "deuda" && /^(?:tarjeta [A-Z]+|préstamo [1-9]\d*)$/.test(v))
      || (clave === "huella_identidad" && /^hmac-sha256:[0-9a-f]{64}$/.test(v));
    assert.ok(ok, `cadena fuera del catálogo bajo «${clave}»: ${v.slice(0, 40)}`);
  }
  // La huella de identidad es la del préstamo REAL, con la clave de la bitácora.
  const clave = readFileSync(join(bit, "clave"), "utf8").trim();
  const delPrestamo = s2.preguntas.find((p) => p.deuda === "préstamo 1");
  assert.ok(delPrestamo, "el préstamo sintético no apareció en el bloque");
  assert.equal(delPrestamo.huella_identidad, huellaDeIdentidad("prestamo", "alias-sintetico-beta", clave));

  // D3: cada sobre se anota ANTES de salir y cuenta; la negativa no cuenta.
  const ls = lineas(bit);
  assert.deepEqual(ls.map((l) => [l.herramienta, l.nivel, l.resultado, l.n_mes]), [
    ["siguiente-pregunta", "C", "emitido", 1],
    ["siguiente-pregunta", "C", "emitido", 2],
    ["siguiente-pregunta", "C", "rechazado", 2],
  ]);
  assert.equal(ls[0].huella, huellaDeSobre(uno.content[0].text, clave));
  assert.equal(sha(db), antes, "el servidor modificó el ledger");
}));

test("§A8-E2E · con el mes en el tope, siguiente-pregunta no corre y se niega sin datos", conTemporal(async (dir, db) => {
  const bit = join(dir, "bitacora");
  mkdirSync(bit, { recursive: true, mode: 0o700 });
  const clave = "e".repeat(64);
  writeFileSync(join(bit, "clave"), `${clave}\n`, { mode: 0o600 });
  const ahora = new Date();
  const llenas = Array.from({ length: TOPE_SOBRES_POR_MES }, (_, i) => lineaDeBitacora({
    ahora, herramienta: "siguiente-pregunta", resultado: "emitido", huella: huellaDeSobre(`s${i}`, clave), n_mes: i + 1,
  }));
  writeFileSync(join(bit, "bitacora.jsonl"), llenas.map((l) => JSON.stringify(l)).join("\n") + "\n", { mode: 0o600 });
  const { respuestas } = await hablarConServidor({ dbPath: db, bitacora: bit, hoy: HOY_SINTETICO, llamadas: [["siguiente-pregunta", {}]] });
  const r = respuestas.find((x) => x.id === 3).result;
  assert.deepEqual(JSON.parse(r.content[0].text), { error: "tope-de-sobres-del-mes", tope: TOPE_SOBRES_POR_MES });
  assert.equal(lineas(bit).at(-1).resultado, "tope");
}));

// §documentos-6 (D-H (a)): por el transmisor REAL, el bloque `seguros` y `seguros:cobertura` dicen
// tipo, estado, MES y seudónimo de un seguro con aseguradora, fechas con día y póliza registrada;
// nada de eso sale (los crudos del ledger sintético los busca este test).
test("§DOC-6-E2E · seguros por el transmisor: la renovación con su MES, la cobertura por tipo, y ni la aseguradora ni el día", conTemporal(async (dir, db) => {
  const bit = join(dir, "bitacora");
  const antes = sha(db);
  const { codigo, respuestas } = await hablarConServidor({
    dbPath: db, bitacora: bit, hoy: HOY_SINTETICO,
    llamadas: [["siguiente-pregunta", { bloque: "seguros" }], ["que-falta-verificar", {}]],
  });
  assert.equal(codigo, 0);
  const [pregunta, cobertura] = respuestas.filter((r) => r.id >= 3).map((r) => r.result);
  for (const r of [pregunta, cobertura]) assert.equal(r.isError, undefined, r.content?.[0]?.text);
  const bytes = JSON.stringify(respuestas);
  for (const c of CRUDOS_SINTETICOS) assert.equal(bytes.includes(c), false, `un crudo salió por el transmisor: ${c}`);
  const s = JSON.parse(pregunta.content[0].text);
  const clave = readFileSync(join(bit, "clave"), "utf8").trim();
  assert.deepEqual(s.preguntas.map((p) => [p.pregunta_id, p.deuda ?? null, p.vence_mes ?? null]), [
    ["seguro-vida-sin-dato", null, null], ["seguro-auto-sin-dato", null, null], ["seguro-hogar-sin-dato", null, null],
    ["seguro-renovacion", "seguro 1", "2031-04"],
  ]);
  assert.equal(s.preguntas.at(-1).huella_identidad, huellaDeIdentidad("seguro", "seguro-sintetico-epsilon", clave));
  const c = JSON.parse(cobertura.content[0].text).salidas.find((x) => x.salida === "seguros:cobertura");
  assert.deepEqual(c.seguros.map((x) => [x.tipo, x.estado_vigencia, x.vence_mes, x.deuda]), [
    ["gmm", "por-vencer", "2031-04", "seguro 1"],
    ["vida", "sin-dato", null, null], ["auto", "sin-dato", null, null], ["hogar", "sin-dato", null, null],
  ]);
  assert.deepEqual([c.n_sin_poliza, c.n_sin_leer], [0, 1]);
  assert.equal(sha(db), antes, "el servidor modificó el ledger");
}));
