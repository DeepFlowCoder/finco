// LAS PROPUESTAS de la entrevista del asesor (`SPEC-finanzas§asesor-A8.5`, PR 2). PURO: no abre
// disco, no conoce el ledger ni MCP. El I/O vive en `propuestas-disco.mjs`; la terminal del
// capitán, en `scripts/asesor.mjs`.
//
// QUÉ ES UNA PROPUESTA. La respuesta que el capitán dio en el chat del CFO (Claude Desktop o «Tu semana»; §asesor-A9), YA JUZGADA por el
// validador de la puerta que la escribiría (`validarSlotFill`, `erroresDeDeclaracion`,
// `validarGastoFijo`), redactada SIN UNA CIFRA y guardada para que él la aplique, una por una, en
// su terminal. El servidor la escribe UNA vez y no la vuelve a tocar; el estado lo cambia sólo
// `ops/asesor.sh`. Acá no se decide nada nuevo: se traduce una respuesta de forma CERRADA a la
// invocación que el capitán habría tecleado a mano.
//
// CERO CIFRAS (§asesor-A8.4, D2). Un monto no viaja por el chat ni vive en el archivo: la
// propuesta lo guarda como `por-stdin` y el número se teclea al aplicar. `validarPropuesta` niega
// un archivo con un valor bajo un campo de DINERO (`cifra-en-el-archivo`), y lo corren las tres
// puertas: el servidor antes de escribir, el disco antes de abrir el archivo y `aplicar` antes de
// mostrarlo.
//
// LAS RESPUESTAS SIN PUERTA (decisión del capitán 2026-10-07, opción A): E9 (E1 ganó su puerta,
// `set-meta`, y E6 la suya, `set-prestamo --dia-pago`, el 2026-10-08) — la pregunta existe y su
// puerta no: la propuesta queda `pendiente` con `espera`, NO caduca mientras la extensión siga sin
// construirse, y `aplicar` se niega `sin-puerta`. «no-tenemos» dejó de ser una de ellas con D-E (a)
// (`SPEC-finanzas§documentos-6`, PR 6): ahora es `set-seguro --estado no-contratado`, declarado.
// «la-subo» no es una propuesta: se acusa `ok` sin id (la póliza la sube el capitán en su terminal).
//
// QUÉ DEJA DE PREGUNTARSE (`instanciasSuprimidas`): una instancia con propuesta PENDIENTE. Una
// aplicada no suprime nada: su respuesta ya está en el ledger y el ledger manda; si el hueco
// reaparece (un plazo que se agotó) es un hueco nuevo y se vuelve a preguntar.

import { createHmac } from "node:crypto";
import { LA_SUBO, NO_TENEMOS, RESPUESTAS_DE_CIFRA, preguntaPorId } from "./cuestionario.mjs";
import { validarSlotFill, VALIDADORES_CAMPO, VALIDADORES_POR_ENTIDAD } from "../onboarding-mantenimiento.mjs";
import { erroresDeDeclaracion, FORMA_DE_CLASE, GLOSA_DE_ERROR as GLOSA_DE_DECLARACION } from "../declaraciones.mjs";
import { validarGastoFijo, CAMPOS_GASTO_FIJO } from "../gasto-fijo.mjs";
import { etiquetasEquivalentes } from "../identidad-entidad.mjs";
import { CAMPOS_SEGURO, validarSeguro } from "../seguros.mjs";
import { CAMPOS, columnaDeCampo } from "../verificacion.mjs";
import { NIVELES_DE_AJUSTE } from "../presupuesto-modelo.mjs";

export const VERSION_PROPUESTA = 1;
/**
 * De dónde salió una propuesta: `semana` es una pregunta tecleada en «Tu semana», `escritorio` el servidor usado desde
 * Claude Desktop, `junta` una corrida sin pregunta (que no puede proponer: queda aquí para que un archivo con ese
 * origen se lea como lo que es). `claude-desktop` es el valor que escribían las versiones anteriores.
 */
export const ORIGENES_DE_PROPUESTA = Object.freeze(["junta", "semana", "escritorio"]);
export const ORIGEN_POR_OMISION = "escritorio";
const ORIGENES_LEIBLES = Object.freeze([...ORIGENES_DE_PROPUESTA, "claude-desktop"]);
/** Una entrevista es PALABRA, no documento: registra y no verifica (`FUENTES_QUE_VERIFICAN`). */
export const FUENTE_DE_PROPUESTA = "declarado";
export const POR_STDIN = "por-stdin";
/** Los estados que un ARCHIVO puede llevar; `caducada` se DERIVA al leer (`estadoEfectivo`). */
export const ESTADOS_GUARDADOS = Object.freeze(["pendiente", "aplicada", "descartada"]);
export const ESTADOS_DE_PROPUESTA = Object.freeze([...ESTADOS_GUARDADOS, "caducada"]);
/**
 * A los cuántos días caduca una propuesta pendiente (§asesor-A8.5). Mismo número que el precedente
 * del formulario (`BORRADOR_CADUCA_DIAS`), declarado aparte porque es otro hecho: una respuesta del
 * chat que nadie aplicó en una semana ya no es la palabra de hoy.
 */
