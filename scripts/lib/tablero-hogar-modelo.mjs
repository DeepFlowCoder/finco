// tablero-hogar-modelo — el CONSTRUCTOR del «Tablero del hogar» (pedido del capitán 2026-10-07,
// sobre el prototipo que aprobó). PURO: lo ya leído → un objeto plano de `Celda`s.
//
// QUÉ ES. El tablero es UNA hoja de lo urgente a lo lejano, en tres bloques (el diseño que el
// capitán aprobó, 2026-10-07): HOY (rango diario, quincena, sobra para deuda, deuda total, fecha
// libre · los próximos 7 días · lo que espera del capitán) · ESTE MES (ingreso contra gasto · el
// presupuesto por categoría · el gasto libre del mes) · A FUTURO (la deuda por cuenta · el camino a
// libre de deudas · las metas de ahorro).
// Casi todo ya lo decide el `ModeloPagos` (`pagos-modelo.mjs`, validado por `pagos-contrato.mjs`):
// este módulo lo COMPONE y le suma lo que ese modelo no trae —la serie medida de la deuda (los
// snapshots de `reconciliar`), el ingreso del registro, el calendario de cobros y los conteos del
// asesor—, cada cifra con la MISMA forma de `Celda`.
//
// NO DECIDE NADA QUE YA TENGA DUEÑO. La deuda total es `totalDeuda` (tarjetas.mjs) sobre la deuda
// de cada cuenta TRAS los pagos marcados que ya trae el `ModeloPagos` (§pago-hecho-5), el ingreso es
// `ingresoDelRegistro` (presupuesto-modelo), el cuándo de un cobro es `calendarioDePago`
// (perfil-laboral) y el cuánto `netoMensualDeIngreso` + `repartir` (proyeccion-registro). El orden,
// los escenarios por nivel, el rango diario y la recomendación vienen del modelo tal cual. Las
// ÚNICAS reglas propias están declaradas acá arriba: el umbral de «cerca del tope» (el del
// prototipo aprobado) y la ventana de seis meses. El avance y el veredicto de una meta son los de
// `progresoDeHorizonte` (M2; D-R3 enmienda D5: el plan descuenta sus apartados y M3 lo explica);
// el presupuesto por categoría es `presupuestoPorCategoria` (presupuesto-modelo): el
// tope del nivel DESGLOSADO (propuesta de finco; GO 2026-10-08, ampliado por el GO de los límites
// propios del hogar), sin un número nuevo: sólo lo que el hogar declara mueve la propuesta.
//
// EL NIVEL SE ELIGE SIN ESCRIBIR NADA. `nivel` es lo que pidió la pantalla (`?nivel=`); el modelo
// ya trae los TRES niveles (escenarios, topes, rangos del día), así que elegir uno es ESCOGER cuál
// se dibuja, no recalcular. Sin pedido —o con uno desconocido— rige el declarado (`nivel-de-ajuste`)
// o el por defecto (moderado), y se dice cuál. La declaración se cambia en la Mac, por su puerta.
//
// UN HUECO ES UN HUECO. Lo que no se puede decir sale como `sin-dato` con su motivo y su glosa,
// jamás como un cero: `centavos: null` no es cero (la regla de `pagos-contrato`).
//
// PRIVACIDAD: el objeto LLEVA montos (para la pantalla del capitán). La cara enmascarada del
// teléfono lo pasa por `proyectarSinMontos`, que borra toda clave de monto; por eso las series de
// las gráficas viajan en claves `*_centavos`.

import { celda, validarModeloPagos, paso, destino } from "./pagos-contrato.mjs";
import { glosaDeMotivo } from "./pagos-modelo.mjs";
import { normalizarEtiqueta } from "./identidad-entidad.mjs";
import { contarPuesta } from "./pendientes-datos.mjs";
import { totalDeuda, diasEnMes } from "./tarjetas.mjs";
import { ingresoDelRegistro, ventanaCompleta, presupuestoPorCategoria, estadoDeQuincena, limitesEnMes, UMBRAL_CERCA_PCT } from "./presupuesto-modelo.mjs";

export { estadoDeQuincena, UMBRAL_CERCA_PCT };
import { calendarioDePago } from "./perfil-laboral.mjs";
import { netoMensualDeIngreso, repartir } from "./proyeccion-registro.mjs";
import { progresoDeDeudas } from "./deudas-saldadas.mjs";
import { VEREDICTOS_DE_HORIZONTE, MOTIVOS_DE_HORIZONTE, resolverLibreDeDeudas } from "./progreso-horizonte.mjs";

/**
 * Un pendiente de I1 que es un estado de cuenta POR BAJAR del portal: un mes que falta y, desde D3
 * (recibo 0426), el PRIMER estado de una tarjeta o cuenta que todavía no tiene ninguno. Un préstamo
 * no trae estados (registra su documento). Lo comparten el chip del tablero y su enlace.
 */
export const estadoPorBajar = (p) => p.clase === "estado" && (p.motivo === "falta-descargar"
  || (p.motivo === "nunca-documentada" && ["tarjeta", "cuenta"].includes(p.objeto.entidad)));

/** Sube cuando una vista que hoy dibuja el tablero dejaría de poder hacerlo. */
export const VERSION_TABLERO = 4;

/** Cuántos meses se miran hacia atrás (la gráfica de ingreso contra gasto y la serie medida). */
export const MESES_TABLERO = 6;

/** Por qué el presupuesto por categoría NO se dibuja: lista CERRADA (el validador la exige). */
export const MOTIVOS_DE_CATEGORIAS = Object.freeze(["gasto-no-medido", "sin-meses-completos", "sin-nivel", "desglose-no-cuadra"]);

/**
 * EL TABLERO LLEVA AL PASO (PP8, recibo 0420): el motivo de un «falta dato» del tablero →
 * el dato y el paso de cuenta que lo cierran. Lista CERRADA y ÚNICA, también consumida por
 * `loQueElTableroPide`. La app abre el paso; la ficha queda como editor avanzado. Lo que la ficha
 * no cubre (gasto fijo, seguro, ingreso) conserva su destino en Tu registro.
 */
export const COMPLETAR_POR_MOTIVO = Object.freeze({
  "prestamo-sin-dia-de-pago": Object.freeze({ entidad: "prestamo", campo: "dia_pago", paso: "confirmar" }),
  "tarjeta-sin-dia-de-pago": Object.freeze({ entidad: "tarjeta", campo: "pago", paso: "confirmar" }),
  "cuenta-sin-saldo": Object.freeze({ entidad: "cuenta", campo: "saldo", paso: "confirmar" }),
  // Recibo 0324: el mínimo de una tarjeta que vence en los próximos días (`tresNumeros`, D3).
  "minimo-no-declarado": Object.freeze({ entidad: "tarjeta", campo: "pago_minimo", paso: "estados" }),
});

/** `{entidad, etiqueta, campo}` del dato que cierra ese motivo de esa cosa, o `null`. */
export function completarDe(entidad, etiqueta, motivo) {
  const c = COMPLETAR_POR_MOTIVO[motivo];
  return c && c.entidad === entidad && typeof etiqueta === "string" && etiqueta.trim() ? { entidad: c.entidad, etiqueta, campo: c.campo } : null;
}

