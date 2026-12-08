// acciones/vivienda — la VIVIENDA POR TOTAL MENSUAL como actos (SPEC-app-local§2, PR 1; recibo 0237).
//
// Tres actos, todos de clase A (en-proceso):
//   · `declarar` — sobre `data/categorizacion-local.json`. `simular` arma la declaración con
//     `declaracionDeVivienda` (las claves en su orden: son los bytes del archivo), la juzga con
//     `erroresDeViviendaMensual` y la SIMULA mes por mes contra el ledger: qué resuelve, qué queda
//     ambiguo, qué cambia de categoría respecto de hoy y cómo responde el MISMO total a otras
//     tolerancias. EL TOTAL ENTRA YA PARSEADO: por stdin en la terminal, por POST en la pantalla,
//     jamás por argv ni URL; esta capa no lo imprime ni lo devuelve en ningún resumen.
//   · `quitar`   — la regla mensual (hay una sola).
//   · `marcarMes` — sobre `data/reclasificaciones.json`: en un mes AMBIGUO, elegir cuál
//     transferencia es la de vivienda. `ver` lista SÓLO las candidatas que forman una combinación
//     válida (con fecha, hora, importe y descripción: son para la pantalla del capitán), `simular`
//     pone el override y RE-SIMULA el mes, y el plan existe sólo si el mes queda `resuelto`.
//
// Los jueces son los de `lib/vivienda-mensual.mjs` y la composición la de `categorizar`.

import { declaracionDeVivienda, erroresDeViviendaMensual, CATEGORIA_VIVIENDA, TOLERANCIA_DEFAULT_CENTAVOS } from "../vivienda-mensual.mjs";
import { ponerViviendaLocal, quitarViviendaLocal } from "../categorizacion-local.mjs";
import { ponerOverride, storeVacio } from "../reclasificacion.mjs";
import { parseAmountToCentavos } from "../ingesta.mjs";
import { componer, cambiosDeComposicion, armarPlan, negativa, aplicarPlan } from "./comun.mjs";

// Las tolerancias contra las que se mide el MISMO total (resueltos/ambiguos/sin combinación).
export const TOLERANCIAS_DE_SENSIBILIDAD = Object.freeze([0, 2500, 5000, 10000, 15000, 20000]);

/** Lo que dice cada motivo de `erroresDeViviendaMensual`, para quien la tecleó (la pantalla). */
export const GLOSAS_DE_VIVIENDA = Object.freeze({
  "total-invalido": "el total al mes es un monto en pesos, positivo",
  "tolerancia-invalida": "la tolerancia es un monto en pesos, 0 o más",
  "tolerancia-mayor-que-el-total": "la tolerancia no puede ser igual o mayor que el total",
  "instituciones-invalidas": "elige al menos una carpeta",
  "texto-retiro-corto": "el texto del retiro es muy corto",
  "texto-transferencia-corto": "el texto de la transferencia es muy corto",
  "textos-se-solapan": "un texto está dentro del otro: la misma fila sería retiro y transferencia",
  "retiros-fuera-de-rango": "los retiros van de 1 a 4, y el mínimo no pasa del máximo",
  "categoria-vivienda-ausente": "la taxonomía ya no tiene la categoría de vivienda",
  "categoria-resto-ausente": "la taxonomía ya no tiene la categoría de efectivo",
});

/** Pesos tecleados → centavos (o null): el «$» delante y las comas de miles se aceptan. */
const centavosDeTexto = (t) => parseAmountToCentavos(String(t ?? "").trim().replace(/^\$/, ""));

/**
 * EL TOTAL Y LA TOLERANCIA, como los teclea el capitán: la terminal los lee de STDIN (línea 1 y 2) y
 * la pantalla del cuerpo del POST, y los dos los convierten ACÁ (una sola lectura de lo tecleado).
 * El total es en pesos y positivo; la tolerancia en pesos, 0 o más, y vacía es la de siempre.
 * @returns {{ok:true, total_centavos:number, tolerancia_centavos:number} | {ok:false, motivo:"total-invalido"|"tolerancia-invalida"}}
 */
export function montosDeTexto(total, tolerancia) {
  const t = centavosDeTexto(total);
  if (!Number.isInteger(t) || t <= 0) return negativa("total-invalido");
  const vacia = String(tolerancia ?? "").trim() === "";
  const tol = vacia ? TOLERANCIA_DEFAULT_CENTAVOS : centavosDeTexto(tolerancia);
  if (!Number.isInteger(tol) || tol < 0) return negativa("tolerancia-invalida");
  return { ok: true, total_centavos: t, tolerancia_centavos: tol };
}

/** VER: la regla declarada hoy y sus meses (sin ledger, `meses` es null: no se pudo medir). */
export function ver(insumos) {
  const comp = insumos.ledger ? componer(insumos).comp : null;
  return { insumos, declarada: insumos.viviendaMensual, meses: comp?.vivienda ? comp.vivienda.meses : null };
}

/**
 * La declaración que se escribiría, con los opcionales sólo si vinieron (la forma del CLI).
 * `entrada` = {total_centavos, tolerancia_centavos, instituciones, texto_retiro?,
 * texto_transferencia?, min_retiros?, max_retiros?, nota?}.
 */
export function declaracionDeEntrada(entrada, hoy) {
  return declaracionDeVivienda({
    total_centavos: entrada.total_centavos, tolerancia_centavos: entrada.tolerancia_centavos, instituciones: entrada.instituciones,
    ...(entrada.texto_retiro ? { texto_retiro: entrada.texto_retiro } : {}),
    ...(entrada.texto_transferencia ? { texto_transferencia: entrada.texto_transferencia } : {}),
    ...(entrada.min_retiros != null ? { min_retiros: entrada.min_retiros } : {}),
    ...(entrada.max_retiros != null ? { max_retiros: entrada.max_retiros } : {}),
    nota: entrada.nota, declarada_en: hoy,
  });
}

