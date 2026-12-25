// La junta que el CFO hace solo cada lunes (FIC-162 `semanal`, FC-Entry 080, SPEC-finanzas§asesor-A9). Intención:
// el capitán pidió que la junta quede lista en «Tu semana» sin abrir nada, con tope duro de 8 sobres por corrida,
// sin dos servidores sobre la bitácora y sin que la junta ni los nombres reales lleguen a ella. El `claude` es un
// guion falso en el PATH que habla con el servidor MCP REAL; el libro es el hogar sintético del repo; osascript
// y launchctl son de descarte: el claude real, el aviso real y el launchd real no se tocan.

import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync, realpathSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { plistReaderStandIn, paqueteDeUtileria } from "../../../tests/herramientas/launchctl-de-utileria.mjs";
import { sembrarHogar, HOY } from "../../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { manejar } from "../app-local/app.mjs";
import { huellaDeSobre, lineaDeBitacora, MOTIVOS_DE_NEGATIVA, TOPE_MAX_POR_CORRIDA, TOPE_SOBRES_POR_MES } from "./bitacora.mjs";
import { abrirBitacora, leerBitacora } from "./bitacora-disco.mjs";
import { argumentosDeClaude, consultarAlCFO, TIEMPO_MAX_MS } from "./consulta-cfo.mjs";
import { correrJuntaSola, TIEMPO_DE_LA_JUNTA_MS } from "./junta-sola.mjs";
import { tomarCandado } from "./candado-consulta.mjs";
import { guardarJunta, leerJunta, registroDeJunta, validarJunta } from "./junta-guardada.mjs";
import { META_SOBRES_DE_LA_JUNTA, llamadasDeLaJunta } from "./junta.mjs";
import { AVISO_JUNTA_LISTA, TEXTOS_AVISO, textoDeAvisoSeguro } from "../avisos.mjs";

const RAIZ = resolve(import.meta.dirname, "../../..");
const CLI = join(RAIZ, "scripts/cfo-junta.mjs");
const MCP = join(RAIZ, "scripts/asesor-mcp.mjs");

// Como el de tests/herramientas/arnes-consulta-cfo.mjs, pero cada llamada trae sus argumentos y FINCO_PRUEBA_DEMORA_MS lo deja vivo un rato.
const CLAUDE_FALSO = `#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
const argv = process.argv.slice(2);
let pregunta = "";
for await (const d of process.stdin) pregunta += d;
writeFileSync(process.env.FINCO_PRUEBA_LOG, JSON.stringify({ argv, cwd: process.cwd(), pregunta }));
if (process.env.FINCO_PRUEBA_MODO === "falla") process.exit(1);
const cfg = JSON.parse(argv[argv.indexOf("--mcp-config") + 1]);
const [, srv] = Object.entries(cfg.mcpServers)[0];
const hijo = spawn(srv.command, srv.args, { stdio: ["pipe", "pipe", "inherit"] });
const lineas = createInterface({ input: hijo.stdout })[Symbol.asyncIterator]();
const rpc = async (id, method, params) => { hijo.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\\n"); return JSON.parse((await lineas.next()).value); };
await rpc(1, "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "falso", version: "1" } });
if (process.env.FINCO_PRUEBA_DEMORA_MS) await new Promise((r) => setTimeout(r, Number(process.env.FINCO_PRUEBA_DEMORA_MS)));
const respuestas = [];
let id = 2;
for (const l of JSON.parse(process.env.FINCO_PRUEBA_LLAMADAS ?? "[]")) { const [name, args] = Array.isArray(l) ? l : [l, {}]; respuestas.push((await rpc(id++, "tools/call", { name, arguments: args })).result); }
hijo.stdin.end();
const negadas = respuestas.filter((r) => r.isError).length;
process.stdout.write(JSON.stringify({ type: "result", is_error: false, structured_output: { respuesta: "Junta de prueba: " + respuestas.length + " llamadas, " + negadas + " negadas. Paga primero la tarjeta A." } }));
`;

