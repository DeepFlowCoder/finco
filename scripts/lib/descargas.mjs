// descargas — la vista de DESCARGAS: qué falta bajar y cuándo se espera el próximo estado.
//
// POR QUÉ EXISTE. El capitán pidió, textual: «quiero esa vista de cobertura de descargas. ver
// que meses hay que descargar y cuando se espera el proximo estado de cuenta». Son DOS
// preguntas que YA se contestaban por separado, en DOS lugares que no se hablan:
//
//   · «qué meses hay que descargar» — `mapaDeCobertura` (lib/cobertura.mjs), armado una sola
//     vez en lib/cobertura-disco.mjs: por cuenta, qué meses están cargados, cuáles en disco
//     sin cargar, y cuáles ni siquiera se bajaron (`falta`).
//   · «cuándo se espera el próximo» — `tarjeta.corte` (el modelo del hogar) + el calendario
//     de lib/tarjetas.mjs (`proximoDiaDelMes`), que ya computa el próximo corte por tarjeta.
//
// Lo que falta es el JOIN, más UNA cosa que ninguna mitad hace hoy: decir qué está VENCIDO.
//
// UNA VISTA QUE SÓLO LISTA HUECOS ES LA MISMA VISTA CON OTRA TIPOGRAFÍA. Lo que la vuelve
// útil es marcar lo VENCIDO: el corte pasó, más un margen de gracia, y el estado sigue sin
// bajar. Ésa es la señal que impide que el atraso crezca, y es la mitad de la definición de
// hecho del capitán: el 100% de los estados en la bandeja.
//
// PURO: no toca disco ni base. Entra el mapa de cobertura YA derivado y los cortes YA leídos
// del modelo; sale la vista. `hoy` entra como string, nunca se lee el reloj acá — igual que
// lib/tarjetas.mjs. Se testea con fixtures inventados, sin un solo PDF real.
//
// LEAK-SAFE: la unidad es (cuenta, mes, fecha, día de corte, conteo). Ni un monto, ni un
// número de cuenta, ni una fila de un documento, ni un nombre de archivo completo. La cuenta
// ya es la etiqueta de la carpeta y alcanza — el mismo contrato que lib/cobertura.mjs.

import { proximoDiaDelMes, diasEntre } from "./tarjetas.mjs";
// La regla de exigencia tiene UN dueño (`lib/cobertura.mjs`, recibo 0233): cuándo corta el estado
// de un mes (`corteDelPeriodo`, con la convención de etiqueta de la cuenta) y cuál es la regla de
// cada cuenta (`reglaDeCuenta`). Esta vista la LEE; no la vuelve a escribir.
import { corteDelPeriodo, reglaDeCuenta } from "./cobertura.mjs";

// ─────────────────────────────────────────────────────────────────────────────
// DECISIÓN DE DISEÑO 2 — el margen de gracia. Un estado no está atrasado la mañana
// siguiente a su corte: el banco tarda un día o dos en publicar el PDF, y el capitán baja en
// tandas, no todos los días. Siete días alcanzan para las dos cosas sin volver la señal muda:
// un corte del 11 vencido el 18, uno del 19 vencido el 26. Se elige 7 y se IMPRIME en la
// vista (vencido = corte hace ≥ 7 días), no queda enterrado en el código.
//
// No se afloja más: 14 días ya deja pasar un corte entero del emisor más rápido (día 11),
// y entonces "vencido" empieza a significar "atrasado dos ciclos", que ya no es una alarma
// temprana. 7 es el punto donde la señal llega a tiempo y no grita en falso.
// ─────────────────────────────────────────────────────────────────────────────
export const GRACIA_DIAS = 7;

const esCorteValido = (c) => Number.isInteger(c) && c >= 1 && c <= 31;

