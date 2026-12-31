// «Lo que corre solo» de Tu registro: the three agents (avisos, CFO, junta), each with its state read from
// launchd and a button that turns it on or off AFTER a confirmation. PURE view: it draws the state that
// `acciones/agentes.mjs` read; the confirmation says what the agent does, how often and what goes to Claude.
import { esc, franja, panel } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { DIAS_DE_AVISO } from "../../acciones/agentes.mjs";
import { AFIRMACION_DEL_AJUSTE, condicionesHtml } from "../../asesor/condiciones.mjs";
import { NAMES, WITH_ARTICLE, WHAT_IT_DOES, savedScheduleSentence, when } from "../../agentes-texto.mjs";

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

const FORM_DE_ENCENDER = "age-confirmar-encendido";
const form = (action, id, fields, label, cls = "otra", formId = "") => `<form${formId ? ` id="${formId}"` : ""} method="post" action="${action}"><input type="hidden" name="agente" value="${esc(id)}">${fields}<button class="${cls}" type="submit">${esc(label)}</button></form>`;
const hidden = (n, v) => `<input type="hidden" name="${n}" value="${esc(String(v))}">`;

function daysSelector(current) {
  const options = Array.from({ length: DIAS_DE_AVISO.max - DIAS_DE_AVISO.min + 1 }, (_, i) => DIAS_DE_AVISO.min + i)
    .map((n) => `<option value="${n}"${n === current ? " selected" : ""}>${n}</option>`).join("");
  return `<label class="age-dias">Avisar con <select name="dias">${options}</select> días de anticipación </label>`;
}

function stateAndButtons(x) {
  if (x.estado === "desconocido") return { text: `<span class="age-estado">⊘ No pude mirar si está encendido en esta Mac.</span>`, buttons: "" };
  if (x.estado === "apagado") {
    const days = x.id === "avisos" ? daysSelector(DIAS_DE_AVISO.porOmision) : "";
    const leftover = x.resto ? form(RUTAS.agentesApagar, x.id, "", "Quitar el archivo suelto") : "";
    const loose = x.carpetaIlegible ? "No pude leer de qué carpeta venía." : `Venía de <code>${esc(x.carpeta ?? "")}</code>${x.id === "avisos" && x.dias ? `, con ${x.dias} días de anticipación según su archivo` : ""}.`;
    return { text: `<span class="age-estado">Apagado</span>${x.resto ? `<p class="age-nota">Quedó un archivo suelto de un intento anterior. ${loose} Quítalo antes de encenderlo.</p>` : ""}`,
      buttons: x.resto ? leftover : form(RUTAS.agentesEncender, x.id, days, "Encender…", "k-boton is-preview") };
  }
  // Launchd and the saved plist name different folders, or one of them cannot be read: no switch is offered, only turning off.
  const other = x.divergen
    ? `<p class="age-nota">⊘ Launchd lo corre desde <code>${esc(x.carpetaLaunchd)}</code>, pero el archivo guardado dice <code>${esc(x.carpetaArchivo)}</code>. No lo traslado hasta que lo mires: apágalo y enciéndelo de nuevo desde la carpeta de esta app.</p>`
    : x.sinIdentificar
      ? `<p class="age-nota">⊘ Launchd: ${x.carpetaLaunchd ? `lo corre desde <code>${esc(x.carpetaLaunchd)}</code>` : "no pude leer desde qué carpeta lo corre"}. Archivo guardado: ${x.carpetaArchivo ? `dice <code>${esc(x.carpetaArchivo)}</code>` : "no pude leer qué carpeta dice"}. No lo traslado: apágalo y enciéndelo de nuevo desde la carpeta de esta app.</p>`
      : x.deOtraCarpeta
        ? `<p class="age-nota">Corre desde otra carpeta: <code>${esc(x.carpeta)}</code>. Puedes cambiarlo para que corra desde la de esta app.</p>` : "";
  const change = x.puedeCambiar ? form(RUTAS.agentesEncender, x.id, hidden("cambiar", 1) + (x.dias ? hidden("dias", x.dias) : ""), "Cambiar a esta carpeta…") : "";
  return { text: `<span class="age-estado age-vivo">Encendido</span>${x.id === "avisos" && x.dias ? ` <span class="age-nota">su archivo guardado dice ${x.dias} días de anticipación</span>` : ""}${other}`,
    buttons: `${change}${form(RUTAS.agentesApagar, x.id, "", "Apagar…")}` };
}

