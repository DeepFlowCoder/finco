// tanda: rapida
// Tests del CAT (SPEC-finanzas§CAT). Fixtures 100% SINTÉTICOS: porcentajes inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { catDeTarjeta, catNumerico, notaDeCat, catComparable, MOTIVOS_CAT } from "./cat.mjs";
import { validarTarjeta } from "./onboarding-mantenimiento.mjs";
import { CAMPOS, CADUCA_DIAS, FUENTES_QUE_VERIFICAN } from "./verificacion.mjs";
import { FUENTES_POR_CAMPO, esSenalable, acompananteDeCampo } from "./plan-verificacion.mjs";
import { CAMPOS_FUERA_DE_GUIA } from "./onboarding-proyeccion.mjs";
import { openLedger, leerTarjetas } from "./ledger.mjs";
import { LECTURA_POR_CAMPO } from "./campos-senalables.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");

// ── el lector NIEGA: un CAT sin supuesto no se entrega ─────────────────────────

test("catDeTarjeta entrega el CAT sólo con su supuesto al lado", () => {
  const r = catDeTarjeta({ cat: "45.6%", cat_supuesto: "sin IVA, calculado al 2026-08-19" });
  assert.equal(r.ok, true);
  assert.equal(r.cat, 45.6);
  assert.equal(r.supuesto, "sin IVA, calculado al 2026-08-19");
});

test("UN CAT SIN SUPUESTO SE NIEGA — es el corazón de este campo", () => {
  // Devolverlo «porque el número está» es lo que lo vuelve peligroso: el consumidor lo
  // imprime, alguien compara dos tarjetas, y nadie se entera de que una se publicó sin IVA.
  for (const supuesto of [undefined, null, "", "   "]) {
    const r = catDeTarjeta({ cat: "45.6%", cat_supuesto: supuesto });
    assert.equal(r.ok, false, `supuesto=${JSON.stringify(supuesto)}`);
    assert.equal(r.motivo, "sin-supuesto");
    assert.equal(r.glosa, MOTIVOS_CAT["sin-supuesto"]);
  }
});

test("ausente y no-numérico son motivos DISTINTOS de sin-supuesto", () => {
  // `ciego` vs `vacía`, otra vez: «no lo declaraste» y «lo declaraste mal» piden cosas
  // distintas, y un solo motivo manda al capitán a revisar lo que no es.
  assert.equal(catDeTarjeta({}).motivo, "ausente");
  assert.equal(catDeTarjeta({ cat: "" }).motivo, "ausente");
  assert.equal(catDeTarjeta({ cat: "LA_QUE_VISTE", cat_supuesto: "sin IVA" }).motivo, "no-numerico");
  // Y el orden importa: un CAT ilegible se reporta como ilegible aunque además falte el
  // supuesto. Al revés mandaría a buscar la letra chica de un número que no se puede leer.
  assert.equal(catDeTarjeta({ cat: "n/d" }).motivo, "no-numerico");
});

test("catNumerico acepta las formas que imprime un estado, y sólo ésas", () => {
  for (const v of ["45.6%", "45.6", "45,6 %", 45.6]) assert.equal(catNumerico(v), 45.6);
  for (const v of [null, undefined, "", "LA_QUE_VISTE", "n/d"]) assert.equal(catNumerico(v), null);
});

test("la NOTA viaja con el dato, y NO lleva el número", () => {
  // Hermana de `efectoDeGastoFijo`: la derivación acompaña al número, así que imprimir uno
  // sin la otra pide un esfuerzo deliberado. Y como no lleva la cifra, sirve en una
  // superficie leak-safe.
  const nota = notaDeCat({ cat: "45.6%", cat_supuesto: "sin IVA" });
  assert.ok(!nota.includes("45.6"), "la nota jamás imprime el CAT");
  assert.ok(nota.includes("sin IVA"));
  assert.ok(/NO se recalcula/.test(nota), "dice que no se deriva de los movimientos");
  assert.ok(notaDeCat({}).startsWith("CAT no disponible"), "la negativa también trae su nota");
});

// ── comparar es lo único para lo que el CAT existe, y por eso tiene guard ──────

test("catComparable exige que TODAS lo tengan y bajo el MISMO supuesto", () => {
  const a = { etiqueta: "A", cat: "45.6%", cat_supuesto: "sin IVA" };
  const b = { etiqueta: "B", cat: "38.2%", cat_supuesto: "sin IVA" };
  assert.deepEqual(catComparable([a, b]), { ok: true, n: 2 });
  // Mismo supuesto escrito distinto (espacios, mayúsculas) sigue siendo el mismo.
  assert.equal(catComparable([a, { ...b, cat_supuesto: "Sin  IVA" }]).ok, true);
  // Una palabra de diferencia y el resultado cambia: NO comparables.
  const distinto = catComparable([a, { ...b, cat_supuesto: "más IVA" }]);
  assert.equal(distinto.ok, false);
  assert.equal(distinto.motivo, "supuestos-distintos");
});

