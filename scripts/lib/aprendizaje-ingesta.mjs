// aprendizaje-ingesta — el registro de APRENDIZAJE del carril manual de ingesta, del lado PURO:
// construcción y validación de eventos, y la agregación del resumen. Sin disco, sin base, sin CLI.
//
// ─── QUÉ GUARDA, Y QUÉ NO ─────────────────────────────────────────────────────────────────────
// Cada evento es UN hecho de aprendizaje: causa (uno de CINCO modos cerrados), operación
// (agregar/sustituir), dirección contable, referencia opaca de la fila, componente de aserción
// (nombre, jamás valor) y —para los dos modos de lectura errónea— el DELTA DE GLIFOS (un glifo por
// lado o la marca de ausencia). NO existen importe, descripción, fecha financiera, token completo
// ni motivo libre: la AUSENCIA de esas claves es estructural y se valida (ver `validarEvento`).
// Para `direccion-mal-leida` la FORMA es la dirección corregida (la de origen es su contraria) y
// UN bit, `ancla_de_clase`: si la clase de la fila salió de un ANCLA de la tabla de composición
// del perfil (1), de su default (0), o si el perfil no clasifica por tabla (null).
//
// ─── EL RESUMEN ───────────────────────────────────────────────────────────────────────────────
// Agrupa por causa. Cuenta sólo eventos con `decidido_por_capitan = 1`: la doble lectura y la
// reconstrucción automática conservan sus huellas propias, pero no contaminan la medición de lo
// que el capitán tuvo que corregir. Incluye los ceros, declara el empate, y dice `sin-datos`
// cuando no hay registros — un cero presentado como aprendizaje medido es una mentira
// tranquilizadora.

import { MODOS_DE_FALLO, OPERACION_DE_MODO, DIRECCIONES, CAMPOS_ASERCION } from "./correccion-manual.mjs";

export const MODOS_EN_ORDEN = ["fila-ausente", "importe-mal-leido", "fecha-mal-leida", "sin-asercion", "direccion-mal-leida"];

/** Claves que un evento puede llevar. Cualquier otra es un campo que no pertenece al corpus. */
const CLAVES_PERMITIDAS = new Set([
  "creado_en", "perfil", "fila_ref", "modo_fallo", "operacion", "direccion", "campo_asercion",
  "delta_glifos", "n_cambios_glifo", "campos_provistos", "ancla_de_clase", "fuente_estado", "decidido_por_capitan",
  "asercion_posible", "cuadre_exacto", "composicion_cierra",
]);

/** Claves PROHIBIDAS por nombre: un dato financiero jamás puede entrar a esta tabla. */
const CLAVES_PROHIBIDAS = [
  "importe", "importe_centavos", "monto", "monto_centavos", "descripcion",
  "fecha", "fecha_movimiento", "token", "token_anterior", "token_posterior", "contexto", "motivo", "nota",
];

const TIPOS_DE_GLIFO = new Set(["sustitucion", "insercion", "supresion"]);

/**
 * Construye los eventos de aprendizaje desde los hechos que produjo `planDeCorreccionManual`.
 * Las tres postcondiciones (asercion/cuadre/composición) y las dos marcas humanas
 * (fuente_estado, decidido_por_capitan) van SIEMPRE a 1: una fila persistida es, por
 * construcción, una corrección que el capitán confirmó y que pasó los tres jueces.
 */
export function construirEventosDeAprendizaje(hechos, { perfil, creado_en }) {
  return (hechos || []).map((h) => validarEvento({
    creado_en,
    perfil,
    fila_ref: h.fila_ref ?? null,
    modo_fallo: h.modo_fallo,
    operacion: h.operacion,
    direccion: h.direccion ?? null,
    campo_asercion: h.campo_asercion ?? null,
    delta_glifos: JSON.stringify(h.delta_glifos || []),
    n_cambios_glifo: h.n_cambios_glifo ?? 0,
    campos_provistos: h.campos_provistos ? JSON.stringify(h.campos_provistos) : null,
    ancla_de_clase: h.ancla_de_clase ?? null,
    fuente_estado: 1,
    decidido_por_capitan: 1,
    asercion_posible: 1,
    cuadre_exacto: 1,
    composicion_cierra: 1,
  }));
}

