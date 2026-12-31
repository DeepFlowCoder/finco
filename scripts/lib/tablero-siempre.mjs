// tablero-siempre — lo PURO de la puerta permanente como SERVICIO (SPEC-tablero§14-J-4, PR 2).
//
// ═══ QUÉ ES Y QUÉ NO ES ═════════════════════════════════════════════════════════════════
//
// El juez de sesión vive en `sesiones-telefono.mjs` (PR 1) y no se toca acá. Este archivo es lo que
// el SERVICIO necesita leer de afuera y no puede decidir en un guion de shell sin mentir:
//   · `datosDeTailnet`   — de `tailscale status --json`: ¿corre?, ¿con MagicDNS?, ¿de quién es?
//   · `tailnetLogins`    — from the same answer: the accounts of the untagged devices this Mac sees
//   · `estadoDeServe`    — de `tailscale serve status --json`: ¿el puerto está publicado?, ¿hacia
//                          127.0.0.1?, ¿hay algo con Funnel? (`estado` alarma con eso)
//   · `nodoDeWhois` + `crearQuienEs` — de `tailscale whois --json <ip>`: QUÉ nodo es esa IP
//                          (`ctx.quienEs` del receptor, §14-J-3); el EJECUTOR entra inyectado, así
//                          que la prueba lo resuelve sin `tailscale`
//   · `plistDeTablero`   — la plantilla del LaunchAgent con la ruta de ESTE checkout
//   · `fallosEnRegistro` — los intentos fallidos que `estado` cuenta desde la última mirada
//
// PURO: no toca disco, ni red, ni procesos. Todo entra como texto o como función.
//
// ═══ LO QUE NINGUNA FUNCIÓN DE ACÁ DEVUELVE ═════════════════════════════════════════════
//
// Ni una cifra (no hay modelo acá) ni una IP: `estadoDeServe` dice sí/no, jamás qué nodos.
// `datosDeTailnet` devuelve el nombre de la Mac y la cuenta, que el receptor necesita para su
// portero (los recibe por argv, como los recibía de la puerta por minutos, ya retirada), y que
// ningún guion imprime en un registro.

// ── El contrato del servicio, declarado UNA vez ──────────────────────────────────────────
/** El puerto RESERVADO de la puerta permanente (§14-J-4): de UN solo proceso del repo. */
export const PUERTO_TABLERO = 8095;
/** La etiqueta del LaunchAgent (dominio `gui/<uid>`). */
export const ETIQUETA_LAUNCHD = "com.finanzas-control.tablero"; // row 1's; another row's comes from instalaciones-hogar.mjs
/** Las rutas por defecto del estado de sesión (gitignored bajo `data/`). */
export const RUTAS_TABLERO = Object.freeze({
  dir: "data/tablero",
  sesiones: "data/tablero/sesiones.json",
  ventana: "data/tablero/enrolar",
  registro: "_audit/tablero.log",
});

const presente = (v) => v !== undefined && v !== null && String(v).trim() !== "";

function parsear(texto) {
  if (typeof texto !== "string") return { ok: false };
  try { return { ok: true, valor: JSON.parse(texto) }; } catch { return { ok: false }; }
}

// ── `tailscale status --json` ────────────────────────────────────────────────────────────

/**
 * El nombre de la Mac en la tailnet y la cuenta del capitán. FAIL-CLOSED: si tailscale no dice
 * `Running`, no tiene MagicDNS (sin `DNSName`) o no dice de quién es, no hay nada que publicar.
 * @returns {{ok:true, nombre:string, cuenta:string} | {ok:false}}
 */
export function datosDeTailnet(texto) {
  const p = parsear(texto);
  if (!p.ok || p.valor == null || typeof p.valor !== "object") return { ok: false };
  const j = p.valor;
  const nombre = String(j?.Self?.DNSName ?? "").replace(/\.$/, "");
  const cuenta = String(j?.User?.[String(j?.Self?.UserID)]?.LoginName ?? "");
  if (j.BackendState !== "Running" || !nombre || !cuenta) return { ok: false };
  if (/\s/.test(nombre) || /\s/.test(cuenta)) return { ok: false };
  return { ok: true, nombre, cuenta };
}

const objeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * The Tailscale accounts that own an untagged device this Mac sees, its own included: a person invited to the tailnet
 * shows up here once a device of theirs signed in, because a peer that may reach this Mac is in its map. A tagged
 * device carries no person (the door refuses it), so it names nobody. Not running, or a shape it cannot read, is
 * `{ok:false}`: «unknown», never «nobody is there».
 * @returns {{ok:true, logins:Set<string>} | {ok:false}}
 */
export function tailnetLogins(texto) {
  const p = parsear(texto);
  const j = p.ok ? p.valor : null;
  if (!objeto(j) || j.BackendState !== "Running" || !objeto(j.Self) || !objeto(j.User)) return { ok: false };
  if (j.Peer != null && !objeto(j.Peer)) return { ok: false };
  const nodos = [j.Self, ...Object.values(j.Peer ?? {})];
  if (!nodos.every(objeto)) return { ok: false };
  const logins = new Set();
  for (const n of nodos) {
    if (Array.isArray(n.Tags) && n.Tags.length) continue;
    const login = j.User[String(n.UserID)]?.LoginName;
    if (typeof login === "string" && login && !/\s/.test(login)) logins.add(login);
  }
  return { ok: true, logins };
}

// ── `tailscale serve status --json` ──────────────────────────────────────────────────────

const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

// A missing table is empty, but a table of the wrong shape is not evidence that a door is off.
function configuraciones(root) {
  const tables = new Set(["Foreground", "TCP", "Web", "AllowFunnel"]);
  const pending = [root], configs = [];
  while (pending.length) {
    const c = pending.pop();
    if (!record(c) || Object.entries(c).some(([k, v]) => !tables.has(k) || !record(v))) return null;
    if (Object.values(c.AllowFunnel ?? {}).some(v => typeof v !== "boolean")) return null;
    for (const [port, route] of Object.entries(c.TCP ?? {})) {
      if (!/^\d+$/.test(port) || !record(route) || "TCPForward" in route && typeof route.TCPForward !== "string") return null;
      if (["HTTP", "HTTPS"].some(k => k in route && typeof route[k] !== "boolean")) return null;
    }
    for (const [host, site] of Object.entries(c.Web ?? {})) {
      if (!/:\d+$/.test(host) || !record(site) || !record(site.Handlers) || !Object.values(site.Handlers).every(record)) return null;
    }
    configs.push(c);
    for (const child of Object.values(c.Foreground ?? {})) pending.push(child);
  }
  return configs;
}

const DESTINOS_LOCALES = (p) => new Set([`http://127.0.0.1:${p}`, `http://127.0.0.1:${p}/`, `127.0.0.1:${p}`]);

/**
 * ¿Qué dice serve del puerto? Tres respuestas, y «no se pudo leer» NO es «no está»:
 *   · `publicado`: `si` · `no` · `?`
 *   · `local`: `true` si TODO destino de ese puerto es `127.0.0.1:<puerto>`; `false` si alguno no;
 *     `null` si no está publicado o no se pudo leer
 *   · `funnel`: `si` si ALGUNA entrada (de cualquier puerto) permite Funnel · `no` · `?`
 * Un texto vacío es serve sin reglas (así contesta la CLI cuando no hay ninguna).
 */
export function estadoDeServe(texto, puerto) {
  const p = String(puerto);
  if (typeof texto === "string" && texto.trim() === "") return { publicado: "no", local: null, funnel: "no" };
  const r = parsear(texto);
  const configs = r.ok && configuraciones(r.valor);
  if (!configs) return { publicado: "?", local: null, funnel: "?" };
  let publicado = false;
  let funnel = false;
  const destinos = [];
  for (const c of configs) {
    const tcp = c.TCP ?? {};
    if (Object.hasOwn(tcp, p)) {
      publicado = true;
      if (presente(tcp[p].TCPForward)) destinos.push(tcp[p].TCPForward);
      else if (!tcp[p].HTTP && !tcp[p].HTTPS) destinos.push("desconocido");
    }
    const web = c.Web ?? {};
    for (const [clave, sitio] of Object.entries(web)) {
      if (!clave.endsWith(`:${p}`)) continue;
      publicado = true;
      if (!Object.keys(sitio.Handlers).length) destinos.push("desconocido");
      for (const h of Object.values(sitio.Handlers)) {
        destinos.push(presente(h?.Proxy) ? String(h.Proxy) : presente(h?.Path) ? `archivo:${h.Path}` : presente(h?.Text) ? "texto" : "desconocido");
      }
    }
    const af = c.AllowFunnel ?? {};
    if (Object.values(af).some((v) => v === true)) funnel = true;
  }
  const locales = DESTINOS_LOCALES(p);
  return {
    publicado: publicado ? "si" : "no",
    local: publicado ? destinos.length > 0 && destinos.every((d) => locales.has(d)) : null,
    funnel: funnel ? "si" : "no",
  };
}

