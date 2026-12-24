// FC-Entries 078–081 and 108: the synthetic household uses a stand-in Claude client but the real
// MCP transmitter, so the envelope, audit trail and usage limit are exercised across the process boundary.

import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmdirSync, rmSync, statSync, watch, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { sembrarHogar, HOY } from "../../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "../app-local/app.mjs";
import { huellaDeSobre, lineaDeBitacora, TOPE_SOBRES_POR_MES } from "./bitacora.mjs";
import { abrirBitacora, leerBitacora } from "./bitacora-disco.mjs";
import { argumentosDeClaude, entornoDeClaude, entradaDeLaConsulta, gastoDeLasLineas, juzgarPregunta, pedidoDeJunta, respuestaDeLaSalida, sobresDelPaso } from "./consulta-cfo.mjs";
import { instruccionesDelCFO, META_SOBRES_DE_LA_JUNTA, PASOS_DE_LA_JUNTA } from "./junta.mjs";
import { conNombresReales, mapaDeNombres } from "./nombres-en-pantalla.mjs";
import { cabeOtraVuelta, crearAlmacenDeHilos, MAX_CARACTERES_DEL_HILO, MAX_HILOS, MAX_VUELTAS, VIDA_SIN_USO_MS } from "./hilo-cfo.mjs";
import { lineasDeCondiciones } from "./condiciones.mjs";
import { esc } from "../pagina-local.mjs";
import { correrJuntaSola } from "./junta-sola.mjs";

const RAIZ = resolve(import.meta.dirname, "../../..");

// El `claude` falso: vuelca su argv, su cwd y la pregunta (por stdin) en FINCO_PRUEBA_LOG, levanta el servidor
// que le nombra --mcp-config y llama las herramientas de FINCO_PRUEBA_LLAMADAS, como lo haría el modelo.
const CLAUDE_FALSO = `#!/usr/bin/env node
import { appendFileSync, chmodSync, existsSync, mkdtempSync, rmdirSync, rmSync, watch, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
const argv = process.argv.slice(2);
let pregunta = "";
for await (const d of process.stdin) pregunta += d;
const salir = (o) => { process.stdout.write(JSON.stringify(o)); };
appendFileSync(process.env.FINCO_PRUEBA_LOG + ".starts", "1");
writeFileSync(process.env.FINCO_PRUEBA_LOG, JSON.stringify({ argv, cwd: process.cwd(), pregunta, env: process.env }));
if (process.env.FINCO_PRUEBA_MODO === "signed-out") { salir({ is_error: true, result: "Not logged in · Please run /login" }); process.exit(1); }
if (process.env.FINCO_PRUEBA_MODO === "falla") process.exit(1);
if (process.env.FINCO_PRUEBA_MODO === "basura") { process.stdout.write("no es json"); process.exit(0); }
const cfg = JSON.parse(argv[argv.indexOf("--mcp-config") + 1]);
const [nombre, srv] = Object.entries(cfg.mcpServers)[0];
if (process.env.FAKE_MODO === 'lost-on-startup') {
  const missing = mkdtempSync(join(tmpdir(), 'finco-cfo-')); rmdirSync(missing);
  srv.args[srv.args.indexOf('--run') + 1] = basename(missing);
}
const hijo = spawn(srv.command, srv.args, { stdio: ["pipe", "pipe", "inherit"] });
const lineas = createInterface({ input: hijo.stdout })[Symbol.asyncIterator]();
const rpc = async (id, method, params) => { hijo.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\\n"); return JSON.parse((await lineas.next()).value); };
await rpc(1, "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "falso", version: "1" } });
if (process.env.FAKE_MODO === 'missing-receipt') rmSync('lookups');
const respuestas = [];
let id = 2;
for (const call of JSON.parse(process.env.FINCO_PRUEBA_LLAMADAS ?? "[]")) {
  const [name, args] = Array.isArray(call) ? call : [call, {}];
  respuestas.push((await rpc(id++, "tools/call", { name, arguments: args })).result);
  if (respuestas.length === 1 && ['inspect-receipt', 'restore-access'].includes(process.env.FAKE_MODO)) {
    const signal = process.env.FAKE_LOG;
    await new Promise(done => {
      const check = () => { if (existsSync(signal + '.continue')) { watcher.close(); done(); } };
      const watcher = watch(dirname(signal), check);
      writeFileSync(signal + '.ready', ''); check();
    });
  }
}
if (process.env.FAKE_MODO === 'restore-access') { chmodSync('lookups', 0o600); chmodSync('.', 0o700); }
hijo.stdin.end();
const negadas = respuestas.filter((r) => r.isError).length;
salir({ type: "result", is_error: false, structured_output: { respuesta: "Respuesta de prueba: " + respuestas.length + " llamadas, " + negadas + " negadas." + (process.env.FINCO_PRUEBA_EXTRA ?? "") } });
`;

function entorno() {
  const dir = mkdtempSync(join(tmpdir(), "fc-cfo-"));
  const bin = join(dir, "bin");
  const hogar = join(dir, "hogar");
  const log = join(dir, "log");
  for (const d of [bin, hogar, log]) mkdirSync(d);
  writeFileSync(join(bin, "claude"), CLAUDE_FALSO);
  chmodSync(join(bin, "claude"), 0o755);
  const bitacora = join(dir, "bitacora");
  const env = (extra = {}) => ({ ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, FINCO_PRUEBA_LOG: join(log, "claude.json"), ...extra });
  return { dir, hogar, bitacora, log: join(log, "claude.json"), env, limpiar: () => rmSync(dir, { recursive: true, force: true }) };
}

function servedForm(page, control) {
  const form = [...page.cuerpo.matchAll(/<form\b[^>]* action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g)].find(([, , body]) => body.includes(control));
  assert.ok(form, `missing form for ${control}`);
  return { route: form[1], body: form[2], fields: Object.fromEntries([...form[2].matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)].map(([, k, v]) => [k, v])) };
}

async function app(e, { llamadas = [], modo, extra = {}, hilos } = {}) {
  const rutas = { db: join(e.hogar, "s.sqlite"), local: join(e.hogar, "local.json"), store: join(e.hogar, "store.json"), sesion: join(e.hogar, "sesion.json"), taxonomia: join(RAIZ, "taxonomy.json"), raiz: e.hogar, etiquetas: join(e.hogar, "etiquetas.json"), recurrentes: join(e.hogar, "recurrentes.json") };
  if (!existsSync(rutas.db)) await sembrarHogar(rutas.db, { raiz: RAIZ });
  const ctx = { rutas, hoy: HOY, bitacora: e.bitacora, apagar() {}, ...(hilos ? { hilos } : {}), consultaCFO: { env: e.env({ FINCO_PRUEBA_LLAMADAS: JSON.stringify(llamadas), ...(modo ? { FINCO_PRUEBA_MODO: modo } : {}) }), ...extra } };
  ctx.cfoVisit = e.visit ??= {};
  const get = (route, query = {}) => manejar({ metodo: 'GET', ruta: route, consulta: query, ctx });
  const submit = (route, fields) => manejar({ metodo: 'POST', ruta: route, cuerpo: fields, ctx });
  let lastPage = await get('/cfo');
  const preguntar = async (pregunta, extra = {}) => {
    const form = servedForm(lastPage, 'name="pregunta"');
    const posted = await submit(form.route, { ...form.fields, pregunta, ...extra });
    if (posted.codigo !== 303) return posted;
    await posted.fin;
    const page = await get(posted.cabeceras.location);
    if (page.cuerpo.includes('name="pregunta"')) lastPage = page;
    return page;
  };
  return { rutas, preguntar, get, submit, ver: () => get('/semana') };
}

/** Siembra `n` sobres «emitido» de este mes, con la clave real de la bitácora. */
function sembrarSobres(dir, n) {
  const b = abrirBitacora({ dir });
  for (let i = 0; i < n; i++) b.anotar(lineaDeBitacora({ ahora: new Date(), herramienta: "deuda-total", resultado: "emitido", huella: huellaDeSobre(`s${i}`, b.clave), n_mes: i + 1 }));
}
const lineasDe = (dir) => leerBitacora({ dir }).lineas;
const PREGUNTA = "¿Cómo voy con las deudas este mes?";

