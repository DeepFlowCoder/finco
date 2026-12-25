// tanda: rapida
// Tests de `terminaciones.mjs`: atar cada cuenta del export de actividad a su carpeta SOLA (pedido
// del capitán 2026-10-07). Todo SINTÉTICO: los números de tarjeta se arman en tiempo de ejecución
// (ningún literal con forma de tarjeta vive en este archivo), las cuentas son marcadores `-0000N`,
// y los ledgers y PDFs viven en `mkdtemp`. Correr:
//   node --test scripts/lib/terminaciones.test.mjs
//
// Lo que fija:
//   §TER-1  qué tarjetas imprime un estado: titular (la identidad medida) + adicionales; sólo la cola.
//   §TER-2  la comparación de terminaciones (cola contra cola, al menos 4 dígitos).
//   §TER-3  atarCuentas: por estado, por historial, ambigua, sin evidencia, fuentes en conflicto.
//   §TER-4  la línea para el capitán: carpetas y conteos.
//   §TER-5  el CLI de la actividad: titular + adicional de una carpeta y la tarjeta de otra se atan
//           SOLAS; una ambigua niega; el mapa manual gana; ninguna terminación ni cuenta sale.
//   §TER-6  el relleno de estados ya ingeridos: dry-run no escribe, `--escribir` sí, idempotente,
//           y `borrarEstado` se lleva sus filas.
//   §TER-7  la ingesta guarda las terminaciones en sus dos caminos (por sintaxis).

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  terminacionesDeTexto, digitosDeCuenta, terminacionesCasan, atarCuentas, resumenDeAtaduras, colaDeDigitos,
} from "./terminaciones.mjs";
import {
  openLedger, migrate, insertEstado, insertTransacciones, insertTerminaciones, leerTerminaciones, borrarEstado,
} from "./ledger.mjs";
import { pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { fuenteDeLaParte, fuenteDeLaFamilia } from "../../tests/herramientas/fuente-ingesta-pdf.mjs";
import { pdfSinPermisoDeCopiar } from "../../tests/herramientas/pdf-sin-copiar.mjs";
import { terminacionesDelPdf } from "./terminaciones-disco.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");

// Un número con la forma 4-6-5, armado en ejecución. La cola es lo único que importa.
const numero = (cola) => [["3", "7", "0", "0"].join(""), "0".repeat(6), cola].join("-");
const enmascarado = (cola) => ["XXXX", "XXXXXX", `X${cola.slice(-4)}`].join("-");

const ESTADO_AMEX = [
  "Estado de Cuenta American Express",
  `Numero de Cuenta: ${numero("01111")}`,
  "Cargos de la Tarjeta Titular",
  `Tarjeta Adicional NOMBRE DEMO B ${enmascarado("02222")}`,
].join("\n");
const ESTADO_AMEX2 = ["Estado de Cuenta American Express", `Numero de Cuenta: ${numero("03333")}`].join("\n");

test("§TER-1 · un estado declara su titular y sus adicionales, y sólo por su COLA", () => {
  const ts = terminacionesDeTexto(ESTADO_AMEX);
  assert.deepEqual(ts, [{ terminacion: "01111", rol: "titular" }, { terminacion: "2222", rol: "adicional" }]);
  assert.ok(!JSON.stringify(ts).includes("-"), "el número completo no sale de la función");
  // `terminación NNNNN` dicho de una tarjeta también cuenta como adicional
  const conPalabra = terminacionesDeTexto(`${ESTADO_AMEX2}\nTarjeta adicional con terminación 04444`);
  assert.deepEqual(conPalabra, [{ terminacion: "03333", rol: "titular" }, { terminacion: "04444", rol: "adicional" }]);
  // la titular repetida en el detalle no se cuenta dos veces
  assert.equal(terminacionesDeTexto(`${ESTADO_AMEX2}\n${numero("03333")}`).length, 1);
  // dos identidades declaradas: ninguna es «la» titular
  const dos = terminacionesDeTexto(`Numero de Cuenta: ${numero("01111")}\nNumero de Cuenta: ${numero("03333")}`);
  assert.deepEqual(dos.map((t) => t.rol), ["adicional", "adicional"]);
  // sin capa de texto, o sin tarjetas reconocibles: nada (nunca se inventa una)
  assert.deepEqual(terminacionesDeTexto(""), []);
  assert.deepEqual(terminacionesDeTexto("pago recibido 1234.56 folio 12345"), []);
  // una máscara que deja menos de 4 dígitos no es una terminación
  assert.deepEqual(terminacionesDeTexto("XXXX-XXXXXX-XXX12"), []);
  assert.equal(colaDeDigitos("12-345"), null);
});

