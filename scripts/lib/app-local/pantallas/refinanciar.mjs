// app-local/pantallas/refinanciar — REGISTRAR UN REFINANCIAMIENTO (recibo 0402). Vista PURA.
//
// La MISMA mesa que la ficha: a la izquierda lo que tecleas (el préstamo nuevo y qué tarjetas pagó), a
// la derecha «Antes de guardar» con el antes → después de tu tablero: cada tarjeta baja, el préstamo
// sube, la deuda total casi no se mueve (se MUDA), lo exigido del mes cambia y lo que queda del mes NO
// (el traspaso no salió de tu caja). «De dónde sale cada cifra» dice la derivación en palabras.
// Debajo, los refinanciamientos que ya registraste, con el estado de cada tarjeta y «Deshacer».
//
// Nada se calcula ni se juzga acá: todo viene en el estado (`acciones/refinanciar.mjs`). Las fechas y
// los nombres salen de `nombres-del-hogar`.

import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, oculto, bloqueHueco } from "./marco.mjs";
import { CSS_REGISTRO, cabeceraDeRegistro, monto } from "./registro.mjs";
import { CSS_FICHA, renglon, libre } from "./ficha.mjs";
import { fechaCorta } from "../../nombres-del-hogar.mjs";

const CSS_REFINANCIAR = `
.rf-tarjetas{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.rf-tarjeta{display:grid;grid-template-columns:minmax(0,1fr) 150px;gap:8px 12px;align-items:center;border:1px solid var(--linea);border-radius:12px;padding:10px 12px}
.rf-tarjeta label{display:flex;gap:10px;align-items:flex-start;min-height:44px;cursor:pointer}
.registro .rf-tarjeta input[type=checkbox]{accent-color:var(--acento);margin:3px 0 0;width:18px;height:18px;flex:none}
.rf-tarjeta:has(input:checked){border-color:var(--acento);box-shadow:inset 0 0 0 1px var(--acento)}
.registro .rf-tarjeta .reg-entrada{width:100%;min-height:44px}
.rf-hecho{list-style:none;margin:0;padding:0}
.rf-hecho>li{padding:12px 0;border-top:1px solid var(--linea);display:flex;flex-direction:column;gap:6px}
.rf-hecho>li:first-child{border-top:0}
.rf-hecho ul{margin:0;padding-left:18px}
@media (max-width:760px){.rf-tarjeta{grid-template-columns:minmax(0,1fr)}}
`;

const cifra = (c) => (Number.isInteger(c) ? monto(c) : "— sin dato");
const pesosDeCentavos = (c) => (Number.isInteger(c) ? `${Math.trunc(c / 100)}.${String(c % 100).padStart(2, "0")}` : "");

/** Un campo de texto de la ficha, con su rótulo y su glosa. */
function campo({ nombre, rotulo, valor = "", glosa = "", tipo = "text", ancho = false, extra = "" }) {
  return `<div class="reg-campo${ancho ? " ancho" : ""}" data-campo="${esc(nombre)}"><label class="reg-campo-t" for="rf-${esc(nombre)}">${esc(rotulo)}</label><input id="rf-${esc(nombre)}" class="reg-entrada" type="${tipo}" name="${esc(nombre)}" value="${esc(valor)}" autocomplete="off"${extra}>${glosa ? `<span class="reg-glosa">${esc(glosa)}</span>` : ""}</div>`;
}