/** El dato que cierra el avance de una meta (una entrada de `progresoDeHorizonte`): el saldo de su cuenta, o `null`. */
export const completarDeMeta = (x) => (x?.medida === "cuenta" ? completarDe("cuenta", x.cuenta, x.avance?.motivo) : null);

/** Los tres estados de la quincena, cerrados. `null` = no hay con qué juzgar (y se dice). */
export const ESTADOS_DE_QUINCENA = Object.freeze(["dentro", "cerca", "pasado"]);

/** Los motivos que NACEN acá, con su glosa (un motivo sin glosa enseña a ignorar la línea). */
export const MOTIVOS_DEL_TABLERO = Object.freeze({
  "sin-actividad-del-mes": "no hay movimientos del mes en curso: cárgalos en la Mac, en «Actualizar hoy», o espera el estado de cuenta",
  "sin-rango-del-nivel": "el rango de este nivel no se pudo calcular: falta un mes completo de gasto del que sacar el tope",
  "sin-snapshots": "no hay fotos de la deuda guardadas con qué comparar",
  "sin-gasto-del-mes": "no hay movimientos cargados de ese mes",
  "ingreso-sin-monto": "el ingreso no tiene su monto completo en el registro (se completa en la Mac, en tu perfil)",
  "ingreso-sin-dia": "el ingreso no tiene periodicidad o días de pago declarados: no se sabe cuándo cae (se completa en la Mac, en tu perfil)",
  "nivel-sin-escenario": "este nivel no se pudo simular",
  "sin-nivel": "el nivel que se mira no trae su porcentaje de gasto libre: no hay tope que desglosar por categoría",
  "desglose-no-cuadra": "las referencias por categoría no suman el tope del gasto libre del mes: no se dibujan dos números que no casan",
  "metas-no-leidas": "esta superficie no leyó las metas del libro",
  "metas-ilegibles": "las metas o sus movimientos no se pudieron leer del libro",
  "libro-de-padres-sin-leer": "no se pudo leer el hogar de tus padres (quizá está cerrado en tu Mac): lo que te deben tus hermanos y lo que les debes no se sabe ahora, y no es un cero",
});

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RE_MES = /^\d{4}-\d{2}$/;

const glosa = (m) => (m == null ? null : MOTIVOS_DEL_TABLERO[m] ?? glosaDeMotivo(m) ?? m);
const conGlosa = (o) => celda({ ...o, glosa: glosa(o.motivo) });
const sinDato = (motivo, extra = {}) => conGlosa({ ...extra, centavos: null, estado: "sin-dato", motivo });
const derivado = (centavos, supuesto, extra = {}) => conGlosa({ fuente: "modelo", ...extra, centavos, estado: "derivado", supuesto });
const declarado = (centavos, extra = {}) => conGlosa({ fuente: "declarado", ...extra, centavos, estado: "declarado" });
/** Una celda que viene del modelo: se copia (el validador ya la juzgó); si falta, el hueco nombrado. */
const copiar = (c, motivo = "escenario-no-simulado") => (c && typeof c === "object" && "estado" in c ? c : sinDato(motivo));

const SUPUESTO_DEUDA_TOTAL = "la suma de lo que debe cada tarjeta y cada préstamo hoy, con lo diferido a meses adentro";
const SUPUESTO_DEUDA_TOTAL_TRAS = "la suma de lo que debe cada tarjeta y cada préstamo después de los pagos que marcaste, con lo diferido a meses adentro";
const SUPUESTO_CAMBIO = "la deuda total de hoy menos la de la primera foto de tu deuda de los últimos seis meses";
const SUPUESTO_SNAPSHOT = "la deuda total el día de esa foto";
const SUPUESTO_INGRESO = "la suma del neto mensual de cada ingreso de tu registro de hoy: la misma línea en los seis meses";
const SUPUESTO_COBRO = "el neto mensual de tu registro repartido entre los días de pago que declaraste";
const SUPUESTO_GASTADO_CAT = "lo gastado de la categoría en el mes comparado, con tus categorías de hoy; parte de lo sin categoría puede ser de cualquiera: es un piso";
const SUPUESTO_REFERENCIA = "el promedio de la categoría en los meses completos, con su parte libre recortada a tu nivel; las partes libres de todas suman el tope del gasto libre del mes al centavo";
const SUPUESTO_REFERENCIA_LIBRE = "la parte libre de la referencia: el tope del gasto libre del mes repartido por mayor residuo entre las partes libres de cada categoría (0 en lo que no se recorta)";
// Con límites propios el tope del panel ya es el ajustado (FC-Entry 057): las partes libres suman el de antes.
const SUPUESTO_REFERENCIA_CON_LIMITES = "la propuesta de finco: el promedio de la categoría en los meses completos, con su parte libre recortada a tu nivel; las partes libres de todas suman al centavo el tope del gasto libre de tu nivel antes de tus límites";
const SUPUESTO_REFERENCIA_LIBRE_CON_LIMITES = "la parte libre de la propuesta: el tope del gasto libre de tu nivel antes de tus límites repartido por mayor residuo entre las partes libres de cada categoría (0 en lo que no se recorta)";
const SUPUESTO_TOPE_DEL_MES = "el tope del gasto libre de tu nivel con los límites que regían en el mes comparado: un límite rige desde su mes, no antes";
const SUPUESTO_CHOQUE = "la suma de lo que pide al mes cada meta activa que hoy pide aporte: lo que piden juntas cada mes, mientras el plan manda a deuda todo lo que sobra";

const SUPUESTO_NETO_DE_INGRESO = "el neto mensual de este ingreso en tu registro";
const textoONull = (x) => (typeof x === "string" && x.trim() ? x : null);

/**
 * LA CUENTA DE LA DEUDA TOTAL (v5, recibo 0390): un renglón por cuenta CON deuda (la suma de
 * `totalDeuda` no cuenta un saldo a favor), cada uno con su celda tal cual. Lleva al estado de
 * cuenta (la bandeja) si la cifra la imprimió un estado; si no, a la ficha, donde se corrige.
 */
function trazaDeDeudaTotal(cuentas) {
  const conDeuda = cuentas.filter((c) => Number.isInteger(c.saldo?.centavos) && c.saldo.centavos > 0);
  if (!conDeuda.length) return null;
  return {
    pasos: conDeuda.map((c, i) => paso(i === 0 ? "base" : "mas", "deuda-de", {
      celda: c.saldo, etiqueta: textoONull(c.etiqueta),
      a: c.saldo.estado === "medido" && c.saldo.fuente === "estado-de-cuenta" ? destino("bandeja")
        : textoONull(c.etiqueta) ? destino("ficha", { entidad: c.entidad, etiqueta: c.etiqueta, campo: c.entidad === "tarjeta" ? "saldo" : "monto" }) : null,
    })),
  };
}

/** LA CUENTA DEL INGRESO (v5): el neto de cada ingreso de tu registro, sumado. */
function trazaDeIngreso(filas) {
  if (!filas.length || filas.some((f) => !Number.isInteger(f.centavos))) return null;
  return {
    pasos: filas.map((f, i) => paso(i === 0 ? "base" : "mas", "ingreso-de", {
      celda: derivado(f.centavos, SUPUESTO_NETO_DE_INGRESO), etiqueta: textoONull(f.etiqueta), a: destino("registro"),
    })),
  };
}