function entorno() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "fc-junta-")));
  const bin = join(dir, "bin");
  const hogar = join(dir, "hogar");
  mkdirSync(bin); mkdirSync(hogar);
  writeFileSync(join(bin, "claude"), CLAUDE_FALSO);
  writeFileSync(join(bin, "osascript"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${join(dir, "osascript.log")}"\n`);
  for (const b of ["claude", "osascript"]) chmodSync(join(bin, b), 0o755);
  const bitacora = join(dir, "asesor");
  const db = join(hogar, "s.sqlite");
  const env = (extra = {}) => ({ ...process.env, PATH: `${paqueteDeUtileria(dir)}${delimiter}${bin}${delimiter}${process.env.PATH}`, FINCO_PRUEBA_LOG: join(dir, "claude.json"), FINCO_PLUTIL: plistReaderStandIn(dir), ...extra });
  const junta = llamadasDeLaJunta({ mes: HOY.slice(0, 7), abonoMensualCentavos: 100000 });
  const correr = (extra = {}, args = ["correr"]) => spawnSync(process.execPath, [CLI, ...args, "--db", db, "--bitacora", bitacora, "--hoy", HOY], { encoding: "utf8", env: env({ FINCO_PRUEBA_LLAMADAS: JSON.stringify(junta), ...extra }) });
  return {
    dir, bin, hogar, db, bitacora, junta, env, correr, log: join(dir, "claude.json"), osascript: join(dir, "osascript.log"),
    limpiar: () => rmSync(dir, { recursive: true, force: true }),
  };
}
const sembrado = async (e) => { if (!existsSync(e.db)) await sembrarHogar(e.db, { raiz: RAIZ }); };

function sembrarSobres(dir, n) {
  const b = abrirBitacora({ dir });
  for (let i = 0; i < n; i++) b.anotar(lineaDeBitacora({ ahora: new Date(), herramienta: "deuda-total", resultado: "emitido", huella: huellaDeSobre(`s${i}`, b.clave), n_mes: i + 1 }));
}
const lineasDe = (dir) => leerBitacora({ dir }).lineas;
const archivosDe = (d) => readdirSync(d, { recursive: true, withFileTypes: true }).filter((x) => x.isFile()).map((x) => join(x.parentPath, x.name));
const paginaSemana = (e) => manejar({
  metodo: "GET", ruta: "/semana", cuerpo: {},
  ctx: { rutas: { db: e.db, local: join(e.hogar, "local.json"), store: join(e.hogar, "store.json"), sesion: join(e.hogar, "sesion.json"), taxonomia: join(RAIZ, "taxonomy.json"), raiz: e.hogar, etiquetas: join(e.hogar, "etiquetas.json"), recurrentes: join(e.hogar, "recurrentes.json") }, hoy: HOY, bitacora: e.bitacora, apagar() {} },
});

test("la junta sale sola: se guarda en seudónimos con 0600, «Tu semana» la dibuja arriba del enlace al chat con nombres reales y el aviso no lleva cifras", async () => {
  const e = entorno();
  try {
    await sembrado(e);
    const r = e.correr({}, ["correr", "--notificar"]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /junta lista; 7 sobre\(s\)/);

    const ruta = join(e.bitacora, "junta.json");
    assert.equal(statSync(ruta).mode & 0o777, 0o600);
    assert.equal(statSync(e.bitacora).mode & 0o777, 0o700);
    const guardada = JSON.parse(readFileSync(ruta, "utf8"));
    assert.equal(guardada.fecha, HOY);
    assert.equal(guardada.ok, true);
    assert.equal(guardada.sobres, 7);
    assert.deepEqual(guardada.herramientas, e.junta.map(([h]) => h), "las herramientas salen de la bitácora, en orden");
    assert.match(guardada.respuesta, /tarjeta A/);
    assert.doesNotMatch(readFileSync(ruta, "utf8"), /Alfa/, "lo guardado está en seudónimos");

    const v = await paginaSemana(e);
    assert.equal(v.codigo, 200);
    const j = v.cuerpo.indexOf("data-junta-cfo");
    assert.ok(j > 0 && j < v.cuerpo.indexOf('data-consulta-cfo href="/cfo"'), "the saved meeting precedes the conversation link");
    assert.match(v.cuerpo, /Consulta del CFO, no veredicto/);
    assert.match(v.cuerpo, /Paga primero la tarjeta Alfa sint\./, "los nombres reales sólo en pantalla");
    assert.match(v.cuerpo, /Gastó 7 sobres de 150 al mes/);

    const aviso = readFileSync(e.osascript, "utf8");
    assert.ok(aviso.includes("Tu CFO dejó la junta de la semana: ábrela en Tu semana"));
    assert.doesNotMatch(aviso, /\d{2,}/, "ni una cifra en la notificación");
  } finally { e.limpiar(); }
});

test("la junta sigue en «Tu semana» tras guardar la revisión", async () => {
  const e = entorno();
  try {
    await sembrado(e);
    assert.equal(e.correr().status, 0);
    const ctx = { rutas: { db: e.db, local: join(e.hogar, "local.json"), store: join(e.hogar, "store.json"), sesion: join(e.hogar, "sesion.json"), taxonomia: join(RAIZ, "taxonomy.json"), raiz: e.hogar, etiquetas: join(e.hogar, "etiquetas.json"), recurrentes: join(e.hogar, "recurrentes.json") }, hoy: HOY, bitacora: e.bitacora, apagar() {} };
    const sim = await manejar({ metodo: "POST", ruta: "/semana/simular", cuerpo: { respuesta: "hecho", porque: "ya lo pagué" }, ctx });
    const token = /name="token" value="([^"]+)"/.exec(sim.cuerpo)?.[1];
    assert.ok(token, "la simulación trae su token");
    const guardada = await manejar({ metodo: "POST", ruta: "/semana/guardar", cuerpo: { token, respuesta: "hecho", porque: "ya lo pagué" }, ctx });
    assert.match(guardada.cuerpo, /Revisión y respuesta guardadas/);
    assert.match(guardada.cuerpo, /data-junta-cfo>/, "tras guardar la revisión");
  } finally { e.limpiar(); }
});

