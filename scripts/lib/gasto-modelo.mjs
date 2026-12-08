// gasto-modelo — «Tu gasto», la pantalla DEDICADA de análisis de gasto de la app local (pedido del
// capitán 2026-11-05; diseño: §5 de la hoja de ruta del asesor). PURO: sin `fs`, sin libro, sin reloj.
//
// COMPONE, NO CALCULA. Cada bloque es una pieza que ya existe, leída con la misma vara:
//   1. el mes contra tu promedio — `presupuestoPorCategoria` (al 100 %: lo gastado y el promedio de
//      la ventana, sin semáforo por categoría: D1 = a) y `promedioDeVentana` por cubeta;
//   2. lo recortable — `armarEscenario` (la MISMA simulación de `/escenario`, `simularPlanDeuda`
//      adentro) con la categoría recortada a la mitad de lo que tu nivel le deja; el botón lleva las
//      variables de ESE escenario (`cuerpoDeVariables`) a `/escenario`;
//   3. bajar a comercio — la «cabeza» de la sesión de grupos (`palabrasSignificativas`), luego el
//      destinatario (`normalizarBeneficiario`); sin ninguna, «sin nombre legible», jamás adivinado;
//   4. lo que le pagas al banco — `costosPorTarjetaPeriodo` (intereses e IVA del estado) más lo de
//      `gasto.comisiones` que `clasificarCostoExplicito` no reconoce como interés ni IVA (una sola
//      vez cada peso: la categoría ya incluye los intereses);
//   5. fugas — el detector de abajo (`fugasDelGasto`: nuevos y posibles dobles; lo recurrente es de
//      `recurrentes-modelo`, un solo juez), sólo patrones sobre filas ya categorizadas, y
//      las compras NUEVAS a meses de la ficha (`parcialidad === 1` en el estado leído);
//   6. puntos ciegos — lo sin categoría y el efectivo del bloque 1, y la frescura por carpeta;
//   7. el ritmo — el gasto libre (`porDia` de `composicionPorMes`) por día desde tu pago y por día
//      de la semana.
//
// LOS NOMBRES DE COMERCIO VIVEN SÓLO EN ESTE MODELO Y EN SU PANTALLA DE LA MAC (recibo 0328): nada de
// acá imprime, y la puerta del teléfono no lo compone (D-R6).

import { presupuestoPorCategoria, promedioDeVentana, ventanaCompleta, claseDeCategoria, composicionPorMes } from "./presupuesto-modelo.mjs";
import { armarEscenario, variablesVigentes } from "./escenario.mjs";
import { palabrasSignificativas } from "./grupos-residuo.mjs";
import { normalizarBeneficiario } from "./destino-transferencia.mjs";
import { clasificarCostoExplicito } from "./costo-tarjetas.mjs";
import { TOLERANCIA_DIAS_DUP } from "./dedup-estados.mjs";
import { calendarioDePago } from "./perfil-laboral.mjs";

import { bancoDeInstitucion, mesesEntre, observacionDelGasto, iso } from "./gasto-observacion.mjs";

export const VERSION_GASTO = 2;

/** Cuántos ciclos hacen «recurrente» a un cargo: lo lee el detector de suscripciones (`CICLOS_SEGURA`). */
export const MESES_DE_RECURRENTE = 3;
/** «Nuevo»: su primer movimiento cae en los últimos tantos días. */
export const DIAS_DE_NUEVO = 60;
/** Cuántos movimientos se listan por comercio (el resto se CUENTA, jamás se calla). */
export const MOVIMIENTOS_POR_COMERCIO = 12;
/** Cuántos comercios se listan por categoría (los demás se cuentan). */
export const COMERCIOS_POR_CATEGORIA = 15;

/** Las cubetas del bloque 1, en el orden del tablero «3a». */
export const CUBETAS = Object.freeze(["necesario", "discrecional", "mixto", "deuda", "sin-categoria"]);
/** La palabra de lectura de una diferencia contra tu promedio (NO es un semáforo). */
export const DIRECCIONES = Object.freeze(["arriba", "abajo", "igual"]);
/** Las fugas, cerradas. */
export const CLASES_DE_FUGA = Object.freeze(["nuevo", "posible-doble", "msi-nueva"]);

const SIN_NOMBRE = "sin nombre legible";
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const mesDe = (f) => String(f.fecha ?? "").slice(0, 7);
const diaJuliano = (fecha) => Date.UTC(Number(fecha.slice(0, 4)), Number(fecha.slice(5, 7)) - 1, Number(fecha.slice(8, 10))) / 86400000;
const direccion = (d) => (d > 0 ? "arriba" : d < 0 ? "abajo" : "igual");
const porNombre = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** El COMERCIO de una fila: la cabeza de la sesión de grupos, si no el destinatario, si no nada. */
export function comercioDe(f) {
  const p = palabrasSignificativas(f.descripcion ?? "");
  if (p.length) return p[0];
  const b = normalizarBeneficiario(f.beneficiario);
  return b || SIN_NOMBRE;
}

/** Las filas de GASTO (cargos en una categoría de gasto o sin categoría; ni mecánica ni ingreso). */
export function filasDeGasto(filas, tax) {
  return filas.filter((f) => {
    if (!(f.monto_centavos < 0) || !RE_FECHA.test(String(f.fecha ?? ""))) return false;
    const k = claseDeCategoria(tax, f.categoria);
    return k !== "mecanica" && k !== "ingreso";
  });
}

// ── 1 · EL MES CONTRA TU PROMEDIO ────────────────────────────────────────────────────────────

function mesContraPromedio({ porMes, tax, hoy, pctMixto, pctSincat }) {
  if (!porMes || !tax) return { ok: false, motivo: "gasto-no-medido" };
  const pc = presupuestoPorCategoria({ porMes, tax, hoy, nivelPct: 100, pctMixtoNec: pctMixto, pctSincatNec: pctSincat });
  if (!pc.ok) return { ok: false, motivo: pc.motivo };
  const PROM = promedioDeVentana({ porMes, ventana: pc.ventana.meses });
  const bm = porMes[pc.comparado.mes];
  const fila = (f) => ({ categoria: f.categoria, cubeta: f.cubeta, mes_centavos: f.gastado, promedio_centavos: f.promedio, diferencia_centavos: f.gastado - f.promedio, direccion: direccion(f.gastado - f.promedio) });
  const categorias = [...pc.libres, ...pc.no_recorta, pc.sin_categoria].map(fila)
    .sort((a, b) => Math.abs(b.diferencia_centavos) - Math.abs(a.diferencia_centavos) || porNombre(a.categoria, b.categoria));
  return {
    ok: true,
    comparado: pc.comparado,
    ventana: pc.ventana,
    cubetas: CUBETAS.map((c) => ({ cubeta: c, mes_centavos: bm[c], promedio_centavos: PROM[c], diferencia_centavos: bm[c] - PROM[c], direccion: direccion(bm[c] - PROM[c]) })),
    categorias,
    sin_categoria: { ...fila(pc.sin_categoria), proporcion: pc.sin_categoria.proporcion },
  };
}

// ── 2 · LO RECORTABLE, ORDENADO POR LO QUE TE ADELANTA LA FECHA ──────────────────────────────

/**
 * Para cada categoría libre o mixta: el escenario con ESA categoría a la mitad de lo que tu nivel le
 * deja (`r.<cat>` = nivel / 2), contra tu plan. La simulación ES la de `/escenario`.
 */