// ── `tailscale whois --json <ip>` ────────────────────────────────────────────────────────

const RE_IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const RE_IPV6 = /^[0-9a-f:]{2,39}$/i;
/**
 * La IP de la tailnet que Serve pone en `X-Forwarded-For`, validada, o `null`. Se valida ANTES de
 * pasarla a un proceso: un valor que empezara con `-` se leería como una bandera de `tailscale`, y
 * una lista con comas no es UNA IP (fail-closed: no se elige una).
 */
export function ipDeTailnet(v) {
  if (!presente(v)) return null;
  const s = String(v).trim();
  const m = RE_IPV4.exec(s);
  if (m) return m.slice(1).every((o) => Number(o) <= 255) ? s : null;
  if (RE_IPV6.test(s) && s.includes(":")) return s.toLowerCase();
  return null;
}

/**
 * QUÉ nodo es, según `whois`: su identificador ESTABLE y un nombre para mirarlo desde la Mac.
 * Sin identificador no hay nodo (el juez lo lee como `nodo-desconocido`).
 * @returns {{id:string, nombre:string|null} | null}
 */
export function nodoDeWhois(texto) {
  const r = parsear(texto);
  const n = r.ok ? r.valor?.Node : null;
  if (n == null || typeof n !== "object") return null;
  const id = presente(n.StableID) ? String(n.StableID) : presente(n.ID) ? String(n.ID) : null;
  if (id === null) return null;
  const crudo = presente(n.ComputedName) ? n.ComputedName : presente(n.Hostinfo?.Hostname) ? n.Hostinfo.Hostname : presente(n.Name) ? String(n.Name).split(".")[0] : null;
  return { id, nombre: crudo === null ? null : String(crudo).slice(0, 64) };
}

/**
 * Cuánto se espera a `whois` antes de leerlo como `null` (ms). Con la Mac a carga 45, `whois` rebasó
 * un tope de 3 s (cortado a los 3.08–3.22 s, sin saber cuánto más habría tardado) y se negaba con
 * `nodo-desconocido` el código bueno al enrolar y la reconfirmación de cada hora. La espera es
 * síncrona: un `whois` atascado detiene al receptor hasta este tope.
 */
export const TOPE_WHOIS_MS = 15000;

/** Los argumentos EXACTOS de la única invocación de `tailscale` que hace el receptor. */
export function argumentosDeWhois(ip) {
  return ["whois", "--json", ip];
}

/**
 * `ctx.quienEs` del receptor: valida la IP, llama a `ejecutar(args)` (que devuelve el stdout o
 * lanza) y lee el nodo. Cualquier fallo es `null` — el juez decide qué significa (al enrolar no
 * consume la ventana; al reconfirmar no revoca).
 * @param {(args:string[]) => string} ejecutar
 */
export function crearQuienEs(ejecutar) {
  if (typeof ejecutar !== "function") throw new TypeError("crearQuienEs: falta el ejecutor");
  return (ip) => {
    const limpia = ipDeTailnet(ip);
    if (limpia === null) return null;
    try { return nodoDeWhois(ejecutar(argumentosDeWhois(limpia))); } catch { return null; }
  };
}

// ── La plantilla del LaunchAgent ─────────────────────────────────────────────────────────

/** Las variables que `instalar` puede llevar al plist: CERRADAS, y sólo para probar contra un descarte. */
export const ENTORNO_DE_PRUEBA = Object.freeze(["FC_DB", "FC_RAIZ", "FC_TABLERO_DIR", "FC_TABLERO_LOG", "PUERTO_TABLERO"]);

const escXml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * El plist, desde la plantilla trackeada, con la ruta de ESTE checkout. Se NIEGA (lanza) ante una
 * ruta que no es absoluta o una variable fuera de la lista: un plist con una ruta relativa
 * arrancaría en el directorio de launchd, y uno con una variable de más es una puerta que nadie pidió.
 * @param {{plantilla:string, raiz:string, path:string, registro:string, entorno?:Record<string,string>}} p
 */
