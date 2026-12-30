// «Lo que sale de esta Mac» de Tu registro: a read-only panel. PURE view: it draws the rows `filasDeSalidas` made from the registry of
// exits, and adds no button, no form and no switch; each row only links to the screen where that exit is turned on or off.
import { esc, franja } from "../../pagina-local.mjs";
import { horaLocal } from "../../fecha-local.mjs";
import { resumenDeSalidas } from "../salidas-de-la-mac.mjs";

export const CSS_SALIDAS = `
.sal-lista{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:12px}
.sal-fila{display:flex;flex-direction:column;gap:2px}
.sal-estado{font-weight:600}
.sal-vivo::before{content:"";display:inline-block;width:.6em;height:.6em;border-radius:50%;margin-right:.5em;background:var(--t-bien)}
.sal-nota{font-size:14px;color:var(--t-suave);margin:2px 0 0}
`.trim();

const TEXTO_DE_ESTADO = Object.freeze({
  encendida: "Encendida: sale por su cuenta",
  disponible: "Abierta: los teléfonos pueden pedir; sale algo sólo cuando piden",
  apagada: "Apagada",
  "a-peticion": "Sólo cuando tú lo pides",
  desconocida: "No pude comprobar si está encendida",
});

function cuando(u, rotulo, sinFecha) {
  if (!u.legible) return "No pude leer cuándo fue la última vez.";
  if (u.undated) return u.cuando === null ? "Hay actividad sin fecha legible." : `Hay actividad sin fecha legible. Fecha más reciente que pude leer: ${horaLocal(u.cuando)}.`;
  if (u.sinRegistro) return "finco no guarda cuándo ocurrió; no te doy una fecha que no tengo.";
  if (u.sinComprobacion) return "No hay una comprobación guardada que pueda leer; no te doy una fecha que no tengo.";
  if (u.cuando === null) return sinFecha ?? "Todavía no hay registro de que haya salido nada por aquí.";
  if (u.intento) return `Último intento guardado: ${horaLocal(u.cuando)}; no consta que haya llegado una respuesta.`;
  return `${rotulo}: ${horaLocal(u.cuando)}.`;
}

const RESUMEN = Object.freeze({
  nada: `<p><b>Nada sale de esta Mac por su cuenta ahora.</b> Sólo sale algo cuando tú lo pides; cada fila dice qué y adónde.</p>`,
  puertas: `<p><b>Nada sale de esta Mac por su cuenta, pero hay una puerta abierta.</b> Un teléfono admitido puede pedir datos; sale algo sólo cuando pide o cuando tú lo pides. Cada fila dice qué y adónde.</p>`,
  algo: `<p><b>Algo sale de esta Mac por su cuenta.</b> Lo que sale, adónde y cuándo fue la última vez está abajo.</p>`,
  "sin-saber": `<p><b>No pude comprobar todo.</b> Mientras haya una línea sin leer, no puedo decirte que nada sale.</p>`,
});

/** The panel, or nothing when the window was opened without the reading (`salidas` absent). */
export function bloqueDeSalidasPantalla(salidas) {
  if (!Array.isArray(salidas)) return "";
  const filas = salidas.map((s) => `<li class="sal-fila" data-salida="${esc(s.id)}"><span><b>${esc(s.nombre)}</b></span>`
    + `<span class="sal-estado${s.estado === "encendida" ? " sal-vivo" : ""}">${esc(TEXTO_DE_ESTADO[s.estado])}</span>`
    + `<span>Va hacia: ${esc(s.hacia)}.</span><span>Lleva: ${esc(s.lleva)}</span>`
    + `<span class="sal-nota">${esc(cuando(s.ultima, s.rotuloDeUltima, s.sinFecha))}</span>`
    + `<span class="sal-nota">${esc(s.cambio.texto)}${s.cambio.ruta ? ` <a href="${esc(s.cambio.ruta)}">Ir ahí</a>` : ""}</span></li>`).join("");
  return `<div id="lo-que-sale">${franja("sal-t", "Lo que sale de esta Mac", "sólo lectura; aquí no se enciende ni se apaga nada", `${RESUMEN[resumenDeSalidas(salidas)]}<ul class="sal-lista">${filas}</ul>`)}</div>`;
}
