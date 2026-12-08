// categorizacion-ledger — LA categorización del ledger, compuesta UNA vez (recibo 0236).
//
// Cuatro capas, y el ORDEN es la decisión (cada una gana a las de arriba):
//
//   1. TAXONOMÍA (`categorizar.mjs`): texto + LADO. Un cargo jamás cae en una categoría de abono.
//   2. REGLAS LOCALES del capitán (`categorizacion-local.mjs`): su palabra le gana a una regla
//      genérica trackeada (D2).
//   2b. VIVIENDA POR TOTAL MENSUAL (`vivienda-mensual.mjs`, recibo 0237): en los meses que RESUELVE
//      (una sola combinación de retiros + una transferencia cabe en su total ± tolerancia) manda
//      sobre las reglas por importe para sus candidatas — lo elegido es vivienda, los retiros que
//      sobran son efectivo, y una regla por importe no puede sumar otra pieza de vivienda ese mes.
//      En los meses que NO resuelve (ambiguos o sin combinación) no toca nada: deciden las reglas
//      por importe y la taxonomía, como antes. Por qué en ese orden: el total del mes es la
//      declaración más específica que el capitán hizo sobre esas filas (dice cuáles y cuántas), y
//      una regla por importe exacto es la que se pierde los meses en que el importe cambió.
//   3. ESTRUCTURA (`emparejar.mjs`): el PAR de traspasos llena un hueco que el texto dejó vacío, el
//      DESTINO de una transferencia de salida (`destino-transferencia.mjs`, recibo 0328: la
//      terminación que el estado imprime debajo es de tu tarjeta o de tu cuenta declarada, o el
//      concepto lo nombra) también, en las dos piernas, y la LIGADURA MSI refina una parcialidad
//      cuya compra ya se contó. No toca lo del capitán.
//   4. OVERRIDES por `linea_hash` (`reclasificacion.mjs`): un hecho sobre UNA fila gana a todo.
//
// POR QUÉ UN SOLO MÓDULO: `categorizar` escribe la capa persistida, `reclasificar` muestra la
// categoría «actual» de cada fila y `proponer-reglas` decide qué es residuo. Si cada uno compusiera
// las capas por su cuenta, el día que uno se olvide de una capa la lista de `proponer` propondría
// reglas para un residuo que no es el real, y nadie lo notaría.
//
// LA MITAD DE TEXTO NO VE MONTOS. Recibe dos vistas de cada fila: `texto` (`leerTransacciones`:
// id, descripción, lado, institución) y `movimientos` (`leerMovimientosParaEstructura`: id, fecha,
// periodo, institución, monto, linea_hash). `categorizar()` sólo recibe la primera; las capas que
// por naturaleza comparan importes (estructura, reglas locales con importe) reciben la unión.
//
// PURO. LEAK-SAFE en su SALIDA: ids, categorías, reglas (`local:<n>`, `par:<carpeta>`,
// `liga:<N>`, tokens de la taxonomía) y conteos.

import { categorizarLista } from "./categorizar.mjs";
import { aplicarReglasLocales } from "./categorizacion-local.mjs";
import { aplicarEstructura } from "./emparejar.mjs";
import { nombresDelHogar } from "./destino-transferencia.mjs";
import { aplicarOverrides, indexar, categoriasValidas } from "./reclasificacion.mjs";
import { resolverViviendaMensual, mesPublico, CATEGORIA_VIVIENDA, CATEGORIA_RESTO, MARCADOR, MARCADOR_RESTO } from "./vivienda-mensual.mjs";

/** El origen de una asignación de la taxonomía: dice POR QUÉ quedó donde quedó. */
function origenDeTaxonomia(a, tax) {
  if (a.categoria !== tax.sin_categoria) return "taxonomia";
  if (a.ambiguo) return "ambiguo";
  if (a.ladoContradicho) return "lado";
  return null;
}

