// escritura-real — el guard del par `--db`/`--store` (D3-a) y el registro append-only de
// invocaciones de escritura (D3-c). Recibo 0277.
// Correr: node --test scripts/lib/escritura-real.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync, symlinkSync, statSync, mkdirSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { motivoDePar, MOTIVO_DB_SIN_STORE, MOTIVO_STORE_SIN_DB } from "./escritura-real.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { puertoDeDescarte } from "../../tests/herramientas/puerto-de-descarte.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MANTENIMIENTO = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");

// `cwd` es SIEMPRE el temporal de la prueba: los defaults de `--db`/`--store` son relativos al cwd,
// así que si el guard regresara, la escritura a medias caería en `<temporal>/data/`, jamás en el
// `data/` real del árbol — y la prueba lo afirma.
const correr = (dir, args, { env = {} } = {}) => spawnSync(process.execPath, [MANTENIMIENTO, ...args], {
  cwd: dir, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1", ...env },
});
const sinDefaultsTocados = (dir) =>
  assert.ok(!existsSync(join(dir, "data")), "la negativa escribió en los destinos por default");

// ── la compuerta pura ────────────────────────────────────────────────────────

test("motivoDePar: el par parejo no niega; uno solo nombra su motivo", () => {
  assert.equal(motivoDePar({}), null);
  assert.equal(motivoDePar({ db: "/tmp/a", store: "/tmp/b" }), null);
  assert.equal(motivoDePar({ db: "/tmp/a" }), MOTIVO_DB_SIN_STORE);
  assert.equal(motivoDePar({ store: "/tmp/b" }), MOTIVO_STORE_SIN_DB);
  // Un valor VACÍO no cuenta como bandera pasada: es como no pasarla.
  assert.equal(motivoDePar({ db: "" }), null);
  assert.equal(motivoDePar({ store: "" }), null);
});

// ── el guard en vivo, por el CLI ─────────────────────────────────────────────