test("la pregunta sale por claude con el aislamiento aprobado y la respuesta vuelve marcada como consulta", async () => {
  const e = entorno();
  try {
    const { preguntar } = await app(e, { llamadas: ["deuda-total", "proximos-cortes"] });
    const r = await preguntar(PREGUNTA);
    assert.equal(r.codigo, 200);
    assert.match(r.cuerpo, /Consulta, no veredicto/);
    assert.match(r.cuerpo, /Respuesta de prueba: 2 llamadas, 0 negadas/);
    assert.match(r.cuerpo, /<code>deuda-total<\/code>, <code>proximos-cortes<\/code>/);
    assert.match(r.cuerpo, /Gastó 2 sobres de 60 al mes/);
    assert.deepEqual(lineasDe(e.bitacora).map((l) => [l.herramienta, l.resultado]), [["deuda-total", "emitido"], ["proximos-cortes", "emitido"]]);

    const visto = JSON.parse(readFileSync(e.log, "utf8"));
    const a = visto.argv;
    const valorDe = (bandera) => a[a.indexOf(bandera) + 1];
    assert.ok(a.includes("-p"));
    assert.equal(valorDe("--tools"), "", 'sin herramientas propias: --tools ""');
    assert.ok(a.includes("--strict-mcp-config"));
    assert.equal(valorDe("--setting-sources"), "");
    assert.ok(a.includes("--no-session-persistence"));
    assert.deepEqual(JSON.parse(valorDe("--json-schema")).required, ["respuesta"]);
    const servidores = Object.values(JSON.parse(valorDe("--mcp-config")).mcpServers);
    assert.equal(servidores.length, 1, "un solo servidor MCP");
    assert.equal(servidores[0].args[0], join(RAIZ, "scripts/asesor-mcp.mjs"));
    assert.notEqual(visto.cwd, RAIZ, "claude no corre dentro del repo");
    assert.equal(visto.pregunta, PREGUNTA, "la pregunta viaja por stdin, no por argv");
    assert.ok(a[a.indexOf("--system-prompt") + 1].includes(`El mes en curso es ${HOY.slice(0, 7)}`), "la pregunta escrita también sabe el mes");
    assert.equal(a.some((x) => x.includes(PREGUNTA)), false);
  } finally { e.limpiar(); }
});

test("el chat no se guarda: ni la pregunta ni la respuesta quedan en el disco del hogar ni en la bitácora", async () => {
  const e = entorno();
  try {
    const { preguntar } = await app(e, { llamadas: ["deuda-total"] });
    const r = await preguntar("¿Cuánto falta para liquidar todo lo pendiente?");
    assert.match(r.cuerpo, /Respuesta de prueba/);
    const archivos = [];
    const recorrer = (d) => readdirSync(d).forEach((n) => { const p = join(d, n); statSync(p).isDirectory() ? recorrer(p) : archivos.push(p); });
    recorrer(e.hogar); recorrer(e.bitacora);
    for (const f of archivos) {
      const t = readFileSync(f).toString("latin1");
      assert.equal(t.includes("liquidar todo"), false, `${f} guardó la pregunta`);
      assert.equal(t.includes("Respuesta de prueba"), false, `${f} guardó la respuesta`);
    }
  } finally { e.limpiar(); }
});

test("el tope de 60 sobres: con 60 ya gastados no se lanza claude; con 59 la llamada 61 la niega el servidor", async () => {
  const e = entorno();
  try {
    sembrarSobres(e.bitacora, TOPE_SOBRES_POR_MES);
    const lleno = await (await app(e, { llamadas: ["deuda-total"] })).preguntar(PREGUNTA);
    assert.match(lleno.cuerpo, /Ya se gastaron los 60 sobres de este mes/);
    assert.equal(existsSync(e.log), false, "con el tope lleno no se lanza claude");
    assert.equal(lineasDe(e.bitacora).length, 60);
  } finally { e.limpiar(); }
  const f = entorno();
  try {
    sembrarSobres(f.bitacora, TOPE_SOBRES_POR_MES - 1);
    const r = await (await app(f, { llamadas: ["deuda-total", "proximos-cortes"] })).preguntar(PREGUNTA);
    assert.match(r.cuerpo, /Respuesta de prueba: 2 llamadas, 1 negadas/);
    assert.match(r.cuerpo, /Gastó 1 sobre de 60 al mes/);
    assert.match(r.cuerpo, /Se alcanzó el tope del mes/);
    const l = lineasDe(f.bitacora);
    assert.equal(l.filter((x) => x.resultado === "emitido").length, 60, "el sobre 60 salió");
    assert.deepEqual(l.at(-1), { ...l.at(-1), herramienta: "proximos-cortes", resultado: "tope", motivo: "tope-de-sobres-del-mes", huella: null });
  } finally { f.limpiar(); }
});

test("an empty, too long or recognized-identifier question is refused without launching claude", async () => {
  const e = entorno();
  try {
    const { preguntar } = await app(e, { llamadas: ["deuda-total"] });
    for (const [pregunta, glosa] of [["   ", /Escribe una pregunta/], ["a".repeat(401), /pasa de 400 caracteres/], [`¿Puedo pagar con la tarjeta ${["4111", "1111", "1111", "1111"].join(" ")}?`, /dato sensible que finco reconoce \(por ejemplo, un número de cuenta o de tarjeta, un correo o una ruta de tu carpeta\)/]]) {
      const r = await preguntar(pregunta);
      assert.match(r.cuerpo, glosa);
      assert.equal(existsSync(e.log), false);
    }
    assert.equal(leerBitacora({ dir: e.bitacora }).existe, false, "negar no escribe la bitácora");
  } finally { e.limpiar(); }
});

test("sin claude, con un error del programa o con una salida ilegible la página lo dice y no inventa respuesta", async () => {
  const e = entorno();
  try {
    const sinClaude = await (await app(e, { extra: { env: { ...process.env, PATH: "/usr/bin:/bin" } } })).preguntar(PREGUNTA);
    assert.match(sinClaude.cuerpo, /No encuentro el programa claude/);
    const falla = await (await app(e, { modo: "falla" })).preguntar(PREGUNTA);
    assert.match(falla.cuerpo, /terminó con un error/);
    const signedOut = await (await app(e, { modo: "signed-out" })).preguntar(PREGUNTA);
    assert.match(signedOut.cuerpo, /Inicia sesión en Claude Code/);
    const basura = await (await app(e, { modo: "basura" })).preguntar(PREGUNTA);
    assert.match(basura.cuerpo, /no dio una respuesta que se pueda mostrar/);
    for (const r of [sinClaude, falla, signedOut, basura]) assert.doesNotMatch(r.cuerpo, /data-consulta-cfo-respuesta/);
  } finally { e.limpiar(); }
});

test("The weekly review links to the chat; the chat explains the outgoing question before submission", async () => {
  const e = entorno();
  try {
    const { rutas } = await app(e);
    const v = await manejar({ metodo: "GET", ruta: "/semana", cuerpo: {}, ctx: { rutas, hoy: HOY, bitacora: e.bitacora, apagar() {} } });
    assert.match(v.cuerpo, /data-consulta-cfo href="\/cfo"/);
    assert.doesNotMatch(v.cuerpo, /action="\/semana\/preguntar"/);
    const chat = await (await app(e)).get('/cfo');
    assert.match(chat.cuerpo, /<form method="post" action="\/semana\/preguntar">/);
    assert.match(chat.cuerpo, /salen a Anthropic/);
    // Intent (FINC-50, cfo-condiciones): the chat says the conditions the constant owns, not its own words.
    for (const l of lineasDeCondiciones()) assert.ok(chat.cuerpo.includes(esc(l)), l);
    assert.doesNotMatch(v.cuerpo, /data-consulta-cfo-respuesta/);
  } finally { e.limpiar(); }
});

// A typed question leaves as written: only recognized identifiers are stopped, and the screen says so
// without contradicting the envelope's pseudonyms, which apply to the ledger totals only.
test("the judge stops only recognized identifiers and the screen says what leaves", async () => {
  const leaves = (t) => assert.equal(juzgarPregunta(t).ok, true, t);
  leaves("¿Puedo pagar $4,500 en Liverpool el 15 de enero con mi sueldo?");
  leaves("Mi nombre es Carla Rivas y gano 38000 al mes, ¿qué deuda pago primero?");
  const stops = (t) => assert.deepEqual(juzgarPregunta(t), { ok: false, motivo: "pregunta-con-datos" }, t);
  stops(`Mi cuenta es ${["01234", "56789"].join("")}, ¿cuánto debo?`);
  stops(`Paga con la tarjeta ${["4111", "1111", "1111", "1111"].join(" ")}, ¿cuánto queda?`);
  const allowed = "Mi nombre es Carla Rivas y pagué $4,500 en Liverpool el 15 de enero, ¿qué deuda pago primero?";
  const notice = /Lo que tú escribes sale tal como lo escribes, con los nombres, montos y fechas que lleve\. Antes de salir, finco frena la pregunta si reconoce un posible dato sensible, por ejemplo un número de cuenta o de tarjeta, un correo o una ruta de tu carpeta\./;
  const e = entorno();
  try {
    const a = await app(e);
    const v = await a.get('/cfo');
    assert.doesNotMatch(v.cuerpo, /Escribe sin nombres ni cifras/);
    assert.match(v.cuerpo, notice);
    assert.match(v.cuerpo, /Los totales del libro salen en el sobre del asesor, bajo nombres inventados; de las condiciones de abajo, sólo la promesa de nombres inventados se refiere al libro\./);
    const n = await a.preguntar(`Mi cuenta es ${["01234", "56789"].join("")}`);
    assert.match(n.cuerpo, /data-consulta-cfo-negada/);
    assert.doesNotMatch(n.cuerpo, /trae una cifra/);
    assert.equal(existsSync(e.log), false, "a refused question launches nothing");
    const r = await a.preguntar(allowed);
    assert.match(r.cuerpo, /data-consulta-cfo-respuesta/);
    const answered = r.cuerpo.slice(r.cuerpo.indexOf("data-consulta-cfo-respuesta"), r.cuerpo.indexOf("</article>", r.cuerpo.indexOf("data-consulta-cfo-respuesta")));
    assert.equal(stdinVisto(e).pregunta, allowed, "the client receives the typed text unchanged");
    assert.match(r.cuerpo, notice);
    assert.doesNotMatch(answered, /El modelo sólo vio seudónimos|Lo que tú escribiste le llegó/);
    assert.match(answered, /En los totales del libro/);
  } finally { e.limpiar(); }
});