/** What goes to Claude, said once for turning on and for turning off (`verb`). */
function claudeNote(c, verb) {
  if (c.id !== "junta") return `<p class="age-nota">No manda nada a Claude: todo ocurre en esta Mac.</p>`;
  const queries = c.info.totalesAClaude.map((t) => esc(t)).join("; ");
  return verb === "apagar"
    ? `<p class="age-nota">Deja de pedirle a Claude estas consultas: ${queries}.</p>`
    : `<p class="age-nota">Le pide a Claude estas consultas: ${queries}. Sólo viajan los agregados que admite el filtro del asesor, nunca tus movimientos ni tus estados de cuenta. Gasta hasta ${c.info.sobresPorJunta} de tus ${c.info.sobresAlMes} consultas al mes por junta.</p>`;
}

/** What turning the junta on asks about the account setting: the checkbox the first time, the saved date after. */
function settingAsk(conditions) {
  if (conditions?.estado === "confirmada") return { html: `<p class="age-nota">Confirmaste el ${esc(conditions.fecha)} que ese ajuste está apagado; no lo pido otra vez.</p>`, field: "" };
  const again = conditions?.estado === "texto-nuevo" ? `<p class="age-nota">Estas condiciones cambiaron desde que confirmaste el ${esc(conditions.fecha)}: confírmalas otra vez.</p>` : "";
  return { html: again, field: `<label class="age-nota"><input type="checkbox" name="ajuste_apagado" value="1" form="${FORM_DE_ENCENDER}" required> ${esc(AFIRMACION_DEL_AJUSTE)}</label>` };
}

/** The line on the junta's row: when the person confirmed, never that the setting IS off (finco cannot read it). */
function conditionsRowNote(x, conditions) {
  if (x.id !== "junta" || !conditions) return "";
  if (conditions.estado === "confirmada") return `<p class="age-nota">Condiciones de salida confirmadas el ${esc(conditions.fecha)}. finco no puede leer ese ajuste de tu cuenta: es lo que tú confirmaste.</p>`;
  if (x.estado !== "encendido") return "";
  return conditions.estado === "texto-nuevo"
    ? `<p class="age-nota">⊘ Las condiciones cambiaron desde que las confirmaste el ${esc(conditions.fecha)}. Apágala y enciéndela para confirmarlas otra vez.</p>`
    : `<p class="age-nota">⊘ Esta junta salió sin que confirmaras en finco que «Ayudar a mejorar Claude» está apagado. Apágala y enciéndela para confirmarlo.</p>`;
}

/**
 * The confirmation, drawn only from the question's own read (`c.info`): the folders, the days and the schedule it signed. The row of
 * the list is a SECOND read, used only to check that the state the question was asked in still holds: when it does not (another
 * window turned the agent off, or moved it), the confirmation is not drawn again and the list says what is true now.
 */
