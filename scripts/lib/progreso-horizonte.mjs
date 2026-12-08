// progreso-horizonte — `progresoDeHorizonte`: el avance de cada meta, su brecha, cuánto falta, cuánto
// pide al mes y un VEREDICTO de vocabulario cerrado (SPEC-finanzas§horizontes-H1, M2 del diseño de
// metas; D4 = (a), GO 2026-10-08, canon FC-Entry 038).
//
// QUÉ MIDE. El avance de una meta sale de UNO de dos lados, y el lado lo decide la fila:
//   · con `meta.cuenta` (D4 = a): el SALDO de esa cuenta. Si varias metas nombran la misma cuenta, el
//     saldo las llena EN CASCADA por `orden`: cada una toma hasta su objetivo y la ÚLTIMA se queda con
//     lo que sobre (así una meta sola en su cuenta mide el saldo entero, sin tope). La celda dice si el
//     saldo está verificado por su estado de cuenta, sólo declarado, o CADUCADO (`CADUCA_DIAS`).
//   · sin cuenta: los flujos categorizados de hoy, por `progresoDeMetas` (reconciliar.mjs) — la MISMA
//     función, no una copia: una meta sin cuenta da exactamente lo que daba.
//
// QUÉ NO HACE. No lee el libro ni el reloj (`hoy` entra como argumento), no escribe, no decide el
// abono (el choque con la deuda es D5, de M3) ni lee el colchón del plan (M4). Sin objetivo NADA
// acerca a nada (§horizontes-H3): el objetivo se pide por `targetDeMeta`, que NIEGA, jamás `?? 0`.
//
// `libre-de-deudas` (M5, D7 = a). `progresoDeHorizonte` no conoce el plan: una meta que depende del
// valor reservado sale `en-espera` (nunca se coteja contra una meta con ese nombre). Quien SÍ mira el
// camino de un nivel la resuelve con `resolverLibreDeDeudas`: el mes de inicio es el `libre_en` de ese
// nivel y la fecha estimada sale del abono que se libera, en cascada por `orden`.
//
// PURO: ni `node:fs`, ni `ledger.mjs` (un test lo fija, transitivamente).
//
// PRIVACIDAD: el resultado CONTIENE montos (`centavos` de cada Celda). Quien lo saque de memoria lo
// pasa por su proyección sin montos; acá no se imprime nada.

import { targetDeMeta, esLibreDeDeudas } from "./meta.mjs";
import { progresoDeMetas } from "./reconciliar.mjs";
import { indexar, estadoDeEntidad } from "./verificacion.mjs";
import { normalizarEtiqueta } from "./identidad-entidad.mjs";
import { celda } from "./pagos-contrato.mjs";

/**
 * EL VEREDICTO de una meta — vocabulario CERRADO, uno por meta. La precedencia es el orden de esta
 * lista (el primero que aplica gana), y es la regla:
 *  - `sin-objetivo` (H3) — sin objetivo no hay brecha ni avance que valga: se dice primero.
 *  - `sin-medida`   — no se pudo leer el avance (cuenta sin saldo, cascada con un hueco arriba…).
 *  - `alcanzada`    — el avance llegó al objetivo. Vale también para una meta que ya no está activa.
 *  - `no-activa`    — `pausada`, `cerrada` o SIN estado declarado (NULL no se lee como `activa`, H2):
 *                     hoy no pide nada. No está en el diseño (§4.2) porque el diseño la dibujaba
 *                     «atenuada, al final» sin nombrarla; un `pide-aporte` sobre una meta en pausa
 *                     sería una exigencia que nadie pidió.
 *  - `vencida`      — el plazo pasó sin llegar.
 *  - `en-espera`    — depende de otra meta que todavía no se alcanza, o de quedar libre de deudas
 *                     mientras el camino todavía tiene deuda (M5): hoy no pide aporte.
 *  - `sin-plazo`    — sin fecha (o `indefinido`) no hay aportación honesta: sería inventar una
 *                     velocidad (C-6 del diseño).
 *  - `pide-aporte`  — con la cifra mensual (`aportacion`).
 */
