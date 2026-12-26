// recorrido-hogar — the harness of the household journey (`scripts/lib/recorrido-hogar.test.mjs`): one INSTALL is a
// private copy of the code tree under the system temp folder plus a household that starts empty, the finco app
// running from that copy on a loopback port, and a client that speaks to it over real HTTP.
//
// Why a tree copy: `datos.mjs` (export and import of «Tus datos») fixes its root from its own location, so an
// install must have its own copy for the app, the importer and the exporter to agree on one household. Why a
// network guard: the journey claims that nothing leaves the machine; `sin-red.mjs` is preloaded in the app and
// in every child it starts and writes down each attempt to reach a non-loopback address.
//
// Invented data only: nothing here opens `data/`, a real statement or the person's ledger.
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sembrarHogar, HOY } from "../fixtures/tablero-hogar/sembrar.mjs";

export const RAIZ_CODIGO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const HERRAMIENTAS = dirname(fileURLToPath(import.meta.url));
const GUARDIA_DE_RED = join(HERRAMIENTAS, "sin-red.mjs");
const RELOJ_FIJO = join(HERRAMIENTAS, "reloj-fijo.mjs");
const COPIAR = ["scripts", "db", "taxonomy.json", "perfiles.json"];
const FRONTERA = "----recorrido-hogar";

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function hasta(cond, ms = 30000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { if (await cond()) return true; await esperar(100); }
  return false;
}
function puertoLibre() {
  return new Promise((resolver, rechazar) => {
    const s = createServer();
    s.unref();
    s.on("error", rechazar);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolver(port)); });
  });
}

const DESESCAPES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const desescapar = (s) => String(s).replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESCAPES[m]);
/** The forms of a page, as the browser would send them: action, hidden fields and button labels. */
export function formularios(html) {
  return [...html.matchAll(/<form(?: class="[^"]*")? method="post" action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g)].map(([, action, dentro]) => ({
    action: desescapar(action).replace(/#.*$/, ""), dentro,
    ocultos: Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)])),
    botones: [...dentro.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map(([, t]) => desescapar(t).trim()),
    controles: [...dentro.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)].map(([, atributos, t]) => ({
      texto: desescapar(t).trim(), nombre: /\sname="([^"]*)"/.exec(atributos)?.[1] ?? null, valor: desescapar(/\svalue="([^"]*)"/.exec(atributos)?.[1] ?? ""),
      deshabilitado: /\sdisabled(?=[\s=>]|$)/.test(atributos),
    })),
  }));
}
export const formDe = (html, action, pred = () => true) => formularios(html).find((f) => f.action === action && pred(f));

/** The text a person reads: tags gone, entities decoded, whitespace collapsed. */
/** The rows of «Tus asuntos abiertos» on «Tu semana»: each with its words and the links it carries. */
export const asuntosDeSemana = (html) => [...html.matchAll(/<li data-asunto="([^"]*)" data-estado="[^"]*">[\s\S]*?<\/li>/g)]
  .map((m) => ({ id: m[1], html: m[0], texto: textoVisible(m[0]), enlaces: [...m[0].matchAll(/<a [^>]*>/g)].length }));