/**
 * La capa 2b. Arma las restricciones con los hechos del capitán, resuelve mes por mes y aplica
 * sobre `base` (lo muta: es el mapa de trabajo de la composición).
 *  · `fijas`: filas con un override a vivienda — TIENEN que estar en la combinación.
 *  · `excluidas`: filas con un override a otra categoría, o que una regla local suya manda a otra
 *    categoría — NO pueden estar.
 * @returns {{quitadasALocal:number[], resumen:Object|null}} `quitadasALocal` = ids que una regla
 *   local por fila había reclamado y la regla mensual le quitó (para que su conteo diga la verdad).
 */
function aplicarViviendaMensual({ filas, base, deTaxonomia, viviendaMensual, store, tax }) {
  if (!viviendaMensual) return { quitadasALocal: [], resumen: null, detalle: null };
  const idx = indexar(store || { version: 1, overrides: [] });
  const fijas = new Set();
  const excluidas = new Set();
  for (const f of filas) {
    const o = typeof f.linea_hash === "string" && f.linea_hash ? idx.get(f.linea_hash) : null;
    if (o) { (o.categoria === CATEGORIA_VIVIENDA ? fijas : excluidas).add(f.id); continue; }
    const a = base.get(f.id);
    if (a?.origen === "local" && a.categoria !== CATEGORIA_VIVIENDA) excluidas.add(f.id);
  }
  const r = resolverViviendaMensual(filas, viviendaMensual, { fijas, excluidas });
  const metaDe = (id) => (tax?.categorias || []).find((c) => c.id === id)?.meta ?? null;
  const quitadasALocal = [];
  let aVivienda = 0, aEfectivo = 0, devueltas = 0;
  const poner = (id, categoria, regla) => {
    if (base.get(id)?.origen === "local") quitadasALocal.push(id);
    base.set(id, { ...base.get(id), categoria, meta: metaDe(categoria), regla, ambiguo: null, ladoContradicho: null, origen: MARCADOR });
  };
  for (const m of r.meses) {
    if (m.estado !== "resuelto") continue;
    for (const id of m.elegidas) { poner(id, CATEGORIA_VIVIENDA, MARCADOR); aVivienda += 1; }
    for (const id of m.resto) { poner(id, CATEGORIA_RESTO, MARCADOR_RESTO); aEfectivo += 1; }
    // Una transferencia NO elegida no es vivienda ese mes: si una regla por importe se la había
    // llevado, vuelve a lo que diga la taxonomía (la vivienda del mes ya está entera).
    for (const id of m.otras) {
      const a = base.get(id);
      if (a?.origen === "local" && a.categoria === CATEGORIA_VIVIENDA) {
        quitadasALocal.push(id);
        base.set(id, { ...deTaxonomia.get(id) });
        devueltas += 1;
      }
    }
  }
  // Lo que viaja hacia afuera: estados y conteos por mes, sin ids.
  const meses = r.meses.map(mesPublico);
  return {
    quitadasALocal,
    detalle: r,
    resumen: { meses, resueltos: r.resueltos, ambiguos: r.ambiguos, sinCombinacion: r.sinCombinacion, aVivienda, aEfectivo, devueltas, fijadas: fijas.size },
  };
}

/**
 * (id) → la categoría de la corrección del capitán sobre esa fila (capa 4), o null. La capa 4 corre
 * DESPUÉS de la estructura; el destino sólo la usa para DECIR por qué no movió una entrada (recibo 0330).
 * La misma regla de `aplicarOverrides`: por `linea_hash`, y sólo una categoría válida.
 */
function correccionDe({ filas, store, tax }) {
  const idx = indexar(store || { version: 1, overrides: [] });
  const validas = categoriasValidas(tax);
  const hashDe = new Map(filas.map((f) => [f.id, f.linea_hash]));
  return (id) => {
    const h = hashDe.get(id);
    const o = typeof h === "string" && h ? idx.get(h) : null;
    return o && validas.has(o.categoria) ? o.categoria : null;
  };
}

