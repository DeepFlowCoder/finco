// app-local/pantallas/escenario — «Armar escenario» (recibo 0331; la cara del mockup, recibo 0367).
// Vista PURA.
//
// El capitán mueve las variables que controla de su plan de salida de deudas y la página dice, contra
// su plan vigente, en qué mes queda libre, cuánto interés paga, su tope y su rango diario, y dibuja la
// deuda bajando. SIN JavaScript: los controles son un `<form>` que el servidor recalcula («Recalcular»).
// Mover y recalcular NO guarda nada; «Usar este escenario» SIMULA antes de guardar, y el botón de
// guardar sólo existe tras simular, con su TOKEN.
//
// LA VISTA NO JUZGA: cada número, cada motivo y su glosa, la diferencia y su dirección llegan del acto
// (`acciones/escenario.mjs`). Un dato ausente se dibuja como HUECO (⊘ y su porqué), jamás un cero.
// El diario se dice como RANGO (SPEC-tablero§4), nunca como una cifra. Pesos redondos (D1 = a): aquí
// nada se paga; el centavo sigue en el cálculo.
//
// «La mesa» del kit (mockup `plan.html`): los controles en grupos con ceja y los botones pegados abajo
// (3/5); el resultado a la derecha (2/5). A menos de 900 px va una columna con el RESULTADO primero
// (recalcular recarga la página arriba, y el efecto no puede quedar debajo de doce controles). Todo lo
// que se toca mide ≥ 44 px; las clases propias van prefijadas `esc-` (las de la base chocan).

import { esc, pesosRedondos } from "../../pagina-local.mjs";
import { svgLineas } from "../../graficas.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, selectorDePlan, bloqueHueco, oculto } from "./marco.mjs";
import { nombreDeCategoria, nombreDeCifra, mesCorto } from "../../nombres-del-hogar.mjs";

