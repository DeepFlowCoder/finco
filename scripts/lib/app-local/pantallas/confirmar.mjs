// app-local/pantallas/confirmar — el paso «Confirmar» de UNA cuenta (PP7, recibo 0418;
// SPEC-onboarding§puesta-a-punto, mockup aprobado del pivote, escena 4). Vista PURA.
//
//   · UNA TARJETA, UNA PREGUNTA: sólo aparecen los datos que la lista marca para esta cuenta. Cada
//     tarjeta se contesta con «Sí, es ese» o «Cambió»; «¿De dónde lo sacaste?» sale SÓLO al cambiar,
//     con los botones que admite `FUENTES_POR_CAMPO` (ya vienen en la tarjeta).
//   · «Sí, es ese» re-declara: queda como tu palabra de hoy y NO fabrica un ✓ (lo dice la
//     simulación y el acuse).
//   · LA DIFERENCIA, LADO A LADO: si el documento y tu respuesta no coinciden, los dos valores con
//     «Usar el del …» y «Mantener el mío» (`ACTOS_DE_RESOLUCION`, C05/C06).
//   · Lo que sólo trae el estado de cuenta no se pregunta: es otro paso. Lo que no es un dato de una
//     pregunta (titular, vínculo, documento) conserva su acto de siempre.
//
// Nada se calcula ni se juzga acá: las tarjetas llegan compuestas (`paso-confirmar.mjs`) y los
// planes con su token los arman los actos de siempre (`registro`, `dato`). Los nombres salen de
// `nombres-del-hogar`; las clases llevan el prefijo `cnf-` (las de la hoja base y `.tablero` chocan).

import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, oculto } from "./marco.mjs";
import { CSS_REGISTRO, cabeceraDeRegistro, monto, botonDeFicha, hrefDePuesta, glosaDeTarea, accionDeTarea, papelDicho } from "./registro.mjs";
import { nombreDeCampo, nombreDeFuente, nombreDeEntidad, fechaCorta } from "../../nombres-del-hogar.mjs";
import { DEUDA_DE_HOY } from "../../paso-confirmar.mjs";

export const CSS_CONFIRMACION = `
.cnf-pasos{list-style:none;display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;font-size:13px;color:var(--suave)}
.cnf-pasos li{display:flex;align-items:center;gap:6px;min-height:28px}
.cnf-pasos li::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--linea)}
.cnf-pasos li.pendiente::before{background:var(--t-ojo)}
.cnf-pasos li.aqui{color:var(--tinta);font-weight:700}
.cnf-pasos li.aqui::before{background:var(--acento)}
.cnf-lead{font-family:var(--t-display);font-size:24px;font-weight:700;line-height:1.25;margin:0}
.cnf-tarjeta{gap:10px}
.cnf-q{font-size:var(--t-md);font-weight:700;line-height:1.3;margin:0}
.cnf-de{font-size:13px;color:var(--suave);line-height:1.4;margin:0}
.cnf-v{font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-size:var(--t-xl);font-weight:600;margin:0;overflow-wrap:anywhere}
.cnf-par{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.cnf-obs{border:1px solid var(--linea);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:4px;min-width:0}
.cnf-obs.usado{border-color:var(--t-ojo);box-shadow:inset 0 0 0 1px var(--t-ojo)}
.cnf-obs .cnf-v{font-size:var(--t-xl)}
.cnf-cambia summary{min-height:44px;display:inline-flex;align-items:center;font-size:14px;font-weight:600;color:var(--acento);cursor:pointer}
.cnf-cambia .cnf-form{margin-top:8px}
.cnf-form{display:flex;flex-direction:column;gap:12px}
.cnf-form .reg-acciones{margin-top:2px}
.cnf-fuentes{display:flex;flex-direction:column;gap:8px;border:0;margin:0;padding:0}
.cnf-fuentes legend{font-size:14px;font-weight:600;margin-bottom:6px;padding:0}
.cnf-sim{border-color:var(--t-acento)}
.cnf-hecho-cele{display:flex;gap:12px;align-items:center}
.cnf-hecho-cele .sello{width:40px;height:40px;border-radius:50%;background:var(--t-acento-suave);color:var(--t-acento-texto);display:grid;place-items:center;font-weight:700;font-size:var(--t-lg);flex:none}
.cnf-origen{list-style:none;margin:0;padding:0}
.cnf-origen li{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:4px 12px;padding:8px 0;border-top:1px solid var(--linea);font-size:14px}
.cnf-origen li:first-child{border-top:0}
.cnf-origen .o{font-size:var(--t-xs);color:var(--suave);text-align:right}
@media (max-width:620px){.cnf-par{grid-template-columns:minmax(0,1fr)}.cnf-origen li{grid-template-columns:minmax(0,1fr)}.cnf-origen .o{text-align:left}.cnf-v{font-size:var(--t-xl)}}
`.trim();

