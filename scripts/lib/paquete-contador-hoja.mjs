// paquete-contador-hoja — LEEME.html of the accountant's package (FC-Entry 100). PURE: it draws what
// `paquete-contador.mjs` selected and counted. One self-contained page: no script, no link, no font or picture from
// anywhere, so it opens the same on any computer and prints whole. Its coverage strip is the household's shared one
// (`bannerCobertura`), and its month grid uses the same glyphs and words: a month without a statement is a gap,
// drawn as one and spelled out, never a zero.
import { bannerCobertura, CSS_COBERTURA, GLOSA_ESTADO, SIMBOLO_ESTADO } from "./cobertura-declarada.mjs";
import { TOKENS_DE_COLOR } from "./pagina-local.mjs";
import { pesos } from "./pesos.mjs";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const INICIALES = ["E", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const NOMBRES_DE_MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** «marzo», «marzo y abril», «marzo, abril y mayo». */
export function listaDeMeses(celdas) {
  const n = celdas.map((c) => NOMBRES_DE_MES[Number(c.mes) - 1]);
  return n.length <= 1 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} y ${n[n.length - 1]}`;
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function filaDeCobertura(c) {
  if (c.sinMapa) {
    const porque = c.ciega ? "finco no pudo leer qué estados de cuenta hay de esta cuenta" : "finco no tiene estados de cuenta de esta cuenta en su carpeta";
    return `<div class="fila"><div class="cuenta">${esc(c.etiqueta)}</div>
  <p class="nota">${porque}: no se puede decir qué meses tiene. No es un cero.</p></div>`;
  }
  const celdas = c.celdas.map((m, i) => {
    const titulo = m.estado ? `${NOMBRES_DE_MES[i]} · ${GLOSA_ESTADO[m.estado]}` : `${NOMBRES_DE_MES[i]} · antes o después de los estados de esta cuenta`;
    return `<span class="mes"><span class="ini">${INICIALES[i]}</span><span class="cob-mes e-${m.estado ?? "nada"}" title="${esc(titulo)}">${m.estado ? SIMBOLO_ESTADO[m.estado] : ""}</span></span>`;
  }).join("");
  const faltan = c.celdas.filter((m) => m.estado === "falta");
  const enDisco = c.celdas.filter((m) => m.estado === "en-disco");
  const dichos = [
    faltan.length ? `falta ${listaDeMeses(faltan)}: no es cero` : "",
    enDisco.length ? `${listaDeMeses(enDisco)}: en el disco, sin cargar; sus movimientos no están adentro` : "",
  ].filter(Boolean);
  return `<div class="fila"><div class="cuenta">${esc(c.etiqueta)} <span class="conteo">${c.cargados} de ${c.cargados + c.enDisco + c.faltan} meses cargados</span></div>
  <div class="meses">${celdas}</div>${dichos.length ? `<p class="nota">${esc(dichos.join(" · "))}</p>` : ""}</div>`;
}

function seccionDeCobertura(cob) {
  const leyenda = Object.keys(SIMBOLO_ESTADO).map((e) => `${SIMBOLO_ESTADO[e]} ${GLOSA_ESTADO[e]}`).join(" · ");
  const filas = cob.cuentas.length
    ? cob.cuentas.map(filaDeCobertura).join("\n")
    : `<p class="nota">No hay cuentas de esta persona con titular declarado: no hay meses que mostrar.</p>`;
  return `<section>
<h2>Cobertura: estados cargados por mes</h2>
${bannerCobertura(cob.decl, { titulo: "Sobre cuánto habla este paquete", detalle: false })}
<div class="cob rejilla">
<p class="cob-leyenda">${esc(leyenda)} · vacío: antes del primer estado de la cuenta o después del último mes exigible</p>
${filas}
</div>
</section>`;
}

function seccionDeTotales(totales, cob) {
  const filas = totales.map((t) => `<tr><td>${esc(t.seccion)}</td><td class="n">${t.n}</td><td class="n">${t.n ? esc(pesos(t.centavos)) : "—"}</td></tr>`).join("\n");
  const incompleta = cob.decl.nivel !== "completa";
  return `<section>
<h2>Totales por sección</h2>
<table><thead><tr><th>Sección</th><th class="n">Movimientos</th><th class="n">Total</th></tr></thead>
<tbody>
${filas}
</tbody></table>
<p class="nota">Cada total es la suma de su sección en <b>movimientos.csv</b>: negativo es lo que salió de la cuenta, positivo lo que entró.${incompleta ? " <b>Sólo suman los meses cargados:</b> un mes que falta no es un mes en cero." : ""}</p>
<p class="nota">La nómina es lo que llegó a la cuenta, ya sin retenciones: no es el sueldo bruto. Los intereses son nominales, como los pagó el banco; el interés real lo dice la constancia.</p>
</section>`;
}

function seccionDeConstancias(constancias) {
  return `<section>
<h2>Constancias que pedir</h2>
<ul>
${constancias.map((c) => `<li>${esc(c)}</li>`).join("\n")}
</ul>
</section>`;
}

function seccionDeFuera(fuera) {
  const lineas = [
    `${plural(fuera.sinCategoria, "movimiento sin categoría", "movimientos sin categoría")} · ${plural(fuera.efectivo, "retiro de efectivo", "retiros de efectivo")}. Están en tus cuentas, pero finco no sabe a qué sección van, o fueron retiros de efectivo: un gasto pagado en efectivo no es deducible.`,
    `${plural(fuera.sinTitular.cuentas, "cuenta sin titular declarado", "cuentas sin titular declarado")}${fuera.sinTitular.movimientos ? `, con ${plural(fuera.sinTitular.movimientos, "movimiento", "movimientos")} de estas secciones` : ""}. finco no adivina de quién es una cuenta: declara su titular en «Tu registro» y vuelve a armar el paquete.`,
    `${plural(fuera.deLosDos.cuentas, "cuenta de los dos", "cuentas de los dos")}${fuera.deLosDos.movimientos ? `, con ${plural(fuera.deLosDos.movimientos, "movimiento", "movimientos")} de estas secciones` : ""}. Una cuenta compartida no entra en el paquete de una sola persona: si alguno de sus movimientos es tuyo, díselo a tu contador.`,
    "Los gastos que anotaste a mano y los movimientos que todavía no llegan en un estado de cuenta tampoco entran: el paquete sólo lleva lo que imprimió el banco.",
    "Donativos y aportaciones voluntarias al retiro: finco no tiene una categoría para ellos, así que no aparecen aquí. Si hiciste alguno, pide su constancia.",
  ];
  return `<section>
<h2>Quedó fuera, contado</h2>
<ul>
${lineas.map((l) => `<li>${esc(l)}</li>`).join("\n")}
</ul>
</section>`;
}

// The sheet is printed and read as paper, so it declares only the light half of each shared token pair.
const TINTAS_DE_LA_HOJA = ["t-sup", "t-tinta", "t-suave", "t-linea", "t-linea-fuerte"];

const CSS_HOJA = `
:root{color-scheme:light;${TINTAS_DE_LA_HOJA.map((n) => `--${n}:${TOKENS_DE_COLOR[n][0]}`).join(";")}}
*{box-sizing:border-box}
body{margin:0 auto;max-width:46rem;padding:1.6rem 1.2rem 2.4rem;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Helvetica Neue",Helvetica,Arial,sans-serif;color:var(--t-tinta);background:var(--t-sup)}
h1{font-size:1.5rem;line-height:1.25;margin:0 0 .25rem}
.sub{margin:0 0 1rem;color:var(--t-suave)}
h2{font-size:.78rem;letter-spacing:.07em;text-transform:uppercase;margin:1.6rem 0 .5rem;color:var(--t-tinta)}
p,li{max-width:42rem}
ul{padding-left:1.2rem;margin:.3rem 0}
li{margin:.25rem 0}
.nota{font-size:.85rem;color:var(--t-suave);margin:.35rem 0}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:.3rem .4rem;border-bottom:1px solid var(--t-linea)}
th{font-size:.8rem;color:var(--t-suave);font-weight:600}
.n{text-align:right;white-space:nowrap}
.rejilla{border:0;background:transparent;padding:0;margin:.4rem 0 0}
.rejilla .fila{margin:.7rem 0;break-inside:avoid}
.rejilla .cuenta{font-weight:600;font-size:.9rem;word-break:break-word}
.rejilla .conteo{font-weight:400;font-size:.8rem;color:var(--t-suave)}
.rejilla .meses{display:flex;flex-wrap:wrap;gap:4px;margin-top:3px}
.rejilla .mes{display:inline-flex;flex-direction:column;align-items:center;gap:1px}
.rejilla .ini{font:600 10px/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--t-suave)}
.cob .cob-mes.e-nada{border:1px dotted var(--t-linea-fuerte);background:transparent}
section{break-inside:auto}
h2{break-after:avoid}
@media print{body{max-width:none;padding:0;font-size:11pt}.cob,.cob-mes{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
@page{margin:16mm}
`;

/**
 * LEEME.html, whole, as text.
 * @param {object} p
 * @param {string} p.anio
 * @param {string} p.persona  the name as declared in the household
 * @param {string} p.armadoEl  the local day it was built, as words («22 de diciembre de 2026»)
 * @param {{decl:object, cuentas:Array<object>}} p.cobertura  from `coberturaDelAnio`
 * @param {Array<object>} p.totales  from `totalesPorSeccion`
 * @param {Array<string>} p.constancias  from `constanciasQuePedir`
 * @param {object} p.fuera  from `seleccionar`
 * @param {number} p.nMovimientos
 */
export function leemeDelPaquete({ anio, persona, armadoEl, cobertura, totales, constancias, fuera, nMovimientos }) {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Paquete para tu contador · ${esc(anio)}</title>
<style>${CSS_COBERTURA}${CSS_HOJA}</style>
</head>
<body>
<h1>Paquete para tu contador · ${esc(anio)}</h1>
<p class="sub">${esc(persona)} · lo armó finco el ${esc(armadoEl)} · no es un cálculo de impuestos</p>
<p>Este paquete trae, en <b>movimientos.csv</b>, ${plural(nMovimientos, "movimiento", "movimientos")} de ${esc(anio)} de las cuentas y tarjetas cuyo titular declarado es ${esc(persona)}, en seis secciones: salud, educación, seguros, intereses recibidos, nómina neta depositada e impuestos pagados. La sección y la categoría las decidió la categorización de finco.</p>
<p>finco no guarda facturas (CFDI): marca candidatos. La columna <b>¿factura?</b> va vacía para que tú y tu contador anoten cuál tiene factura y cuál es deducible.</p>
${seccionDeCobertura(cobertura)}
${seccionDeTotales(totales, cobertura)}
${seccionDeConstancias(constancias)}
${seccionDeFuera(fuera)}
<section>
<h2>Lo que no va adentro</h2>
<p class="nota">El paquete no lleva RFC, CURP, domicilio, números completos de cuenta, tarjeta o CLABE, números de póliza ni los PDF de los estados de cuenta. Un número largo en la descripción de un movimiento sólo conserva sus últimos cuatro dígitos. finco no envía este paquete: lo entregas tú, por el medio que elijas.</p>
</section>
</body>
</html>
`;
}
