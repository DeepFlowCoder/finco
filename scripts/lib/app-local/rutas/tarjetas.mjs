// «Tus tarjetas» and «Tus hogares»: the phone's entry. Both are reads; every act a card offers runs through today's routes
// (`/decidir/*` for a category, `/pagos/*` for a payment) and its answer comes back here.
import { RUTAS } from "../contrato.mjs";
import { leerTablero } from "../insumos.mjs";
import { filasAbiertas } from "../por-decidir.mjs";
import { ordenarTarjetas, conEspera, avisoDelTablero, componerHechas } from "../tarjetas.mjs";
import { CARRILES, repartir, rotar, paraElRol, tarjetasDeEstados, tarjetasDeClasificar } from "../ratos-libres.mjs";
import { leerRatos } from "./ratos-libres.mjs";
import { personasDelHogar, nombreDelHogar, rolDePeticion, hechasDelHogar, titularesDe, nombresDeCuentas } from "../hogar-de-tarjetas.mjs";
import { base, dibujar, hueco, rechazo } from "./comun.mjs";
import { entradaDeTarjetas, LECTURA_PARA_TARJETAS } from "./por-decidir.mjs";

const entero = (v) => (typeof v === "string" && /^\d{1,4}$/.test(v) ? Number(v) : null);

/**
 * The page, over ONE reading of the board (the same photo the board's «Por decidir» uses). `decidida` is a half-answered card
 * (its simulation) and `etiquetada` a half-answered mark; each is drawn in its own place and the page opens on it, never lost
 * because the list changed under it. The cards split in two lanes (`ratos-libres.mjs`): the page opens on «Te esperan», or on
 * «Ratos libres» when nothing waits; `?c=` picks one and `?r=` is how many cards «Saltar» sent to the end of «Ratos libres».
 */
export function dibujarTarjetas(ctx, hoy, { consulta = {}, insumos, decidida = null, etiquetada = null, acuse = null, huecos = [] } = {}, codigo = 200) {
  const r = leerTablero(ctx.rutas, { hoy, raiz: ctx.raiz ?? null, bitacora: ctx.bitacora, ...LECTURA_PARA_TARJETAS(hoy) });
  if (!r.ok) return rechazo("No se pudieron armar tus tarjetas", [hueco("tarjetas-ilegibles", r.motivo)], 500);
  const entrada = entradaDeTarjetas(ctx, insumos, hoy, r);
  const aviso = avisoDelTablero(r.tablero);
  const { legible, personas } = personasDelHogar(ctx);
  const rol = rolDePeticion(ctx, { personas });
  // The queue's doubtful category and the aggregated coverage matter are replaced by the cards of «Ratos libres» and one card per missing statement.
  const abiertas = filasAbiertas(entrada).filter((t) => t.fuente !== "categoria" && !t.id.startsWith("cobertura|estado|portal"));
  const propias = [...ordenarTarjetas([...abiertas, ...(aviso ? [aviso] : []), ...tarjetasDeEstados(entrada.tareas, nombresDeCuentas(ctx.rutas.db))])];
  const clasificar = tarjetasDeClasificar(leerRatos(insumos) ?? undefined);
  let todas = paraElRol(conEspera([...propias, ...clasificar], titularesDe(ctx.rutas.db)), rol);
  const enMedias = decidida ?? etiquetada;
  if (decidida && !todas.some((t) => t.id === decidida.id)) {
    todas = [{ id: decidida.id, fuente: "categoria", etiqueta: "Decide tú", titulo: decidida.frase, juez: "Memoria de categorías", detalle: "Tu respuesta espera tu confirmación.", acciones: [], espera: { estado: "hogar", persona: null } }, ...todas];
  }
  const carriles = repartir(todas);
  const pedida = CARRILES.includes(consulta.c) ? consulta.c : null;
  const carril = enMedias ? "ratos" : (pedida ?? (carriles.esperan.length || !carriles.ratos.length ? "esperan" : "ratos"));
  const saltadas = carril === "ratos" && !enMedias ? (entero(consulta.r) ?? 0) : 0;
  const abiertasDelCarril = carril === "ratos" ? rotar(carriles.ratos, saltadas) : carriles.esperan;
  const pedido = entero(consulta.n);
  const aMedias = enMedias ? abiertasDelCarril.findIndex((t) => t.id === enMedias.id) : -1;
  const indice = Math.max(0, Math.min(aMedias >= 0 ? aMedias : (pedido ?? 1) - 1, abiertasDelCarril.length - 1));
  const hechas = componerHechas({ asuntos: entrada.asuntos, diario: hechasDelHogar(ctx) });
  return dibujar(base("tarjetas", {
    acuse, huecos,
    tarjetas: { hogar: nombreDelHogar(personas), rol, vista: consulta.vista === "lista" ? "lista" : "una", indice, abiertas: abiertasDelCarril, hechas,
      carril, conteos: { esperan: carriles.esperan.length, ratos: carriles.ratos.length }, saltadas,
      verHechas: consulta.hechas === "1", simulacion: decidida, etiquetaSim: etiquetada, personasLegibles: legible },
  }), codigo);
}

function verTarjetas(insumos, { consulta, ctx, hoy }) {
  return dibujarTarjetas(ctx, hoy, { consulta: consulta ?? {}, insumos });
}

function verHogares(_ins, { ctx }) {
  const { legible, personas } = personasDelHogar(ctx);
  return dibujar(base("hogares", { hogares: { nombre: nombreDelHogar(personas), legible, personas: personas.map(({ nombre, rol }) => ({ nombre, rol })) } }));
}

export const RUTEO_TARJETAS = Object.freeze({
  [`GET ${RUTAS.tarjetas}`]: verTarjetas,
  [`GET ${RUTAS.hogares}`]: verHogares,
});
