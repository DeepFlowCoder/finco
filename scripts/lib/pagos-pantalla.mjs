// pagos-pantalla — la VISTA de «Pagos y deuda» (SPEC-tablero§14-A/D). PURA: modelo → HTML.
//
// QUÉ HACE. Dibuja el `ModeloPagos` que el constructor (`pagos-modelo.mjs`) ya decidió, en las
// cuatro capas que el capitán aprobó sobre los prototipos: (1) el veredicto «¿me alcanza?» escrito
// como una ACCIÓN, con la cascada plegada debajo · (2) los próximos días en LISTA (a 360 px la
// lista gana a la cuadrícula) · (3) una ficha por tarjeta, a la que lleva cada renglón de la
// agenda · (4) la pestaña «Planear» con el orden y la línea de tiempo.
//
// LA VISTA NO JUZGA (§14-D), y de esa frase sale todo lo demás. Aplica DOS reglas y ninguna más:
//   · si `compuerta.estado !== "confiable"` dibuja el hueco compacto de §10 (`hueco`), y la
//     sección entera calla sus cifras — no sólo la celda;
//   · si una `Celda` es `sin-dato` dibuja `.ghost` con la glosa de SU motivo (`celda`).
// Nunca re-evalúa una confianza, nunca suma, nunca elige un orden, nunca deriva una fecha: la
// frase de acción lee la cascada EN SU ORDEN, la agenda imprime los `dias` que vienen en el dato,
// y la nota de la ficha («deuda total − para no generar intereses = diferido») junta TRES celdas
// que el constructor ya emitió, sin restar nada acá.
//
// IMPORTA SÓLO `pagina-local.mjs` y `pagos-contrato.mjs`, y un test de SINTAXIS lo fija. Un `if`
// sobre un campo de dominio en este archivo significa que la decisión está mal puesta.
//
// LOS MONTOS, DOS CARAS Y UNA SOLA FUENTE. Sin `montos`, la vista dibuja `proyectarSinMontos`
// del modelo: la página enmascarada NO RECIBE un solo `centavos`, así que no puede filtrarlo
// aunque alguien escriba mañana un renglón descuidado. Es propiedad de construcción, no de
// disciplina. `·····` (pesos apagados) y `—` (no hay número) son dos símbolos distintos, como en
// `calendario-pagos --cortes`: una cifra oculta no es una cifra ausente.
//
// CERO JAVASCRIPT. Navegar es `<details>`, anclas y `:target`. «Ya lo pagué» YA NO es la casilla
// efímera de D6 (enmendada por SPEC-finanzas§pago-hecho, D-P4): la marca se GUARDA y se escribe sólo
// en la Mac; esta página MUESTRA cada marca con su estado, y no tiene ni un `<input>` ni un `<form>`.
//
// EL GLIFO Y LA PALABRA VAN DENTRO DEL RENGLÓN: los estados de `cabe`, de la compuerta y de la
// celda se distinguen sin CSS. El color solo no sobrevive al gris ni al sol.

import { esc, envolver, REFERENTE_DE_PORTERO, CSS_GRAFICAS, CSS_TABLERO, CSS_PUERTA_DISENO, pesosRedondos, plural } from "./pagina-local.mjs";
import { validarModeloPagos, proyectarSinMontos } from "./pagos-contrato.mjs";
import { svgBarrasHorizontales, svgLineas, svgPresupuestoDiario, figuraVacia, COLOR_DE_CUBETA } from "./graficas.mjs";
import { nombreDeCifra, COMPLETALO, COMPLETALO_EN_LA_MAC } from "./nombres-del-hogar.mjs";

/** Dónde se declara lo disponible y el abono: aún sin pantalla propia, así que se manda al bloque de mantenimiento de «Tu registro» (§14-NO). La página jamás nombra un comando. */
const DONDE_SE_DECLARA = "en la Mac, al final de «Tu registro», en «Para quien mantiene la app»";
/** Dónde se fija el nivel: en el tablero, con su botón «Fijar … como mi nivel». */
const DONDE_SE_FIJA_NIVEL = "en la Mac, en el tablero, con «Fijar … como mi nivel»";
/** Dónde se marca un pago: en la Mac, en «Ya lo pagué», jamás desde esta página (§pago-hecho-4). */
const DONDE_SE_MARCA = "en la Mac, en «Ya lo pagué»";

/** Cuántos campos enumera un hueco antes de decir «+N más» (§10, el mismo tope de la hoja). */
export const MAX_CHIPS = 3;

// ── Las caras: glifo + palabra, escritas UNA vez ───────────────────────────────────────────

/**
 * Las caras del veredicto, por `veredicto.motivo` (vocabulario CERRADO de `MOTIVOS_DE_CABE`; un
 * test cruza que no falte ni sobre una). `cabe: null` tiene DOS caras porque son dos trabajos
 * distintos: falta el monto de un corte · falta lo disponible.
 */
export const CARAS_DE_VEREDICTO = {
  cabe: { glifo: "✓", palabra: "ALCANZA", clase: "si" },
  "no-cabe": { glifo: "✕", palabra: "NO ALCANZA", clase: "no" },
  "exigido-incompleto": { glifo: "?", palabra: "NO SE SABE — falta el monto de algún corte", clase: "nose" },
  "sin-disponible-declarado": { glifo: "?", palabra: `NO SE SABE — falta declarar lo de «${nombreDeCifra("pagos-mes")}» (el plan tampoco lo pudo calcular)`, clase: "nose" },
};

/**
 * Cómo se rotula el ORIGEN de lo disponible y del abono (`ORIGENES_DE_CIFRA`, ENMIENDA 2026-10-07):
 * el veredicto que juzga con lo calculado lo DICE dentro del renglón («por lo calculado»), y el
 * renglón de la cifra dice de dónde salió y cómo se fija a mano. `null` no tiene sufijo: su celda
 * es un hueco con su glosa.
 */
export const ORIGEN = {
  declarado: { sufijo: "", rotulo: () => `declarado; cámbialo ${DONDE_SE_DECLARA}` },
  calculado: { sufijo: " — por lo calculado", rotulo: (nv) => `calculado por el plan (nivel ${nv?.nombre ?? "?"}${nv?.fuente === "declarado" ? "" : ", por defecto"}); fíjalo ${DONDE_SE_FIJA_NIVEL}` },
};
const comoFrase = (glosa) => `${glosa[0].toUpperCase()}${glosa.slice(1)}.`;
const rotuloDeOrigen = (origen, nivel) => ORIGEN[origen]?.rotulo(nivel) ?? `sin número; decláralo ${DONDE_SE_DECLARA}`;

/** Las caras de una compuerta cerrada. `confiable` no tiene cara: no dibuja nada. */
const CARAS_DE_COMPUERTA = {
  "no-confiable": { glifo: "⚠", palabra: "cerrado", cuerpo: "no rinde cifras: sus campos no están verificados" },
  "sin-datos": { glifo: "⊘", palabra: "sin datos", cuerpo: "no rinde cifras: no hay ni un dato registrado que medir" },
};

/** Cómo se rotula cada paso de la cascada (vocabulario CERRADO `PASOS_DE_CASCADA`, cruzado por test). */
export const PASOS = {
  pagado: { titulo: "Ya pagado", por: "lo que marcaste como pagado ya salió: se descuenta primero (declarado)" },
  reclamar: { titulo: "Reclamar lo recuperable", por: "no cuenta como dinero disponible hasta que caiga" },
  necesario: { titulo: "Lo necesario", por: "lo que se paga antes que cualquier tarjeta; ya está descontado de lo que hay para pagar deudas" },
  mensualidades: { titulo: "Las mensualidades", por: "lo que cada préstamo con día de pago cobra este mes" },
  minimos: { titulo: "Los mínimos", por: "nadie queda con recargo" },
  avalancha: { titulo: "Avalancha", por: "lo que queda, en el orden declarado (la tasa más alta primero)" },
  "en-minimo": { titulo: "Se quedan en el mínimo", por: "lo que ya no alcanzó a cubrir lo que hay para pagar deudas" },
};

/**
 * Cómo se dibuja el ESTADO de una marca «ya lo pagué» (vocabulario CERRADO `ESTADOS_DE_PAGO_HECHO`,
 * cruzado por test): glifo y PALABRA dentro del renglón; el color solo no sobrevive al sol.
 */
export const CARAS_DE_PAGO_HECHO = {
  declarado: { glifo: "~", palabra: "declarado" },
  confirmado: { glifo: "✓", palabra: "confirmado" },
  "monto-distinto": { glifo: "⚠", palabra: "monto distinto" },
  "no-encontrado": { glifo: "⚠", palabra: "no encontrado" },
  ambiguo: { glifo: "⚠", palabra: "ambiguo" },
  "sin-carril": { glifo: "·", palabra: "sin documento que lo vea" },
  retirado: { glifo: "✗", palabra: "retirado" },
};
/** Quién lo vio, dicho en palabras. */
const POR = { "estado-de-cuenta": "por el estado de cuenta", "actividad-provisional": "por la actividad provisional" };

/** Cómo se rotula cada clase de evento de la agenda (vocabulario CERRADO `CLASES_DE_EVENTO`). */
export const CLASES = {
  limite: { glifo: "⏰", palabra: "límite de pago" },
  corte: { glifo: "✂", palabra: "corte" },
  necesario: { glifo: "■", palabra: "necesario" },
  evento: { glifo: "◆", palabra: "compromiso" },
  liberacion: { glifo: "↓", palabra: "se libera" },
};

// ── Las dos reglas: la celda y el hueco ────────────────────────────────────────────────────

/**
 * Los formatos de una cifra (D1 = a del informe de diseño, recibo 0358): `exacto` siempre con
 * centavos (`$1,234.00`), `redondo` al peso más cercano (`$1,234`: lo que se LEE) y `pago` con
 * centavos sólo si no son cero (`$1,234` o `$1,234.56`: lo que se PAGA no se redondea, para no
 * pagar de menos por leer un número redondo).
 */
export const FORMATOS_DE_PESOS = Object.freeze(["exacto", "redondo", "pago"]);

/**
 * Centavos enteros → `$1,234.56` (o redondo, según `formato`). Formatear no es calcular: la
 * aritmética nunca sale de enteros y redondear es SÓLO cómo se escribe (la mitad sube).
 */