/** El mes `k` meses antes o después (`k` puede ser negativo): `2026-10`, −5 → `2026-05`. */
export function moverMes(mes, k) {
  const total = Number(mes.slice(0, 4)) * 12 + (Number(mes.slice(5, 7)) - 1) + k;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/** Suma `k` días a una fecha ISO (UTC, sin husos). */
function sumarDias(fecha, k) {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + k);
  return d.toISOString().slice(0, 10);
}

/**
 * EL NIVEL que se dibuja. Las opciones salen de los escenarios del modelo (los tres siempre, más
 * «otro» si el declarado no es uno de ellos); el pedido sólo gana si es una de ellas.
 */
export function nivelDelTablero(modelo, pedido = null) {
  const par = modelo.plan.presupuesto?.parametros?.nivel ?? null;
  const opciones = modelo.plan.escenarios.map((e) => ({ nombre: e.nombre, pct: e.pct, declarado: e.elegido }));
  const declarado = opciones.find((o) => o.declarado)?.nombre ?? par?.nombre ?? null;
  const valido = typeof pedido === "string" && opciones.some((o) => o.nombre === pedido);
  return {
    elegido: valido ? pedido : declarado,
    declarado,
    fuente: par?.fuente ?? "por-defecto",
    pedido: valido ? pedido : null,
    desconocido: pedido != null && pedido !== "" && !valido,
    opciones,
  };
}

/** La serie MEDIDA de la deuda: el último snapshot COMPLETO de cada mes de la ventana. */
function serieMedida(trayectoria, meses) {
  const porMes = new Map();
  for (const p of [...trayectoria].sort((a, b) => a.snapshot_id - b.snapshot_id)) {
    const mes = String(p.fecha ?? "").slice(0, 7);
    if (!RE_MES.test(mes) || !meses.includes(mes) || !p.completo || !Number.isInteger(p.deuda_centavos)) continue;
    porMes.set(mes, { mes, fecha: String(p.fecha).slice(0, 10), deuda: derivado(p.deuda_centavos, SUPUESTO_SNAPSHOT, { periodo: mes }) });
  }
  return meses.filter((m) => porMes.has(m)).map((m) => porMes.get(m));
}

/**
 * «YA LO PAGUÉ» EN EL TABLERO (§pago-hecho-5): la deuda de cada cuenta TRAS los pagos marcados, tal
 * como la dejó el `ModeloPagos`. La RESTA no vive acá: qué marca resta lo decidió `pago-hecho.mjs`
 * (`pagos_hechos[].efecto`) y la cifra tras pagos ya viene en la ficha (`deuda_modelo_tras_pagos`)
 * y en el préstamo (`total_tras_pagos`). Este módulo sólo ELIGE esa celda cuando alguna marca restó
 * —sin marcas, la cifra de siempre, byte a byte— y suma lo pagado (declarado) para rotularlo.
 */
export function deudaPorCuentaTrasPagos(modelo) {
  const clave = (entidad, etiqueta) => `${entidad}|${normalizarEtiqueta(etiqueta)}`;
  const pagado = new Map();
  // EL REFINANCIAMIENTO (recibo 0402): qué tarjeta liquidó cada préstamo nuevo, para DECIR la mudanza
  // de la deuda. Sólo las marcas vivas que todavía restan; la cifra ya la puso el modelo.
  const liquidadaPor = new Map();
  const liquido = new Map();
  for (const p of modelo.pagos_hechos ?? []) {
    if (p.efecto !== "resta" || (p.entidad !== "tarjeta" && p.entidad !== "prestamo") || !Number.isInteger(p.monto?.centavos)) continue;
    const k = clave(p.entidad, p.etiqueta);
    pagado.set(k, (pagado.get(k) ?? 0) + p.monto.centavos);
    if (p.traspaso_de != null) {
      const kp = clave("prestamo", p.traspaso_de);
      if (!(liquidadaPor.get(k) ?? []).includes(p.traspaso_de)) liquidadaPor.set(k, [...(liquidadaPor.get(k) ?? []), p.traspaso_de]);
      if (!(liquido.get(kp) ?? []).includes(p.etiqueta)) liquido.set(kp, [...(liquido.get(kp) ?? []), p.etiqueta]);
    }
  }
  const cuenta = (entidad, etiqueta, modeloC, trasC) => {
    const pag = pagado.get(clave(entidad, etiqueta)) ?? 0;
    const k = clave(entidad, etiqueta);
    const traspaso = entidad === "tarjeta" ? (liquidadaPor.has(k) ? { liquidada_por: liquidadaPor.get(k) } : null)
      : (liquido.has(k) ? { liquido: liquido.get(k) } : null);
    return { entidad, etiqueta, pagado: pag > 0 ? declarado(pag) : null, saldo: pag > 0 ? trasC : modeloC, traspaso };
  };
  const cuentas = [
    ...modelo.fichas.map((f) => cuenta("tarjeta", f.etiqueta, f.deuda_modelo, f.deuda_modelo_tras_pagos)),
    ...modelo.prestamos.map((p) => cuenta("prestamo", p.etiqueta, p.total, p.total_tras_pagos)),
  ];
  const total = cuentas.reduce((a, c) => a + (c.pagado?.centavos ?? 0), 0);
  return { cuentas, pagado: total > 0 ? declarado(total) : null };
}

/** Los cobros esperados en la ventana, y los ingresos que no se pueden fechar (hueco con su razón). */
function cobrosEsperados({ ingresos, hoy, ventanaDias }) {
  const eventos = [];
  const sinFecha = [];
  for (const f of ingresos) {
    const etiqueta = f?.etiqueta ?? "(sin etiqueta)";
    const n = netoMensualDeIngreso(f);
    const cal = calendarioDePago(f);
    if (!n.ok) { sinFecha.push({ clase: "ingreso", etiqueta, monto: sinDato("ingreso-sin-monto"), motivo: "ingreso-sin-monto", glosa: glosa("ingreso-sin-monto") }); continue; }
    if (!cal.ok) { sinFecha.push({ clase: "ingreso", etiqueta, monto: derivado(n.centavos, "el neto mensual del registro (sin día: no se reparte)"), motivo: "ingreso-sin-dia", glosa: glosa("ingreso-sin-dia") }); continue; }
    const partes = repartir(n.centavos, cal.dias.length) ?? [];
    // La cuenta de cada cobro (v5): el neto del mes de ese ingreso ÷ las veces que cobra.
    const neto = derivado(n.centavos, SUPUESTO_NETO_DE_INGRESO);
    const trazaCobro = { pasos: [paso("base", "ingreso-de", { celda: neto, etiqueta: textoONull(f?.etiqueta), a: destino("registro") }), paso("entre", "veces-que-cobras", { n: cal.dias.length })] };
    const inicio = RE_FECHA.test(String(f.inicio ?? "")) ? String(f.inicio) : null;
    for (let k = 0; k <= ventanaDias; k++) {
      const fecha = sumarDias(hoy, k);
      if (inicio && fecha < inicio) continue;
      const ultimo = diasEnMes(Number(fecha.slice(0, 4)), Number(fecha.slice(5, 7)));
      const dia = Number(fecha.slice(8, 10));
      cal.dias.forEach((d, i) => {
        // Un día de pago que el mes no tiene (31 en un mes de 30) cae el último día: es la lectura
        // de `diasEnMes`, y se dice en el supuesto de la celda.
        if (Math.min(d, ultimo) !== dia) return;
        eventos.push({
          clase: "ingreso", fecha, dias: k, etiqueta, persona: null,
          monto: Number.isInteger(partes[i])
            ? derivado(partes[i], `${SUPUESTO_COBRO}${d > ultimo ? `; el día ${d} no existe en ${fecha.slice(0, 7)} y cae el último` : ""}`, { traza: trazaCobro })
            : sinDato("ingreso-sin-monto"),
          pngi: null, minimo: null,
        });
      });
    }
  }
  return { eventos, sinFecha };
}