/** El formulario: el préstamo nuevo, el día del traspaso y las tarjetas que pagó (con lo que pagó). */
function formulario(e) {
  const f = e.formulario ?? { prestamo: {}, fecha: "", tarjetas: [] };
  const p = f.prestamo ?? {};
  const elegida = (etq) => (f.tarjetas ?? []).find((t) => t.etiqueta === etq) ?? null;
  const tarjetas = e.tarjetas.length ? `<ul class="rf-tarjetas">${e.tarjetas.map((t, i) => {
    const el = elegida(t.etiqueta);
    const valor = el ? el.monto : pesosDeCentavos(t.deuda_centavos);
    return `<li class="rf-tarjeta" data-tarjeta="${esc(t.etiqueta)}"><label class="marcar"><input type="checkbox" name="tarjeta.${i}" value="${esc(t.etiqueta)}"${el ? " checked" : ""}><span><b>${esc(t.etiqueta)}</b><br><span class="reg-glosa">debes hoy ${esc(cifra(t.deuda_centavos))}</span></span></label><input class="reg-entrada" type="text" inputmode="decimal" name="monto.${i}" value="${esc(valor)}" aria-label="Lo que el préstamo pagó a ${esc(t.etiqueta)}"></li>`;
  }).join("")}</ul>` : `<div class="vacio">No tienes tarjetas vivas en tu registro: un refinanciamiento aquí liquida tarjetas.</div>`;
  return `<section class="reg-panel" aria-labelledby="rf-form-t"><h2 id="rf-form-t">El préstamo nuevo</h2>
<form method="post" action="${RUTAS.refinanciarSimular}">
<section class="reg-seccion primera"><div class="reg-campos">
${campo({ nombre: "etiqueta", rotulo: "¿Cómo le dices?", valor: p.etiqueta, glosa: "Su nombre en el tablero. Después no se cambia.", ancho: true })}
${campo({ nombre: "institucion", rotulo: "¿Quién te prestó?", valor: p.institucion, glosa: "La carpeta donde llegarán sus estados de cuenta." })}
${campo({ nombre: "monto", rotulo: "¿Cuánto te prestaron?", valor: p.monto, glosa: "En pesos, como dice el contrato.", extra: ` inputmode="decimal"` })}
${campo({ nombre: "tasa", rotulo: "Tasa anual (%)", valor: p.tasa, extra: ` inputmode="decimal"` })}
${campo({ nombre: "plazo", rotulo: "Plazo (meses)", valor: p.plazo, extra: ` inputmode="numeric"` })}
${campo({ nombre: "dia_pago", rotulo: "Día del mes en que pagas", valor: p.dia_pago, extra: ` inputmode="numeric"` })}
${campo({ nombre: "fecha", rotulo: "¿Qué día pagó las tarjetas?", valor: f.fecha, tipo: "date", extra: ` max="${esc(e.hoy)}"` })}
</div>
<details class="reg-mas"${p.pago_mensual || p.contrato_fecha ? " open" : ""}><summary>¿Tienes el contrato a la mano?</summary><div class="reg-mas-cuerpo"><div class="reg-campos">
${campo({ nombre: "contrato_fecha", rotulo: "Contrato: ¿de qué fecha es?", valor: p.contrato_fecha, tipo: "date", extra: ` max="${esc(e.hoy)}"` })}
${campo({ nombre: "pago_mensual", rotulo: "Mensualidad del contrato", valor: p.pago_mensual, glosa: "Sin contrato déjala vacía: el plan la calcula con tasa y plazo.", extra: ` inputmode="decimal"` })}
</div><p class="reg-glosa">Con la fecha del contrato, tasa, plazo y mensualidad quedan como del contrato. Sin ella, todo es tu respuesta: su estado de cuenta lo confirmará después.</p></div></details>
</section>
<section class="reg-seccion"><h3>¿Qué tarjetas pagó?</h3><p class="reg-glosa">Marca cada tarjeta y lo que el préstamo le pagó. Lo que sobre del préstamo (comisiones o lo que te quedó) no cuenta como ingreso ni como gasto.</p>${tarjetas}</section>
<div class="reg-acciones"><button class="k-boton is-preview" type="submit">Simular el refinanciamiento</button></div>
</form>
</section>`;
}

/** Lo que el refinanciamiento cambia en tu tablero, antes → después (todo del MISMO modelo). */
function enTuTablero(s) {
  const a = s.antes;
  const d = s.despues;
  const filas = s.liquidaciones.map((l) => {
    const ta = a.tarjetas.find((t) => t.etiqueta === l.etiqueta);
    const td = d.tarjetas.find((t) => t.etiqueta === l.etiqueta);
    return renglon(l.etiqueta, `el préstamo le pagó ${cifra(l.centavos)}`, cifra(ta?.deuda_centavos ?? null), cifra(td?.deuda_centavos ?? null));
  });
  filas.push(renglon(s.etiqueta, "préstamo nuevo: lo que te prestaron", "—", cifra(d.prestamo?.deuda_centavos ?? null)));
  filas.push(renglon("Deuda en tarjetas", "", cifra(a.deuda_tarjetas_centavos), cifra(d.deuda_tarjetas_centavos)));
  filas.push(renglon("Deuda en préstamos", "", cifra(a.deuda_prestamos_centavos), cifra(d.deuda_prestamos_centavos)));
  filas.push(renglon("Deuda total", "se muda de las tarjetas al préstamo", cifra(a.deuda_total_centavos), cifra(d.deuda_total_centavos)));
  filas.push(renglon("Lo que pagas este mes", "", cifra(a.exigido_mes_centavos), cifra(d.exigido_mes_centavos)));
  filas.push(renglon("Lo que queda del mes", "el traspaso no sale de tu caja", cifra(a.queda_mes_centavos), cifra(d.queda_mes_centavos)));
  const pr = d.prestamo;
  if (pr) {
    const venc = pr.proximo_vencimiento ? `primer pago el ${fechaCorta(pr.proximo_vencimiento)}` : "sin fecha en tu calendario";
    filas.push(renglon("Mensualidad nueva", venc, null, cifra(pr.mensualidad_centavos)));
  }
  if (s.libre_antes || s.libre_despues) filas.push(renglon("Libre de deudas", "", libre(s.libre_antes), libre(s.libre_despues)));
  return `<p class="reg-ceja">En tu tablero</p><ul class="reg-cambios">${filas.join("")}</ul>`;
}