/** SIMULAR declarar (o REEMPLAZAR) la regla mensual. */
function simularDeclarar(estado, entrada) {
  const { insumos } = estado;
  const v = declaracionDeEntrada(entrada, insumos.hoy);
  const errores = erroresDeViviendaMensual(v, insumos.tax);
  if (errores.length) return negativa("regla-invalida", { errores });
  let simulacion = null;
  if (insumos.ledger) {
    const hoy = componer(insumos);
    const nuevo = componer(insumos, { viviendaMensual: v });
    const conMov = new Set(nuevo.filas.map((f) => f.institucion));
    const cambios = cambiosDeComposicion(hoy.filas, nuevo.filas);
    const sensibilidad = TOLERANCIAS_DE_SENSIBILIDAD.filter((t) => t < v.total_centavos).map((t) => {
      const x = componer(insumos, { viviendaMensual: { ...v, tolerancia_centavos: t } }).comp.vivienda;
      return { tolerancia_centavos: t, resueltos: x.resueltos, ambiguos: x.ambiguos, sinCombinacion: x.sinCombinacion };
    });
    simulacion = {
      sinMovimiento: v.instituciones.filter((i) => !conMov.has(i)),
      vivienda: nuevo.comp.vivienda,
      cambios: cambios.conteo,
      firmaCambios: cambios.firma,
      sensibilidad,
    };
  }
  const local = ponerViviendaLocal(insumos.local, v);
  return armarPlan({
    accion: "vivienda.declarar",
    escrituras: [{ ruta: insumos.rutas.local, sha_antes: insumos.shas.local, valor: local }],
    firma: simulacion,
    despues: { local },
    declaracion: v,
    reemplaza: Boolean(insumos.viviendaMensual),
    simulacion,
  });
}

/** SIMULAR quitar la regla mensual. */
function simularQuitar(estado) {
  const { insumos } = estado;
  if (!insumos.viviendaMensual) return negativa("nada-que-quitar");
  const local = quitarViviendaLocal(insumos.local);
  return armarPlan({
    accion: "vivienda.quitar",
    escrituras: [{ ruta: insumos.rutas.local, sha_antes: insumos.shas.local, valor: local }],
    despues: { local },
    declarada: insumos.viviendaMensual,
  });
}

// --- marcar la transferencia de un mes AMBIGUO ---------------------------------------------------

const RE_HORA = /\b(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?\b/;

/** La hora que el banco imprimió (en la fecha o en la descripción), o null: «sin hora», jamás un blanco. */
export function horaDe(f) {
  return `${f.fecha} ${f.descripcion}`.match(RE_HORA)?.[0] ?? null;
}

/**
 * VER el mes: las transferencias candidatas, por fecha. Cada una lleva su `linea_hash` (es su
 * IDENTIDAD en la respuesta), fecha, hora, importe y descripción.
 */
function verMes(insumos, { mes }) {
  if (!insumos.viviendaMensual) return negativa("sin-vivienda");
  const { comp, filas } = componer(insumos, { detalleVivienda: true });
  const detalle = comp.detalleVivienda?.meses.find((m) => m.mes === mes);
  if (!detalle || detalle.estado !== "ambiguo") return negativa("mes-ya-no-ambiguo", { mes });
  if (!detalle.solo_transferencia) return negativa("mes-no-solo-transferencia", { mes });
  const ids = new Set(detalle.candidatas);
  const candidatas = filas.filter((f) => ids.has(f.id))
    .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || a.id - b.id)
    // La PROCEDENCIA viaja con cada candidata (su categoría de hoy y POR QUÉ quedó ahí): es lo que la
    // pantalla dibuja por celda (SPEC-app-local§5). La terminal no la imprime.
    .map((f) => ({ id: f.id, linea_hash: f.linea_hash, fecha: f.fecha, hora: horaDe(f), monto_centavos: f.monto_centavos, descripcion: f.descripcion, institucion: f.institucion, categoria: f.categoria, origen: f.origen, regla: f.regla ?? null }));
  return { ok: true, insumos, mes, candidatas };
}

/** SIMULAR marcar una candidata como vivienda: el plan existe sólo si el mes queda RESUELTO. */
function simularMes(estado, { linea_hash }) {
  const { insumos } = estado;
  if (!estado.candidatas.some((c) => c.linea_hash === linea_hash)) return negativa("fila-no-esta");
  const store = ponerOverride(insumos.store ?? storeVacio(), { linea_hash, categoria: CATEGORIA_VIVIENDA, fecha: insumos.hoy });
  const sim = componer(insumos, { store }).comp;
  const mes = sim.vivienda?.meses.find((m) => m.mes === estado.mes);
  if (!mes || mes.estado !== "resuelto") return negativa("no-resuelve");
  return armarPlan({
    accion: "vivienda.marcar",
    escrituras: [{ ruta: insumos.rutas.store, sha_antes: insumos.shas.store, valor: store }],
    firma: { mes },
    despues: { store },
    mes,
  });
}

export const declarar = Object.freeze({ ver, simular: simularDeclarar, aplicar: aplicarPlan });
export const quitar = Object.freeze({ ver, simular: simularQuitar, aplicar: aplicarPlan });
export const marcarMes = Object.freeze({ ver: verMes, simular: simularMes, aplicar: aplicarPlan });
