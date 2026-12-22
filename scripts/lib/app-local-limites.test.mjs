// Tests de los LÍMITES por categoría desde «Tu presupuesto» (pieza 2 del plan del presupuesto,
// FC-Entry 056 y 057; el capitán: «Ustedes ponen cada límite; finco propone la cifra y avisa»):
//   · IDENTIDAD app↔terminal: poner un límite por la pantalla deja la MISMA fila que
//     `set-declaracion --clase limite-categoria` con el monto por STDIN, y el monto no viaja en argv;
//   · simular no escribe; un libro que cambió entre simular y guardar ⇒ 409, nada escrito;
//   · lo que va a deuda se mueve exactamente propuesta − límite, y lo guardado dice lo simulado;
//   · las negativas nombradas (monto inválido, deuda, sin categoría) no escriben ni ofrecen editor;
//   · «Usar la propuesta» y «Aceptar todas las propuestas» retiran con una fila fechada;
//   · los avisos salen en el tablero, al anotar, al cargar actividad y en «Tu semana», sin pastilla
//     por categoría y jamás «te quedan»;
//   · en el modo hogar, las rutas de límites son cotidianas: escritura sí, lectura no.
//
// TODO ES SINTÉTICO: el hogar de `tests/fixtures/tablero-hogar` en un temporal.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Raíz de candados PROPIA (recibo 0404): guardar toma el candado del libro y la raíz real queda intocable.
process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "limites-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));

import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { abrirLedgerLectura } from "./ledger.mjs";
import { correr } from "./verificar-receptor.mjs";
import { presupuesto as actoPresupuesto } from "./acciones/presupuesto.mjs";
import { limites as actoLimites } from "./acciones/limites.mjs";
import { GLOSA_DE_ERROR } from "./declaraciones.mjs";
import { CLASES_POR_RUTA } from "./rutas-hogar.mjs";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, abrirEnrolamiento } from "./hogar-disco.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MANT = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const MES = HOY.slice(0, 7);