export const CADUCA_DIAS_PROPUESTA = 7;
export const MAX_RESPUESTAS_POR_LOTE = 12;
export const VALIDACIONES = Object.freeze(["ok", "rechazada"]);
/** Lo que la salida de `proponer-cambio` dice que hay que hacer después. Vocabulario cerrado. */
export const APLICA_CON = "ops-asesor-aplicar";
/** `p-<AAAA-MM-DD>-<nnnn>`: la fecha en que se acuñó y la secuencia del día. */
export const RE_PROPUESTA = /^p-\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])-\d{4}$/;
const RE_GENERICA = /^(?:tarjeta [A-Z]+|préstamo [1-9]\d*|seguro [1-9]\d*)$/;
const RE_HUELLA = /^hmac-sha256:[0-9a-f]{64}$/;
const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const RE_FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DIA_MS = 86_400_000;

/** Las negativas PROPIAS de esta capa, con su glosa (la terminal las imprime). */
export const GLOSA_DE_PROPUESTA = Object.freeze({
  "pregunta-desconocida": "el pregunta_id no es del catálogo: la respuesta no se guarda.",
  "pregunta-de-accion": "esta pregunta no se contesta hablando: se cierra en tu terminal con el comando que nombra.",
  "respuesta-repetida": "dos respuestas a la misma pregunta en el mismo lote: no se elige una.",
  "sujeto-no-generico": "el sujeto va por su seudónimo («tarjeta B», «préstamo 1», «seguro 1»), jamás por su nombre.",
  "huella-requerida": "esta pregunta es sobre una deuda o un seguro: falta su huella_identidad.",
  "huella-no-aplica": "esta pregunta no es sobre una deuda ni un seguro: no lleva huella_identidad.",
  "identidad-desconocida": "la huella no corresponde a ninguna deuda ni seguro del modelo de hoy.",
  "seudonimo-cambio": "el seudónimo ya apunta a otro sujeto (cambió el orden): vuelve a pedir la pregunta.",
  "etiqueta-sugerida-ocupada": "ya hay un seguro con la etiqueta que esta respuesta escribiría: decláralo en tu terminal con «sh ops/seguro.sh alta».",
  "hueco-no-esta-abierto": "esa pregunta ya no está pendiente: el modelo cambió desde que se hizo.",
  "propuesta-ya-pendiente": "ya hay una propuesta guardada para esa pregunta: aplícala o descártala primero.",
  "fuera-de-opciones": "la respuesta no es una de las opciones de la pregunta.",
  "dia-invalido": "un día del mes es un entero de 1 a 31.",
  "mes-invalido": "un mes es AAAA-MM.",
  "fecha-invalida": "una fecha es AAAA-MM-DD.",
  "porcentaje-invalido": "un porcentaje es un número de 0 a 100.",
  "entero-invalido": "la respuesta es un entero (sin decimales ni signo).",
  "cifra-por-stdin": "una cifra NO se contesta en el chat: di «la-tengo» o «la-busco» y tecléala en tu terminal al aplicar. No se guardó.",
  "error-no-catalogado": "la puerta rechazó la respuesta con un motivo que esta capa no conoce.",
});

/** Errores de la fila resultante de un seguro que `validarSeguro` emite (seguros.mjs). */
const ERRORES_DE_SEGURO = Object.freeze([
  "tipo-requerido", "tipo-invalido", "estado-requerido", "estado-invalido", "estado-con-prima",
]);

/** Errores de gasto fijo que `validarGastoFijo` emite (gasto-fijo.mjs). */
const ERRORES_DE_GASTO_FIJO = Object.freeze([
  "clase-gasto-invalida", "cuenta-destino-requerida", "cuenta-destino-inexistente",
  "cuenta-destino-sin-clase", "cuenta-destino-sin-transferencia",
]);

/**
 * EL vocabulario CERRADO de errores que puede salir en el sobre: las negativas propias, las de los
 * validadores de cada puerta y una de último recurso. La compuerta lo recibe tal cual; un error
 * fuera de esta lista se rebautiza `error-no-catalogado` en vez de viajar como texto libre.
 */
