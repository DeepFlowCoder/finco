// app-local/contrato-puesta — el contrato de la PUESTA A PUNTO de «Tu registro» y de la página «Agregar
// ingreso». Parte de `contrato.mjs` (que re-exporta los vocabularios): este módulo no importa nada.
/**
 * I2 · LA PUESTA A PUNTO: los MISMOS vocabularios de `puesta-a-punto.mjs` (`ETAPAS`, `VIAS`; un test
 * los cruza). Fail-closed: una tarea sin clave, etapa o vía conocida no se dibuja.
 */
export const ETAPAS_DE_PUESTA = Object.freeze(["bloquea", "documento-recibido", "dato-necesario", "por-descargar", "actualidad"]);
export const VIAS_DE_PUESTA = Object.freeze(["ficha", "alta", "bandeja", "portal", "documentos", "huecos", "saldo", "anotar", "perfil"]);
const esClave = (k) => typeof k === "string" && /^p-[a-f0-9]{64}$/.test(k);
function errorDeTarea(t, donde) {
  if (!t || !esClave(t.clave)) return `${donde}:sin-clave`;
  if (!ETAPAS_DE_PUESTA.includes(t.etapa)) return `${donde}:etapa-desconocida`;
  if (!VIAS_DE_PUESTA.includes(t.via)) return `${donde}:via-desconocida`;
  if (typeof t.etiqueta !== "string" || !t.etiqueta) return `${donde}:sin-etiqueta`;
  if (t.via === "ficha" && (!["tarjeta", "prestamo", "cuenta"].includes(t.entidad) || typeof t.campo !== "string")) return `${donde}:ficha-sin-forma`;
  return null;
}
export function erroresDePuesta(p) {
  const e = [];
  if (!Array.isArray(p.opciones) || !p.opciones.length || !p.opciones.every((o) => typeof o?.valor === "string" && Number.isSafeInteger(o.n) && o.n >= 0)) e.push("registro.puesta:opciones-sin-forma");
  else if (!p.opciones.some((o) => o.valor === p.filtro)) e.push("registro.puesta:filtro-fuera-de-opciones");
  if (!Number.isSafeInteger(p.n) || p.n < 0) e.push("registro.puesta:sin-conteo");
  if (!["desconocido", "sin-datos", "pendiente", "sin-pendientes-observados"].includes(p.estado)) e.push("registro.puesta:estado-desconocido");
  if (typeof p.filtro_invalido !== "boolean") e.push("registro.puesta:sin-filtro-invalido");
  if (!Array.isArray(p.desconocidas) || !p.desconocidas.every((f) => ["registro", "verificacion", "cobertura", "documentos"].includes(f))) e.push("registro.puesta:fuentes-desconocidas-sin-forma");
  if (p.siguiente != null) { const x = errorDeTarea(p.siguiente, "registro.puesta.siguiente"); if (x) e.push(x); }
  if (!Array.isArray(p.tareas)) e.push("registro.puesta:tareas-no-lista");
  else {
    p.tareas.forEach((g, i) => {
      const x = errorDeTarea(g?.primera, `registro.puesta.tarea#${i}`); if (x) e.push(x);
      if (!["n", "cosas", "bloquean"].every((k) => Number.isSafeInteger(g?.[k]) && g[k] >= 0) || g.n < 1 || g.cosas > g.n || g.bloquean > g.n) e.push(`registro.puesta.tarea#${i}:sin-conteo`);
      else if (g.primera && (g.primera.via !== g.via || g.primera.clase !== g.clase)) e.push(`registro.puesta.tarea#${i}:primera-ajena`);
    });
    // Agrupar no pierde ni inventa pendientes: las tareas suman la lista filtrada.
    if (Number.isSafeInteger(p.n) && p.tareas.reduce((a, g) => a + (Number.isSafeInteger(g?.n) ? g.n : 0), 0) !== p.n) e.push("registro.puesta:tareas-no-suman");
  }
  if ((p.siguiente == null) !== (p.n === 0)) e.push("registro.puesta:siguiente-sin-lista");
  // D2 = b (recibo 0424): «X de N cuentas al día», contado sobre las cuentas visibles.
  const a = p.avance;
  if (a != null && (!["al_dia", "total", "por_hacer", "esperan_papel"].every((k) => Number.isSafeInteger(a[k]) && a[k] >= 0) || a.al_dia > a.total)) e.push("registro.puesta:avance-sin-forma");
  if (p.foco != null && (!esClave(p.foco.clave) || typeof p.foco.decidible !== "boolean" || (p.foco.sigue != null && errorDeTarea(p.foco.sigue, "x")))) e.push("registro.puesta:foco-sin-forma");
  return e;
}

/** «Agregar ingreso» (FIC-17 pieza 2): lo tecleado es texto; una revisión que pasó lleva su token. */
export function erroresDeIngreso(estado) {
  const e = [];
  const t = estado.tecleado;
  if (!t || typeof t !== "object" || !Object.values(t).every((v) => typeof v === "string")) e.push("ingreso:sin-tecleado");
  const sim = estado.simulacion;
  if (sim?.ok === true) {
    if (!/^[0-9a-f]{64}$/.test(sim.token ?? "")) e.push("ingreso.simulacion:sin-token");
    if (typeof sim.etiqueta !== "string" || !Array.isArray(sim.campos)) e.push("ingreso.simulacion:sin-forma");
  } else if (sim != null && (sim.ok !== false || !Array.isArray(sim.errores) || !sim.errores.every((x) => typeof x?.glosa === "string"))) e.push("ingreso.simulacion:sin-forma");
  return e;
}