test("los seudónimos van por posición: si las deudas cambian desde la junta, «Tu semana» no pone nombres y lo dice", async () => {
  const e = entorno();
  try {
    await sembrado(e);
    assert.equal(e.correr().status, 0);
    const guardada = JSON.parse(readFileSync(join(e.bitacora, "junta.json"), "utf8"));
    assert.match(guardada.mapa, /^hmac-sha256:[0-9a-f]{64}$/);
    assert.equal(readFileSync(join(e.bitacora, "junta.json"), "utf8").includes("Alfa"), false, "la huella no deja leer etiquetas");
    assert.match((await paginaSemana(e)).cuerpo, /tarjeta Alfa sint\./);

    // «Alfa sint» pasa a llamarse «Zeta sint»: «Beta sint» sube a ser la tarjeta A y el nombre real de la tarjeta A cambia.
    const db = new DatabaseSync(e.db);
    db.exec("PRAGMA foreign_keys = OFF; UPDATE tarjeta SET etiqueta = 'Zeta sint' WHERE etiqueta = 'Alfa sint'");
    db.close();
    const v = (await paginaSemana(e)).cuerpo;
    assert.match(v, /Paga primero la tarjeta A\./, "se queda en seudónimos");
    assert.doesNotMatch(v, /Paga primero la tarjeta (Alfa|Beta|Zeta) sint/);
    assert.match(v, /Tus deudas cambiaron desde la junta/);
    assert.doesNotMatch(v, /finco puso tus nombres/);
  } finally { e.limpiar(); }
});

test("la junta de launchd espera más que una consulta de «Tu semana» y, pasado su tiempo, guarda tiempo-agotado", async () => {
  const e = entorno();
  const entornoOriginal = { ...process.env };
  try {
    await sembrado(e);
    assert.ok(TIEMPO_DE_LA_JUNTA_MS > TIEMPO_MAX_MS, "el claude real tardó más de 180 s bajo Background");
    Object.assign(process.env, e.env({ FINCO_PRUEBA_LLAMADAS: JSON.stringify(e.junta), FINCO_PRUEBA_DEMORA_MS: "4000" }));
    const r = await correrJuntaSola({ db: e.db, bitacora: e.bitacora, hoy: HOY, tiempoMs: 1500 });
    assert.deepEqual([r.ok, r.motivo], [false, "tiempo-agotado"], "el tiempo llega hasta consultarAlCFO");
    assert.equal(leerJunta(e.bitacora).junta.motivo, "tiempo-agotado");
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in entornoOriginal)) delete process.env[k];
    Object.assign(process.env, entornoOriginal);
    e.limpiar();
  }
});

