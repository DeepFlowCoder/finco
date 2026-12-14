// app-local/pantallas/presupuesto — «TU PRESUPUESTO». Vista PURA (SPEC-app-local§5): no juzga,
// dibuja lo que el acto compuso con los jueces del plan. Los montos SE DIBUJAN (D2: es la pantalla
// del capitán, detrás de su cookie). Tuteo (recibo 0316); los nombres de categoría salen de
// `nombres-del-hogar` vía `categoria()` (recibo 0306), jamás escritos a mano.
//
// LOS LÍMITES (pieza 2 del plan del presupuesto): cada categoría dice «tu límite» o «finco propone»;
// sólo la que lleva límite propio lleva palabra (dentro, cerca, pasado), y sin pastilla: la única
// de la pantalla es la del total. Poner, cambiar o volver a la propuesta SIMULA primero
// (`acciones/limites.mjs`); la simulación llega en `estado.simulacion` y se dibuja ARRIBA, con el
// antes y el después y su botón de guardar atado al token. Un botón de guardar sin simulación no
// existe. El editor sale sólo donde el juez del hijo admite un límite (`admite_limite`).

import { esc, franja, panel } from "../../pagina-local.mjs";
import { RUTAS, LISTA_DE_LA_BANDEJA } from "../contrato.mjs";
import { pagina, selectorDePlan, pesos, pesosRedondos, categoria, oculto } from "./marco.mjs";
import { mesCorto, nombreDeCategoria, nombreDeCifra, nombreDeFuente } from "../../nombres-del-hogar.mjs";
import { COLOR_DE_CUBETA } from "../../graficas.mjs";
import { veredictoDeLoLibre, ventanaDeMes } from "../../tablero-hogar-pantalla.mjs";
import { palabraDeLimite } from "../../avisos-de-limite.mjs";

const PALABRA_DE_DIRECCION = Object.freeze({ encima: "arriba de su referencia", dentro: "dentro de su referencia" });
const CUBETAS = Object.freeze({ discrecional: "recortable", mixto: "mixto", necesario: "necesario", deuda: "deuda", "sin-categoria": "sin categoría" });
const colorDe = (cubeta) => COLOR_DE_CUBETA[cubeta === "discrecional" ? "recortable" : cubeta];
const capital = (s) => String(s ?? "").replace(/^./, (c) => c.toUpperCase());
const monto = (c) => c == null ? "⊘ Falta dato" : pesosRedondos(c);
// Un límite es lo que tecleaste: con centavos, se dice con centavos.
const exacto = (c) => c == null ? "⊘ Falta dato" : c % 100 ? pesos(c) : pesosRedondos(c);
const enPesos = (c) => (c / 100).toFixed(2);
/** El límite que juzgó el mes comparado: el de hoy, salvo que en ese mes rigiera otro (o ninguno). */
const juezDe = (f) => ("limite_del_mes_centavos" in f ? f.limite_del_mes_centavos : f.limite_centavos) ?? null;
const deDonde = (cuerpo) => `<details class="pr-origen"><summary>De dónde sale cada cifra</summary>${cuerpo}</details>`;
const nota = (s) => `<p class="pr-nota">${s}</p>`;
const indicador = (rotulo, cifra, glosa) => `<div class="pr-indicador"><span class="pr-rot">${esc(rotulo)}</span><span class="pr-dato">${cifra}</span><span class="pr-glosa">${glosa}</span></div>`;

/** Un bloque que todavía no se pudo componer: la glosa llega del acto, la vista no inventa. */
const aun = (b, glosas) => `<div class="pr-hueco">⊘ Todavía no. ${esc(glosas[b?.motivo] ?? b?.motivo ?? "")}</div>`;

