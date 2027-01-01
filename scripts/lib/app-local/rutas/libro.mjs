// «Tus tarjetas» of a household of kind «Libro compartido»: its cards, its sheets «Saldos», «Resumen del mes» and «Hechas»,
// and its message box, on the phone and in the Mac window alike. Every request reads the book once through its action
// (`acciones/libro.mjs`) and composes from that snapshot (`libro-tarjetas.mjs`); every act is the book's own simulate-then-save
// through the same action, so the household's lock, the list of people and the judge decide, never this file. This household
// has no CFO and no finance pages: their routes answer a refusal or lead to the cards here, and no envelope is spent.
import { RUTAS } from "../contrato.mjs";
import { leerElLibro, simularActo, guardarActo as guardarEnElLibro, leerLaCaja } from "../../acciones/libro.mjs";
import { tarjetasDelLibro, saldosDelLibro, resumenDelMes, hechasDelLibro, actoDeCampos, confirmacionDe, correccionSinRecibo, vistosDe, idDeVisto, genteDelLibro, fondoDelLibro, quienSoy, dinero } from "../libro-tarjetas.mjs";
import { leerLineaDelLibro, destinoEnElServidor, centavosDeMonto } from "../libro-linea.mjs";
import { personasDelHogar, nombreEnEstaPuerta, rolDePeticion, personaDePeticion, hechasDelHogar, anotarResuelta } from "../hogar-de-tarjetas.mjs";
import { HTML, base, dibujar, glosa, codigoDe } from "./comun.mjs";
import { verTusDatos } from "./registro.mjs";
import { conBarraDelLibro } from "../pantallas/marco.mjs";

const TIPO_LIBRO = "libro-compartido";
/** The routes this household does not have: the CFO's, and the box and drafts of a household of kind «finanzas». */
const SIN_CFO = new Set([`GET ${RUTAS.cfo}`, `POST ${RUTAS.cfoModel}`, `POST ${RUTAS.semanaPreguntar}`, `POST ${RUTAS.tarjetasMensaje}`,
  `POST ${RUTAS.tarjetasPreparadoAbrir}`, `POST ${RUTAS.tarjetasPreparadoDescartar}`]);
/**
 * The household's own routes, which both kinds keep: its people and phones («Aparatos»), «Tus hogares», its version notes,
 * «Ocultar montos», the cards' script and the app's icons. Every other route of the app is a finance page or act, the «Gasto»
 * shortcut's pairing included: what the shortcut notes goes to `/anotar/linea`, which a book refuses.
 */
const DEL_HOGAR = Object.freeze([RUTAS.novedades, RUTAS.montos, RUTAS.tarjetasJs, RUTAS.manifiesto, RUTAS.icono32, RUTAS.icono180, RUTAS.icono192, RUTAS.icono512]);
const esDelHogar = (ruta) => ruta !== RUTAS.aparatosEmparejarAtajo
  && (DEL_HOGAR.includes(ruta) || [RUTAS.aparatos, RUTAS.hogares].some((r) => ruta === r || ruta.startsWith(`${r}/`)));

