// «Tus tarjetas» and «Tus hogares»: the phone's entry. Both are reads; every act a card offers runs through its own route
// (`/decidir/*` for a category, `/pagos/*` for a payment, `/tarjetas/puente/*` for the bridge) and its answer comes back here.
import { RUTAS } from "../contrato.mjs";
import { anotar as actoAnotar, MOTIVOS_DE_LINEA } from "../../acciones/anotar.mjs";
import { clasificarMensaje, FUNCIONES_PARA_EL_NAVEGADOR, funcionDe } from "../mensaje.mjs";
import { JS_TARJETAS_CLIENTE } from "../tarjetas-cliente.mjs";
import { leerTablero } from "../insumos.mjs";
import { filasAbiertas } from "../por-decidir.mjs";
import { ordenarTarjetas, conEspera, conSubidaDePdf, avisoDelTablero, componerHechas, conPreguntar, tarjetaDeDestino } from "../tarjetas.mjs";
import { tarjetasPreparadas } from "../preparados.mjs";
import { CARRILES, repartir, rotar, paraElRol, tarjetasDeEstados, tarjetasDeClasificar, cuantasHayEnRatos, avanceDelRato } from "../ratos-libres.mjs";
import { leerRatos } from "./ratos-libres.mjs";
import { personasDelHogar, nombreDelHogar, rolDePeticion, personaDePeticion, hechasDelHogar, titularesDe, nombresDeCuentas } from "../hogar-de-tarjetas.mjs";
import { base, dibujar, hueco, rechazo } from "./comun.mjs";
import { cfoDelTelefono } from "./cfo-telefono.mjs";
import { entradaDeTarjetas, LECTURA_PARA_TARJETAS } from "./por-decidir.mjs";
import { tarjetasDelPuente } from "../puente-tarjetas.mjs";

/**
 * A line the box read whole but could not save becomes a card that stays until it is completed or dropped: «por revisar»
 * arrives as a card, never as a note that scrolls away. Its buttons are the routes of «Escríbelo en una línea».
 */
function tarjetasPorRevisar(ctx, hoy) {
  const est = actoAnotar.ver({ ...ctx.rutas }, { hoy });
  if (!est.ok) return [];
  return [...est.porRevisar].reverse().map((l) => ({
    id: `linea|${l.id}`, fuente: "linea", etiqueta: "Te espera", juez: "Anotar en una línea", titulo: `«${l.texto}» quedó por revisar`,
    detalle: (l.motivos.length ? l.motivos.map((m) => MOTIVOS_DE_LINEA[m]) : ["Se leyó completa; revísala antes de guardar."]).join(" · ") + " · No cuenta hasta que la completes.",
    acciones: [
      { tipo: "linea", texto: "Completar", ruta: RUTAS.anotarLineaCompletar, campos: { id: String(l.id) } },
      { tipo: "linea", texto: "Descartar", ruta: RUTAS.anotarLineaDescartar, campos: { id: String(l.id) } },
    ],
  }));
}

/** The page's query that opens «Ratos libres»: an act answered from one of its cards (a category, a mark) comes back to it. */
export const EN_RATOS_LIBRES = Object.freeze({ c: "ratos" });

const entero = (v) => (typeof v === "string" && /^\d{1,4}$/.test(v) ? Number(v) : null);

/**
 * The page, over ONE reading of the board (the same photo the board's «Por decidir» uses). `decidida` is a half-answered card
 * (its simulation) and `etiquetada` a half-answered mark; each is drawn in its own place and the page opens on it, never lost
 * because the list changed under it. The cards split in two lanes (`ratos-libres.mjs`): the page opens on «Te esperan», or on
 * «Ratos libres» when nothing waits; `?c=` picks one and `?r=` is how many cards «Saltar» sent to the end of «Ratos libres».
 * The answer is a promise only when the administrator's page reads the parents' book (`puente-tarjetas.mjs`): the other
 * installation's command runs without holding the door, and every other page stays as immediate as before.
 */
export function dibujarTarjetas(ctx, hoy, opciones = {}, codigo = 200) {
  const puente = tarjetasDelPuente(ctx, opciones.insumos, hoy);
  return typeof puente.then === "function" ? puente.then((p) => armarTarjetas(ctx, hoy, opciones, codigo, p)) : armarTarjetas(ctx, hoy, opciones, codigo, puente);
}

