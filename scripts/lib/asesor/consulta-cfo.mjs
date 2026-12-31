// Chat and weekly meetings use the same Claude Code launcher and sole advisor transmitter (FC-Entries 078, 108).
// The launcher reads only audited lookup metadata. Desktop uses the same monthly budget but its
// tool calls do not belong in this invocation's receipt.

import { CFO_MODELS, readCfoModel } from './cfo-model.mjs';
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hasSensitive } from "../finance-recognizers.mjs";
import { hoyLocal } from "../fecha-local.mjs";
import { decidirSalida } from "./bitacora.mjs";
import { instruccionesDelCFO, META_SOBRES_DE_LA_JUNTA, PASOS_DE_LA_JUNTA } from "./junta.mjs";
import { DIR_BITACORA_DEFAULT, leerBitacora, runLog } from "./bitacora-disco.mjs";
import { tomarCandado } from "./candado-consulta.mjs";
import { abrirPreparados } from "./preparados-disco.mjs";

const SERVIDOR = fileURLToPath(new URL("../../asesor-mcp.mjs", import.meta.url));
export const NOMBRE_DEL_SERVIDOR_CFO = "finanzas-asesor";
export const MAX_PREGUNTA = 400;
export const TIEMPO_MAX_MS = 180_000;
const MAX_SALIDA = 1 << 20;

// Lo único del entorno de la finca que `claude` necesita: encontrarse a sí mismo y a sus credenciales, y salir por el proxy
// y las autoridades de certificados de la persona. Lo demás (llaves de otros servicios, variables de la sesión) no sale del proceso.
const ENTORNO_QUE_PASA = Object.freeze([
  "PATH", "HOME", "TMPDIR", "USER", "LOGNAME", "LANG", "LC_ALL", "LC_CTYPE",
  "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR",
  "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE",
]);

/**
 * PURA: el entorno con que se lanza `claude`, armado nombre por nombre. `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`
 * va al final y no se puede pisar: sin él el programa abre conexiones propias a api.anthropic.com (banderas, arranque,
 * registro de eventos) aunque ANTHROPIC_BASE_URL apunte a otro lado. El prefijo FINCO_PRUEBA_ es el canal de los `claude` falsos de las pruebas.
 */
