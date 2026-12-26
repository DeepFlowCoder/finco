// pago-hecho — «ya lo pagué» (SPEC-finanzas§pago-hecho): la marca, su efecto y su confirmación.
//
// UNA LIB PURA PARA LAS TRES PREGUNTAS, y ninguna superficie las contesta por su cuenta:
//   1. ¿qué ESTADO tiene cada marca? (`evaluarPagosHechos`, §pago-hecho-3) — se DERIVA cada vez
//      contra la evidencia que el ledger tenga hoy: los estados de cuenta vigentes de la carpeta de
//      esa tarjeta y su actividad provisional. Nada de esto se guarda.
//   2. ¿a qué cifra se le RESTA? (`efectoSobreCifra`, §pago-hecho-2) — la REGLA DE LA RESTA: una
//      cifra recibe el pago sólo si todavía no lo trae, y cada cifra lo sabe por su fecha de
//      referencia. Es la regla que impide contar un pago dos veces.
//   3. ¿qué sale de lo disponible del mes y del corte pendiente? (`efectosDePagos`) — los dos mapas
//      que recibe `planDeCortes` (cortes-de-pago.mjs), donde la resta VIVE UNA VEZ: así
//      `calendario-pagos --cortes` y el `ModeloPagos` siguen dando el MISMO `cabe`.
// EL TRASPASO (recibo 0402, §pago-hecho-6): una tarjeta liquidada con el dinero de un préstamo NUEVO
// (un refinanciamiento) es una marca más, con `traspaso_de` = ese préstamo. Se casa y se resta igual
// —el estado de cuenta trae el abono y la regla de la resta impide contarlo dos veces—, pero NO sale de
// lo disponible: no es gasto ni salió de la caja del mes. La deuda no desaparece: se mudó al préstamo,
// que el modelo ya cuenta. Un traspaso cuyo préstamo no está vivo no mueve nada (bajaría una deuda sin
// subir la otra: el lado que tranquiliza).
// Más la aritmética de D-P3 (b) — el saldo de un préstamo tras un pago, menos UN mes de interés — y
// el monto que el modelo ya prevé para un tipo de pago (`montoDelModelo`, para no reteclearlo).
//
// LO QUE NO DECIDE: no paga, no programa, no reparte un pago entre dos deudas, y la CATEGORÍA del
// movimiento candidato NO participa (es una opinión derivada, no evidencia).
//
// PURO: ni `node:fs`, ni `ledger.mjs`, ni reloj; `hoy` entra como argumento. Por eso `deltaSaldo`
// (aserciones.mjs, que importa el ledger) no se importa: la convención de una TARJETA es `deuda`,
// y en `deuda` un movimiento con monto POSITIVO es el que BAJA lo que se debe (Δ = −Σ). Ése es el
// único sentido que se lee acá.
//
// PRIVACIDAD: las evaluaciones llevan `centavos` (la marca es del capitán, viaja a su pantalla).
// Lo que una superficie imprime fuera de `/dev/tty` o de la app es estado, etiqueta, fechas y
// conteos (`resumenDeMarcas`): jamás el monto ni la descripción de un movimiento candidato.

import { proximoDiaDelMes, diasEntre, tasaNumerica } from "./tarjetas.mjs";
import { claveDeInstitucion, diaDePago } from "./cortes-de-pago.mjs";
import { TOLERANCIA_DIAS_DUP } from "./dedup-estados.mjs";
import { normalizarEtiqueta } from "./identidad-entidad.mjs";

/**
 * LA VENTANA de casado, en días a cada lado de la fecha del pago: la MISMA constante que mide cuánto
 * se separan la fecha de OPERACIÓN y la de APLICACIÓN del mismo movimiento (§B2-DESFASE). Una
 * ventana propia sería la segunda definición de «dos bases de fecha».
 */
export const VENTANA_DIAS = TOLERANCIA_DIAS_DUP;

export const ENTIDADES_DE_PAGO = Object.freeze(["tarjeta", "prestamo", "gasto_fijo"]);
export const TIPOS_DE_PAGO = Object.freeze(["minimo", "pngi", "previsto", "otro"]);
/** Qué tipos admite cada entidad: el MISMO CHECK de la migración 0037 (un test los cruza). */
export const TIPOS_POR_ENTIDAD = Object.freeze({
  tarjeta: Object.freeze(["minimo", "pngi", "otro"]),
  prestamo: Object.freeze(["previsto", "otro"]),
  gasto_fijo: Object.freeze(["previsto", "otro"]),
});
export const MOTIVOS_DE_RETIRO = Object.freeze(["error-de-captura", "duplicado", "no-se-hizo"]);

/** El vocabulario CERRADO de los estados de una marca (§pago-hecho-3). */
export const ESTADOS_DE_PAGO_HECHO = Object.freeze([
  "declarado", "confirmado", "monto-distinto", "no-encontrado", "ambiguo", "sin-carril", "retirado",
]);
/** Los estados que son una PREGUNTA para el capitán: salen nombrados, jamás se esconden. */
export const ALERTAS_DE_PAGO_HECHO = Object.freeze(["monto-distinto", "no-encontrado", "ambiguo"]);
/** Los estados en que MANDA EL DOCUMENTO y la marca no mueve ninguna cifra. */
const NIEGAN = new Set(["monto-distinto", "no-encontrado", "retirado"]);

/** Qué dice cada estado, con las palabras de la letra. */
export const GLOSA_DE_ESTADO = Object.freeze({
  declarado: "lo marcaste; ningún documento lo ha visto todavía: cuenta como tu palabra (declarado)",
  confirmado: "un documento trae un movimiento de ese monto exacto en la ventana de la fecha",
  "monto-distinto": "el estado de cuenta cubre esa fecha y trae un pago en la ventana, pero de OTRO monto: manda el documento; retira la marca y vuelve a marcar el monto real",
  "no-encontrado": "el estado de cuenta cubre esa fecha y no trae ningún pago en la ventana: o la fecha está mal o el pago no salió",
  ambiguo: "hay más de un movimiento que casa al centavo, o el mismo movimiento casa con dos marcas: no se elige ninguno",
  "sin-carril": "ningún documento de esta deuda entra hoy: la marca queda como tu palabra",
  retirado: "la retiraste: se conserva como historia y no mueve ninguna cifra",
});