export function pesos(centavos, { formato = "exacto" } = {}) {
  if (!FORMATOS_DE_PESOS.includes(formato)) throw new Error(`pesos: formato desconocido «${formato}»`);
  const abs = Math.abs(centavos);
  const sinCentavos = formato === "redondo" || (formato === "pago" && abs % 100 === 0);
  const unidades = sinCentavos ? Math.floor((abs + 50) / 100) : Math.trunc(abs / 100);
  // Un negativo que se redondea a $0 no lleva signo: «−$0» no es una cifra.
  const signo = centavos < 0 && (unidades > 0 || !sinCentavos) ? "−" : "";
  const enteros = String(unidades).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return sinCentavos ? `${signo}$${enteros}` : `${signo}$${enteros}.${String(abs % 100).padStart(2, "0")}`;
}

/**
 * Las notas de supuestos de UNA sección. Una cifra `derivado` lleva su supuesto a la vista (§14-C:
 * «una estimación sin su derivación a la vista es una opinión con cara de cálculo»), pero el mismo
 * supuesto repetido en cada renglón de la cascada enseña a no leerlo: se numera una vez y la cifra
 * lleva `≈n`.
 */
export function notas({ marcas = true, formato = "exacto" } = {}) {
  if (!FORMATOS_DE_PESOS.includes(formato)) throw new Error(`notas: formato desconocido «${formato}»`);
  const lista = [];
  return {
    /** Sin marcas (el tablero, D1 = a): la cifra va limpia y el supuesto vive sólo en la lista. */
    marcas,
    /** El formato de las cifras de la sección, salvo que la `celda` pida otro. */
    formato,
    ref(supuesto) {
      let i = lista.indexOf(supuesto);
      if (i < 0) { lista.push(supuesto); i = lista.length - 1; }
      return i + 1;
    },
    html() {
      if (!lista.length) return "";
      if (!marcas) return `<ul class="supuestos" aria-label="supuestos de las cifras estimadas">${lista.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>`;
      return `<ol class="supuestos" aria-label="supuestos de las cifras estimadas">${lista
        .map((s, i) => `<li><span class="ref">≈${i + 1}</span> ${esc(s)}</li>`).join("")}</ol>`;
    },
  };
}

/**
 * UNA cifra, dibujada por su `estado`. Regla 2 de §14-D: `sin-dato` ⇒ `.ghost` + la palabra +
 * la glosa de su motivo. Sin `centavos` (la página enmascarada) ⇒ `·····`. `cota` antepone `≥`
 * (la suma parcial de un exigido incompleto: «al menos esto», jamás «esto»).
 */
export function celda(c, n = null, { cota = false, formato = n?.formato ?? "exacto", marca: conMarca = true } = {}) {
  if (c.estado === "sin-dato") {
    return `<span class="sd"><span class="ghost" aria-hidden="true"></span><span class="nd">— sin dato</span><span class="glosa">${esc(c.glosa ?? c.motivo)}</span></span>`;
  }
  const valor = "centavos" in c
    ? `<span class="num">${cota ? "≥ " : ""}${esc(pesos(c.centavos, { formato }))}</span>`
    : `<span class="num apagado" title="monto oculto">${cota ? "≥ " : ""}·····</span>`;
  // Sin marcas, el supuesto se ANOTA igual (va a «De dónde sale cada cifra») y la cifra va limpia.
  // `marca:false` (el tablero, recibo 0359): el «~ declarado» suelto se reemplaza por la etiqueta de
  // origen que pone quien compone la fila; lo demás sigue igual.
  const ref = c.estado === "derivado" && n ? n.ref(c.supuesto) : null;
  const marca = !conMarca ? ""
    : c.estado === "declarado" ? `<span class="marca">~ declarado</span>`
      : ref && n.marcas ? `<span class="marca">≈${ref}</span>`
        : "";
  const vieja = c.vigente === false ? `<span class="marca">no vigente</span>` : "";
  return `${valor}${marca}${vieja}`;
}

/**
 * Regla 1 de §14-D: el hueco compacto de §10 para una compuerta que NO es `confiable`. Dibuja lo
 * que el dato dice —la palabra, el `desglose` que redactó `rastroDeFaltantes`, los campos que
 * faltan (topeados) y la `precondicion`— y nada más. Un `sin-datos` no enumera campos (no hay
 * filas) y su precondición viene `ninguna` del constructor: el plan de huecos ahí sería una
 * puerta falsa (recibo 0169).
 */
export function hueco(k, que) {
  if (k.estado === "confiable") return "";
  const cara = CARAS_DE_COMPUERTA[k.estado];
  const faltan = k.faltan.slice(0, MAX_CHIPS)
    .map((f) => `<span class="campo">${esc(f.etiqueta)}·${esc(f.campo)}</span>`).join("");
  const resto = k.faltan.length > MAX_CHIPS ? `<span class="campo">+${k.faltan.length - MAX_CHIPS} más</span>` : "";
  const campos = k.faltan.length ? `<p class="campos">${faltan}${resto}</p>` : "";
  const clases = k.desglose ? `<p class="clases">${esc(k.desglose)}</p>` : "";
  const p = k.precondicion;
  const pre = p.tipo === "comando" ? `<p class="cmd">Lo que falta se lista en «Confirmar un dato», un paso de Tu registro.</p>`
    : p.tipo === "declaracion" && p.texto ? `<p class="cmd">Se abre declarando en la Mac: ${esc(p.texto)}</p>`
      : p.tipo === "conversacion" && p.texto ? `<p class="cmd">Se abre hablándolo: ${esc(p.texto)}</p>`
        : "";
  const vacio = k.estado === "sin-datos"
    ? `<p class="clases">Un cero acá no diría «no hay nada»: diría «no sé de nada».</p>` : "";
  return `<div class="hueco" data-compuerta="${esc(k.estado)}">`
    + `<p><span class="cerrado">${cara.glifo} ${cara.palabra}</span><strong>${esc(que)}</strong> — ${cara.cuerpo}</p>`
    + `${campos}${clases}${pre}${vacio}</div>`;
}

/** Un renglón «etiqueta … cifra», la unidad de toda cuenta de la página. */
function renglon(k, sub, valor, clase = "") {
  return `<div class="r${clase ? ` ${clase}` : ""}"><span class="k"><b>${esc(k)}</b>${sub ? esc(sub) : ""}</span><span class="v">${valor}</span></div>`;
}

// At phone widths each value needs its column name beside it. Spanning explanations
// have no single column and stay left-aligned, even in an otherwise numeric row.
function tablaDeNiveles(columnas, filas, amounts) {
  const alignment = (i) => amounts.includes(i) ? ' class="amount"' : "";
  const cab = `<thead><tr>${columnas.map((c, i) => `<th${alignment(i)}>${esc(c)}</th>`).join("")}</tr></thead>`;
  const cuerpo = filas.map(({ elegido, celdas }) => `<tr${elegido ? ` class="elegido"` : ""}>${celdas.map((c, i) => {
    if (typeof c !== "string") return `<td colspan="${c.colspan}">${c.html}</td>`;
    return i ? `<td${alignment(i)}><span class="rot">${esc(columnas[i])}</span><span class="dato">${c}</span></td>` : `<td>${c}</td>`;
  }).join("")}</tr>`).join("");
  return `<div class="tabla-ancha"><table class="niveles">${cab}<tbody>${cuerpo}</tbody></table></div>`;
}

const idDeFicha = (i) => `ficha-${i + 1}`;
/** Ancla de la ficha de una deuda: por IDENTIDAD (`entidad|etiqueta`), nunca por etiqueta sola. */
function anclasDeFichas(m) {
  const mapa = new Map();
  m.fichas.forEach((f, i) => mapa.set(`${f.entidad}|${f.etiqueta}`, idDeFicha(i)));
  return mapa;
}

// ── Capa 1 · el veredicto, escrito como acción ─────────────────────────────────────────────

/** Una lista en prosa: «a», «a y b», «a, b y c». */
function enProsa(xs) {
  if (xs.length <= 1) return xs.join("");
  return `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`;
}

/**
 * La FRASE DE ACCIÓN, leída de la cascada en SU orden (el que el constructor tomó de
 * `ordenPayoff`). No decide qué va primero: lo dice.
 */
export function fraseDeAccion(v, n) {
  const paso = (p) => v.cascada.find((x) => x.paso === p)?.items ?? [];
  const partes = [];
  const nec = paso("necesario").map((it) => esc(it.etiqueta));
  if (nec.length) partes.push(enProsa(nec));
  const mens = paso("mensualidades").map((it) => esc(it.etiqueta));
  if (mens.length) partes.push(`la mensualidad de ${enProsa(mens)}`);
  const min = paso("minimos");
  if (min.length) partes.push(`los mínimos de ${min.length === 1 ? esc(min[0].etiqueta) : `${min.length} tarjetas`}`);
  const ava = paso("avalancha").map((it) => `${celda(it.monto, n)} a ${esc(it.etiqueta)}`);
  if (ava.length) partes.push(`y lo que queda: ${enProsa(ava)}`);
  const enMin = paso("en-minimo").map((it) => esc(it.etiqueta));
  const reclamar = paso("reclamar").length ? " Reclama lo recuperable: no cuenta como disponible hasta que caiga." : "";
  if (!partes.length) return `<p class="accion">La cascada no tiene pasos con pagos este mes.${reclamar}</p>`;
  return `<p class="accion"><b>Paga primero:</b> ${partes.join("; ")}.`
    + `${enMin.length ? ` Se quedan en el mínimo: ${enProsa(enMin)}.` : ""}${reclamar}</p>`;
}

/**
 * Las marcas «ya lo pagué» que son una PREGUNTA (monto distinto, no encontrado, ambiguo): NOMBRADAS
 * arriba del veredicto con su glosa. Una alerta que se dibuja abajo llega cuando ya se leyó el verde.
 */
function bloqueAlertas(alertas = []) {
  if (!alertas.length) return "";
  return `<div class="sinf" data-alertas-pago><p><b>⚠ ${alertas.length} pago(s) marcado(s) no casan con el documento:</b></p><ul>${
    alertas.map((a) => {
      const c = CARAS_DE_PAGO_HECHO[a.estado];
      return `<li>${esc(a.etiqueta)} <span class="tag">${esc(a.entidad)} · ${esc(a.fecha)}</span> — <span class="cara">${c.glifo} ${esc(c.palabra)}</span>: ${esc(a.glosa)}</li>`;
    }).join("")}</ul></div>`;
}