export function entornoDeClaude(base = process.env) {
  const env = {};
  for (const [k, v] of Object.entries(base)) if (typeof v === "string" && (ENTORNO_QUE_PASA.includes(k) || k.startsWith("FINCO_PRUEBA_"))) env[k] = v;
  return { ...env, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" };
}

/**
 * The destinations an answer may name (FC-Entry 116): a closed grammar, never a route. `funcion:<key>` is a function of the message
 * box's catalog; `tarjeta:pago:<pseudonym>` a payment card by the pseudonym the tool gave; the others a kind of card. The page
 * validates each against ITS catalog and draws the button; whatever does not match is dropped, never guessed.
 */
const GRAMATICA_DE_DESTINO = "^(?:funcion:[a-z]{2,16}|tarjeta:(?:estado|clasificar|preparado)|tarjeta:pago:tarjeta [A-Z]{1,2})$";
const MAX_DESTINOS = 4;
const RE_DESTINO = new RegExp(GRAMATICA_DE_DESTINO);

/** What the model answers: one string plus a short list of destinations from the closed grammar; no other key gets in. */
export const ESQUEMA_DE_RESPUESTA = Object.freeze({
  type: "object", required: ["respuesta"], additionalProperties: false,
  properties: {
    respuesta: { type: "string", minLength: 1, maxLength: 2000 },
    destinos: { type: "array", maxItems: MAX_DESTINOS, items: { type: "string", pattern: GRAMATICA_DE_DESTINO } },
  },
});

const INSTRUCCIONES = [
  "Eres el CFO de un hogar mexicano y contestas en español, en un máximo de seis frases.",
  "No tienes archivos, terminal ni internet: lo único que puedes hacer es llamar las herramientas del servidor finanzas-asesor.",
  "Usa las menos herramientas que alcancen: cada llamada cuenta contra un tope de sobres por mes.",
  "Nombra las deudas con el seudónimo que traiga la herramienta (tarjeta A, préstamo 1), tal cual.",
  "No inventes ninguna cifra que no haya salido de una herramienta; si no alcanza para contestar, dilo.",
  "Es una consulta, no un veredicto: no ordenes pagar, cancelar ni mover dinero.",
  "Para saber qué le espera a la persona usa tus-tarjetas; también trae cuántos estados de cuenta faltan (null: no se pudo leer su carpeta, no digas que no falta ninguno). Para llevarla a una tarjeta o a una función, ponla en destinos (funcion:plan, tarjeta:pago:tarjeta A, tarjeta:estado, tarjeta:clasificar o tarjeta:preparado) y dilo en la respuesta.",
  "Si la persona te dicta un pago que ya hizo, un gasto o un tope de categoría, usa preparar-acto UNA vez por acto con lo que dijo, sin inventar fecha ni monto, y dile que lo guarda ella con un toque en su tarjeta «Preparó tu CFO». Tú no guardas, no pagas y no corriges importes.",
].join(" ");

/**
 * PURA: los argumentos de `claude`. Cada bandera de aislamiento la cuida `consulta-cfo.test.mjs`.
 * `--system-prompt` reemplaza el de claude, que es el que sabe la fecha: el mes en curso se escribe aquí, para toda consulta.
 */
export function argumentosDeClaude({ node = process.execPath, db, raiz = null, bitacora, hoy, sistema = INSTRUCCIONES, topeCorrida = null, origen = "semana", herramientas = null, model = "default", run = null, aliasMap = null }) {
  if (!CFO_MODELS.includes(model)) throw new Error("invalid-cfo-model");
  // `--raiz` lets `tus-tarjetas` read the household's statements folder; without it the statement counts stay `null`.
  const servidor = ["--db", db, ...(raiz ? ["--raiz", raiz] : []), "--bitacora", bitacora, "--origen", origen, ...(run ? ["--run", run] : []), ...(aliasMap ? ["--alias-map", aliasMap] : []), ...(hoy ? ["--hoy", hoy] : []), ...(topeCorrida ? ["--tope-corrida", String(topeCorrida)] : [])];
  const mcp = { mcpServers: { [NOMBRE_DEL_SERVIDOR_CFO]: { command: node, args: [SERVIDOR, ...servidor] } } };
  const prompt = hoy ? `${sistema}\nEl mes en curso es ${hoy.slice(0, 7)} (AAAA-MM).` : sistema;
  return [
    "-p", ...(model === "default" ? [] : ["--model", model]), "--output-format", "json",
    "--tools", "",
    "--strict-mcp-config", "--mcp-config", JSON.stringify(mcp),
    // Todo el servidor, salvo en un botón de paso: ahí sólo las herramientas del paso.
    "--allowedTools", ...(herramientas ?? [""]).map((h) => `mcp__${NOMBRE_DEL_SERVIDOR_CFO}${h && `__${h}`}`),
    "--setting-sources", "",
    "--no-session-persistence",
    "--disable-slash-commands",
    "--json-schema", JSON.stringify(ESQUEMA_DE_RESPUESTA),
    "--system-prompt", prompt,
  ];
}

/** The meeting shortcuts and Claude Desktop use the same agenda. */
export const JUNTA_COMPLETA = "completa";

/** Pasos que piden más de una herramienta: cuando-libre-de-deudas necesita el abono que da alcanza-este-mes. */
export const HERRAMIENTAS_PREVIAS = Object.freeze({ "cuando-libre-de-deudas": ["alcanza-este-mes"] });

/** Cuántos sobres gasta el botón de un paso: sus herramientas previas más la suya. */
export const sobresDelPaso = (id) => 1 + (HERRAMIENTAS_PREVIAS[id]?.length ?? 0);

/** PURA: lo que pide un botón de la junta (texto fijo, sin nada tecleado) o `null` si el id no es de la junta. */
export function pedidoDeJunta(id) {
  // Sin pregunta tecleada nadie contesta nada: ninguna de estas corridas puede dejar una propuesta (`origen: "junta"`).
  if (id === JUNTA_COMPLETA) return { pregunta: "Haz la junta semanal.", sistema: instruccionesDelCFO(), topeCorrida: META_SOBRES_DE_LA_JUNTA, origen: "junta" };
  const paso = PASOS_DE_LA_JUNTA.find((p) => p.herramienta === id);
  if (!paso) return null;
  const previas = HERRAMIENTAS_PREVIAS[id] ?? [];
  const uso = previas.length
    ? `Usa sólo las herramientas ${[...previas, paso.herramienta].join(" y después ")}, con lo que dé la primera, y dime ${paso.para}.`
    : `Usa sólo la herramienta ${paso.herramienta} y dime ${paso.para}.`;
  return { pregunta: uso, sistema: INSTRUCCIONES, origen: "junta", herramientas: [...previas, paso.herramienta] };
}

/** PURA: la pregunta que sale, o el motivo por el que no sale. */
export function juzgarPregunta(texto) {
  const p = String(texto ?? "").replace(/\s+/g, " ").trim();
  if (!p) return { ok: false, motivo: "pregunta-vacia" };
  if (p.length > MAX_PREGUNTA) return { ok: false, motivo: "pregunta-larga" };
  if (hasSensitive(p)) return { ok: false, motivo: "pregunta-con-datos" };
  return { ok: true, pregunta: p };
}

/** PURA: el texto que entra por stdin; sin vueltas previas es la pregunta sola. */
export function entradaDeLaConsulta(vueltas, pregunta) {
  if (!vueltas.length) return pregunta;
  const previas = vueltas.map((v, i) => `Pregunta ${i + 1}: ${v.pregunta}\nRespuesta ${i + 1}: ${v.respuesta}`).join("\n\n");
  return `Conversación hasta ahora (las respuestas son tuyas, con los seudónimos que diste):\n${previas}\n\nPregunta nueva: ${pregunta}`;
}

/** PURA: de la salida JSON del programa, la respuesta; `null` si no hay una utilizable. */
export function respuestaDeLaSalida(texto) {
  let salida;
  try { salida = JSON.parse(texto); } catch { return null; }
  if (!salida || salida.is_error === true) return null;
  let r = salida.structured_output;
  if (r == null && typeof salida.result === "string") { try { r = JSON.parse(salida.result); } catch { r = null; } }
  return typeof r?.respuesta === "string" && r.respuesta.trim() ? r.respuesta.trim().slice(0, 2000) : null;
}

/** PURA: the destinations the model named, those that fit the closed grammar, once each and at most `MAX_DESTINOS`. */
function destinosDeLaSalida(texto) {
  let salida;
  try { salida = JSON.parse(texto); } catch { return []; }
  let r = salida?.structured_output;
  if (r == null && typeof salida?.result === "string") { try { r = JSON.parse(salida.result); } catch { r = null; } }
  const dichos = Array.isArray(r?.destinos) ? r.destinos : [];
  return [...new Set(dichos.filter((d) => typeof d === "string" && RE_DESTINO.test(d)))].slice(0, MAX_DESTINOS);
}

/**
 * PURA: lo que gastó la consulta, de las líneas de bitácora que aparecieron durante ella. Esas líneas no dicen qué tope paró
 * la corrida, así que `topeCorrida` (el de la junta, si lo hay) decide entre el de la corrida y el del mes.
 */
export function gastoDeLasLineas(nuevas, topeCorrida = null) {
  if (nuevas === null) return { sobres: null, herramientas: null, tope: null };
  const emitidas = nuevas.filter((l) => l.resultado === "emitido");
  const tope = nuevas.some((l) => l.resultado === "tope");
  return {
    sobres: emitidas.length,
    herramientas: [...new Set(emitidas.map((l) => l.herramienta))],
    tope,
    ...(tope && { limitReason: topeCorrida && emitidas.length >= topeCorrida ? "tope-de-la-corrida" : "tope-del-mes" }),
  };
}

function correr(claude, args, { entrada, cwd, env, tiempoMs }) {
  return new Promise((resolver) => {
    let hijo;
    try { hijo = spawn(claude, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] }); }
    catch (e) { resolver({ error: e.code === "ENOENT" ? "claude-no-encontrado" : "claude-fallo" }); return; }
    let salida = "";
    let fin = false;
    const cerrar = (r) => { if (!fin) { fin = true; clearTimeout(reloj); resolver(r); } };
    const reloj = setTimeout(() => { hijo.kill("SIGKILL"); cerrar({ error: "tiempo-agotado" }); }, tiempoMs);
    hijo.stdout.on("data", (d) => { if (fin) return; salida += d; if (salida.length > MAX_SALIDA) { hijo.kill("SIGKILL"); cerrar({ error: "claude-fallo" }); } });
    // Only a known local sign-in diagnostic is user-facing. Never print the program's raw output.
    let diagnostic = "";
    hijo.stderr.on("data", chunk => { diagnostic = (diagnostic + chunk).slice(-2048); });
    hijo.once("error", (e) => cerrar({ error: e.code === "ENOENT" ? "claude-no-encontrado" : "claude-fallo" }));
    hijo.once("close", code => {
      let message = diagnostic || (code !== 0 ? salida.slice(-2048) : "");
      let errorResult = false;
      try {
        const result = JSON.parse(salida);
        errorResult = result?.is_error === true;
        if (errorResult) message += `\n${result.result ?? ""}`;
      } catch { /* A non-JSON failure can still carry the client diagnostic. */ }
      const signedOut = (code !== 0 || errorResult) && /(?:^|\n)Not logged in(?:\s*[·.:\-]\s*Please run \/login)?[.\s]*$/im.test(message);
      cerrar(signedOut ? { error: "claude-signed-out" } : code === 0 ? { salida } : { error: "claude-fallo" });
    });
    hijo.stdin.on("error", () => {});
    hijo.stdin.end(entrada);
  });
}

