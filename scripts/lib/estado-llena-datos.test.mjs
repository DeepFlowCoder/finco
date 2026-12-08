// estado-llena-datos.test — pieza 3 de FIC-17: lo que el capitán pidió («que las fechas, montos y demás variables
// necesarias estén cargadas ya sea a partir de los estados de cuenta o bien directamente por el usuario»), medido
// de punta a punta como lo vive: se señala UNA vez cada dato en el estado ya cargado (`señalar`, el mismo acto de
// «Búscalo en tu estado») y los meses siguientes llegan solos por la ingesta.
//
// NADA REAL SE TOCA: libro, store, perfiles y estados viven en `mkdtemp`; los estados son el BBVA sintético con
// renglones inventados; etiquetas y cifras son inventadas.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { openLedger, leerTarjetas, leerVerificaciones } from "./ledger.mjs";
import { nodeOptionsConRelojFijo } from "../../tests/herramientas/reloj-fijo-opciones.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MANTENIMIENTO = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const INGESTA = join(RAIZ, "scripts", "ingesta-pdf.mjs");
const SENALAR = join(RAIZ, "scripts", "señalar.mjs");

let TMP, DB, STORE, ESTADOS, PERFILES;
const BBVA = readFileSync(join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-bbva-sintetico.xhtml"), "utf8");

/** Los renglones que el estado imprime de su tarjeta: ancla (texto) + valor, uno por campo; `null` omite el renglón. */
const RENGLONES = [
  ["tasa", ["Tasa", "ordinaria", "anual"], "tasa"],
  ["corte", ["Fecha", "de", "corte"], "corte"],
  ["pago", ["Fecha", "limite", "de", "pago"], "pago"],
];
function estado(tok, valores) {
  return Buffer.from(pdfDeTexto(parseFixture(estadoXhtml(tok, valores))));
}
function estadoXhtml(tok, valores) {
  const filas = RENGLONES.filter(([, , k]) => valores[k] != null).map(([, ancla, k], i) => {
    const y = 420 + i * 14;
    const palabras = ancla.map((t, j) => `<word xMin="${24 + j * 40}.000000" yMin="${y}.000000" xMax="${50 + j * 40}.000000" yMax="${y + 9}.000000">${t}</word>`).join("");
    return `${palabras}<word xMin="400.000000" yMin="${y}.000000" xMax="460.000000" yMax="${y + 9}.000000">${valores[k]}</word>`;
  }).join("");
  return BBVA.replace(/ENE-2026/g, tok).replace(/(<\/page>)/, `${filas}$1`);
}

const entorno = (hoy) => ({ ...process.env, FC_RELOJ_FIJO: `${hoy}T17:00:00Z`, NODE_OPTIONS: nodeOptionsConRelojFijo() });
const mantener = (...a) => execFileSync(process.execPath, [MANTENIMIENTO, ...a, "--db", DB, "--store", STORE], { cwd: RAIZ, encoding: "utf8", env: entorno("2026-11-20"), stdio: ["ignore", "pipe", "pipe"] });
function ingerir(ruta, periodo, hoy, extra = [], institucion = "bbva") {
  const r = spawnSync(process.execPath, [INGESTA, "--file", ruta, "--institucion", institucion, "--periodo", periodo, "--db", DB, "--perfiles", PERFILES, ...extra], { cwd: RAIZ, encoding: "utf8", env: entorno(hoy) });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return r.stdout;
}
/** Señala UNA vez `campo` en `ruta`: lista los renglones (TSV), elige el que dice `valor` y guarda por el mismo acto. */
function senalar(ruta, campo, valor) {
  const base = ["--file", ruta, "--etiqueta", "Azul sint", "--campo", campo];
  const lista = execFileSync(process.execPath, [SENALAR, ...base, "--listar", "--db", DB], { cwd: RAIZ, encoding: "utf8", env: entorno("2026-11-20") });
  const fila = lista.split("\n").map((l) => l.split("\t")).find((c) => c[1] === valor);
  assert.ok(fila, `el estado ofrece un renglón con ese valor para ${campo}`);
  return execFileSync(process.execPath, [SENALAR, ...base, "--emisor", "bbva", "--elegir", fila[0], "--perfiles", PERFILES, "--db", DB, "--store", STORE],
    { cwd: RAIZ, encoding: "utf8", env: entorno("2026-11-20"), stdio: ["ignore", "pipe", "pipe"] });
}
const tarjeta = () => { const db = openLedger(DB); try { return leerTarjetas(db).find((t) => t.etiqueta === "Azul sint"); } finally { db.close(); } };
const marca = (campo) => { const db = openLedger(DB); try { return leerVerificaciones(db).find((v) => v.etiqueta === "Azul sint" && v.campo === campo); } finally { db.close(); } };

const NOV = { tasa: "45.50%", corte: "12/NOV/2026", pago: "02/DIC/2026" };
const DIC = { tasa: "46.50%", corte: "12/DIC/2026", pago: "02/ENE/2027" };

before(() => {
  TMP = mkdtempSync(join(tmpdir(), "estado-llena-"));
  DB = join(TMP, "ledger.sqlite"); STORE = join(TMP, "sesiones.jsonl"); ESTADOS = join(TMP, "estados"); PERFILES = join(TMP, "perfiles.json");
  writeFileSync(PERFILES, '{"version":1,"emisores":{}}');
  mkdirSync(join(ESTADOS, "bbva"), { recursive: true });
  mantener("set-tarjeta", "--etiqueta", "Azul sint", "--saldo", "100.00", "--institucion", "bbva", "--corte", "12");
});
after(() => { if (TMP) rmSync(TMP, { recursive: true, force: true }); });

test("§ELD-1 · sin regla, la ingesta dice qué campo falta y no inventa ninguno", () => {
  const ruta = join(ESTADOS, "bbva", "2026-11.pdf");
  writeFileSync(ruta, estado("NOV-2026", NOV));
  const out = ingerir(ruta, "2026-11", "2026-11-20");
  for (const rotulo of ["de la tasa", "del día de corte", "del día límite de pago"]) {
    assert.match(out, new RegExp(`lectura ${rotulo}: NO \\[perfil-sin-regla\\]`), rotulo);
  }
  assert.doesNotMatch(out, /45\.5/, "leak-safe: la ingesta no imprime ningún valor");
  assert.equal(tarjeta().tasa ?? null, null);
});

test("§ELD-2 · señalado UNA vez cada dato en el estado cargado, queda con papel fechado con su estado", () => {
  const ruta = join(ESTADOS, "bbva", "2026-11.pdf");
  senalar(ruta, "tasa", "45.50%");
  senalar(ruta, "corte", "12/NOV/2026");
  senalar(ruta, "pago", "02/DIC/2026");
  const t = tarjeta();
  assert.deepEqual([String(t.tasa), t.corte, t.pago], ["45.5", 12, 2]);
  for (const c of ["tasa", "corte", "pago"]) {
    assert.deepEqual([marca(c)?.fuente, marca(c)?.verificado_en], ["estado-de-cuenta", "2026-11-12"], `${c}: con papel y con la fecha de su estado, no la de hoy`);
  }
});

test("§ELD-3 · el estado del MES SIGUIENTE llena los tres solo, sin imprimir ningún valor", () => {
  const ruta = join(ESTADOS, "bbva", "2026-12.pdf");
  writeFileSync(ruta, estado("DIC-2026", DIC));
  const out = ingerir(ruta, "2026-12", "2026-12-20");
  assert.equal((out.match(/\(regla aprendida, fuente=estado-de-cuenta, fechada con el estado, no con hoy\) → del documento/g) ?? []).length, 3, out);
  assert.doesNotMatch(out, /46\.5/, "leak-safe");
  const t = tarjeta();
  assert.deepEqual([String(t.tasa), t.corte, t.pago], ["46.5", 12, 2]);
  assert.equal(marca("tasa")?.verificado_en, "2026-12-12");
});

test("§ELD-4 · un renglón que el banco dejó de imprimir se queda pendiente y NO frena a los demás", () => {
  const ruta = join(ESTADOS, "bbva", "2027-01.pdf");
  writeFileSync(ruta, estado("ENE-2027", { ...DIC, pago: null, tasa: "47.50%" }));
  const out = ingerir(ruta, "2027-01", "2027-01-20");
  assert.match(out, /lectura del día límite de pago: NO \[ancla-no-encontrada\] \(Azul sint\)/);
  assert.match(out, /lectura de la tasa: Azul sint\.tasa ← estado 2027-01 .* → del documento/);
  const t = tarjeta();
  assert.equal(t.pago, 2, "el día de pago de diciembre sigue ahí");
  assert.equal(String(t.tasa), "47.5");
});

test("§ELD-5 · un estado de IMAGEN que cuadra llena los tres, igual que el de texto (FIC-17 pieza 4)", () => {
  const xhtml = join(TMP, "imagen.xhtml"), ruta = join(ESTADOS, "bbva", "2027-02.pdf");
  writeFileSync(xhtml, estadoXhtml("FEB-2027", { tasa: "48.50%", corte: "12/FEB/2027", pago: "02/MAR/2027" }));
  execFileSync(process.execPath, [join(RAIZ, "tests", "herramientas", "fixture-a-pdf.mjs"), xhtml, ruta, "--imagen", "--dpi", "300"], { cwd: RAIZ });
  const out = ingerir(ruta, "2027-02", "2027-02-20", ["--ocr"]);
  assert.match(out, /lectura del saldo: Azul sint\.saldo ←/, out);
  assert.doesNotMatch(out, /lectura-por-ocr/);
  assert.equal((out.match(/\(regla aprendida, fuente=estado-de-cuenta, fechada con el estado, no con hoy\) → /g) ?? []).length, 3, out);
  assert.doesNotMatch(out, /48\.5/, "leak-safe");
  assert.equal(String(tarjeta().tasa), "48.5");
});

test("§ELD-6 · un estado de IMAGEN que cuadra pero cuyo bloque hubo que recomponer sigue sin confirmar el saldo (FIC-17 pieza 4)", () => {
  // El fixture trae el cierre PARTIDO en dos piezas (`12,000.` + `00`); rasterizado y leído por OCR sigue partido,
  // y el cuadre exacto cierra: la lectura es válida, pero el saldo que se certificaría es una lectura armada.
  mantener("set-tarjeta", "--etiqueta", "Verde sint", "--saldo", "100.00", "--institucion", "santander-débito", "--corte", "12");
  const ruta = join(ESTADOS, "bbva", "2026-01-partido.pdf");
  execFileSync(process.execPath, [join(RAIZ, "tests", "herramientas", "fixture-a-pdf.mjs"),
    join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-santander-debito-bloque-partido.xhtml"), ruta, "--imagen", "--dpi", "300"], { cwd: RAIZ });
  const out = ingerir(ruta, "2026-01", "2026-02-10", ["--ocr"], "santander-débito");
  assert.match(out, /verificación contra totales declarados: CUADRA/, out);
  assert.match(out, /lectura del saldo: NO \[bloque-de-totales-recompuesto\]/, out);
  const db = openLedger(DB);
  try {
    assert.equal(leerVerificaciones(db).find((v) => v.etiqueta === "Verde sint" && v.campo === "saldo"), undefined, "sin papel: el saldo no se confirmó");
  } finally { db.close(); }
});
