// tanda: rapida
// Tests de la REGLA DE EXIGENCIA con un solo dueño (recibo 0233): cuándo corta el estado de un mes
// (`corteDelPeriodo`), con la CONVENCIÓN DE ETIQUETA medida en el ledger (`desfaseDeEtiqueta`) y
// la COTA del cierre de mes para una cuenta sin corte. La cobertura (`mapaDeCobertura`) y la vista
// de descargas (`vistaDeDescargas`, `estaVencido`) leen la MISMA regla.
//
// Las dos clases que se fijan, con sus negativas:
//   1. Una cuenta que nombra sus estados por el mes CUBIERTO y corta el día 1 del mes siguiente:
//      el 2026-10-05 se le exigía 2026-10 (corta el 1 de noviembre) y se llamaba VENCIDO a 2026-09
//      (cortó el 1 de octubre). Un estado DE VERDAD atrasado de esa cuenta SIGUE saliendo vencido.
//   2. Una cuenta sin día de corte: se le exigía el mes recién cerrado la mañana siguiente, sin el
//      margen de publicación. Un estado de verdad atrasado SIGUE saliendo «falta».
//
// Fixtures SINTÉTICAS: cuentas, bancos y fechas INVENTADOS; ni un PDF real, ni el ledger real, ni un
// importe con sentido. Todas las fechas entran fijas: nada lee el reloj.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import {
  corteDelPeriodo, exigibleDesde, desfaseDeEtiqueta, reglaDeCuenta, ultimoMesExigible,
  mapaDeCobertura, textoDeSiguiente, MIN_ESTADOS_DESFASE,
} from "./cobertura.mjs";
import { cortesPorInstitucion, estaVencido, vistaDeDescargas } from "./descargas.mjs";
import { openLedger, migrate, insertEstado, insertTransacciones } from "./ledger.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const MIGRATIONS = join(RAIZ, "db", "migrations");

// Una cuenta que nombra el estado por el mes CUBIERTO: el de `P` lleva movimientos del 2 de `P`
// al 1 de `P+1` (la forma medida en el ledger real, sin una sola de sus fechas).
const CUBIERTO = "banco-cubierto";
const ventanaCubierta = (p, ultima) => ({ institucion: CUBIERTO, periodo: p, ultima });
const VENTANAS_CUBIERTAS = [
  ventanaCubierta("2026-05", "2026-06-01"),
  ventanaCubierta("2026-06", "2026-07-01"),
  ventanaCubierta("2026-07", "2026-07-29"), // un mes cuyo último movimiento no cayó el día de corte
];

// ── corteDelPeriodo: la ÚNICA definición de cuándo corta el estado de un mes ──────────────────

test("corteDelPeriodo: con desfase 0 corta en su mes; con desfase 1, en el SIGUIENTE", () => {
  assert.deepEqual(corteDelPeriodo("2026-09", { corte: 12 }), { fecha: "2026-09-12", exacta: true });
  assert.deepEqual(corteDelPeriodo("2026-09", { corte: 1, desfase: 1 }), { fecha: "2026-10-01", exacta: true });
  assert.deepEqual(corteDelPeriodo("2026-12", { corte: 1, desfase: 1 }), { fecha: "2027-01-01", exacta: true });
  // un 31 en un mes de 30 cae al último día real (proximoDiaDelMes, la definición del calendario)
  assert.deepEqual(corteDelPeriodo("2026-01", { corte: 31, desfase: 1 }), { fecha: "2026-02-28", exacta: true });
});

test("corteDelPeriodo: sin corte es la COTA del cierre de mes, y lo dice (`exacta: false`)", () => {
  assert.deepEqual(corteDelPeriodo("2026-09"), { fecha: "2026-09-30", exacta: false });
  assert.deepEqual(corteDelPeriodo("2026-02", { corte: null }), { fecha: "2026-02-28", exacta: false });
  assert.deepEqual(corteDelPeriodo("2026-09", { corte: null, desfase: 1 }), { fecha: "2026-10-31", exacta: false });
  assert.equal(corteDelPeriodo("2026-13", { corte: 5 }), null);
  assert.equal(corteDelPeriodo("sin-mes", { corte: 5 }), null);
});

