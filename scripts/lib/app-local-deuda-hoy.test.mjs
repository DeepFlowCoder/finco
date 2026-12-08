// «¿Cuánto debes hoy?» (D1 del capitán, 2026-12-01; recibo 0423), de punta a punta en la app local,
// sobre hogares SINTÉTICOS:
//   · cada tarjeta y préstamo ofrece decir lo que debes hoy en su paso Confirmar, por la puerta de
//     siempre (`registro`, fuente `declarado`): simular no escribe; guardar con su token;
//   · lo dicho CUENTA DESDE YA (es la cifra del modelo) y jamás da ✓ (el tablero sigue confiando sólo
//     en papel);
//   · el estado de un corte ANTERIOR a lo que dijiste, cargado después, no lo discute;
//   · el estado cuyo corte ya lo cubre lo VALIDA si coincide (✓ del papel) o abre la diferencia, que
//     se elige lado a lado en Confirmar.
//
// TODO ES SINTÉTICO: un hogar armado por la CLI en un temporal; etiquetas e importes inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { exigirLibroDelArbol } from "./confinamiento.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { registro } from "./acciones/registro.mjs";
import { nodeOptionsConRelojFijo } from "../../tests/herramientas/reloj-fijo-opciones.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MANT = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const HOY = "2026-12-02";
process.env.FC_RELOJ_FIJO = "2026-12-02T17:00:00Z";
process.env.NODE_OPTIONS = nodeOptionsConRelojFijo();
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