const conHogar = async (n, fn) => {
  const dirs = Array.from({ length: n }, () => mkdtempSync(join(tmpdir(), "app-limites-")));
  const previo = process.env.FC_REGISTRO_ESCRITURA;
  process.env.FC_REGISTRO_ESCRITURA = join(dirs[0], "invocaciones.log");
  try {
    await sembrarHogar(join(dirs[0], "l.sqlite"), { raiz: RAIZ, variante: "categorias" });
    for (const d of dirs.slice(1)) copyFileSync(join(dirs[0], "l.sqlite"), join(d, "l.sqlite"));
    await fn(...dirs);
  } finally {
    if (previo == null) delete process.env.FC_REGISTRO_ESCRITURA; else process.env.FC_REGISTRO_ESCRITURA = previo;
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  }
};
const rutasDe = (dir) => ({ db: join(dir, "l.sqlite"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") });
const app = (dir, extra = {}) => {
  const ctx = { rutas: rutasDe(dir), raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {}, ...extra };
  return (metodo, ruta, cuerpo = {}, consulta = {}) => manejar({ metodo, ruta, cuerpo, consulta, ctx });
};
const sha = (dir) => createHash("sha256").update(readFileSync(join(dir, "l.sqlite"))).digest("hex");
const declaraciones = (dir) => {
  const db = abrirLedgerLectura(join(dir, "l.sqlite"));
  try { return db.prepare("SELECT clase, sujeto, mes, centavos, declarado_en FROM declaracion WHERE clase = 'limite-categoria' ORDER BY id").all().map((x) => ({ ...x })); } finally { db.close(); }
};
/** La terminal: la MISMA orden que el acto, el monto por STDIN. */
const enLaTerminal = (dir, sujeto, monto) => spawnSync(process.execPath, [MANT, "set-declaracion", "--clase", "limite-categoria", "--sujeto", sujeto, "--mes", MES, "--fecha", HOY, ...(monto == null ? ["--retirar"] : []), "--db", join(dir, "l.sqlite")], { input: monto == null ? "" : `${monto}\n`, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
const lecturaDe = (dir) => actoPresupuesto.ver(actoPresupuesto.leer({ ...rutasDe(dir), raiz: dir }, { hoy: HOY })).presupuesto;

const DESESC = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESC[m]);
const texto = (h) => desescapar(h.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
const formularios = (html) => [...html.matchAll(/<form(?: class="[^"]*")? method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({ action, dentro, campos: ocultos(dentro) }));
const ocultos = (dentro) => Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)]));
const formDe = (html, action, campos) => {
  const f = formularios(html).find((x) => x.action === action && Object.entries(campos).every(([k, v]) => x.campos[k] === v));
  assert.ok(f, `no hay formulario ${action} ${JSON.stringify(campos)}`);
  return f;
};
const filaDe = (html, categoria) => (html.match(new RegExp(`<li[^>]*data-categoria="${categoria.replaceAll(".", "\\.")}"[^>]*>[\\s\\S]*?</li>`)) ?? [""])[0];

/** Abrir «Poner límite» de una fila, escribir el monto y simular, como lo haría el capitán. */
function simularDesdeLaFila(p, categoria, monto) {
  const g = p("GET", RUTAS.presupuesto);
  assert.equal(g.codigo, 200, g.cuerpo.slice(0, 300));
  const f = formDe(filaDe(g.cuerpo, categoria), RUTAS.presupuestoLimitesSimular, { op: "poner", categoria });
  assert.match(f.dentro, /<input name="monto" inputmode="decimal"/);
  return p("POST", RUTAS.presupuestoLimitesSimular, { ...f.campos, monto });
}
/** Guardar lo simulado: el formulario de la simulación, tal cual. */
const guardarLoSimulado = (p, sim) => p("POST", RUTAS.presupuestoLimitesGuardar, formDe(sim.cuerpo, RUTAS.presupuestoLimitesGuardar, {}).campos);

test("poner un límite desde la app deja la MISMA fila que la terminal, y el monto no viaja en argv", async () => {
  await conHogar(2, async (dir, terminal) => {
    const vistos = [];
    const ejecutar = (args, opciones) => { vistos.push({ args, entrada: opciones?.entrada ?? null }); return correr(args, opciones); };
    const p = app(dir, { ejecutar, quien: "pareja:mac" });
    const antes = sha(dir);
    const sim = simularDesdeLaFila(p, "gasto.restaurantes", "1000.50");
    assert.equal(sim.codigo, 200, sim.cuerpo.slice(0, 400));
    assert.equal(sha(dir), antes, "simular no escribe");
    assert.match(texto(sim.cuerpo), /Antes de guardar · simulado Pondrías tu límite de Restaurantes en \$1,000\.50 al mes, desde oct 2026\./);
    const r = await guardarLoSimulado(p, sim);
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 400));
    assert.match(texto(r.cuerpo), /✓ Tu límite de Restaurantes ahora es \$1,000\.50 al mes, desde oct 2026\./);

    assert.equal(enLaTerminal(terminal, "gasto.restaurantes", "1000.50").status, 0);
    assert.deepEqual(declaraciones(dir), [{ clase: "limite-categoria", sujeto: "gasto.restaurantes", mes: MES, centavos: 100050, declarado_en: HOY }]);
    assert.deepEqual(declaraciones(dir), declaraciones(terminal), "la app y la terminal dejan la misma fila");
    assert.equal(sha(dir), sha(terminal), "y el mismo libro, byte a byte");
    assert.equal(vistos.length, 1);
    assert.equal(vistos[0].entrada, "1000.50\n", "el monto va por STDIN");
    // The script path and the ledger sit under the checkout and temp folders, whose names can hold 1000
    // (a folder named after a task code); only the other arguments can carry the amount.
    const ownPaths = [MANT, join(dir, "l.sqlite")];
    assert.ok(!vistos[0].args.filter((a) => !ownPaths.includes(a)).some((a) => /1000|100050/.test(a)), "the amount does not travel in the child's arguments");

    // La fila ya dice «tu límite», con su palabra y su raya en el límite.
    const fila = filaDe(r.cuerpo, "gasto.restaurantes");
    assert.match(texto(fila), /recortable · tu límite · finco propone \$1,080/);
    assert.match(texto(fila), /\$900 de \$1,000\.50 ! cerca · 90%/);
    assert.match(fila, /class="pr-ref pr-propuesta"/);

    // A1: el hijo escribió como la sesión de la app, y lo escrito es una declaración.
    const log = readFileSync(process.env.FC_REGISTRO_ESCRITURA, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const hijos = log.filter((x) => x.via === "app-local" && x.escrito);
    assert.deepEqual(hijos.map((x) => [x.comando, x.quien, x.dispositivo, x.entidad]), [["onboarding-mantenimiento set-declaracion", "pareja", "mac", "declaracion"]]);
  });
});

test("un libro que cambió entre simular y guardar ⇒ 409 y nada escrito", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    const sim = simularDesdeLaFila(p, "gasto.restaurantes", "1000");
    assert.equal(enLaTerminal(dir, "gasto.viajes", "2000").status, 0, "otra mano declara en el medio");
    const antes = sha(dir);
    const r = await guardarLoSimulado(p, sim);
    assert.equal(r.codigo, 409, r.cuerpo.slice(0, 300));
    assert.equal(sha(dir), antes);
    assert.deepEqual(declaraciones(dir).map((d) => d.sujeto), ["gasto.viajes"]);
  });
});

