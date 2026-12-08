// Tests de la PREVENCIÓN R3 del diagnóstico de saldos rotos (GO del capitán 2026-10-06):
//   R3-1 · `firmasDeLectura` — `verificar saldos` NOMBRA la forma de una rota que sale de una
//          lectura (el anterior o el cierre impreso), en vez de leerla como otro descuadre.
//   R3-2 · `encadenamientoAlIngerir` — E3 AL INGERIR para el perfil cuyo saldo del resumen no lo
//          juzga nadie (`santander-crédito`): rechazo nombrado ANTES de escribir.
// node:test. Material 100% SINTÉTICO: cifras redondas inventadas, una institución inventada
// (`sintetica/tarjeta`) y fixtures del repo convertidas a PDF en un temporal. Ningún test lee
// data/, config/, output/ ni un estado real.
//
// Correr: node --test scripts/lib/encadenamiento-saldos.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import {
  evaluarAserciones, resumirSaldos, lineasSaldos, firmasDeLectura, ecuacionE3, encadenamientoAlIngerir, mesSiguiente,
} from "./aserciones.mjs";
import { openLedger, migrate, insertEstado, insertTransacciones, upsertAsercion } from "./ledger.mjs";
import { parsePaginas, extraerTotales, PERFILES } from "./pdf-estado.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const FIX = join(AQUI, "..", "..", "tests", "fixtures", "pdf-estado");
const MIGRATIONS = join(AQUI, "..", "..", "db", "migrations");
const INGESTA = join(AQUI, "..", "ingesta-pdf.mjs");
const VERIFICAR = join(AQUI, "..", "verificar.mjs");
const RETIRAR = join(AQUI, "..", "retirar-estado.mjs");
const xhtml = (n) => readFileSync(join(FIX, n), "utf8");
const INST = "sintetica/tarjeta";

// ─── el mes de la forma de fiesta 2026-07, SINTÉTICO ───
// Tres meses de una tarjeta (deuda). En el ledger un cargo es NEGATIVO; Δ = −Σ.
//   05: anterior 50000 · filas −20000 · cierre 70000
//   06: anterior 70000 · filas −10000 +30000 · cierre 50000
//   07: anterior 50000 · filas −5000 · cierre 55000
const ase = (periodo, anterior, cierre, extra = {}) => ({
  institucion: INST, periodo, convencion: "deuda", fuente: "documento", origen_sha256: `sha-${periodo}`,
  saldo_anterior_centavos: anterior, saldo_cierre_centavos: cierre, saldo_a_meses_centavos: null,
  veredicto_tipo: null, veredicto_direccion: null, residual_centavos: null, alcance_pie_resumen_centavos: null, ...extra,
});
const mov = (periodo, suma, n = 1) => ({ institucion: INST, periodo, suma_centavos: suma, n });
const sanos = () => [ase("2026-05", 50000, 70000), ase("2026-06", 70000, 50000), ase("2026-07", 50000, 55000)];
const movs = () => [mov("2026-05", -20000), mov("2026-06", 20000, 2), mov("2026-07", -5000)];
const reemplazar = (arr, periodo, cambio) => arr.map((a) => (a.periodo === periodo ? { ...a, ...cambio } : a));
const fila = (filas, p) => filas.find((f) => f.periodo === p);
const firmasDe = (filas, p) => (firmasDeLectura(filas).get(`${INST}|${p}`) || []).map((x) => x.firma);

test("§R3-0 — CONTROL: los tres meses sanos cuadran en las tres ecuaciones y no llevan firma", () => {
  const filas = evaluarAserciones(sanos(), movs());
  for (const f of filas) for (const k of ["E1", "E2", "E3"]) assert.notEqual(f[k].estado, "rota", `${f.periodo} ${k}`);
  assert.equal(firmasDeLectura(filas).size, 0);
});

