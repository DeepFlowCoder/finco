// app-local/pantallas/pagos — P6 «Pagos hechos» (SPEC-finanzas§pago-hecho-4). Vista PURA.
//
// Es `sh ops/pagos.sh pague | pagos | desmarcar` dibujado: la MISMA lista de lo por pagar, el MISMO
// acto, la MISMA puerta de escritura (el CLI hijo). La vista no juzga nada:
//
//   · MARCAR ES UN FORMULARIO por deuda, con un botón por cada tipo que esa deuda admite («Pagué el
//     total», «El mínimo», «Pagué lo previsto») y «Otro monto», que abre el monto y el día. NINGÚN tipo
//     llega elegido: cada botón es la elección. Tocar uno NO escribe: dibuja el antes/después (lo por
//     pagar de esa deuda, su deuda tras pagos, lo que queda del mes y el veredicto) y el estado que la
//     marca tendría, con su botón de guardar y su TOKEN. Un botón de guardar sin simulación no existe.
//   · LOS MONTOS DE CADA BOTÓN SE VEN ANTES: son los que el modelo ya tiene (`montoDelModelo`), puestos
//     en la fila por la ruta; la vista no calcula ninguno.
//   · EL MONTO DEL MODELO SE VE, NO SE TECLEA: con «minimo», «pngi» o «previsto» la simulación
//     enseña el número que el modelo ya tiene; con «otro» se teclea.
//   · CADA MARCA SE DIBUJA CON SU ESTADO en glifo y PALABRA (el color solo no sobrevive al sol), su
//     glosa, y su formulario de retiro (con motivo, también simulado antes de guardar).
//
// Los MONTOS se dibujan (D2): es la pantalla del capitán. Cero JavaScript.

import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, bloqueHueco, oculto, pesos, anclaDePago } from "./marco.mjs";
import { nombreDeCifra } from "../../nombres-del-hogar.mjs";
import { fechaCorta, mesLargo, nombreDelMes } from "../../fecha-palabras.mjs";

/** Glifo y palabra de cada estado de una marca (el vocabulario cerrado del contrato). */
const CARA = {
  declarado: "~ declarado",
  confirmado: "✓ confirmado",
  "monto-distinto": "⚠ monto distinto",
  "no-encontrado": "⚠ no encontrado",
  ambiguo: "⚠ ambiguo",
  "sin-carril": "· sin documento que lo vea",
  retirado: "✗ retirado",
};
/** Lo que dice cada tipo de marca; el mismo texto en la simulación y en la lista de lo marcado. */
const TIPO = { minimo: "el mínimo", pngi: "el total, para no generar intereses", previsto: "lo previsto", otro: "otro monto" };
const MOTIVO = { "error-de-captura": "error de captura", duplicado: "duplicado", "no-se-hizo": "no se hizo" };
const CLASE = { tarjeta: "Tarjeta", prestamo: "Préstamo", gasto_fijo: "Gasto fijo" };
const POR = { "estado-de-cuenta": "por tu estado de cuenta", "actividad-provisional": "por tu actividad reciente" };
const cifra = (c) => (Number.isInteger(c) ? pesos(c, { formato: "pago" }) : "— sin dato");
const veredicto = (v) => (v.cabe === true ? "✓ Sí cabe" : v.cabe === false ? "⚠ No cabe" : "· Sin veredicto");
const deQue = (x) => `${CLASE[x.entidad] ?? x.entidad} ${x.etiqueta}`;

/** Cuándo se paga: una tarjeta, su día de pago; un préstamo o un gasto fijo, el mes. */
function cuando(x) {
  if (x.entidad === "tarjeta") return x.cuando ? `vence el ${fechaCorta(x.cuando)}` : "sin día de pago";
  return x.cuando ? nombreDelMes(x.cuando) : "este mes";
}

