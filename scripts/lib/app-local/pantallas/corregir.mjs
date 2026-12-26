// app-local/pantallas/corregir — P2 «Corregir un mes», vista PURA.
//
// Implements: SPEC-app-local§5 · SPEC-app-local§8 · SPEC-app-local§9 · SPEC-app-local§11 ·
// SPEC-app-local§corregir-espera.
// La vista no decide: recibe el detalle, las cinco causas cerradas, la revisión en espera y el plan
// ya juzgado. La ref se elige tocando su renglón y la causa tocando un botón; lo tecleado viaja UNA
// vez por POST y queda en la revisión del documento (I3): ningún formulario lo vuelve a llevar
// oculto, sólo la identidad y la `rev` que dibujó. La única carga de recurso de todo el modo es el PNG same-origin de `/recorte` (§6.5):
// `<img src="/recorte?…">` es la ÚNICA referencia con `src=` del repo, y la arma `srcDeRecorte`.

import { esc, franja, panel } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { fechaConAnio, mesLargo } from "../../fecha-palabras.mjs";
import { pagina, oculto, pesos, bloqueHueco, carpeta } from "./marco.mjs";

const NOMBRES_DE_CAUSA = Object.freeze({
  "fila-ausente": "fila ausente",
  "importe-mal-leido": "importe mal leído",
  "fecha-mal-leida": "fecha mal leída",
  "sin-asercion": "componente no leído",
  "direccion-mal-leida": "dirección mal leída",
});

const NOMBRES_DE_COMPONENTE = Object.freeze({
  cargos: "cargos", pagos: "pagos", saldo_anterior: "saldo anterior",
  saldo_cierre: "saldo de cierre", saldo_a_meses: "saldo a meses",
});

const NOMBRES_DE_ESTADO = Object.freeze({ "en-revision": "en revisión", pausada: "en espera" });
const NOMBRES_DE_INTENTO = Object.freeze({
  "sin-probar": "todavía sin probar", "no-cierra": "la última prueba no cerró",
  cierra: "la última prueba cerró", "rechazo-al-escribir": "se rechazó al escribir",
});
const NOMBRES_DE_CAMBIO = Object.freeze({ documento: "el archivo", lectura: "la lectura del perfil", base: "la base de lectura" });
const nombreDeBase = (b) => (b === "refuerzo" ? "refuerzo del perfil" : "producción");

/** Lo que TODO formulario del documento lleva: identidad y la `rev` de la revisión que se dibujó (0 = ninguna). */
function identidad(d) {
  return [
    oculto("institucion", d.institucion), oculto("periodo", d.periodo), oculto("sha", d.sha),
    oculto("base", d.base), oculto("rev", String(d.rev ?? 0)),
  ].join("");
}

/** La consulta de `/recorte`: identidad del documento del plan + `ref` (+ la banda entera). */
function srcDeRecorte(d, ref, { pagina: entera = false } = {}) {
  const q = new URLSearchParams({
    institucion: d.institucion, periodo: d.periodo, sha: d.sha, ref, base: d.base,
    ...(entera ? { banda: "pagina" } : {}),
  });
  return `${RUTAS.recorte}?${q}`;
}

const imagen = (d, ref, opciones = {}) =>
  `<img src="${esc(srcDeRecorte(d, ref, opciones))}" loading="lazy" alt="${opciones.pagina ? "Página" : "Renglón"}: ${esc(etiquetaDeRef(ref))}, en el PDF">`;

/**
 * El papel al lado de la fila (§8). En capa de texto el recorte sale junto a la fila; en un
 * documento de imagen se pide con «ver en el PDF» (un `<details>`: la imagen perezosa no se pide
 * hasta abrirlo). Una fila sin PASO DE RENGLÓN (§9) lo DICE: su recorte es la página entera.
 */
