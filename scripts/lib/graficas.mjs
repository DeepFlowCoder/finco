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

import { esc } from "./pagina-local.mjs";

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

/** Centavos enteros → `$1,234.56`. Formatear no es calcular: aritmética entera, sin flotantes. */
export function pesos(centavos) {
  const signo = centavos < 0 ? "−" : "";
  const abs = Math.abs(centavos);
  const enteros = String(Math.trunc(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${signo}$${enteros}.${String(abs % 100).padStart(2, "0")}`;
}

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

// EL TEXTO DE UNA GRÁFICA NO SE ENCOGE EN EL TELÉFONO. Un SVG escala su letra con su ancho: una figura
// pensada para 640 unidades, en 284 px, dibuja el 11 como 5. Cada gráfica se dibuja DOS veces —ancha,
// y angosta con `ANCHO_ANGOSTO` unidades— y el CSS (`CSS_GRAFICAS`) muestra una según el ancho de la
// ventana. 250 unidades en un contenedor de ≥ 264 px escala ≥ 1,05: el 11 sigue midiendo ≥ 11 px.
export const ANCHO_ANGOSTO = 250;
function conVersionAngosta(dibujar) {
  return (opciones) => {
    const ancha = dibujar(opciones);
    const hay = /<svg [\s\S]*<\/svg>/.exec(ancha);
    if (!hay) return ancha;
    const { alto, ...resto } = opciones;
    const angosta = /<svg [\s\S]*<\/svg>/.exec(dibujar({ ...resto, ...(alto ? { alto: Math.round(alto * 0.9) } : {}), ancho: ANCHO_ANGOSTO }))[0];
    // Con función: un «$1,000» del SVG no es un patrón de reemplazo.
    return ancha.replace(hay[0], () => `${hay[0].replace("<svg ", `<svg class="g-ancho" `)}${angosta.replace("<svg ", `<svg class="g-angosto" `)}`);
  };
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

// ── 1 · barras apiladas (ingreso contra gasto · gasto por cubeta · liberación de MSI) ────────

/**
 * Barras apiladas por mes, con una línea opcional (el ingreso recurrente). Cada serie es una
 * cubeta; `datos[i] === null` deja ese mes sin esa cubeta (un hueco), no un cero. `huecos` marca
 * meses enteros incompletos con una caja punteada. `linea` dibuja su línea SÓLO sobre los puntos
 * con dato; si TODOS son `null` no hay línea.
 *
 * LA FORMA DEL DISEÑO (PR 4 del plan de la comparación, GO 2026-11-18): `etiquetas` reemplaza las
 * marcas del eje (el tablero pasa «may»…«oct», como el diseño; por defecto el id recortado);
 * `actuales` son los índices de los meses EN CURSO, dibujados al 55 % y con `*` en la marca, sin
 * caja punteada (con datos sí hay barra: lo que falta es que el mes termine); `linea.etiqueta`
 * ROTULA la línea en el SVG («ingreso $10,000») y la saca de la leyenda — el rótulo directo ES su
 * nombre. El rótulo lleva una cifra: sólo se dibuja con `montos`.
 * `series[].atributo` (opcional) se inserta literal en cada `<rect>` de la serie y `sinLeyenda` calla
 * la leyenda: «Tu gasto» apila una serie por categoría y la nombra con sus chips «Ver sólo:» (el JS
 * ACOTADO de `/gasto`, D-GASTO 2026-11-11), igual que `svgLineas`.
 */
function dibujarBarrasApiladas({ meses, series, linea = null, titulo, montos = false, huecos = [], etiquetas = null, actuales = [], sinTitulo = false, sinLeyenda = false, ancho = 640, alto = 220 }) {
  if (!meses.length) return figuraVacia({ titulo, motivo: "no hay meses con datos en la ventana.", sinTitulo });
  const padL = 56, padR = 12, padT = 24, padB = 34;
  const w = ancho - padL - padR, h = alto - padT - padB;
  const valor = (s, i) => (Number.isFinite(s.datos[i]) ? s.datos[i] : 0);
  const totales = meses.map((_, i) => series.reduce((a, s) => a + valor(s, i), 0));
  const lineaVals = linea ? linea.datos.filter(Number.isFinite) : [];
  const max = Math.max(1, ...totales, ...lineaVals);
  const y = (v) => padT + h - (v / max) * h;
  const bw = Math.max(6, (w / meses.length) * 0.62);
  // Una marca de mes mide ~30 unidades: si no caben todas, cada N (y siempre la última).
  const cadaN = Math.max(1, Math.ceil(30 / (w / meses.length)));
  const x = (i) => padL + (i + 0.5) * (w / meses.length) - bw / 2;
  const cx = (i) => x(i) + bw / 2;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) =>
    `<line x1="${padL}" x2="${ancho - padR}" y1="${y(max * f).toFixed(1)}" y2="${y(max * f).toFixed(1)}" stroke="var(--linea)" stroke-width="1"/>`
    + `<text x="${padL - 6}" y="${(y(max * f) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="var(--suave)">${esc(rotuloDe(montos, max * f))}</text>`).join("");
  let barras = "";
  meses.forEach((m, i) => {
    let acum = 0;
    const actual = actuales.includes(i); // el mes en curso: 55 % y «*», nunca la caja punteada
    for (const s of series) {
      const v = valor(s, i);
      if (v <= 0) continue;
      const op = (s.opacidad ?? 1) * (actual ? 0.55 : 1);
      barras += `<rect x="${x(i).toFixed(1)}" y="${y(acum + v).toFixed(1)}" width="${bw.toFixed(1)}" height="${(y(acum) - y(acum + v)).toFixed(1)}" fill="${esc(s.color)}"${op === 1 ? "" : ` opacity="${op}"`}${s.atributo ? ` ${s.atributo}` : ""}><title>${esc(`${m} · ${s.nombre}: ${tituloDe(montos, v)}`)}</title></rect>`;
      acum += v;
    }
    const hc = huecos.find((x) => x.indice === i);
    if (hc) barras += `<rect x="${x(i).toFixed(1)}" y="${padT}" width="${bw.toFixed(1)}" height="${h}" fill="none" stroke="var(--suave)" stroke-dasharray="4 3"><title>${esc(`${m}: ${hc.motivo}`)}</title></rect>`;
    if (i === meses.length - 1 || (i % cadaN === 0 && meses.length - 1 - i >= cadaN * 0.7)) barras += `<text x="${cx(i).toFixed(1)}" y="${alto - 14}" text-anchor="middle" font-size="11" fill="var(--suave)">${esc(`${etiquetas?.[i] ?? m.slice(2)}${actual ? "*" : ""}`)}</text>`;
  });
  // Un `<polyline>` POR segmento: donde hay un `null` la línea SE QUIEBRA — jamás un puente entre
  // los vecinos (rellenar el hueco es el defecto que esta lib existe para impedir).
  const lin = linea && linea.datos.some(Number.isFinite)
    ? segmentos(linea.datos).map((s) => `<polyline fill="none" stroke="${esc(linea.color)}" stroke-width="2.5" stroke-dasharray="${linea.punteada ? "6 4" : "0"}" points="${s.map((p) => `${cx(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")}"><title>${esc(linea.nombre)}</title></polyline>`).join("")
    : "";
  // El RÓTULO DIRECTO de la línea («ingreso $10,000», el diseño): al final de la línea, dentro del
  // marco. Lleva una cifra ⇒ sólo con `montos`; con rótulo la línea SALE de la leyenda.
  const ultimoDeLinea = linea ? linea.datos.findLastIndex(Number.isFinite) : -1;
  const rotuloLinea = linea?.etiqueta && montos && ultimoDeLinea >= 0
    ? `<text x="${ancho - padR}" y="${(Math.max(padT + 10, y(linea.datos[ultimoDeLinea]) - 6)).toFixed(1)}" text-anchor="end" font-size="11" fill="var(--tinta)">${esc(linea.etiqueta)}</text>`
    : "";
  const ley = [...series, ...(linea && !linea.etiqueta ? [linea] : [])]
    .map((s) => `<span class="ley"><i style="background:${esc(s.color)}"></i>${esc(s.nombre)}</span>`).join("");
  return figura({ titulo, svg: `<svg viewBox="0 0 ${ancho} ${alto}" width="100%" role="img" aria-label="${esc(titulo)}">${ticks}${barras}${lin}${rotuloLinea}</svg>`, leyenda: sinLeyenda ? "" : `<div class="leyenda">${ley}</div>`, sinTitulo });
}

// ── 2 · líneas (deuda por mes + la proyección de cada nivel) ────────────────────────────────

/**
 * Una o varias líneas por mes. Cada `lineas[i].datos[j] === null` quiebra la línea en ese punto
 * (un hueco, no un puente entre vecinos); `ciegos` son los índices donde el mes es INCOMPLETO y se
 * dibujan con un marcador hueco. Sin un solo punto con dato, no hay línea.
 * `etiquetas` (opcional) reemplaza las marcas del eje (por defecto el id recortado, `m.slice(2)`);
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
    + `<text x="${padL - 6}" y="${(y(max * f) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="var(--suave)">${esc(rotuloDe(montos, max * f))}</text>`).join("");
  const paso = Math.max(1, Math.ceil(meses.length / 8));
  const marcas = etiquetas ?? meses.map((m) => m.slice(2));
  const ejes = meses.map((m, i) => (i % paso === 0 || i === meses.length - 1
    ? `<text x="${x(i).toFixed(1)}" y="${alto - 14}" text-anchor="middle" font-size="11" fill="var(--suave)">${esc(String(marcas[i] ?? ""))}</text>` : "")).join("");
  const cuerpo = lineas.map((l) => {
    // Un `<polyline>` POR segmento: el `null` QUIEBRA la línea, no se une con el vecino.
    const atributo = l.atributo ? ` ${l.atributo}` : "";
    const polis = segmentos(l.datos).map((s) => `<polyline fill="none" stroke="${esc(l.color)}" stroke-width="${l.grueso ?? 2}" stroke-dasharray="${esc(l.trazo ?? (l.punteada ? "6 4" : "0"))}"${atributo} points="${s.map((p) => `${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")}"><title>${esc(l.nombre)}</title></polyline>`).join("");
    const huecos = (l.ciegos ?? []).map((i) =>
      `<circle cx="${x(i).toFixed(1)}" cy="${y(l.datos[i] ?? 0).toFixed(1)}" r="4" fill="none" stroke="${esc(l.color)}" stroke-dasharray="2 2"><title>${esc(`${meses[i]}: incompleto`)}</title></circle>`).join("");
    const hitos = (l.hitos ?? []).filter((h) => Number.isFinite(l.datos[h.indice])).map((h) =>
      `<circle cx="${x(h.indice).toFixed(1)}" cy="${y(l.datos[h.indice]).toFixed(1)}" r="4" fill="var(--acento)"><title>${esc(`${meses[h.indice]}: ${h.texto}`)}</title></circle>`).join("");
    const ultimo = l.datos.findLastIndex(Number.isFinite);
    const etiqueta = l.etiqueta && ultimo >= 0 ? `<text${atributo} x="${x(ultimo).toFixed(1)}" y="${Math.max(padT + 10, y(l.datos[ultimo]) - 5).toFixed(1)}" text-anchor="end" font-size="12" fill="var(--tinta)">${esc(l.etiqueta)}</text>` : "";
    return `${polis}${huecos}${hitos}${etiqueta}`;
  }).join("");
  // Los subperiodos PARCIALES (sin observación completa) llevan una guía vertical punteada: el
  // equivalente, en una gráfica de líneas, del «aro» que no promete un dato completo (0349→v3).
  const guias = parciales.map((i) => `<line x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="${padT}" y2="${padT + h}" stroke="var(--linea)" stroke-dasharray="3 4"><title>${esc(`${meses[i]}: sin observación completa`)}</title></line>`).join("");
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
      ? `<text x="0" y="${yy + 12}" font-size="12" fill="var(--tinta)">${esc(f.nombre)}</text>`
      : `<text x="${padL - 8}" y="${yy + 14}" text-anchor="end" font-size="12" fill="var(--tinta)">${esc(f.nombre)}</text>`;
    if (f.total == null) {
      return `${nombre}<rect x="${padL}" y="${yb}" width="${(w / 3).toFixed(1)}" height="18" fill="none" stroke="var(--suave)" stroke-dasharray="4 3"/>`
        + `<text x="${(padL + w / 3 + 6).toFixed(1)}" y="${yb + 14}" font-size="11" fill="var(--suave)">sin dato</text>`;
    }
    const tw = (f.total / max) * w;
    const mw = ((f.msi ?? 0) / max) * w;
    // La nota va pegada al final de la barra; si ahí ya no cabe, a la derecha del nombre, dentro del marco.
    const notaX = apilada && tw + 90 > w ? ancho - 16 : padL + tw + 6;
    return `${nombre}`
      + `<rect x="${padL}" y="${yb}" width="${tw.toFixed(1)}" height="18" fill="${esc(f.color)}"><title>${esc(`${f.nombre}: ${tituloDe(montos, f.total)}`)}</title></rect>`
      + (mw > 0 ? `<rect x="${padL}" y="${yb}" width="${mw.toFixed(1)}" height="18" fill="var(--papel)" opacity=".55"><title>${esc(`MSI 0%: ${tituloDe(montos, f.msi ?? 0)}`)}</title></rect>` : "")
      + (f.nota ? `<text x="${notaX.toFixed(1)}" y="${apilada && tw + 90 > w ? yy + 12 : yb + 14}"${apilada && tw + 90 > w ? ` text-anchor="end"` : ""} font-size="11" fill="var(--suave)">${esc(f.nota)}</text>` : "");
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
      + `<text x="${(hoyALaIzquierda ? cxHoy - 8 : cxHoy + 8).toFixed(1)}" y="${(cyHoy - 8 >= padT + 10 ? cyHoy - 8 : cyHoy + 14).toFixed(1)}" text-anchor="${hoyALaIzquierda ? "end" : "start"}" font-size="11" fill="var(--tinta)">${esc(rotuloHoy)}</text>`
    : "";
  const rotTope = rotuloTope && montos && tope != null
    ? `<text x="${ancho - padR}" y="${(y(tope) - 6).toFixed(1)}" text-anchor="end" font-size="11" fill="var(--acento)">${esc(rotuloTope)}</text>`
    : "";
  const ejes = [1, 8, 15, 22, dias].filter((d, i, a) => a.indexOf(d) === i).map((d) =>
    `<text x="${x(d).toFixed(1)}" y="${alto - 14}" text-anchor="middle" font-size="11" fill="var(--suave)">${d}</text>`).join("");
  const ticks = [0, 0.5, 1].map((f) =>
    `<text x="${padL - 6}" y="${(y(max * f) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="var(--suave)">${esc(rotuloDe(montos, max * f))}</text>`).join("");
  const nota = tope == null ? "tope sin declarar: el tope del mes no está en el modelo todavía; la banda ±15 % no se dibuja." : null;
  return figura({ titulo, svg: `<svg viewBox="0 0 ${ancho} ${alto}" width="100%" role="img" aria-label="${esc(titulo)}">${ticks}${banda}${lineaTope}${real}${rotHoy}${rotTope}${ejes}</svg>`, nota, sinTitulo });
}

export const svgBarrasApiladas = conVersionAngosta(dibujarBarrasApiladas);
export const svgLineas = conVersionAngosta(dibujarLineas);
export const svgBarrasHorizontales = conVersionAngosta(dibujarBarrasHorizontales);
export const svgPresupuestoDiario = conVersionAngosta(dibujarPresupuestoDiario);
