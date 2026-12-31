import { RUTAS } from "../contrato.mjs";
import { agentes, condiciones, IDS_DE_AGENTES } from "../../acciones/agentes.mjs";
import { estadoDeRegistro, leerRegistro } from "./registro.mjs";
import { hueco, rechazo } from "./comun.mjs";
import { esFalloDeLaLista } from "../../instalaciones-hogar.mjs";
import { removedUnprovenSentence, unloadedOnlySentence } from "../../agentes-texto.mjs";

// «Lo que corre solo»: turn avisos, CFO and junta on and off from «Tu registro». The two POSTs are `solo-mac`
// (`rutas-hogar.mjs`). Without `confirmar` nothing runs: the page comes back with what the agent does and the
// button that confirms. A GET never reaches here, so opening or importing a folder never turns anything on.

const ACKS = Object.freeze({
  avisos: { encendido: "Los avisos quedaron encendidos.", apagado: "Los avisos quedaron apagados." },
  cfo: { encendido: "El CFO quedó encendido.", apagado: "El CFO quedó apagado." },
  junta: { encendido: "La junta del CFO quedó encendida.", apagado: "La junta del CFO quedó apagada." },
});
const isConfirmed = (cuerpo) => cuerpo?.confirmar === "1";

function page(ctx, hoy, { confirmar = null, acuse = null, huecos = [], codigo = 200 } = {}) {
  // Read AFTER the change: the page shows what launchd says now, not what it said when the request arrived.
  const r = leerRegistro(ctx, hoy);
  if (r.negativa) return r.negativa;
  // The household part is read now; launchd is waited for after, and only its block is added.
  return r.v.drawWithAgents((v) => estadoDeRegistro(v, { acuse, huecos }), codigo, confirmar);
}

const refusal = (ctx, hoy, motivo, extra = {}) => page(ctx, hoy, { huecos: [hueco(`agentes-${motivo}`)], codigo: 409, ...extra });
/** The confirmation of an action: what the agent does and the token of the state it was asked from. */
const question = async (ctx, id, accion, dias) => ({ id, accion, ...(dias !== undefined ? { dias } : {}), ...(await agentes.preguntar(id, accion, ctx.agentes, { dias })) });
// A missing token is a stale one: the act compares it against the very read it applies, so it can never be left out.
/** Why a switch is not offered: the folders differ, one could not be read, or there is no loaded job elsewhere to move; else null. */
const noSwitch = (asked) => asked.info.carpetasDistintas ? "carpetas-distintas" : asked.info.carpetaSinIdentificar ? "carpeta-sin-identificar" : asked.info.puedeCambiar ? null : "cambio";
/**
 * Whether the state a question was read in still allows the action: turning on needs an agent that is off with no leftover file,
 * turning off one that is loaded or has a leftover, a switch one `noSwitch` does not refuse. The same rule for a first question and a retry.
 */
const isOffered = (asked, accion) => {
  const { estadoVisto: state, restoVisto: leftover } = asked.info;
  const off = state === "apagado" && !leftover;
  return accion === "apagar" ? state === "encendido" || (state === "apagado" && leftover) : accion === "cambiar" ? !noSwitch(asked) : off;
};
const seenOf = (cuerpo) => String(cuerpo.visto ?? "");
const agentOf = (cuerpo) => (IDS_DE_AGENTES.includes(cuerpo?.agente) ? cuerpo.agente : null);

async function encender(_ins, { ctx, cuerpo, hoy }) {
  if (!ctx.agentes) return rechazo("No se puede encender", [hueco("agentes-no-disponible")], 409);
  const id = agentOf(cuerpo);
  if (!id) return refusal(ctx, hoy, "agente-desconocido");
  const cambiar = cuerpo.cambiar === "1";
  const dias = id === "avisos" && cuerpo.dias != null && cuerpo.dias !== "" ? Number(cuerpo.dias) : undefined;
  if (dias !== undefined && !Number.isInteger(dias)) return refusal(ctx, hoy, "dias-invalidos");
  const accion = cambiar ? "cambiar" : "encender";
  if (!isConfirmed(cuerpo)) {
    const asked = await question(ctx, id, accion, dias);
    // The switch is not offered while launchd and the saved plist disagree about the folder, or it cannot be told.
    if (cambiar && noSwitch(asked)) return refusal(ctx, hoy, noSwitch(asked));
    // Nothing to confirm when the agent is already as asked (another window did it): the list says how it is now.
    return page(ctx, hoy, isOffered(asked, accion) ? { confirmar: asked } : {});
  }
  // Only the junta sends totals to Claude: it turns on only once the person has confirmed the account setting on the current wording.
  // The date is kept from the first confirmation; finco cannot read the setting, so this is the person's word and nothing more.
  if (id === "junta" && condiciones.leer(ctx.agentes.dirAsesor).estado !== "confirmada") {
    if (cuerpo.ajuste_apagado !== "1") return refusal(ctx, hoy, "condiciones-sin-confirmar", { confirmar: await question(ctx, id, accion, dias) });
    if (!condiciones.guardar(ctx.agentes.dirAsesor, hoy).ok) return refusal(ctx, hoy, "condiciones-no-se-guardaron");
  }
  // A confirm made from a state that is not the current one (the other window turned it on, the folder moved) asks again.
  const r = await agentes.encender(id, { dias, cambiar, visto: seenOf(cuerpo) }, ctx.agentes);
  if (r.motivo === "cambio") {
    // Asked again from the state as it is NOW: a move that became forbidden in between is refused, never offered again.
    const asked = await question(ctx, id, accion, dias);
    if (cambiar && noSwitch(asked)) return refusal(ctx, hoy, noSwitch(asked));
    return refusal(ctx, hoy, "cambio", isOffered(asked, accion) ? { confirmar: asked } : {});
  }
  return r.ok ? page(ctx, hoy, { acuse: ACKS[id].encendido }) : refusal(ctx, hoy, r.motivo);
}

async function apagar(_ins, { ctx, cuerpo, hoy }) {
  if (!ctx.agentes) return rechazo("No se puede apagar", [hueco("agentes-no-disponible")], 409);
  const id = agentOf(cuerpo);
  if (!id) return refusal(ctx, hoy, "agente-desconocido");
  if (!isConfirmed(cuerpo)) {
    const asked = await question(ctx, id, "apagar");
    return page(ctx, hoy, isOffered(asked, "apagar") ? { confirmar: asked } : {});
  }
  const r = await agentes.apagar(id, ctx.agentes, { visto: seenOf(cuerpo) });
  if (r.motivo === "cambio") {
    const asked = await question(ctx, id, "apagar");
    return refusal(ctx, hoy, "cambio", isOffered(asked, "apagar") ? { confirmar: asked } : {});
  }
  return r.ok ? page(ctx, hoy, { acuse: r.soloDescargado ? unloadedOnlySentence(id, r.archivo) : r.persistenciaSinComprobar ? removedUnprovenSentence(id, r.archivo) : ACKS[id].apagado }) : refusal(ctx, hoy, r.motivo);
}

// A list of installations that cannot be read refuses the act: it never falls back to another installation's agents.
const sinLista = (titulo, f) => async (ins, a) => {
  try { return await f(ins, a); } catch (e) {
    if (!esFalloDeLaLista(e)) throw e;
    return rechazo(titulo, [hueco("agentes-no-disponible")], 409);
  }
};

export const RUTEO_AGENTES = Object.freeze({
  [`POST ${RUTAS.agentesEncender}`]: sinLista("No se puede encender", encender),
  [`POST ${RUTAS.agentesApagar}`]: sinLista("No se puede apagar", apagar),
});
