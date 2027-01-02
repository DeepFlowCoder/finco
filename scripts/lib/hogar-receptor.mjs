// Transporte de --hogar en el receptor único. Sin imports de red: el receptor
// inyecta createServer. Todo detalle se arma por el despacho existente, en RAM.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { peticionEsLocal } from "./origen-local.mjs";
import { juzgarPermisoHogar } from "./personas-hogar.mjs";
import { claseDeRuta, escribePorLaPuerta, EXCEPCIONES_DE_ORIGEN, RUTA_DE_LLAVE, RUTAS_JSON } from "./rutas-hogar.mjs";
import { crearJuezHogar, leerPersonas } from "./hogar-disco.mjs";
import { instalacionDe, nombreWebDe } from "./instalaciones-hogar.mjs";
import { conNombreWeb, conHogarEnManifiesto, conContratoEnManifiesto } from "./identidad-instalable.mjs";
import { ipDeTailnet, nodoDeWhois, TOPE_WHOIS_MS } from "./tablero-siempre.mjs";
import { leerBytesPrivados } from "./sesiones-disco.mjs";
import { archivoSeguro } from "./version-restaurar.mjs";
import { crearPunto, listarPuntos } from "./restauracion-disco.mjs";
import { hoyLocal } from "./fecha-local.mjs";
import { checkCode, MANIFEST_IN_FOLDER } from "./app-code-manifest.mjs";
import { manejar } from "./app-local/app.mjs";
import { nombreEnEstaPuerta } from "./app-local/hogar-de-tarjetas.mjs";
import { IPHONE_APP, CONTRATO } from "./app-local/contrato-aparatos.mjs";
import { CSP_APP_LOCAL, RUTAS, RUTAS_CSV_ACTIVIDAD, RUTA_DE_ENTRADA_TELEFONO } from "./app-local/contrato.mjs";
import { TOPE_DEL_CUERPO } from "./recepcion-pdf.mjs";
import { TOPE_DE_LA_CAJA } from "./caja-del-libro.mjs";
import { cancelarEjecuciones } from "./verificar-receptor.mjs";
import { paginaEntradaHogar, caraDelHogar } from "./hogar-pantalla.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";
import { hardenServer, FRAME_HEADERS } from "./server-hardening.mjs";
import { marcarUso } from "./volumen-estado.mjs";
import { responderSiCerrado } from "./hogar-cerrado.mjs";

const RAIZ_CODIGO = fileURLToPath(new URL("../../", import.meta.url));
const fallo = (motivo) => Object.assign(new Error(motivo), { motivo });
const git = (args) => execFileSync("git", args, { cwd: RAIZ_CODIGO, encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] }).trim();

// The V3 registry records the captain's install; the code that runs must be that version. In a checkout,
// git proves it (annotated tag, HEAD and a clean tree); in the folder finco.app copies its code to, which
// has no git, the package's code manifest proves the same three facts. No flag or variable of the
// receiver skips either check.
// Returns `{ fuera_del_motor }`: true when the record adopted a package that replaced the installed one without the
// engine, whose signature nobody checked. The manifest proves the code matches that package, not that it is the
// maintainer's, so the gate says so and still lets the door start (refusing would lock out whoever followed an old README).
export function exigirVersionHogar(raizDatos) {
  archivoSeguro(raizDatos, "version-instalada.json");
  let e;
  try { e = JSON.parse(leerBytesPrivados(join(raizDatos, "version-instalada.json"))); }
  catch { throw fallo("hogar-sin-version-aprobada"); }
  const v = e?.actual?.version;
  if (e?.formato !== 1 || e.fase !== "instalada" || !/^v\d+\.\d+(?:\.\d+)?$/.test(v ?? "")
    || !/^[a-f0-9]{40}$/.test(e.actual.commit)) throw fallo("hogar-sin-version-aprobada");
  // A checkout is judged by git even if a manifest shows up in it.
  const fuera = { fuera_del_motor: e.fuera_del_motor === true };
  const manifestPath = join(RAIZ_CODIGO, MANIFEST_IN_FOLDER);
  if (!existsSync(join(RAIZ_CODIGO, ".git")) && existsSync(manifestPath)) {
    let manifestText;
    try { archivoSeguro(RAIZ_CODIGO, MANIFEST_IN_FOLDER); manifestText = readFileSync(manifestPath, "utf8"); } catch { throw fallo("hogar-version-difiere"); }
    if (!checkCode({ codeRoot: RAIZ_CODIGO, manifestText, version: v, commit: e.actual.commit }).ok) throw fallo("hogar-version-difiere");
    return fuera;
  }
  try {
    if (git(["cat-file", "-t", `refs/tags/${v}`]) !== "tag"
      || git(["rev-parse", "HEAD"]) !== e.actual.commit
      || git(["rev-parse", `refs/tags/${v}^{commit}`]) !== e.actual.commit
      || git(["status", "--porcelain", "--untracked-files=all"])) throw fallo("hogar-version-difiere");
  } catch { throw fallo("hogar-version-difiere"); }
  return fuera;
}