test("la siguiente junta REEMPLAZA a la anterior: sólo hay una guardada, sin restos", async () => {
  const e = entorno();
  try {
    await sembrado(e);
    assert.equal(e.correr().status, 0);
    const otra = spawnSync(process.execPath, [CLI, "correr", "--db", e.db, "--bitacora", e.bitacora, "--hoy", "2026-10-13"], { encoding: "utf8", env: e.env({ FINCO_PRUEBA_LLAMADAS: JSON.stringify(e.junta) }) });
    assert.equal(otra.status, 0, otra.stderr);
    assert.equal(readdirSync(e.bitacora).filter((n) => n.startsWith("junta")).join(), "junta.json");
    assert.equal(leerJunta(e.bitacora).junta.fecha, "2026-10-13");
    assert.match(spawnSync(process.execPath, [CLI, "estado", "--bitacora", e.bitacora], { encoding: "utf8" }).stdout, /2026-10-13 lista; 7 sobre/);
  } finally { e.limpiar(); }
});

test("con 143 sobres gastados no se lanza claude y se guarda el motivo; con 142 sí sale", async () => {
  const e = entorno();
  try {
    await sembrado(e);
    sembrarSobres(e.bitacora, TOPE_SOBRES_POR_MES - META_SOBRES_DE_LA_JUNTA + 1);
    const r = e.correr({}, ["correr", "--notificar"]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /no salió \[sin-sobres-libres\]/);
    assert.equal(existsSync(e.log), false, "no se lanzó claude");
    assert.equal(existsSync(e.osascript), false, "sin junta no hay aviso de junta lista");
    assert.equal(lineasDe(e.bitacora).length, 143);
    const g = leerJunta(e.bitacora).junta;
    assert.deepEqual([g.ok, g.motivo, g.respuesta], [false, "sin-sobres-libres", null]);
    const v = await paginaSemana(e);
    assert.match(v.cuerpo, /data-junta-cfo-negada[\s\S]*menos de 8 sobres libres/);
  } finally { e.limpiar(); }
  const f = entorno();
  try {
    await sembrado(f);
    sembrarSobres(f.bitacora, TOPE_SOBRES_POR_MES - META_SOBRES_DE_LA_JUNTA);
    assert.equal(f.correr().status, 0);
    assert.equal(existsSync(f.log), true);
    assert.equal(lineasDe(f.bitacora).filter((l) => l.resultado === "emitido").length, 149, "142 + 7");
  } finally { f.limpiar(); }
});

test("la novena llamada de una corrida se niega sin gastar sobre; la bandera no admite más de 8", async () => {
  const e = entorno();
  try {
    await sembrado(e);
    const nueve = Array.from({ length: 9 }, () => "deuda-total");
    const r = e.correr({ FINCO_PRUEBA_LLAMADAS: JSON.stringify(nueve) });
    assert.equal(r.status, 0, r.stderr);
    const l = lineasDe(e.bitacora);
    assert.equal(l.filter((x) => x.resultado === "emitido").length, TOPE_MAX_POR_CORRIDA);
    assert.deepEqual(l.at(-1), { ...l.at(-1), herramienta: "deuda-total", resultado: "tope", motivo: "tope-de-la-corrida", huella: null });
    assert.equal(l.at(-1).n_mes, TOPE_MAX_POR_CORRIDA, "la negada no cuenta contra el mes");
    const g = leerJunta(e.bitacora).junta;
    assert.deepEqual([g.sobres, g.tope], [8, true]);
    const { argv } = JSON.parse(readFileSync(e.log, "utf8"));
    const servidor = Object.values(JSON.parse(argv[argv.indexOf("--mcp-config") + 1]).mcpServers)[0].args;
    assert.equal(servidor[servidor.indexOf("--tope-corrida") + 1], "8", "claude lanza el servidor con el tope");

    for (const malo of ["9", "0", "ocho", ""]) {
      const s = spawnSync(process.execPath, [MCP, "--db", e.db, "--tope-corrida", malo], { encoding: "utf8", input: "" });
      assert.notEqual(s.status, 0, `--tope-corrida ${malo} se rechaza`);
      assert.match(s.stderr, /argumentos-invalidos/);
    }
  } finally { e.limpiar(); }
});

