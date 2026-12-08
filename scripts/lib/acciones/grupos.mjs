// acciones/grupos — la SESIÓN DE GRUPOS como acto (SPEC-app-local§2, PR 1; recibo 0246).
//
// Lo que quedó sin categoría, agrupado por la cabeza de su descriptor (o por el importe repetido),
// el grupo que más pesa primero. Clase A (en-proceso): escribe `data/categorizacion-local.json` (la
// regla) y `data/categorizacion-grupos.json` (lo saltado y lo partido, por HUELLA).
//
//   · `ver(insumos, {todos, excluir})` — la composición de hoy (la de `categorizar`), los grupos, los
//     pendientes (sin lo saltado salvo `todos`, sin lo ya visto en esta sesión: `excluir`) y la
//     TARJETA del primero: sus ejemplos (los que más pesan, sin repetir descripción), la regla que
//     se escribiría y lo que esa regla capturaría hoy. Los ejemplos llevan fecha, carpeta,
//     descripción e importe: son para la pantalla del capitán, y esta capa no imprime.
//   · `simular(estado, {grupo, accion, categoria})` — `saltar`, `partir` o `categoria`. Con una
//     categoría, el ledger entero se RECOMPONE con la regla (la misma composición que escribe
//     `categorizar`) y se mide el efecto. Si le quitaría movimientos a otra categoría o dejaría
//     alguno sin categoría, el plan lleva el HUECO `{clase:"robo", exige:"segundo-si"}`: la
//     decisión no se toma acá, se pregunta.
//   · `aplicar(plan, {token, segundoSi})` — `comun.aplicarPlan`: sin el segundo «sí» sobre un robo,
//     o con un token que no es el del plan, se niega nombrado y no escribe.
//
// UN GRUPO POR DESTINATARIO (recibo 0328) no se contesta con una regla: el nombre no está en el
// texto. Se contesta MARCANDO sus filas, un override por `linea_hash` en `data/reclasificaciones.json`
// (la misma escritura que las colas, `acciones/reclasificar`), con la misma recomposición y el mismo
// token. La memoria no le sugiere nada (D5: un destinatario no se categoriza solo), y la terminal no
// lo presenta (`sinDestinatario`): su nombre sólo se dibuja en la PANTALLA.
//
// EL SISTEMA NO SUGIERE UNA CATEGORÍA: `menu` son las de la taxonomía que admiten el lado del
// grupo, numeradas, sin preselección (`menuDeCategorias`).
//
// `medir` (LEAK-SAFE: conteos y porcentajes) simula contestar los primeros K grupos.

import { erroresDeRegla, ponerReglaLocal } from "../categorizacion-local.mjs";
import {
  EJEMPLOS, agruparResiduo, menuDeCategorias, reglaDeGrupo, vistaPrevia, efectoDeRegla,
  coberturaDeLado, anotar, huella, medirPrimeros,
} from "../grupos-residuo.mjs";
import { componer, cambiosDeComposicion, armarPlan, negativa, aplicarPlan } from "./comun.mjs";
import { entrenarMemoria, notaDeAceptacion } from "../memoria-categoria.mjs";
import { storeVacio, ponerOverride, validarOverride } from "../reclasificacion.mjs";

/** Los ejemplos de un grupo: los que más pesan, sin repetir descripción, `EJEMPLOS` a lo sumo. */
export function ejemplosDeGrupo(g, filasPorId) {
  const vistos = new Set();
  return g.filas.map((id) => filasPorId.get(id))
    .sort((a, b) => Math.abs(b.monto_centavos) - Math.abs(a.monto_centavos))
    .filter((f) => { const k = String(f.descripcion); if (vistos.has(k)) return false; vistos.add(k); return true; })
    .slice(0, EJEMPLOS);
}

/** La sugerencia de la MEMORIA para un grupo (D1): lo que `sugerirGrupo` contesta, calculado UNA vez. */
export function sugerenciaDe(estado, g) {
  return estado.memoria.sugerirGrupo(g.filas.map((id) => estado.filasPorId.get(id)));
}

/**
 * La sugerencia ACOTADA al MENÚ del grupo (D1): la memoria sugiere con el contrato de LADO, pero
 * el menú además excluye `solo_override` y las de ligadura (no se puede escribir una REGLA hacia
 * ellas). Una sugerencia fuera del menú no es sugerencia: se dice `fuera-del-menu`.
 */
function sugerenciaDelMenu(estado, g) {
  const sug = sugerenciaDe(estado, g);
  const enMenu = (categoria) => estado.menu[g.lado].some((m) => m.id === categoria);
  if (sug.ok && enMenu(sug.categoria)) {
    return {
      sugerencia: { categoria: sug.categoria, similitud: sug.similitud, vecinos: sug.vecinos, delCapitan: sug.delCapitan },
      motivo: null,
    };
  }
  return { sugerencia: null, motivo: sug.ok ? "fuera-del-menu" : sug.motivo };
}