const CSS = `
.esc{display:grid;grid-template-columns:minmax(0,1fr);gap:20px;align-items:start}
.esc>*{min-width:0}
.esc-zona p{margin:0}
@media (min-width:900px){.esc{grid-template-columns:minmax(0,3fr) minmax(0,2fr)}.esc>form{grid-column:1;grid-row:1}.esc>.esc-res{grid-column:2;grid-row:1}}
@media (max-width:760px){.esc{gap:14px}}
.esc-zona form{margin:0}
.esc-zona .k-panel h2.esc-ceja,.esc-ceja{margin:0;font:600 var(--t-xs) var(--t-cuerpo);letter-spacing:.08em;text-transform:uppercase;color:var(--t-suave)}
.esc-nota{font-size:13px;line-height:1.5;color:var(--t-suave)}
.esc-nota b{color:var(--t-tinta)}
.esc-num{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums}
fieldset.esc-grupo{border:0;border-top:1px solid var(--t-linea);margin:0;padding:14px 0 4px;display:flex;flex-direction:column;gap:14px;min-width:0}
fieldset.esc-grupo:first-of-type{border-top:0;padding-top:0}
fieldset.esc-grupo>legend{float:left;width:100%;padding:0;margin:0 0 10px;font-size:var(--t-xs);letter-spacing:.08em;text-transform:uppercase;font-weight:600;color:var(--t-suave)}
.esc-campo{display:flex;flex-direction:column;gap:4px;min-width:0}
.esc-campo>label,.esc-rotulo{font-size:13px;font-weight:600;color:var(--t-tinta)}
.esc-entrada{display:flex;align-items:center;gap:8px;min-width:0}
.esc-zona .esc-entrada input{width:110px;max-width:100%;min-height:44px;margin:0;padding:0 12px;font:600 16px var(--t-cifra);font-variant-numeric:tabular-nums;color:var(--t-tinta);border:1px solid var(--t-linea-fuerte);border-radius:10px;background:var(--t-sup)}
.esc-zona .esc-entrada input:focus{outline:2px solid var(--t-acento);outline-offset:1px}
.esc-entrada span{font-size:13px;color:var(--t-suave)}
.esc-ayuda{font-size:var(--t-xs);line-height:1.5;color:var(--t-suave)}
.esc-error{color:var(--t-mal-texto);font-size:13px;font-weight:600}
.esc-dos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
@media (max-width:420px){.esc-dos{grid-template-columns:minmax(0,1fr)}}
.esc-zona .k-panel details.esc-suelto{border:1px solid var(--t-linea);border-radius:10px;background:var(--t-sup);margin:0;padding:0 14px;overflow:visible}
.esc-zona .k-panel details.esc-suelto[open]{padding-bottom:14px}
.esc-zona .k-panel details.esc-suelto>summary{padding:0;min-height:44px;font-size:13px}
.esc-zona .k-panel details.esc-suelto[open]>summary{margin-bottom:6px}
.esc-suelto .esc-campo{padding:8px 0;border-top:1px solid var(--t-linea)}
.esc-zona label.esc-opcion{display:flex;gap:10px;align-items:flex-start;white-space:normal;min-height:44px;padding:10px 12px;border:1px solid var(--t-linea-fuerte);border-radius:10px;font-size:13px;font-weight:400;cursor:pointer}
.esc-zona label.esc-opcion:has(input:checked){border-color:var(--t-acento);box-shadow:inset 0 0 0 1px var(--t-acento)}
.esc-zona label.esc-opcion input{flex:none;margin:3px 0 0;width:18px;height:18px;accent-color:var(--t-acento)}
.esc-opcion b{display:block;font-weight:600}
.esc-opcion .esc-ayuda{display:block}
.esc-deudas{list-style:none;margin:0;padding:0}
.esc-deudas li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 10px;align-items:center;padding:6px 0;font-size:13px}
.esc-zona .esc-deudas input{width:5em}
.esc-botones{position:sticky;bottom:0;z-index:1;display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:12px 0 0;border-top:1px solid var(--t-linea);background:var(--t-sup)}
@media (max-width:760px){.esc-botones{bottom:calc(64px + env(safe-area-inset-bottom))}}
.esc-zona button[type=submit]{width:auto;min-height:44px;margin:0;padding:0 18px;border:1px solid var(--t-acento);border-radius:10px;background:var(--t-acento);color:var(--t-sobre-acento);font:600 15px var(--t-cuerpo)}
.esc:has(.esc-usar) .esc-botones:not(.esc-usar) button[type=submit],
.esc-guardar:has(form)+.esc button[type=submit]{background:var(--t-sup);color:var(--t-tinta);border-color:var(--t-linea-fuerte)}
.esc-otra{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 18px;border:1px solid var(--t-linea-fuerte);border-radius:10px;background:var(--t-sup);color:var(--t-tinta);font:600 15px var(--t-cuerpo);text-decoration:none}
.esc-otra:hover{border-color:var(--t-acento)}
/* El resultado: tarjetas de nivel, la pastilla de la diferencia, la comparación en lista. */
.esc-tniveles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.esc-tnivel{display:flex;flex-direction:column;gap:2px;min-width:0;padding:10px 12px;border:1px solid var(--t-linea);border-radius:10px}
.esc-tnivel.elegido{border-color:var(--t-acento);box-shadow:inset 0 0 0 1px var(--t-acento)}
.esc-tnivel .esc-rot{font-size:var(--t-xs);color:var(--t-suave)}
.esc-tnivel b{font:600 var(--t-lg) var(--t-cifra);font-variant-numeric:tabular-nums}
.esc-tnivel .esc-num{font-size:var(--t-xs);color:var(--t-suave)}
.esc-hueco{color:var(--t-ojo-texto);font:700 13px var(--t-cuerpo)}
.esc-frase{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;max-width:100%;padding:3px 10px;border-radius:999px;font-size:var(--t-xs);font-weight:600;line-height:1.4;color:var(--t-suave);background:var(--t-bg)}
.esc-frase::before{content:"";flex:none;width:7px;height:7px;border-radius:50%;background:currentColor}
.esc-frase.bien{color:var(--t-tinta);background:color-mix(in srgb,var(--t-bien) 12%,var(--t-sup))}
.esc-frase.bien::before{background:var(--t-bien)}
.esc-frase.mal{color:var(--t-mal-texto);background:var(--t-mal-suave)}
.esc-sin{border:1px dashed var(--t-ojo);border-radius:10px;padding:10px 12px;font-size:13px;line-height:1.5;color:var(--t-suave)}
.esc-sin b{color:var(--t-ojo-texto)}
.esc-sin a{display:inline-flex;align-items:center;min-height:44px;margin:-6px 0 -12px;font-weight:600}
.esc-comp{list-style:none;margin:0;padding:0;font-size:14px}
.esc-comp li{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) minmax(0,1fr);gap:8px;align-items:baseline;padding:8px 0;border-top:1px solid var(--t-linea)}
.esc-comp li.cab{border-top:0;padding-top:0;font-size:var(--t-xs);letter-spacing:.08em;text-transform:uppercase;font-weight:600;color:var(--t-suave)}
.esc-comp li>span:not(:first-child){text-align:right;overflow-wrap:anywhere}
.esc-comp .esc-v{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums;color:var(--t-suave)}
.esc-comp .esc-v.distinto{color:var(--t-tinta);font-weight:600}
.esc-res .grafica{margin:0;border:0;padding:0;background:none}
.esc-res .leyenda{font-size:var(--t-xs)}
.esc-res .leyenda i{width:10px;height:10px;border-radius:2px}
.esc-zona .k-panel details{border:0;border-top:1px solid var(--t-linea);border-radius:0;background:transparent;margin:0;overflow:visible}
.esc-zona .k-panel details>summary{padding:0;min-height:44px;font-size:13px;font-weight:600;color:var(--t-tinta)}
.esc-zona .k-panel details[open]{padding-bottom:8px}
.esc-cuenta{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--t-suave)}
.esc-zona>.esc-guardar{margin:0 0 20px}
.esc-res .esc-botones,.esc-guardar .esc-botones{position:static;border-top:0}
`;