function bloqueTope(p, glosas) {
  const t = p.tope;
  const proy = p.proyeccion;
  const pc = p.por_categoria;
  const avisos = pc.ok ? [pc.comparado.a_medio_ingerir ? `${mesCorto(pc.comparado.mes)} está a medio cargar: lo gastado se queda corto.` : "", pc.comparado.provisional ? "Incluye actividad provisional o gastos anotados." : ""].filter(Boolean).join(" ") : "";
  const estado = proy?.estado;
  const palabra = veredictoDeLoLibre(estado, proy ? ventanaDeMes(proy.mes) : "");
  const cifra = t.ok ? `<span class="pr-cifra">${pesosRedondos(t.centavos)}</span>` : aun(t, glosas);
  const nivel = p.nivel.nombre ? `lo que tu nivel ${esc(p.nivel.nombre)} (${esc(p.nivel.pct ?? "—")}%)${p.limites ? " y tus límites le dejan" : " le deja"} a lo libre` : "Sin nivel declarado";
  const ritmoDelDia = proy?.transcurridos != null && proy?.dias_mes > 0
    ? `<span class="pr-ref" style="left:${(proy.transcurridos / proy.dias_mes * 100).toFixed(2)}%"></span>` : "";
  const llevas = proy
    ? `<div class="pr-lateral"><span class="pr-rot">Llevas gastado (${esc(mesCorto(proy.mes))}):</span><span class="pr-dato">${pesosRedondos(proy.gastado_centavos)}</span>` +
      (proy.pct_tope != null ? `<span class="pr-progreso ${esc(estado ?? "")}" aria-hidden="true"><i style="width:${Math.min(100, proy.pct_tope)}%"></i>${ritmoDelDia}</span><span class="pr-glosa">${esc(proy.pct_tope)}% del tope${ritmoDelDia ? ` · la raya marca el ritmo del día ${esc(proy.transcurridos)}` : ""}</span>` : "") + `</div>`
    : `<div class="pr-hueco">⊘ Sin gasto libre observado del mes en curso.</div>`;
  const diario = t.ok && p.diario.minimo != null && p.diario.maximo != null ? `${monto(p.diario.minimo)} – ${monto(p.diario.maximo)}` : "⊘ Falta dato";
  const ritmo = proy?.proyectado_centavos != null
    ? indicador(`A este ritmo · llevas ${proy.transcurridos} de ${proy.dias_mes} días`, monto(proy.proyectado_centavos), "Proyección · sólo repite lo que va")
    : indicador("A este ritmo", "⊘ Sin proyección", "Los datos todavía no la sostienen");
  const deuda = p.a_deuda.ok ? indicador(nombreDeCifra("a-deudas-plan", { mayuscula: true }), monto(p.a_deuda.centavos), p.a_deuda.libre_en ? `libre en ${esc(mesCorto(p.a_deuda.libre_en))}` : "⊘ Sin fecha de salida") : aun(p.a_deuda, glosas);
  return `<section class="k-panel pr-respuesta" aria-labelledby="pr-tope">${avisos ? `<div class="pr-hueco">⊘ ${esc(avisos)}</div>` : ""}
<div class="pr-fila"><div class="pr-principal"><h3 id="pr-tope" class="pr-ceja">Tu tope de gasto libre este mes${t.ok ? ` <span class="pr-etq">calculado</span>` : ""}</h3>${cifra}<span class="pr-nota">${nivel}</span></div>${llevas}</div>
${palabra ? `<span class="pr-pastilla ${esc(estado)}"><i aria-hidden="true"></i>${esc(capital(palabra))}</span>` : ""}
<div class="pr-indicadores">${ritmo}${indicador("Por día, en lo libre", diario, "rango de la ventana entre pagos")}${indicador("Tope de la quincena", t.ok ? monto(p.diario.tope_quincena) : "⊘ Falta dato", "del nivel que miras")}${deuda}</div>
${deDonde(nota(`El tope del mes es el gasto libre promedio de los meses completos recortado a tu nivel${p.limites ? `, más la parte libre de lo que tus ${esc(p.limites.n)} límite(s) propio(s) mueven frente a la propuesta de finco` : ""}. Tu nivel ${esc(p.nivel.nombre ?? "sin declarar")}: ${esc(nombreDeFuente(p.nivel.fuente))}.`) + nota("El diario es el margen de la ventana entre pagos dividido entre los días que quedan, ±15%. Lo gastado viene de tu categorización viva; la actividad provisional cuenta pero no cuadra. La proyección sólo repite lo que va: no prevé quincenas ni lo que falte cargar."))}</section>`;
}