export const VEREDICTOS_DE_HORIZONTE = [
  "sin-objetivo", "sin-medida", "alcanzada", "no-activa", "vencida", "en-espera", "sin-plazo", "pide-aporte",
];

/** De dónde sale el avance de una meta. */
export const MEDIDAS_DE_AVANCE = ["cuenta", "flujos"];

/**
 * La MISMA regla de plazo que `VALIDADORES_CAMPO.deadline` / `validarMetaUpdate`
 * (`RE_DEADLINE`, onboarding-mantenimiento.mjs). Se repite acá porque ese módulo arrastra la
 * ingesta y este es PURO; un test cruza las dos: la igualdad se mide, no se supone.
 */
export const RE_DEADLINE_HORIZONTE = /^(\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?|indefinido)$/i;

/**
 * Los motivos que nacen acá, con su glosa. CERRADO: una celda con un motivo fuera de esta tabla
 * saldría sin glosa, y el contrato de `Celda` (pagos-contrato.mjs) la rechaza.
 */
export const MOTIVOS_DE_HORIZONTE = {
  "meta-sin-objetivo": "la meta no tiene objetivo: sin él nada la acerca",
  "objetivo-invalido": "el objetivo guardado no es un monto válido",
  "cuenta-inexistente": "la meta nombra una cuenta que el modelo no tiene: nadie mide su avance",
  "cuenta-sin-saldo": "la cuenta de la meta no tiene saldo en el modelo: no hay avance que leer",
  "saldo-de-cuenta-caducado": "el saldo de la cuenta se verificó hace más de un ciclo: el número es de entonces, no de hoy",
  "cascada-sin-orden": "varias metas comparten la cuenta y alguna no tiene orden: no se sabe cuál se llena primero",
  "cascada-con-hueco-arriba": "una meta anterior en la cascada de esta cuenta no tiene objetivo: no se sabe cuánto le toca a ésta",
  "meta-cerrada": "la meta está cerrada: queda fuera del reparto del saldo de su cuenta",
  "sin-avance-medido": "no hay avance medido: no hay brecha que calcular",
  "plazo-vencido": "el plazo ya pasó sin llegar al objetivo",
  "sin-plazo": "la meta no tiene fecha: sin ella no hay aportación mensual honesta",
  "en-espera": "depende de otra meta que todavía no se alcanza",
  "ya-alcanzada": "la meta ya llegó a su objetivo: no pide aporte",
  "meta-no-activa": "la meta no está activa (pausada, cerrada o sin estado declarado): hoy no pide aporte",
  // M5 · `libre-de-deudas` (D7 = a)
  "espera-libre-de-deudas": "espera a quedar libre de deudas: mientras tanto el abono va a la deuda y la meta no pide aporte",
  "libre-de-deudas-sin-camino": "esta superficie no miró el camino de la deuda: no hay mes de inicio que decir",
  "libre-de-deudas-ambiguo": "el modelo tiene una meta llamada como el valor reservado «libre-de-deudas»: no se adivina a cuál espera",
  "sin-mes-libre": "el camino, a este nivel, no dice cuándo quedas libre de deudas: no hay mes de inicio",
  "sin-abono-liberado": "a este nivel no se sabe cuánto va a deuda cada mes: no hay abono que se libere del que sacar una fecha",
  "cola-sin-orden": "varias metas esperan el abono que se libera y alguna no tiene orden: no se sabe cuál se llena primero",
  "cola-contra-dependencia": "la meta va antes en el orden que la meta de la que depende: la cascada no se puede recorrer",
  "cola-con-hueco-arriba": "una meta anterior en la cascada del abono liberado no tiene brecha medida: no se sabe cuándo le toca a ésta",
};

