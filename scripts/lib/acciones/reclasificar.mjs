// acciones/reclasificar — las COLAS de override como acto (SPEC-app-local§2, PR 1).
//
// Una cola es una lista de filas del ledger que el capitán contesta DE A UNA; cada respuesta es un
// OVERRIDE por `linea_hash` en `data/reclasificaciones.json` (clase A, en-proceso). Son dos formas
// de la misma cola, y las dos salen de la MISMA composición que escribe `categorizar`:
//
//   · REVISAR (sueltas · liquidación · finiquito · una categoría): las filas que HOY caen en las
//     categorías pedidas, por peso en dinero; se contesta con una categoría.
//   · MARCAR (`marcar`: la boda): una cola de sí/no hacia UNA categoría (`colaDeMarcado`, que aplica
//     el CONTRATO DE LADO: un abono jamás se marca como gasto).
//
//   · `validarFiltros(filtros, tax)` — el juez de la PREGUNTA (qué cola se pidió), en el orden de
//     siempre: la primera negativa es la que la terminal ya daba.
//   · `ver(insumos, filtros)` — la cola, con fecha, descripción e importe de cada fila (para la
//     pantalla del capitán; esta capa no imprime).
//   · `simular(estado, respuestas)` — `[{linea_hash, categoria}]`: cada respuesta tiene que estar EN
//     la cola (si no, `fila-no-esta`: la pantalla era vieja), se juzga con `validarOverride` (un
//     veredicto por respuesta) y el ledger se RECOMPONE con los overrides para medir el efecto.
//   · `aplicar` — `comun.aplicarPlan`.
//   · `quitar` — sacar un override por `linea_hash` (no mira el ledger).
//
// OVERRIDE ≠ REGLA: acá se guarda un hecho sobre UNA fila; la generalización es de
// `proponer-reglas` y de la sesión de grupos, nunca de esta cola.

import {
  storeVacio, ponerOverride, quitarOverride, indexar, validarOverride, expandirObjetivos, colaDeMarcado,
} from "../reclasificacion.mjs";
import { componer, cambiosDeComposicion, armarPlan, negativa, aplicarPlan } from "./comun.mjs";
import { entrenarMemoria, notaDeAceptacion } from "../memoria-categoria.mjs";

const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * LAS COLAS DEL CAPITÁN, con los filtros de `ops/categorias.sh` (SPEC-app-local§11, P1). Una
 * cola es UNA pregunta con nombre: qué filas se piden y cómo se contestan. La terminal la arma
 * en su `case` y la pantalla la pide por su nombre; si cada superficie escribiera sus filtros,
 * dos «sueltas» terminarían mostrando dos listas. Un test cruza esta tabla contra el guion,
 * bandera por bandera (`app-local.test.mjs`), así que cambiar una sin la otra se pone rojo.
 *
 * `boda` es la única de MARCAR (sí/no hacia `gasto.boda`); su ventana (`desde`/`hasta`) y el texto
 * que acota la cola los pone quien pregunta, y el texto NO se guarda en ningún lado.
 */
export const COLAS = Object.freeze({
  pendientes: Object.freeze({ lado: "cargo", limite: 30 }),
  sueltas: Object.freeze({ lado: "cargo", convencion: "activo", limite: 30 }),
  liquidacion: Object.freeze({ categoria: "ingreso.transferencia,sin-categoria", lado: "abono", convencion: "activo", limite: 10 }),
  finiquito: Object.freeze({ categoria: "mecanica.pago-deuda,ingreso.transferencia,sin-categoria", lado: "abono", convencion: "deuda", limite: 30 }),
  boda: Object.freeze({ marcar: "gasto.boda", lado: "cargo", limite: 60, categoria: "sin-categoria,gasto.*,mecanica.traspaso-propio" }),
});

/** Los filtros de una cola por su nombre, con la ventana y el texto de MARCAR si los hay. */
export function filtrosDeCola(nombre, { desde = null, hasta = null, texto = null } = {}) {
  const base = Object.hasOwn(COLAS, nombre) ? COLAS[nombre] : null;
  if (!base) return null;
  if (base.marcar == null) return { ...base };
  return {
    ...base,
    ...(desde ? { desde } : {}),
    ...(hasta ? { hasta } : {}),
    ...(texto != null && texto !== "" ? { texto } : {}),
  };
}

