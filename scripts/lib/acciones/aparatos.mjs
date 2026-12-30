// «Aparatos» (FIC-38, telefono-instalable): el acto del capitán para ver los aparatos del hogar,
// emparejar uno nuevo con un QR y revocar uno. Sólo la Mac lo alcanza (clase `solo-mac`).
//
// NO inventa un camino de entrada: abre la MISMA ventana de enrolamiento que `ops/hogar.sh enrolar`
// (`abrirEnrolamiento`: un código de un solo uso, dos minutos, tres fallos la cierran) y revoca con la
// MISMA `revocarHogar`. El juez de sesión, los roles y el puerto no se tocan. El QR sólo lleva la
// dirección del formulario de entrada con el código ya puesto: entrar sigue siendo un envío del
// formulario, jamás un GET que abra sesión.
//
// IMPURO por construcción (disco, `lsof`, `tailscale`); cada dependencia se inyecta para que la
// prueba corra con datos y herramientas sintéticos.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { instalacionDe } from "../instalaciones-hogar.mjs";
import { leerPersonas, abrirEnrolamiento, sesionesDeHogar, revocarHogar, PUERTO_HOGAR } from "../hogar-disco.mjs";
import { abrirEmparejamientoAtajo, llavesDeHogar, revocarLlave } from "../atajo-disco.mjs";
import { RUTAS_APARATOS, IPHONE_APP } from "../app-local/contrato-aparatos.mjs";
import { esIdPersona, ID_ADMINISTRADOR } from "../personas-hogar.mjs";
import { sortearCodigo, codigoParaLeer } from "../pagos-app.mjs";
import { datosDeTailnet, tailnetLogins } from "../tablero-siempre.mjs";
import { crearQR, qrComoSvg } from "../qr.mjs";
import { VENTANA_SEGUNDOS } from "../sesiones-telefono.mjs";
import { RECEPTOR_EXENTO } from "../onboarding-privacy.mjs";

const correr = promisify(execFile);
export const COMANDO_DE_LA_PUERTA = "sh ops/hogar.sh instalar";
// El código de ESTA copia: `ops/hogar.sh` vive en él aunque los datos (`raiz`) sean de descarte.
const RAIZ_DEL_CODIGO = fileURLToPath(new URL("../../../", import.meta.url));
// Instalar espera hasta 20 s al receptor y otros 10 a launchd; más tarde ya no es «lenta», es colgada.
const TOPE_DE_INSTALAR_MS = 60000;
// Los motivos de abrir la ventana que la pantalla nombra; cualquier otro se dice como «ventana-no-abierta».
const MOTIVOS_DE_VENTANA = ["persona-desconocida", "ventana-no-abierta", "persona-en-lectura"];
// El receptor del hogar se arranca con la bandera `--hogar`; el programa que la lleva es el nuestro.
// A listener is the door's receiver only when it runs the script of the installation that row names, with that flag: the flag alone
// is also what another installation's receiver carries. This copy's folder is the default; another row's comes from the Mac's list.
const guionesDe = (carpeta) => {
  const lugares = new Set([carpeta]);
  try { lugares.add(realpathSync(carpeta)); } catch { /* an absent folder runs nothing */ }
  return [...lugares].map((c) => join(c, RECEPTOR_EXENTO[0]));
};
const esElReceptor = (comando, guiones) => guiones.some((g) => comando.includes(` ${g} `)) && /\s--hogar(\s|$)/.test(comando);
const NOMBRE_DE_LA_TAILNET = /\s--tailnet-host\s+([A-Za-z0-9][A-Za-z0-9.-]*[A-Za-z0-9])(\s|$)/;

/**
 * ¿Quién escucha en el puerto del hogar? `encendida` si es el receptor del hogar de `carpeta` (por omisión, esta copia); `ocupada` si es otro
 * programa (se nombra); `apagada` si nadie; `desconocida` si no se pudo mirar. Nunca mata nada.
 * Encendida trae también `host`: el nombre de la Mac en la tailnet con que se arrancó el receptor (su
 * `--tailnet-host`), la fuente del QR que no depende de que Tailscale conteste ahora.
 */