/** Los motivos que nacen acá (celdas y marcas), con su glosa. Las superficies los COMPONEN. */
export const MOTIVOS_DE_PAGO_HECHO = Object.freeze({
  "sin-documento-del-acreedor": "ningún documento del acreedor de esta deuda entra hoy (el débito está fuera): nadie puede confirmar el pago",
  "entidad-desconocida": "la marca nombra una deuda que el modelo ya no tiene",
  "dos-candidatos": "dos o más movimientos casan al centavo en la ventana: no se elige uno",
  "candidato-disputado": "el movimiento que casa también casa con otra marca: no se le da a ninguna",
  "cifra-sin-fecha": "esta cifra no tiene fecha de referencia (ni marca de verificación ni estado): no se puede saber si ya trae el pago, así que la marca no la mueve",
  "ya-incluido": "esta cifra es posterior al pago: ya lo trae, y restarlo otra vez sería contarlo dos veces",
  "tasa-no-medida": "el préstamo no tiene tasa: no se separa interés de capital, así que el saldo no baja por el pago",
  "por-traspaso": "la pagó el préstamo nuevo (refinanciamiento): baja la deuda de la tarjeta y NO sale de lo disponible; esa deuda ya la cuenta el préstamo",
  "traspaso-sin-prestamo": "el préstamo que la liquidó ya no está vivo en el modelo: la marca no baja la tarjeta (bajaría una deuda sin subir la otra)",
  "pago-a-capital": "el saldo baja por lo pagado menos UN mes de interés (tasa anual ÷ 12, simple, sobre el saldo): una estimación, no un estado del acreedor",
  retirado: GLOSA_DE_ESTADO.retirado,
  "monto-distinto": GLOSA_DE_ESTADO["monto-distinto"],
  "no-encontrado": GLOSA_DE_ESTADO["no-encontrado"],
});

/** El arreglo CONCRETO de cada rechazo al marcar (leak-safe: banderas y vocabulario, jamás un monto). */
export const GLOSA_DE_ERROR_DE_PAGO = Object.freeze({
  "entidad-invalida": `--entidad acepta: ${ENTIDADES_DE_PAGO.join(" | ")}.`,
  "etiqueta-requerida": "--etiqueta <la de la deuda>: una marca es de UNA deuda.",
  "tipo-invalido": `--tipo acepta: ${TIPOS_DE_PAGO.join(" | ")}.`,
  "tipo-no-aplica": "minimo y pngi son de una tarjeta; previsto es de un préstamo o de un gasto fijo.",
  "monto-invalido": "el monto llega por STDIN, en pesos y mayor que cero (ej. 1234.50).",
  "fecha-requerida": "--fecha AAAA-MM-DD: el día en que pagaste.",
  "fecha-invalida": "--fecha es AAAA-MM-DD.",
  "fecha-futura": "un pago es un HECHO: no se marca con fecha posterior a hoy (programar pagos está fuera, §1).",
  "traspaso-no-aplica": "--traspaso-de liquida una TARJETA con el tipo otro: el mínimo y «para no generar intereses» son pagos de caja.",
  "traspaso-sin-prestamo": "--traspaso-de nombra un préstamo VIVO del modelo: dalo de alta antes (set-prestamo) y vuelve a marcar.",
  "motivo-invalido": `--motivo acepta: ${MOTIVOS_DE_RETIRO.join(" | ")}.`,
});

const RE_FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * Juzga una marca ANTES de escribirla (la forma; que la deuda exista lo juzga el CLI contra el
 * modelo). Devuelve la lista de errores (kebab) — vacía ⇒ ok.
 */
export function erroresDePagoHecho(m = {}, { hoy = null } = {}) {
  const e = [];
  if (!ENTIDADES_DE_PAGO.includes(m.entidad)) e.push("entidad-invalida");
  if (m.etiqueta == null || String(m.etiqueta).trim() === "") e.push("etiqueta-requerida");
  if (!TIPOS_DE_PAGO.includes(m.tipo)) e.push("tipo-invalido");
  else if (ENTIDADES_DE_PAGO.includes(m.entidad) && !TIPOS_POR_ENTIDAD[m.entidad].includes(m.tipo)) e.push("tipo-no-aplica");
  if (!Number.isInteger(m.centavos) || m.centavos <= 0) e.push("monto-invalido");
  if (m.fecha == null || m.fecha === "") e.push("fecha-requerida");
  else if (!RE_FECHA.test(String(m.fecha))) e.push("fecha-invalida");
  else if (hoy && String(m.fecha) > hoy) e.push("fecha-futura");
  if (m.traspaso_de != null && (String(m.traspaso_de).trim() === "" || m.entidad !== "tarjeta" || m.tipo !== "otro")) e.push("traspaso-no-aplica");
  return e;
}

/** ¿Un movimiento BAJA la deuda de una tarjeta? Convención `deuda`: monto positivo (Δ = −Σ). */
const bajaLaDeuda = (mov) => Number.isInteger(mov?.monto_centavos) && mov.monto_centavos > 0;
const enVentana = (fechaPago, fechaMov) => RE_FECHA.test(String(fechaMov ?? "")) && Math.abs(diasEntre(fechaPago, fechaMov)) <= VENTANA_DIAS;

/**
 * El CARRIL de una tarjeta: la carpeta que declara (`tarjeta.institucion`), si es la ÚNICA tarjeta
 * que la declara — la misma regla fail-closed de `unionTarjetasAserciones`: una carpeta de dos
 * tarjetas no es de ninguna.
 */
function carrilesDeTarjetas(tarjetas = []) {
  const n = new Map();
  for (const t of tarjetas) {
    const k = claveDeInstitucion(t?.institucion);
    if (k) n.set(k, (n.get(k) ?? 0) + 1);
  }
  const out = new Map();
  for (const t of tarjetas) {
    const k = claveDeInstitucion(t?.institucion);
    out.set(normalizarEtiqueta(t.etiqueta), !k ? { ok: false, motivo: "sin-institucion", clave: null }
      : n.get(k) > 1 ? { ok: false, motivo: "institucion-ambigua", clave: k }
        : { ok: true, motivo: null, clave: k });
  }
  return out;
}

