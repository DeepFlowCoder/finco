// acciones/etiquetas — el ACTO de las etiquetas manuales (SPEC-app-local§2): ver la historia con
// filtros, simular marcas con token y aplicar por el plan protegido.
//
// MISMA forma que `acciones/reclasificar.mjs`: la terminal y la pantalla llaman a las MISMAS tres
// funciones; qué filas entran a la vista, el juicio de cada respuesta y la escritura viven acá.
// La DIFERENCIA con las colas de categoría: la vista parte de TODAS las filas (categorizadas o
// no, las «sin asignar» INCLUIDAS y visibles) y cada respuesta NO toca la categoría — la
// composición (`componer`) se usa para MOSTRAR la categoría actual junto a la fila, jamás para
// medir un efecto sobre ella: una etiqueta no mueve ni un peso de la deuda del instrumento.
//
// LAS RESPUESTAS son marcas parciales (`ponerMarca` FUSIONA): contestar la atribución de una fila
// no le quita el beneficiario ni al revés, y «limpiar» deja la fila sin asignar — visible de nuevo
// en la vista de sin etiqueta.
//
// PURO salvo `aplicarPlan` (escribe por el io que recibe).

import {
  storeVacio, normalizarStore, indexar, validarOperacion, ponerMarca, quitarMarca,
  unirEtiquetas, conEtiqueta, BENEFICIARIOS, ATRIBUCIONES,
} from "../etiquetas.mjs";
import { componer, armarPlan, negativa, aplicarPlan } from "./comun.mjs";

const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * El juez de la PREGUNTA (qué historia se pidió), en el orden de la terminal. Los valores de
 * las etiquetas se validan contra sus catálogos CERRADOS: un filtro mal tecleado se niega
 * nombrado, no devuelve una lista vacía que se lea como «no hay nada».
 * @returns {{ok:true, limite:number} | {ok:false, motivo}}
 */