test("exigibleDesde = corte (o cota) + el margen de publicación", () => {
  assert.deepEqual(exigibleDesde("2026-09", { corte: 1, desfase: 1 }), { fecha: "2026-10-03", corte: "2026-10-01", exacta: true });
  assert.deepEqual(exigibleDesde("2026-09"), { fecha: "2026-10-02", corte: "2026-09-30", exacta: false });
  assert.equal(exigibleDesde("2026-09", { corte: 1, desfase: 1 }, 0).fecha, "2026-10-01");
});

// ── desfaseDeEtiqueta: la convención se MIDE, no se declara ──────────────────────────────────

test("desfaseDeEtiqueta: estados que cierran el día 1 del mes siguiente ⇒ desfase 1", () => {
  const d = desfaseDeEtiqueta({ ventanas: VENTANAS_CUBIERTAS, corte: 1 });
  assert.deepEqual(d, { desfase: 1, medidos: 3, votos: [0, 3], fuente: "ledger" });
});

test("desfaseDeEtiqueta: estados que cierran en su mes ⇒ desfase 0, también con un corte declarado un día corrido", () => {
  const v = [
    { periodo: "2026-07", ultima: "2026-07-11" },
    { periodo: "2026-08", ultima: "2026-08-11" },
    { periodo: "2026-09", ultima: "2026-09-01" },
  ];
  assert.equal(desfaseDeEtiqueta({ ventanas: v, corte: 12 }).desfase, 0);
  // Declarado el 10 y TODOS los documentos cierran el 11: el corte verdadero está a un día, el
  // otro candidato a un mes. Comparar «¿pasó del corte?» los leería del mes siguiente —
  // unánimes— y escondería un mes entero de exigencia.
  const corridos = [
    { periodo: "2026-07", ultima: "2026-07-11" },
    { periodo: "2026-08", ultima: "2026-08-11" },
    { periodo: "2026-09", ultima: "2026-09-11" },
  ];
  assert.deepEqual(desfaseDeEtiqueta({ ventanas: corridos, corte: 10 }).votos, [3, 0]);
  // Sin corte: se compara contra la cota del cierre de mes.
  assert.equal(desfaseDeEtiqueta({ ventanas: v, corte: null }).desfase, 0);
});

test("desfaseDeEtiqueta: UN estado es una anécdota; uno en contra lo anula — la duda va a lo que se ve", () => {
  assert.equal(MIN_ESTADOS_DESFASE, 2);
  const uno = desfaseDeEtiqueta({ ventanas: VENTANAS_CUBIERTAS.slice(0, 1), corte: 1 });
  assert.deepEqual([uno.desfase, uno.votos], [0, [0, 1]]);
  const enContra = desfaseDeEtiqueta({ ventanas: [...VENTANAS_CUBIERTAS, ventanaCubierta("2026-08", "2026-08-01")], corte: 1 });
  assert.deepEqual([enContra.desfase, enContra.votos], [0, [1, 3]]);
});

test("desfaseDeEtiqueta: sin estados medidos (o con fechas que no son fechas) vale 0 y se dice supuesto", () => {
  assert.deepEqual(desfaseDeEtiqueta({ ventanas: [], corte: 1 }), { desfase: 0, medidos: 0, votos: [0, 0], fuente: "supuesto" });
  const basura = [{ periodo: "2026-07", ultima: null }, { periodo: "x", ultima: "2026-08-01" }, { periodo: "2026-08", ultima: "2026-13-01" }];
  assert.equal(desfaseDeEtiqueta({ ventanas: basura, corte: 1 }).medidos, 0);
});

test("desfaseDeEtiqueta: sin corte también se mide (contra la cota de su mes)", () => {
  const v = [{ periodo: "2026-07", ultima: "2026-08-14" }, { periodo: "2026-08", ultima: "2026-09-15" }];
  assert.equal(desfaseDeEtiqueta({ ventanas: v, corte: null }).desfase, 1);
});

test("reglaDeCuenta: el corte por la carpeta, el desfase por los estados de ESA carpeta", () => {
  const cortes = cortesPorInstitucion([{ etiqueta: "t", institucion: CUBIERTO, corte: 1 }]);
  const otra = [{ institucion: "otro-banco", periodo: "2026-07", ultima: "2026-08-01" }];
  const r = reglaDeCuenta({ cuenta: CUBIERTO, cortes, ventanas: [...VENTANAS_CUBIERTAS, ...otra] });
  assert.deepEqual([r.corte, r.desfase, r.medidos], [1, 1, 3]);
  // un corte AMBIGUO no se desempata
  const amb = cortesPorInstitucion([{ institucion: CUBIERTO, corte: 1 }, { institucion: CUBIERTO, corte: 15 }]);
  assert.equal(reglaDeCuenta({ cuenta: CUBIERTO, cortes: amb }).corte, null);
});

