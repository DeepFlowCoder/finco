// graficas — las gráficas SVG de «salir de deudas» (plan §6, PR-3). PURA: modelo → `<svg>`.
//
// QUÉ ES. Seis funciones que dibujan las gráficas del plan de salida de deudas como SVG INLINE,
// sin `<script>`, sin `src=`, sin `://` y sin nada de afuera: la misma promesa de `pagina-local.mjs`.
// Cada función recibe DATOS YA ARMADOS (listas de números con sus etiquetas) y devuelve un
// `<figure>` con su `<figcaption>`, su `<svg>` y su leyenda. No importa ni el dominio ni `node:fs`:
// un test de SINTAXIS lo fija, como en `pagos-pantalla.mjs`.
//
// LA REGLA QUE LAS SEIS RESPETAN (tablero-investigacion §3 y §8): el color solo no sostiene el
// estado — cada serie lleva su nombre en la leyenda y su `<title>` en el SVG — y **un hueco se
// dibuja como hueco, nunca se rellena**: un dato ausente es un marcador hueco, una barra punteada
// o un quiebre en la línea, jamás un cero pintado como si se hubiera medido. Un cero mudo dice
// «no sé de nada»; un hueco dice «acá no hay dato», y son dos afirmaciones opuestas.
//
// LOS MONTOS SE ENMASCARAN POR CONSTRUCCIÓN: `montos=false` deja TODA cifra fuera — las marcas del
// eje y los `<title>` salen `·····`, jamás un peso. La superficie decide si los permite (la app del
// capitán por su cookie; la puerta del teléfono por `--montos`). Acá el permiso viaja explícito.

import { esc, ANCHOS_DE_GRAFICA, pesosRedondos } from "./pagina-local.mjs";
import { pesos } from "./pesos.mjs";
import { mesLargo, mesCorto } from "./fecha-palabras.mjs";

const MASCARA = "·····";

/**
 * EL COLOR DE CADA CUBETA DE GASTO, uno para toda gráfica (el tablero, la puerta del teléfono): los
 * tokens de categoría del sistema de diseño (`TOKENS_DE_CATEGORIA`, declarados en `CSS_GRAFICAS`).
 * Una gráfica que pintara «recortable» de otro color diría otra cosa con el mismo nombre;
 * `identidad-app.test.mjs` §IDENTIDAD-2 lo falsa.
 */
export const COLOR_DE_CUBETA = Object.freeze({
  necesario: "var(--t-nec)",
  recortable: "var(--t-cut)",
  mixto: "var(--t-mix)",
  "sin-categoria": "var(--t-unk)",
  deuda: "var(--t-deu)",
});

/** Un importe corto para las marcas del eje: `$1.2k`, `$98` — escala, no el número exacto. */
export function pesosCortos(centavos) {
  const v = centavos / 100;
  const abs = Math.abs(v);
  const signo = v < 0 ? "−" : "";
  if (abs >= 1000) return `${signo}$${(abs / 1000).toFixed(abs >= 10000 ? 0 : 1)}k`;
  return `${signo}$${Math.round(abs)}`;
}

const rotuloDe = (montos, c) => (montos ? pesosCortos(c) : MASCARA);
const tituloDe = (montos, c) => (montos ? pesos(c) : MASCARA);

/** Una serie con sus puntos SÓLO donde hay dato: los `null` quiebran la línea (no se rellenan). */
function segmentos(datos) {
  const segs = [];
  let cur = [];
  datos.forEach((v, i) => {
    if (Number.isFinite(v)) cur.push({ i, v });
    else if (cur.length) { segs.push(cur); cur = []; }
  });
  if (cur.length) segs.push(cur);
  return segs;
}

