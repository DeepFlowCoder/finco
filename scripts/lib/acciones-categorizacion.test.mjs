// Tests de la CAPA DE ACCIONES de la categorización (SPEC-app-local§2 y §3, PR 1).
//
// La prueba que vale para cada acción es la de «Los Huecos» (`huecos-app.test.mjs`): DOS GEMELOS
// sobre el MISMO ledger sintético, uno movido por la TERMINAL (el CLI alimentado por tubería, como
// lo contesta el capitán) y otro por la ACCIÓN llamada directo (como la llamará la pantalla), y los
// BYTES del archivo que quedó (o las filas del ledger) tienen que ser los mismos. Además: `simular`
// no escribe, el robo pide el segundo «sí», un token que no es el del plan se niega, el menú no
// preselecciona nada, y los CLI ya no escriben ni juzgan por su cuenta.
//
// Ledgers SINTÉTICOS de descarte (`tests/fixtures/categorizacion/ledgers-sinteticos.mjs`); ningún
// test lee `data/`.
//
// Correr: node --test scripts/lib/acciones-categorizacion.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import "../../tests/herramientas/hogar-de-prueba.mjs";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, statSync, copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { openLedger, migrate, insertEstado, insertTransacciones } from "./ledger.mjs";
import { localVacio } from "./categorizacion-local.mjs";
import { normalizarStore } from "./reclasificacion.mjs";
import { sesionVacia } from "./grupos-residuo.mjs";
import { correr } from "./verificar-receptor.mjs";
import { escribirJsonPrivado, leerJsonPrivado, shaDeArchivo, textoDeJson } from "./acciones/json-privado.mjs";
import { armarInsumos, leerLedger, avanzar, aplicarPlan, GLOSAS_DE_ACCION } from "./acciones/comun.mjs";
import { grupos } from "./acciones/grupos.mjs";
import { tarjetaDeGrupo } from "./acciones/grupos.mjs";
import * as reglas from "./acciones/reglas.mjs";
import * as vivienda from "./acciones/vivienda.mjs";
import * as reclasificar from "./acciones/reclasificar.mjs";
import * as aplicar from "./acciones/aplicar.mjs";
import { sembrarLedger, lineaHashDe, DEB, TAR, CENTINELA } from "../../tests/fixtures/categorizacion/ledgers-sinteticos.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));
const HOY = "2026-10-06";
const N = (menu, id, lado = "cargo") => String(menu[lado].find((m) => m.id === id).n);
const CATS = [tax.sin_categoria, ...tax.categorias.map((c) => c.id)];
const salida = (r) => `${r.stdout}${r.stderr}`;

// Dos gemelos (la terminal y la acción) sobre el MISMO ledger sintético.
async function gemelos(tipo) {
  const dir = mkdtempSync(join(tmpdir(), "acciones-"));
  const semilla = join(dir, "semilla.sqlite");
  await sembrarLedger(tipo, semilla, { raiz: ROOT });
  const lado = (nombre) => {
    const d = join(dir, nombre);
    mkdirSync(d);
    copyFileSync(semilla, join(d, "l.sqlite"));
    return { dir: d, db: join(d, "l.sqlite"), local: join(d, "local.json"), store: join(d, "recl.json"), sesion: join(d, "ses.json") };
  };
  return { dir, cli: lado("cli"), acc: lado("accion") };
}

// Los insumos, leídos del disco como los lee cada CLI (con la huella de cada archivo).
function insumosDe(r, { conLedger = true, storeNulo = false } = {}) {
  const l = leerJsonPrivado(r.local);
  const s = leerJsonPrivado(r.store);
  const ses = leerJsonPrivado(r.sesion);
  let ledger = null;
  if (conLedger) { const db = openLedger(r.db); try { ledger = leerLedger(db); } finally { db.close(); } }
  return armarInsumos({
    tax, local: l.existe ? l.valor : localVacio(), store: s.existe ? normalizarStore(s.valor) : (storeNulo ? null : null),
    sesion: ses.existe ? ses.valor : sesionVacia(), ledger,
    rutas: { local: r.local, store: r.store, sesion: r.sesion }, shas: { local: l.sha, store: s.sha, sesion: ses.sha }, hoy: HOY,
  });
}

const node = (args, opts = {}) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8", ...opts });
const bytes = (ruta) => (existsSync(ruta) ? readFileSync(ruta, "utf8") : null);

// La huella de un árbol entero (nombres + bytes): `simular` no puede cambiarla.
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

// Una línea por pregunta, como en una terminal: `reclasificar` revisa con `rl.question`
// (readline/promises), que PIERDE lo que llega antes de preguntar.
function dialogo(args, lineas) {
  return new Promise((resolver) => {
    const hijo = spawn(process.execPath, args, { cwd: ROOT });
    const pendientes = [...lineas];
    let out = "", err = "";
    hijo.stdout.on("data", (d) => {
      out += d;
      if (/: $/.test(out)) {
        if (pendientes.length) hijo.stdin.write(`${pendientes.shift()}\n`);
        else hijo.stdin.end();
      }
    });
    hijo.stderr.on("data", (d) => { err += d; });
    hijo.on("close", (status) => resolver({ status, stdout: out, stderr: err }));
  });
}

// --- IDENTIDAD terminal ↔ acción ------------------------------------------------------------------