function bloqueCapacidad(p, glosas) {
  const cap = p.capacidad;
  if (!cap.ok) return panel("Lo que deja cada nivel", "libre al mes · y lo que sobra para deuda", aun(cap, glosas));
  const filas = cap.niveles.map((n) => `<li class="pr-nivel${n.nombre === p.nivel.nombre ? " pr-elegido" : ""}"><span class="pr-rot">${esc(capital(n.nombre))} · ${esc(n.nivel)}%${n.nombre === p.nivel.nombre ? " · tu nivel" : ""}</span><b>${monto(n.tope_centavos)}</b><span class="pr-num">libres al mes</span><span class="pr-num">${n.abono_centavos != null ? `${monto(n.abono_centavos)} a deuda` : "⊘ Falta dato para deuda"}</span>${n.motivo ? `<span class="pr-glosa">${esc(glosas[n.motivo] ?? n.motivo)}</span>` : ""}</li>`).join("");
  const apartados = p.apartados_centavos > 0 ? nota(`Los apartados de tus metas ya bajan el abono (${monto(p.apartados_centavos)}).`) : "";
  return panel("Lo que deja cada nivel", "libre al mes · y lo que sobra para deuda", `<ul class="pr-niveles">${filas}</ul>${nota(`Lo que sobra para deuda es después de lo necesario y de lo programado. <a class="k-action" href="${RUTAS.tablero}">Cambiar tu nivel en el tablero →</a>`)}${deDonde(nota(`Cada tarjeta conserva el tope y el abono del plan para ese nivel${p.limites ? ", con tus límites propios puestos en todos" : ""}. Si el ingreso está incompleto, el tope sí se muestra y el abono declara el hueco.`) + apartados)}`);
}

/**
 * El editor de una fila: poner o cambiar su límite y, si ya lo tiene, volver a la propuesta. Plegado;
 * se abre solo cuando el pedido que se negó era de esa categoría, con lo que tecleaste.
 */
function editor(f, sim) {
  if (!f.admite_limite) return "";
  const lim = f.limite_centavos ?? null;
  const negado = sim && !sim.ok && sim.pedido.op === "poner" && sim.pedido.categoria === f.categoria;
  const valor = negado ? sim.pedido.monto : enPesos(lim ?? f.referencia_centavos);
  const volver = lim == null ? "" : `<form method="post" action="${RUTAS.presupuestoLimitesSimular}">${oculto("op", "propuesta")}${oculto("categoria", f.categoria)}<button class="otra" type="submit">Usar la propuesta (${exacto(f.propuesta_centavos)})</button></form>`;
  return `<details class="pr-editar"${negado ? " open" : ""}><summary>${lim == null ? "Poner límite" : "Cambiar tu límite"}</summary>
<form method="post" action="${RUTAS.presupuestoLimitesSimular}">${oculto("op", "poner")}${oculto("categoria", f.categoria)}<label>Tu límite al mes, en pesos<input name="monto" inputmode="decimal" autocomplete="off" required value="${esc(valor)}"></label><div class="botones"><button type="submit">Ver qué cambia</button></div></form>${volver}</details>`;
}

/** «tu límite» o «finco propone», con la propuesta dicha cuando un límite la reemplaza. */
function rotuloDeFila(f) {
  const lim = f.limite_centavos ?? null;
  if (lim == null) return "finco propone";
  return `tu límite${juezDe(f) !== lim ? ` ${exacto(lim)}` : ""} · finco propone ${exacto(f.propuesta_centavos)}`;
}

/** Lo gastado contra lo que juzga: el límite con su palabra, o la propuesta con su dirección. */
function valorDeFila(f, { conPalabra = true } = {}) {
  const juez = juezDe(f);
  if (juez == null) return `${monto(f.gastado_centavos)} <span class="pr-de">de ${monto(f.referencia_centavos)}</span><small>${esc(PALABRA_DE_DIRECCION[f.direccion])}</small>`;
  return `${monto(f.gastado_centavos)} <span class="pr-de">de ${exacto(juez)}</span>${conPalabra ? `<small>${palabraDeLimite(f.estado, f.pct_del_limite)}</small>` : ""}`;
}

