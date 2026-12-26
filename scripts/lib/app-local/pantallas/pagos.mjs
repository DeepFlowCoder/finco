// app-local/pantallas/pagos — «Ya lo pagué» (SPEC-finanzas§pago-hecho-4). A PURE view.
//
// It is `sh ops/pagos.sh pague | pagos | desmarcar` drawn: the same list of what is due, the same act, the
// same write door (the child CLI). The view judges nothing:
//
//   · Each debt is a row whose data (name, kind, due date, amounts) sits OUTSIDE every form, so the
//     read-only face (`caraDelHogar` drops forms) still shows it. The one exception is a card button's interest line:
//     it sits inside the button's form and goes with the button, since the read-only face has no payment to price.
//     Controls are two forms: one with a button per kind the debt admits, one for «Otro monto». They are separate so Enter in «Monto» can
//     only submit «otro». No kind arrives chosen: each button is the choice.
//   · A button does NOT write: it draws the before/after and the state the mark would have, with its
//     save button and TOKEN. A save button without a preview does not exist.
//   · The amounts come from the model cell (`celdaDelModelo`), with its state, validity and gloss; the
//     view calculates none.
//   · Each mark shows its state in glyph AND word, its gloss and a retire form (simulated first).
//
// Amounts are drawn (D2): it is the captain's screen. Zero JavaScript.

import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, bloqueHueco, oculto, pesos, anclaDePago } from "./marco.mjs";
import { nombreDeCifra, nombreDeEntidad } from "../../nombres-del-hogar.mjs";
import { fechaCorta, fechaConAnio, mesLargo, nombreDelMes } from "../../fecha-palabras.mjs";
import { CARA_DE_MARCA, TIPO_DE_PAGO, BOTON_DE_PAGO, MOTIVO_DE_RETIRO, POR_DE_MARCA, veredictoEnPalabras, efectoQueAgrega } from "../../pagos-palabras.mjs";
import { tiraDeCobertura } from "../../pagos-pantalla.mjs";

const cifra = (c) => (Number.isInteger(c) ? pesos(c, { formato: "pago" }) : "— sin dato");
const deQue = (x) => `${nombreDeEntidad(x.entidad)} ${x.etiqueta}`;

/** When it is paid: its due day when the model knows it; otherwise a card has no day, and a loan or a fixed cost shows the month. */
function cuando(x) {
  if (x.vence) return `vence el ${fechaCorta(x.vence)}`;
  if (x.entidad === "tarjeta") return x.cuando ? `vence el ${fechaCorta(x.cuando)}` : "sin día de pago";
  return x.cuando ? nombreDelMes(x.cuando) : "este mes";
}

/** One amount the model already has, with its state, its validity and the gloss of why it is missing. */
function montoDelRenglon(c) {
  if (!c || !Number.isInteger(c.centavos)) return `<span class="cifra">— sin dato</span><small>${esc(c?.glosa ?? c?.motivo ?? "el modelo no tiene este monto")}</small>`;
  const notas = [c.estado === "declarado" ? "~ declarado" : "", c.vigente === false ? "no vigente" : "", c.registrable ? "" : "no hay un pago que marcar con este monto"].filter(Boolean);
  return `<span class="cifra">${esc(cifra(c.centavos))}</span>${notas.length ? `<small>${esc(notas.join(" · "))}</small>` : ""}`;
}

/** Where a secondary amount comes from, so a declared minimum never reads as a documented one. */
function procedencia(c) {
  if (!c) return "";
  const partes = [c.estado === "declarado" ? "~ declarado" : "", c.vigente === false ? "no vigente" : "", Number.isInteger(c.centavos) ? "" : (c.glosa ?? c.motivo ?? "")].filter(Boolean);
  return partes.length ? ` (${partes.join(", ")})` : "";
}

