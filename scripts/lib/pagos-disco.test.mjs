// Tests de la CÁSCARA de «Pagos y deuda» (`pagos-disco.mjs`) y de su CLI (`scripts/pagos.mjs`),
// sobre ledgers SINTÉTICOS con el esquema REAL (las migraciones del repo): en memoria o en un
// temporal. Ningún test lee data/ — la cobertura se apunta con `--raiz` a un árbol de descarte.
//
// Lo que se falsea acá y no en el constructor: (5) del plan — un ledger donde dos tarjetas declaran
// la MISMA carpeta produce `institucion-ambigua` y NO un número —, la frontera de sólo lectura, y la
// IDENTIDAD con los dos CLI que ya contestaban lo mismo: `calendario-pagos --cortes` (mismo `cabe`,
// mismas fechas) y `estrategia-deuda` (mismo orden). Un solo juez.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, migrate, insertEstado, upsertAsercion, guardarDeclaracion } from "./ledger.mjs";
import { abrirLedgerDeLectura, insumosDePagos } from "./pagos-disco.mjs";
import { construirModeloPagos } from "./pagos-modelo.mjs";
import { validarModeloPagos } from "./pagos-contrato.mjs";
import { MOTIVOS_DE_CUPO } from "./cortes-de-pago.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const MIGRATIONS = join(RAIZ, "db", "migrations");
const HOY = "2026-10-06";

/**
 * Siembra un ledger con el esquema real. TODO sintético. Con `ambigua`, dos tarjetas declaran la
 * carpeta `santander` Y existe una aserción de esa carpeta con su diferido: el caso en que, antes
 * de la unión compartida, las dos recibían el MISMO número.
 */
