import { RUTAS } from "../contrato.mjs";
import { agentes, IDS_DE_AGENTES } from "../../acciones/agentes.mjs";
import { estadoDeRegistro, leerRegistro } from "./registro.mjs";
import { bloqueDeAgentes } from "./agentes-bloque.mjs";
import { dibujar, hueco, rechazo } from "./comun.mjs";

// «Lo que corre solo»: turn avisos, CFO and junta on and off from «Tu registro». The two POSTs are `solo-mac`
// (`rutas-hogar.mjs`). Without `confirmar` nothing runs: the page comes back with what the agent does and the
// button that confirms. A GET never reaches here, so opening or importing a folder never turns anything on.

const ACUSES = Object.freeze({
  avisos: { encendido: "Los avisos quedaron encendidos: corren solos cada día.", apagado: "Los avisos quedaron apagados: ya no corren solos." },
  cfo: { encendido: "El CFO quedó encendido: corre solo cada día.", apagado: "El CFO quedó apagado: ya no corre solo." },
  junta: { encendido: "La junta del CFO quedó encendida: corre sola cada lunes.", apagado: "La junta del CFO quedó apagada: ya no corre sola." },
});
const confirmo = (cuerpo) => cuerpo?.confirmar === "1";

function pagina(ctx, hoy, { confirmar = null, acuse = null, huecos = [], codigo = 200 } = {}) {
  const r = leerRegistro(ctx, hoy);
  if (r.negativa) return r.negativa;
  const estado = estadoDeRegistro(r.v, { acuse, huecos });
  estado.agentes = bloqueDeAgentes(ctx, confirmar);
  return dibujar(estado, codigo);
}

const negativa = (ctx, hoy, motivo) => pagina(ctx, hoy, { huecos: [hueco(`agentes-${motivo}`)], codigo: 409 });
const agenteDe = (cuerpo) => (IDS_DE_AGENTES.includes(cuerpo?.agente) ? cuerpo.agente : null);

function encender(_ins, { ctx, cuerpo, hoy }) {
  if (!ctx.agentes) return rechazo("No se puede encender", [hueco("agentes-no-disponible")], 409);
  const id = agenteDe(cuerpo);
  if (!id) return negativa(ctx, hoy, "agente-desconocido");
  const cambiar = cuerpo.cambiar === "1";
  const dias = id === "avisos" && cuerpo.dias != null && cuerpo.dias !== "" ? Number(cuerpo.dias) : undefined;
  if (dias !== undefined && !Number.isInteger(dias)) return negativa(ctx, hoy, "dias-invalidos");
  if (!confirmo(cuerpo)) {
    const confirmar = { id, accion: cambiar ? "cambiar" : "encender", ...(dias !== undefined ? { dias } : {}), info: agentes.describir(id) };
    return pagina(ctx, hoy, { confirmar });
  }
  const r = agentes.encender(id, { dias, cambiar }, ctx.agentes);
  return r.ok ? pagina(ctx, hoy, { acuse: ACUSES[id].encendido }) : negativa(ctx, hoy, r.motivo);
}

function apagar(_ins, { ctx, cuerpo, hoy }) {
  if (!ctx.agentes) return rechazo("No se puede apagar", [hueco("agentes-no-disponible")], 409);
  const id = agenteDe(cuerpo);
  if (!id) return negativa(ctx, hoy, "agente-desconocido");
  if (!confirmo(cuerpo)) return pagina(ctx, hoy, { confirmar: { id, accion: "apagar", info: agentes.describir(id) } });
  const r = agentes.apagar(id, ctx.agentes);
  return r.ok ? pagina(ctx, hoy, { acuse: ACUSES[id].apagado }) : negativa(ctx, hoy, r.motivo);
}

export const RUTEO_AGENTES = Object.freeze({
  [`POST ${RUTAS.agentesEncender}`]: encender,
  [`POST ${RUTAS.agentesApagar}`]: apagar,
});