const rutasDe = (dir) => ({ db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") });
/** La CLI de siempre; `reloj` mueve el día (un papel no puede ser del futuro). Sin lanzar: código y acuse. */
function M(dir, args, entrada = "", reloj = null) {
  const r = rutasDe(dir);
  try {
    const out = execFileSync("node", [MANT, ...args, "--db", r.db, "--store", r.store], { cwd: RAIZ, encoding: "utf8", input: entrada,
      env: reloj ? { ...env, FC_RELOJ_FIJO: reloj } : env, stdio: ["pipe", "pipe", "pipe"] });
    return { codigo: 0, salida: out };
  } catch (e) { return { codigo: e.status, salida: e.stdout ?? "" }; }
}
const acuse = (r) => JSON.parse(String(r.salida).trim().split("\n").at(-1));

/** Una tarjeta con su estado de octubre (corte 12) y un préstamo nuevo con el que la consolidaste. */
function sembrar(dir) {
  M(dir, ["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
  M(dir, ["set-tarjeta", "--etiqueta", "Roble sint", "--institucion", "bbva", "--titular", "Uno", "--tasa", "48", "--corte", "12", "--pago", "2"]);
  M(dir, ["set-tarjeta", "--etiqueta", "Roble sint", "--saldo", "-", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-12"], "50,000\n");
  M(dir, ["set-prestamo", "--etiqueta", "Puente sint", "--titular", "Uno", "--monto", "-", "--fuente", "portal"], "45,000\n", "2026-11-28T17:00:00Z");
  M(dir, ["set-prestamo", "--etiqueta", "Puente sint", "--tasa", "20", "--plazo", "24", "--fuente", "contrato", "--fecha", "2026-11-28"]);
}
const conHogar = async (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "app-deuda-hoy-"));
  try { sembrar(dir); await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};
const app = (dir, hoy = HOY) => {
  const r = rutasDe(dir);
  const ctx = { rutas: { db: r.db, sesiones: r.store, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    raiz: dir, hoy, apagar() {} };
  return (metodo, ruta, cuerpo = {}) => manejar({ metodo, ruta, cuerpo, consulta: {}, ctx });
};
const leer = (dir, sql) => {
  const ruta = rutasDe(dir).db;
  exigirLibroDelArbol(ruta);
  const db = new DatabaseSync(ruta, { readOnly: true });
  try { return db.prepare(sql).all().map((f) => ({ ...f })); } finally { db.close(); }
};
const saldo = (dir) => leer(dir, "SELECT saldo_centavos AS s FROM tarjeta WHERE etiqueta = 'Roble sint'")[0].s;
const marca = (dir, entidad, campo) => leer(dir, `SELECT fuente, verificado_en FROM verificacion WHERE entidad = '${entidad}' AND campo = '${campo}'`)[0] ?? null;
const sha = (ruta) => (existsSync(ruta) ? createHash("sha256").update(readFileSync(ruta)).digest("hex") : null);
const huellas = (dir) => ({ db: sha(rutasDe(dir).db), store: sha(rutasDe(dir).store) });
const pendientes = (dir, hoy = HOY) => registro.ver(registro.leer(rutasDe(dir), { hoy })).pendientes.lista
  .filter((p) => p.objeto.etiqueta === "roble sint").map((p) => `${p.causa}|${p.alcance}|${p.motivo}`);
const tokenDe = (html, ruta) => html.match(new RegExp(`<form method="post" action="${ruta.replaceAll("/", "\\/")}">[\\s\\S]*?name="token" value="([0-9a-f]{64})"`))?.[1] ?? null;

/** Decir lo que debes hoy por la pantalla: abrir el paso, simular, guardar. Devuelve las tres respuestas. */
async function decirDeudaHoy(a, entidad, etiqueta, bandera, valor) {
  const abierto = await a("POST", RUTAS.registroConfirmar, { entidad, etiqueta });
  const pedido = { entidad, etiqueta, bandera, respuesta: "cambio", [`v.${bandera}`]: valor, [`f.${bandera}`]: "declarado" };
  const sim = await a("POST", RUTAS.registroConfirmarSimular, pedido);
  const guardado = await a("POST", RUTAS.registroConfirmarGuardar, { ...pedido, token: tokenDe(sim.cuerpo, RUTAS.registroConfirmarGuardar) });
  return { abierto, sim, guardado };
}

test("§DH-1 · la tarjeta: lo que dices que debes hoy cuenta desde ya, sin ✓; el estado de antes, cargado tarde, no lo discute", async () => {
  await conHogar(async (dir) => {
    const a = app(dir);
    const abierto = await a("POST", RUTAS.registroConfirmar, { entidad: "tarjeta", etiqueta: "Roble sint" });
    assert.equal(abierto.codigo, 200, abierto.cuerpo);
    const tarjeta = abierto.cuerpo.match(/data-tarjeta="deuda-hoy"[\s\S]*?<\/section>/)?.[0] ?? "";
    assert.match(tarjeta, /¿Cuánto debes hoy\?/);
    assert.match(tarjeta, /tu estado de cuenta de dic 2026 o la app de tu banco lo valida/, "nombra el papel que lo validará");

    const antes = huellas(dir);
    const pedido = { entidad: "tarjeta", etiqueta: "Roble sint", bandera: "saldo", respuesta: "cambio", "v.saldo": "8,000", "f.saldo": "declarado" };
    const sim = await a("POST", RUTAS.registroConfirmarSimular, pedido);
    assert.equal(sim.codigo, 200, sim.cuerpo);
    assert.deepEqual(huellas(dir), antes, "simular no escribe");
    assert.match(sim.cuerpo, /Antes de guardar[\s\S]*?cuenta desde ya como lo que debes hoy, sin ✓/);
    const g = await a("POST", RUTAS.registroConfirmarGuardar, { ...pedido, token: tokenDe(sim.cuerpo, RUTAS.registroConfirmarGuardar) });
    assert.equal(g.codigo, 200, g.cuerpo);
    assert.match(g.cuerpo, /Anotado lo que debes hoy de Roble sint: cuenta desde ya, sin ✓/);
    assert.equal(saldo(dir), 800000, "cuenta desde ya: es la cifra que usa el tablero");
    assert.deepEqual(marca(dir, "tarjeta", "saldo"), { fuente: "declarado", verificado_en: HOY }, "tu palabra, jamás ✓");
    assert.match(g.cuerpo, /data-deuda-hoy="tuya">Lo dijiste el 2 dic: cuenta desde ya, sin ✓, y espera tu estado de cuenta de dic 2026 o la app de tu banco/);
    assert.ok(pendientes(dir).includes("dato-por-confirmar|saldo|solo-declarado"), "el papel sigue midiéndose aparte");

    // El estado de noviembre (cortó el 12 nov) llega tarde: es de ANTES de lo que dijiste. No lo discute.
    const nov = M(dir, ["set-tarjeta", "--etiqueta", "Roble sint", "--saldo", "-", "--fuente", "estado-de-cuenta", "--fecha", "2026-11-12", "--json"], "52,000\n");
    assert.equal(nov.codigo, 0, nov.salida);
    assert.deepEqual(acuse(nov).datos, [{ campo: "saldo", estado: "ajuste" }]);
    assert.equal(saldo(dir), 800000, "lo que dijiste sigue rigiendo");
    assert.ok(!pendientes(dir).some((p) => p.startsWith("diferencia-de-fuentes")), "sin diferencia falsa");
  });
});

test("§DH-2 · el estado cuyo corte ya cubre lo que dijiste lo VALIDA si coincide (✓ del papel)", async () => {
  await conHogar(async (dir) => {
    await decirDeudaHoy(app(dir), "tarjeta", "Roble sint", "saldo", "8,000");
    const dic = M(dir, ["set-tarjeta", "--etiqueta", "Roble sint", "--saldo", "-", "--fuente", "estado-de-cuenta", "--fecha", "2026-12-12", "--json"], "8,000\n", "2026-12-14T17:00:00Z");
    assert.equal(dic.codigo, 0, dic.salida);
    assert.deepEqual(acuse(dic).datos, [{ campo: "saldo", estado: "confirmada" }]);
    assert.deepEqual(marca(dir, "tarjeta", "saldo"), { fuente: "estado-de-cuenta", verificado_en: "2026-12-12" }, "validado: el ✓ es del papel");
    assert.ok(!pendientes(dir, "2026-12-14").some((p) => p.endsWith("|saldo|solo-declarado")), "ya no espera papel");
  });
});

test("§DH-3 · si el estado que lo cubre dice otra cosa, se abre la diferencia y se elige lado a lado en Confirmar", async () => {
  await conHogar(async (dir) => {
    await decirDeudaHoy(app(dir), "tarjeta", "Roble sint", "saldo", "8,000");
    const dic = M(dir, ["set-tarjeta", "--etiqueta", "Roble sint", "--saldo", "-", "--fuente", "estado-de-cuenta", "--fecha", "2026-12-12", "--json"], "9,500\n", "2026-12-14T17:00:00Z");
    assert.equal(dic.codigo, 1, "la puerta dice que el hueco no se cerró");
    assert.deepEqual(acuse(dic).datos, [{ campo: "saldo", estado: "diferencia" }]);
    assert.equal(saldo(dir), 800000, "no cambia sin que elijas");
    assert.ok(pendientes(dir, "2026-12-14").includes("diferencia-de-fuentes|saldo|documento-discrepa"));
    const paso = await app(dir, "2026-12-14")("POST", RUTAS.registroConfirmar, { entidad: "tarjeta", etiqueta: "Roble sint" });
    assert.equal(paso.codigo, 200, paso.cuerpo);
    const dif = paso.cuerpo.match(/data-tarjeta="diferencia" data-campo="saldo"[\s\S]*?<\/section>/)?.[0] ?? "";
    assert.match(dif, /Usar el del estado de cuenta/);
    assert.match(dif, /Mantener el mío/);
    assert.doesNotMatch(paso.cuerpo, /data-tarjeta="deuda-hoy"/, "la diferencia es el lugar donde se contesta: no se duplica");
  });
});

test("§DH-4 · el préstamo: lo que debes hoy también cuenta ya y espera el papel de tu acreedor", async () => {
  await conHogar(async (dir) => {
    const { abierto, guardado } = await decirDeudaHoy(app(dir), "prestamo", "Puente sint", "monto", "44,000");
    assert.equal(abierto.codigo, 200, abierto.cuerpo.replace(/[\s\S]*<main/, "<main").slice(0, 600));
    assert.match(abierto.cuerpo, /data-tarjeta="deuda-hoy" data-campo="monto"/);
    assert.equal(guardado.codigo, 200, guardado.cuerpo);
    assert.equal(leer(dir, "SELECT monto_centavos AS m FROM prestamo")[0].m, 4400000);
    assert.deepEqual(marca(dir, "prestamo", "monto"), { fuente: "declarado", verificado_en: HOY });
    // Un estado del acreedor de ANTES (20 nov) no lo discute; ningún papel se fabrica.
    const viejo = M(dir, ["set-prestamo", "--etiqueta", "Puente sint", "--monto", "-", "--fuente", "estado-de-cuenta", "--fecha", "2026-11-20", "--json"], "45,000\n");
    assert.deepEqual(acuse(viejo).datos, [{ campo: "monto", estado: "ajuste" }]);
    assert.equal(leer(dir, "SELECT monto_centavos AS m FROM prestamo")[0].m, 4400000);
  });
});