test("el tope de corrida es del servidor: sin la bandera una consulta de «Tu semana» no se achica", async () => {
  const e = entorno();
  try {
    await sembrado(e);
    const sin = argumentosDeClaude({ db: e.db, bitacora: e.bitacora, hoy: HOY });
    assert.equal(sin.join(" ").includes("--tope-corrida"), false);
    const con = argumentosDeClaude({ db: e.db, bitacora: e.bitacora, hoy: HOY, topeCorrida: 8 });
    assert.deepEqual(con.filter((a, i) => con[i - 1] === "--tools" || a === "--strict-mcp-config" || con[i - 1] === "--setting-sources"), ["", "--strict-mcp-config", ""], "el aislamiento no cambia");
    assert.ok(MOTIVOS_DE_NEGATIVA.includes("tope-de-la-corrida"));
  } finally { e.limpiar(); }
});

test("el candado de archivo: ni la junta ni una consulta de «Tu semana» corren mientras otro proceso vivo tiene la consulta", async () => {
  const e = entorno();
  const otro = spawn("sleep", ["30"]);
  try {
    await sembrado(e);
    mkdirSync(e.bitacora, { mode: 0o700 });
    writeFileSync(join(e.bitacora, "consulta.lock"), `${otro.pid} ${Date.now()} ${Date.now() + 600_000}`);
    const j = e.correr();
    assert.equal(j.status, 1);
    assert.match(j.stdout, /no salió \[consulta-en-curso\]/);
    const c = await consultarAlCFO({ pregunta: "¿Cómo voy?", db: e.db, bitacora: e.bitacora, hoy: HOY, env: e.env() });
    assert.deepEqual([c.ok, c.motivo], [false, "consulta-en-curso"]);
    assert.equal(existsSync(e.log), false, "no se lanzó claude");

    // El candado de un proceso muerto o demasiado viejo no bloquea y se suelta al terminar.
    otro.kill();
    await new Promise((r) => otro.once("close", r));
    assert.equal(e.correr().status, 0);
    assert.equal(existsSync(join(e.bitacora, "consulta.lock")), false, "se soltó");
    writeFileSync(join(e.bitacora, "consulta.lock"), `${process.pid} ${Date.now() - 3_600_000} ${Date.now() - 3_000_000}`);
    assert.equal(tomarCandado(e.bitacora, { vidaMaxMs: 240_000 }).ok, true, "uno viejo se recoge");
  } finally { otro.kill(); e.limpiar(); }
});

test("un candado vivo de vida larga se respeta aun pasada la vida corta de quien llega (la junta dura más que una consulta)", async () => {
  const e = entorno();
  const otro = spawn("sleep", ["30"]);
  try {
    mkdirSync(e.bitacora, { mode: 0o700 });
    const t0 = Date.now() - 300_000;
    writeFileSync(join(e.bitacora, "consulta.lock"), `${otro.pid} ${t0} ${t0 + TIEMPO_DE_LA_JUNTA_MS + 60_000}`);
    assert.deepEqual(tomarCandado(e.bitacora, { vidaMaxMs: 240_000 }), { ok: false, motivo: "consulta-en-curso" });
    assert.equal(existsSync(join(e.bitacora, "consulta.lock")), true, "no se borró el candado vivo");
  } finally { otro.kill(); e.limpiar(); }
});

test("una consulta de «Tu semana» que llega a media junta se niega por el candado", async () => {
  const e = entorno();
  try {
    await sembrado(e);
    const junta = spawn(process.execPath, [CLI, "correr", "--db", e.db, "--bitacora", e.bitacora, "--hoy", HOY], { env: e.env({ FINCO_PRUEBA_LLAMADAS: JSON.stringify(e.junta), FINCO_PRUEBA_DEMORA_MS: "1500" }), stdio: "ignore" });
    const termino = new Promise((r) => junta.once("close", r));
    for (let i = 0; i < 100 && !existsSync(join(e.bitacora, "consulta.lock")); i++) await new Promise((r) => setTimeout(r, 50));
    const c = await consultarAlCFO({ pregunta: "¿Cómo voy?", db: e.db, bitacora: e.bitacora, hoy: HOY, env: e.env() });
    assert.deepEqual([c.ok, c.motivo], [false, "consulta-en-curso"]);
    assert.equal(await termino, 0);
    assert.equal(leerJunta(e.bitacora).junta.ok, true);
  } finally { e.limpiar(); }
});