/**
 * EL TABLERO. `modelo` es un `ModeloPagos` YA validado; lo demás es lo que la cáscara leyó.
 *
 * @param {object} p
 * @param {object} p.modelo        `construirModeloPagos(...)`, validado
 * @param {string|null} [p.nivel]  el `?nivel=` de la pantalla
 * @param {object[]} [p.ingresos] / [p.participantes]  el registro de ingresos
 * @param {object|null} [p.gastoPorMes]  `composicionPorMes(...).porMes`, o null si no se compuso
 * @param {object|null} [p.gastoPorMesPlan]  la MISMA composición con las bajas confirmadas restadas
 *        (D3 = b, PR 8 de §suscripciones): la lee SÓLO el desglose por categoría, cuyo juez es el
 *        tope del plan; lo observado (los paneles del mes) sigue leyendo `gastoPorMes`. null = sin
 *        confirmadas, el desglose usa `gastoPorMes`
 * @param {object|null} [p.tax]  la taxonomía con la que se COMPUSO `gastoPorMes` (la cubeta de cada
 *        categoría); sin ella el presupuesto por categoría sale `gasto-no-medido`
 * @param {object[]} [p.trayectoria]  `leerTrayectoriaDeuda(db)`
 * @param {object[]} [p.historialDeuda]  `leerHistorialHitosDeuda(db)`: lo que cada foto dijo de cada cuenta
 * @param {object|null} [p.asesor]  `{propuestas:{ok,pendientes|motivo}, censo:{ok,preguntas,campos|motivo}}`;
 *        null = esta superficie no lo lee (el teléfono): sus dos conteos van `null` (no se dibujan),
 *        y las alertas que salen del modelo siguen
 * @param {object|null} [p.metas]  `{ok:true, lista: progresoDeHorizonte(...)}` | `{ok:false, motivo}`;
 *        null = esta superficie no leyó las metas
 */
