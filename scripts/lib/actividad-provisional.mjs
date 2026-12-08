// actividad-provisional — adaptación y composición PURAS del export intra-mes (PR-5).
//
// Reusa el MISMO adaptador `tarjeta-actividad` que ya alimenta `oraculo-csv`: fecha, descripción
// y convención de signo no se reinterpretan acá. La columna Cuenta se usa SÓLO para validar contra
// la allowlist local y para ATAR cada fila a su tarjeta; luego se descarta y nunca llega al ledger
// ni a la salida.
//
// Decisión del capitán 2026-10-07 («sí a las dos recomendadas»):
//   · VENTANA POR CORTE: lo provisional cuenta desde el ÚLTIMO CORTE ingerido de esa tarjeta hasta
//     hoy, sin importar el mes calendario. Lo que el estado ya cubre (fecha ≤ corte) no entra.
//   · UNA FILA, UNA TARJETA: un export con varias tarjetas se separa por la columna Cuenta. Qué
//     carpeta es cada tarjeta lo decide el mapa manual si existe y, si no, lo DERIVA el sistema de
//     lo que ya tiene (`atarCuentas`, terminaciones.mjs). Una cuenta que no se puede atar, o una
//     fila que no trae su tarjeta, niegan la foto entera. No se adivina.

import { parseCsv } from "./csv-parse.mjs";
import { adaptar, normalizarClave } from "./ingesta-adaptador.mjs";
import { atarCuentas } from "./terminaciones.mjs";

const RE_DIA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * LA regla de lo cubierto: una fila provisional con fecha ≤ el corte de su tarjeta ya está en el
 * estado ingerido. La consultan la preparación (qué entra a la foto) y el ledger (qué se escribe);
 * el trigger de la migración 0035 dice lo mismo en SQL al ingerir el estado.
 */
export function cubiertaPorCorte(fecha, corte) {
  return corte != null && String(fecha) <= String(corte);
}

/**
 * La ventana de una tarjeta: (despues_de, hasta]. Con corte ingerido, desde el día siguiente al
 * corte; sin ninguno, desde el primer día del mes en curso (lo de siempre). `${mes}-00` es una cota
 * EXCLUSIVA que ordena antes de cualquier día del mes.
 */
export function ventanaProvisional({ hoy, corte = null }) {
  return corte != null
    ? { despues_de: String(corte), hasta: hoy, via: "corte" }
    : { despues_de: `${String(hoy).slice(0, 7)}-00`, hasta: hoy, via: "mes-en-curso" };
}

function enVentana(fecha, v) {
  return fecha > v.despues_de && fecha <= v.hasta;
}

/**
 * Convierte el CSV a las filas canónicas de la VENTANA de cada tarjeta, cada una con su
 * `institucion`. Fail-closed: una cuenta ajena, una fila omitida, una fila sin tarjeta o una cuenta
 * que no se pudo ATAR a una carpeta niegan la foto completa; un acumulado parcial con cara de dato
 * reciente es peor que declarar que todavía no se pudo medir.
 *
 * QUÉ CARPETA ES CADA CUENTA (pedido del capitán 2026-10-07: «que el sistema lea esos datos y tome
 * la decisión»), por cuenta y en este orden:
 *   1. el MAPA manual de la allowlist (`institucionDe`), si existe: GANA sobre todo lo derivado;
 *   2. lo DERIVADO por `atarCuentas` (terminaciones que imprimen los estados de cada carpeta y, si
 *      no, el historial del export contra los movimientos ingeridos);
 *   3. `institucion` (`--institucion`), sólo con una allowlist de UNA tarjeta, sin mapa, y si nada
 *      más la ató: si lo derivado dice otra carpeta, se contradicen y la cuenta queda sin atar.
 * Una cuenta que casa con dos carpetas, con ninguna, o con fuentes en conflicto NO se adivina.
 *
 * @param {string} texto  el CSV del export.
 * @param {{hoy:string, allowlist?:string[]|null, institucionDe?:Object<string,string>|null,
 *          institucion?:string|null, cortes?:Object<string,string|null>,
 *          evidencia?:{terminaciones?:Array, movimientos?:Array}}} opts
 *   `allowlist` null = sin allowlist: no hay lista que admita, así que TODA cuenta tiene que atarse
 *   por evidencia. `cortes` es el último corte ingerido de cada carpeta (`cortesProvisionales`).
 *   `evidencia` es lo que el libro sabe (`leerTerminaciones`, `movimientosParaAtarCuentas`).
 */
