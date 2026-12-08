// recurrentes-modelo — el DETECTOR de lo que se cobra solo (`SPEC-app-local§suscripciones`, PR 1).
// PURO: sin `fs`, sin libro, sin reloj (`hoy` llega de quien arma).
//
// Reemplaza, para la pantalla `/suscripciones`, al detector de «Tu gasto» (`fugasDelGasto`), que la
// sonda del diseño midió fallando en 5 de 7 casos. Las diferencias, cada una por un caso:
//   · la llave es `(comercio, carpeta)`: el mismo servicio en dos tarjetas son DOS recurrentes (C);
//   · la cadencia es mensual (mismo día ± `TOLERANCIA_DIA`, meses consecutivos) o anual (E); un mes
//     salteado y OBSERVADO rompe la racha (F), uno SIN OBSERVAR no la rompe ni suma: se dice;
//   · el importe es fijo · acotado · variable, y «subió» exige salir de lo acotado (B);
//   · la vida lee la observación: un cobro esperado en días observados sin cobro es «ya no cobra»
//     (D); en días sin estado cargado, «sin confirmar», jamás un cero inventado;
//   · lo del banco con cadencia (G) entra al mismo detector, pero desde `comisiones-modelo.mjs`
//     (PR 2, recibo 0388): agrupado por `(carpeta, clase)` y FUERA de esta lista, para que ningún
//     peso se cuente en los dos bloques.
//
// LA CONFIANZA es un catálogo cerrado con reglas deterministas (ninguna es una probabilidad) y cada
// recurrente trae su EVIDENCIA criterio por criterio: la palabra sale de acá, la vista no juzga.
//
// LOS NOMBRES DE COMERCIO VIVEN SÓLO EN ESTE MODELO Y EN SU PANTALLA DE LA MAC (recibo 0328): nada
// de acá imprime, y la puerta del teléfono no lo compone.

import { comercioDe, filasDeGasto, mesDeComision, MESES_DE_RECURRENTE } from "./gasto-modelo.mjs";
import { observacionDelGasto, juliano, iso } from "./gasto-observacion.mjs";
import { TOLERANCIA_DIAS_DUP } from "./dedup-estados.mjs";
import { clasificarCostoExplicito } from "./costo-tarjetas.mjs";
import { sinPasarelas } from "./categorizar.mjs";
import { unirEtiquetas } from "./etiquetas.mjs";
import { fechaCorta, mesCorto, nombreDeCategoria, nombreDeOrigen } from "./nombres-del-hogar.mjs";

/** Los niveles, de más a menos. «Debajo» no es un nivel: no se lista, se CUENTA (`debiles`). */
export const CONFIANZAS = Object.freeze(["segura", "probable", "posible"]);
export const CADENCIAS = Object.freeze(["mensual", "anual"]);
export const CLASES_DE_IMPORTE = Object.freeze(["fijo", "acotado", "variable"]);
/** La vida de un recurrente; `ya-no-cobra` sale de las sumas y se lista aparte. */
export const ESTADOS_DE_VIDA = Object.freeze(["activa", "sin-confirmar", "ya-no-cobra"]);
/** Los criterios de la evidencia, en el orden en que se dicen. */
export const CRITERIOS = Object.freeze(["racha", "hueco", "dia", "importe", "un-cobro-por-ciclo", "nombre", "categoria", "vida"]);
export const CUMPLE = Object.freeze(["si", "no", "sin-observar"]);
/** Por qué la racha dejó de contar hacia atrás (`null`: llegó al cobro más viejo). */
export const CORTES_DE_RACHA = Object.freeze(["dos-en-un-ciclo", "ciclo-sin-cobro", "demasiado-sin-observar"]);

/** Ciclos para «Segura»: los dos detectores no pueden discrepar sobre qué es «recurrente». */
export const CICLOS_SEGURA = MESES_DE_RECURRENTE;
/** «El mismo día»: la vara que la app ya usa para «la misma fila» (`dedup-estados`). */
export const TOLERANCIA_DIA = TOLERANCIA_DIAS_DUP;
/** Una renovación anual: 365 días ± 15 (cae en la misma quincena). */
export const DIAS_ANUAL = 365;
export const HOLGURA_ANUAL = 15;
/**
 * Cuántos ciclos SEGUIDOS sin observar puede saltar una racha. Un hueco no rompe ni suma, pero tres
 * meses seguidos sin estado ya no son evidencia de nada: sin este tope, una anual sin estados en
 * medio se leería mensual con once huecos, y un taller de cada cuatro meses, mensual con tres.
 */