export const ERRORES_DE_PROPUESTA = Object.freeze(new Set([
  ...Object.keys(GLOSA_DE_PROPUESTA),
  ...Object.keys(GLOSA_DE_DECLARACION),
  ...ERRORES_DE_GASTO_FIJO,
  ...ERRORES_DE_SEGURO,
  "slot-ausente", "valor-ausente",
  ...[...Object.keys(VALIDADORES_CAMPO), ...Object.values(VALIDADORES_POR_ENTIDAD).flatMap((x) => Object.keys(x))]
    .map((c) => `valor-invalido-para-${c}`),
]));

const catalogado = (e) => (ERRORES_DE_PROPUESTA.has(e) ? e : "error-no-catalogado");

/** Campos que son DINERO aunque la puerta no lo dijera (cinturón y tirantes). */
const NOMBRES_DE_DINERO = new Set(["monto", "limite", "saldo", "pago_minimo", "bruto", "neto", "target"]);

/** ¿Este campo de la propuesta es una cifra de dinero? Una sola definición, la usan todas las puertas. */
export function esCampoDeDinero(accion, entidad, campo) {
  if (NOMBRES_DE_DINERO.has(campo) || /_centavos$/.test(campo)) return true;
  if (accion?.tipo === "mantenimiento") {
    return String(columnaDeCampo(entidad, campo)).endsWith("_centavos")
      || (entidad === "gasto_fijo" && Boolean(CAMPOS_GASTO_FIJO[campo]?.columna?.endsWith("_centavos")));
  }
  if (accion?.tipo === "declaracion") return FORMA_DE_CLASE[accion.clase]?.unidad === "centavos";
  if (accion?.tipo === "slot") return /\.monto$/.test(accion.slot);
  return false;
}

/** La acción de una pregunta (su primera puerta), en la forma que guarda la propuesta. */
function accionDe(pregunta) {
  const p = pregunta.puertas[0];
  if (p.tipo === "mantenimiento") return { tipo: "mantenimiento", sub: p.sub };
  if (p.tipo === "declaracion") return { tipo: "declaracion", clase: p.clase };
  if (p.tipo === "slot") return { tipo: "slot", slot: p.slot };
  if (p.tipo === "extension") return { tipo: "extension", id: p.id };
  return null;
}

const entero = (r) => (typeof r === "number" ? r : typeof r === "string" && /^\d+$/.test(r.trim()) ? Number(r.trim()) : NaN);

/**
 * La respuesta cruda → un valor de forma cerrada, o el error. No aplica todavía la puerta.
 * @returns {{ok:true, valor:any}|{ok:false, error:string}}
 */
export function normalizarRespuesta(pregunta, r) {
  if (pregunta.admite_no_tenemos && r === NO_TENEMOS) return { ok: true, valor: NO_TENEMOS };
  const t = pregunta.tipo;
  if (t === "accion") return { ok: false, error: "pregunta-de-accion" };
  if (t === "cifra") {
    if (typeof r === "number" || (typeof r === "string" && /\d/.test(r))) return { ok: false, error: "cifra-por-stdin" };
    return RESPUESTAS_DE_CIFRA.includes(r) ? { ok: true, valor: r } : { ok: false, error: "fuera-de-opciones" };
  }
  if (t === "si-no") {
    const v = r === true ? "si" : r === false ? "no" : r === "sí" ? "si" : r;
    return v === "si" || v === "no" ? { ok: true, valor: v } : { ok: false, error: "fuera-de-opciones" };
  }
  if (t === "opcion") return (pregunta.opciones ?? []).includes(r) && r !== NO_TENEMOS ? { ok: true, valor: r } : { ok: false, error: "fuera-de-opciones" };
  if (t === "dia") {
    const n = entero(r);
    return Number.isInteger(n) && n >= 1 && n <= 31 ? { ok: true, valor: n } : { ok: false, error: "dia-invalido" };
  }
  if (t === "mes") return typeof r === "string" && RE_MES.test(r) ? { ok: true, valor: r } : { ok: false, error: "mes-invalido" };
  if (t === "fecha") {
    const ok = typeof r === "string" && RE_FECHA.test(r) && new Date(`${r}T00:00:00Z`).toISOString().slice(0, 10) === r;
    return ok ? { ok: true, valor: r } : { ok: false, error: "fecha-invalida" };
  }
  if (t === "porcentaje") {
    const s = typeof r === "number" ? String(r) : typeof r === "string" ? r.trim().replace(/%$/, "") : "";
    const n = /^\d{1,3}(?:\.\d+)?$/.test(s) ? Number(s) : NaN;
    return Number.isFinite(n) && n >= 0 && n <= 100 ? { ok: true, valor: n } : { ok: false, error: "porcentaje-invalido" };
  }
  if (t === "entero") {
    const n = entero(r);
    return Number.isInteger(n) && n >= 0 ? { ok: true, valor: n } : { ok: false, error: "entero-invalido" };
  }
  return { ok: false, error: "fuera-de-opciones" };
}