export async function puertaDelHogar(run = correr, puerto = PUERTO_HOGAR, carpeta = RAIZ_DEL_CODIGO) {
  let pids;
  try {
    const { stdout } = await run("lsof", ["-nP", "-t", `-iTCP:${puerto}`, "-sTCP:LISTEN"], { timeout: 3000 });
    pids = stdout.split("\n").filter((x) => /^\d+$/.test(x));
  } catch (e) {
    // lsof(8) exits 1 for «nobody» and for a failed search alike: only exit 1 with nothing on stdout or stderr is «nobody».
    return e.code === 1 && !e.stdout?.trim() && !e.stderr?.trim() ? { estado: "apagada", programa: null } : { estado: "desconocida", programa: null };
  }
  if (!pids.length) return { estado: "apagada", programa: null };
  try {
    const comandos = await Promise.all(pids.map(async (p) => (await run("ps", ["-o", "command=", "-p", p], { timeout: 3000 })).stdout.trim()));
    // Another row whose folder the list does not name cannot be told from a stranger: «desconocida», never a false «ocupada».
    if (carpeta === null) return { estado: "desconocida", programa: null };
    const guiones = guionesDe(carpeta);
    const receptor = comandos.find((c) => esElReceptor(c, guiones));
    if (receptor) return { estado: "encendida", programa: null, host: NOMBRE_DE_LA_TAILNET.exec(receptor)?.[1] ?? null };
    const nombre = comandos[0].split(/\s+/)[0].split("/").pop();
    return { estado: "ocupada", programa: nombre || null };
  } catch { return { estado: "ocupada", programa: null }; }
}

/**
 * This Mac's name on the tailnet: `{ nombre }`, or `{ nombre: null, motivo }`. «sin-programa» when there is no
 * Tailscale to run: no `tailscale` on this app's PATH (the development icon's is the one baked when it was installed),
 * or the .dmg app's `bin/tailscale` (instalador/tailscale.sh) found none where Tailscale installs it and exited 127.
 * «sin-nombre» when Tailscale answers without the name. They are two different fixes, and the screen says which.
 */
export async function nombreDeLaTailnet({ env = process.env } = {}) {
  try {
    const { stdout } = await correr("tailscale", ["status", "--json"], { timeout: 3000, maxBuffer: 4 * 1024 * 1024, env });
    const d = datosDeTailnet(stdout);
    return d.ok ? { nombre: d.nombre, motivo: null } : { nombre: null, motivo: "sin-nombre" };
  } catch (e) { return { nombre: null, motivo: e.code === "ENOENT" || e.code === 127 ? "sin-programa" : "sin-nombre" }; }
}

/**
 * The accounts with a device this Mac sees on Tailscale (`tailnetLogins`), or `null` when Tailscale does not answer. Under
 * the test runner it answers `null` without asking unless the caller hands an environment without the runner's mark (a
 * stand-in `tailscale` on its PATH): a test run on the maintainer's Mac must never read the real tailnet's people.
 */
async function cuentasEnLaRed({ env = process.env } = {}) {
  if (env.NODE_TEST_CONTEXT) return null;
  try {
    const { stdout } = await correr("tailscale", ["status", "--json"], { timeout: 3000, maxBuffer: 8 * 1024 * 1024, env });
    const r = tailnetLogins(stdout);
    return r.ok ? r.logins : null;
  } catch { return null; }
}

/** The Tailscale login this Mac is signed in with, or `null` when Tailscale does not say it. */
async function cuentaDeLaTailnet({ env = process.env } = {}) {
  try {
    const { stdout } = await correr("tailscale", ["status", "--json"], { timeout: 3000, maxBuffer: 4 * 1024 * 1024, env });
    const d = datosDeTailnet(stdout);
    return d.ok ? d.cuenta : null;
  } catch { return null; }
}

/** La carpeta del hogar de ESTA copia: la misma que lee `--hogar` (`data/hogar`), o la de descarte que llegue. */
export const dirDelHogar = ({ raiz, hogarDir }) => hogarDir ?? join(raiz, "data", "hogar");

/**
 * What the app hands the acts besides its own injections: the door port of THIS installation's row (the Mac's list), so a second
 * household's QR and probe name 8194 and never the first household's door. Injected deps win.
 */
const depsDeAparatos = (ctx) => {
  let propias = {};
  if (typeof ctx.raiz === "string") {
    // A list that cannot be read leaves the door «desconocida» and nothing else: the people and the revocation of paired
    // phones go by this installation's own folder and stay, and no row is guessed.
    try { propias = { puertoHogar: instalacionDe(ctx.raiz).puertoHogar }; } catch { propias = { puerta: async () => ({ estado: "desconocida", programa: null }) }; }
  }
  return { ...propias, ...ctx.aparatos };
};