export const HUECOS_SEGUIDOS_MAX = 2;
/** Acotado: cada cobro a ≤ este % de la mediana (un cobro en dólares se mueve unos puntos). */
export const VARIACION_ACOTADA_PCT = 5;

export const CATEGORIA_SUSCRIPCIONES = "gasto.suscripciones";
const SIN_NOMBRE = "sin nombre legible";
const ORIGEN_DUDOSO = "ambiguo";

const porNombre = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const importe = (f) => -f.monto_centavos;
const diasDelMes = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** La fecha esperada `k` meses antes (k < 0: después) de `fecha`, en el día `dia` (recortado al mes). */
function mesesAntes(fecha, k, dia) {
  const t = Number(fecha.slice(0, 4)) * 12 + Number(fecha.slice(5, 7)) - 1 - k;
  const y = Math.floor(t / 12);
  const m = (t % 12) + 1;
  return `${y}-${String(m).padStart(2, "0")}-${String(Math.min(dia, diasDelMes(y, m))).padStart(2, "0")}`;
}

/** Cada cadencia: dónde cae el cobro `k` ciclos antes del último, y cuánto se le tolera. */
const CICLO = Object.freeze({
  mensual: { tolerancia: TOLERANCIA_DIA, esperada: (ultima, k) => mesesAntes(ultima, k, Number(ultima.slice(8, 10))) },
  anual: { tolerancia: HOLGURA_ANUAL, esperada: (ultima, k) => iso(juliano(ultima) - k * DIAS_ANUAL) },
});

/** ¿Están observados en la carpeta TODOS los días de la ventana del cobro esperado? */
function ventanaObservada(observado, fecha, tol) {
  const c = juliano(fecha);
  for (let d = c - tol; d <= c + tol; d++) if (!observado(iso(d))) return false;
  return true;
}

/**
 * La racha, contada hacia atrás desde el último cobro. Cada ciclo anterior tiene una ventana: un
 * cobro adentro SUMA; dos adentro cortan (no es un cobro por ciclo); ninguno con la ventana
 * OBSERVADA corta (un ciclo salteado); ninguno sin observar es HUECO: no rompe ni suma (hasta
 * `HUECOS_SEGUIDOS_MAX` seguidos: más allá, la evidencia se acaba ahí).
 */
function rachaDe(cobros, cadencia, observado) {
  const { tolerancia, esperada } = CICLO[cadencia];
  const ultima = cobros.at(-1).fecha;
  const primera = juliano(cobros[0].fecha);
  const usados = [cobros.at(-1)];
  const huecos = [];
  let corte = null;
  let seguidos = 0;
  for (let k = 1; ; k++) {
    const e = esperada(ultima, k);
    if (juliano(e) + tolerancia < primera) break;
    const dentro = cobros.filter((f) => Math.abs(juliano(f.fecha) - juliano(e)) <= tolerancia && !usados.includes(f));
    if (dentro.length === 1) { usados.push(dentro[0]); seguidos = 0; continue; }
    if (dentro.length > 1) { corte = "dos-en-un-ciclo"; break; }
    if (ventanaObservada(observado, e, tolerancia)) { corte = "ciclo-sin-cobro"; break; }
    if (++seguidos > HUECOS_SEGUIDOS_MAX) { corte = "demasiado-sin-observar"; break; }
    huecos.push(e);
  }
  // Un hueco más viejo que el cobro más viejo de la racha no está «dentro» de ella.
  const desde = usados.at(-1).fecha;
  return { cobros: usados.reverse(), huecos: huecos.filter((h) => h > desde).reverse(), corte };
}

const mediana = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : Math.round((s[n / 2 - 1] + s[n / 2]) / 2);
};
/** Lo más que un cobro se aleja de la mediana, en % entero hacia arriba. */
const variacionPct = (xs) => {
  const m = mediana(xs);
  if (!(m > 0)) return Infinity;
  const max = Math.max(...xs.map((x) => Math.abs(x - m)));
  return Math.ceil((max * 100) / m);
};
const acotado = (xs) => variacionPct(xs) <= VARIACION_ACOTADA_PCT;
const claseDe = (xs) => (xs.every((x) => x === xs[0]) ? "fijo" : acotado(xs) ? "acotado" : "variable");

/**
 * El importe de la racha. Hay CAMBIO DE PRECIO sólo si los cobros se parten en un nivel viejo (≥ 2
 * cobros) y uno nuevo (≥ 1), cada uno acotado, y el nuevo se aleja del viejo más que lo acotado:
 * entonces la clase es la del nivel NUEVO (el precio de hoy). Si no, la clase es la de todos.
 */
