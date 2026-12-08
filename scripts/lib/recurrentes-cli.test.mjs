// Tests del CLI `scripts/recurrentes.mjs` (`SPEC-app-local§suscripciones`, PR 5): la terminal SÓLO
// CUENTA. Test de fuga ADVERSARIAL: el hogar sintético lleva nombres de comercio, carpetas, importes,
// anclas y una descripción centinela; ninguna sale por `--estado` ni por `--estado --json`, y el JSON
// es un árbol cerrado de claves cuyas hojas son conteos enteros.
//
// TODO ES SINTÉTICO: el hogar de `tests/fixtures/tablero-hogar` en un temporal; ningún test lee `data/`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY, CENTINELA_DESC } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { openLedger, insertTransacciones, abrirLedgerLectura } from "./ledger.mjs";
import { recurrentes as acto, ver } from "./acciones/recurrentes.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(RAIZ, "scripts", "recurrentes.mjs");
const sha = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");

const conHogar = async (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "cli-recurrentes-"));
  try {
    const db = join(dir, "l.sqlite");
    await sembrarHogar(db, { raiz: RAIZ, variante: "categorias" });
    // Una comisión del banco con cadencia mensual, inventada, para que el bloque de comisiones cuente.
    const l = openLedger(db);
    for (const [periodo, dia] of [["2026-07", "11"], ["2026-08", "11"], ["2026-09", "11"]]) {
      const { id } = l.prepare("SELECT id FROM estado_cuenta WHERE institucion = 'bbva' AND periodo = ?").get(periodo);
      insertTransacciones(l, id, [{ fecha: `${periodo}-${dia}`, descripcion: "COMISION MANEJO DE CUENTA ZORBAX sint", monto_centavos: -43210, moneda: "MXN" }], `${periodo}`.padEnd(64, "9"));
    }
    l.close();
    await fn(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
};
const banderas = (dir) => [
  "--db", join(dir, "l.sqlite"), "--taxonomy", join(RAIZ, "taxonomy.json"), "--local", join(dir, "local.json"),
  "--store", join(dir, "recl.json"), "--etiquetas", join(dir, "etiquetas.json"), "--recurrentes", join(dir, "recurrentes.json"), "--hoy", HOY,
];
const correr = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", cwd: RAIZ });

/** Todo lo que NO puede salir a la terminal: descripciones, carpetas, anclas e importes del libro. */
function prohibidos(dir) {
  const db = abrirLedgerLectura(join(dir, "l.sqlite"));
  const filas = db.prepare("SELECT t.descripcion, t.monto_centavos, t.linea_hash, e.institucion FROM transaccion t JOIN estado_cuenta e ON e.id = t.estado_id").all();
  db.close();
  const textos = new Set();
  const importes = new Set();
  for (const f of filas) {
    for (const p of String(f.descripcion).split(/\s+/)) if (p.length >= 4 && p !== "sint") textos.add(p.toLowerCase());
    textos.add(String(f.institucion).toLowerCase());
    if (f.linea_hash) textos.add(f.linea_hash);
    const c = Math.abs(f.monto_centavos);
    importes.add(String(c));
    importes.add((c / 100).toFixed(2));
    if (c >= 10000) importes.add(String(Math.round(c / 100)));
  }
  return { textos, importes };
}
// Una palabra que el CLI escribe en su propio fuente (su vocabulario: «comisiones», «cuenta») no viene
// del libro; todo lo demás del libro, sí.
const FUENTE_CLI = readFileSync(CLI, "utf8").toLowerCase();
const fuga = (salida, { textos, importes }) => {
  const baja = salida.toLowerCase();
  const tokens = new Set(salida.match(/\d+(?:[.,]\d+)*/g) ?? []);
  return [...[...textos].filter((t) => !FUENTE_CLI.includes(t) && baja.includes(t)), ...[...importes].filter((i) => tokens.has(i))];
};

// El árbol cerrado del JSON: si una clave nueva aparece, este test la obliga a pasar por aquí.
const CLAVES = new Set(["suscripciones", "n", "por_confianza", "segura", "probable", "posible", "ya_no_cobran", "comisiones", "con_cadencia", "posibles", "debiles", "decisiones", "por_estado", "sin-decidir", "conservar", "conservar-subio", "cancelar-esperando", "cancelar-confirmada", "cancelar-sigue-cobrando", "revisar", "huerfanas"]);
function hojas(x, ruta = "") {
  if (x && typeof x === "object" && !Array.isArray(x)) {
    return Object.entries(x).flatMap(([k, v]) => { assert.ok(CLAVES.has(k), `clave fuera del árbol cerrado: ${ruta}.${k}`); return hojas(v, `${ruta}.${k}`); });
  }
  return [[ruta, x]];
}

test("--estado --json: sólo conteos enteros en un árbol cerrado, ningún valor del libro (fuga adversarial)", async () => {
  await conHogar(async (dir) => {
    // Una decisión guardada y una huérfana: sus anclas tampoco salen.
    const est = acto.leer({ db: join(dir, "l.sqlite"), raiz: dir, taxonomia: join(RAIZ, "taxonomy.json"), local: join(dir, "local.json"), store: join(dir, "recl.json"), etiquetas: join(dir, "etiquetas.json"), recurrentes: join(dir, "recurrentes.json") }, { hoy: HOY });
    assert.ok(est.ok, JSON.stringify(est));
    const it = ver(est).items[0];
    writeFileSync(join(dir, "recurrentes.json"), JSON.stringify({ version: 1, decisiones: [{ ancla: it.ancla, decision: "cancelar", fecha: HOY }, { ancla: "e".repeat(64), decision: "conservar", fecha: "2026-09-01" }].sort((a, b) => a.ancla.localeCompare(b.ancla)) }));
    const antes = sha(join(dir, "l.sqlite"));
    const antesStore = sha(join(dir, "recurrentes.json"));

    const r = correr(["--estado", "--json", ...banderas(dir)]);
    assert.equal(r.status, 0, r.stderr);
    const e = JSON.parse(r.stdout);
    for (const [ruta, v] of hojas(e)) assert.ok(Number.isInteger(v) && v >= 0, `${ruta} no es un conteo: ${v}`);
    assert.ok(e.suscripciones.n > 0);
    assert.equal(e.comisiones.n, 1);
    assert.equal(e.decisiones.n, 2);
    assert.equal(e.decisiones.huerfanas, 1);
    const p = prohibidos(dir);
    assert.ok(["netflix", "zorbax", "bbva"].every((t) => p.textos.has(t) && !FUENTE_CLI.includes(t)), "el adversario existe en el libro y no en el fuente");
    assert.deepEqual(fuga(r.stdout + r.stderr, p), []);
    assert.ok(!r.stdout.includes(CENTINELA_DESC) && !r.stdout.includes("e".repeat(64)) && !r.stdout.includes(it.ancla));
    assert.equal(sha(join(dir, "l.sqlite")), antes, "sólo lectura: el libro intacto");
    assert.equal(sha(join(dir, "recurrentes.json")), antesStore, "el CLI no escribe el store");
  });
});

test("--estado (texto): conteos y la promesa de que la terminal no decide, sin fuga", async () => {
  await conHogar(async (dir) => {
    const r = correr(["--estado", ...banderas(dir)]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /suscripción\(es\) detectada\(s\)/);
    assert.match(r.stdout, /la terminal sólo cuenta/);
    assert.deepEqual(fuga(r.stdout + r.stderr, prohibidos(dir)), []);
    assert.ok(!r.stdout.includes(CENTINELA_DESC));
    assert.ok(!/\$/.test(r.stdout), "ningún monto");
    assert.ok(!existsSync(join(dir, "recurrentes.json")), "mirar no crea el store");
  });
});

test("BANDERAS: lo desconocido se rechaza nombrado (exit 2); sin --estado, la terminal no decide (exit 2)", async () => {
  await conHogar(async (dir) => {
    const mal = correr(["--estado", "--bd", join(dir, "l.sqlite")]);
    assert.equal(mal.status, 2);
    assert.match(mal.stderr, /--bd/);
    const decidir = correr([...banderas(dir)]);
    assert.equal(decidir.status, 2);
    assert.match(decidir.stderr, /pantalla Suscripciones/);
    assert.equal(correr(["--estado", "suelto", ...banderas(dir)]).status, 2);
    assert.equal(correr(["--estado", "--hoy", "mañana"]).status, 2);
    assert.equal(correr(["--estado", "--db"]).status, 2, "una bandera de ruta sin valor");
  });
});

test("un libro ausente se niega con su motivo (exit 1), sin cifras", () => {
  const dir = mkdtempSync(join(tmpdir(), "cli-recurrentes-vacio-"));
  try {
    const r = correr(["--estado", "--json", ...banderas(dir)]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /\[modelo-ilegible:libro-ausente\]/);
    assert.equal(r.stdout, "");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