const NOMBRE_DE_PASO = { estados: "Estados", "saldo-hoy": "Saldo de hoy", confirmar: "Confirmar" };
const ORDEN_DE_PASOS = ["estados", "saldo-hoy", "confirmar"];

/** El valor dicho para leer («$30,000» · «48 %» · «sin intereses» · «el 9»). */
function valorDicho(entidad, t, v = t.valor) {
  if (v == null || String(v).trim() === "") return "falta dato";
  if (t.forma === "importe") return Number.isInteger(v) ? monto(v) : `$${v}`;
  if (t.forma === "pct") return entidad === "prestamo" && Number(v) === 0 ? "sin intereses" : `${v} %`;
  if (t.forma === "dia") return `el ${v}`;
  return String(v);
}
/** El valor como se teclea en la entrada (los importes, sin «$»). */
const valorParaEntrada = (t) => (t.valor == null ? "" : t.forma === "importe" && Number.isInteger(t.valor) ? monto(t.valor).replace(/^\$/, "") : String(t.valor));

/** La glosa del origen de un dato con valor, en palabras (presentación, no juicio). */
function glosaDeOrigen(t) {
  const o = t.origen;
  if (!t.verificable) return "Es tu palabra: este dato no lleva papel.";
  if (!o) return "Lo tecleaste alguna vez; ningún papel lo ha confirmado todavía.";
  const cuando = o.fecha ? `, ${fechaCorta(o.fecha)}` : "";
  if (o.estado === "verificado") return `✓ ${nombreDeFuente(o.fuente, { minuscula: true })}${cuando}.`;
  if (o.estado === "solo-declarado") return `Tu palabra${cuando} · ningún papel lo ha confirmado.`;
  if (o.estado === "vencido" && o.fuente === "declarado") return `Tu palabra${cuando} · ya pasó un tiempo: confírmala de nuevo.`;
  if (o.estado === "vencido") return `⏰ ${nombreDeFuente(o.fuente, { minuscula: true })}${cuando} · ya venció: confírmalo con uno nuevo.`;
  return "Sin papel todavía.";
}

/** Los ocultos comunes de toda tarjeta (la identidad de la cuenta y la vuelta, en el cuerpo). */
const ocultosDeCuenta = (e, t) => `${oculto("entidad", e.entidad)}${oculto("etiqueta", e.etiqueta)}${oculto("bandera", t.bandera)}${e.de ? oculto("de", e.de) : ""}`;

/** «¿De dónde lo sacaste?»: los botones que admite el dato, y la fecha SÓLO de los papeles con corte. */
function fuentesDeTarjeta(e, t) {
  if (!t.fuentes.length) return `<p class="reg-glosa">Es tu palabra: este dato no lleva papel.</p>`;
  const radios = t.fuentes.map((f) => `<label class="reg-op marcar"><input type="radio" name="f.${esc(t.bandera)}" value="${esc(f.id)}"><span><b>${esc(nombreDeFuente(f.id))}</b></span></label>`).join("");
  const fechas = t.fuentes.filter((f) => f.con_fecha).map((f) => {
    const rotulo = f.id === "estado-de-cuenta" ? "¿De qué corte es tu estado?" : "¿De qué fecha es tu contrato?";
    return `<div class="reg-campo"><label class="reg-campo-t" for="fecha-${esc(f.id)}-${esc(t.bandera)}">${esc(rotulo)}</label><input id="fecha-${esc(f.id)}-${esc(t.bandera)}" class="reg-entrada fecha-e" type="date" name="fecha.${esc(f.id)}" max="${esc(e.hoy)}"><span class="reg-glosa">La marca lleva la fecha del papel, no la de hoy. Sólo si lo confirmas con ese papel.</span></div>`;
  }).join("");
  return `<fieldset class="cnf-fuentes"><legend>¿De dónde lo sacaste?</legend>${radios}</fieldset>${fechas}`;
}

