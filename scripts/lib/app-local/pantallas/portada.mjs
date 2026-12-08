// app-local/pantallas/portada — la PRIMERA pantalla. Vista PURA (SPEC-app-local§7, §11).
//
// PP2: la clasificación vive dentro de Tu gasto; aquí sólo se orienta y se pone al día.
//
// «Los Huecos» ya no es otra app (D-8, recibo 0319): es una pantalla de ésta. Desde I2 (recibo 0385)
// se llega a ella, a la bandeja y a corregir desde la puesta a punto, no desde aquí.

import { esc, franja, panel } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina } from "./marco.mjs";

// LA CARA (fila 14 del plan de la comparación con el diseño, recibo 0370): las tareas son PANELES del
// kit agrupados en franjas, y cada conteo es un CHIP (píldora sobre papel, el número en mono, «→» si
// lleva a una pantalla), en vez de doce enlaces subrayados. Cada renglón ENTERO es el enlace: un
// tocable de 44 px con su nombre en frase y una glosa de una línea. Las clases van prefijadas
// (`por-`): las de la hoja base (`.colas`, `.caja`, `.grid`) y las del tablero chocan.
const CSS_PORTADA = `
.por-lista{list-style:none;margin:0;padding:0}
.por-lista>li{border-top:1px solid var(--t-linea)}
.por-lista>li:first-child{border-top:0}
.por-lista a,.por-fila{display:flex;align-items:center;justify-content:space-between;gap:4px 12px;min-height:44px;padding:8px 0;color:var(--t-tinta);text-decoration:none;font-weight:600;font-size:15px}
.por-lista a:hover .por-ir,.por-lista a:hover .por-chip{border-color:var(--t-acento)}
.por-lista a:hover .por-que{text-decoration:underline;text-decoration-color:var(--t-linea);text-underline-offset:3px}
.por-que{display:flex;flex-direction:column;gap:2px;min-width:0}
.por-glosa{font-size:12px;font-weight:400;color:var(--t-suave);line-height:1.4}
.por-chip,.por-ir{display:inline-flex;align-items:center;gap:6px;flex:none;min-height:32px;padding:4px 12px;border:1px solid var(--t-linea);border-radius:999px;background:var(--t-bg);font-size:13px;font-weight:600;white-space:nowrap}
.por-chip .conteo{font-family:var(--t-mono);font-variant-numeric:tabular-nums;font-size:14px}
.por-ir{color:var(--t-acento)}
.por-fila .por-chip{color:var(--t-suave)}
`.trim();

/** Un renglón-ENLACE: el nombre en frase, su glosa y, a la derecha, el chip de conteo o «→». */
const tarea = (ruta, que, glosa, chip = `<span class="por-ir" aria-hidden="true">→</span>`) =>
  `<li><a href="${esc(ruta)}"><span class="por-que">${esc(que)}<span class="por-glosa">${esc(glosa)}</span></span>${chip}</a></li>`;
export function paginaPortada(e) {
  // EL TABLERO VA PRIMERO (pedido del capitán 2026-10-07): es lo que se mira cada día. Esta portada
  // sigue sin cifras: el tablero las lleva en SU página, detrás de la misma cookie.
  const mirar = panel("Mirar", "con montos, en su página", `<ul class="por-lista">
${tarea(RUTAS.tablero, "Tablero del hogar", "hoy, los próximos 7 días, la deuda por cuenta, el gasto libre del mes y lo que espera de ti")}
${tarea(RUTAS.gasto, "Tu gasto", "en qué se fue, semana a semana y mes a mes")}
${tarea(RUTAS.presupuesto, "Plan", "el tope del mes, lo gastado contra tu referencia y un escenario para mover tu plan")}
${tarea(RUTAS.semana, "Tu semana", "la revisión de catorce días")}
</ul>`);
  const registrar = panel("Registrar", "lo que el tablero no sabe solo", `<ul class="por-lista">
${tarea(RUTAS.pagos, "Ya lo pagué", "marcar un pago hecho")}
${tarea(RUTAS.anotar, "Actualizar hoy", "anotar compras o aportar actividad desde CSV")}
${tarea(RUTAS.etiquetas, "Tus etiquetas", "para quién fue una compra y quién la hizo (padres · mía · hermano)")}
${tarea(RUTAS.asesorPropuestas, "Propuestas del asesor", "revisar y aplicar una por una")}
${tarea(RUTAS.historial, "Historial de cambios", "quién guardó qué y cuándo, sin montos ni descripciones")}
${tarea(RUTAS.aparatos, "Aparatos del hogar", "emparejar un teléfono con un código QR y ver quién entra")}
</ul>`);
  // I2 (recibo 0385): UNA puerta para ponerse al día. Bandeja, corregir y Los Huecos dejan de ser tres
  // decisiones de entrada: la puesta a punto dice cuál toca y lleva a ella.
  const estados = panel("Ponerte al día", "estados, documentos y datos que faltan", `<ul class="por-lista">
${tarea(RUTAS.registro, "Puesta a punto", "una cosa a la vez: tu siguiente paso, por persona")}
</ul>`);
  const cuerpo = `${franja("por-dia", "Lo de cada día", "mirar y registrar", `<div class="k-par">${mirar}${registrar}</div>`)}
${franja("por-estados", "Ponerte al día", "lo que llega del banco y lo que falta", estados)}`;
  return pagina({
    titulo: "finco · app local",
    encabezado: "Tus tareas",
    ceja: "Finanzas del hogar",
    css: CSS_PORTADA,
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}

export function paginaApagada() {
  return pagina({
    titulo: "finco · apagada",
    encabezado: "La app se apagó",
    ceja: "Finanzas del hogar",
    cuerpo: `<p class="meta">Esta pestaña ya no responde: ciérrala.</p><p class="meta">Para volver, haz doble clic en el icono «finco».</p>`,
    sinCabeza: true,
  });
}

export function paginaRechazo(e) {
  return pagina({
    titulo: "finco · no se pudo",
    encabezado: e.titulo ?? "No se pudo",
    cuerpo: `<p class="meta">Nada se escribió.</p><p><a href="${RUTAS.portada}">volver a la portada</a></p>`,
    huecos: e.huecos ?? [],
  });
}
