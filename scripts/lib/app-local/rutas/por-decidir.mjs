import { reclasificar, quitar, filtrosDeCola } from "../../acciones/reclasificar.mjs";
import { grupos } from "../../acciones/grupos.mjs";
import { quitar as quitarRegla, huellaDeRegla } from "../../acciones/reglas.mjs";
import { componerSobreLectura, extraSemanal, LECTURA_SEMANAL } from "../../acciones/semana.mjs";
import { novedades as actoNovedades } from "../../acciones/novedades.mjs";
import { registro } from "../../acciones/registro.mjs";
import { leerImportacion } from "../../acciones/datos.mjs";
import { BITACORA_PROPUESTAS_DEFAULT } from "../../acciones/propuestas-asesor.mjs";
import { componerTarjetas } from "../por-decidir.mjs";
import { nombreDeCategoria, versionOfrecida } from "../pantallas/marco.mjs";
import { sinNingunaCosa } from "../pantallas/registro.mjs";
import { rutasDeRegistro } from "./registro.mjs";

const COLA = "pendientes";

/** The heaviest row of the pending queue that the memory of what was already confirmed can name. */
function categoriaDudosa(insumos) {
  const est = reclasificar.ver(insumos, filtrosDeCola(COLA));
  if (!est.ok) return null;
  const fila = est.cola.find((f) => f.sugerencia && f.sugerencia.categoria !== insumos.tax.sin_categoria);
  if (!fila) return null;
  return { linea_hash: fila.linea_hash, descripcion: fila.descripcion, fecha: fila.fecha, categoria: fila.sugerencia.categoria, nombre: nombreDeCategoria(fila.sugerencia.categoria) };
}

/** An empty register (see `sinNingunaCosa`); a read that fails does not claim it. */
function registroVacio(ctx, hoy, modelo) {
  // A card or a loan in the board reading already proves the register is not empty: the full register read (the costly one) is only for homes that show nothing.
  if (modelo?.fichas?.length || modelo?.prestamos?.length) return false;
  try {
    const est = registro.leer(rutasDeRegistro(ctx), { hoy });
    if (!est.ok) return false;
    return sinNingunaCosa(registro.ver(est));
  } catch { return false; }
}

/** What the board reading must also bring so the cards can compose the weekly matters over it: its 14-day window and the weekly extras (a failing extra reads as none). */
export const LECTURA_PARA_TARJETAS = (hoy) => ({
  tambienVentanas: [LECTURA_SEMANAL.ventanaDias],
  extra: (db, insumos) => { try { return extraSemanal(db, insumos, hoy); } catch { return null; } },
});

/**
 * The «Por decidir» cards for this request. The matters are those of «Tu semana» (`componerAsuntos`
 * inside its act, no other judge); the Mac window sources are not read for a phone. A source that could
 * not be read adds nothing, never an invented card.
 */
export function reunirTarjetas(ctx, insumos, hoy, lectura) {
  return componerTarjetas(entradaDeTarjetas(ctx, insumos, hoy, lectura));
}

/** What the cards are composed from: shared by the board's capped block and the uncapped page «Tus tarjetas». */
export function entradaDeTarjetas(ctx, insumos, hoy, lectura) {
  const enMac = ctx.via !== "hogar";
  let asuntos = null;
  let tareas = null;
  try {
    const sobre = lectura?.porVentana?.[LECTURA_SEMANAL.ventanaDias];
    if (sobre && lectura.adicional) {
      const c = componerSobreLectura({ ...sobre, adicional: lectura.adicional }, { rutas: ctx.rutas, raiz: ctx.raiz ?? null, hoy, bitacora: ctx.bitacora ?? BITACORA_PROPUESTAS_DEFAULT, ahora: ctx.ahora ?? new Date() });
      asuntos = c?.asuntos ?? null;
      tareas = c?.tareas ?? null;
    }
  } catch { asuntos = null; tareas = null; }
  let categoria = null;
  try { categoria = categoriaDudosa(insumos); } catch { categoria = null; }
  const instalada = enMac && ctx.raiz ? actoNovedades.instalada({ raiz: ctx.raiz, adelanto: ctx.adelanto }) : null;
  const version = instalada ? versionOfrecida(instalada, actoNovedades.oferta({ raiz: ctx.raiz })) : null;
  return {
    asuntos, tareas, categoria, version, hoy, enMac, proximos: lectura?.tablero?.proximos ?? null,
    vacio: enMac && registroVacio(ctx, hoy, lectura?.modelo), importacion: enMac ? leerImportacion(ctx.raiz) : null,
  };
}

// ── THE CARDS' ACTS ───────────────────────────────────────────────────────────────────────────────
//
// Each type is the act of its source screen, with no new judge: the card only builds the SAME answer the
// queue form would and goes through the same `simular` and `aplicar`. `segundoSi` is the words of the
// checkbox when the plan asks for the second «sí»; an act that can ask for it supplies its own. `frase` is what saving would
// do; `hecha` is what «Hechas» and the progress of «Ratos libres» say once it is saved; `paraDeshacer` is what «Hechas» keeps
// to take the answer back (a group's keeps the fingerprint of the rule it wrote).
const HUELLA = /^[0-9a-f]{16}$/;