/** El formulario de «Cambió» (y el de un dato que falta): entrada, fuentes por botones y simular. */
function formDeCambio(e, t, { conValor }) {
  const id = `v-${t.bandera}`;
  const modo = t.forma === "importe" || t.forma === "pct" ? ` inputmode="decimal"` : t.forma === "dia" || t.forma === "num" ? ` inputmode="numeric"` : "";
  const entrada = t.forma === "importe"
    ? `<span class="reg-pesos"><input id="${id}" class="reg-entrada cifra-e" type="text" name="v.${esc(t.bandera)}" value="${esc(valorParaEntrada(t))}" autocomplete="off"${modo}></span>`
    : `<input id="${id}" class="reg-entrada${t.forma === "texto" ? "" : " cifra-e"}${t.forma === "dia" || t.forma === "num" || t.forma === "pct" ? " corta" : ""}" type="text" name="v.${esc(t.bandera)}" value="${esc(valorParaEntrada(t))}" autocomplete="off"${modo}>`;
  return `<form method="post" action="${RUTAS.registroConfirmarSimular}" class="cnf-form">${ocultosDeCuenta(e, t)}${oculto("respuesta", "cambio")}
<label class="reg-campo-t" for="${id}">${conValor ? "¿Cuál es el valor nuevo?" : "¿Cuál es el valor?"}</label>${entrada}
${fuentesDeTarjeta(e, t)}
<div class="reg-acciones"><button type="submit">Simular</button><span class="reg-glosa">Simular no guarda nada.</span></div>
</form>`;
}

/** «Sí, es ese»: re-declarar el MISMO valor con tu palabra de hoy. Nunca fabrica un ✓. */
function formDeSi(e, t) {
  return `<form method="post" action="${RUTAS.registroConfirmarSimular}">${ocultosDeCuenta(e, t)}${oculto("respuesta", "si")}${oculto(`v.${t.bandera}`, valorParaEntrada(t))}${oculto(`f.${t.bandera}`, "declarado")}<button type="submit">Sí, es ese</button></form>`;
}

function tarjetaDeValor(e, t) {
  const nombre = nombreDeCampo(e.entidad, t.bandera);
  const cambio = formDeCambio(e, t, { conValor: true });
  // P5: contestado y esperando papel, dice cuál lo confirmaría.
  const papel = t.espera_papel ? `<p class="cnf-de" data-papel>Lo confirma ${esc(papelDicho(t.papel))}; mientras, cuenta como contestado.</p>` : "";
  return `<section class="reg-panel cnf-tarjeta" data-tarjeta="valor" data-campo="${esc(t.campo)}" data-pendiente="${esc(t.clave)}"${t.espera_papel ? " data-espera-papel" : ""}>
<p class="cnf-q">${esc(nombre)}</p><p class="cnf-de">${esc(glosaDeOrigen(t))}</p>${papel}<p class="cnf-v">${esc(valorDicho(e.entidad, t))}</p>
${t.si ? `<div class="reg-acciones">${formDeSi(e, t)}<details class="cnf-cambia"><summary>Cambió</summary>${cambio}</details></div>` : cambio}
${e.simulacion && e.simulacion.bandera === t.bandera ? panelDeSimulacion(e) : ""}
</section>`;
}

function tarjetaDeVacia(e, t) {
  const nombre = nombreDeCampo(e.entidad, t.bandera);
  return `<section class="reg-panel cnf-tarjeta" data-tarjeta="vacia" data-campo="${esc(t.campo)}" data-pendiente="${esc(t.clave)}">
<p class="cnf-q">${esc(nombre)}</p><p class="cnf-de">Falta este dato.</p>
${formDeCambio(e, t, { conValor: false })}
${e.simulacion && e.simulacion.bandera === t.bandera ? panelDeSimulacion(e) : ""}
</section>`;
}

/**
 * «¿CUÁNTO DEBES HOY?» (D1, recibo 0423): lo dices sin esperar el próximo estado. Cuenta desde ya, sin
 * ✓, y el papel que lo cubra lo valida o te muestra la diferencia. Es una respuesta de memoria por la
 * puerta de siempre (`registro`, `f.<bandera>=declarado`), con su «Antes de guardar».
 */