/**
 * El día de corte POR INSTITUCIÓN (carpeta), desde las tarjetas del modelo.
 *
 * EL JOIN. La cobertura identifica cuentas por `resolverCuenta` (carpeta + nombre de
 * archivo); para una tarjeta esa identidad ES la carpeta — lo que el modelo guarda en
 * `tarjeta.institucion`. Esta función arma el mapa carpeta → corte que la vista va a
 * consultar, y es la ÚNICA pieza que traduce de un espacio de nombres al otro.
 *
 * DECISIÓN DE DISEÑO 1 — el corte de lo que NO es tarjeta. `tarjeta.corte` cubre las
 * tarjetas. Una cuenta de débito (`captacion`, `corriente`) no tiene ese campo en su
 * entidad (`cuenta` sólo lleva `{saldo}`), y el nombre de archivo de Santander no trae el
 * corte sino la fecha de DESCARGA. NO se inventa un día: la cuenta queda SIN corte, y la
 * vista lo dice ("día de corte no establecido") en vez de mostrar una fecha adivinada.
 * Ciego no es verde: una fecha predicha sobre una adivinanza es exactamente un verde falso.
 *
 * FAIL-CLOSED en la colisión: dos tarjetas del MISMO folder con cortes DISTINTOS no se
 * desempatan — la carpeta queda con `corte: null` y `ambiguo: true`, y la vista la trata
 * como "no establecido". Elegir una sería adivinar cuál de las dos es la que manda.
 *
 * @param {Array<{institucion?:string|null, corte?:number|null, etiqueta?:string|null}>} tarjetas
 *        lo que devuelve `leerTarjetas(db)` (o un fixture inventado).
 * @returns {Map<string, {corte:number|null, etiqueta:string|null, ambiguo:boolean}>}
 */
export function cortesPorInstitucion(tarjetas = []) {
  const mapa = new Map();
  for (const t of tarjetas || []) {
    const inst = String(t?.institucion ?? "").trim();
    if (!inst) continue;
    const corte = esCorteValido(t?.corte) ? t.corte : null;
    if (!mapa.has(inst)) {
      mapa.set(inst, { corte, etiqueta: t?.etiqueta ?? null, ambiguo: false });
      continue;
    }
    const prev = mapa.get(inst);
    if (prev.corte !== corte) {
      // Dos tarjetas del mismo folder que no dicen lo mismo: la carpeta no decide, y no se
      // elige una — es el mismo guard fail-closed de `resolverCuenta` con DOS discriminadores.
      mapa.set(inst, { corte: null, etiqueta: null, ambiguo: true });
    }
  }
  return mapa;
}

/**
 * ¿Un mes SIN documento está VENCIDO?
 *
 * El corte del estado `periodo` lo dice `corteDelPeriodo` (`lib/cobertura.mjs`), la MISMA fecha
 * con la que la cobertura decide si ese mes ya se exige: el día `corte` del mes `periodo` con la
 * convención de siempre (`2026-08` corte 19 ⇒ 2026-08-19), o del mes SIGUIENTE cuando la cuenta
 * nombra sus estados por el mes cubierto (`desfase` 1: `2026-08` corte 1 ⇒ 2026-09-01). Está
 * vencido cuando ese corte pasó hace `graciaDias` o más y el estado sigue sin bajar.
 * Un corte SIN conocer (null/inválido) NO puede estar vencido: sin día no hay fecha que haya
 * pasado, y marcarlo vencido sería afirmar un atraso que no se pudo medir (recibo 0141 §3a).
 *
 * @param {string} periodo  `YYYY-MM` del mes que falta.
 * @param {number|null} corte  día de corte (1-31) o null si no se estableció.
 * @param {string} hoy  `YYYY-MM-DD`.
 * @param {number} [graciaDias]  margen de gracia (default `GRACIA_DIAS`).
 * @param {0|1} [desfase]  convención de etiqueta de la cuenta (`desfaseDeEtiqueta`); default 0.
 * @returns {boolean}
 */
export function estaVencido(periodo, corte, hoy, graciaDias = GRACIA_DIAS, desfase = 0) {
  if (!esCorteValido(corte)) return false;
  const c = corteDelPeriodo(String(periodo || ""), { corte, desfase });
  if (!c) return false;
  return diasEntre(c.fecha, hoy) >= graciaDias;
}

/**
 * La vista entera: por cuenta, qué falta bajar, qué está vencido, y cuándo se espera el
 * próximo. NO calcula cobertura ni corte — los recibe ya derivados.
 *
 * @param {object} p
 * @param {Array<{cuenta:string, filas:Array<{periodo:string, estado:string}>, regla?:object,
 *        siguiente?:object}>} [p.cuentas]  las cuentas de `mapaDeCobertura`: identidad, filas por
 *        mes y la REGLA con la que esa cobertura las exigió (`regla`, `siguiente`). La vista lee
 *        esa regla; sólo si una cuenta no la trae (un fixture) la deriva de `cortes` con la misma
 *        `reglaDeCuenta`, con la convención de siempre.
 * @param {Map<string, {corte:number|null, etiqueta?:string|null, ambiguo?:boolean}>} [p.cortes]
 *        salida de `cortesPorInstitucion` — carpeta → día de corte.
 * @param {string} p.hoy  `YYYY-MM-DD`.
 * @param {number} [p.graciaDias]  margen de gracia (default `GRACIA_DIAS`).
 * @returns {{hoy:string, graciaDias:number, filas:Array, total:object}}
 */