/**
 * @param texto       [{id, descripcion, lado, institucion}]
 * @param movimientos [{id, linea_hash, fecha, periodo, institucion, monto_centavos}]
 * @param tax         la taxonomía (ya validada)
 * @param reglasLocales reglas YA validadas (`validarLocal(...).reglas`), o []
 * @param viviendaMensual la regla del total mensual YA validada (`validarLocal(...).vivienda`), o null
 * @param convenciones Map institucion → convención
 * @param store       el store de `reclasificaciones.json`, o null
 * @param detalles    [{id, terminacion, beneficiario, concepto, lectura, lado}] (`leerDetallesDeTransferencia`;
 *   en una entrada —`lado:"entrada"`, recibo 0332— `beneficiario` ES el remitente)
 * @param tarjetas    [{institucion, terminacion}] lo que imprimen tus estados (`leerTerminaciones`)
 * @param cuentasPropias las cuentas que el capitán declaró (`validarLocal(...).cuentasPropias`)
 * @param nombresPropios los nombres que el capitán declaró (`validarLocal(...).nombresPropios`, recibo 0329)
 * @param participantes las ETIQUETAS de los participantes del modelo (`leerParticipantes`)
 *   Sin `detalles` la composición es la de siempre, byte a byte (no hay clave `estructura.destino`).
 * @param detalleVivienda sólo para una sesión interactiva local: expone ids candidatos; default false
 * @returns {{asignaciones:Array, total:number, categorizadas:number, sinCategoria:number,
 *   cobertura:number, porCategoria:Object, ambiguos:string[], porDeclarar:Object,
 *   local:{capturas:number[]}, estructura:Object, overrides:Object, porOrigen:Object}}
 */