export function validarFiltros(f, insumos) {
  const limite = Number(f.limite ?? 30);
  if (!Number.isInteger(limite) || limite < 1) return negativa("limite-invalido");
  if (f.lado != null && f.lado !== "cargo" && f.lado !== "abono") return negativa("lado-invalido");
  if (f.convencion != null && f.convencion !== "deuda" && f.convencion !== "activo") return negativa("convencion-invalida");
  for (const b of ["mes", "desde", "hasta"]) {
    if (f[b] != null && !RE_MES.test(f[b])) return negativa("mes-invalido", { bandera: b });
  }
  if (f.desde && f.hasta && f.desde > f.hasta) return negativa("ventana-al-reves");
  if (f.beneficiario != null && !BENEFICIARIOS.includes(f.beneficiario)) return negativa("etiqueta-invalida");
  if (f.atribucion != null && !ATRIBUCIONES.includes(f.atribucion)) return negativa("etiqueta-invalida");
  const instituciones = String(f.institucion ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return { ok: true, limite, instituciones };
}

/**
 * VER la historia: TODAS las filas del ledger en la ventana pedida (las ya categorizadas
 * incluidas, con su categoría de hoy), cada una con su etiqueta o `null` (sin asignar, DICHO),
* ordenadas por peso en dinero. Los totales separan la BASE (todo lo movido en el alcance, que
* los filtros de etiqueta no tocan) de la VISTA (el subconjunto que cumple también el filtro de
* etiqueta): filtrar por «hermano» muestra lo atribuido al hermano, jamás reduce la base.
 */
export function ver(insumos, filtros, juicio = validarFiltros(filtros, insumos)) {
  if (!juicio.ok) return juicio;
  const conv = insumos.ledger.convenciones;
  const conEtiquetaF = (f) => {
    if (filtros.sinEtiqueta) return f.etiqueta == null;
    if (filtros.beneficiario != null && f.etiqueta?.beneficiario !== filtros.beneficiario) return false;
    if (filtros.atribucion != null && f.etiqueta?.atribucion !== filtros.atribucion) return false;
    return true;
  };
  const enVentana = (f) => {
    const mes = String(f.fecha).slice(0, 7);
    return (filtros.mes == null || mes === filtros.mes)
      && (filtros.desde == null || mes >= filtros.desde)
      && (filtros.hasta == null || mes <= filtros.hasta);
  };
  const filas = unirEtiquetas(componer(insumos).filas, insumos.etiquetas ?? storeVacio())
    .filter((f) => filtros.lado == null || (filtros.lado === "cargo" ? f.monto_centavos < 0 : f.monto_centavos > 0))
    .filter((f) => filtros.convencion == null || (conv.get(f.institucion) ?? null) === filtros.convencion)
    .filter((f) => juicio.instituciones.length === 0 || juicio.instituciones.includes(f.institucion))
    .filter(enVentana);
  // La BASE mide todo lo del alcance del ledger SIN el filtro de etiqueta: es el número contra
  // el que la vista se compara, y el que queda intacto aunque la vista se vacíe.
  const peso = (xs) => xs.reduce((s, f) => s + Math.abs(f.monto_centavos), 0);
  const base = { n: filas.length, peso_centavos: peso(filas) };
  const vista = filas.filter(conEtiquetaF);
  return {
    ok: true,
    modo: "etiquetas",
    insumos,
    filas,
    cola: vista.sort((a, b) => Math.abs(b.monto_centavos) - Math.abs(a.monto_centavos)).slice(0, juicio.limite),
    total: vista.length,
    base,
    vista: {
      n: vista.length,
      peso_centavos: peso(vista),
      con_etiqueta: vista.filter(conEtiqueta).length,
      sin_asignar: filas.length - filas.filter(conEtiqueta).length,
    },
    filtros,
  };
}

/**
 * SIMULAR un lote de respuestas sobre la vista. Cada respuesta:
 *   `{linea_hash, beneficiario?, atribucion?}` — fusión parcial; o
 *   `{linea_hash, limpiar: true}` — deja la fila sin asignar.
 * Una respuesta fuera de la cola niega el lote (`fila-no-esta`); una que el juez rechaza queda
 * en `veredictos` con sus errores y no entra al store.
 */
export function simular(estado, respuestas = []) {
  const { insumos } = estado;
  const enCola = new Set(estado.cola.map((f) => f.linea_hash));
  let store = normalizarStore(insumos.etiquetas ?? storeVacio());
  const aceptadas = [];
  const veredictos = [];
  for (const r of respuestas) {
    if (!enCola.has(r.linea_hash)) return negativa("fila-no-esta");
    const marca = { linea_hash: r.linea_hash, fecha: insumos.hoy };
    if (r.limpiar === true) {
      // «sin asignar»: quita las DOS dimensiones (es la operación «quitar», no un valor).
      marca.beneficiario = null;
      marca.atribucion = null;
    } else {
      // Los campos AUSENTES no se mencionan: `ponerMarca` fusiona sólo lo presente, y un
      // `undefined` explícito se leería como «quítalo». Un campo en `null` sí se menciona: limpia
      // ESA dimensión sin tocar la otra (la operación «quitar» la juzga `validarOperacion`).
      if (r.beneficiario !== undefined) marca.beneficiario = r.beneficiario;
      if (r.atribucion !== undefined) marca.atribucion = r.atribucion;
    }
    const val = validarOperacion(marca);
    veredictos.push({ linea_hash: r.linea_hash, ok: val.ok, errores: val.errores });
    if (!val.ok) continue;
    store = ponerMarca(store, marca);
    aceptadas.push({ linea_hash: r.linea_hash, beneficiario: marca.beneficiario ?? null, atribucion: marca.atribucion ?? null, limpiar: r.limpiar === true });
  }
  return armarPlan({
    accion: "etiquetas.marcar",
    escrituras: aceptadas.length ? [{ ruta: insumos.rutas.etiquetas, sha_antes: insumos.shas.etiquetas, valor: store }] : [],
    firma: { aceptadas: aceptadas.length, veredictos: veredictos.filter((v) => !v.ok).length },
    despues: { etiquetas: store },
    aceptadas,
    veredictos,
  });
}

/** QUITAR todas las etiquetas de una fila por `linea_hash`. No mira el ledger. */
export function simularQuitar(insumos, lineaHash) {
  const antes = normalizarStore(insumos.etiquetas ?? storeVacio());
  const store = quitarMarca(antes, lineaHash);
  return armarPlan({
    accion: "etiquetas.quitar",
    escrituras: [{ ruta: insumos.rutas.etiquetas, sha_antes: insumos.shas.etiquetas, valor: store }],
    despues: { etiquetas: store },
    quitados: antes.marcas.length - store.marcas.length,
  });
}

/** Lo que el `--estado` de la terminal imprime: conteos por valor, sin tocar el ledger. */
export function estadoDe(store) {
  const s = normalizarStore(store);
  const por = (campo, validas) => validas.map((v) => ({ valor: v, n: s.marcas.filter((m) => m[campo] === v).length })).filter((x) => x.n > 0);
  return { marcas: s.marcas.length, beneficiarios: por("beneficiario", BENEFICIARIOS), atribuciones: por("atribucion", ATRIBUCIONES) };
}

export const aplicar = aplicarPlan;
export const etiquetas = Object.freeze({ ver, simular, aplicar });
export const quitar = Object.freeze({ simular: simularQuitar, aplicar: aplicarPlan });