// El hogar repite whois en cada petición con sesión: un tope corto negaba con `nodo-desconocido` el
// emparejamiento (sin gastar el código) y cualquier petición. Por eso comparte el tope de tablero-siempre.mjs.
export function quienEsHogar(ip) {
  if (ipDeTailnet(ip) === null) return null;
  try {
    const texto = execFileSync("tailscale", ["whois", "--json", ip], { encoding: "utf8", timeout: TOPE_WHOIS_MS, stdio: ["ignore", "pipe", "ignore"] });
    const j = JSON.parse(texto), nodo = nodoDeWhois(texto);
    return nodo && !j.Node?.Tags?.length ? { ...nodo, login: j.UserProfile?.LoginName } : null;
  } catch { return null; }
}

export function configuracionHogar(args) {
  const admitidas = new Set(["hogar", "puerto", "tailnet-host", "hogar-dir", "db", "store", "raiz", "taxonomia", "local", "reclasificaciones", "sesion", "aplicado", "etiquetas", "bitacora", "estados", "perfiles"]);
  if (Object.keys(args).some((k) => !admitidas.has(k) || args[k] === undefined)) throw fallo("hogar-bandera-incompatible");
  if ((args.db == null) !== (args.store == null)) throw fallo("hogar-db-store-imparejos");
  const raiz = resolve(args.raiz ?? RAIZ_CODIGO);
  // The door's port belongs to the row this installation folder owns: any other port is refused, as before for 8094.
  let instalacion;
  try { instalacion = instalacionDe(raiz); } catch { throw fallo("hogar-lista-de-instalaciones-invalida"); }
  const puerto = Number(args.puerto ?? instalacion.puertoHogar);
  const nombre = args["tailnet-host"];
  if (puerto !== instalacion.puertoHogar || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(nombre ?? "")) throw fallo("hogar-canal-invalido");
  const datos = rutaHogar("data", raiz), local = join(raiz, "data");
  const rutas = { db: args.db ?? join(datos, "base_datos/ledger.sqlite"), sesiones: args.store ?? join(datos, "onboarding/sesiones.jsonl"),
    local: args.local ?? join(datos, "categorizacion-local.json"), store: args.reclasificaciones ?? join(datos, "reclasificaciones.json"),
    sesion: args.sesion ?? join(datos, "categorizacion-grupos.json"), aplicado: args.aplicado ?? join(datos, "categorizacion-aplicado.json"),
    etiquetas: args.etiquetas ?? join(datos, "etiquetas.json"),
    taxonomia: args.taxonomia ?? join(RAIZ_CODIGO, "taxonomy.json"), estados: args.estados ?? join(datos, "estados_cuenta"), perfiles: args.perfiles ?? null,
    actividadAllowlist: rutaHogar("config/oraculo-cuentas.json", raiz) };
  // El punto diario debe cubrir exactamente los recursos que luego escribe la app.
  const restaurables = { db: "base_datos/ledger.sqlite", sesiones: "onboarding/sesiones.jsonl", local: "categorizacion-local.json", store: "reclasificaciones.json", sesion: "categorizacion-grupos.json", aplicado: "categorizacion-aplicado.json", etiquetas: "etiquetas.json" };
  if (Object.entries(restaurables).some(([k, v]) => resolve(rutas[k]) !== join(datos, v))) throw fallo("hogar-rutas-fuera-del-punto");
  return { puerto, instalacion, nombre, raiz, datos, local, rutas, dir: args["hogar-dir"] ?? join(local, "hogar"), bitacora: args.bitacora };
}

const JSON_UTF8 = "application/json; charset=utf-8";
const LLAVE_EN_CABECERA = /^Bearer ([A-Za-z0-9_-]{20,64})$/;