const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const mes = (m) => (m ? mesCorto(m) : null);
const hueco = (texto = "sin dato") => `<span class="esc-hueco">⊘ ${esc(texto)}</span>`;
const monto = (c) => (Number.isInteger(c) ? esc(pesosRedondos(c)) : null);
const deDonde = (cuerpo) => `<details><summary>De dónde sale cada cifra</summary>${cuerpo}</details>`;

/** El diario, SIEMPRE como rango (dos cotas), jamás una cifra. */
const diario = (d) => (d && Number.isInteger(d.minimo) && Number.isInteger(d.maximo) ? `${pesosRedondos(d.minimo)} – ${pesosRedondos(d.maximo)}` : null);
const mesesPrevios = (n) => (Number.isInteger(n) ? cuantos(n, "mes", "meses") : null);

/**
 * La PASTILLA de la diferencia, desde la dirección y el número que trae el acto (no resta nada): su
 * texto y su tono. El tono sólo REPITE las direcciones del acto: `bien` si ninguna empeora y alguna
 * mejora, `mal` si ninguna mejora y alguna empeora; neutra si es tu plan o si tiran para lados opuestos.
 */
export function fraseDeDiferencia(d, movidas) {
  if (!movidas.length) return { texto: "Con estos valores es tu plan tal cual.", tono: "" };
  const meses = d.meses_direccion === "igual" ? "El mismo mes"
    : `${cuantos(d.meses, "mes", "meses")} ${d.meses_direccion === "antes" ? "antes" : "después"}`;
  const interes = d.interes_direccion === "igual" ? "lo mismo de intereses"
    : `${pesosRedondos(d.interes_centavos)} ${d.interes_direccion === "menos" ? "menos" : "más"} de intereses`;
  const mejora = [d.meses_direccion === "antes", d.interes_direccion === "menos"].some(Boolean);
  const empeora = [d.meses_direccion === "despues", d.interes_direccion === "mas"].some(Boolean);
  return { texto: `${meses} · ${interes}`, tono: mejora && !empeora ? "bien" : empeora && !mejora ? "mal" : "" };
}

/** La deuda mes a mes, las dos líneas: lo que ya terminó sigue en cero; lo que no terminó se corta. */
function grafica(vig, s, inicio) {
  const fin = [...vig.calendario, ...(s?.calendario ?? [])].map((c) => c.mes).sort().at(-1) ?? inicio;
  const meses = [];
  for (let m = inicio; m <= fin; m = siguiente(m)) meses.push(m);
  const serie = (cal, termino) => {
    const por = new Map(cal.map((c) => [c.mes, c.saldo_centavos]));
    const ultimo = cal.at(-1)?.mes ?? null;
    return meses.map((m) => (por.has(m) ? por.get(m) : termino && ultimo && m > ultimo ? 0 : null));
  };
  return svgLineas({
    meses,
    etiquetas: meses.map((m) => mesCorto(m).split(" ")[0]),
    lineas: [
      { nombre: "Tu plan", datos: serie(vig.calendario, Boolean(vig.libre_en)), color: "var(--t-suave)" },
      { nombre: "Este escenario", datos: serie(s?.calendario ?? [], Boolean(s?.libre_en)), color: "var(--t-acento)", grueso: 3, punteada: true },
    ],
    titulo: "Tu deuda, mes a mes",
    montos: true,
    sinTitulo: true,
    ancho: 460,
    alto: 220,
  });
}

function siguiente(m) {
  const a = Number(m.slice(0, 4));
  const n = Number(m.slice(5, 7));
  return n === 12 ? `${a + 1}-01` : `${a}-${String(n + 1).padStart(2, "0")}`;
}

