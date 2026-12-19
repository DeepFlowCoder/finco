// app-local/pantallas/etiquetas — LAS ETIQUETAS: beneficiario (para quién) y atribución (quién la
// hizo), manuales y ORTOGONALES a la categoría (recibo 0346). Vista PURA: no juzga nada; dibuja
// el estado del contrato y nombra sus negativas con la glosa que llega.
//
// LA FILA DICE SU CATEGORÍA y, al lado, sus dos dimensiones: la casilla `b.<hash>` marca el
// beneficiario padres y el selector `a.<hash>` la atribución (sin asignar · propia · hermano).
// Son controles independientes a propósito: contestar uno no toca el otro. «Sin asignar» es una
// OPCIÓN visible del selector, no un estado escondido: las filas sin etiqueta se quedan en la
// vista y la fila lo dice. Los filtros viajan como campos ocultos en cada formulario (la ventana
// y el límite no van en la URL), y el botón de guardar sólo existe con su simulación y su TOKEN.
//
// LA CARA (recibo 0369): la cabeza y los paneles del kit; los filtros arriba y, debajo, «la mesa»
// —las filas como LISTA con sus dos controles debajo de cada descripción | «Antes de guardar»—.

import { esc, panel, plural } from "../../pagina-local.mjs";
import { RUTAS, ATRIBUCIONES_APP } from "../contrato.mjs";
import { pagina, listaDeFilas, bloqueHueco, oculto, pesos, CSS_CATEGORIZAR } from "./marco.mjs";

const NOMBRES = { propia: "mía", hermano: "hermano" };

/** Los campos ocultos que reconstruyen la MISMA vista en el servidor (filtros, no identidades). */
function camposDeFiltros(f) {
  return [
    f.beneficiario ? oculto("beneficiario", f.beneficiario) : "",
    f.atribucion ? oculto("atribucion", f.atribucion) : "",
    f.sinEtiqueta ? oculto("sinEtiqueta", "1") : "",
    f.lado ? oculto("lado", f.lado) : "",
    f.convencion ? oculto("convencion", f.convencion) : "",
    f.institucion ? oculto("institucion", f.institucion) : "",
    f.mes ? oculto("mes", f.mes) : "",
    f.desde ? oculto("desde", f.desde) : "",
    f.hasta ? oculto("hasta", f.hasta) : "",
    f.limite != null ? oculto("limite", String(f.limite)) : "",
  ].join("");
}

function casillaBeneficiario(f) {
  const on = f.etiqueta?.beneficiario === "padres";
  return `<label class="marcar"><input type="checkbox" name="b.${esc(f.linea_hash)}" value="1"${on ? " checked" : ""}> para tus padres</label>`;
}

function selectorAtribucion(f) {
  const actual = f.etiqueta?.atribucion ?? "";
  const opciones = [`<option value=""${actual === "" ? " selected" : ""}>sin asignar</option>`]
    .concat(ATRIBUCIONES_APP.map((a) => `<option value="${esc(a)}"${actual === a ? " selected" : ""}>${NOMBRES[a] ?? esc(a)}</option>`))
    .join("");
  return `<label class="m-campo en-linea">Quién la hizo<select name="a.${esc(f.linea_hash)}" aria-label="atribución">${opciones}</select></label>`;
}