/**
 * A QUÉ «por pagar» pertenece una marca (§pago-hecho-2, UNA definición):
 *   · con DÍA DE PAGO → al PRIMER vencimiento con fecha ≥ la del pago (`proximoDiaDelMes`, la MISMA
 *                definición de «cuándo cae ese día» que usan `cicloDeTarjeta` y `planDeCortes`), y
 *                al MES de ese vencimiento. El día es `tarjeta.pago` o, desde D4 (migración 0040),
 *                `prestamo.dia_pago` / `gasto_fijo.dia_pago`: con día, pasan a la regla de la tarjeta.
 *   · sin día → al MES de la fecha del pago, dicho.
 *
 * @param {object} marca
 * @param {object|null} deuda  la fila del modelo de esa marca (tarjeta, préstamo o gasto fijo)
 */
export function atribucionDePago(marca, deuda = null) {
  const dia = diaDePago(marca.entidad === "tarjeta" ? deuda?.pago : deuda?.dia_pago);
  if (dia != null) {
    const v = proximoDiaDelMes(dia, marca.fecha);
    if (v) return { vencimiento: v, mes: v.slice(0, 7) };
  }
  return { vencimiento: null, mes: String(marca.fecha).slice(0, 7) };
}

const base = (m) => ({
  id: m.id ?? null,
  entidad: m.entidad,
  etiqueta: m.etiqueta,
  fecha: m.fecha,
  centavos: m.centavos,
  tipo: m.tipo,
  declarado_en: m.declarado_en ?? null,
  retirado_en: m.retirado_en ?? null,
  retiro_motivo: m.retiro_motivo ?? null,
  traspaso_de: m.traspaso_de ?? null,
});

function cerrar(ev, estado, { por = null, motivo = null, cubierta = null, carril = null } = {}) {
  const aplica = estado === "declarado" || estado === "sin-carril"
    || (estado === "confirmado" && por === "actividad-provisional")
    || (estado === "ambiguo" && por === "actividad-provisional");
  return {
    ...ev, estado, por, motivo, cubierta, carril,
    aplica,
    alerta: ALERTAS_DE_PAGO_HECHO.includes(estado),
    glosa: GLOSA_DE_ESTADO[estado],
    glosa_motivo: motivo == null ? null : MOTIVOS_DE_PAGO_HECHO[motivo] ?? null,
  };
}

/**
 * EL ESTADO DE CADA MARCA, derivado contra la evidencia (§pago-hecho-3). La regla de casado (D-P2):
 *   · ventana ±`VENTANA_DIAS` alrededor de la fecha del pago;
 *   · monto EXACTO al centavo — una tolerancia confirmaría un dedazo;
 *   · UNICIDAD MUTUA — un candidato que dos marcas reclaman no casa con ninguna, y una marca con dos
 *     candidatos no casa con ninguno: ninguno se elige;
 *   · el ESTADO DE CUENTA gana sobre la actividad: ésta sólo confirma lo que ningún estado cubre, y
 *     LO PROVISIONAL CONFIRMA, NUNCA DESMIENTE (su ausencia no es evidencia: la foto puede venir
 *     incompleta).
 * Un estado CUBRE la ventana cuando su corte —el último movimiento que el libro conoce de él, la
 * derivación de `ultimasFechasDeEstados`— es ≥ fecha + ventana: ahí, haya casado o no, manda él.
 *
 * @param {object} [p]
 * @param {Array} [p.marcas]      filas de `pago_hecho`
 * @param {Array} [p.tarjetas]    las VIVAS del modelo ({etiqueta, institucion, pago})
 * @param {object} [p.evidencia]  {estados:[{sha, institucion, periodo, corte, movimientos:[{id, fecha, monto_centavos}]}],
 *                              actividad:[{id, institucion, fecha, monto_centavos}]} — sólo estados VIGENTES
 * @param {Array|null} [p.prestamos]    para nombrar una marca huérfana
 * @param {Array|null} [p.gastosFijos]  para nombrar una marca huérfana
 * @returns {Array} una evaluación por marca, en el orden de entrada
 */
