// PP3 · SPEC-onboarding§puesta-a-punto. PURO: ordena I1, no crea pendientes ni resuelve datos.
import { normalizarEtiqueta } from "./identidad-entidad.mjs";
import { fuentesDeCampo } from "./plan-verificacion.mjs";
import { ACTOS_DE_RESOLUCION } from "./dato-resolucion.mjs";
import { mesCorto } from "./nombres-del-hogar.mjs";
import { ENTIDADES_CON_FICHA, ETAPAS } from "./puesta-a-punto.mjs";
import { FUENTES_DE_PENDIENTES, esperaPapel } from "./pendientes-datos.mjs";

export const PASOS_DE_CUENTA = Object.freeze(["estados", "saldo-hoy", "confirmar"]);
// Excepción guiada de PP0: el editor avanzado admite portal; la pista pide estos datos al estado.
const CAMPOS_DEL_CORTE = Object.freeze({ tarjeta: ["saldo", "pago_minimo"] });
const ENTIDADES_DEL_HOGAR = ["gasto_fijo", "ingreso", "prestacion", "evento", "seguro", "meta"];
const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const identidad = (o) => JSON.stringify([o.entidad, normalizarEtiqueta(o.etiqueta)]);
const porClave = (a, b) => a.clave.localeCompare(b.clave);
const esDelCorte = (p) => CAMPOS_DEL_CORTE[p.objeto.entidad]?.includes(p.alcance) === true;
const fuentesDePendiente = (p) => p.clase === "dato" || p.causa === "esperando-documento"
  ? fuentesDeCampo(p.objeto.entidad, p.alcance) : null;

/**
 * «AL DÍA» (D1 del capitán, 2026-12-01; recibo 0424): todos los estados exigibles cargados y todas las
 * variables CONTESTADAS, por tu respuesta o por un papel. El juez (`esperaPapel`) vive en
 * `pendientes-datos.mjs`, donde también cuentan el tablero y sus chips.
 */
export { esperaPapel };

/** Las marcas del medidor por paso (D2 = b): hecho ✓ · falta ● · no aplica — · ⊘ sin lista leída. */
export const MARCAS_DE_PASO = Object.freeze(["hecho", "falta", "no-aplica", "desconocido"]);

/**
 * Tabla clase/causa/campo → paso. `lector_estados` es capacidad explícita del inventario,
 * jamás inferida de una fuente admisible, del titular o del permiso `solo-capitan`.
 * null = defecto visible. Un préstamo sin lector conserva su espera en confirmar, sin promesa
 * de extracción. Los campos reservados al corte NUNCA se convierten en pregunta manual.
 */
export function pasoDePendiente(p, { lector_estados = null } = {}) {
  const fuentes = fuentesDePendiente(p);
  if (p.clase === "estado") return lector_estados === true ? "estados" : lector_estados === false ? "confirmar" : null;
  if (!["dato", "documento", "titular", "vinculo"].includes(p.clase)) return null;
  // D1 (recibo 0423): una DIFERENCIA no es una pregunta sobre el corte, es elegir entre dos valores ya
  // dichos (tu saldo de hoy y el estado que lo cubre): se elige lado a lado en confirmar (C05/C06).
  if (p.causa === "diferencia-de-fuentes") return fuentes ? "confirmar" : null;
  if ((p.clase === "dato" || p.causa === "esperando-documento")
    && (esDelCorte(p) || fuentes?.length === 1 && fuentes[0] === "estado-de-cuenta")) {
    return lector_estados === true ? "estados" : null;
  }
  if (p.clase === "titular" || p.clase === "vinculo" || p.clase === "documento") return "confirmar";
  if (p.causa === "saldo-hoy-en-espera") return "saldo-hoy";
  if (p.causa === "compra-por-confirmar") return "confirmar";
  if (!["dato-por-confirmar", "diferencia-de-fuentes"].includes(p.causa)) return null;
  // El día del préstamo es manual y no verificable: no tiene entrada en FUENTES_POR_CAMPO.
  return fuentes || p.objeto.entidad === "prestamo" && p.alcance === "dia_pago" ? "confirmar" : null;
}

function detallar(p, lector) {
  const fuentes = fuentesDePendiente(p);
  return { ...p, fuentes: fuentes ? [...fuentes] : null,
    actos: p.causa === "diferencia-de-fuentes" ? [...ACTOS_DE_RESOLUCION] : [],
    sin_lector: p.clase === "estado" && lector === false, espera_papel: esperaPapel(p) };
}