// ── CLASE 1: la cuenta que nombra el mes CUBIERTO ────────────────────────────────────────────

test("ROJO→VERDE clase 1: el 2026-10-05 no se exige 2026-10 ni se llama VENCIDO a 2026-09", () => {
  // ROJO: la regla de antes (desfase 0) pide 2026-10 y llama vencido a 2026-09.
  assert.equal(ultimoMesExigible({ hoy: "2026-10-05", corte: 1 }).hasta, "2026-10");
  assert.equal(estaVencido("2026-09", 1, "2026-10-05", 7), true);
  // VERDE: con la convención medida, 2026-09 cortó el 1 de octubre y se exige desde el 3.
  assert.equal(ultimoMesExigible({ hoy: "2026-10-05", corte: 1, desfase: 1 }).hasta, "2026-09");
  assert.equal(ultimoMesExigible({ hoy: "2026-10-02", corte: 1, desfase: 1 }).hasta, "2026-08");
  assert.equal(estaVencido("2026-09", 1, "2026-10-05", 7, 1), false);
  assert.equal(estaVencido("2026-09", 1, "2026-10-08", 7, 1), true, "siete días después de su corte SÍ está vencido");
});

test("NEGATIVA clase 1: un estado de verdad atrasado SIGUE saliendo vencido", () => {
  // 2026-08 cortó el 1 de septiembre: el 2026-10-05 lleva 34 días sin bajar.
  assert.equal(estaVencido("2026-08", 1, "2026-10-05", 7, 1), true);
  // y una cuenta que corta dentro de su mes (desfase 0) tampoco pierde su vencido
  assert.equal(estaVencido("2026-09", 12, "2026-10-05", 7, 0), true);
});

/** Un archivo sintético de la cobertura. */
const A = (cuenta, periodo, sha) => ({ cuenta, periodo, sha, legible: "texto" });

function vistaCubierta({ hoy, archivos, ventanas = VENTANAS_CUBIERTAS }) {
  const cortes = cortesPorInstitucion([{ etiqueta: "tarjeta-cubierta", institucion: CUBIERTO, corte: 1 }]);
  const mapa = mapaDeCobertura({
    archivos, shasIngeridos: new Set(archivos.map((a) => a.sha)), hasta: "2026-09", cortes, ventanas, hoy,
  });
  return { mapa, vista: vistaDeDescargas({ cuentas: mapa.cuentas, cortes, hoy }) };
}

test("clase 1 de punta a punta: la cobertura y la vista de descargas leen la MISMA regla", () => {
  const archivos = [A(CUBIERTO, "2026-07", "s7"), A(CUBIERTO, "2026-08", "s8")];
  const { mapa, vista } = vistaCubierta({ hoy: "2026-10-05", archivos });
  const c = mapa.cuentas[0];
  assert.deepEqual([c.exigibleHasta, c.via, c.corte, c.desfase, c.desfaseMedidoEn], ["2026-09", "corte", 1, 1, 3]);
  assert.deepEqual(c.filas.map((f) => [f.periodo, f.estado]), [["2026-07", "cargado"], ["2026-08", "cargado"], ["2026-09", "falta"]]);
  // lo que AÚN no se exige viaja y se dice
  assert.deepEqual(c.siguiente, { periodo: "2026-10", desde: "2026-11-03", corte: "2026-11-01", exacta: true });
  assert.equal(textoDeSiguiente(c.siguiente), "aún no publicado: 2026-10 — corta el 2026-11-01, se espera ~2026-11-03");
  const f = vista.filas[0];
  assert.deepEqual(f.faltan, ["2026-09"]);
  assert.equal(f.nVencidos, 0, "2026-09 cortó hace 4 días: falta, no vencido");
  assert.equal(f.desfase, 1);
  assert.deepEqual(f.siguiente, c.siguiente);
  // CONTROL: la misma cuenta SIN estados medidos cae a la convención de siempre — el defecto.
  const ciega = vistaCubierta({ hoy: "2026-10-05", archivos, ventanas: [] });
  assert.deepEqual(ciega.vista.filas[0].faltan, ["2026-09", "2026-10"]);
  assert.equal(ciega.vista.filas[0].nVencidos, 1);
});