function tarjetaDeDeudaHoy(e, t) {
  const id = `v-dh-${t.bandera}`;
  const estado = t.tuya ? `Lo dijiste el ${fechaCorta(t.tuya.fecha)}: cuenta desde ya, sin ✓, y espera ${papelDicho(t.tuya.papel)}.`
    : t.valor == null ? "Todavía no hay ninguna cifra de lo que debes." : glosaDeOrigen({ ...t, verificable: true });
  return `<section class="reg-panel cnf-tarjeta" id="cnf-deuda-hoy" data-tarjeta="deuda-hoy" data-campo="${esc(t.campo)}">
<p class="cnf-q">¿Cuánto debes hoy?</p><p class="cnf-de">Si cambió mucho desde tu último estado (por ejemplo, consolidaste deudas con un préstamo), dilo aquí sin esperar el siguiente: cuenta desde ya y ${esc(papelDicho(t.papel))} lo valida o te muestra la diferencia.</p>
${t.valor != null ? `<p class="cnf-v">${esc(valorDicho(e.entidad, t))}</p>` : ""}<p class="cnf-de" data-deuda-hoy="${t.tuya ? "tuya" : "papel"}">${esc(estado)}</p>
<form method="post" action="${RUTAS.registroConfirmarSimular}">${ocultosDeCuenta(e, t)}${oculto("respuesta", "cambio")}${oculto(`f.${t.bandera}`, "declarado")}
<div class="cnf-form"><label class="reg-campo-t" for="${id}">Lo que debes hoy</label><span class="reg-pesos"><input id="${id}" class="reg-entrada cifra-e" type="text" name="v.${esc(t.bandera)}" value="" autocomplete="off" inputmode="decimal"></span>
<div class="reg-acciones"><button type="submit">Simular</button><span class="reg-glosa">Simular no guarda nada. Es tu palabra: no gana ✓.</span></div></div>
</form>
${e.simulacion && e.simulacion.bandera === t.bandera ? panelDeSimulacion(e) : ""}
</section>`;
}

/** El rótulo de un lado de la diferencia: «Estado de cuenta · 7 nov» · «Tu respuesta · 3 sep». */
function rotuloDeLado(o) {
  if (o.canal === "documento") return `${nombreDeFuente(o.fuente)}${o.fecha ? ` · ${fechaCorta(o.fecha)}` : ""}`;
  if (o.canal === "no-documentado") return "Lo de antes · origen no documentado";
  return `Tu respuesta${o.fecha ? ` · ${fechaCorta(o.fecha)}` : ""}`;
}

function tarjetaDeDiferencia(e, t) {
  const d = t.diferencia;
  const nombre = nombreDeCampo(e.entidad, t.bandera);
  const papel = d.documento.canal === "documento" ? nombreDeFuente(d.documento.fuente, { minuscula: true }) : "documento";
  const lado = (o, usado, glosa) => `<div class="cnf-obs${usado ? " usado" : ""}"><p class="cnf-de">${esc(rotuloDeLado(o))}</p><p class="cnf-v">${esc(valorDicho(e.entidad, t, o.valor))}</p><p class="cnf-de">${esc(glosa)}</p></div>`;
  const formDe = (acto, observacion, texto, clase = "") => `<form method="post" action="${RUTAS.registroConfirmarDatoSimular}">${oculto("entidad", e.entidad)}${oculto("etiqueta", e.etiqueta)}${oculto("bandera", t.bandera)}${oculto("acto", acto)}${oculto("observacion", String(observacion))}${e.de ? oculto("de", e.de) : ""}<button${clase ? ` class="${clase}"` : ""} type="submit">${esc(texto)}</button></form>`;
  return `<section class="reg-panel cnf-tarjeta" data-tarjeta="diferencia" data-campo="${esc(t.campo)}" data-pendiente="${esc(t.clave)}">
<p class="cnf-q">${esc(nombre)}</p><p class="cnf-de">El documento y tu respuesta no coinciden. ¿Cuál usamos?</p>
<div class="cnf-par">${lado(d.documento, false, "Encontrado en el documento. No cambió tu dato sin avisar.")}${lado(d.respuesta, true, "Es el que se usa por ahora, sin ✓; sigue conservado.")}</div>
<div class="reg-acciones">${formDe("usar-documento", d.documento.id, `Usar el del ${papel}`)}${formDe("mantener-respuesta", d.respuesta.id, "Mantener el mío", "reg-sec")}</div>
${e.dato_sim && e.dato_sim.bandera === t.bandera ? panelDeDatoSimulado(e, t) : ""}
</section>`;
}