/**
 * El juez de la PREGUNTA, en el orden en que la terminal la juzgó siempre.
 * `filtros` = {categoria?, lado?, convencion?, mes?, desde?, hasta?, texto?, marcar?, vivienda?, limite?}.
 * @returns {{ok:true, objetivos:Set, objetivo:string, limite:number} | {ok:false, motivo, ...}}
 */
export function validarFiltros(f, tax) {
  const pedidas = String(f.categoria || tax.sin_categoria).split(",").map((c) => c.trim()).filter(Boolean);
  const { objetivos, desconocidas } = expandirObjetivos(pedidas, tax);
  if (desconocidas.length) return negativa("categoria-desconocida", { desconocidas });
  const limite = Number(f.limite ?? 20);
  if (f.lado != null && f.lado !== "cargo" && f.lado !== "abono") return negativa("lado-invalido");
  if (f.convencion != null && f.convencion !== "deuda" && f.convencion !== "activo") return negativa("convencion-invalida");
  for (const b of ["mes", "desde", "hasta"]) {
    if (f[b] != null && !RE_MES.test(f[b])) return negativa("mes-invalido", { bandera: b });
  }
  if (f.desde && f.hasta && f.desde > f.hasta) return negativa("ventana-al-reves");
  if ((f.desde || f.hasta || f.texto != null) && !f.marcar) return negativa("acota-sin-marcar");
  if (f.marcar != null && f.vivienda) return negativa("marcar-y-vivienda");
  if (f.marcar != null && (f.marcar === tax.sin_categoria || !tax.categorias.some((c) => c.id === f.marcar))) {
    return negativa("marcar-destino-invalido");
  }
  return { ok: true, objetivos, objetivo: pedidas.join(","), limite };
}

/**
 * VER la cola. `filtros` ya pasó `validarFiltros` (se le pasa su resultado en `juicio`).
 * `filtros.lineas` (a Set of `linea_hash`) narrows the queue to those rows before its weight cut, so a card answers its own
 * row wherever the queue's weight puts it.
 * @returns {{ok:true, modo:"revisar"|"marcar", cola, total, objetivo, destino, pesoTotal, cats, insumos, filas}}
 */
export function ver(insumos, filtros, juicio = validarFiltros(filtros, insumos.tax)) {
  if (!juicio.ok) return juicio;
  const { tax } = insumos;
  const { filas } = componer(insumos);
  const idx = indexar(insumos.store);
  const conv = insumos.ledger.convenciones;
  const conActual = filas
    .map((f) => ({ ...f, actual: f.categoria, manual: Boolean(idx.get(f.linea_hash)) }))
    .filter((f) => filtros.lado == null || (filtros.lado === "cargo" ? f.monto_centavos < 0 : f.monto_centavos > 0))
    .filter((f) => filtros.convencion == null || (conv.get(f.institucion) ?? null) === filtros.convencion)
    .filter((f) => filtros.mes == null || String(f.fecha).slice(0, 7) === filtros.mes)
    .filter((f) => filtros.lineas == null || filtros.lineas.has(f.linea_hash));
  const pesoTotal = filas.reduce((s, f) => s + Math.abs(f.monto_centavos), 0);
  // La MEMORIA de lo que el capitán ya confirmó (D1): entrena sobre la MISMA composición y jamás
  // escribe. Sólo las filas de REVISAR la consultan; MARCAR es un sí/no hacia UNA categoría.
  const memoria = entrenarMemoria(filas, tax);
  const base = { ok: true, insumos, filas, objetivo: juicio.objetivo, pesoTotal, memoria, cats: [tax.sin_categoria, ...tax.categorias.map((c) => c.id)] };
  if (filtros.marcar != null) {
    const c = colaDeMarcado(conActual, {
      destino: filtros.marcar, tax, objetivos: juicio.objetivos,
      desde: filtros.desde ?? null, hasta: filtros.hasta ?? null, texto: filtros.texto ?? null,
    });
    if (!c.ok) return negativa("marcar-rechazado", { detalle: c.motivo });
    return { ...base, modo: "marcar", destino: filtros.marcar, cola: c.cola.slice(0, juicio.limite), total: c.cola.length };
  }
  // A revisar: las que HOY caen en la categoría objetivo, por PESO EN DINERO (la cobertura por
  // conteo halaga; la que decide es la del dinero). Cada fila lleva su SUGERENCIA de la memoria
  // (o null), excluyendo la fila misma para que no sea su propia evidencia.
  const sugerirFila = (f) => {
    const s = memoria.sugerir(f, { excluir: new Set([f.id]) });
    return s.ok ? { categoria: s.categoria, similitud: s.similitud, vecinos: s.vecinos, delCapitan: s.delCapitan } : null;
  };
  const candidatas = conActual.filter((f) => juicio.objetivos.has(f.actual));
  const cola = candidatas
    .sort((a, b) => Math.abs(b.monto_centavos) - Math.abs(a.monto_centavos))
    .slice(0, juicio.limite)
    .map((f) => ({ ...f, sugerencia: sugerirFila(f) }));
  return { ...base, modo: "revisar", destino: null, cola, total: candidatas.length };
}