/** The deps an act runs on: the defaults, the injections and a probe of the door's own port. */
function dependenciasDe(deps) {
  const d = { ...POR_OMISION, ...deps };
  d.puertoHogar ??= PUERTO_HOGAR;
  if (!deps.puerta) d.puerta = (run) => puertaDelHogar(run, d.puertoHogar);
  return d;
}

const POR_OMISION = { puerta: puertaDelHogar, nombreTailnet: nombreDeLaTailnet, cuentaPropia: cuentaDeLaTailnet, cuentasEnLaRed, ahora: () => new Date(), sortear: sortearCodigo };

/** The door, the household's list of people and their paired devices, read without asking Tailscale anything. */
async function puertaYLista(d, dir) {
  const puerta = await d.puerta(d.correr);
  let personas = [], dispositivos = [], lista = "ok";
  try {
    personas = leerPersonas(dir).map(({ persona, nombre, rol, login }) => ({ persona, nombre, rol, login }));
    const nombres = new Map(personas.map((p) => [p.persona, p.nombre]));
    const ahora = d.ahora();
    const fila = (tipo) => (s) => ({ id: s.id, tipo, persona: s.persona, nombre: nombres.get(s.persona) ?? s.persona,
      dispositivo: s.dispositivo, creada: s.creada, ultima_vez: s.ultima_vez, estado: s.estado });
    // Las llaves del atajo se listan y se revocan como un aparato más (FIC-65). Una sesión `reemplazada` es el mismo
    // navegador que la fila que la reemplazó: la lista dice una fila por navegador, no una por emparejamiento.
    const navegadores = sesionesDeHogar(dir, ahora).filter((s) => s.motivo !== "reemplazada");
    dispositivos = [...navegadores.map(fila("navegador")), ...llavesDeHogar(dir, ahora).map(fila("atajo"))];
  } catch { lista = "ilegible"; }
  return { puerta, personas, lista, dispositivos };
}

/** Lo que la pantalla dibuja, sin un emparejamiento abierto. */
export async function ver({ dir, deps = {} }) {
  const d = dependenciasDe(deps);
  let { puerta, personas, lista, dispositivos } = await puertaYLista(d, dir);
  // Whether a device of each person other than the administrator is on this Mac's Tailscale network: what a person
  // invited to the tailnet still has to do before pairing. Only true or false per person reaches the page, never the
  // logins Tailscale listed; `null` is «could not ask», which the screen never reads as missing.
  const enLaRed = personas.some((p) => p.persona !== ID_ADMINISTRADOR) ? await d.cuentasEnLaRed() : null;
  personas = personas.map((p) => ({ ...p, enLaRed: p.persona === ID_ADMINISTRADOR || !(enLaRed instanceof Set) ? null : enLaRed.has(p.login) }));
  // Only while the captain is not on the list: the form to add them comes with this Mac's own Tailscale login in it.
  const cuentaPropia = lista === "ok" && !personas.some((p) => p.persona === "titular") ? await d.cuentaPropia() : null;
  return { puerta, comando: COMANDO_DE_LA_PUERTA, personas, lista, cuentaPropia, dispositivos, emparejamiento: null, confirmar: null, puertoHogar: d.puertoHogar };
}

/**
 * What «Lo que sale de esta Mac» shows of «Aparatos»: the door and the paired devices. Who is on the Tailscale network and this
 * Mac's own account are asked only by the screen that shows them, so the exits page never waits on `tailscale status`.
 */
async function puertaYDispositivos({ dir, deps = {} }) {
  const { puerta, lista, dispositivos } = await puertaYLista(dependenciasDe(deps), dir);
  return { puerta, lista, dispositivos };
}

// Las negativas de `ops/hogar.sh instalar`, por la línea que dice cada una (ese guion es el único que decide).
const NEGATIVAS_DE_INSTALAR = [
  [/Tailscale no está conectado/, "tailscale-caido"],
  [/la versión instalada no está aprobada/, "version-no-aprobada"],
  [/lista de personas del hogar/, "lista-ilegible"],
  [/lo ocupa (.+?); no se instala/, "puerto-ocupado"],
  [/regla ajena a finco/, "serve-ajeno"],
  [/no pude leer las reglas de Serve/, "serve-ilegible"],
];