/** Lo que el escenario CUENTA aparte (como el plan): el colchón y los extraordinarios. */
function cuentaAparte(e) {
  const s = e.escenario;
  const c = s.colchon;
  const col = c
    ? `<p class="esc-nota">Colchón: juntas <b class="esc-num">${esc(pesosRedondos(c.previo_centavos))}</b> (${esc(String(c.meses))} ${c.meses === 1 ? "mes" : "meses"} de lo necesario${c.fuente === "meta" ? ", acotado a tu meta" : ""}) antes de acelerar${Number.isInteger(c.meses_previos) ? `, en ${esc(cuantos(c.meses_previos, "mes", "meses"))}` : `: ${hueco()}`}`
      + `${Number.isInteger(c.paralelo_centavos) && c.objetivo_centavos > c.previo_centavos ? `; después, el ${esc(String(c.paralelo_pct))}% del abono (<span class="esc-num">${esc(pesosRedondos(c.paralelo_centavos))}</span> al mes) sigue al colchón hasta <b class="esc-num">${esc(pesosRedondos(c.objetivo_centavos))}</b>` : ""}.</p>`
    : `<div class="esc-sin"><b>⊘ Colchón:</b> sin gasto medido no hay colchón que contar.</div>`;
  const x = s.extraordinarios;
  const ext = x.motivo
    ? `<div class="esc-sin"><b>⊘ Extraordinarios:</b> ${esc(e.glosas[x.motivo])}.${x.motivo === "sin-extraordinarios" ? `<br><a href="${RUTAS.registro}">Agregarlos en Tu registro →</a>` : ""}</div>`
    : `<p class="esc-nota">Extraordinarios del próximo año (${esc(cuantos(x.n, "pago", "pagos"))}: ${esc(x.meses.map(mesCorto).join(", "))}): <b class="esc-num">${esc(pesosRedondos(x.a_deuda_centavos))}</b> a deuda y <span class="esc-num">${esc(pesosRedondos(x.a_colchon_centavos))}</span> al colchón, de <span class="esc-num">${esc(pesosRedondos(x.total_centavos))}</span>.</p>`;
  const hitos = s.hitos.length
    ? `<details><summary>Quién queda en cero, y cuándo</summary><ul class="esc-cuenta">${s.hitos.map((h) => `<li>${esc(mesCorto(h.mes))}: ${esc(h.etiquetas.join(", "))}</li>`).join("")}</ul></details>`
    : "";
  return `${col}${ext}${hitos}`;
}

const NOMBRE_DE_VARIABLE = Object.freeze({
  nivel: "el gasto libre que conservas", pct_mixto: "lo mixto que cuenta como necesario", pct_sincat: "lo sin categoría que cuenta como necesario",
  recortes: "el recorte por categoría", bajas: "lo que dejas de pagar", plazo: "el plazo del abono fijo", extra: "el abono extra",
  colchon: "el colchón", extraordinarios: "el reparto de los extraordinarios", orden: "el orden de pago",
});

/** «Usar este escenario»: qué se guardaría y qué no, y el botón que SIMULA. */
function usar(e) {
  if (!e.usar) return "";
  const guarda = e.movidas.filter((m) => m.guardable);
  const no = e.movidas.filter((m) => !m.guardable);
  if (!e.movidas.length) return `<p class="esc-nota">Mueve algo y toca «Recalcular»: no hay nada que usar todavía.</p>`;
  const lista = no.length ? `<ul class="esc-cuenta">${no.map((m) => `<li>No se guarda ${esc(NOMBRE_DE_VARIABLE[m.variable])}: ${esc(m.glosa)}.</li>`).join("")}</ul>` : "";
  if (!guarda.length) return `<p class="esc-nota">Nada de lo que moviste se guarda como tu plan: sirve para mirar.</p>${lista}`;
  return `<form method="post" action="${RUTAS.escenarioSimular}">${Object.entries(e.usar).map(([k, v]) => oculto(k, v)).join("")}
<div class="esc-botones esc-usar"><button type="submit">Usar este escenario</button></div></form>
<p class="esc-nota">Se guardaría ${esc(guarda.map((m) => NOMBRE_DE_VARIABLE[m.variable]).join(", "))}. Primero se simula: nada se escribe hasta que lo confirmes.</p>${lista}`;
}

/** Una tarjeta de nivel: rótulo, el mes en que quedas libre y su interés. */
function tarjeta(rotulo, x, elegido) {
  const libre = x.libre_en ? `<b>${esc(mes(x.libre_en))}</b>` : hueco();
  const interes = monto(x.interes_centavos);
  return `<div class="esc-tnivel${elegido ? " elegido" : ""}"><span class="esc-rot">${esc(rotulo)}${x.libre_en ? ` · en ${esc(cuantos(x.meses, "mes", "meses"))}` : ""}</span>${libre}<span class="esc-num">${interes ? `${interes} de intereses` : "⊘ sin dato de intereses"}</span></div>`;
}

/**
 * LO QUE DEJAS DE PAGAR, dicho DISTINTO de lo que el plan suma (D2 = b): el hecho («dejan de salir»)
 * y, debajo, por qué «a deudas» sube menos que eso. Si tu historial tenía menos que la baja en algún
 * mes, lo dice con lo que de verdad se restó.
 */
function bajaDicha(s) {
  const cortas = s.bajas.filter((b) => b.menos_al_mes_centavos < b.centavos);
  return `<p class="esc-nota" data-baja="deja-de-salir">Dejan de salir <b class="esc-num">${esc(pesosRedondos(s.deja_de_salir_centavos))}</b> al mes si de verdad lo cancelas. «A deudas» no suma el costo entero: cuenta lo que libera su cubeta (lo mixto en parte, las comisiones enteras, lo discrecional según tu nivel).${cortas.length ? ` ${cortas.map((b) => `En ${esc(nombreDeCategoria(b.categoria))} tu historial tenía menos: se restaron <span class="esc-num">${esc(pesosRedondos(b.menos_al_mes_centavos))}</span> al mes.`).join(" ")}` : ""}</p>`;
}