test("NEGATIVA clase 1 de punta a punta: el mes de verdad atrasado sale VENCIDO en la vista", () => {
  const archivos = [A(CUBIERTO, "2026-06", "s6"), A(CUBIERTO, "2026-07", "s7")];
  const { vista } = vistaCubierta({ hoy: "2026-10-05", archivos });
  const f = vista.filas[0];
  assert.deepEqual(f.faltan, ["2026-08", "2026-09"]);
  assert.deepEqual(f.vencidos, [{ periodo: "2026-08", corte: "2026-09-01", diasDesdeCorte: 34 }]);
  assert.equal(vista.total.nVencidos, 1);
});

// ── CLASE 2: la cuenta SIN día de corte ──────────────────────────────────────────────────────

test("ROJO→VERDE clase 2: el mes recién cerrado no se exige la mañana siguiente", () => {
  const archivos = [A("_cuentas/banco-tres/debito", "2026-08", "d8")];
  const m1 = mapaDeCobertura({ archivos, shasIngeridos: new Set(["d8"]), hasta: "2026-09", hoy: "2026-10-01" });
  assert.equal(m1.cuentas[0].exigibleHasta, "2026-08");
  assert.equal(m1.total.faltan, 0, "se contó como sin bajar un estado que según el margen todavía no existe");
  assert.deepEqual(m1.cuentas[0].siguiente, { periodo: "2026-09", desde: "2026-10-02", corte: "2026-09-30", exacta: false });
  assert.equal(textoDeSiguiente(m1.cuentas[0].siguiente), "aún no exigible: 2026-09 — se exige desde 2026-10-02");
  const m2 = mapaDeCobertura({ archivos, shasIngeridos: new Set(["d8"]), hasta: "2026-09", hoy: "2026-10-02" });
  assert.equal(m2.cuentas[0].exigibleHasta, "2026-09");
  assert.equal(m2.total.faltan, 1);
});

test("NEGATIVA clase 2: un estado de verdad atrasado SIGUE saliendo «falta», y sin corte no se inventa un vencido", () => {
  const archivos = [A("_cuentas/banco-tres/debito", "2026-07", "d7")];
  const mapa = mapaDeCobertura({ archivos, shasIngeridos: new Set(["d7"]), hasta: "2026-09", hoy: "2026-10-05" });
  const v = vistaDeDescargas({ cuentas: mapa.cuentas, hoy: "2026-10-05" });
  assert.deepEqual(v.filas[0].faltan, ["2026-08", "2026-09"]);
  assert.equal(v.filas[0].nVencidos, 0, "recibo 0141 §3a: sin día de corte no hay fecha que haya pasado");
  assert.equal(v.total.nCuentasSinCorte, 1);
});

// ── las dos superficies, por sus CLI, sobre un árbol y una base SINTÉTICOS ───────────────────

function sha256(texto) { return createHash("sha256").update(texto).digest("hex"); }