test("§TER-2 · cuenta del export ↔ terminación del estado: cola contra cola, al menos 4 dígitos", () => {
  assert.equal(digitosDeCuenta("-00001"), "00001");
  assert.equal(digitosDeCuenta(" -12345 "), "12345");
  assert.equal(digitosDeCuenta("-123"), null);
  assert.equal(digitosDeCuenta("CUENTA"), null);
  assert.equal(terminacionesCasan("02222", "2222"), true, "un emisor puede imprimir 4 y exportar 5");
  assert.equal(terminacionesCasan("02222", "02223"), false);
  assert.equal(terminacionesCasan("222", "2222"), false);
  assert.equal(terminacionesCasan(null, "2222"), false);
});

const TERM = [
  { institucion: "amex", terminacion: "01111", rol: "titular" },
  { institucion: "amex", terminacion: "2222", rol: "adicional" },
  { institucion: "amex/Amex2", terminacion: "03333", rol: "titular" },
];

test("§TER-3 · atarCuentas: estados primero, historial después; ambigua, sin evidencia y conflicto NO se atan", () => {
  const r = atarCuentas({ cuentas: ["-01111", "-02222", "-03333", "-09999"], terminaciones: TERM });
  assert.deepEqual(r.get("-01111"), { carpeta: "amex", via: "estado", rol: "titular" });
  assert.deepEqual(r.get("-02222"), { carpeta: "amex", via: "estado", rol: "adicional" });
  assert.deepEqual(r.get("-03333"), { carpeta: "amex/Amex2", via: "estado", rol: "titular" });
  assert.deepEqual(r.get("-09999"), { carpeta: null, motivo: "sin-evidencia" });

  // la misma terminación impresa en dos carpetas: ambigua
  const amb = atarCuentas({ cuentas: ["-01111"], terminaciones: [...TERM, { institucion: "amex/Amex2", terminacion: "1111", rol: "adicional" }] });
  assert.deepEqual(amb.get("-01111"), { carpeta: null, motivo: "ambigua" });

  // historial: dos coincidencias ÚNICAS en una sola carpeta atan; una sola no basta
  const mov = [
    { institucion: "amex/Amex2", fecha: "2026-06-03", monto_centavos: -12_000 },
    { institucion: "amex/Amex2", fecha: "2026-06-09", monto_centavos: -4_500 },
    { institucion: "amex", fecha: "2026-06-10", monto_centavos: -7_000 },
  ];
  const hist = [
    { cuenta: "-05555", fecha: "2026-06-03", monto_centavos: -12_000 },
    { cuenta: "-05555", fecha: "2026-06-09", monto_centavos: -4_500 },
    { cuenta: "-06666", fecha: "2026-06-10", monto_centavos: -7_000 },
  ];
  const h = atarCuentas({ cuentas: ["-05555", "-06666"], historialCsv: hist, movimientos: mov });
  assert.deepEqual(h.get("-05555"), { carpeta: "amex/Amex2", via: "historial", rol: null });
  assert.deepEqual(h.get("-06666"), { carpeta: null, motivo: "sin-evidencia" }, "una coincidencia sola puede ser casual");

  // historial en dos carpetas: ambigua
  const dos = atarCuentas({
    cuentas: ["-05555"], historialCsv: [...hist.slice(0, 2), { cuenta: "-05555", fecha: "2026-06-10", monto_centavos: -7_000 }], movimientos: mov,
  });
  assert.deepEqual(dos.get("-05555"), { carpeta: null, motivo: "ambigua" });

  // una llave repetida en el export (o en dos carpetas del libro) no cuenta como coincidencia
  const rep = atarCuentas({
    cuentas: ["-05555"], movimientos: mov,
    historialCsv: [...hist.slice(0, 2), { cuenta: "-06666", fecha: "2026-06-03", monto_centavos: -12_000 }],
  });
  assert.deepEqual(rep.get("-05555"), { carpeta: null, motivo: "sin-evidencia" });

  // el estado dice una carpeta y el historial ATA a otra: no se elige
  const conflicto = atarCuentas({
    cuentas: ["-03333"], terminaciones: TERM, movimientos: mov.map((m) => ({ ...m, institucion: "amex" })),
    historialCsv: hist.slice(0, 2).map((x) => ({ ...x, cuenta: "-03333" })),
  });
  assert.deepEqual(conflicto.get("-03333"), { carpeta: null, motivo: "fuentes-en-conflicto" });
  // …pero el historial que CORROBORA al estado no estorba
  const acuerdo = atarCuentas({
    cuentas: ["-03333"], terminaciones: TERM, movimientos: mov,
    historialCsv: hist.slice(0, 2).map((x) => ({ ...x, cuenta: "-03333" })),
  });
  assert.deepEqual(acuerdo.get("-03333"), { carpeta: "amex/Amex2", via: "estado", rol: "titular" });
});