export function construirTableroHogar({
  modelo, nivel = null, ingresos = [], participantes = [],
  gastoPorMes = null, gastoPorMesPlan = null, tax = null, trayectoria = [], historialDeuda = [], asesor = null, metas = null, pendientes = null,
} = {}) {
  const v = validarModeloPagos(modelo);
  if (!v.ok) throw new Error(`tablero-hogar: [modelo-invalido] ${v.errores.slice(0, 3).map((e) => `${e.ruta}: ${e.motivo}`).join(" · ")}`);
  const hoy = modelo.hoy;
  const mesHoy = hoy.slice(0, 7);
  const pl = modelo.plan;
  const pres = pl.presupuesto;
  const nLimites = Object.keys(limitesEnMes(pres.limites, mesHoy)).length;
  const niv = nivelDelTablero(modelo, nivel);
  const esc = pl.escenarios.find((e) => e.nombre === niv.elegido) ?? null;
  const presNivel = pres.niveles.find((n) => n.nombre === niv.elegido) ?? null;
  const seg = pres.seguimiento;
  const segNivel = seg?.niveles.find((n) => n.nombre === niv.elegido) ?? null;
  const meses = Array.from({ length: MESES_TABLERO }, (_, i) => moverMes(mesHoy, i - (MESES_TABLERO - 1)));

  // ── 1 · hoy ──
  const motivoSeg = !seg ? "sin-actividad-del-mes" : !segNivel ? "sin-rango-del-nivel" : null;
  const tope = segNivel?.tope_quincena ?? null;
  const q = estadoDeQuincena(seg?.gastado_quincena?.centavos ?? null, tope?.centavos ?? null);
  // La deuda total y la de cada cuenta salen de la MISMA lectura del `ModeloPagos`, tras los pagos
  // marcados: el número de arriba y las barras de abajo no pueden contar cosas distintas.
  const trasPagos = deudaPorCuentaTrasPagos(modelo);
  const filaDe = (c) => ({ etiqueta: c.etiqueta, saldo_centavos: c.saldo?.centavos ?? null, monto_centavos: c.saldo?.centavos ?? null });
  const total = totalDeuda(trasPagos.cuentas.filter((c) => c.entidad === "tarjeta").map(filaDe), trasPagos.cuentas.filter((c) => c.entidad === "prestamo").map(filaDe));
  const hayDeuda = trasPagos.cuentas.length > 0;
  const deudaHoy = !hayDeuda ? sinDato("sin-deuda")
    : total.completo ? derivado(total.deuda_centavos, trasPagos.pagado ? SUPUESTO_DEUDA_TOTAL_TRAS : SUPUESTO_DEUDA_TOTAL, { traza: trazaDeDeudaTotal(trasPagos.cuentas) }) : sinDato("deuda-sin-saldo");
  const medido = serieMedida(trayectoria, meses);
  const primero = medido[0] ?? null;
  const cambio = !primero ? sinDato("sin-snapshots")
    : deudaHoy.centavos == null ? sinDato(deudaHoy.motivo)
      : derivado(deudaHoy.centavos - primero.deuda.centavos, SUPUESTO_CAMBIO, {
        traza: { pasos: [paso("base", "deuda-hoy", { celda: deudaHoy }), paso("menos", "deuda-foto", { celda: primero.deuda })] },
      });
  const rec = esc?.ordenes.find((o) => o.clave === "recomendado") ?? null;
  const ver = modelo.veredicto;
  const hoyS = {
    seguimiento: seg ? {
      mes: seg.mes, quincena: seg.quincena, desde: seg.ventana?.desde ?? seg.desde, hasta: seg.ventana?.hasta ?? seg.hasta, dias_restantes: seg.dias_restantes,
      ventana: seg.ventana ?? null,
      provisional: seg.provisional, n_provisional: seg.n_provisional,
    } : null,
    motivo: motivoSeg, glosa: glosa(motivoSeg),
    margen_pct: pres.margen_pct,
    apartados: pres.apartados ?? null,
    piso_caja: pres.piso_caja ?? null,
    diario: {
      minimo: segNivel ? segNivel.minimo : sinDato(motivoSeg),
      maximo: segNivel ? segNivel.maximo : sinDato(motivoSeg),
      disponible: segNivel ? segNivel.disponible : sinDato(motivoSeg),
      apartado: segNivel?.apartado ?? null,
      manda_la_caja: segNivel?.manda_la_caja ?? false,
      antes_de_caja: segNivel?.antes_de_caja ?? null,
    },
    quincena: { gastado: seg ? seg.gastado_quincena : sinDato("sin-actividad-del-mes"), tope: tope ?? sinDato(motivoSeg ?? "sin-rango-del-nivel"), ...q },
    a_deuda: {
      calculado: esc ? esc.a_deuda : sinDato("nivel-sin-escenario"),
      // La palabra del capitán para ESTE mes, si la hay: es la que usa el veredicto de pagos.
      declarado: ver.disponible_origen === "declarado" ? ver.disponible : null,
      // Lo que juzga «¿me alcanza?» en «ya lo pagué», declarado O calculado: el MISMO objeto del
      // veredicto (`pagos-mes` en `nombres-del-hogar`), para que las dos pantallas digan una cifra.
      pagos_mes: ver.disponible,
    },
    // `pagado`: lo marcado con «ya lo pagué» que restó (declarado); null = ninguna marca restó.
    deuda: { total: deudaHoy, pagado: trasPagos.pagado, cambio, desde: primero?.fecha ?? null, n_sin_saldo: total.sin_dato.length },
    libre: {
      mes: rec?.libre_en ?? null, meses: rec?.meses ?? null,
      interes: rec ? rec.interes : sinDato(esc?.motivo ?? "nivel-sin-escenario"),
      motivo: rec?.motivo ?? esc?.motivo ?? (esc ? null : "nivel-sin-escenario"),
      glosa: glosa(rec?.motivo ?? esc?.motivo ?? (esc ? null : "nivel-sin-escenario")),
      por_lo_que_se_sabe: Boolean(esc?.por_lo_que_se_sabe),
    },
  };

  // ── 3a · ingreso contra gasto, seis meses ──
  const flojos = gastoPorMes ? ventanaCompleta({ porMes: gastoPorMes, hoy }).flojos : [];
  const ingreso = ingresoDelRegistro({ ingresos, participantes });
  const mesesGasto = meses.map((mes) => {
    const b = gastoPorMes?.[mes] ?? null;
    return b
      ? {
        mes, con_datos: true, en_curso: mes === mesHoy, a_medio_ingerir: flojos.includes(mes), provisional: (b.n_provisional ?? 0) > 0,
        necesario_centavos: b.necesario ?? 0, recortable_centavos: b.discrecional ?? 0, mixto_centavos: b.mixto ?? 0,
        sin_categoria_centavos: b["sin-categoria"] ?? 0, deuda_centavos: b.deuda ?? 0,
      }
      : { mes, con_datos: false, en_curso: mes === mesHoy, a_medio_ingerir: false, provisional: false };
  });
  const gasto = {
    motivo: gastoPorMes ? null : (pres.motivo ?? "gasto-no-medido"),
    glosa: gastoPorMes ? null : glosa(pres.motivo ?? "gasto-no-medido"),
    meses: mesesGasto,
    ingreso: ingreso.completo ? derivado(ingreso.total, SUPUESTO_INGRESO, { traza: trazaDeIngreso(ingreso.filas) }) : sinDato("ingreso-incompleto"),
  };

  // ── 3b · el camino a libre de deudas: lo medido + la proyección de cada nivel ──
  const camino = {
    medido,
    niveles: pl.escenarios.map((e) => {
      const o = e.ordenes.find((x) => x.clave === "recomendado") ?? null;
      return {
        nombre: e.nombre, pct: e.pct, elegido: e.nombre === niv.elegido, declarado: e.elegido,
        a_deuda: e.a_deuda,
        libre_en: o?.libre_en ?? null, meses: o?.meses ?? null,
        interes: o ? o.interes : sinDato(e.motivo ?? "escenario-no-simulado"),
        motivo: o?.motivo ?? e.motivo ?? null, glosa: glosa(o?.motivo ?? e.motivo ?? null),
        calendario: (o?.calendario ?? []).map((c) => ({ mes: c.mes, saldo: c.saldo_total })),
      };
    }),
    // «Tus límites» es lo vigente en todos los niveles: cada tarjeta compara niveles con ellos
    // puestos. La clave sólo existe con límites propios que rigen hoy (sin ellos el bloque es el de siempre).
    ...(nLimites ? { limites: { n: nLimites } } : {}),
  };

  // ── 4 · los próximos días ──
  const ag = modelo.agenda;
  const fichaPor = new Map(modelo.fichas.map((f) => [f.etiqueta, f]));
  const deTarjeta = ag.eventos.map((e) => {
    const f = e.entidad === "tarjeta" ? fichaPor.get(e.etiqueta) : null;
    const abierta = f?.compuerta.estado === "confiable";
    const limite = e.clase === "limite";
    const minimo = limite ? (abierta ? copiar(f.tres_numeros.minimo) : sinDato("compuerta-cerrada")) : null;
    return {
      clase: e.clase, fecha: e.fecha, dias: e.dias, etiqueta: e.etiqueta, persona: e.persona ?? null,
      monto: e.monto ? copiar(e.monto) : null,
      pngi: limite ? (abierta ? copiar(f.tres_numeros.pngi) : sinDato("compuerta-cerrada")) : null,
      minimo,
      completar: minimo?.estado === "sin-dato" ? completarDe("tarjeta", e.etiqueta, minimo.motivo) : null,
    };
  });
  const cobros = cobrosEsperados({ ingresos, hoy, ventanaDias: ag.ventana_dias });
  const ORDEN = ["limite", "ingreso", "corte", "evento", "necesario", "liberacion"];
  const eventos = [...deTarjeta, ...cobros.eventos]
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || ORDEN.indexOf(a.clase) - ORDEN.indexOf(b.clase) || a.etiqueta.localeCompare(b.etiqueta));
  const prestamoPor = new Map(modelo.prestamos.map((p) => [p.etiqueta, p]));
  const necesarioPor = new Map(modelo.necesarios.map((n) => [n.etiqueta, n]));
  const sinFecha = [
    // What you owe a sibling in the parents' book is no payment missing its date: «Pagos y deuda» and «Con tus hermanos» draw it.
    ...ag.sin_fecha.filter((s) => s.entidad !== "familiar").map((s) => ({
      clase: s.entidad === "prestamo" ? "mensualidad" : s.entidad === "gasto_fijo" ? "gasto-fijo" : s.entidad,
      etiqueta: s.etiqueta,
      monto: s.entidad === "prestamo" ? copiar(prestamoPor.get(s.etiqueta)?.mensualidad, "plazo-invalido")
        : s.entidad === "gasto_fijo" ? copiar(necesarioPor.get(s.etiqueta)?.monto, "saldo-sin-numero-en-el-modelo") : null,
      motivo: s.motivo, glosa: s.glosa ?? glosa(s.motivo),
      completar: completarDe(s.entidad, s.etiqueta, s.motivo),
    })),
    ...cobros.sinFecha,
  ];
  const proximos = { ventana_dias: ag.ventana_dias, compuerta: ag.compuerta, eventos, sin_fecha: sinFecha, proximo: ag.proximo };

  // ── 5 · la deuda por cuenta, en el orden recomendado ──
  const alt = esc?.ordenes.find((o) => o.clave === "prioritario-primero") ?? null;
  const cuentaPor = new Map(trasPagos.cuentas.map((c) => [`${c.entidad}|${c.etiqueta}`, c]));
  const filasDeProgreso = pl.orden.filas.map((f) => ({ entidad: f.entidad, etiqueta: f.etiqueta, saldo: cuentaPor.get(`${f.entidad}|${f.etiqueta}`)?.pagado ? cuentaPor.get(`${f.entidad}|${f.etiqueta}`).saldo : f.saldo }));
  const deuda = {
    pagado: trasPagos.pagado,
    compuerta: pl.compuerta,
    orden: {
      ok: pl.orden.ok, motivo: pl.orden.motivo ?? null, glosa: glosa(pl.orden.motivo ?? null),
      filas: pl.orden.filas.map((f) => {
        // Con una marca que restó, el saldo es el TRAS pagos del modelo; sin marcas, el del orden.
        const c = cuentaPor.get(`${f.entidad}|${f.etiqueta}`);
        return {
          entidad: f.entidad, etiqueta: f.etiqueta, tasa: f.tasa, prioritaria: f.prioritaria,
          saldo: c?.pagado ? c.saldo : f.saldo, pagado: c?.pagado ?? null, traspaso: c?.traspaso ?? null,
          diferido: f.entidad === "tarjeta" ? copiar(fichaPor.get(f.etiqueta)?.diferido, "diferido-no-medido") : null,
        };
      }),
    },
    recomendacion: pl.recomendacion,
    // El avance contado en cuentas saldadas: cuenta sobre el orden de arriba, jamás lo reordena.
    progreso: progresoDeDeudas({ excluidas: pl.orden.excluidas ?? [], filas: filasDeProgreso, historial: historialDeuda }),
    // Al nivel que se MIRA, los dos intereses lado a lado (sin restar: la resta del nivel declarado
    // ya viene en la recomendación).
    al_nivel: {
      nombre: niv.elegido, es_el_de_la_recomendacion: niv.elegido === pl.recomendacion.nivel,
      recomendado: rec ? rec.interes : sinDato(esc?.motivo ?? "nivel-sin-escenario"),
      alternativa: alt ? alt.interes : sinDato(esc?.motivo ?? "nivel-sin-escenario"),
    },
  };

  // ── 6 · el gasto libre del mes contra el tope ──
  const mes = {
    seguimiento: seg ? { mes: seg.mes, dia: seg.dia, provisional: seg.provisional, n_provisional: seg.n_provisional, gastado_mes: seg.gastado_mes } : null,
    motivo: seg ? null : "sin-actividad-del-mes", glosa: seg ? null : glosa("sin-actividad-del-mes"),
    dias: pres.dias,
    por_dia: seg ? seg.por_dia.map((d) => ({ dia: d.dia, gasto: d.gasto })) : [],
    tope: presNivel ? presNivel.tope : sinDato(pres.motivo ?? "sin-rango-del-nivel"),
    margen_pct: pres.margen_pct,
  };

  // ── 6b · el presupuesto por categoría: el tope del nivel, DESGLOSADO ──
  // Sobre la ventana del PLAN (`gastoPorMesPlan`, con las bajas confirmadas restadas, D3 = b):
  // su juez es `mes.tope`, que ya las cuenta; sin confirmadas, la composición cruda.
  const categorias = categoriasDelTablero({ gastoPorMes: gastoPorMesPlan ?? gastoPorMes, tax, hoy, niv, pres, seg, mes });

  // ── 6c · las metas de ahorro: las de `progresoDeHorizonte`, el choque con el abono, el colchón ──
  const metasT = metasDelTablero({ metas, hoy, mesHoy, hoyS, hayDeuda, niv, pres });

  // ── 7 · lo que espera del capitán (conteos, sin valores) ──
  // Los dos conteos del asesor van `null` donde no se lee (el teléfono): no es un «?» (no se intentó)
  // ni un cero (no se miró). Lo demás sale del modelo y viaja a las dos superficies.
  const g = modelo.confianza_global;
  const conteo = (r, k) => (r?.ok ? { n: r[k], motivo: null } : { n: null, motivo: r?.motivo ?? "asesor-ilegible" });
  const espera = {
    propuestas: asesor == null ? null : conteo(asesor.propuestas, "pendientes"),
    preguntas: asesor == null ? null : conteo(asesor.censo, "preguntas"),
    campos_sin_verificar: pendientes ? { n: pendientes.campos ? pendientes.campos.total - pendientes.campos.verificados : null, total: pendientes.campos?.total ?? null } : { n: g.total - g.verificados, total: g.total },
    sin_diferido: modelo.fichas.filter((f) => f.diferido?.estado === "sin-dato").length,
    estados_faltan: pendientes ? pendientes.fuentes.cobertura ? pendientes.lista.filter(estadoPorBajar).length : null : Number.isInteger(modelo.cobertura.faltan) ? modelo.cobertura.faltan : null,
    pendientes: pendientes ? { n: pendientes.n, ...contarPuesta(pendientes), estado: pendientes.estado, por_clase: pendientes.por_clase, desconocidas: pendientes.desconocidas } : null,
    cobertura: { nivel: modelo.cobertura.nivel, comando: modelo.cobertura.comando ?? null },
  };

  return { version: VERSION_TABLERO, hoy, nivel: niv, hoy_: hoyS, gasto, camino, proximos, deuda, mes, categorias, metas: metasT, espera, hermanos: hermanosDelTablero(modelo), modelo_version: modelo.version };
}