/** La TARJETA de un grupo: ejemplos, la regla que se escribiría (sin categoría), su vista previa y
 * la sugerencia de la memoria (SÓLO si las filas del grupo con sugerencia coinciden y su categoría
 * está en el menú; si no, el motivo de la abstención, para que la terminal y la pantalla digan POR
 * QUÉ no sugiere). */
export function tarjetaDeGrupo(estado, g) {
  const { insumos, filas, filasPorId } = estado;
  const ejemplos = ejemplosDeGrupo(g, filasPorId);
  if (g.via === "destinatario") {
    return {
      grupo: g, ejemplos, propuesta: null, motivo: null, vista: null,
      marcar: { filas: g.filas.length }, sugerencia: null, sugerenciaMotivo: "destinatario",
    };
  }
  const { sugerencia, motivo: sugerenciaMotivo } = sugerenciaDelMenu(estado, g);
  const r = reglaDeGrupo(g, filasPorId, { categoria: null, hoy: insumos.hoy });
  if (!r.ok) {
    return {
      grupo: g, ejemplos, propuesta: null, motivo: r.motivo, vista: null,
      sugerencia, sugerenciaMotivo,
    };
  }
  const vista = vistaPrevia(r.regla, {
    grupo: g, filas, reglasExistentes: insumos.reglasLocales, actuales: new Map(filas.map((f) => [f.id, f])), tax: insumos.tax,
  });
  return {
    grupo: g, ejemplos, propuesta: r.regla, motivo: null,
    sugerencia, sugerenciaMotivo,
    vista: {
      ...vista,
      otros: vista.ejemplosOtros.map((id) => filasPorId.get(id)),
      robo: vista.ejemplosRobo.map((x) => ({ fila: filasPorId.get(x.id), categoria: x.categoria })),
    },
  };
}

function estadoDe(insumos, filas, { todos = false, excluir = new Set(), menu = null, sinDestinatario = false } = {}) {
  const { tax } = insumos;
  const ag = agruparResiduo({ filas, tax, partidos: new Set(insumos.sesion.partidos) });
  const saltados = new Set(insumos.sesion.saltados);
  const pendientes = ag.grupos.filter((g) => !excluir.has(g.id) && (todos || !saltados.has(huella(g.id)))
    && !(sinDestinatario && g.via === "destinatario"));
  const estado = {
    insumos, filas, ag, pendientes,
    filasPorId: new Map(filas.map((f) => [f.id, f])),
    saltados: ag.grupos.filter((g) => saltados.has(huella(g.id))).length,
    cobertura: { cargos: coberturaDeLado(filas, tax, "cargo"), abonos: coberturaDeLado(filas, tax, "abono") },
    // Por USO (la frecuencia en la composición actual); `menu` congelado = la terminal lo fija al
    // empezar la sesión para que el número de cada categoría no cambie a mitad de camino.
    menu: menu ?? { cargo: menuDeCategorias(tax, "cargo", filas), abono: menuDeCategorias(tax, "abono", filas) },
    // La MEMORIA de lo que el capitán ya confirmó (D1): entrena sobre la MISMA composición y jamás
    // escribe. La consulta la tarjeta (por grupo) y `simular` (para la nota de aceptación).
    memoria: entrenarMemoria(filas, tax),
  };
  estado.tarjeta = pendientes[0] ? tarjetaDeGrupo(estado, pendientes[0]) : null;
  return estado;
}

/** VER: la composición de hoy, los grupos, los pendientes y la tarjeta del primero. */
export function ver(insumos, opciones = {}) {
  return estadoDe(insumos, componer(insumos).filas, opciones);
}