// Un mes «falta-descargar» se baja del portal; los demás (por cargar, de imagen, lectura por revisar)
// ya están en la Mac: el paso los nombra aparte para no pedir bajar lo que ya está (recibo 0421).
// `por_hacer` cuenta lo que pide algo de ti; `esperan_papel`, lo contestado que espera su papel (D1).
// `corte_sin_leer` (P4, recibo 0425): con todos sus estados ya cargados, los datos del corte que aún
// faltan —el lector no los leyó—, para decirlo en vez de pedir otra vez el estado.
function componerPaso(paso, pendientes) {
  const deMes = paso === "estados" ? pendientes.filter((p) => p.clase === "estado" && RE_MES.test(p.alcance)) : [];
  const periodos = [...new Set(deMes.map((p) => p.alcance))].sort();
  const por_hacer = pendientes.filter((p) => !p.espera_papel).length;
  const sinEstados = !pendientes.some((p) => p.clase === "estado");
  return { paso, n: pendientes.length, por_hacer, esperan_papel: pendientes.length - por_hacer,
    marca: por_hacer ? "falta" : "hecho", pendientes,
    meses: periodos.map((periodo) => ({ periodo, nombre: mesCorto(periodo),
      en_disco: deMes.some((p) => p.alcance === periodo && p.motivo !== "falta-descargar") })),
    sin_mes: paso === "estados" && pendientes.some((p) => p.clase === "estado" && !RE_MES.test(p.alcance)),
    corte_sin_leer: paso === "estados" && sinEstados
      ? [...new Set(pendientes.filter((p) => p.clase === "dato" && !p.espera_papel).map((p) => p.alcance))].sort() : [] };
}

/**
 * EL MEDIDOR de una cuenta (D2 = b): los tres pasos, siempre, cada uno con su marca. Un paso con
 * pendientes dice su `marca` (falta si algo pide de ti, hecho si sólo espera papel); sin pendientes,
 * `estados` está hecho si la cuenta tiene lector y no aplica si no (un préstamo), `saldo-hoy` no
 * aplica (es opcional: sólo aparece con una espera de I7) y `confirmar` está hecho. Sin la lista leída
 * no se afirma ✓: ⊘.
 */
function medidorDe(pasos, lector, leida) {
  return PASOS_DE_CUENTA.map((paso) => {
    const s = pasos.find((x) => x.paso === paso);
    if (s) return { paso, marca: s.marca, por_hacer: s.por_hacer, esperan_papel: s.esperan_papel };
    const marca = paso === "saldo-hoy" || (paso === "estados" && lector !== true) ? "no-aplica" : leida ? "hecho" : "desconocido";
    return { paso, marca, por_hacer: 0, esperan_papel: 0 };
  });
}

/**
 * `pendientes`: resultado COMPLETO de componerPendientesDatos, sin filtrar por persona.
 * `cuentas`: inventario activo, sin valores: [{entidad, etiqueta, titular, lector_estados:boolean}].
 * Permite nombrar al día las cuentas sin pendientes; una lista de pendientes sola no las conoce.
 * El caller deriva la capacidad del lector disponible. Omitirla no promete leer estados.
 * No guarda filtro, sesión ni permisos: cada pendiente conserva los de I1. PP4 compone la vista.
 *
 * Partición exhaustiva: cuentas.pasos + del_hogar + sin_paso = I1, con las MISMAS claves.
 * `sin_paso` expone un objeto sin vínculo o una regla sin soporte, nunca lo pierde ni lo da por
 * resuelto. Del hogar sólo contiene datos del plan, no carpetas ambiguas ni tareas documentales.
 */
