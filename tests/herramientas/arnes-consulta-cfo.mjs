// arnes-consulta-cfo — the synthetic household for scripts/lib/asesor/consulta-cfo*.test.mjs: a stand-in Claude client that
// runs the real MCP transmitter, and the helpers both files share (FC-Entries 078–081 and 108).

import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmdirSync, rmSync, statSync, watch, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { sembrarHogar, HOY } from "../fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "../../scripts/lib/app-local/app.mjs";
import { huellaDeSobre, lineaDeBitacora, TOPE_SOBRES_POR_MES } from "../../scripts/lib/asesor/bitacora.mjs";
import { abrirBitacora, leerBitacora } from "../../scripts/lib/asesor/bitacora-disco.mjs";
import { argumentosDeClaude, entornoDeClaude, entradaDeLaConsulta, gastoDeLasLineas, juzgarPregunta, pedidoDeJunta, respuestaDeLaSalida, sobresDelPaso } from "../../scripts/lib/asesor/consulta-cfo.mjs";
import { instruccionesDelCFO, META_SOBRES_DE_LA_JUNTA, PASOS_DE_LA_JUNTA } from "../../scripts/lib/asesor/junta.mjs";
import { conNombresReales, mapaDeNombres } from "../../scripts/lib/asesor/nombres-en-pantalla.mjs";
import { cabeOtraVuelta, crearAlmacenDeHilos, MAX_CARACTERES_DEL_HILO, MAX_HILOS, MAX_VUELTAS, VIDA_SIN_USO_MS } from "../../scripts/lib/asesor/hilo-cfo.mjs";
import { lineasDeCondiciones } from "../../scripts/lib/asesor/condiciones.mjs";
import { esc } from "../../scripts/lib/pagina-local.mjs";
import { correrJuntaSola } from "../../scripts/lib/asesor/junta-sola.mjs";

export const RAIZ = resolve(import.meta.dirname, "../..");

// El `claude` falso: vuelca su argv, su cwd y la pregunta (por stdin) en FINCO_PRUEBA_LOG, levanta el servidor
// que le nombra --mcp-config y llama las herramientas de FINCO_PRUEBA_LLAMADAS, como lo haría el modelo.
export const CLAUDE_FALSO = `#!/usr/bin/env node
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
if (process.env.FINCO_PRUEBA_MODO === 'lost-on-startup') {
  const missing = mkdtempSync(join(tmpdir(), 'finco-cfo-')); rmdirSync(missing);
  srv.args[srv.args.indexOf('--run') + 1] = basename(missing);
}
const hijo = spawn(srv.command, srv.args, { stdio: ["pipe", "pipe", "inherit"] });
const lineas = createInterface({ input: hijo.stdout })[Symbol.asyncIterator]();
const rpc = async (id, method, params) => { hijo.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\\n"); return JSON.parse((await lineas.next()).value); };
await rpc(1, "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "falso", version: "1" } });
if (process.env.FINCO_PRUEBA_MODO === 'missing-receipt') rmSync('lookups');
const respuestas = [];
let id = 2;
for (const call of JSON.parse(process.env.FINCO_PRUEBA_LLAMADAS ?? "[]")) {
  const [name, args] = Array.isArray(call) ? call : [call, {}];
  respuestas.push((await rpc(id++, "tools/call", { name, arguments: args })).result);
  if (respuestas.length === 1 && ['inspect-receipt', 'restore-access'].includes(process.env.FINCO_PRUEBA_MODO)) {
    const signal = process.env.FINCO_PRUEBA_LOG;
    await new Promise(done => {
      const check = () => { if (existsSync(signal + '.continue')) { watcher.close(); done(); } };
      const watcher = watch(dirname(signal), check);
      writeFileSync(signal + '.ready', ''); check();
    });
  }
}
if (process.env.FINCO_PRUEBA_MODO === 'restore-access') { chmodSync('lookups', 0o600); chmodSync('.', 0o700); }
hijo.stdin.end();
const negadas = respuestas.filter((r) => r.isError).length;
salir({ type: "result", is_error: false, structured_output: { respuesta: "Respuesta de prueba: " + respuestas.length + " llamadas, " + negadas + " negadas." + (process.env.FINCO_PRUEBA_EXTRA ?? "") } });
`;

