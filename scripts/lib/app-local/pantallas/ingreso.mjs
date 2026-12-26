// app-local/pantallas/ingreso — «Agregar ingreso» (FIC-17 pieza 2). Vista PURA: el juicio y la
// escritura son del acto `ingreso` (la misma puerta que `ops/perfil.sh ingreso`).
import { esc, panel } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, oculto } from "./marco.mjs";
import { FUENTES_DE_INGRESO } from "../../acciones/ingreso.mjs";

const CAMPOS = [
  ["modalidad", "¿Qué monto manda?", "select", [["", "Elige"], ["modelo", "El bruto (el plan calcula el neto)"], ["observado", "El neto que te llega"]]],
  ["bruto", "Bruto mensual (si manda el bruto)", "text"],
  ["neto", "Neto mensual (si manda el neto)", "text"],
  ["periodicidad-pago", "¿Cada cuándo te pagan?", "select", [["", "Elige"], ["mensual", "Cada mes"], ["quincenal", "Cada quincena"]]],
  ["dia-pago", "Día de pago (1 a 31; el primero si es quincena)", "text"],
  ["dia-pago-2", "Segundo día de pago (sólo quincena)", "text"],
  ["inicio", "Fecha de ingreso", "date"],
];
const PRESTACIONES = [
  ["aguinaldo-dias", "Días de aguinaldo"],
  ["dias-vacaciones", "Días de vacaciones"],
  ["prima-pct", "Prima vacacional (%)"],
  ["pct-destinado-aguinaldo", "% del aguinaldo que va al préstamo"],
];
const FUENTE = { "recibo-nomina": "Un recibo de nómina", "carta-oferta": "Una carta oferta", declarado: "Lo sé de memoria" };

const CSS = `
.ing-hoja{display:grid;gap:20px}.ing-hoja p{margin:0}.ing-hoja form{margin:0;display:grid;gap:16px}
.ing-hoja label{display:flex;flex-direction:column;gap:6px;font-size:14px;color:var(--t-tinta)}
.ing-hoja input,.ing-hoja select{width:100%;min-width:0;min-height:48px;font-size:16px}
.ing-hoja .ing-par{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.ing-hoja .ing-glosa{font-size:14px;color:var(--t-suave)}
.ing-hoja a{display:inline-flex;align-items:center;min-height:44px}.ing-hoja button{margin:0;min-height:48px;width:auto}
@media (max-width:760px){.ing-hoja .ing-par{grid-template-columns:minmax(0,1fr)}}`;

const campo = ([nombre, titulo, tipo, opciones], t) => tipo === "select"
  ? `<label>${esc(titulo)}<select name="${nombre}">${opciones.map(([v, x]) => `<option value="${esc(v)}"${(t[nombre] ?? "") === v ? " selected" : ""}>${esc(x)}</option>`).join("")}</select></label>`
  : `<label>${esc(titulo)}<input name="${nombre}" type="${tipo}" value="${esc(t[nombre] ?? "")}" autocomplete="off"${tipo === "text" ? ' inputmode="decimal"' : ""}></label>`;

export function paginaIngreso(e) {
  const t = e.tecleado;
  const s = e.simulacion;
  const errores = s && !s.ok ? `<div class="pap-aviso" role="alert"><b>No se guardó.</b><ul>${s.errores.map((x) => `<li>${esc(x.glosa)}</li>`).join("")}</ul></div>` : "";
  const desde = e.desde === "inicio" ? oculto("desde", "inicio") : "";
  const ocultos = Object.entries(t).filter(([, v]) => v !== "").map(([k, v]) => oculto(k, v)).join("") + desde;
  const confirmar = s?.ok ? panel("Antes de guardar", "", `<p>Vas a guardar el ingreso de <b>${esc(s.etiqueta)}</b> con ${s.campos.length === 1 ? "este dato" : `estos ${s.campos.length} datos`}${s.fuente ? `, confirmado por ${esc(FUENTE[s.fuente].toLowerCase())}` : ", sin papel que lo confirme todavía"}.</p>`
    + `<form method="post" action="${RUTAS.registroIngresoGuardar}">${ocultos}${oculto("token", s.token)}<div><button class="k-boton is-filled" type="submit">Guardar ingreso</button></div></form>`) : "";
  const form = panel("Tu ingreso", "lo que el plan necesita para saber cuánto sobra", `<form method="post" action="${RUTAS.registroIngresoSimular}">${desde}`
    + `<label>¿De quién es este ingreso?<input name="etiqueta" value="${esc(t.etiqueta)}" autocomplete="off" required></label>`
    + `<div class="ing-par">${CAMPOS.map((c) => campo(c, t)).join("")}</div>`
    + `<details><summary>Prestaciones (opcional)</summary><div class="ing-par">${PRESTACIONES.map(([n, x]) => campo([n, x, "text"], t)).join("")}</div></details>`
    + `<label>¿Qué papel lo confirma?<select name="fuente"><option value="">Ninguno todavía</option>${FUENTES_DE_INGRESO.map((f) => `<option value="${f}"${t.fuente === f ? " selected" : ""}>${esc(FUENTE[f])}</option>`).join("")}</select></label>`
    + `<p class="ing-glosa">Lo que dejes vacío queda sin declarar: el plan no lo supone. Primero se revisa; guardar es un segundo paso.</p>`
    + `<div><button class="k-boton is-preview" type="submit">Revisar</button></div></form>`);
  return pagina({ actual: "registro", titulo: "finco · agregar ingreso", encabezado: "Agregar ingreso", ceja: "Tu registro · Del hogar", css: CSS,
    cuerpo: `<div class="ing-hoja">${errores}${confirmar}${form}<a href="${RUTAS.registro}">← Volver a tu registro</a></div>`, acuse: e.acuse ?? null, huecos: e.huecos ?? [] });
}
