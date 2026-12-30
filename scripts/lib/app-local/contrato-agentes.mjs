// «Lo que corre solo» de Tu registro: the routes, the gaps and the validator of the agents block. Lives apart
// because `contrato.mjs` cannot grow; it imports nothing.

export const RUTAS_AGENTES = Object.freeze({
  agentesEncender: "/registro/agentes/encender",
  agentesApagar: "/registro/agentes/apagar",
});

/** The states a row of «Lo que sale de esta Mac» can be in: one list for the registry that makes the rows and the validator that judges the page. `a-peticion` = nothing runs by itself, it leaves only when the person asks; `disponible` = a door is open and a phone can ask, but nothing is sent until it does. */
export const ESTADOS_DE_SALIDA = Object.freeze(["encendida", "disponible", "apagada", "a-peticion", "desconocida"]);
export const AGENTES_DEL_HOGAR = Object.freeze(["avisos", "cfo", "junta"]);

export const HUECOS_AGENTES = Object.freeze(["agentes-no-disponible", "agentes-agente-desconocido", "agentes-launchd-no-responde", "agentes-dias-invalidos",
  "agentes-ya-existe", "agentes-carpeta-relativa", "agentes-carpeta-sin-codigo", "agentes-sin-node", "agentes-sin-claude", "agentes-no-se-descargo",
  "agentes-plist-no-verificado", "agentes-plist-invalido", "agentes-no-cargo", "agentes-no-se-escribio", "agentes-estado-incierto", "agentes-cambio", "agentes-condiciones-sin-confirmar", "agentes-condiciones-no-se-guardaron", "agentes-node-ajeno", "agentes-no-cargo-repuesto", "agentes-no-restaurado", "agentes-restauracion-incierta", "agentes-archivo-ajeno", "agentes-archivo-ilegible", "agentes-archivo-no-leido", "agentes-ocupado", "agentes-candado-huerfano", "agentes-carpetas-distintas", "agentes-carpeta-sin-identificar", "agentes-borrado-sin-comprobar", "agentes-borrado-sigue"]);

/** The block under «Tu registro»: the three agents as read from launchd, and the confirmation waiting for a click, if any. */
export function erroresDeAgentes(estado) {
  const a = estado.agentes;
  if (a === undefined) return [];
  if (estado.pagina !== "registro" || !a || typeof a !== "object") return ["agentes:sin-forma"];
  const e = [];
  const indisponible = typeof a.indisponible === "string";
  if (indisponible) {
    // The list of installations cannot be read: the three switches are not drawn, so there is no folder, no agent and no confirmation.
    if (a.carpeta !== null || !Array.isArray(a.lista) || a.lista.length || a.confirmar !== null) e.push("agentes:indisponible-sin-forma");
  } else if (typeof a.carpeta !== "string") e.push("agentes:carpeta-sin-forma");
  if (!indisponible && (!Array.isArray(a.lista) || a.lista.length !== AGENTES_DEL_HOGAR.length
    || a.lista.some((x, i) => x?.id !== AGENTES_DEL_HOGAR[i] || !["encendido", "apagado", "desconocido"].includes(x.estado)
      || typeof x.resto !== "boolean" || typeof x.deOtraCarpeta !== "boolean" || typeof x.carpetaIlegible !== "boolean"
      || typeof x.divergen !== "boolean" || typeof x.sinIdentificar !== "boolean" || typeof x.puedeCambiar !== "boolean" || (x.carpetaArchivo !== null && typeof x.carpetaArchivo !== "string") || (x.carpetaLaunchd !== null && typeof x.carpetaLaunchd !== "string")
      || (x.carpeta !== null && typeof x.carpeta !== "string")))) e.push("agentes:lista-sin-forma");
  const c = a.confirmar;
  if (!indisponible && c !== null && (!c || !AGENTES_DEL_HOGAR.includes(c.id) || !["encender", "apagar", "cambiar"].includes(c.accion)
    || (c.dias != null && !Number.isInteger(c.dias)) || typeof c.visto !== "string" || !c.info || typeof c.info !== "object")) e.push("agentes:confirmar-sin-forma");
  const sal = a.salidas;
  if (sal !== undefined && (!Array.isArray(sal) || sal.some((x) => typeof x?.id !== "string" || !ESTADOS_DE_SALIDA.includes(x.estado)
    || typeof x.nombre !== "string" || typeof x.lleva !== "string" || (x.cambio?.ruta !== null && typeof x.cambio?.ruta !== "string") || typeof x.ultima?.legible !== "boolean"))) e.push("agentes:salidas-sin-forma");
  return e;
}
