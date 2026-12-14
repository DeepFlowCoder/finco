// Vista compartida de filtros y evidencia, sin reloj, red ni lectura del libro.
import { esc } from "./pagina-local.mjs";
import { mesCorto, fechaCorta, nombreDeCategoria } from "./nombres-del-hogar.mjs";
import { pesos } from "./graficas.mjs";
export const DIAS_DE_GASTO = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
export function periodoDeGasto(p) {
  return p.tipo === "semana" ? `semana del ${p.semana ? fechaCorta(p.semana) : "sin datos"}`
    : p.tipo === "rango" ? `de ${mesCorto(p.desde)} a ${mesCorto(p.hasta)}` : mesCorto(p.mes);
}
const seleccionar = (nombre, label, actual, opciones) => `<label>${esc(label)} <select name="${nombre}" aria-label="${esc(label)}">${opciones.map(([v,n]) => `<option value="${esc(v)}"${v === actual ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label>`;
export function controlesDeGasto(x, { telefono = false } = {}) {
  const p = x.periodo;
  const url = (tipo) => `/gasto?${new URLSearchParams({ p: tipo, ...(x.filtros.institucion ? { banco: x.filtros.institucion } : {}), ...(x.filtros.categoria ? { cat: x.filtros.categoria } : {}) })}`;
  const tipos = [["mes","Por mes"],["semana","Por semana"],["rango","Rango de meses"]];
  const nav = `<nav aria-label="Tipo de periodo">${tipos.map(([v,n]) => `<a href="${esc(url(v))}"${p.tipo === v ? ' aria-current="page"' : ""}>${n}</a>`).join(" ")}</nav>`;
  const ms = x.opciones.meses.map(m => [m,mesCorto(m)]);
  const fechas = p.tipo === "mes" ? seleccionar("mes", "Mes", p.mes, ms)
    : p.tipo === "semana" ? seleccionar("sem", "Semana que empieza el", p.semana, x.opciones.semanas.map(s => [s.id,fechaCorta(s.id)]))
    : seleccionar("de", "Desde el mes", p.desde, ms) + seleccionar("a", "Hasta el mes", p.hasta, ms);
  const form = `${nav}<form class="gas-ctl" method="get" action="/gasto"><input type="hidden" name="p" value="${esc(p.tipo)}"><div class="fila">${fechas}</div><div class="fila">`
    + seleccionar("banco", "Banco", x.filtros.institucion ?? "", [["","Todos los bancos"],...x.opciones.instituciones.filter(Boolean).map(i => [i,i])])
    + seleccionar("cat", "Categoría", x.filtros.categoria ?? "", [["","Todas las categorías"],...x.opciones.categorias.map(c => [c,nombreDeCategoria(c)])])
    + `<button type="submit">Ver</button></div></form>`;
  return telefono ? `<details class="gasto-controles" data-bloque="controles"><summary>Periodo y filtros · ${esc(periodoDeGasto(p))}</summary>${form}</details>` : `<div class="gasto-controles" data-bloque="controles">${form}</div>`;
}
export function evidenciaDeHabito(h, { prefijo = "gas", montos = true } = {}) {
  const e = h.evidencia;
  if (!e) return "";
  const filas = e.comparacion ?? e.filas;
  const max = Math.max(1, ...filas.map(f => f.centavos));
  const nombre = f => f.dia != null ? DIAS_DE_GASTO[f.dia] : f.mes ? mesCorto(f.mes) : f.categoria ? nombreDeCategoria(f.categoria) : f.comercio ?? f.nombre;
  return `<section class="gasto-evidencia" id="${prefijo}-evidencia-${h.clase}"><h3>Evidencia del patrón</h3><p>${esc(periodoDeGasto(e.periodo))}${e.filtros.institucion ? ` · banco ${esc(e.filtros.institucion)}` : ""}${e.filtros.categoria ? ` · ${esc(nombreDeCategoria(e.filtros.categoria))}` : ""}. Sólo días observados; importes por día en las comparaciones de ritmo.</p>`
    + `<ul>${filas.map(f => `<li><span>${esc(nombre(f))}${f.dias != null ? ` <small>· ${f.dias} días observados</small>` : ""}</span><span class="gasto-evidencia-barra" style="--ancho:${montos ? (f.centavos/max*100).toFixed(1) : 0}%"></span><b>${montos ? esc(pesos(f.centavos)) : "·····"}</b></li>`).join("")}</ul></section>`;
}
export const CSS_GASTO_COMUN = `
.gasto-controles{margin:0 0 20px}.gasto-controles nav{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}.gasto-controles nav a{display:inline-flex;align-items:center;min-height:44px;padding:8px 12px;border:1px solid var(--linea);border-radius:10px}.gasto-controles nav a[aria-current]{font-weight:700;border:2px solid var(--acento)}
.gasto-controles summary{min-height:44px;padding:12px;cursor:pointer}.gasto-controles label{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:14px}.gasto-controles .fila{display:flex;flex-wrap:wrap;gap:12px;margin:8px 0}.gasto-controles select,.gasto-controles button{min-height:44px;font:inherit;max-width:100%;padding:8px;background:var(--caja);color:var(--tinta);border:1px solid var(--t-linea-fuerte);border-radius:8px}
.gasto-evidencia{margin:16px 0;padding:14px;border:1px solid var(--linea);border-radius:10px;font-size:14px}.gasto-evidencia:target{outline:2px solid var(--acento);outline-offset:3px}.gasto-evidencia h3{margin:0 0 8px}.gasto-evidencia ul{list-style:none;margin:0;padding:0}.gasto-evidencia li{display:grid;grid-template-columns:minmax(9ch,1fr) minmax(0,1fr) auto;gap:8px;align-items:center;margin:8px 0}.gasto-evidencia-barra{height:14px;background:linear-gradient(to right,var(--acento) var(--ancho),transparent var(--ancho))}
`;

export function coberturaDeCalor(calor, dia, semana) {
  return `${calor.estados[dia][semana] === "parcial" ? "Parcial · " : ""}${calor.dias_observados[dia][semana]}/${calor.dias_periodo[dia][semana]} días observados`;
}