/** The kinds a debt admits, the amount that avoids interest or the planned one first. */
const tiposEnOrden = (x) => ["pngi", "previsto", "minimo"].filter((t) => x.tipos.includes(t));

/** What each row shows, outside every form (the read-only face drops forms, never these words). */
function datosDelRenglon(x) {
  const m = x.montos ?? {};
  const [principal, ...resto] = tiposEnOrden(x);
  const nota = principal === "pngi" ? "para no generar intereses" : x.entidad === "prestamo" ? "lo previsto en tu plan" : "lo previsto en tu registro";
  const otros = resto.map((t) => `${TIPO_DE_PAGO[t]} ${cifra(m[t]?.centavos)}${procedencia(m[t])}`).join(" · ");
  return `<div><b>${esc(x.etiqueta)}</b><small>${esc(nombreDeEntidad(x.entidad))} · ${esc(cuando(x))}</small></div>
<div>${montoDelRenglon(m[principal])}<small>${esc(nota)}${otros ? ` · ${esc(otros)}` : ""}</small>${x.marcado_centavos > 0 ? `<small>ya marcaste ${esc(cifra(x.marcado_centavos))} en este pago</small>` : ""}${x.ficha_abierta === false ? `<small>los datos de esta tarjeta aún no están verificados con su estado de cuenta</small>` : ""}</div>`;
}

/**
 * What a payment costs in interest for one month, in words, in round pesos (only what is paid keeps its cents). It is a floor with IVA, never a zero for a missing number:
 * a cell without one says why. Paying all of «para no generar intereses» truly costs nothing and says so.
 */
function interesEnPalabras(i) {
  if (!i) return "";
  if (!Number.isInteger(i.centavos)) return `Interés este mes: sin dato (${i.glosa ?? i.motivo ?? "el modelo no tiene el número"})`;
  return i.centavos === 0 ? "Sin interés este mes" : `≈ ${pesos(i.centavos, { formato: "redondo" })} de interés este mes, con IVA`;
}

function formularioDeMarca(x, hoy) {
  const m = x.montos ?? {};
  const dia = `<label>Día del pago <input name="fecha" type="date" value="${esc(hoy)}" max="${esc(hoy)}"></label>`;
  const botones = tiposEnOrden(x)
    .filter((t) => !m[t]?.cubierto)
    .map((t) => {
      const boton = `<button class="k-boton" type="submit" name="tipo" value="${esc(t)}"${m[t]?.registrable ? "" : " disabled"}>${esc(BOTON_DE_PAGO[t])}</button>`;
      const interes = interesEnPalabras(m[t]?.interes);
      return interes ? `<span class="mq-boton">${boton}<small class="mq-interes" data-interes="${esc(t)}">${esc(interes)}</small></span>` : boton;
    }).join("");
  const comunes = `${oculto("entidad", x.entidad)}${oculto("etiqueta", x.etiqueta)}`;
  return `<div class="mq-pago" id="${anclaDePago(x.entidad, x.etiqueta)}">${datosDelRenglon(x)}
<div class="acc">${botones ? `<form method="post" action="${RUTAS.pagosSimular}">${comunes}${botones}
<details class="mq-otro"><summary class="k-boton">Cambiar el día</summary><div class="mq-otro-campos">${dia}</div></details></form>` : ""}
<form method="post" action="${RUTAS.pagosSimular}">${comunes}${oculto("tipo", "otro")}
<details class="mq-otro"><summary class="k-boton">Otro monto</summary>
<div class="mq-otro-campos"><label>Monto <input name="monto" inputmode="decimal" autocomplete="off"></label>
<label>Día del pago <input name="fecha" type="date" value="${esc(hoy)}" max="${esc(hoy)}"></label>
<button class="k-boton" type="submit">Ver qué cambiaría</button></div></details></form></div></div>`;
}

/** The verdict as the preview table words it; an unknown one says why. */
function textoDeVeredicto(v) {
  const { valor, base } = veredictoEnPalabras(v);
  return v.cabe == null ? `${valor} (${base})` : valor;
}