/**
 * Valida un evento: vocabulario cerrado y AUSENCIA de datos sensibles. Es el guard contra el
 * drift: un evento que traiga un campo que no pertenece al corpus se RECHAZA con su nombre.
 * @returns {object} el mismo evento, si pasa; LANZA con motivo si no.
 */
export function validarEvento(e) {
  for (const k of Object.keys(e)) {
    if (!CLAVES_PERMITIDAS.has(k)) throw new Error(`aprendizaje-ingesta: campo no permitido: ${k}`);
    if (CLAVES_PROHIBIDAS.includes(k)) throw new Error(`aprendizaje-ingesta: campo sensible prohibido: ${k}`);
  }
  if (!MODOS_DE_FALLO.has(e.modo_fallo)) throw new Error(`aprendizaje-ingesta: modo_fallo desconocido: ${e.modo_fallo}`);
  if (e.operacion !== "agregar" && e.operacion !== "sustituir") throw new Error(`aprendizaje-ingesta: operacion desconocida: ${e.operacion}`);
  if (e.operacion !== OPERACION_DE_MODO[e.modo_fallo]) throw new Error(`aprendizaje-ingesta: operacion '${e.operacion}' no corresponde a '${e.modo_fallo}'`);
  if (e.direccion != null && !DIRECCIONES.has(e.direccion)) throw new Error(`aprendizaje-ingesta: direccion desconocida: ${e.direccion}`);
  if (e.campo_asercion != null && !CAMPOS_ASERCION.has(e.campo_asercion)) throw new Error(`aprendizaje-ingesta: campo de asercion desconocido: ${e.campo_asercion}`);

  const delta = parseDeltaDeGlifos(e.delta_glifos);
  if (delta.length !== e.n_cambios_glifo) throw new Error(`aprendizaje-ingesta: n_cambios_glifo (${e.n_cambios_glifo}) no coincide con delta_glifos (${delta.length})`);
  // Causas sin GLIFO que corregir ⇒ delta vacío; de lectura errónea de un token ⇒ al menos uno.
  // `direccion-mal-leida` cae del primer lado: el signo mal leído nunca llegó a ser un glifo.
  if (e.modo_fallo === "fila-ausente" || e.modo_fallo === "sin-asercion" || e.modo_fallo === "direccion-mal-leida") {
    if (delta.length !== 0) throw new Error(`aprendizaje-ingesta: ${e.modo_fallo} no puede llevar delta de glifos`);
  } else {
    if (delta.length === 0) throw new Error(`aprendizaje-ingesta: ${e.modo_fallo} exige al menos un cambio de glifo`);
  }
  if (e.ancla_de_clase != null && e.ancla_de_clase !== 0 && e.ancla_de_clase !== 1) {
    throw new Error(`aprendizaje-ingesta: ancla_de_clase no es 0, 1 ni null: ${e.ancla_de_clase}`);
  }
  if (e.ancla_de_clase != null && e.modo_fallo !== "direccion-mal-leida") {
    throw new Error(`aprendizaje-ingesta: ancla_de_clase sólo pertenece a direccion-mal-leida, no a ${e.modo_fallo}`);
  }
  if (e.modo_fallo === "direccion-mal-leida" && (e.fila_ref == null || e.direccion == null)) {
    throw new Error("aprendizaje-ingesta: direccion-mal-leida exige su fila y su dirección corregida");
  }
  if (e.campos_provistos != null) {
    const cp = JSON.parse(e.campos_provistos);
    if (typeof cp !== "object" || cp === null || Array.isArray(cp)) throw new Error("aprendizaje-ingesta: campos_provistos no es un objeto");
    for (const [k, v] of Object.entries(cp)) if (typeof v !== "boolean") throw new Error(`aprendizaje-ingesta: campos_provistos.${k} no es booleano`);
  }
  return e;
}

