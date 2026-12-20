// app-local/pantallas/vivienda — P3, la VIVIENDA por total mensual y el mes AMBIGUO. Vista PURA.
//
// Es la terminal de `sh ops/categorias.sh vivienda` y de `… marcar` en una pantalla (SPEC-app-local
// §11, PR 3; recibo 0335):
//   · LA REGLA: la que hay (con su total: es la pantalla del capitán, D2) y el formulario para
//     declararla o reemplazarla. El total y la tolerancia viajan en el CUERPO del POST, jamás en la
//     URL ni en argv. «Simular» no guarda: el ledger se recompone con la regla y se dibuja mes por
//     mes qué resuelve, qué queda AMBIGUO, qué cambia de categoría y cómo responde el MISMO total a
//     otras tolerancias. El botón de guardar aparece con la simulación y lleva su TOKEN.
//   · QUITARLA: también se simula antes (un botón que pide confirmar con su token).
//   · UN MES AMBIGUO: sólo las transferencias que forman una combinación válida, con fecha · HORA ·
//     importe · descripción; se elige una y se simula el mes. Se guarda sólo si queda RESUELTO.
//
// LA CARA (recibo 0369): la cabeza y los paneles del kit en «la mesa» —la regla, los meses y el
// formulario a la izquierda; «Antes de guardar» a la derecha, que por debajo de 900 px va primero—.
//
// Nada de esto se calcula acá: viene en el estado.

import { esc, panel } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { nombreDeOrigen } from "../../nombres-del-hogar.mjs";
import { fechaConAnio, mesLargo } from "../../fecha-palabras.mjs";
import { pagina, listaDeFilas, bloqueHueco, oculto, categoria, pesos, carpeta, selectorDeCarpetas, carpetasOcultas, erroresDelJuez, CSS_CATEGORIZAR } from "./marco.mjs";

/** La regla en una línea: el total, la tolerancia, los retiros y las carpetas. */
function lineaDeRegla(r) {
  const carpetas = r.instituciones.map((i) => `<code title="${esc(i)}">${esc(carpeta(i))}</code>`).join(" · ");
  return `total al mes <b>${pesos(r.total_centavos)}</b> ± ${pesos(r.tolerancia_centavos)} · ${r.min_retiros} a ${r.max_retiros} retiros + 1 transferencia · ${carpetas}`;
}

function cajaDeLaRegla(e) {
  const r = e.regla;
  if (!r) {
    return panel("La regla del total mensual", "", `<div class="vacio"><b>Todavía no hay una regla de vivienda por total mensual.</b><span>Declárala abajo: el total que pagas al mes (retiros + una transferencia) y en qué carpetas buscarlo.</span></div>`);
  }
  const q = e.quitar;
  let quitar = `<form method="post" action="${RUTAS.viviendaQuitarSimular}">
<div class="botones"><button class="otra" type="submit">Quitar la regla…</button></div>
</form>`;
  if (q && !q.ok) quitar = `${q.huecos.map(bloqueHueco).join("\n")}`;
  if (q?.ok) {
    quitar = `<div class="sim">Quitarla deja la vivienda como antes de declararla: deciden tus reglas por importe y la ${esc(nombreDeOrigen({ origen: "taxonomia" }))}.</div>
<form method="post" action="${RUTAS.viviendaQuitarGuardar}">${oculto("token", q.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">Sí, quitar la regla</button></div>
</form>`;
  }
  return panel("La regla del total mensual", "la que hay", `<p>${lineaDeRegla(r)}</p>
<p class="cat-nota">Retiro: «${esc(r.texto_retiro)}» · transferencia: «${esc(r.texto_transferencia)}»${r.nota ? ` · nota: ${esc(r.nota)}` : ""}${r.declarada_en ? ` · declarada el ${esc(fechaConAnio(r.declarada_en))}` : ""}</p>
${quitar}`);
}

const valor = (t, k) => esc(t?.[k] ?? "");