/** El bloque de lo que el veredicto NO incluye. Va ARRIBA del veredicto: dicho después, llega tarde. */
function bloqueSinFecha(sinFecha) {
  if (!sinFecha.length) return "";
  return `<div class="sinf" data-sin-fecha><p><b>Fuera de esta cuenta:</b> ${sinFecha.length} deuda(s) sin fecha de pago en el modelo. El veredicto de abajo NO las incluye.</p><ul>${
    sinFecha.map((s) => `<li>${esc(s.etiqueta)} <span class="tag">${esc(s.entidad)}</span> — ${esc(s.glosa ?? s.motivo)}</li>`).join("")}</ul></div>`;
}

function itemDeCascada(it, n, anclas) {
  const ancla = anclas.get(`${it.entidad}|${it.etiqueta}`);
  const nombre = ancla ? `<a class="ir" href="#${ancla}">${esc(it.etiqueta)}</a>` : `<b>${esc(it.etiqueta)}</b>`;
  return `<div class="it"><div class="top">${nombre}<span class="tag">${esc(it.entidad)}${it.fecha ? ` · ${esc(it.fecha)}` : ""}</span></div>`
    + `<div class="cuenta">${renglon("Pagar", "", celda(it.monto, n))}${renglon("Queda", "", celda(it.queda, n), "queda")}</div></div>`;
}

function mesesSiguientes(v, n) {
  const resto = v.meses.filter((x) => x.mes !== v.mes);
  if (!resto.length) return "";
  const filas = resto.map((x) => {
    const c = CARAS_DE_VEREDICTO[x.motivo];
    const cortes = x.cortes.map((k) => `<li>${esc(k.fecha)} · ${esc(k.etiqueta)} — ${celda(k.monto, n)}</li>`).join("");
    return `<div class="mesv"><p><b>${esc(x.mes)}</b> <span class="cara">${c.glifo} ${esc(c.palabra)}${esc(ORIGEN[x.disponible_origen]?.sufijo ?? "")}</span></p><ul>${cortes}</ul></div>`;
  }).join("");
  return `<details class="plegado"><summary>Los meses siguientes</summary><div class="cuerpo">${filas}</div></details>`;
}

export function capaVeredicto(m) {
  const v = m.veredicto;
  const n = notas();
  const anclas = anclasDeFichas(m);
  const cab = `<h2>¿Me alcanza? <span class="mesh">${esc(v.mes)}</span></h2>`;
  const sinFecha = bloqueSinFecha(v.sin_fecha);
  if (v.compuerta.estado !== "confiable") {
    // Las alertas de «ya lo pagué» no son cifras: salen aunque la compuerta calle el veredicto.
    return `<section class="capa" id="veredicto" data-capa="veredicto">${cab}${sinFecha}${bloqueAlertas(v.alertas)}${hueco(v.compuerta, "El veredicto del mes")}</section>`;
  }
  const cara = CARAS_DE_VEREDICTO[v.motivo];
  const parcial = v.alcance_completo ? "" : " (parcial)";
  // EN ORDEN DE LECTURA: las notas `≈n` se numeran en el orden en que se piden.
  const accion = fraseDeAccion(v, n);
  const exigido = v.motivo === "exigido-incompleto" && v.exigido_parcial
    ? renglon("Exigido del mes", `al menos — ${v.n_ciegos} de ${v.n_cortes} corte(s) sin monto`, celda(v.exigido_parcial, n, { cota: true }))
    : renglon("Exigido del mes", `${v.n_cortes} corte(s)`, celda(v.exigido, n));
  const pagado = Number.isInteger(v.pagado.centavos) && v.pagado.centavos === 0 ? null : v.pagado;
  const cuenta = [
    renglon(nombreDeCifra("pagos-mes", { mayuscula: true }), rotuloDeOrigen(v.disponible_origen, v.nivel_calculado), celda(v.disponible, n)),
    // Lo que ya salió por los pagos marcados, y lo que queda: el veredicto se juzga sobre lo que queda.
    pagado ? renglon("Ya pagado", "lo que marcaste (declarado)", celda(v.pagado, n)) : "",
    pagado ? renglon("Queda", `lo de «${nombreDeCifra("pagos-mes")}» menos lo ya pagado`, celda(v.queda, n)) : "",
    exigido,
    v.cabe === false ? renglon("Te falta", "", celda(v.faltante, n), "falta") : "",
    v.cabe === true ? renglon("Te sobra", "", celda(v.holgura, n), "sobra") : "",
  ].join("");
  const cascada = v.cascada.filter((p) => p.items.length).map((p, i) => {
    const r = PASOS[p.paso];
    return `<div class="paso"><span class="nro">${i + 1}</span><h3>${esc(r.titulo)}</h3><p class="por">${esc(r.por)}</p>${
      p.items.map((it) => itemDeCascada(it, n, anclas)).join("")}</div>`;
  }).join("");
  return `<section class="capa" id="veredicto" data-capa="veredicto">${cab}${sinFecha}${bloqueAlertas(v.alertas)}`
    + `<div class="ver ver-${cara.clase}" role="status" data-cabe="${v.cabe === null ? "null" : v.cabe}">`
    + `<p class="a"><span class="glifo">${cara.glifo}</span> ${esc(cara.palabra)}${parcial}${esc(ORIGEN[v.disponible_origen]?.sufijo ?? "")}</p>`
    + `${accion}<div class="cuenta">${cuenta}</div></div>`
    + `${cascada ? `<details class="plegado"><summary>Así se reparte, en el orden de tu plan</summary><div class="cuerpo">${cascada}</div></details>` : ""}`
    + `${mesesSiguientes(v, n)}${n.html()}</section>`;
}

// ── Capa 2 · la agenda ─────────────────────────────────────────────────────────────────────

export function capaAgenda(m) {
  const a = m.agenda;
  const n = notas();
  const anclas = anclasDeFichas(m);
  const cab = `<h2>Los próximos ${a.ventana_dias} días</h2>`;
  if (a.compuerta.estado !== "confiable") {
    return `<section class="capa" id="agenda" data-capa="agenda">${cab}${hueco(a.compuerta, "La agenda")}</section>`;
  }
  const enc = a.encimados.length
    ? `<p class="enc">⚠ Límites encimados: ${a.encimados.map((e) => `${esc(e.fecha)} (${e.n})`).join(" · ")}</p>` : "";
  // Agrupar por fecha CONSERVA el orden del dato: la agenda ordena por fecha en el constructor.
  const dias = [];
  for (const e of a.eventos) {
    const ultimo = dias[dias.length - 1];
    if (ultimo && ultimo.fecha === e.fecha) ultimo.eventos.push(e);
    else dias.push({ fecha: e.fecha, dias: e.dias, eventos: [e] });
  }
  const cuerpo = dias.length ? dias.map((d) => {
    const evs = d.eventos.map((e) => {
      const c = CLASES[e.clase];
      const ancla = anclas.get(`${e.entidad}|${e.etiqueta}`);
      const nombre = ancla ? `<a class="ir" href="#${ancla}">${esc(e.etiqueta)}</a>` : `<b>${esc(e.etiqueta)}</b>`;
      // La prima de una póliza (§documentos-6) es NECESARIO: se rotula así y NO suma a lo exigido.
      const rotulo = e.entidad === "prestamo" ? "Mensualidad" : e.entidad === "seguro" ? "Prima" : "Pago del corte";
      const monto = e.monto ? `<div class="cuenta">${renglon(rotulo, e.entidad === "seguro" ? "necesario: no suma a lo exigido" : "", celda(e.monto, n))}</div>` : "";
      // «ya lo pagué» YA NO es una casilla efímera (D6 enmendada, §pago-hecho-4): se marca en la Mac y
      // acá se MUESTRA cada marca de esa tarjeta para este vencimiento, con su estado.
      const pago = e.clase === "limite" ? marcasDeVencimiento(m, e, n) : "";
      return `<div class="ev ev-${esc(e.clase)}"><div class="top">${nombre}<span class="tipo">${c.glifo} ${esc(c.palabra)}</span></div>`
        + `${e.persona ? `<p class="quien">${esc(e.persona)}</p>` : ""}${monto}${pago}</div>`;
    }).join("");
    return `<div class="dia"><div class="fecha"><span class="f">${esc(d.fecha)}</span><span class="w">${d.dias === 0 ? "hoy" : `en ${d.dias} ${plural(d.dias, "día", "días")}`}</span></div><div>${evs}</div></div>`;
  }).join("") : `<p class="vacio">Nada vence en los próximos ${a.ventana_dias} días.${a.proximo ? ` Lo siguiente: ${esc(a.proximo)}.` : ""}</p>`;
  const sinf = a.sin_fecha.length
    ? `<details class="plegado"><summary>Sin fecha en el modelo (${a.sin_fecha.length})</summary><div class="cuerpo"><ul>${
      a.sin_fecha.map((s) => `<li>${esc(s.etiqueta)} <span class="tag">${esc(s.entidad)}</span> — ${esc(s.glosa ?? s.motivo)}</li>`).join("")}</ul></div></details>` : "";
  return `<section class="capa" id="agenda" data-capa="agenda">${cab}${enc}${cuerpo}${sinf}${n.html()}</section>`;
}

// ── Capa 3 · una ficha por tarjeta ─────────────────────────────────────────────────────────

const ESTADO_MSI = {
  "sin-lector": "Este emisor todavía no tiene lector de compras a meses: no se inventa.",
  "sin-dato": "No hay un estado de cuenta medido del que leer las compras a meses.",
};

/**
 * `enlace` (opcional) es la ruta de la ficha SOLA cuando la página se SIRVE (`lib/pagos-app.mjs`
 * la arma y la pasa ya hecha: la vista no sabe de rutas ni de huellas). Sin él, el encabezado es
 * el de siempre, byte a byte.
 */