function tarjetaDeTarea(e, t) {
  const pendiente = { ...t.tarea, clave: t.clave };
  return `<section class="reg-panel cnf-tarjeta" data-tarjeta="tarea" data-pendiente="${esc(t.clave)}">
<p class="cnf-q">${esc(glosaDeTarea(pendiente))}</p>
<div class="reg-acciones">${accionDeTarea(pendiente, e.de ?? "todo", { texto: "Continuar" })}</div>
</section>`;
}

// ── «Antes de guardar» ───────────────────────────────────────────────────────────────────────────

/** Lo que dice la marca de un dato simulado: «✓ estado de cuenta, 3 oct» · «de memoria» · «tu palabra». */
function marcaDicha(s, campo) {
  const m = (s.marcas ?? []).find((x) => x.campo === campo);
  if (!m) return "tu palabra · no lleva papel";
  if (m.fuente === "declarado") return "de memoria";
  return `✓ ${nombreDeFuente(m.fuente, { minuscula: true })}, ${fechaCorta(m.fecha)}`;
}

function renglonConfirmar(que, glosa, antes, despues) {
  const ad = antes == null ? `<span class="desp">${esc(despues)}</span>`
    : despues == null || despues === antes ? `<span class="igual">${esc(antes)} · igual</span>`
      : `<span class="antes">${esc(antes)}</span><span class="fl">→</span><span class="desp">${esc(despues)}</span>`;
  return `<li class="reg-cambio"><span class="que"><b>${esc(que)}</b>${glosa ? `<br>${esc(glosa)}` : ""}</span><span class="ad">${ad}</span></li>`;
}

/** Los ocultos que llevan lo simulado al botón de guardar (la identidad y lo tecleado, en el cuerpo). */
function ocultosDelPedido(e, s) {
  return [oculto("entidad", e.entidad), oculto("etiqueta", e.etiqueta), oculto("respuesta", s.respuesta), oculto("bandera", s.bandera),
    e.de ? oculto("de", e.de) : "",
    ...Object.entries(s.pedido.valores ?? {}).map(([k, v]) => oculto(`v.${k}`, v)),
    ...Object.entries(s.pedido.fuentes ?? {}).map(([k, v]) => oculto(`f.${k}`, v)),
    ...Object.entries(s.pedido.fechas ?? {}).map(([k, v]) => oculto(`fecha.${k}`, v))].join("");
}

/** Lo que pasa con cada dato que se resuelve entre fuentes, dicho antes de guardar (I5/I6). */
function glosaDeDatoSimulado(e, d) {
  const nombre = nombreDeCampo(e.entidad, d.bandera);
  if (d.historia) return `${nombre}: ese papel es más viejo que el que ya rige; se guarda como historia y no cambia el dato.`;
  if (d.despues === "diferencia") return `${nombre}: el documento dice otra cosa que lo que se usa; no se cambia sin que elijas.`;
  // D1 (recibo 0423): lo que debes hoy, dicho de memoria, cuenta ya y espera el papel que lo cubra.
  if (DEUDA_DE_HOY[e.entidad] === d.campo && ["ajuste", "declarada"].includes(d.despues)) return `${nombre}: cuenta desde ya como lo que debes hoy, sin ✓; el papel que lo cubra lo valida o te muestra la diferencia.`;
  if (d.despues === "ajuste") return `${nombre}: queda como tu ajuste, por revisar con un papel.`;
  if (d.despues === "confirmada") return `${nombre}: coincide con lo que ya estaba; queda una sola cifra con el ✓ del papel.`;
  return null;
}