// Each refusal of the book, in the person's words, beside the class-level words of `GLOSAS_DEL_DESPACHO` (`comun.mjs`).
const GLOSAS = Object.freeze({
  "rol-sin-permiso": "tu papel en este hogar sólo deja ver; no se guardó nada",
  "sin-acceso": "tu cuenta no está en la lista de este hogar; no se guardó nada",
  "campos-invalidos": "falta qué fue, o es demasiado largo; no se guardó nada",
  "monto-invalido": "ese monto no sirve: escribe pesos y, si hace falta, centavos",
  "pagador-invalido": "quien pagó ya no es una persona activa del libro",
  "prueba-reservada": "esa prueba no se puede usar aquí",
  "prueba-invalida": "esa prueba no se puede usar aquí",
  "recibo-invalido": "el recibo debe ser una foto JPG o PNG, o un PDF, de hasta 10 MB",
  "recibo-muy-grande": "el recibo pasa de 10 MB; no se guardó nada",
  "reparto-invalido": "alguien del reparto ya no está activo en el libro; no se guardó nada",
  "gasto-desconocido": "ese gasto ya no está en el libro",
  "pago-desconocido": "ese pago ya no está en el libro",
  "plantilla-desconocida": "ese gasto que se repite ya no está activo",
  "estado-no-permite": "ese gasto o pago ya cambió; tus tarjetas ya muestran cómo está",
  "solo-autor-o-administra": "sólo quien lo anotó, o quien administra, puede hacerlo",
  "personas-invalidas": "un pago va entre dos personas activas distintas del libro",
  "solo-quien-paga": "sólo quien pagó, o quien administra, dice ese pago",
  "solo-quien-recibe": "sólo quien recibe el pago puede decir si lo ve",
  "solo-administra": "sólo quien administra puede hacerlo",
  "solo-desde-la-mac": "eso se hace en la Mac",
  "acto-desconocido": "la app no reconoce ese botón; vuelve a tus tarjetas",
  "libro-sin-iniciar": "el libro de este hogar todavía no se inicia en la Mac",
  "ledger-ausente": "no se encontró el libro de este hogar",
  "lista-personas-invalida": "la lista de personas del hogar no se pudo leer; no se cambió nada",
  "hogar-migrado": "el libro de este hogar no está donde se espera; ábrelo desde la Mac",
  "volumen-no-apto": "el libro de este hogar no está donde se espera; ábrelo desde la Mac",
  "hogar-fuera-de-raiz": "el libro de este hogar no está donde se espera; ábrelo desde la Mac",
  "recibos-por-verificar": "un guardado anterior quedó a medias; ábrelo en la Mac para revisarlo",
  "recuperacion-sin-registro": "un guardado anterior quedó a medias; ábrelo en la Mac para revisarlo",
  "diario-no-escrito": "no se pudo apuntar que lo revisaste; vuelve a intentarlo",
  "falta-el-recibo": "elige la foto o el PDF del recibo; no se guardó nada",
});
const CLASES = Object.freeze({ "simulacion-caducada": "simulacion-caducada", "escritura-en-curso": "escritura-en-curso", "tipo-de-hogar-ilegible": "tipo-de-hogar-ilegible",
  "hogar-sin-libro": "hogar-sin-libro", "libro-sin-cfo": "libro-sin-cfo", "libro-sin-finanzas": "libro-sin-finanzas", "caja-ilegible": "caja-ilegible", "recibo-muy-grande": "caja-ilegible" });
const huecoDe = (motivo) => ({ clase: CLASES[motivo] ?? "libro-rechazo", glosa: GLOSAS[motivo] ?? glosa(motivo) });

const ACUSES = Object.freeze({
  "gasto-anotar": "Anotado: ya cuenta en los saldos.", "gasto-dudar": "Lo pusiste en duda: no cuenta hasta que se aclare.",
  "gasto-aclarar": "Aclarado: vuelve a contar.", "gasto-retirar": "Retirado: el libro lo muestra y ya no cuenta.",
  "pago-anotar": "Anotaste tu pago: cuenta ya, y quien lo recibe puede decir si no lo ve.", "pago-recibido": "Anotaste que te pagó: ya cuenta.",
  "pago-confirmar": "Confirmado: el pago cuenta.", "pago-no-lo-ve": "Dijiste que no lo ves: dejó de contar.",
  "pago-corregir": "Lo volviste a decir: cuenta otra vez.", "pago-retirar": "Retiraste el pago: ya no cuenta.",
  "pago-dudar": "Lo pusiste en duda: no cuenta hasta que se aclare.", "pago-aclarar": "Aclarado: el pago vuelve a contar.",
  "pago-por-otro": "Anotado: el pago ya cuenta.", "gasto-recibo": "Recibo guardado: el gasto cuenta con su recibo.",
  "fondo-puse": "Anotado: lo que pusiste en el fondo ya cuenta.", "fondo-devolvio": "Anotado: lo que devolvió el fondo ya cuenta, y quien lo recibió puede decir si no lo ve.",
  visto: "Listo: ya no vuelve a tus tarjetas.",
});

const actorDe = (ctx) => ({ persona: personaDePeticion(ctx), via: "app" });
const entero = (v) => (typeof v === "string" && /^\d{1,4}$/.test(v) ? Number(v) : null);
const redirigir = (destino) => ({ codigo: 303, tipo: HTML, cuerpo: "", cabeceras: { location: destino } });
const conN = (ruta, q) => { const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v != null && v !== "")).toString(); return p ? `${ruta}?${p}` : ruta; };