export function fichaTarjeta(f, i, { enlace = null } = {}) {
  const n = notas();
  const id = idDeFicha(i);
  const pos = Number.isInteger(f.posicion_avalancha) ? ` · #${f.posicion_avalancha} en el orden` : "";
  const nombre = enlace ? `<a class="sola" href="${esc(enlace)}">${esc(f.etiqueta)}</a>` : esc(f.etiqueta);
  const cab = `<header class="plastico"><h3>${nombre}</h3><p>${esc(f.persona ?? "sin persona")}${pos}</p></header>`;
  if (f.compuerta.estado !== "confiable") {
    return `<article class="tj" id="${id}" data-ficha>${cab}<div class="cuerpo">${hueco(f.compuerta, "Esta tarjeta")}</div></article>`;
  }
  const c = f.ciclo;
  const ciclo = `<p class="ciclo">Corta el día ${esc(c.corte)} · se paga el día ${esc(c.pago)}`
    + `${c.proximoPago ? ` · próximo pago <b>${esc(c.proximoPago)}</b>${Number.isInteger(c.diasAPago) ? ` (en ${c.diasAPago} ${plural(c.diasAPago, "día", "días")})` : ""}` : ""}`
    + `${c.corteQuePaga ? ` — paga el corte del ${esc(c.corteQuePaga)}` : ""}</p>`;
  const t = f.tres_numeros;
  const tres = `<div class="tres">${renglon("Pago mínimo", "evita el recargo; no los intereses", celda(t.minimo, n), "min")}`
    + `${renglon("Para no generar intereses", "lo que vence en este corte", celda(t.pngi, n), "pngi")}`
    + `${renglon("Deuda total", "incluye lo diferido a meses", celda(t.total, n), "tot")}</div>`
    + `<p class="apunte">Deuda total − para no generar intereses = diferido a meses: ${celda(f.diferido, n)}</p>`;
  const pagadoF = Number.isInteger(f.pagado.centavos) && f.pagado.centavos === 0 ? "" : f.pagado.estado === "sin-dato" ? ""
    : `<div class="tres tras">${renglon("Ya pagado", "lo marcado que el estado todavía no trae (declarado)", celda(f.pagado, n))}`
      + `${renglon("Mínimo pendiente", "", celda(f.tras_pagos.minimo, n), "min")}`
      + `${renglon("Para no generar intereses, pendiente", "", celda(f.tras_pagos.pngi, n), "pngi")}`
      + `${renglon("Deuda total tras lo pagado", "", celda(f.tras_pagos.total, n), "tot")}</div>`;
  const concuerda = f.concuerda === false
    ? `<p class="apunte aviso">⚠ El modelo dice ${celda(f.deuda_modelo, n)} y el estado de cuenta otra cosa: manda el estado.</p>` : "";
  const msi = f.msi.estado === "medido"
    ? `<ul class="lista">${f.msi.promos.map((p) => `<li>${esc(p.restantes)} de ${esc(p.plazo)} · ${celda(p.mensual, n)} al mes · se libera ${esc(p.libera_en)}</li>`).join("")}</ul>`
    : `<p class="apunte">${esc(ESTADO_MSI[f.msi.estado])}</p>`;
  const tend = `<ul class="lista">${f.tendencia.periodos.map((p, j) => `<li>${esc(p)} — ${celda(f.tendencia.cierres[j], n)}</li>`).join("")}</ul>`
    + `<p class="apunte">Cambio contra el periodo anterior: ${celda(f.tendencia.delta, n)}</p>`;
  const costo = `<div class="cuenta">${renglon("Interés del periodo", f.costo.periodo ?? "", celda(f.costo.interes, n))}`
    + `${renglon("IVA del interés", "", celda(f.costo.iva, n))}`
    + `${renglon("Quedarse en el mínimo", "estimación de UN mes", celda(f.costo.quedarse_en_minimo, n))}</div>`;
  const sec = (titulo, cuerpo) => `<details class="plegado"><summary>${titulo}</summary><div class="cuerpo">${cuerpo}</div></details>`;
  return `<article class="tj" id="${id}" data-ficha>${cab}<div class="cuerpo">${ciclo}${tres}${pagadoF}${concuerda}`
    + `${sec("Compras a meses", msi)}${sec("Tendencia", tend)}${sec("Lo que costó", costo)}${n.html()}</div></article>`;
}

function capaFichas(m, rutas = null) {
  const fichas = m.fichas.length
    ? m.fichas.map((f, i) => fichaTarjeta(f, i, { enlace: rutas?.ficha ? rutas.ficha(f) : null })).join("")
    : `<p class="vacio">No hay tarjetas en el modelo.</p>`;
  return `<section class="capa" id="fichas" data-capa="fichas"><h2>Tarjeta por tarjeta</h2>${fichas}</section>`;
}

/** Préstamos, lo necesario y lo recuperable: lo que no es tarjeta y sí sale del mismo dinero. */
function capaOtros(m) {
  const n = notas();
  const prestamos = m.prestamos.map((p) => {
    const cab = `<p class="top"><b>${esc(p.etiqueta)}</b>${p.prioritaria ? ` <span class="tag">★ prioritaria</span>` : ""}</p>`;
    if (p.compuerta.estado !== "confiable") return `<div class="it" data-prestamo>${cab}${hueco(p.compuerta, "Este préstamo")}</div>`;
    const pagoP = Number.isInteger(p.pagado_del_mes.centavos) && p.pagado_del_mes.centavos === 0 ? ""
      : `${renglon("Pagado este mes", p.cubierta_del_mes ? "cubre la mensualidad (declarado)" : "declarado", celda(p.pagado_del_mes, n))}`
        + `${renglon("Lo que se debe tras lo pagado", "", celda(p.total_tras_pagos, n))}`;
    // El cruce contra el CONTRATO (§documentos-6): se DICE al lado de la derivada, nunca la reemplaza.
    const cruce = p.cruce_contrato == null || p.cruce_contrato === "sin-contrato" ? ""
      : renglon("Mensualidad del contrato", p.cruce_contrato === "distinta" ? "≠ distinta de la calculada: revisa saldo, tasa o plazo" : p.cruce_contrato === "coincide" ? "coincide con la calculada" : "sin calculada con qué cruzarla", celda(p.mensualidad_contrato, n));
    return `<div class="it" data-prestamo>${cab}<div class="cuenta">${renglon("Lo que se debe", "", celda(p.total, n))}`
      + `${renglon("Mensualidad", Number.isInteger(p.restantes) ? `${p.restantes} mes(es) restantes` : "", celda(p.mensualidad, n))}${cruce}${pagoP}</div>`
      + `${p.sin_fecha ? `<p class="apunte">Sin día de pago en el modelo: no entra al veredicto.</p>`
        : `<p class="apunte">Vence el día ${esc(p.dia_pago)} de cada mes: su mensualidad entra al veredicto.</p>`}</div>`;
  }).join("");
  const necesarios = m.necesarios.map((x) => {
    const sale = x.clase_flujo === "transferencia-interna" ? " — SALE PERO NO SE GASTA" : "";
    return `<div class="it"><p class="top"><b>${esc(x.etiqueta)}</b><span class="tag">${esc(x.clase_flujo ?? "sin clase")}${sale}</span></p>`
      + `<div class="cuenta">${renglon("Monto", "", celda(x.monto, n))}${Number.isInteger(x.pagado_del_mes.centavos) && x.pagado_del_mes.centavos === 0 ? ""
        : `${renglon("Pagado este mes", "declarado", celda(x.pagado_del_mes, n))}${renglon("Pendiente", "", celda(x.pendiente, n))}`}</div></div>`;
  }).join("");
  const r = m.reembolsos;
  const reemb = `<div class="it"><p class="top"><b>Recuperable</b>${Number.isInteger(r.n) ? `<span class="tag">${r.n} movimiento(s)</span>` : ""}</p>`
    + `<div class="cuenta">${renglon("Por cobrar", "no cuenta como dinero disponible", celda(r.recuperable, n))}</div></div>`;
  return `<section class="capa" id="otros" data-capa="otros"><h2>Préstamos y lo necesario</h2>`
    + `${prestamos || `<p class="vacio">No hay préstamos en el modelo.</p>`}${necesarios}${reemb}${n.html()}</section>`;
}

/** Las marcas de UNA tarjeta para el vencimiento de un límite de la agenda, con su estado. */
function marcasDeVencimiento(m, e, n) {
  const ms = (m.pagos_hechos ?? []).filter((x) => x.entidad === "tarjeta" && x.etiqueta === e.etiqueta && x.vencimiento === e.fecha && x.estado !== "retirado");
  if (!ms.length) return `<p class="apunte pago">¿Ya lo pagaste? Márcalo ${DONDE_SE_MARCA}.</p>`;
  return ms.map((x) => {
    const c = CARAS_DE_PAGO_HECHO[x.estado];
    return `<p class="apunte pago" data-marca><span class="cara">${c.glifo} ${esc(c.palabra)}</span> pagado el ${esc(x.fecha)}: ${celda(x.monto, n)}</p>`;
  }).join("");
}

/**
 * «YA LO PAGUÉ» (SPEC-finanzas§pago-hecho): cada marca con su estado, en palabras. Esta página no
 * marca ni retira (el teléfono es de SÓLO LECTURA, §14-G guard 5): dice cómo se hace en la Mac.
 */
function capaPagosHechos(m) {
  const n = notas();
  const lista = (m.pagos_hechos ?? []).filter((x) => x.estado !== "retirado");
  const filas = lista.map((x) => {
    const c = CARAS_DE_PAGO_HECHO[x.estado];
    const por = x.por ? ` ${POR[x.por]}` : "";
    return `<div class="it" data-pago-hecho data-estado="${esc(x.estado)}"><p class="top"><b>${esc(x.etiqueta)}</b>`
      + `<span class="tag">${esc(x.entidad)} · pagado el ${esc(x.fecha)}</span></p>`
      + `<p class="cara">${c.glifo} ${esc(c.palabra)}${esc(por)} — ${esc(x.glosa)}</p>`
      + `<div class="cuenta">${renglon("Monto", "lo que marcaste", celda(x.monto, n))}</div>`
      + `${x.efecto_glosa ? `<p class="apunte">${esc(x.efecto_glosa)}</p>` : ""}</div>`;
  }).join("");
  return `<section class="capa" id="pagos-hechos" data-capa="pagos-hechos"><h2>Pagos que marcaste</h2>`
    + `${filas || `<p class="vacio">No hay pagos marcados. Se marcan ${DONDE_SE_MARCA}.</p>`}`
    + `${filas ? `<p class="apunte">Se marcan y se retiran ${DONDE_SE_MARCA}; esta página sólo los muestra.</p>` : ""}${n.html()}</section>`;
}

