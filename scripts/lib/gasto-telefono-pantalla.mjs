// gasto-telefono-pantalla — «Tu gasto» en el TELÉFONO (D-GASTO 2026-11-11, respuesta 3): la
// composición B, AGREGADA. Vista PURA: recibe el modelo de `gasto-telefono.mjs` (que jamás compone
// comercios) y devuelve HTML. Sin comercios ni movimientos. Filtros GET plegados; los comercios
// se quedan en la Mac (recibo 0328). Sin JS (D6: la excepción es SÓLO de `/gasto` en la Mac).
//
// LOS MONTOS VIAJAN EXPLÍCITOS (`montos`, como en `pagos-pantalla.mjs`): sin el permiso, TODA cifra
// se enmascara por construcción (`·····`) y las gráficas se dibujan con su `montos: false`.
// Un hueco se dibuja como hueco (celda punteada, serie quebrada), jamás un cero inventado.

import { esc, envolver, REFERENTE_DE_PORTERO, CSS_GRAFICAS, CSS_PUERTA_DISENO } from "./pagina-local.mjs";
import { COLOR_DE_CUBETA, svgLineas, pesosCortos } from "./graficas.mjs";
import { pesos } from "./pesos.mjs";
import { controlesDeGasto, coberturaDeCalor, evidenciaDeHabito, periodoDeGasto, CSS_GASTO_COMUN } from "./gasto-presentacion.mjs";
import { nombreDeCategoria, mesCorto, fechaCorta } from "./nombres-del-hogar.mjs";