function recortables(base, cuerpoDeVariables) {
  if (!base) return { ok: false, motivo: "escenario-ilegible" };
  if (!base.categorias.length) return { ok: false, motivo: base.motivoCategorias ?? "sin-categorias" };
  const vig = variablesVigentes(base);
  const ident = armarEscenario(base, {});
  if (!ident.identidad.ok) return { ok: false, motivo: "escenario-no-reproduce-el-plan" };
  const mitad = Math.floor(vig.nivel / 2);
  if (mitad === vig.nivel) return { ok: false, motivo: "nivel-sin-libre" };
  const libreHoy = new Map((ident.escenario?.recortes ?? []).map((x) => [x.categoria, x.libre_centavos]));
  const filas = base.categorias.map((c) => {
    const a = armarEscenario(base, { [`r.${c.categoria}`]: String(mitad) });
    const d = a.diferencia;
    const r = a.escenario?.recortes?.find((x) => x.categoria === c.categoria) ?? null;
    const antes = libreHoy.get(c.categoria);
    return {
      categoria: c.categoria, cubeta: c.cubeta, promedio_centavos: c.promedio_centavos, pct: mitad,
      // Lo que deja de ir a esa categoría cada mes: su parte libre con tu nivel menos la recortada.
      libera_centavos: r && Number.isInteger(r.libre_centavos) && Number.isInteger(antes) ? antes - r.libre_centavos : null,
      meses: d?.meses ?? null, meses_direccion: d?.meses_direccion ?? null,
      interes_centavos: d?.interes_centavos ?? null, interes_direccion: d?.interes_direccion ?? null,
      motivo: a.motivo ?? d?.motivo ?? null,
      escenario: a.escenario && !a.errores.length ? cuerpoDeVariables(base, a.variables) : null,
    };
  });
  const adelanto = (f) => (f.meses_direccion === "antes" ? f.meses : f.meses_direccion === "despues" ? -f.meses : 0);
  const ahorro = (f) => (f.interes_direccion === "menos" ? f.interes_centavos : f.interes_direccion === "mas" ? -f.interes_centavos : 0);
  filas.sort((a, b) => adelanto(b) - adelanto(a) || ahorro(b) - ahorro(a) || porNombre(a.categoria, b.categoria));
  return { ok: true, nivel_pct: vig.nivel, pct: mitad, libre_en: base.vigente.libre_en, filas };
}

// ── 3 · BAJAR A COMERCIO ────────────────────────────────────────────────────────────────────

function porComercio(gasto, { meses, tax }) {
  const enVentana = gasto.filter((f) => meses.includes(mesDe(f)));
  const cats = new Map();
  for (const f of enVentana) {
    const id = claseDeCategoria(tax, f.categoria) === "sin-categoria" ? (tax?.sin_categoria ?? "sin-categoria") : f.categoria;
    const c = cats.get(id) ?? { categoria: id, cubeta: claseDeCategoria(tax, id), total_centavos: 0, n: 0, comercios: new Map() };
    const nombre = comercioDe(f);
    const m = c.comercios.get(nombre) ?? { comercio: nombre, total_centavos: 0, n: 0, filas: [] };
    m.total_centavos -= f.monto_centavos; m.n += 1; m.filas.push(f);
    c.total_centavos -= f.monto_centavos; c.n += 1;
    c.comercios.set(nombre, m); cats.set(id, c);
  }
  const mov = (f) => ({ fecha: f.fecha, hora: f.hora ?? null, descripcion: f.descripcion ?? "", institucion: f.institucion ?? null, monto_centavos: f.monto_centavos, provisional: f.provisional === true });
  return [...cats.values()]
    .sort((a, b) => b.total_centavos - a.total_centavos || porNombre(a.categoria, b.categoria))
    .map((c) => {
      const todos = [...c.comercios.values()].sort((a, b) => b.total_centavos - a.total_centavos || porNombre(a.comercio, b.comercio));
      return {
        categoria: c.categoria, cubeta: c.cubeta, total_centavos: c.total_centavos, n: c.n,
        n_comercios: todos.length,
        comercios: todos.slice(0, COMERCIOS_POR_CATEGORIA).map((m) => {
          const filas = [...m.filas].sort((a, b) => porNombre(b.fecha, a.fecha));
          return { comercio: m.comercio, total_centavos: m.total_centavos, n: m.n, movimientos: filas.slice(0, MOVIMIENTOS_POR_COMERCIO).map(mov), n_mas: Math.max(0, filas.length - MOVIMIENTOS_POR_COMERCIO) };
        }),
      };
    });
}

// ── 4 · LO QUE LE PAGAS AL BANCO ────────────────────────────────────────────────────────────

/**
 * El MES de una COMISIÓN del banco (el periodo del estado; si no, el de la fecha), o `null` si la
 * fila no lo es: comisión es lo de `gasto.comisiones` que `clasificarCostoExplicito` NO reconoce
 * como interés ni IVA (eso ya lo contó el estado). UNA regla para `loDelBanco` y para el bloque de
 * comisiones (`comisiones-modelo.mjs`): así cada peso se cuenta una vez.
 */
export function mesDeComision(f) {
  if (f.categoria !== "gasto.comisiones" || clasificarCostoExplicito(f.descripcion) !== null) return null;
  return /^\d{4}-\d{2}$/.test(String(f.periodo ?? "")) ? f.periodo : mesDe(f);
}

export function loDelBanco({ costos, gasto, meses }) {
  // `estados` cuenta los estados de tarjeta del periodo: un mes sin ninguno NO es un cero de
  // intereses, es un mes que el estado todavía no dijo (la vista lo dibuja como hueco).
  const porMes = new Map(meses.map((m) => [m, { mes: m, estados: 0, intereses_centavos: 0, iva_centavos: 0, comisiones_centavos: 0 }]));
  const porTarjeta = new Map();
  let nMixtos = 0;
  for (const f of costos?.filas ?? []) {
    if (!porMes.has(f.periodo)) continue;
    const m = porMes.get(f.periodo);
    m.intereses_centavos += f.intereses_centavos; m.iva_centavos += f.iva_centavos; m.estados += 1;
    nMixtos += f.n_mixtos ?? 0;
    const t = porTarjeta.get(f.tarjeta) ?? { tarjeta: f.tarjeta, intereses_centavos: 0, iva_centavos: 0, comisiones_centavos: 0 };
    t.intereses_centavos += f.intereses_centavos; t.iva_centavos += f.iva_centavos;
    porTarjeta.set(f.tarjeta, t);
  }
  // Las comisiones: lo de `gasto.comisiones` que NO es interés ni IVA (eso ya lo contó el estado).
  for (const f of gasto) {
    const mes = mesDeComision(f);
    if (mes === null || !porMes.has(mes)) continue;
    porMes.get(mes).comisiones_centavos -= f.monto_centavos;
  }
  const filas = [...porMes.values()].map((m) => ({ ...m, total_centavos: m.intereses_centavos + m.iva_centavos + m.comisiones_centavos }));
  const medidos = filas.filter((m) => m.estados > 0);
  const total = medidos.reduce((a, m) => a + m.total_centavos, 0);
  return {
    ok: true, meses: filas, total_centavos: total, n_meses_medidos: medidos.length,
    promedio_centavos: medidos.length ? Math.round(total / medidos.length) : null,
    tarjetas: [...porTarjeta.values()].map((t) => ({ ...t, total_centavos: t.intereses_centavos + t.iva_centavos })).sort((a, b) => b.total_centavos - a.total_centavos || porNombre(a.tarjeta, b.tarjeta)),
    n_mixtos: nMixtos,
    problemas: (costos?.problemas ?? []).length,
  };
}

// ── 5 · FUGAS ───────────────────────────────────────────────────────────────────────────────

/**
 * EL DETECTOR de fugas: PURO, sólo patrones sobre filas YA categorizadas. No decide nada del plan.
 *   · nuevo           — un comercio cuyo PRIMER movimiento cae en los últimos `DIAS_DE_NUEVO` días;
 *   · posible-doble   — el mismo comercio y el MISMO importe a ≤ `TOLERANCIA_DIAS_DUP` días (la vara del dedup).
 * Lo RECURRENTE y los CAMBIOS DE PRECIO ya no son de este detector: los juzga UNO solo, el de
 * «Suscripciones y comisiones» (`recurrentes-modelo.mjs`, `SPEC-app-local§suscripciones` D1 = a),
 * que separa carpetas, lee lo acotado y la observación (la sonda midió a éste fallando en 5 de 7).
 * «Sin nombre legible» no es un comercio, y lo que cobra el banco tiene su bloque: no entran.
 */