/**
 * `delta_glifos` serializado → lista de cambios unitarios, validando que cada uno lleva UN glifo
 * por lado o la marca de ausencia. Un cambio con más de un glifo es un token disfrazado, y se
 * rechaza. Este es el guard que hace IMPOSIBLE reconstruir el token desde el delta.
 */
export function parseDeltaDeGlifos(json) {
  let arr;
  try { arr = JSON.parse(json || "[]"); } catch { throw new Error("aprendizaje-ingesta: delta_glifos no es JSON válido"); }
  if (!Array.isArray(arr)) throw new Error("aprendizaje-ingesta: delta_glifos no es una lista");
  for (const c of arr) {
    if (typeof c !== "object" || c === null) throw new Error("aprendizaje-ingesta: cambio de glifo no es un objeto");
    if (!TIPOS_DE_GLIFO.has(c.tipo)) throw new Error(`aprendizaje-ingesta: tipo de glifo desconocido: ${c.tipo}`);
    const deOk = c.de == null || (typeof c.de === "string" && Array.from(c.de).length === 1);
    const aOk = c.a == null || (typeof c.a === "string" && Array.from(c.a).length === 1);
    if (!deOk || !aOk) throw new Error("aprendizaje-ingesta: un cambio lleva más de un glifo por lado");
    if (c.de == null && c.a == null) throw new Error("aprendizaje-ingesta: un cambio no puede tener los dos lados ausentes");
  }
  return arr;
}

/** Transición unitaria legible, para `--glifos`. Nunca imprime un token: sólo el par cambiado. */
export function transicionDeGlifo(c) {
  if (c.tipo === "sustitucion") return `${c.de}→${c.a}`;
  if (c.tipo === "insercion") return `→${c.a}`;
  return `${c.de}→`;
}

/**
 * El resumen del aprendizaje. Sólo eventos `decidido_por_capitan = 1`.
 *
 * @returns {{sin_datos:boolean, total:number, por_modo:Array, dominante:string|null, empate:boolean, glifos:Array}}
 */
export function resumirAprendizaje(eventos = []) {
  const humanos = eventos.filter((e) => e.decidido_por_capitan === 1 || e.decidido_por_capitan === true);
  if (!humanos.length) return { sin_datos: true, total: 0, por_modo: [], dominante: null, empate: false, glifos: [] };

  const porModo = MODOS_EN_ORDEN.map((modo) => {
    const del = humanos.filter((e) => e.modo_fallo === modo);
    const direcciones = { cargo: 0, abono: 0 };
    const perfiles = new Set();
    for (const e of del) {
      if (e.direccion === "cargo" || e.direccion === "abono") direcciones[e.direccion] += 1;
      if (e.perfil) perfiles.add(e.perfil);
    }
    const fila = { modo, n: del.length, pct: humanos.length ? del.length / humanos.length : 0, direcciones, perfiles: perfiles.size };
    if (modo === "direccion-mal-leida") {
      // La FORMA de la inversión: hacia dónde se corrigió (la dirección guardada es la del papel)
      // y si la fila traía ancla de clase. `sin-tabla` = el perfil no clasifica por tabla.
      const forma = { "cargo→abono": 0, "abono→cargo": 0, "con-ancla": 0, "sin-ancla": 0, "sin-tabla": 0 };
      for (const e of del) {
        if (e.direccion === "abono") forma["cargo→abono"] += 1;
        else if (e.direccion === "cargo") forma["abono→cargo"] += 1;
        if (e.ancla_de_clase === 1) forma["con-ancla"] += 1;
        else if (e.ancla_de_clase === 0) forma["sin-ancla"] += 1;
        else forma["sin-tabla"] += 1;
      }
      fila.forma = forma;
    }
    return fila;
  });

  const max = Math.max(...porModo.map((p) => p.n));
  const top = porModo.filter((p) => p.n === max && p.n > 0);
  const dominante = top.length === 1 ? top[0].modo : null;
  const empate = top.length > 1;

  const transiciones = new Map();
  for (const e of humanos) {
    if (e.modo_fallo !== "importe-mal-leido" && e.modo_fallo !== "fecha-mal-leida") continue;
    const cambios = parseDeltaDeGlifos(e.delta_glifos);
    for (const c of cambios) {
      const k = transicionDeGlifo(c);
      transiciones.set(k, (transiciones.get(k) || 0) + 1);
    }
  }
  const glifos = [...transiciones.entries()]
    .map(([transicion, n]) => ({ transicion, n }))
    .sort((a, b) => b.n - a.n || a.transicion.localeCompare(b.transicion));

  return { sin_datos: false, total: humanos.length, por_modo: porModo, dominante, empate, glifos };
}