// ── Capa 4 · Planear ───────────────────────────────────────────────────────────────────────

export function pestanaPlanear(m, { montos = false } = {}) {
  const pl = m.plan;
  const n = notas();
  const cab = `<h2>Planear</h2><p class="sub">El orden es el de tu estrategia declarada; esta página lo muestra, no lo decide.</p>`;
  // El PRESUPUESTO sale del gasto medido, no de los saldos de la deuda: la compuerta del plan no lo
  // calla (es otra sección, con sus propios huecos dichos celda por celda).
  const pres = bloquePresupuesto(pl.presupuesto, n);
  if (pl.compuerta.estado !== "confiable") {
    return `<section class="capa pestana" id="planear" data-capa="planear">${cab}${pres}${hueco(pl.compuerta, "El plan")}${n.html()}</section>`;
  }
  const o = pl.orden;
  const exc = o.excepcion?.aplicada ? `<p class="apunte">★ ${esc(o.excepcion.etiqueta)} va primero por excepción declarada.</p>` : "";
  const orden = o.ok
    ? `${exc}<ol class="orden">${o.filas.map((f) => `<li><b>${esc(f.etiqueta)}</b>${f.prioritaria ? " ★" : ""} <span class="tag">${esc(f.entidad)} · ${esc(f.tasa)} %</span><span class="v">${celda(f.saldo, n)}</span></li>`).join("")}</ol>`
    : `<p class="apunte" data-motivo="${esc(o.motivo)}">⚠ ${esc(comoFrase(o.glosa))}</p>`;
  const hi = pl.hitos;
  const hitos = hi?.ok && hi.siguiente
    ? `<p class="apunte">Lo siguiente a saldar: <b>${esc(hi.siguiente.etiqueta)}</b>.${hi.n_listos ? ` Ya quedaron ${hi.n_listos}.` : ""}</p>` : "";
  const h = pl.horizonte;
  let linea;
  if (h.compuerta.estado !== "confiable") linea = hueco(h.compuerta, "La línea de tiempo");
  else {
    const nivel = pl.presupuesto?.capacidad?.nivel ?? null;
    const supu = `<div class="supu"><p><b>Supuestos</b>:</p><ul>${
      h.supuestos.map((s) => `<li>${esc(nombreDeCifra(s.clave, { mayuscula: true }))}: ${celda(s.valor, n)} <span class="tag">${esc(rotuloDeOrigen(s.origen, nivel))}</span></li>`).join("")}</ul></div>`;
    const meta = h.libre_en
      ? `<p class="meta-libre">Libre de deuda en <b>${esc(h.libre_en)}</b>${h.por_lo_que_se_sabe ? " — por lo que se sabe" : ""}${esc(ORIGEN[h.supuestos[0]?.origen]?.sufijo ?? "")}</p>`
      : `<p class="meta-libre" data-motivo="${esc(h.motivo)}">Todavía no se puede decir cuándo. ${esc(comoFrase(h.glosa))}</p>`;
    const tl = h.calendario.length
      ? `<details class="plegado"><summary>Mes por mes (${h.calendario.length})</summary><div class="cuerpo"><ol class="tl">${h.calendario.map((c) =>
        `<li class="mes-tl${c.hitos.length ? " hito" : ""}"><span class="m">${esc(c.mes)}</span><span class="v">${celda(c.saldo_total, n)}</span>${
          c.hitos.length ? `<span class="hito-txt">✓ ${esc(enProsa(c.hitos))}</span>` : ""}</li>`).join("")}</ol></div></details>` : "";
    linea = `${meta}${supu}${tl}`;
  }
  const graficas = montos ? graficasDelPlan(m) : `<p class="nota-g">Montos OCULTOS (·····): las gráficas se dibujan en el tablero permanente del teléfono, tras vincularlo en la Mac.</p>`;
  return `<section class="capa pestana" id="planear" data-capa="planear">${cab}${pres}`
    + `<h3>Qué orden te recomiendo</h3>${bloqueRecomendacion(pl, n)}`
    + `<h3>Los tres niveles</h3>${bloqueEscenarios(pl, n)}`
    + `<h3>El orden declarado</h3>${orden}${hitos}`
    + `<h3>Cuándo quedas libre con el abono extra</h3>${linea}`
    + `<h3>Las gráficas</h3>${graficas}${n.html()}</section>`;
}

// ── El MODO AHORRO (PR-2 del plan de salida de deudas, SPEC-tablero§14-I). LEE el modelo: ────
// el tope, el diario, los escenarios y la recomendación los decidió el constructor; acá sólo se
// escriben. La dirección de una diferencia («más», «menos») viaja SIN cifra en el dato, así que la
// frase se puede escribir también con los montos apagados.

const NOMBRE_DE_ORDEN = { recomendado: "el recomendado", "prioritario-primero": "el declarado (el marcado primero)" };
const PALABRA_DE_DIRECCION = { mas: "más", menos: "menos" };
const FRASE_DE_PROPUESTA = {
  propuesto: (p) => `Tu primer mes con este nivel (${esc(p.primer_mes)}) cerró dentro del tope: el plan PROPONE pasar a <b>${esc(p.nivel)}</b>. Se cambia ${DONDE_SE_FIJA_NIVEL}.`,
  "no-propuesto": (p) => `Tu primer mes con este nivel (${esc(p.primer_mes)}) no cerró dentro del tope: el plan no propone subir el ajuste todavía.`,
  pendiente: (p) => `El nivel <b>${esc(p.nivel)}</b> se propone desde el segundo mes, si el primero cierra dentro del tope.`,
  "no-aplica": () => "",
};

/** Una lista de etiquetas como prosa, escapada. */
const prosa = (xs) => enProsa(xs.map((x) => esc(x)));

/** El tope mensual y el diario como RANGO por quincena, al nivel elegido (D-A, D-F). */
function bloquePresupuesto(p, n) {
  if (!p) return "";
  const par = p.parametros;
  const fuente = (x) => (x.fuente === "declarado" ? `declarado${x.desde ? ` desde ${esc(x.desde)}` : ""}` : "por defecto");
  const cab = `<h3>Tu presupuesto</h3><p class="apunte">Nivel de ajuste: <b>${esc(par.nivel.nombre)}</b> (conservar ${esc(par.nivel.pct)} % del gasto libre) — ${fuente(par.nivel)}.`
    + ` Lo mixto cuenta ${esc(par.pct_mixto_necesario.pct)} % necesario (${fuente(par.pct_mixto_necesario)}) y lo sin categoría ${esc(par.pct_sincat_necesario.pct)} % (${fuente(par.pct_sincat_necesario)}).</p>`;
  if (p.motivo) return `${cab}<div class="cuenta">${renglon("Gasto libre", "", celda(p.gasto_libre, n))}</div>`;
  const vent = p.ventana ? `<p class="sub">Medido sobre ${esc(p.ventana.n)} mes(es) completos (${esc(p.ventana.desde)} a ${esc(p.ventana.hasta)})${p.ventana.a_medio_ingerir.length ? ` · a medio ingerir: ${esc(p.ventana.a_medio_ingerir.join(", "))}` : ""}.</p>` : "";
  const tabla = tablaDeNiveles(["Nivel", "Tope/mes", "Por quincena", `Diario (rango ±${p.margen_pct} %)`], p.niveles.map((x) => ({
    elegido: x.elegido,
    celdas: [`${x.elegido ? "★ " : ""}${esc(x.nombre)} <span class="tag">${esc(x.pct)} %</span>`,
      celda(x.tope, n), celda(x.tope_quincena, n), `${celda(x.diario.minimo, n)} – ${celda(x.diario.maximo, n)}`],
  })), [1, 2, 3]);
  const u = p.ultimo_mes;
  const ultimo = u ? `<p class="apunte">En ${esc(u.mes)} (el último mes completo) el gasto libre fue ${celda(u.libre, n)}: ${u.dentro_del_tope ? "✓ DENTRO del tope de tu nivel" : "✕ FUERA del tope de tu nivel"}.</p>` : "";
  const prop = p.propuesta ? (FRASE_DE_PROPUESTA[p.propuesta.estado]?.(p.propuesta) ?? "") : "";
  const propuesta = prop ? `<p class="apunte">${prop}</p>` : "";
  // D6: quién manda en el objetivo se DICE — la meta por su nombre, o la regla con su porqué.
  const c = p.colchon;
  const colchon = c
    ? `<p class="apunte">Colchón: ${celda(c.previo, n)} antes de acelerar, ${celda(c.objetivo, n)} en total, con el ${esc(c.paralelo_pct)} % del abono.`
      + (c.fuente === "meta"
        ? ` El objetivo es el de tu meta <b>${esc(c.meta)}</b>; ya apartado: ${celda(c.apartado, n)}, falta ${celda(c.falta_previo, n)} del previo.`
        : ` Regla escrita: ${esc(c.glosa)}.`)
      // D-G (§documentos): el deducible del GMM es piso del previo; una meta lo acota y se dice.
      + (c.deducible_gmm?.estado === "derivado"
        ? ` El previo cubre al menos el deducible de gastos médicos mayores (${celda(c.deducible_gmm, n)})${c.deducible_acotado_por_meta ? ", salvo que tu meta declara un objetivo menor: manda la meta" : ""}.`
        : "")
      + `</p>`
    : "";
  const s = p.seguimiento;
  const elegido = s?.niveles.find((x) => x.elegido) ?? null;
  const seguimiento = s
    ? `<div class="cuenta seguimiento"><p><b>HOY · quincena ${esc(s.quincena)}</b> · ${esc(s.dias_restantes)} ${plural(s.dias_restantes, "día restante", "días restantes")} · ${s.provisional ? `<strong>PROVISIONAL</strong> (${esc(s.n_provisional)} ${plural(s.n_provisional, "fila", "filas")} del export; fuera de tus movimientos contables y del cuadre)` : "medido en tus movimientos"}</p>`
      + `${renglon("Gastado en la quincena", "gasto libre categorizado", celda(s.gastado_quincena, n))}`
      + `${renglon("Acumulado del mes", s.mes, celda(s.gastado_mes, n))}`
      + (elegido ? renglon("Rango de hoy", `${elegido.nombre} · ±${p.margen_pct} %`, `${celda(elegido.minimo, n)} – ${celda(elegido.maximo, n)}`) : "")
      + `</div>`
    : `<p class="apunte">⊘ Sin actividad del mes en curso: súbela en la Mac, en «Actualizar hoy».</p>`;
  const reglas = `<ul class="reglas"><li>${esc(p.reglas.colchon)}</li><li>${esc(p.reglas.extraordinarios)}</li></ul>`;
  const k = p.capacidad;
  const capacidad = k
    ? `<div class="cuenta capacidad">${renglon(nombreDeCifra("sobra-tras-mensualidades", { mayuscula: true }), `calculado al nivel ${k.nivel.nombre}${k.nivel.fuente === "declarado" ? "" : ` (por defecto: elígelo ${DONDE_SE_FIJA_NIVEL})`}`, celda(k.a_deuda, n))}</div>`
    : "";
  const nota = `<p class="sub">El diario se mira como RANGO, nunca como cifra exacta: al empezar cada quincena, (tope de la quincena − lo gastado en ella) ÷ los días que quedan.</p>`;
  // El riesgo declarado (§documentos-6): sin cifra, la frase que trae el modelo.
  const riesgos = (p.riesgos_declarados ?? []).length
    ? `<ul class="reglas riesgos">${p.riesgos_declarados.map((x) => `<li>⚠ ${esc(x.glosa)}</li>`).join("")}</ul>` : "";
  return `${cab}${vent}${tabla}${capacidad}${nota}${seguimiento}${ultimo}${propuesta}${colchon}${reglas}${riesgos}`;
}