test("catComparable NOMBRA a las que no tienen CAT, no devuelve un `false` mudo", () => {
  const r = catComparable([{ etiqueta: "A", cat: "45.6%", cat_supuesto: "sin IVA" }, { etiqueta: "B" }]);
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "falta-cat");
  assert.deepEqual(r.etiquetas, ["B"]);
});

// ── el par se guarda junto: el guard de escritura ──────────────────────────────

test("validarTarjeta RECHAZA un CAT sin supuesto, y acepta un supuesto sin CAT", () => {
  const base = { saldo_centavos: 100, limite_centavos: 1000 };
  assert.deepEqual(validarTarjeta({ ...base, cat: "45.6" }).errores, ["cat-sin-supuesto"]);
  assert.equal(validarTarjeta({ ...base, cat: "45.6", cat_supuesto: "sin IVA" }).ok, true);
  // Un supuesto huérfano es inútil, no engañoso: rechazarlo obligaría a teclear los dos en el
  // mismo comando, y `set-*` tiene que poder editar de a un campo.
  assert.equal(validarTarjeta({ ...base, cat_supuesto: "sin IVA" }).ok, true);
  assert.equal(validarTarjeta(base).ok, true, "sin CAT no hay nada que exigir");
});

// ── el campo existe de punta a punta ──────────────────────────────────────────

test("el CAT es un campo verificable con sus fuentes, y `declarado` NO está entre ellas", () => {
  assert.ok(CAMPOS.tarjeta.cat, "está en el modelo de verificación");
  assert.deepEqual(FUENTES_POR_CAMPO.tarjeta.cat, ["estado-de-cuenta", "contrato", "portal"]);
  for (const f of FUENTES_POR_CAMPO.tarjeta.cat) {
    assert.ok(FUENTES_QUE_VERIFICAN.has(f), `${f} verifica: el CAT es tan verificable como la tasa`);
  }
  assert.ok(!FUENTES_POR_CAMPO.tarjeta.cat.includes("declarado"),
    "el CAT no se contesta de memoria: un porcentaje plausible es indistinguible de uno leído");
});

test("el CAT CADUCA, como la tasa que lo compone", () => {
  // Un CAT sin caducidad «porque lo publica el banco» seguiría verde con un PDF de hace un
  // año, cuando la tasa que lo compone ya se movió dos veces.
  assert.equal(CADUCA_DIAS["tarjeta.cat"], CADUCA_DIAS["tarjeta.tasa"]);
});

test("el CAT se SEÑALA (sale de un PDF) y NO se pregunta en la entrevista", () => {
  assert.equal(esSenalable("tarjeta", "cat"), true);
  assert.ok(CAMPOS_FUERA_DE_GUIA.has("tarjeta.cat"));
  assert.ok(CAMPOS_FUERA_DE_GUIA.has("tarjeta.cat_supuesto"));
});

test("NINGÚN cálculo consume el CAT — se DECLARA, no entra en aritmética", () => {
  // Es la decisión de SPEC-finanzas§CAT y el control que la sostiene. El orden de la
  // avalancha lo decide `tasa`; si alguien cableara el CAT ahí, una tarjeta con comisiones
  // altas y tasa baja saltaría lugares por una cifra que no es la que cobra el interés.
  // Se mide por SINTAXIS sobre los módulos que ordenan o proyectan deuda.
  const calculadores = ["tarjetas.mjs", "abono-deuda.mjs", "compromisos.mjs", "proyeccion.mjs", "estrategia-deuda.mjs"];
  for (const f of calculadores) {
    let src;
    try { src = readFileSync(join(HERE, f), "utf8"); } catch { continue; }
    assert.ok(!/\bcatNumerico\b|\bcatDeTarjeta\b|\.cat\b/.test(src),
      `${f} no puede consumir el CAT: sostiene la comparación entre tarjetas, no un cálculo`);
  }
});

// ── de punta a punta: migración → set-tarjeta → ledger ────────────────────────