export function entorno() {
  const dir = mkdtempSync(join(tmpdir(), "fc-cfo-"));
  const bin = join(dir, "bin");
  const hogar = join(dir, "hogar");
  const log = join(dir, "log");
  for (const d of [bin, hogar, log]) mkdirSync(d);
  writeFileSync(join(bin, "claude"), CLAUDE_FALSO);
  chmodSync(join(bin, "claude"), 0o755);
  const bitacora = join(dir, "bitacora");
  // An allowlist, never `process.env`: the stand-in dumps the env it receives to its log, and a runner's env is not invented data.
  const casa = join(dir, "casa");
  mkdirSync(casa);
  const env = (extra = {}) => ({ HOME: casa, LANG: "C", PATH: [bin, dirname(process.execPath), "/usr/bin", "/bin"].join(delimiter), FINCO_PRUEBA_LOG: join(log, "claude.json"), ...extra });
  return { dir, hogar, bitacora, log: join(log, "claude.json"), env, limpiar: () => rmSync(dir, { recursive: true, force: true }) };
}

export function servedForm(page, control) {
  const form = [...page.cuerpo.matchAll(/<form\b[^>]* action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g)].find(([, , body]) => body.includes(control));
  assert.ok(form, `missing form for ${control}`);
  return { route: form[1], body: form[2], fields: Object.fromEntries([...form[2].matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)].map(([, k, v]) => [k, v])) };
}

export async function app(e, { llamadas = [], modo, extra = {}, hilos } = {}) {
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
export function sembrarSobres(dir, n) {
  const b = abrirBitacora({ dir });
  for (let i = 0; i < n; i++) b.anotar(lineaDeBitacora({ ahora: new Date(), herramienta: "deuda-total", resultado: "emitido", huella: huellaDeSobre(`s${i}`, b.clave), n_mes: i + 1 }));
}
export const lineasDe = (dir) => leerBitacora({ dir }).lineas;
export const PREGUNTA = "¿Cómo voy con las deudas este mes?";


export const hiloDe = (r) => r.cuerpo.match(/name="hilo" value="([0-9a-f]{32})"/)?.[1] ?? null;
export const stdinVisto = (e) => JSON.parse(readFileSync(e.log, "utf8"));
export function changeDebtOrder(path) {
  const db = new DatabaseSync(path);
  try { db.exec("PRAGMA foreign_keys = OFF; UPDATE tarjeta SET etiqueta = 'Zeta sint' WHERE etiqueta = 'Alfa sint'"); } finally { db.close(); }
}
/** Un almacén con reloj a mano, para no esperar 60 minutos. */
export function almacenConReloj() {
  const reloj = { t: 1_000_000 };
  return { reloj, hilos: crearAlmacenDeHilos({ ahora: () => reloj.t }) };
}



// ── «Preguntar sobre esta junta» (SPEC-finanzas§asesor-A9, FC-Entry 081): el plan aprobado de FIC-162 pide que, si existe la
// junta guardada de los lunes, un botón abra el hilo con ella como primera vuelta. La junta sale por el camino real
// (`correrJuntaSola`) con el claude falso en el PATH del proceso mientras corre.

export async function juntaSola(e, extra = {}) {
  const antes = { ...process.env };
  Object.assign(process.env, e.env({ FINCO_PRUEBA_LLAMADAS: JSON.stringify(["deuda-total"]), FINCO_PRUEBA_EXTRA: " Paga primero la tarjeta A.", ...extra }));
  try { return await correrJuntaSola({ db: join(e.hogar, "s.sqlite"), bitacora: e.bitacora, hoy: HOY }); }
  finally {
    for (const k of Object.keys(process.env)) if (!(k in antes)) delete process.env[k];
    Object.assign(process.env, antes);
  }
}
export const meetingLink = html => html.match(/<a [^>]*data-junta-cfo-preguntar href="([^"]+)"/)?.[1] ?? null;

// The stand-in waits for a file event after a real lookup. No clock delay decides the order of the two calls.
export async function whilePaused(e, run, inspect) {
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
