// decisiones-recurrentes — las DECISIONES del capitán sobre cada cargo que se cobra solo
// (Conservar · Cancelar · Revisar) y el ESTADO que de ellas se deriva (SPEC-app-local§suscripciones,
// PR 3; canon FC-Entry 046).
//
// POR QUÉ UN STORE APARTE (`data/recurrentes.json`): hermano de `data/etiquetas.json` y por la
// misma razón — meter decisiones en `reclasificaciones.json` le cambiaría el contrato a sus
// consumidores, que cuentan y juzgan por `categoria`. La forma es CERRADA: un campo desconocido se
// RECHAZA (un typo silencioso sería una decisión que nadie lee).
//
// EL ANCLA es el `linea_hash` del último cobro visto al decidir: el recurrente es «el grupo que
// contiene a esa fila», y los cobros de meses nuevos entran al mismo grupo por su llave (la del
// detector). Así el store no guarda nombres ni montos: hashes, palabras de un catálogo cerrado y
// fechas. «Sin decidir» es la AUSENCIA del registro, jamás un valor.
//
// EL ESTADO NO SE GUARDA: SE DERIVA (como `pago-hecho.mjs`), con `estadoDeDecision` contra los
// cobros del recurrente y lo OBSERVADO de su carpeta. Una cancelación se confirma sólo con un
// ciclo completo OBSERVADO sin cobro: un mes sin estado cargado no es un mes sin cobro.
//
// PURO: no toca disco ni base. El armado (PR 5) lee y escribe el JSON.
//
// LEAK-SAFE: ni el store ni el estado derivado llevan descripciones ni montos.

import { TOLERANCIA_DIAS_DUP } from "./dedup-estados.mjs";
import { juliano, iso } from "./gasto-observacion.mjs";

export const VERSION = 1;

/** El catálogo CERRADO de decisiones. «Sin decidir» es la ausencia del registro, no un valor. */
export const DECISIONES = Object.freeze(["conservar", "cancelar", "revisar"]);

/** El catálogo CERRADO de estados derivados (la tabla de §suscripciones, en su orden). */
export const ESTADOS_DE_DECISION = Object.freeze([
  "sin-decidir",
  "conservar",
  "conservar-subio",
  "cancelar-esperando",
  "cancelar-confirmada",
  "cancelar-sigue-cobrando",
  "revisar",
  "huerfana",
]);

/** El primer cobro después de «cancelar» puede ser el último ciclo ya facturado; el segundo es «sigue cobrando». */
export const CICLOS_DE_GRACIA = 1;

/** «Mismo día» de un cobro mensual: la vara de `TOLERANCIA_DIAS_DUP` que la app ya usa. */
export const TOLERANCIA_DIA = TOLERANCIA_DIAS_DUP;

/** Una renovación anual cae a 365 ± 15 días: el ciclo y su tolerancia. */
export const DIAS_ANUAL = 365;
export const TOLERANCIA_ANUAL = 15;

// La vara de lo ACOTADO del detector (§suscripciones paso 4): un cobro que se aleja del ancla
// hasta este % no «subió» (un cobro en dólares varía centavos). Cuando `recurrentes-modelo.mjs`
// exista, una de las dos constantes importa a la otra: no pueden discrepar.
export const VARIACION_ACOTADA_PCT = 5;

export const CICLOS = Object.freeze(["mensual", "anual"]);

// La forma CERRADA de un store y de un registro.
const CAMPOS_STORE = new Set(["version", "decisiones"]);
const CAMPOS = new Set(["ancla", "decision", "fecha"]);
const RE_HASH = /^[0-9a-f]{16,}$/i;
const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
const esDia = (f) => typeof f === "string" && RE_DIA.test(f) && iso(juliano(f)) === f;

export function storeVacio() {
  return { version: VERSION, decisiones: [] };
}

/**
 * El juez de UN registro: exactamente `{ancla, decision, fecha}`, los tres presentes. Un valor
 * fuera del catálogo o un campo desconocido se rechazan con motivo, jamás se guardan «de todas formas».
 * @returns {{ok:true, errores:[]} | {ok:false, errores:string[]}}
 */
export function validarDecision(reg) {
  if (!reg || typeof reg !== "object" || Array.isArray(reg)) return { ok: false, errores: ["decision-vacia"] };
  const errores = [];
  for (const k of Object.keys(reg)) {
    if (!CAMPOS.has(k)) errores.push(`campo-desconocido:${k}`);
  }
  if (typeof reg.ancla !== "string" || !RE_HASH.test(reg.ancla)) errores.push("ancla-invalida");
  if (!DECISIONES.includes(reg.decision)) errores.push(`decision-invalida:${reg.decision}`);
  if (!esDia(reg.fecha)) errores.push("fecha-invalida");
  return { ok: errores.length === 0, errores };
}

