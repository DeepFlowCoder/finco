// Tests de la APP LOCAL, PR 3 (SPEC-app-local§2, §5, §11 y D9; recibo 0335): aplicar al libro
// (`probar` · `aplicar` con `categorizar` como hijo), lo PENDIENTE DE APLICAR (el registro que deja
// `categorizar --aplicado`), la vivienda por total mensual (declarar · quitar) y las reglas locales
// (ver · crear · quitar), sin abrir un puerto.
//
// LA PRUEBA QUE VALE es la de siempre: DOS GEMELOS sobre el MISMO ledger sintético, uno movido por la
// TERMINAL (el CLI de siempre) y otro por la PANTALLA (los formularios que dibuja la app, enviados como
// los enviaría el navegador). Los BYTES de lo que queda escrito —tus reglas, la capa del libro— son los
// mismos. Además: simular no escribe, un token viejo se niega con 409 y no escribe, lo pendiente se
// dice con una palabra y la vista no juzga ni trae nada de afuera.
//
// Ledgers SINTÉTICOS de descarte (`tests/fixtures/categorizacion/ledgers-sinteticos.mjs`); ningún
// test lee `data/`.
//
// Correr: node --test scripts/lib/app-local-aplicar.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, copyFileSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";

import { validarEstado, VERSION_APP, RUTAS, ESTADOS_DE_APLICADO_APP, ARCHIVOS_APLICADOS_APP, LADOS_DE_REGLA } from "./app-local/contrato.mjs";
import { manejar } from "./app-local/app.mjs";
import { paginaReglas } from "./app-local/pantallas/reglas.mjs";
import { paginaAplicar } from "./app-local/pantallas/aplicar.mjs";
import { paginaVivienda } from "./app-local/pantallas/vivienda.mjs";
import { ESTADOS_DE_APLICADO, ARCHIVOS_APLICADOS, pendienteDeAplicar, registroDeAplicado, erroresDeRegistro } from "./categorizacion-aplicado.mjs";
import { montosDeTexto } from "./acciones/vivienda.mjs";
import { importesDeTexto } from "./acciones/reglas.mjs";
import { argumentosDeCategorizar, simular as simularAplicar, aplicar as aplicarAlLibro } from "./acciones/aplicar.mjs";
import { shaDeArchivo, textoDeJson } from "./acciones/json-privado.mjs";
import { abrirLedgerLectura, openLedger } from "./ledger.mjs";
import { sembrarLedger, lineaHashDe, CENTINELA, DEB, TAR } from "../../tests/fixtures/categorizacion/ledgers-sinteticos.mjs";
import { ETIQUETAS_DE_APP } from "./identidad-instalable.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TAX = join(ROOT, "taxonomy.json");
const HOY = "2026-10-06";
const SHA = (c) => c.repeat(64);

// ─────────────────────────────────────────────────────────────────────────────────────────
// Material: gemelos sobre el MISMO ledger sintético y un navegador de mentira.
// ─────────────────────────────────────────────────────────────────────────────────────────

async function gemelos(tipo) {
  const dir = mkdtempSync(join(tmpdir(), "app-p3-"));
  const semilla = join(dir, "semilla.sqlite");
  await sembrarLedger(tipo, semilla, { raiz: ROOT });
  const lado = (nombre) => {
    const d = join(dir, nombre);
    mkdirSync(d);
    copyFileSync(semilla, join(d, "l.sqlite"));
    return { dir: d, db: join(d, "l.sqlite"), local: join(d, "local.json"), store: join(d, "recl.json"), sesion: join(d, "ses.json"), aplicado: join(d, "aplicado.json") };
  };
  return { dir, cli: lado("cli"), app: lado("app") };
}

const ctxDe = (r) => ({
  rutas: { db: r.db, local: r.local, store: r.store, sesion: r.sesion, taxonomia: r.taxonomia ?? TAX, aplicado: r.aplicado },
  hoy: HOY, apagar: () => {},
});
const pedir = (r, metodo, ruta, { consulta = {}, cuerpo = {} } = {}) => manejar({ metodo, ruta, consulta, cuerpo, ctx: ctxDe(r) });

const DESESCAPES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const desescapar = (s) => String(s).replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESCAPES[m]);

/** Los formularios POST de una página: acción, campos ocultos y botones. */
function formularios(html) {
  return [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({
    action, dentro,
    ocultos: Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)])),
  }));
}
const formDe = (html, action, pred = () => true) => formularios(html).find((f) => f.action === action && pred(f));
const enviar = (r, form, extra = {}) => pedir(r, "POST", form.action, { cuerpo: { ...form.ocultos, ...extra } });

const bytes = (ruta) => (existsSync(ruta) ? readFileSync(ruta, "utf8") : null);
const salida = (x) => `${x.stdout}${x.stderr}`;
const node = (args, opts = {}) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", ...opts });

function huellaDelArbol(dir) {
  const h = createHash("sha256");
  const recorrer = (d) => {
    for (const n of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(d, n.name);
      if (n.isDirectory()) recorrer(p);
      else { h.update(p); h.update(readFileSync(p)); }
    }
  };
  recorrer(dir);
  return h.digest("hex");
}