/**
 * `historial` son las vueltas anteriores del hilo (§asesor-A9), con las respuestas tal como las dio el modelo.
 * @param {{pregunta:string, junta?:string|null, historial?:{pregunta:string,respuesta:string}[], db:string, bitacora?:string, hoy?:string, claude?:string, env?:object, ahora?:Date, tiempoMs?:number, onLookups?:Function|null, bind?:(()=>string|null)|null}} o
 * @returns {Promise<{ok:true, pregunta:string, respuesta:string, mapa:string|null, cleanupFailed?:boolean, sobres:number|null, herramientas:string[]|null, tope:boolean|null, limitReason?:string}|{ok:false, motivo:string, cleanupFailed?:boolean, sobres?:number|null, herramientas?:string[]|null}>}
 */
export async function consultarAlCFO({ pregunta, junta = null, historial = [], db, raiz = null, bitacora = DIR_BITACORA_DEFAULT, hoy = hoyLocal(), claude = "claude", env = process.env, ahora = new Date(), tiempoMs = TIEMPO_MAX_MS, onLookups = null, bind = null, topeCorrida = null }) {
  const pedido = junta ? pedidoDeJunta(junta) : null;
  const p = pedido ? { ok: true, pregunta: pedido.pregunta } : juzgarPregunta(pregunta);
  if (!p.ok) return p;
  // Un servidor del asesor a la vez desde finco: dos sobre la misma bitácora podrían pasarse del tope por uno.
  if (enCurso) return { ok: false, motivo: "consulta-en-curso" };
  enCurso = true;
  // El candado de archivo cubre lo que `enCurso` no: la junta de los lunes corre en otro proceso (FC-Entry 080).
  const candado = tomarCandado(bitacora, { vidaMaxMs: tiempoMs + 60_000 });
  if (!candado.ok) { enCurso = false; return { ok: false, motivo: candado.motivo }; }
  try { return await lanzar({ p, pedido, historial, db, raiz, bitacora, hoy, claude, env: entornoDeClaude(env), ahora, tiempoMs, onLookups, bind, topeCorrida }); } finally { candado.soltar(); enCurso = false; }
}