export function evaluarPagosHechos({ marcas = [], tarjetas = [], evidencia = {}, prestamos = null, gastosFijos = null } = {}) {
  const carriles = carrilesDeTarjetas(tarjetas);
  const tarjetaPor = new Map(tarjetas.map((t) => [normalizarEtiqueta(t.etiqueta), t]));
  // La etiqueta CANÓNICA del modelo (o null si la deuda ya no está): los mapas de efecto se cruzan
  // por la etiqueta del modelo, no por la ortografía con que se guardó la marca.
  const filaDe = (lista, e) => lista?.find((x) => normalizarEtiqueta(x.etiqueta) === normalizarEtiqueta(e)) ?? null;
  const canonica = (lista, e) => (lista == null ? e : filaDe(lista, e)?.etiqueta ?? null);
  const deudaDe = (m) => (m.entidad === "tarjeta" ? tarjetaPor.get(normalizarEtiqueta(m.etiqueta)) ?? null
    : filaDe(m.entidad === "prestamo" ? prestamos : m.entidad === "gasto_fijo" ? gastosFijos : null, m.etiqueta));
  const existe = {
    tarjeta: (e) => tarjetaPor.get(normalizarEtiqueta(e))?.etiqueta ?? null,
    prestamo: (e) => canonica(prestamos, e),
    gasto_fijo: (e) => canonica(gastosFijos, e),
  };
  const estadosPor = new Map();
  for (const e of evidencia.estados ?? []) {
    const k = claveDeInstitucion(e.institucion);
    if (!estadosPor.has(k)) estadosPor.set(k, []);
    estadosPor.get(k).push(e);
  }
  for (const lista of estadosPor.values()) lista.sort((a, b) => String(a.periodo).localeCompare(String(b.periodo)) || String(a.corte ?? "").localeCompare(String(b.corte ?? "")));
  const actividadPor = new Map();
  for (const a of evidencia.actividad ?? []) {
    const k = claveDeInstitucion(a.institucion);
    if (!actividadPor.has(k)) actividadPor.set(k, []);
    actividadPor.get(k).push(a);
  }

  const out = new Array(marcas.length);
  const pendientes = []; // índices de marcas de tarjeta con carril, para la unicidad mutua
  marcas.forEach((m, i) => {
    const ev = { ...base(m), ...atribucionDePago(m, deudaDe(m)) };
    // El préstamo del traspaso, por su etiqueta canónica; sin la lista de préstamos no se puede saber
    // si sigue vivo, y ante la duda el traspaso no mueve nada (fail-closed).
    if (ev.traspaso_de != null) {
      const de = prestamos == null ? null : filaDe(prestamos, ev.traspaso_de)?.etiqueta ?? null;
      ev.traspaso = de == null ? { de: ev.traspaso_de, ok: false, motivo: "traspaso-sin-prestamo" } : { de, ok: true, motivo: null };
      if (de != null) ev.traspaso_de = de;
    } else ev.traspaso = null;
    if (m.retirado_en != null) { out[i] = cerrar(ev, "retirado", { motivo: "retirado" }); return; }
    const etq = existe[m.entidad]?.(m.etiqueta) ?? null;
    if (etq == null) { out[i] = cerrar(ev, "sin-carril", { motivo: "entidad-desconocida" }); return; }
    ev.etiqueta = etq;
    if (m.entidad !== "tarjeta") {
      out[i] = cerrar(ev, "sin-carril", { motivo: "sin-documento-del-acreedor", carril: { ok: false, motivo: "sin-documento-del-acreedor" } });
      return;
    }
    const carril = carriles.get(normalizarEtiqueta(m.etiqueta));
    if (!carril.ok) { out[i] = cerrar(ev, "sin-carril", { motivo: carril.motivo, carril }); return; }
    const estados = estadosPor.get(carril.clave) ?? [];
    const candidatos = [];
    for (const e of estados) {
      for (const mov of e.movimientos ?? []) {
        if (!bajaLaDeuda(mov) || !enVentana(m.fecha, mov.fecha)) continue;
        candidatos.push({ id: `e:${e.sha}:${mov.id}`, estado: e, exacto: mov.monto_centavos === m.centavos });
      }
    }
    pendientes.push({ i, ev, carril, estados, candidatos });
  });

  // ── fase 1: los ESTADOS DE CUENTA, con unicidad mutua ──
  const reclamos = new Map();
  for (const p of pendientes) for (const c of p.candidatos) if (c.exacto) reclamos.set(c.id, (reclamos.get(c.id) ?? 0) + 1);
  const aLaActividad = [];
  for (const p of pendientes) {
    const { i, ev, carril, estados, candidatos } = p;
    const exactos = candidatos.filter((c) => c.exacto);
    const cub = (e) => ({ sha: e.sha, periodo: e.periodo, corte: e.corte ?? null });
    if (exactos.length === 1 && reclamos.get(exactos[0].id) === 1) {
      out[i] = cerrar(ev, "confirmado", { por: "estado-de-cuenta", cubierta: cub(exactos[0].estado), carril });
      continue;
    }
    if (exactos.length >= 1) {
      out[i] = cerrar(ev, "ambiguo", {
        por: "estado-de-cuenta", carril, motivo: exactos.length > 1 ? "dos-candidatos" : "candidato-disputado",
        cubierta: cub(exactos.map((c) => c.estado).sort((a, b) => String(a.periodo).localeCompare(String(b.periodo)))[0]),
      });
      continue;
    }
    const cubre = estados.find((e) => e.corte != null && RE_FECHA.test(String(e.corte)) && diasEntre(ev.fecha, e.corte) >= VENTANA_DIAS);
    if (cubre) {
      out[i] = cerrar(ev, candidatos.length ? "monto-distinto" : "no-encontrado", { por: "estado-de-cuenta", cubierta: cub(cubre), carril });
      continue;
    }
    const act = (actividadPor.get(carril.clave) ?? [])
      .filter((a) => bajaLaDeuda(a) && enVentana(ev.fecha, a.fecha) && a.monto_centavos === ev.centavos)
      .map((a) => ({ id: `a:${a.id}` }));
    aLaActividad.push({ i, ev, carril, act });
  }

  // ── fase 2: la ACTIVIDAD PROVISIONAL, sólo para lo que ningún estado resolvió. Confirma o calla. ──
  const reclamosA = new Map();
  for (const p of aLaActividad) for (const c of p.act) reclamosA.set(c.id, (reclamosA.get(c.id) ?? 0) + 1);
  for (const { i, ev, carril, act } of aLaActividad) {
    if (act.length === 1 && reclamosA.get(act[0].id) === 1) out[i] = cerrar(ev, "confirmado", { por: "actividad-provisional", carril });
    else if (act.length >= 1) out[i] = cerrar(ev, "ambiguo", { por: "actividad-provisional", carril, motivo: act.length > 1 ? "dos-candidatos" : "candidato-disputado" });
    else out[i] = cerrar(ev, "declarado", { carril });
  }
  return out;
}

/**
 * LA REFERENCIA DE UNA CIFRA DEL MODELO, desde su marca de verificación (`leerVerificaciones`):
 *   · marca con fuente `estado-de-cuenta` ⇒ viene de un DOCUMENTO del periodo de la marca (la marca
 *     automática de la ingesta se fecha con el documento, `observacionDeSaldoDesdeEstado`). Sin carril
 *     (carpeta ambigua, sin carpeta, o una deuda sin documentos) no se sabe de qué estado es;
 *   · marca con cualquier otra fuente ⇒ TECLEADA el día de la marca;
 *   · sin marca ⇒ `null`: la cifra no tiene fecha de referencia.
 */
export function referenciaDeCampo(verificaciones = [], { entidad, etiqueta, campo, carril = null }) {
  const k = normalizarEtiqueta(etiqueta);
  const v = verificaciones.find((x) => x.entidad === entidad && x.campo === campo && normalizarEtiqueta(x.etiqueta) === k);
  if (!v || !RE_FECHA.test(String(v.verificado_en ?? "").slice(0, 10))) return null;
  if (v.fuente === "estado-de-cuenta") {
    return { tipo: "documento", periodo: String(v.verificado_en).slice(0, 7), carril_ok: carril?.ok === true, carril_motivo: carril?.ok === true ? null : carril?.motivo ?? "sin-institucion" };
  }
  return { tipo: "tecleada", fecha: String(v.verificado_en).slice(0, 10) };
}