function bloquePorCategoria(pc, glosas, limites = null, sim = null) {
  if (!pc.ok) return panel("Lo gastado contra su referencia", "el tope desglosado", aun(pc, glosas));
  const c = pc.comparado;
  const filas = [...pc.libres, pc.sin_categoria];
  // Sólo geometría: todas las barras libres comparten escala. La dirección y la palabra llegan juzgadas.
  const escala = Math.max(1, ...filas.flatMap((f) => [f.gastado_centavos, f.referencia_centavos, juezDe(f) ?? 0]));
  const raya = (c, clase = "pr-ref") => `<span class="${clase}" style="left:${Math.min(99, c / escala * 100).toFixed(2)}%"></span>`;
  const fila = (f, sin = false) => {
    const juez = sin ? null : juezDe(f);
    const pista = `<i style="width:${(f.gastado_centavos / escala * 100).toFixed(2)}%;background:${colorDe(f.cubeta)}"></i>${juez == null ? raya(f.referencia_centavos) : `${raya(juez)}${raya(f.referencia_centavos, "pr-ref pr-propuesta")}`}`;
    return `<li class="pr-hbarra${sin ? " pr-sin-categoria" : ""}" data-categoria="${esc(f.categoria)}"><span class="pr-nombre"><b>${categoria(f.categoria)}</b><small>${sin ? "nunca se reparte ni lleva límite" : `${esc(CUBETAS[f.cubeta])} · ${rotuloDeFila(f)}`}</small></span><span class="pr-pista" aria-hidden="true">${pista}</span><span class="pr-valor">${valorDeFila(f)}</span>${sin ? "" : editor(f, sim)}</li>`;
  };
  const cubetas = [...new Set(filas.map((f) => f.cubeta))];
  const conLimite = pc.libres.some((f) => juezDe(f) != null);
  const leyenda = `<div class="pr-leyenda">${cubetas.map((b) => `<span><i style="background:${colorDe(b)}"></i>${esc(capital(CUBETAS[b]))}</span>`).join("")}<span><i class="pr-raya"></i>${conLimite ? "lo que rige" : "su referencia"}</span>${conLimite ? `<span><i class="pr-raya pr-propuesta"></i>la propuesta de finco</span>` : ""}</div>`;
  const proporcion = pc.sin_categoria.proporcion;
  const aviso = proporcion.difieren ? `<div class="pr-hueco">⊘ Su proporción sin categoría difiere entre el mes y la ventana: compara las referencias con cuidado.</div>` : "";
  const todas = limites ? `<form class="pr-todas" method="post" action="${RUTAS.presupuestoLimitesSimular}">${oculto("op", "todas")}<button class="otra" type="submit">Aceptar todas las propuestas</button></form>` : "";
  const queEs = limites
    ? `La referencia es la propuesta de finco: tu promedio de los últimos meses recortado a tu nivel. Tus ${esc(limites.n)} límite(s) propio(s) rigen sobre ella y ya cuentan en tu tope y en lo que va a deuda. Sólo una categoría con límite propio lleva palabra.`
    : "La referencia es la propuesta de finco: tu promedio de los últimos meses recortado a tu nivel, y suman tu tope al centavo. Mientras no pongas un límite, ninguna categoría lleva semáforo.";
  const recomienda = nota("<b>Pon de 3 a 5 límites</b>, en lo recortable donde más se te va. Un límite es mensual y rige desde este mes; finco te avisa cuando una de esas categorías va cerca (80 %) o pasada.");
  return panel("Lo gastado contra su referencia", `el tope desglosado · ${mesCorto(c.mes)}, ${c.tipo === "en-curso" ? "en curso" : "último mes cerrado"}`, `${aviso}<ul class="pr-hbarras">${pc.libres.map((f) => fila(f)).join("")}${fila(pc.sin_categoria, true)}</ul>${leyenda}${recomienda}${todas}${nota(queEs)}${deDonde(nota(`Lo sin categoría es ${esc(proporcion.mes ?? "—")}% del gasto del mes y ${esc(proporcion.ventana ?? "—")}% en la ventana. Nunca se reparte entre las demás categorías ni lleva límite: categorízalo para vigilarlo. Las cifras se muestran en pesos redondos; la comparación se conserva al centavo.`) + nota(`${c.a_medio_ingerir ? "El mes está a medio cargar. " : ""}${c.provisional ? "Incluye actividad provisional o gastos anotados. " : ""}Lo gastado por categoría es un piso.`))}`);
}

