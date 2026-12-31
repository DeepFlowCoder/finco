// The local app's side of the receiver: the checks `--app` makes before the port opens, and the transport
// that reads a request's body and hands it to the app. It writes terminal lines, so it lives outside
// `app-local/`, whose modules print nothing.
import { statSync, lstatSync } from "node:fs";
import { dirname, join } from "node:path";
import { manejar as manejarAppLocal } from "./app-local/app.mjs";
import { RUTAS as RUTAS_APP, RUTAS_CSV_ACTIVIDAD } from "./app-local/contrato.mjs";
import { TOPE_DEL_CUERPO as TOPE_RECEPCION_PDF } from "./recepcion-pdf.mjs";
import { TOPE_DE_LA_CAJA } from "./caja-del-libro.mjs";
import { leerInsumos as leerInsumosAppLocal } from "./app-local/insumos.mjs";
// «¿Quién eres?» en la Mac (recibo 0396): la lista de P1, un juez PURO y su pantalla.
import { juzgarQuienMac, eleccionesDeLaMac, quienDeLaMac, MOTIVOS_DE_QUIEN } from "./app-local/quien-mac.mjs";
import { paginaQuienEres, caraEnLaMac } from "./app-local/pantallas/quien.mjs";
import { leerPersonas } from "./hogar-disco.mjs";
import { hoyLocal } from "./fecha-local.mjs";

export function exigirLaAppLocal({ ARCHIVO_ENTRADA, RUTAS_APP_LOCAL }) {
  const negar = (motivo, glosa) => {
    console.error(`onboarding-formulario: RECHAZADO — [${motivo}] ${glosa}`);
    process.exit(2);
  };
  if (!ARCHIVO_ENTRADA) negar("app-sin-entrada", "--app pide --entrada <archivo> (lo pasa `sh ops/app.sh abrir`): sin ella nadie podría entrar.");
  let dir;
  try { dir = statSync(dirname(ARCHIVO_ENTRADA)); } catch { negar("entrada-sin-directorio", "el directorio de --entrada no existe."); }
  if (!dir.isDirectory()) negar("entrada-sin-directorio", "el directorio de --entrada no es un directorio.");
  if (typeof process.getuid === "function" && dir.uid !== process.getuid()) negar("entrada-directorio-ajeno", "el directorio de --entrada no es tuyo.");
  if ((dir.mode & 0o077) !== 0) negar("entrada-directorio-abierto", "el directorio de --entrada tiene que ser 0700: otro usuario podría leer la entrada.");
  try {
    if (lstatSync(ARCHIVO_ENTRADA).isSymbolicLink()) negar("entrada-es-enlace", "--entrada es un enlace simbólico: no se escribe a través de uno.");
  } catch { /* no existe: es lo esperado */ }
  const li = leerInsumosAppLocal(RUTAS_APP_LOCAL, { hoy: hoyLocal() });
  if (!li.ok) negar(li.motivo, `no se pueden leer los insumos de la app${li.errores ? `: [${li.errores.join(", ")}]` : ""}.`);
  // Leak-safe: un CONTEO, ni una descripción ni un importe.
  console.log(`onboarding-formulario: app local OK — ${li.insumos.ledger.texto.length} movimiento(s) en el ledger · ${li.insumos.reglasLocales.length} regla(s) local(es).`);
}

