// app-local/pantallas/bandeja — P4 «BANDEJA Y CARGA»: qué está cargado, qué falta y qué hacer. Vista PURA.
// Desde FIC-99 es un BLOQUE de «Tus estados de cuenta» (`pantallas/estados.mjs`), no una pantalla.
//
// Rediseño del recibo 0429 (pedido del capitán 2026-12-02: «no entiendo a dónde me lleva… dime si una
// lista de cargado, pendiente es suficiente»). La pantalla responde tres preguntas de un vistazo:
//   · ARRIBA, una línea: cuántos están listos, cuántos no se pudieron y cuántos ya están cargados, o en
//     qué va la carga («Cargando 2 de 5…», y la página se vuelve a pedir sola mientras tanto). Debajo,
//     UN botón: «Cargar todo» (primero lo que se lee en segundos, después lo de imagen, de a uno).
//   · LA LISTA: un renglón por estado de cuenta (cuenta y mes) con UNO de cuatro estados en palabras
//     —«Cargado», «Listo para cargar», «Cargando…», «No se pudo» con su porqué y qué hacer—, lo
//     pendiente arriba y lo ya cargado plegado (visible, nunca escondido). Cargar uno solo o volver a
//     intentarlo es una opción secundaria del renglón.
//   · EL RESULTADO de cada carga en una frase («Leímos 23 movimientos y cuadran con el total del
//     estado»); lo leído de una imagen pide confirmar el saldo.
// Sin jerga: ni comandos, ni rutas, ni nombres de perfil. El nombre del PDF va chico, como detalle; el
// kebab de un motivo, en `data-`. Nada de esto se calcula acá: los renglones los arma el acto
// (`filasDeCarga`) y las palabras salen de `nombres-del-hogar.mjs`.

import { esc } from "../../pagina-local.mjs";
import { mesCorto, nombreDeCarpeta, NOMBRES_DE_ESTADO_DE_CARGA, porQueNoSePudo, fraseDeResultado, avisoDeCarga } from "../../nombres-del-hogar.mjs";
import { RUTAS } from "../contrato.mjs";
import { oculto } from "./marco.mjs";

/** Cada cuántos segundos se vuelve a pedir la página mientras carga (sin JavaScript). */
export const REFRESCO_MIENTRAS_CARGA_S = 5;

// Lo propio de esta pantalla (prefijo `bj-`: las clases de la hoja base y del tablero chocan).
export const CSS_BANDEJA = `
.bj-hoja{display:flex;flex-direction:column;gap:16px;min-width:0}
.bj-hoja p{margin:0 0 8px}
.bj-hoja form{margin:0}
.bj-resumen h2{margin:0 0 6px}
.bj-cuentas{display:flex;flex-wrap:wrap;gap:6px 16px;list-style:none;margin:0 0 12px;padding:0;font-size:14px}
.bj-cuentas b{font-variant-numeric:tabular-nums}
.bj-nota{font-size:13px;color:var(--t-suave)}
.bj-lista{list-style:none;margin:0;padding:0}
.bj-lista>li{display:flex;flex-direction:column;gap:4px;padding:12px 0;border-top:1px solid var(--t-linea);min-width:0}
.bj-lista>li:first-child{border-top:0;padding-top:0}
.bj-cab{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 12px}
.bj-que{min-width:0;overflow-wrap:anywhere}
.bj-que b{font-weight:600}
.bj-estado{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;padding:2px 10px;border-radius:999px;border:1px solid var(--t-linea);white-space:nowrap;color:var(--t-tinta)}
.bj-estado::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--t-suave)}
.bj-estado.cargado::before{background:var(--t-bien)}
.bj-estado.listo::before{background:var(--t-acento)}
.bj-estado.cargando::before{background:var(--t-nec)}
.bj-estado.no-se-pudo{border-color:var(--t-ojo)}
.bj-estado.no-se-pudo::before{background:var(--t-ojo)}
.bj-detalle{font-size:14px;overflow-wrap:anywhere}
.bj-archivo{font-size:var(--t-xs);color:var(--t-suave);font-family:var(--t-mono);overflow-wrap:anywhere}
.bj-enlace{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
.bj-mas{font-size:14px}
.bj-mas summary{min-height:44px;display:flex;align-items:center;cursor:pointer;color:var(--t-suave)}
.bj-mas label{display:flex;flex-direction:column;gap:4px;margin:4px 0 8px}
.bj-mas input{min-height:44px;max-width:12em}
.bj-mas .botones{margin:4px 0 0}
.bj-plegado>summary{min-height:44px;display:flex;align-items:center;cursor:pointer;font-weight:600}
.bj-aviso{border:1px dashed var(--t-ojo);border-radius:10px;padding:10px 12px;font-size:14px;background:var(--caja)}
`.trim();

