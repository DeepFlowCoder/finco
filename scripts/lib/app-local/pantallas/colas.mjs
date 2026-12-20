// app-local/pantallas/colas — P1, las COLAS de a una fila. Vista PURA. (La vivienda y su mes AMBIGUO
// viven en `vivienda.mjs` desde el PR 3, recibo 0335.)
//
// Son la MISMA pantalla con otro filtro y otra forma de respuesta (SPEC-app-local§11):
//   · REVISAR (sueltas · liquidación · finiquito): una categoría por fila, elegida de la lista de
//     la taxonomía (la misma de la terminal, sin preselección: «— sin cambio —» es el default).
//   · MARCAR (boda): sí/no hacia UNA categoría, con la ventana de meses y un texto que ACOTA la cola
//     y no se guarda en ningún lado. La ventana y el texto viajan por POST, no en la URL: el texto
//     puede ser a quién le transferiste, y el historial del navegador se sincroniza.
//
// Cada respuesta es un OVERRIDE por `linea_hash` (la identidad de la fila, jamás su número en la
// lista). Simular no escribe; el botón de guardar aparece con la simulación y lleva su TOKEN.
//
// LA CARA es la del mockup aprobado (2026-11-18, recibo 0369): «la mesa» —las filas como LISTA con
// el selector DEBAJO de cada descripción (a 360 px nada se recorre de lado) | «Antes de guardar», que
// siempre está, fijo desde 900 px y primero por debajo de eso— en paneles del kit.

import { esc, panel, plural } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, listaDeFilas, bloqueHueco, oculto, categoria, filtro, nombreDeCategoria, CSS_CATEGORIZAR } from "./marco.mjs";

const TITULOS = {
  pendientes: "Gastos sin categoría",
  sueltas: "Transferencias sueltas",
  liquidacion: "Tu liquidación",
  finiquito: "Tu finiquito",
  boda: "Gastos de tu boda",
};

/** «1 movimiento» · «3 movimientos». */
const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/** Los campos que reconstruyen la cola en el servidor (el nombre y, en MARCAR, su ventana). */
function camposDeCola(e) {
  const f = e.filtros ?? {};
  return [
    oculto("c", e.cola),
    f.desde ? oculto("desde", f.desde) : "",
    f.hasta ? oculto("hasta", f.hasta) : "",
    f.texto ? oculto("texto", f.texto) : "",
  ].join("");
}

function selector(e, f) {
  const opciones = e.cats.map((c) => `<option value="${esc(c)}" title="${esc(c)}"${f.respuesta === c ? " selected" : ""}>${esc(nombreDeCategoria(c))}</option>`).join("");
  return `<label class="m-campo">Corregir a<select name="r.${esc(f.linea_hash)}" aria-label="categoría"><option value="">— sin cambio —</option>${opciones}</select></label>`;
}

function casilla(e, f) {
  return `<label class="marcar"><input type="checkbox" name="s.${esc(f.linea_hash)}" value="1"${f.respuesta ? " checked" : ""}> es ${categoria(e.destino)}</label>`;
}

function ventanaDeBoda(e) {
  const f = e.filtros ?? {};
  return panel("Acotar la cola", "el texto acota y no se guarda en ningún lado", `<form method="post" action="${RUTAS.cola}">${oculto("c", e.cola)}
<div class="ventana">
<label>Desde <input type="month" name="desde" value="${esc(f.desde ?? "")}"></label>
<label>Hasta <input type="month" name="hasta" value="${esc(f.hasta ?? "")}"></label>
<label>Texto <input type="text" name="texto" value="${esc(f.texto ?? "")}" autocomplete="off"></label>
</div>
<div class="botones"><button class="otra" type="submit">Acotar</button></div>
</form>`);
}

const APLICAR = `<p class="cat-nota">Las correcciones quedan en tu archivo de correcciones; llegan al tablero cuando las aplicas al libro: <a class="k-action" href="${RUTAS.aplicar}">Aplicar al libro →</a></p>`;