function bloqueFuera(pc, glosas, sim = null) {
  if (!pc.ok) return panel("Fuera del recorte", "necesario y deuda: siempre enteros", aun(pc, glosas));
  const rotulo = (f) => (f.admite_limite ? ` · ${rotuloDeFila(f)}` : f.cubeta === "deuda" ? " · nunca lleva límite" : "");
  const filas = pc.no_recorta.map((f) => {
    const juez = juezDe(f);
    const valor = juez == null
      ? `${monto(f.gastado_centavos)}<small class="pr-de">de ${monto(f.referencia_centavos)}</small><small>${esc(PALABRA_DE_DIRECCION[f.direccion])}</small>`
      : `${monto(f.gastado_centavos)}<small class="pr-de">de ${exacto(juez)}</small><small>${palabraDeLimite(f.estado, f.pct_del_limite)}</small>`;
    return `<li data-categoria="${esc(f.categoria)}"><span class="pr-nombre"><b>${categoria(f.categoria)}</b><small>${esc(CUBETAS[f.cubeta])}${rotulo(f)}</small></span><span class="pr-valor">${valor}</span>${editor(f, sim)}</li>`;
  }).join("");
  return panel("Fuera del recorte", "necesario y deuda: siempre enteros", filas ? `<ul class="pr-lista">${filas}</ul>${deDonde(nota("Estas categorías conservan su referencia completa: no forman parte del tope libre. El gasto observado y su referencia corresponden al mismo periodo que las barras. Lo necesario admite un límite propio; la deuda, nunca: la paga el plan."))}` : nota("Todavía no hay categorías fuera del recorte en el periodo observado."));
}

function bloqueCobertura(cob, glosas) {
  const dentro = cob.pct != null
    ? `<b class="pr-num">${esc(cob.pct)}%</b> de tus estados cargados${cob.hasta ? `, hasta ${esc(mesCorto(cob.hasta))}` : ""}`
    : esc(glosas[cob.motivo ?? "sin-raiz"] ?? cob.motivo ?? "");
  return panel("Hasta dónde llegan tus estados", "qué parte ya vive en el libro", `<div class="pr-hueco">⊘ ${dentro}.${nota("Un mes a medio cargar no es un mes barato.")}<a class="pr-enlace" href="${LISTA_DE_LA_BANDEJA}">Ir a la bandeja →</a></div>`);
}

/** El acuse de lo guardado, en «tú» (lo arma el despacho con lo que el hijo escribió). */
export function textoDeLimites(acuse) {
  const d = acuse.declaraciones;
  const desde = mesCorto(d[0].mes);
  if (acuse.op === "poner") return `✓ Tu límite de ${nombreDeCategoria(d[0].sujeto)} ahora es ${exacto(d[0].centavos)} al mes, desde ${desde}. Tu tope y lo que va a deuda ya lo usan.`;
  if (acuse.op === "propuesta") return `✓ ${nombreDeCategoria(d[0].sujeto)} vuelve a la propuesta de finco desde ${desde}.`;
  return `✓ ${d.length === 1 ? "Tu categoría con límite vuelve" : `Tus ${d.length} categorías con límite vuelven`} a la propuesta de finco desde ${desde}.`;
}