test("§TER-4 · la línea para el capitán dice carpetas y conteos", () => {
  assert.equal(
    resumenDeAtaduras([
      { carpeta: "amex", via: "estado", rol: "titular" },
      { carpeta: "amex", via: "estado", rol: "adicional" },
      { carpeta: "amex/Amex2", via: "estado", rol: "titular" },
    ]),
    "3 cuentas atadas: 2 a amex (titular + 1 adicional), 1 a amex/Amex2 (titular)",
  );
  assert.equal(
    resumenDeAtaduras([{ carpeta: "amex", via: "historial", rol: null }, { carpeta: "amex", via: "mapa", rol: null }]),
    "2 cuentas atadas: 2 a amex (1 por historial + 1 por el mapa)",
  );
  assert.equal(resumenDeAtaduras([{ carpeta: "amex", via: "institucion", rol: null }]), "1 cuenta atada: 1 a amex (1 por --institucion)");
});

// ── §TER-5 · el CLI de la actividad, de punta a punta ─────────────────────────────────────────

const CABECERA = "Fecha,Fecha de Compra,Descripción,Titular de la Tarjeta,Cuenta,Importe,Monto en moneda extranjera,Tipo de Cambio,Información Adicional,Aparece en su Estado de Cuenta como,Dirección,Población/Provincia,Código postal,País,Referencia";
const renglon = (fecha, desc, importe, cuenta) =>
  `${fecha},${fecha},${desc},NOMBRE DEMO A,${cuenta},${importe},,,,${desc},S/N,CIUDAD DEMO,00000,MEXICO,'AA0'`;
const CSV_TRES = [
  CABECERA,
  renglon("14 Jul 2026", "TACOS SINTA", "120.00", "-01111"),
  renglon("15 Jul 2026", "SUPER SINTA", "300.00", "-02222"),
  renglon("16 Jul 2026", "UBER SINTA", "80.00", "-03333"),
  renglon("18 Jul 2026", "TACOS SINTA", "45.00", "-01111"),
].join("\n");
const SECRETOS = ["-01111", "-02222", "-03333", "01111", "02222", "2222", "03333", "TACOS", "120"];

