// La entrevista de punta a punta (`SPEC-finanzas§asesor-A8`, PR 2): el transmisor escribe la
// propuesta SIN cifras y no toca el ledger; `aplicar` la lleva por la puerta de SIEMPRE y deja en el
// ledger los MISMOS bytes que el `set-*` tecleado a mano; sin terminal se niega; no existe «aplicar
// todas». Todo sobre un ledger, un store y una bitácora SINTÉTICOS en temporales.

import { NOMBRES_DE_HERRAMIENTA } from "./herramientas.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { hablarConServidor } from "./probar.mjs";
import { aplicarPropuesta, descartarPropuesta } from "./aplicar-propuesta.mjs";
import { abrirPropuestas, purgarCaducadas } from "./propuestas-disco.mjs";
import { conEstado, estadoEfectivo, propuestaIntacta, sellarPropuesta, validarPropuesta } from "./propuestas.mjs";
import { lineaDeBitacora, huellaDeSobre, marcaDeTiempo, TOPE_SOBRES_POR_MES } from "./bitacora.mjs";
import { hoyLocal } from "../fecha-local.mjs";

const RAIZ = resolve(import.meta.dirname, "../../..");
const MANT = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const ASESOR = join(RAIZ, "scripts", "asesor.mjs");
const GUION = join(RAIZ, "ops", "asesor.sh");
const HOY = hoyLocal();
const ETQ_TARJETA = "alias-sintetico-alpha";
const ETQ_PRESTAMO = "alias-sintetico-beta";
const CENTINELAS = ["777777", "7,777", "77777"];

const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const mant = (args, input = "") => spawnSync(process.execPath, [MANT, ...args], { cwd: RAIZ, encoding: "utf8", input });
// Un solo día para TODOS los procesos del caso: sin `--hoy`, cada servidor volvía a mirar el reloj
// y el E2E podía partirse entre dos días si el conjunto cruzaba medianoche.
const hablar = (db, bitacora, llamadas) => hablarConServidor({ dbPath: db, bitacora, hoy: HOY, llamadas });

/** Un modelo armado POR LAS PUERTAS (store + ledger), como el del capitán: así `set-*` re-proyecta. */
function armar(dir) {
  const db = join(dir, "ledger.sqlite"), store = join(dir, "sesiones.jsonl");
  const pasos = [
    ["set-tarjeta", "--etiqueta", ETQ_TARJETA, "--institucion", "institucion-sintetica", "--saldo", "1200", "--tasa", "24", "--corte", "15", "--pago", "28"],
    ["set-prestamo", "--etiqueta", ETQ_PRESTAMO, "--monto", "800", "--tasa", "12"],
  ];
  for (const p of pasos) {
    const r = mant([...p, "--db", db, "--store", store]);
    assert.equal(r.status, 0, r.stderr);
  }
  return { db, store, bit: join(dir, "bitacora") };
}

function conTemporal(fn) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), "asesor-propuestas-"));
    try { await fn(dir, armar(dir)); } finally { rmSync(dir, { recursive: true, force: true }); }
  };
}

const sobre = (r) => JSON.parse(r.result.content[0].text);

/** Pregunta por el bloque deuda y contesta por el transmisor real. */
async function preguntarYContestar({ db, bit }, respuestas) {
  const uno = await hablar(db, bit, [["siguiente-pregunta", { bloque: "deuda" }]]);
  const preguntas = sobre(uno.respuestas.find((x) => x.id === 3)).preguntas;
  const resueltas = respuestas(preguntas);
  const dos = await hablar(db, bit, [["proponer-cambio", { respuestas: resueltas }]]);
  return { preguntas, r: dos.respuestas.find((x) => x.id === 3).result, todas: [...uno.respuestas, ...dos.respuestas] };
}

const deLa = (preguntas, id) => preguntas.find((p) => p.pregunta_id === id);

/** Todas las filas de todas las tablas, sin `sesion_id` (es un hash del INSTANTE: varía entre dos `set-*` iguales)
 *  ni el instante de captura de una observación de dato (I5, `capturado_en`: la misma razón). */