const leer = (ctx) => leerElLibro(ctx.raiz, actorDe(ctx));
const guardar = (c, ctx, acto, token) => guardarEnElLibro(c, actorDe(ctx), acto, token, (ctx.ahora instanceof Date ? ctx.ahora : new Date()).toISOString());

/** The page, from one reading: the cards (one at a time or as a list) or one of the three sheets, with the box for whoever writes. */
function paginaDelLibro(ctx, hoy, { hoja = "tarjetas", consulta = {}, acuse = null, huecos = [], confirmar = null, texto = "" } = {}, codigo = 200) {
  const l = leer(ctx);
  if (!l.ok) return dibujar(base("rechazo", { titulo: "No se pudo abrir el libro de este hogar", huecos: [huecoDe(l.motivo)] }), l.motivo === "escritura-en-curso" ? 409 : 500);
  const { estado, historial } = l;
  const { personas } = personasDelHogar(ctx);
  const persona = personaDePeticion(ctx), rol = rolDePeticion(ctx, { personas }), hogar = nombreEnEstaPuerta(ctx, personas), via = "app";
  const diario = hechasDelHogar(ctx);
  const hechas = hechasDelLibro({ estado, historial, diario, lista: personas });
  const { yo } = quienSoy(estado, persona);
  const comun = { hoja, hogar, rol, yo: yo?.nombre ?? null, hechasN: hechas.length, confirmar: rol === "lectura" ? null : confirmar,
    caja: rol === "lectura" ? null : { personas: genteDelLibro(estado), yo: yo?.id ?? null, fondo: fondoDelLibro(estado), texto } };
  let propio;
  if (hoja === "saldos") propio = { saldos: saldosDelLibro({ estado, persona, via, rol, hoy, lista: personas }) };
  else if (hoja === "resumen") {
    const pedido = typeof consulta.mes === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(consulta.mes) && consulta.mes <= hoy.slice(0, 7) ? consulta.mes : hoy.slice(0, 7);
    propio = { resumen: resumenDelMes({ estado, hogar, mes: pedido, hoy, lista: personas }) };
  } else if (hoja === "hechas") propio = { hechas };
  else {
    const elegir = typeof consulta.elegir === "string" ? consulta.elegir.slice(0, 80) : null;
    const { tarjetas } = tarjetasDelLibro({ estado, historial, vistos: vistosDe(diario, estado.libroId, persona), persona, via, rol, hoy, elegir, lista: personas });
    const enMedias = confirmar ? tarjetas.findIndex((t) => t.id === confirmar.id) : elegir ? tarjetas.findIndex((t) => t.id === elegir) : -1;
    const pedido = entero(consulta.n);
    propio = { tarjetas, vista: consulta.vista === "lista" ? "lista" : "una", indice: Math.max(0, Math.min(enMedias >= 0 ? enMedias : (pedido ?? 1) - 1, tarjetas.length - 1)) };
  }
  return dibujar(base("libro", { acuse, huecos, libro: { ...comun, ...propio } }), codigo);
}

/** Where an act's answer lands: the sheet it was pressed on, at the same place in the deck. */
const volverDe = (cuerpo, extra = {}) => conN(cuerpo.volver === "saldos" ? RUTAS.libroSaldos : RUTAS.tarjetas, { n: cuerpo.volver === "saldos" ? null : entero(cuerpo.n), ...extra });
const negar = (ctx, hoy, cuerpo, motivo, extra = {}) => paginaDelLibro(ctx, hoy, { hoja: cuerpo.volver === "saldos" ? "saldos" : "tarjetas", consulta: { n: cuerpo.n }, huecos: [huecoDe(motivo)], ...extra },
  motivo === "acto-desconocido" ? 400 : codigoDe(motivo));

function verTarjetas({ consulta, ctx, hoy }) {
  const acuse = ACUSES[consulta.listo] ?? null;
  return paginaDelLibro(ctx, hoy, { hoja: consulta.hechas === "1" ? "hechas" : "tarjetas", consulta, acuse });
}
const verSaldos = (_ins, { consulta = {}, ctx, hoy }) => paginaDelLibro(ctx, hoy, { hoja: "saldos", consulta, acuse: ACUSES[consulta.listo] ?? null });
const verResumen = (_ins, { consulta = {}, ctx, hoy }) => paginaDelLibro(ctx, hoy, { hoja: "resumen", consulta });

