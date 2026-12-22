// Pruebas de las PUERTAS de «ya lo pagué» (SPEC-finanzas§pago-hecho-4/-5) por los CLI reales, sobre
// ledgers SINTÉTICOS en un temporal:
//   · el escritor (`onboarding-mantenimiento marcar-pago|retirar-pago`): el monto por STDIN y jamás
//     por argv (`--monto` se rechaza POR SU NOMBRE), el monto del modelo con `--del-modelo`, la fuente
//     siempre `declarado`, las negativas nombradas, y CERO montos en su salida (centinelas);
//   · criterio 5: con marcas, `pagos --json` y `calendario-pagos --cortes` siguen dando el MISMO `cabe`;
//   · la terminal (`pagos --pagos-hechos|--por-pagar|--por-pagar-item|--mostrar-monto`) sin montos.
// El escritor fecha con el reloj REAL (una marca se dice el día en que se hace), así que sus fechas
// salen de hoy; las de las superficies de lectura, de `--hoy`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, leerPagosHechos } from "./ledger.mjs";
import { MOTIVOS_DE_CUPO } from "./cortes-de-pago.mjs";
import { ledgerDePagosEnDisco, marcarDirecto, estadoConMovimientos, HOY_SINT } from "./pago-hecho-sintetico.mjs";
import { hoyLocal } from "./fecha-local.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const hoyReal = () => hoyLocal();
const hoyMenos = (d) => { const f = new Date(); f.setDate(f.getDate() - d); return hoyLocal(f); };

const correr = (args, entrada = "") => spawnSync(process.execPath, args, { encoding: "utf8", input: entrada, cwd: RAIZ });
const marcar = (ruta, extra, entrada = "") => correr([CLI, "marcar-pago", "--db", ruta, ...extra], entrada);
const filas = (ruta) => { const db = openLedger(ruta); try { return leerPagosHechos(db); } finally { db.close(); } };
const CENTINELA = "4332.17"; // un monto que no aparece en ningún otro lado del ledger sintético
const sinCentinela = (r) => assert.doesNotMatch(`${r.stdout}${r.stderr}`, /4332\.17|433217|4,332/, "un monto salió por la terminal");

