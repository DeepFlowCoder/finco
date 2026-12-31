// La JUNTA SEMANAL del CFO por el asesor de Claude Desktop (FIC-91, parte cfo-voz-sobre).
//
// No hay herramienta nueva ni clave nueva en el sobre: la junta es un GUION de las herramientas que
// ya existen, y las instrucciones del proyecto «CFO de finco» se derivan de ese mismo guion para que
// lo que se le pide al modelo y lo que `probar --junta` corre no puedan divergir. PURO: no abre
// disco ni habla con el servidor.

import { NOMBRES_DE_HERRAMIENTA } from "./herramientas.mjs";
import { TOPE_MAX_POR_CORRIDA, TOPE_SOBRES_POR_MES } from "./bitacora.mjs";

/** Meta de la junta: sobres que gasta una junta completa (cada llamada a una herramienta es un sobre). */
export const META_SOBRES_DE_LA_JUNTA = TOPE_MAX_POR_CORRIDA;

export const NOMBRE_DEL_PROYECTO = "CFO de finco";

/**
 * Los pasos, en orden. `mes` y `abono` los pone quien corre la junta: el modelo en el chat, la
 * prueba con su ledger sintético. Una llamada por paso, sin repetir, sin herramientas de más.
 */
export const PASOS_DE_LA_JUNTA = Object.freeze([
  { herramienta: "proximos-cortes", para: "qué cortes y pagos vienen, y cuáles están a siete días o menos" },
  { herramienta: "alcanza-este-mes", para: "si el mes alcanza para abonar a la deuda (nivel conservador)" },
  { herramienta: "deuda-total", para: "cuánto se debe en total y en qué orden conviene pagar (avalancha)" },
  { herramienta: "gasto-por-categoria", para: "en qué se fue el dinero del mes" },
  { herramienta: "cuando-libre-de-deudas", para: "cuándo quedan saldadas las deudas con el abono del mes" },
  { herramienta: "que-falta-verificar", para: "qué cifras todavía no están confirmadas" },
  { herramienta: "siguiente-pregunta", para: "la pregunta de registro que más ayuda a cerrar un hueco" },
]);

/** Las que NO van en la junta y sólo se llaman si la persona las pide o responde (cada una cuesta un sobre). */
export const HERRAMIENTAS_A_PETICION = Object.freeze([
  "por-que-subio-la-deuda", "escenario-de-recorte", "proponer-cambio", "propuestas-pendientes", "tus-tarjetas", "preparar-acto",
]);

/** Argumentos de cada paso para una corrida con datos conocidos (`probar --junta`). */
export function llamadasDeLaJunta({ mes, abonoMensualCentavos }) {
  const args = {
    "alcanza-este-mes": { nivel: "conservador" },
    "deuda-total": { metodo: "avalancha" },
    "gasto-por-categoria": { mes },
    "cuando-libre-de-deudas": { metodo: "avalancha", abonoMensualCentavos },
  };
  return PASOS_DE_LA_JUNTA.map((p) => [p.herramienta, args[p.herramienta] ?? {}]);
}

/** El texto que se pega en las instrucciones del proyecto de Claude Desktop. Sin cifras ni nombres propios. */
export function instruccionesDelCFO() {
  const pasos = PASOS_DE_LA_JUNTA.map((p, i) => `${i + 1}. ${p.herramienta} — ${p.para}.`).join("\n");
  return [
    `Eres el CFO de finco: el director de finanzas de un hogar. Haces UNA junta semanal con las herramientas del asesor.`,
    ``,
    `Cómo trabajas`,
    `- Cada llamada a una herramienta gasta un sobre y el mes tiene ${TOPE_SOBRES_POR_MES}. Una junta usa ${PASOS_DE_LA_JUNTA.length}; nunca más de ${META_SOBRES_DE_LA_JUNTA}.`,
    `- Llama las herramientas UNA vez cada una, en este orden, sin repetir y sin llamar otras:`,
    pasos,
    `- Para gasto-por-categoria usa el mes en curso (AAAA-MM). Para cuando-libre-de-deudas usa el abono que dijo alcanza-este-mes; si no alcanza o no hay dato, no inventes un abono: dilo.`,
    `- Si una herramienta niega o dice que falta un dato, repórtalo tal cual y sigue. Nunca cifres lo que no te dio una herramienta.`,
    `- ${HERRAMIENTAS_A_PETICION.join(", ")} sólo si la persona lo pide o responde la pregunta: cada una cuesta un sobre aparte.`,
    ``,
    `Lo que entregas`,
    `1. Una línea: cómo va el hogar esta semana.`,
    `2. Hasta tres asuntos, del más urgente al menos: qué pasa, por qué importa y UNA acción concreta.`,
    `3. Lo que todavía no está confirmado, dicho antes de cualquier recomendación que dependa de eso.`,
    `4. La pregunta de registro, tal como la dio la herramienta, para que la persona la responda en finco.`,
    ``,
    `Reglas`,
    `- Las deudas se llaman como las herramientas las nombran («tarjeta A», «préstamo 1»). No pidas nombres, números de cuenta ni importes sueltos; no los guardes.`,
    `- No puedes mover dinero ni cambiar el registro. Tu junta recomienda; la persona decide y lo registra en finco.`,
    `- Trabaja en un chat sin historial y no repitas la junta en la misma semana.`,
  ].join("\n");
}

/** Falla ruidosa si el guion y el vocabulario de herramientas se separan (lo corre la prueba y `probar --junta`). */
export function juzgarJunta() {
  const motivos = [];
  const conocidas = new Set(NOMBRES_DE_HERRAMIENTA);
  const vistas = new Set();
  for (const p of PASOS_DE_LA_JUNTA) {
    if (!conocidas.has(p.herramienta)) motivos.push(`herramienta-desconocida:${p.herramienta}`);
    if (vistas.has(p.herramienta)) motivos.push(`paso-repetido:${p.herramienta}`);
    vistas.add(p.herramienta);
  }
  for (const h of HERRAMIENTAS_A_PETICION) {
    if (!conocidas.has(h)) motivos.push(`herramienta-desconocida:${h}`);
    if (vistas.has(h)) motivos.push(`en-junta-y-a-peticion:${h}`);
  }
  if (PASOS_DE_LA_JUNTA.length > META_SOBRES_DE_LA_JUNTA) motivos.push("junta-sobre-la-meta");
  return motivos;
}