function formularioDeDeclarar(e) {
  const t = e.tecleado;
  return panel(e.regla ? "Reemplazar la regla" : "Declarar la regla", "simular no guarda nada", `<form method="post" action="${RUTAS.viviendaDeclararSimular}">
<div class="campos">
<label>Total al mes (pesos)<input name="total" inputmode="decimal" autocomplete="off" value="${valor(t, "total")}"></label>
<label>Tolerancia (pesos; vacía = la de siempre)<input name="tolerancia" inputmode="decimal" autocomplete="off" value="${valor(t, "tolerancia")}"></label>
</div>
${selectorDeCarpetas(e.carpetas, t)}
<details><summary>Más: retiros y textos</summary>
<div class="campos">
<label>Retiros, mínimo (vacío = el de siempre)<input name="min_retiros" inputmode="numeric" value="${valor(t, "min_retiros")}"></label>
<label>Retiros, máximo (vacío = el de siempre)<input name="max_retiros" inputmode="numeric" value="${valor(t, "max_retiros")}"></label>
<label>Texto del retiro (vacío = el de siempre)<input name="texto_retiro" autocomplete="off" value="${valor(t, "texto_retiro")}"></label>
<label>Texto de la transferencia (vacío = el de siempre)<input name="texto_transferencia" autocomplete="off" value="${valor(t, "texto_transferencia")}"></label>
<label>Nota (sin cifras)<input name="nota" autocomplete="off" value="${valor(t, "nota")}"></label>
</div>
</details>
<div class="botones"><button class="k-boton is-preview" type="submit">Simular la regla</button></div>
</form>
<p class="cat-nota">Recompone tu libro con la regla y te dice qué cambiaría, antes de escribir nada.</p>`);
}

/** Lo tecleado, oculto, para que GUARDAR vuelva a simular exactamente lo mismo. */
function entradaOculta(t) {
  return ["total", "tolerancia", "min_retiros", "max_retiros", "texto_retiro", "texto_transferencia", "nota"]
    .filter((k) => t[k] !== "").map((k) => oculto(k, t[k])).join("") + carpetasOcultas(t);
}

function panelDeDeclarar(e) {
  const s = e.declarar;
  if (!s) {
    return panel("Antes de guardar", "", `<div class="vacio"><b>Simula la regla.</b><span>Aquí verás, mes por mes, qué resuelve, qué queda ambiguo y qué cambia de categoría, antes de escribir nada.</span></div>`);
  }
  if (!s.ok) {
    return panel("Antes de guardar", "no entra", `${s.huecos.map(bloqueHueco).join("\n")}${erroresDelJuez(s.errores)}<p class="cat-nota">No se escribió nada.</p>`);
  }
  const m = s.medida;
  const medida = m
    ? `${m.sin_movimiento.length ? `<div class="marca-hueco"><span class="clase">⚠ sin movimientos</span> — estas carpetas no tienen un solo movimiento en tu libro: ${m.sin_movimiento.map((i) => `<code title="${esc(i)}">${esc(carpeta(i))}</code>`).join(" · ")}. ¿Están bien elegidas?</div>` : ""}
${m.lineas.length ? `<ul class="cat-cambios">${m.lineas.map((l) => `<li><span>${esc(l)}</span></li>`).join("\n")}</ul>` : `<div class="vacio"><b>Ningún mes tiene un retiro ni una transferencia candidata.</b><span>Revisa las carpetas o los textos.</span></div>`}
<div class="sim"><b>${m.resueltos}</b> mes(es) resuelto(s) · <b>${m.ambiguos}</b> ambiguo(s) · <b>${m.sinCombinacion}</b> sin combinación → ${m.aVivienda} movimiento(s) a vivienda, ${m.aEfectivo} retiro(s) a efectivo</div>
<p class="cat-nota">Respecto de hoy cambiarían: ${m.cambios.length ? m.cambios.map((x) => `${categoria(x.de)} → ${categoria(x.a)}: <b>${x.n}</b>`).join(" · ") : "nada"}</p>
<p class="cat-nota">Probado con el MISMO total y otra tolerancia (resueltos / ambiguos / sin combinación): ${m.sensibilidad.map((x) => `± ${pesos(x.tolerancia_centavos)} → ${x.resueltos} / ${x.ambiguos} / ${x.sinCombinacion}`).join(" · ")}</p>
${m.ambiguos ? `<p class="cat-nota">Un mes ambiguo se resuelve después, eligiendo cuál transferencia es la de vivienda.</p>` : ""}`
    : `<p class="cat-nota">Sin libro no se pudo simular.</p>`;
  return panel("Antes de guardar", "simulado", `<p>${s.reemplaza ? "<b>Reemplaza</b> la regla que hay: " : ""}${lineaDeRegla(s.declaracion)}</p>
${medida}
<form method="post" action="${RUTAS.viviendaDeclararGuardar}">${entradaOculta(s.entrada)}${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">Guardar la regla</button></div>
</form>
<p class="cat-nota">El botón está atado a esta regla y a tu libro de ahora: si cambian, se niega y no escribe nada.</p>`);
}

