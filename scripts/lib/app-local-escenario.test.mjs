// Tests de «Armar escenario» en la app local (recibo 0331), sobre el hogar SINTÉTICO del tablero:
//   · `/escenario` dibuja el plan vigente y el escenario del formulario, SIN JavaScript; mirar y
//     recalcular NO escriben (huella del libro igual);
//   · el plan vigente de la página ES el del tablero (un solo juez) y con sus valores la frase dice
//     «tu plan tal cual»;
//   · un campo que no se entiende vuelve tal cual con su glosa, y no se calcula nada;
//   · «Usar este escenario» SIMULA (el botón de guardar sólo existe tras simular, con su TOKEN) y
//     guardar deja el libro BYTE A BYTE como `sh ops/presupuesto.sh declarar` con los mismos
//     porcentajes; lo que no tiene declaración no se escribe y se dice por qué;
//   · un libro que cambió entre simular y guardar ⇒ 409 `simulacion-caducada`, nada escrito;
//   · la portada y el tablero la enlazan.
//
// TODO ES SINTÉTICO: el hogar de `tests/fixtures/tablero-hogar` en un temporal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, copyFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS, validarEstado, ORDENES_DE_ESCENARIO_APP, VARIABLES_DE_ESCENARIO, CLASES_DE_HUECO } from "./app-local/contrato.mjs";
import { ORDENES_DE_ESCENARIO, NO_SE_GUARDA, GUARDABLES } from "./escenario.mjs";
import { escenario as acto, argumentosDeDeclaracion, GLOSAS_DE_ESCENARIO } from "./acciones/escenario.mjs";
import { GLOSAS_DE_ACCION } from "./acciones/comun.mjs";
import { mesCorto } from "./nombres-del-hogar.mjs";
import { fraseDeDiferencia } from "./app-local/pantallas/escenario.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