function filaAntesDespues(nombre, a, d) {
  const cell = (value) => `<td${Number.isInteger(value) ? ' class="num"' : ""}>${cifra(value)}</td>`;
  return `<tr><td>${esc(nombre)}</td>${cell(a)}${cell(d)}</tr>`;
}

function bloqueSimulacion(s) {
  if (!s) return "";
  if (!s.ok) return `<section class="caja">${s.huecos.map(bloqueHueco).join("\n")}<p class="meta">No se escribió nada.</p></section>`;
  const a = s.antes;
  const d = s.despues;
  const m = s.marca;
  const tabla = `<div class="tabla"><table><thead><tr><th></th><th class="num">Antes</th><th class="num">Después</th></tr></thead><tbody>
${filaAntesDespues("Por pagar de esta deuda", a.por_pagar, d.por_pagar)}
${m.entidad === "gasto_fijo" ? "" : filaAntesDespues("Lo que se debe, tras tus pagos", a.deuda, d.deuda)}
${filaAntesDespues("Ya pagado este mes", a.pagado_mes, d.pagado_mes)}
${filaAntesDespues("Lo que queda del mes", a.queda_mes, d.queda_mes)}
<tr><td>¿Cabe en tu mes?</td><td>${esc(textoDeVeredicto(a))}</td><td>${esc(textoDeVeredicto(d))}</td></tr>
</tbody></table></div>`;
  if (s.accion === "retirar") {
    return `<section class="caja"><h2>Retirar el pago #${s.id} · ${esc(deQue(m))}</h2>
<p class="meta">Pagado el ${esc(fechaConAnio(m.fecha))} · ${esc(pesos(m.centavos))} · motivo: ${esc(MOTIVO_DE_RETIRO[s.motivo] ?? s.motivo)} · no se borra: queda en tu historia</p>
${tabla}
<form method="post" action="${RUTAS.pagosRetirarGuardar}">${oculto("id", s.id)}${oculto("motivo", s.motivo)}${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">✓ Retirar el pago</button></div></form></section>`;
  }
  const e = s.estado;
  const efecto = e ? efectoQueAgrega(e) : null;
  return `<section class="caja"><h2>Qué cambiaría · ${esc(deQue(m))}</h2>
<div class="sim">Pagado el <b>${esc(fechaConAnio(m.fecha))}</b> · <b>${esc(pesos(m.centavos))}</b> · ${esc(TIPO_DE_PAGO[m.tipo] ?? m.tipo)}<br>
${s.interes ? `<span data-interes="preview">${esc(interesEnPalabras(s.interes))}</span><br>` : ""}
Quedaría <b>${esc(CARA_DE_MARCA[e?.estado] ?? e?.estado ?? "?")}</b>${e?.por ? ` (${esc(POR_DE_MARCA[e.por] ?? e.por)})` : ""} — ${esc(e?.glosa ?? "")}${efecto ? `<br>${esc(efecto)}` : ""}</div>
${tabla}
<form method="post" action="${RUTAS.pagosGuardar}">${oculto("entidad", m.entidad)}${oculto("etiqueta", m.etiqueta)}${oculto("tipo", m.tipo)}${oculto("fecha", m.fecha)}${m.tipo === "otro" ? oculto("monto", (m.centavos / 100).toFixed(2)) : ""}${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">✓ Sí, marcar como pagado</button></div></form></section>`;
}