export function prepararActividadProvisional(texto, {
  hoy, allowlist = [], institucionDe = null, institucion = null, cortes = {}, evidencia = {}, conservarObservaciones = false,
} = {}) {
  if (!RE_DIA.test(String(hoy ?? ""))) return { ok: false, motivo: "hoy-invalido" };
  const norm = adaptar(texto, "tarjeta-actividad");
  if (!norm.ok) return { ok: false, motivo: "csv-invalido", errores: norm.errores, meta: norm.meta };
  if (norm.omitidas.length) return { ok: false, motivo: "csv-con-filas-omitidas", omitidas: norm.omitidas.length, meta: norm.meta };

  const registros = parseCsv(texto);
  const header = (registros[0] ?? []).map(normalizarClave);
  const iFecha = header.indexOf("fecha");
  const iCuenta = header.indexOf("cuenta");
  // Sin la columna no hay con qué validar ni con qué atar una fila a su tarjeta.
  if (iFecha < 0 || iCuenta < 0) return { ok: false, motivo: "csv-sin-fecha-o-cuenta" };
  const datos = registros.slice(1).filter((r) => r.some((x) => String(x).trim() !== ""));
  // `adaptar` ok y sin omitidas ⇒ un registro de datos por fila, en el mismo orden.
  if (datos.length !== norm.filas.length) return { ok: false, motivo: "csv-desalineado" };

  const permitidas = allowlist == null ? null : new Set(allowlist);
  const conMapa = institucionDe != null;
  const unica = permitidas?.size === 1 ? [...permitidas][0] : null;

  const cuentas = new Set();
  const desconocidas = new Set();
  let sinTarjeta = 0;
  const leidas = [];
  datos.forEach((r, i) => {
    let cuenta = String(r[iCuenta] ?? "").trim();
    if (!cuenta) {
      // Una fila sin su tarjeta sólo se ata si no hay más que una tarjeta posible.
      if (unica == null) { sinTarjeta += 1; return; }
      cuenta = unica;
    }
    cuentas.add(cuenta);
    if (permitidas && !permitidas.has(cuenta)) { desconocidas.add(cuenta); return; }
    leidas.push({ cuenta, fila: norm.filas[i] });
  });
  if (sinTarjeta > 0) return { ok: false, motivo: "fila-sin-tarjeta", filas_sin_tarjeta: sinTarjeta };
  if (desconocidas.size > 0 || cuentas.size === 0) {
    return {
      ok: false,
      motivo: desconocidas.size > 0 ? "cuentas-desconocidas" : "csv-sin-cuentas",
      cuentas_en_archivo: cuentas.size,
      cuentas_desconocidas: desconocidas.size,
    };
  }

  // Cada cuenta, a su carpeta. Las cuentas viven sólo en este Map; lo que sale es carpeta + vía.
  const derivadas = atarCuentas({
    cuentas: [...cuentas],
    terminaciones: evidencia.terminaciones ?? [],
    movimientos: evidencia.movimientos ?? [],
    historialCsv: leidas.map((l) => ({ cuenta: l.cuenta, fecha: l.fila.fecha, monto_centavos: l.fila.monto_centavos })),
  });
  const atadura = new Map();
  for (const cuenta of cuentas) {
    // El mapa manual GANA, cuenta por cuenta: lo que el capitán escribió no se re-discute.
    if (conMapa && institucionDe[cuenta]) { atadura.set(cuenta, { carpeta: institucionDe[cuenta], via: "mapa", rol: null }); continue; }
    const d = derivadas.get(cuenta);
    // `--institucion` sólo con una allowlist de UNA tarjeta (la regla de siempre): si la allowlist
    // conoce más, la línea de comandos no dice cuál es cuál.
    if (!conMapa && institucion && unica != null) {
      if (d.carpeta && d.carpeta !== institucion) { atadura.set(cuenta, { carpeta: null, motivo: "fuentes-en-conflicto" }); continue; }
      if (!d.carpeta && d.motivo === "sin-evidencia") { atadura.set(cuenta, { carpeta: institucion, via: "institucion", rol: null }); continue; }
    }
    atadura.set(cuenta, d);
  }
  const sinAtar = [...atadura.values()].filter((a) => !a.carpeta);
  if (sinAtar.length > 0) {
    const n = (m) => sinAtar.filter((a) => a.motivo === m).length;
    return {
      ok: false,
      motivo: "cuentas-sin-atar",
      cuentas_en_archivo: cuentas.size,
      cuentas_sin_atar: sinAtar.length,
      ambiguas: n("ambigua"),
      sin_evidencia: n("sin-evidencia"),
      fuentes_en_conflicto: n("fuentes-en-conflicto"),
    };
  }
  const atadas = leidas.map((l) => ({ fila: l.fila, institucion: atadura.get(l.cuenta).carpeta }));

  const ventanas = new Map();
  const ventanaDe = (inst) => {
    if (!ventanas.has(inst)) ventanas.set(inst, ventanaProvisional({ hoy, corte: cortes?.[inst] ?? null }));
    return ventanas.get(inst);
  };
  const filas = [];
  const porInstitucion = new Map();
  let cubiertas = 0;
  for (const a of atadas) {
    const v = ventanaDe(a.institucion);
    if (!conservarObservaciones && cubiertaPorCorte(a.fila.fecha, cortes?.[a.institucion] ?? null)) cubiertas += 1;
    if (conservarObservaciones ? a.fila.fecha > hoy : !enVentana(a.fila.fecha, v)) continue;
    filas.push({ ...a.fila, institucion: a.institucion });
    const p = porInstitucion.get(a.institucion) ?? { institucion: a.institucion, filas: 0, via: conservarObservaciones ? 'observaciones' : v.via };
    p.filas += 1;
    porInstitucion.set(a.institucion, p);
  }
  if (!filas.length) return { ok: false, motivo: "ventana-sin-filas", cubiertas_por_corte: cubiertas };
  return {
    ok: true,
    filas,
    meta: {
      registros: norm.meta.registros,
      filas_ventana: filas.length,
      cubiertas_por_corte: cubiertas,
      cuentas_en_archivo: cuentas.size,
      // Sin la cuenta: carpeta, vía y rol de cada tarjeta atada, para `resumenDeAtaduras`.
      ataduras: [...atadura.values()].map(({ carpeta, via, rol }) => ({ carpeta, via, rol: rol ?? null })),
      por_institucion: [...porInstitucion.values()].sort((a, b) => a.institucion.localeCompare(b.institucion)),
    },
  };
}

/**
 * Agrega las filas provisionales a una lectura del ledger SÓLO en memoria. Conserva las
 * convenciones del ledger y marca cada base provisional para que el agregado pueda declarar su
 * procedencia. `categorizarLedger` recibe la misma forma de siempre.
 */
export function combinarLedgerConActividad(ledger, actividad) {
  if (!actividad?.n) return ledger;
  return {
    ...ledger,
    texto: [...ledger.texto, ...actividad.texto],
    movimientos: [...ledger.movimientos, ...actividad.movimientos],
    base: [...ledger.base, ...actividad.base],
    convenciones: ledger.convenciones,
  };
}
