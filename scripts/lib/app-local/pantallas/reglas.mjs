// app-local/pantallas/reglas — P5, las REGLAS LOCALES del capitán. Vista PURA.
//
// Es la terminal de `sh ops/categorias.sh ver | regla | quitar` en una pantalla (SPEC-app-local§11,
// PR 3; recibo 0335):
//   · VER: cada regla con su número, su texto (tal como lo imprime el banco: es la pantalla del
//     capitán, y por eso esta página, como todas, no se vuelca), su categoría, su lado, sus carpetas,
//     cuántos importes lleva (cuántos, no cuáles) y cuántos movimientos captura HOY.
//   · CREAR: el texto, la categoría, el lado, las carpetas, los importes opcionales y una nota. Tocar
//     «simular» no guarda: dice cuántos movimientos capturaría, a qué categoría se los quita y cuántos
//     por mes (una renta captura ~uno por mes: verlo es la confirmación). El botón de guardar aparece
//     con la simulación y lleva su TOKEN.
//   · QUITAR: por número, con un segundo botón que confirma (y su token).
//
// La categoría arranca SIN elegir y el lado sin marcar: el sistema no sugiere. Nada se calcula acá.
//
// LA CARA (recibo 0369): la cabeza y los paneles del kit en «la mesa» —tus reglas y la regla nueva a
// la izquierda; «Antes de guardar» a la derecha, que por debajo de 900 px va primero—. Cuentas propias
// y tu nombre se declaran por comando: esa nota vive al final de «Tu registro», aquí sólo se apunta.

import { esc, panel } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { nombreDeOrigen } from "../../nombres-del-hogar.mjs";
import { fechaConAnio, mesLargo } from "../../fecha-palabras.mjs";
import { pagina, bloqueHueco, oculto, categoria, carpeta, nombreDeCategoria, selectorDeCarpetas, carpetasOcultas, erroresDelJuez, CSS_CATEGORIZAR } from "./marco.mjs";

const LADOS = [["cargo", "cargos (lo que sale)"], ["abono", "abonos (lo que entra)"], ["ambos", "los dos"]];
const nombreDeLado = (l) => LADOS.find(([k]) => k === l)?.[1] ?? l;

const carpetasDe = (insts) => insts.map((i) => `<code title="${esc(i)}">${esc(carpeta(i))}</code>`).join(" · ");

function botonQuitar(e, r) {
  const q = e.quitar;
  if (q?.ok && q.n === r.n) {
    return `<div class="sim">Quitar la regla #${r.n}: sus movimientos vuelven a lo que digan tus otras reglas y la ${esc(nombreDeOrigen({ origen: "taxonomia" }))}; las de abajo suben un número.</div>
<form method="post" action="${RUTAS.reglasQuitarGuardar}">${oculto("n", String(r.n))}${oculto("token", q.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">Sí, quitar la regla #${r.n}</button></div>
</form>`;
  }
  return `<form method="post" action="${RUTAS.reglasQuitarSimular}">${oculto("n", String(r.n))}
<div class="botones"><button class="otra" type="submit">Quitar #${r.n}…</button></div>
</form>`;
}

function listaDeReglas(e) {
  const negado = e.quitar && !e.quitar.ok ? e.quitar.huecos.map(bloqueHueco).join("\n") : "";
  if (!e.reglas.length) {
    return panel("Tus reglas", "", `${negado}<div class="vacio"><b>Todavía no tienes reglas propias.</b><span>Crea una abajo: la renta, el mantenimiento, un comercio que el banco imprime siempre igual.</span></div>`);
  }
  const items = e.reglas.map((r) => `<li>
<div><b>#${r.n}</b> → ${categoria(r.categoria)} · ${esc(nombreDeLado(r.lado))} · ${carpetasDe(r.instituciones)}${r.importes ? ` · ${r.importes} importe(s)` : ""} · captura hoy <b>${r.capturas == null ? "—" : r.capturas}</b>${r.capturas === 0 ? " ⚠ no captura nada" : ""}
<br><span class="cat-nota">texto: «${esc(r.texto)}»${r.nota ? ` · nota: ${esc(r.nota)}` : ""}${r.declarada_en ? ` · declarada el ${esc(fechaConAnio(r.declarada_en))}` : ""}</span></div>
${botonQuitar(e, r)}
</li>`).join("\n");
  return panel("Tus reglas", "el orden decide: gana la de número más bajo", `${negado}
<ul class="colas reglas">
${items}
</ul>`);
}

const valor = (t, k) => esc(t?.[k] ?? "");