const SUPUESTO_FLUJOS = "la suma de los movimientos que categorizaste con esta meta: una salida suma avance, una devolución lo revierte";
const SUPUESTO_CASCADA = "el saldo de la cuenta repartido en cascada por orden entre las metas que la nombran: cada una toma hasta su objetivo y la última lo que sobre";
const SUPUESTO_BRECHA = "el objetivo menos el avance (nunca menos de cero)";
const SUPUESTO_APORTE = "la brecha ÷ los meses que faltan hasta el plazo, contando el mes en curso, redondeada hacia arriba al centavo; sin rendimientos";
/** El supuesto de la fecha estimada tras quedar libre de deudas (M5): viaja en `tras_deuda.supuesto`. */
export const SUPUESTO_TRAS_DEUDA = "lo que hoy va a deuda cada mes a este nivel (lo MISMO cada mes) pasa entero a las metas que esperan quedar libre de deudas a partir del mes siguiente al mes libre; se llenan en cascada por orden, cada una hasta cubrir su brecha de HOY y la siguiente sigue con lo que sobra; sin rendimientos, sin cambios de ingreso y sin contar lo que avancen antes";

const conGlosa = (o) => celda({ ...o, glosa: o.motivo == null ? null : MOTIVOS_DE_HORIZONTE[o.motivo] ?? null });
const sinDato = (motivo, extra = {}) => conGlosa({ ...extra, centavos: null, estado: "sin-dato", motivo });
const declarado = (centavos, extra = {}) => conGlosa({ fuente: "declarado", ...extra, centavos, estado: "declarado" });
const derivado = (centavos, supuesto, extra = {}) => conGlosa({ fuente: "modelo", ...extra, centavos, estado: "derivado", supuesto });

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RE_MES = /^\d{4}-\d{2}$/;
/** El mes `k` meses después de `mes` (`k` puede ser negativo). */
const moverMes = (mes, k) => { const t = indiceMes(mes) + k; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; };
/** La aportación de una meta que PIDE: la brecha ÷ los meses que le quedan (la única regla, M2). */
const aporteDe = (brecha, plazo) => derivado(Math.ceil(brecha.centavos / plazo.meses), SUPUESTO_APORTE);
const indiceMes = (s) => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1;
const pctDe = (avance, target) => Number((target === 0 ? (avance >= 0 ? 100 : 0) : (avance / target) * 100).toFixed(2));

/**
 * El PLAZO de una meta frente a `hoy`. Un `AAAA-MM` vence al TERMINAR ese mes; un `AAAA-MM-DD`, al
 * terminar ese día. Los meses restantes cuentan el mes en curso (un plazo de este mes deja 1).
 * @returns {{estado:"sin-plazo"}|{estado:"vencido"}|{estado:"vigente", meses:number}}
 */
export function plazoDeMeta(deadline, hoy) {
  const d = deadline == null ? "" : String(deadline).trim();
  if (d === "" || !RE_DEADLINE_HORIZONTE.test(d) || d.toLowerCase() === "indefinido") return { estado: "sin-plazo" };
  const pasado = d.length === 10 ? d < hoy : indiceMes(d) < indiceMes(hoy);
  if (pasado) return { estado: "vencido" };
  return { estado: "vigente", meses: indiceMes(d) - indiceMes(hoy) + 1 };
}

/** La celda del SALDO de una cuenta, con lo que su marca de verificación dice de él. */
function celdaDeSaldo(cuenta, campo) {
  if (!cuenta) return sinDato("cuenta-inexistente");
  if (!Number.isInteger(cuenta.saldo_centavos)) return sinDato("cuenta-sin-saldo");
  const periodo = campo?.verificado_en ? String(campo.verificado_en).slice(0, 7) : null;
  if (campo?.verificado) return conGlosa({ centavos: cuenta.saldo_centavos, estado: "medido", fuente: "estado-de-cuenta", periodo, vigente: true });
  // Hubo una marca de un documento y envejeció: el número es de su periodo, y la celda lo DICE.
  if (campo?.vencido && !campo?.solo_declarado) {
    return conGlosa({ centavos: cuenta.saldo_centavos, estado: "medido", fuente: "estado-de-cuenta", periodo, vigente: false, motivo: "saldo-de-cuenta-caducado" });
  }
  return declarado(cuenta.saldo_centavos, { fuente: "modelo", vigente: campo?.vencido ? false : null, motivo: campo?.vencido ? "saldo-de-cuenta-caducado" : null });
}