const filaSim = (nombre, a, d) => `<tr><td>${nombre}</td>${a}${d}</tr>`;
const amountCell = (cents, format, suffix = "") => cents == null ? "<td>⊘ Falta dato</td>" : `<td class="num">${format(cents)}${suffix}</td>`;
const rige = (c) => amountCell(c.rige_centavos, exacto, ` <span class="pr-glosa">· ${c.fuente === "limite" ? "tu límite" : "finco propone"}</span>`);
const cambio = (a, d) => (Number.isInteger(a) && Number.isInteger(d) && a !== d ? ` <span class="pr-de">(${d > a ? "+" : "−"}${exacto(Math.abs(d - a))})</span>` : "");

/** «Antes de guardar»: la simulación de un límite, o por qué no se hizo nada. */
function panelDeLimites(s) {
  if (!s) return "";
  if (!s.ok) {
    return `<section class="caja" data-limites="rechazo"><h2>Antes de guardar</h2>
<div class="marca-hueco" role="alert"><span class="clase">✗ No se hizo nada</span><ul>${s.errores.map((g) => `<li>${esc(g)}</li>`).join("")}</ul></div></section>`;
  }
  const d0 = s.declaraciones[0];
  const desde = esc(mesCorto(d0.mes));
  const antes0 = s.antes.categorias[0];
  const frase = s.op === "poner"
    ? `Pondrías tu límite de <b>${categoria(d0.sujeto)}</b> en ${exacto(d0.centavos)} al mes, desde ${desde}. Rige sobre la propuesta de finco (${exacto(antes0.propuesta_centavos)}).`
    : s.op === "propuesta"
      ? `<b>${categoria(d0.sujeto)}</b> volvería a la propuesta de finco (${exacto(antes0.propuesta_centavos)} al mes), desde ${desde}.`
      : `${s.declaraciones.length === 1 ? "Tu categoría con límite volvería" : `Tus ${s.declaraciones.length} categorías con límite volverían`} a la propuesta de finco, desde ${desde}.`;
  const boton = s.op === "poner" ? `Guardar mi límite de ${esc(nombreDeCategoria(d0.sujeto))}` : s.op === "propuesta" ? `Usar la propuesta en ${esc(nombreDeCategoria(d0.sujeto))}` : "Aceptar todas las propuestas";
  const a = s.antes;
  const d = s.despues;
  const categorias = a.categorias.map((c, i) => filaSim(categoria(c.categoria), rige(c), rige(d.categorias[i]))).join("\n");
  return `<section class="caja" data-limites="simulado"><h2>Antes de guardar · simulado</h2>
<p class="sim">${frase}</p>
<div class="tabla"><table><thead><tr><th></th><th class="num">antes</th><th class="num">después</th></tr></thead><tbody>
${categorias}
${filaSim("Tu tope de gasto libre", amountCell(a.tope.centavos, monto), amountCell(d.tope.centavos, monto, cambio(a.tope.centavos, d.tope.centavos)))}
${filaSim(esc(nombreDeCifra("a-deudas-plan", { mayuscula: true })), amountCell(a.a_deuda.centavos, exacto), amountCell(d.a_deuda.centavos, exacto, cambio(a.a_deuda.centavos, d.a_deuda.centavos)))}
</tbody></table></div>
<form method="post" action="${RUTAS.presupuestoLimitesGuardar}">${oculto("op", s.op)}${oculto("categoria", s.pedido.categoria)}${oculto("monto", s.pedido.monto)}${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">${boton}</button></div></form>
<p class="meta"><a class="k-action" href="${RUTAS.presupuesto}">No guardar</a> · el botón está atado a lo que ves: si tu libro cambia antes de que lo toques, no guarda nada y te lo dice.</p>
</section>`;
}