const mes = (p) => (p ? mesCorto(p) : "sin mes");
const enPlural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/** Un renglón: cuenta y mes, su estado en palabras, lo que le pasó y, chico, el nombre del PDF. */
function renglon(f, { opciones = "" } = {}) {
  const nombre = nombreDeCarpeta(f.cuenta);
  const estado = NOMBRES_DE_ESTADO_DE_CARGA[f.estado];
  const detalle = detalleDe(f);
  const archivos = f.archivos.length ? `<p class="bj-archivo">${f.archivos.map(esc).join(" · ")}</p>` : "";
  return `<li data-estado="${esc(f.estado)}"${f.motivo ? ` data-motivo="${esc(f.motivo)}"` : ""}>
<div class="bj-cab"><span class="bj-que"><b>${esc(nombre)}</b> · ${esc(mes(f.periodo))}</span><span class="bj-estado ${esc(f.estado)}">${esc(estado)}</span></div>
${detalle}
${archivos}
${opciones}
</li>`;
}

/** Lo que le pasa a un renglón, en una o dos frases (y el enlace para arreglarlo, si lo hay). */
function detalleDe(f) {
  const otro = f.otro_cargado ? " Ya hay otro estado de este mes cargado." : "";
  if (f.estado === "cargado") {
    return f.resultado ? `<p class="bj-detalle">${esc(fraseDeResultado({ ...f.resultado, via: f.via }))}</p>` : "";
  }
  if (f.estado === "listo") {
    return `<p class="bj-detalle">${f.via === "ocr" ? "Viene de una imagen: se lee aparte y tarda unos minutos." : "Se lee en segundos."}${esc(otro)}</p>`;
  }
  if (f.estado === "cargando") {
    const t = f.turno;
    const texto = t.ahora
      ? `Leyendo ahora (${t.n} de ${t.de}).${f.via === "ocr" ? " Viene de una imagen: tarda unos minutos." : ""}`
      : `Espera su turno (${t.n} de ${t.de}).`;
    return `<p class="bj-detalle">${esc(texto)}</p>`;
  }
  const p = porQueNoSePudo(f.motivo);
  const corregir = p.corregir && f.alias && f.periodo
    ? `<a class="bj-enlace" href="${RUTAS.corregir}?institucion=${esc(encodeURIComponent(f.alias))}&amp;periodo=${esc(f.periodo)}">Revisar este mes →</a>`
    : "";
  return `<p class="bj-detalle">${esc(p.porque)} ${esc(p.haz)}${esc(otro)}</p>${corregir}`;
}

/** Lo que viaja para pedir UN estado: su identidad del plan (alias, mes y vía), nada más. */
const pedidoDe = (f) => `${oculto("alias", f.alias)}${oculto("periodo", f.periodo)}${oculto("via", f.via)}`;