function papel(d, ref) {
  const sinPaso = d.sin_paso.includes(ref)
    ? `<p class="meta">⊘ sin paso de renglón: esa página tiene una sola fila leída, así que se ve la página entera.</p>` : "";
  const renglon = `<div class="cor-papel">${imagen(d, ref)}</div>`;
  const entera = `<details class="cor-entera"><summary>ver la página entera</summary><div class="cor-papel">${imagen(d, ref, { pagina: true })}</div></details>`;
  if (d.ocr) return `<details class="cor-ver"><summary>ver en el PDF</summary>${renglon}${sinPaso}${entera}</details>`;
  return `${renglon}${sinPaso}${entera}`;
}

/** La consulta de «Retomar»: sólo filtros (emisor, mes, base); ninguna cifra viaja en la dirección. */
const hrefDeRetomar = (x) => `${RUTAS.corregir}?${new URLSearchParams({ institucion: x.institucion, periodo: x.periodo, base: x.base })}`;

/** Un botón que descarta UNA revisión por su sha y la `rev` vista (no lee el documento ni toca el libro). */
function formDescartar(x, { filtros = null, texto = "descartar la revisión" } = {}) {
  const f = filtros ? [oculto("institucion", filtros.institucion), oculto("periodo", filtros.periodo), oculto("base", filtros.base)].join("") : "";
  return `<form method="post" action="${RUTAS.corregirDescartar}">${oculto("sha", x.sha)}${oculto("rev", String(x.rev))}${f}<div class="botones"><button class="otra" type="submit">${esc(texto)}</button></div></form>`;
}

/**
 * «En espera» (I3): una revisión por documento, retomable después de cerrar la app. Dice estado,
 * última prueba y CUÁNTAS correcciones guarda —jamás sus valores—; retomar vuelve a probarla.
 */
function listaDeEsperas(esperas) {
  if (esperas == null) return "";
  if (!esperas.length) return franja("cor-esperas", "En espera", "nada pendiente de retomar", `<div class="vacio">No dejaste ninguna lectura a medias. Cuando un mes no cuadre, lo que corrijas queda aquí aunque cierres la app.</div>`);
  const fila = (x) => `<li class="cor-espera"><div><b>${esc(carpeta(x.carpeta))} · ${esc(mesLargo(x.periodo))}</b>
<p class="meta">${esc(NOMBRES_DE_ESTADO[x.estado])} · ${x.n_correcciones} corrección(es) guardada(s) · ${esc(NOMBRES_DE_INTENTO[x.intento])} · base ${esc(nombreDeBase(x.base))}</p></div>
<div class="cor-espera-acciones"><a class="k-volver" href="${esc(hrefDeRetomar(x))}">Retomar lectura</a>${formDescartar(x)}</div></li>`;
  return franja("cor-esperas", "En espera", "lo que dejaste a medias, por documento", panel("", "", `<ul class="cor-esperas">${esperas.map(fila).join("\n")}</ul>
<p class="meta">Dejar en espera guarda el punto donde te quedaste. No borra el archivo, no incorpora nada y el mes sigue contando como faltante.</p>`));
}

function listaDeMarcados(marcados) {
  if (!marcados?.length) return "";
  const monto = (c) => `${c < 0 ? "−" : "+"}$${Math.floor(Math.abs(c) / 100).toLocaleString("en-US")}.${String(Math.abs(c) % 100).padStart(2, "0")}`;
  const fila = (x) => `<li class="cor-espera"><div><b>${esc(carpeta(x.institucion))} · ${esc(mesLargo(x.periodo))}</b>
<p class="meta">sin cuadrar, por tu decisión · diferencia ${esc(monto(x.diferencia_centavos))} · ${x.csv_intentado ? "el CSV del banco no lo resolvió" : "sin CSV"} · «${esc(x.motivo)}»</p></div></li>`;
  return franja("cor-esperas", "Cargados sin cuadrar", "meses que entraron por tu decisión", panel("", "", `<ul class="cor-esperas">${marcados.map(fila).join("\n")}</ul>
<p class="meta">No afirman ningún saldo ni cuentan como cuadre exacto. Para retirar uno, desde la terminal de tu Mac: <code>node scripts/retirar-estado.mjs --institucion … --periodo … --motivo "…" --confirmar</code>.</p>`));
}