/** A card's button: the act rebuilt from its closed fields and the book as it is now, saved only if the judge's token still matches. */
function guardarActo(_ins, { cuerpo = {}, ctx, hoy }) {
  const l = leer(ctx);
  if (!l.ok) return negar(ctx, hoy, cuerpo, l.motivo);
  const acto = actoDeCampos(cuerpo, l.estado);
  if (!acto || typeof cuerpo.token !== "string" || !/^[0-9a-f]{64}$/.test(cuerpo.token)) return negar(ctx, hoy, cuerpo, "acto-desconocido");
  const r = guardar(l.c, ctx, acto, cuerpo.token);
  // A payment noted for someone else («Ya le pagó») is acknowledged without «tu pago».
  const porOtro = acto.acto === "pago-anotar" && acto.de_id !== quienSoy(l.estado, personaDePeticion(ctx)).yo?.id;
  return r.ok ? redirigir(volverDe(cuerpo, { listo: porOtro ? "pago-por-otro" : acto.acto })) : negar(ctx, hoy, cuerpo, r.motivo);
}

/** «Retirarlo» asks first: the book simulates the withdrawal and the card shows what goes, with the token its save needs. */
function simularRetiro(_ins, { cuerpo = {}, ctx, hoy }) {
  const l = leer(ctx);
  if (!l.ok) return negar(ctx, hoy, cuerpo, l.motivo);
  const acto = actoDeCampos(cuerpo, l.estado);
  const { personas } = personasDelHogar(ctx);
  const dicho = acto && confirmacionDe(acto, l.estado, personas, personaDePeticion(ctx));
  if (!dicho) return negar(ctx, hoy, cuerpo, "acto-desconocido");
  const s = simularActo(l.c, actorDe(ctx), acto);
  if (!s.ok) return negar(ctx, hoy, cuerpo, s.motivo);
  return paginaDelLibro(ctx, hoy, { consulta: { n: cuerpo.n }, confirmar: { ...dicho, boton: "Retirarlo", campos: { acto: acto.acto, id: String(acto.id), token: s.token } } });
}

/** «Se ve bien»: the person reviewed an expense someone else noted. Only the card journal records it; the book does not change. */
function guardarVisto(_ins, { cuerpo = {}, ctx, hoy }) {
  const l = leer(ctx);
  if (!l.ok) return negar(ctx, hoy, cuerpo, l.motivo);
  const g = l.estado.gastos.find((x) => String(x.id) === cuerpo.gasto && x.estado === "anotado");
  if (!g) return negar(ctx, hoy, cuerpo, "gasto-desconocido");
  const hecha = anotarResuelta(ctx, { tipo: "libro-visto", id: idDeVisto(l.estado.libroId, g.id, personaDePeticion(ctx)), titulo: `Se ve bien: ${g.concepto} ${dinero(g.centavos)}`.slice(0, 200) });
  return hecha ? redirigir(volverDe(cuerpo, { listo: "visto" })) : negar(ctx, hoy, cuerpo, "diario-no-escrito");
}

/**
 * «Adjuntar recibo» on an expense's card: the receipt goes to the same route as the box's, with the expense and the token of
 * the correction it makes. The book saves it only if that expense is still as the card showed it; the correction keeps
 * every field and its shares, adds the receipt and, for an expense in doubt, makes it count again.
 */
function adjuntarRecibo(ctx, hoy, caja) {
  const { gasto, token, n } = caja.campos;
  const volver = { n };
  if (!/^[1-9]\d{0,15}$/.test(gasto ?? "") || !/^[0-9a-f]{64}$/.test(token ?? "")) return negar(ctx, hoy, volver, "acto-desconocido");
  if (!caja.recibo) return negar(ctx, hoy, volver, "falta-el-recibo");
  const l = leer(ctx);
  if (!l.ok) return negar(ctx, hoy, volver, l.motivo);
  const sinRecibo = correccionSinRecibo(l.estado, Number(gasto));
  if (!sinRecibo) return negar(ctx, hoy, volver, "estado-no-permite");
  const visto = simularActo(l.c, actorDe(ctx), sinRecibo);
  if (!visto.ok) return negar(ctx, hoy, volver, visto.motivo);
  if (visto.token !== token) return negar(ctx, hoy, volver, "simulacion-caducada");
  const acto = { ...sinRecibo, recibo_bytes: caja.recibo };
  const s = simularActo(l.c, actorDe(ctx), acto);
  const r = s.ok ? guardar(l.c, ctx, acto, s.token) : s;
  return r.ok ? redirigir(volverDe(volver, { listo: "gasto-recibo" })) : negar(ctx, hoy, volver, r.motivo);
}