test("lo que va a deuda se mueve propuesta − límite al centavo, y lo guardado dice lo simulado", async () => {
  await conHogar(1, async (dir) => {
    const antes = lecturaDe(dir);
    const propuesta = antes.por_categoria.libres.find((f) => f.categoria === "gasto.restaurantes").referencia_centavos;
    const est = actoLimites.leer({ ...rutasDe(dir), raiz: dir }, { hoy: HOY });
    for (const limite of [propuesta - 7950, propuesta + 12000]) {
      const plan = actoLimites.simular(est, { op: "poner", categoria: "gasto.restaurantes", monto: (limite / 100).toFixed(2) });
      assert.equal(plan.ok, true);
      assert.equal(plan.antes.a_deuda.centavos, antes.a_deuda.centavos);
      assert.equal(plan.despues.a_deuda.centavos - plan.antes.a_deuda.centavos, propuesta - limite, `límite ${limite}`);
      assert.deepEqual(plan.despues.categorias, [{ categoria: "gasto.restaurantes", fuente: "limite", rige_centavos: limite, propuesta_centavos: propuesta }]);
    }
    const p = app(dir);
    const sim = simularDesdeLaFila(p, "gasto.restaurantes", ((propuesta - 7950) / 100).toFixed(2));
    assert.match(texto(sim.cuerpo), /A deudas al mes en el plan \$[\d,]+\.\d\d \$[\d,]+\.\d\d \(\+\$79\.50\)/);
    assert.equal((await guardarLoSimulado(p, sim)).codigo, 200);
    assert.equal(lecturaDe(dir).a_deuda.centavos, antes.a_deuda.centavos + 7950, "lo guardado es lo que la simulación prometió");
  });
});

test("las negativas nombradas no escriben, y deuda y sin categoría no ofrecen editor", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    const antes = sha(dir);
    for (const monto of ["-5", "abc", ""]) {
      const r = await p("POST", RUTAS.presupuestoLimitesSimular, { op: "poner", categoria: "gasto.restaurantes", monto });
      assert.match(texto(r.cuerpo), /✗ No se hizo nada el límite es un monto en pesos, 0 o más/, `monto «${monto}»`);
      assert.match(r.cuerpo, /<details class="pr-editar" open>/, "el editor de esa fila vuelve abierto con lo tecleado");
      assert.doesNotMatch(r.cuerpo, new RegExp(`action="${RUTAS.presupuestoLimitesGuardar}"`), "sin simulación no hay botón de guardar");
    }
    const g = await p("GET", RUTAS.presupuesto);
    for (const [categoria, motivo] of [["gasto.comisiones", "limite-en-deuda"], ["sin-categoria", "limite-en-sin-categoria"]]) {
      assert.ok(filaDe(g.cuerpo, categoria), `la fila ${categoria} está`);
      assert.doesNotMatch(filaDe(g.cuerpo, categoria), /pr-editar|<form/, `${categoria} no ofrece editor`);
      const r = await p("POST", RUTAS.presupuestoLimitesSimular, { op: "poner", categoria, monto: "500" });
      assert.ok(texto(r.cuerpo).includes(`✗ No se hizo nada ${GLOSA_DE_ERROR[motivo]}`), `${categoria}: ${motivo}`);
      assert.doesNotMatch(r.cuerpo, new RegExp(`action="${RUTAS.presupuestoLimitesGuardar}"`));
      const forjado = await p("POST", RUTAS.presupuestoLimitesGuardar, { op: "poner", categoria, monto: "500", token: "a".repeat(64) });
      assert.equal(forjado.codigo, 409, categoria);
    }
    assert.equal(sha(dir), antes);
  });
});

