// categorizacion-local — las reglas que enseña el CAPITÁN, que NO pueden ir a `taxonomy.json`.
//
// POR QUÉ EXISTE (D2, aprobada por el capitán 2026-10-05). Las reglas que más dinero ordenan en
// este hogar llevan algo que un archivo trackeado no puede contener: el NOMBRE de una contraparte
// (el gate de privacidad no tiene clase de nombre de persona, AGENTS.md §señalar-A5) o los
// IMPORTES con que se paga la vivienda (la renta va en tandas de retiro sin tarjeta de importe
// fijo; un retiro de otro importe es efectivo para gastar). Acá viven, en
// `data/categorizacion-local.json` (cae bajo el `data/` gitignored), y se promueve a la
// taxonomía SÓLO lo genérico, por acto aparte.
//
// TRES DECISIONES QUE NO SON OBVIAS
//
// 1. GANAN A LA TAXONOMÍA. Las dos reglas locales que más importan tienen que vencer a una regla
//    trackeada: el retiro sin tarjeta a `gasto.efectivo` y el nombre propio a
//    `ingreso.transferencia`. «Después de la taxonomía, y la local gana» es lo mismo dicho peor.
//    Pierden sólo contra un override por `linea_hash` (un hecho sobre UNA fila gana a una regla).
//
// 2. CADA REGLA DICE DÓNDE APLICA. `lado` e `instituciones` son OBLIGATORIOS: un token local corto
//    (el nombre de alguien) sólo se evalúa en las cuentas que el capitán nombró y del lado que
//    nombró, no en los comercios de sus tarjetas. Una regla sin alcance se RECHAZA.
//
// 3. EL CONTRATO DE LADO VALE TAMBIÉN ACÁ. Una regla local que mande cargos a `ingreso.*` (o abonos
//    a `gasto.*`) se rechaza al cargar el archivo, no al aplicarlo: «el capitán lo dijo» no vuelve
//    ingreso a un dinero que sale.
//
// PURO: no toca disco ni base. LEAK-SAFE en su SALIDA: ids, categorías, `local:<n>` y conteos. El
// texto y los importes de una regla se leen para casar y JAMÁS se devuelven en un error ni en un
// resumen — los errores nombran el número de regla y el motivo.

import { LADOS, ladoAdmite } from "./categorizar.mjs";
import { erroresDeViviendaMensual } from "./vivienda-mensual.mjs";
import { terminacionesCasan } from "./terminaciones.mjs";
import { palabrasDeNombre, MIN_PALABRAS_NOMBRE } from "./destino-transferencia.mjs";
import { rutaHogar } from "./hogar-unidad.mjs";

export const VERSION_LOCAL = 1;
export const RUTA_LOCAL = rutaHogar("data/categorizacion-local.json");

// Lista CERRADA de claves. Una clave mal tecleada (`institucion` por `instituciones`) no puede
// ensanchar en silencio el alcance de una regla: se rechaza nombrada.
const CLAVES_REGLA = new Set(["texto", "categoria", "lado", "instituciones", "importes_centavos", "nota", "declarada_en"]);
// Lo mismo arriba: `vivienda_mensaul` no puede apagar en silencio la regla del total mensual. Las
// claves que empiezan con `_` son comentarios (la plantilla trae `_nota`).
const CLAVES_ARCHIVO = new Set(["version", "reglas", "vivienda_mensual", "cuentas_propias", "nombres_propios"]);
// Una CUENTA TUYA, por la terminación que el estado imprime debajo de una transferencia de salida
// (recibo 0328; D3 del capitán: una cuenta tuya fuera del ledger es traspaso si el dinero vuelve o se
// ahorra). `institucion` = la carpeta del ledger donde vive esa cuenta, si vive en el ledger (entonces
// la entrada del mismo traspaso también se mueve); sin ella, la cuenta está FUERA del ledger. Sólo la
// terminación (4 o 5 dígitos, el criterio de 0036), jamás el número entero.
const CLAVES_CUENTA = new Set(["terminacion", "institucion", "nota", "declarada_en"]);
const RE_TERMINACION = /^\d{4,5}$/;
// TU NOMBRE COMPLETO como lo imprime un banco, de un participante del modelo (recibo 0329): una
// transferencia cuyo beneficiario (o, en una entrada, cuyo remitente) es él es traspaso propio. Varios
// por participante (cada banco lo escribe a su modo). `participante` = la ETIQUETA del modelo (la puerta
// la valida contra él). El nombre se COMPARA y jamás sale: ningún error lo repite.
const CLAVES_NOMBRE = new Set(["participante", "nombre", "nota", "declarada_en"]);
// Un token de menos de tres letras casa dentro de cualquier palabra.
const MIN_TEXTO = 3;