/**
 * The message box: «monto qué [quién pagó]» and, through the clip, one receipt. The line is read by the same function the
 * browser runs for the line under the box, split among the book's active people; the common fund may be who paid. The book
 * keeps the receipt in this household's volume. A line that is not an expense is sent nowhere and comes back with what the box read.
 */
function anotarDeLaCaja(_ins, { archivos, ctx, hoy }) {
  const caja = leerLaCaja(archivos);
  if (!caja.ok) return negar(ctx, hoy, {}, caja.motivo);
  if (caja.campos.gasto !== undefined) return adjuntarRecibo(ctx, hoy, caja);
  const l = leer(ctx);
  if (!l.ok) return negar(ctx, hoy, {}, l.motivo, { texto: caja.texto });
  const gente = genteDelLibro(l.estado), fondo = fondoDelLibro(l.estado);
  const { yo } = quienSoy(l.estado, personaDePeticion(ctx));
  const linea = leerLineaDelLibro(caja.texto, gente, yo?.id ?? null, fondo);
  if (linea.tipo !== "gasto") {
    const { personas } = personasDelHogar(ctx);
    const dicho = destinoEnElServidor(linea, { hogar: nombreEnEstaPuerta(ctx, personas), personas: gente, conRecibo: false, fondo });
    return paginaDelLibro(ctx, hoy, { huecos: [{ clase: "libro-rechazo", glosa: `${dicho} No se guardó nada.` }], texto: caja.texto });
  }
  const acto = { acto: "gasto-anotar", fecha: hoy, concepto: linea.concepto, categoria: "sin-categoria", centavos: linea.centavos, pagador_id: linea.pagador_id,
    prueba: "dicho", reparto: gente.map((p) => p.id), ...(caja.recibo ? { recibo_bytes: caja.recibo } : {}) };
  const s = simularActo(l.c, actorDe(ctx), acto);
  const r = s.ok ? guardar(l.c, ctx, acto, s.token) : s;
  return r.ok ? redirigir(conN(RUTAS.tarjetas, { listo: "gasto-anotar" })) : negar(ctx, hoy, {}, r.motivo, { texto: caja.texto });
}

/**
 * The fund's own notes from «Saldos»: «Lo puse en el fondo» (from the person asking into the fund) and, for whoever
 * administers, what the fund gave back and to whom. Both are payments the book's judge decides, simulated and saved here.
 */
function anotarEnElFondo(_ins, { cuerpo = {}, ctx, hoy }) {
  const volver = { volver: "saldos" };
  const centavos = centavosDeMonto(cuerpo.monto);
  if (!["puse", "devolvio"].includes(cuerpo.que)) return negar(ctx, hoy, volver, "acto-desconocido");
  if (!centavos) return negar(ctx, hoy, volver, "monto-invalido");
  const l = leer(ctx);
  if (!l.ok) return negar(ctx, hoy, volver, l.motivo);
  const fondo = fondoDelLibro(l.estado), { yo } = quienSoy(l.estado, personaDePeticion(ctx));
  const aId = entero(cuerpo.a_id);
  if (!fondo || (cuerpo.que === "puse" ? !yo : !aId)) return negar(ctx, hoy, volver, "personas-invalidas");
  const acto = { acto: "pago-anotar", de_id: cuerpo.que === "puse" ? yo.id : fondo.id, a_id: cuerpo.que === "puse" ? fondo.id : aId, centavos, fecha: hoy };
  const s = simularActo(l.c, actorDe(ctx), acto);
  const r = s.ok ? guardar(l.c, ctx, acto, s.token) : s;
  return r.ok ? redirigir(conN(RUTAS.libroSaldos, { listo: `fondo-${cuerpo.que}` })) : negar(ctx, hoy, volver, r.motivo);
}