// An SVG scales its text with its box, so one viewBox shown at two container widths draws the same
// label at 13 and at 18 px. The chart is drawn once per width in ANCHOS_DE_GRAFICA, each at scale 1, and
// CSS_GRAFICAS shows the widest drawing that fits its container.
function porAncho(dibujar) {
  return ({ ancho: _, ...opciones }) => {
    const hechas = ANCHOS_DE_GRAFICA.map((ancho) => dibujar({ ...opciones, ancho, alto: opciones.alto ? Math.round(opciones.alto * (ancho < 400 ? 0.9 : 1)) : undefined }));
    const svgs = hechas.map((h) => /<svg [\s\S]*<\/svg>/.exec(h));
    if (!svgs.at(-1)) return hechas.at(-1);
    const juntos = svgs.map((m, i) => m[0].replace("<svg ", `<svg class="gv" data-ancho="${ANCHOS_DE_GRAFICA[i]}" `)).join("");
    // Con función: un «$1,000» del SVG no es un patrón de reemplazo.
    return hechas.at(-1).replace(svgs.at(-1)[0], () => juntos);
  };
}

/** Four ticks at most: 0 and three steps of 1, 2, 2.5 or 5 times a power of ten (in pesos) that cover `max`. */
function escalaDe(max) {
  const pesosMax = Math.max(1, max / 100);
  for (let e = 0; ; e++) {
    for (const m of [1, 2, 2.5, 5]) {
      const paso = m * 10 ** e;
      if (paso * 3 >= pesosMax) return { paso: paso * 100, tope: paso * 300 };
    }
  }
}

function figura({ titulo, svg, leyenda = "", nota = null, sinTitulo = false }) {
  // `sinTitulo`: el panel que hospeda la figura YA la titula — repetirlo adentro es la diferencia 8
  // del informe de la comparación (GO 2026-11-18). El `aria-label` del `<svg>` la sigue nombrando.
  const cap = sinTitulo ? "" : `<figcaption>${esc(titulo)}</figcaption>`;
  return `<figure class="grafica">${cap}${svg}${leyenda}${nota ? `<p class="nota">${nota}</p>` : ""}</figure>`;
}

/** Una figura que NO tiene datos: se DECLARA, jamás se dibuja un eje con ceros. */
export function figuraVacia({ titulo, motivo, sinTitulo = false }) {
  const cap = sinTitulo ? "" : `<figcaption>${esc(titulo)}</figcaption>`;
  return `<figure class="grafica">${cap}<p class="hueco-g">⊘ sin datos — ${esc(motivo)}</p></figure>`;
}

// Reserve space from the last period backwards: blindly adding the last tick after a
// fixed stride can leave it one point away from the previous date. Allow 9 SVG units per
// character at 13 px, plus a gap. Only labels are thinned, never samples or their positions.
function periodLabels(labels, x, y, width) {
  const result = [];
  let limit = width;
  for (let i = labels.length - 1; i >= 0; i--) {
    const text = String(labels[i] ?? "");
    if (!text) continue;
    const room = text.length * 9;
    const at = x(i);
    const end = at + room / 2 > width;
    const left = at - (end ? room : room / 2);
    if (left + room > limit || left < 0) continue;
    result.push(`<text x="${at.toFixed(1)}" y="${y}" text-anchor="${end ? "end" : "middle"}" fill="var(--suave)">${esc(text)}</text>`);
    limit = left - 8;
  }
  return result.reverse().join("");
}

// ── 1 · barras apiladas (ingreso contra gasto · gasto por cubeta · liberación de MSI) ────────

/**
 * Barras apiladas por mes, con una línea opcional (el ingreso recurrente). Cada serie es una
 * cubeta; `datos[i] === null` deja ese mes sin esa cubeta (un hueco), no un cero.
 *
 * LOS HUECOS: un mes de `huecos` SIN barras (no hay estado) se dibuja como un tramo corto punteado al
 * pie con la palabra «sin estado» — un hueco dibujado que no es un cero ni una barra llena. Uno CON
 * barras («a medio ingerir») conserva sus barras y lleva un contorno punteado alrededor de ellas.
 * `actuales` son los índices de los meses EN CURSO o PROVISIONALES: barras al 55 %, `*` en la marca y su
 * monto encima (la marca se queda y el monto se dice). `linea` dibuja su línea SÓLO sobre los puntos
 * con dato; `linea.etiqueta` la rotula arriba a la izquierda y la saca de la leyenda.
 *
 * LOS RÓTULOS CON CIFRA (sólo con `montos`): `rotuloGasto` pone «$X al mes» sobre la barra de un mes
 * COMPLETO cuyo total es la mediana de los completos — una barra ya dibujada, ninguna cifra nueva.
 * `anotacion` ({ cifra, texto }) dice el punto de la gráfica con una cifra QUE UN JUEZ YA DICE y que
 * llega ya formateada: la gráfica nunca la calcula. Sin `linea`, sin rótulo de gasto o sin
 * `anotacion`, no hay anotación.
 * `series[].atributo` (opcional) se inserta literal en cada `<rect>` de la serie y `sinLeyenda` calla
 * la leyenda: «Tu gasto» apila una serie por categoría y la nombra con sus chips «Ver sólo:».
 */