function importeDe(cobros) {
  const xs = cobros.map(importe);
  const todos = claseDe(xs);
  if (todos !== "variable") return { clase: todos, variacion_pct: todos === "fijo" ? 0 : variacionPct(xs), cambio_de_precio: null };
  for (let i = xs.length - 1; i >= 2; i--) {
    const viejo = xs.slice(0, i);
    const nuevo = xs.slice(i);
    if (!acotado(viejo) || !acotado(nuevo)) continue;
    const antes = mediana(viejo);
    const ahora = mediana(nuevo);
    if (Math.abs(ahora - antes) * 100 <= VARIACION_ACOTADA_PCT * antes) continue;
    const clase = claseDe(nuevo);
    return {
      clase, variacion_pct: clase === "fijo" ? 0 : variacionPct(nuevo),
      cambio_de_precio: { antes_centavos: antes, ahora_centavos: ahora, desde: cobros[i].fecha, direccion: ahora > antes ? "subio" : "bajo" },
    };
  }
  return { clase: "variable", variacion_pct: variacionPct(xs), cambio_de_precio: null };
}

/**
 * La vida: cada cobro esperado DESPUÉS del último cuya ventana ya terminó. Si alguno cae en días
 * observados (y no hubo cobro: el último es el último), ya no cobra; si ninguno está observado,
 * sigue activo «sin confirmar»; si ninguno pasó todavía, activo con su próximo cobro.
 */
function vidaDe(ultima, cadencia, observado, hoy) {
  const { tolerancia, esperada } = CICLO[cadencia];
  let sinConfirmar = null;
  for (let k = -1; ; k--) {
    const e = esperada(ultima, k);
    if (juliano(e) + tolerancia >= juliano(hoy)) {
      return sinConfirmar ? { estado: "sin-confirmar", esperado: sinConfirmar, proximo: e } : { estado: "activa", esperado: null, proximo: e };
    }
    if (ventanaObservada(observado, e, tolerancia)) return { estado: "ya-no-cobra", esperado: e, proximo: null };
    sinConfirmar ??= e;
  }
}

/**
 * La confianza, por las reglas de la cláusula (deterministas). `null` = debajo de «Posible»: no se
 * lista, se cuenta. El patrón «se cumple» con ≥ `CICLOS_SEGURA` ciclos, importe fijo o acotado y un
 * cobro por ciclo; un grupo que mezcla otros cobros de la misma carpeta no pasa de «Posible».
 */
function confianzaDe({ via, cadencia, ciclos, importe: imp, fuera, categoria, origen }) {
  const sus = categoria === CATEGORIA_SUSCRIPCIONES;
  const dudosa = origen === ORIGEN_DUDOSO;
  const pleno = ciclos >= CICLOS_SEGURA;
  if (via === "importe") return "posible";
  if (imp.clase === "variable" || fuera > 0) return pleno ? "posible" : null;
  if (cadencia === "anual") {
    if (!sus) return "posible";
    return pleno && !dudosa ? "segura" : "probable";
  }
  if (pleno) return sus && !dudosa ? "segura" : "probable";
  return sus ? "probable" : null;
}