test("«Usar la propuesta» y «Aceptar todas las propuestas» retiran con una fila fechada y vuelven a lo de sin límites", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    const sinLimites = lecturaDe(dir).a_deuda.centavos;
    const g0 = await p("GET", RUTAS.presupuesto);
    assert.doesNotMatch(g0.cuerpo, /Aceptar todas las propuestas/, "sin límites no se ofrece");
    const antes = sha(dir);
    const forjado = await p("POST", RUTAS.presupuestoLimitesSimular, { op: "todas" });
    assert.match(texto(forjado.cuerpo), /no tienes límites propios este mes/);
    assert.equal(sha(dir), antes);

    for (const [sujeto, monto] of [["gasto.restaurantes", "800"], ["gasto.viajes", "1500"]]) assert.equal(enLaTerminal(dir, sujeto, monto).status, 0);
    const g1 = await p("GET", RUTAS.presupuesto);
    const usar = formDe(filaDe(g1.cuerpo, "gasto.restaurantes"), RUTAS.presupuestoLimitesSimular, { op: "propuesta", categoria: "gasto.restaurantes" });
    assert.match(usar.dentro, /Usar la propuesta \(\$1,080\)/);
    const sim1 = await p("POST", RUTAS.presupuestoLimitesSimular, usar.campos);
    assert.match(texto(sim1.cuerpo), /Restaurantes volvería a la propuesta de finco \(\$1,080 al mes\), desde oct 2026\./);
    assert.match(texto((await guardarLoSimulado(p, sim1)).cuerpo), /✓ Restaurantes vuelve a la propuesta de finco desde oct 2026\./);

    const g2 = await p("GET", RUTAS.presupuesto);
    const todas = formDe(g2.cuerpo, RUTAS.presupuestoLimitesSimular, { op: "todas" });
    const sim2 = await p("POST", RUTAS.presupuestoLimitesSimular, todas.campos);
    const viejo = formDe(sim2.cuerpo, RUTAS.presupuestoLimitesGuardar, {}).campos;
    const r = await p("POST", RUTAS.presupuestoLimitesGuardar, viejo);
    assert.match(texto(r.cuerpo), /✓ Tu categoría con límite vuelve a la propuesta de finco desde oct 2026\./);

    assert.deepEqual(declaraciones(dir).slice(-2), [
      { clase: "limite-categoria", sujeto: "gasto.restaurantes", mes: MES, centavos: null, declarado_en: HOY },
      { clase: "limite-categoria", sujeto: "gasto.viajes", mes: MES, centavos: null, declarado_en: HOY },
    ]);
    assert.equal(lecturaDe(dir).a_deuda.centavos, sinLimites, "sin límites que rijan, lo que va a deuda es el de antes");
    for (const c of ["gasto.restaurantes", "gasto.viajes"]) assert.match(texto(filaDe(r.cuerpo, c)), /recortable · finco propone/);
    const despues = sha(dir);
    assert.equal((await p("POST", RUTAS.presupuestoLimitesGuardar, viejo)).codigo, 409, "un retiro con token viejo no escribe");
    assert.equal(sha(dir), despues);
  });
});