/**
 * El AVANCE de las metas que nombran cuenta: por cuenta, la cascada por `orden`. Devuelve un Map
 * etiqueta → Celda. Fail-closed: una cascada que no se puede ordenar, o con una meta sin objetivo
 * ANTES de otra, deja sin medida a las que quedan debajo — jamás les regala su parte.
 */
function avancesPorCuenta(metas, cuentas, verificaciones, hoy) {
  const porEtiqueta = new Map(cuentas.map((c) => [normalizarEtiqueta(c.etiqueta), c]));
  const campos = new Map(estadoDeEntidad("cuenta", cuentas, indexar(verificaciones), hoy)
    .map((e) => [normalizarEtiqueta(e.etiqueta), e.campos.find((c) => c.campo === "saldo") ?? null]));
  const grupos = new Map();
  for (const m of metas) {
    if (m.cuenta == null || String(m.cuenta).trim() === "") continue;
    const k = normalizarEtiqueta(m.cuenta);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(m);
  }
  const avance = new Map();
  for (const [k, grupo] of grupos) {
    const saldo = celdaDeSaldo(porEtiqueta.get(k), campos.get(k));
    for (const m of grupo.filter((x) => x.estado === "cerrada")) avance.set(m.etiqueta, sinDato("meta-cerrada"));
    const reparto = grupo.filter((x) => x.estado !== "cerrada");
    if (saldo.estado === "sin-dato") { for (const m of reparto) avance.set(m.etiqueta, saldo); continue; }
    if (reparto.length === 1) { avance.set(reparto[0].etiqueta, saldo); continue; }
    if (reparto.some((x) => !Number.isInteger(x.orden))) {
      for (const m of reparto) avance.set(m.etiqueta, sinDato("cascada-sin-orden"));
      continue;
    }
    const enOrden = [...reparto].sort((a, b) => a.orden - b.orden);
    const extra = { periodo: saldo.periodo, vigente: saldo.vigente, motivo: saldo.motivo };
    let resto = saldo.centavos;
    let hueco = false;
    enOrden.forEach((m, i) => {
      const t = targetDeMeta(m);
      if (hueco) { avance.set(m.etiqueta, sinDato("cascada-con-hueco-arriba")); return; }
      if (!t.ok) { hueco = true; avance.set(m.etiqueta, sinDato("meta-sin-objetivo")); return; }
      const toma = i === enOrden.length - 1 ? resto : Math.max(0, Math.min(resto, t.centavos));
      resto -= toma;
      avance.set(m.etiqueta, derivado(toma, SUPUESTO_CASCADA, extra));
    });
  }
  return avance;
}

/**
 * `progresoDeHorizonte` — una entrada por meta, en el orden en que llegan.
 *
 * @param p.metas           filas de `leerMetasModelo` (espacio de COLUMNA: `target_centavos`, `orden`,
 *                          `depende_de`, `estado`, `cuenta`, `deadline`).
 * @param p.cuentas         filas de `leerCuentas` (`etiqueta`, `saldo_centavos`).
 * @param p.verificaciones  filas de `leerVerificaciones` (la marca de `cuenta.saldo` decide medido/caducado).
 * @param p.filas           el ledger categorizado (para las metas SIN cuenta, vía `progresoDeMetas`).
 * @param p.hoy             `AAAA-MM-DD`. Obligatorio: este módulo no lee el reloj.
 * @returns {Array<{etiqueta, estado, orden, depende_de, plazo, medida, objetivo, avance, brecha,
 *           aportacion, meses_restantes, progreso_pct, n_movimientos, veredicto}>}
 */