function selectorDeDocumento(e) {
  const d = e.filtros ?? {};
  return `${listaDeEsperas(e.esperas)}${listaDeMarcados(e.marcados)}<section class="caja"><h2>¿Qué mes no entró?</h2>
<p class="meta">Si llegaste desde «Tus estados de cuenta», estos dos datos ya vienen puestos. Sólo son filtros: ninguna cifra viaja en la dirección.</p>
<form method="get" action="${RUTAS.corregir}">
<div class="campos">
<label>emisor <input name="institucion" value="${esc(d.institucion ?? "")}" required></label>
<label>periodo <input name="periodo" value="${esc(d.periodo ?? "")}" placeholder="AAAA-MM" pattern="[0-9]{4}-(0[1-9]|1[0-2])" required></label>
<label>base de lectura <select name="base"><option value="produccion"${d.base === "refuerzo" ? "" : " selected"}>producción</option><option value="refuerzo"${d.base === "refuerzo" ? " selected" : ""}>refuerzo del perfil</option></select></label>
</div>
<div class="botones"><button type="submit">ver el mes</button></div>
</form></section>`;
}

function estadoDelMes(d) {
  const c = d.detalle.cuadre;
  const l = d.detalle.lados;
  const cuadre = c?.ok === true ? "cuadre exacto" : `no cuadra${c?.direccion ? ` · ${c.direccion}` : ""}`;
  const lados = l?.ok === true ? "cargos y pagos cierran" : `composición abierta${l?.cargos ? ` · cargos ${l.cargos}` : ""}${l?.pagos ? ` · pagos ${l.pagos}` : ""}`;
  return `<div class="sim"><b>${esc(cuadre)}</b> · ${esc(lados)} · base ${d.base === "refuerzo" ? "refuerzo del perfil" : "producción"}</div>`;
}

function fila(d, f, correcciones, seleccionada) {
  const importe = Number.isInteger(f.monto_centavos) ? pesos(f.monto_centavos) : `<span class="cor-falta">⚠ importe no legible</span>`;
  const fecha = f.fecha ? esc(fechaConAnio(f.fecha)) : `<span class="cor-falta">⚠ fecha no legible</span>`;
  const clase = seleccionada === f.ref ? " cor-elegida" : "";
  const perdida = f.perdida ? ` <span class="clase">⚠ perdida</span>` : "";
  return `<li class="cor-fila${clase}" id="fila-${esc(f.ref)}">
<div class="cor-dato">
<form method="post" action="${RUTAS.corregirElegir}">${identidad(d)}<button class="otra cor-ref" type="submit" name="ref" value="${esc(f.ref)}">${esc(etiquetaDeFila(f.ref))}</button></form>
<span class="cor-fecha">${fecha}</span><span class="cor-desc">${esc(f.descripcion || "sin descripción leída")}${perdida}</span><span class="cor-monto">${importe}</span>
</div>
<div>${papel(d, f.ref)}</div>
</li>`;
}

function detalle(d, correcciones, seleccionada) {
  const filas = [...d.detalle.filas, ...d.detalle.perdidas];
  const omitidas = d.detalle.omitidas.length
    ? `<details><summary>renglones omitidos (${d.detalle.omitidas.length})</summary><ul>${d.detalle.omitidas.map((o) => `<li><span class="clase">⚠ ${esc(o.motivo)}</span></li>`).join("")}</ul></details>` : "";
  return `<section class="caja"><h2>Detalle leído · ${filas.length} renglones</h2>
${filas.length ? `<ol class="cor-filas">${filas.map((f) => fila(d, f, correcciones, seleccionada)).join("\n")}</ol>` : `<div class="vacio">⊘ La lectura no produjo renglones para elegir.</div>`}
${omitidas}</section>`;
}

/**
 * La causa es un BOTÓN, una por cada una de las cinco (`MODOS_DE_FALLO`): queda registrada en el
 * aprendizaje cuando el conjunto se escribe. «fila ausente» no necesita renglón (el renglón NO
 * está en el detalle); las otras cuatro corrigen el renglón que tocaste.
 */
