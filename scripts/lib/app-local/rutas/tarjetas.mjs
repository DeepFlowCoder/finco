// «Tus tarjetas» and «Tus hogares»: the phone's entry. Both are reads; every act a card offers runs through today's routes
// (`/decidir/*` for a category, `/pagos/*` for a payment) and its answer comes back here.
import { RUTAS } from "../contrato.mjs";
import { leerTablero } from "../insumos.mjs";
import { filasAbiertas } from "../por-decidir.mjs";
import { ordenarTarjetas, conEspera, avisoDelTablero, componerHechas } from "../tarjetas.mjs";
import { personasDelHogar, nombreDelHogar, rolDePeticion, hechasDelHogar, titularesDe } from "../hogar-de-tarjetas.mjs";
import { base, dibujar, hueco, rechazo } from "./comun.mjs";
import { entradaDeTarjetas, LECTURA_PARA_TARJETAS } from "./por-decidir.mjs";

const entero = (v) => (typeof v === "string" && /^\d{1,4}$/.test(v) ? Number(v) : null);

/**
 * The page, over ONE reading of the board (the same photo the board's «Por decidir» uses). `decidida` is a half-answered card
 * (its simulation); it is drawn in its own place and the page opens on it, never lost because the list changed under it.
 */
export function dibujarTarjetas(ctx, hoy, { consulta = {}, insumos, decidida = null, acuse = null, huecos = [] } = {}, codigo = 200) {
  const r = leerTablero(ctx.rutas, { hoy, raiz: ctx.raiz ?? null, bitacora: ctx.bitacora, ...LECTURA_PARA_TARJETAS(hoy) });
  if (!r.ok) return rechazo("No se pudieron armar tus tarjetas", [hueco("tarjetas-ilegibles", r.motivo)], 500);
  const entrada = entradaDeTarjetas(ctx, insumos, hoy, r);
  const aviso = avisoDelTablero(r.tablero);
  let abiertas = conEspera(ordenarTarjetas([...filasAbiertas(entrada), ...(aviso ? [aviso] : [])]), titularesDe(ctx.rutas.db));
  if (decidida && !abiertas.some((t) => t.id === decidida.id)) {
    abiertas = [{ id: decidida.id, fuente: decidida.tipoDeActo, etiqueta: "Decide tú", titulo: decidida.frase, juez: "Memoria de categorías", detalle: "Tu respuesta espera tu confirmación.", acciones: [], espera: { estado: "hogar", persona: null } }, ...abiertas];
  }
  const { legible, personas } = personasDelHogar(ctx);
  const pedido = entero(consulta.n);
  const enMedias = decidida ? abiertas.findIndex((t) => t.id === decidida.id) : -1;
  const indice = Math.max(0, Math.min(enMedias >= 0 ? enMedias : (pedido ?? 1) - 1, abiertas.length - 1));
  const hechas = componerHechas({ asuntos: entrada.asuntos, diario: hechasDelHogar(ctx) });
  return dibujar(base("tarjetas", {
    acuse, huecos,
    tarjetas: { hogar: nombreDelHogar(personas), rol: rolDePeticion(ctx, { personas }), vista: consulta.vista === "lista" ? "lista" : "una", indice, abiertas, hechas,
      verHechas: consulta.hechas === "1", simulacion: decidida, personasLegibles: legible },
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