test("★ §R3-1 — la forma de fiesta 2026-07 (el anterior leído con tres dígitos distintos): E1 falta · E3 sobra · E2 cuadra ⇒ `anterior-sospechado`", () => {
  const filas = evaluarAserciones(reemplazar(sanos(), "2026-07", { saldo_anterior_centavos: 53210 }), movs());
  const j = fila(filas, "2026-07");
  assert.equal(j.E1.estado, "rota"); assert.equal(j.E1.direccion, "falta");
  assert.equal(j.E3.estado, "rota"); assert.equal(j.E3.direccion, "sobra");
  assert.equal(j.E2.estado, "cuadra");
  assert.deepEqual(firmasDe(filas, "2026-07"), ["anterior-sospechado"]);
  assert.deepEqual(firmasDe(filas, "2026-06"), [], "el mes previo NO se acusa: su cadena cuadra");
  // La CURA (el anterior correcto) apaga la firma: no es un adorno que se queda.
  assert.equal(firmasDeLectura(evaluarAserciones(sanos(), movs())).size, 0);
});

test("§R3-2 — el CIERRE leído mal: E1 = E2 en el mes y el E3 del siguiente con el residuo opuesto ⇒ `cierre-sospechado` + su eco", () => {
  const filas = evaluarAserciones(reemplazar(sanos(), "2026-06", { saldo_cierre_centavos: 58000 }), movs());
  const jun = fila(filas, "2026-06"), jul = fila(filas, "2026-07");
  assert.equal(jun.E1.delta_centavos, jun.E2.delta_centavos);
  assert.equal(jul.E3.delta_centavos, -jun.E1.delta_centavos);
  assert.deepEqual(firmasDe(filas, "2026-06"), ["cierre-sospechado"]);
  assert.deepEqual(firmasDe(filas, "2026-07"), ["eco-del-cierre"], "las rotas del siguiente se atribuyen, no se persiguen solas");
  assert.equal(firmasDeLectura(filas).get(`${INST}|2026-06`)[0].periodo_relacionado, "2026-07");
});

test("★ §R3-3 — NEGATIVA: una EDICIÓN del libro (una fila borrada) NO se nombra como lectura — E1 = E2 pero el siguiente encadena", () => {
  const filas = evaluarAserciones(sanos(), reemplazar(movs(), "2026-06", { suma_centavos: 30000, n: 1 }));
  const jun = fila(filas, "2026-06");
  assert.equal(jun.E1.estado, "rota"); assert.equal(jun.E2.estado, "rota");
  assert.equal(fila(filas, "2026-07").E3.estado, "cuadra");
  assert.equal(firmasDeLectura(filas).size, 0, "la rota sigue siendo un descuadre, sin sospecha de lectura");
});

test("§R3-4 — NEGATIVAS: dos defectos a la vez, un residuo que no es exactamente opuesto, un tipificado, un mes sin siguiente", () => {
  // anterior mal leído Y una fila del mes distinta ⇒ E2 rota ⇒ no es la firma.
  let filas = evaluarAserciones(reemplazar(sanos(), "2026-07", { saldo_anterior_centavos: 53210 }), reemplazar(movs(), "2026-07", { suma_centavos: -6000 }));
  assert.equal(fila(filas, "2026-07").E2.estado, "rota");
  assert.equal(firmasDeLectura(filas).size, 0);
  // cierre del mes mal leído pero el siguiente acusa OTRA cantidad (también su anterior se movió).
  filas = evaluarAserciones(reemplazar(reemplazar(sanos(), "2026-06", { saldo_cierre_centavos: 58000 }), "2026-07", { saldo_anterior_centavos: 51000 }), movs());
  assert.deepEqual(firmasDe(filas, "2026-06"), [], "sin la forma exacta al centavo, silencio");
  // un E1 tipificado (§B10) ya tiene nombre: la firma no lo toca.
  filas = evaluarAserciones(reemplazar(sanos(), "2026-07", { saldo_anterior_centavos: 53210, veredicto_tipo: "descuadre-explicable", veredicto_direccion: "falta", residual_centavos: -3210 }), movs());
  assert.equal(fila(filas, "2026-07").E1.estado, "tipificado");
  assert.equal(firmasDeLectura(filas).size, 0);
  // el último mes con E1 = E2 no tiene quién lo acuse ⇒ no se nombra el cierre.
  filas = evaluarAserciones(reemplazar(sanos(), "2026-07", { saldo_cierre_centavos: 59000 }), movs());
  assert.equal(firmasDeLectura(filas).size, 0);
});