function botonesDeCausa(d, correcciones, ref) {
  const ausente = `<button type="submit" name="modo" value="fila-ausente">${NOMBRES_DE_CAUSA["fila-ausente"]}</button>`;
  const conRef = ref
    ? d.causas.filter((c) => c !== "fila-ausente").map((c) => `<button type="submit" name="modo" value="${esc(c)}">${esc(NOMBRES_DE_CAUSA[c] ?? c)}</button>`).join("")
    : "";
  const pie = ref ? `<p>Fila elegida: <b>${esc(etiquetaDeRef(ref))}</b>. ¿Qué leyó mal?</p>` : `<p class="meta">Toca «Corregir línea…» en un renglón para corregirlo (la referencia nunca se teclea). Si falta un renglón entero, «fila ausente».</p>`;
  return `<section class="caja"><h2>Corregir contra el papel</h2>${pie}
<form method="post" action="${RUTAS.corregirCausa}">${identidad(d)}${ref ? oculto("ref", ref) : ""}
<div class="menu cor-causas">${ausente}${conRef}</div>
</form>${ref ? papel(d, ref) : ""}</section>`;
}

function camposDeCausa(d, correcciones, ref, modo) {
  if (!modo) return "";
  let campos = "";
  if (modo === "fila-ausente") campos = `<label>fecha impresa <input name="fecha" placeholder="AAAA-MM-DD" required autofocus></label>
<label>descripción impresa <input name="descripcion" required></label>
<label>importe sin signo <input name="importe" inputmode="decimal" required></label>
<label>dirección <select name="direccion"><option value="cargo">cargo · salió</option><option value="abono">abono · entró</option></select></label>`;
  else if (modo === "importe-mal-leido") campos = `<label>importe impreso, sin signo <input name="importe" inputmode="decimal" required autofocus></label>`;
  else if (modo === "fecha-mal-leida") campos = `<label>fecha impresa <input name="fecha" placeholder="AAAA-MM-DD" required autofocus></label>`;
  else if (modo === "sin-asercion") campos = `<label>componente <select name="campo">${d.componentes.map((c) => `<option value="${esc(c)}">${esc(NOMBRES_DE_COMPONENTE[c] ?? c)}</option>`).join("")}</select></label>
<label>valor impreso, sin signo <input name="valor" inputmode="decimal" required autofocus></label>`;
  else campos = `<p class="sim">Se invertirá la dirección de <b>${esc(etiquetaDeRef(ref))}</b> (cargo ↔ abono). No hay cifra ni fecha que teclear.</p>`;
  const conRef = modo !== "fila-ausente" && modo !== "sin-asercion";
  return `<section class="caja"><h2>${esc(NOMBRES_DE_CAUSA[modo] ?? modo)}${conRef ? ` · ${esc(etiquetaDeRef(ref))}` : ""}</h2>
<form method="post" action="${RUTAS.corregirSimular}">${identidad(d)}${conRef ? oculto("ref", ref) : ""}${oculto("modo", modo)}
<div class="campos">${campos}</div>
<div class="botones"><button class="k-boton is-preview" type="submit">+ agregar y simular el conjunto</button></div>
</form></section>`;
}

function listaDeCorrecciones(d, correcciones) {
  if (!correcciones.length) return `<div class="vacio">Todavía no agregaste correcciones. El conjunto entero se juzga todo o nada.</div>`;
  return `<ol>${correcciones.map((c) => `<li><b>${esc(NOMBRES_DE_CAUSA[c.modo] ?? c.modo)}</b>${c.ref ? ` · ${esc(etiquetaDeRef(c.ref))}` : ""}</li>`).join("")}</ol>
${d.rev ? formDescartar({ sha: d.sha, rev: d.rev }, { filtros: d, texto: "descartar la revisión y empezar de nuevo" }) : ""}`;
}

const sino = (x) => (x ? "sí" : "no");
function veredictos(a) {
  const lados = a.lados && a.lados.ok !== true
    ? `<li><span>dónde no cierra</span><b>${esc([a.lados.cargos ? `cargos ${a.lados.cargos}` : null, a.lados.pagos ? `pagos ${a.lados.pagos}` : null].filter(Boolean).join(" · ") || "—")}</b></li>` : "";
  return `<ul class="colas"><li><span>aserción posible</span><b>${sino(a.asercion_posible)}</b></li><li><span>cuadre exacto</span><b>${sino(a.cuadre_exacto)}</b></li><li><span>cargos y pagos cierran</span><b>${sino(a.composicion_cierra)}</b></li>${lados}</ul>`;
}