export function localVacio() {
  return { version: VERSION_LOCAL, reglas: [] };
}

function categoriaDe(tax, id) {
  return (tax?.categorias || []).find((c) => c?.id === id) || null;
}

/** Errores de UNA regla (lista de motivos kebab). No devuelve ni el texto ni un importe. */
export function erroresDeRegla(r, tax) {
  const e = [];
  if (!r || typeof r !== "object" || Array.isArray(r)) return ["regla-no-objeto"];
  for (const k of Object.keys(r)) if (!CLAVES_REGLA.has(k)) e.push(`clave-desconocida:${k}`);
  if (typeof r.texto !== "string" || r.texto.trim().length < MIN_TEXTO) e.push("texto-corto");
  const cat = categoriaDe(tax, r.categoria);
  if (typeof r.categoria !== "string" || r.categoria === tax?.sin_categoria || !cat) e.push("categoria-inexistente");
  // Una categoría `solo_override` se alcanza SÓLO por un hecho sobre UNA fila (`linea_hash`): una
  // regla local hacia ella barrería cada fila con ese texto. Medido para `gasto.boda`: lo que la
  // paga (una transferencia a la pareja, un retiro) tiene la forma de lo que NO es boda, así que
  // una regla por nombre o por texto la llenaría de dinero ajeno sin que nada falle.
  else if (cat.solo_override === true) e.push("categoria-solo-override");
  if (!LADOS.has(r.lado)) e.push("lado-invalido");
  else if (cat) {
    // La regla puede ser MÁS estrecha que su categoría (un `cargo` hacia una mecánica de dos
    // lados), jamás más ancha ni contraria.
    const ladoCat = cat.lado ?? "ambos";
    if (ladoCat !== "ambos" && r.lado !== ladoCat) e.push("lado-contradice-categoria");
  }
  if (!Array.isArray(r.instituciones) || r.instituciones.length === 0
    || !r.instituciones.every((i) => typeof i === "string" && i.trim() !== "")) e.push("instituciones-invalidas");
  if (r.importes_centavos != null) {
    const ok = Array.isArray(r.importes_centavos) && r.importes_centavos.length > 0
      && r.importes_centavos.every((n) => Number.isInteger(n) && n > 0);
    if (!ok) e.push("importes-invalidos");
  }
  if (r.nota != null && typeof r.nota !== "string") e.push("nota-invalida");
  if (r.declarada_en != null && !/^\d{4}-\d{2}-\d{2}$/.test(r.declarada_en)) e.push("declarada_en-invalida");
  return e;
}

/**
 * Errores de las CUENTAS PROPIAS declaradas (lista de `cuenta#<n>:<motivo>`). No devuelve una
 * terminación: los errores nombran el número de cuenta y el motivo.
 */
export function erroresDeCuentasPropias(cuentas) {
  if (cuentas == null) return [];
  if (!Array.isArray(cuentas)) return ["cuentas_propias-no-lista"];
  const e = [];
  const vistas = [];
  cuentas.forEach((c, i) => {
    const pre = `cuenta#${i + 1}:`;
    if (!c || typeof c !== "object" || Array.isArray(c)) { e.push(`${pre}cuenta-no-objeto`); return; }
    for (const k of Object.keys(c)) if (!CLAVES_CUENTA.has(k)) e.push(`${pre}clave-desconocida:${k}`);
    const t = typeof c.terminacion === "string" && RE_TERMINACION.test(c.terminacion) ? c.terminacion : null;
    if (!t) e.push(`${pre}terminacion-invalida`);
    // Dos declaraciones que casan (una es cola de la otra) dirían dos veces lo mismo, o dos cosas.
    else if (vistas.some((v) => terminacionesCasan(v, t))) e.push(`${pre}terminacion-repetida`);
    if (t) vistas.push(t);
    if (c.institucion != null && (typeof c.institucion !== "string" || c.institucion.trim() === "")) e.push(`${pre}institucion-invalida`);
    if (c.nota != null && typeof c.nota !== "string") e.push(`${pre}nota-invalida`);
    if (c.declarada_en != null && !/^\d{4}-\d{2}-\d{2}$/.test(c.declarada_en)) e.push(`${pre}declarada_en-invalida`);
  });
  return e;
}

/**
 * Errores de los NOMBRES PROPIOS declarados (lista de `nombre#<n>:<motivo>`). Un nombre necesita dos
 * palabras o más (uno solo coincide sólo en parte); dos con las mismas palabras, en cualquier orden,
 * son el mismo. Jamás devuelve un nombre.
 */