/**
 * LA REFERENCIA DE LA DEUDA DEL MODELO de cada marca, UNA definición para todas las superficies (el
 * `ModeloPagos`, `calendario-pagos --cortes`, el presupuesto): la de `tarjeta.saldo` con el carril
 * de esa tarjeta, la de `prestamo.monto` sin carril de documento, y ninguna para un gasto fijo.
 */
export function referenciaDeDeuda(verificaciones = []) {
  return (ev) => (ev.entidad === "tarjeta"
    ? referenciaDeCampo(verificaciones, { entidad: "tarjeta", etiqueta: ev.etiqueta, campo: "saldo", carril: ev.carril })
    : ev.entidad === "prestamo"
      ? referenciaDeCampo(verificaciones, { entidad: "prestamo", etiqueta: ev.etiqueta, campo: "monto", carril: { ok: false, motivo: "sin-documento-del-acreedor" } })
      : null);
}

/**
 * EVALUAR Y EFECTUAR en un acto, desde lo que una cáscara leyó del ledger: el estado de cada marca y
 * los dos mapas que recibe `planDeCortes`. Lo usan los CLI que no arman el `ModeloPagos` entero
 * (`calendario-pagos --cortes`, `presupuesto`), así que dicen lo MISMO que él.
 */
export function pagosHechosDesde({ marcas = [], tarjetas = [], prestamos = null, gastosFijos = null, evidencia = {}, verificaciones = [], origenPorMes = {}, mensualidadPorPrestamo = {}, hoy = null } = {}) {
  const evaluaciones = evaluarPagosHechos({ marcas, tarjetas, evidencia, prestamos, gastosFijos });
  return { evaluaciones, ...efectosDePagos({ evaluaciones, referenciaDeDeuda: referenciaDeDeuda(verificaciones), origenPorMes, mensualidadPorPrestamo, hoy }) };
}

/** La referencia de una cifra que sale de una ASERCIÓN (los tres números de la ficha). */
export const referenciaDeAsercion = (periodo) => ({ tipo: "documento", periodo, carril_ok: true, carril_motivo: null });

/**
 * LA REGLA DE LA RESTA (§pago-hecho-2), para UNA marca y UNA cifra. Devuelve `{efecto, motivo}`:
 *   · `resta`        — la cifra no trae el pago: se le resta;
 *   · `ya-incluido`  — la cifra ya lo trae (regla 1: un estado que lo casó o cubre la ventana es de
 *                      su periodo o anterior; regla 2: se tecleó el día del pago o después);
 *   · `no-aplica`    — manda el documento (`monto-distinto`, `no-encontrado`), la marca se retiró o
 *                      es un traspaso cuyo préstamo ya no está vivo (`traspaso-sin-prestamo`);
 *   · `sin-fecha`    — regla 3: la cifra no tiene fecha de referencia (`cifra-sin-fecha`);
 *   · `sin-carril`   — es de un documento pero no se sabe de cuál (carpeta ambigua o ausente).
 * Los dos últimos son los que activan el TODO O NADA de la regla 4.
 */
export function efectoSobreCifra(ev, ref) {
  if (NIEGAN.has(ev.estado)) return { efecto: "no-aplica", motivo: ev.estado };
  // §pago-hecho-6: un traspaso cuyo préstamo no está vivo no baja ninguna cifra (bajaría una deuda sin
  // subir la otra). Uno vivo sigue la regla de siempre.
  if (ev.traspaso != null && !ev.traspaso.ok) return { efecto: "no-aplica", motivo: ev.traspaso.motivo };
  if (ref == null) return { efecto: "sin-fecha", motivo: "cifra-sin-fecha" };
  if (ref.tipo === "documento") {
    if (!ref.carril_ok) return { efecto: "sin-carril", motivo: ref.carril_motivo ?? "sin-institucion" };
    const incluido = ev.cubierta != null && String(ev.cubierta.periodo) <= String(ref.periodo);
    return incluido ? { efecto: "ya-incluido", motivo: "ya-incluido" } : { efecto: "resta", motivo: null };
  }
  return String(ref.fecha) >= String(ev.fecha) ? { efecto: "ya-incluido", motivo: "ya-incluido" } : { efecto: "resta", motivo: null };
}

/**
 * LO QUE LA MARCA MUEVE EN EL VEREDICTO: el corte pendiente de cada tarjeta y lo que sale de lo
 * disponible de cada mes. Los dos mapas los consume `planDeCortes`, que es donde la resta VIVE UNA
 * VEZ. Reglas (§pago-hecho-2):
 *   · el CORTE pendiente de una tarjeta baja por las marcas cuyo efecto sobre la deuda del modelo es
 *     `resta` (si la cifra ya trae el pago, el corte que sale de ella ya es lo pendiente);
 *   · lo DISPONIBLE del mes baja por lo que SALIÓ ese mes: tarjetas y préstamos, NUNCA un gasto fijo
 *     (`disponible-mes` ya descontó fijos y vida). Un préstamo contra lo CALCULADO sólo resta lo que
 *     EXCEDE su mensualidad programada (`capacidadCalculada` ya la descontó);
 *   · un préstamo CON DÍA DE PAGO (D4) cuyo pago se atribuyó a un vencimiento que el plan de cortes
 *     LISTA (≥ `hoy`) pasa a la regla de la tarjeta: baja ESE vencimiento
 *     (`pagadoVencimientoPorPrestamo`) y sale ENTERO de lo disponible — su mensualidad está en lo
 *     exigido de la ventana y, contra lo calculado, el constructor la reintegra a lo disponible
 *     (`reintegroDeMensualidades`, pagos-modelo.mjs): E − P ≤ D − P, como una tarjeta. Sin `hoy` (el
 *     presupuesto, que no mira cortes) o con un vencimiento ya pasado rige la regla de arriba;
 *   · TODO O NADA (regla 4): una marca cuya deuda no puede recibir la resta (`sin-fecha`,
 *     `sin-carril`) tampoco sale de lo disponible ni del corte;
 *   · una marca que el documento desmiente o que se retiró no mueve nada.
 *
 * @param {object} p
 * @param {Array} p.evaluaciones          `evaluarPagosHechos`
 * @param {(ev)=>object|null} p.referenciaDeDeuda  la referencia de la cifra de deuda del modelo de esa marca
 * @param {Object<string,string|null>} [p.origenPorMes]  `declarado` · `calculado` (sin entrada: declarado)
 * @param {Object<string,number|null>} [p.mensualidadPorPrestamo]  etiqueta → mensualidad programada
 * @param {string|null} [p.hoy]  `YYYY-MM-DD`: el primer día que el plan de cortes lista
 */