export function crearDespachoAppLocal({
  args, SESIONES, CABECERAS_APP_LOCAL, RUTAS_APP_LOCAL, RAIZ_COBERTURA_APP, ADELANTO_APP, CUERPO_MAX,
  apagar, responder, rechazarEnLaPuerta, falloDelReceptor,
}) {
  // La lista de personas de P1, la MISMA de --hogar; con `--raiz` de descarte, la de descarte.
  const DIR_PERSONAS_MAC = join(RAIZ_COBERTURA_APP, "data", "hogar");

  /**
   * EL DESPACHO de la app local: SÓLO transporte. Lee el cuerpo (sólo formularios: no hay API JSON,
   * D2), se lo pasa a `manejar` (`lib/app-local/app.mjs`, sin red) y escribe lo que devuelva. A la
   * terminal va `método ruta → código`: ni el cuerpo de la petición ni el de la respuesta, que llevan
   * los valores del capitán.
   */
  function despacharAppLocal(req, res, ruta, consulta, sesion) {
    const trozos = [];
    // I4 (receipt 0392): the statement PDF and the shared book's box (its line and one receipt) are the ONLY multipart routes,
    // each with its own cap. Past the cap no byte is kept; it drains up to 4× so it can ANSWER that it was too big, and past that it cuts.
    const esRecepcion = req.method === "POST" && [RUTAS_APP.estadosRecibirGuardar, RUTAS_APP.libroAnotar].includes(ruta);
    const limite = ruta === RUTAS_APP.libroAnotar ? TOPE_DE_LA_CAJA : esRecepcion ? TOPE_RECEPCION_PDF
      : RUTAS_CSV_ACTIVIDAD.includes(ruta) ? 3 * 1024 * 1024 + CUERPO_MAX : CUERPO_MAX;
    let bytes = 0;
    let excedido = false;
    req.on("data", (t) => {
      bytes += t.length;
      if (bytes > limite) {
        excedido = true;
        if (!esRecepcion || bytes > 4 * limite) req.destroy();
        return;
      }
      trozos.push(t);
    });
    req.on("end", () => {
      const tipo = req.headers["content-type"] || "";
      if (esRecepcion) {
        if (!/^multipart\/form-data\s*;/i.test(tipo)) {
          console.error(`  ✗ ${req.method} ${ruta} → 415 [solo-formularios]`);
          return responder(res, 415, "<!doctype html><meta charset=utf-8><title>415</title><h1>Sólo formularios</h1><p>Esta app no tiene API: se usa desde su pantalla.</p>",
            "text/html; charset=utf-8", CABECERAS_APP_LOCAL);
        }
        return entregarAppLocal(res, req.method, ruta, consulta, {}, { tipo, cuerpo: excedido ? null : Buffer.concat(trozos), excedido }, sesion);
      }
      const crudo = Buffer.concat(trozos).toString("utf8");
      const esFormulario = /^application\/x-www-form-urlencoded/i.test(tipo);
      if (crudo.trim() !== "" && !esFormulario) {
        console.error(`  ✗ ${req.method} ${ruta} → 415 [solo-formularios]`);
        return responder(res, 415, "<!doctype html><meta charset=utf-8><title>415</title><h1>Sólo formularios</h1><p>Esta app no tiene API: se usa desde su pantalla.</p>",
          "text/html; charset=utf-8", CABECERAS_APP_LOCAL);
      }
      const cuerpo = esFormulario ? Object.fromEntries(new URLSearchParams(crudo)) : {};
      return entregarAppLocal(res, req.method, ruta, consulta, cuerpo, null, sesion);
    });
  }

  /**
   * Le pasa la petición ya leída a la app y escribe lo que devuelva. `archivos` sólo existe en la
   * recepción de PDF y en la caja del libro compartido (`{tipo, cuerpo, excedido}`); su contenido jamás llega a la terminal.
   */
  function entregarAppLocal(res, metodo, ruta, consulta, cuerpo, archivos, sesion) {
    const visit = SESIONES.get(sesion);
    if (!visit) return rechazarEnLaPuerta(res, metodo, ruta, "sin-sesion");
    // «¿QUIÉN ERES?» (recibo 0396), ANTES de leer el libro: la lista se relee en cada petición y la
    // persona sale de la SESIÓN, jamás del formulario del acto. Ilegible ⇒ `null` (sólo el capitán).
    let personas;
    try { personas = leerPersonas(DIR_PERSONAS_MAC); } catch { personas = null; }
    const elecciones = eleccionesDeLaMac(personas);
    const q = juzgarQuienMac({ metodo, ruta, consulta, cuerpo, elegida: visit.person }, elecciones);
    if (q.accion === "preguntar") {
      console.log(`  · ${metodo} ${ruta} → 200 (¿quién eres?)`);
      return responder(res, 200, paginaQuienEres({ elecciones, destino: q.destino, motivo: q.aviso }), "text/html; charset=utf-8", CABECERAS_APP_LOCAL);
    }
    if (q.accion === "elegir" || q.accion === "redirigir") {
      if (q.accion === "elegir" && visit.person !== q.persona.persona) SESIONES.set(sesion, { person: q.persona.persona, cfo: {} });
      // A la terminal, el MOTIVO: jamás el nombre de quien eligió.
      console.log(`  · ${metodo} ${ruta} → 303 (${q.accion === "elegir" ? "persona elegida" : "falta elegir"})`);
      return responder(res, 303, "", "text/html; charset=utf-8", { ...CABECERAS_APP_LOCAL, location: q.location });
    }
    if (q.accion === "negar") {
      console.error(`  ✗ ${metodo} ${ruta} → ${q.codigo} [${q.motivo}]`);
      return responder(res, q.codigo, `<!doctype html><meta charset=utf-8><title>${q.codigo}</title><h1>No desde esta persona</h1>`
        + `<p>${MOTIVOS_DE_QUIEN[q.motivo]} (<code>${q.motivo}</code>). <a href="/quien">¿Quién eres?</a></p>`, "text/html; charset=utf-8", CABECERAS_APP_LOCAL);
    }
    const persona = q.persona;
    // Un acto que escribe por un CLI HIJO (P6, «ya lo pagué») devuelve una PROMESA: el hijo corre
    // con su techo (`correr`) sin bloquear el receptor. Los demás devuelven el resultado ya hecho.
    let r;
    try {
      r = manejarAppLocal({
        metodo, ruta, consulta, cuerpo, archivos,
        ctx: { rutas: RUTAS_APP_LOCAL, cfoVisit: visit.cfo, bitacora: args.bitacora, raiz: RAIZ_COBERTURA_APP, adelanto: ADELANTO_APP, apagar: (motivo) => apagar(motivo, 0), agentes: { via: "app-local", carpeta: RAIZ_COBERTURA_APP }, disco: {},
          ...(persona ? { quien: quienDeLaMac(persona), persona: { persona: persona.persona, nombre: persona.nombre, rol: persona.rol } } : {}) },
      });
    } catch (e) {
      return falloDelReceptor(res, e);
    }
    Promise.resolve(r).then((x) => {
      console.log(`  · ${metodo} ${ruta} → ${x.codigo}`);
      // A 303 carries the next GET location, including after a chat submission.
      // Con persona elegida, la página gana su cara: el capitán su nombre, la pareja además sin los
      // botones que el servidor le negaría (el 403 de arriba sigue siendo la cerradura).
      const html = persona && typeof x.cuerpo === "string" && String(x.tipo ?? "text/html").startsWith("text/html");
      responder(res, x.codigo, html ? caraEnLaMac(x.cuerpo, persona) : x.cuerpo, x.tipo, { ...CABECERAS_APP_LOCAL, ...(x.cabeceras || {}) });
      if (typeof x.despues === "function") res.on("finish", x.despues);
    }, (e) => falloDelReceptor(res, e));
    return undefined;
  }
  return { despacharAppLocal };
}