export function erroresDeNombresPropios(nombres) {
  if (nombres == null) return [];
  if (!Array.isArray(nombres)) return ["nombres_propios-no-lista"];
  const e = [];
  const vistos = new Set();
  nombres.forEach((n, i) => {
    const pre = `nombre#${i + 1}:`;
    if (!n || typeof n !== "object" || Array.isArray(n)) { e.push(`${pre}nombre-no-objeto`); return; }
    for (const k of Object.keys(n)) if (!CLAVES_NOMBRE.has(k)) e.push(`${pre}clave-desconocida:${k}`);
    if (typeof n.participante !== "string" || n.participante.trim() === "") e.push(`${pre}participante-invalido`);
    const p = palabrasDeNombre(n.nombre).sort();
    if (p.length < MIN_PALABRAS_NOMBRE) e.push(`${pre}nombre-incompleto`);
    else if (vistos.has(p.join(" "))) e.push(`${pre}nombre-repetido`);
    else vistos.add(p.join(" "));
    if (n.nota != null && typeof n.nota !== "string") e.push(`${pre}nota-invalida`);
    if (n.declarada_en != null && !/^\d{4}-\d{2}-\d{2}$/.test(n.declarada_en)) e.push(`${pre}declarada_en-invalida`);
  });
  return e;
}

/**
 * Valida el archivo local contra la taxonomía. Fail-closed: una sola regla mala invalida el
 * archivo entero (no se categoriza a medias con media declaración del capitán).
 * `vivienda_mensual` (opcional) es la regla del TOTAL mensual (`vivienda-mensual.mjs`);
 * `cuentas_propias` (opcional), las cuentas tuyas por su terminación (recibo 0328); `nombres_propios`
 * (opcional), tu nombre completo como lo imprime un banco (recibo 0329).
 * @returns {{ok:boolean, errores:string[], reglas:Array, vivienda:Object|null, cuentasPropias:Array, nombresPropios:Array}}
 *   errores = `#<n>:<motivo>` para una regla, `vivienda:<motivo>` para la del total mensual,
 *   `cuenta#<n>:<motivo>` para una cuenta propia, `nombre#<n>:<motivo>` para un nombre propio.
 */
export function validarLocal(raw, tax) {
  const nada = { reglas: [], vivienda: null, cuentasPropias: [], nombresPropios: [] };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errores: ["archivo-no-objeto"], ...nada };
  const errores = [];
  if (raw.version !== VERSION_LOCAL) errores.push("version-desconocida");
  for (const k of Object.keys(raw)) if (!CLAVES_ARCHIVO.has(k) && !k.startsWith("_")) errores.push(`clave-desconocida:${k}`);
  if (!Array.isArray(raw.reglas)) return { ok: false, errores: [...errores, "reglas-no-lista"], ...nada };
  raw.reglas.forEach((r, i) => { for (const m of erroresDeRegla(r, tax)) errores.push(`#${i + 1}:${m}`); });
  if (raw.vivienda_mensual != null) for (const m of erroresDeViviendaMensual(raw.vivienda_mensual, tax)) errores.push(`vivienda:${m}`);
  errores.push(...erroresDeCuentasPropias(raw.cuentas_propias));
  errores.push(...erroresDeNombresPropios(raw.nombres_propios));
  const ok = errores.length === 0;
  return { ok, errores, reglas: ok ? raw.reglas : [], vivienda: ok ? raw.vivienda_mensual ?? null : null, cuentasPropias: ok ? raw.cuentas_propias ?? [] : [], nombresPropios: ok ? raw.nombres_propios ?? [] : [] };
}

/**
 * ¿La regla casa con esta fila? La fila trae `{descripcion, lado, institucion, monto_centavos}`.
 * Un importe cero (`lado:null`) no casa ninguna regla local: no es ni cargo ni abono.
 */
export function reglaCasa(r, fila) {
  if (!fila || fila.lado == null) return false;
  if (!ladoAdmite(r.lado, fila.lado)) return false;
  if (!r.instituciones.includes(fila.institucion)) return false;
  if (!String(fila.descripcion || "").toLowerCase().includes(r.texto.trim().toLowerCase())) return false;
  if (Array.isArray(r.importes_centavos) && !r.importes_centavos.includes(Math.abs(fila.monto_centavos))) return false;
  return true;
}

/** `local:<n>` (n desde 1, el orden del archivo) — el marcador que viaja en la columna `regla`. */
export function motivoLocal(n) {
  return `local:${n}`;
}

/**
 * Aplica las reglas locales (YA validadas) sobre las filas. Primer match por orden del archivo
 * gana, como en la taxonomía.
 * @returns {{porId: Map<number,{categoria,meta,regla}>, capturas: number[]}} capturas[i] = filas
 *   que ganó la regla i+1.
 */