const ACTOS = Object.freeze({
  categoria: Object.freeze({
    pedido: (cuerpo) => (typeof cuerpo.linea_hash === "string" && typeof cuerpo.categoria === "string" ? { linea_hash: cuerpo.linea_hash, categoria: cuerpo.categoria } : null),
    simular(insumos, campos) {
      // Only this row: a card's row is answerable while it is pending, wherever the queue's weight cut leaves it.
      const est = reclasificar.ver(insumos, { ...filtrosDeCola(COLA), lineas: new Set([campos.linea_hash]) });
      if (!est.ok) return est;
      const plan = reclasificar.simular(est, [campos]);
      return plan.ok ? { ...plan, fila: est.cola.find((f) => f.linea_hash === campos.linea_hash) } : plan;
    },
    aplicar: (plan, entrada) => reclasificar.aplicar(plan, entrada),
    id: (campos) => `categoria|${campos.linea_hash}`,
    frase: (plan, campos) => `«${plan.fila.descripcion}» pasaría a ${nombreDeCategoria(campos.categoria)}.`,
    hecha: (plan, campos) => `«${plan.fila.descripcion}» quedó en ${nombreDeCategoria(campos.categoria)}.`,
  }),
  // A merchant's group of rows: the session of `/grupos` answers it with a rule. Its effect is read as «N movimientos pasan de sin categoría a X».
  grupo: Object.freeze({
    pedido: (cuerpo) => (typeof cuerpo.grupo === "string" && cuerpo.grupo && typeof cuerpo.categoria === "string" ? { grupo: cuerpo.grupo, categoria: cuerpo.categoria } : null),
    simular(insumos, campos) {
      const est = grupos.ver(insumos);
      const g = est.pendientes.find((x) => x.id === campos.grupo);
      const plan = grupos.simular(est, { grupo: campos.grupo, accion: "categoria", categoria: campos.categoria });
      if (!plan.ok || !g) return plan.ok ? { ok: false, motivo: "grupo-cambio" } : plan;
      return { ...plan, aceptadas: [campos], clave: g.clave, efecto: { [`${insumos.tax.sin_categoria}→${campos.categoria}`]: plan.efecto.ganadas } };
    },
    aplicar: (plan, entrada) => grupos.aplicar(plan, entrada),
    id: (campos) => `grupo|${campos.grupo}`,
    frase: (plan, campos) => `«${plan.clave}» pasaría a ${nombreDeCategoria(campos.categoria)}.`,
    hecha: (plan, campos) => `«${plan.clave}» quedó en ${nombreDeCategoria(campos.categoria)}.`,
    paraDeshacer: (plan) => (plan.regla ? { regla: huellaDeRegla(plan.regla) } : {}),
  }),
  // «Deshacer» of a merchant's group answered on a card: the rule it wrote is found by its fingerprint and taken off through
  // the act of «Reglas» (`quitar`), which measures what its rows would go back to.
  "quitar-grupo": Object.freeze({
    pedido: (cuerpo) => (typeof cuerpo.grupo === "string" && cuerpo.grupo && HUELLA.test(cuerpo.regla ?? "") ? { grupo: cuerpo.grupo, regla: cuerpo.regla } : null),
    simular(insumos, campos) {
      const plan = quitarRegla.simularPorHuella({ insumos }, { huella: campos.regla });
      return plan.ok ? { ...plan, aceptadas: [campos] } : plan;
    },
    aplicar: (plan, entrada) => quitarRegla.aplicar(plan, entrada),
    id: (campos) => `grupo|${campos.grupo}`,
    frase: () => "Se quitaría la regla que guardó esta respuesta.",
    retira: true,
    acuse: "✓ Quedó como estaba.",
  }),
  // «Deshacer» of a category answered on a card: the override of that row is taken off, through the same act as the queue's `quitar`.
  "quitar-categoria": Object.freeze({
    pedido: (cuerpo) => (typeof cuerpo.linea_hash === "string" && cuerpo.linea_hash ? { linea_hash: cuerpo.linea_hash } : null),
    simular(insumos, campos) {
      const plan = quitar.simular(insumos, campos.linea_hash);
      return plan.ok ? { ...plan, aceptadas: plan.quitados ? [campos] : [] } : plan;
    },
    aplicar: (plan, entrada) => quitar.aplicar(plan, entrada),
    id: (campos) => `categoria|${campos.linea_hash}`,
    frase: () => "Esta fila volvería a quedar sin categoría.",
    retira: true,
    acuse: "✓ Quedó como estaba.",
  }),
});

/** `{acto, campos}` from the body, or null if the type does not exist or its answer lacks something. */
export function pedidoDeTarjeta(cuerpo, ctx = {}) {
  // `ctx.actosDeTarjeta` exists only for tests: an act shaped like the table's, by its type.
  const tabla = { ...ACTOS, ...ctx.actosDeTarjeta };
  const acto = Object.hasOwn(tabla, cuerpo?.tipo) ? tabla[cuerpo.tipo] : null;
  const campos = acto?.pedido(cuerpo);
  return campos ? { acto, tipo: cuerpo.tipo, campos } : null;
}

/** The simulation as the card draws it: what would change, or why nothing was done. */
export function simulacionDeTarjeta({ acto, tipo, campos }, plan) {
  if (!plan.ok) return { ok: false, motivo: plan.motivo };
  if (!plan.aceptadas.length) return { ok: false, motivo: "respuesta-rechazada" };
  return {
    ok: true, id: acto.id(campos), tipoDeActo: tipo, campos, token: plan.token, frase: acto.frase(plan, campos), hecha: acto.hecha?.(plan, campos) ?? null,
    efecto: Object.entries(plan.efecto ?? {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => { const [de, a] = k.split("→"); return { de, a, n }; }),
    segundoSi: (plan.huecos ?? []).some((h) => h.exige === "segundo-si") ? (acto.segundoSi ?? "Sí, confirmo que quiero guardar esto.") : null,
  };
}
