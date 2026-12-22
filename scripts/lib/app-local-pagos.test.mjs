// Tests de P6 «Pagos hechos» de la app local (SPEC-finanzas§pago-hecho-4), sobre ledgers SINTÉTICOS:
//   · simular NO escribe y enseña el antes/después con su TOKEN;
//   · guardar re-simula, compara el token y escribe por el CLI HIJO — con el monto por STDIN, jamás
//     en el argv del hijo;
//   · IDENTIDAD terminal↔app (criterio 6): la MISMA marca por las dos puertas deja los MISMOS bytes en
//     `pago_hecho` (salvo `id`), también la que toma el monto del modelo y también el retiro;
//   · un ledger que cambió entre simular y guardar ⇒ 409 `simulacion-caducada`, nada escrito.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { manejar } from "./app-local/app.mjs";
import { RUTAS, validarEstado } from "./app-local/contrato.mjs";
import { openLedger, leerPagosHechos } from "./ledger.mjs";
import { ledgerDePagosEnDisco, marcarDirecto } from "./pago-hecho-sintetico.mjs";
import { argumentosDelHijo } from "./acciones/pagos-hechos.mjs";
import { correr } from "./verificar-receptor.mjs";
import { hoyLocal } from "./fecha-local.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(ROOT, "scripts", "onboarding-mantenimiento.mjs");
const HOY = hoyLocal();
const AYER = (() => { const f = new Date(); f.setDate(f.getDate() - 1); return hoyLocal(f); })();

function app(opts) {
  const { dir, ruta } = ledgerDePagosEnDisco(opts);
  const aux = mkdtempSync(join(tmpdir(), "app-pagos-"));
  const ctx = (extra = {}) => ({
    rutas: { db: ruta, local: join(aux, "local.json"), store: join(aux, "store.json"), sesion: join(aux, "sesion.json"), taxonomia: join(ROOT, "taxonomy.json") },
    raiz: null,
    hoy: HOY, apagar: () => {}, ...extra,
  });
  const pedir = (metodo, r, cuerpo = {}, extra = {}) => manejar({ metodo, ruta: r, cuerpo, ctx: ctx(extra) });
  return { ruta, pedir, limpiar: () => { rmSync(dir, { recursive: true, force: true }); rmSync(aux, { recursive: true, force: true }); } };
}
const filas = (ruta) => { const db = openLedger(ruta); try { return leerPagosHechos(db); } finally { db.close(); } };
/** Los BYTES de una marca, salvo el `id` (que depende del orden de inserción de cada ledger). */
const bytes = (f) => JSON.stringify([f.entidad, f.etiqueta, f.fecha, f.centavos, f.tipo, f.fuente, f.declarado_en, f.retirado_en, f.retiro_motivo]);
const token = (html) => html.match(/name="token" value="([0-9a-f]{64})"/)?.[1] ?? null;