/** «De dónde sale cada cifra»: la derivación, en palabras (sin ids). */
function deDonde(s) {
  const resto = s.resto_centavos > 0 ? `<li>Del préstamo sobran ${esc(cifra(s.resto_centavos))} (comisiones, seguro o lo que te quedó): no es ingreso ni gasto, y no baja ninguna tarjeta.</li>` : "";
  return `<details class="reg-mas"><summary>De dónde sale cada cifra</summary><div class="reg-mas-cuerpo"><ul>
<li>Cada tarjeta baja por lo que el préstamo le pagó: queda marcada como «ya lo pagué» por traspaso, del ${esc(fechaCorta(s.fecha))}. Esa marca no sale de lo que tienes para el mes.</li>
<li>El préstamo entra con lo que te prestaron (${esc(cifra(s.prestamo_centavos))}), ${s.con_contrato ? "con tasa y plazo del contrato" : "con tasa y plazo como tu respuesta"}. Su mensualidad la calcula el plan con tasa y plazo y entra a tu calendario el día que pagas.</li>
<li>La deuda no desaparece: se muda. Lo pagado a las tarjetas suma ${esc(cifra(s.liquidado_centavos))}.</li>
<li>Mientras el préstamo sea tu respuesta, el panel de deuda del tablero lo pide como dato por verificar; su estado de cuenta lo confirma en su ficha.</li>
${resto}
<li>Cuando llegue el estado de cuenta de cada tarjeta, su abono se casa con la marca y deja de restarse aparte; el del préstamo confirma sus datos en su ficha. Así nada se cuenta dos veces.</li>
</ul></div></details>`;
}

/** Los ocultos que repiten lo tecleado para que «Guardar» vuelva a simular EXACTAMENTE lo que viste. */
function ocultosDeFormulario(f) {
  const p = f.prestamo ?? {};
  return ["etiqueta", "institucion", "monto", "tasa", "plazo", "dia_pago", "pago_mensual", "contrato_fecha"].map((k) => oculto(k, p[k] ?? "")).join("")
    + oculto("fecha", f.fecha ?? "")
    + (f.tarjetas ?? []).map((t, i) => `${oculto(`tarjeta.${i}`, t.etiqueta)}${oculto(`monto.${i}`, t.monto)}`).join("");
}

function panelSimulado(e, s) {
  return `<section class="reg-panel reg-efecto" aria-labelledby="rf-ef-t"><div class="reg-cab"><h2 id="rf-ef-t">Antes de guardar</h2><span class="reg-tag calc">simulado</span></div>
<p class="reg-sim-t">${esc(s.etiqueta)} liquidaría ${s.liquidaciones.length} ${s.liquidaciones.length === 1 ? "tarjeta" : "tarjetas"}</p>
${enTuTablero(s)}
${deDonde(s)}
<form method="post" action="${RUTAS.refinanciarGuardar}">${ocultosDeFormulario(e.formulario ?? {})}${oculto("token", s.token)}<button class="k-boton is-filled" type="submit">Guardar el refinanciamiento</button></form>
<p class="reg-glosa">Se deshace desde esta misma pantalla. El botón está atado a lo que ves: si tu libro cambia antes de que lo toques, no guarda nada y te lo dice.</p>
</section>`;
}

function panelRechazo(s, titulo = "Antes de guardar") {
  const clase = s.huecos?.[0]?.clase ?? "refinanciamiento-rechazado";
  return `<section class="reg-panel reg-efecto" aria-labelledby="rf-ef-t"><h2 id="rf-ef-t">${esc(titulo)}</h2>
<div class="reg-malo" role="alert" data-hueco="${esc(clase)}"><p class="reg-malo-t">✗ No se hizo nada</p>
<ul>${s.errores.map((x) => `<li data-error="${esc(x.cat)}">${esc(x.glosa)}</li>`).join("")}</ul></div>
${clase === "refinanciamiento-rechazado" ? "" : (s.huecos ?? []).map(bloqueHueco).join("")}
</section>`;
}

const VACIO = `<section class="reg-panel reg-efecto" aria-labelledby="rf-ef-t"><h2 id="rf-ef-t">Antes de guardar</h2>
<div class="vacio"><b>Nada se guarda todavía.</b> Llena el préstamo, marca las tarjetas que pagó y toca <b>Simular el refinanciamiento</b>: aquí verás cómo cambia tu tablero.</div>
</section>`;