export function fugasDelGasto(gasto, { hoy, tax }) {
  const por = new Map();
  for (const f of gasto) {
    const c = comercioDe(f);
    // Lo que cobra el banco (cubeta deuda) no es una fuga: es su propio bloque.
    if (c === SIN_NOMBRE || claseDeCategoria(tax, f.categoria) === "deuda") continue;
    (por.get(c) ?? por.set(c, []).get(c)).push(f);
  }
  const out = [];
  const hoyJ = diaJuliano(hoy);
  for (const [comercio, fs] of [...por.entries()].sort((a, b) => porNombre(a[0], b[0]))) {
    const filas = [...fs].sort((a, b) => porNombre(a.fecha, b.fecha) || a.monto_centavos - b.monto_centavos);
    const ultima = filas.at(-1);
    if (hoyJ - diaJuliano(filas[0].fecha) <= DIAS_DE_NUEVO) {
      out.push({ clase: "nuevo", comercio, categoria: ultima.categoria, n: filas.length, total_centavos: -filas.reduce((a, f) => a + f.monto_centavos, 0), fecha: filas[0].fecha });
    }
    for (let i = 1; i < filas.length; i++) {
      const a = filas[i - 1];
      const b = filas[i];
      if (a.monto_centavos === b.monto_centavos && diaJuliano(b.fecha) - diaJuliano(a.fecha) <= TOLERANCIA_DIAS_DUP) {
        out.push({ clase: "posible-doble", comercio, categoria: b.categoria, importe_centavos: -b.monto_centavos, fecha: a.fecha, fecha_2: b.fecha });
      }
    }
  }
  return out;
}

/** Las compras NUEVAS a meses: la primera parcialidad en el estado que la ficha leyó. */
function msiNuevas(fichas = []) {
  const nuevas = [];
  const sinLector = [];
  for (const f of fichas) {
    const m = f.msi;
    if (!m || m.estado !== "medido") { sinLector.push({ tarjeta: f.etiqueta, estado: m?.estado ?? "sin-lector" }); continue; }
    for (const p of m.promos) {
      if (p.parcialidad === 1) nuevas.push({ clase: "msi-nueva", tarjeta: f.etiqueta, periodo: m.periodo, plazo: p.plazo, restantes: p.restantes, mensualidad_centavos: p.mensualidad?.centavos ?? null });
    }
  }
  return { nuevas, sinLector };
}

// ── 6 · PUNTOS CIEGOS ───────────────────────────────────────────────────────────────────────

function frescura(filas, hoy) {
  const por = new Map();
  for (const f of filas) {
    if (!RE_FECHA.test(String(f.fecha ?? "")) || f.anotada === true) continue; // I8: anotar no es ver la carpeta
    const k = f.institucion ?? "";
    const x = por.get(k) ?? { institucion: f.institucion ?? null, hasta: f.fecha, provisional: false };
    if (f.fecha > x.hasta) x.hasta = f.fecha;
    if (f.provisional === true) x.provisional = true;
    por.set(k, x);
  }
  const mesHoy = hoy.slice(0, 7);
  const delMes = filas.filter((f) => mesDe(f) === mesHoy && f.anotada !== true).map((f) => f.fecha).sort();
  return {
    carpetas: [...por.values()].sort((a, b) => porNombre(a.hasta, b.hasta) || porNombre(String(a.institucion), String(b.institucion))),
    mes_en_curso_hasta: delMes.at(-1) ?? null,
  };
}

// ── 7 · EL RITMO ────────────────────────────────────────────────────────────────────────────

/** Los días de pago del registro (el primer ingreso con calendario), o null: la quincena del CALENDARIO. */
function diasDePago(ingresos = []) {
  for (const i of ingresos) {
    const c = calendarioDePago(i);
    if (c.ok && c.dias.length >= 2) return [...c.dias].sort((a, b) => a - b);
  }
  return null;
}

const diasDelMes = (mes) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
const mesAnterior = (mes) => { const y = Number(mes.slice(0, 4)); const m = Number(mes.slice(5, 7)); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };

/** Cuántos días van desde el último pago (0 = el día del pago); antes del primero, desde el último del mes anterior. */
function diasDesdeElPago(dia, pagos, mes) {
  const antes = pagos.filter((p) => p <= dia);
  return antes.length ? dia - antes.at(-1) : dia + diasDelMes(mesAnterior(mes)) - pagos.at(-1);
}

function ritmo({ porMes, meses, gasto, tax, ingresos }) {
  const pagos = diasDePago(ingresos);
  const quincena = new Map();
  for (const m of meses) {
    for (const [d, c] of Object.entries(porMes?.[m]?.porDia ?? {})) {
      const k = pagos ? diasDesdeElPago(Number(d), pagos, m) : (Number(d) <= 15 ? Number(d) - 1 : Number(d) - 16);
      quincena.set(k, (quincena.get(k) ?? 0) + c);
    }
  }
  const semana = Array.from({ length: 7 }, (_, i) => ({ dia: i, total_centavos: 0 }));
  for (const f of gasto) {
    if (!meses.includes(mesDe(f))) continue;
    const k = claseDeCategoria(tax, f.categoria);
    if (k !== "discrecional" && k !== "mixto" && k !== "sin-categoria") continue;
    semana[new Date(diaJuliano(f.fecha) * 86400000).getUTCDay()].total_centavos -= f.monto_centavos;
  }
  const n = Math.max(1, meses.length);
  const maxQ = Math.max(...quincena.keys(), 14);
  return {
    base: pagos ? "pago" : "calendario", dias_de_pago: pagos ?? [],
    quincena: Array.from({ length: Math.min(maxQ, 16) + 1 }, (_, k) => ({ dia: k, promedio_centavos: Math.round((quincena.get(k) ?? 0) / n) })),
    semana: semana.map((s) => ({ dia: s.dia, promedio_centavos: Math.round(s.total_centavos / n) })),
    n_meses: meses.length,
  };
}

// ── 8 · EXPLORAR: el periodo que eliges, las gráficas y los hábitos ────────────────────────────
//
// Pedido del capitán 2026-11-11 (D-GASTO): ver el gasto por mes, por semana, por rango, por banco y
// por categoría, con gráficas que muestren sus HÁBITOS. Todo acá se compone de las MISMAS filas de
// siempre (ningún dato nuevo del esquema) y respeta las reglas de la casa: un hueco se dibuja como
// hueco (`null`, jamás un cero inventado), ningún semáforo por categoría (la diferencia se DICE), y
// el comercio sólo se compone cuando `conComercio` (la Mac; el teléfono NUNCA: recibo 0328 intacto).

export const TIPOS_DE_PERIODO = Object.freeze(["mes", "semana", "rango"]);
export const CLASES_DE_HABITO = Object.freeze(["dia-caro", "tendencia-tres-meses", "disparo-tras-pago", "concentracion-comercio", "sin-categoria-alta"]);
/** A qué gráfica de la pantalla enlaza cada hábito (su evidencia). */
export const GRAFICA_DE_HABITO = Object.freeze({
  "dia-caro": "ritmo", "disparo-tras-pago": "ritmo", "tendencia-tres-meses": "tendencia",
  "concentracion-comercio": "detalle", "sin-categoria-alta": "categorias",
});
export const MESES_DE_TENDENCIA = 12;
export const SEMANAS_DE_TENDENCIA = 12;
/** El día caro cuenta como hábito cuando es al menos 1.25× el día barato. */
export const UMBRAL_DIA_CARO_X100 = 125;
/** El disparo tras el pago cuenta como hábito desde +10 % por día. */
export const UMBRAL_DISPARO_PCT = 10;
/** La proyección «a este ritmo» calla antes de tantos días transcurridos: menos es ruido de un día raro. */
export const DIAS_MINIMOS_PROYECCION = 3;

/**
 * LA PROYECCIÓN «A ESTE RITMO» (mock aprobado 2026-11-15; pedido del capitán 2026-11-16 en la
 * enmienda del 0350): cuánto cerraría el MES EN CURSO a medias si el ritmo de lo observado se
 * repitiera lo que falta. SÓLO habla del mes en curso (proyectar un mes pasado no significa nada:
 * ya cerró, y si está a medias es ingesta pendiente, no futuro), SÓLO con un mínimo de días
 * transcurridos, y viaja SIEMPRE con su base (días) para que la vista la DECLARE como lo que es:
 * una proyección que repite el pasado, jamás una predicción. No repone lo que falta cargar: el
 * aviso de la banda de confianza sigue siendo el que dice que el mes está a medias.
 */
export function proyeccionAEsteRitmo({ hoy, periodo, parcial, total_centavos, n }) {
  if (periodo?.tipo !== "mes" || periodo.mes !== String(hoy ?? "").slice(0, 7) || parcial !== true) return null;
  const transcurridos = Number(String(hoy).slice(8, 10));
  if (!Number.isInteger(transcurridos) || transcurridos < DIAS_MINIMOS_PROYECCION) return null;
  if (!Number.isInteger(total_centavos) || total_centavos <= 0 || !Number.isInteger(n) || n < 1) return null;
  const dias = diasDelMes(periodo.mes);
  return { proyectado_centavos: Math.round((total_centavos / transcurridos) * dias), transcurridos, dias_mes: dias };
}