export function progresoDeHorizonte({ metas = [], cuentas = [], verificaciones = [], filas = [], hoy } = {}) {
  if (!RE_FECHA.test(String(hoy ?? ""))) throw new Error("progresoDeHorizonte: hoy debe ser AAAA-MM-DD");
  const conCuenta = (m) => m.cuenta != null && String(m.cuenta).trim() !== "";
  const porCuenta = avancesPorCuenta(metas, cuentas, verificaciones, hoy);
  const porFlujos = new Map(progresoDeMetas(metas.filter((m) => !conCuenta(m)), filas).map((x) => [x.etiqueta, x]));

  // Primer paso: los números de cada meta (la dependencia necesita saber quién ya llegó).
  const base = metas.map((m) => {
    const t = targetDeMeta(m);
    const objetivo = t.ok ? declarado(t.centavos) : sinDato(t.motivo === "sin-target" ? "meta-sin-objetivo" : "objetivo-invalido");
    const flujo = porFlujos.get(m.etiqueta);
    const medida = conCuenta(m) ? "cuenta" : "flujos";
    let avance;
    if (medida === "cuenta") avance = porCuenta.get(m.etiqueta);
    else avance = t.ok ? derivado(flujo.acumulado_centavos, SUPUESTO_FLUJOS) : sinDato("meta-sin-objetivo");
    // H3: sin objetivo, ni la cuenta acerca. El avance no se dice aunque el saldo exista.
    if (!t.ok) avance = sinDato("meta-sin-objetivo");
    const medible = t.ok && avance.estado !== "sin-dato";
    const brecha = medible ? derivado(Math.max(0, t.centavos - avance.centavos), SUPUESTO_BRECHA) : sinDato(t.ok ? "sin-avance-medido" : "meta-sin-objetivo");
    return {
      m, t, objetivo, avance, brecha, medida,
      alcanzada: medible && avance.centavos >= t.centavos,
      progreso_pct: medible ? pctDe(avance.centavos, t.centavos) : null,
      n_movimientos: medida === "flujos" ? flujo.n_movimientos : null,
    };
  });
  const alcanzadas = new Set(base.filter((b) => b.alcanzada).map((b) => normalizarEtiqueta(b.m.etiqueta)));

  return base.map(({ m, t, objetivo, avance, brecha, medida, alcanzada, progreso_pct, n_movimientos }) => {
    const plazo = plazoDeMeta(m.deadline, hoy);
    const dep = m.depende_de == null || String(m.depende_de).trim() === "" ? null : normalizarEtiqueta(m.depende_de);
    // `libre-de-deudas` no es una meta: jamás se coteja contra `alcanzadas` (ni contra una meta que
    // se llamara así). Sin el camino, la meta espera; `resolverLibreDeDeudas` es quien la suelta.
    const esperaDeuda = esLibreDeDeudas(m.depende_de);
    let veredicto;
    if (!t.ok) veredicto = "sin-objetivo";
    else if (avance.estado === "sin-dato") veredicto = avance.motivo === "meta-cerrada" ? "no-activa" : "sin-medida";
    else if (alcanzada) veredicto = "alcanzada";
    else if (m.estado !== "activa") veredicto = "no-activa";
    else if (plazo.estado === "vencido") veredicto = "vencida";
    else if (esperaDeuda || (dep != null && !alcanzadas.has(dep))) veredicto = "en-espera";
    else if (plazo.estado === "sin-plazo") veredicto = "sin-plazo";
    else veredicto = "pide-aporte";

    const MOTIVO_SIN_APORTE = {
      "sin-objetivo": "meta-sin-objetivo", "sin-medida": "sin-avance-medido", "alcanzada": "ya-alcanzada",
      "no-activa": "meta-no-activa", "vencida": "plazo-vencido", "en-espera": esperaDeuda ? "espera-libre-de-deudas" : "en-espera", "sin-plazo": "sin-plazo",
    };
    const aportacion = veredicto === "pide-aporte" ? aporteDe(brecha, plazo) : sinDato(MOTIVO_SIN_APORTE[veredicto]);
    return {
      etiqueta: m.etiqueta,
      estado: m.estado ?? null,
      orden: Number.isInteger(m.orden) ? m.orden : null,
      depende_de: m.depende_de ?? null,
      plazo: m.deadline ?? null,
      medida,
      cuenta: medida === "cuenta" ? m.cuenta : null,
      objetivo, avance, brecha, aportacion,
      meses_restantes: plazo.estado === "vigente" ? plazo.meses : null,
      progreso_pct,
      n_movimientos,
      veredicto,
    };
  });
}