const conHogar = async (n, fn) => {
  const dirs = Array.from({ length: n }, () => mkdtempSync(join(tmpdir(), "app-escenario-")));
  try {
    await sembrarHogar(join(dirs[0], "l.sqlite"), { raiz: RAIZ, variante: "completo" });
    for (const d of dirs.slice(1)) copyFileSync(join(dirs[0], "l.sqlite"), join(d, "l.sqlite"));
    await fn(...dirs);
  } finally { for (const d of dirs) rmSync(d, { recursive: true, force: true }); }
};
const rutas = (dir) => ({ db: join(dir, "l.sqlite"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") });
const app = (dir, extra = {}) => {
  const ctx = { rutas: rutas(dir), raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {}, ...extra };
  return (metodo, ruta, cuerpo = {}, consulta = {}) => manejar({ metodo, ruta, cuerpo, consulta, ctx });
};
const sha = (dir) => createHash("sha256").update(readFileSync(join(dir, "l.sqlite"))).digest("hex");
const declararEnLaTerminal = (dir, entrada) => execFileSync("bash", [join(RAIZ, "ops", "presupuesto.sh"), "declarar"], {
  cwd: RAIZ, encoding: "utf8", env: { ...env, FC_DB: join(dir, "l.sqlite"), FC_HOY: HOY }, input: entrada, stdio: ["pipe", "pipe", "pipe"],
});

const DESESC = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESC[m]);
const formularios = (html) => [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({ action, dentro }));
const formDe = (html, action) => formularios(html).find((x) => x.action === action) ?? null;
const ocultos = (dentro) => Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)]));
const texto = (h) => desescapar(h.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
const frase = (h) => texto(/<p class="esc-frase[^"]*"[^>]*>([\s\S]*?)<\/p>/.exec(h)?.[1] ?? "").trim();

test("contrato: los vocabularios repetidos son los MISMOS del motor; cada negativa tiene su glosa", () => {
  assert.deepEqual([...ORDENES_DE_ESCENARIO_APP], [...ORDENES_DE_ESCENARIO]);
  for (const k of [...Object.keys(NO_SE_GUARDA), ...Object.keys(GUARDABLES)]) assert.ok(VARIABLES_DE_ESCENARIO.includes(k), k);
  for (const c of ["escenario-rechazado", "escenario-rechazo", "escenario-ilegible"]) assert.ok(CLASES_DE_HUECO.includes(c), c);
  for (const c of ["escenario-rechazado", "escenario-rechazo"]) assert.ok(GLOSAS_DE_ACCION[c].length > 20, c);
  for (const g of Object.values(GLOSAS_DE_ESCENARIO)) assert.doesNotMatch(g, /\b(querés|tenés|podés|elegí|movés)\b/, "de tú");
});

test("/escenario: el plan vigente y el escenario, sin JavaScript; con tus valores, «tu plan tal cual» y el plan ES el del tablero", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    const antes = sha(dir);
    const r = p("GET", RUTAS.escenario);
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 400));
    const h = r.cuerpo;
    assert.doesNotMatch(h, /<script/i, "la app no lleva JavaScript");
    assert.ok(formDe(h, RUTAS.escenario), "los controles son un formulario que el servidor recalcula");
    assert.match(h, /<button type="submit">Recalcular<\/button>/);
    assert.equal(frase(h), "Con estos valores es tu plan tal cual.");
    assert.match(h, /<figure class="grafica"><svg [^>]*aria-label="Tu deuda, mes a mes"/, "la gráfica no repite su título (el panel ya lo dice)");
    assert.match(texto(h), /Gasto libre por día \$[\d,]+ – \$[\d,]+ \$[\d,]+ – \$[\d,]+/, "el diario es un RANGO, en pesos redondos");
    assert.doesNotMatch(texto(h), /\$[\d,]+\.\d{2}|≈\d/, "nada se paga aquí: pesos redondos y sin marcas ≈n (D1 = a)");
    assert.doesNotMatch(texto(h), /\bsh ops\/|node scripts\//, "ningún comando en pantalla");
    assert.equal(formDe(h, RUTAS.escenarioGuardar), null, "un botón de guardar sin simulación no existe");
    // The active plan and its dashboard projection must agree for the same adjustment level.
    const est = acto.leer({ ...rutas(dir), raiz: dir }, { hoy: HOY });
    const libre = est.base.vigente.libre_en;
    assert.ok(libre, "el hogar completo queda libre en algún mes");
    const t = p("GET", RUTAS.tablero).cuerpo;
    const projection = /data-kpi="libre"><div class="s">([^<]+)(?:<span\b[^>]*>[^<]*<\/span>)?<\/div><div class="v">([^<]+)<\/div>/.exec(t);
    assert.equal(projection?.[1].trim(), `Libre de deudas · nivel ${est.base.vigente.nivel.nombre}`, "the dashboard shows the active level");
    assert.equal(projection[2], mesCorto(libre), "the dashboard projection shows the active plan's debt-free month");
    assert.match(texto(h), new RegExp(`Quedas libre de deudas Tu plan · en \\d+ meses? ${mesCorto(libre)}`), "y la página lo dice como «Tu plan»");
    // «Plan» es UN destino (FIC-48 pregunta 4 = juntar): la barra y la portada abren en Presupuesto, y el
    // selector de Plan lleva al escenario desde ambas vistas.
    const portada = p("GET", RUTAS.portada).cuerpo;
    assert.match(portada, new RegExp(`<li><a href="${RUTAS.presupuesto}"><span class="por-que">Plan<`), "«Tus tareas» tiene el renglón «Plan»");
    assert.ok(!portada.includes(`<li><a href="${RUTAS.escenario}"`), "y ningún renglón aparte para Armar escenario");
    assert.match(h, /<title>finco · plan · armar escenario<\/title>/, "la pestaña dice Plan, como el encabezado");
    assert.match(p("GET", RUTAS.presupuesto).cuerpo, /<title>finco · plan · presupuesto<\/title>/);
    assert.match(p("GET", RUTAS.presupuesto).cuerpo, new RegExp(`<nav class="k-selector" aria-label="Vistas de Plan"><a href="${RUTAS.presupuesto}" aria-current="page">Presupuesto</a><a href="${RUTAS.escenario}">Armar escenario</a></nav>`), "Presupuesto ofrece Armar escenario");
    assert.match(h, new RegExp(`<a href="${RUTAS.presupuesto}">Presupuesto</a><a href="${RUTAS.escenario}" aria-current="page">Armar escenario</a>`), "Armar escenario ofrece volver a Presupuesto");
    assert.match(h, /<h1>Plan · Armar escenario<\/h1>/);
    assert.match(h, new RegExp(`<a (?:class="destino" )?href="${RUTAS.presupuesto}" aria-current="page">`), "Plan se marca en la barra también desde el escenario");
    assert.equal(sha(dir), antes, "mirar no escribe");
  });
});