test("E2E: el CAT y su supuesto sobreviven a set-tarjeta y vuelven del ledger", () => {
  const dir = mkdtempSync(join(tmpdir(), "cat-e2e-"));
  const db = join(dir, "ledger.sqlite");
  const store = join(dir, "store.json");
  const run = (...args) => execFileSync(process.execPath, [join(RAIZ, "scripts", "onboarding-mantenimiento.mjs"), ...args],
    { encoding: "utf8", cwd: RAIZ, env: { ...process.env, NODE_NO_WARNINGS: "1" } });
  try {
    run("set-tarjeta", "--etiqueta", "sint-A", "--institucion", "banco-inventado", "--saldo", "100", "--limite", "1000",
      "--cat", "45.6", "--cat-supuesto", "sin IVA, al corte", "--db", db, "--store", store);
    const t = leerTarjetas(openLedger(db)).find((x) => x.etiqueta === "sint-A");
    assert.ok(t, "la tarjeta se proyectó");
    const r = catDeTarjeta(t);
    assert.equal(r.ok, true, `el CAT volvió entero del ledger (motivo: ${r.motivo})`);
    assert.equal(r.cat, 45.6);
    assert.equal(r.supuesto, "sin IVA, al corte");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("E2E: el CLI RECHAZA un CAT sin su supuesto — el guard no vive sólo en la lib", () => {
  const dir = mkdtempSync(join(tmpdir(), "cat-e2e-rojo-"));
  const db = join(dir, "ledger.sqlite");
  const store = join(dir, "store.json");
  try {
    assert.throws(() => execFileSync(process.execPath,
      [join(RAIZ, "scripts", "onboarding-mantenimiento.mjs"), "set-tarjeta", "--etiqueta", "sint-B", "--institucion", "banco-inventado",
        "--saldo", "100", "--limite", "1000", "--cat", "45.6", "--db", db, "--store", store],
      { encoding: "utf8", cwd: RAIZ, stdio: "pipe", env: { ...process.env, NODE_NO_WARNINGS: "1" } }),
    /cat-sin-supuesto/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ── el camino de SEÑALAR también tiene que poder cerrar el hueco ──────────────

test("§CAT-4: `cat` es señalable, así que `ops/dev/senalar-ocr.sh` TIENE que aceptarlo", () => {
  // El plan manda un hueco señalable a `ops/dev/senalar-ocr.sh <campo> …`. Con `cat` fuera de su
  // lista blanca, el único camino que el plan ofrece para el CAT moría con exit 2 — la cura
  // que siempre falla, justo la que §CAT-4 prohíbe.
  // Se afirma sobre la LISTA BLANCA (el `case`), no sobre «la palabra aparece en el archivo»:
  // un `grep` suelto lo satisface cualquier mención en un comentario o en un ejemplo de uso, y
  // un test que pasa con el guard roto es peor que no tenerlo. Medido: la primera versión de
  // este test pasaba con `cat` FUERA del case.
  const sh = readFileSync(join(RAIZ, "ops", "dev", "senalar-ocr.sh"), "utf8");
  // `[a-z_|]`: un campo puede llevar guión bajo (`pago_minimo`); sin él, la regex cortaba la
  // lista en el primero y el test acusaba de ausente a un campo que el `case` sí acepta.
  const m = /^\s*(ver\|[a-z_|]+)\)\s*;;/m.exec(sh);
  assert.ok(m, "no encontré la lista blanca de campos de senalar-ocr.sh");
  const aceptados = new Set(m[1].split("|"));
  for (const campo of Object.keys(LECTURA_POR_CAMPO)) {
    assert.ok(aceptados.has(campo), `senalar-ocr.sh tiene que aceptar --campo ${campo} (acepta: ${[...aceptados].join("|")})`);
  }
});

test("§CAT-4: `señalar` pasa el ACOMPAÑANTE al set-*, y lo toma de la MISMA declaración", () => {
  // Control por SINTAXIS. Sin esto, señalar aprendía la regla, corría `set-tarjeta --cat <v>` y
  // moría con [cat-sin-supuesto]: la regla quedaba escrita y el modelo sin el dato.
  const src = readFileSync(join(RAIZ, "scripts", "señalar.mjs"), "utf8");
  assert.ok(src.includes("acompananteDeCampo"), "consulta la declaración compartida");
  assert.ok(!/--cat-supuesto/.test(src), "no nombra el acompañante: lo recibe de la declaración");
  assert.ok(/cmd\.push\(`--\$\{comp\.bandera\}`/.test(src), "lo empuja al comando del set-*");
});

test("§CAT-4: E2E · con el acompañante, el par entra; sin él y sin fila previa, se RECHAZA", () => {
  // Es la misma invocación que arma `señalar` (y la que arma `ops/verificar.sh`): el valor del
  // campo más la bandera del acompañante.
  const dir = mkdtempSync(join(tmpdir(), "cat-senalar-"));
  const db = join(dir, "l.sqlite"); const store = join(dir, "s.json");
  const comp = acompananteDeCampo("tarjeta", "cat");
  const set = (...extra) => execFileSync(process.execPath,
    [join(RAIZ, "scripts", "onboarding-mantenimiento.mjs"), "set-tarjeta", "--etiqueta", "sint-S", "--institucion", "banco-inventado",
      "--saldo", "100", "--limite", "1000", ...extra, "--db", db, "--store", store],
    { encoding: "utf8", cwd: RAIZ, stdio: "pipe", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
  try {
    assert.throws(() => set("--cat", "45.6"), /cat-sin-supuesto/, "sin acompañante y sin fila previa: RECHAZA");
    set("--cat", "45.6", `--${comp.bandera}`, "sin IVA, al corte");
    const t = leerTarjetas(openLedger(db)).find((x) => x.etiqueta === "sint-S");
    assert.equal(catDeTarjeta(t).ok, true, "con acompañante, el par entra entero");
    // Y una vez registrado el supuesto, el CAT del mes siguiente se puede actualizar SOLO: el
    // guard mira la fila RESULTANTE, así que no obliga a reteclear un texto que ya está bien.
    set("--cat", "44.1");
    assert.equal(catDeTarjeta(leerTarjetas(openLedger(db)).find((x) => x.etiqueta === "sint-S")).cat, 44.1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