/**
 * `resolverLibreDeDeudas` — la dependencia `libre-de-deudas` resuelta contra EL CAMINO de un nivel
 * (M5; D7 = a, GO del capitán 2026-10-08; enmienda de `§horizontes-H2`). No recalcula el plan: lee
 * del camino que ya trae el modelo el mes libre (`libre_en` del orden recomendado) y lo que va a
 * deuda cada mes (`a_deuda`), del nivel que se MIRA. Cambiar de nivel cambia las dos cosas, y con
 * ellas la fecha.
 *
 * QUIÉN ESPERA. Una meta `activa` y no alcanzada que depende de `libre-de-deudas`, o de otra meta
 * activa no alcanzada que la espera (en cadena). Las demás salen con `tras_deuda: null`.
 *
 * QUÉ DICE, por meta que espera (`tras_deuda`):
 *  - `inicio`: el mes en que su dependencia se cumple. Para la que espera directo, el `libre_en`
 *    del nivel; para la que espera a otra de la cadena, la fecha estimada de ésa.
 *  - `fecha_estimada`: el mes en que la cubre el ABONO QUE SE LIBERA, en CASCADA por `orden`: desde
 *    el mes siguiente al mes libre, lo que iba a deuda pasa entero a la primera; cuando la cubre, lo
 *    que sobra sigue con la siguiente (`SUPUESTO_TRAS_DEUDA`). Es una estimación con su supuesto, no
 *    un plazo: no cambia el veredicto ni pide aporte.
 *  - `despues_del_plazo`: si esa fecha cae después del plazo declarado (null sin plazo).
 *
 * FAIL-CLOSED, cada hueco con su motivo (jamás una fecha inventada): sin camino
 * (`libre-de-deudas-sin-camino`), una meta que se llama como el valor reservado
 * (`libre-de-deudas-ambiguo`), deuda sin mes libre (`sin-mes-libre`), sin abono (`sin-abono-liberado`),
 * varias sin `orden` (`cola-sin-orden`), una que va antes que la meta de la que depende
 * (`cola-contra-dependencia`), y una sin brecha medida deja sin fecha a las de abajo
 * (`cola-con-hueco-arriba`).
 *
 * EL VEREDICTO sólo cambia en un caso: la deuda YA no está (no hay deuda, o el mes libre ya pasó).
 * Entonces la dependencia se cumplió y la meta que esperaba directo se juzga como cualquier otra
 * (`pide-aporte` con su plazo, `sin-plazo` sin él), con la MISMA regla de aportación de M2.
 *
 * @param lista  la salida de `progresoDeHorizonte`.
 * @param p.hoy     `AAAA-MM-DD`.
 * @param p.camino  `{nivel, hay_deuda, libre_en, motivo, abono: Celda}` del nivel que se mira; null =
 *                  esta superficie no miró el camino.
 */