function panelDeSimulacion(e) {
  const s = e.simulacion;
  if (!s.ok) {
    return `<div class="reg-malo" role="alert" data-hueco="${esc(s.huecos[0]?.clase ?? "registro-rechazado")}"><p class="reg-malo-t">✗ No se guardó nada</p><ul>${s.errores.map((x) => `<li data-error="${esc(x.cat)}">${esc(x.glosa)}</li>`).join("")}</ul></div>`;
  }
  const nombre = nombreDeCampo(e.entidad, s.bandera);
  const campo = s.pedido.valores ? Object.keys(s.pedido.valores)[0] : null;
  const tarjeta = [...e.tarjetas, e.deuda_hoy].find((t) => t?.bandera === s.bandera);
  const titulo = s.respuesta === "si" ? `Confirmarías ${nombre} como tu palabra de hoy` : `Guardarías ${nombre}`;
  const detalle = s.detalle.find((x) => x.bandera === s.bandera);
  const fila = s.respuesta === "si"
    ? renglonConfirmar(nombre, marcaDicha(s, detalle?.campo ?? campo), tarjeta ? valorDicho(e.entidad, tarjeta) : null, null)
    : renglonConfirmar(nombre, marcaDicha(s, detalle?.campo ?? campo), detalle && tarjeta ? valorDicho(e.entidad, tarjeta, detalle.antes) : null, detalle && tarjeta ? valorDicho(e.entidad, tarjeta, detalle.despues) : null);
  const glosa = s.respuesta === "si" ? "Queda como tu palabra de hoy: no gana ✓ — eso lo da un papel." : "";
  const datos = (s.datos ?? []).map((d) => glosaDeDatoSimulado(e, d)).filter(Boolean).map((t) => `<p class="reg-glosa" data-dato-sim>${esc(t)}</p>`).join("");
  const pierde = (s.pierde ?? []).map((campo) => `<div class="reg-pierde" role="note" data-pierde="${esc(campo)}"><p class="reg-pierde-t">⚠ ${esc(nombreDeCampo(e.entidad, campo))} pierde su ✓</p><p>Guardado de memoria queda «declarado» hasta que un papel lo confirme otra vez.</p></div>`).join("");
  return `<section class="reg-panel cnf-sim" aria-labelledby="cnf-sim-t" data-sim="${esc(s.bandera)}"><div class="reg-cab"><h3 id="cnf-sim-t">Antes de guardar</h3><span class="reg-tag calc">simulado</span></div>
<p class="reg-sim-t">${esc(titulo)}</p>
<ul class="reg-cambios">${fila}</ul>
${glosa ? `<p class="reg-glosa">${esc(glosa)}</p>` : ""}${datos}${pierde}
<form method="post" action="${RUTAS.registroConfirmarGuardar}">${ocultosDelPedido(e, s)}${oculto("token", s.token)}<button class="k-boton is-filled" type="submit">Guardar</button></form>
<form method="post" action="${RUTAS.registroConfirmar}">${oculto("entidad", e.entidad)}${oculto("etiqueta", e.etiqueta)}${e.de ? oculto("de", e.de) : ""}<button class="reg-enlace" type="submit">No guardar</button></form>
<p class="reg-glosa">El botón está atado a lo que ves: si tu libro cambia antes de que lo toques, no guarda nada y te lo dice.</p>
</section>`;
}

/** «Antes de guardar» de un acto sobre la diferencia (usar el documento · mantener tu respuesta). */
function panelDeDatoSimulado(e, t) {
  const d = e.dato_sim;
  const nombre = nombreDeCampo(e.entidad, d.bandera);
  const papel = d.dato?.contra?.canal === "documento" ? nombreDeFuente(d.dato.contra.fuente, { minuscula: true }) : "documento";
  const titulo = d.acto === "usar-documento" ? `Usarías el del ${papel}` : "Mantendrías tu respuesta, en revisión";
  const glosa = d.acto === "usar-documento" ? "Tu respuesta queda guardada como historia. El ✓ lo da el papel sólo si este dato lo admite."
    : "La diferencia sigue a la vista y el dato no lleva ✓: un papel nuevo que coincida la cierra.";
  const fila = renglonConfirmar(nombre, d.acto === "usar-documento" ? "del documento" : "tu respuesta, sin ✓ mientras se revisa",
    valorDicho(e.entidad, t, d.antes.valor), valorDicho(e.entidad, t, d.despues.valor));
  return `<section class="reg-panel cnf-sim" aria-labelledby="cnf-sim-t" data-sim="${esc(d.bandera)}"><div class="reg-cab"><h3 id="cnf-sim-t">Antes de guardar</h3><span class="reg-tag calc">simulado</span></div>
<p class="reg-sim-t">${esc(titulo)}</p>
<ul class="reg-cambios">${fila}</ul>
<p class="reg-glosa">${esc(glosa)}</p>
<form method="post" action="${RUTAS.registroConfirmarDatoGuardar}">${oculto("entidad", e.entidad)}${oculto("etiqueta", e.etiqueta)}${oculto("bandera", d.bandera)}${oculto("acto", d.acto)}${d.observacion != null ? oculto("observacion", String(d.observacion)) : ""}${e.de ? oculto("de", e.de) : ""}${oculto("token", d.token)}<button class="k-boton is-filled" type="submit">${d.acto === "usar-documento" ? "Usar el documento" : "Mantener mi respuesta"}</button></form>
<form method="post" action="${RUTAS.registroConfirmar}">${oculto("entidad", e.entidad)}${oculto("etiqueta", e.etiqueta)}${e.de ? oculto("de", e.de) : ""}<button class="reg-enlace" type="submit">No guardar</button></form>
</section>`;
}