/** Un renglón de la comparación: lo que CAMBIÓ (a la vista) se marca; un hueco se dice. */
function fila(que, plan, esce) {
  const v = (x) => x ?? `<span class="esc-hueco">⊘ sin dato</span>`;
  const distinto = esce != null && esce !== plan;
  return `<li><span>${esc(que)}</span><span class="esc-v">${v(plan == null ? null : esc(plan))}</span><span class="esc-v${distinto ? " distinto" : ""}">${v(esce == null ? null : esc(esce))}</span></li>`;
}

/** El RESULTADO: cuándo quedas libre en cada uno, la diferencia, la comparación, la gráfica y lo aparte. */
function resultado(e) {
  const v = e.vigente;
  const s = e.escenario;
  const ceja = `<h2 class="esc-ceja">Quedas libre de deudas</h2>`;
  if (!s) {
    return `<section class="k-panel esc-res" data-seccion="resultado">${ceja}${bloqueHueco({ clase: e.motivo, glosa: e.glosas[e.motivo] })}</section>`;
  }
  const d = e.identidad.ok && !e.diferencia.motivo ? fraseDeDiferencia(e.diferencia, e.movidas) : null;
  const frase = !e.identidad.ok ? bloqueHueco({ clase: e.motivo, glosa: e.glosas[e.motivo] })
    : e.diferencia.motivo ? `<div class="esc-sin"><b>⊘ Sin comparar:</b> ${esc(e.glosas[e.diferencia.motivo])}.</div>`
      : `<p class="esc-frase${d.tono ? ` ${d.tono}` : ""}" data-frase="diferencia">${esc(d.texto)}</p>`;
  const motivo = s.motivo ? `<div class="esc-sin"><b>⊘</b> ${esc(e.glosas[s.motivo])}.</div>` : "";
  const baja = s.bajas.length ? bajaDicha(s) : "";
  const comp = `<ul class="esc-comp">
<li class="cab"><span></span><span>Tu plan</span><span>Escenario</span></li>
${fila(nombreDeCifra("a-deudas-plan", { mayuscula: true }), monto(v.a_deuda_centavos), monto(s.a_deuda_centavos))}
${fila("Tope de gasto libre al mes", monto(v.tope_centavos), monto(s.tope_centavos))}
${fila("Gasto libre por día", diario(v.diario), diario(s.diario))}
${fila("Colchón antes de acelerar", mesesPrevios(v.colchon_meses_previos), mesesPrevios(s.colchon?.meses_previos))}
</ul>`;
  const origen = deDonde(`<ul class="esc-cuenta"><li>El gasto libre por día es un rango: lo que deja la quincena entre sus días, ±15%.</li>
<li>La fecha no cuenta el colchón ni los extraordinarios: tu plan tampoco, los cuenta aparte. Lo de abajo es lo que cuentan con estos valores.</li>
${s.por_lo_que_se_sabe ? "<li>Por lo que se sabe: alguna tarjeta no tiene medido lo diferido a meses y se simula entera.</li>" : ""}
<li>Las cifras van en pesos redondos; el cálculo y la comparación se hacen al centavo.</li></ul>`);
  return `<section class="k-panel esc-res" data-seccion="resultado">${ceja}
<div class="esc-tniveles">${tarjeta("Tu plan", v, false)}${tarjeta("Este escenario", s, true)}</div>
${frase}${motivo}${baja}${comp}${grafica(v, s, e.inicio_mes)}${cuentaAparte(e)}${origen}${usar(e)}</section>`;
}

// ── LOS CONTROLES ────────────────────────────────────────────────────────────────────────────

/** The message of a field, with the id its control points to (`aria-describedby`, WCAG 3.3.1); `id` is the control's id. */
const errorDe = (e, campo, id, sinCampo = "") => {
  const x = e.errores.find((r) => r.campo === campo);
  return x ? `<p class="esc-error" id="${id}-err" role="alert"${sinCampo}>✗ ${esc(x.glosa)}</p>` : "";
};
/** The control's half of the pair: invalid and described by its message. */
const ariaDe = (e, campo, id) => (e.errores.some((r) => r.campo === campo) ? ` aria-invalid="true" aria-describedby="${id}-err"` : "");
/** Lo que se muestra en un control: lo tecleado si no se entendió (vuelve tal cual), si no la variable. */
const valorDe = (e, campo, variable) => (Object.hasOwn(e.tecleado, campo) && e.errores.some((r) => r.campo === campo) ? e.tecleado[campo] : variable);