function listaDeMarcas(marcas) {
  if (!marcas.length) return `<p class="vacio">Todavía no marcas ningún pago.</p>`;
  return marcas.map((x) => {
    const efecto = efectoQueAgrega(x);
    const retiro = x.estado === "retirado" ? ""
      : `<form method="post" action="${RUTAS.pagosRetirarSimular}">${oculto("id", x.id)}
<div class="botones"><label>Retirar porque <select name="motivo">${Object.entries(MOTIVO_DE_RETIRO).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join("")}</select></label>
<button class="otra" type="submit">Ver qué cambiaría al retirarlo</button></div></form>`;
    return `<div class="caja" data-marca="${esc(x.id)}" data-estado="${esc(x.estado)}">
<p><b>#${esc(x.id)} ${esc(deQue(x))}</b> · pagado el ${esc(fechaConAnio(x.fecha))} · ${esc(pesos(x.monto_centavos))} · ${esc(TIPO_DE_PAGO[x.tipo] ?? x.tipo)}</p>
<p class="meta"><b>${esc(CARA_DE_MARCA[x.estado] ?? x.estado)}</b>${x.por ? ` (${esc(POR_DE_MARCA[x.por] ?? x.por)})` : ""} — ${esc(x.glosa)}${efecto ? `<br>${esc(efecto)}` : ""}</p>
${retiro}</div>`;
  }).join("\n");
}

// A row's buttons sit in two forms (the kinds and «Otro monto»). `display:contents` drops both boxes from the layout, so
// every button is an item of `.acc`'s flex row with the same gap, and an open «Cambiar el día» or «Otro monto» takes the
// whole width. The buttons still submit with their own form.
// «Cambiar el día» and «Otro monto» are `<summary class="k-boton">`: `.mq-otro` takes off the box every `<details>` gets
// by default, so they look like the row's other buttons.
// «Ya lo pagué» on the board opens /pagos#<row>, and the browser scrolls that row to the window's top edge, under the
// sticky bar. `scroll-margin-top` stops it below the bar (`--alto-cabeza`, marco.mjs) so the debt's name stays readable.
const CSS_PAGOS = `
.mq-resumen{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--sp-5);margin:0 0 var(--sp-4);padding:var(--sp-4) var(--sp-5);background:var(--t-sup);border:1px solid var(--t-linea);border-radius:var(--r-3)}
.mq-resumen div span{display:block;color:var(--t-suave);font-size:var(--t-sm)}
.mq-resumen div b{display:block;font-size:var(--t-xl);font-variant-numeric:tabular-nums;line-height:1.2;margin-top:2px}
.mq-resumen div small{color:var(--t-suave);font-size:var(--t-xs)}
.mq-lista{background:var(--t-sup);border:1px solid var(--t-linea);border-radius:var(--r-3);padding:var(--sp-2) var(--sp-5);margin:0 0 var(--sp-5)}
.mq-lista h2{font-size:var(--t-lg);margin:var(--sp-3) 0 var(--sp-1)}
.mq-pago{display:grid;grid-template-columns:24% minmax(0,1fr) 48%;gap:var(--sp-4);align-items:center;padding:var(--sp-3) 0;border-top:1px solid var(--t-linea);scroll-margin-top:calc(var(--alto-cabeza) + var(--sp-1))}
.mq-pago b{font-size:var(--t-md)}.mq-pago small{display:block;color:var(--t-suave);font-size:var(--t-xs)}
.mq-pago .cifra{font-weight:600;font-variant-numeric:tabular-nums;font-size:var(--t-lg)}
.mq-pago .acc{display:flex;gap:var(--sp-2);flex-wrap:wrap;justify-content:flex-end;align-items:flex-start}
.mq-pago .acc form{display:contents}
.mq-otro,.mq-otro[open]{border:0;border-radius:0;background:transparent;margin:0;padding:0;overflow:visible}
.mq-otro summary{list-style:none;white-space:nowrap}.mq-otro summary::-webkit-details-marker{display:none}.mq-otro summary::after{content:none}
.mq-otro[open]{flex-basis:100%}
.mq-boton{display:flex;flex-direction:column;align-items:flex-end;gap:2px;max-width:12em}.mq-boton .mq-interes{text-align:right}.mq-boton+.mq-boton{margin-left:var(--sp-5)}
.mq-otro-campos{display:grid;gap:var(--sp-2);margin-top:var(--sp-2)}
.mq-nota{margin:var(--sp-2) 0 var(--sp-4);color:var(--t-suave);font-size:var(--t-xs)}
.mq-lista:not(:has(form))+.mq-nota{display:none}
@media (max-width:640px){.mq-resumen{grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--sp-4)}.mq-lista{padding-inline:var(--sp-4)}.mq-pago{grid-template-columns:minmax(0,1fr);gap:var(--sp-2)}.mq-pago .acc{justify-content:flex-start}.mq-boton{align-items:flex-start}.mq-boton+.mq-boton{margin-left:0}.mq-boton .mq-interes{text-align:left}}
`.trim();