function filas(db) {
  const d = new DatabaseSync(db, { readOnly: true });
  try {
    const tablas = d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((t) => t.name);
    return Object.fromEntries(tablas.map((t) => [t, d.prepare(`SELECT * FROM "${t}"`).all().map((f) => {
      const { sesion_id: _s, capturado_en: _c, ...resto } = f;
      return resto;
    })]));
  } finally { d.close(); }
}

/** Las respuestas del store (lo que la sesión DICE), sin hash ni hora. */
const respuestasDelStore = (store) => readFileSync(store, "utf8").trim().split("\n").map((l) => JSON.parse(l).respuestas ?? JSON.parse(l).slots ?? null);

test("§PROP-E2E · proponer-cambio escribe la propuesta SIN cifras (0600 en 0700), cuenta contra el tope y no toca el ledger", conTemporal(async (dir, m) => {
  const antes = sha(m.db);
  const { preguntas, r, todas } = await preguntarYContestar(m, (ps) => [
    { pregunta_id: "prestamo-plazo", huella_identidad: deLa(ps, "prestamo-plazo").huella_identidad, deuda: "préstamo 1", respuesta: 14 },
    { pregunta_id: "tarjeta-limite", huella_identidad: deLa(ps, "tarjeta-limite").huella_identidad, deuda: "tarjeta A", respuesta: "la-tengo" },
    // la cifra tecleada en el chat: se niega y NO se guarda
    { pregunta_id: "prestamo-monto", huella_identidad: deLa(ps, "prestamo-plazo").huella_identidad, respuesta: 777777 },
  ]);
  assert.ok(deLa(preguntas, "prestamo-plazo"), "el préstamo sin plazo se pregunta");
  assert.equal(r.isError, undefined, r.content?.[0]?.text);
  const s = JSON.parse(r.content[0].text);
  assert.deepEqual([s.n_propuestas, s.n_rechazadas], [2, 1]);
  assert.deepEqual(s.propuestas[2].errores, ["cifra-por-stdin"]);
  const bytes = JSON.stringify(todas);
  for (const c of [ETQ_TARJETA, ETQ_PRESTAMO, "institucion-sintetica", ...CENTINELAS]) assert.equal(bytes.includes(c), false, `salió ${c}`);

  const dirP = join(m.bit, "propuestas");
  assert.equal(statSync(dirP).mode & 0o777, 0o700);
  const archivos = readdirSync(dirP);
  assert.equal(archivos.length, 2, "la cifra del chat no dejó archivo");
  for (const a of archivos) {
    assert.equal(statSync(join(dirP, a)).mode & 0o777, 0o600);
    const t = readFileSync(join(dirP, a), "utf8");
    for (const c of CENTINELAS) assert.equal(t.includes(c), false, `cifra ${c} en ${a}`);
  }
  const clave = readFileSync(join(m.bit, "clave"), "utf8").trim();
  const lista = abrirPropuestas({ dir: m.bit }).listar();
  assert.ok(lista.every((x) => x.propuesta && propuestaIntacta(x.propuesta, clave)));
  assert.deepEqual(lista.map((x) => x.propuesta.etiqueta).sort(), [ETQ_TARJETA, ETQ_PRESTAMO].sort());

  // D3: dos sobres (pregunta + lote), los dos emitidos y contados.
  const ls = readFileSync(join(m.bit, "bitacora.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(ls.map((l) => [l.herramienta, l.resultado, l.n_mes]), [["siguiente-pregunta", "emitido", 1], ["proponer-cambio", "emitido", 2]]);
  assert.equal(sha(m.db), antes, "el servidor modificó el ledger");

  // y la pregunta ya respondida no se repite mientras esté pendiente
  const otra = await hablar(m.db, m.bit, [["siguiente-pregunta", { bloque: "deuda" }], ["propuestas-pendientes", {}]]);
  const ids = sobre(otra.respuestas.find((x) => x.id === 3)).preguntas.map((p) => p.pregunta_id);
  assert.equal(ids.includes("prestamo-plazo"), false);
  assert.equal(ids.includes("tarjeta-limite"), false);
  assert.equal(ids.includes("prestamo-dia-pago"), true, "control: lo no contestado se sigue preguntando");
  assert.deepEqual(sobre(otra.respuestas.find((x) => x.id === 4)).por_estado, { pendiente: 2, aplicada: 0, descartada: 0, caducada: 0 });
}));

test("§PROP-E2E · con el mes en el tope, proponer-cambio no corre ni escribe propuestas", conTemporal(async (dir, m) => {
  // Acuña la bitácora con una primera llamada y la llena hasta el tope.
  await hablar(m.db, m.bit, [["propuestas-pendientes", {}]]);
  const clave = readFileSync(join(m.bit, "clave"), "utf8").trim();
  const ahora = new Date();
  const llenas = Array.from({ length: TOPE_SOBRES_POR_MES }, (_, i) => lineaDeBitacora({ ahora, herramienta: "proponer-cambio", resultado: "emitido", huella: huellaDeSobre(`s${i}`, clave), n_mes: i + 1 }));
  writeFileSync(join(m.bit, "bitacora.jsonl"), llenas.map((l) => JSON.stringify(l)).join("\n") + "\n", { mode: 0o600 });
  const { respuestas } = await hablar(m.db, m.bit, [["proponer-cambio", { respuestas: [{ pregunta_id: "nivel-de-ajuste", respuesta: "moderado" }] }]]);
  assert.deepEqual(JSON.parse(respuestas.find((x) => x.id === 3).result.content[0].text), { error: "tope-de-sobres-del-mes", tope: TOPE_SOBRES_POR_MES });
  assert.equal(existsSync(join(m.bit, "propuestas")) ? readdirSync(join(m.bit, "propuestas")).length : 0, 0);
}));

/** Copia el estado (ledger + store) a otro directorio: dos mundos idénticos. */
function gemelo(m, dir, nombre) {
  const d = join(dir, nombre);
  cpSync(m.db, join(d, "ledger.sqlite"), { recursive: true });
  cpSync(m.store, join(d, "sesiones.jsonl"));
  return { db: join(d, "ledger.sqlite"), store: join(d, "sesiones.jsonl") };
}

async function aplicarEn(p, clave, destino, respuestas) {
  const cola = [...respuestas];
  const ahora = new Date();
  return aplicarPropuesta({
    propuesta: p, clave, ahora, en: marcaDeTiempo(ahora), hoy: HOY, db: destino.db, store: destino.store,
    mostrar: () => ({ ok: true }),
    preguntar: async () => cola.shift() ?? null,
    existeEntidad: () => true,
    correrPuerta: ({ argv, stdin }) => spawnSync(process.execPath, [MANT, ...argv], { cwd: RAIZ, encoding: "utf8", input: stdin ?? "" }).status ?? 1,
  });
}

test("§PROP-ID · IDENTIDAD: una propuesta aplicada deja en el ledger los MISMOS bytes que el set-* directo", conTemporal(async (dir, m) => {
  await preguntarYContestar(m, (ps) => [
    { pregunta_id: "prestamo-plazo", huella_identidad: deLa(ps, "prestamo-plazo").huella_identidad, respuesta: 14 },
    { pregunta_id: "tarjeta-limite", huella_identidad: deLa(ps, "tarjeta-limite").huella_identidad, respuesta: "la-tengo" },
  ]);
  const clave = readFileSync(join(m.bit, "clave"), "utf8").trim();
  const ps = abrirPropuestas({ dir: m.bit }).listar().map((x) => x.propuesta);
  const plazo = ps.find((p) => p.pregunta_id === "prestamo-plazo");
  const limite = ps.find((p) => p.pregunta_id === "tarjeta-limite");
  assert.ok(plazo && limite);

  const A = gemelo(m, dir, "por-propuesta");
  const B = gemelo(m, dir, "a-mano");
  const r1 = await aplicarEn(plazo, clave, A, ["s"]);
  const r2 = await aplicarEn(limite, clave, A, ["5000", "s"]);
  assert.deepEqual([r1.ok, r2.ok, r1.corrio, r2.corrio], [true, true, true, true]);
  assert.equal(r1.nueva.estado, "aplicada");
  // lo que el capitán habría tecleado a mano
  for (const args of [
    ["set-prestamo", "--etiqueta", ETQ_PRESTAMO, "--plazo", "14", "--fuente", "declarado"],
    ["set-tarjeta", "--etiqueta", ETQ_TARJETA, "--limite", "5000", "--fuente", "declarado"],
  ]) assert.equal(mant([...args, "--db", B.db, "--store", B.store]).status, 0);

  assert.deepEqual(filas(A.db), filas(B.db), "la propuesta y el set-* directo dejaron ledgers distintos");
  assert.deepEqual(respuestasDelStore(A.store), respuestasDelStore(B.store));
  // control no vacuo: el ledger SÍ cambió respecto del original, y la marca es `declarado`
  assert.notDeepEqual(filas(A.db), filas(m.db));
  const marcas = filas(A.db).verificacion.filter((v) => v.campo === "plazo" || v.campo === "limite").map((v) => v.fuente);
  assert.deepEqual(marcas, ["declarado", "declarado"]);
}));

test("§PROP-ID · E1 → set-meta: la propuesta aplicada deja los MISMOS bytes que set-meta directo, y el objetivo viaja por STDIN", conTemporal(async (dir, m) => {
  const r = await hablar(m.db, m.bit, [["proponer-cambio", { respuestas: [
    { pregunta_id: "gasto-grande-12-meses", respuesta: "la-tengo" },
    { pregunta_id: "gasto-grande-mes", respuesta: "2031-12" },
  ] }]]);
  assert.equal(JSON.parse(r.respuestas.find((x) => x.id === 3).result.content[0].text).n_propuestas, 2);
  const clave = readFileSync(join(m.bit, "clave"), "utf8").trim();
  const ps = abrirPropuestas({ dir: m.bit }).listar().map((x) => x.propuesta);
  const monto = ps.find((p) => p.pregunta_id === "gasto-grande-12-meses");
  const mes = ps.find((p) => p.pregunta_id === "gasto-grande-mes");
  assert.deepEqual([monto.espera, monto.cifras, monto.accion], [null, { target: "por-stdin" }, { tipo: "mantenimiento", sub: "set-meta" }]);

  const A = gemelo(m, dir, "por-propuesta");
  const B = gemelo(m, dir, "a-mano");
  const pasadas = [];
  const espia = async (p, resp) => {
    const cola = [...resp];
    const ahora = new Date();
    return aplicarPropuesta({
      propuesta: p, clave, ahora, en: marcaDeTiempo(ahora), hoy: HOY, db: A.db, store: A.store,
      mostrar: () => ({ ok: true }), preguntar: async () => cola.shift() ?? null, existeEntidad: () => true,
      correrPuerta: ({ argv, stdin }) => {
        pasadas.push({ argv, stdin });
        return spawnSync(process.execPath, [MANT, ...argv], { cwd: RAIZ, encoding: "utf8", input: stdin ?? "" }).status ?? 1;
      },
    });
  };
  const r1 = await espia(monto, ["3000", "s"]);
  const r2 = await espia(mes, ["s"]);
  assert.deepEqual([r1.ok, r2.ok, r1.corrio, r2.corrio], [true, true, true, true]);
  // el objetivo NO está en argv: va por la tubería
  assert.equal(pasadas[0].argv.some((x) => x.includes("3000")), false, "la cifra viajó por argv");
  assert.equal(pasadas[0].stdin, "3000\n");
  for (const [args, input] of [
    [["set-meta", "--etiqueta", "gasto-grande"], "3000\n"],
    [["set-meta", "--etiqueta", "gasto-grande", "--deadline", "2031-12"], ""],
  ]) assert.equal(mant([...args, "--db", B.db, "--store", B.store], input).status, 0);

  assert.deepEqual(filas(A.db), filas(B.db), "la propuesta y set-meta directo dejaron ledgers distintos");
  assert.deepEqual(respuestasDelStore(A.store), respuestasDelStore(B.store));
  // control no vacuo: la meta existe, con objetivo, plazo y estado del alta
  const meta = filas(A.db).meta;
  assert.equal(meta.length, 1);
  assert.deepEqual([meta[0].etiqueta, meta[0].target_centavos, meta[0].deadline, meta[0].estado, meta[0].descripcion],
    ["gasto-grande", 300000, "2031-12", "activa", null]);
  // y la entrevista deja de preguntar por la meta: ya tiene monto y fecha
  const tres = await hablar(A.db, m.bit, [["siguiente-pregunta", { bloque: "gastos" }]]);
  const ids = sobre(tres.respuestas.find((x) => x.id === 3)).preguntas.map((p) => p.pregunta_id);
  assert.equal(ids.includes("gasto-grande-12-meses") || ids.includes("gasto-grande-mes"), false);
}));

test("§PROP-AP · aplicar: sin `s` no escribe; una propuesta editada a mano se niega; la puerta que falla deja pendiente", conTemporal(async (dir, m) => {
  await preguntarYContestar(m, (ps) => [
    { pregunta_id: "prestamo-plazo", huella_identidad: deLa(ps, "prestamo-plazo").huella_identidad, respuesta: 14 },
    { pregunta_id: "tarjeta-limite", huella_identidad: deLa(ps, "tarjeta-limite").huella_identidad, respuesta: "la-busco" },
  ]);
  const clave = readFileSync(join(m.bit, "clave"), "utf8").trim();
  const ps = abrirPropuestas({ dir: m.bit }).listar().map((x) => x.propuesta);
  const plazo = ps.find((p) => p.pregunta_id === "prestamo-plazo");
  const limite = ps.find((p) => p.pregunta_id === "tarjeta-limite");
  const antes = sha(m.db);
  for (const resp of [[""], ["n"], [null], ["si"]]) {
    const r = await aplicarEn(plazo, clave, m, resp);
    assert.deepEqual([r.ok, r.motivo, r.corrio], [false, "no-confirmada", false], JSON.stringify(resp));
  }
  assert.equal((await aplicarEn(limite, clave, m, ["", "s"])).motivo, "cifra-vacia");
  assert.equal((await aplicarEn({ ...plazo, campos: { plazo: 41 } }, clave, m, ["s"])).motivo, "propuesta-alterada");
  assert.equal(sha(m.db), antes, "nada se escribió");
  // una cifra que la puerta rechaza: sigue pendiente y anota el intento
  const r = await aplicarEn(limite, clave, m, ["no-es-un-numero", "s"]);
  assert.deepEqual([r.ok, r.motivo, r.nueva.estado], [false, "puerta-fallo", "pendiente"]);
  assert.ok(Number.isInteger(r.nueva.ultimo_intento.exit) && r.nueva.ultimo_intento.exit !== 0);
  assert.equal(propuestaIntacta(r.nueva, clave), true);
  // la deuda que desapareció no se crea por la puerta de atrás
  const sin = await aplicarPropuesta({
    propuesta: plazo, clave, ahora: new Date(), en: marcaDeTiempo(new Date()), hoy: HOY, db: m.db, store: m.store,
    mostrar: () => ({ ok: true }), preguntar: async () => "s", existeEntidad: () => false, correrPuerta: () => assert.fail("no debió correr"),
  });
  assert.equal(sin.motivo, "entidad-inexistente");
  // descartar no toca el ledger
  const d = descartarPropuesta({ propuesta: plazo, clave, ahora: new Date(), en: marcaDeTiempo(new Date()) });
  assert.equal(d.nueva.estado, "descartada");
  assert.equal(descartarPropuesta({ propuesta: d.nueva, clave, ahora: new Date(), en: marcaDeTiempo(new Date()) }).motivo, "propuesta-no-pendiente");
}));

test("§PROP-AP · «no-tenemos» → set-seguro --estado no-contratado: los MISMOS bytes que la puerta directa, y la pregunta se calla (D-E (a))", conTemporal(async (dir, m) => {
  const uno = await hablar(m.db, m.bit, [["siguiente-pregunta", { bloque: "seguros" }]]);
  const ids = (r) => sobre(r.respuestas.find((x) => x.id === 3)).preguntas.map((p) => p.pregunta_id);
  assert.deepEqual(ids(uno), ["seguro-vida-sin-dato", "seguro-gmm-sin-dato", "seguro-auto-sin-dato", "seguro-hogar-sin-dato"]);
  const dos = await hablar(m.db, m.bit, [["proponer-cambio", { respuestas: [{ pregunta_id: "seguro-auto-sin-dato", respuesta: "no-tenemos" }] }]]);
  assert.equal(JSON.parse(dos.respuestas.find((x) => x.id === 3).result.content[0].text).n_propuestas, 1);
  const clave = readFileSync(join(m.bit, "clave"), "utf8").trim();
  const no = abrirPropuestas({ dir: m.bit }).listar().map((x) => x.propuesta).find((p) => p.pregunta_id === "seguro-auto-sin-dato");
  const A = gemelo(m, dir, "por-propuesta");
  const B = gemelo(m, dir, "a-mano");
  const rn = await aplicarEn(no, clave, A, ["s"]);
  assert.deepEqual([rn.ok, rn.corrio, rn.nueva.estado], [true, true, "aplicada"]);
  assert.equal(mant(["set-seguro", "--etiqueta", "seguro-auto", "--estado", "no-contratado", "--tipo", "auto", "--fuente", "declarado", "--db", B.db, "--store", B.store]).status, 0);
  assert.deepEqual(filas(A.db), filas(B.db), "la propuesta y el set-seguro directo dejaron ledgers distintos");
  assert.deepEqual(filas(A.db).seguro.map((x) => [x.etiqueta, x.tipo, x.estado]), [["seguro-auto", "auto", "no-contratado"]], "control no vacuo");
  assert.deepEqual(filas(A.db).verificacion.filter((v) => v.entidad === "seguro").map((v) => [v.campo, v.fuente]), [["estado", "declarado"]],
    "el no-contratado lleva fuente y fecha: caduca al año");
  const tres = await hablar(A.db, m.bit, [["siguiente-pregunta", { bloque: "seguros" }]]);
  assert.equal(ids(tres).includes("seguro-auto-sin-dato"), false, "con la fila, el tipo auto ya no se pregunta");
}));

test("§PROP-ID · E6 → set-prestamo --dia-pago: la propuesta aplicada deja los MISMOS bytes que la puerta directa, y la pregunta se calla", conTemporal(async (dir, m) => {
  const { r } = await preguntarYContestar(m, (ps) => [
    { pregunta_id: "prestamo-dia-pago", huella_identidad: deLa(ps, "prestamo-dia-pago").huella_identidad, respuesta: 15 },
  ]);
  assert.equal(JSON.parse(r.content[0].text).n_propuestas, 1);
  const clave = readFileSync(join(m.bit, "clave"), "utf8").trim();
  const e6 = abrirPropuestas({ dir: m.bit }).listar().map((x) => x.propuesta).find((p) => p.pregunta_id === "prestamo-dia-pago");
  assert.deepEqual([e6.espera, e6.campos, e6.accion], [null, { dia_pago: 15 }, { tipo: "mantenimiento", sub: "set-prestamo" }]);
  const A = gemelo(m, dir, "por-propuesta");
  const B = gemelo(m, dir, "a-mano");
  const r6 = await aplicarEn(e6, clave, A, ["s"]);
  assert.deepEqual([r6.ok, r6.corrio, r6.nueva.estado], [true, true, "aplicada"]);
  assert.equal(mant(["set-prestamo", "--etiqueta", ETQ_PRESTAMO, "--dia-pago", "15", "--db", B.db, "--store", B.store]).status, 0);
  assert.deepEqual(filas(A.db), filas(B.db), "la propuesta y el set-* directo dejaron ledgers distintos");
  assert.deepEqual(filas(A.db).prestamo.map((p) => p.dia_pago), [15], "control no vacuo: el día llegó al ledger");
  // con su día, el préstamo ya no se pregunta
  const otra = await hablar(A.db, m.bit, [["siguiente-pregunta", { bloque: "deuda" }]]);
  assert.equal(sobre(otra.respuestas.find((x) => x.id === 3)).preguntas.some((p) => p.pregunta_id === "prestamo-dia-pago"), false);
}));

test("§PROP-CLI · sin terminal, `aplicar` se NIEGA (exit 3, cero bytes en stdout) y la propuesta sigue pendiente", conTemporal(async (dir, m) => {
  await preguntarYContestar(m, (ps) => [{ pregunta_id: "prestamo-plazo", huella_identidad: deLa(ps, "prestamo-plazo").huella_identidad, respuesta: 14 }]);
  const [x] = abrirPropuestas({ dir: m.bit }).listar();
  const antes = sha(m.db);
  // `detached: true` abre una SESIÓN NUEVA ⇒ sin terminal de control ⇒ `/dev/tty` no abre.
  const r = spawnSync(process.execPath, [ASESOR, "aplicar", x.id, "--bitacora", m.bit, "--db", m.db, "--store", m.store],
    { cwd: RAIZ, encoding: "utf8", detached: true, input: "s\n" });
  assert.equal(r.status, 3, r.stderr);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /\[sin-terminal\]/);
  assert.equal(sha(m.db), antes);
  assert.equal(abrirPropuestas({ dir: m.bit }).leer(x.id).propuesta.estado, "pendiente");
  // la lista: id, bloque, pregunta, sujeto REAL y estado — ni una respuesta
  const l = spawnSync("bash", [GUION, "propuestas"], { cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_BITACORA: m.bit } });
  assert.equal(l.status, 0, l.stderr);
  assert.match(l.stdout, new RegExp(`${x.id} · deuda · prestamo-plazo · prestamo «${ETQ_PRESTAMO}» · pendiente`));
  assert.equal(/\b14\b/.test(l.stdout.replace(x.id, "")), false, "la lista no muestra la respuesta");
  // descartar por el guion
  const d = spawnSync("bash", [GUION, "descartar", x.id], { cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_BITACORA: m.bit } });
  assert.equal(d.status, 0, d.stderr);
  assert.equal(abrirPropuestas({ dir: m.bit }).leer(x.id).propuesta.estado, "descartada");
}));