const RE_MES = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const isoDe = (j) => new Date(j * 86400000).toISOString().slice(0, 10);
const julianoDeIso = (f) => diaJuliano(f);
/** El lunes (juliano) de la semana de un día juliano (semana LUN–DOM). */
const lunesDe = (j) => j - ((new Date(j * 86400000).getUTCDay() + 6) % 7);
const dowDe = (j) => (new Date(j * 86400000).getUTCDay() + 6) % 7; // 0 = lunes
const semanaDelMesDe = (j) => Math.min(4, Math.floor((Number(isoDe(j).slice(8, 10)) - 1) / 7)); // 0..4

/** Las semanas (LUN–DOM) que tocan el rango de fechas de las filas: `{id, ini, fin}` julianos. */
export function semanasDelGasto(gasto) {
  const js = gasto.map((f) => diaJuliano(f.fecha)).filter(Number.isFinite);
  if (!js.length) return [];
  const semanas = [];
  for (let l = lunesDe(Math.min(...js)); l <= Math.max(...js); l += 7) {
    semanas.push({ id: isoDe(l), ini: l, fin: l + 6 });
  }
  return semanas;
}

/**
 * El periodo pedido por la URL, NORMALIZADO y fail-closed: un tipo desconocido cae a «mes», un mes
 * sin forma al mes calendario actual, una semana desconocida a la última, un rango
 * incompleto o invertido se completa y se ordena. Nunca lanza: la pantalla siempre dibuja algo dicho.
 */
export function normalizarPeriodo(e = {}, { meses = [], semanas = [], mesHoy }) {
  const tipo = TIPOS_DE_PERIODO.includes(e?.tipo) ? e.tipo : "mes";
  if (tipo === "semana") {
    const id = semanas.some((s) => s.id === e?.semana) ? e.semana : semanas.at(-1)?.id ?? null;
    return { tipo, semana: id };
  }
  if (tipo === "rango") {
    let desde = RE_MES.test(String(e?.desde ?? "")) ? e.desde : null;
    let hasta = RE_MES.test(String(e?.hasta ?? "")) ? e.hasta : null;
    if (!desde && !hasta) { desde = meses.at(-1) ?? mesHoy; hasta = desde; }
    else { desde ??= hasta; hasta ??= desde; }
    if (desde > hasta) [desde, hasta] = [hasta, desde];
    return { tipo, desde, hasta };
  }
  const mes = RE_MES.test(String(e?.mes ?? "")) ? e.mes : mesHoy;
  return { tipo, mes };
}

/** Las filas del periodo (el filtro de banco y categoría va aparte, en `filtrarGasto`). */
export function filasDelPeriodo(gasto, periodo, semanas = []) {
  if (periodo.tipo === "semana") {
    const s = semanas.find((x) => x.id === periodo.semana);
    if (!s) return [];
    return gasto.filter((f) => { const j = diaJuliano(f.fecha); return j >= s.ini && j <= s.fin; });
  }
  if (periodo.tipo === "rango") return gasto.filter((f) => { const m = mesDe(f); return m >= periodo.desde && m <= periodo.hasta; });
  return gasto.filter((f) => mesDe(f) === periodo.mes);
}

/** El filtro de banco y categoría: `null` es «todos/todas». Un id desconocido filtra a vacío, se DICE. */
export function filtrarGasto(gasto, { institucion = null, categoria = null } = {}) {
  return gasto.filter((f) => (institucion == null || bancoDeInstitucion(f.institucion) === institucion) && (categoria == null || f.categoria === categoria));
}

/** Los días julianos que cubre el periodo (para los promedios por día del mapa de calor). */
function diasDelPeriodo(periodo, semanas) {
  const dias = [];
  const agregarMes = (m) => { const D = diasDelMes(m); for (let d = 1; d <= D; d++) dias.push(diaJuliano(`${m}-${String(d).padStart(2, "0")}`)); };
  if (periodo.tipo === "semana") {
    const s = semanas.find((x) => x.id === periodo.semana);
    if (s) for (let j = s.ini; j <= s.fin; j++) dias.push(j);
  } else if (periodo.tipo === "rango") {
    for (let m = periodo.desde; ; m = mesSiguiente(m)) { agregarMes(m); if (m === periodo.hasta) break; }
  } else agregarMes(periodo.mes);
  return dias;
}

/** El mes siguiente (YYYY-MM), para recorrer un rango. */
function mesSiguiente(m) {
  return m.endsWith("-12") ? `${Number(m.slice(0, 4)) + 1}-01` : `${m.slice(0, 4)}-${String(Number(m.slice(5, 7)) + 1).padStart(2, "0")}`;
}

/**
 * La TENDENCIA: una serie por categoría, mes a mes (las últimas `MESES_DE_TENDENCIA` con datos) o
 * semana a semana (`SEMANAS_DE_TENDENCIA`). Un punto sin datos es `null` (la línea se QUIEBRA, la
 * regla de `graficas.mjs`), un cero medido sí es cero. El mes/semana en curso entra con su parcial.
 */
function tendenciaGasto({ gastoFiltrado, porMes, unidad, mesHoy, semanas, tax, observado, completo }) {
  const suma = (filas, pred) => filas.reduce((a, f) => (pred(f) ? a - f.monto_centavos : a), 0);
  const serie = (categoria, datos) => ({ categoria, cubeta: claseDeCategoria(tax, categoria), datos });
  if (unidad === "semana") {
    const puntos = semanas.slice(-SEMANAS_DE_TENDENCIA);
    const cats = [...new Set(puntos.flatMap((s) => gastoFiltrado.filter((f) => { const j = diaJuliano(f.fecha); return j >= s.ini && j <= s.fin; }).map((f) => f.categoria)))].sort();
    const series = cats.map((categoria) => serie(categoria, puntos.map((s) => {
      const hay = Array.from({ length: 7 }, (_, i) => iso(s.ini + i)).some(observado);
      return hay || gastoFiltrado.some(f => f.categoria === categoria && diaJuliano(f.fecha) >= s.ini && diaJuliano(f.fecha) <= s.fin) ? suma(gastoFiltrado, (f) => f.categoria === categoria && diaJuliano(f.fecha) >= s.ini && diaJuliano(f.fecha) <= s.fin) : null;
    })));
    return { unidad, puntos: puntos.map((s) => ({ id: s.id, ini: s.ini, fin: s.fin, parcial: !Array.from({ length: 7 }, (_, i) => iso(s.ini + i)).every(observado) })), series };
  }
  const inicio = Object.keys(porMes).filter(m => m <= mesHoy).sort()[0] ?? mesHoy;
  const meses = mesesEntre(inicio, mesHoy).slice(-MESES_DE_TENDENCIA);
  const cats = [...new Set(meses.flatMap((m) => gastoFiltrado.filter((f) => mesDe(f) === m).map((f) => f.categoria)))].sort();
  const series = cats.map((categoria) => serie(categoria, meses.map((m) => (gastoFiltrado.some(f => f.categoria === categoria && mesDe(f) === m) || diasDelPeriodo({ tipo: "mes", mes: m }, []).some(j => observado(iso(j))) ? suma(gastoFiltrado, (f) => f.categoria === categoria && mesDe(f) === m) : null))));
  return { unidad: "mes", puntos: meses.map((m) => ({ id: m, parcial: !completo(m) })), series };
}

/**
 * LA DIVISIÓN DEL PERIODO: a tu vida vs al servicio de deuda (mock aprobado 2026-11-15). El
 * servicio de deuda = lo que se va SIN comprar nada: pagos a tarjeta (`mecanica.pago-deuda`),
 * mensualidades de compras a meses (`mecanica.pago-msi`) y comisiones (`gasto.comisiones`). El
 * resto del gasto es consumo: la mensualidad MSI (`gasto.msi-parcialidad`) ES consumo (es el costo
 * de la compra, sólo repartido). Las demás mecánicas (traspasos propios, diferimientos) NO entran a
 * ninguna de las dos: mover dinero entre tus cuentas no es ni vida ni deuda. Sobre las filas YA
 * FILTRADAS del periodo (respeta banco y categoría).
 */