/**
 * Traduce una respuesta normalizada a `campos`/`cifras` y la JUZGA con el validador de su puerta.
 * @returns {{campos:object, cifras:object, espera:string|null, errores:string[]}}
 */
function camposDePuerta(pregunta, accion, { entidad, etiqueta, valor, mesHoy, hoy, seguros = [] }) {
  const campos = {};
  const cifras = {};
  const errores = [];
  if (accion.tipo === "extension") {
    campos[pregunta.campo ?? "valor"] = valor;
    return { campos, cifras, espera: accion.id, errores };
  }
  if (accion.tipo === "mantenimiento") {
    if (pregunta.tipo === "cifra") cifras[pregunta.campo] = POR_STDIN;
    // «no-tenemos» escribe lo que la pregunta declara (`no_tenemos`), no la palabra misma.
    else if (valor === NO_TENEMOS && pregunta.no_tenemos) Object.assign(campos, pregunta.no_tenemos);
    else campos[pregunta.campo] = valor;
    for (const [c, v] of Object.entries(pregunta.fijos ?? {})) campos[c] = v;
    for (const [c, v] of Object.entries(campos)) {
      const r = validarSlotFill(`${entidad}[${etiqueta}].${c}`, v);
      if (!r.ok) errores.push(...r.errores);
    }
    if (entidad === "gasto_fijo") {
      const r = validarGastoFijo({ clase_flujo: campos.clase_flujo ?? null, cuenta_destino: null }, { cuentas: [] });
      if (!r.ok) errores.push(...r.errores);
    }
    // Un seguro nace con la respuesta: si la etiqueta sugerida ya es de otra fila, escribirla la
    // pisaría. La fila RESULTANTE la juzga `validarSeguro`, como `set-seguro`.
    if (entidad === "seguro") {
      if (seguros.some((x) => etiquetasEquivalentes(x.etiqueta, etiqueta))) errores.push("etiqueta-sugerida-ocupada");
      else {
        const r = validarSeguro(Object.fromEntries(Object.entries(campos).map(([c, v]) => [CAMPOS_SEGURO[c]?.columna ?? c, v])));
        if (!r.ok) errores.push(...r.errores);
      }
    }
    return { campos, cifras, espera: null, errores };
  }
  if (accion.tipo === "declaracion") {
    const pct = accion.clase === "nivel-de-ajuste" ? NIVELES_DE_AJUSTE.find((n) => n.nombre === valor)?.pct : valor;
    campos.pct = pct;
    errores.push(...erroresDeDeclaracion({ clase: accion.clase, mes: mesHoy, pct, declarado_en: hoy }, { hoy }));
    return { campos, cifras, espera: null, errores };
  }
  if (accion.tipo === "slot") {
    if (pregunta.tipo === "cifra") cifras.valor = POR_STDIN;
    else {
      campos.valor = valor;
      const r = validarSlotFill(accion.slot, valor);
      if (!r.ok) errores.push(...r.errores);
    }
    return { campos, cifras, espera: null, errores };
  }
  return { campos, cifras, espera: null, errores: ["error-no-catalogado"] };
}

/** La clave de una instancia de la entrevista: la pregunta y su sujeto (o ninguno). */
export const claveDeInstancia = (preguntaId, huella) => `${preguntaId}|${huella ?? ""}`;

/**
 * Juzga UN lote de respuestas (§asesor-A8.7: una llamada = un lote de hasta 12).
 *
 * @param {object} o
 * @param {Array<object>} o.respuestas    las del chat, crudas
 * @param {Array<object>} o.instancias    `huecosDeLaEntrevista` SIN suprimir (con `huella_identidad`)
 * @param {Map<string,{entidad:string, etiqueta:string, seudonimo:string|null}>} o.identidades  huella → sujeto
 * @param {{claves:Set<string>}} o.suprimidas
 * @param {string} o.hoy                  AAAA-MM-DD (local)
 * @param {Array<object>} [o.seguros]     las filas de `seguro` (una respuesta que da de alta uno no pisa otra)
 * @returns {Array<{pregunta_id:string|null, deuda:string|null, errores:string[], borrador:object|null}>}
 */