function armarTarjetas(ctx, hoy, { consulta = {}, insumos, decidida = null, etiquetada = null, acuse = null, huecos = [], mensaje, recibidos, enfocar = null, lectura = false }, codigo, puente) {
  const r = leerTablero(ctx.rutas, { hoy, raiz: ctx.raiz ?? null, bitacora: ctx.bitacora, ...LECTURA_PARA_TARJETAS(hoy) });
  if (!r.ok) return rechazo("No se pudieron armar tus tarjetas", [hueco("tarjetas-ilegibles", r.motivo)], 500);
  const entrada = entradaDeTarjetas(ctx, insumos, hoy, r);
  const aviso = avisoDelTablero(r.tablero);
  const { legible, personas } = personasDelHogar(ctx);
  const rol = rolDePeticion(ctx, { personas });
  // The queue's doubtful category and the aggregated coverage matter are replaced by the cards of «Ratos libres» and one card per missing statement.
  const abiertas = filasAbiertas(entrada).filter((t) => t.fuente !== "categoria" && !t.id.startsWith("cobertura|estado|portal"));
  const propias = [...ordenarTarjetas([...tarjetasPorRevisar(ctx, hoy), ...abiertas, ...(aviso ? [aviso] : []), ...tarjetasDeEstados(entrada.tareas, nombresDeCuentas(ctx.rutas.db)), ...puente].map(conSubidaDePdf))];
  const ratos = leerRatos(insumos);
  const clasificar = tarjetasDeClasificar(ratos ?? undefined);
  const cfo = cfoDelTelefono(ctx, hoy, rol);
  // The CFO's drafts wait before what falls due: they are the person's own dictation, one tap from saved.
  let todas = paraElRol(conEspera([...tarjetasPreparadas(ctx), ...propias, ...clasificar], titularesDe(ctx.rutas.db)), rol)
    .map((t) => conPreguntar(t, Boolean(cfo)));
  const enMedias = decidida ?? etiquetada;
  if (decidida && !todas.some((t) => t.id === decidida.id)) {
    todas = [{ id: decidida.id, fuente: "categoria", etiqueta: "Decide tú", titulo: decidida.frase, juez: "Memoria de categorías", detalle: "Tu respuesta espera tu confirmación.", acciones: [], espera: { estado: "hogar", persona: null } }, ...todas];
  }
  const carriles = repartir(todas);
  const pedida = CARRILES.includes(consulta.c) ? consulta.c : null;
  const enfocada = enfocar ? todas.find((t) => t.id.startsWith(enfocar)) : tarjetaDeDestino(todas, consulta.ir);
  const carril = enMedias ? "ratos" : enfocada ? (carriles.ratos.includes(enfocada) ? "ratos" : "esperan") : (pedida ?? (carriles.esperan.length || !carriles.ratos.length ? "esperan" : "ratos"));
  const saltadas = carril === "ratos" && !enMedias ? (entero(consulta.r) ?? 0) : 0;
  const abiertasDelCarril = carril === "ratos" ? rotar(carriles.ratos, saltadas) : carriles.esperan;
  const pedido = entero(consulta.n);
  const aMedias = enMedias ? abiertasDelCarril.findIndex((t) => t.id === enMedias.id) : enfocada ? abiertasDelCarril.indexOf(enfocada) : -1;
  const indice = Math.max(0, Math.min(aMedias >= 0 ? aMedias : (pedido ?? 1) - 1, abiertasDelCarril.length - 1));
  const enTelefono = ctx.via === "hogar";
  const avisoDelMensaje = mensaje?.telefono
    ? (cfo ? { ...mensaje, cfo } : { ...mensaje, titulo: "Tu papel en este hogar no le pregunta al CFO", cuerpo: "Desde el teléfono sólo pregunta quien administra el hogar: no se envió nada a ningún modelo." })
    : mensaje && { ...mensaje, puedePreguntar: !enTelefono || Boolean(cfo),
      // The body of a line sent nowhere promises a separate button; whoever may not ask is not served that button.
      ...(mensaje.tipo === "nada" && enTelefono && !cfo && mensaje.texto?.trim() && { cuerpo: "No es un gasto ni el nombre de una función. Prueba con el nombre de una función, o escribe «cómo» y su nombre." }) };
  const diario = hechasDelHogar(ctx);
  const hechas = componerHechas({ asuntos: entrada.asuntos, diario });
  const enRatos = cuantasHayEnRatos(carriles.ratos, clasificar, ratos?.total);
  // Whoever only reads resolves nothing, so they get no progress of their own.
  const avance = carril === "ratos" && rol !== "lectura" ? avanceDelRato({ diario, persona: personaDePeticion(ctx), hoy, quedan: enRatos }) : null;
  return dibujar(base("tarjetas", {
    acuse, huecos,
    tarjetas: { hogar: nombreDelHogar(personas), rol, vista: consulta.vista === "lista" ? "lista" : "una", indice, abiertas: abiertasDelCarril, hechas,
      carril, conteos: { esperan: carriles.esperan.length, ratos: enRatos }, saltadas, avance,
      verHechas: consulta.hechas === "1", simulacion: decidida, etiquetaSim: etiquetada, personasLegibles: legible, lectura, telefono: enTelefono, ...(avisoDelMensaje ? { mensaje: avisoDelMensaje } : {}), cfo, ...(recibidos ? { recibidos } : {}) },
  }), codigo);
}

