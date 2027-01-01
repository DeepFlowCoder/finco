// A2: vista pura, con el kit común y sin campos libres del registro de escrituras.
import { esc, franja, panel } from "../../pagina-local.mjs";
import { horaLocal } from "../../fecha-local.mjs";
import { fechaYHora } from "../../fecha-palabras.mjs";
import { nombreDeHistorial, nombreDeQuienNoEsPersona, NOMBRES_DEL_HISTORIAL } from "../../nombres-del-hogar.mjs";
import { nombreRegistrado } from "../../nombre-de-persona.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina } from "./marco.mjs";

const CSS_HISTORIAL = `
.his-lista{list-style:none;padding:0;margin:0}
.his-lista>li{display:grid;grid-template-columns:160px minmax(0,1fr);gap:6px 20px;padding:16px 0;border-top:1px solid var(--t-linea)}
.his-lista>li:first-child{border-top:0}
.his-cuando{font-family:var(--t-cifra);font-weight:600;font-size:var(--t-xs);color:var(--t-suave);font-variant-numeric:tabular-nums}
.his-dato{display:flex;flex-direction:column;gap:6px;min-width:0}
.his-dato strong{font-size:15px;font-weight:600}
.his-meta,.his-nota{font-size:13px;color:var(--t-suave);line-height:1.5}
.his-resultado{font-size:13px;color:var(--t-tinta)}
.his-nav{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-top:16px}
.his-nav a{display:inline-flex;align-items:center;min-height:44px;color:var(--t-acento);font-size:14px;font-weight:600}
@media(max-width:600px){.his-lista>li{grid-template-columns:minmax(0,1fr)}}
`.trim();

// A writer that is not a household person (the CFO, the shared book's own save, a writer it could not name) reads in the
// save notice's words, even when a person's id is the same. An id the list does not hold (a person since removed, or an
// unreadable list) reads «Otra persona registrada»: the log's id never reaches the page.
const quienEs = (id, personas) => (nombreDeQuienNoEsPersona(id) ?? nombreRegistrado(id, personas))
  ?? nombreDeHistorial("quien", Object.hasOwn(NOMBRES_DEL_HISTORIAL.quien, id) ? id : "otra");
const nombre = (campo, r, personas) => esc(campo === "quien" ? quienEs(r.quien, personas) : nombreDeHistorial(campo, r[campo]));

export function paginaHistorial(e, personas = []) {
  const h = e.historial;
  const lista = h.registros.length ? `<ol class="his-lista">${h.registros.map((r) => `<li>
<time class="his-cuando" datetime="${esc(r.inicio)}">${esc(fechaYHora(horaLocal(r.inicio)))}</time>
<div class="his-dato"><strong>${nombre("accion", r)} · ${nombre("entidad", r)}</strong>
<span class="his-meta">${nombre("quien", r, personas)} · ${nombre("dispositivo", r)} · ${nombre("via", r)}</span>
<span class="his-resultado">${nombre("resultado", r)}</span></div></li>`).join("\n")}</ol>`
    : `<p class="his-nota">${h.estado === "ausente" ? "⊘ Todavía no hay un registro de cambios disponible." : h.omitidos ? "⊘ No hay registros legibles para mostrar." : "Todavía no hay cambios registrados."}</p>`;
  const incompleto = h.omitidos ? `<p class="his-nota">⚠ Hay registros incompletos que no se pueden mostrar. Este historial está incompleto.</p>` : "";
  const navegacion = h.paginas > 1 ? `<nav class="his-nav" aria-label="Páginas del historial">
${h.pagina > 1 ? `<a href="${RUTAS.historial}?pagina=${h.pagina - 1}">← Más recientes</a>` : ""}
<span class="his-nota">Página ${h.pagina} de ${h.paginas}</span>
${h.pagina < h.paginas ? `<a href="${RUTAS.historial}?pagina=${h.pagina + 1}">Más antiguos →</a>` : ""}</nav>` : "";
  const alcance = `<p class="his-nota">Aquí ves los actos registrados, del más reciente al más antiguo, con la hora de la Mac. También se indican los intentos que terminaron sin cambios o con un error.</p>
<p class="his-nota">Sólo se muestra el tipo de dato: sin montos, nombres de cuentas ni descripciones de movimientos. Los registros anteriores pueden no tener autor ni detalle del resultado. Un guardado puede dejar más de un registro.</p>`;
  return pagina({ titulo: "finco · historial", encabezado: "Historial de cambios", ceja: "Finanzas del hogar", lado: `<span class="his-nota">Solo lectura</span>`,
    actual: "registro", volver: { href: RUTAS.registro, texto: "Volver a Tu registro" }, css: CSS_HISTORIAL,
    cuerpo: franja("his-registro", "Lo que se guardó", "y los intentos de guardado", panel("Actos registrados", "del más reciente al más antiguo", `${incompleto}${lista}${navegacion}`))
      + franja("his-alcance", "Qué incluye", "el alcance del registro", panel("Cómo leer este historial", "", alcance)),
    huecos: e.huecos ?? [], acuse: e.acuse ?? null });
}