export function componerPasosDeCuenta(pendientes, { cuentas = [] } = {}) {
  const desconocidas = pendientes?.desconocidas ?? [...FUENTES_DE_PENDIENTES];
  const leida = pendientes != null && pendientes.n !== null && desconocidas.length === 0
    && pendientes.estado !== "desconocido" && pendientes.estado !== "sin-datos";
  const grupos = new Map();
  for (const c of cuentas) {
    const objeto = { entidad: c.entidad, etiqueta: normalizarEtiqueta(c.etiqueta) };
    if (!ENTIDADES_CON_FICHA.includes(c.entidad)) throw new Error("inventario-no-es-cuenta");
    const k = identidad(objeto);
    if (grupos.has(k)) throw new Error("cuenta-duplicada");
    grupos.set(k, { objeto, titular: c.titular, lector_estados: c.lector_estados ?? null, pendientes: [] });
  }
  const del_hogar = [], sin_paso = [];
  for (const p of [...(pendientes?.lista ?? [])].sort(porClave)) {
    if (ENTIDADES_CON_FICHA.includes(p.objeto.entidad)) {
      const k = identidad(p.objeto);
      if (!grupos.has(k)) grupos.set(k, { objeto: { ...p.objeto, etiqueta: normalizarEtiqueta(p.objeto.etiqueta) },
        titular: p.titular, lector_estados: null, pendientes: [] });
      grupos.get(k).pendientes.push(p);
    } else if (ENTIDADES_DEL_HOGAR.includes(p.objeto.entidad) && p.clase === "dato" && (fuentesDePendiente(p) || p.causa === "objeto-faltante")) {
      // P8 (recibo 0426): un dato del plan que FALTA entero (sin ningún ingreso) también es «Del hogar».
      // El dato del hogar ya contestado también espera papel sin pedir nada (D1).
      del_hogar.push(detallar(p, null));
    } else sin_paso.push({ ...p, defecto: "objeto-sin-paso" });
  }
  const salida = [...grupos.values()].sort((a, b) => identidad(a.objeto).localeCompare(identidad(b.objeto))).map((c) => {
    const porPaso = new Map(PASOS_DE_CUENTA.map((paso) => [paso, []]));
    let defectos = 0;
    for (const p of c.pendientes) {
      const paso = pasoDePendiente(p, c);
      if (paso === null) { sin_paso.push({ ...p, defecto: "pendiente-sin-paso" }); defectos++; }
      else porPaso.get(paso).push(detallar(p, c.lector_estados));
    }
    // P4: «el lector no lo leyó» sólo se afirma con la lista leída y la carpeta de la cuenta sin dudas:
    // sin cobertura o sin vínculo, que no haya estados pendientes no prueba que estén cargados.
    const sinDudas = leida && !c.pendientes.some((p) => p.clase === "vinculo");
    const pasos = PASOS_DE_CUENTA.filter((paso) => porPaso.get(paso).length).map((paso) => componerPaso(paso, porPaso.get(paso)))
      .map((s) => (s.corte_sin_leer.length && !sinDudas ? { ...s, corte_sin_leer: [] } : s));
    const por_hacer = pasos.reduce((a, s) => a + s.por_hacer, 0);
    return { objeto: c.objeto, titular: c.titular, lector_estados: c.lector_estados,
      // D1: «al día» = nada por hacer (lo que sólo espera papel no cuenta); sin lista leída no se afirma.
      estado: defectos ? "defecto" : !leida ? "desconocido" : por_hacer ? "pendiente" : "al-dia",
      n: c.pendientes.length, por_hacer, esperan_papel: c.pendientes.length - defectos - por_hacer,
      pasos, medidor: medidorDe(pasos, c.lector_estados, leida && !defectos) };
  });
  return { estado: sin_paso.length ? "defecto" : pendientes?.estado ?? "desconocido",
    desconocidas: [...desconocidas], n: pendientes?.n ?? null, cuentas: salida, del_hogar, sin_paso: sin_paso.sort(porClave) };
}

/**
 * «SIGUE» (D2 = b, P7; recibo 0424): lo siguiente que PUEDES hacer hoy, no el primer pendiente de la
 * lista. Recibe la vista de I2 —cuentas ya filtradas por persona, con la `etapa` de cada pendiente—
 * y devuelve `{tipo:"paso", cuenta, paso}` o `{tipo:"tarea", tarea}` (del hogar o por revisar), o null.
 * Lo que sólo espera papel no es trabajo; un paso de estados cuyo único pendiente es un dato del corte
 * que el lector no leyó (`corte_sin_leer`) va al final: su salida no depende de ti hoy. Entre los demás
 * manda la etapa de I2 (lo que el tablero necesita hoy primero) y, a la par, el nombre (como en I2).
 */
export function elegirSigue({ cuentas = [], del_hogar = [], sin_paso = [] } = {}, { foco = null } = {}) {
  const etapa = (p) => { const i = ETAPAS.indexOf(p.etapa); return i < 0 ? ETAPAS.length : i; };
  // Al volver de un pendiente que sigue abierto («Aquí te quedaste»), se sigue en SU paso.
  for (const cuenta of foco ? cuentas : []) {
    const paso = (cuenta.pasos ?? []).find((s) => (s.pendientes ?? []).some((p) => p.clave === foco && !esperaPapel(p)));
    if (paso) return { tipo: "paso", cuenta, paso, foco };
  }
  const candidatos = [];
  cuentas.forEach((cuenta, i) => {
    for (const paso of cuenta.pasos ?? []) {
      const trabajo = (paso.pendientes ?? []).filter((p) => !esperaPapel(p));
      if (!trabajo.length) continue;
      candidatos.push({ tipo: "paso", cuenta, paso, rango: Math.min(...trabajo.map(etapa)), atascado: (paso.corte_sin_leer ?? []).length > 0,
        nombre: String(cuenta.etiqueta ?? cuenta.objeto?.etiqueta ?? ""), orden: i });
    }
  });
  [...del_hogar, ...sin_paso].filter((t) => !esperaPapel(t)).forEach((tarea, i) => {
    candidatos.push({ tipo: "tarea", tarea, rango: etapa(tarea), atascado: false, nombre: String(tarea.etiqueta ?? tarea.objeto?.etiqueta ?? ""), orden: cuentas.length + i });
  });
  // El desempate es el de I2: por nombre, y luego el orden de los pasos de cada cuenta.
  candidatos.sort((a, b) => Number(a.atascado) - Number(b.atascado) || a.rango - b.rango || a.nombre.localeCompare(b.nombre) || a.orden - b.orden);
  const c = candidatos[0];
  return !c ? null : c.tipo === "paso" ? { tipo: "paso", cuenta: c.cuenta, paso: c.paso } : { tipo: "tarea", tarea: c.tarea };
}