function simulacionManual(d, correcciones, s) {
  const lista = listaDeCorrecciones(d, correcciones);
  if (!s) return `<section class="caja"><h2>Simulación del conjunto</h2>${lista}</section>`;
  if (!s.ok) return `<section class="caja"><h2>Simulación del conjunto · todavía no cierra</h2>${lista}${s.diagnostico ? veredictos(s.diagnostico) : ""}${s.huecos.map(bloqueHueco).join("\n")}<p class="meta">Nada se escribió. Agrega otra corrección (todo o nada) o vacía el conjunto.</p></section>`;
  return `<section class="caja"><h2>Simulación del conjunto · todo o nada</h2>${lista}${veredictos(s.acuse)}
<form method="post" action="${RUTAS.corregirGuardar}">${identidad(d)}${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">✓ escribir ingesta + aserción + aprendizaje</button></div>
</form><p class="meta">un solo acto y una sola transacción. Si el documento, el libro o la revisión cambian antes, se niega (409) y la revisión sigue en espera.</p></section>`;
}

function automatico(d, auto) {
  if (!auto) return `<section class="caja"><h2>Intento automático</h2><p class="meta">segundo lector + cadena de saldo + reconstrucción; no cambia ningún guard.</p>
<form method="post" action="${RUTAS.corregirAutoSimular}">${identidad(d)}<div class="botones"><button class="otra" type="submit">que lo intente la máquina</button></div></form></section>`;
  if (!auto.ok) return `<section class="caja"><h2>Intento automático</h2>${auto.huecos.map(bloqueHueco).join("\n")}</section>`;
  return `<section class="caja"><h2>Intento automático listo para confirmar</h2><p class="sim">La máquina volvió a leer el documento. El CLI decidirá sobre esos mismos bytes si entra exacto.</p>
<form method="post" action="${RUTAS.corregirAutoGuardar}">${identidad(d)}${oculto("token", auto.token)}<div class="botones"><button class="k-boton is-filled" type="submit">intentar e ingresar si cierra exacto</button></div></form></section>`;
}

function csvDelBanco(d, csv) {
  const intro = `<h2>Resolver con el CSV del banco</h2><p class="meta">Pega el CSV que el banco publica del mismo mes. finco compara cada fila con lo que leyó y corrige un importe sólo si el mes cuadra exacto contra los totales impresos; si no, dice por qué y no escribe nada.</p>`;
  if (!csv) return `<section class="caja">${intro}
<form method="post" action="${RUTAS.corregirCsvSimular}">${identidad(d)}<label>Contenido del CSV<textarea name="csv" required autocomplete="off" spellcheck="false"></textarea></label><div class="botones"><button class="otra" type="submit">comparar con el CSV</button></div></form></section>`;
  if (!csv.ok) return `<section class="caja">${intro}${csv.huecos.map(bloqueHueco).join("\n")}</section>`;
  return `<section class="caja"><h2>El CSV del banco cierra el mes</h2><p class="sim">Con los importes del CSV el mes cuadra exacto contra los totales impresos. Se ingiere con las filas corregidas marcadas en la huella; el saldo del mes no se afirma.</p>
<form method="post" action="${RUTAS.corregirCsvGuardar}">${identidad(d)}${oculto("token", csv.token)}<textarea name="csv" hidden>${esc(csv.csv)}</textarea><div class="botones"><button class="k-boton is-filled" type="submit">corregir con el CSV e ingresar</button></div></form></section>`;
}