const pct = (n) => `${n} %`;
/** La evidencia, criterio por criterio: `{criterio, cumple, dicho}`. */
function evidenciaDe(r, fuera) {
  const ev = [];
  const di = (criterio, cumple, dicho) => ev.push({ criterio, cumple, dicho });
  di("racha", r.ciclos >= CICLOS_SEGURA ? "si" : "no", `${r.ciclos} cobros ${r.cadencia === "mensual" ? "mensuales" : "anuales"} seguidos (desde ${mesCorto(r.cobros[0].fecha.slice(0, 7))})`);
  for (const h of r.huecos) di("hueco", "sin-observar", `⊘ ${mesCorto(h.slice(0, 7))} sin estado cargado: no cuenta ni rompe la racha`);
  di("dia", "si", r.cadencia === "mensual"
    ? `cada mes hacia el día ${r.dia} (± ${TOLERANCIA_DIA} días)`
    : `cada año hacia el ${fechaCorta(r.ultimo.fecha)} (± ${HOLGURA_ANUAL} días)`);
  const cp = r.importe.cambio_de_precio;
  const dichoImporte = r.importe.clase === "fijo" ? "el mismo importe al centavo"
    : r.importe.clase === "acotado" ? `varía hasta ${pct(r.importe.variacion_pct)} de un cobro a otro`
    : `varía más de ${pct(VARIACION_ACOTADA_PCT)} de un cobro a otro`;
  di("importe", r.importe.clase === "variable" ? "no" : "si", cp ? `${cp.direccion === "subio" ? "subió" : "bajó"} de precio desde el ${fechaCorta(cp.desde)}; desde entonces, ${dichoImporte}` : dichoImporte);
  di("un-cobro-por-ciclo", fuera > 0 ? "no" : "si", fuera > 0
    ? `${fuera} ${fuera === 1 ? "cobro" : "cobros"} más de este nombre en esta carpeta, fuera del patrón`
    : "un solo cobro por ciclo");
  di("nombre", r.via === "comercio" ? "si" : "no", r.via === "comercio" ? "el nombre del comercio se lee" : "sin nombre legible: se agrupa por importe exacto en esta carpeta");
  const sus = r.categoria === CATEGORIA_SUSCRIPCIONES;
  di("categoria", sus && r.origen !== ORIGEN_DUDOSO ? "si" : "no", `en ${nombreDeCategoria(r.categoria)} (${nombreDeOrigen({ origen: r.origen, regla: r.regla })})`);
  const v = r.vida;
  if (v.estado === "ya-no-cobra") di("vida", "no", `no cobró hacia el ${fechaCorta(v.esperado)}, y esos días están en tus estados`);
  else if (v.estado === "sin-confirmar") di("vida", "sin-observar", `el cobro de hacia el ${fechaCorta(v.esperado)} cae en días sin estado cargado`);
  else di("vida", "si", r.cadencia === "anual" ? `esperando el cobro de ${mesCorto(v.proximo.slice(0, 7))}` : `próximo cobro hacia el ${fechaCorta(v.proximo)}`);
  return ev;
}

/**
 * Lo que cuesta: mensual = el ÚLTIMO cobro al mes (el precio de hoy) y 12 × eso al año; anual = el
 * último al año y ÷ 12 al mes, dicho «≈» (`aproximado`).
 */
export function costoDe({ cadencia, ultimo }) {
  const c = ultimo.importe_centavos;
  return cadencia === "anual"
    ? { al_mes_centavos: Math.round(c / 12), al_anio_centavos: c, aproximado: true }
    : { al_mes_centavos: c, al_anio_centavos: 12 * c, aproximado: false };
}

/** El total «Se cobra solo»: Segura + Probable activos. NO suma lo posible ni lo que ya no cobra, y lo dice. */
export function seCobraSolo({ recurrentes = [], ya_no_cobran = [] } = {}) {
  const suman = recurrentes.filter((r) => r.confianza === "segura" || r.confianza === "probable");
  return {
    al_mes_centavos: suman.reduce((a, r) => a + r.costo.al_mes_centavos, 0),
    al_anio_centavos: suman.reduce((a, r) => a + r.costo.al_anio_centavos, 0),
    n: suman.length,
    aproximado: suman.some((r) => r.costo.aproximado),
    fuera: { posibles: recurrentes.length - suman.length, ya_no_cobran: ya_no_cobran.length },
  };
}

/**
 * El PATRÓN de unos cobros ya ordenados por fecha: la racha mensual y, si no alcanza, la anual; su
 * importe, los cobros fuera del patrón y la vida. `null` si ninguna cadencia junta dos cobros. Es
 * el detector mismo: lo usan `detectarRecurrentes` y las comisiones con cadencia (`comisiones-modelo`).
 */
export function patronDe(cobros, observado, hoy) {
  if (cobros.length < 2) return null;
  let cadencia = "mensual";
  let racha = rachaDe(cobros, "mensual", observado);
  if (racha.cobros.length < 2) {
    cadencia = "anual";
    racha = rachaDe(cobros, "anual", observado);
    if (racha.cobros.length < 2) return null;
  }
  // Fuera del patrón: los cobros DENTRO del tramo de la racha que no son su cobro del ciclo. Lo
  // anterior a un corte es historia de otra racha, no un cobro de más.
  const desde = racha.cobros[0].fecha;
  const fuera = cobros.filter((f) => f.fecha >= desde && !racha.cobros.includes(f)).length;
  return { cadencia, racha, importe: importeDe(racha.cobros), fuera, vida: vidaDe(racha.cobros.at(-1).fecha, cadencia, observado, hoy) };
}

/** El comercio de un recurrente: el de «Tu gasto», sin las pasarelas que la taxonomía declara. */
function comercioDeRecurrente(f, tax) {
  return comercioDe({ ...f, descripcion: sinPasarelas(String(f.descripcion ?? "").toLowerCase(), tax ?? {}) });
}