test("Recalcular: mover el nivel cambia el escenario, dice la diferencia y NO escribe", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    const antes = sha(dir);
    const r = p("POST", RUTAS.escenario, { nivel: "30", extra: "2,000" });
    assert.equal(r.codigo, 200);
    assert.match(frase(r.cuerpo), /^(El mismo mes|\d+ meses? (antes|después)) · (lo mismo de intereses|\$[\d,]+ (menos|más) de intereses)$/);
    assert.match(r.cuerpo, /name="nivel"[^>]*value="30"/, "el control vuelve con lo que moviste");
    assert.ok(formDe(r.cuerpo, RUTAS.escenarioSimular), "«Usar este escenario» simula primero");
    assert.match(texto(r.cuerpo), /No se guarda el abono extra:/, "lo que no tiene declaración se dice antes de usar");
    assert.equal(sha(dir), antes, "recalcular no escribe");
  });
});

test("Si dejas de pagar (D2 = b, recibo 0387): la baja dice lo que deja de salir aparte de lo que suma el plan, no se guarda y NO escribe", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    const antes = sha(dir);
    const vig = p("GET", RUTAS.escenario).cuerpo;
    assert.match(vig, /<details class="esc-suelto"><summary>Si dejas de pagar · \d+ categorías<\/summary>/, "cerrado mientras no muevas nada");
    assert.match(vig, /name="baja\.gasto\.comisiones"/);
    assert.doesNotMatch(vig, /name="baja\.gasto\.despensa"/, "lo necesario no se da de baja");
    const r = p("POST", RUTAS.escenario, { "baja.gasto.comisiones": "100" });
    assert.equal(r.codigo, 200);
    assert.match(texto(r.cuerpo), /Dejan de salir \$100 al mes si de verdad lo cancelas\./);
    assert.match(r.cuerpo, /name="baja\.gasto\.comisiones"[^>]*value="100"/, "el control vuelve con lo que moviste");
    assert.match(texto(r.cuerpo), /No se guarda lo que dejas de pagar:/);
    const usar = formDe(r.cuerpo, RUTAS.escenarioSimular);
    assert.equal(usar, null, "sólo una baja: nada que usar como plan");
    const cero = p("POST", RUTAS.escenario, { "baja.gasto.comisiones": "0" });
    assert.equal(frase(cero.cuerpo), "Con estos valores es tu plan tal cual.", "baja = 0 ≡ tu plan");
    const ajena = p("POST", RUTAS.escenario, { "baja.gasto.despensa": "100" });
    assert.match(texto(ajena.cuerpo), /✗ .+: esa categoría no tiene gasto medido que se pueda dar de baja/, "una baja sin control se dice, no se ignora");
    assert.equal(sha(dir), antes, "mirar la baja no escribe");
  });
});