function arbolYBase() {
  const raiz = mkdtempSync(join(tmpdir(), "cobertura-convencion-"));
  const est = join(raiz, "data", "estados_cuenta");
  const dbPath = join(raiz, "base.sqlite");
  const db = openLedger(dbPath);
  migrate(db, MIGRATIONS);
  // El documento en disco y su estado ingerido, con UN movimiento sintético en `ultima`.
  const estado = (carpeta, periodo, ultima) => {
    mkdirSync(join(est, carpeta), { recursive: true });
    const texto = `documento sintetico ${carpeta}/${periodo}\n`;
    writeFileSync(join(est, carpeta, `${periodo}.pdf`), texto);
    const sha = sha256(texto);
    const id = insertEstado(db, { institucion: carpeta, periodo, archivo: `${periodo}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-10-01T00:00:00Z" });
    insertTransacciones(db, id, [{ fecha: ultima, descripcion: "MOV SINTETICO", monto_centavos: -100, moneda: "MXN" }], sha);
  };
  estado(CUBIERTO, "2026-07", "2026-08-01");
  estado(CUBIERTO, "2026-08", "2026-09-01");
  estado("_cuentas/banco-tres/debito", "2026-08", "2026-08-31");
  db.prepare(
    "INSERT INTO tarjeta (etiqueta, institucion, saldo_centavos, limite_centavos, tasa, corte, pago, sesion_id) VALUES (?,?,?,?,?,?,?,?)",
  ).run("tarjeta-cubierta", CUBIERTO, null, null, null, 1, 20, "s");
  db.close();
  return { raiz, dbPath };
}

const correr = (script, args) => execFileSync(process.execPath, [script, ...args],
  { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

test("descargas y cargar (CLI) dicen lo mismo de la cuenta que nombra el mes cubierto", () => {
  const { raiz, dbPath } = arbolYBase();
  try {
    const d = correr("scripts/descargas.mjs", ["--raiz", raiz, "--db", dbPath, "--hoy", "2026-10-05"]);
    assert.doesNotMatch(d, /VENCIDO: 2026-09/, "2026-09 cortó el 1 de octubre: no está vencido el 5");
    assert.doesNotMatch(d, /falta bajar: .*2026-10/, "2026-10 corta el 1 de noviembre: no se exige");
    assert.match(d, /falta bajar: 2026-09/);
    assert.match(d, /corte día 1 del mes siguiente a la etiqueta/);
    assert.match(d, /aún no publicado: 2026-10 — corta el 2026-11-01, se espera ~2026-11-03/);
    // la cuenta sin corte: septiembre se exige desde el 2 de octubre (hoy es el 5) — se debe
    assert.match(d, /_cuentas\/banco-tres\/debito\n\s+falta bajar: 2026-09/);
    assert.match(d, /TOTAL: 2 por bajar · 0 VENCIDOs/);

    const c = correr("scripts/cargar.mjs", ["--raiz", raiz, "--db", dbPath, "--hoy", "2026-10-05"]);
    assert.match(c, /exigible hasta 2026-09 \(corte día 1 del mes SIGUIENTE a la etiqueta\)/);
    assert.match(c, /su etiqueta nombra el mes CUBIERTO \(medido en 2 estado\(s\) del ledger\)/);
    assert.match(c, /aún no publicado: 2026-10 — corta el 2026-11-01, se espera ~2026-11-03/);
    assert.match(c, /aún no exigible: 2026-10 — se exige desde 2026-11-02/);
    // cubierto 07-09 (2 ✓, 1 falta) + débito 08-09 (1 ✓, 1 falta) = 3 de 5
    assert.match(c, /TOTAL: 3\/5 meses cargados/);

    // Y el 8 de octubre el 2026-09 de la cuenta cubierta YA está vencido (su corte + 7 días).
    const d8 = correr("scripts/descargas.mjs", ["--raiz", raiz, "--db", dbPath, "--hoy", "2026-10-08"]);
    assert.match(d8, /VENCIDO: 2026-09 — cortó 2026-10-01, hace 7 d/);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("las dos PÁGINAS dicen la convención y lo que aún no se exige", () => {
  const { raiz, dbPath } = arbolYBase();
  try {
    const cob = join(raiz, "cobertura.html");
    correr("scripts/cargar.mjs", ["pagina", "--raiz", raiz, "--db", dbPath, "--hoy", "2026-10-05", "--salida", cob]);
    const h1 = readFileSync(cob, "utf8");
    assert.match(h1, /corte el día <b>1<\/b> <b>del mes siguiente<\/b> a la etiqueta/);
    assert.match(h1, /aún no publicado: <b>2026-10<\/b> — corta el 2026-11-01, se espera ~<b>2026-11-03<\/b>/);
    assert.match(h1, /aún no exigible: <b>2026-10<\/b> — se exige desde <b>2026-11-02<\/b>/);
    assert.match(h1, /sin día de corte ligado, hasta <b>2026-09<\/b> \(el cierre de mes \+ el margen\)/);

    const des = join(raiz, "descargas.html");
    correr("scripts/descargas.mjs", ["pagina", "--raiz", raiz, "--db", dbPath, "--hoy", "2026-10-05", "--salida", des]);
    const h2 = readFileSync(des, "utf8");
    assert.match(h2, /corte el día <b>1<\/b> del mes siguiente a la etiqueta/);
    assert.match(h2, /aún no publicado: <b>2026-10<\/b> — corta el 1-nov-2026, se espera ~<b>3-nov-2026<\/b>/);
    assert.doesNotMatch(h2, /VENCIDO/);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});