function entrada(e, { campo, id, etiqueta, etiquetaHtml = null, valor, unidad = "", ayuda = "", min = 0, max = 100, step = 1, modo = "numeric" }) {
  return `<div class="esc-campo"><label for="${id}">${etiquetaHtml ?? esc(etiqueta)}</label>
<span class="esc-entrada"><input type="number" id="${id}" name="${esc(campo)}" min="${min}" max="${max}" step="${step}" inputmode="${modo}" value="${esc(valorDe(e, campo, valor ?? ""))}"${ariaDe(e, campo, id)}>${unidad ? `<span>${esc(unidad)}</span>` : ""}</span>
${ayuda ? `<p class="esc-ayuda">${ayuda}</p>` : ""}${errorDe(e, campo, id)}</div>`;
}

const fuenteDe = (f) => (f === "declarado" ? "declarado" : "por defecto");
/** El abono extra como se teclea: entero con comas si no lleva centavos (lo lee el mismo juez). */
const extraComoSeTeclea = (c) => (c % 100 === 0 ? pesosRedondos(c).slice(1) : (c / 100).toFixed(2));
const grupo = (titulo, cuerpo) => `<fieldset class="esc-grupo"><legend>${esc(titulo)}</legend>${cuerpo}</fieldset>`;

function controles(e) {
  const v = e.variables;
  const g = e.vigentes;
  const vig = e.vigente;
  const nivel = entrada(e, {
    campo: "nivel", id: "esc-nivel", etiqueta: "Gasto libre que conservas", valor: v.nivel, unidad: "%",
    ayuda: `tu plan: ${esc(String(g.nivel))}%${vig.nivel.nombre ? ` · ${esc(vig.nivel.nombre)}` : ""}, ${fuenteDe(vig.nivel.fuente)}. Menos gasto libre, más a deudas.`,
  });
  const movidos = Object.keys(v.recortes).length;
  const recortes = e.categorias.length
    ? `<details class="esc-suelto"${movidos || e.errores.some((r) => r.campo.startsWith("r.")) ? " open" : ""}><summary>Recorte por categoría · ${movidos ? cuantos(movidos, "movida", "movidas") : cuantos(e.categorias.length, "categoría", "categorías")}</summary>
<p class="esc-ayuda">Vacío = como el nivel. Cada una recorta sólo su parte libre.</p>
${e.categorias.map((c, i) => (c.con_limite
    ? `<div class="esc-campo"><span title="${esc(c.categoria)}">${esc(nombreDeCategoria(c.categoria))}</span>
<p class="esc-ayuda">rige tu límite propio: no se recorta aparte</p>${errorDe(e, `r.${c.categoria}`, `esc-r-lim-${i}`, " data-sin-campo")}</div>`
    : entrada(e, {
      campo: `r.${c.categoria}`, id: `esc-r-${i}`, etiquetaHtml: `<span title="${esc(c.categoria)}">${esc(nombreDeCategoria(c.categoria))}</span>`, valor: v.recortes[c.categoria] ?? "", unidad: "%",
      ayuda: `gastas ${esc(pesosRedondos(c.promedio_centavos))} al mes en promedio`,
    }))).join("\n")}</details>`
    : `<p class="esc-ayuda">⊘ ${esc(e.glosas["sin-categorias"] ?? "")}</p>`;
  const nBajas = Object.keys(v.bajas).length;
  // Una baja de una categoría SIN control (llegó por POST de otra pantalla) se dice aquí: no tiene campo donde marcarse.
  const conCampo = new Set(e.bajables.map((c) => `baja.${c.categoria}`));
  const sueltas = e.errores.filter((r) => r.campo.startsWith("baja.") && !conCampo.has(r.campo))
    .map((r) => `<p class="esc-error" role="alert" data-sin-campo>✗ ${esc(nombreDeCategoria(r.campo.slice("baja.".length)))}: ${esc(r.glosa)}</p>`).join("");
  const bajas = e.bajables.length
    ? `<details class="esc-suelto"${nBajas || e.errores.some((r) => r.campo.startsWith("baja.")) ? " open" : ""}><summary>Si dejas de pagar · ${nBajas ? cuantos(nBajas, "movida", "movidas") : cuantos(e.bajables.length, "categoría", "categorías")}</summary>
<p class="esc-ayuda">Cuánto deja de salir al mes en cada una (una suscripción, una comisión). Vacío = nada. El plan cuenta sólo lo que libera su cubeta, no el costo entero.</p>
${e.bajables.map((c, i) => `<div class="esc-campo"><label for="esc-baja-${i}"><span title="${esc(c.categoria)}">${esc(nombreDeCategoria(c.categoria))}</span></label>
<span class="esc-entrada"><span>$</span><input type="text" id="esc-baja-${i}" name="${esc(`baja.${c.categoria}`)}" inputmode="decimal" autocomplete="off" value="${esc(valorDe(e, `baja.${c.categoria}`, Number.isInteger(v.bajas[c.categoria]) ? extraComoSeTeclea(v.bajas[c.categoria]) : ""))}"${ariaDe(e, `baja.${c.categoria}`, `esc-baja-${i}`)}><span>al mes</span></span>
<p class="esc-ayuda">gastas ${esc(pesosRedondos(c.promedio_centavos))} al mes en promedio</p>${errorDe(e, `baja.${c.categoria}`, `esc-baja-${i}`)}</div>`).join("\n")}${sueltas}</details>`
    : sueltas;
  const plazo = e.marcada
    ? entrada(e, {
      campo: "plazo", id: "esc-plazo", etiqueta: `Plazo del abono fijo a ★ ${e.marcada}`, valor: v.plazo ?? "", unidad: "meses", min: 1, max: 600,
      ayuda: `tu plan: ${Number.isInteger(g.plazo) ? `${esc(String(g.plazo))} meses` : "sin plazo"}. Más corto, más al mes para ese préstamo.`,
    })
    : `<p class="esc-ayuda">⊘ ${esc(e.glosas["sin-marcada"])}</p>`;
  const extra = `<div class="esc-campo"><label for="esc-extra">Abono extra a deudas, al mes</label>
<span class="esc-entrada"><span>$</span><input type="text" id="esc-extra" name="extra" inputmode="decimal" autocomplete="off" value="${esc(valorDe(e, "extra", extraComoSeTeclea(v.extra_centavos)))}"${ariaDe(e, "extra", "esc-extra")}></span>
<p class="esc-ayuda">además de lo que te sobra · tu plan: $0</p>${errorDe(e, "extra", "esc-extra")}</div>`;
  const opcion = (valor, titulo, ayuda) => `<label class="marcar esc-opcion"><input type="radio" name="orden" value="${valor}"${v.orden === valor ? " checked" : ""}> <span><b>${titulo}</b><span class="esc-ayuda">${ayuda}</span></span></label>`;
  const orden = `<div class="esc-campo" role="radiogroup" aria-labelledby="esc-orden"${ariaDe(e, "orden", "esc-orden")}><span class="esc-rotulo" id="esc-orden">Orden de pago</span>
${opcion("recomendado", "Recomendado", `${e.marcada ? `abono fijo a ★ ${esc(e.marcada)}, ` : ""}las tarjetas por tasa, luego los demás préstamos${e.marcada ? ", y al final el resto del ★" : ""}`)}
${opcion("manual", "A mano", "el orden que escribas abajo")}
${errorDe(e, "orden", "esc-orden")}</div>
${e.ordenables.length ? `<details class="esc-suelto"${v.orden === "manual" ? " open" : ""}><summary>Tu orden a mano</summary><ul class="esc-deudas">${e.ordenables.map((d, i) => `<li><label for="esc-pos-${i}">${d.marcada ? "★ " : ""}${esc(d.etiqueta)}${Number.isFinite(d.tasa) ? ` · ${esc(String(d.tasa))}%` : ""}</label><span class="esc-entrada"><input type="number" id="esc-pos-${i}" name="${esc(`pos.${d.etiqueta}`)}" min="1" max="${e.ordenables.length}" step="1" inputmode="numeric" value="${esc(valorDe(e, `pos.${d.etiqueta}`, v.posiciones[d.etiqueta] ?? d.lugar))}"${ariaDe(e, `pos.${d.etiqueta}`, `esc-pos-${i}`)}></span>${errorDe(e, `pos.${d.etiqueta}`, `esc-pos-${i}`)}</li>`).join("")}</ul><p class="esc-ayuda">1 es lo primero que se paga. Dos en el mismo lugar se desempatan por el recomendado.</p></details>` : ""}`;
  const colchon = `<div class="esc-dos">${entrada(e, { campo: "colchon", id: "esc-colchon", etiqueta: "Antes de acelerar, juntar", valor: v.colchon_meses, unidad: "meses de lo necesario", min: 0, max: 12, step: 0.25, modo: "decimal", ayuda: `tu plan: ${esc(String(g.colchon_meses))}` })}
${entrada(e, { campo: "paralelo", id: "esc-paralelo", etiqueta: "Después, en paralelo", valor: v.paralelo_pct, unidad: "% del abono", ayuda: `tu plan: ${esc(String(g.paralelo_pct))}%` })}</div>`;
  const extraord = entrada(e, {
    campo: "extra_deuda", id: "esc-extra-deuda", etiqueta: "Extraordinarios (aguinaldo, bono) a deudas", valor: v.extra_deuda_pct, unidad: "%",
    ayuda: `el resto va al colchón · tu plan: ${esc(String(g.extra_deuda_pct))}%${e.extraordinarios.n ? "" : ". Tu registro no tiene extraordinarios en el próximo año."}`,
  });
  const mixto = `<div class="esc-dos">${entrada(e, { campo: "mixto", id: "esc-mixto", etiqueta: "De lo mixto", valor: v.pct_mixto, unidad: "%", ayuda: `tu plan: ${esc(String(g.pct_mixto))}%, ${fuenteDe(vig.pct_mixto_fuente)}` })}
${entrada(e, { campo: "sincat", id: "esc-sincat", etiqueta: "De lo sin categoría", valor: v.pct_sincat, unidad: "%", ayuda: `tu plan: ${esc(String(g.pct_sincat))}%, ${fuenteDe(vig.pct_sincat_fuente)}` })}</div>`;
  return `<form method="post" action="${RUTAS.escenario}">
<section class="k-panel esc-form" data-seccion="controles"><header><h2>Mueve tu plan</h2><span class="k-glosa">mover no guarda nada</span></header>
${grupo("Gasto libre", `${nivel}${recortes}${bajas}`)}
${grupo("Deudas", `${plazo}${extra}${orden}`)}
${grupo("Colchón de emergencia", `${colchon}${extraord}`)}
${grupo("Lo que cuenta como necesario", mixto)}
<div class="esc-botones"><button type="submit">Recalcular</button><a class="esc-otra" href="${RUTAS.escenario}">Volver a tu plan</a></div>
</section></form>`;
}