function formularioDeMarca(x, hoy) {
  const m = x.montos ?? {};
  const tarjeta = x.entidad === "tarjeta";
  const info = tarjeta
    ? `<span class="cifra">${esc(cifra(m.pngi))}</span><small>para no generar intereses · mínimo ${esc(cifra(m.minimo))}</small>`
    : `<span class="cifra">${esc(cifra(m.previsto))}</span><small>${x.entidad === "prestamo" ? "lo previsto en tu plan" : "lo previsto en tu registro"}</small>`;
  const boton = (tipo, texto) => `<button class="k-boton" type="submit" name="tipo" value="${tipo}">${texto}</button>`;
  const botones = tarjeta ? `${boton("pngi", "Pagué el total")}${boton("minimo", "El mínimo")}` : boton("previsto", "Pagué lo previsto");
  return `<form method="post" action="${RUTAS.pagosSimular}">${oculto("entidad", x.entidad)}${oculto("etiqueta", x.etiqueta)}
<div class="mq-pago" id="${anclaDePago(x.entidad, x.etiqueta)}"><div><b>${esc(x.etiqueta)}</b><small>${esc(CLASE[x.entidad] ?? x.entidad)} · ${esc(cuando(x))}</small></div>
<div>${info}</div>
<div class="acc">${botones}<details class="mq-otro"><summary class="k-boton is-quiet">Otro monto</summary>
<div class="mq-otro-campos"><label>Monto <input name="monto" inputmode="decimal" autocomplete="off"></label>
<label>Día del pago <input name="fecha" type="date" value="${esc(hoy)}" max="${esc(hoy)}"></label>
<button class="k-boton" type="submit" name="tipo" value="otro">Ver qué cambiaría</button></div></details></div></div>
</form>`;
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
<tr><td>¿Cabe en tu mes?</td><td>${esc(veredicto(a))}</td><td>${esc(veredicto(d))}</td></tr>
</tbody></table></div>`;
  if (s.accion === "retirar") {
    return `<section class="caja"><h2>Retirar el pago #${s.id} · ${esc(deQue(m))}</h2>
<p class="meta">Pagado el ${esc(fechaCorta(m.fecha))} · ${esc(pesos(m.centavos))} · motivo: ${esc(MOTIVO[s.motivo] ?? s.motivo)} · no se borra: queda en tu historia</p>
${tabla}
<form method="post" action="${RUTAS.pagosRetirarGuardar}">${oculto("id", s.id)}${oculto("motivo", s.motivo)}${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">✓ Retirar el pago</button></div></form></section>`;
  }
  const e = s.estado;
  return `<section class="caja"><h2>Qué cambiaría · ${esc(deQue(m))}</h2>
<div class="sim">Pagado el <b>${esc(fechaCorta(m.fecha))}</b> · <b>${esc(pesos(m.centavos))}</b> · ${esc(TIPO[m.tipo] ?? m.tipo)}<br>
Quedaría <b>${esc(CARA[e?.estado] ?? e?.estado ?? "?")}</b>${e?.por ? ` (${esc(POR[e.por] ?? e.por)})` : ""} — ${esc(e?.glosa ?? "")}${e?.efecto_glosa ? `<br>${esc(e.efecto_glosa)}` : ""}</div>
${tabla}
<form method="post" action="${RUTAS.pagosGuardar}">${oculto("entidad", m.entidad)}${oculto("etiqueta", m.etiqueta)}${oculto("tipo", m.tipo)}${oculto("fecha", m.fecha)}${m.tipo === "otro" ? oculto("monto", (m.centavos / 100).toFixed(2)) : ""}${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">✓ Sí, marcar como pagado</button></div></form></section>`;
}

function listaDeMarcas(marcas) {
  if (!marcas.length) return `<p class="vacio">Todavía no marcas ningún pago.</p>`;
  return marcas.map((x) => {
    const retiro = x.estado === "retirado" ? ""
      : `<form method="post" action="${RUTAS.pagosRetirarSimular}">${oculto("id", x.id)}
<div class="botones"><label>Retirar porque <select name="motivo">${Object.entries(MOTIVO).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join("")}</select></label>
<button class="otra" type="submit">Ver qué cambiaría al retirarlo</button></div></form>`;
    return `<div class="caja" data-marca="${esc(x.id)}" data-estado="${esc(x.estado)}">
<p><b>#${esc(x.id)} ${esc(deQue(x))}</b> · pagado el ${esc(fechaCorta(x.fecha))} · ${esc(pesos(x.monto_centavos))} · ${esc(TIPO[x.tipo] ?? x.tipo)}</p>
<p class="meta"><b>${esc(CARA[x.estado])}</b>${x.por ? ` (${esc(POR[x.por] ?? x.por)})` : ""} — ${esc(x.glosa)}${x.efecto_glosa ? `<br>${esc(x.efecto_glosa)}` : ""}</p>
${retiro}</div>`;
  }).join("\n");
}