/**
 * «Con tus hermanos» (FC-Entry 153): per sibling, what they owe you («Por cobrar», the payments model's reimbursements) and
 * what you owe them («Por pagar», its undated agenda lines), as that model read them from the parents' shared book. Null when
 * this page read no book: this Mac holds no bridge, or the page is not the administrator's. A book that could not be read
 * is one named gap for both sides, never two empty lists.
 */
function hermanosDelTablero(modelo) {
  const r = modelo.reembolsos;
  if (!Array.isArray(r?.por_persona)) return null;
  if (r.recuperable.estado === "sin-dato") return { leido: false, motivo: "libro-de-padres-sin-leer", glosa: glosa("libro-de-padres-sin-leer") };
  return {
    leido: true,
    te_deben: r.por_persona.map((x) => ({ nombre: x.nombre, monto: copiar(x.centavos) })),
    les_debes: modelo.agenda.sin_fecha.filter((s) => s.entidad === "familiar").map((s) => ({ nombre: s.etiqueta, monto: copiar(s.monto) })),
  };
}

/**
 * LAS METAS DE AHORRO (M3). No calcula: compone.
 *  - `lista`: las entradas de `progresoDeHorizonte` tal cual (avance, brecha, aportación y el
 *    VEREDICTO cerrado), las activas primero en su `orden` y las que no lo están al final
 *    (`activa:false`; la vista las atenúa y el teléfono no las lleva).
 *  - `choque` (D-R3 enmienda D5): el plan ya descontó lo exigible; el tablero lo explica. Aparece si alguna
 *    meta activa PIDE APORTE (cada una lo pide desde este mes) mientras el plan todavía manda a
 *    deuda todo lo que sobra: el mes de hoy es anterior al mes libre del nivel que se mira, o hay
 *    deuda y el plan no tiene mes libre. La cifra es la suma de esas aportaciones, puesta junto a
 *    `hoy_.a_deuda.calculado` (el MISMO objeto: no es otro número).
 *  - `tras_deuda` (M5, D7 = a) en cada meta: las que dependen de `libre-de-deudas` se resuelven
 *    contra el camino del nivel que se MIRA (`resolverLibreDeDeudas`): el mes de inicio es su
 *    `hoy_.libre.mes` y la fecha estimada sale de su `hoy_.a_deuda.calculado` (el MISMO objeto), en
 *    cascada por orden. Por eso `?nivel=` mueve la fecha. Se resuelve ANTES del choque: una meta que
 *    espera a la deuda no pide aporte y no choca.
 *  - `colchon`: la REFERENCIA del colchón del plan (`plan.presupuesto.colchon`, D-C), tal cual.
 *    Quién la fija (la meta `colchon` o la regla, D6 = a, M4) lo decide el plan; acá sólo se copia
 *    `fuente` y `meta` para DECIRLO, y lo apartado ya está descontado en `meses_previos`.
 */
