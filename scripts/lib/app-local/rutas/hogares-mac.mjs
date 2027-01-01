// «Tus hogares»: this household and its people everywhere, and in the Mac's window the households of this Mac, «Abrir» each
// one in the window, and «Crear otro hogar». Only whoever administers this household at the Mac sees the Mac's households
// (`administraEnLaMac`); anyone else at the Mac, and every phone, sees only this household. Creating is `solo-mac`
// (`rutas-hogar.mjs`) and checks the person again here: the page is not a permission. The Mac-level list is read and written
// by `hogares-mac.mjs` and `hogar-nuevo.mjs`, never here.
import { RUTAS } from "../contrato.mjs";
import { administraEnLaMac } from "../quien-mac.mjs";
import { nombreDelHogar, nombreEnEstaPuerta, personasDelHogar } from "../hogar-de-tarjetas.mjs";
import { base, dibujar } from "./comun.mjs";
import { hogaresDeLaMac, tipoPorCrear } from "../../hogares-mac.mjs";
import { instalacionesDeLaMac } from "../../instalaciones-hogar.mjs";
import { MAX_PERSONAS_LIBRO } from "../../libro-juez.mjs";
import { paqueteEnUso, pedirEnLaTerminal, personasDelLibro, prepararHogarNuevo } from "../../hogar-nuevo.mjs";

/** What a refusal says on the page, by its reason. */
const FRASES = Object.freeze({
  "lista-no-disponible": "No pude leer la lista de hogares de esta Mac, así que no creé nada.",
  "nombre-invalido": "Ponle al hogar nuevo un nombre de hasta 40 letras.",
  "tipo-invalido": "Elige si el hogar nuevo es un hogar o un libro compartido.",
  "nombre-de-este-invalido": "Ponle también un nombre a este hogar, de hasta 40 letras: así los distingues.",
  "nombre-repetido": "Ya hay un hogar con ese nombre en esta Mac.",
  "sin-fila-libre": "Esta Mac ya tiene sus dos hogares.",
  "hogar-sin-carpeta-libre": "No encontré una carpeta libre para el hogar nuevo junto a esta.",
  "libro-sin-administrador": "El libro compartido necesita saber quién eres: agrégate primero en «Aparatos».",
  "libro-sin-personas": "Escribe al menos una persona del libro compartido.",
  "libro-demasiadas-personas": `Un libro compartido tiene hasta ${MAX_PERSONAS_LIBRO} personas.`,
  "libro-nombre-invalido": "El nombre de cada persona tiene hasta 80 letras.",
  "libro-peso-invalido": "El peso de cada persona es un número entero del 1 al 99.",
  "libro-yo-invalido": "«Soy yo» va en una persona que escribiste.",
  "sin-paquete": "«Crear otro hogar» se usa desde finco.app, no desde una carpeta de desarrollo.",
  "terminal-no-abrio": "No pude abrir la Terminal. Inténtalo con «Terminar de crear».",
  "hogar-no-esta-por-crear": "Ese hogar ya no está por crear.",
});
const fraseDe = (motivo) => FRASES[motivo] ?? "No se pudo: no cambió nada más.";

/** Whether the person at the Mac sees the Mac's households: never on a phone, and only whoever administers this one. */
const veLosHogaresDeLaMac = (ctx) => ctx?.via !== "hogar" && Boolean(ctx?.raiz) && administraEnLaMac(ctx.quien);

const fila = (v) => (typeof v === "string" && /^[1-9]$/.test(v) ? Number(v) : null);

/**
 * The Mac's part of «Tus hogares»: every household of the list with which one is this, which are still being made, whether a
 * row is left, and the form «Crear otro hogar» (or «Terminar de crear» for row `?terminar=`). `rechazo` and `enCurso`
 * (`{fila, nombre}` of the household the Terminal is making) are the answer of a POST. Null for whoever does not see it.
 */
function hogaresParaLaPagina(ctx, consulta = {}, { rechazo = null, enCurso = null } = {}) {
  if (!veLosHogaresDeLaMac(ctx)) return null;
  const e = hogaresDeLaMac(ctx.raiz);
  if (!e.disponible) return { disponible: false, rechazo: fraseDe("lista-no-disponible") };
  const pedida = fila(consulta.terminar);
  const terminar = e.hogares.find((h) => h.fila === pedida && h.estado === "sin-terminar") ?? null;
  return {
    disponible: true, sinNombre: e.sinNombre, libre: e.libre !== null,
    // Before it is listed, this household goes by the name its people give it, as in the header.
    nombreEste: e.hogares.find((h) => h.este)?.nombre ?? nombreDelHogar(personasDelHogar(ctx).personas),
    hogares: e.hogares.map(({ fila: f, nombre, este, estado, tipo }) => ({ fila: f, nombre, este, estado, ...(tipo ? { tipo } : {}) })),
    ...(terminar ? { terminar: { fila: terminar.fila, nombre: terminar.nombre, tipo: terminar.tipo } } : {}),
    ...(rechazo ? { rechazo: fraseDe(rechazo) } : {}), ...(enCurso ? { enCurso } : {}),
  };
}

