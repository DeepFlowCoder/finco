import { reclasificar, filtrosDeCola } from "../../acciones/reclasificar.mjs";
import { semana as actoSemana } from "../../acciones/semana.mjs";
import { novedades as actoNovedades } from "../../acciones/novedades.mjs";
import { registro } from "../../acciones/registro.mjs";
import { leerImportacion } from "../../acciones/datos.mjs";
import { BITACORA_PROPUESTAS_DEFAULT } from "../../acciones/propuestas-asesor.mjs";
import { componerTarjetas, TIPOS_DE_ACTO } from "../por-decidir.mjs";
import { nombreDeCategoria, versionOfrecida } from "../pantallas/marco.mjs";
import { rutasDeRegistro } from "./registro.mjs";

const COLA = "pendientes";

/** La fila de la cola de pendientes que más pesa y que la memoria de lo ya confirmado sabe nombrar. */
function categoriaDudosa(insumos) {
  const est = reclasificar.ver(insumos, filtrosDeCola(COLA));
  if (!est.ok) return null;
  const fila = est.cola.find((f) => f.sugerencia && f.sugerencia.categoria !== insumos.tax.sin_categoria);
  if (!fila) return null;
  return { linea_hash: fila.linea_hash, descripcion: fila.descripcion, fecha: fila.fecha, categoria: fila.sugerencia.categoria, nombre: nombreDeCategoria(fila.sugerencia.categoria) };
}

/** Un registro sin cuenta, tarjeta ni préstamo: nada que mostrar todavía. Una lectura que falla no lo afirma. */
function registroVacio(ctx, hoy) {
  try {
    const est = registro.leer(rutasDeRegistro(ctx), { hoy });
    if (!est.ok) return false;
    const v = registro.ver(est);
    return ["prestamo", "tarjeta", "cuenta"].every((e) => !v.fichas[e].length) && ["tarjeta", "prestamo"].every((e) => !v.retiradas[e].length);
  } catch { return false; }
}

/**
 * Las tarjetas de «Por decidir» para esta petición. Los asuntos son los de «Tu semana» (`componerAsuntos`
 * dentro de su acto, sin otro juez); las fuentes de la ventana de la Mac no se leen para un teléfono.
 * Cada fuente que no se pudo leer aporta nada, jamás una tarjeta inventada.
 */
export function reunirTarjetas(ctx, insumos, hoy) {
  const enMac = ctx.via !== "hogar";
  let asuntos = null;
  try {
    const est = actoSemana.ver(ctx.rutas, { hoy, raiz: ctx.raiz ?? null, bitacora: ctx.bitacora ?? BITACORA_PROPUESTAS_DEFAULT, ahora: ctx.ahora ?? new Date() });
    if (est.ok) asuntos = est.asuntos;
  } catch { asuntos = null; }
  let categoria = null;
  try { categoria = categoriaDudosa(insumos); } catch { categoria = null; }
  const instalada = enMac && ctx.raiz ? actoNovedades.instalada({ raiz: ctx.raiz, adelanto: ctx.adelanto }) : null;
  const version = instalada ? versionOfrecida(instalada, actoNovedades.oferta({ raiz: ctx.raiz })) : null;
  return componerTarjetas({
    asuntos, categoria, version, hoy, enMac,
    vacio: enMac && registroVacio(ctx, hoy), importacion: enMac ? leerImportacion(ctx.raiz) : null,
  });
}

// ── LOS ACTOS DE LAS TARJETAS ────────────────────────────────────────────────────────────────────
//
// Cada tipo es el acto de su pantalla de origen, sin juez nuevo: la tarjeta sólo arma la MISMA respuesta
// que armaría el formulario de la cola y pasa por el mismo `simular` y `aplicar`.
const ACTOS = Object.freeze({
  categoria: Object.freeze({
    pedido: (cuerpo) => (typeof cuerpo.linea_hash === "string" && typeof cuerpo.categoria === "string" ? { linea_hash: cuerpo.linea_hash, categoria: cuerpo.categoria } : null),
    simular(insumos, campos) {
      const est = reclasificar.ver(insumos, filtrosDeCola(COLA));
      if (!est.ok) return est;
      const plan = reclasificar.simular(est, [campos]);
      return plan.ok ? { ...plan, fila: est.cola.find((f) => f.linea_hash === campos.linea_hash) } : plan;
    },
    aplicar: (plan, entrada) => reclasificar.aplicar(plan, entrada),
    id: (campos) => `categoria|${campos.linea_hash}`,
    frase: (plan, campos) => `«${plan.fila.descripcion}» pasaría a ${nombreDeCategoria(campos.categoria)}.`,
  }),
});
// Un tipo de tarjeta es un acto y una fila de la tabla de clases: las dos listas dicen lo mismo.
if (Object.keys(ACTOS).join() !== TIPOS_DE_ACTO.join()) throw new Error("por-decidir: ACTOS y TIPOS_DE_ACTO difieren");

/** `{acto, campos}` del cuerpo, o null si el tipo no existe o falta lo que su respuesta necesita. */
export function pedidoDeTarjeta(cuerpo, ctx = {}) {
  // `ctx.actosDeTarjeta` existe sólo para las pruebas: un acto con la forma de los de la tabla, por su tipo.
  const tabla = { ...ACTOS, ...ctx.actosDeTarjeta };
  const acto = Object.hasOwn(tabla, cuerpo?.tipo) ? tabla[cuerpo.tipo] : null;
  const campos = acto?.pedido(cuerpo);
  return campos ? { acto, tipo: cuerpo.tipo, campos } : null;
}

/** La simulación como la dibuja la tarjeta: lo que cambiaría, o el motivo por el que no se hizo nada. */
export function simulacionDeTarjeta({ acto, tipo, campos }, plan) {
  if (!plan.ok) return { ok: false, motivo: plan.motivo };
  if (!plan.aceptadas.length) return { ok: false, motivo: "respuesta-rechazada" };
  return {
    ok: true, id: acto.id(campos), tipoDeActo: tipo, campos, token: plan.token, frase: acto.frase(plan, campos),
    efecto: Object.entries(plan.efecto ?? {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => { const [de, a] = k.split("→"); return { de, a, n }; }),
    segundoSi: (plan.huecos ?? []).some((h) => h.exige === "segundo-si"),
  };
}