test("los avisos salen en el tablero, al anotar, al cargar actividad y en «Tu semana»; sin pastilla y sin «te quedan»", async () => {
  await conHogar(1, async (dir) => {
    // Viajes lleva $2,600 y Restaurantes $900 en octubre: con $1,000 de límite, uno pasado y otro cerca.
    for (const sujeto of ["gasto.viajes", "gasto.restaurantes"]) assert.equal(enLaTerminal(dir, sujeto, "1000").status, 0);
    const allowlist = join(dir, "cuentas.json");
    writeFileSync(allowlist, JSON.stringify({ cuentas: { "-00001": "bbva" } }));
    const p = app(dir, { rutas: { ...rutasDe(dir), actividadAllowlist: allowlist } });

    const t = (await p("GET", RUTAS.tablero)).cuerpo;
    const panel = t.slice(t.indexOf('data-seccion="t-presupuesto"'), t.indexOf("data-seccion=", t.indexOf('data-seccion="t-presupuesto"') + 10));
    assert.match(texto(panel), /Viajes : llevas \$2,600 de \$1,000 · ✕ pasado · 260% Restaurantes : llevas \$900 de \$1,000 · ! cerca · 90%/);
    assert.equal((panel.match(/class="pill /g) ?? []).length, 0, "sin pastilla por categoría");
    assert.equal((panel.match(/data-aviso-limite=/g) ?? []).length, 2, "Entretenimiento no tiene límite: no avisa");

    const campos = { op: "anotar", medio: "efectivo", fecha: HOY, importe: "150", moneda: "MXN", concepto: "cena sintética", categoria: "gasto.restaurantes" };
    const simA = await p("POST", RUTAS.anotarSimular, campos);
    assert.doesNotMatch(simA.cuerpo, /data-avisos-limite/, "revisar no es el resultado");
    const anotado = await p("POST", RUTAS.anotarGuardar, { ...campos, token: formDe(simA.cuerpo, RUTAS.anotarGuardar, {}).campos.token });
    assert.equal(anotado.codigo, 200, anotado.cuerpo.slice(0, 300));
    assert.match(texto(anotado.cuerpo), /Tus límites este mes Viajes : llevas \$2,600 de \$1,000 · ✕ pasado · 260%/);

    const csv = `Fecha,Descripción,Cuenta,Importe\n05 Oct 2026,COMPRA SINTÉTICA,-00001,15.00`;
    const simC = await p("POST", RUTAS.actividadCsvSimular, { csv });
    const cargada = await p("POST", RUTAS.actividadCsvGuardar, { csv, token: /name="token" value="([0-9a-f]{64})"/.exec(simC.cuerpo)?.[1] });
    assert.equal(cargada.codigo, 200, cargada.cuerpo.slice(0, 300));
    assert.match(cargada.cuerpo, /<section class="caja" data-avisos-limite><h2>Tus límites este mes<\/h2>/);
    assert.match(texto(cargada.cuerpo), /Tus límites este mes (Viajes|Restaurantes) : llevas \$[\d,]+ de \$1,000 · /);

    const semana = await p("GET", RUTAS.semana);
    assert.equal(semana.codigo, 200, semana.cuerpo.slice(0, 300));
    assert.match(texto(semana.cuerpo), /Tus límites este mes (Viajes|Restaurantes) : llevas \$[\d,]+ de \$1,000 · /);

    for (const h of [t, anotado.cuerpo, cargada.cuerpo, semana.cuerpo]) {
      assert.doesNotMatch(texto(h), /te quedan/i);
      assert.doesNotMatch(texto(h), /Entretenimiento : llevas/, "sin límite propio no avisa, aunque vaya al 83 % de su propuesta");
    }
  });
});

test("modo hogar: simular y guardar un límite son cotidianos — escritura sí, lectura no", async (t) => {
  for (const r of [RUTAS.presupuestoLimitesSimular, RUTAS.presupuestoLimitesGuardar]) assert.equal(CLASES_POR_RUTA[`POST ${r}`], "cotidiana", r);
  const raiz = mkdtempSync(join(tmpdir(), "fc-hogar-limites-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700 });
  await sembrarHogar(config.rutas.db, { raiz: RAIZ });
  const pareja = "pareja@ejemplo.invalid";
  const personas = (rol) => [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }, { login: pareja, persona: "pareja", nombre: "Pareja sintética", rol }];
  guardarPersonas(config.dir, personas("lectura"));
  const ahora = new Date("2026-10-06T18:00:00Z");
  const despachados = [];
  const manejador = crearManejadorHogar({ config, apagar() {}, quienEs: () => ({ id: "nodo-sint", login: pareja }), reloj: () => ahora,
    version() {}, despachar: (x) => { despachados.push({ ruta: x.ruta, quien: x.ctx.quien, via: x.ctx.via }); return { codigo: 200, cuerpo: "despachado" }; } });
  const cabeceras = { host: `${NOMBRE_SINT}:8094`, origin: `http://${NOMBRE_SINT}:8094`, "tailscale-user-login": pareja, "x-forwarded-for": "100.64.0.2" };
  const pedir = (ruta) => manejador({ metodo: "POST", ruta, cuerpo: { op: "poner", categoria: "gasto.restaurantes", monto: "800" }, remoto: "127.0.0.1", cabeceras });
  abrirEnrolamiento(config.dir, "pareja", "CODIGO-SINTETICO", ahora);
  const e = await manejador({ metodo: "POST", ruta: "/entrar", cuerpo: { codigo: "CODIGO-SINTETICO" }, remoto: "127.0.0.1", cabeceras });
  cabeceras.cookie = e.cabeceras["set-cookie"].split(";")[0];

  for (const r of [RUTAS.presupuestoLimitesSimular, RUTAS.presupuestoLimitesGuardar]) assert.equal((await pedir(r)).codigo, 403, `lectura: ${r}`);
  assert.equal(despachados.length, 0, "la sesión de lectura no llega al despacho");
  guardarPersonas(config.dir, personas("escritura"));
  for (const r of [RUTAS.presupuestoLimitesSimular, RUTAS.presupuestoLimitesGuardar]) assert.equal((await pedir(r)).codigo, 200, `escritura: ${r}`);
  assert.deepEqual(despachados.map((x) => x.ruta), [RUTAS.presupuestoLimitesSimular, RUTAS.presupuestoLimitesGuardar]);
  for (const x of despachados) { assert.match(x.quien, /^pareja:d-[0-9a-f]+$/); assert.equal(x.via, "hogar"); }
});