export function categorizarLedger({ texto, movimientos = [], tax, reglasLocales = [], viviendaMensual = null, convenciones = new Map(), store = null, detalles = [], tarjetas = [], cuentasPropias = [], nombresPropios = [], participantes = [], detalleVivienda = false }) {
  const res = categorizarLista(texto, tax);
  const porIdMov = new Map(movimientos.map((m) => [m.id, m]));
  const deTaxonomia = new Map(res.asignaciones.map((a) => [a.id, { ...a, origen: origenDeTaxonomia(a, tax) }]));
  const base = new Map(deTaxonomia);
  // La unión de las dos vistas, sólo para las capas que comparan importes.
  const filas = texto.map((t) => ({ ...porIdMov.get(t.id), ...t }));

  // 2 · reglas locales: ganan a la taxonomía.
  const loc = aplicarReglasLocales(filas, reglasLocales, tax);
  for (const [id, a] of loc.porId) base.set(id, { ...base.get(id), ...a, ambiguo: null, ladoContradicho: null, origen: "local" });

  // 2b · vivienda por total mensual: decide SÓLO los meses que resuelve.
  const viv = aplicarViviendaMensual({ filas, base, deTaxonomia, viviendaMensual, store, tax });
  for (const id of viv.quitadasALocal) {
    const n = Number(String(loc.porId.get(id)?.regla || "").split(":")[1]);
    if (Number.isInteger(n) && n >= 1) loc.capturas[n - 1] -= 1;
  }

  // 3 · estructura: llena huecos y refina, sin tocar lo del capitán.
  // Corre con detalle de salida o con un nombre del hogar (las ENTRADAS con tu nombre, recibo 0329).
  const destino = detalles.length || nombresDelHogar({ declarados: nombresPropios, participantes }).length ? { detalles: new Map(detalles.map((d) => [d.id, d])), tarjetas, cuentasPropias, nombresPropios, participantes, correccion: correccionDe({ filas, store, tax }) } : null;
  const est = aplicarEstructura({ filas, base, tax, convenciones, destino });
  for (const [id, a] of est.porId) base.set(id, { ...base.get(id), ...a, ambiguo: null, ladoContradicho: null });

  // 4 · overrides por linea_hash: ganan a todo. `aplicarOverrides` devuelve el mapa entero.
  const conHash = filas.filter((f) => typeof f.linea_hash === "string" && f.linea_hash);
  const ov = aplicarOverrides(conHash, base, store || { version: 1, overrides: [] }, tax);
  for (const [id, a] of ov.porId) {
    if (a.regla === "manual") base.set(id, { ...base.get(id), ...a, ambiguo: null, ladoContradicho: null, origen: "manual" });
  }

  const asignaciones = texto.map((t) => {
    const a = base.get(t.id);
    return { id: t.id, categoria: a.categoria, meta: a.meta ?? null, regla: a.regla ?? null, ambiguo: a.ambiguo ?? null, ladoContradicho: a.ladoContradicho ?? null, origen: a.origen ?? null };
  });
  const porCategoria = {};
  const porOrigen = {};
  const porDeclarar = {};
  const ambiguos = [];
  for (const a of asignaciones) {
    porCategoria[a.categoria] = (porCategoria[a.categoria] || 0) + 1;
    const o = a.origen ?? "ninguna";
    porOrigen[o] = (porOrigen[o] || 0) + 1;
    if (a.ladoContradicho) porDeclarar[a.ladoContradicho] = (porDeclarar[a.ladoContradicho] || 0) + 1;
    if (a.ambiguo) ambiguos.push(a.ambiguo);
  }
  const total = asignaciones.length;
  const sinCategoria = porCategoria[tax.sin_categoria] || 0;
  const categorizadas = total - sinCategoria;
  return {
    asignaciones,
    total,
    categorizadas,
    sinCategoria,
    cobertura: total ? Number(((categorizadas / total) * 100).toFixed(2)) : 0,
    porCategoria,
    porOrigen,
    porDeclarar,
    ambiguos,
    local: { capturas: loc.capturas },
    vivienda: viv.resumen,
    ...(detalleVivienda ? { detalleVivienda: viv.detalle } : {}),
    estructura: {
      pares: est.pares, paresAplicados: est.paresAplicados, ambiguos: est.ambiguos, ligadas: est.ligadas, sinLigar: est.sinLigar, cubiertos: est.cubiertos, diferimientos: est.diferimientos,
      ...(est.destino ? { destino: est.destino } : {}),
    },
    overrides: { aplicados: ov.aplicados, invalidos: ov.invalidos, noEncontrados: ov.noEncontrados },
  };
}

/**
 * Cobertura por DINERO por LADO: qué fracción del dinero que sale (cargos) y del que entra
 * (abonos) quedó con categoría. Las dos bases van APARTE porque lado a lado se leen como la misma
 * población (hallazgo 4 del diagnóstico). Devuelve porcentajes — jamás un importe.
 * @returns {{cargos:{filas,pct}, abonos:{filas,pct}}}
 */
export function coberturaPorLado(asignaciones, movimientos, tax) {
  const monto = new Map(movimientos.map((m) => [m.id, m.monto_centavos]));
  const acc = { cargo: { tot: 0, cat: 0, filas: 0 }, abono: { tot: 0, cat: 0, filas: 0 } };
  for (const a of asignaciones) {
    const m = monto.get(a.id);
    if (!Number.isFinite(m) || m === 0) continue;
    const x = acc[m < 0 ? "cargo" : "abono"];
    x.tot += Math.abs(m); x.filas += 1;
    if (a.categoria !== tax.sin_categoria) x.cat += Math.abs(m);
  }
  const pct = (x) => (x.tot ? Number(((x.cat / x.tot) * 100).toFixed(1)) : null);
  return { cargos: { filas: acc.cargo.filas, pct: pct(acc.cargo) }, abonos: { filas: acc.abono.filas, pct: pct(acc.abono) } };
}