/**
 * El cuerpo de una petición según su tipo: un formulario siempre; JSON sólo en las rutas del atajo (`RUTAS_JSON`).
 * Cualquier otro tipo con cuerpo es 415, y un JSON que no es un objeto, 400. `formato` viaja al manejador:
 * la excepción de Origin del atajo sólo vale con `json`.
 */
export function leerCuerpoHogar({ metodo, ruta, tipo, crudo }) {
  const json = /^application\/json(?:;|$)/i.test(tipo ?? "");
  if (json && RUTAS_JSON.includes(`${metodo} ${ruta}`)) {
    if (!crudo) return { ok: true, cuerpo: {}, formato: "json" };
    let v;
    try { v = JSON.parse(crudo); } catch { return { ok: false, codigo: 400 }; }
    return v && typeof v === "object" && !Array.isArray(v) ? { ok: true, cuerpo: v, formato: "json" } : { ok: false, codigo: 400 };
  }
  if (crudo && !/^application\/x-www-form-urlencoded(?:;|$)/i.test(tipo ?? "")) return { ok: false, codigo: 415 };
  return { ok: true, cuerpo: Object.fromEntries(new URLSearchParams(crudo)), formato: "form" };
}

const MAX_VISITAS_CFO = 20;
const LIMITE_CSV = 3 * 1024 * 1024 + 65536;
const copiaPdf = (metodo, ruta) => metodo === "POST" && ruta === RUTAS.estadosRecibirGuardar;
// A shared book's message box: its line and at most one receipt photo or PDF, as one multipart form.
const cajaDelLibro = (metodo, ruta) => metodo === "POST" && ruta === RUTAS.libroAnotar;