test("§R3-5 — con el término de alcance pie↔resumen (#115) en E1/E2 el álgebra sigue valiendo: la firma se nombra igual", () => {
  const filas = evaluarAserciones(
    reemplazar(sanos(), "2026-07", { saldo_anterior_centavos: 53210, saldo_cierre_centavos: 55700, alcance_pie_resumen_centavos: 700 }), movs());
  assert.equal(fila(filas, "2026-07").E2.estado, "cuadra");
  assert.deepEqual(firmasDe(filas, "2026-07"), ["anterior-sospechado"]);
});

test("§R3-6 — `saldos` lo DICE, leak-safe, y el estado y el exit no cambian: una rota sigue rota", () => {
  const filas = evaluarAserciones(reemplazar(sanos(), "2026-07", { saldo_anterior_centavos: 53210 }), movs());
  const res = resumirSaldos(filas);
  assert.equal(res.exit, 4, "la firma es una SOSPECHA, no una cura: exit 4 igual");
  assert.equal(res.rotas, 2);
  const txt = lineasSaldos(filas, res).join("\n");
  const bloque = txt.split(`${INST} 2026-07`)[1].split("resumen:")[0];
  assert.match(bloque, /E1: rota \(falta\)\n.*E2: cuadra\n.*E3: rota \(sobra\)\n {6}⚠ firma: el anterior impreso no encadena con el cierre previo y la cadena de filas sí/);
  assert.match(bloque, /sh ops\/dev\/corregir\.sh manual <emisor> 2026-07\` \(causa sin-asercion · saldo_anterior\)/);
  assert.match(txt, /1 rota\(s\) con firma de LECTURA/);
  for (const n of ["3210", "32.10", "53210", "532.10"]) assert.ok(!txt.includes(n), `leak-safe sin --montos: ${n}`);
  // Sin firma, la salida es la de siempre (ni el renglón de conteo).
  assert.ok(!lineasSaldos(evaluarAserciones(sanos(), movs()), resumirSaldos(evaluarAserciones(sanos(), movs()))).join("\n").includes("firma"));
});

test("§R3-7 — UNA definición de E3: la de `evaluarAserciones` ES `ecuacionE3` (con a meses del mes previo)", () => {
  const ases = reemplazar(reemplazar(sanos(), "2026-06", { saldo_a_meses_centavos: 4000 }), "2026-07", { saldo_anterior_centavos: 46000 });
  const filas = evaluarAserciones(ases, movs());
  for (const a of ases) {
    const prev = ases.find((x) => x.periodo === (a.periodo === "2026-07" ? "2026-06" : a.periodo === "2026-06" ? "2026-05" : "nada")) || null;
    assert.deepEqual(fila(filas, a.periodo).E3, ecuacionE3(a.saldo_anterior_centavos, prev), a.periodo);
  }
  assert.equal(fila(filas, "2026-07").E3.estado, "cuadra", "anterior + a_meses[P−1] == cierre[P−1]");
  assert.equal(mesSiguiente("2026-12"), "2027-01");
  assert.equal(mesSiguiente("2026-1"), null);
});

// ─── R3-2 · E3 AL INGERIR (PURA) ───

const DOS_BLOQUES = { verificable: true, saldo_anterior: 50000, saldo_cierre: 55000, cargos: 5000, pagos: 0, operandos_de_dos_bloques: true };
const vigente = () => true;
const enc = (o) => encadenamientoAlIngerir({ institucion: INST, periodo: "2026-07", totales: DOS_BLOQUES, convencion: "deuda", estadoVigente: vigente, ...o });

test("★ §R3-8 — E3 al ingerir: cuadra con el cierre previo · rota con su dirección · sin previo ni anterior es no-evaluable", () => {
  assert.deepEqual(enc({ aserciones: sanos() }).E3, { estado: "cuadra" });
  const r = enc({ aserciones: sanos(), totales: { ...DOS_BLOQUES, saldo_anterior: 53210 } });
  assert.equal(r.aplica, true); assert.equal(r.periodo_previo, "2026-06");
  assert.equal(r.E3.estado, "rota"); assert.equal(r.E3.direccion, "sobra");
  assert.deepEqual(enc({ aserciones: [] }).E3, { estado: "no-evaluable", motivo: "hueco-mes-anterior" });
  assert.deepEqual(enc({ aserciones: sanos(), totales: { ...DOS_BLOQUES, saldo_anterior: undefined } }).E3,
    { estado: "no-evaluable", motivo: "sin-saldo-anterior" });
  // el saldo a meses del mes previo entra, como en `saldos`.
  const conMeses = reemplazar(sanos(), "2026-06", { saldo_a_meses_centavos: 4000 });
  assert.equal(enc({ aserciones: conMeses, totales: { ...DOS_BLOQUES, saldo_anterior: 46000 } }).E3.estado, "cuadra");
  // otra institución no es el mes previo.
  assert.equal(enc({ aserciones: sanos().map((a) => ({ ...a, institucion: "otra/tarjeta" })) }).E3.motivo, "hueco-mes-anterior");
});

test("§R3-9 — un mes previo RETIRADO no juzga (su aserción sobrevive al retiro), y sin el predicado de vigencia la función se NIEGA", () => {
  const r = enc({ aserciones: sanos(), totales: { ...DOS_BLOQUES, saldo_anterior: 53210 }, estadoVigente: (sha) => sha !== "sha-2026-06" });
  assert.deepEqual(r.E3, { estado: "no-evaluable", motivo: "mes-previo-retirado" });
  // Se niega SIEMPRE, también sin mes previo: si sólo lanzara al consultarlo, un llamador que lo
  // olvida pasaría todas sus pruebas sin previo (medido por sabotaje: el control viejo era vacuo).
  for (const aserciones of [sanos(), []]) {
    assert.throws(() => enc({ aserciones, estadoVigente: undefined }), /estadoVigente\(sha\) es obligatorio/,
      "sin el predicado, tratar todo previo como retirado apagaría el guard en silencio");
  }
});

test("★ §R3-10 — ALCANCE CERRADO por el juez de §B10: sólo `operandos-de-dos-bloques`; bbva/hsbc, amex y el débito NO cambian", () => {
  const malo = sanos();
  const tot = (n, id) => extraerTotales(parsePaginas(xhtml(n)), PERFILES[id]);
  const casos = {
    "santander-crédito": ["estado-santander-credito-sintetico.xhtml", true],
    bbva: ["estado-bbva-sintetico.xhtml", false],
    hsbc: ["estado-hsbc-sintetico.xhtml", false],
    "santander-débito": ["estado-santander-debito-sintetico.xhtml", false],
  };
  for (const [id, [f, aplica]] of Object.entries(casos)) {
    const t = tot(f, id);
    assert.ok(t.verificable, `${id}: CONTROL — el fixture produce totales`);
    const r = encadenamientoAlIngerir({ aserciones: malo, institucion: INST, periodo: "2026-07", totales: { ...t, saldo_anterior: 1 }, convencion: PERFILES[id].convencionSaldo, estadoVigente: vigente });
    assert.equal(r.aplica, aplica, id);
    if (aplica) assert.equal(r.E3.estado, "rota", `${id}: un anterior que no encadena se rechaza`);
  }
  // amex (un bloque, cuatro campos sin bandera): tampoco.
  assert.equal(enc({ aserciones: malo, totales: { ...DOS_BLOQUES, operandos_de_dos_bloques: undefined, saldo_anterior: 1 } }).aplica, false);
});

// ─── los CLI de verdad ───

const correr = (cli, argv) => {
  const r = spawnSync(process.execPath, [cli, ...argv], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return { salida: `${r.stdout}${r.stderr}`, status: r.status };
};
const PIE = "estado-santander-credito-pie-sin-de.xhtml";          // cuadra ⇒ entra
const SIGNO = "estado-santander-credito-signo.xhtml";            // cuadra ⇒ entra (otro sha)
const NO_CUADRA = "estado-santander-credito-pie-sin-de-no-cuadra.xhtml";
function arbol() {
  const raiz = mkdtempSync(join(tmpdir(), "r3-encadenamiento-"));
  const pdf = (fixture) => {
    const ruta = join(raiz, `${fixture}.pdf`);
    writeFileSync(ruta, pdfDeTexto(parseFixture(xhtml(fixture)), { rayasEnForma: true }));
    return ruta;
  };
  return { raiz, db: join(raiz, "ledger.sqlite"), pdf };
}
const ingerir = (file, periodo, db, extra = []) => correr(INGESTA, ["--file", file, "--institucion", INST, "--perfil", "santander-crédito", "--periodo", periodo, "--db", db, ...extra]);
const sql = (db, q, ...p) => { const d = new DatabaseSync(db); try { return d.prepare(q).run(...p); } finally { d.close(); } };
const estados = (db, periodo) => { const d = new DatabaseSync(db, { readOnly: true }); try { return d.prepare("SELECT COUNT(*) n FROM estado_cuenta WHERE periodo = ?").get(periodo).n; } finally { d.close(); } };
const anteriorDe = (fixture) => extraerTotales(parsePaginas(xhtml(fixture)), PERFILES["santander-crédito"]).saldo_anterior;

test("★ §R3-11 — CLI: un anterior que no encadena con el cierre previo se RECHAZA nombrado, en dry-run y en real, sin escribir; encadenado ENTRA", () => {
  const { raiz, db, pdf } = arbol();
  try {
    assert.equal(ingerir(pdf(PIE), "2026-01", db).status, 0, "el mes previo entra (sin previo: no-evaluable)");
    const ant = anteriorDe(SIGNO);
    assert.ok(Number.isFinite(ant), "CONTROL — el fixture imprime un saldo anterior");
    sql(db, "UPDATE asercion_saldo SET saldo_cierre_centavos = ?, saldo_a_meses_centavos = NULL WHERE periodo = '2026-01'", ant + 12345);

    const seco = ingerir(pdf(SIGNO), "2026-02", db, ["--dry-run"]);
    assert.equal(seco.status, 1, seco.salida);
    assert.match(seco.salida, /RECHAZADO — \[anterior-no-encadena\] sintetica\/tarjeta 2026-02: .* aserción de 2026-01 \(E3 falta\)/);
    assert.match(seco.salida, /sh ops\/dev\/corregir\.sh manual <emisor> 2026-02 {2}\(causa sin-asercion · saldo_anterior\)/);
    assert.ok(!/\$\d/.test(seco.salida.split("anterior-no-encadena")[1]), "leak-safe: sin --montos no sale el residuo");
    assert.ok(!seco.salida.includes("DRY-RUN — extraería"), "el rechazo cae ANTES del dry-run");

    const real = ingerir(pdf(SIGNO), "2026-02", db);
    assert.equal(real.status, 1, real.salida);
    assert.match(real.salida, /\[anterior-no-encadena\]/);
    assert.equal(estados(db, "2026-02"), 0, "NADA se escribió");
    assert.match(ingerir(pdf(SIGNO), "2026-02", db, ["--dry-run", "--montos"]).salida, /E3 falta · \$-123\.45/);

    // El cierre previo que SÍ encadena ⇒ entra, y lo dice.
    sql(db, "UPDATE asercion_saldo SET saldo_cierre_centavos = ? WHERE periodo = '2026-01'", ant);
    const ok = ingerir(pdf(SIGNO), "2026-02", db);
    assert.equal(ok.status, 0, ok.salida);
    assert.match(ok.salida, /encadenamiento con 2026-01 \(E3 al ingerir\): cuadra/);
    assert.equal(estados(db, "2026-02"), 1);
    const s = correr(VERIFICAR, ["saldos", "--db", db]);
    assert.match(s.salida, /sintetica\/tarjeta 2026-02 [^\n]*\n(?: {6}E[12]: [^\n]*\n){2} {6}E3: cuadra/);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("§R3-12 — CLI: el mes previo RETIRADO no juzga · un mes que DESCUADRA se rechaza por su descuadre, no por E3", () => {
  const { raiz, db, pdf } = arbol();
  try {
    assert.equal(ingerir(pdf(PIE), "2026-01", db).status, 0);
    sql(db, "UPDATE asercion_saldo SET saldo_cierre_centavos = ? WHERE periodo = '2026-01'", anteriorDe(SIGNO) + 12345);
    // El orden de lo accionable: un mes que no cuadra se rechaza por el CUADRE.
    const nc = ingerir(pdf(NO_CUADRA), "2026-02", db);
    assert.equal(nc.status, 1);
    assert.ok(!nc.salida.includes("anterior-no-encadena"), nc.salida);
    assert.match(nc.salida, /descuadre/i);
    // Retirado el previo, su aserción queda pero ya no describe un documento del libro.
    const ret = correr(RETIRAR, ["--institucion", INST, "--periodo", "2026-01", "--motivo", "prueba sintética", "--confirmar", "--db", db]);
    assert.equal(ret.status, 0, ret.salida);
    const r = ingerir(pdf(SIGNO), "2026-02", db);
    assert.equal(r.status, 0, r.salida);
    assert.match(r.salida, /E3 al ingerir\): no-evaluable \[mes-previo-retirado\]/);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("§R3-13 — CLI: sin ledger el dry-run no lo crea, y otro perfil (bbva) no pasa por el guard aunque su previo no encadene", () => {
  const { raiz, db, pdf } = arbol();
  try {
    const r = ingerir(pdf(SIGNO), "2026-02", db, ["--dry-run"]);
    assert.equal(r.status, 0, r.salida);
    assert.ok(!r.salida.includes("E3 al ingerir"));
    assert.equal(spawnSync("test", ["-e", db]).status, 1, "el dry-run no creó el ledger");
    const bb = (f, p) => correr(INGESTA, ["--file", f, "--institucion", "bbva", "--periodo", p, "--db", db]);
    const f1 = join(raiz, "b1.pdf"); writeFileSync(f1, pdfDeTexto(parseFixture(xhtml("estado-bbva-sintetico.xhtml"))));
    const f2 = join(raiz, "b2.pdf"); writeFileSync(f2, pdfDeTexto(parseFixture(xhtml("estado-bbva-alcances-del-pie-y-del-resumen.xhtml"))));
    assert.equal(bb(f1, "2026-01").status, 0);
    sql(db, "UPDATE asercion_saldo SET saldo_cierre_centavos = saldo_cierre_centavos + 12345 WHERE periodo = '2026-01'");
    const b = bb(f2, "2026-02");
    assert.equal(b.status, 0, b.salida);
    assert.ok(!b.salida.includes("E3 al ingerir"), "bbva tiene juez propio del resumen: ni se consulta");
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("★ §R3-14 — CLI `verificar saldos`: la forma de fiesta 2026-07 reproducida en un libro SINTÉTICO sale NOMBRADA", () => {
  const raiz = mkdtempSync(join(tmpdir(), "r3-firma-"));
  const dbp = join(raiz, "ledger.sqlite");
  try {
    const db = openLedger(dbp);
    migrate(db, MIGRATIONS);
    const meses = [["2026-05", 50000, 70000, [-20000]], ["2026-06", 70000, 50000, [-10000, 30000]], ["2026-07", 53210, 55000, [-5000]]];
    for (const [periodo, anterior, cierre, montos] of meses) {
      const sha = `${periodo.replace("-", "")}`.padEnd(64, "a");
      const id = insertEstado(db, { institucion: INST, periodo, archivo: `sintetico-${periodo}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-10-06T00:00:00Z" });
      insertTransacciones(db, id, montos.map((m, i) => ({ fecha: `${periodo}-1${i}`, descripcion: `MOVIMIENTO SINTETICO ${i}`, monto_centavos: m, moneda: "MXN" })), sha);
      upsertAsercion(db, { institucion: INST, periodo, convencion: "deuda", saldo_anterior_centavos: anterior, saldo_cierre_centavos: cierre, saldo_a_meses_centavos: null, origen_sha256: sha, fuente: "documento", creada_en: "2026-10-06T00:00:00Z" });
    }
    db.close();
    const s = correr(VERIFICAR, ["saldos", "--db", dbp]);
    assert.equal(s.status, 4, s.salida);
    const jul = s.salida.split(`${INST} 2026-07`)[1];
    assert.match(jul, /E1: rota \(falta\)\n {6}E2: cuadra\n {6}E3: rota \(sobra\)\n {6}⚠ firma: el anterior impreso no encadena/);
    assert.ok(!s.salida.split(`${INST} 2026-07`)[0].includes("⚠ firma"), "los meses sanos no llevan firma");
    for (const n of ["3210", "32.10", "532.10"]) assert.ok(!s.salida.includes(n), `leak-safe: ${n}`);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});