/** «Antes de guardar»: vacío, negado, o el efecto con su ÚNICO botón de guardar. */
function antesDeGuardar(e) {
  const s = e.simulacion;
  const marcar = e.modo === "marcar";
  if (!s) {
    return panel("Antes de guardar", "", `<div class="vacio"><b>${marcar ? "Marca alguna fila." : "Elige una categoría en alguna fila."}</b><span>Aquí verás qué cambia en cada categoría antes de escribir nada.</span></div>
${APLICAR}`);
  }
  if (!s.ok) return panel("Antes de guardar", "", `${s.huecos.map(bloqueHueco).join("\n")}<p class="cat-nota">No se escribió nada.</p>`);
  const efecto = s.efecto.length
    ? `<p class="cat-nota">Tu libro recompuesto cambiaría:</p><ul class="cat-cambios">${s.efecto.map((x) => `<li><span>${categoria(x.de)} → ${categoria(x.a)}</span><b>${x.n}</b></li>`).join("")}</ul>`
    : `<p class="cat-nota">Tu libro recompuesto no cambiaría ninguna categoría (otra capa decide esas filas, o ya estaban así).</p>`;
  const rechazadas = s.rechazadas.length
    ? s.rechazadas.map((r) => bloqueHueco({ clase: "respuesta-rechazada", glosa: r.glosa, detalle: r.errores.join(", ") })).join("\n")
    : "";
  const guardar = s.aceptadas > 0
    ? `<form method="post" action="${RUTAS.colaGuardar}">${camposDeCola(e)}${s.respuestas.map((r) => oculto(marcar ? `s.${r.linea_hash}` : `r.${r.linea_hash}`, marcar ? "1" : r.categoria)).join("")}${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">Guardar ${cuantos(s.aceptadas, "corrección", "correcciones")}</button></div>
</form>
<p class="cat-nota">El botón está atado a estas respuestas y a tu libro de ahora: si cambian, se niega y no escribe nada.</p>`
    : `<p class="cat-nota">Ninguna respuesta entra: no hay nada que guardar.</p>`;
  return panel("Antes de guardar", "simulado", `<div class="sim"><b>${s.aceptadas}</b> ${s.aceptadas === 1 ? "respuesta se guardaría" : "respuestas se guardarían"} como corrección a mano (una por fila)${s.rechazadas.length ? ` · <b>${s.rechazadas.length}</b> ${s.rechazadas.length === 1 ? "rechazada" : "rechazadas"}` : ""}</div>
${efecto}
${rechazadas}
${guardar}
${APLICAR}`);
}

export function paginaCola(e) {
  const marcar = e.modo === "marcar";
  const pregunta = e.filas.length
    ? panel(`${cuantos(e.filas.length, "movimiento", "movimientos")} por revisar`, `las de mayor peso primero · ${marcar ? `marca las que son ${nombreDeCategoria(e.destino)}` : "elige sólo las que quieras corregir"}`, `<form method="post" action="${RUTAS.colaSimular}">${camposDeCola(e)}
<p class="cat-nota">${e.filas.length} de ${e.total} ${plural(e.total, "fila", "filas")} de «${filtro(e.objetivo)}». Las que no toques quedan como están.</p>
${listaDeFilas(e.filas, { extra: (f) => (marcar ? casilla(e, f) : selector(e, f)) })}
<div class="botones"><button class="k-boton is-preview" type="submit">Simular estas respuestas</button></div>
</form>`)
    : panel("Nada por revisar", "", `<div class="vacio"><b>No hay filas de «${filtro(e.objetivo)}» en esta cola${marcar ? " (en esa ventana)" : ""}.</b></div>`);
  const aviso = e.cola === "pendientes" ? `<p class="cat-nota">Cargos de cuentas y tarjetas, de todos los periodos cargados. La actividad provisional espera su estado de cuenta. Si no sabes si fue gasto o un traspaso, déjalo sin cambio: no se oculta del historial.</p><p class="cat-nota"><a class="k-action" href="${RUTAS.gasto}">Volver a Tu gasto →</a>. Al guardar, Tu gasto lee la categoría actual; aplicar al libro actualiza otras consultas.</p>` : "";
  // LA MESA: la lista a la izquierda y «Antes de guardar» a la derecha, fijo desde 900 px; por
  // debajo, una columna con el efecto PRIMERO (`.con-sim`), que es donde se vuelve a mirar tras simular.
  const cuerpo = `<div class="cat-hoja">
${aviso}
${marcar ? ventanaDeBoda(e) : ""}
<div class="grid con-sim"><div class="cat-col">${pregunta}</div><div class="cat-col derecha fija">${antesDeGuardar(e)}</div></div>
</div>`;
  return pagina({
    titulo: `finco · ${e.cola}`,
    encabezado: TITULOS[e.cola] ?? e.cola,
    ceja: "Categorizar · de a una",
    actual: "categorizar",
    volver: e.cola === "pendientes" ? { href: RUTAS.gasto, texto: "Volver a Tu gasto" } : { href: RUTAS.grupos, texto: "Volver a Categorizar por grupos" },
    css: CSS_CATEGORIZAR,
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}
