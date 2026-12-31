// «Te esperan» and «Ratos libres»: the two lanes of «Tus tarjetas». PURE.
//
// It judges nothing and keeps no list of its own. A card goes to «Te esperan» when it is dated or blocks (payments, notices,
// the newest missing statement of each account); a card with no date goes to «Ratos libres»: the uncategorized expenses and
// groups of the same merchant, as today's pending queue and `/grupos` read them, and the older missing statements. The
// category a card suggests is the ledger's own memory (`memoria-categoria.mjs`, already read into `sugerida`); a merchant it
// does not know is «Comercio nuevo» and carries no suggestion. No model reads anything here.
import { JUECES } from "../asuntos-cfo.mjs";
import { nombreDeCategoria } from "../nombres-del-hogar.mjs";
import { mesLargo } from "../fecha-palabras.mjs";
import { normalizarEtiqueta } from "../identidad-entidad.mjs";
import { RUTAS } from "./contrato.mjs";
import { CARRILES_DE_TARJETAS } from "./contrato-tarjetas.mjs";

export const CARRILES = CARRILES_DE_TARJETAS;
export const NOMBRES_DE_CARRIL = Object.freeze({ esperan: "Te esperan", ratos: "Ratos libres" });
/** At most this many classification cards: the pending queue is read by weight, so the heaviest come first. */
const TOPE_DE_CLASIFICAR = 12;

const FUENTES_DE_RATOS = new Set(["clasificar", "grupo", "categoria"]);

/** The lane of a card: dateless classification and older statements are «Ratos libres»; everything else waits. */
const carrilDe = (t) => (t.fuente === "estado-faltante" ? (t.antiguo ? "ratos" : "esperan") : FUENTES_DE_RATOS.has(t.fuente) ? "ratos" : "esperan");

export function repartir(tarjetas) {
  const lanes = { esperan: [], ratos: [] };
  for (const t of tarjetas) lanes[carrilDe(t)].push(t);
  return lanes;
}

/** A missing statement is the administrator's: the others never see its card (the upload door is theirs alone). */
export const paraElRol = (tarjetas, rol) => (rol === "capitan" ? tarjetas : tarjetas.filter((t) => !t.soloAdmin));

/**
 * How many cards «Ratos libres» holds: the cards it shows plus the classification cards its cap of `TOPE_DE_CLASIFICAR` leaves
 * out. `total` is how many merchants and lone expenses wait for a category (`leerRatos`); without it, only the shown ones count.
 * The switch and the progress strip say this number, so an answer always makes it go down while more wait behind the deck.
 */
export const cuantasHayEnRatos = (ratos, clasificar, total) => ratos.length + (Number.isInteger(total) ? Math.max(0, total - clasificar.length) : 0);

/** How many of today's answers the strip names; the rest are one link away, in «Hechas». */
export const HECHAS_A_LA_VISTA = 3;

/**
 * The lane's progress for whoever asks: the classification cards THEY resolved today (the card journal, `tarjetas-hechas`,
 * already records who and which local day) against what is left. It only counts: nothing is scored, stored or written, so a
 * session is the person's local day. `diario` is `{ok, hechas}` from `leerHechas`; a journal that cannot be read is a gap
 * (`legible: false`), never zero answers.
 */
export function avanceDelRato({ diario, persona, hoy, quedan }) {
  if (!diario?.ok) return { legible: false, quedan };
  const hechas = diario.hechas.filter((h) => h.tipo === "categoria" && h.persona === persona && h.dia === hoy).map(({ id, titulo }) => ({ id, titulo }));
  return { legible: true, llevas: hechas.length, quedan, hechas };
}

/** «Saltar»: the first `r` cards go to the end, in order. Nothing is written; the offset lives in the link. */
export function rotar(lista, r) {
  if (!lista.length || !Number.isInteger(r) || r <= 0) return lista;
  const k = r % lista.length;
  return [...lista.slice(k), ...lista.slice(0, k)];
}

const accionDeSubir = Object.freeze({ tipo: "ir", texto: "Subir el PDF", href: RUTAS.estados, guarda: RUTAS.estadosRecibirGuardar });

/**
 * One card per account and month the judge says is missing: the newest month of each account waits; older ones are free
 * moments. `tareas` is `agruparPorTarea`'s output over the setup list (the coverage judge), so nothing is recounted here.
 * Until the message box receives PDFs, the button opens today's «Mandar estado».
 */