test("`marcar-pago --monto` se RECHAZA POR SU NOMBRE (y `--valor`): el monto jamás viaja por argv; nada se escribe", () => {
  const { dir, ruta } = ledgerDePagosEnDisco();
  try {
    for (const b of ["--monto", "--valor"]) {
      const r = marcar(ruta, ["--entidad", "tarjeta", "--etiqueta", "Azul", "--fecha", hoyReal(), "--tipo", "otro", b, CENTINELA]);
      assert.equal(r.status, 1, r.stderr);
      assert.match(r.stderr, /\[monto-por-argv\]/);
    }
    assert.equal(filas(ruta).length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("`marcar-pago`: el monto por STDIN, la fuente `declarado`, la etiqueta CANÓNICA, y la salida SIN el monto (centinela)", () => {
  const { dir, ruta } = ledgerDePagosEnDisco();
  try {
    const r = marcar(ruta, ["--entidad", "tarjeta", "--etiqueta", "azul", "--fecha", hoyMenos(1), "--tipo", "otro"], `${CENTINELA}\n`);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /MARCADO — pago #1 · tarjeta Azul/);
    sinCentinela(r);
    const [f] = filas(ruta);
    assert.deepEqual([f.entidad, f.etiqueta, f.centavos, f.fuente, f.tipo, f.declarado_en], ["tarjeta", "Azul", 433217, "declarado", "otro", hoyReal()]);
    // la MISMA marca otra vez: no cuenta el pago dos veces
    const dup = marcar(ruta, ["--entidad", "tarjeta", "--etiqueta", "Azul", "--fecha", hoyMenos(1), "--tipo", "otro", "--json"], `${CENTINELA}\n`);
    assert.equal(dup.status, 1);
    assert.deepEqual(JSON.parse(dup.stdout).errores, ["marca-duplicada"]);
    sinCentinela(dup);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("`marcar-pago --json`: UNA línea por stdout con el estado derivado y SIN montos (el contrato hijo↔app)", () => {
  const { dir, ruta } = ledgerDePagosEnDisco();
  try {
    const r = marcar(ruta, ["--entidad", "prestamo", "--etiqueta", "Auto", "--fecha", hoyReal(), "--tipo", "otro", "--json"], `${CENTINELA}\n`);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim().split("\n").length, 1);
    const j = JSON.parse(r.stdout);
    assert.deepEqual([j.version, j.ok, j.estado, j.motivo, j.aplica], [1, true, "sin-carril", "sin-documento-del-acreedor", true]);
    assert.equal(Object.keys(j).some((k) => /centavos|monto/.test(k)), false);
    sinCentinela(r);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("`marcar-pago --del-modelo`: el monto es el que el modelo YA prevé (sin reteclearlo); un tipo sin monto del modelo se niega", () => {
  const { dir, ruta } = ledgerDePagosEnDisco();
  try {
    const r = marcar(ruta, ["--entidad", "tarjeta", "--etiqueta", "Azul", "--fecha", hoyReal(), "--tipo", "minimo", "--del-modelo", "--json"]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(filas(ruta)[0].centavos, 50000, "el mínimo del modelo sintético");
    const otro = marcar(ruta, ["--entidad", "tarjeta", "--etiqueta", "Azul", "--fecha", hoyReal(), "--tipo", "otro", "--del-modelo"]);
    assert.equal(otro.status, 1);
    assert.match(otro.stderr, /\[del-modelo-sin-tipo\]/);
    const previsto = marcar(ruta, ["--entidad", "gasto_fijo", "--etiqueta", "Renta", "--fecha", hoyReal(), "--tipo", "previsto", "--del-modelo"]);
    assert.equal(previsto.status, 0, previsto.stderr);
    assert.equal(filas(ruta).find((x) => x.entidad === "gasto_fijo").centavos, 1200000);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("`marcar-pago` niega con su NOMBRE: fecha futura, tipo que no aplica, deuda que no existe, monto vacío — sin escribir", () => {
  const { dir, ruta } = ledgerDePagosEnDisco();
  try {
    const manana = (() => { const f = new Date(); f.setDate(f.getDate() + 2); return hoyLocal(f); })();
    const casos = [
      [["--entidad", "tarjeta", "--etiqueta", "Azul", "--fecha", manana, "--tipo", "otro"], "100", "fecha-futura"],
      [["--entidad", "prestamo", "--etiqueta", "Auto", "--fecha", hoyReal(), "--tipo", "minimo"], "100", "tipo-no-aplica"],
      [["--entidad", "tarjeta", "--etiqueta", "Nadie", "--fecha", hoyReal(), "--tipo", "otro"], "100", "entidad-desconocida"],
      [["--entidad", "tarjeta", "--etiqueta", "Azul", "--fecha", hoyReal(), "--tipo", "otro"], "", "monto-invalido"],
      [["--entidad", "tarjeta", "--etiqueta", "Azul", "--fecha", hoyReal(), "--tipo", "otro", "--fuente", "estado-de-cuenta"], "100", "fuente-no-aplica"],
    ];
    for (const [args, entrada, motivo] of casos) {
      const r = marcar(ruta, [...args, "--json"], `${entrada}\n`);
      assert.equal(r.status, 1, motivo);
      assert.ok(JSON.parse(r.stdout).errores.includes(motivo), `${motivo}: ${r.stdout}`);
    }
    assert.equal(filas(ruta).length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("`retirar-pago`: retira (no borra) con motivo de vocabulario cerrado; una ya retirada o inexistente se niega", () => {
  const { dir, ruta } = ledgerDePagosEnDisco();
  try {
    marcar(ruta, ["--entidad", "tarjeta", "--etiqueta", "Azul", "--fecha", hoyReal(), "--tipo", "otro"], "100\n");
    const mal = correr([CLI, "retirar-pago", "--db", ruta, "--id", "1", "--motivo", "me-arrepenti", "--json"]);
    assert.deepEqual(JSON.parse(mal.stdout).errores, ["motivo-invalido"]);
    const r = correr([CLI, "retirar-pago", "--db", ruta, "--id", "1", "--motivo", "error-de-captura", "--json"]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).estado, "retirado");
    const [f] = filas(ruta);
    assert.deepEqual([f.retirado_en, f.retiro_motivo], [hoyReal(), "error-de-captura"]);
    assert.deepEqual(JSON.parse(correr([CLI, "retirar-pago", "--db", ruta, "--id", "1", "--motivo", "duplicado", "--json"]).stdout).errores, ["ya-retirada"]);
    assert.deepEqual(JSON.parse(correr([CLI, "retirar-pago", "--db", ruta, "--id", "9", "--motivo", "duplicado", "--json"]).stdout).errores, ["marca-inexistente"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── criterio 5: el MISMO `cabe` en las dos superficies, con marcas ──────────────────────────

function leerCalendario(texto) {
  const porGlosa = Object.fromEntries(Object.entries(MOTIVOS_DE_CUPO).map(([k, g]) => [g, k]));
  const meses = [];
  for (const linea of texto.split("\n")) {
    const mm = /^(\d{4}-\d{2})\s+(\d+) corte\(s\).*?\s(⚠ NO CABE|CABE|· sin veredicto)/.exec(linea);
    if (mm) {
      const cabe = mm[3] === "CABE" ? true : mm[3] === "⚠ NO CABE" ? false : null;
      meses.push({ mes: mm[1], cabe, motivo: cabe === true ? "cabe" : cabe === false ? "no-cabe" : null });
      continue;
    }
    const mg = /^ {4}· (.+?)(?::.*)?$/.exec(linea);
    if (mg && meses.length && porGlosa[mg[1]]) meses.at(-1).motivo = porGlosa[mg[1]];
  }
  return meses;
}
const pagosJson = (ruta) => JSON.parse(correr([join(RAIZ, "scripts", "pagos.mjs"), "--db", ruta, "--hoy", HOY_SINT, "--json"]).stdout);
const calendario = (ruta) => {
  const r = correr([join(RAIZ, "scripts", "calendario-pagos.mjs"), "--cortes", "--db", ruta, "--hoy", HOY_SINT]);
  assert.ok([0, 5].includes(r.status), r.stderr);
  return { meses: leerCalendario(r.stdout), salida: r.stdout };
};

test("CRITERIO 5: con una marca, `pagos --json` y `calendario-pagos --cortes` dan el MISMO `cabe` — y la marca CAMBIA el veredicto (no es vacuo)", () => {
  // Noviembre: el corte vigente (1,000,000 bruto) no cabe en 800,000; con 400,000 marcados el
  // pendiente (600,000) sí cabe. Sin esa diferencia la prueba no mediría la lectura de la marca.
  const { dir, ruta } = ledgerDePagosEnDisco({ disponible: { "2026-10": 3000000, "2026-11": 800000, "2026-12": 3000000 } });
  try {
    const sinMarca = calendario(ruta).meses;
    assert.equal(sinMarca.find((x) => x.mes === "2026-11").cabe, false);
    const db = openLedger(ruta);
    marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
    db.close();
    const cal = calendario(ruta);
    const m = pagosJson(ruta);
    assert.equal(cal.meses.find((x) => x.mes === "2026-11").cabe, true, "la marca no movió el veredicto del calendario");
    assert.deepEqual(m.veredicto.meses.map((x) => ({ mes: x.mes, cabe: x.cabe, motivo: x.motivo })), cal.meses);
    assert.match(cal.salida, /pagos marcados \(sh ops\/pagos\.sh pague\): 1/);
    assert.match(cal.salida, /pendiente; pagado declarado ·····/, "sin --montos el calendario no imprime el pagado");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── la terminal de lectura ──────────────────────────────────────────────────────────────────

test("`pagos --pagos-hechos` lista estado y fecha SIN montos (sin terminal no los muestra); `--por-pagar` numera; `--por-pagar-item` da la identidad", () => {
  const { dir, ruta } = ledgerDePagosEnDisco();
  try {
    const db = openLedger(ruta);
    marcarDirecto(db, { fecha: "2026-10-08", centavos: 433217 });
    db.close();
    const pagos = (args) => correr([join(RAIZ, "scripts", "pagos.mjs"), "--db", ruta, "--hoy", HOY_SINT, ...args]);
    const l = pagos(["--pagos-hechos"]);
    assert.equal(l.status, 0, l.stderr);
    assert.match(l.stdout, /#1 tarjeta Azul/);
    assert.match(l.stdout, /pagado el 2026-10-08 · otro · declarado/);
    sinCentinela(l);
    const lista = pagos(["--por-pagar"]);
    assert.match(lista.stdout, /1\) tarjeta Azul · 2026-11-10/);
    assert.match(lista.stdout, /prestamo Auto · mes 2026-10/);
    assert.equal(pagos(["--por-pagar-item", "1"]).stdout, "tarjeta\tAzul\tminimo,pngi,otro\n");
    assert.equal(pagos(["--por-pagar-item", "99"]).status, 2);
    const resumen = pagos([]);
    assert.match(resumen.stdout, /pagos marcados: 1 viva\(s\) · declarados 1/);
    sinCentinela(resumen);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("receipt 0536 · `pagos --pagos-hechos` says once the sentence of a payment its statement contradicts, and keeps a retired payment's sentence and the line an effect adds", () => {
  const { dir, ruta } = ledgerDePagosEnDisco();
  try {
    const db = openLedger(ruta);
    marcarDirecto(db, { fecha: "2026-10-08", centavos: 400000 });
    marcarDirecto(db, { fecha: "2026-10-01", centavos: 120000 });
    marcarDirecto(db, { entidad: "prestamo", etiqueta: "Auto", fecha: "2026-09-10", centavos: 250000 });
    marcarDirecto(db, { fecha: "2026-09-12", centavos: 20000, retirado_en: "2026-10-02", retiro_motivo: "duplicado" });
    estadoConMovimientos(db, { institucion: "bbva", periodo: "2026-10", cierre: 650000, movimientos: [{ fecha: "2026-10-09", monto: 350000 }, { fecha: "2026-10-19", monto: -5000 }] });
    db.close();
    const l = correr([join(RAIZ, "scripts", "pagos.mjs"), "--db", ruta, "--hoy", HOY_SINT, "--pagos-hechos"]);
    assert.equal(l.status, 0, l.stderr);
    const marca = Object.fromEntries(l.stdout.split(/^ {3}#/m).slice(1).map((t) => [t.match(/^\d+/)[0], t]));
    const veces = (id, frase) => marca[id]?.match(frase)?.length ?? 0;
    assert.match(marca["1"], /· monto-distinto/);
    assert.equal(veces("1", /el estado de cuenta cubre esa fecha y trae un pago en la ventana, pero de OTRO monto/g), 1, marca["1"]);
    assert.match(marca["2"], /· no-encontrado/);
    assert.equal(veces("2", /el estado de cuenta cubre esa fecha y no trae ningún pago en la ventana/g), 1, marca["2"]);
    assert.match(marca["4"], /· retirado/);
    assert.equal(veces("4", /la retiraste: se conserva como historia y no mueve ninguna cifra/g), 1, "a retired payment keeps its only sentence");
    assert.match(marca["3"], /esta cifra es posterior al pago: ya lo trae, y restarlo otra vez sería contarlo dos veces/,
      "a loan payment older than the loan's checked balance keeps the line its effect adds");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("`pagos --mostrar-monto`: el monto va SÓLO a `/dev/tty` (exit 0), o sin terminal no se muestra (exit 3); por stdout jamás; sin número, exit 4 con su motivo", () => {
  const { dir, ruta } = ledgerDePagosEnDisco({ estadoSeptiembre: false });
  try {
    const pagos = (args) => correr([join(RAIZ, "scripts", "pagos.mjs"), "--db", ruta, "--hoy", HOY_SINT, ...args]);
    const m = pagos(["--mostrar-monto", "--entidad", "tarjeta", "--etiqueta", "Azul", "--tipo", "minimo"]);
    // Bajo el CI no hay terminal de control (exit 3); corrida desde una terminal, el hijo la hereda y
    // el monto va a ESA pantalla (exit 0). En los dos casos, ni un byte del monto por stdout/stderr.
    assert.ok([0, 3].includes(m.status), m.stdout + m.stderr);
    assert.doesNotMatch(m.stdout + m.stderr, /500\.00|50000/);
    const sin = pagos(["--mostrar-monto", "--entidad", "tarjeta", "--etiqueta", "Azul", "--tipo", "pngi"]);
    assert.equal(sin.status, 4);
    assert.match(sin.stdout, /\[sin-asercion\]/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