/**
 * El juez del STORE entero (lo que el armado lee del disco): forma cerrada arriba y en cada
 * registro, versión conocida, y UNA decisión por ancla. Un archivo ausente no es un store
 * inválido: el armado pasa `storeVacio()`.
 * @returns {{ok:boolean, errores:string[]}}
 */
export function validarStore(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errores: ["store-vacio"] };
  const errores = [];
  for (const k of Object.keys(raw)) {
    if (!CAMPOS_STORE.has(k)) errores.push(`campo-desconocido:${k}`);
  }
  if (raw.version !== VERSION) errores.push(`version-desconocida:${raw.version}`);
  if (!Array.isArray(raw.decisiones)) return { ok: false, errores: [...errores, "decisiones-no-es-lista"] };
  const vistas = new Set();
  raw.decisiones.forEach((reg, i) => {
    for (const e of validarDecision(reg).errores) errores.push(`decisiones[${i}]:${e}`);
    if (reg && typeof reg.ancla === "string") {
      if (vistas.has(reg.ancla)) errores.push(`decisiones[${i}]:ancla-repetida`);
      vistas.add(reg.ancla);
    }
  });
  return { ok: errores.length === 0, errores };
}

function exigirStore(store) {
  const v = validarStore(store);
  if (!v.ok) throw new Error(`store de decisiones inválido: ${v.errores.join(", ")}`);
  return store;
}

/** Índice `ancla → registro` de un store válido. */
export function indexar(store) {
  return new Map(exigirStore(store).decisiones.map((reg) => [reg.ancla, reg]));
}

/**
 * Pone (REEMPLAZA) la decisión de un ancla. Un registro inválido NIEGA (lanza): jamás se guarda
 * a medias. Devuelve un store NUEVO; el orden es el de las anclas, para que dos stores con las
 * mismas decisiones sean los mismos bytes.
 */
export function poner(store, reg) {
  const v = validarDecision(reg);
  if (!v.ok) throw new Error(`decisión inválida: ${v.errores.join(", ")}`);
  const resto = exigirStore(store).decisiones.filter((d) => d.ancla !== reg.ancla);
  const nuevo = { ancla: reg.ancla, decision: reg.decision, fecha: reg.fecha };
  return { version: VERSION, decisiones: [...resto, nuevo].sort((a, b) => a.ancla.localeCompare(b.ancla)) };
}

/** Quita la decisión de un ancla (vuelve a «sin decidir»). Quitar lo que no está no rompe nada. */
export function quitar(store, ancla) {
  return { version: VERSION, decisiones: exigirStore(store).decisiones.filter((d) => d.ancla !== ancla) };
}

/**
 * La decisión que rige a un recurrente: la del registro cuya ancla es uno de sus cobros. Si
 * hubiera varias (se decidió de nuevo con un cobro más nuevo sin quitar la vieja), rige la del
 * cobro MÁS RECIENTE — la última que el capitán tomó viendo ese grupo. `null` = sin decidir.
 */
export function decisionDe(store, recurrente) {
  const idx = indexar(store);
  const cobros = cobrosOrdenados(recurrente);
  for (let i = cobros.length - 1; i >= 0; i--) {
    const reg = idx.get(cobros[i].linea_hash);
    if (reg) return reg;
  }
  return null;
}

/** Las decisiones cuya ancla no está en NINGÚN recurrente detectado: se dicen, jamás se aplican a ciegas. */
export function huerfanas(store, recurrentes) {
  const vivas = new Set(recurrentes.flatMap((r) => cobrosOrdenados(r).map((c) => c.linea_hash)));
  return exigirStore(store).decisiones.filter((d) => !vivas.has(d.ancla));
}

/**
 * El ESTADO derivado de una decisión. Lo que entra:
 * - `reg`: el registro (`decisionDe`) o `null`;
 * - `recurrente`: `{ciclo: "mensual"|"anual", cobros: [{linea_hash, fecha, importe_centavos}]}`
 *   — el grupo del detector que contiene al ancla — o `null` si ningún grupo la contiene;
 * - `intervalos`: los días OBSERVADOS de su carpeta (`{desde, hasta}`, de `intervalosDeEstados`);
 * - `hoy`: el día local (`hoyLocal`); un día futuro jamás está observado.
 *
 * Devuelve `{estado, cobros_despues, confirma_hasta}`: cuántos cobros hubo después del ancla y
 * hasta qué día debe estar cargada la carpeta para confirmar una cancelación (`null` cuando no
 * aplica). Sin montos ni nombres.
 */