/**
 * EL DETECTOR. `filas`: las del libro compuesto (`categoria`, `origen`, `regla`, `institucion`,
 * `linea_hash`, `fecha`, `monto_centavos`, `descripcion`, `beneficiario`); `intervalos`: los de
 * `intervalosDeEstados` (la observación por carpeta); `etiquetas`: el store de `etiquetas.mjs`.
 *
 * @returns {{recurrentes:Array, ya_no_cobran:Array, debiles:number}} `recurrentes` = los listados
 *   activos (incluido «sin confirmar»), por lo que cuestan al año; `debiles` = patrones debajo de
 *   «Posible», sólo contados.
 */
export function detectarRecurrentes({ filas = [], tax, hoy, intervalos = [], etiquetas = null }) {
  const gasto = unirEtiquetas(filasDeGasto(filas, tax), etiquetas)
    // Intereses e IVA no son una decisión: los baja el plan de pagos (su bloque es `loDelBanco`).
    // Las comisiones del banco tienen su bloque (`comisiones-modelo`): aquí no se cuentan otra vez.
    .filter((f) => clasificarCostoExplicito(f.descripcion) == null && mesDeComision(f) === null);
  const grupos = new Map();
  for (const f of gasto) {
    const comercio = comercioDeRecurrente(f, tax);
    const institucion = f.institucion ?? null;
    const via = comercio === SIN_NOMBRE ? "importe" : "comercio";
    const clave = via === "comercio" ? comercio : importe(f);
    const id = `${via}|${institucion ?? ""}|${clave}`;
    const g = grupos.get(id) ?? grupos.set(id, { id, via, institucion, comercio: via === "comercio" ? comercio : null, filas: [] }).get(id);
    g.filas.push(f);
  }
  const observadores = new Map();
  const observadoEn = (institucion) => {
    if (!observadores.has(institucion)) observadores.set(institucion, observacionDelGasto({ filas, instituciones: [institucion], intervalos, hoy }).observado);
    return observadores.get(institucion);
  };

  const listados = [];
  let debiles = 0;
  for (const g of [...grupos.values()].sort((a, b) => porNombre(a.id, b.id))) {
    const cobros = [...g.filas].sort((a, b) => porNombre(a.fecha, b.fecha) || a.monto_centavos - b.monto_centavos);
    const p = patronDe(cobros, observadoEn(g.institucion), hoy);
    if (!p) continue;
    const { cadencia, racha, importe: imp, fuera } = p;
    const ultimo = racha.cobros.at(-1);
    const confianza = confianzaDe({ via: g.via, cadencia, ciclos: racha.cobros.length, importe: imp, fuera, categoria: ultimo.categoria, origen: ultimo.origen ?? null });
    if (!confianza) { debiles += 1; continue; }
    const r = {
      id: g.id, via: g.via, comercio: g.comercio, institucion: g.institucion,
      categoria: ultimo.categoria ?? null, origen: ultimo.origen ?? null, regla: ultimo.regla ?? null,
      cadencia, ciclos: racha.cobros.length, huecos: racha.huecos.map((h) => h.slice(0, 7)), corte: racha.corte,
      dia: Number(ultimo.fecha.slice(8, 10)),
      cobros: racha.cobros.map((f) => ({ fecha: f.fecha, importe_centavos: importe(f), linea_hash: f.linea_hash ?? null })),
      fuera_del_patron: fuera,
      importe: imp,
      etiqueta: ultimo.etiqueta ?? null,
      confianza,
    };
    r.ultimo = r.cobros.at(-1);
    r.vida = p.vida;
    r.costo = costoDe(r);
    r.evidencia = evidenciaDe({ ...r, huecos: racha.huecos }, fuera);
    listados.push(r);
  }
  // «También se cobra en…»: el mismo comercio, recurrente en otra carpeta.
  for (const r of listados) {
    r.tambien_en = r.via === "comercio"
      ? [...new Set(listados.filter((o) => o !== r && o.via === "comercio" && o.comercio === r.comercio && o.institucion !== r.institucion && o.vida.estado !== "ya-no-cobra").map((o) => o.institucion))].sort(porNombre)
      : [];
  }
  const orden = (a, b) => b.costo.al_anio_centavos - a.costo.al_anio_centavos || porNombre(a.id, b.id);
  return {
    recurrentes: listados.filter((r) => r.vida.estado !== "ya-no-cobra").sort(orden),
    ya_no_cobran: listados.filter((r) => r.vida.estado === "ya-no-cobra").sort(orden),
    debiles,
  };
}