export function plistDeTablero({ plantilla, raiz, path, registro, entorno = {}, etiqueta = ETIQUETA_LAUNCHD } = {}) {
  for (const [nombre, v] of [["raiz", raiz], ["registro", registro]]) {
    if (!presente(v) || !String(v).startsWith("/")) throw new TypeError(`plistDeTablero: ${nombre} tiene que ser una ruta absoluta`);
  }
  if (!presente(path) || /[\n<>]/.test(path)) throw new TypeError("plistDeTablero: PATH inválido");
  for (const marca of ["@@RAIZ@@", "@@PATH@@", "@@REGISTRO@@", "@@ENTORNO@@", "@@ETIQUETA@@"]) {
    if (!String(plantilla ?? "").includes(marca)) throw new TypeError(`plistDeTablero: la plantilla no tiene ${marca}`);
  }
  const extra = Object.entries(entorno).filter(([, v]) => presente(v));
  for (const [k] of extra) if (!ENTORNO_DE_PRUEBA.includes(k)) throw new TypeError(`plistDeTablero: variable no admitida: ${k}`);
  const lineas = extra.map(([k, v]) => `    <key>${escXml(k)}</key><string>${escXml(v)}</string>`).join("\n");
  return plantilla
    .replaceAll("@@ETIQUETA@@", escXml(etiqueta))
    .replaceAll("@@RAIZ@@", escXml(raiz))
    .replaceAll("@@PATH@@", escXml(path))
    .replaceAll("@@REGISTRO@@", escXml(registro))
    .replaceAll("@@ENTORNO@@", lineas);
}

// ── El registro: lo que `estado` cuenta ──────────────────────────────────────────────────

/** Qué motivos del registro son un intento fallido, y de qué clase. CERRADO. */
export const FALLOS_DEL_REGISTRO = Object.freeze({
  codigo: ["codigo-incorrecto", "ventana-cerrada"],
  forastero: ["identidad-ajena", "identidad-ausente", "proxy-sin-nombre", "host-no-local", "origen-foraneo"],
  dispositivo: ["dispositivo-distinto", "nodo-cambio"],
});

/**
 * Cuenta, por clase, las líneas del registro que nombran un motivo de fallo (`… → 403 [motivo]`).
 * Sólo cuenta: el registro ya es leak-safe (método, ruta, código y motivo).
 */
export function fallosEnRegistro(texto) {
  const out = { codigo: 0, forastero: 0, dispositivo: 0 };
  for (const l of String(texto ?? "").split("\n")) {
    const m = /→ \d{3} \[([a-z-]+)\]/.exec(l);
    if (!m) continue;
    for (const [clase, motivos] of Object.entries(FALLOS_DEL_REGISTRO)) if (motivos.includes(m[1])) out[clase] += 1;
  }
  return out;
}

// `ops/tablero.sh` recognises its own receiver by `--tablero` in the command line (`scripts/tablero-siempre.sh` starts `onboarding-formulario.mjs --tablero`).
export const esReceptorDelTablero = (comando) => /(?:^|\s)--tablero(?:\s|$)/.test(comando);

/**
 * The state of one of the two private doors, composed as `ops/tablero.sh` and `ops/hogar.sh` read it: who listens on the port
 * (`escucha`: `si` = our receiver, `no` = nobody, `otro` = another program, `?` = could not ask) and what `estadoDeServe` says of it.
 * `encendida` only when our receiver listens AND the port is published ONLY toward it (`local`) AND no entry allows Funnel; a listener
 * nobody publishes is local and `apagada`; a foreign program, a foreign or unreadable rule, Funnel or a rule with nobody behind it
 * is `desconocida`, because the panel never asserts a private network it cannot see.
 */
export const estadoDeUnaPuerta = (escucha, serve) => {
  if (escucha === "no" && serve.publicado === "no") return "apagada";
  if (escucha === "si" && serve.publicado === "no" && serve.funnel !== "?") return serve.funnel === "si" ? "desconocida" : "apagada";
  if (escucha === "si" && serve.publicado === "si" && serve.local === true && serve.funnel === "no") return "encendida";
  return "desconocida";
};