test("si claude falla, la junta guardada dice el motivo y no hay aviso de junta lista", async () => {
  const e = entorno();
  try {
    await sembrado(e);
    const r = e.correr({ FINCO_PRUEBA_MODO: "falla" }, ["correr", "--notificar"]);
    assert.equal(r.status, 1);
    assert.equal(existsSync(e.osascript), false);
    assert.equal(leerJunta(e.bitacora).junta.motivo, "claude-fallo");
    assert.match((await paginaSemana(e)).cuerpo, /data-junta-cfo-negada[\s\S]*terminó con un error/);
  } finally { e.limpiar(); }
});

test("ni la junta ni los nombres reales llegan a la bitácora ni a las propuestas", async () => {
  const e = entorno();
  try {
    await sembrado(e);
    assert.equal(e.correr().status, 0);
    await paginaSemana(e);
    const archivos = archivosDe(e.bitacora).filter((f) => !f.endsWith("junta.json"));
    assert.ok(archivos.some((f) => f.endsWith("bitacora.jsonl")));
    for (const f of archivos) {
      const t = readFileSync(f, "latin1");
      for (const prohibido of ["Junta de prueba", "Paga primero", "Alfa", "Beta"]) assert.equal(t.includes(prohibido), false, `${f} guardó «${prohibido}»`);
    }
    assert.equal(readFileSync(join(e.bitacora, "bitacora.jsonl"), "utf8").trim().split("\n").every((l) => Object.keys(JSON.parse(l)).length === 7), true);
  } finally { e.limpiar(); }
});

test("lo guardado es una lista cerrada: una clave de más, un nombre de herramienta inventado o un archivo editado a mano no pasan", () => {
  const e = entorno();
  try {
    const bueno = registroDeJunta({ fecha: HOY, resultado: { ok: true, respuesta: "Bien.", sobres: 1, herramientas: ["deuda-total"], tope: false } });
    assert.equal(validarJunta(bueno), null);
    assert.equal(validarJunta({ ...bueno, pregunta: "x" }), "clave-no-autorizada");
    assert.equal(validarJunta({ ...bueno, herramientas: ["inventada"] }), "herramientas-invalidas");
    assert.equal(validarJunta({ ...bueno, respuesta: "a".repeat(2001) }), "respuesta-invalida");
    assert.equal(validarJunta({ ...bueno, mapa: "Alfa sint" }), "mapa-invalido");
    assert.throws(() => guardarJunta(e.bitacora, { ...bueno, extra: 1 }), /junta-invalida/);
    assert.equal(leerJunta(e.bitacora).existe, false);
    guardarJunta(e.bitacora, bueno);
    writeFileSync(join(e.bitacora, "junta.json"), JSON.stringify({ ...bueno, extra: 1 }));
    assert.deepEqual(leerJunta(e.bitacora), { existe: true, ok: false, motivo: "junta-ilegible" });
    assert.throws(() => guardarJunta(join(tmpdir(), "..", "..", "etc"), bueno), /junta-fuera-del-arbol/);
  } finally { e.limpiar(); }
});

test("el aviso de la junta es un miembro exacto de la lista cerrada y no lleva cifras", () => {
  assert.ok(TEXTOS_AVISO.includes(AVISO_JUNTA_LISTA));
  assert.equal(textoDeAvisoSeguro(AVISO_JUNTA_LISTA), "Tu CFO dejó la junta de la semana: ábrela en Tu semana");
  assert.throws(() => textoDeAvisoSeguro("Tu CFO dejó la junta de la semana: 3 asuntos"), /texto-no-admitido/);
});