test("§ACC-ID-1 · grupos: guardar una regla, saltar uno y partir otro dejan los MISMOS bytes por la terminal y por la acción", async () => {
  const { dir, cli, acc } = await gemelos("grupos");
  try {
    const menu = grupos.ver(insumosDe(acc)).menu;
    const r = node(["scripts/categorizacion-grupos.mjs", "sesion", "--db", cli.db, "--local", cli.local, "--sesion", cli.sesion,
      "--reclasificaciones", cli.store, "--hoy", HOY], { input: `${N(menu, "gasto.compras")}\n\nx\nq\n` });
    assert.equal(r.status, 0, salida(r));
    assert.match(r.stdout, /✓ regla #1 → gasto\.compras/);
    assert.match(r.stdout, /· saltado/);
    assert.match(r.stdout, /· partido/);

    let ins = insumosDe(acc);
    const paso = (respuesta) => {
      const e = grupos.ver(ins);
      const plan = grupos.simular(e, { grupo: e.pendientes[0].id, ...respuesta });
      assert.equal(plan.ok, true, JSON.stringify(plan));
      const acuse = grupos.aplicar(plan, { token: plan.token });
      assert.equal(acuse.ok, true, JSON.stringify(acuse));
      ins = avanzar(ins, plan, acuse);
    };
    paso({ accion: "categoria", categoria: "gasto.compras" });
    paso({ accion: "saltar" });
    paso({ accion: "partir" });
    assert.equal(bytes(acc.local), bytes(cli.local), "la regla escrita por la acción no es la de la terminal");
    assert.equal(bytes(acc.sesion), bytes(cli.sesion), "la sesión escrita por la acción no es la de la terminal");
    for (const ruta of [acc.local, acc.sesion]) assert.equal(statSync(ruta).mode & 0o777, 0o600);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ACC-ID-2 · grupos: el ROBO es un hueco que exige el segundo «sí»; sin él la acción se NIEGA y no escribe; con él, los mismos bytes que la terminal", async () => {
  const { dir, cli, acc } = await gemelos("grupos");
  try {
    const menu = grupos.ver(insumosDe(acc)).menu;
    const r = node(["scripts/categorizacion-grupos.mjs", "sesion", "--db", cli.db, "--local", cli.local, "--sesion", cli.sesion,
      "--reclasificaciones", cli.store, "--hoy", HOY], { input: `\n${N(menu, "gasto.compras")}\ns\nq\n` });
    assert.equal(r.status, 0, salida(r));
    assert.match(r.stdout, /⚠ además le quitaría movimientos a: gasto\.suscripciones=1/);

    let ins = insumosDe(acc);
    let e = grupos.ver(ins);
    const saltar = grupos.simular(e, { grupo: e.pendientes[0].id, accion: "saltar" });
    ins = avanzar(ins, saltar, grupos.aplicar(saltar, { token: saltar.token }));
    e = grupos.ver(ins);
    assert.match(e.pendientes[0].id, /platafx/);
    const plan = grupos.simular(e, { grupo: e.pendientes[0].id, accion: "categoria", categoria: "gasto.compras" });
    assert.deepEqual(plan.huecos.map((h) => [h.clase, h.exige]), [["robo", "segundo-si"]]);
    const sinSi = grupos.aplicar(plan, { token: plan.token });
    assert.equal(sinSi.ok, false);
    assert.equal(sinSi.motivo, "falta-segundo-si");
    assert.ok(GLOSAS_DE_ACCION[sinSi.motivo] && sinSi.glosa === GLOSAS_DE_ACCION[sinSi.motivo]);
    assert.equal(existsSync(acc.local), false, "sin el segundo sí la acción escribió la regla");
    const conSi = grupos.aplicar(plan, { token: plan.token, segundoSi: true });
    assert.equal(conSi.ok, true, JSON.stringify(conSi));
    assert.equal(bytes(acc.local), bytes(cli.local));
    assert.equal(bytes(acc.sesion), bytes(cli.sesion));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ACC-ID-3 · reglas: agregar y quitar por la terminal y por la acción dejan el MISMO archivo", async () => {
  const { dir, cli, acc } = await gemelos("grupos");
  try {
    const base = ["scripts/categorizacion-local.mjs", "agregar", "--db", cli.db, "--local", cli.local, "--hoy", HOY, "--texto", "sin tarjeta",
      "--categoria", "gasto.vivienda", "--lado", "cargo", "--debito", "--importe", "1,111.00", "--importe", "999.99", "--nota", "renta sintetica"];
    assert.equal(node([...base, "--confirmar"]).status, 0);
    assert.equal(node(["scripts/categorizacion-local.mjs", "agregar", "--db", cli.db, "--local", cli.local, "--hoy", HOY, "--texto", "platafx",
      "--categoria", "gasto.suscripciones", "--lado", "cargo", "--institucion", TAR, "--confirmar"]).status, 0);

    let ins = insumosDe(acc);
    const debito = reglas.carpetasDeDebito(ins.ledger.convenciones);
    assert.deepEqual(debito, { ok: true, carpetas: [DEB] });
    for (const entrada of [
      { texto: "sin tarjeta", categoria: "gasto.vivienda", lado: "cargo", instituciones: debito.carpetas, importes_centavos: [111100, 99999], nota: "renta sintetica" },
      { texto: "platafx", categoria: "gasto.suscripciones", lado: "cargo", instituciones: [TAR] },
    ]) {
      const plan = reglas.agregar.simular(reglas.agregar.ver(ins), entrada);
      assert.equal(plan.ok, true, JSON.stringify(plan.errores));
      const acuse = reglas.agregar.aplicar(plan, { token: plan.token });
      ins = avanzar(ins, plan, acuse);
    }
    assert.equal(bytes(acc.local), bytes(cli.local));

    assert.equal(node(["scripts/categorizacion-local.mjs", "quitar", "--db", cli.db, "--local", cli.local, "--n", "1", "--confirmar"]).status, 0);
    const q = reglas.quitar.simular(reglas.quitar.ver(insumosDe(acc, { conLedger: false })), { n: 1 });
    assert.equal(reglas.quitar.aplicar(q, { token: q.token }).ok, true);
    assert.equal(bytes(acc.local), bytes(cli.local));
    const fuera = reglas.quitar.simular(reglas.quitar.ver(insumosDe(acc, { conLedger: false })), { n: 9 });
    assert.equal(fuera.motivo, "regla-fuera-de-rango");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ACC-ID-4 · vivienda: declarar (el total por stdin en la terminal) y quitar dejan el MISMO archivo; la simulación lleva la sensibilidad sin imprimir el total", async () => {
  const { dir, cli, acc } = await gemelos("vivienda");
  try {
    const r = node(["scripts/categorizacion-local.mjs", "vivienda", "--db", cli.db, "--local", cli.local, "--hoy", HOY, "--debito", "--nota", "nota sintetica", "--confirmar"], { input: "9,000\n100\n" });
    assert.equal(r.status, 0, salida(r));
    const ins = insumosDe(acc);
    const plan = vivienda.declarar.simular(vivienda.declarar.ver(ins), {
      total_centavos: 900000, tolerancia_centavos: 10000, instituciones: reglas.carpetasDeDebito(ins.ledger.convenciones).carpetas, nota: "nota sintetica",
    });
    assert.equal(plan.ok, true);
    assert.equal(plan.reemplaza, false);
    assert.deepEqual(plan.simulacion.sensibilidad.map((x) => x.tolerancia_centavos), [0, 2500, 5000, 10000, 15000, 20000]);
    assert.equal(vivienda.declarar.aplicar(plan, { token: plan.token }).ok, true);
    assert.equal(bytes(acc.local), bytes(cli.local));

    assert.equal(node(["scripts/categorizacion-local.mjs", "quitar", "--db", cli.db, "--local", cli.local, "--vivienda", "--confirmar"]).status, 0);
    const q = vivienda.quitar.simular(vivienda.quitar.ver(insumosDe(acc, { conLedger: false })));
    assert.equal(vivienda.quitar.aplicar(q, { token: q.token }).ok, true);
    assert.equal(bytes(acc.local), bytes(cli.local));
    assert.equal(vivienda.quitar.simular(vivienda.quitar.ver(insumosDe(acc, { conLedger: false }))).motivo, "nada-que-quitar");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ACC-ID-5 · marcar el mes AMBIGUO: elegir la candidata por la terminal y por la acción deja el MISMO store; un traspaso propio corregido no es candidato", async () => {
  const { dir, cli, acc } = await gemelos("vivienda");
  try {
    for (const r of [cli, acc]) {
      assert.equal(node(["scripts/categorizacion-local.mjs", "vivienda", "--db", r.db, "--local", r.local, "--hoy", HOY, "--debito", "--confirmar"], { input: "9000\n100\n" }).status, 0);
      writeFileSync(r.store, textoDeJson({ version: 1, overrides: [{ linea_hash: await lineaHashDe(r.db, "11:30", { raiz: ROOT }), categoria: "mecanica.traspaso-propio", fecha: "2026-10-05" }] }));
    }
    const t = node(["scripts/reclasificar.mjs", "--db", cli.db, "--store", cli.store, "--local", cli.local, "--hoy", HOY, "--vivienda", "--mes", "2026-02"], { input: "2\n" });
    assert.equal(t.status, 0, salida(t));
    assert.match(t.stdout, /2026-02 {2}✓ resuelto/);

    const ins = insumosDe(acc);
    const e = vivienda.marcarMes.ver(ins, { mes: "2026-02" });
    assert.equal(e.ok, true);
    assert.deepEqual(e.candidatas.map((c) => c.hora), ["09:10", "10:20"], "las candidatas llevan su hora (y el traspaso propio no está)");
    assert.equal(vivienda.marcarMes.simular(e, { linea_hash: "f".repeat(16) }).motivo, "fila-no-esta");
    const plan = vivienda.marcarMes.simular(e, { linea_hash: e.candidatas[1].linea_hash });
    assert.equal(plan.ok, true);
    assert.equal(plan.mes.estado, "resuelto");
    assert.equal(vivienda.marcarMes.aplicar(plan, { token: plan.token }).ok, true);
    assert.equal(bytes(acc.store), bytes(cli.store));
    assert.equal(vivienda.marcarMes.ver(insumosDe(acc), { mes: "2026-02" }).motivo, "mes-ya-no-ambiguo", "un mes ya resuelto no se vuelve a ofrecer");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ACC-ID-6 · las colas: REVISAR (sueltas) y MARCAR (boda) dejan el MISMO store por la terminal y por la acción", async () => {
  const g = await gemelos("grupos");
  try {
    const filtros = { lado: "cargo", convencion: "activo", limite: 30 };
    const t = await dialogo(["scripts/reclasificar.mjs", "--db", g.cli.db, "--store", g.cli.store, "--local", g.cli.local, "--hoy", HOY,
      "--lado", "cargo", "--convencion", "activo", "--limite", "30"],
    [String(CATS.indexOf("gasto.compras")), "", "99", String(CATS.indexOf("gasto.salud")), "q"]);
    assert.equal(t.status, 0, salida(t));
    assert.match(t.stdout, /2 corrección\(es\) guardada\(s\)/);
    const ins = insumosDe(g.acc);
    const e = reclasificar.ver(ins, filtros);
    assert.equal(e.ok, true);
    // Las mismas respuestas sobre las mismas filas de la cola: la 1ª, (salta la 2ª), la 4ª.
    const plan = reclasificar.simular(e, [
      { linea_hash: e.cola[0].linea_hash, categoria: "gasto.compras" },
      { linea_hash: e.cola[3].linea_hash, categoria: "gasto.salud" },
    ]);
    assert.equal(plan.ok, true);
    assert.equal(reclasificar.aplicar(plan, { token: plan.token }).ok, true);
    assert.equal(bytes(g.acc.store), bytes(g.cli.store));
    assert.equal(reclasificar.simular(e, [{ linea_hash: "f".repeat(16), categoria: "gasto.compras" }]).motivo, "fila-no-esta");
  } finally { rmSync(g.dir, { recursive: true, force: true }); }

  const b = await gemelos("boda");
  try {
    const args = ["--marcar", "gasto.boda", "--categoria", "sin-categoria,gasto.*,mecanica.traspaso-propio,ingreso.*", "--desde", "2026-01", "--hasta", "2026-03"];
    const t = node(["scripts/reclasificar.mjs", "--db", b.cli.db, "--store", b.cli.store, "--local", b.cli.local, "--hoy", HOY, ...args], { input: "s\n\ns\n" });
    assert.equal(t.status, 0, salida(t));
    const filtros = { marcar: "gasto.boda", categoria: "sin-categoria,gasto.*,mecanica.traspaso-propio,ingreso.*", desde: "2026-01", hasta: "2026-03" };
    const e = reclasificar.ver(insumosDe(b.acc), filtros);
    assert.equal(e.modo, "marcar");
    assert.equal(e.cola.length, 3, "el abono «boda» o el mes de abril entraron a la cola");
    const plan = reclasificar.simular(e, [0, 2].map((i) => ({ linea_hash: e.cola[i].linea_hash, categoria: "gasto.boda" })));
    assert.equal(reclasificar.aplicar(plan, { token: plan.token }).ok, true);
    assert.equal(bytes(b.acc.store), bytes(b.cli.store));
    assert.equal(reclasificar.simular(e, [{ linea_hash: e.cola[1].linea_hash, categoria: "gasto.compras" }]).ok, false, "en MARCAR la categoría es la del destino");
  } finally { rmSync(b.dir, { recursive: true, force: true }); }
});

test("§ACC-ID-7 · aplicar: `categorizar` como HIJO deja la MISMA capa `categorizacion` que el CLI directo; su simulación no toca el ledger", async () => {
  const { dir, cli, acc } = await gemelos("grupos");
  try {
    for (const r of [cli, acc]) {
      writeFileSync(r.local, textoDeJson({ version: 1, reglas: [{ texto: "sin tarjeta", categoria: "gasto.vivienda", lado: "cargo", instituciones: [DEB], importes_centavos: [111100] }] }));
      writeFileSync(r.store, textoDeJson({ version: 1, overrides: [{ linea_hash: await lineaHashDe(r.db, "LUNARIA", { raiz: ROOT }), categoria: "gasto.compras", fecha: "2026-10-01" }] }));
    }
    const c = node(["scripts/categorizar.mjs", "--db", cli.db, "--local", cli.local, "--reclasificaciones", cli.store]);
    assert.equal(c.status, 0, salida(c));
    const rutas = { db: acc.db, local: acc.local, store: acc.store };
    const antes = shaDeArchivo(acc.db);
    const plan = await aplicar.simular(rutas);
    assert.equal(plan.ok, true, JSON.stringify(plan));
    assert.equal(plan.acuse.dry_run, true);
    assert.equal(shaDeArchivo(acc.db), antes, "la simulación (dry-run) escribió el ledger");
    assert.equal((await aplicar.aplicar(plan, { token: "otro" })).motivo, "simulacion-caducada");
    assert.equal(shaDeArchivo(acc.db), antes);
    const hecho = await aplicar.aplicar(plan, { token: plan.token });
    assert.equal(hecho.ok, true, JSON.stringify(hecho));
    assert.equal(hecho.acuse.escrito, true);
    const filas = (ruta) => { const db = openLedger(ruta); try { return db.prepare("SELECT transaccion_id, categoria, meta, regla FROM categorizacion ORDER BY transaccion_id").all(); } finally { db.close(); } };
    assert.deepEqual(filas(acc.db), filas(cli.db));
    assert.ok(filas(acc.db).length > 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ⚠ LA IDENTIDAD terminal↔acción NO MIDE UN CAMBIO EN LO COMPARTIDO: desde este PR la terminal y la
// acción llaman a la MISMA función, así que una regla escrita con las claves en otro orden sale
// igual por los dos lados y los §ACC-ID siguen verdes (medido por sabotaje en
// `falsar-acciones-categorizacion.sh`). Los bytes se fijan acá contra un LITERAL —jamás contra lo
// que devuelve la función bajo prueba— y el ANTES/DESPUÉS lo mide contra el `main` previo.
test("§ACC-BYTES · lo que las acciones escriben son LOS BYTES DE SIEMPRE, fijados contra un literal (orden de claves incluido)", async () => {
  const { dir, acc } = await gemelos("vivienda");
  try {
    let ins = insumosDe(acc);
    const r = reglas.agregar.simular(reglas.agregar.ver(ins), { texto: "sin tarjeta", categoria: "gasto.vivienda", lado: "cargo", instituciones: [DEB], importes_centavos: [400000], nota: "renta sintetica" });
    ins = avanzar(ins, r, reglas.agregar.aplicar(r, { token: r.token }));
    const v = vivienda.declarar.simular(vivienda.declarar.ver(ins), { total_centavos: 900000, tolerancia_centavos: 10000, instituciones: [DEB], nota: "total sintetico" });
    ins = avanzar(ins, v, vivienda.declarar.aplicar(v, { token: v.token }));
    assert.equal(readFileSync(acc.local, "utf8"), `{
  "version": 1,
  "reglas": [
    {
      "texto": "sin tarjeta",
      "categoria": "gasto.vivienda",
      "lado": "cargo",
      "instituciones": [
        "${DEB}"
      ],
      "importes_centavos": [
        400000
      ],
      "nota": "renta sintetica",
      "declarada_en": "${HOY}"
    }
  ],
  "vivienda_mensual": {
    "total_centavos": 900000,
    "tolerancia_centavos": 10000,
    "instituciones": [
      "${DEB}"
    ],
    "texto_retiro": "sin tarjeta",
    "texto_transferencia": "pago transf",
    "min_retiros": 2,
    "max_retiros": 3,
    "nota": "total sintetico",
    "declarada_en": "${HOY}"
  }
}
`);
    const e = reclasificar.ver(ins, { lado: "cargo" });
    const p = reclasificar.simular(e, [{ linea_hash: e.cola[0].linea_hash, categoria: "gasto.compras" }]);
    reclasificar.aplicar(p, { token: p.token });
    assert.equal(readFileSync(acc.store, "utf8"), `{
  "version": 1,
  "overrides": [
    {
      "linea_hash": "${e.cola[0].linea_hash}",
      "categoria": "gasto.compras",
      "fecha": "${HOY}"
    }
  ]
}
`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const g = await gemelos("grupos");
  try {
    const ins = insumosDe(g.acc);
    const e = grupos.ver(ins);
    const s = grupos.simular(e, { grupo: e.pendientes[0].id, accion: "saltar" });
    grupos.aplicar(s, { token: s.token });
    const huellaDelGrupo = createHash("sha256").update(e.pendientes[0].id).digest("hex").slice(0, 16);
    assert.equal(readFileSync(g.acc.sesion, "utf8"), `{
  "version": 1,
  "saltados": [
    "${huellaDelGrupo}"
  ],
  "partidos": []
}
`);
  } finally { rmSync(g.dir, { recursive: true, force: true }); }
});

// --- simular no escribe · el token · el disco cambiado debajo -----------------------------------

test("§ACC-SIM · SIMULAR no escribe: la huella del árbol entero es la misma antes y después de simular cada acción", async () => {
  const { dir, acc } = await gemelos("vivienda");
  try {
    node(["scripts/categorizacion-local.mjs", "vivienda", "--db", acc.db, "--local", acc.local, "--hoy", HOY, "--debito", "--confirmar"], { input: "9000\n100\n" });
    const antes = huellaDelArbol(acc.dir);
    const ins = insumosDe(acc);
    const eG = grupos.ver(ins);
    for (const g of eG.pendientes) for (const accion of ["saltar", "partir", "categoria"]) grupos.simular(eG, { grupo: g.id, accion, categoria: "gasto.compras" });
    reglas.agregar.simular(reglas.agregar.ver(ins), { texto: "pago transf", categoria: "gasto.vivienda", lado: "cargo", instituciones: [DEB] });
    reglas.quitar.simular(reglas.quitar.ver(ins), { n: 1 });
    vivienda.declarar.simular(vivienda.declarar.ver(ins), { total_centavos: 900000, tolerancia_centavos: 0, instituciones: [DEB] });
    vivienda.quitar.simular(vivienda.quitar.ver(ins));
    const eM = vivienda.marcarMes.ver(ins, { mes: "2026-02" });
    for (const c of eM.candidatas) vivienda.marcarMes.simular(eM, { linea_hash: c.linea_hash });
    const eR = reclasificar.ver(ins, { lado: "cargo" });
    reclasificar.simular(eR, eR.cola.map((f) => ({ linea_hash: f.linea_hash, categoria: "gasto.compras" })));
    reclasificar.quitar.simular(ins, eR.cola[0].linea_hash);
    await aplicar.simular({ db: acc.db, local: acc.local, store: acc.store });
    assert.equal(huellaDelArbol(acc.dir), antes, "una simulación escribió algo");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ACC-TOKEN · un token que no es el del plan, o un archivo escrito DEBAJO, se niegan `simulacion-caducada` sin escribir; un plan re-simulado sobre otro estado firma distinto", async () => {
  const { dir, acc } = await gemelos("grupos");
  try {
    const ins = insumosDe(acc);
    const e = grupos.ver(ins);
    const plan = grupos.simular(e, { grupo: e.pendientes[0].id, accion: "categoria", categoria: "gasto.compras" });
    // 1 · el token de OTRO plan (la pantalla vieja).
    const otro = grupos.simular(e, { grupo: e.pendientes[0].id, accion: "categoria", categoria: "gasto.salud" });
    assert.notEqual(otro.token, plan.token, "dos planes distintos firman igual");
    const r1 = grupos.aplicar(plan, { token: otro.token });
    assert.equal(r1.motivo, "simulacion-caducada");
    assert.equal(existsSync(acc.local), false);
    // 2 · alguien escribió el archivo DESPUÉS de simular (otra terminal): no se pisa.
    escribirJsonPrivado(acc.local, { version: 1, reglas: [] });
    const ajeno = bytes(acc.local);
    const r2 = grupos.aplicar(plan, { token: plan.token });
    assert.equal(r2.motivo, "simulacion-caducada");
    assert.equal(bytes(acc.local), ajeno, "la escritura pisó lo que otro escribió");
    // 3 · la pantalla re-simula sobre el estado nuevo: el token cambia, y el viejo no abre la puerta.
    const ins2 = insumosDe(acc);
    const e2 = grupos.ver(ins2);
    const fresco = grupos.simular(e2, { grupo: e2.pendientes[0].id, accion: "categoria", categoria: "gasto.compras" });
    assert.notEqual(fresco.token, plan.token);
    assert.equal(grupos.aplicar(fresco, { token: plan.token }).motivo, "simulacion-caducada");
    assert.equal(grupos.aplicar(fresco, { token: fresco.token }).ok, true);
    // 4 · un grupo que ya no está entre los pendientes es una pantalla vieja.
    assert.equal(grupos.simular(grupos.ver(insumosDe(acc)), { grupo: e.pendientes[0].id, accion: "saltar" }).motivo, "grupo-cambio");
    // 5 · sin plan no hay aplicar.
    assert.equal(aplicarPlan(null, { token: "x" }).motivo, "plan-invalido");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// --- el sistema no sugiere · los CLI ya no juzgan ni escriben por su cuenta ----------------------

test("§ACC-MENU · el menú de un grupo son las categorías del lado, numeradas, SIN preselección; la tarjeta no trae una categoría elegida", async () => {
  const { dir, acc } = await gemelos("grupos");
  try {
    const e = grupos.ver(insumosDe(acc));
    for (const lado of ["cargo", "abono"]) {
      assert.ok(e.menu[lado].length > 1);
      for (const m of e.menu[lado]) assert.deepEqual(Object.keys(m).sort(), ["id", "n"], `el menú trae algo más que número e id: ${Object.keys(m)}`);
    }
    assert.equal(e.tarjeta.propuesta.categoria, null, "la regla propuesta trae una categoría elegida por el sistema");
    assert.ok(!/sugerid|recomend|default|preselecc/i.test(JSON.stringify({ menu: e.menu, propuesta: e.tarjeta.propuesta })));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ACC-MENU-ESTABLE · el menú se CONGELA al empezar: confirmar una regla cambia la composición, pero el número de cada categoría queda fijo (lo que hace la terminal)", async () => {
  const { dir, acc } = await gemelos("grupos");
  try {
    let ins = insumosDe(acc);
    const e0 = grupos.ver(ins);
    const fijo = e0.menu;
    // La primera respuesta (el importe repetido → gasto.compras) cambia la composición de HOY.
    const plan = grupos.simular(e0, { grupo: e0.pendientes[0].id, accion: "categoria", categoria: "gasto.compras" });
    assert.equal(plan.ok, true, JSON.stringify(plan));
    ins = avanzar(ins, plan, grupos.aplicar(plan, { token: plan.token }));
    // Sin congelar, el orden se recalcula y la categoría confirmada SUBE (el test tiene que medir eso).
    const fresco = grupos.ver(ins);
    assert.notDeepEqual(fresco.menu.cargo.map((m) => m.id), fijo.cargo.map((m) => m.id), "confirmar no cambió el orden: la prueba queda vacía");
    // Con el menú congelado —la terminal— el número no se mueve.
    const congelado = grupos.ver(ins, { menu: fijo });
    assert.deepEqual(congelado.menu, fijo, "el menú congelado no es el de siempre");
    assert.equal(
      congelado.menu.cargo.find((m) => m.id === "gasto.compras").n,
      fijo.cargo.find((m) => m.id === "gasto.compras").n,
      "el número de una categoría cambió a mitad de la sesión",
    );
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// --- la SUGERENCIA de la memoria (D1): tarjeta, nota de aceptación y la identidad terminal↔acción --

test("§ACC-SUG-1 · la tarjeta trae la SUGERENCIA de la memoria (sólo si las filas del grupo coinciden) y su MOTIVO cuando no la hay", async () => {
  const { dir, acc } = await gemelos("grupos");
  try {
    // Sin confirmación: ningún grupo sugiere; el motivo es «sin-texto» o «nuevo».
    let e = grupos.ver(insumosDe(acc));
    const importe = e.pendientes.find((g) => g.via === "importe");
    const tImporte = importe.id === e.pendientes[0].id ? e.tarjeta : tarjetaDeGrupo(e, importe);
    assert.equal(tImporte.sugerencia, null);
    assert.equal(tImporte.sugerenciaMotivo, "sin-texto");
    const zorvex = e.pendientes.find((g) => g.clave === "zorvex");
    assert.equal(tarjetaDeGrupo(e, zorvex).sugerencia, null);
    assert.equal(tarjetaDeGrupo(e, zorvex).sugerenciaMotivo, "nuevo");

    // Con UNA confirmación (un override de «PLATAFX QUIMBAMEDIA» → compras), el grupo platafx sugiere.
    const hash = await lineaHashDe(acc.db, "QUIMBAMEDIA", { raiz: ROOT });
    writeFileSync(acc.store, textoDeJson({ version: 1, overrides: [{ linea_hash: hash, categoria: "gasto.compras", fecha: "2026-10-06" }] }));
    e = grupos.ver(insumosDe(acc));
    const platafx = e.pendientes.find((g) => g.clave === "platafx");
    const t = tarjetaDeGrupo(e, platafx);
    assert.deepEqual(t.sugerencia, { categoria: "gasto.compras", similitud: 1, vecinos: 1, delCapitan: 1 });
    assert.equal(t.sugerenciaMotivo, null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ACC-SUG-2 · la regla registra `sugerida-aceptada` o `sugerida-cambiada` según la categoría elegida; sin sugerencia, la nota no cambia", async () => {
  const { dir, acc } = await gemelos("grupos");
  try {
    // Sin sugerencia (el grupo por importe), la nota sigue siendo la de siempre, sin el sufijo.
    const e0 = grupos.ver(insumosDe(acc));
    const importe = e0.pendientes.find((g) => g.via === "importe");
    const planSinSug = grupos.simular(e0, { grupo: importe.id, accion: "categoria", categoria: "gasto.compras" });
    assert.equal(planSinSug.regla.nota, "sesion de grupos (importe)");

    // Con UNA confirmación (un override de «PLATAFX QUIMBAMEDIA» → compras): saltar hasta platafx.
    const hash = await lineaHashDe(acc.db, "QUIMBAMEDIA", { raiz: ROOT });
    writeFileSync(acc.store, textoDeJson({ version: 1, overrides: [{ linea_hash: hash, categoria: "gasto.compras", fecha: "2026-10-06" }] }));
    let ins = insumosDe(acc);
    let e = grupos.ver(ins);
    for (let i = 0; i < 3; i++) {
      const plan = grupos.simular(e, { grupo: e.pendientes[0].id, accion: "saltar" });
      ins = avanzar(ins, plan, grupos.aplicar(plan, { token: plan.token }));
      e = grupos.ver(ins);
    }
    assert.equal(e.pendientes[0].clave, "platafx");
    const sugerida = e.tarjeta.sugerencia;
    assert.equal(sugerida.categoria, "gasto.compras");
    const aceptada = grupos.simular(e, { grupo: e.pendientes[0].id, accion: "categoria", categoria: sugerida.categoria });
    assert.match(aceptada.regla.nota, /sugerida-aceptada/);
    const cambiada = grupos.simular(e, { grupo: e.pendientes[0].id, accion: "categoria", categoria: "gasto.salud" });
    assert.match(cambiada.regla.nota, /sugerida-cambiada/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ACC-SUG-3 · la IDENTIDAD terminal↔acción con sugerencia: Enter la acepta y deja los MISMOS bytes", async () => {
  const { dir, cli, acc } = await gemelos("grupos");
  try {
    for (const r of [cli, acc]) {
      const hash = await lineaHashDe(r.db, "QUIMBAMEDIA", { raiz: ROOT });
      writeFileSync(r.store, textoDeJson({ version: 1, overrides: [{ linea_hash: hash, categoria: "gasto.compras", fecha: "2026-10-06" }] }));
    }
    // Terminal: saltar importe · zorvex · centinela; Enter acepta la sugerencia en platafx; s = segundo sí.
    const t = node(["scripts/categorizacion-grupos.mjs", "sesion", "--db", cli.db, "--local", cli.local, "--sesion", cli.sesion,
      "--reclasificaciones", cli.store, "--hoy", HOY], { input: "\n\n\n\ns\nq\n" });
    assert.equal(t.status, 0, salida(t));
    assert.match(t.stdout, /✓ sugiere gasto\.compras/);
    assert.match(t.stdout, /✓ regla #1 → gasto\.compras/);

    // Acción: los MISMOS pasos (saltar ×3, categoría con su segundo «sí»).
    let ins = insumosDe(acc);
    const paso = (respuesta, segundoSi = false) => {
      const e = grupos.ver(ins);
      const plan = grupos.simular(e, { grupo: e.pendientes[0].id, ...respuesta });
      assert.equal(plan.ok, true, JSON.stringify(plan));
      const acuse = grupos.aplicar(plan, { token: plan.token, segundoSi });
      assert.equal(acuse.ok, true, JSON.stringify(acuse));
      ins = avanzar(ins, plan, acuse);
    };
    paso({ accion: "saltar" });
    paso({ accion: "saltar" });
    paso({ accion: "saltar" });
    const e = grupos.ver(ins);
    assert.equal(e.tarjeta.sugerencia.categoria, "gasto.compras");
    paso({ accion: "categoria", categoria: e.tarjeta.sugerencia.categoria }, true);
    assert.equal(bytes(acc.local), bytes(cli.local), "la regla escrita por la acción no es la de la terminal");
    assert.equal(bytes(acc.sesion), bytes(cli.sesion), "la sesión escrita por la acción no es la de la terminal");
    assert.match(readFileSync(acc.local, "utf8"), /sugerida-aceptada/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ACC-SUG-4 · la cola de REVISAR trae la sugerencia POR FILA y la corrección registra aceptada/cambiada", async () => {
  const dir = mkdtempSync(join(tmpdir(), "acciones-rec-"));
  try {
    const db = join(dir, "l.sqlite");
    const d = openLedger(db);
    migrate(d, join(ROOT, "db", "migrations"));
    const sha = "d".repeat(64);
    const e = insertEstado(d, { institucion: DEB, periodo: "2026-03", archivo: "d.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: "2026-05-01T00:00:00Z" });
    insertTransacciones(d, e, [
      { fecha: "2026-03-10", descripcion: "ZORVEX NORTE", monto_centavos: -50000, moneda: "MXN" },
      { fecha: "2026-03-11", descripcion: "ZORVEX NORTE", monto_centavos: -50000, moneda: "MXN" },
    ], sha);
    d.prepare("INSERT INTO asercion_saldo (institucion, periodo, convencion, saldo_cierre_centavos, origen_sha256, fuente, creada_en) VALUES (?, '2026-03', 'activo', 0, ?, 'documento', '2026-05-01T00:00:00Z')").run(DEB, sha);
    d.close();

    // Un override marca la PRIMERA como compras: la segunda queda sin categoría y es sugerida.
    const hash = await lineaHashDe(db, "ZORVEX NORTE", { raiz: ROOT });
    const store = join(dir, "recl.json");
    writeFileSync(store, textoDeJson({ version: 1, overrides: [{ linea_hash: hash, categoria: "gasto.compras", fecha: "2026-10-06" }] }));
    const dbc = openLedger(db);
    const ledger = leerLedger(dbc);
    dbc.close();
    const ins = armarInsumos({ tax, local: localVacio(), store: normalizarStore(JSON.parse(readFileSync(store, "utf8"))), sesion: sesionVacia(), ledger, rutas: { store }, shas: {}, hoy: HOY });

    const ver = reclasificar.ver(ins, { lado: "cargo", convencion: "activo", limite: 30 });
    assert.equal(ver.modo, "revisar");
    const conSug = ver.cola.find((f) => f.sugerencia);
    assert.ok(conSug, "ninguna fila de la cola tiene sugerencia");
    assert.equal(conSug.sugerencia.categoria, "gasto.compras");
    assert.equal(conSug.sugerencia.similitud, 1);
    // Aceptarla → nota aceptada.
    const aceptada = reclasificar.simular(ver, [{ linea_hash: conSug.linea_hash, categoria: conSug.sugerencia.categoria }]);
    assert.deepEqual(aceptada.aceptadas[0].nota, "sugerida-aceptada");
    // Cambiarla → nota cambiada.
    const cambiada = reclasificar.simular(ver, [{ linea_hash: conSug.linea_hash, categoria: "gasto.salud" }]);
    assert.deepEqual(cambiada.aceptadas[0].nota, "sugerida-cambiada");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const SIN_COMENTARIOS = (src) => src.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
const CLIS = ["categorizacion-grupos.mjs", "reclasificar.mjs", "categorizacion-local.mjs"];

test("§ACC-SINTAXIS-1 · los tres CLI conservan SÓLO la pregunta: no escriben archivos, no componen y no llaman a un juez por su cuenta", () => {
  const JUECES = ["categorizarLedger", "ponerReglaLocal", "quitarReglaLocal", "ponerViviendaLocal", "quitarViviendaLocal", "ponerOverride", "quitarOverride",
    "erroresDeRegla", "erroresDeViviendaMensual", "simularReglaLocal", "efectoDeRegla", "vistaPrevia", "reglaDeGrupo", "agruparResiduo",
    "validarOverride", "colaDeMarcado", "expandirObjetivos", "anotar", "medirPrimeros", "declaracionDeVivienda"];
  for (const cli of CLIS) {
    const src = SIN_COMENTARIOS(readFileSync(join(ROOT, "scripts", cli), "utf8"));
    for (const f of ["writeFileSync", "renameSync", "chmodSync", "mkdirSync"]) assert.ok(!src.includes(f), `${cli} escribe por su cuenta (${f})`);
    for (const j of JUECES) assert.ok(!new RegExp(`\\b${j}\\b`).test(src), `${cli} llama al juez ${j} en vez de pedírselo a la acción`);
    assert.match(src, /from "\.\/lib\/acciones\//, `${cli} no usa la capa de acciones`);
  }
});

test("§ACC-SINTAXIS-2 · ningún CLI imprime el objeto de `ver` ni un plan (llevan montos y descripciones a propósito): sólo lo que ya imprimían", () => {
  for (const cli of CLIS) {
    const src = SIN_COMENTARIOS(readFileSync(join(ROOT, "scripts", cli), "utf8"));
    assert.ok(!/console\.(log|error)\(\s*JSON\.stringify/.test(src), `${cli} vuelca un objeto como JSON a la terminal`);
    assert.ok(!/console\.(log|error)\(\s*(estado\w*|plan|e|eG|ins\w*|t|acuse)\s*[,)]/.test(src), `${cli} imprime un objeto entero`);
    assert.ok(!/process\.stdout\.write\(\s*JSON/.test(src), `${cli} vuelca JSON`);
  }
});

test("§ACC-SINTAXIS-3 · las acciones de clase A son PURAS salvo la escritura (sin fs, sin procesos, sin red), y ninguna acción importa red ni una pantalla", () => {
  const dirA = join(ROOT, "scripts", "lib", "acciones");
  for (const m of ["grupos.mjs", "reglas.mjs", "vivienda.mjs", "reclasificar.mjs", "comun.mjs"]) {
    const src = SIN_COMENTARIOS(readFileSync(join(dirA, m), "utf8"));
    assert.ok(!/from "node:(fs|child_process|http|https|net)"/.test(src), `${m} toca disco, procesos o red por su cuenta`);
  }
  for (const m of readdirSync(dirA).filter((n) => n.endsWith(".mjs"))) {
    const src = SIN_COMENTARIOS(readFileSync(join(dirA, m), "utf8"));
    assert.ok(!/from "node:(http|https|net)"|pagina-local|onboarding-formulario/.test(src), `${m} importa red o una pantalla`);
  }
  // La escritura vive UNA vez: sólo `json-privado` escribe.
  for (const m of readdirSync(dirA).filter((n) => n.endsWith(".mjs") && n !== "json-privado.mjs")) {
    assert.ok(!/writeFileSync|renameSync/.test(SIN_COMENTARIOS(readFileSync(join(dirA, m), "utf8"))), `${m} escribe sin pasar por json-privado`);
  }
});

test("§ACC-GLOSA · toda negativa que una acción puede devolver tiene su glosa (huecos como DATO: kebab + glosa)", () => {
  const dirA = join(ROOT, "scripts", "lib", "acciones");
  const motivos = new Set();
  for (const m of readdirSync(dirA).filter((n) => n.endsWith(".mjs"))) {
    for (const x of readFileSync(join(dirA, m), "utf8").matchAll(/negativa\("([a-z-]+)"/g)) motivos.add(x[1]);
  }
  assert.ok(motivos.size >= 15, `se encontraron pocas negativas (${motivos.size}): ¿cambió la forma de escribirlas?`);
  for (const m of motivos) assert.ok(GLOSAS_DE_ACCION[m], `la negativa «${m}» no tiene glosa`);
});

// --- json-privado · categorizar --json · correr ---------------------------------------------------

test("§ACC-JSON · la escritura privada: directorio 0700, archivo 0600, los bytes de siempre, reemplazo atómico (sin temporales) y la huella de lo escrito", () => {
  const dir = mkdtempSync(join(tmpdir(), "jsonpriv-"));
  try {
    const ruta = join(dir, "sub", "x.json");
    assert.equal(shaDeArchivo(ruta), null, "un archivo ausente tiene huella null");
    assert.deepEqual(leerJsonPrivado(ruta), { existe: false, sha: null });
    const sha = escribirJsonPrivado(ruta, { version: 1, reglas: [{ a: 1 }] });
    assert.equal(readFileSync(ruta, "utf8"), `${JSON.stringify({ version: 1, reglas: [{ a: 1 }] }, null, 2)}\n`);
    assert.equal(statSync(ruta).mode & 0o777, 0o600);
    assert.equal(statSync(join(dir, "sub")).mode & 0o777, 0o700);
    assert.equal(sha, shaDeArchivo(ruta));
    assert.deepEqual(readdirSync(join(dir, "sub")), ["x.json"], "quedó un temporal");
    writeFileSync(ruta, "{no json");
    const l = leerJsonPrivado(ruta);
    assert.equal(l.ok, false);
    assert.equal(l.sha, shaDeArchivo(ruta), "uno ilegible también tiene huella");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ACC-CATJSON · `categorizar --json`: UNA línea JSON con los mismos conteos que el texto, sin descripciones ni montos; los rechazos viajan con su motivo", async () => {
  const { dir, cli } = await gemelos("grupos");
  try {
    const base = ["scripts/categorizar.mjs", "--db", cli.db, "--local", cli.local, "--reclasificaciones", cli.store, "--dry-run"];
    const texto = node(base);
    const j = node([...base, "--json"]);
    assert.equal(j.status, 0, salida(j));
    const lineas = j.stdout.trim().split("\n");
    assert.equal(lineas.length, 1, "--json imprimió algo más que el acuse");
    const a = JSON.parse(lineas[0]);
    assert.equal(a.version, 1);
    assert.equal(a.ok, true);
    assert.equal(a.dry_run, true);
    assert.match(texto.stdout, new RegExp(`cobertura=${a.cobertura}% \\(${a.categorizadas}/${a.total}\\) sin-categoria=${a.sin_categoria}`));
    assert.match(texto.stdout, new RegExp(`por DINERO: cargos ${a.por_dinero.cargos}% · abonos ${a.por_dinero.abonos}%`));
    for (const [c, n] of Object.entries(a.por_categoria)) assert.ok(texto.stdout.includes(`${c}=${n}`), `${c}=${n} no está en el texto`);
    for (const w of ["platafx", "zorvex", "lunaria", "centinela", "1500", "150000"]) assert.ok(!j.stdout.toLowerCase().includes(w), `--json soltó «${w}»`);
    const sc = node(["scripts/categorizar.mjs", "--db", cli.db, "--sin-categoria", "--json"]);
    assert.equal(sc.status, 2);
    assert.equal(JSON.parse(sc.stdout).motivo, "json-con-sin-categoria");
    writeFileSync(cli.local, "{no json");
    const malo = node([...base, "--json"]);
    assert.equal(malo.status, 1);
    assert.deepEqual([JSON.parse(malo.stdout).ok, JSON.parse(malo.stdout).motivo], [false, "local-ilegible"]);
    assert.match(malo.stderr, /\[local-ilegible\]/, "el rechazo dejó de decirse por stderr");
    const b = node(["scripts/categorizar.mjs", "--db", cli.db, "--json", "--bd"]);
    assert.equal(b.status, 2);
    assert.equal(JSON.parse(b.stdout).motivo, "bandera-desconocida");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("§ACC-CORRER · `correr` devuelve además stdout y stderr APARTE (un contrato JSON no se lee de la salida mezclada)", async () => {
  const r = await correr(["-e", "console.log('{\"a\":1}'); console.error('aviso')"], { esperaMs: 5000 });
  assert.equal(r.ok, true);
  assert.equal(r.stdout.trim(), '{"a":1}');
  assert.equal(r.stderr.trim(), "aviso");
  assert.match(r.salida, /aviso/);
  assert.equal(r.codigo, 0);
  const mal = await correr(["-e", "process.exit(3)"], { esperaMs: 5000 });
  assert.deepEqual([mal.ok, mal.codigo], [false, 3]);
  void CENTINELA;
});