/**
 * SIMULAR un lote de respuestas. Cada una: `{linea_hash, categoria}` (en MARCAR la categoría es la
 * del destino). Una respuesta fuera de la cola niega el lote entero; una que el juez rechaza queda
 * en `veredictos` con sus errores y no entra al store.
 */
export function simular(estado, respuestas = []) {
  const { insumos } = estado;
  const enCola = new Set(estado.cola.map((f) => f.linea_hash));
  let store = insumos.store ?? storeVacio();
  const aceptadas = [];
  const veredictos = [];
  for (const r of respuestas) {
    if (!enCola.has(r.linea_hash)) return negativa("fila-no-esta");
    if (estado.modo === "marcar" && r.categoria !== estado.destino) return negativa("plan-invalido");
    // La NOTA de aceptación (D1): si la categoría elegida ES la que la memoria sugirió, la
    // corrección lo registra (`sugerida-aceptada` / `sugerida-cambiada`). La memoria NUNCA escribe.
    const fila = estado.cola.find((f) => f.linea_hash === r.linea_hash);
    const nota = estado.modo === "marcar" ? null : notaDeAceptacion(fila?.sugerencia, r.categoria);
    const override = { linea_hash: r.linea_hash, categoria: r.categoria, fecha: insumos.hoy, ...(nota ? { nota } : {}) };
    const val = validarOverride(override, insumos.tax);
    veredictos.push({ linea_hash: r.linea_hash, ok: val.ok, errores: val.errores });
    if (!val.ok) continue;
    store = ponerOverride(store, override);
    aceptadas.push(override);
  }
  const efecto = aceptadas.length ? cambiosDeComposicion(estado.filas, componer(insumos, { store }).filas) : { n: 0, conteo: {}, firma: null };
  return armarPlan({
    accion: `reclasificar.${estado.modo}`,
    escrituras: aceptadas.length ? [{ ruta: insumos.rutas.store, sha_antes: insumos.shas.store, valor: store }] : [],
    firma: { aceptadas, efecto: efecto.firma, conteo: efecto.conteo },
    despues: { store },
    aceptadas,
    veredictos,
    efecto: efecto.conteo,
  });
}

/** QUITAR un override por `linea_hash`. No mira el ledger: el store se escribe aunque no hubiera nada. */
export function simularQuitar(insumos, lineaHash) {
  const antes = insumos.store ?? storeVacio();
  const store = quitarOverride(antes, lineaHash);
  return armarPlan({
    accion: "reclasificar.quitar",
    escrituras: [{ ruta: insumos.rutas.store, sha_antes: insumos.shas.store, valor: store }],
    despues: { store },
    quitados: antes.overrides.length - store.overrides.length,
  });
}

export const aplicar = aplicarPlan;
export const reclasificar = Object.freeze({ ver, simular, aplicar });
export const quitar = Object.freeze({ simular: simularQuitar, aplicar: aplicarPlan });