function mesesAmbiguos(e) {
  if (!e.regla) return "";
  const meses = e.meses.length
    ? `<ul class="colas">${e.meses.map((m) => `<li><span>${esc(m.linea)}</span><a href="${RUTAS.vivienda}?mes=${esc(m.mes)}">Resolver →</a></li>`).join("\n")}</ul>`
    : `<div class="vacio"><b>No hay meses ambiguos de vivienda.</b></div>`;
  return panel("Meses ambiguos", "elige cuál transferencia es la de vivienda", meses);
}

function paginaDelMes(e) {
  const s = e.simulacion;
  const candidatas = e.candidatas.length
    ? `<form method="post" action="${RUTAS.viviendaSimular}">${oculto("mes", e.mes)}
${listaDeFilas(e.candidatas, { extra: (f) => `<label class="marcar"><input type="radio" name="linea_hash" value="${esc(f.linea_hash)}"${s?.linea_hash === f.linea_hash ? " checked" : ""}> ésta es la de vivienda</label>` })}
<div class="botones"><button type="submit">Simular el mes con ésta</button></div>
</form>`
    : `<div class="vacio"><b>Ninguna candidata.</b></div>`;
  let efecto = `<div class="vacio"><b>Elige una.</b><span>El mes se vuelve a simular antes de que nada se escriba.</span></div>`;
  if (s && !s.ok) efecto = `${s.huecos.map(bloqueHueco).join("\n")}<p class="cat-nota">No se escribió nada.</p>`;
  if (s?.ok) {
    efecto = `<div class="sim">${esc(s.linea)}</div>
<form method="post" action="${RUTAS.viviendaGuardar}">${oculto("mes", e.mes)}${oculto("linea_hash", s.linea_hash)}${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">Guardar: ésta es la de vivienda</button></div>
</form>`;
  }
  return mesa(panel("Transferencias candidatas", `${mesLargo(e.mes)} · las que forman una combinación válida`, candidatas), panel("Antes de guardar", s?.ok ? "simulado" : "", efecto), " fija");
}

/** LA MESA: la pregunta a la izquierda y «Antes de guardar» a la derecha (primero por debajo de 900 px). */
const mesa = (izquierda, derecha, fija = "") => `<div class="grid con-sim"><div class="cat-col">${izquierda}</div><div class="cat-col derecha${fija}">${derecha}</div></div>`;

export function paginaVivienda(e) {
  const cuerpo = e.mes == null
    ? `${mesa(`${cajaDeLaRegla(e)}
${mesesAmbiguos(e)}
${formularioDeDeclarar(e)}`, panelDeDeclarar(e))}
<p class="cat-nota">Lo que guardas aquí queda en tus reglas; llega al tablero cuando lo apliques al libro: <a class="k-action" href="${RUTAS.aplicar}">Aplicar al libro →</a></p>`
    : paginaDelMes(e);
  return pagina({
    titulo: "finco · vivienda",
    encabezado: e.mes ? `Resolver tu vivienda de ${mesLargo(e.mes)}` : "Lo que pagas de vivienda",
    ceja: "Categorizar · por total mensual",
    actual: "categorizar",
    volver: e.mes ? { href: RUTAS.vivienda, texto: "Volver a Lo que pagas de vivienda" } : { href: RUTAS.gasto, texto: "Volver a Tu gasto" },
    css: CSS_CATEGORIZAR,
    cuerpo: `<div class="cat-hoja">\n${cuerpo}\n</div>`, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}
