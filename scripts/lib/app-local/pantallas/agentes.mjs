// «Lo que corre solo» de Tu registro: the three agents (avisos, CFO, junta), each with its state read from
// launchd and a button that turns it on or off AFTER a confirmation. PURE view: it draws the state that
// `acciones/agentes.mjs` read; the confirmation says what the agent does, how often and what goes to Claude.
import { esc, franja, panel } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { DIAS_DE_AVISO } from "../../acciones/agentes.mjs";

export const CSS_AGENTES = `
.age-lista{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:12px}
.age-fila{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between}
.age-fila>span{flex:1 1 260px}
.age-estado{font-weight:600}
.age-vivo::before{content:"";display:inline-block;width:.6em;height:.6em;border-radius:50%;margin-right:.5em;background:var(--t-bien)}
.age-nota{font-size:14px;color:var(--t-suave);margin:4px 0 0}
.age-acciones{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:12px 0 0}
.age-acciones form{margin:0}
.age-dias select{min-height:44px}
`.trim();

const NAMES = Object.freeze({ avisos: "Avisos", cfo: "CFO", junta: "Junta del CFO" });
const WITH_ARTICLE = Object.freeze({ avisos: "los avisos", cfo: "el CFO", junta: "la junta del CFO" });
const WHAT_IT_DOES = Object.freeze({
  avisos: "Te manda una notificación de la Mac cuando vence pronto una tarjeta, un préstamo o una prima de seguro, y cuando tu CFO tiene asuntos nuevos.",
  cfo: "Carga los estados de cuenta que cuadran exacto y vuelve regla una categoría que confirmaste cinco veces. Cada cosa que hace se deshace desde Tu semana.",
  junta: "Pide a Claude la junta de la semana, con consultas de totales de tu hogar, y la deja lista en Tu semana.",
});
const WEEKDAYS = ["domingos", "lunes", "martes", "miércoles", "jueves", "viernes", "sábados"];

/** «todos los días a las 9:00» / «los lunes a las 8:00», from the template's own schedule. */
const when = ({ diaDeSemana, hora, minuto, horarioVerificado }) => !horarioVerificado ? "con un horario que no pude comprobar" : `${diaDeSemana === null ? "todos los días" : `los ${WEEKDAYS[diaDeSemana]}`} a las ${hora}:${String(minuto).padStart(2, "0")}`;

const form = (accion, id, campos, texto, clase = "otra") => `<form method="post" action="${accion}"><input type="hidden" name="agente" value="${esc(id)}">${campos}<button class="${clase}" type="submit">${esc(texto)}</button></form>`;
const hidden = (n, v) => `<input type="hidden" name="${n}" value="${esc(String(v))}">`;

function daysSelector(actual) {
  const options = Array.from({ length: DIAS_DE_AVISO.max - DIAS_DE_AVISO.min + 1 }, (_, i) => DIAS_DE_AVISO.min + i)
    .map((n) => `<option value="${n}"${n === actual ? " selected" : ""}>${n}</option>`).join("");
  return `<label class="age-dias">Avisar con <select name="dias">${options}</select> días de anticipación </label>`;
}

function stateAndButtons(x) {
  if (x.estado === "desconocido") return { texto: `<span class="age-estado">⊘ No pude mirar si está encendido en esta Mac.</span>`, botones: "" };
  if (x.estado === "apagado") {
    const dias = x.id === "avisos" ? daysSelector(DIAS_DE_AVISO.porOmision) : "";
    const resto = x.resto ? form(RUTAS.agentesApagar, x.id, "", "Quitar el archivo suelto") : "";
    const suelto = x.carpetaIlegible ? "No pude leer de qué carpeta venía." : `Venía de <code>${esc(x.carpeta ?? "")}</code>${x.id === "avisos" && x.dias ? `, con ${x.dias} días de anticipación` : ""}.`;
    return { texto: `<span class="age-estado">Apagado</span>${x.resto ? `<p class="age-nota">Quedó un archivo suelto de un intento anterior. ${suelto} Quítalo antes de encenderlo.</p>` : ""}`,
      botones: x.resto ? resto : form(RUTAS.agentesEncender, x.id, dias, "Encender…", "k-boton is-preview") };
  }
  const otra = x.deOtraCarpeta
    ? `<p class="age-nota">${x.carpetaIlegible ? "⊘ No pude leer de qué carpeta corre." : `Corre desde otra carpeta: <code>${esc(x.carpeta)}</code>.`} Puedes cambiarlo para que corra desde la de esta app.</p>` : "";
  const cambiar = x.deOtraCarpeta ? form(RUTAS.agentesEncender, x.id, hidden("cambiar", 1) + (x.dias ? hidden("dias", x.dias) : ""), "Cambiar a esta carpeta…") : "";
  return { texto: `<span class="age-estado age-vivo">Encendido</span>${x.id === "avisos" && x.dias ? ` <span class="age-nota">con ${x.dias} días de anticipación</span>` : ""}${otra}`,
    botones: `${cambiar}${form(RUTAS.agentesApagar, x.id, "", "Apagar…")}` };
}