function formularioDeRegla(e) {
  const t = e.tecleado;
  const opciones = e.categorias.map((c) => `<option value="${esc(c)}" title="${esc(c)}"${t?.categoria === c ? " selected" : ""}>${esc(nombreDeCategoria(c))}</option>`).join("");
  const lados = LADOS.map(([k, nombre]) => `<label class="marcar"><input type="radio" name="lado" value="${k}"${t?.lado === k ? " checked" : ""}> ${esc(nombre)}</label>`).join("\n");
  return panel("Regla nueva", "simular no guarda nada", `<form method="post" action="${RUTAS.reglasSimular}">
<div class="campos">
<label>Texto, tal como lo imprime el banco<input name="texto" autocomplete="off" value="${valor(t, "texto")}"></label>
<label>Categoría<select name="categoria" aria-label="categoría"><option value="">— elige —</option>${opciones}</select></label>
</div>
<fieldset class="carpetas"><legend>¿cargos o abonos?</legend>
${lados}
</fieldset>
${selectorDeCarpetas(e.carpetas, t)}
<details><summary>Más: importes y nota</summary>
<div class="campos">
<label>Importes en pesos, uno por renglón (sólo si la regla es para ESOS importes)<textarea name="importes" autocomplete="off">${valor(t, "importes")}</textarea></label>
<label>Nota (sin cifras)<input name="nota" autocomplete="off" value="${valor(t, "nota")}"></label>
</div>
</details>
<div class="botones"><button class="k-boton is-preview" type="submit">Simular la regla</button></div>
</form>
<p class="cat-nota">Recompone tu libro con la regla, detrás de las que ya tienes, antes de escribir nada.</p>`);
}

/** Lo tecleado, oculto, para que GUARDAR vuelva a simular exactamente lo mismo. */
function entradaOculta(t) {
  // Los importes viajan separados por «;»: un campo oculto no garantiza conservar los saltos de línea.
  const importes = t.importes.split(/\r?\n|;/).map((x) => x.trim()).filter(Boolean).join(";");
  return ["texto", "categoria", "lado", "nota"].filter((k) => t[k] !== "").map((k) => oculto(k, t[k])).join("")
    + (importes ? oculto("importes", importes) : "") + carpetasOcultas(t);
}

function panelDeRegla(e) {
  const s = e.simulacion;
  if (!s) return panel("Antes de guardar", "", `<div class="vacio"><b>Simula una regla.</b><span>Aquí verás cuántos movimientos capturaría, a qué categoría se los quita y cuántos por mes, antes de escribir nada.</span></div>`);
  if (!s.ok) {
    return panel("Antes de guardar", "no entra", `${s.huecos.map(bloqueHueco).join("\n")}${erroresDelJuez(s.errores)}<p class="cat-nota">No se escribió nada.</p>`);
  }
  const m = s.medida;
  const medida = m
    ? `${m.sin_movimiento.length ? `<div class="marca-hueco"><span class="clase">⚠ sin movimientos</span> — estas carpetas no tienen un solo movimiento en tu libro: ${carpetasDe(m.sin_movimiento)}. ¿Están bien elegidas?</div>` : ""}
<div class="sim">capturaría <b>${m.capturadas}</b> movimiento(s)${m.roba.length ? `; hoy están en: ${m.roba.map((x) => `${categoria(x.categoria)} (${x.n})`).join(" · ")}` : ""}</div>
${m.por_mes.length ? `<p class="cat-nota">Por mes: ${m.por_mes.map((x) => `${esc(mesLargo(x.mes))}: <b>${x.n}</b>`).join(" · ")}</p>` : ""}
${m.capturadas === 0 ? `<div class="marca-hueco"><span class="clase">⚠ no captura nada</span> — revisa el texto (tal como lo imprime el banco), el lado, las carpetas o los importes.</div>` : ""}`
    : `<p class="cat-nota">Sin libro no se pudo simular.</p>`;
  return panel("Antes de guardar", "simulado", `<p>Regla <b>#${s.numero}</b> → ${categoria(s.entrada.categoria)} · ${esc(nombreDeLado(s.entrada.lado))}</p>
${medida}
<form method="post" action="${RUTAS.reglasGuardar}">${entradaOculta(s.entrada)}${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">Guardar la regla</button></div>
</form>
<p class="cat-nota">El botón está atado a esta regla y a tu libro de ahora: si cambian, se niega y no escribe nada.</p>`);
}

export function paginaReglas(e) {
  const otras = `<p class="cat-nota">La vivienda por total mensual es otra regla, con su propia pantalla: <a class="k-action" href="${RUTAS.vivienda}">${e.vivienda.declarada ? "Ver la de vivienda →" : "Declarar la de vivienda →"}</a></p>
<p class="cat-nota">Tus cuentas propias y tu nombre se declaran en el <a href="${RUTAS.registro}#mantenimiento">final de Tu registro</a>.</p>`;
  const cuerpo = `<div class="cat-hoja">
<div class="grid con-sim"><div class="cat-col">${listaDeReglas(e)}
${formularioDeRegla(e)}
${otras}</div><div class="cat-col derecha">${panelDeRegla(e)}</div></div>
<p class="cat-nota">Lo que guardas aquí queda en tus reglas; llega al tablero cuando lo apliques al libro: <a class="k-action" href="${RUTAS.aplicar}">Aplicar al libro →</a></p>
</div>`;
  return pagina({
    titulo: "finco · reglas",
    encabezado: "Tus reglas",
    ceja: "Categorizar",
    actual: "categorizar", volver: { href: RUTAS.gasto, texto: "Volver a Tu gasto" },
    css: CSS_CATEGORIZAR,
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}