export const textoVisible = (html) => desescapar(html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

function pedirHttp({ puerto, metodo, ruta, cuerpo = null, tipo = null, cookie = null, cabeceras = {} }) {
  return new Promise((resolver, rechazar) => {
    const h = { host: `127.0.0.1:${puerto}`, ...cabeceras };
    if (cookie) h.cookie = cookie;
    if (cuerpo !== null) { h["content-type"] = tipo; h["content-length"] = Buffer.byteLength(cuerpo); }
    if (metodo === "POST") h.origin = `http://127.0.0.1:${puerto}`;
    const req = request({ host: "127.0.0.1", port: puerto, path: ruta, method: metodo, headers: h }, (res) => {
      const trozos = [];
      res.on("data", (t) => trozos.push(t));
      res.on("end", () => resolver({ codigo: res.statusCode, cabeceras: res.headers, cuerpo: Buffer.concat(trozos).toString("utf8") }));
    });
    req.on("error", rechazar);
    if (cuerpo !== null) req.write(cuerpo);
    req.end();
  });
}

/** A client with a cookie jar of one: what a browser tab does against one server. */
export function cliente(puerto, cabecerasFijas = {}) {
  let cookie = null;
  const guardar = (r) => {
    const c = [].concat(r.cabeceras["set-cookie"] ?? [])[0];
    if (c) cookie = c.split(";")[0];
    return r;
  };
  const base = (extra) => ({ puerto, cookie, cabeceras: cabecerasFijas, ...extra });
  const api = {
    get: async (ruta) => guardar(await pedirHttp(base({ metodo: "GET", ruta }))),
    /** `campos` go as the browser would send a form; hidden fields of the form are the caller's to carry. */
    post: async (ruta, campos = {}) => guardar(await pedirHttp(base({
      metodo: "POST", ruta, tipo: "application/x-www-form-urlencoded", cuerpo: new URLSearchParams(campos).toString(),
    }))),
    /** The statement upload of «Recibir estados»: one multipart part per file under the field `pdf`. */
    subir: async (ruta, archivos) => {
      const partes = archivos.map(({ nombre, bytes }) => Buffer.concat([
        Buffer.from(`--${FRONTERA}\r\nContent-Disposition: form-data; name="pdf"; filename="${nombre}"\r\nContent-Type: application/pdf\r\n\r\n`, "latin1"),
        bytes, Buffer.from("\r\n", "latin1"),
      ]));
      const cuerpo = Buffer.concat([...partes, Buffer.from(`--${FRONTERA}--\r\n`, "latin1")]);
      return guardar(await new Promise((resolver, rechazar) => {
        const req = request({ host: "127.0.0.1", port: puerto, path: ruta, method: "POST", headers: {
          host: `127.0.0.1:${puerto}`, origin: `http://127.0.0.1:${puerto}`, cookie: cookie ?? "",
          "content-type": `multipart/form-data; boundary=${FRONTERA}`, "content-length": cuerpo.length } }, (res) => {
          const trozos = [];
          res.on("data", (t) => trozos.push(t));
          res.on("end", () => resolver({ codigo: res.statusCode, cabeceras: res.headers, cuerpo: Buffer.concat(trozos).toString("utf8") }));
        });
        req.on("error", rechazar);
        req.end(cuerpo);
      }));
    },
    /**
     * Sends a form the way its button does: the hidden fields it carries, what the person typed and, when `boton` (one of the
     * form's `controles`) is pressed, its own name and value. A disabled button sends nothing, as in a browser.
     */
    enviar: (form, extra = {}, boton = null) => {
      if (boton?.deshabilitado) throw new Error(`the button «${boton.texto}» is disabled: a browser would not send it`);
      return api.post(form.action, { ...form.ocultos, ...(boton?.nombre ? { [boton.nombre]: boton.valor } : {}), ...extra });
    },
  };
  return api;
}

/**
 * One install: a code-tree copy, an empty household made by `crear-libro`, and the app on a loopback port.
 * `ledger`, `estados` and `raiz` are paths of the household; `cerrar()` stops the app and removes everything.
 */
export async function abrirInstalacion({ dir: prestado = null, ...opciones } = {}) {
  const dir = prestado ?? mkdtempSync(join(tmpdir(), "recorrido-hogar-"));
  try { return await armarInstalacion(dir, opciones); } catch (e) {
    // Only a folder this call made is removed; one the caller lent is the caller's to clean.
    if (prestado == null) rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

async function armarInstalacion(dir, { crearLibro = true, hoy = null, conRed = false, sembrar = null }) {
  const arbol = join(dir, "arbol");
  for (const c of COPIAR) cpSync(join(RAIZ_CODIGO, c), join(arbol, c), { recursive: true });
  const datos = join(arbol, "data");
  const libro = join(datos, "base_datos", "ledger.sqlite");
  if (sembrar) {
    mkdirSync(dirname(libro), { recursive: true, mode: 0o700 });
    await sembrar(arbol, libro);
  }
  const entradaDir = join(dir, "entrada");
  const sombra = join(dir, "sombra");
  const avisos = join(dir, "avisos");
  for (const d of [entradaDir, sombra, avisos]) mkdirSync(d, { recursive: true, mode: 0o700 });
  chmodSync(entradaDir, 0o700);
  // `lsof` says nobody listens on finco's port, so a finco on this machine cannot make the importer refuse;
  // `claude` is a recorder: the advisor is off, so the journey must never see it called.
  writeFileSync(join(sombra, "lsof"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  writeFileSync(join(sombra, "claude"), `#!/bin/sh\necho "$@" >> "${join(avisos, "claude.log")}"\nexit 1\n`, { mode: 0o755 });
  const registroRed = join(avisos, "red.log");
  const entorno = {
    ...process.env, PATH: `${sombra}:${process.env.PATH}`,
    FC_CANDADOS_RAIZ: join(dir, "candados"), FC_REGISTRO_ESCRITURA: join(datos, "invocaciones-escritura.log"),
    FC_HOGAR_RAIZ: arbol, TMPDIR: tmpdir(),
    TZ: "America/Mexico_City",
    ...(hoy ? { FC_RELOJ_FIJO: hoy } : {}),
    NODE_OPTIONS: [process.env.NODE_OPTIONS ?? "", ...(hoy ? [`--import ${pathToFileURL(RELOJ_FIJO).href}`] : []), ...(conRed ? [] : [`--import ${pathToFileURL(GUARDIA_DE_RED).href}`])].join(" ").trim(),
    ...(conRed ? {} : { FC_SIN_RED_REGISTRO: registroRed }),
  };
  // The installer makes the statements folder (`instalador/preparar.sh`); the app does not.
  mkdirSync(join(datos, "estados_cuenta"), { recursive: true });
  const nodo = (...args) => spawnSync(process.execPath, args, { cwd: arbol, env: entorno, encoding: "utf8" });
  if (crearLibro) {
    const r = nodo("scripts/crear-libro.mjs");
    if (r.status !== 0) throw new Error(`crear-libro: ${r.stderr}`);
  }
  const puerto = await puertoLibre();
  const entrada = join(entradaDir, "entrada");
  const hijo = spawn(process.execPath, ["scripts/onboarding-formulario.mjs", "--app", "--puerto", String(puerto), "--entrada", entrada, "--raiz", arbol,
    "--db", libro, "--store", join(datos, "onboarding", "sesiones.jsonl"), "--local", join(datos, "categorizacion-local.json"),
    "--reclasificaciones", join(datos, "reclasificaciones.json"), "--sesion", join(datos, "categorizacion-grupos.json"),
    "--aplicado", join(datos, "categorizacion-aplicado.json"), "--estados", join(datos, "estados_cuenta"), "--bitacora", join(datos, "asesor"),
    "--espera", "3600"], { cwd: arbol, env: entorno });
  let terminal = "";
  hijo.stdout.on("data", (t) => { terminal += t; });
  hijo.stderr.on("data", (t) => { terminal += t; });
  const terminado = () => hijo.exitCode !== null || hijo.signalCode !== null;
  const cerrarApp = () => new Promise((r) => { if (terminado()) return r(); hijo.once("exit", () => r()); hijo.kill("SIGTERM"); setTimeout(() => hijo.kill("SIGKILL"), 3000).unref(); });
  // If any step up to the first request fails, stop the app when it is still running before the error leaves.
  let web;
  try {
    if (!(await hasta(() => existsSync(entrada) || terminado()))) throw new Error(`la app no dejó su entrada:\n${terminal}`);
    if (terminado()) throw new Error(`la app no arrancó:\n${terminal}`);
    web = cliente(puerto);
    const token = readFileSync(entrada, "utf8").trim();
    const entrar = await web.get(`/entrar?t=${token}&ruta=%2Ftablero`);
    if (entrar.codigo !== 303) throw new Error(`/entrar contestó ${entrar.codigo}`);
  } catch (e) { await cerrarApp(); throw e; }
  return {
    dir, arbol, datos, libro, puerto, web, entorno, nodo,
    estados: join(datos, "estados_cuenta"),
    terminal: () => terminal,
    intentosDeRed: () => (existsSync(registroRed) ? readFileSync(registroRed, "utf8").trim().split("\n").filter(Boolean) : []),
    llamadasAlAsesor: () => (existsSync(join(avisos, "claude.log")) ? readFileSync(join(avisos, "claude.log"), "utf8").trim().split("\n") : []),
    cerrarApp,
  };
}

/**
 * An install whose household is the invented one of `tests/fixtures/tablero-hogar/sembrar.mjs` (two cards, two loans, a fixed
 * cost, an income), and whose clock is that fixture's day, so the board has payments due. It is seeded inside the install's own
 * tree, after the single code copy and before the app starts: the ledger door refuses a ledger outside it.
 */
export const abrirInstalacionSembrada = ({ variante = "completo", ...opciones } = {}) => abrirInstalacion({
  ...opciones, crearLibro: false, hoy: HOY,
  sembrar: (arbol, libro) => sembrarHogar(libro, { raiz: arbol, variante }),
});

/** Fills a «Tu registro» form the way a person does: review (simular), then the button that saves (guardar). */
async function simularYGuardar(web, rutaSimular, rutaGuardar, pedido) {
  const sim = await web.post(rutaSimular, pedido);
  if (sim.codigo !== 200) return { ok: false, paso: "simular", respuesta: sim };
  const guardar = formDe(sim.cuerpo, rutaGuardar);
  if (!guardar) return { ok: false, paso: "sin-boton", respuesta: sim };
  const hecho = await web.enviar(guardar);
  return { ok: hecho.codigo === 200, paso: "guardar", respuesta: hecho };
}
export const altaDeFicha = (web, pedido) => simularYGuardar(web, "/registro/simular", "/registro/guardar", pedido);

/**
 * Saves the first income the way a person starts it: from the board's guided start. Follows the link of step 1, sends the
 * form (its hidden fields travel with it) and its «Guardar ingreso» button, and returns the page the save lands on.
 */
export async function altaDeIngresoDesdeElInicio(web, pedido) {
  const tablero = await web.get("/tablero");
  const enlace = tablero.cuerpo.match(/<li class="ini-paso" data-paso="1"[\s\S]*?<a class="k-boton[^"]*" href="([^"]+)"/)?.[1];
  if (!enlace) return { ok: false, paso: "sin-enlace-en-el-inicio", respuesta: tablero };
  const pagina = await web.get(desescapar(enlace));
  const revisar = formDe(pagina.cuerpo, "/registro/ingreso/simular");
  if (!revisar) return { ok: false, paso: "sin-formulario", respuesta: pagina };
  const sim = await web.enviar(revisar, pedido);
  const guardar = formDe(sim.cuerpo, "/registro/ingreso/guardar");
  if (!guardar) return { ok: false, paso: "sin-boton", respuesta: sim };
  const hecho = await web.enviar(guardar);
  return { ok: hecho.codigo === 200, paso: "guardar", respuesta: hecho };
}

/**
 * A new card as a person fills it, through the forms the app serves: open the blank form, Simular with nothing
 * picked (the app must block), pick the shared source, Simular, then change a figure's own source in the picker
 * that simulation returns, Simular again with the returned form and press the save button it offers. A control
 * missing from the served form stops the run. `pedido` is the typed figures; the choice is
 * `{ fuente, excepciones: { <dato>: <fuente> }, fechas: { <papel>: <fecha> } }`.
 */
export async function newCardThroughForm(web, pedido, { fuente, luego = null, excepciones = {}, fechas = {} }) {
  const abierta = await web.post("/registro/ficha", { entidad: "tarjeta", modo: "alta" });
  const formulario = formularios(abierta.cuerpo).find((f) => f.action === "/registro/simular");
  const pregunta = formulario?.dentro.match(/<select id="f-comun"[^>]*\bname="fuente_comun"[^>]*>([\s\S]*?)<\/select>/)?.[1] ?? null;
  if (!pregunta) return { ok: false, paso: "sin-pregunta", pregunta, respuesta: abierta };
  const sinElegir = await web.post("/registro/simular", { ...formulario.ocultos, ...pedido });
  const conFuente = await web.post("/registro/simular", { ...formulario.ocultos, ...pedido, fuente_comun: fuente });
  let simulada = conFuente;
  let formularioActual = formularios(conFuente.cuerpo).find((f) => f.action === "/registro/simular");
  let fuenteActual = fuente;
  if (luego) {
    // A rejected save (the token no longer matches), then the person changes the shared source on the redrawn form.
    const guardarViejo = formDe(conFuente.cuerpo, "/registro/guardar");
    const rechazado = guardarViejo ? await web.post("/registro/guardar", { ...guardarViejo.ocultos, token: "caducado" }) : null;
    formularioActual = rechazado ? formularios(rechazado.cuerpo).find((f) => f.action === "/registro/simular") : null;
    const conservada = formularioActual?.dentro.match(/<select id="f-comun"[^>]*>([^]*?)<\/select>/)?.[1] ?? "";
    if (!conservada.includes(`<option value="${fuente}" selected>`)) return { ok: false, paso: "eleccion-perdida", pregunta, sinElegir, respuesta: rechazado ?? conFuente };
    fuenteActual = luego;
  }
  if (Object.keys(excepciones).length || luego) {
    const devuelto = formularioActual;
    // The picker for a figure must offer the source, and the paper's date control must be served for it to reveal.
    const selectorDe = (k) => devuelto?.dentro.match(new RegExp(`name="f\\.${k}"[^>]*>([^]*?)</select>`))?.[1] ?? "";
    const missing = [...Object.entries(excepciones).filter(([k, v]) => !selectorDe(k).includes(`<option value="${v}"`)).map(([k]) => `f.${k}`),
      ...Object.keys(fechas).filter((papel) => !devuelto?.dentro.includes(`name="fecha.${papel}"`)).map((papel) => `fecha.${papel}`)];
    if (missing.length) return { ok: false, paso: "control-ausente", faltan: missing, pregunta, sinElegir, respuesta: conFuente };
    simulada = await web.post("/registro/simular", { ...devuelto.ocultos, ...pedido, fuente_comun: fuenteActual,
      ...Object.fromEntries(Object.entries(excepciones).map(([k, v]) => [`f.${k}`, v])),
      ...Object.fromEntries(Object.entries(fechas).map(([k, v]) => [`fecha.${k}`, v])) });
  }
  const guardar = simulada.codigo === 200 ? formDe(simulada.cuerpo, "/registro/guardar") : null;
  const hecho = guardar ? await web.enviar(guardar) : null;
  return { pregunta, sinElegir, simulada, ok: hecho?.codigo === 200, paso: hecho ? "guardar" : "simular", respuesta: hecho ?? simulada };
}
export const altaDeIngreso = (web, pedido) => simularYGuardar(web, "/registro/ingreso/simular", "/registro/ingreso/guardar", pedido);

/**
 * Sends one PDF through «Revisa antes de incorporar» and its «Incorporar» button, as a person does, and returns what the
 * result list says. `consulta` is the `?cuenta=…` an account's own «Traer el estado» carries.
 */
export async function incorporarEstado(web, { nombre, bytes, consulta = "" }) {
  const revision = await web.subir(`/estados/recibir${consulta}`, [{ nombre, bytes }]);
  const guardar = formDe(revision.cuerpo, "/estados/guardar") ?? formularios(revision.cuerpo).find((f) => f.action.startsWith("/estados/guardar"));
  if (!guardar) return { incorporado: false, revision: textoVisible(revision.cuerpo), resultado: null };
  const hecho = await web.enviar(guardar);
  const texto = textoVisible(hecho.cuerpo);
  const inicio = texto.indexOf("Cómo le fue a cada uno");
  return { incorporado: true, codigo: hecho.codigo, cuerpo: hecho.cuerpo, resultado: inicio < 0 ? texto : texto.slice(inicio), enlaces: [...hecho.cuerpo.matchAll(/href="([^"]+)"/g)].map((m) => desescapar(m[1])) };
}

/**
 * Sends an image-only PDF through «Revisa antes de incorporar» and then through the OCR lane it offers: «Leer con OCR» (review)
 * and its save button, as a person does. Returns the text of each stage so a failure says where the lane stopped.
 */
export async function incorporarEstadoOcr(web, { nombre, bytes }) {
  const revision = await web.subir("/estados/recibir", [{ nombre, bytes }]);
  const guardar = formDe(revision.cuerpo, "/estados/guardar");
  if (!guardar) return { etapa: "revision", texto: textoVisible(revision.cuerpo) };
  const hecho = await web.enviar(guardar);
  const pedir = formDe(hecho.cuerpo, "/estados/ocr/simular");
  if (!pedir) return { etapa: "sin-boton-de-ocr", texto: textoVisible(hecho.cuerpo) };
  const simulado = await web.enviar(pedir);
  const escribir = formDe(simulado.cuerpo, "/estados/ocr/guardar");
  if (!escribir) return { etapa: "ocr-simulado", codigo: simulado.codigo, texto: textoVisible(simulado.cuerpo) };
  const final = await web.enviar(escribir);
  return { etapa: "listo", codigo: final.codigo, texto: textoVisible(final.cuerpo), cuerpo: final.cuerpo };
}