// FINC-322 — la última salida: cargarlo con la diferencia a la vista y la razón de la persona. Nunca como exacto.
function cargarSinCuadrar(d, v) {
  const intro = `<h2>Cargarlo sin cuadrar</h2><p class="meta">Si ni la lectura ni el CSV del banco hacen cuadrar el mes, puedes decidir cargarlo igual. Entra marcado «sin cuadrar, por tu decisión»: con las filas como se leyeron, sin afirmar ningún saldo y sin contarlo como cuadre exacto. Se puede retirar.</p>`;
  if (!v) return `<section class="caja">${intro}
<form method="post" action="${RUTAS.corregirSinCuadrarSimular}">${identidad(d)}<label>Tu razón (al menos 10 caracteres)<input type="text" name="motivo" required minlength="10" autocomplete="off"></label><label>CSV del banco que probaste (opcional; queda anotado que se intentó)<textarea name="csv" autocomplete="off" spellcheck="false"></textarea></label><div class="botones"><button class="otra" type="submit">ver la diferencia</button></div></form></section>`;
  if (!v.ok) return `<section class="caja">${intro}${v.huecos.map(bloqueHueco).join("\n")}</section>`;
  const c = Math.abs(v.diferencia);
  const monto = `${v.diferencia < 0 ? "−" : "+"}$${Math.floor(c / 100).toLocaleString("en-US")}.${String(c % 100).padStart(2, "0")}`;
  return `<section class="caja"><h2>Cargarlo con esta diferencia: ${esc(monto)}</h2><p class="sim">Las filas suman ${esc(monto)} respecto del total que el estado imprime. Tu razón: «${esc(v.motivo)}». Si confirmas, entra marcado sin cuadrar y queda en tu historial.</p>
<form method="post" action="${RUTAS.corregirSinCuadrarGuardar}">${identidad(d)}${oculto("token", v.token)}<input type="hidden" name="motivo" value="${esc(v.motivo)}">${v.csv ? `<textarea name="csv" hidden>${esc(v.csv)}</textarea>` : ""}<div class="botones"><button class="k-boton is-filled" type="submit">cargarlo sin cuadrar, por mi decisión</button></div></form></section>`;
}

/** `p2:3` → «línea 3 de la página 2»; any other shape comes back as is (never blank). */
function etiquetaDeRef(ref) {
  const m = /^p(\d+):(\d+)$/.exec(String(ref ?? ""));
  return m ? `línea ${m[2]} de la página ${m[1]}` : String(ref ?? "");
}
const etiquetaDeFila = (ref) => `Corregir ${etiquetaDeRef(ref)}`;

// From 900 px the crop takes most of each row, so the line's button (its label names line and page) gets the whole
// data column, with the amount, the date and the description under it; beside the amount it wrapped to four lines,
// and a date beside the amount ran into its minus sign.
const CSS_CORREGIR = `
.cor-filas{list-style:none;margin:0;padding:0}.cor-fila{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;padding:14px 0;border-top:1px solid var(--linea)}.cor-fila:first-child{border-top:0}.cor-fila>*{min-width:0}.cor-fila.cor-elegida{outline:2px solid var(--acento);outline-offset:4px;border-radius:8px}.cor-dato{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"ref monto" "fecha fecha" "desc desc";gap:8px;align-items:center;min-width:0}.cor-dato form{grid-area:ref}.cor-monto{grid-area:monto}.cor-fecha{grid-area:fecha}.cor-desc{grid-area:desc}.cor-dato form{margin:0}.cor-ref{min-height:44px;margin:0;width:auto;padding:8px 10px}.cor-fecha,.cor-monto{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}.cor-desc{overflow-wrap:anywhere}.cor-falta{color:var(--t-ojo-texto);font-weight:700}.cor-papel{overflow-x:auto;border:1px solid var(--linea);border-radius:8px;background:#fff}.cor-papel img{display:block;max-width:none;min-width:100%;height:auto}.cor-entera summary,.cor-ver summary{min-height:44px;display:flex;align-items:center;cursor:pointer}.cor-causas{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}.cor-esperas{list-style:none;margin:0;padding:0}.cor-espera{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 16px;align-items:center;padding:12px 0;border-top:1px solid var(--linea)}.cor-espera:first-child{border-top:0}.cor-espera>*{min-width:0}.cor-espera p{margin:2px 0 0}.cor-espera-acciones{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.cor-espera-acciones form{margin:0}@media (max-width:620px){.cor-espera{grid-template-columns:minmax(0,1fr)}}@media (min-width:900px){.cor-fila{grid-template-columns:minmax(0,1fr) minmax(360px,1fr)}.cor-dato{grid-template-columns:minmax(0,1fr);grid-template-areas:"ref" "monto" "fecha" "desc"}}
`.trim();