/** La opción secundaria de un renglón: cargar sólo ése, o volver a intentarlo (con día de corte). */
function opcionesDe(f, { sinCarga }) {
  if (sinCarga) return "";
  if (f.estado === "listo") {
    return `<details class="bj-mas"><summary>Más opciones</summary>
<form method="post" action="${RUTAS.bandejaCargarSimular}#bandeja">${pedidoDe(f)}<div class="botones"><button class="otra" type="submit">Cargar sólo este</button></div></form>
</details>`;
  }
  if (f.estado === "no-se-pudo" && f.origen === "carga" && porQueNoSePudo(f.motivo).ocr) {
    return `<form method="post" action="${RUTAS.bandejaCargarSimular}#bandeja">${oculto("alias", f.alias)}${oculto("periodo", f.periodo)}${oculto("via", "ocr")}<div class="botones"><button class="otra" type="submit">Leer por OCR</button></div></form>`;
  }
  if (f.estado === "no-se-pudo" && f.origen === "carga") {
    return `<details class="bj-mas"><summary>Intentarlo otra vez</summary>
<form method="post" action="${RUTAS.bandejaCargarSimular}#bandeja">${pedidoDe(f)}
<label>Día de corte de la tarjeta (opcional) <input name="corte" inputmode="numeric" maxlength="2"></label>
<div class="botones"><button class="otra" type="submit">Intentarlo otra vez</button></div></form>
</details>`;
  }
  return "";
}

/** La línea de arriba y el botón «Cargar todo». */
function resumen(e, cuentas) {
  const pr = e.progreso;
  const enCurso = pr?.estado === "en-curso";
  let titulo;
  if (enCurso) titulo = `Cargando ${Math.min(pr.hechos + 1, pr.de)} de ${pr.de}…`;
  else if (cuentas.listo) titulo = `${enPlural(cuentas.listo, "estado de cuenta listo", "estados de cuenta listos")} para cargar`;
  else if (cuentas["no-se-pudo"]) titulo = "Nada más listo para cargar";
  else if (cuentas.cargado) titulo = "Todo está cargado";
  else titulo = "Todavía no hay estados de cuenta";
  const conteos = [
    cuentas.cargando ? `<li><b>${cuentas.cargando}</b> cargando</li>` : "",
    cuentas.listo ? `<li><b>${cuentas.listo}</b> ${cuentas.listo === 1 ? "listo" : "listos"} para cargar</li>` : "",
    cuentas["no-se-pudo"] ? `<li><b>${cuentas["no-se-pudo"]}</b> no se ${cuentas["no-se-pudo"] === 1 ? "pudo" : "pudieron"} cargar</li>` : "",
    cuentas.cargado ? `<li><b>${cuentas.cargado}</b> ${cuentas.cargado === 1 ? "cargado" : "cargados"}</li>` : "",
  ].filter(Boolean).join("");
  const enCursoNota = enCurso
    ? `<p class="bj-nota">Se cargan de uno en uno; los que vienen de una imagen tardan unos minutos cada uno. Esta página se actualiza sola: puedes dejarla abierta o volver después.</p>`
    : "";
  const ultima = pr?.estado === "terminada"
    ? `<p>Última carga: ${pr.entraron} de ${pr.de} ${pr.de === 1 ? "entró" : "entraron"}.${pr.no_entraron ? ` ${enPlural(pr.no_entraron, "no se pudo", "no se pudieron")}: abajo dice por qué.` : ""}</p>`
    : "";
  const t = e.todo;
  const conImagen = t ? t.items.filter((d) => d.via === "ocr").length : 0;
  const boton = t
    ? `<form method="post" action="${RUTAS.bandejaCargarGuardar}#bandeja">${oculto("todo", "1")}${oculto("token", t.token)}<div class="botones"><button type="submit">Cargar todo (${t.items.length})</button></div></form>
<p class="bj-nota">${conImagen && conImagen < t.items.length ? `Primero los que se leen en segundos y después, de uno en uno, ${conImagen === 1 ? "el que viene" : `los ${conImagen} que vienen`} de una imagen (unos minutos cada uno).` : conImagen ? "Vienen de una imagen: se leen de uno en uno y tardan unos minutos cada uno." : "Se leen en segundos, de uno en uno."} Lo que no se pueda cargar no se guarda y te decimos por qué.</p>`
    : "";
  return `<section class="caja bj-resumen" data-resumen>
<h2>${esc(titulo)}</h2>
${conteos ? `<ul class="bj-cuentas">${conteos}</ul>` : ""}
${enCursoNota}${ultima}${boton}
</section>`;
}