export function resolverLibreDeDeudas(lista, { hoy, camino = null } = {}) {
  if (!RE_FECHA.test(String(hoy ?? ""))) throw new Error("resolverLibreDeDeudas: hoy debe ser AAAA-MM-DD");
  const mesHoy = hoy.slice(0, 7);
  const k = (etq) => normalizarEtiqueta(etq);
  const porEtq = new Map(lista.map((x) => [k(x.etiqueta), x]));
  const vivas = (x) => x.estado === "activa" && x.veredicto !== "alcanzada";
  const espera = (x, vistos = new Set([k(x.etiqueta)])) => {
    if (esLibreDeDeudas(x.depende_de)) return true;
    if (x.depende_de == null || String(x.depende_de).trim() === "") return false;
    const p = porEtq.get(k(x.depende_de));
    if (!p || vistos.has(k(p.etiqueta)) || !vivas(p)) return false;
    vistos.add(k(p.etiqueta));
    return espera(p, vistos);
  };
  const miembros = lista.filter((x) => vivas(x) && espera(x));
  if (!miembros.length) return lista.map((x) => ({ ...x, tras_deuda: null }));

  const directa = (x) => esLibreDeDeudas(x.depende_de);
  const tras = new Map();
  const base = { nivel: camino?.nivel ?? null, abono: camino?.abono ?? null, ya_libre: false, supuesto: SUPUESTO_TRAS_DEUDA };
  const marca = (x, motivo, extra = {}) => tras.set(x.etiqueta, {
    ...base, inicio: null, fecha_estimada: null, despues_del_plazo: null, ...extra, motivo, glosa: MOTIVOS_DE_HORIZONTE[motivo],
  });
  const todas = (motivo, extra = {}) => { for (const x of miembros) marca(x, motivo, extra); };

  let ya = false;
  if (camino == null) todas("libre-de-deudas-sin-camino");
  else if (lista.some((x) => esLibreDeDeudas(x.etiqueta))) todas("libre-de-deudas-ambiguo");
  else {
    const libreEn = RE_MES.test(String(camino.libre_en ?? "")) ? camino.libre_en : null;
    ya = !camino.hay_deuda || (libreEn != null && libreEn < mesHoy);
    base.ya_libre = ya;
    if (!ya && libreEn == null) todas("sin-mes-libre", { motivo_del_plan: camino.motivo ?? null });
    else {
      const inicioRaiz = libreEn;
      // El primer mes del abono liberado: el SIGUIENTE al mes libre (en ése el abono todavía termina
      // la deuda). Sin deuda, o con el mes libre ya pasado, es éste.
      const primero = ya ? mesHoy : moverMes(libreEn, 1);
      const abono = camino.abono?.centavos;
      const enOrden = [...miembros].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
      if (!Number.isInteger(abono) || abono <= 0) {
        for (const x of miembros) marca(x, "sin-abono-liberado", { inicio: directa(x) ? inicioRaiz : null });
      } else if (miembros.length > 1 && miembros.some((x) => !Number.isInteger(x.orden))) {
        for (const x of miembros) marca(x, "cola-sin-orden", { inicio: directa(x) ? inicioRaiz : null });
      } else {
        const fechaDe = new Map();
        let acum = 0;
        let hueco = false;
        for (const x of enOrden) {
          const padre = directa(x) ? null : k(x.depende_de);
          const inicio = padre == null ? inicioRaiz : (fechaDe.get(padre) ?? null);
          if (hueco) { marca(x, "cola-con-hueco-arriba", { inicio }); continue; }
          if (padre != null && !fechaDe.has(padre)) { hueco = true; marca(x, "cola-contra-dependencia"); continue; }
          if (!Number.isInteger(x.brecha?.centavos)) {
            hueco = true;
            marca(x, x.objetivo?.estado === "sin-dato" ? "meta-sin-objetivo" : "sin-avance-medido", { inicio });
            continue;
          }
          acum += x.brecha.centavos;
          const fecha = moverMes(primero, Math.max(1, Math.ceil(acum / abono)) - 1);
          fechaDe.set(k(x.etiqueta), fecha);
          const pl = plazoDeMeta(x.plazo, hoy);
          const mesPlazo = pl.estado === "sin-plazo" ? null : String(x.plazo).trim().slice(0, 7);
          tras.set(x.etiqueta, {
            ...base, inicio, fecha_estimada: fecha, despues_del_plazo: mesPlazo == null ? null : fecha > mesPlazo, motivo: null, glosa: null,
          });
        }
      }
    }
  }

  return lista.map((x) => {
    const t = tras.get(x.etiqueta) ?? null;
    if (!(ya && t && directa(x) && x.veredicto === "en-espera")) return { ...x, tras_deuda: t };
    // La deuda ya no está: la dependencia se cumplió y la meta se juzga como cualquier otra.
    const pl = plazoDeMeta(x.plazo, hoy);
    return pl.estado === "vigente"
      ? { ...x, tras_deuda: t, veredicto: "pide-aporte", aportacion: aporteDe(x.brecha, pl) }
      : { ...x, tras_deuda: t, veredicto: "sin-plazo", aportacion: sinDato("sin-plazo") };
  });
}