export function crearManejadorHogar({ config, apagar, despachar = manejar, quienEs = quienEsHogar, version = exigirVersionHogar, reloj = () => new Date() }) {
  const juez = crearJuezHogar({ dir: config.dir, quienEs, reloj, cookie: config.instalacion.cookie });
  // One chat state per browser session of the phone, in memory only, so a person's question and answer are never shown to another
  // session. The map is bounded: the oldest session loses its state first (its thread dies by its own hour as well).
  const visitasCfo = new Map();
  // Only whoever administers asks, and a session that is waiting for the model is never evicted: an idle one goes first.
  const visitaCfo = (clave, rol) => {
    if (rol !== "capitan") return {};
    if (!visitasCfo.has(clave) && visitasCfo.size >= MAX_VISITAS_CFO) {
      const libre = [...visitasCfo].find(([, v]) => !v.pending)?.[0];
      if (libre === undefined) return {};
      visitasCfo.delete(libre);
    }
    if (!visitasCfo.has(clave)) visitasCfo.set(clave, {});
    return visitasCfo.get(clave);
  };
  // Antes de CUALQUIER escritura del hogar: versión aprobada y, para quien no administra, el punto diario de restauración.
  const prepararEscritura = async (permiso) => {
    version(config.local);
    if (permiso.persona.rol !== "capitan") {
      const hoy = hoyLocal(reloj());
      if (!listarPuntos({ raizDatos: config.datos }).some((p) => p.ok && p.motivo === "diario" && hoyLocal(new Date(p.creado_en)) === hoy)) {
        await crearPunto({ raizDatos: config.datos, motivo: "diario", ahora: reloj() });
      }
    }
  };
  return async ({ metodo, ruta, consulta = {}, cuerpo = {}, archivos = null, cabeceras = {}, remoto, formato = "form", soloJuicio = false }) => {
    // Every dispatch takes «hoy» and «ahora» from the door's clock, the one its session judge reads, and never from the
    // process clock: one «hoy» per request (receipt 0309), so a door built on a fixed clock draws that day's pages.
    const ahora = reloj();
    const relojDelPedido = { hoy: hoyLocal(ahora), ahora };
    // El atajo habla JSON y lleva su credencial en `Authorization`: sus negativas también son JSON.
    const clave = `${metodo} ${ruta}`;
    const presentaLlave = cabeceras.authorization !== undefined;
    const negar = (motivo, codigo = 403) => (formato === "json" || presentaLlave
      ? { codigo, tipo: JSON_UTF8, cuerpo: JSON.stringify({ estado: "negado", motivo }), motivo }
      : { codigo, cuerpo: paginaEntradaHogar(motivo), motivo });
    // Las marcas sólo se aceptan desde el proxy loopback y su Host FIJO. Un
    // proceso malicioso del mismo usuario está fuera de este modelo (H3).
    if (!["127.0.0.1", "::ffff:127.0.0.1"].includes(remoto)) return negar("proxy-no-local");
    const host = `${config.nombre}:${config.puerto}`;
    if (cabeceras.host?.toLowerCase() !== host.toLowerCase()) return negar("host-no-local");
    const origen = peticionEsLocal({ host: cabeceras.host, origin: cabeceras.origin }, { puerto: config.puerto,
      nombresPermitidos: [{ esquema: "http", nombre: config.nombre, puerto: config.puerto }] });
    // La EXCEPCIÓN DE ORIGEN del atajo: sin cabecera, JSON y su credencial (`rutas-hogar.mjs`). Con un `Origin` ajeno no hay excepción.
    const excepcion = EXCEPCIONES_DE_ORIGEN[clave];
    const sinOrigenAdmitido = cabeceras.origin === undefined && formato === "json" && (excepcion === "con-codigo" || (excepcion === "con-llave" && presentaLlave));
    if (!origen.ok || (metodo === "POST" && cabeceras.origin !== `http://${host}` && !sinOrigenAdmitido)) return negar("origen-foraneo");
    // LA LLAVE ABRE UNA SOLA RUTA: en cualquier otra se niega antes de juzgar identidad o sesión.
    if (presentaLlave && clave !== RUTA_DE_LLAVE) return negar("llave-fuera-de-ruta");
    if ((presentaLlave || clave === `POST /atajo/emparejar`) && formato !== "json") return negar("formato-no-admitido", 415);
    let permiso, personas;
    try { personas = leerPersonas(config.dir); permiso = juzgarPermisoHogar({ login: cabeceras["tailscale-user-login"], metodo, ruta, cuerpo }, personas); }
    catch { return negar("lista-personas-invalida"); }
    if (!permiso.ok) return negar(permiso.motivo);
    if (permiso.sesion === "enrolar" && metodo === "GET") return { codigo: 200, cuerpo: paginaEntradaHogar(null, consulta.codigo) };
    // El atajo «Gasto»: ni cookie ni sesión de navegador. Cada petición resuelve el nodo de SU iPhone y exige que sea
    // de la persona autenticada; la llave se juzga dentro del acto, bajo el candado de sus archivos.
    if (permiso.sesion === "emparejar-atajo" || (clave === RUTA_DE_LLAVE && presentaLlave)) {
      const resolver = (ip) => { const n = quienEs(ip); return n?.login === permiso.persona.login ? n : null; };
      const atajo = { dir: config.dir, persona: permiso.persona.persona, ip: cabeceras["x-forwarded-for"], quienEs: resolver, ahora: reloj() };
      if (permiso.sesion === "emparejar-atajo") return despachar({ metodo, ruta, consulta, cuerpo, ctx: { rutas: config.rutas, raiz: config.raiz, atajo, via: "hogar", ...relojDelPedido } });
      const llave = LLAVE_EN_CABECERA.exec(cabeceras.authorization)?.[1];
      if (!llave) return negar("llave-invalida");
      try { await prepararEscritura(permiso); } catch (e) { return negar(e.codigo === "escritura-en-curso" ? e.codigo : "hogar-escritura-no-preparada", 409); }
      // La copia es asíncrona: una degradación a lectura durante ella manda antes de entrar al acto.
      const vigente = juzgarPermisoHogar({ login: cabeceras["tailscale-user-login"], metodo, ruta, cuerpo }, leerPersonas(config.dir));
      if (!vigente.ok) return negar(vigente.motivo);
      return despachar({ metodo, ruta, consulta, cuerpo, ctx: { rutas: config.rutas, raiz: config.raiz, bitacora: config.bitacora, via: "hogar", ...relojDelPedido,
        atajo: { ...atajo, llave, ahora: reloj() } } });
    }
    let s;
    try { s = juez({ persona: permiso.persona, cabeceras, codigo: cuerpo.codigo, entrar: permiso.sesion === "enrolar", salir: permiso.sesion === "salir" }); }
    catch { return negar("sesiones-no-disponibles"); }
    if (!s.ok) return negar(s.motivo);
    marcarUso(config.raiz);
    if (s.cookie) return { codigo: 303, cuerpo: "", cabeceras: { "set-cookie": s.cookie, location: permiso.sesion === "salir" ? "/entrar" : RUTA_DE_ENTRADA_TELEFONO } };
    // `soloJuicio`: el servidor pide la identidad ANTES de leer un cuerpo grande; null = puede subir.
    if (soloJuicio) return null;
    if (ruta === "/favicon.ico") return { codigo: 204, cuerpo: "" };
    if (escribePorLaPuerta(metodo, ruta, permiso.clase)) {
      try {
        await prepararEscritura(permiso);
      } catch (e) { return negar(e.codigo === "escritura-en-curso" ? e.codigo : "hogar-escritura-no-preparada", 409); }
      // La copia es asíncrona: una revocación/degradación durante ella también
      // manda antes de entrar al acto. No se conserva un permiso en RAM.
      const vigente = juzgarPermisoHogar({ login: cabeceras["tailscale-user-login"], metodo, ruta, cuerpo }, leerPersonas(config.dir));
      if (!vigente.ok) return negar(vigente.motivo);
      const sesionVigente = juez({ persona: vigente.persona, cabeceras });
      if (!sesionVigente.ok) return negar(sesionVigente.motivo);
    }
    // Conectar el atajo desde el iPhone ata la ventana al nodo de ESTA sesión: el juez ya forzó el whois y comprobó que esta IP es ese nodo.
    const conectar = clave === `POST ${RUTAS.atajoConectar}`
      ? { nodo: { dir: config.dir, persona: permiso.persona.persona, nodo_id: s.nodo_id, ahora: reloj() }, puerta: `http://${host}` } : {};
    const r = await despachar({ metodo, ruta, consulta, cuerpo, archivos, ctx: { rutas: config.rutas, raiz: config.raiz, bitacora: config.bitacora,
      quien: `${permiso.persona.persona}:d-${s.id}`, via: "hogar", apagar, ...relojDelPedido, ...conectar,
      cfoVisit: visitaCfo(`${permiso.persona.persona}:${s.id}`, permiso.persona.rol) } });
    // P3 (H13): la página se compone con quien mira y con el MISMO juez de esta petición (la lista
    // vigente que acaba de autorizarla): un botón se ve sólo si el servidor lo dejaría pasar.
    // The household's own name appears only after the door authorized the request: the entry and refusal pages stay generic.
    const nombreWeb = nombreWebDe(config.instalacion);
    // The manifest the app's session check reads also carries the name the door's pages say for this household.
    if (typeof r?.cuerpo !== "string" || !String(r.tipo ?? "text/html").startsWith("text/html")) {
      const contrato = { campo: IPHONE_APP.contractField, campoMinimo: IPHONE_APP.oldestField, numero: CONTRATO.numero, minimo: CONTRATO.minimo };
      return conNombreWeb(conContratoEnManifiesto(conHogarEnManifiesto(r, IPHONE_APP.householdField, nombreEnEstaPuerta({ raiz: config.raiz }, personas)), contrato), nombreWeb);
    }
    const login = cabeceras["tailscale-user-login"];
    const clase = (m, ru, c) => ({ ok: juzgarPermisoHogar({ login, metodo: m, ruta: ru, cuerpo: c }, personas).ok, clase: claseDeRuta(m, ru, c) });
    return conNombreWeb({ ...r, cuerpo: caraDelHogar(r.cuerpo, { persona: permiso.persona, clase }) }, nombreWeb);
  };
}