export function efectosDePagos({ evaluaciones = [], referenciaDeDeuda = () => null, origenPorMes = {}, mensualidadPorPrestamo = {}, hoy = null } = {}) {
  const porMarca = new Map();
  const pagadoCortePorEtiqueta = {};
  const pagadoVencimientoPorPrestamo = {};
  const pagadoPorMes = {};
  const prestamoPorMes = new Map(); // `${mes}|${etiqueta}` → Σ
  for (const ev of evaluaciones) {
    const deuda = ev.entidad === "gasto_fijo" ? { efecto: NIEGAN.has(ev.estado) ? "no-aplica" : "sin-deuda", motivo: NIEGAN.has(ev.estado) ? ev.estado : null }
      : efectoSobreCifra(ev, referenciaDeDeuda(ev));
    const mueve = deuda.efecto === "resta" || deuda.efecto === "ya-incluido";
    // §pago-hecho-6: un traspaso baja la tarjeta y su corte, pero el dinero salió del préstamo nuevo.
    const deCaja = ev.traspaso == null;
    porMarca.set(ev, { deuda, mueve_disponible: mueve && deCaja && ev.entidad !== "gasto_fijo", sale_de_disponible: 0, por_traspaso: !deCaja && mueve });
    if (ev.entidad === "tarjeta" && deuda.efecto === "resta") {
      pagadoCortePorEtiqueta[ev.etiqueta] = (pagadoCortePorEtiqueta[ev.etiqueta] ?? 0) + ev.centavos;
    }
    if (!mueve || !deCaja || ev.entidad === "gasto_fijo") continue;
    const conCorte = ev.entidad === "prestamo" && hoy != null && ev.vencimiento != null && ev.vencimiento >= hoy;
    if (ev.entidad === "tarjeta" || conCorte) {
      porMarca.get(ev).sale_de_disponible = ev.centavos;
      pagadoPorMes[ev.mes] = (pagadoPorMes[ev.mes] ?? 0) + ev.centavos;
      if (conCorte) {
        const porFecha = (pagadoVencimientoPorPrestamo[ev.etiqueta] ??= {});
        porFecha[ev.vencimiento] = (porFecha[ev.vencimiento] ?? 0) + ev.centavos;
      }
    } else {
      const k = `${ev.mes}|${normalizarEtiqueta(ev.etiqueta)}`;
      if (!prestamoPorMes.has(k)) prestamoPorMes.set(k, { mes: ev.mes, etiqueta: ev.etiqueta, evs: [] });
      prestamoPorMes.get(k).evs.push(ev);
    }
  }
  // Un préstamo se cuenta por (mes, préstamo): lo que excede la mensualidad es un total, no una marca.
  for (const g of prestamoPorMes.values()) {
    const suma = g.evs.reduce((a, ev) => a + ev.centavos, 0);
    const mens = mensualidadPorPrestamo[g.etiqueta];
    const sale = origenPorMes[g.mes] === "calculado" && Number.isInteger(mens) ? Math.max(0, suma - mens) : suma;
    pagadoPorMes[g.mes] = (pagadoPorMes[g.mes] ?? 0) + sale;
    // Lo que sale se reparte entre las marcas en el orden de la fecha: primero se cubre la mensualidad.
    let porCubrir = sale === suma ? 0 : suma - sale;
    for (const ev of [...g.evs].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || (a.id ?? 0) - (b.id ?? 0))) {
      const cubre = Math.min(porCubrir, ev.centavos);
      porCubrir -= cubre;
      porMarca.get(ev).sale_de_disponible = ev.centavos - cubre;
    }
  }
  return { porMarca, pagadoCortePorEtiqueta, pagadoVencimientoPorPrestamo, pagadoPorMes };
}

/**
 * LAS TARJETAS TRAS LOS PAGOS que su deuda del modelo todavía no trae: el `saldo_centavos` menos lo
 * que `efectosDePagos` dice restar (`pagadoCortePorEtiqueta`). UNA definición para el `ModeloPagos`
 * (la simulación arranca de acá) y para la hoja del tablero (el panel de deuda). Una tarjeta sin
 * saldo numérico o sin pagos sale tal cual (el MISMO objeto).
 */
export function tarjetasTrasPagos(tarjetas = [], pagadoPorEtiqueta = {}) {
  return tarjetas.map((t) => {
    const p = pagadoPorEtiqueta[t.etiqueta] ?? 0;
    return Number.isInteger(t.saldo_centavos) && p > 0 ? { ...t, saldo_centavos: t.saldo_centavos - p } : t;
  });
}

/**
 * D-P3 (b), decidida por el capitán el 2026-10-07: el SALDO de un préstamo tras los pagos marcados
 * baja por lo pagado menos UN mes de interés (tasa anual ÷ 12, simple, sobre el saldo de ese
 * momento — el supuesto de la estimación del mínimo), pago por pago en orden de fecha. Con tasa 0
 * todo es capital; SIN TASA no baja (`tasa-no-medida`); el saldo tiene piso 0 (jamás negativo).
 * Sólo cuentan los pagos cuyo efecto sobre `prestamo.monto` es `resta`.
 *
 * @returns {{centavos:number|null, motivo:string|null, capital_centavos:number, interes_centavos:number}}
 */
export function saldoDePrestamoTrasPagos(saldo, tasa, pagos = []) {
  if (!Number.isInteger(saldo)) return { centavos: null, motivo: "saldo-sin-numero-en-el-modelo", capital_centavos: 0, interes_centavos: 0 };
  if (!pagos.length) return { centavos: saldo, motivo: null, capital_centavos: 0, interes_centavos: 0 };
  const t = tasaNumerica(tasa);
  if (t == null) return { centavos: saldo, motivo: "tasa-no-medida", capital_centavos: 0, interes_centavos: 0 };
  let s = saldo;
  let capital = 0;
  let interes = 0;
  for (const p of [...pagos].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || (a.id ?? 0) - (b.id ?? 0))) {
    const i = Math.round(Math.max(0, s) * (t / 100 / 12));
    const aCapital = Math.min(Math.max(0, p.centavos - i), Math.max(0, s));
    interes += Math.min(p.centavos, i);
    capital += aCapital;
    s -= aCapital;
  }
  return { centavos: Math.max(0, s), motivo: "pago-a-capital", capital_centavos: capital, interes_centavos: interes };
}