const CATEGORIAS_DE_SERVICIO_DE_DEUDA = Object.freeze(["mecanica.pago-deuda", "mecanica.pago-msi", "gasto.comisiones"]);
export function vidaYDeuda({ gastoFiltrado = [] } = {}) {
  let consumo_centavos = 0, deuda_centavos = 0, n_consumo = 0, n_deuda = 0;
  for (const f of gastoFiltrado) {
    const m = f.monto_centavos | 0;
    if (m >= 0) continue;
    const g = -m;
    if (CATEGORIAS_DE_SERVICIO_DE_DEUDA.includes(f.categoria)) { deuda_centavos += g; n_deuda += 1; continue; }
    if (String(f.categoria ?? "").startsWith("mecanica.") || String(f.categoria ?? "").startsWith("ingreso.")) continue;
    consumo_centavos += g; n_consumo += 1;
  }
  return { consumo_centavos, deuda_centavos, n_consumo, n_deuda };
}

/**
 * LAS ALERTAS DE TENDENCIA: categorías de gasto que suben MES A MES los últimos `MESES_DE_ALZA`
 * meses completos de la ventana (mock aprobado 2026-11-15). Sin semáforo (D1 = a): una frase con la
 * evidencia («de $X a $Y, N meses al alza»). Fuera del juicio: mecánicas, comisiones (ya viven en el
 * servicio de deuda) y sin categoría (su hueco es propio, 0347). Sobre las filas de la ventana YA
 * FILTRADAS (mismo banco/categoría que el periodo); acotada a `tope` alertas, las que más llevan.
 */
export const MESES_DE_ALZA = 3;
export function alertasDelGasto({ deVentana = [], ventana = [], tax, tope = 3 } = {}) {
  if (ventana.length < MESES_DE_ALZA + 1) return [];
  const sinCat = tax?.sin_categoria ?? "sin-categoria";
  const porCat = new Map();
  for (const f of deVentana) {
    const cat = f.categoria;
    if (!String(cat ?? "").startsWith("gasto.") || cat === "gasto.comisiones" || cat === sinCat) continue;
    if (!porCat.has(cat)) porCat.set(cat, new Map());
    porCat.get(cat).set(mesDe(f), (porCat.get(cat).get(mesDe(f)) ?? 0) - f.monto_centavos);
  }
  const alertas = [];
  for (const [categoria, porMes] of porCat) {
    const serie = ventana.map((m) => porMes.get(m) ?? 0);
    let alza = 0;
    for (let i = serie.length - 1; i > serie.length - 1 - MESES_DE_ALZA; i--) {
      if (serie[i] > serie[i - 1]) alza += 1;
      else break;
    }
    if (alza >= MESES_DE_ALZA) alertas.push({ categoria, meses_alza: alza, desde_centavos: serie[serie.length - 1 - alza], ahora_centavos: serie[serie.length - 1] });
  }
  return alertas.sort((a, b) => b.meses_alza - a.meses_alza || b.ahora_centavos - a.ahora_centavos).slice(0, tope);
}

/**
 * LA MATRIZ «en qué se fue, cada semana del mes»: filas de CATEGORÍAS por columnas de SUBPERIODOS
 * (las semanas LUN–DOM que tocan un mes; los meses de un rango). Con un periodo «semana» no aplica
 * (un solo subperiodo: ya lo dice el resumen) ⇒ `null`. Una celda es un monto cuando el subperiodo
 * fue observado (0 honesto si no hubo gasto de esa categoría) y `null` cuando no (hueco dicho, jamás
 * un cero inventado). Las filas se ordenan de mayor a menor total y se ACOTAN: lo que sobra se
 * agrupa en una fila «todo lo demás». Sólo la pantalla de la Mac la dibuja; el teléfono la compone
 * y no la muestra (igual que `detalle`).
 */
export const FILAS_DE_MATRIZ = 10;

export function matrizDelGasto({ gastoFiltrado, tax, periodo, observado }) {
  const columnas = [];
  if (periodo.tipo === "mes") {
    // Las semanas (LUN–DOM) que tocan los días del mes, con cuántos de sus días caen en el mes y
    // cuántos están observados: una semana «vista» tiene al menos un día observado dentro del mes.
    const vistas = new Map();
    for (let d = 1; d <= diasDelMes(periodo.mes); d++) {
      const j = diaJuliano(`${periodo.mes}-${String(d).padStart(2, "0")}`);
      const l = lunesDe(j);
      if (!vistas.has(l)) vistas.set(l, { id: isoDe(l), ini: l, fin: l + 6, dias: 0, vistos: 0 });
      const c = vistas.get(l);
      c.dias += 1;
      if (observado(isoDe(j))) c.vistos += 1;
    }
    for (const c of [...vistas.values()].sort((a, b) => a.ini - b.ini))
      columnas.push({ id: c.id, ini: c.ini, fin: c.fin, parcial: c.vistos < c.dias, visto: c.vistos > 0 });
  } else if (periodo.tipo === "rango") {
    for (let m = periodo.desde; ; m = mesSiguiente(m)) {
      let dias = 0, vistos = 0;
      for (let d = 1; d <= diasDelMes(m); d++) { dias += 1; if (observado(`${m}-${String(d).padStart(2, "0")}`)) vistos += 1; }
      columnas.push({ id: m, ini: null, fin: null, parcial: vistos < dias, visto: vistos > 0 });
      if (m === periodo.hasta) break;
    }
  } else return null;
  if (!columnas.length) return null;
  const enColumna = (f, c) => (c.ini == null ? mesDe(f) === c.id : (() => { const j = diaJuliano(f.fecha); return j >= c.ini && j <= c.fin; })());
  const porCat = new Map();
  for (const f of gastoFiltrado) {
    let x = porCat.get(f.categoria);
    if (!x) { x = { categoria: f.categoria, celdas: columnas.map((c) => (c.visto ? 0 : null)), total: 0 }; porCat.set(f.categoria, x); }
    x.total -= f.monto_centavos;
    columnas.forEach((c, i) => { if (c.visto && enColumna(f, c)) x.celdas[i] = (x.celdas[i] ?? 0) - f.monto_centavos; });
  }
  const filas = [...porCat.values()].sort((a, b) => b.total - a.total || porNombre(a.categoria, b.categoria));
  const visibles = filas.slice(0, FILAS_DE_MATRIZ);
  const demas = filas.slice(FILAS_DE_MATRIZ);
  const filaDemas = demas.length
    ? { categoria: null, cubeta: null, n: demas.length, celdas: columnas.map((_, i) => demas.reduce((a, f) => a + (f.celdas[i] ?? 0), 0)), total_centavos: demas.reduce((a, f) => a + f.total, 0) }
    : null;
  return {
    unidad: periodo.tipo === "mes" ? "semana" : "mes",
    columnas: columnas.map((c) => ({ id: c.id, parcial: c.parcial, visto: c.visto })),
    filas: [...visibles.map((f) => ({ categoria: f.categoria, cubeta: claseDeCategoria(tax, f.categoria), n: null, celdas: f.celdas, total_centavos: f.total })), ...(filaDemas ? [filaDemas] : [])],
    totales: columnas.map((c, i) => (c.visto ? filas.reduce((a, f) => a + (f.celdas[i] ?? 0), 0) : null)),
  };
}

/**
 * EL MAPA DE CALOR del ritmo: promedio de gasto libre por día de la semana (fila) y semana del mes
 * (columna), sobre los días que el periodo cubre. Una celda sin días en el periodo es `null` (hueco
 * dicho); una con días pero sin gasto es 0. Misma base que `ritmo`: «pago» si tu registro dice qué
 * días te pagan (sólo se usa para decirlo; el mapa es por semana del mes del calendario).
 */