test("puras: la pregunta se normaliza, la respuesta sale de structured_output o de result y el gasto sale de la bitácora", () => {
  assert.deepEqual(juzgarPregunta("  ¿Cómo\n voy?  "), { ok: true, pregunta: "¿Cómo voy?" });
  assert.equal(respuestaDeLaSalida(JSON.stringify({ structured_output: { respuesta: " Bien. " } })), "Bien.");
  assert.equal(respuestaDeLaSalida(JSON.stringify({ result: JSON.stringify({ respuesta: "Bien." }) })), "Bien.");
  assert.equal(respuestaDeLaSalida(JSON.stringify({ is_error: true, structured_output: { respuesta: "x" } })), null);
  assert.equal(respuestaDeLaSalida(JSON.stringify({ structured_output: { otra: "x" } })), null);
  const l = (herramienta, resultado) => ({ herramienta, resultado });
  assert.deepEqual(gastoDeLasLineas([l("deuda-total", "emitido"), l("deuda-total", "emitido"), l("escenario-de-recorte", "tope")]), { sobres: 2, herramientas: ["deuda-total"], tope: true, limitReason: "tope-del-mes" });
  assert.equal(gastoDeLasLineas([l("deuda-total", "emitido"), l("deuda-total", "emitido"), l("escenario-de-recorte", "tope")], 2).limitReason, "tope-de-la-corrida");
  const a = argumentosDeClaude({ db: "/x/l.sqlite", bitacora: "/x/b" });
  assert.equal(a[a.indexOf("--tools") + 1], "");
});

test("los botones de la junta: sin teclear nada, la junta completa lleva las instrucciones del guion y un paso pide sólo su herramienta", async () => {
  const e = entorno();
  try {
    const paso = PASOS_DE_LA_JUNTA[0];
    const { preguntar } = await app(e, { llamadas: [paso.herramienta] });
    const r = await preguntar("", { junta: paso.herramienta });
    assert.match(r.cuerpo, /Respuesta de prueba: 1 llamadas, 0 negadas/);
    assert.match(r.cuerpo, /Gastó 1 sobre de 60 al mes/);
    let visto = JSON.parse(readFileSync(e.log, "utf8"));
    assert.ok(visto.pregunta.includes(paso.herramienta), "el paso nombra su herramienta");
    assert.ok(visto.argv[visto.argv.indexOf("--system-prompt") + 1].includes(`El mes en curso es ${HOY.slice(0, 7)}`), "el modelo recibe el mes");
    const libre = pedidoDeJunta("cuando-libre-de-deudas");
    assert.match(libre.pregunta, /alcanza-este-mes y después cuando-libre-de-deudas/);
    assert.equal(sobresDelPaso("cuando-libre-de-deudas"), 2);

    // El `claude` falso llama sin argumentos: gasto-por-categoria pide el mes y cuando-libre-de-deudas un abono, y el servidor las niega.
    const todas = PASOS_DE_LA_JUNTA.map((p) => p.herramienta).filter((h) => !["gasto-por-categoria", "cuando-libre-de-deudas"].includes(h));
    const completa = await (await app(e, { llamadas: todas })).preguntar("", { junta: "completa" });
    assert.match(completa.cuerpo, /Gastó 5 sobres de 60 al mes/);
    visto = JSON.parse(readFileSync(e.log, "utf8"));
    assert.equal(visto.argv[visto.argv.indexOf("--system-prompt") + 1], `${instruccionesDelCFO()}\nEl mes en curso es ${HOY.slice(0, 7)} (AAAA-MM).`, "las instrucciones salen del mismo guion que Claude Desktop, más el mes");
    assert.equal(pedidoDeJunta("herramienta-inventada"), null);
  } finally { e.limpiar(); }
});

test("the manual full meeting delivers only the envelopes advertised on its button", async () => {
  const e = entorno();
  try {
    const calls = Array(META_SOBRES_DE_LA_JUNTA + 1).fill("deuda-total");
    const { get, submit } = await app(e, { llamadas: calls });
    const forms = [...(await get("/cfo")).cuerpo.matchAll(/<form method="post" action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g)];
    const form = forms.find(([, , body]) => body.includes(">Junta completa ("));
    assert.ok(form, "the chat page offers a full meeting");
    const button = /<button [^>]*name="([^"]+)" value="([^"]+)"[^>]*>Junta completa \([^<]*hasta (\d+)[^<]*\)<\/button>/.exec(form[2]);
    assert.ok(button, "the button names its maximum");
    const [, name, value, advertised] = button;
    const limit = Number(advertised);
    const posted = await submit(form[1], { [name]: value });
    assert.equal(posted.codigo, 303);
    await posted.fin;
    const response = await get(posted.cabeceras.location);
    const entries = lineasDe(e.bitacora);
    assert.equal(entries.filter((entry) => entry.resultado === "emitido").length, limit);
    assert.deepEqual(entries.slice(limit).map(({ resultado, motivo, n_mes }) => [resultado, motivo, n_mes]), [["tope", "tope-de-la-corrida", limit]]);
    assert.ok(response.cuerpo.includes(`Respuesta de prueba: ${calls.length} llamadas, 1 negadas.`));
    assert.ok(response.cuerpo.includes(`Gastó ${limit} sobres`));
    assert.match(response.cuerpo, /Se alcanzó el tope de la junta/);
  } finally { e.limpiar(); }
});