function dibujarBarrasApiladas({ meses, series, linea = null, titulo, montos = false, huecos = [], etiquetas = null, actuales = [], sinTitulo = false, sinLeyenda = false, rotuloGasto = false, anotacion = null, ancho = 640, alto = 220 }) {
  if (!meses.length) return figuraVacia({ titulo, motivo: "no hay meses con datos en la ventana.", sinTitulo });
  const valor = (s, i) => (Number.isFinite(s.datos[i]) ? s.datos[i] : 0);
  const totales = meses.map((_, i) => series.reduce((a, s) => a + valor(s, i), 0));
  const lineaVals = linea ? linea.datos.filter(Number.isFinite) : [];
  const { paso, tope } = escalaDe(Math.max(1, ...totales, ...lineaVals));
  const marcas = [0, 1, 2, 3].map((k) => k * paso);
  const padL = 12 + 7.5 * Math.max(...marcas.map((c) => rotuloDe(montos, c).length)), padR = 8, padT = 30, padB = 28;
  const w = ancho - padL - padR, h = alto - padT - padB;
  const y = (v) => padT + h - (v / tope) * h;
  const ranura = w / meses.length;
  const bw = Math.max(6, ranura * 0.68);
  const x = (i) => padL + (i + 0.5) * ranura - bw / 2;
  const cx = (i) => x(i) + bw / 2;
  const ticks = marcas.map((c) =>
    `<line x1="${padL}" x2="${ancho - padR}" y1="${y(c).toFixed(1)}" y2="${y(c).toFixed(1)}" stroke="${c === 0 ? "var(--suave)" : "var(--linea)"}" stroke-width="1"/>`
    + `<text x="${padL - 6}" y="${(y(c) + 4).toFixed(1)}" text-anchor="end" fill="var(--suave)">${esc(rotuloDe(montos, c))}</text>`).join("");
  const sinBarras = (i) => totales[i] <= 0;
  const esHueco = (i) => huecos.some((hc) => hc.indice === i);
  let barras = "";
  meses.forEach((m, i) => {
    let acum = 0;
    const actual = actuales.includes(i);
    for (const s of series) {
      const v = valor(s, i);
      if (v <= 0) continue;
      const op = (s.opacidad ?? 1) * (actual ? 0.55 : 1);
      barras += `<rect x="${x(i).toFixed(1)}" y="${y(acum + v).toFixed(1)}" width="${bw.toFixed(1)}" height="${(y(acum) - y(acum + v)).toFixed(1)}" fill="${esc(s.color)}"${op === 1 ? "" : ` opacity="${op}"`}${s.atributo ? ` ${s.atributo}` : ""}><title>${esc(`${mesLargo(m)} · ${s.nombre}: ${tituloDe(montos, v)}`)}</title></rect>`;
      acum += v;
    }
    const hc = huecos.find((k) => k.indice === i);
    if (hc && sinBarras(i)) {
      barras += `<rect x="${x(i).toFixed(1)}" y="${(y(0) - 16).toFixed(1)}" width="${bw.toFixed(1)}" height="16" fill="none" stroke="var(--suave)" stroke-dasharray="3 3"><title>${esc(`${mesLargo(m)}: ${hc.motivo}`)}</title></rect>`;
    } else if (hc) {
      barras += `<rect x="${(x(i) - 1).toFixed(1)}" y="${(y(acum) - 1).toFixed(1)}" width="${(bw + 2).toFixed(1)}" height="${(y(0) - y(acum) + 1).toFixed(1)}" fill="none" stroke="var(--suave)" stroke-dasharray="3 3"><title>${esc(`${mesLargo(m)}: ${hc.motivo}`)}</title></rect>`;
    }
    // Un mes provisional conserva su marca (55 % y «*») y DICE su monto.
    if (actual && montos && acum > 0) barras += `<text x="${cx(i).toFixed(1)}" y="${(y(acum) - 6).toFixed(1)}" text-anchor="middle" fill="var(--suave)">${esc(pesosRedondos(acum))}</text>`;
  });
  // «sin estado» una vez por tramo de meses vacíos seguidos.
  const vacios = meses.map((_, i) => i).filter((i) => esHueco(i) && sinBarras(i));
  for (let k = 0; k < vacios.length;) {
    let f = k;
    while (f + 1 < vacios.length && vacios[f + 1] === vacios[f] + 1) f++;
    const centro = (cx(vacios[k]) + cx(vacios[f])) / 2;
    const ancla = centro - 32 < padL ? "start" : centro + 32 > ancho - padR ? "end" : "middle";
    barras += `<text class="g-r" x="${(ancla === "start" ? padL : ancla === "end" ? ancho - padR : centro).toFixed(1)}" y="${(y(0) - 22).toFixed(1)}" text-anchor="${ancla}" fill="var(--suave)">sin estado</text>`;
    k = f + 1;
  }
  const fechas = meses.map((m, i) => `${etiquetas?.[i] ?? mesCorto(m)}${actuales.includes(i) ? "*" : ""}`);
  barras += periodLabels(fechas, cx, alto - 8, ancho);
  // Un `<polyline>` POR segmento: donde hay un `null` la línea SE QUIEBRA — jamás un puente entre
  // los vecinos (rellenar el hueco es el defecto que esta lib existe para impedir).
  const lin = linea && linea.datos.some(Number.isFinite)
    ? segmentos(linea.datos).map((sg) => `<polyline fill="none" stroke="${esc(linea.color)}" stroke-width="2" stroke-dasharray="${linea.punteada ? "6 4" : "0"}" points="${sg.map((p) => `${cx(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")}"><title>${esc(linea.nombre)}</title></polyline>`).join("")
    : "";
  const primeroDeLinea = linea ? linea.datos.findIndex(Number.isFinite) : -1;
  // A provisional month's amount sits just over its bar; when it lands on the line's label (the bar
  // reaches the line), the label rises one text line instead of printing over the amount.
  let yRotulo = primeroDeLinea >= 0 ? y(linea.datos[primeroDeLinea]) - 7 : 0;
  if (linea?.etiqueta && primeroDeLinea >= 0) {
    const finLinea = padL + linea.etiqueta.length * 7.8;
    const choca = actuales.some((i) => totales[i] > 0 && cx(i) - 27 < finLinea && Math.abs(y(totales[i]) - 6 - yRotulo) < 16);
    if (choca) yRotulo = Math.max(14, yRotulo - 18);
  }
  const rotuloLinea = linea?.etiqueta && montos && primeroDeLinea >= 0
    ? `<text class="g-r" x="${padL}" y="${yRotulo.toFixed(1)}" fill="var(--tinta)">${esc(linea.etiqueta)}</text>`
    : "";
  // La barra que carga el rótulo del gasto: el mes completo de total mediano.
  const completos = meses.map((_, i) => i).filter((i) => !sinBarras(i) && !actuales.includes(i) && !esHueco(i));
  const tipico = [...completos].sort((a, b) => totales[a] - totales[b])[Math.floor((completos.length - 1) / 2)];
  let rotuloMes = "", anota = "";
  if (rotuloGasto && montos && tipico !== undefined) {
    const px = cx(tipico), ancla = px - 52 < padL ? "start" : px + 52 > ancho - padR ? "end" : "middle";
    rotuloMes = `<text class="g-fuerte" x="${(ancla === "start" ? padL : ancla === "end" ? ancho - padR : px).toFixed(1)}" y="${(y(totales[tipico]) - 6).toFixed(1)}" text-anchor="${ancla}" fill="var(--tinta)">${esc(`${pesosRedondos(totales[tipico])} al mes`)}</text>`;
  }
  const yLinea = linea && primeroDeLinea >= 0 ? y(linea.datos[primeroDeLinea]) : null;
  if (anotacion && montos && yLinea !== null && tipico !== undefined) {
    const px = cx(tipico), yAbajo = y(totales[tipico]) - 26, largo = yAbajo - yLinea - 4;
    const derecha = ancho - padR - px - 10, izquierda = px - 10 - padL;
    const alDerecho = derecha >= izquierda, libre = Math.max(derecha, izquierda);
    // The label degrades by space: figure and text wrapped, figure alone, or the bracket alone.
    const porLinea = Math.max(1, Math.floor(libre / 6.8));
    const partes = String(anotacion.texto ?? "").split(" ").reduce((acc, pal) => {
      const ult = acc.at(-1);
      if (ult !== undefined && (ult + " " + pal).length <= porLinea) acc[acc.length - 1] = `${ult} ${pal}`; else acc.push(pal);
      return acc;
    }, []);
    const lineas = [{ t: anotacion.cifra, f: true }, ...partes.map((t) => ({ t, f: false }))];
    const cabe = (n) => n * 17 <= largo;
    let usadas = lineas;
    while (usadas.length > 1 && (!cabe(usadas.length) || usadas.some((l) => l.t.length * 7 > libre))) usadas = usadas.slice(0, -1);
    const pone = cabe(usadas.length) && usadas.every((l) => l.t.length * (l.f ? 7.8 : 6.8) <= libre);
    anota = `<line x1="${px.toFixed(1)}" x2="${px.toFixed(1)}" y1="${(yLinea + 3).toFixed(1)}" y2="${yAbajo.toFixed(1)}" stroke="var(--acento)" stroke-width="1.5"><title>${esc(`${anotacion.cifra} ${anotacion.texto ?? ""}`.trim())}</title></line>`;
    if (pone) {
      const y0 = yLinea + 3 + (largo - usadas.length * 17) / 2 + 13;
      anota += usadas.map((l, k) => `<text class="${l.f ? "g-fuerte" : "g-r"}" x="${(alDerecho ? px + 8 : px - 8).toFixed(1)}" y="${(y0 + k * 17).toFixed(1)}" text-anchor="${alDerecho ? "start" : "end"}" fill="var(--acento)">${esc(l.t)}</text>`).join("");
    }
  }
  // La línea sin rótulo (sin `montos` o sin `etiqueta`) vuelve a la leyenda: su nombre debe estar a la vista.
  const ley = [...series, ...(linea && !(linea.etiqueta && montos) ? [linea] : [])]
    .map((s) => `<span class="ley"><i style="background:${esc(s.color)}"></i>${esc(s.nombre)}</span>`).join("");
  return figura({ titulo, svg: `<svg viewBox="0 0 ${ancho} ${alto}" width="100%" role="img" aria-label="${esc(titulo)}">${ticks}${barras}${lin}${rotuloLinea}${anota}${rotuloMes}</svg>`, leyenda: sinLeyenda ? "" : `<div class="leyenda">${ley}</div>`, sinTitulo });
}

// ── 2 · líneas (deuda por mes + la proyección de cada nivel) ────────────────────────────────

/**
 * Una o varias líneas por mes. Cada `lineas[i].datos[j] === null` quiebra la línea en ese punto
 * (un hueco, no un puente entre vecinos); `ciegos` son los índices donde el mes es INCOMPLETO y se
 * dibujan con un marcador hueco. Sin un solo punto con dato, no hay línea.
 * `etiquetas` (opcional) reemplaza las marcas del eje (por defecto el mes en palabras, `mesCorto`);
 * `lineas[].atributo` (opcional) se inserta literal en cada `<polyline>` de la serie (un
 * `data-*` para que la página la identifique — el JS ACOTADO de `/gasto`, D-GASTO 2026-11-11).
 */
function dibujarLineas({ meses, etiquetas = null, lineas, titulo, montos = false, ancho = 640, alto = 240, sinLeyenda = false, parciales = [], sinTitulo = false }) {
  if (!meses.length || !lineas.some((l) => l.datos.some(Number.isFinite))) {
    return figuraVacia({ titulo, motivo: "no hay series con datos para dibujar." });
  }
  const padL = 56, padR = 12, padT = 24, padB = 34;
  const w = ancho - padL - padR, h = alto - padT - padB;
  const max = Math.max(1, ...lineas.flatMap((l) => l.datos.filter(Number.isFinite)));
  const y = (v) => padT + h - (v / max) * h;
  const x = (i) => padL + (i / Math.max(1, meses.length - 1)) * w;
  const ticks = [0, 0.5, 1].map((f) =>
    `<line x1="${padL}" x2="${ancho - padR}" y1="${y(max * f).toFixed(1)}" y2="${y(max * f).toFixed(1)}" stroke="var(--linea)"/>`
    + `<text x="${padL - 6}" y="${(y(max * f) + 4).toFixed(1)}" text-anchor="end" fill="var(--suave)">${esc(rotuloDe(montos, max * f))}</text>`).join("");
  const ejes = periodLabels(meses.map((m, i) => etiquetas?.[i] ?? mesCorto(m)), x, alto - 14, ancho);
  const cuerpo = lineas.map((l) => {
    // Un `<polyline>` POR segmento: el `null` QUIEBRA la línea, no se une con el vecino.
    const atributo = l.atributo ? ` ${l.atributo}` : "";
    const polis = segmentos(l.datos).map((s) => `<polyline fill="none" stroke="${esc(l.color)}" stroke-width="${l.grueso ?? 2}" stroke-dasharray="${esc(l.trazo ?? (l.punteada ? "6 4" : "0"))}"${atributo} points="${s.map((p) => `${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")}"><title>${esc(l.nombre)}</title></polyline>`).join("");
    const huecos = (l.ciegos ?? []).map((i) =>
      `<circle cx="${x(i).toFixed(1)}" cy="${y(l.datos[i] ?? 0).toFixed(1)}" r="4" fill="none" stroke="${esc(l.color)}" stroke-dasharray="2 2"><title>${esc(`${mesLargo(meses[i])}: incompleto`)}</title></circle>`).join("");
    const hitos = (l.hitos ?? []).filter((h) => Number.isFinite(l.datos[h.indice])).map((h) =>
      `<circle cx="${x(h.indice).toFixed(1)}" cy="${y(l.datos[h.indice]).toFixed(1)}" r="4" fill="var(--acento)"><title>${esc(`${mesLargo(meses[h.indice])}: ${h.texto}`)}</title></circle>`).join("");
    const ultimo = l.datos.findLastIndex(Number.isFinite);
    const etiqueta = l.etiqueta && ultimo >= 0 ? `<text class="g-r"${atributo} x="${x(ultimo).toFixed(1)}" y="${Math.max(padT + 10, y(l.datos[ultimo]) - 5).toFixed(1)}" text-anchor="end" fill="var(--tinta)">${esc(l.etiqueta)}</text>` : "";
    return `${polis}${huecos}${hitos}${etiqueta}`;
  }).join("");
  // Los subperiodos PARCIALES (sin observación completa) llevan una guía vertical punteada: el
  // equivalente, en una gráfica de líneas, del «aro» que no promete un dato completo (0349→v3).
  const guias = parciales.map((i) => `<line x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="${padT}" y2="${padT + h}" stroke="var(--linea)" stroke-dasharray="3 4"><title>${esc(`${mesLargo(meses[i])}: sin observación completa`)}</title></line>`).join("");
  const ley = lineas.map((l) => `<span class="ley"><i style="background:${esc(l.color)}"></i>${esc(l.nombre)}</span>`).join("");
  return figura({ titulo, svg: `<svg viewBox="0 0 ${ancho} ${alto}" width="100%" role="img" aria-label="${esc(titulo)}">${ticks}${guias}${cuerpo}${ejes}</svg>`, leyenda: sinLeyenda ? "" : `<div class="leyenda">${ley}</div>`, sinTitulo });
}