test("§PROP-CLI · `aplicar` con `--db` sin `--store` (o al revés) se NIEGA nombrado y no toca nada", conTemporal(async (dir, m) => {
  await preguntarYContestar(m, (ps) => [{ pregunta_id: "prestamo-plazo", huella_identidad: deLa(ps, "prestamo-plazo").huella_identidad, respuesta: 14 }]);
  const [x] = abrirPropuestas({ dir: m.bit }).listar();
  const antesDb = sha(m.db), antesStore = sha(m.store);
  for (const [par, motivo] of [[["--db", m.db], "db-sin-store"], [["--store", m.store], "store-sin-db"]]) {
    const r = spawnSync(process.execPath, [ASESOR, "aplicar", x.id, "--bitacora", m.bit, ...par],
      { cwd: RAIZ, encoding: "utf8", detached: true, input: "s\n" });
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, new RegExp(`\\[${motivo}\\]`));
  }
  assert.equal(sha(m.db), antesDb);
  assert.equal(sha(m.store), antesStore);
  assert.equal(abrirPropuestas({ dir: m.bit }).leer(x.id).propuesta.estado, "pendiente");
}));

test("§PROP-CLI · no existe «aplicar todas»: un id que no es id, o dos ids, se rechazan sin tocar nada", () => {
  for (const args of [["aplicar", "todas"], ["aplicar", "ya"], ["aplicar"], ["aplicar", "p-2031-04-10-0001", "p-2031-04-10-0002"], ["descartar", "todas"]]) {
    const r = spawnSync("bash", [GUION, ...args], { cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_BITACORA: join(tmpdir(), "no-existe-asesor") } });
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.stderr}`);
  }
  const fuente = readFileSync(GUION, "utf8").replace(/^\s*#.*$/gm, "");
  assert.doesNotMatch(fuente, /for\s+\w+\s+in|while\s+read|xargs/, "el guion no itera propuestas");
});

// Intent (FINC-212 A1): a run with no typed question must not leave a proposal; a proposal records where it came from.
test("§PROP-ORIGEN · `--origen junta` quita proponer-cambio de la lista y lo niega con motivo cerrado; semana y escritorio lo dejan y sellan su origen", conTemporal(async (dir, m) => {
  const llamada = [["proponer-cambio", { respuestas: [{ pregunta_id: "nivel-de-ajuste", respuesta: "agresivo" }] }]];
  const nombres = (r) => r.respuestas.find((x) => x.id === 2).result.tools.map((t) => t.name);

  const junta = await hablarConServidor({ dbPath: m.db, bitacora: m.bit, hoy: HOY, origen: "junta", llamadas: llamada });
  assert.equal(nombres(junta).includes("proponer-cambio"), false);
  assert.equal(nombres(junta).includes("preparar-acto"), false);
  assert.equal(nombres(junta).length, NOMBRES_DE_HERRAMIENTA.length - 2);
  const negada = junta.respuestas.find((x) => x.id === 3).result;
  assert.deepEqual([negada.isError, JSON.parse(negada.content[0].text)], [true, { error: "propuesta-no-permitida" }]);
  assert.equal(existsSync(join(m.bit, "propuestas")) ? readdirSync(join(m.bit, "propuestas")).length : 0, 0, "una junta no deja propuesta");
  const lineas = readFileSync(join(m.bit, "bitacora.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(lineas.map((l) => [l.herramienta, l.resultado, l.motivo]), [["proponer-cambio", "rechazado", "herramienta-rechazada"]]);

  for (const [origen, esperado] of [["semana", "semana"], [undefined, "escritorio"]]) {
    const r = await hablarConServidor({ dbPath: m.db, bitacora: m.bit, hoy: HOY, origen, llamadas: llamada });
    assert.equal(nombres(r).includes("proponer-cambio"), true);
    assert.equal(nombres(r).length, NOMBRES_DE_HERRAMIENTA.length);
    assert.equal(sobre(r.respuestas.find((x) => x.id === 3)).n_propuestas, 1);
    const d = join(m.bit, "propuestas");
    const ultimo = readdirSync(d).sort().at(-1);
    const guardada = JSON.parse(readFileSync(join(d, ultimo), "utf8"));
    assert.equal(guardada.origen, esperado);
    assert.equal(validarPropuesta(guardada), null, "el archivo con su origen real es válido");
    if (origen) rmSync(join(d, ultimo));
  }
  assert.equal(validarPropuesta({ ...JSON.parse(readFileSync(join(m.bit, "propuestas", readdirSync(join(m.bit, "propuestas")).sort().at(-1)), "utf8")), origen: "otro" }), "origen-invalido");
}));

test("§PROP-PURGA · el canary purga SÓLO las caducadas; la que espera su extensión y la aplicada se quedan", () => {
  const dir = mkdtempSync(join(tmpdir(), "asesor-purga-"));
  try {
    const clave = "f".repeat(64);
    const disco = abrirPropuestas({ dir });
    const base = {
      version: 1, origen: "claude-desktop", pregunta_id: "nivel-de-ajuste", bloque: "plan", entidad: null, etiqueta: null,
      seudonimo: null, huella_identidad: null, accion: { tipo: "declaracion", clase: "nivel-de-ajuste" }, respuesta: "moderado",
      campos: { pct: 60 }, cifras: {}, fuente: "declarado", espera: null, validacion: { ok: true, errores: [] }, estado: "pendiente",
    };
    const viejo = "2020-01-01T10:00:00-06:00";
    const e9 = { ...base, pregunta_id: "retiro-motivo", bloque: "hogar", entidad: "tarjeta", etiqueta: "x", huella_identidad: `hmac-sha256:${"0".repeat(64)}`, accion: { tipo: "extension", id: "E9" }, respuesta: "prueba", campos: { motivo: "prueba" }, espera: "E9" };
    const vieja = sellarPropuesta(base, { id: "p-2020-01-01-0001", creado_en: viejo, clave });
    const espera = sellarPropuesta(e9, { id: "p-2020-01-01-0002", creado_en: viejo, clave });
    const aplicada = conEstado(sellarPropuesta(base, { id: "p-2020-01-01-0003", creado_en: viejo, clave }), "aplicada", { en: viejo, clave });
    const nueva = sellarPropuesta(base, { id: "p-2099-01-01-0001", creado_en: "2099-01-01T10:00:00-06:00", clave });
    for (const p of [vieja, espera, aplicada, nueva]) disco.escribirNueva(p);
    assert.equal(estadoEfectivo(vieja, new Date()), "caducada");
    const r = purgarCaducadas({ dir, ahora: new Date() });
    assert.deepEqual(r, { vivas: 3, purgadas: 1, fallidas: 0, ilegibles: 0 });
    assert.deepEqual(disco.listar().map((x) => x.id), ["p-2020-01-01-0002", "p-2020-01-01-0003", "p-2099-01-01-0001"]);
    // un archivo con una cifra no se escribe
    assert.throws(() => disco.escribirNueva({ ...nueva, id: "p-2099-01-01-0002", campos: { monto: 1 } }), /cifra-en-el-archivo/);
    // ni se escribe dos veces el mismo id
    assert.throws(() => disco.escribirNueva(nueva), /EEXIST/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