/**
 * LA RECOMENDACIÓN (D-B) y lo que cuesta la alternativa, en palabras. El monto va por `celda`, así
 * que sin montos sale `·····`; la dirección («más», «menos») y los meses no son montos y se dicen.
 */
export function fraseDeRecomendacion(r, n) {
  const marcada = r.marcada ? `★ ${esc(r.marcada)}` : null;
  const otros = r.otros_prestamos.length ? prosa(r.otros_prestamos) : null;
  let orden;
  if (marcada) {
    const c = r.compromiso;
    const fijo = c?.monto?.estado !== "sin-dato"
      ? `un abono FIJO de compromiso a ${marcada} (${celda(c.monto, n)} al mes = su saldo ÷ ${esc(c.plazo)} meses)`
      : `${marcada} sin abono fijo (${esc(c?.monto?.glosa ?? "sin plazo")})`;
    orden = `${fijo}; todo lo demás en avalancha a las tarjetas, la tasa más alta primero${otros ? `; luego ${otros}` : ""}; y al final el resto de ${marcada}.`;
  } else {
    orden = `avalancha a las tarjetas, la tasa más alta primero${otros ? `, y luego ${otros}` : ""}.`;
  }
  const ca = r.costo_alternativa;
  let costo;
  if (ca.interes.estado === "sin-dato") {
    costo = `No se puede decir todavía qué cuesta la alternativa: ${esc(ca.interes.glosa ?? ca.motivo ?? "")}.`;
  } else {
    const interes = ca.interes_direccion === "igual" ? "el MISMO interés"
      : `${celda(ca.interes, n)} ${PALABRA_DE_DIRECCION[ca.interes_direccion]} de interés`;
    const meses = ca.meses_direccion === "igual" ? "quedarías libre el MISMO mes"
      : `${esc(ca.meses)} mes(es) ${PALABRA_DE_DIRECCION[ca.meses_direccion]} hasta quedar libre`;
    costo = `Pagar con ${NOMBRE_DE_ORDEN[r.alternativa]} costaría ${interes} y ${meses} (nivel ${esc(r.nivel)}).`;
  }
  return `<p class="accion"><b>Recomendado:</b> ${orden}</p><p class="apunte costo-alternativa">${costo}</p>`;
}

function bloqueRecomendacion(pl, n) {
  const r = pl.recomendacion;
  const dial = r.dial.length
    ? `<details class="plegado"><summary>El dial: cuánto del abono va a ★ ${esc(r.marcada)} (${r.dial.length} puntos)</summary><div class="cuerpo"><ol class="dial">${r.dial.map((d) =>
      `<li><span class="m">${esc(d.pct)} %</span> salda ★ en ${esc(d.saldado_marcada ?? "—")} · todo en ${esc(d.libre_en ?? "—")} · interés ${celda(d.interes, n)}${d.pct === 100 ? " ← el declarado" : ""}</li>`).join("")}</ol></div></details>`
    : "";
  return `${fraseDeRecomendacion(r, n)}${dial}`;
}

function bloqueEscenarios(pl, n) {
  const filas = pl.escenarios.map((e) => {
    const cab = [`${e.elegido ? "★ " : ""}${esc(e.nombre)} <span class="tag">${esc(e.pct)} %</span>`, celda(e.a_deuda, n)];
    if (e.motivo) return { elegido: e.elegido, celdas: [...cab, { colspan: 2, html: `— no se simula: ${esc(e.a_deuda.glosa ?? e.motivo)}` }] };
    const ord = (clave) => {
      const o = e.ordenes.find((x) => x.clave === clave);
      if (!o || o.motivo) return `— ${esc(o?.interes?.glosa ?? o?.motivo ?? "sin dato")}`;
      return `libre en <b>${esc(o.libre_en)}</b> (${esc(o.meses)} meses) · interés ${celda(o.interes, n)}`;
    };
    return { elegido: e.elegido, celdas: [...cab, ord("recomendado"), ord("prioritario-primero")] };
  });
  const sabe = pl.escenarios.some((e) => e.por_lo_que_se_sabe)
    ? `<p class="apunte">⚠ Por lo que se sabe: alguna tarjeta no tiene su diferido a meses medido, así que su saldo entero se simula como revolvente.</p>` : "";
  const saldar = pl.saldar_en.length
    ? `<details class="plegado"><summary>Al revés: cuánto abonar para quedar libre en una fecha</summary><div class="cuerpo"><ul>${pl.saldar_en.map((x) =>
      `<li>${esc(x.mes)} (${esc(x.meses)} meses): ${x.motivo ? `— ${esc(x.abono.glosa ?? x.motivo)}` : x.ya_cubierto ? "los pagos programados ya lo saldan" : `${celda(x.abono, n)} al mes · interés ${celda(x.interes, n)}`}</li>`).join("")}</ul></div></details>`
    : "";
  return `${tablaDeNiveles(["Nivel", "A deuda/mes", "Recomendado", "Declarado (marcado primero)"], filas, [1])}${sabe}${saldar}`;
}

// ── Las gráficas del plan (plan §6, PR-3). LEEN el modelo ya decidido, no juzgan nada: ────
// el orden sale de `plan.orden.filas`, la proyección de `plan.horizonte.calendario`, el diferido
// de cada ficha. Lo que el modelo NO tiene todavía (la serie medida por mes, los tres niveles, las
// promos MSI del lector) se declara como hueco, nunca se rellena.

/** #4 · deuda por tarjeta y préstamo, hoy, en el orden de la avalancha (el MISMO de la lista). */
function graficaDeudaPorDeuda(m) {
  const fichasPor = new Map(m.fichas.map((f) => [f.etiqueta, f]));
  const filas = m.plan.orden.filas.map((f) => ({
    nombre: `${f.prioritaria ? "★ " : ""}${f.etiqueta}`,
    total: Number.isInteger(f.saldo?.centavos) ? f.saldo.centavos : null,
    msi: f.entidad === "tarjeta" && Number.isInteger(fichasPor.get(f.etiqueta)?.diferido?.centavos)
      ? fichasPor.get(f.etiqueta).diferido.centavos : 0,
    color: f.prioritaria ? COLOR_DE_CUBETA["sin-categoria"] : f.entidad === "tarjeta" ? COLOR_DE_CUBETA.deuda : COLOR_DE_CUBETA.necesario,
    nota: f.tasa != null ? `${f.tasa}%` : "",
  }));
  return svgBarrasHorizontales({ filas, titulo: "Deuda por tarjeta y préstamo, hoy (orden de la avalancha)", montos: true });
}

/** #3 · la proyección de deuda por mes con el abono declarado (la línea de tiempo ya existe acá). */
function graficaDeudaPorMes(m) {
  const cal = m.plan.horizonte.calendario;
  if (!cal.length) {
    return figuraVacia({ titulo: "Deuda por mes y la proyección", motivo: `no hay línea de tiempo: el plan no pudo calcular el abono extra; decláralo ${DONDE_SE_DECLARA}.` });
  }
  const meses = cal.map((c) => c.mes);
  const datos = cal.map((c) => (Number.isInteger(c.saldo_total?.centavos) ? c.saldo_total.centavos : null));
  const hitos = cal.flatMap((c, i) => (c.hitos.length ? [{ indice: i, texto: c.hitos.join(", ") }] : []));
  const origen = m.plan.horizonte.supuestos[0]?.origen === "calculado" ? "calculado" : "declarado";
  const lineas = [{ nombre: `deuda simulada (abono ${origen})`, color: "var(--acento)", punteada: true, datos, hitos }];
  return svgLineas({ meses, lineas, titulo: `Deuda por mes: el camino a libre de deuda con el abono ${origen}`, montos: true })
    + `<p class="nota-g">La línea es una simulación con ese abono, no la deuda medida de cada mes. Abajo, los tres niveles con el orden recomendado.</p>`;
}

/** #3b · la proyección de cada NIVEL, con el orden recomendado (los escenarios del modo ahorro). */
function graficaNiveles(m) {
  const COLORES = { conservador: "var(--suave)", moderado: "var(--acento)", agresivo: "var(--alarma)", otro: "var(--tinta)" };
  const series = m.plan.escenarios
    .map((e) => ({ e, o: e.ordenes.find((x) => x.clave === "recomendado") }))
    .filter(({ o }) => o && !o.motivo && o.calendario.length);
  if (!series.length) {
    const motivo = m.plan.escenarios.find((e) => e.elegido)?.a_deuda?.glosa ?? "ningún nivel se pudo simular";
    return figuraVacia({ titulo: "Deuda por mes en cada nivel", motivo });
  }
  const meses = [...new Set(series.flatMap(({ o }) => o.calendario.map((c) => c.mes)))].sort();
  const lineas = series.map(({ e, o }) => {
    const porMes = new Map(o.calendario.map((c) => [c.mes, Number.isInteger(c.saldo_total?.centavos) ? c.saldo_total.centavos : null]));
    return { nombre: `${e.elegido ? "★ " : ""}${e.nombre}`, color: COLORES[e.nombre] ?? "var(--tinta)", grueso: e.elegido ? 3 : 2, punteada: !e.elegido, datos: meses.map((mm) => (porMes.has(mm) ? porMes.get(mm) : 0)) };
  });
  return svgLineas({ meses, lineas, titulo: "Deuda por mes en cada nivel (orden recomendado)", montos: true });
}