const MASCARA = "·····";
// La cubeta del modelo se llama `discrecional`; el token de color, `recortable`. UN solo puente.
const colorDeCubeta = (c) => COLOR_DE_CUBETA[c === "discrecional" ? "recortable" : c] ?? COLOR_DE_CUBETA["sin-categoria"];
const DIAS_CORTOS = Object.freeze(["lun", "mar", "mié", "jue", "vie", "sáb", "dom"]);
const DIAS_LUN = Object.freeze(["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]);
const carpeta = (inst) => String(inst ?? "").split("/").filter(Boolean).at(-1) ?? "";

const CSS = `
[data-gasto-telefono] .pestanas a{display:flex;align-items:center;min-height:44px}
[data-gasto-telefono] .gasto-evidencia small{font-size:13px}
.gt-habitos{display:grid;gap:12px;margin:0 0 20px}
.gt-habito{border:1px solid var(--linea);border-left:4px solid var(--acento);border-radius:12px;background:var(--caja);padding:14px 16px;min-width:0}
.gt-habito p{margin:0 0 8px;font-size:16px;line-height:1.45}
.gt-habito .ver{display:inline-flex;align-items:center;min-height:44px;font-size:14px;font-weight:600}
.gt-sec{border-top:1px solid var(--linea);padding:16px 0 8px;min-width:0}
.gt-sec>h2{margin:0 0 8px}
.gt-nota{font-size:var(--t-md);color:var(--suave);margin:0 0 10px}
.gt-grande{font-size:var(--t-2xl);font-weight:600;font-family:var(--t-display);font-variant-numeric:tabular-nums;margin:2px 0}
.gt-barras{list-style:none;margin:0;padding:0}
.gt-barras li{display:grid;grid-template-columns:minmax(9ch,11ch) minmax(0,1fr) minmax(7ch,auto);gap:8px;align-items:center;padding:8px 0;border-top:1px solid var(--linea);font-size:var(--t-md)}
.gt-bp{position:relative;height:18px;border-radius:4px;background:var(--papel);overflow:hidden}
.gt-bp i{position:absolute;inset:0 auto 0 0;border-radius:4px}
.gt-bv{text-align:right;font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums;font-size:var(--t-sm)}
.gt-bv small{display:block;font-size:13px;color:var(--suave)}
.gt-bancos{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.gt-banco{border:1px solid var(--linea);border-radius:12px;padding:12px 14px;min-width:0;background:var(--caja)}
.gt-banco h3{margin:0 0 2px;font-size:var(--t-md)}
.gt-banco .tot{font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-size:var(--t-lg);font-weight:600;margin:2px 0 6px}
.gt-banco .barra{height:8px;border-radius:4px;background:var(--papel);overflow:hidden;margin:0 0 8px}
.gt-banco .barra i{display:block;height:100%;background:var(--acento)}
.gt-banco ul{list-style:none;margin:0;padding:0;font-size:13px}
.gt-banco li{display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-top:1px solid var(--linea)}
.gt-calor{overflow-x:auto;-webkit-overflow-scrolling:touch}
.gt-calor table{border-collapse:separate;border-spacing:3px;font-size:13px}
.gt-calor th{font-weight:600;color:var(--suave);padding:2px 6px;text-align:left;white-space:nowrap}
.gt-calor td{width:52px;height:44px;border-radius:6px;text-align:center;vertical-align:middle;font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-weight:600;font-size:var(--t-xs)}
.gt-calor td small{display:block;font-size:13px;line-height:1.4}
.gt-calor td.hueco{background:transparent;border:1px dashed var(--linea)}
.gt-vacio{border:1px dashed var(--linea);border-radius:10px;padding:12px 14px;color:var(--suave);font-size:var(--t-md)}
`;

const pesosM = (montos, c) => (montos ? esc(pesos(c)) : MASCARA);
const cortosM = (montos, c) => (montos ? esc(pesosCortos(c)) : MASCARA);
const seccion = (id, titulo, cuerpo) => `<section class="gt-sec" id="gt-${id}" data-bloque="${id}"><h2>${esc(titulo)}</h2>${cuerpo}</section>`;

const FRASE_DE_HABITO = Object.freeze({
  "dia-caro": (h, m) => `Los <b>${esc(DIAS_LUN[h.dia_mas])}</b> gastas <b>${(h.veces_x100 / 100).toFixed(1)}×</b> lo de un ${esc(DIAS_LUN[h.dia_menos])} (${pesosM(m, h.mas_centavos)} contra ${pesosM(m, h.menos_centavos)} por día, de gasto libre).`,
  "tendencia-tres-meses": (h, m) => `<b>${esc(nombreDeCategoria(h.categoria))}</b> sube <b>tres meses seguidos</b>: ${h.valores_centavos.map((v) => pesosM(m, v)).join(" → ")}. Tres meses observados al alza.`,
  "disparo-tras-pago": (h, m) => `En los <b>tres días después del pago</b> gastas <b>${h.pct} % más por día</b> que en los días 4 a 12 de la quincena (${pesosM(m, h.post_centavos)} contra ${pesosM(m, h.resto_centavos)} por día, de gasto libre).`,
  "sin-categoria-alta": (h, m) => `El <b>${(h.pct_x10 / 10).toFixed(1)} %</b> de tu gasto (${pesosM(m, h.total_centavos)}) está <b>sin categoría</b>: no se sabe en qué se fue. Categorizarlo (en la Mac) puede mover varias de estas cifras.`,
});

function bloqueHabitos(x, montos) {
  const tarjetas = x.habitos.map((h) => {
    const ancla = `gt-evidencia-${h.clase}`;
    return `<article class="gt-habito"><p>${FRASE_DE_HABITO[h.clase](h, montos)}</p><a class="ver" href="#${ancla}">ver la gráfica que lo sostiene →</a></article>`;
  }).join("");
  return seccion("habitos", "Lo que tus datos dicen",
    tarjetas
      ? `<div class="gt-habitos">${tarjetas}</div><p class="gt-nota">Frases de reglas simples sobre tus últimos doce meses, con los filtros elegidos. Sólo son patrones: tú decides qué es hábito.</p>`
      : `<p class="gt-vacio">⊘ ${x.habitos_estado === "historia-insuficiente" ? "Faltan tres meses de historia para buscar patrones." : "Hay historia, pero no se encontró un patrón con evidencia suficiente."}</p>`);
}

function bloqueResumen(x, montos) {
  const r = x.resumen;
  return seccion("resumen", `El periodo · ${periodoDeGasto(x.periodo)}`,
    `<div class="gt-grande">${(r.n || !r.parcial) ? pesosM(montos, r.total_centavos) : "⊘ sin movimientos"}</div>`
    + `<p class="gt-nota">${r.n ? `${esc(String(r.n))} movimientos. Los comercios y movimientos se consultan en la Mac.` : r.parcial ? "Nada que contar todavía en este periodo: sin observación completa para afirmar un cero." : "Sin gastos en el periodo observado completo."}</p>`
    + `<p class="gt-nota">${r.parcial ? "Periodo parcial: días futuros o sin observar." : "Periodo observado completo."} Referencia con los mismos filtros: ${x.referencia.meses.map(mesCorto).map(esc).join(", ") || "sin meses anteriores"}.${x.referencia.parciales.length ? " La referencia también tiene periodos sin observación completa." : ""}</p>`);
}

function bloqueCategorias(x, montos) {
  const max = Math.max(1, ...x.categorias.map((c) => c.total_centavos));
  const filas = x.categorias.map((c) => `<li><span>${esc(nombreDeCategoria(c.categoria))}</span>
    <span class="gt-bp"><i style="width:${((c.total_centavos / max) * 100).toFixed(1)}%;background:${colorDeCubeta(c.cubeta)}"></i></span>
    <span class="gt-bv">${pesosM(montos, c.total_centavos)}<small>${c.diferencia_centavos == null ? "sin promedio" : esc({ arriba: "arriba", abajo: "abajo", igual: "igual" }[c.direccion])} de tu promedio</small></span></li>`).join("");
  return seccion("categorias", "Gasto por categoría del periodo",
    filas ? `<ul class="gt-barras">${filas}</ul>` : `<p class="gt-vacio">⊘ Sin gasto en este periodo.</p>`);
}

function bloqueTendencia(x, montos) {
  const t = x.tendencia;
  if (!t.series.length) return seccion("tendencia", "La tendencia", `<p class="gt-vacio">⊘ Sin series que dibujar todavía.</p>`);
  const lineas = t.series.map((s, i) => ({
    nombre: `${i+1}. ${nombreDeCategoria(s.categoria)}`, color: colorDeCubeta(s.cubeta),
    datos: s.datos, trazo: i === 0 ? "0" : `${2 + i * 2} ${2 + i}`, etiqueta: String(i+1),
  }));
  return seccion("tendencia", t.unidad === "semana" ? "La tendencia, semana a semana" : "La tendencia, mes a mes",
    svgLineas({ meses: t.puntos.map((p) => p.id), etiquetas: t.puntos.map((p) => (t.unidad === "semana" ? fechaCorta(p.id) : mesCorto(p.id)) + (p.parcial ? " *" : "")), lineas, titulo: t.unidad === "semana" ? "Gasto por categoría, últimas 12 semanas" : "Gasto por categoría, últimos 12 meses", montos })
    + `<p class="gt-nota">El color es el de su cubeta; un quiebre es un mes sin datos, jamás un cero. * = periodo parcial. Cada serie tiene un número y un trazo distinto.</p>`);
}

function bloqueBancos(x, montos) {
  const max = Math.max(1, ...x.bancos.map((b) => b.total_centavos));
  const tarjetas = x.bancos.map((b) => `<div class="gt-banco"><h3>${esc(b.institucion ? carpeta(b.institucion) : "sin carpeta")}</h3>
    <div class="tot">${pesosM(montos, b.total_centavos)}</div>
    <div class="barra"><i style="width:${((b.total_centavos / max) * 100).toFixed(1)}%"></i></div>
    <ul>${b.cuentas.map(c => `<li><span>${esc(carpeta(c.institucion))}</span><span>${pesosM(montos, c.total_centavos)}</span></li>`).join("")}</ul><h4>En qué categorías</h4><ul>${b.principales.map((p) => `<li><span>${esc(nombreDeCategoria(p.categoria))}</span><span>${pesosM(montos, p.total_centavos)}</span></li>`).join("")}</ul>
  </div>`).join("");
  return seccion("bancos", "Por banco del periodo", tarjetas ? `<div class="gt-bancos">${tarjetas}</div>` : `<p class="gt-vacio">⊘ Sin gasto en este periodo.</p>`);
}

function bloqueCalor(x, montos) {
  const c = x.calor;
  const tope = Math.max(1, c.tope_centavos);
  const filas = DIAS_CORTOS.map((nom, d) => `<tr><th>${nom}</th>${c.celdas[d].map((v, s) => {
    if (v == null) return `<td class="hueco" title="${esc(c.estados[d][s])}">${c.estados[d][s] === "futuro" ? "→" : "⊘"}</td>`;
    const op = Math.min(92, Math.round((v / tope) * 92));
    return `<td style="background:color-mix(in srgb, var(--t-cut) ${op}%, var(--papel))" title="${DIAS_LUN[d]} · semana ${s + 1}">${v > 0 ? cortosM(montos, v) : "0"}<small>${esc(coberturaDeCalor(c, d, s))}</small></td>`;
  }).join("")}</tr>`).join("");
  return seccion("ritmo", "El ritmo del periodo",
    `<div class="gt-calor"><table><tr><th></th>${[1, 2, 3, 4, 5].map((s) => `<th>sem ${s}</th>`).join("")}</tr>${filas}</table></div>`
    + `<p class="gt-nota">Gasto libre, promedio por día de la semana y semana del mes. ⊘ = sin observación o fuera del periodo; → = futuro; 0 = observado sin gasto libre. La evidencia de cada hábito usa su propia ventana.</p>`);
}

/**
 * «Tu gasto» en el teléfono. `modelo` es el de `gasto-telefono.mjs` (agregado, SIN comercios);
 * `rutas.inicio` es la vuelta al tablero (PR 6, D2: «/» ES el tablero del diseño). Sin montos,
 * todo va enmascarado.
 */
export function paginaGastoTelefono(modelo, { montos = false, rutas = null } = {}) {
  const x = modelo.explorar;
  const nav = `<nav class="pestanas" aria-label="capas"><a href="${esc(rutas?.inicio ?? "/")}">← Tablero</a></nav>`;
  const tira = `<p class="tira">Los números son AGREGADOS (categorías, bancos, días): los comercios y los movimientos se quedan en la Mac.${montos ? "" : " Montos OCULTOS (·····): esta copia no lleva cifras."}</p>`;
  return envolver({ referente: REFERENTE_DE_PORTERO,
    titulo: "Tu gasto",
    encabezado: "Tu gasto",
    subtitulo: "tus hábitos, por periodo · comercios en la Mac",
    cuerpo: `<div data-gasto-telefono>${nav}${tira}${controlesDeGasto(x, { telefono: true })}${bloqueHabitos(x, montos)}${bloqueResumen(x, montos)}${bloqueCategorias(x, montos)}${bloqueTendencia(x, montos)}${bloqueBancos(x, montos)}${bloqueCalor(x, montos)}${x.habitos.map(h => evidenciaDeHabito(h, { prefijo: "gt", montos })).join("")}</div>`
      + `<p class="gt-nota" style="margin-top:18px">Nada de esta página se guarda ni se escribe.</p>`,
    css: `${CSS_GRAFICAS}\n${CSS}\n${CSS_GASTO_COMUN}\n${CSS_PUERTA_DISENO}`,
  });
}