async function instalarLaPuerta({ raiz, dir, entorno = {} }) {
  const env = { ...process.env, FC_RAIZ: raiz, FC_HOGAR_DIR: dir, ...entorno };
  try {
    // `ops/hogar.sh` es de bash (BASH_SOURCE, $'…', pipefail). Con `sh`, que en Linux es dash, RAIZ cae en `/`,
    // `node scripts/hogar.mjs comprobar` no se encuentra e `instalar` se niega como si la lista del hogar faltara.
    const { stdout } = await correr("bash", [join(RAIZ_DEL_CODIGO, "ops", "hogar.sh"), "instalar"], { cwd: RAIZ_DEL_CODIGO, env, timeout: TOPE_DE_INSTALAR_MS });
    return { codigo: 0, salida: stdout };
  } catch (e) { return { codigo: typeof e.code === "number" ? e.code : 1, salida: `${e.stdout ?? ""}` }; }
}

/**
 * Enciende la puerta con el MISMO `ops/hogar.sh instalar` de la carpeta de uso, que conserva sus guardias
 * (no mata un programa ajeno, no pisa una regla de Serve ajena ni con Funnel). La confirmación del capitán
 * la pide quien llama. `{ok:true}` o `{ok:false, motivo, programa?}`; antes de tocar launchd se comprueba
 * Tailscale, y si no contesta no se corre `instalar`.
 */
export function encender(pedido) {
  // Una sola corrida de `instalar` en vuelo: un segundo clic (o el emparejar que llega en medio) espera la misma. Si no,
  // la segunda vería launchd cargado sin receptor y lo descargaría mientras la primera lo arranca.
  enCurso ??= encenderUnaVez(pedido).finally(() => { enCurso = null; });
  return enCurso;
}
let enCurso = null;

async function encenderUnaVez({ raiz, dir, deps = {} }) {
  const d = { ...dependenciasDe(deps), instalar: instalarLaPuerta, ...deps };
  const antes = await d.puerta();
  if (antes.estado === "encendida") return { ok: true };
  if (antes.estado === "ocupada") return { ok: false, motivo: "puerto-ocupado", programa: antes.programa };
  if (antes.estado === "desconocida") return { ok: false, motivo: "puerta-desconocida" };
  // Con el entorno con que `instalar` va a correr: es el PATH que el servicio hereda de launchd.
  const { nombre, motivo } = await d.nombreTailnet({ env: { ...process.env, ...d.entornoDeInstalar } });
  if (!nombre) return { ok: false, motivo: motivo === "sin-programa" ? "tailscale-sin-programa" : "tailscale-caido" };
  const { codigo, salida } = await d.instalar({ raiz, dir, entorno: d.entornoDeInstalar });
  if (codigo !== 0) {
    for (const [marca, causa] of NEGATIVAS_DE_INSTALAR) {
      const m = marca.exec(salida);
      if (m) return { ok: false, motivo: causa, ...(causa === "puerto-ocupado" ? { programa: m[1].replace(/ \(proceso \d+\)$/, "") } : {}) };
    }
    return { ok: false, motivo: "no-encendio" };
  }
  return (await d.puerta()).estado === "encendida" ? { ok: true } : { ok: false, motivo: "no-encendio" };
}

/**
 * Con la puerta apagada, emparejar la enciende, pero sólo tras la confirmación (`confirmar`): sin ella no
 * corre nada y se pide (`confirmar-encender`). Con la puerta encendida el nombre de la Mac es el de su
 * receptor (`puerta.host`); sólo si no lo trae se le pregunta a Tailscale.
 */
async function prepararEmparejamiento({ dir, raiz, persona, confirmar, deps }) {
  if (!esIdPersona(persona)) return { ok: false, motivo: "persona-desconocida" };
  let puerta = await deps.puerta();
  if (puerta.estado !== "encendida") {
    if (puerta.estado === "apagada" && !confirmar) return { ok: false, motivo: "confirmar-encender" };
    const e = await encender({ raiz, dir, deps });
    if (!e.ok) return e;
    puerta = await deps.puerta();
  }
  let nombre;
  try { nombre = leerPersonas(dir).find((p) => p.persona === persona)?.nombre; } catch { return { ok: false, motivo: "lista-ilegible" }; }
  if (!nombre) return { ok: false, motivo: "persona-desconocida" };
  return { ok: true, nombre, puerta };
}