/** The model cell (with its state, validity and gloss) an amount of a payment type comes from; `ok:false` when the debt or the type does not exist. */
export function celdaDelModelo(modelo, { entidad, etiqueta, tipo }) {
  const k = normalizarEtiqueta(etiqueta);
  const donde = (lista) => (lista ?? []).find((x) => normalizarEtiqueta(x.etiqueta) === k);
  let c = null;
  if (entidad === "tarjeta" && (tipo === "minimo" || tipo === "pngi")) {
    const f = donde(modelo?.fichas);
    if (!f) return { ok: false, motivo: "entidad-desconocida" };
    c = f.tres_numeros?.[tipo];
  } else if (entidad === "prestamo" && tipo === "previsto") {
    const p = donde(modelo?.prestamos);
    if (!p) return { ok: false, motivo: "entidad-desconocida" };
    c = p.mensualidad;
  } else if (entidad === "gasto_fijo" && tipo === "previsto") {
    const g = donde(modelo?.necesarios);
    if (!g) return { ok: false, motivo: "entidad-desconocida" };
    c = g.monto;
  } else return { ok: false, motivo: "tipo-sin-monto-del-modelo" };
  return { ok: true, celda: c ?? null };
}

/**
 * EL MONTO QUE EL MODELO YA PREVÉ para un tipo de pago, leído del `ModeloPagos` (jamás recalculado):
 *   · tarjeta  · `minimo` → la celda del mínimo de su ficha · `pngi` → «para no generar intereses»;
 *   · prestamo · `previsto` → su mensualidad;
 *   · gasto_fijo · `previsto` → su monto.
 * Sin número en la celda, se NIEGA con el motivo de la celda: «no hay número» no es «cero».
 */
export function montoDelModelo(modelo, quien) {
  return montoDeLaCelda(celdaDelModelo(modelo, quien));
}

/** The admissibility test of `montoDelModelo` on a cell already read, so a screen need not look it up twice. */
export function montoDeLaCelda(r) {
  if (!r.ok) return r;
  const c = r.celda;
  if (!Number.isInteger(c?.centavos)) return { ok: false, motivo: c?.motivo ?? "saldo-sin-numero-en-el-modelo" };
  if (c.centavos <= 0) return { ok: false, motivo: "monto-invalido" };
  return { ok: true, centavos: c.centavos, estado: c.estado };
}

/**
 * LO «POR PAGAR» que se puede marcar, leído del `ModeloPagos` (UNA definición: la terminal y la app
 * la usan las dos): las tarjetas por su próximo pago, después los préstamos y los gastos fijos del
 * mes. Cada renglón lleva los TIPOS que admite su deuda. Leak-safe: identidad y fechas.
 */
export function porPagarDelModelo(m) {
  const tarjetas = (m?.fichas ?? []).map((f) => ({ entidad: "tarjeta", etiqueta: f.etiqueta, cuando: f.ciclo?.proximoPago ?? null }))
    .sort((a, b) => String(a.cuando ?? "9").localeCompare(String(b.cuando ?? "9")) || a.etiqueta.localeCompare(b.etiqueta));
  const mes = m?.veredicto?.mes ?? null;
  return [
    ...tarjetas,
    ...(m?.prestamos ?? []).map((p) => ({ entidad: "prestamo", etiqueta: p.etiqueta, cuando: mes })),
    ...(m?.necesarios ?? []).map((g) => ({ entidad: "gasto_fijo", etiqueta: g.etiqueta, cuando: mes })),
  ].map((x) => ({ ...x, tipos: [...TIPOS_POR_ENTIDAD[x.entidad]] }));
}

/**
 * WHAT THE PERSON HAS MARKED AS PAID for one debt's period, read from the model's `pagos_hechos` (never inferred).
 * `periodo` is the due date the row shows (`YYYY-MM-DD`), or a month (`YYYY-MM`) when no day is known. A mark counts only when
 * the model lets it move that figure: not retired, not contradicted by its statement, and its effect is `resta` or
 * `ya-incluido` (a refinancing whose loan is gone, a figure with no reference date or an ambiguous folder move nothing, so they
 * never close an offer). A fixed cost has no debt figure to move, so any live mark counts. A mark matches by the due date it was
 * attributed to; without one it falls back to its month, as `atribucionDePago` does.
 * @returns {{centavos: number, marcas: Array}} the sum and the counting marks, oldest first
 */
function pagadoDelPeriodo(marcas, { entidad, etiqueta, periodo }) {
  if (typeof periodo !== "string" || !/^\d{4}-\d{2}/.test(periodo)) return { centavos: 0, marcas: [] };
  const k = normalizarEtiqueta(etiqueta);
  const exacto = periodo.length === 10;
  const cuentan = (marcas ?? []).filter((m) => m.entidad === entidad && normalizarEtiqueta(m.etiqueta) === k && !NIEGAN.has(m.estado)
    && (entidad === "gasto_fijo" || m.efecto === "resta" || m.efecto === "ya-incluido")
    && Number.isInteger(m.monto?.centavos)
    && (exacto && m.vencimiento != null ? m.vencimiento === periodo : m.mes === periodo.slice(0, 7)));
  cuentan.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  return { centavos: cuentan.reduce((s, m) => s + m.monto.centavos, 0), marcas: cuentan };
}

const SUPUESTO_DE_RESTANTE = "lo que ofrece «Ya lo pagué» para este vencimiento, menos lo que marcaste como pagado";

