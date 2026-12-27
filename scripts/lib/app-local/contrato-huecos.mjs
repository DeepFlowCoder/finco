// Part of `contrato.mjs`: the state of «Confirmar un dato», its page and its list.
// `contrato.mjs` re-exports what callers import; this part imports only `contrato-comun.mjs`.

import { ESTADOS_DE_ORIGEN, errorDeToken } from "./contrato-comun.mjs";

/**
 * «Confirmar un dato»: los PASOS de su página (el documento, el renglón y la simulación; la lista vive en Tu registro),
 * las tres VÍAS de cierre (las de `planDeHuecos`) y los estados de la confianza de un panel (`ESTADOS_DE_CONFIANZA`).
 * Repetidos acá porque este módulo no importa nada; un test los cruza.
 */
export const PASOS_DE_HUECOS = Object.freeze(["documento", "candidatos", "simulacion"]);
export const VIAS_DE_HUECO = Object.freeze(["atestiguar", "teclear", "señalar"]);
export const ESTADOS_DE_PANEL = Object.freeze(["confiable", "sin-datos", "no-confiable"]);

/** Un dato por verificar, como lo dibuja la vista: su identidad entera, su vía y su estado. */
function errorDeDatoPorVerificar(h, donde) {
  if (!h || typeof h !== "object") return `${donde}:no-objeto`;
  for (const k of ["entidad", "etiqueta", "campo", "bandera"]) if (typeof h[k] !== "string" || !h[k]) return `${donde}:sin-${k}`;
  if (!VIAS_DE_HUECO.includes(h.via)) return `${donde}:via-desconocida:${h.via}`;
  if (!ESTADOS_DE_ORIGEN.includes(h.estado)) return `${donde}:estado-desconocido:${h.estado}`;
  if (!Array.isArray(h.tableros) || !Array.isArray(h.fuentes)) return `${donde}:sin-forma`;
  if (h.valor != null && typeof h.valor !== "string") return `${donde}:valor-no-texto`;
  return null;
}

/** La lista de «Confirmar un dato» (dentro de Tu registro): sus grupos, la confianza por panel y lo verificado. */
export function erroresDeListaDeHuecos(l) {
  const e = [];
  if (!l || typeof l !== "object") return ["huecos:sin-lista"];
  if (!Array.isArray(l.grupos)) e.push("huecos:grupos-no-lista");
  else l.grupos.forEach((g, i) => {
    if (!Array.isArray(g?.huecos) || !g.huecos.length) e.push(`huecos:grupo#${i}:vacio`);
    else g.huecos.forEach((h, j) => { const x = errorDeDatoPorVerificar(h, `huecos:grupo#${i}.dato#${j}`); if (x) e.push(x); });
  });
  if (!Array.isArray(l.confianza)) e.push("huecos:confianza-no-lista");
  else l.confianza.forEach((c, i) => { if (typeof c?.salida !== "string" || !ESTADOS_DE_PANEL.includes(c?.estado)) e.push(`huecos:panel#${i}:forma`); });
  for (const k of ["verificados", "total", "huecos"]) if (!Number.isInteger(l.resumen?.[k])) e.push(`huecos:resumen-sin-${k}`);
  if (!Array.isArray(l.verificados) || !Array.isArray(l.retiradas)) e.push("huecos:sin-verificados-o-retiradas");
  if (!l.grupos?.length && !l.sin_modelo && !l.vacio) e.push("huecos:lista-vacia-sin-cara");
  return e;
}

export function erroresDeHuecosPagina(estado) {
  const e = [];
  if (!PASOS_DE_HUECOS.includes(estado.paso)) return [`huecos:paso-desconocido:${estado.paso}`];
  if (typeof estado.tablero !== "string") e.push("huecos:sin-tablero");
  { const x = errorDeDatoPorVerificar(estado.hueco, "huecos:dato"); if (x) e.push(x); }
  if (estado.paso === "documento" && !Array.isArray(estado.documento?.archivos)) e.push("huecos:documento-sin-archivos");
  if (estado.paso === "candidatos") {
    const c = estado.candidatos;
    if (!c || !Array.isArray(c.lista)) e.push("huecos:candidatos-no-lista");
    else c.lista.forEach((x, i) => { if (!Number.isInteger(x?.indice) || typeof x?.valor !== "string") e.push(`huecos:candidato#${i}:forma`); });
  }
  if (estado.paso === "simulacion") {
    const s = estado.simulacion;
    if (!s || typeof s.ok !== "boolean") return [...e, "huecos:sin-simulacion"];
    if (s.ok) {
      const x = errorDeToken(s.token, "huecos.simulacion");
      if (x) e.push(x);
      if (!s.pedido || typeof s.pedido !== "object") e.push("huecos.simulacion:sin-pedido");
      if (!s.antes || !s.despues) e.push("huecos.simulacion:sin-antes-o-despues");
    } else if (!Array.isArray(s.errores) || !s.errores.length) e.push("huecos.simulacion:rechazo-sin-errores");
    else s.errores.forEach((x, i) => { if (typeof x?.glosa !== "string" || x.glosa.length < 8) e.push(`huecos.simulacion:error#${i}:sin-glosa`); });
  }
  return e;
}