test("The chat retains the meeting buttons and refreshing the result spends no envelopes", async () => {
  const e = entorno();
  try {
    const { preguntar, get } = await app(e, { llamadas: ["deuda-total"] });
    const v = await get('/cfo');
    assert.equal((v.cuerpo.match(/name="junta" value="/g) ?? []).length, 1 + PASOS_DE_LA_JUNTA.length);
    assert.match(v.cuerpo, /name="junta" value="completa" formnovalidate/);
    assert.match(v.cuerpo, /value="cuando-libre-de-deudas" formnovalidate>[^<]*\(2 sobres\)/);
    assert.match(v.cuerpo, /value="proximos-cortes" formnovalidate>[^<]*\(1 sobre\)/);
    const r = await preguntar(PREGUNTA);
    const reloaded = await get('/cfo');
    assert.equal(lineasDe(e.bitacora).length, 1);
    assert.equal(reloaded.cuerpo, r.cuerpo);
  } finally { e.limpiar(); }
});

test("una segunda consulta mientras otra corre se niega: un solo servidor del asesor desde finco", async () => {
  const e = entorno();
  try {
    const { preguntar } = await app(e, { llamadas: ["deuda-total"] });
    const [a, b] = await Promise.all([preguntar(PREGUNTA), preguntar(PREGUNTA)]);
    const cuerpos = [a.cuerpo, b.cuerpo];
    assert.equal(cuerpos.filter((c) => /data-consulta-cfo-respuesta/.test(c)).length, 1);
    assert.equal(cuerpos.filter((c) => /Ya hay una consulta al CFO en curso/.test(c)).length, 1);
    assert.equal(lineasDe(e.bitacora).length, 1);
  } finally { e.limpiar(); }
});

test("los nombres reales sólo en pantalla: el modelo ve «tarjeta A» y la página dice «Alfa sint»; un seudónimo desconocido queda como vino", async () => {
  const e = entorno();
  try {
    const { preguntar } = await app(e, { llamadas: ["deuda-total"], extra: { env: e.env({ FINCO_PRUEBA_LLAMADAS: JSON.stringify(["deuda-total"]), FINCO_PRUEBA_EXTRA: " Paga primero la tarjeta A, luego Tarjeta B y el préstamo 1. La tarjeta Z y la tarjeta a tiempo no existen." }) } });
    const r = await preguntar(PREGUNTA);
    assert.match(r.cuerpo, /Paga primero la tarjeta Alfa sint, luego Tarjeta Beta sint y el préstamo /);
    assert.match(r.cuerpo, /La tarjeta Z y la tarjeta a tiempo no existen/);
    assert.match(r.cuerpo, /En los totales del libro el modelo sólo vio seudónimos/);
    assert.equal(readFileSync(e.log, "utf8").includes("Alfa sint"), false, "el modelo no recibe nombres");
    assert.equal(JSON.stringify(lineasDe(e.bitacora)).includes("Alfa"), false, "la bitácora no los lleva");
  } finally { e.limpiar(); }
});

test("puras: el mapa por posición cambia cada seudónimo conocido y respeta mayúscula inicial y límites de palabra", () => {
  const mapa = mapaDeNombres({ tarjetas: [{ etiqueta: "Alfa sint" }, { etiqueta: "Beta sint" }], prestamos: [{ etiqueta: "Auto sint" }], seguros: [] });
  assert.equal(conNombresReales("La tarjeta B y el préstamo 1; Préstamo 2 no existe; tarjeta AB tampoco.", mapa), "La tarjeta Beta sint y el préstamo Auto sint; Préstamo 2 no existe; tarjeta AB tampoco.");
  assert.equal(conNombresReales("Tarjeta A primero", mapa), "Tarjeta Alfa sint primero");
});

// ── El HILO (SPEC-finanzas§asesor-A9, FC-Entry 079): hasta 6 vueltas, sólo en la memoria del proceso ──────────

const hiloDe = (r) => r.cuerpo.match(/name="hilo" value="([0-9a-f]{32})"/)?.[1] ?? null;
const stdinVisto = (e) => JSON.parse(readFileSync(e.log, "utf8"));
function changeDebtOrder(path) {
  const db = new DatabaseSync(path);
  try { db.exec("PRAGMA foreign_keys = OFF; UPDATE tarjeta SET etiqueta = 'Zeta sint' WHERE etiqueta = 'Alfa sint'"); } finally { db.close(); }
}
/** Un almacén con reloj a mano, para no esperar 60 minutos. */
function almacenConReloj() {
  const reloj = { t: 1_000_000 };
  return { reloj, hilos: crearAlmacenDeHilos({ ahora: () => reloj.t }) };
}

test("la segunda pregunta lleva la primera, con su respuesta, por stdin y nunca por argv; la página dibuja las dos vueltas", async () => {
  const e = entorno();
  try {
    const { hilos } = almacenConReloj();
    const { preguntar } = await app(e, { hilos });
    const uno = await preguntar("¿Cómo voy con las deudas?");
    const id = hiloDe(uno);
    assert.match(id ?? "", /^[0-9a-f]{32}$/, "un id de 128 bits en un campo oculto del formulario");
    assert.equal(stdinVisto(e).pregunta, "¿Cómo voy con las deudas?", "la primera sale sola, como antes");
    const dos = await preguntar("¿Y qué pago primero?", { hilo: id });
    assert.equal(hiloDe(dos), id, "el mismo hilo");
    const visto = stdinVisto(e);
    assert.equal(visto.pregunta, "Conversación hasta ahora (las respuestas son tuyas, con los seudónimos que diste):\nPregunta 1: ¿Cómo voy con las deudas?\nRespuesta 1: Respuesta de prueba: 0 llamadas, 0 negadas.\n\nPregunta nueva: ¿Y qué pago primero?");
    assert.equal(visto.argv.some((x) => x.includes("¿Cómo voy") || x.includes("qué pago")), false, "ni la pregunta ni la vuelta anterior van por argv");
    assert.match(dos.cuerpo, /Vuelta 2 de 6/);
    assert.equal((dos.cuerpo.match(/data-vuelta="/g) ?? []).length, 2);
  } finally { e.limpiar(); }
});

test("la séptima pregunta abre un hilo nuevo sin historial", async () => {
  const e = entorno();
  try {
    const { hilos } = almacenConReloj();
    const { preguntar } = await app(e, { hilos });
    let r = await preguntar("Pregunta 1");
    const primero = hiloDe(r);
    for (let i = 2; i <= MAX_VUELTAS; i++) r = await preguntar(`Pregunta ${i}`, { hilo: hiloDe(r) });
    assert.equal(hiloDe(r), primero);
    assert.match(r.cuerpo, /Vuelta 6 de 6/);
    assert.match(stdinVisto(e).pregunta, /Pregunta 5: Pregunta 5/, "la sexta aún lleva las cinco anteriores");
    const septima = await preguntar("Pregunta 7", { hilo: hiloDe(r) });
    assert.equal(stdinVisto(e).pregunta, "Pregunta 7", "sin historial");
    assert.notEqual(hiloDe(septima), primero);
    assert.match(septima.cuerpo, /abrió uno nuevo/);
    assert.match(septima.cuerpo, /Vuelta 1 de 6/);
  } finally { e.limpiar(); }
});

test("el hilo entero tiene su propio tope de caracteres: pasarse abre un hilo nuevo aunque no lleve seis vueltas", async () => {
  const e = entorno();
  try {
    const { hilos } = almacenConReloj();
    const larga = "x".repeat(1900);
    const { preguntar } = await app(e, { hilos, extra: { env: e.env({ FINCO_PRUEBA_LLAMADAS: "[]", FINCO_PRUEBA_EXTRA: larga }) } });
    let r = await preguntar("Pregunta 1");
    for (let i = 2; i <= 5; i++) r = await preguntar(`Pregunta ${i}`, { hilo: hiloDe(r) });
    assert.match(r.cuerpo, /Vuelta 5 de 6/);
    const sexta = await preguntar("Pregunta 6", { hilo: hiloDe(r) });
    assert.equal(stdinVisto(e).pregunta, "Pregunta 6", "con 5 vueltas el hilo pesaba más de 8000 con la nueva y no la lleva");
    assert.match(sexta.cuerpo, /Vuelta 1 de 6/);
    assert.match(sexta.cuerpo, /llegó a su tope/);
  } finally { e.limpiar(); }
});

test("un hilo caduca a los 60 minutos sin uso, «Empezar de nuevo» lo borra y un id ajeno o inventado no trae historial", async () => {
  const e = entorno();
  try {
    const { hilos, reloj } = almacenConReloj();
    const { preguntar } = await app(e, { hilos });
    let r = await preguntar("Pregunta 1");
    const id = hiloDe(r);
    reloj.t += VIDA_SIN_USO_MS - 1;
    r = await preguntar("Pregunta 2", { hilo: id });
    assert.match(stdinVisto(e).pregunta, /Pregunta 1: Pregunta 1/, "a los 59 minutos sigue vivo");
    reloj.t += VIDA_SIN_USO_MS - 1;
    r = await preguntar("Pregunta 3", { hilo: id });
    assert.match(stdinVisto(e).pregunta, /Pregunta 2: Pregunta 2/, "el uso renueva el plazo");
    reloj.t += VIDA_SIN_USO_MS + 1;
    r = await preguntar("Pregunta 4", { hilo: id });
    assert.equal(stdinVisto(e).pregunta, "Pregunta 4", "pasados 60 minutos sin uso se fue");
    assert.notEqual(hiloDe(r), id);

    const vivo = hiloDe(r);
    const borrar = await preguntar('', { hilo: vivo, nuevo: '1' });
    assert.match(borrar.cuerpo, /Conversación borrada de la memoria/);
    assert.equal(hilos.leer(vivo), null);
    await preguntar("Pregunta 5");
    assert.equal(stdinVisto(e).pregunta, "Pregunta 5");
    rmSync(e.log);
    for (const foreign of [vivo, "0".repeat(32), "not-a-thread"]) {
      const stale = await preguntar("Otra pregunta", { hilo: foreign });
      assert.match(stale.cuerpo, /conversación cambió en otra página/);
      assert.equal(existsSync(e.log), false, 'a stale page cannot submit another thread');
    }
  } finally { e.limpiar(); }
});

test("reiniciar la app borra el hilo: un almacén nuevo no conoce el id del anterior", async () => {
  const e = entorno();
  try {
    const antes = await app(e, { hilos: crearAlmacenDeHilos() });
    const id = hiloDe(await antes.preguntar("Pregunta 1"));
    const despues = await app(e, { hilos: crearAlmacenDeHilos() });
    const page = await despues.preguntar("Pregunta 2", { hilo: id });
    assert.match(page.cuerpo, /conversación cambió/);
    await despues.preguntar("Pregunta 2");
    assert.equal(stdinVisto(e).pregunta, "Pregunta 2");
  } finally { e.limpiar(); }
});

test("nada toca el disco: una conversación de seis vueltas no deja ni cambia ningún archivo del hogar y la bitácora no lleva texto", async () => {
  const e = entorno();
  try {
    const { hilos } = almacenConReloj();
    const { preguntar } = await app(e, { hilos, llamadas: ["deuda-total"] });
    const foto = (dir) => { const f = {}; const rec = (d) => readdirSync(d).forEach((n) => { const p = join(d, n); const s = statSync(p); s.isDirectory() ? rec(p) : (f[p] = `${s.size}:${s.mtimeMs}`); }); rec(dir); return f; };
    await preguntar("Pregunta 0");
    const hogarAntes = foto(e.hogar);
    const lineasAntes = lineasDe(e.bitacora).length;
    let r = await preguntar("Pregunta de la vuelta uno");
    for (let i = 2; i <= MAX_VUELTAS; i++) r = await preguntar(`Pregunta de la vuelta ${i}`, { hilo: hiloDe(r) });
    assert.deepEqual(foto(e.hogar), hogarAntes, "el hogar queda idéntico");
    const nuevas = lineasDe(e.bitacora).slice(lineasAntes);
    assert.equal(nuevas.length, MAX_VUELTAS, "sólo las líneas de sobres: una por herramienta llamada");
    assert.equal(JSON.stringify(nuevas).includes("vuelta"), false);
    for (const f of readdirSync(e.bitacora)) assert.equal(readFileSync(join(e.bitacora, f)).toString("latin1").includes("Respuesta de prueba"), false);
  } finally { e.limpiar(); }
});

test("los nombres reales no llegan a stdin ni a argv en la vuelta siguiente: la respuesta se guarda con seudónimos y la pantalla pone la etiqueta", async () => {
  const e = entorno();
  try {
    const { hilos } = almacenConReloj();
    const { preguntar, rutas, get } = await app(e, { hilos, extra: { env: e.env({ FINCO_PRUEBA_LLAMADAS: "[]", FINCO_PRUEBA_EXTRA: " Paga primero la tarjeta A y luego el préstamo 1." }) } });
    const uno = await preguntar("¿Qué pago primero?");
    assert.match(uno.cuerpo, /Paga primero la tarjeta Alfa sint/);
    const dos = await preguntar("¿Y después?", { hilo: hiloDe(uno) });
    const visto = stdinVisto(e);
    assert.match(visto.pregunta, /Paga primero la tarjeta A y luego el préstamo 1\./, "el modelo recibe lo que él mismo dijo");
    assert.equal(JSON.stringify(visto).includes("Alfa"), false, "ni stdin ni argv llevan la etiqueta real");
    assert.equal((dos.cuerpo.match(/tarjeta Alfa sint/g) ?? []).length, 2, "las dos vueltas se dibujan con nombres reales");
    changeDebtOrder(rutas.db);
    assert.equal(((await get('/cfo')).cuerpo.match(/tarjeta Alfa sint/g) ?? []).length, 2, 'reload cannot rename either past answer');
    rmSync(e.log);
    const follow = await preguntar('¿Sigue siendo la tarjeta A?', { hilo: hiloDe(dos) });
    assert.match(follow.cuerpo, /Conservé la conversación sin enviar tu pregunta/);
    assert.equal(hiloDe(follow), hiloDe(dos));
    assert.equal(hilos.leer(hiloDe(dos)).length, 2);
    assert.equal(existsSync(e.log), false);
  } finally { e.limpiar(); }
});

test("un botón de la junta abre un hilo nuevo con su respuesta como primera vuelta, aunque venga un hilo vivo", async () => {
  const e = entorno();
  try {
    const { hilos } = almacenConReloj();
    const paso = PASOS_DE_LA_JUNTA[0];
    const { preguntar } = await app(e, { hilos, llamadas: [paso.herramienta] });
    const uno = await preguntar("Pregunta 1");
    const junta = await preguntar("", { junta: paso.herramienta, hilo: hiloDe(uno) });
    assert.equal(stdinVisto(e).pregunta, pedidoDeJunta(paso.herramienta).pregunta, "sin historial");
    assert.notEqual(hiloDe(junta), hiloDe(uno));
    assert.match(junta.cuerpo, /Vuelta 1 de 6/);
    const sigue = await preguntar("¿Y eso qué significa?", { hilo: hiloDe(junta) });
    assert.match(stdinVisto(e).pregunta, new RegExp(`Pregunta 1: ${pedidoDeJunta(paso.herramienta).pregunta}`));
    assert.match(sigue.cuerpo, /Vuelta 2 de 6/);
    assert.equal(hilos.leer(hiloDe(uno)), null, "el hilo anterior se borró");
  } finally { e.limpiar(); }
});

test("una vuelta que falla no se guarda y el hilo sigue en la página; la pregunta nueva sigue pasando por el reconocedor", async () => {
  const e = entorno();
  try {
    const { hilos } = almacenConReloj();
    const bueno = await app(e, { hilos });
    const id = hiloDe(await bueno.preguntar("Pregunta 1"));
    const malo = await app(e, { hilos, modo: "falla" });
    const f = await malo.preguntar("Pregunta 2", { hilo: id });
    assert.match(f.cuerpo, /terminó con un error/);
    assert.equal(hiloDe(f), id, "el formulario conserva el hilo");
    assert.equal(hilos.leer(id).length, 1);
    const cifra = await bueno.preguntar(`Mi tarjeta ${["4111", "1111", "1111", "1111"].join(" ")}`, { hilo: id });
    assert.match(cifra.cuerpo, /dato sensible que finco reconoce \(por ejemplo, un número de cuenta o de tarjeta, un correo o una ruta de tu carpeta\)/);
    // An e-mail is refused by the same gate, with the same words.
    const correo = await bueno.preguntar(`Escríbele a ${["alguien", "@", "gmail", ".com"].join("")}`, { hilo: id });
    const refused = correo.cuerpo.slice(correo.cuerpo.indexOf('role="alert"'));
    assert.match(refused.slice(0, refused.indexOf("</p>")), /un correo/);
    assert.equal(hilos.leer(id).length, 1);
    const sinHilo = almacenConReloj().hilos;
    await (await app(e, { hilos: sinHilo, modo: "falla" })).preguntar("Primera que falla");
    await bueno.preguntar("   ", { hilo: id });
    assert.equal(sinHilo.tamano, 0, "una primera pregunta que falla no deja un hilo vacío");
  } finally { e.limpiar(); }
});

test("un hilo lleno cuya pregunta se niega o falla conserva sus vueltas en la página", async () => {
  const e = entorno();
  try {
    const { hilos } = almacenConReloj();
    const { preguntar } = await app(e, { hilos });
    let r = await preguntar("Pregunta 1");
    for (let i = 2; i <= MAX_VUELTAS; i++) r = await preguntar(`Pregunta ${i}`, { hilo: hiloDe(r) });
    const id = hiloDe(r);
    const negada = await preguntar("a".repeat(401), { hilo: id });
    assert.match(negada.cuerpo, /pasa de 400 caracteres/);
    assert.equal((negada.cuerpo.match(/data-vuelta="/g) ?? []).length, MAX_VUELTAS);
    const falla = await (await app(e, { hilos, modo: "falla" })).preguntar("Pregunta 7", { hilo: id });
    assert.equal((falla.cuerpo.match(/data-vuelta="/g) ?? []).length, MAX_VUELTAS);
    assert.equal(hilos.leer(id).length, MAX_VUELTAS, "el hilo lleno no se tocó");
  } finally { e.limpiar(); }
});

test("si el hilo se borra mientras claude contesta, la respuesta abre un hilo nuevo en vez de dar error", async () => {
  const e = entorno();
  try {
    const { hilos } = almacenConReloj();
    const id = hiloDe(await (await app(e, { hilos })).preguntar("Pregunta 1"));
    const chat = await app(e, { hilos });
    const form = servedForm(await chat.get('/cfo'), 'name="pregunta"');
    const pending = await chat.submit(form.route, { ...form.fields, pregunta: 'Pregunta 2' });
    assert.ok(hilos.borrar(id), 'remove only the in-flight thread, not its replacement');
    await pending.fin;
    const r = await chat.get(pending.cabeceras.location);
    assert.equal(r.codigo, 200);
    assert.match(r.cuerpo, /Vuelta 1 de 6/);
    assert.notEqual(hiloDe(r), id);
  } finally { e.limpiar(); }
});

test("con 20 hilos, el que se va es el menos usado, no el primero que se abrió", () => {
  let n = 0;
  const h = crearAlmacenDeHilos({ id: () => String(n++).padStart(32, "0") });
  const ids = Array.from({ length: MAX_HILOS }, () => h.abrir());
  h.leer(ids[0]);
  const nuevo = h.abrir();
  assert.notEqual(h.leer(ids[0]), null, "el hilo tocado sigue");
  assert.equal(h.leer(ids[1]), null, "el menos usado se fue");
  assert.notEqual(h.leer(nuevo), null);
});

test("puras: el stdin sin vueltas es la pregunta sola y el tope junta vueltas y caracteres", () => {
  assert.equal(entradaDeLaConsulta([], "Hola"), "Hola");
  const v = (n) => ({ pregunta: "p", respuesta: "r".repeat(n) });
  assert.equal(cabeOtraVuelta(Array.from({ length: 5 }, () => v(10)), "q"), true);
  assert.equal(cabeOtraVuelta(Array.from({ length: 6 }, () => v(10)), "q"), false);
  assert.equal(cabeOtraVuelta([v(MAX_CARACTERES_DEL_HILO - 2)], "q"), true, "justo en el tope cabe");
  assert.equal(cabeOtraVuelta([v(MAX_CARACTERES_DEL_HILO - 1)], "q"), false);
});

// ── «Preguntar sobre esta junta» (SPEC-finanzas§asesor-A9, FC-Entry 081): el plan aprobado de FIC-162 pide que, si existe la
// junta guardada de los lunes, un botón abra el hilo con ella como primera vuelta. La junta sale por el camino real
// (`correrJuntaSola`) con el claude falso en el PATH del proceso mientras corre.

async function juntaSola(e, extra = {}) {
  const antes = { ...process.env };
  Object.assign(process.env, e.env({ FINCO_PRUEBA_LLAMADAS: JSON.stringify(["deuda-total"]), FINCO_PRUEBA_EXTRA: " Paga primero la tarjeta A.", ...extra }));
  try { return await correrJuntaSola({ db: join(e.hogar, "s.sqlite"), bitacora: e.bitacora, hoy: HOY }); }
  finally {
    for (const k of Object.keys(process.env)) if (!(k in antes)) delete process.env[k];
    Object.assign(process.env, antes);
  }
}
const meetingLink = html => html.match(/<a [^>]*data-junta-cfo-preguntar href="([^"]+)"/)?.[1] ?? null;

test("«Preguntar sobre esta junta» abre un hilo con la junta guardada como primera vuelta, sin lanzar claude ni gastar sobres, y la pregunta siguiente la lleva por stdin", async () => {
  const e = entorno();
  try {
    const { hilos } = almacenConReloj();
    const { preguntar, ver, get, submit, rutas } = await app(e, { hilos });
    assert.equal((await juntaSola(e)).ok, true);
    const preguntaDeLaJunta = stdinVisto(e).pregunta;
    const guardada = JSON.parse(readFileSync(join(e.bitacora, "junta.json"), "utf8"));

    const vivo = hiloDe(await preguntar("Pregunta 1"));
    rmSync(e.log);
    const link = meetingLink((await ver()).cuerpo);
    assert.equal(link, '/cfo?junta=1');
    const url = new URL(link, 'http://localhost');
    const preview = await get(url.pathname, Object.fromEntries(url.searchParams));
    const form = servedForm(preview, 'name="pregunta"');
    assert.ok(form.fields.followMeeting);
    assert.equal(form.fields.hilo, vivo);
    assert.equal(hilos.tamano, 1);
    assert.equal(existsSync(e.log), false, 'reading the saved meeting never launches Claude');
    const denied = await submit(form.route, { ...form.fields, pregunta: '' });
    await denied.fin;
    assert.equal(hiloDe(await get('/cfo')), vivo, 'a refused question preserves the active thread');
    const callsBefore = statSync(e.log + ".starts").size;
    const typed = '¿Y por qué esa primero?';
    const posted = await submit(form.route, { ...form.fields, pregunta: typed });
    await posted.fin;
    const result = await get(posted.cabeceras.location);
    assert.deepEqual(hilos.leer(hiloDe(result))[0], { pregunta: preguntaDeLaJunta, respuesta: guardada.respuesta, junta: HOY });
    assert.equal(hilos.leer(vivo), null);
    assert.match(result.cuerpo, /data-vuelta-junta[\s\S]*Paga primero la tarjeta Alfa sint\./);
    assert.equal(statSync(e.log + ".starts").size, callsBefore + 1);
    const seen = stdinVisto(e);
    assert.deepEqual(seen.pregunta.split('\n').slice(1), [
      `Pregunta 1: ${preguntaDeLaJunta}`, `Respuesta 1: ${guardada.respuesta}`, '', `Pregunta nueva: ${typed}`,
    ]);
    assert.equal(JSON.stringify(seen).includes('Alfa'), false);
    assert.match(result.cuerpo, /Vuelta 2 de 6/);
    assert.match(result.cuerpo, /name="pregunta"[^>]*autofocus/);
    changeDebtOrder(rutas.db);
    const next = servedForm(result, 'name="pregunta"');
    const stale = await submit(next.route, { ...next.fields, pregunta: '¿Sigue siendo esa deuda?' });
    await stale.fin;
    const held = await get('/cfo');
    assert.equal(hiloDe(held), hiloDe(result));
    assert.match(held.cuerpo, /Conservé la conversación sin enviar tu pregunta/);
    assert.equal(statSync(e.log + '.starts').size, callsBefore + 1);
  } finally { e.limpiar(); }
});

test("si las deudas cambiaron desde la junta no hay botón, y un envío forzado se niega sin tocar el hilo vivo", async () => {
  const e = entorno();
  try {
    const { hilos } = almacenConReloj();
    const { preguntar, ver, rutas, get } = await app(e, { hilos });
    await juntaSola(e);
    const uno = await preguntar("Pregunta 1");
    const id = hiloDe(uno);
    assert.equal(meetingLink((await ver()).cuerpo), '/cfo?junta=1');
    const antes = hilos.leer(id);
    const preview = servedForm(await get("/cfo", { junta: "1" }), 'name="pregunta"');

    changeDebtOrder(rutas.db);
    const pagina = (await ver()).cuerpo;
    assert.equal(meetingLink(pagina), null);
    assert.match(pagina, /Por eso tampoco se puede preguntar sobre ella/);

    const forzado = await preguntar("¿Qué deuda sigue?", preview.fields);
    assert.match(forzado.cuerpo, /Esta junta ya no se puede seguir en una conversación/);
    assert.equal(hiloDe(forzado), id, "la página conserva el hilo vivo");
    assert.deepEqual(hilos.leer(id), antes);
    assert.equal(hilos.tamano, 1, "no se abrió otro hilo");
  } finally { e.limpiar(); }
});

test("sin junta guardada, o con una junta que falló, no hay botón y un envío forzado no abre hilo", async () => {
  const e = entorno();
  try {
    const { hilos } = almacenConReloj();
    const { preguntar, ver } = await app(e, { hilos });
    assert.equal(meetingLink((await ver()).cuerpo), null);
    assert.match((await preguntar("¿Qué deuda sigue?", { followMeeting: "expired-preview" })).cuerpo, /Esta junta ya no se puede seguir en una conversación/);

    assert.equal((await juntaSola(e, { FINCO_PRUEBA_MODO: "falla" })).ok, false);
    const pagina = (await ver()).cuerpo;
    assert.match(pagina, /data-junta-cfo-negada/);
    assert.equal(meetingLink(pagina), null);
    assert.match((await preguntar("¿Qué deuda sigue?", { followMeeting: "expired-preview" })).cuerpo, /Esta junta ya no se puede seguir en una conversación/);
    assert.equal(hilos.tamano, 0);
  } finally { e.limpiar(); }
});

// Intent (FINC-212 A1): every advisor run gets the whole server except a step button (its own tools), and a run with no
// typed question tells the server so, so proponer-cambio is gone from it.
test("argumentosDeClaude: --origen y --allowedTools por tipo de corrida", () => {
  const base = { db: "/x/l.sqlite", bitacora: "/x/b" };
  const de = (a, bandera) => a.slice(a.indexOf(bandera) + 1);
  const srv = (a) => JSON.parse(a[a.indexOf("--mcp-config") + 1]).mcpServers["finanzas-asesor"].args;
  const val = (a, k) => a[a.indexOf(k) + 1];

  const escrita = argumentosDeClaude(base);
  assert.equal(val(srv(escrita), "--origen"), "semana");
  assert.equal(val(escrita, "--allowedTools"), "mcp__finanzas-asesor");

  const completa = argumentosDeClaude({ ...base, ...pedidoDeJunta("completa") });
  assert.equal(val(srv(completa), "--origen"), "junta");
  assert.equal(val(completa, "--allowedTools"), "mcp__finanzas-asesor", "la junta completa lleva el servidor entero");

  const paso = argumentosDeClaude({ ...base, ...pedidoDeJunta("deuda-total") });
  assert.equal(val(srv(paso), "--origen"), "junta");
  assert.deepEqual(de(paso, "--allowedTools").slice(0, 1), ["mcp__finanzas-asesor__deuda-total"]);
  assert.equal(paso.indexOf("--allowedTools") + 2, paso.indexOf("--setting-sources"), "un paso permite sólo su herramienta");

  const doble = argumentosDeClaude({ ...base, ...pedidoDeJunta("cuando-libre-de-deudas") });
  const permitidas = doble.slice(doble.indexOf("--allowedTools") + 1, doble.indexOf("--setting-sources"));
  assert.deepEqual(permitidas, ["mcp__finanzas-asesor__alcanza-este-mes", "mcp__finanzas-asesor__cuando-libre-de-deudas"]);
});

// Intent (FINC-212 A2): claude gets an explicit environment and the no-extra-traffic switch, whatever the parent holds.
test("entornoDeClaude: sólo lo que claude necesita, y el interruptor de tráfico no esencial siempre", () => {
  const padre = {
    PATH: "/usr/bin:/bin", HOME: "/Users/ejemplo", TMPDIR: "/var/folders/xx/T/", USER: "ejemplo", LOGNAME: "ejemplo", LANG: "es_MX.UTF-8",
    ANTHROPIC_API_KEY: "sk-ant-ejemplo", HTTPS_PROXY: "http://127.0.0.1:3128",
    AWS_SECRET_ACCESS_KEY: "no-sale", GITHUB_TOKEN: "no-sale", SSH_AUTH_SOCK: "/tmp/agent.1", FINCO_DATOS: "/algun/hogar",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "0", CLAUDE_CODE_USE_BEDROCK: "1",
  };
  assert.deepEqual(entornoDeClaude(padre), {
    PATH: "/usr/bin:/bin", HOME: "/Users/ejemplo", TMPDIR: "/var/folders/xx/T/", USER: "ejemplo", LOGNAME: "ejemplo", LANG: "es_MX.UTF-8",
    ANTHROPIC_API_KEY: "sk-ant-ejemplo", HTTPS_PROXY: "http://127.0.0.1:3128",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  });
  assert.deepEqual(entornoDeClaude({}), { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" });
});

test("el claude lanzado recibe el entorno armado: sin secretos del padre y con el interruptor puesto", async () => {
  const e = entorno();
  const puestas = { AWS_SECRET_ACCESS_KEY: "no-sale-aws", GITHUB_TOKEN: "no-sale-gh", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "0" };
  const previas = Object.fromEntries(Object.keys(puestas).map((k) => [k, process.env[k]]));
  try {
    Object.assign(process.env, puestas);
    const { preguntar } = await app(e, { llamadas: ["deuda-total"] });
    const r = await preguntar(PREGUNTA);
    assert.match(r.cuerpo, /Respuesta de prueba/);
    const { env } = JSON.parse(readFileSync(e.log, "utf8"));
    assert.equal(env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, "1");
    for (const k of ["AWS_SECRET_ACCESS_KEY", "GITHUB_TOKEN"]) assert.equal(k in env, false, `${k} llegó a claude`);
    assert.equal(env.HOME, process.env.HOME);
    assert.equal(env.PATH.split(delimiter)[0], join(e.dir, "bin"));
  } finally {
    for (const [k, v] of Object.entries(previas)) v === undefined ? delete process.env[k] : (process.env[k] = v);
    e.limpiar();
  }
});

// FC-Entry 108: select the model once for both launches, without changing Claude Code's sign-in.
test('Model choice persists across visits and both the chat and weekly meeting use it', async () => {
  const e = entorno();
  try {
    const chat = await app(e);
    const selected = async model => {
      await chat.preguntar(PREGUNTA);
      const { argv } = stdinVisto(e);
      assert.deepEqual(argv.flatMap((v, i) => v === '--model' ? [argv[i + 1]] : []), model ? [model] : []);
    };
    await selected(null);
    for (const model of ['sonnet', 'opus', 'haiku']) {
      const saved = await chat.submit('/cfo/model', { model });
      assert.deepEqual([saved.codigo, saved.cabeceras.location], [303, '/cfo']);
      const reopened = await app({ ...e, visit: {} });
      assert.ok((await reopened.get('/cfo')).cuerpo.includes(`<option value="${model}" selected>`));
      await selected(model);
    }
    assert.equal((await chat.submit('/cfo/model', { model: 'fable' })).codigo, 400);
    assert.equal((await juntaSola(e)).ok, true);
    const { argv } = stdinVisto(e);
    assert.deepEqual(argv.slice(argv.indexOf('--model'), argv.indexOf('--model') + 2), ['--model', 'haiku']);
    await chat.submit('/cfo/model', { model: 'default' });
    await selected(null);
    rmSync(e.log);
    writeFileSync(join(e.bitacora, 'cfo-model'), 'unsupported');
    assert.match((await chat.preguntar(PREGUNTA)).cuerpo, /Elige y guarda un modelo válido/);
    assert.equal(existsSync(e.log), false);
  } finally { e.limpiar(); }
});

test('A submitted suggestion redirects to a read-only progress page and keeps the answer in this visit', async () => {
  const e = entorno();
  try {
    const chat = await app(e, { llamadas: ['deuda-total'] });
    const other = await app({ ...e, visit: {} });
    const form = await chat.get('/cfo');
    const suggestions = [...form.cuerpo.matchAll(/name="suggestion" value="([^"]+)"/g)].map(m => m[1]);
    assert.equal(suggestions.length, 3);
    const pending = await chat.submit('/semana/preguntar', { suggestion: suggestions[0] });
    assert.deepEqual([pending.codigo, pending.cabeceras.location], [303, '/cfo']);
    const duplicate = await chat.submit('/semana/preguntar', { suggestion: suggestions[0] });
    assert.equal(duplicate.fin, undefined, 'no second consultation');
    const waiting = await chat.get('/cfo');
    assert.match(waiting.cuerpo, /<meta http-equiv="refresh" content="2">/);
    assert.doesNotMatch(waiting.cuerpo, /<script\b|name="pregunta"/);
    await pending.fin;
    for (let i = 0; i < 2; i++) {
      const completed = await chat.get('/cfo');
      assert.match(completed.cuerpo, /Respuesta de prueba: 1 llamadas, 0 negadas/);
      assert.doesNotMatch(completed.cuerpo, /<meta http-equiv="refresh"/);
      assert.equal((completed.cuerpo.match(/data-vuelta="/g) ?? []).length, 1);
    }
    assert.doesNotMatch((await other.get('/cfo')).cuerpo, /Respuesta de prueba|name="hilo"/);
    assert.equal(lineasDe(e.bitacora).length, 1);
  } finally { e.limpiar(); }
});

test('A proposed change links to its existing review and does not offer to apply it in chat', async () => {
  const e = entorno();
  try {
    const chat = await app(e, { llamadas: [['proponer-cambio', { respuestas: [{ pregunta_id: 'seguro-auto-sin-dato', respuesta: 'no-tenemos' }] }]] });
    const reply = await chat.preguntar('¿Qué seguros faltan?');
    const form = servedForm(reply, 'Revisar la propuesta');
    assert.ok(form.fields.propuesta, 'the real advisor created a reviewable proposal');
    assert.equal(form.route, '/asesor/propuestas');
    assert.ok(![...reply.cuerpo.matchAll(/href="([^"]+)"/g)].some(([, url]) => url.includes(form.fields.propuesta)));
    const review = await chat.submit(form.route, form.fields);
    assert.ok(review.cuerpo.includes(`name="propuesta" value="${form.fields.propuesta}"`));
    assert.doesNotMatch(reply.cuerpo, /action="\/asesor\/propuestas\/aplicar"/);
    const files = readdirSync(join(e.bitacora, 'propuestas'));
    const file = files.find(f => f.includes(form.fields.propuesta));
    assert.ok(file);
    writeFileSync(join(e.bitacora, 'propuestas', file), 'unreadable');
    const damaged = await chat.get('/cfo');
    assert.match(damaged.cuerpo, /No se pudo leer esta propuesta/);
    assert.equal(servedForm(damaged, 'Revisar la propuesta').fields.propuesta, form.fields.propuesta);
    const missing = await chat.submit(form.route, { propuesta: 'missing' });
    assert.match(missing.cuerpo, /esa propuesta ya no está/);
    assert.match(missing.cuerpo, /href="\/asesor\/propuestas">Ver todas las propuestas/);
    assert.doesNotMatch(missing.cuerpo, /no hay propuestas/);
  } finally { e.limpiar(); }
});

// FC-Entry 108: implicit submit sends what was typed; stale tabs cannot send or clear newer history.
test('Enter submits the typed question and an older tab cannot send or clear unseen turns', async () => {
  const e = entorno();
  try {
    const chat = await app(e);
    const fresh = servedForm(await chat.get('/cfo'), 'name="pregunta"');
    const first = fresh.body.match(/<button\b([^>]*)>/)[1];
    assert.doesNotMatch(first, /name=/, 'Enter must not choose a suggestion or a meeting shortcut');
    const typed = '¿Qué conviene revisar hoy?';
    const ask = async (form, fields) => { const r = await chat.submit(form.route, { ...form.fields, ...fields }); await r.fin; return chat.get('/cfo'); };
    const one = await ask(fresh, { pregunta: typed });
    assert.equal(stdinVisto(e).pregunta, typed);
    const current = servedForm(one, 'name="pregunta"');
    const reset = servedForm(one, 'Nueva conversación');
    const two = await ask(current, { pregunta: '¿Y después?' });
    rmSync(e.log);
    for (const [form, fields] of [[fresh, { pregunta: 'Pregunta vieja' }], [current, { pregunta: 'Pregunta vieja' }], [reset, {}]]) {
      const unchanged = await ask(form, fields);
      assert.equal(hiloDe(unchanged), hiloDe(two));
      assert.match(unchanged.cuerpo, /conversación cambió/);
      assert.match(unchanged.cuerpo, /Vuelta 2 de 6/);
      assert.equal(existsSync(e.log), false);
    }
  } finally { e.limpiar(); }
});

test('A replaced meeting cannot seed an unseen follow-up', async () => {
  const e = entorno();
  try {
    const chat = await app(e, { extra: { env: e.env({ FINCO_PRUEBA_EXTRA: ' Paga primero la tarjeta A.' }) } });
    const original = await chat.preguntar(PREGUNTA);
    assert.match(original.cuerpo, /Paga primero la tarjeta Alfa sint/);
    await juntaSola(e);
    const form = servedForm(await chat.get('/cfo', { junta: '1' }), 'name="pregunta"');
    await juntaSola(e, { FINCO_PRUEBA_EXTRA: ' Otra junta sintética.' });
    rmSync(e.log);
    const replaced = await chat.submit(form.route, { ...form.fields, pregunta: '¿Y ahora?' });
    await replaced.fin;
    assert.equal(existsSync(e.log), false);
    const refused = await chat.get('/cfo');
    assert.match(refused.cuerpo, /Esta junta ya no se puede seguir/);
    assert.equal(hiloDe(refused), hiloDe(original));
  } finally { e.limpiar(); }
});

// Both clients use the same monthly budget, but a desktop write does not belong to the open chat.
test('Concurrent desktop usage counts for the month, not for this question', async () => {
  const e = entorno();
  try {
    const chat = await app(e, { llamadas: ['proximos-cortes'] });
    const form = servedForm(await chat.get('/cfo'), 'name="pregunta"');
    const posted = await chat.submit(form.route, { ...form.fields, pregunta: PREGUNTA });
    sembrarSobres(e.bitacora, 1);
    const waiting = await chat.get('/cfo');
    assert.doesNotMatch(waiting.cuerpo, /Consultas registradas: tus deudas/);
    await posted.fin;
    const page = await chat.get('/cfo');
    assert.match(page.cuerpo, /Gastó 1 sobre de 60 al mes/);
    assert.match(page.cuerpo, /Este mes: <b>2 de 60/);
    assert.match(page.cuerpo, /Herramientas: <code>proximos-cortes<\/code>\./);
    assert.equal(existsSync(stdinVisto(e).cwd), false, 'the per-run receipt expires with the temporary directory');
  } finally { e.limpiar(); }
});

// The stand-in waits for a file event after a real lookup. No clock delay decides the order of the two calls.
async function whilePaused(e, run, inspect) {
  let watcher, completion;
  try {
    const ready = new Promise(done => { watcher = watch(dirname(e.log), () => { if (existsSync(e.log + '.ready')) done(); }); });
    completion = run();
    await Promise.race([ready, completion.then(() => { throw new Error('client finished before inspection'); })]);
    await inspect(stdinVisto(e).cwd);
  } finally {
    watcher?.close();
    writeFileSync(e.log + '.continue', '');
    await completion;
  }
  return completion;
}

// FC-Entry 109: losing the optional progress receipt must never cancel an audited delivery.
for (const fault of ['removed', 'read-only', 'restored']) test(`Loss of progress preserves delivery, the monthly audit, and proposal review: ${fault}`, async () => {
  const e = entorno();
  let directory;
  try {
    const chat = await app(e, { modo: fault === 'restored' ? 'restore-access' : 'inspect-receipt', llamadas: ['deuda-total', ['proponer-cambio', {
      respuestas: [{ pregunta_id: 'seguro-auto-sin-dato', respuesta: 'no-tenemos' }],
    }]] });
    const reply = await whilePaused(e, () => chat.preguntar(PREGUNTA), async cwd => {
      assert.equal(realpathSync(dirname(cwd)), realpathSync(tmpdir()));
      assert.match(basename(cwd), /^finco-cfo-[a-zA-Z0-9]{6}$/);
      assert.deepEqual(readdirSync(cwd), ['lookups']);
      directory = cwd;
      const file = join(cwd, 'lookups');
      assert.equal(statSync(file).mode & 0o777, 0o600);
      assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { herramienta: 'deuda-total', resultado: 'emitido' });
      assert.match((await chat.get('/cfo')).cuerpo, /Consultas registradas: tus deudas/);
      if (fault === 'removed') rmSync(file);
      else { chmodSync(file, 0o400); chmodSync(cwd, 0o500); }
      const waiting = await chat.get('/cfo');
      assert.match(waiting.cuerpo, /Consulta en curso · detalle no disponible/);
      assert.match(waiting.cuerpo, /http-equiv="refresh"/);
    });
    assert.match(reply.cuerpo, /Respuesta de prueba: 2 llamadas, 0 negadas/);
    assert.match(reply.cuerpo, /El detalle de las consultas y los sobres de esta respuesta no está disponible/);
    assert.doesNotMatch(reply.cuerpo, /Gastó [01] sobres?|http-equiv="refresh"/);
    assert.match(reply.cuerpo, /Este mes: <b>2 de 60/);
    const review = servedForm(reply, 'Revisar la propuesta');
    assert.ok((await chat.submit(review.route, review.fields)).cuerpo.includes(`name="propuesta" value="${review.fields.propuesta}"`));
    if (fault === 'read-only') {
      assert.equal(JSON.parse(readFileSync(join(directory, 'lookups'), 'utf8')).herramienta, 'deuda-total');
      assert.match(reply.cuerpo, /No se pudo retirar la carpeta temporal/);
    } else assert.equal(existsSync(directory), false);
  } finally {
    if (directory && existsSync(directory)) {
      chmodSync(directory, 0o700); rmSync(join(directory, 'lookups'), { force: true }); rmdirSync(directory);
    }
    e.limpiar();
  }
});

test('A missing transmitter directory cannot stop delivery or certify an empty receipt', async () => {
  const e = entorno();
  try {
    const chat = await app(e, { modo: 'lost-on-startup', llamadas: ['deuda-total'] });
    const reply = await chat.preguntar(PREGUNTA);
    assert.match(reply.cuerpo, /Respuesta de prueba: 1 llamadas, 0 negadas/);
    assert.match(reply.cuerpo, /El detalle de las consultas y los sobres de esta respuesta no está disponible/);
    assert.deepEqual(lineasDe(e.bitacora).map(l => l.resultado), ['emitido']);
  } finally { e.limpiar(); }
});

for (const surface of ['chat', 'meeting']) test(`A debt renamed during the ${surface} cannot be emitted under its old alias`, async () => {
  const e = entorno();
  try {
    const calls = ['deuda-total', 'deuda-total'];
    const env = { FAKE_MODO: 'inspect-receipt', FAKE_LLAMADAS: JSON.stringify(calls), FAKE_EXTRA: ' Paga primero la tarjeta A.' };
    const chat = await app(e, { extra: { env: e.env(env) } });
    const run = surface === 'chat' ? () => chat.preguntar(PREGUNTA) : () => juntaSola(e, env);
    const result = await whilePaused(e, run, () => changeDebtOrder(chat.rutas.db));
    const page = surface === 'chat' ? result : await chat.ver();
    assert.deepEqual(lineasDe(e.bitacora).map(l => l.resultado), ['emitido', 'rechazado']);
    assert.match(page.cuerpo, /Respuesta de prueba: 2 llamadas, 1 negadas/);
    assert.equal(JSON.stringify(stdinVisto(e)).includes('Alfa sint'), false);
    if (surface === 'chat') assert.match(page.cuerpo, /Paga primero la tarjeta Alfa sint/);
    else {
      assert.match(page.cuerpo, /Paga primero la tarjeta A\./);
      assert.equal(meetingLink(page.cuerpo), null, 'the saved map belongs to the first, successful lookup');
    }
  } finally { e.limpiar(); }
});

test('A saved weekly answer with missing progress never claims zero envelopes', async () => {
  const e = entorno();
  try {
    const chat = await app(e);
    const { registro } = await juntaSola(e, { FAKE_MODO: 'missing-receipt' });
    assert.deepEqual([registro.ok, registro.sobres, registro.herramientas, registro.tope], [true, null, null, null]);
    const week = await chat.ver();
    assert.match(week.cuerpo, /Respuesta de prueba: 1 llamadas, 0 negadas/);
    assert.match(week.cuerpo, /El detalle de las consultas y los sobres de esta respuesta no está disponible/);
    assert.doesNotMatch(week.cuerpo, /Gastó 0 sobres/);
    assert.deepEqual(lineasDe(e.bitacora).map(l => l.resultado), ['emitido']);
  } finally { e.limpiar(); }
});

test('An expired visit cannot read the chat or save a preference', async () => {
  const e = entorno();
  try {
    const { rutas } = await app(e);
    for (const [metodo, ruta] of [['GET', '/cfo'], ['POST', '/cfo/model'], ['POST', '/semana/preguntar']]) {
      const r = await manejar({ metodo, ruta, consulta: {}, cuerpo: { model: 'opus', pregunta: PREGUNTA }, ctx: { rutas, bitacora: e.bitacora, hoy: HOY } });
      assert.equal(r.codigo, 403);
      assert.doesNotMatch(r.cuerpo, /id="cf-input"/);
    }
    assert.equal(existsSync(join(e.bitacora, 'cfo-model')), false);
    assert.equal(existsSync(e.log), false);
  } finally { e.limpiar(); }
});
