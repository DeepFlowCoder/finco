// avisos-de-limite — LOS AVISOS de los límites propios (SPEC-tablero§4; pieza 2 del plan del
// presupuesto), dichos IGUAL en los cuatro lugares de la Mac que los muestran: el panel «Presupuesto
// por categoría» del tablero, el resultado de anotar un gasto y el de cargar actividad, y «Tu semana».
// La portada del teléfono (`seccionLimitesCompacta`) toma de acá qué categorías avisan, su orden, su
// glifo y su palabra; su línea es la suya (sin «llevas», con el mes comparado en el subtítulo). PURO.
//
// SÓLO avisa una categoría con límite PROPIO: una sin límite nunca avisa, aunque vaya arriba de su
// propuesta. La palabra es la del juez de siempre (`estadoDeQuincena`: dentro, cerca desde el 80 %,
// pasado), ya decidida en la fila; acá sólo se ordena y se dice. Se dice «llevas $X de $Y», nunca
// «te quedan $N»: lo que falta para el límite no es un permiso de gasto. Sin pastilla por
// categoría: la única pastilla de la pantalla es la del total. «Llevas» es de ESTE mes: con el
// último mes cerrado como comparado la Mac no avisa; la portada sí, nombrando ese mes.
//
// El color va EN LÍNEA y sólo cuando hay avisos: una regla nueva en las hojas compartidas cambiaría
// cada página, y sin límites todo queda igual byte a byte. El glifo y la palabra cargan el sentido
// (el color solo no sobrevive al gris); el ámbar de «cerca» va mezclado con la tinta porque solo
// mide menos de 4.5:1 sobre el papel claro (como en el teléfono, `tintaDeEstado`).

import { esc, pesosRedondos } from "./pagina-local.mjs";
import { nombreDeCategoria } from "./nombres-del-hogar.mjs";

export const PALABRAS_DE_LIMITE = Object.freeze({
  dentro: Object.freeze({ glifo: "✓", palabra: "dentro", color: null }),
  cerca: Object.freeze({ glifo: "!", palabra: "cerca", color: "color-mix(in srgb,var(--t-ojo) 70%,var(--t-tinta))" }),
  pasado: Object.freeze({ glifo: "✕", palabra: "pasado", color: "var(--t-mal)" }),
});

const ORDEN = { pasado: 0, cerca: 1, dentro: 2 };

/**
 * Los avisos de unas filas ya juzgadas (`{categoria, gastado, limite, estado, pct}`, montos en
 * centavos o null): null si ninguna lleva palabra; si no, cuántas la llevan (`n`) y las que van
 * cerca o pasadas, primero las pasadas, luego por porcentaje. Un límite de $0 ya pasado no tiene %
 * (`estadoDeQuincena`): todo lo gastado lo rebasa, así que va primero entre las pasadas.
 */
export function avisosDeLimite(filas = []) {
  const con = filas.filter((f) => f.estado in ORDEN);
  if (!con.length) return null;
  const avisos = con.filter((f) => f.estado !== "dentro")
    .sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado] || (b.pct ?? Infinity) - (a.pct ?? Infinity) || (a.categoria < b.categoria ? -1 : 1))
    .map(({ categoria, gastado, limite, estado, pct }) => ({ categoria, gastado: gastado ?? null, limite: limite ?? null, estado, pct: pct ?? null }));
  return { n: con.length, avisos };
}

/**
 * Los avisos del mes comparado del tablero (`t.categorias`), en curso o cerrado: sus celdas, con el
 * límite que juzgó ese mes. Lo usa la portada del teléfono, que nombra el mes en su subtítulo.
 */
export function avisosDelComparado(c) {
  if (!c || c.motivo) return null;
  return avisosDeLimite([...c.libres, ...c.no_recorta].map((f) => ({
    categoria: f.categoria, gastado: f.gastado?.centavos ?? null, limite: (f.limite_del_mes ?? f.limite)?.centavos ?? null,
    estado: f.estado ?? null, pct: f.pct_del_limite ?? null,
  })));
}

/** Los avisos del tablero de la Mac: sólo con el mes en curso como comparado («llevas» es de este mes). */
export function avisosDelTablero(c) {
  return c?.comparado?.tipo === "en-curso" ? avisosDelComparado(c) : null;
}

/** Los avisos de «Tu presupuesto» (`por_categoria` de `acciones/presupuesto.ver`). */
export function avisosDelPresupuesto(pc) {
  if (!pc?.ok || pc.comparado?.tipo !== "en-curso") return null;
  return avisosDeLimite([...pc.libres, ...pc.no_recorta].map((f) => ({
    categoria: f.categoria, gastado: f.gastado_centavos, limite: f.limite_del_mes_centavos ?? f.limite_centavos ?? null,
    estado: f.estado ?? null, pct: f.pct_del_limite ?? null,
  })));
}

/** La palabra de un límite, con su glifo, en negritas y en su color. */
export function palabraDeLimite(estado, pct = null) {
  const p = PALABRAS_DE_LIMITE[estado];
  if (!p) return "";
  return `<b${p.color ? ` style="color:${p.color}"` : ""}>${p.glifo} ${p.palabra}</b>${Number.isFinite(pct) ? ` · ${esc(pct)}%` : ""}`;
}

/** Un aviso en una línea: «Restaurantes: llevas $1,060 de $1,000 · ✕ pasado · 106%». Sin montos, sólo la palabra. */
export function lineaDeAviso(a, { montos = true } = {}) {
  const cifras = montos && Number.isInteger(a.gastado) && Number.isInteger(a.limite) ? ` llevas ${esc(pesosRedondos(a.gastado))} de ${esc(pesosRedondos(a.limite))} ·` : "";
  return `<b>${esc(nombreDeCategoria(a.categoria))}</b>:${cifras} ${palabraDeLimite(a.estado, montos ? a.pct : null)}`;
}

/** Lo que se dice cuando ningún límite va cerca ni pasado. */
export const todosDentro = (n) => `${PALABRAS_DE_LIMITE.dentro.glifo} ${n === 1 ? "Tu límite va dentro" : `Tus ${n} límites van dentro`} este mes.`;

/** Los avisos como lista para las páginas de la app (anotar, cargar actividad, «Tu semana»). */
export function listaDeAvisos(av) {
  const items = av.avisos.length
    ? av.avisos.map((a) => `<li data-aviso-limite="${esc(a.estado)}">${lineaDeAviso(a)}</li>`)
    : [`<li data-aviso-limite="dentro">${esc(todosDentro(av.n))}</li>`];
  return `<ul style="list-style:none;margin:0;padding:0">${items.join("")}</ul>`;
}