export function juzgarLote({ respuestas, instancias, identidades, suprimidas, hoy, seguros = [], origen = ORIGEN_POR_OMISION }) {
  const abiertas = new Set(instancias.map((x) => claveDeInstancia(x.pregunta.id, x.huella_identidad)));
  const vistas = new Set();
  const mesHoy = String(hoy).slice(0, 7);
  return respuestas.map((item) => {
    const r = item && typeof item === "object" && !Array.isArray(item) ? item : {};
    const pregunta = typeof r.pregunta_id === "string" ? preguntaPorId(r.pregunta_id) : null;
    const deudaDada = typeof r.deuda === "string" && RE_GENERICA.test(r.deuda) ? r.deuda : null;
    const salida = (errores, borrador = null, deuda = deudaDada) => ({
      // Lo que se ECHA de vuelta es sólo vocabulario cerrado: un id que no es del catálogo sale null.
      pregunta_id: pregunta ? pregunta.id : null,
      deuda,
      errores: [...new Set(errores.map(catalogado))],
      borrador,
    });
    if (!pregunta) return salida(["pregunta-desconocida"]);
    if (pregunta.tipo === "accion") return salida(["pregunta-de-accion"]);
    if (r.deuda != null && !deudaDada) return salida(["sujeto-no-generico"], null, null);

    // El sujeto: la huella fija la identidad; el seudónimo, si viene, tiene que seguir apuntando ahí.
    const huella = r.huella_identidad ?? null;
    const instanciasDeLaPregunta = instancias.filter((x) => x.pregunta.id === pregunta.id);
    // ¿La pregunta es sobre un sujeto? Lo dicen sus instancias abiertas; sin ninguna abierta, lo
    // dice la respuesta (y termina en `identidad-desconocida` o `hueco-no-esta-abierto`).
    const conSujeto = instanciasDeLaPregunta.length
      ? instanciasDeLaPregunta.some((x) => x.huella_identidad != null)
      : huella != null;
    let sujeto = null;
    if (conSujeto) {
      if (typeof huella !== "string" || !RE_HUELLA.test(huella)) return salida(["huella-requerida"]);
      sujeto = identidades.get(huella) ?? null;
      if (!sujeto) return salida(["identidad-desconocida"]);
      if (deudaDada && deudaDada !== sujeto.seudonimo) return salida(["seudonimo-cambio"]);
    } else if (huella != null) {
      return salida(["huella-no-aplica"]);
    }
    // La FORMA de la respuesta primero: una cifra tecleada en el chat se nombra como tal
    // (`cifra-por-stdin`) aunque el hueco ya no esté abierto, para que la costumbre no se instale.
    const n = normalizarRespuesta(pregunta, r.respuesta);
    if (!n.ok) return salida([n.error]);
    const clave = claveDeInstancia(pregunta.id, sujeto ? huella : null);
    if (vistas.has(clave)) return salida(["respuesta-repetida"]);
    vistas.add(clave);
    if (suprimidas.claves.has(clave)) return salida(["propuesta-ya-pendiente"]);
    if (!abiertas.has(clave)) return salida(["hueco-no-esta-abierto"]);
    const deuda = sujeto?.seudonimo ?? null;
    // «la-subo»: vale, y no hay nada que proponer (la póliza la sube el capitán en su terminal).
    if (n.valor === LA_SUBO) return salida([], null, deuda);
    const accion = accionDe(pregunta);
    if (!accion) return salida(["error-no-catalogado"]);
    const entidad = sujeto?.entidad ?? pregunta.entidad ?? null;
    const etiqueta = sujeto?.etiqueta ?? pregunta.etiqueta_sugerida ?? null;
    const { campos, cifras, espera, errores } = camposDePuerta(pregunta, accion, { entidad, etiqueta, valor: n.valor, mesHoy, hoy, seguros });
    if (errores.length) return salida(errores, null, deuda);
    return salida([], {
      version: VERSION_PROPUESTA, origen,
      pregunta_id: pregunta.id, bloque: pregunta.bloque,
      entidad, etiqueta, seudonimo: deuda, huella_identidad: sujeto ? huella : null,
      accion, respuesta: n.valor, campos, cifras,
      fuente: FUENTE_DE_PROPUESTA, espera,
      validacion: { ok: true, errores: [] },
      estado: "pendiente",
    }, deuda);
  });
}

// ── la forma del ARCHIVO ────────────────────────────────────────────────────────────────────
const CLAVES_DE_PROPUESTA = Object.freeze([
  "version", "id", "creado_en", "origen", "pregunta_id", "bloque", "entidad", "etiqueta", "seudonimo",
  "huella_identidad", "accion", "respuesta", "campos", "cifras", "fuente", "espera", "validacion",
  "estado", "cambiado_en", "ultimo_intento", "huella",
]);
const OPCIONALES = new Set(["cambiado_en", "ultimo_intento"]);
const RE_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;
const RE_CORTO = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;