test("P6 · ver: la lista de lo por pagar (la MISMA de la terminal), cero JavaScript, y cada deuda con su formulario de simular", () => {
  const a = app();
  try {
    const r = a.pedir("GET", RUTAS.pagos);
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.doesNotMatch(r.cuerpo, /<script|\bon[a-z]+=|:\/\//i);
    assert.equal((r.cuerpo.match(new RegExp(`action="${RUTAS.pagosSimular}"`, "g")) ?? []).length, 3, "tarjeta · préstamo · gasto fijo");
    assert.doesNotMatch(r.cuerpo, new RegExp(`action="${RUTAS.pagosGuardar}"`), "un botón de guardar sin simulación no existe");
  } finally { a.limpiar(); }
});

test("P6 · simular NO escribe: enseña el antes/después y el estado que la marca tendría, con su TOKEN", () => {
  const a = app();
  try {
    const r = a.pedir("POST", RUTAS.pagosSimular, { entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "4000" });
    assert.equal(r.codigo, 200, r.cuerpo);
    assert.ok(token(r.cuerpo));
    assert.match(r.cuerpo, /quedaría <b>~ declarado<\/b>/);
    assert.match(r.cuerpo, /lo que se debe \(tras pagos\)<\/td><td class="num">\$10,000\.00<\/td><td class="num">\$6,000\.00/);
    assert.equal(filas(a.ruta).length, 0);
  } finally { a.limpiar(); }
});

test("P6 · guardar escribe por el HIJO con el monto por STDIN: el argv del hijo no lleva el monto", async () => {
  const a = app();
  try {
    const s = a.pedir("POST", RUTAS.pagosSimular, { entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "4332.17" });
    const llamadas = [];
    const ejecutar = (args, opts) => { llamadas.push({ args, entrada: opts.entrada }); return correr(args, opts); };
    const g = await a.pedir("POST", RUTAS.pagosGuardar, { entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "4332.17", token: token(s.cuerpo) }, { ejecutar });
    assert.equal(g.codigo, 200, g.cuerpo);
    assert.match(g.cuerpo, /✓ marcado: pago #1 · tarjeta Azul/);
    assert.equal(llamadas.length, 1);
    // The script path and the ledger sit under the checkout and temp folders, whose names can hold 4332
    // (a folder named after a task code); only the other arguments can carry the amount.
    const ownPaths = [CLI, a.ruta];
    assert.ok(!llamadas[0].args.filter((x) => !ownPaths.includes(x)).join(" ").includes("4332"), "the amount travelled in the child's argv");
    assert.equal(llamadas[0].entrada, "4332.17\n");
    assert.equal(filas(a.ruta)[0].centavos, 433217);
  } finally { a.limpiar(); }
});

test("P6 · CRITERIO 6, IDENTIDAD terminal↔app: la MISMA marca (tecleada, del modelo, y su retiro) deja los MISMOS bytes en `pago_hecho`", async () => {
  const term = ledgerDePagosEnDisco();
  const a = app();
  try {
    // terminal: las invocaciones que hace `ops/pagos.sh pague` / `desmarcar`
    const cli = (args, entrada = "") => spawnSync(process.execPath, [CLI, ...args, "--db", term.ruta], { encoding: "utf8", input: entrada });
    assert.equal(cli(["marcar-pago", "--entidad", "tarjeta", "--etiqueta", "Azul", "--fecha", AYER, "--tipo", "otro"], "4332.17\n").status, 0);
    assert.equal(cli(["marcar-pago", "--entidad", "gasto_fijo", "--etiqueta", "Renta", "--fecha", AYER, "--tipo", "previsto", "--del-modelo"]).status, 0);
    assert.equal(cli(["retirar-pago", "--id", "1", "--motivo", "duplicado"]).status, 0);
    // app: simular → guardar, con el token de lo simulado
    const otro = { entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "4332.17" };
    let s = a.pedir("POST", RUTAS.pagosSimular, otro);
    assert.equal((await a.pedir("POST", RUTAS.pagosGuardar, { ...otro, token: token(s.cuerpo) })).codigo, 200);
    const prev = { entidad: "gasto_fijo", etiqueta: "Renta", tipo: "previsto", fecha: AYER };
    s = a.pedir("POST", RUTAS.pagosSimular, prev);
    assert.match(s.cuerpo, /\$12,000\.00/, "el monto del modelo se VE en la simulación");
    assert.equal((await a.pedir("POST", RUTAS.pagosGuardar, { ...prev, token: token(s.cuerpo) })).codigo, 200);
    s = a.pedir("POST", RUTAS.pagosRetirarSimular, { id: "1", motivo: "duplicado" });
    assert.equal(s.codigo, 200, s.cuerpo);
    assert.equal((await a.pedir("POST", RUTAS.pagosRetirarGuardar, { id: "1", motivo: "duplicado", token: token(s.cuerpo) })).codigo, 200);
    assert.deepEqual(filas(a.ruta).map(bytes), filas(term.ruta).map(bytes));
    assert.equal(filas(a.ruta).length, 2);
  } finally { rmSync(term.dir, { recursive: true, force: true }); a.limpiar(); }
});

test("P6 · un ledger que CAMBIÓ entre simular y guardar ⇒ 409 `simulacion-caducada`, y el hijo ni corre", async () => {
  const a = app();
  try {
    const pedido = { entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "100" };
    const s = a.pedir("POST", RUTAS.pagosSimular, pedido);
    const db = openLedger(a.ruta);
    marcarDirecto(db, { fecha: AYER, centavos: 777, declarado_en: HOY });
    db.close();
    let corrio = false;
    const g = await a.pedir("POST", RUTAS.pagosGuardar, { ...pedido, token: token(s.cuerpo) }, { ejecutar: async () => { corrio = true; return { stdout: "" }; } });
    assert.equal(g.codigo, 409);
    assert.match(g.cuerpo, /simulacion-caducada/);
    assert.equal(corrio, false);
    assert.equal(filas(a.ruta).length, 1, "sólo la que entró por la otra vía");
  } finally { a.limpiar(); }
});

test("P6 · negativas NOMBRADAS: deuda que ya no está (409), tipo que no admite, monto vacío, marca duplicada (409) — nada escrito", () => {
  const a = app();
  try {
    const n = (cuerpo) => a.pedir("POST", RUTAS.pagosSimular, cuerpo);
    const r1 = n({ entidad: "tarjeta", etiqueta: "Nadie", tipo: "otro", fecha: AYER, monto: "1" });
    assert.equal(r1.codigo, 409);
    assert.match(r1.cuerpo, /deuda-cambio/);
    assert.match(n({ entidad: "prestamo", etiqueta: "Auto", tipo: "pngi", fecha: AYER }).cuerpo, /pago-rechazado/);
    assert.match(n({ entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "" }).cuerpo, /monto-invalido/);
    const db = openLedger(a.ruta);
    marcarDirecto(db, { fecha: AYER, centavos: 10000, declarado_en: HOY });
    db.close();
    const dup = n({ entidad: "tarjeta", etiqueta: "Azul", tipo: "otro", fecha: AYER, monto: "100" });
    assert.equal(dup.codigo, 409);
    assert.match(dup.cuerpo, /marca-duplicada/);
    assert.equal(filas(a.ruta).length, 1);
  } finally { a.limpiar(); }
});

test("P6 · el contrato de la página es FAIL-CLOSED: un estado sin glosa o con un estado de marca desconocido no se dibuja", () => {
  const base = { version: 1, pagina: "pagos", huecos: [], acuse: null, hoy: HOY, simulacion: null, veredicto: { mes: "2026-10" }, por_pagar: [], marcas: [] };
  assert.deepEqual(validarEstado(base), []);
  assert.ok(validarEstado({ ...base, marcas: [{ id: 1, entidad: "tarjeta", estado: "pagado", glosa: "una glosa larga", monto_centavos: 1 }] }).some((e) => /estado-desconocido/.test(e)));
  assert.ok(validarEstado({ ...base, simulacion: { ok: true, token: "x", antes: {}, despues: {} } }).some((e) => /sin-token/.test(e)));
  assert.deepEqual(argumentosDelHijo({ accion: "marcar", rutas: { db: "x" }, marca: { entidad: "tarjeta", etiqueta: "A", fecha: "2026-10-01", tipo: "otro", centavos: 5 } }).filter((x) => /^\d+(\.\d+)?$/.test(x)), [], "ningún número en el argv del hijo");
});