/**
 * WHAT IS LEFT of one debt's payment after the person's marks, the single rule «Ya lo pagué», the board and the week share.
 * A card's figure is the statement's, less this due date's marks the statement does not hold yet, so a payment it already counted
 * is not taken off twice and another due date's marks take nothing off. A loan or a fixed cost takes the marks off its planned amount. A known zero
 * is a number, not a gap, and so is a credit in favour (nothing is due); a gap in the figure is never covered. Without a counting mark nothing is covered or reduced: only the
 * person's mark counts. `restante` is the model's cell (or a derived one) and `minimo` a card's minimum after the marks.
 * @returns {{centavos: number, marcas: Array, restante: object|null, minimo: object|null, cubre: boolean}}
 */
export function pendienteDelPago(modelo, { entidad, etiqueta, periodo }) {
  const p = pagadoDelPeriodo(modelo?.pagos_hechos, { entidad, etiqueta, periodo });
  const k = normalizarEtiqueta(etiqueta);
  // With nothing to take off (or a credit in favour, which stays as the statement says it) the cell stays the model's own, so the
  // row still says who brings the figure.
  const menos = (celda, centavos) => (!Number.isInteger(celda?.centavos) ? null : centavos === 0 || celda.centavos <= 0 ? celda
    : Object.freeze({ estado: "derivado", fuente: "modelo", centavos: Math.max(0, celda.centavos - centavos), supuesto: SUPUESTO_DE_RESTANTE }));
  let restante = null;
  let minimo = null;
  if (entidad === "tarjeta") {
    // The model's `tras_pagos` takes off the marks of every due date of the card, so it cannot say what one due date has left.
    // Whether the figure already holds a mark is asked of the figure's own statement (`cubierta_periodo` against its period, as
    // `pagos-modelo.mjs` does), never of the mark's `efecto`, which speaks for the registered debt (a portal may be newer than the statement).
    const ficha = (modelo?.fichas ?? []).find((f) => normalizarEtiqueta(f.etiqueta) === k);
    const tres = ficha?.tres_numeros;
    const ref = referenciaDeAsercion(tres?.pngi?.periodo ?? null);
    const sinIncluir = p.marcas
      .filter((m) => efectoSobreCifra({ estado: m.estado, cubierta: m.cubierta_periodo != null ? { periodo: m.cubierta_periodo } : null }, ref).efecto === "resta")
      .reduce((a, m) => a + m.monto.centavos, 0);
    restante = menos(tres?.pngi, sinIncluir);
    // A number is taken off per due date. Without one (no statement, an ambiguous folder or a minimum never declared) the model's own gap
    // cell stays, with its own reason, as in `pagos-modelo.mjs` (`tras_pagos`): the figure left is unknown, never the raw minimum.
    minimo = tres?.pngi?.periodo != null && Number.isInteger(tres?.minimo?.centavos) ? menos(tres.minimo, sinIncluir)
      : ficha?.tras_pagos?.minimo ?? Object.freeze({ estado: "sin-dato", fuente: "modelo", centavos: null, motivo: "sin-asercion" });
  } else {
    const c = celdaDelModelo(modelo, { entidad, etiqueta, tipo: "previsto" });
    restante = menos(c.ok ? c.celda : null, p.centavos);
  }
  return { ...p, restante, minimo, cubre: p.centavos > 0 && Number.isInteger(restante?.centavos) && restante.centavos <= 0 };
}

/**
 * The agenda payment (`limite` event of a card or loan) against what the person marked for it: null without a counting mark,
 * else the `pendienteDelPago` reading. A card whose sheet gate is not open reads as if unmarked, so a mark never reveals nor
 * closes an amount the board leaves as a gap.
 */
export function marcadoDeUnPago(modelo, evento) {
  if (evento?.clase !== "limite" || (evento.entidad !== "tarjeta" && evento.entidad !== "prestamo")) return null;
  if (evento.entidad === "tarjeta") {
    const f = (modelo?.fichas ?? []).find((y) => normalizarEtiqueta(y.etiqueta) === normalizarEtiqueta(evento.etiqueta));
    if (f?.compuerta?.estado !== "confiable") return null;
  }
  const r = pendienteDelPago(modelo, { entidad: evento.entidad, etiqueta: evento.etiqueta, periodo: evento.fecha });
  return r.centavos > 0 ? r : null;
}

/**
 * EL RESUMEN LEAK-SAFE de un conjunto de marcas: cuántas por estado, cuántas alertas, y las alertas
 * NOMBRADAS (id, entidad, etiqueta, estado, mes) — jamás un monto. Es lo que imprimen la ingesta,
 * `self-audit` y la terminal.
 */
export function resumenDeMarcas(evaluaciones = []) {
  const por_estado = Object.fromEntries(ESTADOS_DE_PAGO_HECHO.map((e) => [e, 0]));
  const alertas = [];
  for (const ev of evaluaciones) {
    por_estado[ev.estado] = (por_estado[ev.estado] ?? 0) + 1;
    if (ev.alerta) alertas.push({ id: ev.id, entidad: ev.entidad, etiqueta: ev.etiqueta, estado: ev.estado, por: ev.por, mes: ev.mes, motivo: ev.motivo });
  }
  return {
    n: evaluaciones.length,
    vivas: evaluaciones.length - por_estado.retirado,
    por_estado,
    confirmados: { estado: evaluaciones.filter((e) => e.estado === "confirmado" && e.por === "estado-de-cuenta").length, actividad: evaluaciones.filter((e) => e.estado === "confirmado" && e.por === "actividad-provisional").length },
    alertas,
  };
}

/** La línea del anuncio de una ingesta: conteos de las marcas de ESA carpeta (leak-safe). */
export function lineaDeAnuncio(resumen) {
  return `marcas de pago de esta carpeta: confirmados ${resumen.confirmados.estado + resumen.confirmados.actividad}`
    + ` · monto distinto ${resumen.por_estado["monto-distinto"]} · no encontrados ${resumen.por_estado["no-encontrado"]}`
    + ` · ambiguos ${resumen.por_estado.ambiguo} · aún declarados ${resumen.por_estado.declarado}`;
}

/** Las evaluaciones de las marcas de UNA carpeta (por la clave de su carpeta), para el anuncio de una ingesta. */
export function evaluacionesDeCarpeta(evaluaciones, institucion) {
  const k = claveDeInstitucion(institucion);
  return evaluaciones.filter((ev) => ev.entidad === "tarjeta" && ev.carril?.clave === k);
}