function calorDelGasto({ gastoFiltrado, tax, periodo, semanas, ingresos, observado, hoy }) {
  const libre = gastoFiltrado.filter((f) => ["discrecional", "mixto", "sin-categoria"].includes(claseDeCategoria(tax, f.categoria)));
  const dias = diasDelPeriodo(periodo, semanas);
  const cuenta = Array.from({ length: 7 }, () => Array(5).fill(0));
  const diasPeriodo = Array.from({ length: 7 }, () => Array(5).fill(0));
  for (const j of dias) {
    diasPeriodo[dowDe(j)][semanaDelMesDe(j)] += 1;
    if (observado(iso(j))) cuenta[dowDe(j)][semanaDelMesDe(j)] += 1;
  }
  const suma = Array.from({ length: 7 }, () => Array(5).fill(0));
  for (const f of libre) { const j = diaJuliano(f.fecha); if (observado(f.fecha)) suma[dowDe(j)][semanaDelMesDe(j)] -= f.monto_centavos; }
  const celdas = suma.map((f, d) => f.map((v, s) => (cuenta[d][s] ? Math.round(v / cuenta[d][s]) : null)));
  const pagos = diasDePago(ingresos);
  const estados = celdas.map((fila, d) => fila.map((v, s) => v != null ? (cuenta[d][s] < diasPeriodo[d][s] ? "parcial" : "observado") : dias.some(j => dowDe(j) === d && semanaDelMesDe(j) === s && iso(j) <= hoy) ? "sin-observar" : dias.some(j => dowDe(j) === d && semanaDelMesDe(j) === s) ? "futuro" : "fuera-del-periodo"));
  return { base: pagos ? "pago" : "calendario", dias_de_pago: pagos ?? [], celdas, estados, dias_observados: cuenta, dias_periodo: diasPeriodo, tope_centavos: Math.max(0, ...celdas.flat().filter(Number.isFinite)) };
}

// ── LOS HÁBITOS: reglas simples y CERRADAS sobre los agregados ──────────────────────────────────

/** Un día de la semana contra otro: el gasto libre promedio por día, máximo contra mínimo. */
function habitoDiaCaro({ libre, dias }) {
  const suma = Array(7).fill(0), cuenta = Array(7).fill(0);
  for (const j of dias) cuenta[dowDe(j)] += 1;
  for (const f of libre) suma[dowDe(diaJuliano(f.fecha))] -= f.monto_centavos;
  const prom = suma.map((v, d) => (cuenta[d] ? v / cuenta[d] : null));
  const conDato = prom.map((v, d) => ({ d, v })).filter((x) => Number.isFinite(x.v) && x.v > 0);
  if (conDato.length < 5) return null;
  const max = conDato.reduce((a, x) => (x.v > a.v ? x : a));
  const min = conDato.reduce((a, x) => (x.v < a.v ? x : a));
  const veces = Math.round((max.v / min.v) * 100);
  if (veces < UMBRAL_DIA_CARO_X100) return null;
  return { clase: "dia-caro", grafica: GRAFICA_DE_HABITO["dia-caro"], dia_mas: max.d, dia_menos: min.d, dias_mas: cuenta[max.d], dias_menos: cuenta[min.d], veces_x100: veces, mas_centavos: Math.round(max.v), menos_centavos: Math.round(min.v) };
}

/** Una categoría que sube TRES meses seguidos (los últimos tres completos), la de mayor alza relativa. */
function habitoTendencia({ gasto, porMes, tax, mesHoy, completo = () => false }) {
  const completos = Object.keys(porMes).filter((m) => m < mesHoy).sort().slice(-3);
  if (completos.length < 3 || mesesEntre(completos[0], completos[2]).length !== 3 || !completos.every(completo)) return null;
  const suma = (c, m) => gasto.reduce((a, f) => (f.categoria === c && mesDe(f) === m ? a - f.monto_centavos : a), 0);
  let mejor = null;
  for (const c of new Set(gasto.map((f) => f.categoria))) {
    const v = completos.map((m) => suma(c, m));
    if (!(v[0] > 0 && v[0] < v[1] && v[1] < v[2])) continue;
    const alza = v[2] / v[0];
    if (!mejor || alza > mejor.alza) mejor = { clase: "tendencia-tres-meses", grafica: GRAFICA_DE_HABITO["tendencia-tres-meses"], categoria: c, valores_centavos: v, alza };
  }
  return mejor ? { clase: mejor.clase, grafica: mejor.grafica, categoria: mejor.categoria, valores_centavos: mejor.valores_centavos } : null;
}

/** Tras el día de pago: promedio por día en los días 0–2 contra los días 4–12 de la quincena. */
function habitoDisparoTrasPago({ libre, ingresos, dias }) {
  const pagos = diasDePago(ingresos);
  if (!pagos) return null;
  const suma = { post: 0, resto: 0 }, cuenta = { post: 0, resto: 0 };
  for (const j of dias) {
    const f = isoDe(j), dia = Number(f.slice(8, 10)), m = f.slice(0, 7);
    const d = diasDesdeElPago(dia, pagos, m);
    if (d <= 2) cuenta.post += 1; else if (d >= 4 && d <= 12) cuenta.resto += 1;
  }
  for (const f of libre) {
    const d = diasDesdeElPago(Number(f.fecha.slice(8, 10)), pagos, mesDe(f));
    if (d <= 2) suma.post -= f.monto_centavos; else if (d >= 4 && d <= 12) suma.resto -= f.monto_centavos;
  }
  if (!cuenta.post || !cuenta.resto) return null;
  const post = suma.post / cuenta.post, resto = suma.resto / cuenta.resto;
  if (resto <= 0) return null;
  const pct = Math.round((post / resto - 1) * 100);
  if (pct < UMBRAL_DISPARO_PCT) return null;
  return { clase: "disparo-tras-pago", grafica: GRAFICA_DE_HABITO["disparo-tras-pago"], pct, post_centavos: Math.round(post), resto_centavos: Math.round(resto), dias_post: cuenta.post, dias_resto: cuenta.resto, dias_de_pago: pagos };
}

/** El comercio que concentra una categoría. SÓLO con `conComercio` (la Mac; recibo 0328). */
function habitoConcentracion({ gasto, tax }) {
  let mejor = null;
  for (const c of new Set(gasto.map((f) => f.categoria))) {
    if (c === (tax?.sin_categoria ?? "sin-categoria") || claseDeCategoria(tax, c) === "deuda") continue;
    const deLaCat = gasto.filter((f) => f.categoria === c);
    const total = deLaCat.reduce((a, f) => a - f.monto_centavos, 0);
    if (total <= 0) continue;
    const por = new Map();
    for (const f of deLaCat) {
      const nombre = comercioDe(f);
      if (nombre === SIN_NOMBRE) continue;
      const x = por.get(nombre) ?? { total: 0, n: 0 };
      x.total -= f.monto_centavos; x.n += 1; por.set(nombre, x);
    }
    const top = [...por.entries()].sort((a, b) => b[1].total - a[1].total)[0];
    if (!top || top[1].n < 3 || top[1].total <= 0) continue;
    const pct = Math.round((top[1].total / total) * 100);
    if (!mejor || pct > mejor.pct) mejor = { clase: "concentracion-comercio", grafica: GRAFICA_DE_HABITO["concentracion-comercio"], categoria: c, comercio: top[0], pct, total_centavos: top[1].total, categoria_total_centavos: total };
  }
  return mejor;
}

/** Lo sin categoría, con su tamaño: honesto, jamás escondido. */
function habitoSinCategoria({ gasto, tax }) {
  const sinCat = tax?.sin_categoria ?? "sin-categoria";
  const total = gasto.reduce((a, f) => a - f.monto_centavos, 0);
  const sc = gasto.filter((f) => claseDeCategoria(tax, f.categoria) === "sin-categoria").reduce((a, f) => a - f.monto_centavos, 0);
  if (total <= 0 || sc <= 0) return null;
  return { clase: "sin-categoria-alta", grafica: GRAFICA_DE_HABITO["sin-categoria-alta"], categoria: sinCat, pct_x10: Math.round((sc / total) * 1000), total_centavos: sc, gasto_total_centavos: total };
}

/**
 * LOS HÁBITOS dichos por reglas (catálogo CERRADO, `CLASES_DE_HABITO`), sobre la ventana de la
 * tendencia (hasta doce meses calendario, incluido el actual, sin saltar huecos): suficiente historia para que un
 * patrón sea patrón y no un mes raro. `conComercio` gobierna el ÚNICO hábito que nombra comercios.
 */