test("un campo que no se entiende vuelve TAL CUAL con su glosa, y no se calcula nada", async () => {
  await conHogar(1, async (dir) => {
    const r = app(dir)("POST", RUTAS.escenario, { nivel: "ciento", extra: "100" });
    assert.equal(r.codigo, 200);
    assert.match(r.cuerpo, /name="nivel"[^>]*value="ciento"/);
    assert.match(texto(r.cuerpo), /✗ escribe un porcentaje entero de 0 a 100/);
    assert.match(texto(r.cuerpo), /hay variables que no se entienden/);
    assert.equal(frase(r.cuerpo), "", "sin variables que se entiendan no hay frase");
    assert.equal(formDe(r.cuerpo, RUTAS.escenarioSimular), null, "ni botón de usar");
  });
});

test("IDENTIDAD app↔terminal: «Usar este escenario» guarda nivel, mixto y sin categoría BYTE A BYTE como `ops/presupuesto.sh declarar`", async () => {
  await conHogar(2, async (dirApp, dirMano) => {
    const p = app(dirApp);
    const antes = sha(dirApp);
    const recalc = p("POST", RUTAS.escenario, { nivel: "30", mixto: "70", sincat: "40", colchon: "1" });
    const usar = formDe(recalc.cuerpo, RUTAS.escenarioSimular);
    const sim = p("POST", RUTAS.escenarioSimular, ocultos(usar.dentro));
    assert.equal(sim.codigo, 200, texto(sim.cuerpo).slice(0, 400));
    assert.equal(sha(dirApp), antes, "simular no escribe");
    assert.match(texto(sim.cuerpo), /Antes de guardar · simulado/);
    assert.match(texto(sim.cuerpo), /No se guarda el colchón:/, "lo que no tiene declaración se dice y no se escribe");
    const guardar = formDe(sim.cuerpo, RUTAS.escenarioGuardar);
    assert.ok(guardar, "tras simular, el botón de guardar existe");
    const campos = ocultos(guardar.dentro);
    assert.match(campos.token, /^[0-9a-f]{64}$/);
    const g = await p("POST", RUTAS.escenarioGuardar, campos);
    assert.equal(g.codigo, 200, texto(g.cuerpo).slice(0, 400));
    assert.match(texto(g.cuerpo), /✓ Guardado como tu plan: Gasto libre que conservas 30 % · De lo mixto, necesario 70 % · De lo sin categoría, necesario 40 %/);
    declararEnLaTerminal(dirMano, "30\n70\n40\n");
    assert.equal(sha(dirApp), sha(dirMano), "el libro de la app y el de la terminal, byte a byte");
    // Y lo guardado ya es tu plan: con las mismas variables (menos el colchón), la frase dice «tal cual».
    const despues = p("POST", RUTAS.escenario, { nivel: "30", mixto: "70", sincat: "40" });
    assert.equal(frase(despues.cuerpo), "Con estos valores es tu plan tal cual.");
  });
});

test("el porcentaje viaja por STDIN; el argv del hijo es el de la terminal sin cifras", async () => {
  await conHogar(1, async (dir) => {
    const est = acto.leer({ ...rutas(dir), raiz: dir }, { hoy: HOY });
    const plan = acto.simular(est, { nivel: "30" });
    assert.equal(plan.ok, true, JSON.stringify(plan).slice(0, 300));
    const vistos = [];
    const r = await acto.aplicar(plan, { token: plan.token }, async (args, o) => { vistos.push({ args, entrada: o.entrada }); return { codigo: 0, stdout: "onboarding-mantenimiento: DECLARADO — nivel-de-ajuste\n" }; });
    assert.equal(r.ok, true);
    assert.equal(vistos.length, 1, "sólo lo que se movió");
    assert.deepEqual(vistos[0].args.slice(1), ["set-declaracion", "--clase", "nivel-de-ajuste", "--mes", HOY.slice(0, 7), "--fecha", HOY, "--db", join(dir, "l.sqlite")]);
    assert.deepEqual(vistos[0].args, argumentosDeDeclaracion(plan.declaraciones[0], join(dir, "l.sqlite")));
    assert.equal(vistos[0].entrada, "30\n");
    assert.ok(!vistos[0].args.includes("30"));
  });
});