export function vistaDeDescargas({ cuentas = [], cortes = new Map(), hoy, graciaDias = GRACIA_DIAS } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(hoy || ""))) throw new Error("vistaDeDescargas: hoy debe ser YYYY-MM-DD");
  const gracia = Number.isInteger(graciaDias) && graciaDias >= 0 ? graciaDias : GRACIA_DIAS;

  const filas = [];
  for (const c of cuentas || []) {
    const cuenta = String(c?.cuenta ?? "");
    // LA REGLA DE ESTA CUENTA es la que la cobertura usó para exigir sus meses: un solo dueño. El
    // corte sólo vale si es un día real 1-31; ambiguo o ausente ⇒ null (honesto, no adivinado).
    const regla = c?.regla && typeof c.regla === "object" ? c.regla : reglaDeCuenta({ cuenta, cortes });
    const corte = esCorteValido(regla.corte) ? regla.corte : null;
    const desfase = regla.desfase === 1 ? 1 : 0;

    const faltan = (c?.filas || [])
      .filter((f) => f?.estado === "falta")
      .map((f) => f.periodo)
      .sort();

    // Cada mes sin documento se juzga contra el corte de SU estado (con la convención de etiqueta
    // de la cuenta): cuántos días pasaron desde que se generó. Un mes con corte sin conocer nunca
    // está vencido (no se puede afirmar).
    const vencidos = faltan
      .filter((p) => estaVencido(p, corte, hoy, gracia, desfase))
      .map((p) => {
        const fecha = corteDelPeriodo(p, { corte, desfase }).fecha;
        return { periodo: p, corte: fecha, diasDesdeCorte: diasEntre(fecha, hoy) };
      });

    // El PRÓXIMO estado esperado es el próximo corte, mire hacia delante o caiga hoy. Para una
    // cuenta sin corte no hay fecha que predecir: null, y la vista lo dice con sus palabras.
    const proximo = corte != null ? proximoDiaDelMes(corte, hoy) : null;
    const diasAProximo = proximo != null ? diasEntre(hoy, proximo) : null;

    filas.push({
      cuenta,
      // D3 (recibo 0426): una cuenta del registro sin ningún estado; su único mes es el primero.
      sin_estados: c?.sin_estados === true,
      etiquetas: Array.isArray(c?.etiquetas) ? [...c.etiquetas] : [],
      corte,
      desfase,
      corteConocido: corte != null,
      proximo,
      diasAProximo,
      faltan,
      nFaltan: faltan.length,
      vencidos,
      nVencidos: vencidos.length,
      // Lo que AÚN NO se exige (el mes siguiente de la cobertura): no es «falta», y se dice.
      siguiente: c?.siguiente ?? null,
    });
  }

  // Lo VENCIDO primero, y unmissable: es la señal que la vista existe para dar. Después, lo
  // que más falta bajar; el nombre desempata para que la salida sea estable.
  filas.sort((a, b) =>
    (b.nVencidos - a.nVencidos) ||
    (b.nFaltan - a.nFaltan) ||
    a.cuenta.localeCompare(b.cuenta),
  );

  const nCuentasConFaltan = filas.filter((f) => f.nFaltan > 0).length;
  const total = {
    nCuentas: filas.length,
    nFaltan: filas.reduce((s, f) => s + f.nFaltan, 0),
    nVencidos: filas.reduce((s, f) => s + f.nVencidos, 0),
    nCuentasVencidas: filas.filter((f) => f.nVencidos > 0).length,
    nCuentasConFaltan,
    // Cuentas que DEBEN estados y no se pueden predecir: sin corte, no hay "próximo" ni
    // "vencido" que afirmar. Decirlas es la otra mitad de la honestidad de la vista.
    nCuentasSinCorte: filas.filter((f) => f.nFaltan > 0 && f.corte == null).length,
  };

  return { hoy, graciaDias: gracia, filas, total };
}