/** Deshacer, simulado: lo que se retira y cómo vuelve tu tablero. */
function panelDeshacer(s) {
  const a = s.antes;
  const d = s.despues;
  const filas = s.tarjetas.map((t) => renglon(t.etiqueta, "vuelve a deber lo de antes", cifra(a.tarjetas.find((x) => x.etiqueta === t.etiqueta)?.deuda_centavos ?? null), cifra(d.tarjetas.find((x) => x.etiqueta === t.etiqueta)?.deuda_centavos ?? null)));
  filas.push(renglon("Deuda total", "", cifra(a.deuda_total_centavos), cifra(d.deuda_total_centavos)));
  return `<section class="reg-panel reg-efecto" aria-labelledby="rf-ef-t"><div class="reg-cab"><h2 id="rf-ef-t">Antes de deshacer</h2><span class="reg-tag calc">simulado</span></div>
<p class="reg-sim-t">Deshacer el refinanciamiento de ${esc(s.etiqueta)}</p>
<p class="reg-glosa">No se borra nada: las marcas de las tarjetas se retiran${s.vivo ? " y el préstamo se retira (se reactiva desde «Retiradas» en Tu registro)" : ""}. Quedan como historia.</p>
<p class="reg-ceja">En tu tablero</p><ul class="reg-cambios">${filas.join("")}</ul>
<form method="post" action="${RUTAS.refinanciarDeshacerGuardar}">${oculto("prestamo", s.etiqueta)}${oculto("token", s.token)}<button class="k-boton is-filled" type="submit">Deshacer el refinanciamiento</button></form>
</section>`;
}

/** Los refinanciamientos ya registrados: cada tarjeta con el estado de su marca y «Deshacer». */
function registrados(e) {
  if (!e.refinanciamientos.length) return "";
  const items = e.refinanciamientos.map((g) => {
    const tarjetas = g.tarjetas.map((t) => `<li data-marca="${esc(t.etiqueta)}"><b>${esc(t.etiqueta)}</b> · ${esc(cifra(t.centavos))} · ${esc(fechaCorta(t.fecha))}<br><span class="reg-glosa">${esc(t.glosa)}</span></li>`).join("");
    const glosa = g.vivo ? `préstamo de ${cifra(g.prestamo_centavos)}; liquidó ${cifra(g.liquidado_centavos)}` : "el préstamo ya no está vivo en tu registro: sus marcas no bajan ninguna tarjeta";
    return `<li data-refinanciamiento="${esc(g.prestamo)}"><span><span class="reg-nombre">${esc(g.prestamo)}</span><br><span class="reg-glosa">${esc(glosa)}</span></span><ul>${tarjetas}</ul>
<form method="post" action="${RUTAS.refinanciarDeshacerSimular}">${oculto("prestamo", g.prestamo)}<button class="reg-sec reg-chico" type="submit">Deshacer</button></form></li>`;
  }).join("");
  return `<section class="reg-panel" aria-labelledby="rf-hecho-t"><h2 id="rf-hecho-t">Los que ya registraste</h2><ul class="rf-hecho">${items}</ul></section>`;
}

/** El acuse de un refinanciamiento guardado o deshecho, en «tú» (lo arma el despacho con el plan). */
export function textoDeRefinanciamiento(plan) {
  if (plan.accion === "refinanciar.deshacer") return `✓ Deshiciste el refinanciamiento de ${plan.etiqueta}: las tarjetas vuelven a su deuda y queda como historia.`;
  const n = plan.liquidaciones.length;
  return `✓ Registraste ${plan.etiqueta}: liquidó ${n} ${n === 1 ? "tarjeta" : "tarjetas"}. Cuando lleguen sus estados de cuenta, se confirman solos.`;
}

export function paginaRefinanciar(e) {
  const cabecera = cabeceraDeRegistro({ ceja: "Préstamo nuevo", titulo: "Registrar un refinanciamiento", volver: "← Tu registro", href: RUTAS.registro });
  const efecto = e.deshacer ? (e.deshacer.ok ? panelDeshacer(e.deshacer) : panelRechazo(e.deshacer, "Antes de deshacer"))
    : !e.simulacion ? VACIO : e.simulacion.ok ? panelSimulado(e, e.simulacion) : panelRechazo(e.simulacion);
  const con = e.simulacion || e.deshacer;
  const cuerpo = `<div class="registro">
<div class="reg-mesa${con ? " con-sim" : ""}">
${formulario(e)}
${efecto}
</div>
${registrados(e)}
</div>`;
  return pagina({
    actual: "refinanciar",
    titulo: "finco · refinanciamiento", encabezado: "Registrar un refinanciamiento", cabecera, css: `${CSS_REGISTRO}\n${CSS_FICHA}\n${CSS_REFINANCIAR}`,
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}