test("token: un libro que cambió entre simular y guardar ⇒ 409 `simulacion-caducada`, nada escrito", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    const sim = p("POST", RUTAS.escenarioSimular, { nivel: "30" });
    const campos = ocultos(formDe(sim.cuerpo, RUTAS.escenarioGuardar).dentro);
    declararEnLaTerminal(dir, "100\n\n\n");
    const huella = sha(dir);
    const g = await p("POST", RUTAS.escenarioGuardar, campos);
    assert.equal(g.codigo, 409);
    assert.match(g.cuerpo, /data-hueco="simulacion-caducada"/);
    assert.equal(sha(dir), huella, "nada escrito");
    const sinToken = await p("POST", RUTAS.escenarioGuardar, { nivel: "30" });
    assert.equal(sinToken.codigo, 400);
  });
});

test("sólo lo que no se guarda: la simulación lo dice y no hay botón de guardar", async () => {
  await conHogar(1, async (dir) => {
    const p = app(dir);
    const antes = sha(dir);
    const sim = p("POST", RUTAS.escenarioSimular, { extra: "500", orden: "manual" });
    assert.equal(sim.codigo, 200);
    assert.match(texto(sim.cuerpo), /No se hizo nada/);
    assert.match(texto(sim.cuerpo), /no moviste nada que se guarde/);
    assert.equal(formDe(sim.cuerpo, RUTAS.escenarioGuardar), null);
    assert.equal(sha(dir), antes);
  });
});

test("el estado de la página cumple su contrato FAIL-CLOSED (un monto flotante o un motivo sin glosa no se dibujan)", async () => {
  await conHogar(1, async (dir) => {
    const est = acto.leer({ ...rutas(dir), raiz: dir }, { hoy: HOY });
    const e = { version: 1, pagina: "escenario", huecos: [], acuse: null, simulacion: null, ...acto.ver(est, { nivel: "30" }) };
    assert.deepEqual(validarEstado(e), []);
    assert.ok(validarEstado({ ...e, escenario: { ...e.escenario, interes_centavos: 12.5 } }).some((x) => x.includes("interes_centavos")));
    assert.ok(validarEstado({ ...e, escenario: { ...e.escenario, motivo: "algo-raro" } }).some((x) => x.includes("motivo-sin-glosa")));
    assert.ok(validarEstado({ ...e, simulacion: { ok: true, token: "corto" } }).some((x) => x.includes("sin-token")));
    assert.ok(validarEstado({ ...e, movidas: [{ variable: "extra", guardable: false, glosa: "" }] }).some((x) => x.includes("sin-porque")));
    assert.ok(validarEstado({ ...e, escenario: { ...e.escenario, bajas: [{ categoria: "gasto.comisiones", centavos: 10.5, menos_al_mes_centavos: 10 }] } }).some((x) => x.includes("bajas-sin-forma")));
  });
});

test("la pastilla de la diferencia sólo REPITE las direcciones del acto: tono por acuerdo, neutra si tiran opuestas", () => {
  const d = (meses_direccion, interes_direccion) => ({ meses: 1, meses_direccion, interes_centavos: 75_449, interes_direccion });
  const m = [{ variable: "nivel" }];
  assert.deepEqual(fraseDeDiferencia(d("antes", "menos"), m), { texto: "1 mes antes · $754 menos de intereses", tono: "bien" });
  assert.equal(fraseDeDiferencia(d("igual", "menos"), m).tono, "bien");
  assert.equal(fraseDeDiferencia(d("despues", "mas"), m).tono, "mal");
  assert.equal(fraseDeDiferencia(d("antes", "mas"), m).tono, "", "direcciones opuestas: sin tono");
  assert.equal(fraseDeDiferencia(d("igual", "igual"), m).texto, "El mismo mes · lo mismo de intereses");
  assert.deepEqual(fraseDeDiferencia(d("igual", "igual"), []), { texto: "Con estos valores es tu plan tal cual.", tono: "" });
});
