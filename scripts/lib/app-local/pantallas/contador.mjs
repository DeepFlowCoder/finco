// app-local/pantallas/contador — «Paquete para tu contador» (FC-Entry 099). A PURE view: it shows the year and the person
// chosen and, in counts, what the package would carry and what would stay out. Saving happens only in the finco window
// on the Mac: its `finco-ventana:contador` link opens the save panel; a browser shows a sentence instead. There is no
// send or share control: the person hands the file over.
import { esc, panel } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina } from "./marco.mjs";

const MOTIVO = {
  "sin-libro": "Aún no hay movimientos: carga tus estados de cuenta primero.",
  "sin-categorias": "No pude leer tus categorías, así que no sé qué movimiento va en cada sección.",
  "sin-personas": "Tu hogar todavía no tiene personas declaradas. Declara quién es titular de cada cuenta y tarjeta en «Tu registro».",
  "sin-movimientos": "Aún no hay movimientos de estados de cuenta: carga tus estados de cuenta primero.",
  "anio-desconocido": "Ese año no tiene movimientos en finco. Elige uno de la lista.",
  "persona-desconocida": "Esa persona no está declarada en tu hogar. Elige una de la lista.",
  "sin-cuentas": "Ninguna cuenta ni tarjeta declara a esta persona como titular. Declara el titular en «Tu registro» y vuelve aquí.",
};

const CSS = `
.cont-hoja{display:grid;gap:20px}.cont-hoja p{margin:0}
.cont-hoja form{margin:0;display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end}
.cont-hoja label{display:flex;flex-direction:column;gap:6px;font-size:14px;color:var(--t-tinta)}
.cont-hoja select{min-width:10rem;min-height:48px;font-size:16px}
.cont-hoja button{margin:0;min-height:48px;width:auto}
.cont-hoja ul{margin:.4rem 0 0;padding-left:1.2rem}.cont-hoja li{margin:.2rem 0}
.cont-hoja .cont-glosa{font-size:14px;color:var(--t-suave)}
.cont-hoja .cont-aviso{padding:12px 16px;border:1px solid var(--t-ojo);border-radius:10px;background:var(--t-ojo-suave);color:var(--t-tinta)}
.cont-hoja .cont-guardar{display:grid;gap:10px;justify-items:start}
.cont-hoja a{display:inline-flex;align-items:center;min-height:44px}
html:not([data-ventana]) .cont-ventana{display:none}html[data-ventana] .cont-navegador{display:none}`;

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const opciones = (lista, elegido) => lista.map((x) => `<option value="${esc(x)}"${x === elegido ? " selected" : ""}>${esc(x)}</option>`).join("");

function lleva(c) {
  const r = c.resumen;
  const secciones = r.totales.map((t) => `<li>${esc(t.seccion)}: ${esc(plural(t.n, "movimiento", "movimientos"))}</li>`).join("");
  const f = r.fuera;
  const fuera = [
    `${plural(f.sinCategoria, "movimiento sin categoría", "movimientos sin categoría")} y ${plural(f.efectivo, "retiro", "retiros")} de efectivo de sus cuentas`,
    `${plural(f.sinTitular.cuentas, "cuenta sin titular declarado", "cuentas sin titular declarado")}${f.sinTitular.movimientos ? ` (${plural(f.sinTitular.movimientos, "movimiento", "movimientos")} de estas secciones)` : ""}`,
    `${plural(f.deLosDos.cuentas, "cuenta de los dos", "cuentas de los dos")}${f.deLosDos.movimientos ? ` (${plural(f.deLosDos.movimientos, "movimiento", "movimientos")} de estas secciones)` : ""}`,
  ];
  return panel("Lo que lleva", `${c.anio} · ${c.persona}`,
    `<p>${esc(plural(r.movimientos, "movimiento", "movimientos"))} de ${esc(plural(r.cuentas, "cuenta o tarjeta", "cuentas y tarjetas"))} cuyo titular declarado es ${esc(c.persona)}.</p><ul>${secciones}</ul>`
    + `<p class="cont-glosa">Queda fuera, y el LEEME lo cuenta: ${esc(fuera.join("; "))}.</p>`);
}

function guardar(c) {
  const enlace = `finco-ventana:contador?a=${encodeURIComponent(c.anio)}&p=${encodeURIComponent(c.persona)}`;
  return panel("Guardarlo", "en la carpeta que elijas", `<div class="cont-guardar">`
    + `<p>finco no envía el paquete: lo guardas en tu Mac y se lo das a tu contador por el medio que elijas.</p>`
    + `<a class="k-boton is-filled cont-ventana" href="${esc(enlace)}">Guardar finco-contador-${esc(c.anio)}.zip</a>`
    + `<p class="cont-navegador cont-glosa">Para guardarlo, abre esta página en la ventana de finco en tu Mac.</p></div>`);
}

export function paginaContador(e) {
  const c = e.contador;
  const elegir = c.personas.length && c.anios.length ? panel("Elige", "", `<form method="get" action="${RUTAS.registroContador}">`
    + `<label>Año<select name="anio" required>${c.anio === null ? '<option value="">Elige</option>' : ""}${opciones(c.anios, c.anio)}</select></label>`
    + `<label>Persona<select name="persona" required>${c.persona === null ? '<option value="">Elige</option>' : ""}${opciones(c.personas, c.persona)}</select></label>`
    + `<div><button class="k-boton is-preview" type="submit">Ver qué lleva</button></div></form>`) : "";
  const aviso = c.motivo ? `<div class="cont-aviso" role="status">${esc(MOTIVO[c.motivo])}</div>` : "";
  const resumen = c.resumen && c.resumen.cuentas ? lleva(c) : "";
  return pagina({ actual: "registro", titulo: "finco · paquete para tu contador", encabezado: "Paquete para tu contador", ceja: "Tu registro · Tus datos", css: CSS,
    volver: { href: `${RUTAS.registro}#tus-datos`, texto: "Volver a Tu registro" },
    cuerpo: `<div class="cont-hoja"><p>Un .zip con dos archivos para tu contador. <b>LEEME.html</b> dice qué meses de cada cuenta están cargados, los totales por sección y qué constancias pedir. <b>movimientos.csv</b> trae los movimientos del año en salud, educación, seguros, intereses, nómina e impuestos, de las cuentas y tarjetas cuyo titular declarado es la persona que elijas.</p>`
      + `<p class="cont-glosa">No lleva RFC, CURP, domicilio, números completos de cuenta, tarjeta o CLABE, números de póliza ni los PDF de tus estados de cuenta. Va en claro, sin contraseña.</p>`
      + `${aviso}${elegir}${resumen}${c.motivo === null ? guardar(c) : ""}</div>`,
    acuse: e.acuse ?? null, huecos: e.huecos ?? [] });
}