/** #6 · la liberación de MSI. En el modelo de hoy no hay promos leídas: se declara, no se inventa. */
function graficaMsi(m) {
  const conPromos = m.fichas.filter((f) => Array.isArray(f.msi?.promos) && f.msi.promos.length);
  if (!conPromos.length) {
    return figuraVacia({ titulo: "Liberación de MSI", motivo: "las compras a meses por tarjeta todavía no se leen del estado de cuenta." });
  }
  return figuraVacia({ titulo: "Liberación de MSI", motivo: "promos MSI sin calendario en este modelo." });
}

/** #5 · gasto libre acumulado del mes actual contra el tope del nivel elegido. */
function graficaPresupuestoActual(m) {
  const s = m.plan.presupuesto?.seguimiento;
  const elegido = m.plan.presupuesto?.niveles.find((x) => x.elegido) ?? null;
  if (!s) return figuraVacia({ titulo: "Cómo va el presupuesto del mes contra el tope", motivo: "no hay actividad del mes en curso; carga el export provisional." });
  const porDia = Object.fromEntries(s.por_dia.map((d) => [d.dia, d.gasto.centavos]));
  return svgPresupuestoDiario({
    porDia, dias: m.plan.presupuesto.dias, hastaDia: s.dia, tope: elegido?.tope?.centavos ?? null,
    // Los rótulos directos del diseño (PR 4): nombran las líneas sin leyenda.
    rotuloHoy: Number.isInteger(s.gastado_mes?.centavos) ? `hoy · ${pesosRedondos(s.gastado_mes.centavos)}` : null,
    rotuloTope: Number.isInteger(elegido?.tope?.centavos) ? `tope ${elegido.nombre} ${pesosRedondos(elegido.tope.centavos)}` : null,
    titulo: `Gasto libre acumulado de ${s.mes}${s.provisional ? " · PROVISIONAL" : ""}`,
    montos: true,
  }) + notaProvisional(s);
}

export const notaProvisional = (s) => (s.provisional ? `<p class="nota-g">PROVISIONAL · ${esc(s.n_provisional)} ${plural(s.n_provisional, "fila provisional", "filas provisionales")} (export de actividad o gasto anotado); todavía no ${plural(s.n_provisional, "viene de un estado de cuenta ni entra", "vienen de un estado de cuenta ni entran")} a su cuadre.</p>` : "");

/** Las tres gráficas de la pestaña «Planear» (teléfono), sólo con montos. */
function graficasDelPlan(m) {
  return `${graficaPresupuestoActual(m)}${graficaDeudaPorMes(m)}${graficaNiveles(m)}${graficaDeudaPorDeuda(m)}${graficaMsi(m)}`;
}

// ── La página ──────────────────────────────────────────────────────────────────────────────

const CARA_COBERTURA = { ciego: "⊘", vacia: "·", parcial: "◐", completa: "●" };
/** La cobertura YA declarada por el modelo, compartida por pagos y la portada del teléfono. */
export const tiraDeCobertura = (cob) => `<p class="tira">${CARA_COBERTURA[cob.nivel]} ${esc(cob.frase ?? cob.nivel)}</p>`;

/**
 * FAIL-CLOSED: un modelo que no cumple el contrato no se dibuja «con lo que haya» — se rechaza
 * nombrado. Sin `montos` devuelve la proyección SIN montos: la cara enmascarada no RECIBE un
 * `centavos`. Las TRES páginas pasan por acá: una sola puerta para las dos reglas.
 */
function preparar(modelo, montos) {
  const val = validarModeloPagos(modelo);
  if (!val.ok) {
    throw new Error(`pagos-pantalla: [modelo-invalido] ${val.errores.slice(0, 5).map((e) => `${e.ruta}: ${e.motivo}`).join(" · ")}`);
  }
  const m = montos ? modelo : proyectarSinMontos(modelo);
  return m;
}

/**
 * EL TELÉFONO NO ESCRIBE (D-G de SPEC-tablero§14-J) Y LO DICE (recibo 0320): el pie de cada página
 * nombra lo que se hace en la Mac, y todo «complétalo en Tu registro» que traiga una glosa del modelo
 * sale con su lugar («…, en la Mac»): en el teléfono no hay Tu registro.
 */
export const PIE_SOLO_LECTURA = "Sólo lectura · nada de esta página se guarda · «ya lo pagué», Tu registro y lo declarado se cambian en la Mac";
const pie = (m) => `<p class="pie">${PIE_SOLO_LECTURA}.</p>`;
// «complétala» (mensualidad) y «complétalo» comparten frase: el pattern admite las dos formas del verbo.
const SIN_LUGAR = new RegExp(`\\b${COMPLETALO.replace("complétalo", "complét[ao]l[oa]")}(?!, en la Mac)`, "g");
const envolverEnLaMac = (p) => envolver({ referente: REFERENTE_DE_PORTERO, ...p, cuerpo: p.cuerpo.replace(SIN_LUGAR, "$&" + COMPLETALO_EN_LA_MAC.slice(COMPLETALO.length)) });

/**
 * La página entera. Sin `montos` dibuja la proyección SIN montos.
 *
 * `rutas` (opcional) existe para la página SERVIDA (`lib/pagos-app.mjs`): `planear` es la ruta de
 * la pestaña sola y `ficha(f)` la de cada ficha sola, YA armadas por quien sirve. Sin `rutas` la
 * página es la de siempre, byte a byte (el volcado `--html` no tiene a dónde navegar).
 *
 * `arriba` (opcional) es HTML YA DIBUJADO que va primero en «Hoy». Desde el PR 6 (D2, recibo 0362)
 * la puerta ya no empotra el tablero compacto acá: «/» ES el tablero y esta página se sirve en
 * `/pagos`; el hueco deja de pasarla, y sin él la página es la de siempre, byte a byte.
 *
 * `abajo` (opcional) es HTML YA DIBUJADO que va al final, antes del pie: el botón «salir de este
 * teléfono» de la puerta permanente (SPEC-tablero§14-J). Tampoco lleva nada del modelo.
 *
 * `agenda: false` calla la agenda de esta página (el volcado `--html` la trae; la puerta también:
 * cada página del teléfono dice UNA sola lista de los próximos días, recibo 0320).
 *
 * `volver` (opcional, `{href, texto}`) reemplaza el ancla «Hoy» de la navegación por el enlace de
 * regreso al tablero: lo pasa la puerta cuando sirve esta página en `/pagos`, detrás de un enlace
 * (PR 6, D2). La página lleva `data-puerta-telefono`: es la pantalla «Pagos y deuda» DEL TELÉFONO
 * y su regla de medida es la del teléfono (D-6).
 */
export function renderPagos(modelo, { montos = false, rutas = null, arriba = "", abajo = "", agenda = true, volver = null } = {}) {
  const m = preparar(modelo, montos);
  const cob = m.cobertura;
  const g = m.confianza_global;
  const primero = volver ? `<a href="${esc(volver.href)}">${esc(volver.texto)}</a>` : `<a href="#veredicto">Hoy</a>`;
  const nav = `<nav class="pestanas" aria-label="capas">${primero}<a href="#fichas">Tarjetas</a><a href="${rutas?.planear ? esc(rutas.planear) : "#planear"}">Planear</a>${rutas?.gasto ? `<a href="${esc(rutas.gasto)}">Tu gasto</a>` : ""}</nav>`;
  const tira = tiraDeCobertura(cob)
    + `<p class="tira">${g.verificados} de ${g.total} campos verificados.${montos ? "" : " Montos OCULTOS (·····): esta copia no lleva cifras."}</p>`;
  const cuerpo = `${nav}${tira}<div class="hoy-capas" data-puerta-telefono>${arriba}${capaVeredicto(m)}${agenda ? capaAgenda(m) : ""}${capaFichas(m, rutas)}${capaOtros(m)}${capaPagosHechos(m)}</div>`
    + `${pestanaPlanear(m, { montos })}${abajo}${pie(m)}`;
  return envolverEnLaMac({ referente: REFERENTE_DE_PORTERO,
    titulo: "Pagos y deuda",
    encabezado: "Pagos y deuda",
    subtitulo: `Hoy ${m.hoy}`,
    cuerpo,
    css: CSS_PAGOS,
  });
}

/** La navegación de una página SOLA: de vuelta al tablero (PR 6: «/» ES el tablero), y a la otra página sola. */
function navDeVuelta(rutas, aqui) {
  const inicio = esc(rutas?.inicio ?? "/");
  const pagos = esc(rutas?.pagos ?? rutas?.inicio ?? "/");
  const planear = aqui === "planear" ? "" : `<a href="${esc(rutas?.planear ?? "#planear")}">Planear</a>`;
  return `<nav class="pestanas" aria-label="capas"><a href="${inicio}">← Tablero</a><a href="${pagos}#fichas">Tarjetas</a>${planear}</nav>`;
}

/**
 * UNA ficha, sola (la ruta `/ficha/<huella>` de la puerta, SPEC-tablero§14-G). Es la MISMA
 * `fichaTarjeta` de la página entera: la ficha no se dibuja dos veces de dos maneras. El índice lo
 * resuelve quien sirve (por la IDENTIDAD de la ficha); acá uno fuera de rango es un error de
 * programa, no un dato, y se dice.
 */
export function paginaFicha(modelo, indice, { montos = false, rutas = null } = {}) {
  const m = preparar(modelo, montos);
  const f = m.fichas[indice];
  if (!f) throw new Error(`pagos-pantalla: [ficha-fuera-de-rango] ${indice}`);
  const tira = montos ? "" : `<p class="tira">Montos OCULTOS (·····): esta copia no lleva cifras.</p>`;
  return envolverEnLaMac({ referente: REFERENTE_DE_PORTERO,
    titulo: "Pagos y deuda", encabezado: "Pagos y deuda", subtitulo: `Hoy ${m.hoy}`,
    cuerpo: `${navDeVuelta(rutas, "ficha")}${tira}<section class="capa" id="fichas" data-capa="fichas">${fichaTarjeta(f, indice)}</section>`
      + pie(m),
    css: CSS_PAGOS,
  });
}