export function paginaPresupuesto(e) {
  const p = e.presupuesto;
  const sim = e.simulacion ?? null;
  const cuerpo = `${panelDeLimites(sim)}<div class="pr-presupuesto">${franja("pr-mes", "Este mes", "el tope de lo libre y cómo vas", bloqueTope(p, e.glosas))}
${franja("pr-categorias", "Por categoría", "dónde se va lo libre", `<div class="k-par"><div class="pr-columna">${bloquePorCategoria(p.por_categoria, e.glosas, p.limites ?? null, sim)}</div><div class="pr-columna">${bloqueCapacidad(p, e.glosas)}${bloqueFuera(p.por_categoria, e.glosas, sim)}${bloqueCobertura(p.cobertura, e.glosas)}</div></div>`)}
<section class="k-panel pr-plan">${nota("<b>¿Quieres mover el plan?</b> Cambia el nivel o un recorte y mira qué pasa con tu fecha, sin guardar nada.")}<a class="pr-boton" href="${RUTAS.escenario}">Armar escenario →</a></section></div>`;
  return pagina({
    titulo: "finco · plan · presupuesto",
    encabezado: "Plan · Presupuesto",
    lado: selectorDePlan("presupuesto"),
    ceja: `${mesCorto(e.hoy?.slice(0, 7))} · nivel ${p.nivel.nombre ?? "sin declarar"}`,
    css: CSS_PRESUPUESTO,
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [], actual: "presupuesto",
  });
}