const pct = (r) => `${Math.round(r * 100)}%`;

/** Líneas de resumen LEAK-SAFE: conteos, porcentajes, modos, direcciones, perfiles y transiciones. */
export function lineasDeResumen(resumen, { porPerfil = false, glifos = false, eventos = [] } = {}) {
  if (!resumen || resumen.sin_datos) {
    return ["aprendizaje-ingesta: sin-datos — todavía no hay correcciones humanas registradas."];
  }
  const out = [`aprendizaje-ingesta: ${resumen.total} corrección(es) humana(s) exitosa(s)`];
  for (const p of resumen.por_modo) {
    const extra = [];
    if (p.forma) {
      if (p.n) extra.push(`cargo→abono=${p.forma["cargo→abono"]} · abono→cargo=${p.forma["abono→cargo"]} · con-ancla=${p.forma["con-ancla"]} · sin-ancla=${p.forma["sin-ancla"]} · sin-tabla=${p.forma["sin-tabla"]}`);
    } else if (p.direcciones.cargo || p.direcciones.abono) extra.push(`cargos=${p.direcciones.cargo} · abonos=${p.direcciones.abono}`);
    if (p.perfiles) extra.push(`${p.perfiles} perfil(es)`);
    out.push(`  ${p.modo.padEnd(19)} ${String(p.n).padStart(3)} (${pct(p.pct)})${extra.length ? " · " + extra.join(" · ") : ""}`);
  }
  if (resumen.empate) {
    const empatados = resumen.por_modo.filter((p) => p.n === Math.max(...resumen.por_modo.map((x) => x.n)) && p.n > 0).map((p) => p.modo);
    out.push(`  dominante: EMPATE entre ${empatados.join(" y ")}`);
  } else if (resumen.dominante) {
    out.push(`  dominante: ${resumen.dominante}`);
  }
  if (porPerfil) {
    const porPerfil = new Map();
    for (const e of (eventos || [])) {
      if (e.decidido_por_capitan !== 1 && e.decidido_por_capitan !== true) continue;
      const k = `${e.perfil}\0${e.modo_fallo}`;
      porPerfil.set(k, (porPerfil.get(k) || 0) + 1);
    }
    const filas = [...porPerfil.entries()].map(([k, n]) => {
      const [perfil, modo] = k.split("\0");
      return { perfil, modo, n };
    }).sort((a, b) => a.perfil.localeCompare(b.perfil) || a.modo.localeCompare(b.modo));
    out.push("  por perfil:");
    for (const f of filas) out.push(`    ${f.perfil} · ${f.modo}: ${f.n}`);
  }
  if (glifos) {
    out.push("  transiciones de glifo (una transición unitaria por renglón, jamás un token):");
    if (!resumen.glifos.length) out.push("    (ninguna)");
    for (const g of resumen.glifos) out.push(`    ${g.transicion.padEnd(6)} ${g.n}`);
  }
  return out;
}