// ── 3 · barras horizontales (deuda por tarjeta y préstamo, hoy) ─────────────────────────────

/**
 * Una barra horizontal por deuda, en el ORDEN que llega (el de la avalancha). `total: null` es un
 * hueco: se dibuja una barra punteada con la palabra «sin dato», jamás una barra de largo cero
 * (que diría «pagada»). `msi` es la parte diferida a meses, dibujada en claro encima.
 */
function dibujarBarrasHorizontales({ filas, titulo, montos = false, ancho = 640 }) {
  if (!filas.length) return figuraVacia({ titulo, motivo: "no hay deudas en el modelo." });
  // Angosta (el teléfono): el nombre va ARRIBA de su barra, a todo lo ancho; no queda un renglón de
  // 64 unidades para una barra con 170 de nombre a su izquierda.
  const apilada = ancho < 400;
  const paso = apilada ? 44 : 28;
  const alto = paso * filas.length + 30;
  const padL = apilada ? 0 : 170;
  const w = ancho - padL - 16;
  const max = Math.max(1, ...filas.map((f) => f.total ?? 0));
  const cuerpo = filas.map((f, i) => {
    const yy = 10 + i * paso;
    const yb = apilada ? yy + 18 : yy;
    const nombre = apilada
      ? `<text x="0" y="${yy + 12}" fill="var(--tinta)">${esc(f.nombre)}</text>`
      : `<text x="${padL - 8}" y="${yy + 14}" text-anchor="end" fill="var(--tinta)">${esc(f.nombre)}</text>`;
    if (f.total == null) {
      return `${nombre}<rect x="${padL}" y="${yb}" width="${(w / 3).toFixed(1)}" height="18" fill="none" stroke="var(--suave)" stroke-dasharray="4 3"/>`
        + `<text x="${(padL + w / 3 + 6).toFixed(1)}" y="${yb + 14}" fill="var(--suave)">sin dato</text>`;
    }
    const tw = (f.total / max) * w;
    const mw = ((f.msi ?? 0) / max) * w;
    // La nota va pegada al final de la barra; si ahí ya no cabe, a la derecha del nombre, dentro del marco.
    const notaX = apilada && tw + 90 > w ? ancho - 16 : padL + tw + 6;
    return `${nombre}`
      + `<rect x="${padL}" y="${yb}" width="${tw.toFixed(1)}" height="18" fill="${esc(f.color)}"><title>${esc(`${f.nombre}: ${tituloDe(montos, f.total)}`)}</title></rect>`
      + (mw > 0 ? `<rect x="${padL}" y="${yb}" width="${mw.toFixed(1)}" height="18" fill="var(--papel)" opacity=".55"><title>${esc(`MSI 0%: ${tituloDe(montos, f.msi ?? 0)}`)}</title></rect>` : "")
      + (f.nota ? `<text x="${notaX.toFixed(1)}" y="${apilada && tw + 90 > w ? yy + 12 : yb + 14}"${apilada && tw + 90 > w ? ` text-anchor="end"` : ""} fill="var(--suave)">${esc(f.nota)}</text>` : "");
  }).join("");
  const ley = `<div class="leyenda"><span class="ley"><i style="background:${COLOR_DE_CUBETA.deuda}"></i>revolvente (genera interés)</span><span class="ley"><i style="background:var(--papel);border:1px solid var(--linea)"></i>parte diferida a meses</span></div>`;
  return figura({ titulo, svg: `<svg viewBox="0 0 ${ancho} ${alto}" width="100%" role="img" aria-label="${esc(titulo)}">${cuerpo}</svg>`, leyenda: ley });
}