test("D3-a · `--db` sin `--store` se NIEGA nombrado, sin tocar un byte", () => {
  const dir = mkdtempSync(join(tmpdir(), "escritura-real-"));
  try {
    const r = correr(dir, ["set-tarjeta", "--etiqueta", "sint", "--institucion", "banco-inventado", "--db", join(dir, "l.sqlite")], {
      env: { FC_REGISTRO_ESCRITURA: join(dir, "reg.log") },
    });
    assert.notEqual(r.status, 0, "pasó con el par separado");
    assert.match(`${r.stdout}${r.stderr}`, /\[db-sin-store\]/);
    assert.ok(!existsSync(join(dir, "l.sqlite")), "escribió la base a pesar de negarse");
    sinDefaultsTocados(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("D3-a · `--store` sin `--db` se NIEGA nombrado", () => {
  const dir = mkdtempSync(join(tmpdir(), "escritura-real-"));
  try {
    const r = correr(dir, ["set-tarjeta", "--etiqueta", "sint", "--institucion", "banco-inventado", "--store", join(dir, "s.jsonl")], {
      env: { FC_REGISTRO_ESCRITURA: join(dir, "reg.log") },
    });
    assert.notEqual(r.status, 0, "pasó con el par separado");
    assert.match(`${r.stdout}${r.stderr}`, /\[store-sin-db\]/);
    assert.ok(!existsSync(join(dir, "s.jsonl")), "escribió el store a pesar de negarse");
    sinDefaultsTocados(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("D3-a · los DOS juntos pasan y escriben", () => {
  const dir = mkdtempSync(join(tmpdir(), "escritura-real-"));
  try {
    const r = correr(dir, ["set-tarjeta", "--etiqueta", "sint", "--institucion", "banco-inventado", "--db", join(dir, "l.sqlite"), "--store", join(dir, "s.jsonl")], {
      env: { FC_REGISTRO_ESCRITURA: join(dir, "reg.log") },
    });
    assert.equal(r.status, 0, `rechazó el par parejo:\n${r.stdout}${r.stderr}`);
    assert.ok(existsSync(join(dir, "l.sqlite")), "no escribió la base");
    assert.ok(existsSync(join(dir, "s.jsonl")), "no escribió el store");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── el registro append-only ──────────────────────────────────────────────────

test("D3-c · una escritura anota {comando, inicio, exit} sin argumentos ni cifras", () => {
  const dir = mkdtempSync(join(tmpdir(), "escritura-real-"));
  const reg = join(dir, "reg.log");
  try {
    const r = correr(dir, ["set-prestamo", "--etiqueta", "coche-sint", "--monto", "12345.67", "--tasa", "9.99", "--db", join(dir, "l.sqlite"), "--store", join(dir, "s.jsonl")], {
      env: { FC_REGISTRO_ESCRITURA: reg },
    });
    assert.equal(r.status, 0, `no escribió:\n${r.stdout}${r.stderr}`);
    const lineas = readFileSync(reg, "utf8").split(/\r?\n/).filter(Boolean);
    assert.equal(lineas.length, 1, `esperaba UN renglón, hay ${lineas.length}: ${lineas.join(" | ")}`);
    const fila = JSON.parse(lineas[0]);
    assert.equal(fila.comando, "onboarding-mantenimiento set-prestamo");
    assert.match(fila.inicio, /^\d{4}-\d{2}-\d{2}T/, "inicio no es una fecha ISO");
    assert.equal(fila.exit, 0);
    // SIN argumentos ni cifras: ni la bandera ni el monto pueden viajar en el renglón.
    assert.ok(!lineas[0].includes("--monto"), "el renglón lleva la bandera del monto");
    assert.ok(!lineas[0].includes("12345.67"), "el renglón lleva la cifra");
    assert.ok(!lineas[0].includes("1234567"), "el renglón lleva la cifra en centavos");
    assert.ok(!lineas[0].includes("--db"), "el renglón lleva la ruta de la base");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("D3-c · una escritura NEGADA se anota con su exit ≠ 0", () => {
  const dir = mkdtempSync(join(tmpdir(), "escritura-real-"));
  const reg = join(dir, "reg.log");
  try {
    const r = correr(dir, ["set-tarjeta", "--etiqueta", "sint", "--institucion", "banco-inventado", "--db", join(dir, "l.sqlite")], {
      env: { FC_REGISTRO_ESCRITURA: reg },
    });
    assert.notEqual(r.status, 0);
    const lineas = readFileSync(reg, "utf8").split(/\r?\n/).filter(Boolean);
    assert.equal(lineas.length, 1, `una negativa no dejó su renglón: ${lineas.join(" | ")}`);
    assert.equal(JSON.parse(lineas[0]).comando, "onboarding-mantenimiento set-tarjeta");
    assert.equal(JSON.parse(lineas[0]).exit, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("F2 · ingesta, ingesta-pdf, categorizar y reclasificar pasan por el registro único", () => {
  const dir = mkdtempSync(join(tmpdir(), "escritura-real-f2-"));
  const reg = join(dir, "reg.log");
  const env = { ...process.env, NODE_NO_WARNINGS: "1", FC_REGISTRO_ESCRITURA: reg };
  const ejecutar = (cli, args, opciones = {}) => spawnSync(process.execPath, [join(RAIZ, "scripts", cli), ...args], {
    cwd: RAIZ, encoding: "utf8", env, ...opciones,
  });
  try {
    const db = join(dir, "csv.sqlite");
    const csv = join(RAIZ, "tests", "fixtures", "ingesta", "BANCO-SYNTHETIC_2026-07_estado.csv");
    const ingesta = ejecutar("ingesta.mjs", ["--file", csv, "--institucion", "banco-sintetico", "--periodo", "2026-07", "--db", db]);
    assert.equal(ingesta.status, 0, `${ingesta.stdout}${ingesta.stderr}`);

    const categorizar = ejecutar("categorizar.mjs", ["--db", db, "--local", join(dir, "sin-local.json"), "--reclasificaciones", join(dir, "sin-overrides.json")]);
    assert.equal(categorizar.status, 0, `${categorizar.stdout}${categorizar.stderr}`);

    const hash = "a".repeat(64);
    const store = join(dir, "overrides.json");
    writeFileSync(store, `${JSON.stringify({ version: 1, overrides: [{ linea_hash: hash, categoria: "gasto.compras", fecha: "2026-10-07" }] })}\n`, { mode: 0o600 });
    const reclasificar = ejecutar("reclasificar.mjs", ["--db", db, "--store", store, "--quitar", hash]);
    assert.equal(reclasificar.status, 0, `${reclasificar.stdout}${reclasificar.stderr}`);

    const xhtml = readFileSync(join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-bbva-sintetico.xhtml"), "utf8");
    const pdf = join(dir, "estado.pdf");
    writeFileSync(pdf, pdfDeTexto(parseFixture(xhtml)));
    const ingestaPdf = ejecutar("ingesta-pdf.mjs", ["--file", pdf, "--institucion", "bbva", "--perfil", "bbva", "--periodo", "2026-01", "--db", join(dir, "pdf.sqlite")]);
    assert.equal(ingestaPdf.status, 0, `${ingestaPdf.stdout}${ingestaPdf.stderr}`);

    const lineas = readFileSync(reg, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
    assert.deepEqual(lineas.map((l) => [l.comando, l.exit]), [
      ["ingesta", 0],
      ["categorizar", 0],
      ["reclasificar", 0],
      ["ingesta-pdf", 0],
    ]);
    for (const fila of lineas) {
      assert.deepEqual(Object.keys(fila).sort(), ["acto", "comando", "dispositivo", "entidad", "escrito", "exit", "inicio", "quien", "recursos", "via"]);
      assert.equal(fila.quien, "titular");
      assert.equal(fila.via, "terminal");
      assert.ok(fila.recursos.every((r) => /^[a-f0-9]{64}$/.test(r)), "sólo huellas, nunca rutas");
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("F2 · los modos de sólo lectura de las cuatro puertas no se registran", () => {
  const dir = mkdtempSync(join(tmpdir(), "escritura-real-f2-lectura-"));
  const reg = join(dir, "reg.log");
  const env = { ...process.env, NODE_NO_WARNINGS: "1", FC_REGISTRO_ESCRITURA: reg };
  const ejecutar = (cli, args, opciones = {}) => spawnSync(process.execPath, [join(RAIZ, "scripts", cli), ...args], {
    cwd: RAIZ, encoding: "utf8", env, ...opciones,
  });
  try {
    const db = join(dir, "vacio.sqlite");
    const alta = correr(dir, ["set-tarjeta", "--etiqueta", "sint", "--institucion", "banco-inventado", "--db", db, "--store", join(dir, "sesiones.jsonl")], {
      env: { FC_REGISTRO_ESCRITURA: join(dir, "alta.log") },
    });
    assert.equal(alta.status, 0, `${alta.stdout}${alta.stderr}`);

    const csv = join(RAIZ, "tests", "fixtures", "ingesta", "BANCO-SYNTHETIC_2026-07_estado.csv");
    ejecutar("ingesta.mjs", ["--file", csv, "--institucion", "banco-sintetico", "--periodo", "2026-07", "--db", db, "--reingerir"]);
    ejecutar("categorizar.mjs", ["--db", db, "--dry-run"]);
    ejecutar("reclasificar.mjs", ["--db", db, "--store", join(dir, "sin-overrides.json"), "--estado"]);

    const xhtml = readFileSync(join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-bbva-sintetico.xhtml"), "utf8");
    const pdf = join(dir, "estado.pdf");
    writeFileSync(pdf, pdfDeTexto(parseFixture(xhtml)));
    ejecutar("ingesta-pdf.mjs", ["--file", pdf, "--institucion", "bbva", "--perfil", "bbva", "--periodo", "2026-01", "--dry-run"]);

    assert.equal(existsSync(reg), false, "un modo de lectura dejó renglón en el registro");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("D3-c · marcar-pago y retirar-pago también dejan su renglón", () => {
  const dir = mkdtempSync(join(tmpdir(), "escritura-real-"));
  const reg = join(dir, "reg.log");
  try {
    for (const cmd of ["marcar-pago", "retirar-pago"]) {
      const r = correr(dir, [cmd, "--db", join(dir, "l.sqlite")], { env: { FC_REGISTRO_ESCRITURA: reg } });
      assert.notEqual(r.status, 0);
    }
    const lineas = readFileSync(reg, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
    assert.deepEqual(lineas.map((l) => [l.comando, l.exit]), [
      ["onboarding-mantenimiento marcar-pago", 1], ["onboarding-mantenimiento retirar-pago", 1],
    ]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("D3-a · el formulario SIN banderas le pasa el par completo a sus hijos `set-*`", async () => {
  const dir = mkdtempSync(join(tmpdir(), "escritura-real-"));
  const reg = join(dir, "reg.log");
  const puerto = await puertoDeDescarte();
  const hijo = spawn(process.execPath, [join(RAIZ, "scripts", "onboarding-formulario.mjs"), "--etiqueta", "sint", "--puerto", String(puerto)], {
    cwd: dir, env: { ...process.env, NODE_NO_WARNINGS: "1", FC_REGISTRO_ESCRITURA: reg }, stdio: ["ignore", "pipe", "pipe"],
  });
  let salida = "";
  hijo.stdout.on("data", (t) => { salida += t; });
  hijo.stderr.on("data", (t) => { salida += t; });
  const fin = new Promise((ok) => hijo.on("exit", ok));
  try {
    await new Promise((ok, mal) => {
      const t = setTimeout(() => mal(new Error(`no encendió:\n${salida}`)), 15000);
      hijo.stdout.on("data", () => { if (salida.includes("ENCENDIDO")) { clearTimeout(t); ok(); } });
      hijo.on("exit", () => { clearTimeout(t); mal(new Error(`salió antes de encender:\n${salida}`)); });
    });
    const r = await fetch(`http://127.0.0.1:${puerto}/enviar`, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ "ingreso.modalidad": "observado", "ingreso.monto": "1234.56" }).toString(),
    });
    assert.equal(r.status, 200, salida);
    assert.equal(await fin, 0, salida);
    assert.doesNotMatch(salida, /db-sin-store|store-sin-db/);
    assert.ok(existsSync(join(dir, "data", "onboarding", "sesiones.jsonl")), "el hijo no escribió el store por default");
    const lineas = readFileSync(reg, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
    assert.deepEqual(lineas.map((l) => [l.comando, l.exit]), [["onboarding-mantenimiento set-ingreso", 0]]);
  } finally {
    hijo.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("D3-c · una SIMULACIÓN de quitar-tarjeta no se anota; la confirmada sí", () => {
  const dir = mkdtempSync(join(tmpdir(), "escritura-real-"));
  const reg = join(dir, "reg.log");
  const par = ["--db", join(dir, "l.sqlite"), "--store", join(dir, "s.jsonl")];
  try {
    const alta = correr(dir, ["set-tarjeta", "--etiqueta", "sint", "--institucion", "banco-inventado", ...par], { env: { FC_REGISTRO_ESCRITURA: join(dir, "alta.log") } });
    assert.equal(alta.status, 0, `no dio de alta:\n${alta.stdout}${alta.stderr}`);
    const sim = correr(dir, ["quitar-tarjeta", "--etiqueta", "sint", ...par], { env: { FC_REGISTRO_ESCRITURA: reg } });
    assert.equal(sim.status, 0, `la simulación falló:\n${sim.stdout}${sim.stderr}`);
    assert.ok(!existsSync(reg), "la simulación dejó un renglón de escritura");
    const conf = correr(dir, ["quitar-tarjeta", "--etiqueta", "sint", "--confirmar", ...par], { env: { FC_REGISTRO_ESCRITURA: reg } });
    assert.equal(conf.status, 0, `no quitó:\n${conf.stdout}${conf.stderr}`);
    const lineas = readFileSync(reg, "utf8").split(/\r?\n/).filter(Boolean);
    assert.equal(lineas.length, 1);
    assert.equal(JSON.parse(lineas[0]).comando, "onboarding-mantenimiento quitar-tarjeta");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("D3-a · quitar-tarjeta --confirmar con `--store` solo se NIEGA antes de tocar el ledger por default", () => {
  const dir = mkdtempSync(join(tmpdir(), "escritura-real-"));
  const db = join(dir, "data", "base_datos", "ledger.sqlite");
  const store = join(dir, "s.jsonl");
  try {
    const alta = correr(dir, ["set-tarjeta", "--etiqueta", "sint", "--institucion", "banco-inventado", "--db", db, "--store", store], { env: { FC_REGISTRO_ESCRITURA: join(dir, "alta.log") } });
    assert.equal(alta.status, 0, `no dio de alta:\n${alta.stdout}${alta.stderr}`);
    const antes = { db: readFileSync(db), store: readFileSync(store) };
    const r = correr(dir, ["quitar-tarjeta", "--etiqueta", "sint", "--store", store, "--confirmar"], { env: { FC_REGISTRO_ESCRITURA: join(dir, "reg.log") } });
    assert.notEqual(r.status, 0, "quitó con el par separado");
    assert.match(`${r.stdout}${r.stderr}`, /\[store-sin-db\]/);
    assert.ok(readFileSync(db).equals(antes.db), "la negativa tocó el ledger");
    assert.ok(readFileSync(store).equals(antes.store), "la negativa tocó el store");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── las otras puertas del par ────────────────────────────────────────────────

test("D3-a · onboarding-modelo también niega el par separado", () => {
  const dir = mkdtempSync(join(tmpdir(), "escritura-real-"));
  try {
    const r = spawnSync(process.execPath, [join(RAIZ, "scripts", "onboarding-modelo.mjs"), "--db", join(dir, "l.sqlite")], {
      cwd: dir, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1", FC_REGISTRO_ESCRITURA: join(dir, "reg.log") },
    });
    assert.notEqual(r.status, 0, "materializó con el par separado");
    assert.match(`${r.stdout}${r.stderr}`, /\[db-sin-store\]/);
    sinDefaultsTocados(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("D3-c · bajo `node --test` sin FC_REGISTRO_ESCRITURA el renglón NO cae en el registro del árbol", () => {
  const dir = mkdtempSync(join(tmpdir(), "escritura-real-"));
  const real = join(RAIZ, "data", "invocaciones-escritura.log");
  const antes = existsSync(real) ? statSync(real).size : null;
  try {
    const env = { ...process.env };
    delete env.FC_REGISTRO_ESCRITURA;
    const r = spawnSync(process.execPath, [MANTENIMIENTO, "set-tarjeta", "--etiqueta", "sint", "--institucion", "banco-inventado",
      "--db", join(dir, "l.sqlite"), "--store", join(dir, "s.jsonl")], { cwd: dir, encoding: "utf8", env: { ...env, NODE_NO_WARNINGS: "1" } });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.equal(existsSync(real) ? statSync(real).size : null, antes, "una prueba anotó en el registro real del árbol");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── el atajo que el capitán pega: ops/verificar.sh ───────────────────────────
// Se corre con cwd en un temporal que enlaza `scripts/` del árbol: los defaults del guion y del
// CLI son relativos al cwd, así que ni una regresión del guard puede tocar el `data/` real.
test("D3-a · ops/verificar.sh con UNO solo de FC_DB/FC_STORE sale 2 sin escribir", () => {
  const dir = mkdtempSync(join(tmpdir(), "escritura-real-"));
  try {
    symlinkSync(join(RAIZ, "scripts"), join(dir, "scripts"));
    const db = join(dir, "l.sqlite");
    const store = join(dir, "s.jsonl");
    const reg = { FC_REGISTRO_ESCRITURA: join(dir, "reg.log") };
    const alta = correr(dir, ["set-tarjeta", "--etiqueta", "sint", "--institucion", "banco-inventado",
      "--saldo", "1111.11", "--limite", "500", "--db", db, "--store", store], { env: reg });
    assert.equal(alta.status, 0, `${alta.stdout}${alta.stderr}`);
    const plan = JSON.parse(spawnSync(process.execPath, [join(RAIZ, "scripts", "verificar.mjs"), "listar", "--json", "--db", db],
      { cwd: dir, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } }).stdout).plan;
    const n = plan.huecos.find((h) => h.etiqueta === "sint" && h.campo === "limite").n;
    const storeAntes = readFileSync(store, "utf8");
    const dbAntes = readFileSync(db);
    const correrGuion = (solo) => {
      const env = { ...process.env, NODE_NO_WARNINGS: "1", ...reg, ...solo };
      for (const k of ["FC_DB", "FC_STORE"]) if (!(k in solo)) delete env[k];
      const r = spawnSync("sh", [join(RAIZ, "ops", "verificar.sh"), String(n), "900"], { cwd: dir, encoding: "utf8", input: "1\ns\n", env });
      assert.equal(r.status, 2, `${Object.keys(solo)[0]} solo no se negó:\n${r.stdout}${r.stderr}`);
      assert.match(`${r.stdout}${r.stderr}`, /FC_DB y FC_STORE viajan juntos/);
      assert.equal(readFileSync(store, "utf8"), storeAntes, "escribió el store a pesar de negarse");
    };
    correrGuion({ FC_DB: db });
    assert.ok(readFileSync(db).equals(dbAntes), "escribió la base a pesar de negarse");
    sinDefaultsTocados(dir);
    // Con FC_STORE solo el guion LEE el plan del ledger por default: se siembra una copia ahí, y
    // lo que se afirma es que ni esa copia ni el store por default se tocan.
    const porDefault = join(dir, "data", "base_datos", "ledger.sqlite");
    mkdirSync(dirname(porDefault), { recursive: true });
    copyFileSync(db, porDefault);
    correrGuion({ FC_STORE: store });
    assert.ok(readFileSync(porDefault).equals(dbAntes), "escribió el ledger por default a pesar de negarse");
    assert.ok(!existsSync(join(dir, "data", "onboarding")), "escribió el store por default a pesar de negarse");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