export function habitosDelGasto({ gasto, porMes, tax, hoy, ingresos = [], conComercio = false, observado = null, completo = null }) {
  const mesHoy = hoy.slice(0, 7);
  const obs = observacionDelGasto({ filas: gasto, instituciones: [...new Set(gasto.map(f => f.institucion ?? null))], hoy });
  observado ??= obs.observado; completo ??= obs.completo;
  const inicio = Object.keys(porMes).filter(m => m <= mesHoy).sort()[0] ?? mesHoy;
  const meses = mesesEntre(inicio, mesHoy).slice(-MESES_DE_TENDENCIA);
  const deVentana = gasto.filter((f) => meses.includes(mesDe(f)) && observado(f.fecha));
  if (meses.filter(m => (porMes[m]?.n ?? 0) > 0).length < MIN_MESES_HABITO_VENTANA) return [];
  const libre = deVentana.filter((f) => ["discrecional", "mixto", "sin-categoria"].includes(claseDeCategoria(tax, f.categoria)));
  const dias = [];
  for (let m = meses[0]; m <= meses.at(-1); m = mesSiguiente(m)) {
    const D = diasDelMes(m);
    for (let d = 1; d <= D; d++) {
      const j = diaJuliano(`${m}-${String(d).padStart(2, "0")}`);
      if (observado(iso(j))) dias.push(j);
    }
  }
  return [
    habitoDiaCaro({ libre, dias }),
    habitoTendencia({ gasto: deVentana, porMes, tax, mesHoy, completo }),
    habitoDisparoTrasPago({ libre, ingresos, dias }),
    conComercio ? habitoConcentracion({ gasto: deVentana, tax }) : null,
    habitoSinCategoria({ gasto: deVentana, tax }),
  ].filter(Boolean);
}
/** Mínimo de meses con datos para que los hábitos hablen (menos es ruido, no patrón). */
export const MIN_MESES_HABITO_VENTANA = 3;

/**
 * EXPLORAR, compuesto. `gasto` son las filas de gasto de siempre; `entrada` lo pedido por la URL
 * (periodo + filtros). Devuelve todo lo que las gráficas necesitan YA ARMADO, con los huecos como
 * `null` y las opciones que la vista ofrece. `conComercio`: sólo la Mac compone comercios.
 */
export function explorarGasto({ hoy, gasto, porMes, tax, ingresos = [], entrada = {}, conComercio = false, observacion = {} }) {
  const mesHoy = hoy.slice(0, 7);
  const filtros = {
    institucion: typeof entrada.institucion === "string" && entrada.institucion ? entrada.institucion : null,
    categoria: typeof entrada.categoria === "string" && entrada.categoria ? entrada.categoria : null,
  };
  const obs = observacionDelGasto({ filas: observacion.filas ?? gasto, intervalos: observacion.intervalos, hoy, banco: filtros.institucion });
  porMes = { ...Object.fromEntries(obs.meses.map(m => [m, { n: 0 }])), ...porMes };
  const meses = [...new Set([...Object.keys(porMes).filter(m => m <= mesHoy), mesHoy])].sort();
  const semanas = semanasDelGasto(obs.fechas.map(fecha => ({ fecha })));
  const periodo = normalizarPeriodo(entrada, { meses, semanas, mesHoy });
  const todo = filasDelPeriodo(gasto.filter(f => f.fecha <= hoy), periodo, semanas);
  const filtrado = filtrarGasto(todo, filtros);
  // El promedio del capitán: por categoría y mes, sobre la ventana de meses COMPLETOS de siempre,
  // escalado al periodo elegido (una semana = los días de la ventana entre 7; un rango, N meses).
  const porMesDelFiltro = Object.fromEntries(Object.entries(porMes).filter(([mes]) => obs.meses.includes(mes)));
  const v = ventanaCompleta({ porMes: porMesDelFiltro, hoy });
  const deVentana = filtrarGasto(gasto, filtros).filter((f) => v.ventana.includes(mesDe(f)));
  const diasVentana = v.ventana.reduce((a, m) => a + diasDelMes(m), 0);
  const nMesesPeriodo = periodo.tipo === "rango" ? (() => { let n = 0; for (let m = periodo.desde; ; m = mesSiguiente(m)) { n += 1; if (m === periodo.hasta) break; } return n; })() : 1;
  const factor = periodo.tipo === "semana" ? (v.ventana.length * 7) / Math.max(1, diasVentana) : nMesesPeriodo;
  const promDe = (c) => Math.round((deVentana.reduce((a, f) => (f.categoria === c ? a - f.monto_centavos : a), 0) / Math.max(1, v.ventana.length)) * factor);
  const porCat = new Map();
  for (const f of filtrado) {
    const x = porCat.get(f.categoria) ?? { categoria: f.categoria, total: 0, n: 0 };
    x.total -= f.monto_centavos; x.n += 1; porCat.set(f.categoria, x);
  }
  const categorias = [...porCat.values()]
    .map((x) => {
      const promedio = v.ventana.length ? promDe(x.categoria) : null;
      const diferencia = promedio == null ? null : x.total - promedio;
      return { categoria: x.categoria, cubeta: claseDeCategoria(tax, x.categoria), total_centavos: x.total, n: x.n, promedio_centavos: promedio, diferencia_centavos: diferencia, direccion: diferencia == null ? "igual" : direccion(diferencia) };
    })
    .sort((a, b) => b.total_centavos - a.total_centavos || porNombre(a.categoria, b.categoria));
  const total = filtrado.reduce((a, f) => a - f.monto_centavos, 0);
  const promedioTotal = v.ventana.length ? Math.round(deVentana.reduce((a, f) => a - f.monto_centavos, 0) / Math.max(1, v.ventana.length) * factor) : null;
  // LA MEDIA MENSUAL SIN ESCALA: el valor de la línea «tu media» de la tendencia (v3). Es el
  // promedio del total por mes de la ventana de referencia, con los MISMOS filtros; `null` sin
  // ventana (no hay referencia contra qué dibujarla, y la vista calla).
  const mediaMensual = v.ventana.length ? Math.round(deVentana.reduce((a, f) => a - f.monto_centavos, 0) / v.ventana.length) : null;
  const instituciones = [...new Set(obs.todasInstituciones.map(bancoDeInstitucion))]
    .map((institucion) => ({ institucion, total_centavos: gasto.reduce((a, f) => (bancoDeInstitucion(f.institucion) === institucion ? a - f.monto_centavos : a), 0) }))
    .sort((a, b) => b.total_centavos - a.total_centavos || porNombre(String(a.institucion), String(b.institucion)));
  const bancos = instituciones.map((b) => {
    const deB = filtrado.filter((f) => bancoDeInstitucion(f.institucion) === b.institucion);
    const porC = new Map();
    for (const f of deB) porC.set(f.categoria, (porC.get(f.categoria) ?? 0) - f.monto_centavos);
    return {
      institucion: b.institucion, cuentas: obs.todasInstituciones.filter(i => bancoDeInstitucion(i) === b.institucion).map(institucion => ({ institucion, total_centavos: deB.filter(f => f.institucion === institucion).reduce((a,f) => a - f.monto_centavos, 0) })), total_centavos: deB.reduce((a, f) => a - f.monto_centavos, 0), n: deB.length,
      principales: [...porC.entries()].sort((a, b2) => b2[1] - a[1]).slice(0, 3).map(([categoria, total_centavos]) => ({ categoria, total_centavos })),
    };
  }).filter((b) => b.total_centavos > 0 || filtros.institucion === b.institucion);
  // La tendencia cubre TODA la historia (no el periodo elegido: es la gráfica de fondo), respetando
  // el banco y la categoría del filtro (con una categoría elegida, su serie es la única).
  const tendencia = tendenciaGasto({
    gastoFiltrado: filtrarGasto(gasto.filter(f => f.fecha <= hoy), filtros),
    porMes, unidad: periodo.tipo === "semana" ? "semana" : "mes", mesHoy, semanas, tax, ...obs,
  });
  // El detalle (categoría → comercio → movimientos) es SÓLO de la Mac.
  let detalle = null;
  if (conComercio && filtros.categoria) {
    const deLaCat = filtrado;
    const porC = new Map();
    for (const f of deLaCat) {
      const nombre = comercioDe(f);
      const x = porC.get(nombre) ?? { comercio: nombre, total_centavos: 0, n: 0 };
      x.total_centavos -= f.monto_centavos; x.n += 1; porC.set(nombre, x);
    }
    const movimientos = [...deLaCat].sort((a, b) => porNombre(b.fecha, a.fecha)).slice(0, MOVIMIENTOS_POR_COMERCIO)
      .map((f) => ({ fecha: f.fecha, hora: f.hora ?? null, descripcion: f.descripcion ?? "", institucion: f.institucion ?? null, monto_centavos: f.monto_centavos, categoria: f.categoria ?? null, origen: f.origen ?? null, regla: f.regla ?? null, provisional: f.provisional === true }));
    detalle = {
      categoria: filtros.categoria, total_centavos: deLaCat.reduce((a, f) => a - f.monto_centavos, 0),
      comercios: [...porC.values()].sort((a, b) => b.total_centavos - a.total_centavos || porNombre(a.comercio, b.comercio)).slice(0, COMERCIOS_POR_CATEGORIA),
      movimientos, n_movimientos: deLaCat.length,
    };
  }
  const restoDeEvidencia = (nombre, centavos) => (centavos >= 0 ? [{ nombre, centavos }] : []);
  const mesesHabito = mesesEntre(meses[0], mesHoy).slice(-MESES_DE_TENDENCIA);
  const periodoHabito = { tipo: "rango", desde: mesesHabito[0], hasta: mesHoy };
  const habitos = habitosDelGasto({ gasto: filtrarGasto(gasto.filter(f => f.fecha <= hoy), filtros), porMes, tax, hoy, ingresos, conComercio, ...obs }).map(h => ({ ...h, evidencia: {
    periodo: h.clase === "tendencia-tres-meses" ? { tipo: "rango", desde: Object.keys(porMes).filter(m => m < mesHoy).sort().at(-3), hasta: Object.keys(porMes).filter(m => m < mesHoy).sort().at(-1) } : periodoHabito, filtros,
    filas: h.clase === "dia-caro" ? [{ dia: h.dia_mas, centavos: h.mas_centavos, dias: h.dias_mas }, { dia: h.dia_menos, centavos: h.menos_centavos, dias: h.dias_menos }]
      : h.clase === "tendencia-tres-meses" ? h.valores_centavos.map((centavos,i) => ({ mes: Object.keys(porMes).filter(m => m < mesHoy).sort().slice(-3)[i], centavos }))
      : h.clase === "concentracion-comercio" ? [{ comercio: h.comercio, centavos: h.total_centavos }, ...restoDeEvidencia("Resto de la categoría", h.categoria_total_centavos - h.total_centavos)]
      : h.clase === "sin-categoria-alta" ? [{ categoria: h.categoria, centavos: h.total_centavos }, ...restoDeEvidencia("Gasto con categoría", h.gasto_total_centavos - h.total_centavos)] : [],
    comparacion: h.clase === "disparo-tras-pago" ? [{ nombre: "Días 0 a 2 desde el pago", centavos: h.post_centavos, dias: h.dias_post }, { nombre: "Días 4 a 12 desde el pago", centavos: h.resto_centavos, dias: h.dias_resto }] : null,
  } }));
  const dias = diasDelPeriodo(periodo, semanas);
  const parcial = !dias.length || !dias.every(j => obs.observado(iso(j)));
  return {
    ok: true,
    periodo, filtros, referencia: { meses: v.ventana, parciales: v.ventana.filter(m => !obs.completo(m)) }, habitos_estado: meses.filter(m => (porMes[m]?.n ?? 0) > 0).length < MIN_MESES_HABITO_VENTANA ? "historia-insuficiente" : "sin-patron",

    opciones: {
      meses: [...meses].reverse(),
      semanas: semanas.map((s) => ({ id: s.id, ini: s.ini, fin: s.fin })).reverse(),
      instituciones: instituciones.map((b) => b.institucion),
      categorias: [...new Set(gasto.map((f) => f.categoria))].sort(),
    },
    resumen: { total_centavos: total, n: filtrado.length, parcial, promedio_centavos: promedioTotal, diferencia_centavos: promedioTotal == null ? null : total - promedioTotal, direccion: promedioTotal == null ? "igual" : direccion(total - promedioTotal), proyeccion: proyeccionAEsteRitmo({ hoy, periodo, parcial, total_centavos: total, n: filtrado.length }) },
    media_mensual_centavos: mediaMensual,
    vida_deuda: vidaYDeuda({ gastoFiltrado: filtrado }),
    alertas: alertasDelGasto({ deVentana, ventana: v.ventana, tax }),
    categorias, tendencia, bancos,
    matriz: matrizDelGasto({ gastoFiltrado: filtrado, tax, periodo, observado: obs.observado }),
    calor: calorDelGasto({ gastoFiltrado: filtrado, tax, periodo, semanas, ingresos, observado: obs.observado, hoy }),
    habitos,
    detalle,
  };
}