/** La pestaña «Planear», sola (la ruta `/planear`). La MISMA `pestanaPlanear` de la página entera. */
export function paginaPlanear(modelo, { montos = false, rutas = null } = {}) {
  const m = preparar(modelo, montos);
  const tira = montos ? "" : `<p class="tira">Montos OCULTOS (·····): esta copia no lleva cifras.</p>`;
  return envolverEnLaMac({ referente: REFERENTE_DE_PORTERO,
    titulo: "Pagos y deuda", encabezado: "Pagos y deuda", subtitulo: `Hoy ${m.hoy}`,
    cuerpo: `${navDeVuelta(rutas, "planear")}${tira}${pestanaPlanear(m, { montos })}`
      + pie(m),
    css: CSS_PAGOS,
  });
}

// SIN NI UNA REFERENCIA EXTERNA (la promesa de `pagina-local.mjs`): sin `url(`, sin `://`.
// 360 px DE PRIMERA CLASE: toda cifra a ≥ 16 px, todo lo tocable a ≥ 44 px, y lo ancho envuelve;
// ninguna letra bajo 13 px (`.8125rem`) ni texto bajo 4.5:1 (D-6, recibo 0317).
export const CSS_PAGOS = `
:root{--ok:#2e7d4f;--sin:#a4680f}
@media (prefers-color-scheme:dark){:root{--ok:#7bc47f;--sin:#e0af68}}
h2{margin:28px 0 8px}
h3{margin:14px 0 4px}
.mesh{font-weight:400;color:var(--suave);font-size:var(--t-md)}
.pestanas{display:flex;gap:8px;margin:0 0 12px}
.pestanas a{flex:1;min-height:44px;display:flex;align-items:center;justify-content:center;border:1px solid var(--linea);border-radius:var(--r-2);text-decoration:none;font-weight:600;background:var(--caja)}
.pestana{display:none}
.pestana:target{display:block}
main:has(.pestana:target) .hoy-capas{display:none}
.num{font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-size:16px;font-weight:600;white-space:nowrap}
.apagado{color:var(--suave);letter-spacing:.1em}
.marca{font-size:var(--t-xs);color:var(--suave);margin-left:4px;white-space:nowrap}
.sd{display:inline-flex;flex-wrap:wrap;align-items:center;gap:2px 6px}
.nd{white-space:nowrap;font-weight:600;color:var(--sin);font-size:var(--t-sm)}
.glosa{color:var(--suave);font-size:var(--t-sm)}
.ghost{display:inline-block;height:14px;width:72px;border:1px dashed var(--linea);border-radius:var(--r-1);background:repeating-linear-gradient(45deg,transparent,transparent 5px,rgba(224,175,104,.2) 5px,rgba(224,175,104,.2) 10px);vertical-align:middle}
.hueco{border:1px dashed var(--t-ojo);border-radius:var(--r-2);padding:var(--sp-2) var(--sp-4);margin:var(--sp-2) 0;font-size:var(--t-sm);color:var(--t-tinta)}
.hueco p{margin:0}.hueco p+p{margin-top:var(--sp-1)}
.hueco .cerrado{font-weight:600;font-size:var(--t-xs);color:var(--t-ojo-texto);border:1px solid var(--t-ojo);border-radius:var(--r-1);padding:1px var(--sp-2);margin-right:var(--sp-2);white-space:nowrap}
.hueco .campo{display:inline-block;margin:4px 4px 0 0;font-size:var(--t-xs);border:1px dashed var(--linea);border-radius:999px;padding:0 8px}
.hueco code,.cmd code{overflow-wrap:anywhere}
.sinf{border:2px dashed var(--linea);border-radius:var(--r-2);padding:8px 12px;margin:0 0 10px;font-size:var(--t-md)}
.sinf ul{margin:4px 0 0;padding-left:18px}
.ver{background:var(--caja);border:1px solid var(--linea);border-left:5px solid var(--sin);border-radius:var(--r-2);padding:12px}
.ver-si{border-left-color:var(--ok)}
.ver-no{border-left-color:var(--alarma)}
.ver .a{font-size:var(--t-lg);font-weight:700;margin:0 0 6px}
.accion{margin:4px 0 8px}
.cuenta{display:grid;gap:6px;margin-top:6px}
.r{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:4px 10px;padding:7px 9px;border-radius:var(--r-1);background:var(--papel);border:1px solid var(--linea)}
.r .k{font-size:var(--t-sm);color:var(--suave);min-width:0}
.r .k b{display:block;color:var(--tinta);font-size:var(--t-md)}
.r .v{margin-left:auto;text-align:right;min-width:0}
.r.pngi{outline:2px solid var(--ok)}
.r.falta .num{color:var(--alarma)}
.plegado{margin:10px 0 0}
.plegado summary{min-height:44px;padding:10px 14px}
.paso{position:relative;margin:12px 0 0;padding-left:38px}
.paso .nro{position:absolute;left:0;top:2px;width:28px;height:28px;border-radius:50%;border:1px solid var(--linea);display:flex;align-items:center;justify-content:center;font-weight:700}
.paso h3{margin:0}
.por{font-size:var(--t-sm);color:var(--suave);margin:0 0 4px}
.it{background:var(--caja);border:1px solid var(--linea);border-radius:var(--r-2);padding:8px 10px;margin:6px 0}
.top{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px 8px;margin:0}
.tag,.tipo{font-size:var(--t-xs);color:var(--suave);text-transform:uppercase;letter-spacing:.04em}
a.ir{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
.enc{color:var(--alarma);font-weight:600;font-size:var(--t-md)}
.dia{display:grid;grid-template-columns:76px minmax(0,1fr);gap:8px;margin:10px 0}
.fecha{display:flex;flex-direction:column;padding-top:10px}
.fecha .f{font-family:var(--t-cifra);font-size:var(--t-xs);font-variant-numeric:tabular-nums;font-weight:600}
.fecha .w{font-size:var(--t-xs);color:var(--suave)}
.ev{background:var(--caja);border:1px solid var(--linea);border-left:4px solid var(--linea);border-radius:var(--r-2);padding:4px 10px 8px;margin-bottom:8px;min-width:0}
.ev-limite{border-left-color:var(--alarma)}
.ev-evento{border-left-color:var(--acento)}
.quien{margin:0;font-size:var(--t-sm);color:var(--suave)}
.pago{display:flex;align-items:center;gap:10px;min-height:44px;margin-top:8px;padding:0 10px;border:1px solid var(--linea);border-radius:var(--r-2);font-size:var(--t-md);cursor:pointer}
.pago input{width:22px;height:22px}
.ev:has(.pago input:checked){opacity:.55}
.vacio{color:var(--suave)}
.tj{background:var(--caja);border:1px solid var(--linea);border-radius:var(--r-3);margin:14px 0;overflow:hidden;scroll-margin-top:8px}
.tj:target{outline:3px solid var(--acento)}
.plastico{padding:10px 14px;border-bottom:1px solid var(--linea)}
.plastico h3{margin:0;font-size:var(--t-lg)}
.plastico h3 a.sola{display:inline-flex;align-items:center;min-height:44px}
.plastico p{margin:2px 0 0;font-size:var(--t-sm);color:var(--suave)}
.tj .cuerpo{padding:10px 14px 12px}
.ciclo{font-size:var(--t-md);margin:0 0 8px}
.tres{display:grid;gap:6px}
.apunte{font-size:var(--t-sm);color:var(--suave);margin:8px 0 0}
.aviso{color:var(--alarma)}
.lista{margin:0 0 6px;padding-left:18px;font-size:var(--t-md)}
.lista li{margin:4px 0}
.supuestos{margin:12px 0 0;padding-left:0;list-style:none;font-size:var(--t-xs);color:var(--suave)}
.supuestos .ref{font-weight:700}
.tabla-ancha{overflow-x:auto;margin:6px 0}
.niveles{border-collapse:collapse;width:100%;font-size:var(--t-sm)}
.niveles th,.niveles td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--linea);vertical-align:top}
.niveles th,.niveles .rot{font-size:var(--t-xs);color:var(--suave);text-transform:uppercase;letter-spacing:.04em}
.niveles .amount{text-align:right}
.niveles .rot{display:none;font-weight:400;text-align:left}
.niveles .dato b{font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-weight:600}
.niveles tr.elegido td{font-weight:600;background:var(--caja)}
@media (max-width:560px){
.niveles,.niveles tbody,.niveles tr{display:block}
.niveles thead{display:none}
.niveles tr{border-bottom:1px solid var(--linea);padding:4px 0}
.niveles tr.elegido{background:var(--caja)}
.niveles td{display:block;border:0;padding:3px 8px}
.niveles tr.elegido td{background:none}
.niveles td:has(.rot){display:grid;grid-template-columns:minmax(0,8.5em) minmax(0,1fr);gap:0 10px;align-items:baseline}
.niveles .rot{display:block}
}
.reglas{margin:6px 0 0;padding-left:18px;font-size:var(--t-sm);color:var(--suave)}
.dial{padding-left:0;list-style:none;font-size:var(--t-sm)}
.dial li{margin:4px 0}
.dial .m{display:inline-block;min-width:44px;font-weight:700}
.orden{padding-left:22px}
.orden li{margin:6px 0}
.orden .v{display:block}
.supu{border:1px solid var(--linea);border-radius:var(--r-2);padding:8px 10px;font-size:var(--t-sm);margin:8px 0}
.supu ul{margin:4px 0 0;padding-left:18px}
.meta-libre{font-size:var(--t-lg)}
.tl{list-style:none;padding:0;margin:0}
.mes-tl{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 10px;padding:6px 0;border-bottom:1px solid var(--linea)}
.mes-tl .m{font-weight:600}
.hito-txt{width:100%;color:var(--ok);font-weight:600;font-size:var(--t-sm)}
.mesv ul{margin:2px 0 8px;padding-left:18px;font-size:var(--t-md)}
${CSS_GRAFICAS}
${CSS_TABLERO}
${CSS_PUERTA_DISENO}
`.trim();
