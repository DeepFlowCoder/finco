// Both Claude Desktop and «Tu CFO» send proposals here for review, never for immediate application.

import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { TOPE_SOBRES_POR_MES } from "../../asesor/bitacora.mjs";
import { pagina, bloqueHueco, oculto } from "./marco.mjs";

const lista = (o) => Object.entries(o ?? {}).map(([k, v]) => `<li><code>${esc(k)}</code>: ${esc(v)}</li>`).join("");

function formularioDe(p) {
  if (p.estado !== "pendiente" || p.espera) return "";
  const cifras = p.cifras.map((c) => `<label>${esc(c)} en pesos<input name="cifra.${esc(c)}" inputmode="decimal" autocomplete="off" required></label>`).join("\n");
  return `<form method="post" action="${RUTAS.asesorPropuestasSimular}">${oculto("propuesta", p.id)}
${cifras}<div class="botones"><button type="submit">simular esta propuesta</button></div></form>`;
}

function tarjeta(p, s) {
  if (!p.ok) return `<section class="caja"><h2>${esc(p.id)}</h2>${bloqueHueco({ clase: p.motivo, glosa: p.glosa })}</section>`;
  const simulacion = s?.id === p.id ? (s.ok
    ? `<div class="sim"><b>Antes de aplicar</b><br>La puerta volverá a validar esta propuesta y escribirá sólo este cambio.</div>
<form method="post" action="${RUTAS.asesorPropuestasAplicar}">${oculto("propuesta", p.id)}${oculto("token", s.token)}${Object.entries(s.cifras).map(([k, v]) => oculto(`cifra.${k}`, v)).join("")}
<div class="botones"><button class="k-boton is-filled" type="submit">sí, aplicar esta propuesta</button></div></form>`
    : bloqueHueco({ clase: s.motivo, glosa: s.glosa })) : formularioDe(p);
  return `<section class="caja"><h2>${esc(p.id)} · ${esc(p.estado)}</h2>
<p>${esc(p.pregunta)}</p><p><b>Tu respuesta:</b> ${esc(p.respuesta)}</p>
<p class="meta">sobre: ${esc(p.entidad ?? "el hogar")}${p.etiqueta ? ` · ${esc(p.etiqueta)}` : ""}${p.seudonimo ? ` · ${esc(p.seudonimo)} en el chat` : ""}<br>fuente: ${esc(p.fuente)} · nació ${esc(p.creado_en)}</p>
${Object.keys(p.campos).length ? `<ul>${lista(p.campos)}</ul>` : ""}
${p.espera ? `<p class="meta">espera la extensión ${esc(p.espera)}; todavía no hay puerta que aplicar.</p>` : ""}
${simulacion}</section>`;
}

/** Las instrucciones del proyecto de Claude Desktop, para copiarlas tal cual: el texto lo arma la ruta. */
function bloqueJunta(j) {
  if (!j) return "";
  return `<section class="caja"><h2>Junta semanal de «${esc(j.nombre)}»</h2>
<p>Crea en Claude Desktop un proyecto con ese nombre y pega estas instrucciones. Una junta completa usa ${esc(j.sobres)} sobres de los ${TOPE_SOBRES_POR_MES} del mes; abre un chat sin historial para cada una.</p>
<details><summary>Ver las instrucciones</summary><textarea readonly rows="22" style="width:100%" aria-label="Instrucciones del proyecto ${esc(j.nombre)}">${esc(j.instrucciones)}</textarea></details></section>`;
}

export function paginaPropuestasAsesor(e) {
  const lista = e.propuestas.length
    ? e.propuestas.map((p) => tarjeta(p, e.simulacion)).join("\n")
    : e.huecos?.some(h => h.clase === "propuesta-inexistente") ? `<p><a href="${RUTAS.asesorPropuestas}">Ver todas las propuestas</a></p>`
    : `<section class="caja"><p class="vacio">no hay propuestas del asesor por ahora.</p></section>`;
  const cuerpo = `${bloqueJunta(e.junta)}\n${lista}`;
  return pagina({
    titulo: "finco · propuestas del asesor",
    encabezado: "Propuestas de tu asesor",
    ceja: "Tu asesor",
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}