function metasDelTablero({ metas, hoy, mesHoy, hoyS, hayDeuda, niv, pres }) {
  const c = pres.colchon;
  const colchon = c ? {
    previo: c.previo, objetivo: c.objetivo, paralelo_pct: c.paralelo_pct, fuente: c.fuente, meta: c.meta,
    meses_previos: c.por_nivel?.find((x) => x.nombre === niv.elegido)?.meses_previos ?? null, nivel: niv.elegido,
  } : null;
  const nega = (motivo) => ({ leidas: false, lista: [], choque: null, colchon, motivo, glosa: glosa(motivo) });
  if (metas == null) return nega("metas-no-leidas");
  if (!metas.ok) return nega(metas.motivo ?? "metas-ilegibles");
  const camino = { nivel: niv.elegido, hay_deuda: hayDeuda, libre_en: hoyS.libre.mes, motivo: hoyS.libre.motivo, abono: hoyS.a_deuda.calculado };
  const filas = resolverLibreDeDeudas(metas.lista, { hoy, camino }).map((x) => ({ ...x, activa: x.estado === "activa", completar: completarDeMeta(x) }));
  const lista = [...filas.filter((x) => x.activa), ...filas.filter((x) => !x.activa)];
  const piden = lista.filter((x) => x.activa && x.veredicto === "pide-aporte" && Number.isInteger(x.aportacion?.centavos));
  const libre = hoyS.libre.mes;
  const enDeuda = libre != null ? mesHoy < libre : hayDeuda;
  const choque = piden.length && enDeuda ? {
    metas: piden.map((x) => x.etiqueta),
    aportacion: derivado(piden.reduce((a, x) => a + x.aportacion.centavos, 0), SUPUESTO_CHOQUE),
    a_deuda: hoyS.a_deuda.calculado,
    libre_en: libre, nivel: niv.elegido,
  } : null;
  return { leidas: true, motivo: null, glosa: null, lista, choque, colchon };
}

/**
 * EL PRESUPUESTO POR CATEGORÍA: lo gastado de cada categoría contra lo que el nivel le deja (la
 * propuesta) y, donde el hogar puso un límite, contra su límite.
 * No calcula: compone `presupuestoPorCategoria` al nivel que se MIRA (sigue al `?nivel=`) con los
 * porcentajes declarados del plan. El renglón JUEZ es lo libre del mes contra el MISMO objeto
 * `mes.tope` (no otro número); es el ÚNICO con pastilla. Las categorías llevan sólo su dirección y,
 * si tienen límite propio, su propuesta, su límite y su palabra (dentro/cerca/pasado). Si las
 * propuestas con los límites no suman ese tope, no se dibuja nada (`desglose-no-cuadra`).
 */
function categoriasDelTablero({ gastoPorMes, tax, hoy, niv, pres, seg, mes }) {
  const nega = (motivo) => ({ motivo, glosa: glosa(motivo) });
  if (!gastoPorMes || !tax) return nega("gasto-no-medido");
  const pct = niv.opciones.find((o) => o.nombre === niv.elegido)?.pct;
  const par = pres.parametros ?? {};
  const d = presupuestoPorCategoria({
    porMes: gastoPorMes, tax, hoy, nivelPct: pct,
    pctMixtoNec: par.pct_mixto_necesario?.pct, pctSincatNec: par.pct_sincat_necesario?.pct, limites: pres.limites,
  });
  if (!d.ok) return nega(d.motivo);
  // El juez es el tope AJUSTADO por los límites propios (sin límites, es la suma de las referencias).
  if (!Number.isInteger(mes.tope?.centavos) || d.tope_ajustado !== mes.tope.centavos) return nega("desglose-no-cuadra");

  const c = d.comparado;
  const gastado = c.tipo === "en-curso"
    ? (seg?.mes === c.mes ? seg.gastado_mes : sinDato("sin-actividad-del-mes"))
    : (pres.ultimo_mes?.mes === c.mes ? pres.ultimo_mes.libre : sinDato("sin-gasto-del-mes"));
  // Lo libre de un mes pasado se juzga con los límites que regían EN ÉL; si son los de hoy, el juez
  // es `mes.tope` mismo.
  const tope = d.tope_del_mes === d.tope_ajustado ? mes.tope : derivado(d.tope_del_mes, SUPUESTO_TOPE_DEL_MES, { periodo: c.mes });
  const juicio = estadoDeQuincena(gastado.centavos ?? null, tope.centavos);
  const [supRef, supRefLibre] = [...d.libres, ...d.no_recorta].some((f) => f.limite != null)
    ? [SUPUESTO_REFERENCIA_CON_LIMITES, SUPUESTO_REFERENCIA_LIBRE_CON_LIMITES] : [SUPUESTO_REFERENCIA, SUPUESTO_REFERENCIA_LIBRE];
  const ritmo = c.tipo === "en-curso" && seg ? Math.round((seg.dia / pres.dias) * 1000) / 10 : 100;
  const fila = (f) => ({
    categoria: f.categoria, cubeta: f.cubeta, pct_libre: f.pct_libre, direccion: f.direccion,
    gastado: derivado(f.gastado, SUPUESTO_GASTADO_CAT, { periodo: c.mes }),
    referencia: derivado(f.referencia, supRef),
    referencia_libre: derivado(f.referencia_libre, supRefLibre),
    pct_de_referencia: f.referencia > 0 ? Math.round((f.gastado / f.referencia) * 1000) / 10 : null,
    // Sólo con límite propio (SPEC-tablero§4): la propuesta de finco, tu límite de hoy (fechado en
    // el mes desde el que rige; sin él, ya se retiró) y la palabra contra el límite que regía en el
    // mes comparado, que va aparte si no es el de hoy (sin él, en ese mes no regía y no hay palabra).
    ...(f.limite == null && !("limite_del_mes" in f) ? {} : {
      propuesta: derivado(f.propuesta, supRef),
      ...(f.limite != null ? { limite: declarado(f.limite, { periodo: f.limite_desde ?? null }) } : {}),
      ...(f.limite_del_mes != null ? { limite_del_mes: declarado(f.limite_del_mes, { periodo: c.mes }) } : {}),
      estado: f.estado, pct_del_limite: f.pct_del_limite,
    }),
  });
  return {
    motivo: null, glosa: null, nivel: niv.elegido,
    comparado: { mes: c.mes, tipo: c.tipo, provisional: c.provisional, n_provisional: c.n_provisional, a_medio_ingerir: c.a_medio_ingerir },
    ventana: d.ventana,
    // `tope` ES `mes.tope` (el mismo objeto) mientras rijan los límites de hoy: el juez del desglose
    // no es otro número.
    juez: { gastado, tope, ...juicio, ritmo_pct: ritmo },
    libres: d.libres.map(fila),
    sin_categoria: {
      ...fila(d.sin_categoria),
      cuenta_libre: { pct: d.sin_categoria.pct_libre, fuente: par.pct_sincat_necesario?.fuente ?? "por-defecto" },
      proporcion: d.sin_categoria.proporcion,
    },
    no_recorta: d.no_recorta.map(fila),
  };
}