function verTarjetas(insumos, { consulta, ctx, hoy }) {
  return dibujarTarjetas(ctx, hoy, { consulta: consulta ?? {}, insumos, lectura: true });
}

function verHogares(_ins, { ctx }) {
  const { legible, personas } = personasDelHogar(ctx);
  return dibujar(base("hogares", { hogares: { nombre: nombreDelHogar(personas), legible, personas: personas.map(({ nombre, rol }) => ({ nombre, rol })) } }));
}

const redirigir = (codigo, destino) => ({ codigo, tipo: "text/html; charset=utf-8", cuerpo: "", cabeceras: { location: destino } });

/**
 * The message box's answer. It writes nothing and sends nothing to a model: an expense is handed on with a 307 (the browser
 * repeats the same POST, body included) to `/anotar/linea`, so the door judges the write by that route's own class; a function
 * opens by a 303. A question (or `accion=preguntar`, the separate button for a line that was sent nowhere) gets, on the phone,
 * the exit notice and the envelopes left with a button «Preguntar» that posts to `/semana/preguntar` (`solo-capitan`): only that
 * press sends it. In the Mac's window it keeps pointing to «Tu CFO».
 */
function manejarMensaje(insumos, { cuerpo = {}, ctx, hoy }) {
  const texto = typeof cuerpo.texto === "string" ? cuerpo.texto.slice(0, 1000) : "";
  const c = cuerpo.accion === "preguntar" && texto.trim() ? { tipo: "pregunta" } : clasificarMensaje(texto, FUNCIONES_PARA_EL_NAVEGADOR);
  if (c.tipo === "gasto") return redirigir(307, RUTAS.anotarLinea);
  const f = c.clave ? funcionDe(c.clave) : null;
  if (c.tipo === "funcion") return redirigir(303, f.ruta);
  const pagina = (mensaje) => dibujarTarjetas(ctx, hoy, { insumos, mensaje });
  if (c.tipo === "guia") return pagina({ tipo: "guia", titulo: `«${f.nombre}»`, cuerpo: f.como, texto, boton: { texto: `Abrir «${f.nombre}»`, href: f.ruta } });
  if (c.tipo === "pregunta") {
    // `dibujarTarjetas` fills the phone's notice: it knows the role and the envelopes left.
    if (ctx.via === "hogar") return pagina({ tipo: "pregunta", titulo: "Preguntarle a tu CFO", texto, cuerpo: "Lee el aviso y los sobres que quedan: sólo «Preguntar» lo envía.", telefono: true });
    return pagina({ tipo: "pregunta", titulo: "Las preguntas se hacen en «Tu CFO», en la Mac", texto,
      cuerpo: "Aquí no se envió nada a ningún modelo: ábrelo en «Tu CFO».", boton: { texto: "Abrir «Tu CFO»", href: RUTAS.cfo } });
  }
  return pagina({ tipo: "nada", titulo: "No se envió a ningún lado", texto,
    cuerpo: texto.trim() ? "No es un gasto, el nombre de una función ni una pregunta clara. Si quieres preguntárselo al CFO, hay un botón aparte." : "Escribe un gasto, una función o una pregunta." });
}

const verJs = () => ({ codigo: 200, tipo: "text/javascript; charset=utf-8", cuerpo: JS_TARJETAS_CLIENTE });

export const RUTEO_TARJETAS = Object.freeze({
  [`GET ${RUTAS.tarjetas}`]: verTarjetas,
  [`GET ${RUTAS.hogares}`]: verHogares,
  [`POST ${RUTAS.tarjetasMensaje}`]: manejarMensaje,
  [`GET ${RUTAS.tarjetasJs}`]: verJs,
});