// ── EL ARMADO ───────────────────────────────────────────────────────────────────────────────

/**
 * «Tu gasto», compuesto. `filas` son las filas COMPUESTAS de la categorización viva (llevan
 * descripciones: viven en memoria y sólo esta pantalla las dibuja); `porMes` el agregado del MISMO
 * armado (`composicionPorMes`); `base` la del escenario (`baseDeEscenario`), o null; `costos` el
 * reporte de `costosPorTarjetaPeriodo`; `fichas` las del `ModeloPagos`; `ingresos` los del registro.
 * `cuerpoDeVariables` es el de `acciones/escenario.mjs` (se inyecta: este módulo no importa actos).
 * `explorarEntrada` es lo pedido por la URL (periodo y filtros, D-GASTO 2026-11-11) y `conComercio`
 * gobierna el comercio (sólo la Mac lo compone, recibo 0328).
 */
export function construirAnalisisGasto({ hoy, filas = [], tax = null, porMes = null, base = null, costos = null, fichas = [], ingresos = [], cuerpoDeVariables, explorarEntrada = {}, conComercio = true, observacion = {} }) {
  const pM = porMes ?? (tax ? composicionPorMes({ filas, tax }).porMes : null);
  const gasto = tax ? filasDeGasto(filas, tax) : [];
  const vig = base?.vigente ?? null;
  const mes = mesContraPromedio({ porMes: pM, tax, hoy, pctMixto: vig?.pct_mixto, pctSincat: vig?.pct_sincat });
  const ventana = mes.ok ? mes.ventana.meses : (pM ? ventanaCompleta({ porMes: pM, hoy }).ventana : []);
  const conCurso = mes.ok && !ventana.includes(mes.comparado.mes) ? [...ventana, mes.comparado.mes] : ventana;
  const msi = msiNuevas(fichas);
  const fugas = tax ? [...fugasDelGasto(gasto, { hoy, tax }), ...msi.nuevas] : [];
  const efectivo = mes.ok ? mes.categorias.find((c) => c.categoria === "gasto.efectivo") ?? null : null;
  return {
    version: VERSION_GASTO, hoy,
    mes,
    recortable: recortables(base, cuerpoDeVariables),
    comercios: tax ? { ok: true, meses: conCurso, categorias: porComercio(gasto, { meses: conCurso, tax }) } : { ok: false, motivo: "gasto-no-medido" },
    banco: loDelBanco({ costos, gasto, meses: conCurso }),
    fugas: tax ? { ok: true, lista: fugas, msi_sin_lector: msi.sinLector, dias_nuevo: DIAS_DE_NUEVO, dias_doble: TOLERANCIA_DIAS_DUP } : { ok: false, motivo: "gasto-no-medido" },
    ciegos: {
      sin_categoria: mes.ok ? mes.sin_categoria : null,
      efectivo,
      ...frescura(filas, hoy),
    },
    ritmo: tax && ventana.length ? { ok: true, ...ritmo({ porMes: pM, meses: ventana, gasto, tax, ingresos }) } : { ok: false, motivo: mes.ok ? "sin-meses-completos" : mes.motivo },
    explorar: tax && pM ? explorarGasto({ hoy, gasto, porMes: pM, tax, ingresos, entrada: explorarEntrada, conComercio, observacion: { filas, ...observacion } }) : { ok: false, motivo: "gasto-no-medido" },
  };
}

/** La glosa de cada motivo por el que un bloque dice «todavía no» (de tú, y con su arreglo). */
export const GLOSAS_DE_GASTO = Object.freeze({
  "gasto-no-medido": "tu gasto no se pudo componer: falta la categorización viva (taxonomía, reglas o correcciones ilegibles)",
  "sin-nivel": "tu plan no tiene un nivel de ajuste con qué comparar",
  "sin-meses-completos": "todavía no hay un mes completo cargado antes de este: no hay promedio contra qué comparar",
  "escenario-ilegible": "el plan de salida de deudas no se pudo armar desde el libro",
  "sin-categorias": "no hay categorías recortables medidas en tu ventana",
  "escenario-no-reproduce-el-plan": "el escenario con tus valores no da tu plan tal cual: no se compara nada hasta que coincidan",
  "nivel-sin-libre": "tu nivel ya no le deja nada libre a ninguna categoría: no hay mitad que recortar",
});