export async function iniciarHogar({ args, crearServidor }) {
  const config = configuracionHogar(args);
  // Arranca sólo sobre una versión instalada por el capitán. Las pruebas ponen
  // git falso primero en PATH, nunca crean tags en el clon compartido.
  if (exigirVersionHogar(config.local)?.fuera_del_motor) console.log("hogar: version-fuera-del-motor (su firma no se comprobó)");
  if (!leerPersonas(config.dir).length) throw fallo("hogar-sin-personas");
  let cerrar;
  const terminado = new Promise((r) => { cerrar = r; });
  const apagar = () => { cancelarEjecuciones(); servidor.close(() => cerrar(0)); servidor.closeAllConnections(); };
  const manejarHogar = crearManejadorHogar({ config, apagar });
  const servidor = crearServidor((req, res) => {
    const ruta = (req.url ?? "/").split("?")[0];
    // The volume may close after this door started open: every request asks again, before it reads or writes anything.
    if (responderSiCerrado(config.raiz, res, "hogar", { "x-content-type-options": "nosniff" }, () => console.log("hogar: 503 [cerrado]"))) { req.resume(); return; }
    const responder = (respuesta) => {
      const r = respuesta;
      // Nunca se refleja una ruta/cabecera/cuerpo del solicitante en el registro.
      console.log(`hogar: ${r.codigo} [${r.motivo ?? "respuesta"}]`);
      res.writeHead(r.codigo, { "content-type": r.tipo ?? "text/html; charset=utf-8", "cache-control": "no-store",
        "referrer-policy": "same-origin", "x-content-type-options": "nosniff", "content-security-policy": CSP_APP_LOCAL, ...r.cabeceras, ...FRAME_HEADERS });
      res.end(r.cuerpo);
      if (r.despues) res.once("finish", r.despues);
    };
    const trozos = [];
    let bytes = 0;
    // Multipart and its larger caps exist ONLY to receive a statement PDF and the shared book's box with its receipt; the
    // other routes read 65,536 bytes (3 MB plus 64 KiB the activity CSV's) and answer 415 to what is not a form.
    const esRecepcion = copiaPdf(req.method, ruta), esCaja = cajaDelLibro(req.method, ruta), esMultipart = esRecepcion || esCaja;
    // Host, identity and role are judged before the first body byte of every route that takes a large body.
    const esCuerpoGrande = esMultipart || (req.method === "POST" && RUTAS_CSV_ACTIVIDAD.includes(ruta));
    let limite = 65536;
    let negada = false;
    req.on("data", (t) => { bytes += t.length; if (bytes > limite) req.destroy(); else trozos.push(t); });
    // El techo grande sólo se abre a quien el juicio de identidad ya dejó pasar: sin esto, cualquier nodo
    // de la red cargaba hasta TOPE_DEL_CUERPO en memoria antes de su 403. Mientras tanto no se lee nada.
    // Un cuerpo vacío emite 'end' aun en pausa: por eso 'end' espera este juicio y sólo responde uno.
    let juicioPrevio = Promise.resolve();
    if (esCuerpoGrande) {
      req.pause();
      juicioPrevio = Promise.resolve(manejarHogar({ metodo: req.method, ruta, cabeceras: req.headers, remoto: req.socket.remoteAddress, soloJuicio: true }))
        .catch(() => ({ codigo: 500, motivo: "fallo-interno", cuerpo: "No se pudo completar. Vuelve a intentarlo." }))
        .then((r) => {
          if (r === null) { limite = esRecepcion ? TOPE_DEL_CUERPO : esCaja ? TOPE_DE_LA_CAJA : LIMITE_CSV; req.resume(); return; }
          negada = true;
          // Se drena hasta el techo de 65,536 bytes en vez de destruir el socket: cerrar con el cuerpo sin leer
          // manda un RST y el cliente pierde el 403 (ECONNRESET intermitente bajo carga).
          responder(r); req.resume();
        });
    }
    req.on("end", async () => {
      await juicioPrevio;
      if (negada) return;
      const pedido = (cuerpo, archivos, formato) => Promise.resolve(manejarHogar({ metodo: req.method, ruta, consulta: Object.fromEntries(new URLSearchParams((req.url ?? "").split("?")[1])),
        cuerpo, archivos, formato, cabeceras: req.headers, remoto: req.socket.remoteAddress }))
        .then(responder, () => responder({ codigo: 500, motivo: "fallo-interno", cuerpo: "No se pudo completar. Vuelve a intentarlo." }));
      if (esMultipart) {
        const tipo = req.headers["content-type"] ?? "";
        if (!/^multipart\/form-data\s*;/i.test(tipo)) return responder({ codigo: 415, cuerpo: "Sólo formularios" });
        return pedido({}, { tipo, cuerpo: Buffer.concat(trozos), excedido: false });
      }
      const crudo = Buffer.concat(trozos).toString("utf8");
      const c = leerCuerpoHogar({ metodo: req.method, ruta, tipo: req.headers["content-type"], crudo });
      if (!c.ok) return responder({ codigo: c.codigo, cuerpo: c.codigo === 415 ? "Sólo formularios" : "JSON inválido" });
      return pedido(c.cuerpo, null, c.formato);
    });
  });
  hardenServer(servidor);
  servidor.on("error", () => cerrar(1));
  for (const s of ["SIGTERM", "SIGINT"]) process.once(s, apagar);
  servidor.listen(config.puerto, "127.0.0.1", () => console.log("hogar: receptor encendido; sin reloj de proceso"));
  return terminado;
}