/** Ledger sintético: un estado de junio por carpeta, con las terminaciones que imprime. */
function sembrarDos(ruta, terminaciones = TERM) {
  const db = openLedger(ruta);
  migrate(db, MIGRATIONS);
  for (const [i, inst] of ["amex", "amex/Amex2"].entries()) {
    const sha = String(i + 1).repeat(64);
    const e = insertEstado(db, { institucion: inst, periodo: "2026-06", archivo: `${i}.pdf`, origen_sha256: sha, formato: "pdf", ingerido_en: "2026-07-01T00:00:00Z" });
    insertTransacciones(db, e, [{ fecha: "2026-06-10", descripcion: "SUPER SINTA", monto_centavos: -(1000 + i), moneda: "MXN" }], sha);
    insertTerminaciones(db, e, terminaciones.filter((t) => t.institucion === inst), "ingesta");
  }
  return db;
}
const node = (args) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8" });
const salida = (r) => `${r.stdout}\n${r.stderr}`;

test("§TER-5 · titular + adicional de amex y la tarjeta de Amex2 se atan SOLAS; ambigua niega; el mapa gana", () => {
  const dir = mkdtempSync(join(tmpdir(), "terminaciones-"));
  try {
    const csv = join(dir, "actividad.csv");
    writeFileSync(csv, CSV_TRES);
    const sinAllowlist = join(dir, "no-existe.json");
    const base = (db) => ["scripts/actividad-provisional.mjs", "--file", csv, "--hoy", "2026-07-20", "--db", db, "--allowlist", sinAllowlist];

    // (a) sin mapa y sin allowlist: el libro sabe qué imprime cada estado
    const db = join(dir, "l.sqlite");
    sembrarDos(db).close();
    const si = node(base(db));
    assert.equal(si.status, 0, salida(si));
    assert.match(si.stdout, /GUARDADA — filas=4/);
    assert.match(si.stdout, /3 cuentas atadas: 2 a amex \(titular \+ 1 adicional\), 1 a amex\/Amex2 \(titular\)/);
    assert.match(si.stdout, /  amex: filas=3 /);
    assert.match(si.stdout, /  amex\/Amex2: filas=1 /);
    for (const s of SECRETOS) assert.ok(!salida(si).includes(s), `la salida no lleva ${s}`);

    // (b) la terminación de la adicional también la imprime el estado de Amex2: ambigua ⇒ se niega
    const dbAmb = join(dir, "amb.sqlite");
    sembrarDos(dbAmb, [...TERM, { institucion: "amex/Amex2", terminacion: "02222", rol: "adicional" }]).close();
    const no = node(base(dbAmb));
    assert.equal(no.status, 1, salida(no));
    assert.match(no.stderr, /RECHAZADO — \[cuentas-sin-atar\]/);
    assert.match(no.stderr, /cuentas_sin_atar: 1/);
    assert.match(no.stderr, /ambiguas: 1/);
    for (const s of SECRETOS) assert.ok(!salida(no).includes(s), `el rechazo no lleva ${s}`);
    const l = openLedger(dbAmb);
    assert.equal(l.prepare("SELECT COUNT(*) c FROM actividad_provisional").get().c, 0, "negada: nada se escribe");
    l.close();

    // (c) el mapa manual GANA sobre lo derivado (aun ante la ambigüedad)
    const mapa = join(dir, "mapa.json");
    writeFileSync(mapa, JSON.stringify({ cuentas: { "-01111": "amex", "-02222": "amex/Amex2", "-03333": "amex/Amex2" } }));
    const gana = node([...base(dbAmb).slice(0, -2), "--allowlist", mapa]);
    assert.equal(gana.status, 0, salida(gana));
    assert.match(gana.stdout, /3 cuentas atadas: 1 a amex \(1 por el mapa\), 2 a amex\/Amex2 \(2 por el mapa\)/);
    assert.match(gana.stdout, /  amex\/Amex2: filas=2 /, "la adicional va donde el mapa dice, no donde el estado la imprime");

    // (d) una allowlist en lista sigue siendo una ADMISIÓN: una cuenta fuera de ella niega
    const lista = join(dir, "lista.json");
    writeFileSync(lista, JSON.stringify(["-01111", "-02222"]));
    const ajena = node([...base(db).slice(0, -2), "--allowlist", lista]);
    assert.equal(ajena.status, 1);
    assert.match(ajena.stderr, /cuentas-desconocidas/);
    // …y con las tres en la lista, sin mapa, se atan solas
    writeFileSync(lista, JSON.stringify(["-01111", "-02222", "-03333"]));
    const enLista = node([...base(db).slice(0, -2), "--allowlist", lista]);
    assert.equal(enLista.status, 0, salida(enLista));
    assert.match(enLista.stdout, /3 cuentas atadas/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── §TER-6 · el relleno de los estados ya ingeridos ──────────────────────────────────────────

/**
 * Un PDF con capa de texto, armado por el arnés del repo, una línea por renglón. Cada línea va como
 * UNA caja: partida en palabras, el arnés les da tamaños distintos y `pdftotext` las reordena.
 */
function pdfConLineas(lineas) {
  const palabras = lineas.map((linea, i) => ({ x: 40, y: 60 + 30 * i, x2: 40 + 6 * linea.length, y2: 72 + 30 * i, texto: linea }));
  return pdfDeTexto([{ ancho: 612, alto: 792, palabras, rayas: [], sellos: [] }], { conRayas: false });
}

test("§TER-6 · el relleno relee los PDF en sólo lectura: dry-run no escribe, --escribir sí, idempotente", () => {
  const dir = mkdtempSync(join(tmpdir(), "terminaciones-"));
  try {
    const raiz = join(dir, "estados");
    mkdirSync(join(raiz, "amex", "Amex2"), { recursive: true });
    const pdfA = pdfConLineas(ESTADO_AMEX.split("\n"));
    const pdfB = pdfConLineas(ESTADO_AMEX2.split("\n"));
    writeFileSync(join(raiz, "amex", "a.pdf"), pdfA);
    writeFileSync(join(raiz, "amex", "Amex2", "b.pdf"), pdfB);
    const sha = (b) => createHash("sha256").update(b).digest("hex");
    const db = join(dir, "l.sqlite");
    const l = openLedger(db);
    migrate(l, MIGRATIONS);
    const ea = insertEstado(l, { institucion: "amex", periodo: "2026-06", archivo: "a.pdf", origen_sha256: sha(pdfA), formato: "pdf", ingerido_en: "2026-07-01T00:00:00Z" });
    insertEstado(l, { institucion: "amex/Amex2", periodo: "2026-06", archivo: "b.pdf", origen_sha256: sha(pdfB), formato: "pdf", ingerido_en: "2026-07-01T00:00:00Z" });
    insertEstado(l, { institucion: "amex", periodo: "2026-05", archivo: "c.pdf", origen_sha256: "9".repeat(64), formato: "pdf", ingerido_en: "2026-07-01T00:00:00Z" });
    l.close();
    const bytes = () => readFileSync(db);
    const correr = (...extra) => node(["scripts/terminaciones-estados.mjs", "--db", db, "--raiz", raiz, ...extra]);

    const antes = bytes();
    const seco = correr();
    assert.equal(seco.status, 0, salida(seco));
    assert.match(seco.stdout, /DRY-RUN/);
    assert.match(seco.stdout, /  amex: estados=2 con_pdf=1 con_titular=1 adicionales_distintas=1 ya_con_terminaciones=0/);
    assert.match(seco.stdout, /  amex\/Amex2: estados=1 con_pdf=1 con_titular=1 adicionales_distintas=0/);
    assert.ok(bytes().equals(antes), "el dry-run no toca el libro");

    const escrito = correr("--escribir");
    assert.equal(escrito.status, 0, salida(escrito));
    assert.match(escrito.stdout, /filas nuevas: 3/);
    const otra = correr("--escribir");
    assert.match(otra.stdout, /filas nuevas: 0/, "idempotente");
    assert.match(otra.stdout, /ya_con_terminaciones=1/);
    for (const r of [seco, escrito, otra]) for (const s of SECRETOS) assert.ok(!salida(r).includes(s), `la salida no lleva ${s}`);

    const lb = openLedger(db);
    assert.deepEqual(leerTerminaciones(lb), [
      { institucion: "amex", terminacion: "01111", rol: "titular" },
      { institucion: "amex", terminacion: "2222", rol: "adicional" },
      { institucion: "amex/Amex2", terminacion: "03333", rol: "titular" },
    ]);
    assert.ok(lb.prepare("SELECT * FROM terminacion_de_estado").all().every((r) => r.fuente === "relleno"));
    // el libro no acepta un número completo, ni aunque alguien lo intente
    assert.throws(() => insertTerminaciones(lb, ea, [{ terminacion: "370000000001111", rol: "titular" }], "relleno"), /CHECK/);
    // retirar el estado se lleva sus terminaciones
    borrarEstado(lb, ea);
    assert.equal(lb.prepare("SELECT COUNT(*) c FROM terminacion_de_estado WHERE estado_id = ?").get(ea).c, 0);
    lb.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Intent: a statement read by OCR after the text-versus-page check stopped it must not tie a card to a folder
// from its unchecked text layer; ingest and the refill both call this one function.
test("§TER-8 · las terminaciones de un PDF cuyo texto la página no dibuja no se leen", () => {
  const dir = mkdtempSync(join(tmpdir(), "terminaciones-"));
  try {
    const linea = `Numero de Cuenta: ${numero("01111")}`;
    const visible = join(dir, "visible.pdf");
    const oculto = join(dir, "oculto.pdf");
    writeFileSync(visible, pdfSinPermisoDeCopiar(linea));
    writeFileSync(oculto, pdfSinPermisoDeCopiar(linea, { invisible: true }));
    assert.deepEqual(terminacionesDelPdf(visible), [{ terminacion: "01111", rol: "titular" }]);
    assert.deepEqual(terminacionesDelPdf(oculto), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("§TER-6b · ops/actividad.sh rellenar pasa por el CLI y sin `ya` no escribe", () => {
  const src = readFileSync(join(ROOT, "ops/actividad.sh"), "utf8");
  assert.match(src, /exec node scripts\/terminaciones-estados\.mjs/);
  assert.match(src, /ya\) ESCRIBIR="--escribir"/);
  assert.ok(!/sqlite3|DELETE|INSERT/.test(src), "el atajo no escribe por su cuenta");
});

test("§TER-7 · la ingesta guarda las terminaciones en sus DOS caminos, con la misma lectura que el relleno", () => {
  const src = fuenteDeLaFamilia();
  assert.equal((src.match(/anunciarTerminaciones\(insertarTerminacionesDelEstado\(db, /g) ?? []).length, 2, "camino normal y camino manual");
  assert.match(fuenteDeLaParte("terminaciones-y-pagos"), /import \{ terminacionesDelPdf \} from "\.\.\/terminaciones-disco\.mjs"/);
  const relleno = readFileSync(join(ROOT, "scripts/terminaciones-estados.mjs"), "utf8");
  assert.match(relleno, /terminacionesDelPdf\(ruta\)/);
  // ninguna superficie imprime una terminación: sólo conteos
  for (const s of [src, relleno, readFileSync(join(ROOT, "scripts/actividad-provisional.mjs"), "utf8")]) {
    assert.ok(!/console\.(log|error)\([^)]*\.terminacion\b/.test(s), "una terminación jamás va a la consola");
  }
});