function sembrar(db, { ambigua = false, saldoAzul = 1842300, declaraciones = [], fechados = false, polizas = false } = {}) {
  migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Uno", "s1");
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Dos", "s1");
  const tarjeta = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)");
  tarjeta.run("Azul", 1, saldoAzul, 5000000, "45.5", 19, 10, "bbva", "s1");
  tarjeta.run("Roja", 2, 455000, 2000000, "52.0", 25, 15, "santander/Roja", "s1");
  if (ambigua) {
    tarjeta.run("Fiesta sint", 1, 300000, 1000000, "40.0", 2, 22, "santander", "s1");
    tarjeta.run("Lila sint", 2, 200000, 1000000, "41.0", 2, 22, "santander", "s1");
  }
  db.prepare("INSERT INTO prestamo (etiqueta, participante_id, monto_centavos, plazo, tasa, prioritaria, sesion_id) VALUES (?,?,?,?,?,?,?)")
    .run("Familiar", 1, 3000000, "24", "0", 1, "s1");
  db.prepare("INSERT INTO prestamo (etiqueta, participante_id, monto_centavos, plazo, tasa, prioritaria, sesion_id) VALUES (?,?,?,?,?,?,?)")
    .run("Auto", 2, 8940000, "34", "12.4", 0, "s1");
  db.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, clase_flujo, sesion_id) VALUES (?,?,?,?)").run("Renta", 1450000, "gasto-real", "s1");
  db.prepare("INSERT INTO evento (etiqueta, descripcion, deadline, sesion_id) VALUES (?,?,?,?)").run("Notario", "cita", "2026-10-09", "s1");
  const estado = (institucion, periodo, cierre, aMeses) => {
    const sha = `sha-sint-${institucion.replace(/\W/g, "")}-${periodo}`;
    insertEstado(db, { institucion, periodo, archivo: `${periodo}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-10-01T00:00:00Z" });
    upsertAsercion(db, {
      institucion, periodo, convencion: "deuda", saldo_anterior_centavos: 100000, saldo_cierre_centavos: cierre,
      origen_sha256: sha, fuente: "estado-de-cuenta", creada_en: "2026-10-01T00:00:00Z", saldo_a_meses_centavos: aMeses,
    });
  };
  estado("bbva", "2026-08", 1790500, 310000);
  estado("bbva", "2026-09", 1842300, 300000);
  estado("santander/Roja", "2026-09", 455000, 50000);
  if (ambigua) estado("santander", "2026-09", 500000, 40000);
  const marca = db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES (?,?,?,?,?)");
  for (const etq of ["Azul", "Roja"]) {
    for (const campo of ["saldo", "tasa"]) marca.run("tarjeta", etq, campo, "estado-de-cuenta", "2026-09-28");
    for (const campo of ["corte", "pago"]) marca.run("tarjeta", etq, campo, "contrato", "2026-08-01");
  }
  for (const d of declaraciones) guardarDeclaracion(db, d);
  // D4 (migración 0040): los dos préstamos y la renta con DÍA DE PAGO. El del auto ancla su plazo
  // (contador con horizonte); el familiar no (su mensualidad viaja sin cortar sus vencimientos).
  if (fechados) {
    db.prepare("UPDATE prestamo SET dia_pago = ? WHERE etiqueta = ?").run(12, "Familiar");
    db.prepare("UPDATE prestamo SET dia_pago = ? WHERE etiqueta = ?").run(31, "Auto");
    db.prepare("UPDATE gasto_fijo SET dia_pago = ? WHERE etiqueta = ?").run(1, "Renta");
    marca.run("prestamo", "Auto", "plazo", "contrato", "2026-09-15");
  }
  // SPEC-finanzas§documentos-6 (PR 5): tres pólizas — una verificada contra la póliza (su monto se
  // rinde), una sin verificar (su fecha sí, su monto no) y una sin vigencia (sin fecha, NOMBRADA) —,
  // una ausencia declarada (no tiene recibo) y la mensualidad del CONTRATO del auto, distinta de la
  // calculada (el cruce se DICE en las dos superficies).
  if (polizas) {
    const seguro = db.prepare(`INSERT INTO seguro (etiqueta, tipo, estado, prima_centavos, periodicidad_pago, vigencia_desde, vigencia_hasta, sesion_id)
      VALUES (?,?,?,?,?,?,?,?)`);
    seguro.run("Vida sint", "vida", "contratado", 150000, "mensual", "2026-03-20", "2027-03-20", "s1");
    seguro.run("Auto sint", "auto", "contratado", 900000, "trimestral", "2026-02-10", "2027-02-10", "s1");
    seguro.run("Hogar sint", "hogar", "contratado", 300000, "anual", null, null, "s1");
    seguro.run("Gmm sint", "gmm", "no-contratado", null, null, null, null, "s1");
    for (const campo of ["prima", "periodicidad_pago"]) marca.run("seguro", "Vida sint", campo, "poliza", "2026-03-20");
    db.prepare("UPDATE prestamo SET pago_mensual_centavos = ? WHERE etiqueta = ?").run(123400, "Auto");
  }
  return db;
}

const modeloDe = (db) => construirModeloPagos(insumosDePagos({ db, hoy: HOY }), { hoy: HOY });

// ── (5) institución AMBIGUA: un motivo, jamás un número ─────────────────────────────────────

test("(5) en un ledger sintético, dos tarjetas con la MISMA carpeta producen `institucion-ambigua` y no un número", () => {
  const db = sembrar(openLedger(":memory:"), { ambigua: true });
  const m = modeloDe(db);
  assert.equal(validarModeloPagos(m).ok, true, JSON.stringify(validarModeloPagos(m).errores));
  for (const etq of ["Fiesta sint", "Lila sint"]) {
    const f = m.fichas.find((x) => x.etiqueta === etq);
    assert.equal(f.union.motivo, "institucion-ambigua", etq);
    for (const k of ["total", "pngi"]) {
      assert.equal(f.tres_numeros[k].centavos, null, `${etq}.${k} trae un número de una carpeta que no es sólo suya`);
      assert.equal(f.tres_numeros[k].motivo, "institucion-ambigua");
    }
    // Y el diferido de esa carpeta NO se reparte a las dos en el veredicto: su corte queda ciego.
    const corte = m.veredicto.meses.flatMap((x) => x.cortes).find((c) => c.etiqueta === etq);
    assert.deepEqual([corte.monto.centavos, corte.monto.motivo], [null, "diferido-no-medido"]);
  }
  // Control: la tarjeta con carpeta propia SÍ tiene sus números.
  assert.equal(m.fichas.find((x) => x.etiqueta === "Azul").tres_numeros.total.centavos, 1842300);
});

test("un estado RETIRADO no mide: su aserción sobrevive en el ledger y aun así no da número", () => {
  const db = sembrar(openLedger(":memory:"));
  db.prepare("DELETE FROM estado_cuenta WHERE institucion = 'santander/Roja'").run();
  const m = modeloDe(db);
  assert.equal(m.fichas.find((x) => x.etiqueta === "Roja").tres_numeros.total.motivo, "sin-asercion");
});

test("la cáscara devuelve un objeto PLANO y serializable (la misma forma que los fixtures)", () => {
  const ins = insumosDePagos({ db: sembrar(openLedger(":memory:")), hoy: HOY });
  // PLANO = sólo null, booleanos, números finitos, textos, listas y objetos: nada que JSON pierda
  // en silencio (una función, un Set, un Map, un `undefined`, un NaN).
  const noPlanos = [];
  const recorrer = (x, ruta) => {
    if (x === null || typeof x === "boolean" || typeof x === "string") return;
    if (typeof x === "number") { if (!Number.isFinite(x)) noPlanos.push(ruta); return; }
    if (Array.isArray(x)) { x.forEach((y, i) => recorrer(y, `${ruta}[${i}]`)); return; }
    if (typeof x === "object" && !(x instanceof Map) && !(x instanceof Set)) { for (const [k, v] of Object.entries(x)) recorrer(v, `${ruta}.${k}`); return; }
    noPlanos.push(ruta);
  };
  recorrer(ins, "$");
  assert.deepEqual(noPlanos, []);
  for (const k of ["tarjetas", "prestamos", "gastos_fijos", "eventos", "verificaciones", "aserciones", "shas_vigentes", "movimientos_costo", "declaraciones"]) {
    assert.ok(k in ins, k);
  }
  assert.equal(ins.cobertura, null, "sin raíz la cobertura NO se inventa: queda ciega y el modelo lo declara");
  // Sin una sola declaración guardada (D2), viajan VACÍAS — jamás supuestas.
  assert.deepEqual(ins.declaraciones.disponible_por_mes, {});
  assert.equal(ins.declaraciones.abono_extra_mensual, null);
  assert.deepEqual(ins.declaraciones.diferido_por_etiqueta, {});
  assert.deepEqual(ins.declaraciones.parcialidad_por_etiqueta, {});
  assert.deepEqual(ins.tarjetas.map((t) => t.persona), ["titular", "pareja"]);
});

// ── SÓLO LECTURA ─────────────────────────────────────────────────────────────────────────────

function ledgerEnDisco(opts) {
  const dir = mkdtempSync(join(tmpdir(), "pagos-disco-"));
  const ruta = join(dir, "ledger.sqlite");
  const db = sembrar(openLedger(ruta), opts);
  db.close();
  mkdirSync(join(dir, "raiz"));
  return { dir, ruta, raiz: join(dir, "raiz") };
}
const sha = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");

test("SÓLO LECTURA: el libro se abre `readOnly` — una escritura se niega, y el CLI no cambia un byte", () => {
  const { dir, ruta, raiz } = ledgerEnDisco();
  try {
    const db = abrirLedgerDeLectura(ruta);
    assert.throws(() => db.exec("INSERT INTO participante (nombre, sesion_id) VALUES ('x','x')"), /readonly|read-only|attempt to write/i);
    db.close();
    const antes = sha(ruta);
    execFileSync(process.execPath, [join(RAIZ, "scripts", "pagos.mjs"), "--db", ruta, "--hoy", HOY, "--raiz", raiz, "--json"], { encoding: "utf8" });
    assert.equal(sha(ruta), antes, "el CLI modificó el libro");
    assert.equal(abrirLedgerDeLectura(join(dir, "no-existe.sqlite")), null, "un libro ausente no se CREA al abrirlo");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CONFINAMIENTO: un libro fuera del árbol se niega antes de tocarlo (la guarda de 0157)", () => {
  assert.throws(() => abrirLedgerDeLectura("/libro-ajeno/fuera-del-arbol/ledger.sqlite"), /libro-fuera-del-arbol|fuera del árbol|no está bajo/i);
});

// ── IDENTIDAD con los CLI que ya contestaban lo mismo: un solo juez ────────────────────────

const correr = (script, args) => execFileSync(process.execPath, [join(RAIZ, "scripts", script), ...args], { encoding: "utf8" });
const pagosJson = (ruta, raiz) => JSON.parse(correr("pagos.mjs", ["--db", ruta, "--hoy", HOY, "--raiz", raiz, "--json"]));

/** Lo que `calendario-pagos --cortes` IMPRIME, leído de vuelta: mes → {cabe, motivo, cortes}. */
function leerCalendario(texto) {
  const porGlosa = Object.fromEntries(Object.entries(MOTIVOS_DE_CUPO).map(([k, g]) => [g, k]));
  const meses = [];
  for (const linea of texto.split("\n")) {
    // `.*?` y «NO CABE» PRIMERO: con `.*` codicioso, «⚠ NO CABE» se leía como «CABE» (el
    // parser no tenía un solo caso que no cupiera; lo destapó el de las declaraciones, recibo 0248).
    const mm = /^(\d{4}-\d{2})\s+(\d+) corte\(s\).*?\s(⚠ NO CABE|CABE|· sin veredicto)/.exec(linea);
    if (mm) {
      const cabe = mm[3] === "CABE" ? true : mm[3] === "⚠ NO CABE" ? false : null;
      meses.push({ mes: mm[1], n: Number(mm[2]), cabe, motivo: cabe === true ? "cabe" : cabe === false ? "no-cabe" : null, cortes: [], primas: [] });
      continue;
    }
    const mc = /^ {4}(\d{4}-\d{2}-\d{2}) {2}(.{19})/.exec(linea);
    if (mc && meses.length) { meses.at(-1).cortes.push(`${mc[1]}|${mc[2].trim()}`); continue; }
    // Una PRIMA (§documentos-6): renglón `◦`, fuera de los cortes; `—` = su monto se calla.
    const mp = /^ {4}◦ (\d{4}-\d{2}-\d{2}) {2}(.{19})\s*(\S+)/.exec(linea);
    if (mp && meses.length) { meses.at(-1).primas.push(`${mp[1]}|${mp[2].trim()}|${mp[3] === "—" ? "callada" : "rinde"}`); continue; }
    const mg = /^ {4}· (.+?)(?::.*)?$/.exec(linea);
    if (mg && meses.length && porGlosa[mg[1]]) meses.at(-1).motivo = porGlosa[mg[1]];
  }
  return meses;
}

// D2 (recibo 0248): con declaraciones GUARDADAS —disponible de dos meses, la parcialidad de una
// tarjeta y el diferido de otra que pisa al medido— las dos superficies las leen IGUAL. Sin eso,
// dos superficies dirían dos disponibles. Los meses se eligen para que haya un CABE y un NO CABE.
const DECLARADAS = [
  { clase: "disponible-mes", mes: "2026-10", centavos: 9000000, declarado_en: "2026-10-02" },
  { clase: "disponible-mes", mes: "2026-11", centavos: 100, declarado_en: "2026-10-02" },
  { clase: "diferido", sujeto: "Roja", centavos: 0, declarado_en: "2026-10-02" },
  { clase: "parcialidad", sujeto: "Azul", centavos: 25000, declarado_en: "2026-10-02" },
  // Con la parcialidad de las DOS tarjetas, noviembre tiene veredicto (NO CABE): así el mes lo
  // decide la parcialidad declarada, y una superficie que no la lea dice otra cosa (medido).
  { clase: "parcialidad", sujeto: "Roja", centavos: 1000, declarado_en: "2026-10-02" },
];
for (const [nombre, opts] of [
  ["el caso medido", {}], ["la carpeta AMBIGUA", { ambigua: true }], ["con declaraciones GUARDADAS", { declaraciones: DECLARADAS }],
  // D4: los préstamos con día entran a las ventanas de las DOS superficies con la MISMA mensualidad.
  ["con préstamos FECHADOS (D4)", { declaraciones: DECLARADAS, fechados: true }],
  // §documentos-6 (PR 5): las primas salen con su FECHA en las DOS superficies, SIN sumar (el `cabe`
  // de arriba es el mismo que sin ellas), gateadas igual, y el cruce con el contrato se dice igual.
  ["con PRIMAS y el CONTRATO (§documentos-6)", { declaraciones: DECLARADAS, fechados: true, polizas: true }],
]) {
  test(`§14 criterio 1 (${nombre}): \`pagos --json\` y \`calendario-pagos --cortes\` dan el MISMO \`cabe\` y las MISMAS fechas`, () => {
    const { dir, ruta, raiz } = ledgerEnDisco(opts);
    try {
      // exit 5 = «algún mes NO cabe»: es SEÑAL, no un fallo (y con lo declarado, noviembre no cabe)
      const rc = spawnSync(process.execPath, [join(RAIZ, "scripts", "calendario-pagos.mjs"), "--cortes", "--db", ruta, "--hoy", HOY], { encoding: "utf8" });
      assert.ok([0, 5].includes(rc.status), rc.stderr);
      const cal = leerCalendario(rc.stdout);
      if (opts.declaraciones) assert.deepEqual(cal.map((x) => x.cabe).slice(0, 2), [true, false], "con lo declarado hay un CABE y un NO CABE: si no, el test no mide la lectura");
      const m = pagosJson(ruta, raiz);
      assert.ok(cal.length >= 2, "no se pudo leer la salida del calendario: el test sería vacuo");
      if (opts.fechados) {
        const prest = m.veredicto.meses.flatMap((x) => x.cortes).filter((c) => c.entidad === "prestamo");
        assert.deepEqual([...new Set(prest.map((c) => c.etiqueta))].sort(), ["Auto", "Familiar"], "los préstamos con día tienen que estar en las ventanas: si no, el caso no mide D4");
        assert.equal(m.veredicto.sin_fecha.some((d) => d.entidad === "prestamo"), false);
      }
      if (opts.polizas) {
        const primas = m.veredicto.meses.flatMap((x) => x.primas);
        assert.deepEqual([...new Set(primas.map((x) => x.etiqueta))].sort(), ["Auto sint", "Vida sint"], "las dos pólizas fechables tienen que estar: si no, el caso no mide las primas");
        assert.ok(primas.some((x) => x.monto.estado === "sin-dato") && primas.some((x) => x.monto.estado === "medido"), "una rinde y otra se calla");
        assert.equal(m.veredicto.sin_fecha.some((d) => d.entidad === "seguro"), false, "una póliza sin fecha no vuelve parcial el alcance");
        assert.deepEqual(m.agenda.sin_fecha.filter((d) => d.entidad === "seguro").map((d) => [d.etiqueta, d.motivo]), [["Hogar sint", "seguro-sin-vigencia"]]);
        assert.match(rc.stdout, /seguro\/Hogar sint — la póliza no tiene vigencia/);
        // el `cabe` es el MISMO que sin pólizas: la prima no suma a lo exigido
        const sinPolizas = ledgerEnDisco({ ...opts, polizas: false });
        try { assert.deepEqual(pagosJson(sinPolizas.ruta, sinPolizas.raiz).veredicto.meses.map((x) => [x.mes, x.cabe, x.motivo]), m.veredicto.meses.map((x) => [x.mes, x.cabe, x.motivo])); }
        finally { rmSync(sinPolizas.dir, { recursive: true, force: true }); }
        // el cruce con el CONTRATO, dicho igual en las dos superficies
        assert.deepEqual(m.prestamos.map((p) => [p.etiqueta, p.cruce_contrato]).sort(), [["Auto", "distinta"], ["Familiar", "sin-contrato"]]);
        const lineasAuto = rc.stdout.split("\n").filter((l) => /^ {4}\d{4}-\d{2}-\d{2} {2}Auto /.test(l));
        assert.ok(lineasAuto.length > 0 && lineasAuto.every((l) => l.includes("≠ distinta del contrato")), lineasAuto.join("\n"));
        assert.equal(rc.stdout.split("\n").filter((l) => /^ {4}\d{4}-\d{2}-\d{2} {2}Familiar /.test(l)).some((l) => l.includes("contrato")), false);
      }
      assert.deepEqual(
        m.veredicto.meses.map((x) => ({
          mes: x.mes, n: x.n_cortes, cabe: x.cabe, motivo: x.motivo, cortes: x.cortes.map((c) => `${c.fecha}|${c.etiqueta}`),
          primas: x.primas.map((p) => `${p.fecha}|${p.etiqueta}|${p.monto.estado === "sin-dato" ? "callada" : "rinde"}`),
        })),
        cal,
      );
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}

test("§14 criterio 1: `pagos --json` y `estrategia-deuda` dan el MISMO orden", () => {
  const { dir, ruta, raiz } = ledgerEnDisco();
  try {
    const filas = [];
    for (const linea of correr("estrategia-deuda.mjs", ["--db", ruta]).split("\n")) {
      const r = /^\s*(\d+)\s+(?:\d+|—)\s+(?:\d+|—) {2}(.{16})(tarjeta|prestamo)/.exec(linea);
      if (r) filas.push(`${r[1]}|${r[3]}|${r[2].trim()}`);
    }
    assert.ok(filas.length >= 3, "no se pudo leer la tabla de estrategia-deuda: el test sería vacuo");
    const m = pagosJson(ruta, raiz);
    assert.deepEqual(m.plan.orden.filas.map((f) => `${f.pos_avalancha}|${f.entidad}|${f.etiqueta}`), filas);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── el CLI: lista blanca, sin montos por default, contrato o nada ──────────────────────────

const CENTINELA = 7737019;

test("el CLI: `--json` NO lleva montos; `--json --montos` sí (control positivo); el resumen tampoco", () => {
  const { dir, ruta, raiz } = ledgerEnDisco({ saldoAzul: CENTINELA });
  try {
    const sin = correr("pagos.mjs", ["--db", ruta, "--hoy", HOY, "--raiz", raiz, "--json"]);
    assert.ok(!sin.includes(String(CENTINELA)), "--json sin --montos dejó pasar un monto");
    assert.ok(!/"centavos"\s*:/.test(sin));
    const con = correr("pagos.mjs", ["--db", ruta, "--hoy", HOY, "--raiz", raiz, "--json", "--montos"]);
    assert.ok(con.includes(String(CENTINELA)), "con --montos el centinela tiene que estar: si no, el test no mide nada");
    const resumen = correr("pagos.mjs", ["--db", ruta, "--hoy", HOY, "--raiz", raiz]);
    assert.ok(!resumen.includes(String(CENTINELA)));
    for (const etq of ["Azul", "Roja", "Familiar", "Renta", "Notario"]) assert.ok(!resumen.includes(etq), `el resumen nombró «${etq}»: es de conteos`);
    assert.match(resumen, /celdas: \d+ · con dato \d+ · como hueco \d+/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("el CLI rechaza una bandera desconocida NOMBRÁNDOLA, y `--montos` sin `--json` (exit 2)", () => {
  const r = spawnSync(process.execPath, [join(RAIZ, "scripts", "pagos.mjs"), "--bd", "x"], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /bandera no reconocida: --bd/);
  const r2 = spawnSync(process.execPath, [join(RAIZ, "scripts", "pagos.mjs"), "--montos"], { encoding: "utf8" });
  assert.equal(r2.status, 2);
});