function confirmation(a) {
  const c = a.confirmar;
  if (!c) return "";
  const row = a.lista.find((x) => x.id === c.id);
  const info = c.info;
  if (!row || row.estado !== info.estadoVisto || row.resto !== info.restoVisto || (c.accion === "cambiar" && !row.puedeCambiar)
    || row.carpeta !== info.carpetaActual || row.carpetaLaunchd !== info.carpetaLaunchd || row.carpetaArchivo !== info.carpetaArchivo) {
    return panel("Esto cambió mientras decidías", "mira la lista", `<p class="age-nota">${esc(NAMES[c.id])} ya no está como cuando se pidió la confirmación; no la repito. La lista de abajo dice cómo está ahora.</p><div class="age-acciones"><form method="get" action="${RUTAS.registro}"><button class="otra" type="submit">Entendido</button></form></div>`);
  }
  const days = c.id === "avisos" ? (info.dias ?? DIAS_DE_AVISO.porOmision) : null;
  const name = WITH_ARTICLE[c.id];
  const ask = c.id === "junta" && c.accion !== "apagar" ? settingAsk(a.condiciones) : { html: "", field: "" };
  const hiddenFields = hidden("confirmar", 1) + hidden("visto", c.visto) + (c.accion === "cambiar" ? hidden("cambiar", 1) : "") + (days ? hidden("dias", days) : "");
  const notNow = `<form method="get" action="${RUTAS.registro}"><button class="otra" type="submit">Ahora no</button></form>`;
  if (c.accion === "apagar") {
    // A leftover file nobody loaded does not run: it is only deleted.
    const what = info.suelto
      ? `<p>Este archivo quedó de un intento anterior y no corre. Al quitarlo se borra el archivo; no cambia nada más.</p>`
      : `<p>${esc(savedScheduleSentence(c.id, info))}</p>${claudeNote(c, "apagar")}`;
    return panel(`¿${info.suelto ? "Quitar el archivo suelto de" : "Apagar"} ${name}?`, "hace falta una confirmación", `${what}<p class="age-nota">No se borra nada de tus datos${info.suelto ? "" : " y puedes encenderlo otra vez"}.</p>
<div class="age-acciones">${form(RUTAS.agentesApagar, c.id, hiddenFields, info.suelto ? "Sí, quitarlo" : "Sí, apagar", "k-boton is-filled")}${notNow}</div>`);
  }
  const changes = c.accion === "cambiar" ? `<p class="age-nota">Ahora corre desde ${info.carpetaIlegible ? "una carpeta que no pude leer" : `<code>${esc(info.carpetaActual ?? "")}</code>`}; pasará a correr desde <code>${esc(info.carpetaDestino)}</code>.</p>` : `<p class="age-nota">Correrá desde <code>${esc(info.carpetaDestino)}</code>.</p>`;
  return panel(`¿${c.accion === "cambiar" ? "Cambiar" : "Encender"} ${name}?`, "hace falta una confirmación", `<p>${esc(WHAT_IT_DOES[c.id])}</p>
<p>Corre solo ${esc(when(info))}${days ? `, con ${days} días de anticipación` : ""}.</p>${claudeNote(c, "encender")}${c.id === "junta" ? `<p><b>Qué sale y quién lo guarda</b></p>${condicionesHtml(esc, "age-nota")}${ask.html}` : ""}${changes}${ask.field ? `<p>${ask.field}</p>` : ""}
<div class="age-acciones">${form(RUTAS.agentesEncender, c.id, hiddenFields, c.accion === "cambiar" ? "Sí, cambiar" : "Sí, encender", "k-boton is-filled", FORM_DE_ENCENDER)}${notNow}</div>`);
}

/** The block, or nothing when the window was opened without launchd access (`e.agentes` absent). */
export function bloqueDeAgentesPantalla(e) {
  const a = e.agentes;
  if (!a) return "";
  if (a.indisponible) {
    // The list holds which household each folder is: deleting it would hand the second household the first one's names again.
    const texto = a.indisponible === "fila-reservada"
      ? "Esta carpeta no está en la lista de instalaciones de esta Mac y el primer hogar ya tiene su lugar, así que no puedo mostrar ni cambiar lo que corre solo. Registra esta carpeta con su fila; no borres la lista, porque guarda qué hogar es cada carpeta."
      : "No pude leer la lista de instalaciones de esta Mac, así que no puedo mostrar ni cambiar lo que corre solo. Revisa ese archivo; no lo borres, porque guarda qué hogar es cada carpeta.";
    return `<div id="lo-que-corre-solo">${franja("age-t", "Lo que corre solo", "avisos, CFO y junta", `<p>${texto}</p>`)}</div>`;
  }
  const rows = a.lista.map((x) => {
    const { text, buttons } = stateAndButtons(x);
    return `<li class="age-fila" data-agente="${esc(x.id)}"><span><b>${esc(NAMES[x.id])}</b><br>${esc(WHAT_IT_DOES[x.id])}<br>${text}${conditionsRowNote(x, a.condiciones)}</span>${buttons}</li>`;
  }).join("");
  return `<div id="lo-que-corre-solo">${franja("age-t", "Lo que corre solo", "avisos, CFO y junta; ninguno se enciende sin tu confirmación", `${confirmation(a)}<ul class="age-lista">${rows}</ul>`)}</div>`;
}