/**
 * FAIL-CLOSED sobre la forma: cada `Celda` del tablero (incluidas las copiadas del modelo) cumple
 * las reglas de `pagos-contrato` — `sin-dato` ⟺ `centavos: null`, un motivo lleva glosa y una
 * derivada lleva su supuesto. Funciona igual sobre la proyección sin montos (sin `centavos`).
 * @returns {string[]} los errores (vacío = válido)
 */
export function validarTableroHogar(t) {
  const e = [];
  if (!t || typeof t !== "object") return ["no-es-objeto"];
  if (t.version !== VERSION_TABLERO) e.push("version-desconocida");
  if (!RE_FECHA.test(String(t.hoy ?? ""))) e.push("hoy-invalido");
  for (const k of ["nivel", "hoy_", "gasto", "camino", "proximos", "deuda", "mes", "categorias", "metas", "espera"]) if (!t[k] || typeof t[k] !== "object") e.push(`${k}:bloque-ausente`);
  const visitar = (x, ruta) => {
    if (Array.isArray(x)) { x.forEach((y, i) => visitar(y, `${ruta}[${i}]`)); return; }
    if (!x || typeof x !== "object") return;
    if (["medido", "declarado", "derivado", "sin-dato"].includes(x.estado) && "motivo" in x && "fuente" in x) {
      if ("centavos" in x && (x.estado === "sin-dato") !== (x.centavos === null)) e.push(`${ruta}:celda-incoherente`);
      if (x.motivo != null && !(typeof x.glosa === "string" && x.glosa.trim())) e.push(`${ruta}:celda-sin-glosa`);
      if (x.estado === "derivado" && !(typeof x.supuesto === "string" && x.supuesto.trim())) e.push(`${ruta}:celda-derivada-sin-supuesto`);
      return;
    }
    for (const [k, y] of Object.entries(x)) visitar(y, `${ruta}.${k}`);
  };
  visitar(t, "$");
  const c = t.categorias;
  if (c && typeof c === "object") {
    if (c.motivo != null) {
      if (!MOTIVOS_DE_CATEGORIAS.includes(c.motivo)) e.push("categorias.motivo:fuera-de-vocabulario");
      if (!(typeof c.glosa === "string" && c.glosa.trim())) e.push("categorias:motivo-sin-glosa");
    } else if (!Array.isArray(c.libres) || !Array.isArray(c.no_recorta) || !c.sin_categoria || typeof c.sin_categoria !== "object" || !c.juez?.tope) {
      e.push("categorias:sin-filas-ni-motivo");
    } else {
      if (!(c.juez.estado === null || ESTADOS_DE_QUINCENA.includes(c.juez.estado))) e.push("categorias.juez.estado:fuera-de-vocabulario");
      // La palabra de una categoría con límite propio es del MISMO vocabulario que la del total
      // (`null`: en el mes comparado su límite aún no regía).
      for (const f of [...c.libres, ...c.no_recorta, c.sin_categoria]) {
        if (f && typeof f === "object" && "estado" in f && !(f.estado === null || ESTADOS_DE_QUINCENA.includes(f.estado))) e.push(`categorias.${f.categoria}.estado:fuera-de-vocabulario`);
      }
    }
  }
  const mt = t.metas;
  if (mt && typeof mt === "object") {
    if (!Array.isArray(mt.lista)) e.push("metas.lista:ausente");
    else {
      mt.lista.forEach((x, i) => {
        if (!VEREDICTOS_DE_HORIZONTE.includes(x?.veredicto)) e.push(`metas.lista[${i}].veredicto:fuera-de-vocabulario`);
        // M5: la fecha tras la deuda es un mes o un hueco NOMBRADO (motivo del vocabulario, con glosa).
        const td = x?.tras_deuda;
        if (td != null && !(/^\d{4}-\d{2}$/.test(String(td.fecha_estimada ?? "")) && td.motivo == null)
          && !(td.fecha_estimada == null && td.motivo in MOTIVOS_DE_HORIZONTE && typeof td.glosa === "string" && td.glosa.trim())) {
          e.push(`metas.lista[${i}].tras_deuda:ni-fecha-ni-motivo`);
        }
      });
    }
    if (mt.choque != null && (!Array.isArray(mt.choque.metas) || !mt.choque.metas.length || !mt.choque.aportacion || !mt.choque.a_deuda)) e.push("metas.choque:incompleto");
    if (!mt.leidas && !(typeof mt.glosa === "string" && mt.glosa.trim())) e.push("metas:motivo-sin-glosa");
  }
  if (t.hermanos != null && !t.hermanos.leido && !(typeof t.hermanos.glosa === "string" && t.hermanos.glosa.trim())) e.push("hermanos:motivo-sin-glosa");
  // «Completar» (recibo 0313): sólo lo que la lista cerrada nombra, con su identidad entera.
  const completarMal = (c) => c != null && !(c && typeof c === "object" && typeof c.etiqueta === "string" && c.etiqueta.trim()
    && Object.values(COMPLETAR_POR_MOTIVO).some((k) => k.entidad === c.entidad && k.campo === c.campo));
  (t.proximos?.eventos ?? []).forEach((s, i) => { if (completarMal(s?.completar)) e.push(`proximos.eventos[${i}].completar:fuera-de-vocabulario`); });
  (t.proximos?.sin_fecha ?? []).forEach((s, i) => { if (completarMal(s?.completar)) e.push(`proximos.sin_fecha[${i}].completar:fuera-de-vocabulario`); });
  (t.metas?.lista ?? []).forEach((x, i) => { if (completarMal(x?.completar)) e.push(`metas.lista[${i}].completar:fuera-de-vocabulario`); });
  if (t.hoy_?.quincena && !(t.hoy_.quincena.estado === null || ESTADOS_DE_QUINCENA.includes(t.hoy_.quincena.estado))) e.push("hoy_.quincena.estado:fuera-de-vocabulario");
  return e;
}