async function armarEmparejamiento({ tipo, ruta, etiqueta, puerta, deps, persona, nombre, codigo, ahora }) {
  let host = puerta.host ?? null, sinQr = null;
  if (!host) ({ nombre: host, motivo: sinQr } = await deps.nombreTailnet());
  let url = null, svg = null, entrada = null;
  if (host) {
    entrada = `http://${host}:${deps.puertoHogar ?? PUERTO_HOGAR}${ruta}`;
    // Minúsculas: sólo por estética de la dirección; al entrar el código se pasa a mayúsculas y sin guiones.
    url = `${entrada}?${IPHONE_APP.codeField}=${codigo.toLowerCase()}`;
    try { svg = qrComoSvg(crearQR(url), { etiqueta }); } catch { url = null; }
  }
  return { tipo, persona, nombre, codigo: codigoParaLeer(codigo), entrada, url, svg, sinQr,
    vence: new Date(ahora.getTime() + VENTANA_SEGUNDOS * 1000).toISOString() };
}

/**
 * Abre la ventana de enrolamiento de una persona y arma su QR. `{ok:true, emparejamiento}` o
 * `{ok:false, motivo}`. Con la puerta apagada no abre nada hasta que el capitán confirme encenderla:
 * un código que ningún teléfono puede usar sólo ocuparía la ventana.
 */
export async function emparejar({ dir, raiz, persona, confirmar = false, deps = {} }) {
  const d = dependenciasDe(deps);
  const p = await prepararEmparejamiento({ dir, raiz, persona, confirmar, deps: d });
  if (!p.ok) return p;
  const codigo = d.sortear();
  const ahora = d.ahora();
  try { abrirEnrolamiento(dir, persona, codigo, ahora); } catch (e) { return { ok: false, motivo: MOTIVOS_DE_VENTANA.includes(e.motivo) ? e.motivo : "ventana-no-abierta" }; }
  return { ok: true, emparejamiento: await armarEmparejamiento({ tipo: "navegador", ruta: IPHONE_APP.entryPath, etiqueta: `Código QR para emparejar el aparato de ${p.nombre}`,
    puerta: p.puerta, deps: d, persona, nombre: p.nombre, codigo, ahora }) };
}

/** Revoca UN aparato por su id (`tipo` «atajo» = una llave del atajo); sólo uno que exista en la lista de esa persona. */
export function revocar({ dir, persona, id, tipo = "navegador", ahora = new Date() }) {
  if (!esIdPersona(persona) || typeof id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(id) || !["navegador", "atajo"].includes(tipo)) return { ok: false, motivo: "aparato-desconocido" };
  const atajo = tipo === "atajo";
  try {
    if (!(atajo ? llavesDeHogar : sesionesDeHogar)(dir, ahora).some((s) => s.persona === persona && s.id === id)) return { ok: false, motivo: "aparato-desconocido" };
    return { ok: true, revocadas: (atajo ? revocarLlave : revocarHogar)(dir, persona, id, ahora) };
  } catch { return { ok: false, motivo: "lista-ilegible" }; }
}

/**
 * Abre la ventana del atajo «Gasto» de una persona y arma el QR con la dirección de la puerta y el código.
 * Es un código aparte del de `/entrar`: no abre un navegador. Una persona en lectura no puede (`persona-en-lectura`).
 */
export async function emparejarAtajo({ dir, raiz, persona, confirmar = false, deps = {} }) {
  const d = dependenciasDe(deps);
  const p = await prepararEmparejamiento({ dir, raiz, persona, confirmar, deps: d });
  if (!p.ok) return p;
  const codigo = d.sortear();
  const ahora = d.ahora();
  try { abrirEmparejamientoAtajo(dir, persona, codigo, ahora); } catch (e) { return { ok: false, motivo: MOTIVOS_DE_VENTANA.includes(e.motivo) ? e.motivo : "ventana-no-abierta" }; }
  return { ok: true, emparejamiento: await armarEmparejamiento({ tipo: "atajo", ruta: RUTAS_APARATOS.atajoEmparejar, etiqueta: `Código QR para emparejar el atajo Gasto de ${p.nombre}`,
    puerta: p.puerta, deps: d, persona, nombre: p.nombre, codigo, ahora }) };
}

export const aparatos = Object.freeze({ ver, puertaYDispositivos, encender, emparejar, emparejarAtajo, revocar, dirDelHogar, depsDeAparatos, cuentasEnLaRed });
