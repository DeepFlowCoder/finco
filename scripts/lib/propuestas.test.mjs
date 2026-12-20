// tanda: rapida
// Tests de las PROPUESTAS de generalización (paso 5, D2): ampliar a otra tarjeta y convertir
// correcciones en regla. La MEMORIA nunca escribe; cada propuesta pasa por `simular` (robo ⇒
// segundo «sí») y `aplicar` con el token de #138, igual que cualquier regla.
//
// Ledgers SINTÉTICOS de descarte: dos tarjetas (deuda) con comercios inventados (PLATAFX, ZORVEX)
// y una regla local acotada a UNA de ellas. Ningún test lee `data/` ni un valor real.
//
// Correr: node --test scripts/lib/propuestas.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import "../../tests/herramientas/hogar-de-prueba.mjs";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { openLedger, migrate, insertEstado, insertTransacciones } from "./ledger.mjs";
import { normalizarStore } from "./reclasificacion.mjs";
import { sesionVacia } from "./grupos-residuo.mjs";
import { textoDeJson, leerJsonPrivado } from "./acciones/json-privado.mjs";
import { armarInsumos, leerLedger, avanzar } from "./acciones/comun.mjs";
import { propuestas } from "./acciones/propuestas.mjs";
import { reglaCasaSinInstitucion, TIPO_AMPLIAR, TIPO_CONVERTIR } from "./propuestas.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));
const HOY = "2026-10-06";
const TAR = "banco-sintetico/tarjeta";
const OTRA = "banco-sintetico/otra";
const salida = (r) => `${r.stdout}${r.stderr}`;

