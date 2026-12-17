// tanda: rapida
// Tests de `scripts/estrategia-deuda.mjs` — SU LÍNEA DE CONFIANZA, no su orden de payoff
// (eso lo miden `tarjetas.test.mjs` y el bloque D de `falsar-abono-deuda.sh`).
//
// LO QUE ESTE ARCHIVO EXISTE PARA MEDIR: «sin datos» no es «verificado». Las tres confianzas de
// este CLI se calculan con `soloEtiquetas` sobre las deudas que ENTRAN al orden, así que una
// deuda sin saldo numérico queda fuera, `n_evaluados` cae a cero y `confiable` sale `true` por
// VACUIDAD — la misma vacuidad que el recibo 0168 midió en los once tableros. MEDIDO antes del
// arreglo: con UNA tarjeta sin saldo la línea decía «avalancha (tasas): verificado · bola de
// nieve (saldos): verificado · utilización: verificado» dos renglones antes de declarar
// «INCOMPLETO — 1 deuda(s) sin saldo numérico».
//
// El CI corre sólo `node --test`, así que sin este archivo ninguna de estas reglas se vuelve a
// medir en un PR. Nada real se toca: el ledger vive en `mkdtemp` (raíz permitida por
// `exigirLibroDelArbol`) y la etiqueta es inventada.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(RAIZ, "scripts", "estrategia-deuda.mjs");
const MANTENIMIENTO = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");

let TMP = null;
let DB = null;

const correr = (db) => execFileSync(process.execPath, [CLI, "--db", db], {
  cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" },
});

before(() => {
  TMP = mkdtempSync(join(tmpdir(), "estrategia-conf-"));
  DB = join(TMP, "ledger.sqlite");
  // UNA tarjeta SIN saldo: existe (así que el CLI no sale por «no hay deuda en el modelo») y
  // NO entra al orden (así que el alcance de las tres confianzas queda vacío). Es la forma
  // exacta en la que el verde vacuo era alcanzable.
  execFileSync(process.execPath, [MANTENIMIENTO, "set-tarjeta", "--etiqueta", "tarjeta-inventada",
    "--institucion", "amex", "--db", DB, "--store", join(TMP, "s.jsonl")],
  { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
});

after(() => { if (TMP) rmSync(TMP, { recursive: true, force: true }); });

test("una deuda fuera del orden NO deja las tres confianzas en «verificado»", () => {
  const salida = correr(DB);
  const linea = salida.split("\n").find((l) => l.startsWith("confianza ·"));
  assert.ok(linea, "el CLI dejó de emitir su línea de confianza");
  assert.ok(!/: verificado/.test(linea),
    `el verde vacuo volvió — la línea dice: ${linea}`);
  for (const que of ["avalancha (tasas)", "bola de nieve (saldos)", "utilización"]) {
    assert.ok(linea.includes(`${que}: ⊘ SIN DATOS`), `«${que}» no declara que no midió nada`);
  }
});

test("la línea de confianza y el conteo de deudas incompletas no se contradicen", () => {
  const salida = correr(DB);
  assert.match(salida, /INCOMPLETO — 1 deuda\(s\) sin saldo numérico/);
  // Dos renglones que dicen cosas opuestas sobre el mismo hecho enseñan a no leer ninguno.
  assert.ok(!/avalancha \(tasas\): verificado/.test(salida));
});

test("el juez es el COMPARTIDO: el CLI no escribe su propia cascada", () => {
  const src = readFileSync(join(RAIZ, "scripts", "estrategia-deuda.mjs"), "utf8");
  assert.match(src, /estadoDeConfianza/, "el CLI dejó de preguntarle al juez compartido");
  assert.match(src, /SIMBOLO_DE_CONFIANZA/, "el glifo se escribió a mano en vez de pedirlo");
  // Y no se estrenó un segundo vocabulario de estados dentro del CLI.
  assert.ok(!/"sin-datos"\s*:/.test(src), "el CLI declara su propio mapa de estados");
});

// El caso SANO no se movió: con saldo y tasa, el orden se puebla y la confianza vuelve a ser
// la de siempre (no verificado, porque nadie marcó nada) — jamás «sin datos».
test("con una deuda que SÍ entra al orden, la confianza vuelve a hablar de campos", () => {
  const db2 = join(TMP, "con-saldo.sqlite");
  execFileSync(process.execPath, [MANTENIMIENTO, "set-tarjeta", "--etiqueta", "tarjeta-con-saldo",
    "--institucion", "amex", "--saldo", "4321.00", "--tasa", "12.34",
    "--db", db2, "--store", join(TMP, "s2.jsonl")],
  { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });

  const linea = correr(db2).split("\n").find((l) => l.startsWith("confianza ·"));
  assert.ok(linea.includes("avalancha (tasas): ⚠ NO VERIFICADO"), `la línea dice: ${linea}`);
  assert.ok(!linea.includes("SIN DATOS"), "una deuda que SÍ se miró se rotuló como no medida");
});

// Intención: FINC-47 pieza poda-continua — un monto negativo conserva su signo en la línea de
// «neto»: con más saldo a favor que deuda, el neto es negativo y el CLI no lo dibuja como deuda.
// Fixture: dos tarjetas inventadas: una con deuda de 300 y otra con saldo a favor de 500 (neto -200).
// El saldo a favor se escribe negativo y con la marca --saldo-a-favor, como exige juzgar-set.mjs.
test("el neto negativo (más a favor que deuda) lleva su signo en el CLI", () => {
  const dir = mkdtempSync(join(tmpdir(), "estrategia-signo-"));
  try {
    const db = join(dir, "ledger.sqlite");
    const store = join(dir, "s.jsonl");
    const alta = (etiqueta, saldo, extra = []) => execFileSync(process.execPath, [MANTENIMIENTO, "set-tarjeta", "--etiqueta", etiqueta,
      "--institucion", "amex", "--saldo", saldo, ...extra, "--db", db, "--store", store],
    { cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
    alta("tarjeta-inventada-deuda", "300.00");
    alta("tarjeta-inventada-favor", "-500.00", ["--saldo-a-favor"]);
    const linea = execFileSync(process.execPath, [CLI, "--db", db, "--montos"], {
      cwd: RAIZ, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" },
    }).split("\n").find((l) => /^\s+neto\s/.test(l));
    assert.match(linea, /neto\s+-\$200\.00\s/, `la línea de neto dice: ${linea}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