// Sólo esta pantalla: el kit resuelve cabeza/franjas/paneles; `pr-` evita colisiones con la base.
const CSS_PRESUPUESTO = `
.pr-presupuesto p{margin:0}
.pr-columna{display:flex;flex-direction:column;gap:20px;min-width:0}
.pr-fila{display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap}
.pr-principal{display:flex;flex-direction:column;gap:8px;flex:1 1 320px;min-width:0}
.pr-respuesta h3.pr-ceja{font:600 var(--t-xs) var(--t-cuerpo);letter-spacing:.08em;text-transform:uppercase;margin:0;color:var(--t-suave)}
.pr-etq{display:inline-block;letter-spacing:0;text-transform:none;font-size:var(--t-xs);padding:1px 7px;border-radius:5px;background:var(--t-acento-suave);color:var(--t-acento-texto)}
.pr-cifra{font:600 var(--t-2xl)/1.1 var(--t-display);letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.pr-nota{font-size:13px;line-height:1.5;color:var(--t-suave)}
.pr-lateral{display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex:0 1 240px;min-width:0;text-align:right}
td.num .pr-glosa{font-weight:400;white-space:normal}
.pr-rot,.pr-glosa{font-size:var(--t-xs);color:var(--t-suave)}
.pr-dato,.pr-num,.pr-valor{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums}
.pr-dato{font-size:var(--t-lg)}
.pr-progreso{position:relative;height:8px;width:180px;max-width:100%;border-radius:4px;overflow:hidden;background:var(--t-linea);margin:2px 0}
.pr-progreso i{display:block;height:100%;background:var(--t-bien)}
.pr-progreso.cerca i{background:var(--t-ojo)}
.pr-progreso.pasado i{background:var(--t-mal)}
.pr-pastilla{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;border-radius:999px;padding:3px 10px;font-size:var(--t-xs);font-weight:600;color:var(--t-tinta);background:color-mix(in srgb,var(--t-bien) 14%,transparent)}
.pr-pastilla i{width:7px;height:7px;border-radius:50%;background:var(--t-bien)}
.pr-pastilla.cerca{background:color-mix(in srgb,var(--t-ojo) 14%,transparent)}
.pr-pastilla.cerca i{background:var(--t-ojo)}
.pr-pastilla.pasado{background:color-mix(in srgb,var(--t-mal) 14%,transparent)}
.pr-pastilla.pasado i{background:var(--t-mal)}
.pr-indicadores{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;border-top:1px solid var(--t-linea);padding-top:14px}
.pr-indicador{display:flex;flex-direction:column;gap:3px;min-width:0}
details.pr-origen{border:0;border-top:1px solid var(--t-linea);border-radius:0;background:transparent;margin:0;overflow:visible}
.pr-origen summary{display:flex;align-items:center;justify-content:space-between;min-height:44px;padding:0;font-size:var(--t-xs);font-weight:600;color:var(--t-tinta)}
.pr-origen summary::after{content:"+";font-size:var(--t-md);color:var(--t-suave)}
.pr-origen[open] summary::after{content:"−"}
.pr-origen .pr-nota{margin:0 0 8px}
.pr-niveles{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.pr-nivel{border:1px solid var(--t-linea);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:3px;min-width:0}
.pr-nivel b{font:600 var(--t-lg) var(--t-cifra);font-variant-numeric:tabular-nums}
.pr-nivel .pr-num{font-size:var(--t-xs)}
.pr-nivel.pr-elegido{border-color:var(--t-acento);box-shadow:inset 0 0 0 1px var(--t-acento)}
.pr-hbarras,.pr-lista{list-style:none;padding:0;margin:0}
.pr-hbarra{display:grid;grid-template-columns:minmax(0,1fr) minmax(50px,1fr) auto;align-items:center;gap:10px;padding:6px 0}
.pr-nombre{min-width:0;font-size:14px}
.pr-nombre b{font-weight:600}
.pr-nombre small,.pr-valor small{display:block;font:400 var(--t-xs)/1.5 var(--t-cuerpo);color:var(--t-suave)}
.pr-valor{font-size:13px;text-align:right}
.pr-de,.pr-valor .pr-de{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums;color:var(--t-suave)}
.pr-pista{display:block;position:relative;height:14px;border-radius:3px;background:var(--t-linea);overflow:hidden}
.pr-pista i{display:block;height:100%;border-radius:2px}
.pr-ref{position:absolute;top:0;bottom:0;width:2px;background:var(--t-tinta)}
.pr-ref.pr-propuesta{background:none;border-left:2px dashed var(--t-suave)}
.pr-hbarra.pr-sin-categoria{margin-top:8px;padding-top:14px;border-top:1px solid var(--t-linea)}
.pr-leyenda{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:var(--t-xs);color:var(--t-suave)}
.pr-leyenda span{display:inline-flex;align-items:center;gap:5px}
.pr-leyenda i{width:10px;height:10px;border-radius:2px}
.pr-leyenda i.pr-raya{height:2px;background:var(--t-tinta)}
.pr-leyenda i.pr-raya.pr-propuesta{background:none;border-top:2px dashed var(--t-suave)}
details.pr-editar{grid-column:1/-1;border:0;border-radius:0;background:transparent;margin:0;overflow:visible}
.pr-editar summary{min-height:44px;padding:0;font-size:13px;font-weight:600;color:var(--t-acento)}
.pr-editar summary::after{font-size:var(--t-md)}
.pr-editar form{margin:0 0 8px}
.pr-editar label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--t-suave);max-width:22em}
.pr-editar button{min-height:44px;padding:8px 16px}
.pr-todas{margin:10px 0 0}
.pr-todas button{min-height:44px;padding:8px 16px}
.pr-lista li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:center;padding:10px 0;border-top:1px solid var(--t-linea)}
.pr-lista li:first-child{border-top:0}
.pr-hueco{border:1px dashed var(--t-ojo);border-radius:10px;padding:10px 12px;color:var(--t-suave);font-size:13px;line-height:1.5}
.pr-enlace{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
.pr-plan{flex-direction:row;align-items:center;gap:16px;flex-wrap:wrap}
.pr-plan .pr-nota{flex:1 1 220px}
.pr-boton{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:8px 18px;border:1px solid var(--t-linea-fuerte);border-radius:10px;background:var(--t-sup);color:var(--t-tinta);font-size:14px;font-weight:600;text-decoration:none}
.pr-boton:hover{border-color:var(--t-acento)}
@media(max-width:1000px){.pr-niveles{grid-template-columns:1fr}.pr-nivel{padding:12px}}
@media(max-width:760px){.pr-columna{gap:14px}.pr-principal{flex-basis:100%}.pr-lateral{align-items:stretch;text-align:left;flex-basis:100%}.pr-progreso{width:100%}.pr-indicadores{grid-template-columns:repeat(2,minmax(0,1fr))}.pr-hbarra{grid-template-columns:minmax(0,1fr) auto;gap:4px 10px;padding:10px 0}.pr-pista{grid-column:1/-1;grid-row:2}.pr-valor{font-size:14px}}
`;