// Dos tarjetas (deuda) con comercios inventados. `a` = la tarjeta que la regla local nombra;
// `b` = la OTRA, donde la regla no llega y donde vive un comercio que la taxonomía ya conoce
// (NETFLIX) para medir el ROBO de ampliar.
async function sembrarDosTarjetas(ruta) {
  const db = openLedger(ruta);
  migrate(db, join(ROOT, "db", "migrations"));
  const cargar = (inst, sha, filas) => {
    const e = insertEstado(db, { institucion: inst, periodo: "2026-03", archivo: `${sha.slice(0, 4)}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-05-01T00:00:00Z" });
    insertTransacciones(db, e, filas.map(([descripcion, monto_centavos, dia]) => ({ fecha: `2026-03-${dia}`, descripcion, monto_centavos, moneda: "MXN" })), sha);
    db.prepare("INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_cierre_centavos, origen_sha256, fuente, creada_en) VALUES (?, '2026-03', 'deuda', 0, ?, 'documento', '2026-05-01T00:00:00Z')").run(inst, sha);
  };
  cargar(TAR, "a".repeat(64), [
    ["de marzo PLATAFX QUIMBAMEDIA", -30000, "02"],
    ["de marzo PLATAFX QUIMBAMEDIA", -30000, "03"],
    ["de marzo ZORVEX VELMONTE", -40000, "06"],
    ["de marzo ZORVEX NORTE", -1000, "07"],
  ]);
  cargar(OTRA, "b".repeat(64), [
    ["de marzo PLATAFX QUIMBAMEDIA", -25000, "02"],
    ["de marzo PLATAFX NETFLIX", -500, "03"],
  ]);
  db.close();
  return ruta;
}

// El `linea_hash` de la fila cuya descripción contiene `texto`.
function lineaHashDe(ruta, texto) {
  const db = openLedger(ruta);
  try {
    return db.prepare("SELECT linea_hash FROM transaccion WHERE descripcion LIKE ? ORDER BY id LIMIT 1").get(`%${texto}%`)?.linea_hash ?? null;
  } finally { db.close(); }
}

// Un árbol de descarte con el ledger, el local (con la regla platafx→compras en TAR) y el store.
async function arbol({ reglaLocal = true, overrides = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "propuestas-"));
  const db = join(dir, "l.sqlite");
  await sembrarDosTarjetas(db);
  const local = join(dir, "local.json");
  const store = join(dir, "recl.json");
  if (reglaLocal) {
    writeFileSync(local, textoDeJson({ version: 1, reglas: [{ texto: "platafx", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR], nota: "sintetica", declarada_en: HOY }] }));
  } else {
    writeFileSync(local, textoDeJson({ version: 1, reglas: [] }));
  }
  writeFileSync(store, textoDeJson({ version: 1, overrides }));
  return { dir, db, local, store };
}

// Los insumos leídos del disco, como los lee el CLI (con la huella del archivo local).
function insumosDe(r) {
  const l = leerJsonPrivado(r.local);
  const s = leerJsonPrivado(r.store);
  const db = openLedger(r.db);
  try {
    return armarInsumos({
      tax, local: l.valor, store: normalizarStore(s.valor), sesion: sesionVacia(), ledger: leerLedger(db),
      rutas: { local: r.local, store: r.store }, shas: { local: l.sha, store: s.sha }, hoy: HOY,
    });
  } finally { db.close(); }
}

const node = (args, opts = {}) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", ...opts });
const bytes = (ruta) => (existsSync(ruta) ? readFileSync(ruta, "utf8") : null);

function huellaDelArbol(dir) {
  const h = createHash("sha256");
  const recorrer = (d) => {
    for (const n of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(d, n.name);
      if (n.isDirectory()) recorrer(p);
      else { h.update(p); h.update(readFileSync(p)); }
    }
  };
  recorrer(dir);
  return h.digest("hex");
}

// --- la mitad de texto de `reglaCasa` ------------------------------------------------------------

test("§PROP-1 · `reglaCasaSinInstitucion` casa por TEXTO y LADO sin mirar el alcance (instituciones)", () => {
  const r = { texto: "platafx", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR] };
  assert.equal(reglaCasaSinInstitucion(r, { descripcion: "de marzo PLATAFX QUIMBAMEDIA", lado: "cargo", institucion: OTRA, monto_centavos: -100 }), true);
  assert.equal(reglaCasaSinInstitucion(r, { descripcion: "de marzo PLATAFX QUIMBAMEDIA", lado: "abono", institucion: OTRA, monto_centavos: 100 }), false, "un abono no casa una regla de cargo");
  assert.equal(reglaCasaSinInstitucion(r, { descripcion: "otra cosa", lado: "cargo", institucion: OTRA, monto_centavos: -100 }), false);
  assert.equal(reglaCasaSinInstitucion(r, { descripcion: "de marzo PLATAFX", lado: null, institucion: OTRA, monto_centavos: 0 }), false, "importe cero no es ni cargo ni abono");
});

// --- AMPLIAR a otra tarjeta ----------------------------------------------------------------------

test("§PROP-2 · AMPLIAR: con una regla en UNA tarjeta y el comercio repetido en OTRA (sin categoría), la memoria propone agregar esa carpeta; no se propone la que la regla YA nombra", async () => {
  const { dir, db, local, store } = await arbol();
  try {
    const e = propuestas.ver(insumosDe({ dir, db, local, store }));
    const ampliar = e.propuestas.filter((p) => p.tipo === TIPO_AMPLIAR);
    assert.equal(ampliar.length, 1, JSON.stringify(e.propuestas));
    assert.equal(ampliar[0].regla, 0);
    assert.equal(ampliar[0].institucion, OTRA);
    assert.equal(ampliar[0].categoria, "gasto.compras");
    assert.equal(ampliar[0].filas.length, 1, "sólo la fila sin categoría de la OTRA tarjeta la dispara");
    assert.equal(ampliar[0].sugerencia.categoria, "gasto.compras");
    // La regla ya nombra TAR: ninguna propuesta para TAR.
    assert.ok(ampliar.every((p) => p.institucion !== TAR));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§PROP-3 · AMPLIAR: si la regla ya nombra las dos carpetas, no hay propuesta", async () => {
  const { dir, db, local, store } = await arbol({ reglaLocal: false });
  try {
    writeFileSync(local, textoDeJson({ version: 1, reglas: [{ texto: "platafx", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR, OTRA], nota: "sintetica", declarada_en: HOY }] }));
    const e = propuestas.ver(insumosDe({ dir, db, local, store }));
    assert.equal(e.propuestas.filter((p) => p.tipo === TIPO_AMPLIAR).length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// --- CONVERTIR correcciones en regla -------------------------------------------------------------

test("§PROP-4 · CONVERTIR: con UNA corrección no se propone; con DOS del mismo comercio y categoría sí", async () => {
  const uno = await arbol();
  try {
    const h1 = await lineaHashDe(uno.db, "ZORVEX VELMONTE");
    writeFileSync(uno.store, textoDeJson({ version: 1, overrides: [{ linea_hash: h1, categoria: "gasto.compras", fecha: HOY }] }));
    const e1 = propuestas.ver(insumosDe(uno));
    assert.equal(e1.propuestas.filter((p) => p.tipo === TIPO_CONVERTIR).length, 0, "una sola corrección no es una regla");
  } finally { rmSync(uno.dir, { recursive: true, force: true }); }

  const dos = await arbol();
  try {
    const h1 = await lineaHashDe(dos.db, "ZORVEX VELMONTE");
    const h2 = await lineaHashDe(dos.db, "ZORVEX NORTE");
    writeFileSync(dos.store, textoDeJson({ version: 1, overrides: [{ linea_hash: h1, categoria: "gasto.compras", fecha: HOY }, { linea_hash: h2, categoria: "gasto.compras", fecha: HOY }] }));
    const e = propuestas.ver(insumosDe(dos));
    const conv = e.propuestas.filter((p) => p.tipo === TIPO_CONVERTIR);
    assert.equal(conv.length, 1, JSON.stringify(e.propuestas));
    assert.equal(conv[0].categoria, "gasto.compras");
    assert.equal(conv[0].filas.length, 2);
    assert.equal(conv[0].regla.lado, "cargo");
    assert.equal(conv[0].regla.texto, "zorvex");
  } finally { rmSync(dos.dir, { recursive: true, force: true }); }
});

test("§PROP-5 · CONVERTIR: si ya hay una regla local de la MISMA categoría que las cubre, no se re-propone", async () => {
  const { dir, db, local, store } = await arbol();
  try {
    const h1 = await lineaHashDe(db, "ZORVEX VELMONTE");
    const h2 = await lineaHashDe(db, "ZORVEX NORTE");
    writeFileSync(store, textoDeJson({ version: 1, overrides: [{ linea_hash: h1, categoria: "gasto.compras", fecha: HOY }, { linea_hash: h2, categoria: "gasto.compras", fecha: HOY }] }));
    writeFileSync(local, textoDeJson({ version: 1, reglas: [{ texto: "platafx", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR], nota: "sintetica", declarada_en: HOY }, { texto: "zorvex", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR], nota: "ya generalizada", declarada_en: HOY }] }));
    const e = propuestas.ver(insumosDe({ dir, db, local, store }));
    assert.equal(e.propuestas.filter((p) => p.tipo === TIPO_CONVERTIR).length, 0, "una regla que ya generaliza no se vuelve a proponer");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// --- simular / aplicar ---------------------------------------------------------------------------

test("§PROP-6 · SIMULAR NO ESCRIBE: la huella del árbol entero es la misma antes y después de simular cada propuesta", async () => {
  const { dir, db, local, store } = await arbol();
  try {
    const h1 = await lineaHashDe(db, "ZORVEX VELMONTE");
    const h2 = await lineaHashDe(db, "ZORVEX NORTE");
    writeFileSync(store, textoDeJson({ version: 1, overrides: [{ linea_hash: h1, categoria: "gasto.compras", fecha: HOY }, { linea_hash: h2, categoria: "gasto.compras", fecha: HOY }] }));
    const antes = huellaDelArbol(dir);
    const e = propuestas.ver(insumosDe({ dir, db, local, store }));
    for (const p of e.propuestas) propuestas.simular(e, { propuesta: p.id });
    assert.equal(huellaDelArbol(dir), antes, "una simulación escribió algo");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§PROP-7 · AMPLIAR con ROBO: el plan lleva el hueco del segundo «sí»; sin él no escribe; con él, la regla queda ampliada", async () => {
  const { dir, db, local, store } = await arbol();
  try {
    let ins = insumosDe({ dir, db, local, store });
    let e = propuestas.ver(ins);
    const p = e.propuestas.find((x) => x.tipo === TIPO_AMPLIAR);
    const plan = propuestas.simular(e, { propuesta: p.id });
    assert.equal(plan.ok, true, JSON.stringify(plan));
    // NETFLIX (en la OTRA tarjeta) es `gasto.suscripciones` por taxonomía: ampliar se lo roba.
    assert.deepEqual(plan.huecos.map((h) => [h.clase, h.exige]), [["robo", "segundo-si"]]);
    assert.deepEqual(plan.efecto.robadas, { "gasto.suscripciones": 1 });
    assert.equal(plan.efecto.ganadas, 1);
    // La propuesta no escribe sin el «sí».
    const sinSi = propuestas.aplicar(plan, { token: plan.token });
    assert.equal(sinSi.ok, false);
    assert.equal(sinSi.motivo, "falta-segundo-si");
    assert.match(bytes(local), /platafx/);
    assert.doesNotMatch(bytes(local), new RegExp(OTRA.replace("/", "\\/")), "sin el segundo sí se amplió la regla");
    // Con el «sí», sí.
    const conSi = propuestas.aplicar(plan, { token: plan.token, segundoSi: true });
    assert.equal(conSi.ok, true, JSON.stringify(conSi));
    const reglas = JSON.parse(readFileSync(local, "utf8")).reglas;
    assert.deepEqual(reglas[0].instituciones, [OTRA, TAR]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§PROP-8 · CONVERTIR: escribe la regla aunque hoy no gane filas (vale para los meses que vienen); un token ajeno se niega", async () => {
  const { dir, db, local, store } = await arbol();
  try {
    const h1 = await lineaHashDe(db, "ZORVEX VELMONTE");
    const h2 = await lineaHashDe(db, "ZORVEX NORTE");
    writeFileSync(store, textoDeJson({ version: 1, overrides: [{ linea_hash: h1, categoria: "gasto.compras", fecha: HOY }, { linea_hash: h2, categoria: "gasto.compras", fecha: HOY }] }));
    let ins = insumosDe({ dir, db, local, store });
    let e = propuestas.ver(ins);
    const p = e.propuestas.find((x) => x.tipo === TIPO_CONVERTIR);
    const plan = propuestas.simular(e, { propuesta: p.id });
    assert.equal(plan.ok, true, JSON.stringify(plan));
    assert.equal(plan.efecto.ganadas, 0, "las dos filas corregidas ya están en su categoría por override");
    assert.equal(plan.huecos.length, 0);
    assert.equal(propuestas.aplicar(plan, { token: "otro" }).motivo, "simulacion-caducada");
    const ok = propuestas.aplicar(plan, { token: plan.token });
    assert.equal(ok.ok, true, JSON.stringify(ok));
    const reglas = JSON.parse(readFileSync(local, "utf8")).reglas;
    assert.equal(reglas.length, 2);
    assert.equal(reglas[1].texto, "zorvex");
    assert.equal(reglas[1].categoria, "gasto.compras");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§PROP-9 · una propuesta que ya no está se niega `propuesta-cambio`", async () => {
  const { dir, db, local, store } = await arbol();
  try {
    const e = propuestas.ver(insumosDe({ dir, db, local, store }));
    const r = propuestas.simular(e, { propuesta: "a|99|inexistente" });
    assert.equal(r.ok, false);
    assert.equal(r.motivo, "propuesta-cambio");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// --- IDENTIDAD terminal ↔ acción -----------------------------------------------------------------

test("§PROP-10 · la IDENTIDAD terminal↔acción: la terminal y la acción dejan el MISMO archivo local (ampliar con robo + convertir)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "propuestas-id-"));
  try {
    const semilla = join(dir, "semilla.sqlite");
    await sembrarDosTarjetas(semilla);
    const lado = (nombre) => {
      const d = join(dir, nombre);
      mkdirSync(d);
      copyFileSync(semilla, join(d, "l.sqlite"));
      return { dir: d, db: join(d, "l.sqlite"), local: join(d, "local.json"), store: join(d, "recl.json") };
    };
    const cli = lado("cli");
    const acc = lado("accion");
    for (const r of [cli, acc]) {
      writeFileSync(r.local, textoDeJson({ version: 1, reglas: [{ texto: "platafx", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR], nota: "sintetica", declarada_en: HOY }] }));
      const h1 = await lineaHashDe(r.db, "ZORVEX VELMONTE");
      const h2 = await lineaHashDe(r.db, "ZORVEX NORTE");
      writeFileSync(r.store, textoDeJson({ version: 1, overrides: [{ linea_hash: h1, categoria: "gasto.compras", fecha: HOY }, { linea_hash: h2, categoria: "gasto.compras", fecha: HOY }] }));
    }
    // Terminal: s (ampliar) · s (su segundo sí) · s (convertir) · q.
    const t = node(["scripts/propuestas.mjs", "sesion", "--db", cli.db, "--local", cli.local, "--reclasificaciones", cli.store, "--hoy", HOY], { input: "s\ns\ns\nq\n" });
    assert.equal(t.status, 0, salida(t));
    assert.match(t.stdout, /ampliar a otra tarjeta/);
    assert.match(t.stdout, /convertir correcciones en regla/);

    // Acción: los MISMOS pasos.
    let ins = insumosDe(acc);
    let e = propuestas.ver(ins);
    const paso = (p, segundoSi = false) => {
      const plan = propuestas.simular(e, { propuesta: p.id });
      assert.equal(plan.ok, true, JSON.stringify(plan));
      const acuse = propuestas.aplicar(plan, { token: plan.token, segundoSi });
      assert.equal(acuse.ok, true, JSON.stringify(acuse));
      ins = avanzar(ins, plan, acuse);
      e = propuestas.ver(ins);
    };
    const ampliar = e.propuestas.find((x) => x.tipo === TIPO_AMPLIAR);
    paso(ampliar, true);
    const convertir = e.propuestas.find((x) => x.tipo === TIPO_CONVERTIR);
    paso(convertir);
    assert.equal(bytes(acc.local), bytes(cli.local), "la acción no dejó el MISMO archivo que la terminal");
    assert.match(readFileSync(acc.local, "utf8"), /"zorvex"/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