let enCurso = false;

/** The ids of the prepared acts on disk, or `null` when the folder cannot be read (the receipt then says it does not know). */
function idsDePreparados(bitacora) {
  try { return new Set(abrirPreparados({ dir: bitacora }).listar().map((x) => x.id)); } catch { return null; }
}

async function lanzar({ p, pedido, historial, db, raiz, bitacora, hoy, claude, env, ahora, tiempoMs, onLookups, bind, topeCorrida }) {
  const antes = leerBitacora({ dir: bitacora });
  if (antes.existe && !antes.ok) return { ok: false, motivo: "bitacora-ilegible" };
  const model = readCfoModel(bitacora);
  if (model === null) return { ok: false, motivo: "invalid-cfo-model" };
  const previas = antes.existe ? antes.lineas : [];
  if (!decidirSalida(previas, ahora).permitido) return { ok: false, motivo: "tope-del-mes" };
  let aliasMap;
  try { aliasMap = bind?.(); } catch { return { ok: false, motivo: "bitacora-ilegible" }; }
  // A fresh private directory keeps project instructions and household files out of the client context.
  const cwd = await mkdtemp(join(tmpdir(), "finco-cfo-"));
  let result;
  try {
    const run = basename(cwd);
    const receipt = runLog(run, true);
    onLookups?.(receipt?.read ?? (() => null));
    const antesPreparados = idsDePreparados(bitacora);
    const r = await correr(claude, argumentosDeClaude({ db, raiz, bitacora, hoy, sistema: pedido?.sistema, topeCorrida: pedido?.topeCorrida ?? topeCorrida, origen: pedido?.origen, herramientas: pedido?.herramientas, model, aliasMap: aliasMap ?? "unavailable", run: receipt ? run : null }), { entrada: entradaDeLaConsulta(historial, p.pregunta), cwd, env, tiempoMs });
    const gasto = gastoDeLasLineas(receipt?.read(true) ?? null, pedido?.topeCorrida ?? topeCorrida);
    const respuesta = r.error ? null : respuestaDeLaSalida(r.salida);
    // «Prepared» is what the store gained during the run: a draft the gate refused or the tool rejected is not counted.
    const preparados = antesPreparados === null ? null : [...idsDePreparados(bitacora) ?? []].filter((id) => !antesPreparados.has(id)).length;
    result = respuesta ? { ok: true, pregunta: p.pregunta, respuesta, destinos: destinosDeLaSalida(r.salida), mapa: aliasMap ?? null, ...gasto, preparados }
      : { ok: false, motivo: r.error ?? "sin-respuesta", sobres: gasto.sobres, herramientas: gasto.herramientas, preparados };
  } finally {
    onLookups?.(null);
    try { await rm(cwd, { recursive: true, force: true }); } catch {
      console.error("finco: no se pudo retirar la carpeta temporal de la consulta.");
      if (result) result.cleanupFailed = true;
    }
  }
  return result;
}