export const RUTEO_LIBRO = Object.freeze({
  [`GET ${RUTAS.libroSaldos}`]: verSaldos,
  [`GET ${RUTAS.libroResumen}`]: verResumen,
  [`POST ${RUTAS.libroActo}`]: guardarActo,
  [`POST ${RUTAS.libroSimular}`]: simularRetiro,
  [`POST ${RUTAS.libroAnotar}`]: anotarDeLaCaja,
  [`POST ${RUTAS.libroVistoGuardar}`]: guardarVisto,
  [`POST ${RUTAS.libroFondo}`]: anotarEnElFondo,
});

/**
 * The household's kind (`ctx.tipoDeHogar`, read once per request by the dispatch) decides every request but the household's
 * own. In a shared book `/tarjetas` is its page, `/libro/*` its acts, the CFO's routes a refusal, «Tu registro» in the Mac window
 * only «Tus datos», any other finance page leads to the cards and a finance act is refused with nothing written. An unreadable
 * kind refuses them all. In any other household `/libro/*` is refused and the rest goes on as before (null). The «Gasto» shortcut
 * reads its refusal as JSON, as it reads every answer.
 */
export function despacharLibro({ metodo, ruta, consulta = {}, cuerpo = {}, archivos = null, ctx, hoy }) {
  const clave = `${metodo} ${ruta}`;
  const delLibro = Object.hasOwn(RUTEO_LIBRO, clave);
  const tipo = ctx.tipoDeHogar;
  const rechazar = (titulo, motivo, codigo) => (ctx.atajo
    ? { codigo, tipo: "application/json; charset=utf-8", cuerpo: JSON.stringify({ estado: "negado", motivo, glosa: huecoDe(motivo).glosa }) }
    : dibujar(base("rechazo", { titulo, huecos: [huecoDe(motivo)] }), codigo));
  if (tipo !== TIPO_LIBRO && tipo !== "ilegible") return delLibro ? rechazar("Este hogar no lleva un libro compartido", "hogar-sin-libro", 404) : null;
  if (esDelHogar(ruta)) return null;
  if (tipo === "ilegible") return rechazar("No se pudo leer qué tipo de hogar es", "tipo-de-hogar-ilegible", 500);
  if (SIN_CFO.has(clave)) return rechazar("Este hogar no usa CFO", "libro-sin-cfo", 404);
  if (clave === `GET ${RUTAS.tarjetas}`) return verTarjetas({ consulta, ctx, hoy });
  if (delLibro) return RUTEO_LIBRO[clave](null, { consulta, cuerpo, archivos, ctx, hoy });
  // «Tus datos» is the household's: the window's «Tu registro» and its return after an import land there, and its delete link lives there.
  if (clave === `GET ${RUTAS.registro}` && ctx.via !== "hogar" && !ctx.atajo) return verTusDatos({ consulta, ctx });
  return metodo === "GET" && !ctx.atajo ? redirigir(RUTAS.tarjetas) : rechazar("Un libro compartido no lleva esto", "libro-sin-finanzas", 404);
}

/** Whether the request's household is a shared book (`ctx.tipoDeHogar`, read once per request by the dispatch). */
export const esLibroCompartido = (ctx) => ctx.tipoDeHogar === TIPO_LIBRO;
/** The page a household goes back to when there is no other: a shared book's cards, the board of any other household. */
export const inicioDelHogar = (ctx) => (esLibroCompartido(ctx) ? RUTAS.tarjetas : RUTAS.tablero);

/** The header in which every page says its household's kind to finco's Mac window, whose native menu cannot read the page. */
const CABECERA_DEL_TIPO = "x-finco-hogar";

/**
 * Every page says its household's kind (`finanzas`, `libro-compartido` or `ilegible`) in `CABECERA_DEL_TIPO`, so the Mac
 * window's Go menu follows the household (`scripts/ventana-mac/Destino.swift`), and a shared book's pages wear the book's bar,
 * whichever route drew them; any other household's go as drawn. A redirect is no page: the window reads the page it leads to.
 */
export function conBarraDelHogar(r, ctx) {
  if (typeof r?.cuerpo !== "string" || !String(r.tipo ?? "").startsWith("text/html") || r.cabeceras?.location) return r;
  const conTipo = { ...r, cabeceras: { ...r.cabeceras, [CABECERA_DEL_TIPO]: ctx.tipoDeHogar ?? "finanzas" } };
  return esLibroCompartido(ctx) ? { ...conTipo, cuerpo: conBarraDelLibro(r.cuerpo) } : conTipo;
}