// ── «está al día» ────────────────────────────────────────────────────────────────────────────────

/** La procedencia de cada dato de la ficha, para «¿De dónde sale cada dato?». */
function procedenciaDe(e) {
  const filas = e.campos.filter((c) => c.valor != null && String(c.valor).trim() !== "").map((c) => {
    const o = c.origen;
    const texto = !c.verificable ? "Tu palabra · no lleva papel"
      : !o ? "Sin papel todavía"
        : o.estado === "verificado" ? `✓ ${nombreDeFuente(o.fuente)}${o.fecha ? `, ${fechaCorta(o.fecha)}` : ""}`
          : o.estado === "solo-declarado" ? `Tu palabra${o.fecha ? `, ${fechaCorta(o.fecha)}` : ""}`
            : o.estado === "vencido" ? `⏰ ${nombreDeFuente(o.fuente)}${o.fecha ? `, ${fechaCorta(o.fecha)}` : ""} · venció`
              : "Sin papel todavía";
    return `<li><span><b>${esc(nombreDeCampo(e.entidad, c.bandera))}</b></span><span class="o">${esc(texto)}</span></li>`;
  }).join("");
  return `<details class="reg-mas"><summary>¿De dónde sale cada dato?</summary><div class="reg-mas-cuerpo"><ul class="cnf-origen">${filas || `<li><span>Nada todavía</span></li>`}</ul></div></details>`;
}

function panelDeAlDia(e) {
  const volver = `<a class="pap-ir" href="${esc(hrefDePuesta(e.de))}">← Volver a Poner al día</a>`;
  // D1 (recibo 0424): al día = nada por contestar; lo que espera papel se dice, no se esconde.
  const espera = e.esperan ? `Nada por contestar. ${e.esperan === 1 ? "1 dato contestado espera" : `${e.esperan} datos contestados esperan`} papel (abajo).` : "Nada por contestar ni por traer.";
  return `<section class="reg-panel cnf-tarjeta" data-tarjeta="al-dia">
<div class="cnf-hecho-cele"><span class="sello">✓</span><div><h3 style="margin:0">${esc(e.etiqueta)} está al día</h3><p class="cnf-de">${esc(espera)}</p></div></div>
<div class="reg-acciones">${volver}</div>
${procedenciaDe(e)}
<details class="reg-mas"><summary>Ver todos los datos</summary><div class="reg-mas-cuerpo"><p class="reg-glosa">La ficha completa, para editar a mano (el CAT, las compras a meses, dar de baja).</p>${botonDeFicha({ entidad: e.entidad, modo: "editar", etiqueta: e.etiqueta, texto: `Abrir la ficha de ${e.etiqueta}`, clase: "reg-sec reg-chico" })}</div></details>
</section>`;
}

// ── la página ────────────────────────────────────────────────────────────────────────────────────