export function tarjetasDeEstados(tareas, nombres = new Map()) {
  const tarjetas = [];
  for (const tarea of tareas ?? []) {
    if (tarea.clase !== "estado" || tarea.via !== "portal") continue;
    for (const cosa of tarea.por_cosa ?? []) {
      const { entidad, etiqueta: identidad } = cosa.primera ?? {};
      if (typeof identidad !== "string" || !identidad) continue;
      const etiqueta = nombres.get(`${entidad}|${normalizarEtiqueta(identidad)}`) ?? identidad;
      const meses = [...new Set(cosa.periodos ?? [])].sort().reverse();
      const base = { fuente: "estado-faltante", juez: JUECES.cobertura, soloAdmin: true, acciones: [accionDeSubir] };
      if (!meses.length) {
        tarjetas.push({ ...base, id: `estado|${entidad}|${etiqueta}`, etiqueta: "Te espera", titulo: `Falta el primer estado de ${etiqueta}`, detalle: `Viene de: ${JUECES.cobertura}` });
        continue;
      }
      meses.forEach((mes, i) => tarjetas.push({
        ...base, id: `estado|${entidad}|${etiqueta}|${mes}`, etiqueta: i === 0 ? "Te espera" : "Rato libre", antiguo: i > 0,
        titulo: `Falta el estado de ${etiqueta} de ${mesLargo(mes)}`, detalle: `Viene de: ${JUECES.cobertura}`,
      }));
    }
  }
  return tarjetas;
}

const nombrar = (menu) => menu.map((m) => ({ id: m.id, nombre: nombreDeCategoria(m.id) }));
const marcasDe = (e) => ({ padres: e?.beneficiario === "padres", atribucion: e?.atribucion ?? null });
const DETALLE_RECUERDA = "Tu libro lo recuerda de otras veces que lo confirmaste, pero sigue sin categoría.";
const DETALLE_NUEVO = "Tu libro no lo conoce todavía: nadie te sugiere categoría, elige la tuya.";

/**
 * The classification cards from one reading of the pending queue and the groups of `/grupos`.
 * `lectura`: `{menu: [{id}], gastos: Map(linea_hash → fila de la cola con sugerencia), grupos: [{id, clave, via, filas: [linea_hash],
 * peso, sugerida}]}`; `sugerida` is a category id from the memory or null. A group of one row is that expense's own card; a
 * group of several is one card for the merchant. A group by recipient or by repeated amount has no card: a name or an amount
 * is not a merchant.
 */
export function tarjetasDeClasificar({ menu = [], gastos = new Map(), grupos = [] } = {}) {
  const opciones = nombrar(menu);
  const tarjetas = [];
  for (const g of grupos) {
    if (tarjetas.length >= TOPE_DE_CLASIFICAR) break;
    if (g.via !== "cabeza" || !g.filas?.length) continue;
    const sug = g.sugerida && opciones.find((o) => o.id === g.sugerida) ? g.sugerida : null;
    const nombre = sug ? nombreDeCategoria(sug) : null;
    if (g.filas.length === 1) {
      const f = gastos.get(g.filas[0]);
      if (!f) continue;
      const s = f.sugerencia?.categoria && opciones.some((o) => o.id === f.sugerencia.categoria) ? f.sugerencia.categoria : null;
      tarjetas.push({
        id: `categoria|${f.linea_hash}`, fuente: "clasificar", etiqueta: s ? "Rato libre" : "Comercio nuevo", titulo: s ? `¿«${f.descripcion}» es ${nombreDeCategoria(s)}?` : `«${f.descripcion}»`,
        juez: "Memoria de categorías", fecha: f.fecha, importe: Math.abs(f.monto_centavos), detalle: s ? DETALLE_RECUERDA : DETALLE_NUEVO,
        acciones: s ? [{ tipo: "acto", texto: `Sí, es ${nombreDeCategoria(s)}`, tipoDeActo: "categoria", campos: { linea_hash: f.linea_hash, categoria: s } }] : [],
        clasificar: { nuevo: !s, tipoDeActo: "categoria", campos: { linea_hash: f.linea_hash }, opciones, marcas: { hash: f.linea_hash, mes: String(f.fecha).slice(0, 7), ...marcasDe(f.etiqueta) } },
      });
      continue;
    }
    tarjetas.push({
      id: `grupo|${g.id}`, fuente: "grupo", etiqueta: sug ? "Rato libre" : "Comercio nuevo", titulo: sug ? `¿«${g.clave}» es ${nombre}?` : `«${g.clave}»`,
      juez: "Memoria de categorías", importe: g.peso, detalle: `${g.filas.length} movimientos del mismo comercio · ${sug ? DETALLE_RECUERDA : DETALLE_NUEVO}`,
      acciones: sug ? [{ tipo: "acto", texto: `Sí, es ${nombre}`, tipoDeActo: "grupo", campos: { grupo: g.id, categoria: sug } }] : [],
      clasificar: { nuevo: !sug, tipoDeActo: "grupo", campos: { grupo: g.id }, opciones, marcas: null },
    });
  }
  return tarjetas;
}