export function paginaPagos(e) {
  const v = e.veredicto;
  const origen = v.disponible_origen === "declarado" || v.disponible_origen === "calculado" ? v.disponible_origen : "";
  const cifraResumen = (nombre, valor, base) => `<div><span>${esc(nombre)}</span><b>${esc(valor)}</b><small>${base ? esc(base) : "&nbsp;"}</small></div>`;
  const juicio = veredictoEnPalabras(v);
  const resumen = `<div class="mq-resumen">${cifraResumen(nombreDeCifra("pagos-mes", { mayuscula: true }), cifra(v.disponible_centavos), origen || (Number.isInteger(v.disponible_centavos) ? "" : "nadie lo ha declarado"))}${cifraResumen("Ya pagaste", cifra(v.pagado_centavos), "lo que marcaste y ya descontó de lo que tenías (una mensualidad ya descontada no se resta dos veces); sin gastos fijos ni traspasos")}${cifraResumen("Te queda para pagar", cifra(v.queda_centavos), "lo que tienes para pagar deudas, menos lo que ya pagaste")}${cifraResumen("¿Cabe en tu mes?", juicio.valor, juicio.base)}</div>`;
  const alertas = e.marcas.filter((x) => ["monto-distinto", "no-encontrado", "ambiguo"].includes(x.estado));
  const aviso = alertas.length
    ? `<div class="marca-hueco"><span class="clase">⚠ ${alertas.length === 1 ? "Un pago marcado no casa" : `${alertas.length} pagos marcados no casan`} con el documento</span> — retíralos y vuelve a marcar el monto real, o revisa la fecha.</div>` : "";
  const filas = e.por_pagar.map((x) => formularioDeMarca(x, e.hoy)).join("\n");
  const cobertura = e.cobertura ? tiraDeCobertura(e.cobertura) : "";
  // The note explains the row buttons. The household door removes every form a read-only role cannot use, after this
  // page is drawn, so the stylesheet hides the note when the list above it has none (and when there are no debts).
  const cuerpo = `${resumen}${cobertura}${aviso}
${bloqueSimulacion(e.simulacion)}
<section class="mq-lista"><h2>¿Qué pagaste?</h2>
${filas || `<p class="vacio">No hay deudas en tu registro.</p>`}</section>
<p class="mq-nota">Cada botón te muestra primero qué cambiaría; nada se guarda hasta que confirmas. El día del pago es hoy, ${esc(fechaConAnio(e.hoy))}; lo puedes cambiar con «Cambiar el día» o en «Otro monto». El interés de un botón es el de un solo mes, con IVA, y es un piso: el banco cobra sobre el saldo diario promedio y las compras nuevas lo suben.</p>
<section class="mq-lista"><h2>Los pagos que marcaste</h2>
${listaDeMarcas(e.marcas)}</section>`;
  return pagina({
    titulo: "finco · pagos hechos",
    encabezado: "Ya lo pagué",
    ceja: `Pagos y deuda${v.mes ? ` · ${mesLargo(v.mes)}` : ""}`,
    css: CSS_PAGOS, actual: "tablero", volver: { href: RUTAS.tablero, texto: "Volver al tablero" },
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}