/** El acuse del guardado, en «tú»: «Sí» no presume un ✓ que no hay; «Cambió» nombra lo guardado. */
export function textoDeAcuseConfirmar(plan, { respuesta, bandera, papel = null }) {
  const nombre = nombreDeCampo(plan.entidad, bandera);
  if (respuesta === "si") {
    const confirmada = (plan.datos ?? []).some((d) => d.despues === "confirmada");
    // P5 (recibo 0425): contestar se nota — queda contestado y se nombra el papel que lo confirmaría.
    return confirmada
      ? `✓ ${nombre} de ${plan.etiqueta} coincide con tu papel: quedó confirmado.`
      : `✓ Anotado: ${nombre} de ${plan.etiqueta} quedó como tu palabra de hoy y ya cuenta como contestado — sin ✓: eso lo da un papel${papel ? `, ${papelDicho(papel)}` : ""}.`;
  }
  const n = plan.detalle.length;
  // D1 (recibo 0423): lo que debes hoy, de memoria: cuenta desde ya y espera su papel.
  const campo = DEUDA_DE_HOY[plan.entidad];
  if (n && campo === bandera && (plan.marcas ?? []).some((m) => m.campo === campo && m.fuente === "declarado")) {
    return `✓ Anotado lo que debes hoy de ${plan.etiqueta}: cuenta desde ya, sin ✓. El papel que lo cubra lo valida o te muestra la diferencia.`;
  }
  if (!n) return `✓ Confirmaste ${nombre} de ${plan.etiqueta} con su papel.`;
  return `✓ Guardaste «${nombre}» de ${plan.etiqueta}.`;
}

const TARJETA = { valor: tarjetaDeValor, vacia: tarjetaDeVacia, diferencia: tarjetaDeDiferencia, tarea: tarjetaDeTarea };

export function paginaConfirmar(e) {
  const pasos = `<ol class="cnf-pasos">${ORDEN_DE_PASOS.map((p) => `<li class="${p === "confirmar" ? "aqui" : e.pasos.includes(p) ? "pendiente" : ""}">${esc(NOMBRE_DE_PASO[p])}</li>`).join("")}</ol>`;
  const cabecera = cabeceraDeRegistro({ ceja: `Poner al día · ${nombreDeEntidad(e.entidad)}`, titulo: e.etiqueta, volver: "← Poner al día", href: hrefDePuesta(e.de) });
  const deudaHoy = e.deuda_hoy ? tarjetaDeDeudaHoy(e, e.deuda_hoy) : "";
  // P5 (recibo 0425): lo contestado baja a su grupo y dice qué papel lo confirmaría; la cabeza cuenta las dos cosas.
  const porContestar = e.tarjetas.filter((t) => !t.espera_papel), contestadas = e.tarjetas.filter((t) => t.espera_papel);
  const grupo = contestadas.length ? `<section class="reg-panel" aria-labelledby="cnf-espera-t" data-grupo="espera-papel"><div class="reg-cab"><h3 id="cnf-espera-t">Contestado · espera papel</h3><span class="reg-glosa">ya cuenta para «al día»; el tablero sólo confía en papel</span></div>
${contestadas.map((t) => TARJETA[t.tipo](e, t)).join("\n")}</section>` : "";
  const cabeza = porContestar.length
    ? `<p class="cnf-lead">Te faltan ${porContestar.length} por contestar${contestadas.length ? ` · ${contestadas.length} ${contestadas.length === 1 ? "espera" : "esperan"} papel` : ""}</p>` : "";
  const cuerpo = e.al_dia
    ? `<div class="registro">${pasos}${panelDeAlDia(e)}${grupo}${deudaHoy}</div>`
    : !e.tarjetas.length
      ? `<div class="registro">${pasos}<section class="reg-panel"><p><b>Este paso no tiene nada que confirmar.</b></p><p class="reg-glosa">La lista de Poner al día no marca ningún dato de ${esc(e.etiqueta)} aquí.</p><div class="reg-acciones"><a class="pap-ir" href="${esc(hrefDePuesta(e.de))}">← Volver a Poner al día</a></div></section>${deudaHoy}</div>`
      : `<div class="registro">${pasos}${cabeza}${porContestar.map((t) => TARJETA[t.tipo](e, t)).join("\n")}${grupo}${deudaHoy}</div>`;
  return pagina({
    actual: "registro",
    titulo: `finco · confirmar ${e.etiqueta}`, encabezado: e.etiqueta, cabecera,
    css: `${CSS_REGISTRO}\n${CSS_CONFIRMACION}`, cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}