/** Los PDF nuevos de la bandeja, antes de ir a su carpeta: «acomodar» (simular) y «acomodar ya». */
function seccionBandeja(e) {
  const o = e.ordenar;
  if (!o || !(o.clasificados.length + o.pendientes.length)) return "";
  const clas = o.clasificados.map((c) => `<li data-estado="por-acomodar"><div class="bj-cab"><span class="bj-que"><b>${esc(nombreDeCarpeta(c.destino))}</b> · ${esc(mes(c.periodo))}</span></div><p class="bj-archivo">${esc(c.archivo)}</p></li>`).join("\n");
  const pend = o.pendientes.map((p) => `<li data-pendiente="${esc(p.motivo)}"><div class="bj-cab"><span class="bj-que"><b>No sabemos de qué cuenta es</b></span><span class="bj-estado no-se-pudo">Se queda en tu bandeja</span></div><p class="bj-detalle">${esc(p.glosa[0].toUpperCase() + p.glosa.slice(1))}.</p><p class="bj-archivo">${esc(p.archivo)}</p></li>`).join("\n");
  const acomodar = o.clasificados.length && !e.mover?.ok
    ? `<form method="post" action="${RUTAS.bandejaOrdenarSimular}#bandeja"><div class="botones"><button type="submit">Acomodar ${enPlural(o.clasificados.length, "PDF", "PDF")} en su carpeta</button></div></form>`
    : "";
  const sinTexto = o.pdftotext === false ? `<p class="bj-aviso">A la Mac le falta una herramienta para leer PDF: lo que no se reconozca se queda en tu bandeja.</p>` : "";
  return `<section class="caja">
<h2>Nuevos en tu bandeja</h2>
<p class="bj-nota">Antes de cargarlos, cada PDF va a la carpeta de su cuenta. Lo que no se reconoce con certeza se queda aquí.</p>
${sinTexto}
<ul class="bj-lista">
${clas}
${pend}
</ul>
${acomodar}
</section>`;
}

/** Lo que se va a acomodar, con su «acomodar ya». */
function panelMover(m) {
  if (!m?.ok) return "";
  return `<section class="caja" data-panel="mover">
<h2>¿Acomodar ${enPlural(m.clasificados.length, "PDF", "PDF")}?</h2>
<ul class="bj-lista">
${m.clasificados.map((c) => `<li><div class="bj-cab"><span class="bj-que"><b>${esc(nombreDeCarpeta(c.destino))}</b> · ${esc(mes(c.periodo))}</span></div><p class="bj-archivo">${esc(c.archivo)}</p></li>`).join("\n")}
</ul>
<form method="post" action="${RUTAS.bandejaOrdenarGuardar}#bandeja">${oculto("token", m.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">✓ Acomodar ya</button></div>
</form>
<p class="bj-nota">Se mueven, no se copian ni se borran, y nunca reemplazan a otro archivo.</p>
</section>`;
}

/** Los campos del pedido, ocultos, para el «cargar ya» (los MISMOS que se simularon). */
function pedidoOculto(p) {
  if (p.todo) return oculto("todo", "1");
  return [oculto("alias", p.alias), oculto("periodo", p.periodo), oculto("via", p.via),
    p.corte != null ? oculto("corte", String(p.corte)) : "", p.dpi != null ? oculto("dpi", String(p.dpi)) : ""].join("");
}