function panelDeFiltros(e) {
  const f = e.filtros ?? {};
  const sel = (nombre, valor, opciones) => `<select name="${nombre}"><option value="">cualquiera</option>${opciones.map(([v, t]) => `<option value="${esc(v)}"${valor === v ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  return panel("Filtrar la historia", "las ya categorizadas entran; las sin asignar se quedan visibles", `<form method="post" action="${RUTAS.etiquetas}">
<div class="ventana">
<label>Beneficiario ${sel("beneficiario", f.beneficiario ?? "", [["padres", "padres"]])}</label>
<label>Atribución ${sel("atribucion", f.atribucion ?? "", ATRIBUCIONES_APP.map((a) => [a, NOMBRES[a] ?? a]))}</label>
<label class="marcar"><input type="checkbox" name="sinEtiqueta" value="1"${f.sinEtiqueta ? " checked" : ""}> sólo sin asignar</label>
<label>Lado ${sel("lado", f.lado ?? "", [["cargo", "cargos"], ["abono", "abonos"]])}</label>
<label>Convención ${sel("convencion", f.convencion ?? "", [["deuda", "tarjetas/préstamos"], ["activo", "cuentas"]])}</label>
<label>Carpetas <input type="text" name="institucion" value="${esc(f.institucion ?? "")}" autocomplete="off" placeholder="amex, amex/Amex2"></label>
<label>Mes <input type="month" name="mes" value="${esc(f.mes ?? "")}"></label>
<label>Desde <input type="month" name="desde" value="${esc(f.desde ?? "")}"></label>
<label>Hasta <input type="month" name="hasta" value="${esc(f.hasta ?? "")}"></label>
<label>Límite <input type="number" name="limite" value="${esc(f.limite != null ? String(f.limite) : "30")}" min="1"></label>
</div>
<div class="botones"><button class="otra" type="submit">Ver</button></div>
</form>`);
}

function panelDeSimulacion(e) {
  const s = e.simulacion;
  if (!s) return panel("Antes de guardar", "", `<div class="vacio"><b>Contesta alguna fila.</b><span>Aquí verás cuántas etiquetas se guardarían antes de escribir nada.</span></div>`);
  if (!s.ok) return panel("Antes de guardar", "", `${(s.huecos ?? []).map(bloqueHueco).join("\n")}<p class="cat-nota">No se escribió nada.</p>`);
  const rechazadas = s.rechazadas.length
    ? s.rechazadas.map((r) => bloqueHueco({ clase: "respuesta-rechazada", glosa: "esa etiqueta no entra (ver los motivos)", detalle: r.errores.join(", ") })).join("\n")
    : "";
  // El guardar viaja con las respuestas YA JUZGADAS: `e.<hash>.b|a`, con valor vacío = «quítala».
  // Así el segundo «sí» guarda EXACTAMENTE lo que se simuló, ni una fila más.
  const campos = s.respuestas.map((r) => `${oculto(`e.${r.linea_hash}.b`, r.beneficiario ?? "")}${oculto(`e.${r.linea_hash}.a`, r.atribucion ?? "")}`).join("");
  const guardar = s.aceptadas > 0
    ? `<form method="post" action="${RUTAS.etiquetasGuardar}">${camposDeFiltros(e.filtros)}${campos}${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">Guardar ${s.aceptadas} ${s.aceptadas === 1 ? "etiqueta" : "etiquetas"}</button></div>
</form>
<p class="cat-nota">El botón está atado a estas etiquetas y a tu archivo de ahora: si cambian, se niega y no escribe nada.</p>`
    : `<p class="cat-nota">Ninguna etiqueta entra: no hay nada que guardar.</p>`;
  return panel("Antes de guardar", "simulado", `<div class="sim"><b>${s.aceptadas}</b> etiqueta(s) se guardarían${s.rechazadas.length ? ` · <b>${s.rechazadas.length}</b> rechazada(s)` : ""}</div>
${rechazadas}
${guardar}`);
}

export function paginaEtiquetas(e) {
  const f = e.filtros ?? {};
  const marcar = e.filas.length
    ? `<form method="post" action="${RUTAS.etiquetasSimular}">${camposDeFiltros(f)}
<p class="cat-nota">${e.filas.length} de ${e.total} ${plural(e.total, "fila", "filas")} en la vista, las de mayor peso primero. Contesta lo que sepas: la casilla no toca el selector ni la categoría, y «sin asignar» siempre está en el selector.</p>
${listaDeFilas(e.filas, { extra: (x) => `${casillaBeneficiario(x)}${selectorAtribucion(x)}` })}
<div class="botones"><button class="k-boton is-preview" type="submit">Simular estas etiquetas</button></div>
</form>`
    : `<div class="vacio"><b>No hay filas en esa vista.</b><span>«Sólo sin asignar» muestra las que aún no tienen etiqueta; quita los filtros para verlo todo.</span></div>`;
  const activos = [
    f.beneficiario ? `beneficiario: ${esc(f.beneficiario)}` : null,
    f.atribucion ? `atribución: ${esc(NOMBRES[f.atribucion] ?? f.atribucion)}` : null,
    f.sinEtiqueta ? "sólo sin asignar" : null,
    f.lado ? `lado: ${esc(f.lado)}` : null,
    f.convencion ? `convención: ${esc(f.convencion)}` : null,
    f.institucion ? `carpetas: ${esc(f.institucion)}` : null,
    f.mes ? `mes: ${esc(f.mes)}` : null,
    (f.desde || f.hasta) ? `ventana: ${esc(f.desde ?? "…")}–${esc(f.hasta ?? "…")}` : null,
  ].filter(Boolean).join(" · ") || "ninguno (toda la historia)";
  const lista = panel("Para quién y quién la hizo", "dos hechos aparte de la categoría", `<p class="cat-nota">Filtros: ${activos}</p>
<p class="cat-nota">La base del alcance: <b>${e.base ? pesos(e.base.peso_centavos) : "—"}</b> en ${e.base?.n ?? 0} ${plural(e.base?.n ?? 0, "fila", "filas")} — intacta: estos filtros no la tocan. · Vista: <b>${e.vista ? pesos(e.vista.peso_centavos) : "—"}</b> en ${e.vista?.n ?? 0} ${plural(e.vista?.n ?? 0, "fila", "filas")} · ${e.vista?.sin_asignar ?? 0} sin asignar en el alcance.</p>
<p class="cat-nota">La deuda de la tarjeta y la categoría de cada fila NO cambian con las etiquetas: son dos hechos aparte, y el total de la tarjeta sigue contándolas a todas.</p>
${marcar}`);
  const cuerpo = `<div class="cat-hoja">
${panelDeFiltros(e)}
<div class="grid con-sim"><div class="cat-col">${lista}</div><div class="cat-col derecha fija">${panelDeSimulacion(e)}</div></div>
</div>`;
  return pagina({
    titulo: "finco · etiquetas",
    encabezado: "Tus etiquetas",
    ceja: "Categorizar",
    actual: "categorizar", volver: { href: RUTAS.gasto, texto: "Volver a Tu gasto" },
    css: CSS_CATEGORIZAR,
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}