function valorCerrado(v) {
  if (typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v !== "string") return false;
  return RE_CORTO.test(v) || RE_MES.test(v) || RE_FECHA.test(v);
}

/**
 * Valida un archivo de propuesta YA parseado. Fail-closed. `null` si vale, o el motivo. La corren
 * el servidor antes de escribir, el disco al leer y `aplicar` antes de mostrar.
 */
export function validarPropuesta(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return "propuesta-no-es-objeto";
  for (const k of Object.keys(p)) if (!CLAVES_DE_PROPUESTA.includes(k)) return "clave-no-autorizada";
  for (const k of CLAVES_DE_PROPUESTA) if (!OPCIONALES.has(k) && !(k in p)) return "clave-ausente";
  if (p.version !== VERSION_PROPUESTA) return "version-desconocida";
  if (!RE_PROPUESTA.test(String(p.id))) return "id-invalido";
  if (!RE_TS.test(String(p.creado_en))) return "creado-en-invalido";
  if (!ORIGENES_LEIBLES.includes(p.origen)) return "origen-invalido";
  if (p.fuente !== FUENTE_DE_PROPUESTA) return "fuente-invalida";
  const pregunta = preguntaPorId(p.pregunta_id);
  if (!pregunta || pregunta.bloque !== p.bloque) return "pregunta-desconocida";
  if (!ESTADOS_GUARDADOS.includes(p.estado)) return "estado-invalido";
  if (p.huella_identidad !== null && !RE_HUELLA.test(String(p.huella_identidad))) return "huella-identidad-invalida";
  if (p.seudonimo !== null && !RE_GENERICA.test(String(p.seudonimo))) return "seudonimo-invalido";
  if (p.entidad !== null && !/^[a-z_]+$/.test(String(p.entidad))) return "entidad-invalida";
  if (p.etiqueta !== null && (typeof p.etiqueta !== "string" || p.etiqueta.trim() === "")) return "etiqueta-invalida";
  const a = p.accion;
  const formaAccion = a && typeof a === "object" && (
    (a.tipo === "mantenimiento" && typeof a.sub === "string" && Object.keys(a).length === 2)
    || (a.tipo === "declaracion" && Object.hasOwn(FORMA_DE_CLASE, a.clase) && Object.keys(a).length === 2)
    || (a.tipo === "slot" && typeof a.slot === "string" && Object.keys(a).length === 2)
    || (a.tipo === "extension" && typeof a.id === "string" && Object.keys(a).length === 2));
  if (!formaAccion) return "accion-invalida";
  if ((a.tipo === "extension") !== (p.espera != null)) return "espera-invalida";
  for (const bolsa of ["campos", "cifras"]) {
    const b = p[bolsa];
    if (!b || typeof b !== "object" || Array.isArray(b)) return `${bolsa}-invalidos`;
    for (const k of Object.keys(b)) if (!/^[a-z_]+$/.test(k)) return `${bolsa}-invalidos`;
  }
  for (const [k, v] of Object.entries(p.cifras)) {
    if (v !== POR_STDIN) return "cifra-en-el-archivo";
    if (k in p.campos) return "campo-duplicado";
  }
  for (const [k, v] of Object.entries(p.campos)) {
    if (esCampoDeDinero(a, p.entidad, k)) return "cifra-en-el-archivo";
    if (!valorCerrado(v)) return "valor-no-cerrado";
  }
  if (!valorCerrado(p.respuesta)) return "valor-no-cerrado";
  if (typeof p.respuesta === "number" && pregunta.tipo === "cifra") return "cifra-en-el-archivo";
  if (!p.validacion || p.validacion.ok !== true || !Array.isArray(p.validacion.errores) || p.validacion.errores.length) return "validacion-invalida";
  if (p.cambiado_en !== undefined && !RE_TS.test(String(p.cambiado_en))) return "cambiado-en-invalido";
  if (p.ultimo_intento !== undefined) {
    const u = p.ultimo_intento;
    if (!u || !RE_TS.test(String(u.en)) || !Number.isInteger(u.exit) || Object.keys(u).length !== 2) return "ultimo-intento-invalido";
  }
  if (!RE_HUELLA.test(String(p.huella))) return "huella-invalida";
  return null;
}