// El agente de launchd: launchctl y plutil son de descarte y el HOME también; el LaunchAgents real jamás se toca.
function launchd(e) {
  const estado = join(e.dir, "estado"), llamadas = join(e.dir, "llamadas.log"), home = join(e.dir, "home");
  mkdirSync(estado); mkdirSync(join(home, "Library/LaunchAgents"), { recursive: true });
  writeFileSync(join(e.bin, "launchctl"), `#!/bin/sh\necho "$*" >> "${llamadas}"\ncase "$1" in\n  print) [ -f "${estado}/\${2##*/}" ] || exit 113; tr '<>' '\n\n' < "${estado}/\${2##*/}" ;;\n  bootstrap) cp "$3" "${estado}/$(basename "$3" .plist)" ;;\n  bootout) rm -f "${estado}/\${2##*/}" ;;\n  *) exit 1 ;;\nesac\n`);
  writeFileSync(join(e.bin, "plutil"), "#!/bin/sh\nexit 0\n");
  for (const b of ["launchctl", "plutil"]) chmodSync(join(e.bin, b), 0o755);
  const sh = (...a) => spawnSync("sh", [join(RAIZ, "ops/cfo-junta.sh"), ...a], { encoding: "utf8", env: { ...e.env(), HOME: home } });
  return { sh, plist: join(home, "Library/LaunchAgents/com.finanzas-control.cfo-junta.plist"), llamadas: () => (existsSync(llamadas) ? readFileSync(llamadas, "utf8") : "") };
}

test("el agente: lunes 8:00 sin correr al instalar, con la carpeta de claude en su PATH, y se instala, se niega dos veces y se quita", () => {
  const e = entorno();
  try {
    const l = launchd(e);
    const p = l.sh("plist");
    assert.equal(p.status, 0, p.stderr);
    assert.match(p.stdout, /<key>Weekday<\/key><integer>1<\/integer><key>Hour<\/key><integer>8<\/integer><key>Minute<\/key><integer>0<\/integer>/);
    assert.match(p.stdout, /<key>RunAtLoad<\/key><false\/>/);
    assert.match(p.stdout, /scripts\/cfo-junta\.mjs<\/string><string>correr<\/string><string>--notificar<\/string>/);
    assert.doesNotMatch(p.stdout, /@@|KeepAlive/);
    const path = /<key>PATH<\/key><string>([^<]*)<\/string>/.exec(p.stdout)[1].split(":");
    assert.ok(path.includes(e.bin), "la carpeta de claude va en el PATH del agente");
    assert.ok(path.includes("/usr/bin"));

    const a = l.sh("instalar");
    assert.equal(a.status, 0, a.stderr);
    assert.equal(statSync(l.plist).mode & 0o777, 0o600);
    assert.match(l.llamadas(), /bootstrap gui\/\d+ /);
    assert.equal(l.sh("instalar").status, 1);
    assert.match(l.sh("estado").stdout, /plantilla instalada[\s\S]*launchd: cargado/);
    assert.equal(l.sh("quitar").status, 0);
    assert.equal(existsSync(l.plist), false);
    assert.match(l.llamadas(), /bootout gui\/\d+\/com\.finanzas-control\.cfo-junta/);
    assert.equal(l.sh("correr").status, 2);
    assert.equal(l.sh("instalar", "ahora").status, 2);
  } finally { e.limpiar(); }
});

test("sin el programa claude en el PATH no se instala el agente: moriría cada lunes en silencio", () => {
  const e = entorno();
  try {
    const l = launchd(e);
    // Una carpeta con SÓLO node: donde claude vive junto a node (npm global) no puede colarse al PATH.
    const soloNode = paqueteDeUtileria(join(e.dir, "solo-node"));
    for (const b of ["launchctl", "plutil"]) symlinkSync(join(e.bin, b), join(soloNode, b));
    const sinClaude = spawnSync("sh", [join(RAIZ, "ops/cfo-junta.sh"), "instalar"], { encoding: "utf8", env: { ...process.env, PATH: `${soloNode}:/usr/bin:/bin`, HOME: join(e.dir, "home"), FINCO_PLUTIL: plistReaderStandIn(e.dir) } });
    assert.equal(sinClaude.status, 1);
    assert.match(sinClaude.stderr, /no encuentro el programa claude/);
    assert.equal(existsSync(l.plist), false);
  } finally { e.limpiar(); }
});