export function estadoDeDecision(reg, recurrente, { intervalos = [], hoy } = {}) {
  const sin = (estado) => ({ estado, cobros_despues: 0, confirma_hasta: null });
  if (!reg) return sin("sin-decidir");
  const cobros = recurrente ? cobrosOrdenados(recurrente) : [];
  const i = cobros.findIndex((c) => c.linea_hash === reg.ancla);
  if (i < 0) return sin("huerfana");
  const ancla = cobros[i];
  const despues = cobros.slice(i + 1);
  const n = despues.length;
  if (reg.decision === "revisar") return { ...sin("revisar"), cobros_despues: n };
  if (reg.decision === "conservar") {
    const subio = despues.some((c) => cambioDePrecio(ancla.importe_centavos, c.importe_centavos));
    return { ...sin(subio ? "conservar-subio" : "conservar"), cobros_despues: n };
  }
  // cancelar
  if (n > CICLOS_DE_GRACIA) return { ...sin("cancelar-sigue-cobrando"), cobros_despues: n };
  if (!esDia(hoy)) throw new Error("estadoDeDecision: `hoy` es obligatorio para juzgar una cancelación");
  const ultimo = cobros[cobros.length - 1];
  const hasta = finDelCiclo(ultimo.fecha, recurrente.ciclo);
  const observado = (j) => j <= juliano(hoy) && intervalos.some((v) => j >= juliano(v.desde) && j <= juliano(v.hasta));
  let confirmada = true;
  for (let j = juliano(ultimo.fecha) + 1; j <= juliano(hasta) && confirmada; j++) confirmada = observado(j);
  return { estado: confirmada ? "cancelar-confirmada" : "cancelar-esperando", cobros_despues: n, confirma_hasta: hasta };
}

/** ¿Se alejó `importe` del `base` más que lo acotado? Sólo eso es «cambió de precio». */
export function cambioDePrecio(base, importe) {
  return Math.abs(importe - base) * 100 > Math.abs(base) * VARIACION_ACOTADA_PCT;
}

/**
 * LA REDUCCIÓN DEL PLAN (D3 = b, PR 8 de `SPEC-app-local§suscripciones`): los centavos AL MES que
 * dejan de salir por cada categoría, SÓLO de las cancelaciones CONFIRMADAS — el estado que
 * `estadoDeDecision` deriva de un ciclo completo OBSERVADO sin cobro. Nada más alimenta al plan:
 * una decisión «cancelar» todavía sin confirmar no libera dinero (la opción (c), contar al decidir,
 * quedó RECHAZADA en FC-Entry 046: «un hueco no es cero»), y lo «Posible» queda fuera como de toda
 * suma (D5).
 *
 * `recurrentes`: los grupos del detector (listados y «ya no cobran»), cada uno con `cadencia`,
 * `cobros`, `institucion`, `confianza`, `categoria` y `costo`; `intervalos`, los de TODAS las
 * carpetas (acá se filtran por la del grupo, como en el acto). Devuelve `{categoría: centavos}`
 * con las llaves ordenadas; sin confirmadas, `{}`.
 */
export function bajasDeConfirmadas({ recurrentes = [], store, intervalos = [], hoy, tax = null } = {}) {
  const porCategoria = new Map();
  for (const r of recurrentes) {
    if (r.confianza === "posible" || !Number.isInteger(r.costo?.al_mes_centavos)) continue;
    const reg = decisionDe(store, r);
    if (!reg || reg.decision !== "cancelar") continue;
    const propios = intervalos.filter((v) => v.institucion === r.institucion);
    const e = estadoDeDecision(reg, { ciclo: r.cadencia, cobros: r.cobros }, { intervalos: propios, hoy });
    if (e.estado !== "cancelar-confirmada") continue;
    const id = r.categoria ?? tax?.sin_categoria ?? "sin-categoria";
    porCategoria.set(id, (porCategoria.get(id) ?? 0) + r.costo.al_mes_centavos);
  }
  return Object.fromEntries([...porCategoria.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * El último día del ciclo que sigue a un cobro, con su tolerancia: mensual = el mismo día del mes
 * siguiente (al fin de mes si no existe) + `TOLERANCIA_DIA`; anual = `DIAS_ANUAL` + `TOLERANCIA_ANUAL`.
 */
export function finDelCiclo(fecha, ciclo) {
  if (!CICLOS.includes(ciclo)) throw new Error(`ciclo desconocido: ${ciclo}`);
  if (ciclo === "anual") return iso(juliano(fecha) + DIAS_ANUAL + TOLERANCIA_ANUAL);
  const [a, m, d] = fecha.split("-").map(Number);
  const anio = m === 12 ? a + 1 : a;
  const mes = m === 12 ? 1 : m + 1;
  const ultimoDia = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const esperado = `${anio}-${String(mes).padStart(2, "0")}-${String(Math.min(d, ultimoDia)).padStart(2, "0")}`;
  return iso(juliano(esperado) + TOLERANCIA_DIA);
}

function cobrosOrdenados(recurrente) {
  return (recurrente?.cobros ?? []).toSorted((a, b) => a.fecha.localeCompare(b.fecha) || a.linea_hash.localeCompare(b.linea_hash));
}