/** Lo que se va a cargar al pedir UNO, con su «cargar ya». */
function panelCarga(c) {
  if (!c?.ok) return "";
  const ocr = c.items.some((d) => d.via === "ocr");
  return `<section class="caja" data-panel="carga">
<h2>¿Cargar ${c.items.length === 1 ? "este estado de cuenta" : `${c.items.length} estados de cuenta`}?</h2>
<ul class="bj-lista">
${c.items.map((d) => `<li><div class="bj-cab"><span class="bj-que"><b>${esc(nombreDeCarpeta(d.cuenta ?? d.institucion))}</b> · ${esc(mes(d.periodo))}</span></div><p class="bj-archivo">${esc(d.archivo)}</p></li>`).join("\n")}
</ul>
${c.pedido.corte != null ? `<p class="bj-nota">Con día de corte ${esc(String(c.pedido.corte))}.</p>` : ""}
${ocr ? `<p class="bj-nota">Viene de una imagen: tarda unos minutos y, aunque cuadre, confirma después el saldo con tu estado.</p>` : ""}
<form method="post" action="${RUTAS.bandejaCargarGuardar}#bandeja">${pedidoOculto(c.pedido)}${oculto("token", c.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">✓ Cargar ya</button></div>
</form>
</section>`;
}

/** Los avisos de un acto que se negó, en palabras (el motivo, en `data-hueco`). */
const avisos = (huecos) => huecos.map((h) => `<p class="bj-aviso" data-hueco="${esc(h.clase)}"${h.detalle ? ` title="${esc(h.detalle)}"` : ""}>${esc(avisoDeCarga(h.clase))}</p>`).join("\n");

/** El acuse del viaje de la bandeja, en una frase. */
export function textoDeMover(a) {
  const quedan = a.pendientes?.length ?? 0;
  return `✓ ${a.movidos} PDF movido${a.movidos === 1 ? "" : "s"} a la carpeta de su banco${quedan ? ` · ${quedan} se queda${quedan === 1 ? "" : "n"} en la bandeja (abajo, por qué)` : ""}.`;
}

/** El acuse de una carga, con la cuenta de la terminal (lo usa «Tus estados de cuenta»). */
export function textoDeCarga(a) {
  const total = a.ingeridos + a.rechazados;
  return `resumen: ${a.ingeridos} ingerido${a.ingeridos === 1 ? "" : "s"} · ${a.rechazados} rechazado${a.rechazados === 1 ? "" : "s"} de ${total}.${a.rechazados ? " Lo que no entró sigue fuera, con su motivo: nada se forzó." : ""}`;
}

/** La bandeja ya no es una pantalla: es el bloque de «Tus estados de cuenta» que lista lo cargado y lo pendiente. */
export function bloqueBandeja(e) {
  const filas = e.filas ?? [];
  const cuentas = { cargando: 0, "no-se-pudo": 0, listo: 0, cargado: 0 };
  for (const f of filas) cuentas[f.estado]++;
  const enCurso = e.progreso?.estado === "en-curso";
  // Mientras carga no se ofrece otra carga: el botón esperaría su turno detrás del candado.
  const sinCarga = enCurso;
  const pendientes = filas.filter((f) => f.estado !== "cargado");
  const recien = filas.filter((f) => f.estado === "cargado" && f.resultado);
  const antes = filas.filter((f) => f.estado === "cargado" && !f.resultado);
  const lista = (xs) => `<ul class="bj-lista">\n${xs.map((f) => renglon(f, { opciones: opcionesDe(f, { sinCarga }) })).join("\n")}\n</ul>`;
  const secciones = [
    // Los de la página y los de una simulación negada (acomodar o cargar uno), todos arriba.
    avisos([...(e.huecos ?? []), ...(e.mover?.ok === false ? e.mover.huecos : []), ...(e.carga?.ok === false ? e.carga.huecos : [])]),
    panelMover(e.mover),
    panelCarga(e.carga),
    e.filas ? resumen(e, cuentas) : "",
    seccionBandeja(e),
    pendientes.length ? `<section class="caja"><h2>Por cargar</h2>${lista(pendientes)}</section>` : "",
    recien.length ? `<section class="caja"><h2>Recién cargados</h2>${lista(recien)}</section>` : "",
    antes.length ? `<section class="caja"><details class="bj-plegado"><summary>${recien.length ? "Cargados antes" : "Ya cargados"} (${antes.length})</summary>${lista(antes)}</details></section>` : "",
  ];
  return { html: `<div class="bj-hoja" id="bandeja">${secciones.filter(Boolean).join("\n")}</div>`, css: CSS_BANDEJA, enCurso };
}