// ── 4 · el presupuesto diario: gasto libre acumulado contra el tope (banda ±15%) ─────────────

/**
 * El acumulado del mes día a día, contra la línea del tope con su banda ±15%. `tope: null` es un
 * hueco: se dibuja SÓLO el acumulado (lo que se midió) y la banda se declara ausente, nunca se
 * inventa un tope. `porDia` es `{dia: centavos}` (los días sin gasto suman cero, que sí es cero).
 *
 * LA FORMA DEL DISEÑO (PR 4 del plan de la comparación, GO 2026-11-18): SIN leyenda — los RÓTULOS
 * DIRECTOS nombran las dos líneas: `rotuloHoy` («hoy · $4,000», con su punto al final del
 * acumulado) y `rotuloTope` («tope moderado $8,000», al final de la línea del tope). Llevan cifra:
 * sólo se dibujan con `montos`, ya formateados por quien llama. Sin tope, la ausencia se DECLARA en
 * la nota («tope sin declarar»).
 */
function dibujarPresupuestoDiario({ porDia, dias, hastaDia = dias, tope, titulo, montos = false, rotuloHoy = null, rotuloTope = null, sinTitulo = false, ancho = 640, alto = 220 }) {
  let acum = 0;
  const serie = [];
  if (!dias || dias < 1) return figuraVacia({ titulo, motivo: "no hay días en este mes.", sinTitulo });
  const corte = Math.max(1, Math.min(dias, Number.isInteger(hastaDia) ? hastaDia : dias));
  for (let d = 1; d <= corte; d++) { acum += porDia[d] ?? 0; serie.push(acum); }
  const padL = 56, padR = 12, padT = 24, padB = 34;
  const w = ancho - padL - padR, h = alto - padT - padB;
  const max = Math.max(1, acum, tope == null ? 0 : tope * 1.15);
  const y = (v) => padT + h - (v / max) * h;
  const x = (d) => padL + ((d - 1) / Math.max(1, dias - 1)) * w;
  const banda = tope == null ? "" : `<polygon fill="var(--acento)" opacity=".12" points="${x(1)},${y(0)} ${x(dias)},${y(tope * 1.15)} ${x(dias)},${y(tope * 0.85)}"/>`;
  const lineaTope = tope == null ? "" : `<line x1="${x(1)}" y1="${y(0)}" x2="${x(dias)}" y2="${y(tope)}" stroke="var(--acento)" stroke-width="2" stroke-dasharray="6 4"/>`;
  const real = `<polyline fill="none" stroke="${COLOR_DE_CUBETA.recortable}" stroke-width="2.5" points="${serie.map((v, i) => `${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}"><title>${esc("gasto libre acumulado")}</title></polyline>`;
  // «hoy · $X»: el punto al final del acumulado y su rótulo; cerca del borde derecho, a la izquierda
  // del punto, y si arriba no cabe, debajo (jamás fuera del marco).
  const cxHoy = x(corte), cyHoy = y(acum);
  const hoyALaIzquierda = cxHoy > ancho - padR - 96;
  const rotHoy = rotuloHoy && montos
    ? `<circle cx="${cxHoy.toFixed(1)}" cy="${cyHoy.toFixed(1)}" r="4" fill="${COLOR_DE_CUBETA.recortable}"/>`
      + `<text class="g-r" x="${(hoyALaIzquierda ? cxHoy - 8 : cxHoy + 8).toFixed(1)}" y="${(cyHoy - 8 >= padT + 10 ? cyHoy - 8 : cyHoy + 14).toFixed(1)}" text-anchor="${hoyALaIzquierda ? "end" : "start"}" fill="var(--tinta)">${esc(rotuloHoy)}</text>`
    : "";
  const rotTope = rotuloTope && montos && tope != null
    ? `<text class="g-r" x="${ancho - padR}" y="${(y(tope) - 6).toFixed(1)}" text-anchor="end" fill="var(--acento)">${esc(rotuloTope)}</text>`
    : "";
  const ejes = [1, 8, 15, 22, dias].filter((d, i, a) => a.indexOf(d) === i).map((d) =>
    `<text x="${x(d).toFixed(1)}" y="${alto - 14}" text-anchor="middle" fill="var(--suave)">${d}</text>`).join("");
  const ticks = [0, 0.5, 1].map((f) =>
    `<text x="${padL - 6}" y="${(y(max * f) + 4).toFixed(1)}" text-anchor="end" fill="var(--suave)">${esc(rotuloDe(montos, max * f))}</text>`).join("");
  const nota = tope == null ? "tope sin declarar: el tope del mes no está en el modelo todavía; la banda ±15 % no se dibuja." : null;
  return figura({ titulo, svg: `<svg viewBox="0 0 ${ancho} ${alto}" width="100%" role="img" aria-label="${esc(titulo)}">${ticks}${banda}${lineaTope}${real}${rotHoy}${rotTope}${ejes}</svg>`, nota, sinTitulo });
}

export const svgBarrasApiladas = porAncho(dibujarBarrasApiladas);
export const svgLineas = porAncho(dibujarLineas);
export const svgBarrasHorizontales = porAncho(dibujarBarrasHorizontales);
export const svgPresupuestoDiario = porAncho(dibujarPresupuestoDiario);