// ── «ANTES DE GUARDAR» ───────────────────────────────────────────────────────────────────────

const NOMBRE_DE_CLASE = Object.freeze({
  "nivel-de-ajuste": "Gasto libre que conservas", "pct-mixto-necesario": "De lo mixto, necesario", "pct-sincat-necesario": "De lo sin categoría, necesario",
});
const nivelDeFoto = (n) => `${n.nombre ?? "—"}${Number.isInteger(n.pct) ? ` (${n.pct}%)` : ""} · ${fuenteDe(n.fuente)}`;
const sobraDeFoto = (c) => (Number.isInteger(c.centavos) ? pesosRedondos(c.centavos) : null);
const libreDeFoto = (l) => (l.mes ? mesCorto(l.mes) : null);

function panelDeGuardar(s, hoy) {
  if (!s) return "";
  if (!s.ok) {
    return `<section class="k-panel esc-guardar" data-seccion="guardar"><header><h2>Antes de guardar</h2></header>
<div class="marca-hueco" role="alert"><span class="clase">✗ No se hizo nada</span><ul>${s.errores.map((g) => `<li>${esc(g)}</li>`).join("")}</ul></div></section>`;
  }
  return `<section class="k-panel esc-guardar" data-seccion="guardar"><header><h2>Antes de guardar · simulado</h2><span class="k-glosa">nada se escribe hasta que lo confirmes</span></header>
<p class="esc-nota">Desde ${esc(mesCorto(hoy.slice(0, 7)))}, tu plan usaría: ${esc(s.declaraciones.map((d) => `${NOMBRE_DE_CLASE[d.clase] ?? d.clase} ${d.pct}% (antes ${d.antes}%)`).join(" · "))}.</p>
<ul class="esc-comp"><li class="cab"><span></span><span>Antes</span><span>Después</span></li>
${fila("Tu nivel", nivelDeFoto(s.antes.nivel), nivelDeFoto(s.despues.nivel))}
${fila(nombreDeCifra("sobra-tras-mensualidades", { mayuscula: true }), sobraDeFoto(s.antes.a_deuda), sobraDeFoto(s.despues.a_deuda))}
${fila("Libre de deudas", libreDeFoto(s.antes.libre_en), libreDeFoto(s.despues.libre_en))}
</ul>
${s.no_se_guarda.length ? `<ul class="esc-cuenta">${s.no_se_guarda.map((n) => `<li>No se guarda ${esc(NOMBRE_DE_VARIABLE[n.variable] ?? n.variable)}: ${esc(n.glosa)}.</li>`).join("")}</ul>` : ""}
<form method="post" action="${RUTAS.escenarioGuardar}">${Object.entries(s.usar).map(([k, v]) => oculto(k, v)).join("")}${oculto("token", s.token)}
<div class="esc-botones"><button type="submit">Guardar como mi plan</button><a class="esc-otra" href="${RUTAS.escenario}">No guardar</a></div></form>
<p class="esc-nota">El botón está atado a lo que ves: si tu libro cambia antes de que lo toques, no guarda nada y te lo dice.</p>
</section>`;
}

/** El acuse de lo guardado, en «tú» (lo arma el despacho con lo que el hijo escribió). */
export function textoDeEscenario(acuse) {
  return `✓ Guardado como tu plan: ${acuse.declaraciones.map((d) => `${NOMBRE_DE_CLASE[d.clase] ?? d.clase} ${d.pct} %`).join(" · ")}, desde ${mesCorto(acuse.declaraciones[0].mes)}. El tablero ya lo usa.`;
}

export function paginaEscenario(e) {
  return pagina({
    actual: "escenario",
    titulo: "finco · plan · armar escenario",
    encabezado: "Plan · Armar escenario",
    lado: selectorDePlan("escenario"),
    ceja: "Nada se guarda hasta que uses el escenario",
    cuerpo: `<div class="esc-zona">${panelDeGuardar(e.simulacion ?? null, e.hoy)}<div class="esc">${resultado(e)}${controles(e)}</div></div>`,
    acuse: e.acuse ?? null,
    huecos: e.huecos ?? [],
    css: CSS,
  });
}