/** SIMULAR una respuesta sobre un grupo pendiente. */
export function simular(estado, { grupo, accion, categoria } = {}) {
  const { insumos } = estado;
  const g = estado.pendientes.find((x) => x.id === grupo);
  if (!g) return negativa("grupo-cambio");
  const sesionEn = (lista) => {
    const sesion = anotar(insumos.sesion, lista, g.id);
    return armarPlan({
      accion: `grupos.${lista === "saltados" ? "saltar" : "partir"}`,
      escrituras: [{ ruta: insumos.rutas.sesion, sha_antes: insumos.shas.sesion, valor: sesion }],
      firma: { grupo: huella(g.id) },
      despues: { sesion },
      grupo: g.id,
    });
  };
  if (accion === "saltar") return sesionEn("saltados");
  if (accion === "partir") return g.partible ? sesionEn("partidos") : negativa("no-partible");
  if (accion !== "categoria") return negativa("plan-invalido");

  if (g.via === "destinatario") return marcarDestinatario(estado, g, categoria);
  const r = reglaDeGrupo(g, estado.filasPorId, { categoria, hoy: insumos.hoy });
  if (!r.ok) return negativa("sin-regla", { detalle: r.motivo });
  // La NOTA de aceptación (D1): si la categoría elegida ES la que la memoria sugirió (la MISMA que
  // vio la tarjeta), la regla lo registra para poder contar después la tasa de aceptación real. La
  // memoria NUNCA escribe: la categoría entra por el mismo `categoria=<id>` y el token firma lo que
  // se ESCRIBE.
  const nota = notaDeAceptacion(sugerenciaDelMenu(estado, g).sugerencia, categoria);
  const regla = nota ? { ...r.regla, nota: `${r.regla.nota} · ${nota}` } : r.regla;
  const errores = erroresDeRegla(regla, insumos.tax);
  if (errores.length) return negativa("regla-invalida", { errores });
  // LA SIMULACIÓN DE VERDAD: el ledger entero recompuesto con la regla, antes de guardarla.
  const despues = componer(insumos, { reglasLocales: [...insumos.reglasLocales, regla] }).filas;
  const efecto = efectoDeRegla(estado.filas, despues, insumos.tax);
  if (efecto.ganadas === 0) return negativa("no-guardada", { efecto });
  const robadas = Object.values(efecto.robadas).reduce((s, n) => s + n, 0);
  const huecos = robadas || efecto.perdidas
    ? [{ clase: "robo", exige: "segundo-si", robadas: efecto.robadas, perdidas: efecto.perdidas }]
    : [];
  const local = ponerReglaLocal(insumos.local, regla);
  return armarPlan({
    accion: "grupos.regla",
    escrituras: [{ ruta: insumos.rutas.local, sha_antes: insumos.shas.local, valor: local }],
    huecos,
    firma: { grupo: huella(g.id), efecto, cambios: cambiosDeComposicion(estado.filas, despues).firma },
    despues: { local },
    grupo: g.id,
    regla,
    numero: local.reglas.length,
    efecto,
  });
}

/**
 * Un grupo POR DESTINATARIO se contesta marcando cada una de sus filas (un override por `linea_hash`):
 * el plan escribe `data/reclasificaciones.json`, recompone el ledger con esos overrides y mide el
 * efecto, igual que una regla (y con el mismo segundo «sí» si le quitara algo a otra categoría).
 */
function marcarDestinatario(estado, g, categoria) {
  const { insumos } = estado;
  if (!estado.menu[g.lado].some((m) => m.id === categoria)) return negativa("regla-invalida", { errores: ["categoria-fuera-del-menu"] });
  let store = insumos.store ?? storeVacio();
  const marcadas = [];
  for (const id of g.filas) {
    const override = { linea_hash: estado.filasPorId.get(id)?.linea_hash, categoria, fecha: insumos.hoy };
    const val = validarOverride(override, insumos.tax);
    if (!val.ok) return negativa("regla-invalida", { errores: val.errores });
    store = ponerOverride(store, override);
    marcadas.push(override);
  }
  const despues = componer(insumos, { store }).filas;
  const efecto = efectoDeRegla(estado.filas, despues, insumos.tax);
  if (efecto.ganadas === 0) return negativa("no-guardada", { efecto });
  const robadas = Object.values(efecto.robadas).reduce((n, k) => n + k, 0);
  const huecos = robadas || efecto.perdidas
    ? [{ clase: "robo", exige: "segundo-si", robadas: efecto.robadas, perdidas: efecto.perdidas }]
    : [];
  return armarPlan({
    accion: "grupos.marcar",
    escrituras: [{ ruta: insumos.rutas.store, sha_antes: insumos.shas.store, valor: store }],
    huecos,
    firma: { grupo: huella(g.id), efecto, cambios: cambiosDeComposicion(estado.filas, despues).firma },
    despues: { store },
    grupo: g.id,
    marcadas: marcadas.length,
    numero: null,
    efecto,
  });
}

/**
 * MEDIR (LEAK-SAFE): cuánto subiría la cobertura con los primeros K grupos, aceptando todo robo y
 * rechazando todo robo. Sin escribir nada.
 */
export function medir(insumos, ks) {
  const filas0 = componer(insumos).filas;
  const ag = agruparResiduo({ filas: filas0, tax: insumos.tax });
  const opts = {
    filas0,
    componer: (nuevas) => componer(insumos, { reglasLocales: [...insumos.reglasLocales, ...nuevas] }).filas,
    tax: insumos.tax, ks, hoy: insumos.hoy,
  };
  return { ag, m: medirPrimeros(opts), sinRobo: medirPrimeros({ ...opts, aceptarRobo: false }) };
}

export const aplicar = aplicarPlan;
export const grupos = Object.freeze({ ver, simular, aplicar });