/**
 * Lo que la pantalla sabe de la revisión de ESTE documento: guardada y vigente (con su avance), o
 * atada a otra lectura/base, o de OTRO archivo del mismo mes. Las dos últimas no se aplican: se
 * nombran y se ofrecen descartar.
 */
function avisoDeRevision(d, r, otras) {
  const partes = [];
  if (r?.vigente) {
    const libro = r.libro_cambio ? " El libro cambió desde la última prueba: el conjunto se volvió a probar ahora." : "";
    partes.push(`<div class="sim"><b>${esc(NOMBRES_DE_ESTADO[r.estado])}</b> · ${r.causas.length} corrección(es) guardada(s) · ${esc(NOMBRES_DE_INTENTO[r.intento])}.${esc(libro)}</div>`);
  } else if (r) {
    partes.push(`${`<div class="marca-hueco" data-hueco="revision-de-otra-lectura"><span class="clase">⊘ revisión de otra lectura</span> — cambió ${esc(r.cambios.map((c) => NOMBRES_DE_CAMBIO[c]).join(" y "))} (la guardada es de base ${esc(nombreDeBase(r.base))}): sus ${r.causas.length} corrección(es) nombran renglones de aquella lectura y no se aplican.</div>`}${formDescartar({ sha: d.sha, rev: r.rev }, { filtros: d })}`);
  }
  for (const o of otras ?? []) {
    partes.push(`<div class="marca-hueco" data-hueco="documento-cambio"><span class="clase">⊘ el PDF cambió</span> — hay una revisión de otro archivo de este mes con ${o.n_correcciones} corrección(es); no se aplica a éste.</div>${formDescartar(o, { filtros: d, texto: "descartar la revisión del otro archivo" })}`);
  }
  return partes.join("\n");
}

function dejarEnEspera(d) {
  return `<form method="post" action="${RUTAS.corregirPausar}">${identidad(d)}<div class="botones"><button class="otra" type="submit">Dejar en espera y seguir</button></div></form>`;
}

export function paginaCorregir(e) {
  if (!e.documento) return pagina({
    titulo: "finco · corregir", encabezado: "Corregir un mes", ceja: "Tus documentos", actual: "registro", volver: { href: RUTAS.registro, texto: "Volver a Tu registro" },
    cuerpo: selectorDeDocumento(e), acuse: e.acuse ?? null, huecos: e.huecos ?? [], css: CSS_CORREGIR,
  });
  const d = { ...e.documento, causas: e.causas, componentes: e.componentes, rev: e.revision?.rev ?? 0 };
  const cuerpo = `<section class="caja"><h2>${esc(carpeta(d.carpeta))} · ${esc(mesLargo(d.periodo))}</h2>${estadoDelMes(d)}${avisoDeRevision(d, e.revision, e.otras)}<p class="meta">sha atado al plan · ${d.ocr ? "documento de imagen" : "capa de texto"} · el PNG no se guarda · lo que corrijas queda guardado aunque cierres la app</p>${e.revision && !e.revision.vigente ? "" : dejarEnEspera(d)}</section>
${automatico(d, e.auto)}
${csvDelBanco(d, e.csv)}
${cargarSinCuadrar(d, e.sinCuadrar)}
<div class="grid"><div>${detalle(d, e.correcciones, e.ref)}</div><div>${botonesDeCausa(d, e.correcciones, e.ref)}${camposDeCausa(d, e.correcciones, e.ref, e.modo)}${simulacionManual(d, e.correcciones, e.simulacion)}</div></div>`;
  return pagina({
    titulo: "finco · corregir", encabezado: "Corregir un mes", ceja: "Tus documentos", actual: "registro", volver: { href: RUTAS.registro, texto: "Volver a Tu registro" },
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [], css: CSS_CORREGIR,
  });
}