export function aplicarReglasLocales(filas, reglas, tax) {
  const porId = new Map();
  const capturas = reglas.map(() => 0);
  for (const f of filas) {
    const i = reglas.findIndex((r) => reglaCasa(r, f));
    if (i < 0) continue;
    const cat = categoriaDe(tax, reglas[i].categoria);
    porId.set(f.id, { categoria: reglas[i].categoria, meta: cat?.meta ?? null, regla: motivoLocal(i + 1) });
    capturas[i] += 1;
  }
  return { porId, capturas };
}

/**
 * SIMULA una regla nueva antes de escribirla (D2: «al escribirla se SIMULA»): cuántas filas
 * captura, a qué categoría se las quita (lo que hoy dicen), y cuántas por mes — la regla de una
 * renta o de un mantenimiento tiene que capturar ~una por mes, y ver eso es la confirmación.
 * Se simula DETRÁS de las reglas que ya existen (una regla nueva va al final del archivo).
 *
 * @param actuales Map id → categoría que la fila tiene HOY (con el pipeline completo).
 * @returns {{capturadas:number, roba:Object<string,number>, porMes:Object<string,number>}}
 */
export function simularReglaLocal(regla, reglasExistentes, filas, actuales) {
  let capturadas = 0;
  const roba = {};
  const porMes = {};
  for (const f of filas) {
    if (reglasExistentes.some((r) => reglaCasa(r, f))) continue;
    if (!reglaCasa(regla, f)) continue;
    capturadas += 1;
    const hoy = actuales.get(f.id) ?? "sin-categoria";
    roba[hoy] = (roba[hoy] || 0) + 1;
    const mes = String(f.fecha || "").slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(mes)) porMes[mes] = (porMes[mes] || 0) + 1;
  }
  return { capturadas, roba, porMes };
}

/** Agrega una regla al FINAL (no reordena las del capitán). Devuelve un local NUEVO. */
export function ponerReglaLocal(local, regla) {
  const base = local && Array.isArray(local.reglas) ? local : localVacio();
  return { ...base, version: VERSION_LOCAL, reglas: [...base.reglas, regla] };
}

/** Pone (o REEMPLAZA: hay una sola) la regla del total mensual. Devuelve un local NUEVO. */
export function ponerViviendaLocal(local, vivienda) {
  const base = local && Array.isArray(local.reglas) ? local : localVacio();
  return { ...base, version: VERSION_LOCAL, vivienda_mensual: vivienda };
}

/** Quita la regla del total mensual. Devuelve un local NUEVO. */
export function quitarViviendaLocal(local) {
  const base = local && Array.isArray(local.reglas) ? local : localVacio();
  const { vivienda_mensual, ...resto } = base;
  void vivienda_mensual;
  return resto;
}

/** Agrega una cuenta propia al FINAL de `cuentas_propias` (recibo 0328). Devuelve un local NUEVO. */
export function ponerCuentaPropia(local, cuenta) {
  const base = local && Array.isArray(local.reglas) ? local : localVacio();
  return { ...base, version: VERSION_LOCAL, cuentas_propias: [...(base.cuentas_propias ?? []), cuenta] };
}

/** Quita la cuenta propia n (desde 1); la clave se va con la última. Devuelve un local NUEVO. */
export function quitarCuentaPropia(local, n) {
  const base = local && Array.isArray(local.reglas) ? local : localVacio();
  const { cuentas_propias: cuentas = [], ...resto } = base;
  const quedan = cuentas.filter((_, i) => i !== n - 1);
  return quedan.length ? { ...resto, cuentas_propias: quedan } : resto;
}

/** Agrega un nombre propio al FINAL de `nombres_propios` (recibo 0329). Devuelve un local NUEVO. */
export function ponerNombrePropio(local, nombre) {
  const base = local && Array.isArray(local.reglas) ? local : localVacio();
  return { ...base, version: VERSION_LOCAL, nombres_propios: [...(base.nombres_propios ?? []), nombre] };
}

/** Quita el nombre propio n (desde 1); la clave se va con el último. Devuelve un local NUEVO. */
export function quitarNombrePropio(local, n) {
  const base = local && Array.isArray(local.reglas) ? local : localVacio();
  const { nombres_propios: nombres = [], ...resto } = base;
  const quedan = nombres.filter((_, i) => i !== n - 1);
  return quedan.length ? { ...resto, nombres_propios: quedan } : resto;
}

/** Quita la regla n (desde 1). Devuelve un local NUEVO; n fuera de rango ⇒ el mismo contenido. */
export function quitarReglaLocal(local, n) {
  const base = local && Array.isArray(local.reglas) ? local : localVacio();
  return { ...base, reglas: base.reglas.filter((_, i) => i !== n - 1) };
}