/** What goes to Claude, said once for turning on and for turning off (`verbo`). */
function claudeNote(c, verbo) {
  if (c.id !== "junta") return `<p class="age-nota">No manda nada a Claude: todo ocurre en esta Mac.</p>`;
  const consultas = c.info.totalesAClaude.map((t) => esc(t)).join("; ");
  return verbo === "apagar"
    ? `<p class="age-nota">Deja de pedirle a Claude estas consultas: ${consultas}.</p>`
    : `<p class="age-nota">Le pide a Claude estas consultas: ${consultas}. Sólo viajan los agregados que admite el filtro del asesor, nunca tus movimientos ni tus estados de cuenta. Gasta hasta ${c.info.sobresPorJunta} de tus ${c.info.sobresAlMes} consultas al mes por junta.</p>`;
}

function confirmation(a) {
  const c = a.confirmar;
  if (!c) return "";
  const fila = a.lista.find((x) => x.id === c.id);
  const dias = c.id === "avisos" ? (c.dias ?? fila?.dias ?? DIAS_DE_AVISO.porOmision) : null;
  const nombre = WITH_ARTICLE[c.id];
  const hiddenFields = hidden("confirmar", 1) + hidden("visto", c.visto) + (c.accion === "cambiar" ? hidden("cambiar", 1) : "") + (dias ? hidden("dias", dias) : "");
  const notNow = `<form method="get" action="${RUTAS.registro}"><button class="otra" type="submit">Ahora no</button></form>`;
  if (c.accion === "apagar") {
    // A leftover file nobody loaded does not run: it is only deleted.
    const que = c.info.suelto
      ? `<p>Este archivo quedó de un intento anterior y no corre. Al quitarlo se borra el archivo; no cambia nada más.</p>`
      : `<p>Hoy corre solo ${esc(when(c.info))}. Al apagarlo deja de correr solo.</p>${claudeNote(c, "apagar")}`;
    return panel(`¿${c.info.suelto ? "Quitar el archivo suelto de" : "Apagar"} ${nombre}?`, "hace falta una confirmación", `${que}<p class="age-nota">No se borra nada de tus datos${c.info.suelto ? "" : " y puedes encenderlo otra vez"}.</p>
<div class="age-acciones">${form(RUTAS.agentesApagar, c.id, hiddenFields, c.info.suelto ? "Sí, quitarlo" : "Sí, apagar", "k-boton is-filled")}${notNow}</div>`);
  }
  const cambia = c.accion === "cambiar" ? `<p class="age-nota">Ahora corre desde ${fila?.carpetaIlegible ? "una carpeta que no pude leer" : `<code>${esc(fila?.carpeta ?? "")}</code>`}; pasará a correr desde <code>${esc(a.carpeta)}</code>.</p>` : `<p class="age-nota">Correrá desde <code>${esc(a.carpeta)}</code>.</p>`;
  return panel(`¿${c.accion === "cambiar" ? "Cambiar" : "Encender"} ${nombre}?`, "hace falta una confirmación", `<p>${esc(WHAT_IT_DOES[c.id])}</p>
<p>Corre solo ${esc(when(c.info))}${dias ? `, con ${dias} días de anticipación` : ""}.</p>${claudeNote(c, "encender")}${cambia}
<div class="age-acciones">${form(RUTAS.agentesEncender, c.id, hiddenFields, c.accion === "cambiar" ? "Sí, cambiar" : "Sí, encender", "k-boton is-filled")}${notNow}</div>`);
}

/** The block, or nothing when the window was opened without launchd access (`e.agentes` absent). */
export function bloqueDeAgentesPantalla(e) {
  const a = e.agentes;
  if (!a) return "";
  const filas = a.lista.map((x) => {
    const { texto, botones } = stateAndButtons(x);
    return `<li class="age-fila" data-agente="${esc(x.id)}"><span><b>${esc(NAMES[x.id])}</b><br>${esc(WHAT_IT_DOES[x.id])}<br>${texto}</span>${botones}</li>`;
  }).join("");
  return `<div id="lo-que-corre-solo">${franja("age-t", "Lo que corre solo", "avisos, CFO y junta; ninguno se enciende sin tu confirmación", `${confirmation(a)}<ul class="age-lista">${filas}</ul>`)}</div>`;
}