/** La capa `categorizacion` del libro, fila por fila (lo que `aplicar` escribe). */
function capa(db) {
  const d = abrirLedgerLectura(db);
  try {
    return d.prepare("SELECT t.linea_hash, c.categoria, c.regla FROM categorizacion c JOIN transaccion t ON t.id = c.transaccion_id ORDER BY t.linea_hash").all()
      .map((r) => `${r.linea_hash}|${r.categoria}|${r.regla}`).join("\n");
  } finally { d.close(); }
}

const SIN_JS = [/<script/i, /<link/i, /\bsrc=/i, /url\(/i, /:\/\//, /\son[a-z]+=/i];

// ─────────────────────────────────────────────────────────────────────────────────────────
// 1 · LO PENDIENTE DE APLICAR (D9): puro, y con el vocabulario del contrato
// ─────────────────────────────────────────────────────────────────────────────────────────

test("§D9-1 · lo pendiente: al día, pendiente (y QUÉ cambió), sin registro e ilegible — nunca «al día» sin registro", () => {
  const shas = { local: SHA("a"), store: null, taxonomia: SHA("c") };
  const r = registroDeAplicado(shas, "2026-10-06T18:00:00.000Z");
  assert.deepEqual(erroresDeRegistro(r), []);
  assert.deepEqual(pendienteDeAplicar({ existe: true, ok: true, valor: r }, shas), { estado: "al-dia", cambiaron: [], aplicado_en: "2026-10-06T18:00:00.000Z" });
  assert.deepEqual(pendienteDeAplicar({ existe: true, ok: true, valor: r }, { ...shas, local: SHA("b"), store: SHA("d") }).cambiaron, ["local", "store"],
    "un archivo que nace (store null → sha) también es un cambio");
  assert.equal(pendienteDeAplicar({ existe: false }, shas).estado, "sin-registro");
  assert.equal(pendienteDeAplicar(null, shas).estado, "sin-registro", "sin saber dónde está el registro no se afirma nada");
  assert.equal(pendienteDeAplicar({ existe: true, ok: false }, shas).estado, "registro-invalido");
  assert.equal(pendienteDeAplicar({ existe: true, ok: true, valor: { ...r, shas: { local: "corto" } } }, shas).estado, "registro-invalido");
  assert.equal(pendienteDeAplicar({ existe: true, ok: true, valor: { ...r, aplicado_en: "2026-10-06" } }, shas).estado, "registro-invalido", "la marca es UTC con su Z, no un día");
  // El contrato repite los vocabularios (no importa nada): tienen que ser los mismos.
  assert.deepEqual([...ESTADOS_DE_APLICADO_APP], [...ESTADOS_DE_APLICADO]);
  assert.deepEqual([...ARCHIVOS_APLICADOS_APP], [...ARCHIVOS_APLICADOS]);
  assert.deepEqual([...LADOS_DE_REGLA].sort(), ["abono", "ambos", "cargo"]);
});

test("§D9-2 · `categorizar --aplicado` registra la huella de los bytes que LEYÓ (0600), sólo al escribir; con --dry-run se niega", async () => {
  const { dir, app } = await gemelos("grupos");
  try {
    writeFileSync(app.local, textoDeJson({ version: 1, reglas: [{ texto: "zorvex", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR], declarada_en: HOY }] }));
    const seco = node(["scripts/categorizar.mjs", "--db", app.db, "--local", app.local, "--reclasificaciones", app.store, "--aplicado", app.aplicado, "--dry-run", "--json"]);
    assert.equal(seco.status, 2);
    assert.equal(JSON.parse(seco.stdout.trim()).motivo, "aplicado-sin-escritura");
    assert.equal(existsSync(app.aplicado), false);
    const sinBandera = node(["scripts/categorizar.mjs", "--db", app.db, "--local", app.local, "--reclasificaciones", app.store, "--json"]);
    assert.equal(sinBandera.status, 0, salida(sinBandera));
    assert.equal(JSON.parse(sinBandera.stdout.trim()).registro_aplicado, false, "sin la bandera no se registra nada");
    const r = node(["scripts/categorizar.mjs", "--db", app.db, "--local", app.local, "--reclasificaciones", app.store, "--aplicado", app.aplicado, "--json"]);
    assert.equal(r.status, 0, salida(r));
    assert.equal(JSON.parse(r.stdout.trim()).registro_aplicado, true);
    assert.equal(statSync(app.aplicado).mode & 0o777, 0o600);
    const reg = JSON.parse(readFileSync(app.aplicado, "utf8"));
    assert.deepEqual(erroresDeRegistro(reg), []);
    assert.deepEqual(reg.shas, { local: shaDeArchivo(app.local), store: null, taxonomia: shaDeArchivo(TAX) });
    // Y el registro no lleva nada del capitán: huellas y una marca de tiempo.
    assert.deepEqual(Object.keys(reg).sort(), ["aplicado_en", "shas", "version"]);
    assert.doesNotMatch(readFileSync(app.aplicado, "utf8"), /zorvex|compras/i);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§D9-3 · el hijo de la app recibe `--aplicado` sólo cuando escribe (el dry-run no tiene nada que registrar)", () => {
  const rutas = { db: "l.sqlite", local: "l.json", store: "r.json", taxonomy: "t.json", aplicado: "a.json" };
  assert.ok(argumentosDeCategorizar(rutas).includes("--aplicado"));
  assert.ok(!argumentosDeCategorizar(rutas, { dryRun: true }).includes("--aplicado"));
  assert.ok(!argumentosDeCategorizar({ ...rutas, aplicado: null }).includes("--aplicado"));
});

test("§D9-4 · la terminal (`ops/categorias.sh`) registra al aplicar, no al probar, con la huella de TU store: la app lo lee «al día»", async () => {
  const { dir, cli } = await gemelos("grupos");
  try {
    writeFileSync(cli.local, textoDeJson({ version: 1, reglas: [{ texto: "zorvex", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR], declarada_en: HOY }] }));
    writeFileSync(cli.store, textoDeJson({ version: 1, overrides: [] }));
    const env = { ...process.env, FC_DB: cli.db, FC_LOCAL: cli.local, FC_STORE: cli.store, FC_SESION: cli.sesion, FC_APLICADO: cli.aplicado };
    const ops = (sub) => spawnSync("bash", [join(ROOT, "ops", "categorias.sh"), sub], { cwd: ROOT, encoding: "utf8", env });
    const p = ops("probar");
    assert.equal(p.status, 0, salida(p));
    assert.equal(existsSync(cli.aplicado), false, "probar registró algo");
    const a = ops("aplicar");
    assert.equal(a.status, 0, salida(a));
    assert.deepEqual(JSON.parse(readFileSync(cli.aplicado, "utf8")).shas,
      { local: shaDeArchivo(cli.local), store: shaDeArchivo(cli.store), taxonomia: shaDeArchivo(TAX) });
    assert.match(pedir(cli, "GET", RUTAS.aplicar).cuerpo, /Al día: tu libro ya usa tus reglas/, "lo que la terminal aplicó, la pantalla lo lee al día");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§D9-5 · un libro sin movimientos también se aplica y se registra (y el acuse lo dice); en seco no", () => {
  const dir = mkdtempSync(join(tmpdir(), "app-p3-vacio-"));
  try {
    const r = { db: join(dir, "l.sqlite"), local: join(dir, "local.json"), store: join(dir, "recl.json"), aplicado: join(dir, "aplicado.json") };
    const base = ["scripts/categorizar.mjs", "--db", r.db, "--local", r.local, "--reclasificaciones", r.store, "--json"];
    const hecho = node([...base, "--aplicado", r.aplicado]);
    assert.equal(hecho.status, 0, salida(hecho));
    const acuse = JSON.parse(hecho.stdout.trim());
    assert.equal(acuse.vacio, true);
    assert.equal(acuse.registro_aplicado, true);
    assert.deepEqual(JSON.parse(readFileSync(r.aplicado, "utf8")).shas, { local: null, store: null, taxonomia: shaDeArchivo(TAX) });
    rmSync(r.aplicado);
    const seco = node([...base, "--dry-run"]);
    assert.equal(seco.status, 0, salida(seco));
    assert.equal(JSON.parse(seco.stdout.trim()).registro_aplicado, false);
    assert.equal(existsSync(r.aplicado), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// 2 · LO TECLEADO se lee UNA vez: la terminal y la pantalla convierten igual
// ─────────────────────────────────────────────────────────────────────────────────────────

test("§TECLEADO · total, tolerancia e importes: el «$» y las comas se aceptan; lo que no es un monto se niega nombrado", () => {
  assert.deepEqual(montosDeTexto("$9,000", ""), { ok: true, total_centavos: 900000, tolerancia_centavos: 5000 });
  assert.deepEqual(montosDeTexto(" 9000.5 ", "0"), { ok: true, total_centavos: 900050, tolerancia_centavos: 0 });
  assert.equal(montosDeTexto("0", "").motivo, "total-invalido");
  assert.equal(montosDeTexto("nueve mil", "").motivo, "total-invalido");
  assert.equal(montosDeTexto("9000", "-1").motivo, "tolerancia-invalida");
  assert.deepEqual(importesDeTexto([]), { ok: true, importes: undefined });
  assert.deepEqual(importesDeTexto(["400", "$400.00", "1,234.50"]), { ok: true, importes: [40000, 123450] }, "los repetidos cuentan una vez");
  assert.equal(importesDeTexto(["400", "-1"]).motivo, "importe-invalido");
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// 3 · P5 · LAS REGLAS: la pantalla deja los MISMOS bytes que la terminal
// ─────────────────────────────────────────────────────────────────────────────────────────

test("§ID-REGLA · crear dos reglas (carpetas elegidas con importes · tus cuentas de débito) y quitar una: los MISMOS bytes que la terminal", async () => {
  const { dir, cli, app } = await gemelos("grupos");
  try {
    const base = ["scripts/categorizacion-local.mjs", "agregar", "--db", cli.db, "--local", cli.local, "--hoy", HOY];
    let t = node([...base, "--texto", "zorvex", "--categoria", "gasto.compras", "--lado", "cargo", "--institucion", TAR, "--importe", "400", "--importe", "$10.00", "--nota", "sintetica", "--confirmar"]);
    assert.equal(t.status, 0, salida(t));
    t = node([...base, "--texto", "zzqenvio", "--categoria", "gasto.compras", "--lado", "cargo", "--debito", "--confirmar"]);
    assert.equal(t.status, 0, salida(t));
    t = node(["scripts/categorizacion-local.mjs", "quitar", "--n", "1", "--db", cli.db, "--local", cli.local, "--confirmar"]);
    assert.equal(t.status, 0, salida(t));

    const antes = huellaDelArbol(app.dir);
    const vista = pedir(app, "GET", RUTAS.reglas);
    assert.equal(vista.codigo, 200);
    const nueva = formDe(vista.cuerpo, RUTAS.reglasSimular);
    // Lo que el navegador manda: los campos, el radio y las casillas marcadas.
    const sim = enviar(app, nueva, { texto: "zorvex", categoria: "gasto.compras", lado: "cargo", carpetas: "elegir", [`i.${TAR}`]: "1", importes: "400\n$10.00\n", nota: "sintetica" });
    assert.equal(sim.codigo, 200, sim.cuerpo);
    assert.match(sim.cuerpo, /capturaría <b>2<\/b> movimiento\(s\); hoy están en: <span title="sin-categoria">Sin categoría<\/span> \(2\)/, "la simulación dice cuánto captura y de dónde");
    assert.equal(huellaDelArbol(app.dir), antes, "simular escribió algo");
    const g1 = enviar(app, formDe(sim.cuerpo, RUTAS.reglasGuardar));
    assert.equal(g1.codigo, 200, g1.cuerpo);
    assert.match(g1.cuerpo, /✓ Guardaste tu regla #1/);
    const sim2 = enviar(app, formDe(g1.cuerpo, RUTAS.reglasSimular), { texto: "zzqenvio", categoria: "gasto.compras", lado: "cargo", carpetas: "debito" });
    assert.equal(sim2.codigo, 200, sim2.cuerpo);
    const g2 = enviar(app, formDe(sim2.cuerpo, RUTAS.reglasGuardar));
    assert.equal(g2.codigo, 200);
    const q = enviar(app, formDe(g2.cuerpo, RUTAS.reglasQuitarSimular, (f) => f.ocultos.n === "1"));
    assert.equal(q.codigo, 200);
    const qg = enviar(app, formDe(q.cuerpo, RUTAS.reglasQuitarGuardar));
    assert.equal(qg.codigo, 200, qg.cuerpo);
    assert.equal(bytes(app.local), bytes(cli.local), "la pantalla no dejó el MISMO archivo de reglas que la terminal");
    assert.match(qg.cuerpo, /texto: «zzqenvio»/, "la regla que queda se ve con su texto");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§REGLAS-NIEGA · lo que no entra se dice con su glosa y no escribe; un token viejo es 409; quitar un número que ya no está, también", async () => {
  const { dir, app } = await gemelos("grupos");
  try {
    const vista = pedir(app, "GET", RUTAS.reglas);
    const f = formDe(vista.cuerpo, RUTAS.reglasSimular);
    const malo = enviar(app, f, { texto: "zo", categoria: "", lado: "", carpetas: "debito" });
    assert.equal(malo.codigo, 400);
    assert.match(malo.cuerpo, /data-hueco="regla-invalida"/);
    assert.match(malo.cuerpo, /<li title="texto-corto">✗ el texto es muy corto/, "cada motivo del juez con su glosa");
    assert.deepEqual(formularios(malo.cuerpo).filter((x) => x.action === RUTAS.reglasGuardar), [], "sin simulación que entra no hay botón de guardar");
    const imp = enviar(app, f, { texto: "zorvex", categoria: "gasto.compras", lado: "cargo", carpetas: "debito", importes: "mil" });
    assert.equal(imp.codigo, 400);
    assert.match(imp.cuerpo, /data-hueco="importe-invalido"/);
    assert.match(enviar(app, f, { texto: "zorvex", categoria: "gasto.compras", lado: "cargo", carpetas: "elegir" }).cuerpo, /data-hueco="sin-carpetas"/);
    assert.equal(existsSync(app.local), false);

    // El token viejo: se simula, alguien escribe el archivo debajo, y guardar se niega sin escribir.
    const sim = enviar(app, f, { texto: "zorvex", categoria: "gasto.compras", lado: "cargo", carpetas: "debito" });
    const guardar = formDe(sim.cuerpo, RUTAS.reglasGuardar);
    writeFileSync(app.local, textoDeJson({ version: 1, reglas: [{ texto: "lunaria", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR], declarada_en: HOY }] }));
    const debajo = bytes(app.local);
    const viejo = enviar(app, guardar);
    assert.equal(viejo.codigo, 409);
    assert.match(viejo.cuerpo, /data-hueco="simulacion-caducada"/);
    assert.equal(bytes(app.local), debajo);
    const fuera = pedir(app, "POST", RUTAS.reglasQuitarSimular, { cuerpo: { n: "7" } });
    assert.equal(fuera.codigo, 409);
    assert.match(fuera.cuerpo, /data-hueco="regla-fuera-de-rango"/);
    assert.equal(pedir(app, "POST", RUTAS.reglasQuitarSimular, { cuerpo: { n: "1x" } }).codigo, 400);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// 4 · P3 · LA VIVIENDA: declarar y quitar, los MISMOS bytes que la terminal
// ─────────────────────────────────────────────────────────────────────────────────────────

test("§ID-VIV · declarar la vivienda (total por POST) y quitarla: los MISMOS bytes que la terminal; simular no escribe", async () => {
  const { dir, cli, app } = await gemelos("vivienda");
  try {
    const t = node(["scripts/categorizacion-local.mjs", "vivienda", "--db", cli.db, "--local", cli.local, "--hoy", HOY, "--debito", "--confirmar"], { input: "9000\n100\n" });
    assert.equal(t.status, 0, salida(t));

    const vista = pedir(app, "GET", RUTAS.vivienda);
    assert.equal(vista.codigo, 200);
    assert.match(vista.cuerpo, /Todavía no hay una regla de vivienda/);
    const antes = huellaDelArbol(app.dir);
    const sim = enviar(app, formDe(vista.cuerpo, RUTAS.viviendaDeclararSimular), { total: "9000", tolerancia: "100", carpetas: "debito" });
    assert.equal(sim.codigo, 200, sim.cuerpo);
    assert.equal(huellaDelArbol(app.dir), antes, "simular escribió algo");
    assert.match(sim.cuerpo, /<b>1<\/b> mes\(es\) resuelto\(s\) · <b>1<\/b> ambiguo\(s\)/, "la simulación mes por mes");
    assert.match(sim.cuerpo, /con el MISMO total y otra tolerancia/);
    // El total no viaja en ninguna URL: ni en un enlace ni en la acción de un formulario.
    assert.doesNotMatch(sim.cuerpo, /href="[^"]*9000|action="[^"]*9000/);
    const g = enviar(app, formDe(sim.cuerpo, RUTAS.viviendaDeclararGuardar));
    assert.equal(g.codigo, 200, g.cuerpo);
    assert.equal(bytes(app.local), bytes(cli.local), "la pantalla no dejó la MISMA regla que la terminal");
    assert.match(g.cuerpo, /total al mes <b>\$9,000\.00<\/b> ± \$100\.00/, "la regla que hay, con su total (D2)");
    assert.match(g.cuerpo, /href="\/vivienda\?mes=2026-02"/, "el mes ambiguo se ofrece para resolver");

    const tq = node(["scripts/categorizacion-local.mjs", "quitar", "--vivienda", "--db", cli.db, "--local", cli.local, "--confirmar"]);
    assert.equal(tq.status, 0, salida(tq));
    const q = enviar(app, formDe(g.cuerpo, RUTAS.viviendaQuitarSimular));
    assert.equal(q.codigo, 200);
    const qg = enviar(app, formDe(q.cuerpo, RUTAS.viviendaQuitarGuardar));
    assert.equal(qg.codigo, 200, qg.cuerpo);
    assert.equal(bytes(app.local), bytes(cli.local), "quitar por la pantalla no deja lo que deja la terminal");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§VIV-NIEGA · un total que no es un monto, una regla que el juez niega y un token viejo: nombrados, y nada escrito", async () => {
  const { dir, app } = await gemelos("vivienda");
  try {
    const f = formDe(pedir(app, "GET", RUTAS.vivienda).cuerpo, RUTAS.viviendaDeclararSimular);
    const total = enviar(app, f, { total: "nueve mil", carpetas: "debito" });
    assert.equal(total.codigo, 400);
    assert.match(total.cuerpo, /data-hueco="total-invalido"/);
    assert.match(total.cuerpo, /value="nueve mil"/, "lo tecleado vuelve tal cual");
    const juez = enviar(app, f, { total: "9000", tolerancia: "9000", carpetas: "debito" });
    assert.equal(juez.codigo, 400);
    assert.match(juez.cuerpo, /<li title="tolerancia-mayor-que-el-total">✗ la tolerancia no puede ser igual o mayor que el total<\/li>/);
    assert.equal(existsSync(app.local), false);
    const sim = enviar(app, f, { total: "9000", tolerancia: "100", carpetas: "debito" });
    const guardar = formDe(sim.cuerpo, RUTAS.viviendaDeclararGuardar);
    writeFileSync(app.local, textoDeJson({ version: 1, reglas: [] }));
    const viejo = enviar(app, guardar);
    assert.equal(viejo.codigo, 409);
    assert.match(viejo.cuerpo, /data-hueco="simulacion-caducada"/);
    assert.equal(bytes(app.local), textoDeJson({ version: 1, reglas: [] }));
    // Sin regla, un mes no se resuelve: se dice en la página de la regla.
    const mes = pedir(app, "GET", RUTAS.vivienda, { consulta: { mes: "2026-02" } });
    assert.equal(mes.codigo, 409);
    assert.match(mes.cuerpo, /data-hueco="sin-vivienda"/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// 5 · APLICAR AL LIBRO: la MISMA capa que la terminal, y lo pendiente se vuelve «al día»
// ─────────────────────────────────────────────────────────────────────────────────────────

test("§ID-APLICAR · probar no escribe; aplicar deja la MISMA capa que `categorizar` y el MISMO registro; lo pendiente pasa a «al día» y vuelve a «pendiente» con una regla nueva", async () => {
  const { dir, cli, app } = await gemelos("grupos");
  try {
    const regla = textoDeJson({ version: 1, reglas: [{ texto: "zorvex", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR], declarada_en: HOY }] });
    for (const r of [cli, app]) writeFileSync(r.local, regla);
    const t = node(["scripts/categorizar.mjs", "--db", cli.db, "--local", cli.local, "--reclasificaciones", cli.store, "--aplicado", cli.aplicado]);
    assert.equal(t.status, 0, salida(t));

    const ordenar = pedir(app, "GET", RUTAS.ordenarCompras);
    assert.match(ordenar.cuerpo, /href="\/aplicar"/, "PP2: Aplicar se encuentra dentro de Tu gasto");
    const vista = pedir(app, "GET", RUTAS.aplicar);
    assert.equal(vista.codigo, 200);
    assert.match(vista.cuerpo, /data-pendiente="sin-registro"/);
    assert.deepEqual(formularios(vista.cuerpo).filter((f) => f.action === RUTAS.aplicarGuardar), [], "sin probar no hay botón de aplicar");

    const antes = huellaDelArbol(app.dir);
    const prueba = await enviar(app, formDe(vista.cuerpo, RUTAS.aplicarSimular));
    assert.equal(prueba.codigo, 200, prueba.cuerpo);
    assert.equal(huellaDelArbol(app.dir), antes, "probar escribió algo");
    assert.match(prueba.cuerpo, /Así quedaría tu libro/);
    const hecho = await enviar(app, formDe(prueba.cuerpo, RUTAS.aplicarGuardar));
    assert.equal(hecho.codigo, 200, hecho.cuerpo);
    assert.match(hecho.cuerpo, /✓ Aplicado al libro: \d+ de \d+ movimientos con categoría/);
    assert.match(hecho.cuerpo, /data-pendiente|<div class="acuse" role="status">Al día/);
    assert.match(hecho.cuerpo, /Al día: tu libro ya usa tus reglas/);
    assert.equal(capa(app.db), capa(cli.db), "la capa del libro escrita por la pantalla no es la de la terminal");
    assert.ok(capa(app.db).includes("|gasto.compras|"), "no es vacuamente cierto: la capa lleva la regla");
    const reg = (r) => JSON.parse(readFileSync(r.aplicado, "utf8")).shas;
    assert.deepEqual(reg(app), reg(cli), "el registro de lo aplicado no es el mismo");
    assert.match(pedir(app, "GET", RUTAS.aplicar).cuerpo, /Al día: tu libro ya usa tus reglas/);

    // Una regla nueva guardada por la pantalla vuelve a dejar algo pendiente, y lo dice: tus reglas.
    const f = formDe(pedir(app, "GET", RUTAS.reglas).cuerpo, RUTAS.reglasSimular);
    const sim = enviar(app, f, { texto: "lunaria", categoria: "gasto.compras", lado: "cargo", carpetas: "elegir", [`i.${TAR}`]: "1" });
    assert.equal(enviar(app, formDe(sim.cuerpo, RUTAS.reglasGuardar)).codigo, 200);
    const pend = pedir(app, "GET", RUTAS.aplicar);
    assert.match(pend.cuerpo, /data-pendiente="pendiente"[^>]*>[\s\S]*?cambiaron desde la última vez[\s\S]*?tus reglas/);
    assert.match(pend.cuerpo, /cambiaron desde la última vez \(la última vez: [^)]*\): tus reglas\./, "sólo cambiaron tus reglas");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§APLICAR-NIEGA · lo que cambió entre probar y aplicar se niega (409) y el libro queda igual; un rechazo del hijo se dice", async () => {
  const { dir, app } = await gemelos("grupos");
  try {
    const prueba = await enviar(app, formDe(pedir(app, "GET", RUTAS.aplicar).cuerpo, RUTAS.aplicarSimular));
    const aplicar = formDe(prueba.cuerpo, RUTAS.aplicarGuardar);
    assert.ok(aplicar, prueba.cuerpo);
    writeFileSync(app.local, textoDeJson({ version: 1, reglas: [{ texto: "zorvex", categoria: "gasto.compras", lado: "cargo", instituciones: [TAR], declarada_en: HOY }] }));
    const db = readFileSync(app.db);
    const viejo = await enviar(app, aplicar);
    assert.equal(viejo.codigo, 409);
    assert.match(viejo.cuerpo, /data-hueco="simulacion-caducada"/);
    assert.ok(readFileSync(app.db).equals(db), "el libro cambió con un token viejo");
    assert.equal(existsSync(app.aplicado), false);
    // Un token que no es de ninguna prueba, igual.
    assert.equal((await pedir(app, "POST", RUTAS.aplicarGuardar, { cuerpo: { token: SHA("e") } })).codigo, 409);
    assert.equal((await pedir(app, "POST", RUTAS.aplicarGuardar, { cuerpo: {} })).codigo, 400);
    // El hijo que se niega (un override a una categoría que no existe): su motivo, al lado de «categorizar se negó».
    const hash = await lineaHashDe(app.db, "LUNARIA", { raiz: ROOT });
    writeFileSync(app.store, textoDeJson({ version: 1, overrides: [{ linea_hash: hash, categoria: "gasto.inventada", fecha: HOY }] }));
    const negada = await pedir(app, "POST", RUTAS.aplicarSimular);
    assert.equal(negada.codigo, 409);
    assert.match(negada.cuerpo, /data-hueco="categorizar-rechazo"[\s\S]*?override-a-categoria-inexistente/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§APLICAR-INSUMOS · la taxonomía o el ledger que cambian debajo (con los MISMOS conteos) caducan la prueba: por la pantalla y en la última medida", async () => {
  const CAMBIOS = {
    taxonomia: (r) => writeFileSync(r.taxonomia, `${readFileSync(r.taxonomia, "utf8")}\n`),
    ledger: (r) => { const d = openLedger(r.db); try { d.exec("CREATE TABLE sonda_p3 (x)"); } finally { d.close(); } },
  };
  for (const [nombre, cambiar] of Object.entries(CAMBIOS)) {
    const { dir, app } = await gemelos("grupos");
    try {
      app.taxonomia = join(app.dir, "taxonomy.json");
      copyFileSync(TAX, app.taxonomia);
      const rutas = { db: app.db, local: app.local, store: app.store, taxonomy: app.taxonomia, aplicado: app.aplicado };
      const prueba = await enviar(app, formDe(pedir(app, "GET", RUTAS.aplicar).cuerpo, RUTAS.aplicarSimular));
      const guardar = formDe(prueba.cuerpo, RUTAS.aplicarGuardar);
      assert.ok(guardar, prueba.cuerpo);
      const plan = await simularAplicar(rutas);
      assert.equal(plan.ok, true, JSON.stringify(plan));
      cambiar(app);
      const otra = await simularAplicar(rutas);
      assert.deepEqual(otra.acuse, plan.acuse, `${nombre}: el cambio no es vacuamente detectable por los conteos`);
      const capaAntes = capa(app.db);
      assert.equal((await aplicarAlLibro(plan, { token: plan.token })).motivo, "simulacion-caducada", `${nombre}: la última medida no lo vio`);
      const viejo = await enviar(app, guardar);
      assert.equal(viejo.codigo, 409, `${nombre}: la pantalla aplicó una prueba vieja`);
      assert.match(viejo.cuerpo, /data-hueco="simulacion-caducada"/);
      assert.equal(capa(app.db), capaAntes, `${nombre}: el libro cambió`);
      assert.equal(existsSync(app.aplicado), false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

test("§VISTA-P3-SIN-DISCO · las tres pantallas dibujan bajo el modelo de permisos: sin leer fuera de `scripts/lib`, sin escribir, sin red ni hijos", () => {
  const LIB = join(ROOT, "scripts", "lib");
  const codigo = `
    const [reglas, aplicar, vivienda] = JSON.parse(process.argv[1]);
    const r = await import(${JSON.stringify(new URL("./app-local/pantallas/reglas.mjs", import.meta.url).href)});
    const a = await import(${JSON.stringify(new URL("./app-local/pantallas/aplicar.mjs", import.meta.url).href)});
    const v = await import(${JSON.stringify(new URL("./app-local/pantallas/vivienda.mjs", import.meta.url).href)});
    const p = process.permission;
    if (p.has("fs.write") || p.has("net") || p.has("child")) throw new Error("permisos de más");
    console.log(JSON.stringify([r.paginaReglas(reglas), a.paginaAplicar(aplicar), v.paginaVivienda(vivienda)]));`;
  const estados = [REGLAS(), APLICAR(), VIVIENDA()];
  const r = spawnSync(process.execPath, ["--permission", `--allow-fs-read=${LIB}`, "--input-type=module", "-e", codigo, JSON.stringify(estados)], { cwd: ROOT, encoding: "utf8" });
  assert.equal(r.status, 0, salida(r));
  assert.deepEqual(JSON.parse(r.stdout), [paginaReglas(estados[0]), paginaAplicar(estados[1]), paginaVivienda(estados[2])],
    "bajo permisos dibujan lo mismo que sin ellos");
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// 6 · LA VISTA: sin nada de afuera, sin sugerir, y el contrato fail-closed
// ─────────────────────────────────────────────────────────────────────────────────────────

const CARPETAS = [{ institucion: DEB, debito: true }, { institucion: TAR, debito: false }];
const REGLAS = (extra = {}) => ({
  version: VERSION_APP, pagina: "reglas", huecos: [], acuse: null,
  reglas: [{ n: 1, texto: `PAGO ${CENTINELA}`, categoria: "gasto.vivienda", lado: "cargo", instituciones: [DEB], importes: 1, nota: null, declarada_en: HOY, capturas: 0 }],
  vivienda: { declarada: false }, categorias: ["gasto.compras", "gasto.vivienda"], carpetas: CARPETAS,
  simulacion: null, quitar: null, tecleado: null, ...extra,
});
const APLICAR = (extra = {}) => ({ version: VERSION_APP, pagina: "aplicar", huecos: [], acuse: null, aplicado: { estado: "pendiente", cambiaron: ["store"], aplicado_en: "2026-10-06T18:00:00.000Z", aplicado_el: "2026-10-06 12:00" }, simulacion: null, ...extra });
const VIVIENDA = (extra = {}) => ({ version: VERSION_APP, pagina: "vivienda", huecos: [], acuse: null, mes: null, meses: [], regla: null, carpetas: CARPETAS, declarar: null, quitar: null, tecleado: null, ...extra });

test("§VISTA-P3 · las tres pantallas: sin script ni nada de afuera; la regla nueva arranca sin categoría ni lado elegidos; lo pendiente y la regla que no captura se DICEN", () => {
  for (const html of [paginaReglas(REGLAS()), paginaAplicar(APLICAR()), paginaVivienda(VIVIENDA())]) {
    for (const p of SIN_JS) assert.doesNotMatch(html.replace(ETIQUETAS_DE_APP, ""), p);
    assert.match(html, /<meta name="referrer" content="same-origin">/);
    assert.doesNotMatch(html, /(?<!\p{L})(elegí|tocá|podés|escribí|declaralá|probá|mirá)(?!\p{L})/u, "la voz es «tú»");
  }
  const reglas = paginaReglas(REGLAS());
  const nueva = formDe(reglas, RUTAS.reglasSimular).dentro;
  assert.doesNotMatch(nueva.slice(0, nueva.indexOf("¿en qué carpetas?")), /checked|selected/, "el sistema no elige la categoría ni el lado");
  assert.match(nueva, /<option value="">— elige —<\/option>/);
  assert.match(reglas, /⚠ no captura nada/);
  assert.match(reglas, /texto: «PAGO PERSONA CENTINELA QZX»/, "el texto de la regla es de la pantalla del capitán");
  const aplicar = paginaAplicar(APLICAR());
  assert.match(aplicar, /⚠ pendiente de aplicar<\/span> — cambiaron desde la última vez \(la última vez: 6 oct 2026, 12:00\): tus correcciones\./);
  assert.doesNotMatch(aplicar, /18:00/, "la hora que se le muestra es la LOCAL");
  assert.deepEqual(formularios(aplicar).map((f) => f.action), [RUTAS.apagar, RUTAS.aplicarSimular], "sin prueba, sólo probar (y apagar)");
});

test("§CONTRATO-P3 · reglas, aplicar y vivienda son FAIL-CLOSED: capturas, lo pendiente, el acuse y el token", () => {
  assert.deepEqual(validarEstado(REGLAS()), []);
  assert.deepEqual(validarEstado(APLICAR()), []);
  assert.deepEqual(validarEstado(VIVIENDA()), []);
  assert.ok(validarEstado(REGLAS({ reglas: [{ ...REGLAS().reglas[0], capturas: -1 }] })).some((e) => e.includes("capturas")));
  assert.ok(validarEstado(REGLAS({ reglas: [{ ...REGLAS().reglas[0], n: 2 }] })).some((e) => e.includes("numero")));
  assert.deepEqual(validarEstado(REGLAS({ reglas: [{ ...REGLAS().reglas[0], capturas: null }] })), [], "sin ledger, capturas es null (no se midió), jamás un cero");
  assert.ok(validarEstado(REGLAS({ simulacion: { ok: true, token: "x", numero: 2, entrada: {} } })).some((e) => e.includes("sin-token")));
  assert.ok(validarEstado(REGLAS({ quitar: { ok: false, huecos: [] } })).some((e) => e.includes("rechazo-sin-huecos")));
  assert.ok(validarEstado(APLICAR({ aplicado: { estado: "pendiente", cambiaron: [] } })).some((e) => e.includes("pendiente-sin-que-cambio")));
  assert.ok(validarEstado(APLICAR({ aplicado: { estado: "quizas", cambiaron: [] } })).some((e) => e.includes("aplicado-estado-desconocido")));
  assert.ok(validarEstado(APLICAR({ simulacion: { ok: true, token: SHA("1"), acuse: { total: 3 } } })).some((e) => e.includes("acuse-sin-forma")));
  assert.ok(validarEstado(VIVIENDA({ carpetas: [{ institucion: DEB }] })).some((e) => e.includes("carpetas-sin-forma")));
  assert.ok(validarEstado(VIVIENDA({ declarar: { ok: true, token: SHA("2") } })).some((e) => e.includes("sin-entrada")));
  const { aplicado, ...portadaSin } = { version: VERSION_APP, pagina: "portada", huecos: [], aplicado: { estado: "al-dia", cambiaron: [] } };
  assert.ok(aplicado);
  assert.ok(validarEstado(portadaSin).some((e) => e.includes("aplicado-sin-forma")), "la portada sin lo pendiente no se dibuja");
});