const CSS_PAGOS = `
.mq-resumen{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--sp-5);margin:0 0 var(--sp-4);padding:var(--sp-4) var(--sp-5);background:var(--t-sup);border:1px solid var(--t-linea);border-radius:var(--r-3)}
.mq-resumen div span{display:block;color:var(--t-suave);font-size:var(--t-sm)}
.mq-resumen div b{display:block;font-size:var(--t-xl);font-variant-numeric:tabular-nums;line-height:1.2;margin-top:2px}
.mq-resumen div small{color:var(--t-suave);font-size:var(--t-xs)}
.mq-lista{background:var(--t-sup);border:1px solid var(--t-linea);border-radius:var(--r-3);padding:var(--sp-2) var(--sp-5);margin:0 0 var(--sp-5)}
.mq-lista h2{font-size:var(--t-lg);margin:var(--sp-3) 0 var(--sp-1)}
.mq-pago{display:grid;grid-template-columns:24% minmax(0,1fr) 48%;gap:var(--sp-4);align-items:center;padding:var(--sp-3) 0;border-top:1px solid var(--t-linea)}
.mq-pago b{font-size:var(--t-md)}.mq-pago small{display:block;color:var(--t-suave);font-size:var(--t-xs)}
.mq-pago .cifra{font-weight:600;font-variant-numeric:tabular-nums;font-size:var(--t-lg)}
.mq-pago .acc{display:flex;gap:var(--sp-2);flex-wrap:wrap;justify-content:flex-end;align-items:flex-start}
.mq-otro summary{list-style:none;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;white-space:nowrap}.mq-otro summary::-webkit-details-marker{display:none}.mq-otro summary::after{content:none}
.mq-otro[open]{flex-basis:100%}
.mq-otro-campos{display:grid;gap:var(--sp-2);margin-top:var(--sp-2)}
.mq-nota{margin:var(--sp-2) 0 var(--sp-4);color:var(--t-suave);font-size:var(--t-xs)}
@media (max-width:640px){.mq-resumen{grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--sp-4)}.mq-lista{padding-inline:var(--sp-4)}.mq-pago{grid-template-columns:minmax(0,1fr);gap:var(--sp-2)}.mq-pago .acc{justify-content:flex-start}}
`.trim();

export function paginaPagos(e) {
  const v = e.veredicto;
  const origen = v.disponible_origen === "declarado" || v.disponible_origen === "calculado" ? v.disponible_origen : "";
  const cifraResumen = (nombre, valor, base) => `<div><span>${esc(nombre)}</span><b>${esc(valor)}</b><small>${base ? esc(base) : "&nbsp;"}</small></div>`;
  const cabe = v.cabe === true ? "✓ Sí cabe" : v.cabe === false ? "⚠ No cabe" : "· Sin veredicto";
  const resumen = `<div class="mq-resumen">${cifraResumen(nombreDeCifra("pagos-mes", { mayuscula: true }), cifra(v.disponible_centavos), origen)}${cifraResumen("Ya pagaste", cifra(v.pagado_centavos), "lo que has marcado")}${cifraResumen("Te queda por pagar", cifra(v.queda_centavos), "")}${cifraResumen("¿Cabe en tu mes?", cabe, v.cabe == null ? "no hay con qué juzgarlo" : "con lo que tienes registrado")}</div>`;
  const alertas = e.marcas.filter((x) => ["monto-distinto", "no-encontrado", "ambiguo"].includes(x.estado));
  const aviso = alertas.length
    ? `<div class="marca-hueco"><span class="clase">⚠ ${alertas.length === 1 ? "Un pago marcado no casa" : `${alertas.length} pagos marcados no casan`} con el documento</span> — retíralos y vuelve a marcar el monto real, o revisa la fecha.</div>` : "";
  const filas = e.por_pagar.map((x) => formularioDeMarca(x, e.hoy)).join("\n");
  const cuerpo = `${resumen}${aviso}
${bloqueSimulacion(e.simulacion)}
<section class="mq-lista"><h2>¿Qué pagaste?</h2>
${filas || `<p class="vacio">No hay deudas en tu registro.</p>`}</section>
<p class="mq-nota">Cada botón te muestra primero qué cambiaría; nada se guarda hasta que confirmas. El día del pago es hoy, ${esc(fechaCorta(e.hoy))}; lo puedes cambiar en «Otro monto».</p>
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