/** JSON con las claves ORDENADAS (recursivo): la huella no depende del orden de escritura. */
function canonico(v) {
  if (Array.isArray(v)) return `[${v.map(canonico).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

/** HMAC del archivo entero menos su propia huella, con la clave de la bitácora (`data/asesor/clave`). */
export function huellaDePropuesta(p, clave) {
  if (typeof clave !== "string" || clave.length < 32) throw new Error("clave-de-propuesta-invalida");
  const { huella: _h, ...resto } = p;
  return `hmac-sha256:${createHmac("sha256", clave).update(`propuesta\0${canonico(resto)}`, "utf8").digest("hex")}`;
}

/** ¿La huella guardada es la de su contenido? Un archivo editado a mano no la reproduce. */
export const propuestaIntacta = (p, clave) => typeof p?.huella === "string" && p.huella === huellaDePropuesta(p, clave);

/**
 * Completa un borrador juzgado: id, fecha de creación y huella. `creado_en` llega ya redactada
 * (`marcaDeTiempo` de la bitácora, la hora LOCAL del capitán): importarla acá cerraría un ciclo
 * (`bitacora.mjs` importa las herramientas, que importan este módulo).
 */
export function sellarPropuesta(borrador, { id, creado_en, clave }) {
  const sin = { ...borrador, id, creado_en };
  const ordenada = Object.fromEntries(CLAVES_DE_PROPUESTA.filter((k) => k in sin).map((k) => [k, sin[k]]));
  return { ...ordenada, huella: huellaDePropuesta({ ...ordenada, huella: null }, clave) };
}

// ── estado en el tiempo ─────────────────────────────────────────────────────────────────────

/** ¿La propuesta espera una extensión que TODAVÍA no tiene puerta? Entonces no caduca. */
export function esperaVigente(p) {
  if (!p?.espera) return false;
  const pregunta = preguntaPorId(p.pregunta_id);
  return Boolean(pregunta?.puertas.some((x) => x.tipo === "extension" && x.id === p.espera));
}

/** Cuándo caduca (ms), o null si no caduca. */
export function caducaEn(p) {
  if (p.estado !== "pendiente" || esperaVigente(p)) return null;
  const t = Date.parse(p.creado_en);
  return Number.isFinite(t) ? t + CADUCA_DIAS_PROPUESTA * DIA_MS : 0;
}

/** El estado que se DICE hoy: una pendiente vieja es `caducada` (salvo que espere su extensión). */
export function estadoEfectivo(p, ahora) {
  const limite = caducaEn(p);
  if (limite === null) return p.estado;
  return ahora.getTime() > limite ? "caducada" : "pendiente";
}

/** Qué instancias de la entrevista NO se vuelven a preguntar (ver la cabecera). */
export function instanciasSuprimidas(propuestas = [], ahora = new Date()) {
  const claves = new Set();
  for (const p of propuestas) {
    if (estadoEfectivo(p, ahora) === "pendiente") claves.add(claveDeInstancia(p.pregunta_id, p.huella_identidad));
  }
  return { claves };
}

/** Conteos por estado (para `propuestas-pendientes`): sólo números. */
export function conteosDePropuestas(propuestas = [], ahora = new Date()) {
  const por_estado = Object.fromEntries(ESTADOS_DE_PROPUESTA.map((e) => [e, 0]));
  let n_caducan_en_7_dias = 0;
  const horizonte = ahora.getTime() + CADUCA_DIAS_PROPUESTA * DIA_MS;
  for (const p of propuestas) {
    const e = estadoEfectivo(p, ahora);
    por_estado[e]++;
    const limite = caducaEn(p);
    if (e === "pendiente" && limite !== null && limite <= horizonte) n_caducan_en_7_dias++;
  }
  return { por_estado, n_caducan_en_7_dias };
}

/** El cambio de estado (SÓLO desde `ops/asesor.sh`), con la huella recalculada. */
export function conEstado(p, estado, { en, clave, intento = null }) {
  if (!ESTADOS_GUARDADOS.includes(estado)) throw new Error("estado-invalido");
  if (!RE_TS.test(String(en))) throw new Error("marca-de-tiempo-invalida");
  const nueva = { ...p, estado, cambiado_en: en };
  if (intento) nueva.ultimo_intento = { en, exit: intento.exit };
  const ordenada = Object.fromEntries(CLAVES_DE_PROPUESTA.filter((k) => k in nueva).map((k) => [k, nueva[k]]));
  return { ...ordenada, huella: huellaDePropuesta({ ...ordenada, huella: null }, clave) };
}

// ── la invocación de la puerta (lo que el capitán habría tecleado) ─────────────────────────

const banderaDe = (campo) => campo.replace(/_/g, "-");

/**
 * Arma la invocación de la puerta de SIEMPRE. Las cifras llegan de la terminal (`cifras`, campo →
 * texto tecleado); sin ellas se usa `marcador` (lo que la pantalla muestra antes de pedirlas).
 * @returns {{tipo:"puerta", argv:string[], stdin:string|null}|{tipo:"sin-puerta", espera:string}}
 */
export function invocacionDePuerta(p, { cifras = {}, marcador = null, hoy, db, store }) {
  const a = p.accion;
  if (a.tipo === "extension") return { tipo: "sin-puerta", espera: p.espera };
  const cifra = (c) => (Object.hasOwn(cifras, c) ? String(cifras[c]) : marcador ?? "");
  if (a.tipo === "mantenimiento") {
    const pregunta = preguntaPorId(p.pregunta_id);
    const puerta = pregunta.puertas[0];
    const banderas = new Set(puerta.banderas);
    const argv = [a.sub, "--etiqueta", p.etiqueta];
    const tocados = [];
    let stdin = null;
    for (const [c, v] of Object.entries(p.campos)) { tocados.push(c); argv.push(`--${banderaDe(c)}`, String(v)); }
    for (const c of Object.keys(p.cifras)) {
      // El campo que la puerta lee por STDIN (el objetivo de `set-meta`, §horizontes-H2) va por la
      // tubería y jamás como argumento: así lo aplicado deja los MISMOS bytes que la puerta directa.
      if (c === puerta.stdin) { stdin = `${cifra(c)}\n`; continue; }
      tocados.push(c); argv.push(`--${banderaDe(c)}`, cifra(c));
    }
    for (const c of tocados) if (!banderas.has(banderaDe(c))) throw new Error(`bandera-fuera-de-la-puerta:${c}`);
    // `seguro.estado` no es campo verificable pero SÍ lleva fuente y fecha (`set-seguro`: el
    // `no-contratado` caduca al año, D-E (a)); sin `--fuente` no quedaría ni la marca que caduca.
    const conFuente = (c) => Object.hasOwn(CAMPOS[p.entidad] ?? {}, c) || (p.entidad === "seguro" && c === "estado");
    if (tocados.some(conFuente)) argv.push("--fuente", FUENTE_DE_PROPUESTA);
    argv.push("--db", db, "--store", store);
    return { tipo: "puerta", argv, stdin };
  }
  if (a.tipo === "declaracion") {
    // El porcentaje viaja por STDIN, como en `ops/presupuesto.sh declarar`: una sola forma de entrada.
    return { tipo: "puerta", argv: ["set-declaracion", "--clase", a.clase, "--mes", String(hoy).slice(0, 7), "--fecha", hoy, "--db", db], stdin: `${p.campos.pct}\n` };
  }
  if (a.tipo === "slot") {
    const valor = Object.hasOwn(p.cifras, "valor") ? cifra("valor") : String(p.campos.valor);
    return { tipo: "puerta", argv: ["slot-set", "--slot", a.slot, "--valor", valor, "--db", db, "--store", store], stdin: null };
  }
  throw new Error("accion-invalida");
}

/** Las líneas que `aplicar` muestra en `/dev/tty`: la propuesta ENTERA (§asesor-A8.6, paso 2). */
export function lineasDePropuesta(p, { hoy, db, store, cli = "node scripts/onboarding-mantenimiento.mjs" }) {
  const pregunta = preguntaPorId(p.pregunta_id);
  const inv = invocacionDePuerta(p, { marcador: "<la tecleas ahora>", hoy, db, store });
  const comillas = (x) => (/^[A-Za-z0-9_./:@%+=,-]+$/.test(x) ? x : `"${x.replace(/(["\\$`])/g, "\\$1")}"`);
  const comando = inv.tipo === "puerta"
    ? `${inv.stdin ? `printf '%s\\n' ${comillas(inv.stdin.trim())} | ` : ""}${cli} ${inv.argv.map(comillas).join(" ")}`
    : `ninguno todavía: espera la extensión ${inv.espera} (su puerta no existe)`;
  return [
    `PROPUESTA ${p.id} — nacida en el chat del CFO (Claude Desktop o «Tu semana») el ${String(p.creado_en).slice(0, 10)}: si no lo dijiste, descarta`,
    `pregunta: ${pregunta?.texto ?? p.pregunta_id}`,
    `respuesta: ${p.respuesta}`,
    `sobre: ${p.entidad ?? "el hogar"}${p.etiqueta ? ` «${p.etiqueta}»` : ""}${p.seudonimo ? ` (${p.seudonimo} en el chat)` : ""}`,
    `va a correr: ${comando}`,
    `fuente: ${p.fuente} (registra, no verifica)`,
    ...(Object.keys(p.cifras).length ? [`cifras que vas a teclear ahora: ${Object.keys(p.cifras).join(", ")}`] : []),
  ];
}