/** The shared book's people as the form sends them: `persona_<n>_nombre`, `persona_<n>_peso` and `yo=<n>`, from 1. */
function personasDelFormulario(cuerpo) {
  const filas = Array.from({ length: MAX_PERSONAS_LIBRO }, (_, i) => {
    const nombre = typeof cuerpo[`persona_${i + 1}_nombre`] === "string" ? cuerpo[`persona_${i + 1}_nombre`] : "";
    const peso = typeof cuerpo[`persona_${i + 1}_peso`] === "string" ? cuerpo[`persona_${i + 1}_peso`].trim() : "";
    // An empty weight is the book's own default; anything else that is not a whole number is refused by `personasDelLibro`.
    return { nombre, peso: peso === "" ? 1 : /^\d+$/.test(peso) ? Number(peso) : Number.NaN };
  });
  // No choice or «Ninguna soy yo» is no one; any other value that is not one of the form's rows is refused, never read as no one.
  const yo = cuerpo.yo === undefined || cuerpo.yo === "nadie" ? null
    : typeof cuerpo.yo === "string" && /^\d{1,2}$/.test(cuerpo.yo) && Number(cuerpo.yo) >= 1 && Number(cuerpo.yo) <= MAX_PERSONAS_LIBRO ? Number(cuerpo.yo)
      : 0;
  // Rows left empty are dropped, so «Soy yo» is counted among the rows that hold a name.
  const llenas = filas.map((p, i) => ({ ...p, i })).filter((p) => p.nombre.trim());
  const indice = yo === null ? null : llenas.findIndex((p) => p.i === yo - 1);
  return personasDelLibro(llenas, indice === null ? null : indice >= 0 ? indice : -1);
}

const motivoDe = (e) => e?.motivo ?? e?.message ?? "hogar-nuevo-fallo";

/**
 * «Crear otro hogar», or «Terminar de crear» with `fila`: step 1 of `hogar-nuevo.mjs` here, then the Terminal opens on step 2.
 * Everything the person typed is checked before the folder or the list is touched.
 */
function crearHogar(ctx, cuerpo = {}, { pedir = pedirEnLaTerminal, paquete = paqueteEnUso() } = {}) {
  if (!veLosHogaresDeLaMac(ctx)) return { ok: false, motivo: "solo-quien-administra" };
  const reanudar = fila(cuerpo.fila);
  try {
    let destino, tipo, nombre;
    if (reanudar !== null) {
      const e = instalacionesDeLaMac().find((x) => x.fila === reanudar);
      tipo = e ? tipoPorCrear(e.carpeta) : null;
      if (!tipo) return { ok: false, motivo: "hogar-no-esta-por-crear" };
      destino = { fila: reanudar };
      nombre = e.nombre;
    } else {
      tipo = cuerpo.tipo;
      nombre = typeof cuerpo.nombre === "string" ? cuerpo.nombre.trim() : "";
    }
    const personas = tipo === "libro" ? personasDelFormulario(cuerpo) : [];
    if (!paquete) return { ok: false, motivo: "sin-paquete" };
    destino ??= prepararHogarNuevo({ raiz: ctx.raiz, nombre, tipo, nombreEste: typeof cuerpo.nombre_este === "string" ? cuerpo.nombre_este : null });
    pedir({ raiz: ctx.raiz, fila: destino.fila, personas, paquete });
    return { ok: true, nombre, fila: destino.fila };
  } catch (e) { return { ok: false, motivo: motivoDe(e) }; }
}

/** The page: this household as the phone shows it, with the Mac's part for whoever sees it. */
function pagina(ctx, mac) {
  const { legible, personas } = personasDelHogar(ctx);
  const nombre = mac?.nombreEste ?? nombreEnEstaPuerta(ctx, personas);
  return dibujar(base("hogares", { hogares: { nombre, legible, personas: personas.map(({ nombre: n, rol }) => ({ nombre: n, rol })), ...(mac ? { mac } : {}) } }));
}

export const RUTEO_HOGARES = Object.freeze({
  [`GET ${RUTAS.hogares}`]: (_ins, { ctx, consulta }) => pagina(ctx, hogaresParaLaPagina(ctx, consulta ?? {})),
  [`POST ${RUTAS.hogaresCrear}`]: (_ins, { ctx, cuerpo }) => {
    // `ctx.hogarNuevo` stands in for finco.app and the Terminal ({paquete, pedir}) where the app runs from no package.
    const r = crearHogar(ctx, cuerpo ?? {}, ctx.hogarNuevo ?? {});
    if (r.motivo === "solo-quien-administra") return pagina(ctx, null);
    return pagina(ctx, hogaresParaLaPagina(ctx, r.ok ? {} : { terminar: cuerpo?.fila }, r.ok ? { enCurso: { fila: r.fila, nombre: r.nombre } } : { rechazo: r.motivo }));
  },
});
