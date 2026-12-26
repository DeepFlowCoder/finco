// app-local/pantallas/ficha — LA FICHA de un préstamo, una tarjeta o una cuenta (Altas PR 3, recibo
// 0312). Vista PURA.
//
// Es la dirección A «La ficha» que el capitán eligió (2026-10-08, informe `finanzas-ux-diseno-altas`,
// versión ajustada tras la refutación): «La mesa» de categorizar aplicada a un registro.
//
// PP8 (recibo 0420): «Ver todos los datos» es el editor avanzado. Sin puntaje ni pendientes
// repetidos. Simular reveals each changed field's source and only the chosen paper's date. A new card also asks
// its source ONCE, above the figures.
// Se conserva el mismo pedido, token y acto de escritura, sin JavaScript.
//
// Nada se calcula ni se juzga acá: qué cambió, qué papel vale, qué se niega y qué diría el tablero
// vienen en el estado. Los nombres de cada cosa, dato y papel salen de `nombres-del-hogar`.

import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, oculto, bloqueHueco } from "./marco.mjs";
import { CSS_REGISTRO, cabeceraDeRegistro, monto, deQuien, botonDeFicha, ocultosDeVuelta, hrefDePuesta } from "./registro.mjs";
import { fechaLarga } from "../../fecha-palabras.mjs";
import { nombreDeEntidad, nombreDeCampo, nombreDeFuente, nombreDeCruce, fechaCorta, mesCorto, porQueSePide } from "../../nombres-del-hogar.mjs";

import { convertirCampo } from "../../onboarding-proyeccion.mjs";
import { normalizarImporte } from "../../juzgar-set.mjs";

export const CSS_FICHA = `
.reg-mesa{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:20px;align-items:start}
.reg-efecto{position:sticky;top:20px}
.reg-seccion{display:flex;flex-direction:column;gap:14px;padding-top:16px;border-top:1px solid var(--linea)}
.reg-seccion.primera{border-top:0;padding-top:0}
.reg-campos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.reg-campos.una{grid-template-columns:minmax(0,1fr)}
.reg-campos .ancho{grid-column:1/-1}
.reg-par{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px 16px;align-items:start}
.reg-campo{display:flex;flex-direction:column;gap:6px;min-width:0;margin:0}
.reg-campo-t{font-size:14px;font-weight:600;line-height:1.3;margin:0}
.reg-campo-t small{font-weight:400;color:var(--suave);font-size:var(--t-xs)}
.registro .reg-entrada{font:inherit;font-size:16px;line-height:1.3;min-height:44px;padding:9px 12px;border:1px solid var(--t-linea-fuerte);border-radius:10px;background:var(--t-sup);color:var(--t-tinta);width:100%;min-width:0;margin:0}
.registro .reg-entrada:focus{outline:2px solid var(--t-acento);outline-offset:1px}
.registro .reg-entrada:is(.cifra-e,.fecha-e,[inputmode=decimal],[inputmode=numeric],[type=date]){font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums}
.registro .reg-entrada.corta{max-width:140px}
.registro .reg-entrada.fecha-e{max-width:220px}
.registro .reg-entrada[readonly]{border-style:dashed;color:var(--t-suave)}
.reg-pesos{position:relative;display:block}
.reg-pesos::before{content:"$";position:absolute;left:12px;top:50%;transform:translateY(-50%);font-family:var(--t-cifra);font-weight:600;color:var(--suave);pointer-events:none;font-variant-numeric:tabular-nums}
.registro .reg-pesos .reg-entrada{padding-left:26px}
.reg-de-donde{display:flex;flex-direction:column;gap:4px}
.reg-de-donde .reg-campo-t{font-size:var(--t-xs);color:var(--suave)}
.registro .reg-de-donde select{min-height:44px;font-size:14px}
/* A new card shows each paper's date only once that paper is picked (shared or per figure); no JavaScript. */
.registro .reg-fecha-condicional{display:none}
.registro form:has(option[value="estado-de-cuenta"]:checked) :is(.reg-seccion.reg-fecha-condicional,.reg-campo[data-papel="estado-de-cuenta"]),
.registro form:has(option[value="contrato"]:checked) :is(.reg-seccion.reg-fecha-condicional,.reg-campo[data-papel="contrato"]){display:flex}
.registro label.reg-op{display:flex;gap:12px;align-items:flex-start;min-height:56px;white-space:normal;padding:12px 14px;border:1px solid var(--t-linea-fuerte);border-radius:12px;background:var(--caja);cursor:pointer;margin:0}
.registro .reg-op input{accent-color:var(--acento);margin:3px 0 0;width:18px;height:18px;flex:none}
.reg-op:has(input:checked){border-color:var(--acento);box-shadow:inset 0 0 0 1px var(--acento)}
.reg-op b{display:block;font-weight:600}
.reg-op>span{min-width:0;display:flex;flex-direction:column;gap:2px}
.reg-interes{display:flex;flex-direction:column;gap:8px}
.reg-mini{display:flex;align-items:center;gap:8px;margin-top:8px}
.registro .reg-mini .reg-entrada{width:110px;flex:none;min-height:44px}
.reg-pide{border:1px dashed var(--t-ojo);border-radius:12px;padding:12px 14px;background:color-mix(in srgb,var(--t-ojo) 7%,transparent)}
.reg-pide .reg-entrada{border-color:var(--t-suave)}
.reg-pide-t{font-size:var(--t-xs);font-weight:700;color:var(--tinta)}
.reg-con-error .reg-entrada{border-color:var(--t-mal);box-shadow:inset 0 0 0 1px var(--t-mal)}
.reg-error{color:var(--t-mal-texto);font-size:13px;font-weight:600;line-height:1.35}
.reg-campo>.reg-tag,.reg-campo>.reg-origen{align-self:flex-start}
.reg-origen{font-size:var(--t-xs);color:var(--suave);line-height:1.4}
.reg-acciones{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center}
.reg-sim-t{font-family:var(--t-display);font-size:var(--t-lg);font-weight:700;line-height:1.25}
.reg-cambios{list-style:none;margin:0;padding:0}
.reg-cambio{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 14px;align-items:baseline;padding:10px 0;border-top:1px solid var(--linea)}
.reg-cambio:first-child{border-top:0}
.reg-cambio .que{font-size:13px;color:var(--suave);line-height:1.35}
.reg-cambio .que b{color:var(--tinta);font-weight:600;font-size:14px}
.reg-cambio .ad{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums;font-size:var(--t-md);text-align:right;white-space:nowrap}
.reg-cambio .antes,.reg-cambio .fl,.reg-cambio .igual{color:var(--suave)}
.reg-cambio .fl{margin:0 4px}
.reg-cambio .desp{font-weight:700}
.reg-efecto form button{width:100%}
.registro button.reg-enlace{background:transparent;border:0;color:var(--acento);padding:10px 0;font-size:14px;font-weight:600;text-align:left;width:auto}
.reg-efecto form:has(.reg-enlace) button{width:auto}
.reg-malo{border:1px solid var(--t-mal);border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:6px;font-size:13px;background:color-mix(in srgb,var(--t-mal) 5%,transparent)}
.reg-malo-t{font-weight:700;color:var(--t-mal-texto);font-size:14px}
.reg-malo ul{margin:0;padding-left:18px}
.reg-pierde{border:1px dashed var(--t-ojo);border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:6px;font-size:13px}
.reg-pierde-t{font-weight:700;color:var(--tinta);font-size:13px}
.reg-pierde ul{margin:0;padding-left:18px}
.registro details.reg-mas{border:0;border-top:1px solid var(--linea);border-radius:0;margin:0;background:transparent;overflow:visible}
.registro details.reg-mas[open]{padding-bottom:0}
.registro details.reg-mas>summary{min-height:44px;padding:0;font-size:14px;font-weight:600;color:var(--acento);gap:8px}
.reg-mas-cuerpo{padding:4px 0 12px;display:flex;flex-direction:column;gap:12px}
.reg-papeles{list-style:none;margin:0;padding:0}
.reg-papeles li{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:2px 12px;padding:8px 0;border-top:1px solid var(--linea);font-size:14px}
.reg-papeles li:first-child{border-top:0}
.reg-papeles .o{font-size:var(--t-xs);color:var(--suave);text-align:right}
.reg-baja{display:flex;flex-direction:column;gap:12px}
.reg-bajas{display:flex;flex-direction:column;gap:8px}
.registro label.reg-op.no{cursor:not-allowed;background:transparent;border-style:dashed;color:var(--suave)}
.reg-op.no b{color:var(--suave)}
.dato-dif{display:flex;flex-direction:column;gap:12px}
.dato-par{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.dato-obs{border:1px solid var(--linea);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:4px;min-width:0}
.dato-obs.usado{border-color:var(--t-ojo);box-shadow:inset 0 0 0 1px var(--t-ojo)}
.dato-v{font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-size:var(--t-xl);font-weight:600;margin:0;overflow-wrap:anywhere}
.dato-buscar{display:flex;flex-direction:column;gap:8px}
.dato-buscar ul{list-style:none;margin:0;padding:0}
.dato-buscar li{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;justify-content:space-between;padding:8px 0;border-top:1px solid var(--linea)}
.dato-buscar li:first-child{border-top:0}
@media (max-width:899px){.reg-mesa{grid-template-columns:minmax(0,1fr)}.reg-efecto{position:static}.reg-mesa.con-sim .reg-efecto{order:-1}}
@media (max-width:620px){.dato-par{grid-template-columns:minmax(0,1fr)}.reg-campos,.reg-par{grid-template-columns:minmax(0,1fr)}.reg-papeles li{grid-template-columns:minmax(0,1fr)}.reg-papeles .o{text-align:left}}
@media (max-width:520px){.reg-cambio{grid-template-columns:minmax(0,1fr)}.reg-cambio .ad{text-align:left;white-space:normal}}
`.trim();

// ── cómo se ve cada dato ─────────────────────────────────────────────────────────────────────────

/** La FORMA de cada dato en la ficha (presentación, no juicio): qué control y qué teclado. */
const FORMA = Object.freeze({
  "tasa": "pct", cat: "pct", corte: "dia", pago: "dia", "dia-pago": "dia", plazo: "num",
  titular: "titular", prioritaria: "casilla", institucion: "texto", msi: "texto", "cat-supuesto": "texto",
});
const formaDe = (c) => (c.importe ? "importe" : FORMA[c.bandera] ?? "texto");

/** Las secciones de cada ficha, en el orden del prototipo. `plegado` va en un `<details>`. */
const SECCIONES = Object.freeze({
  prestamo: [
    { titulo: "Lo básico", datos: ["titular", "institucion", "prioritaria"] },
    { titulo: "Cuánto debes", datos: ["monto"] },
    { titulo: "Interés y plazo", datos: ["tasa", "plazo"], plegado: { titulo: "Tengo un contrato de este préstamo", datos: ["pago-mensual"] } },
    { titulo: "Cuándo pagas", datos: ["dia-pago"] },
  ],
  tarjeta: [
    { titulo: "Lo básico", datos: ["titular", "institucion"] },
    { titulo: "Cuánto debes", datos: ["saldo", "limite", "pago-minimo"] },
    { titulo: "Fechas", datos: ["corte", "pago"] },
    { titulo: "Interés", datos: ["tasa", "cat", "cat-supuesto"], plegado: { titulo: "Más: compras a meses", datos: ["msi"] } },
  ],
  cuenta: [
    { titulo: "Lo básico", datos: ["titular", "institucion", "de-gasto"] },
    { titulo: "Cuánto tiene", datos: ["saldo"] },
  ],
});

/** Lo que dice la ayuda de algunos datos (presentación). */
const AYUDA = Object.freeze({
  "prestamo|monto": "Lo que debes hoy, no lo que te prestaron.",
  "prestamo|plazo": "Del contrato, cópialo tal cual: el tablero descuenta los meses desde su fecha. Del portal o de memoria: las que faltan hoy.",
  "prestamo|pago-mensual": "La cruzamos con la que calculamos. Sin contrato no es un hueco: el tablero la calcula.",
  "prestamo|dia-pago": "Del 1 al 31. Es tu palabra: este dato no lleva papel.",
  "tarjeta|saldo": "La deuda total, incluido lo que debes a meses: del estado o de la app del banco. No es el disponible ni el pago para no generar intereses.",
  "tarjeta|pago-minimo": "El de este corte.",
  "tarjeta|tasa": "En %, sin el signo.",
  "tarjeta|cat": "Sólo de un papel: el CAT no se contesta de memoria.",
  "tarjeta|cat-supuesto": "Va siempre con el CAT: sin esto no se compara bien.",
  "tarjeta|institucion": "Es lo que ata sus estados de cuenta a esta tarjeta. Obligatoria al darla de alta.",
  "tarjeta|msi": "Texto libre, como te acuerdes. No se usa para calcular.",
  "cuenta|institucion": "Como aparece en sus estados de cuenta.",
  "cuenta|de-gasto": "Sólo las cuentas que elijas limitan el gasto diario cuando su saldo está verificado y vigente. Las cuentas de metas quedan excluidas.",
  "tarjeta|corte": "Del 1 al 31.",
  "tarjeta|pago": "Del 1 al 31.",
});

/** El valor de un dato como texto para su campo (lo que ya está guardado). */
function textoDeValor(c) {
  if (c.valor == null) return "";
  if (c.importe) return monto(c.valor).replace(/^\$/, "");
  return String(c.valor);
}

/** Un valor dicho para leer («$12,000» · «18.5 %» · «sin intereses» · «el 12» · «de los dos»). */
function valorDicho(entidad, bandera, v) {
  if (v == null || String(v).trim() === "") return "falta dato";
  const c = { bandera, importe: ["saldo", "limite", "pago-minimo", "monto", "pago-mensual"].includes(bandera) };
  const forma = formaDe(c);
  if (forma === "importe") return Number.isInteger(v) ? monto(v) : `$${v}`;
  if (forma === "pct") return entidad === "prestamo" && Number(v) === 0 ? "sin intereses" : `${v} %`;
  if (forma === "dia") return `el ${v}`;
  if (forma === "titular") return v === "mancomunada" ? "de los dos" : String(v);
  if (forma === "casilla") return Number(v) === 1 || v === "si" ? "va primero" : "no va primero";
  return String(v);
}

/** De quién es una observación, en palabras: «contrato, 3 nov» · «tu respuesta, 19 nov» · «origen no documentado». */
function quienDijo(o) {
  if (!o) return "";
  const cuando = o.fecha ? `, <span title="${esc(fechaLarga(o.fecha))}">${esc(fechaCorta(o.fecha))}</span>` : "";
  if (o.canal === "documento") return `${esc(nombreDeFuente(o.fuente, { minuscula: true }))}${cuando}`;
  if (o.canal === "no-documentado") return "origen no documentado";
  return `respuesta${o.fuente === "declarado" ? " de memoria" : ""}${cuando}`;
}

/**
 * I5: el ORIGEN de un dato que se resuelve entre fuentes, con su estado (`dato-resolucion.mjs`). El
 * día de pago leído de un contrato se dice leído, jamás con ✓: no hay certificación para él.
 */
function origenDeDato(c) {
  const d = c.dato;
  const espera = d.solicitud ? ` · <span class="reg-tag decl">espera un documento</span> desde ${esc(fechaCorta(String(d.solicitud.pedido_en).slice(0, 10)))}, se lee en la Mac` : "";
  if (d.estado === "sin-observaciones") return espera ? `<span class="reg-origen">${espera.slice(3)}</span>` : null;
  const ok = c.verificable && c.origen?.estado === "verificado" ? `<span class="reg-ok">✓</span> ` : "";
  const otro = (o) => (o ? ` (${quienDijo(o)} dice otra cosa)` : "");
  let t;
  if (d.estado === "documento") t = `${ok}${c.verificable ? "" : "leído del "}${quienDijo(d.seleccion)}${c.verificable ? "" : " · sin marca: este dato no se certifica"}`;
  else if (d.estado === "confirmada") t = `${ok}${quienDijo(d.seleccion)} · coincide con tu respuesta`;
  else if (d.estado === "ajuste") t = `<span class="reg-tag ojo">ajustado por ti</span> por revisar con documento${otro(d.base)}`;
  else if (d.estado === "en-revision") t = `<span class="reg-tag ojo">tu respuesta, en revisión</span>${otro(d.base)}`;
  else if (d.estado === "diferencia") t = `<span class="reg-tag ojo">el documento dice otra cosa</span> · elige arriba cuál usar`;
  else t = d.seleccion?.canal === "no-documentado" ? "origen no documentado" : null;
  return t == null ? null : `<span class="reg-origen" data-dato="${esc(d.estado)}">${t}${espera}</span>`;
}

/** El ORIGEN de un dato guardado, en palabras: ✓ el papel y su fecha · declarado · tu palabra · falta. */
function origenDe(c) {
  const deDato = c.dato ? origenDeDato(c) : null;
  if (deDato) return deDato;
  if (c.pide && (c.valor == null || String(c.valor).trim() === "")) return `<span class="reg-tag ojo">falta dato</span>`;
  if (c.valor == null || String(c.valor).trim() === "") return "";
  if (!c.verificable) return `<span class="reg-origen">tu palabra · no lleva papel</span>`;
  const o = c.origen;
  const cuando = o?.fecha ? `, <span title="${esc(fechaLarga(o.fecha))}">${esc(fechaCorta(o.fecha))}</span>` : "";
  if (o?.estado === "verificado") return `<span class="reg-origen"><span class="reg-ok">✓</span> ${esc(nombreDeFuente(o.fuente, { minuscula: true }))}${cuando}</span>`;
  if (o?.estado === "solo-declarado") return `<span class="reg-origen"><span class="reg-tag decl">declarado</span> de memoria${cuando}</span>`;
  if (o?.estado === "vencido") return `<span class="reg-origen">⏰ ${esc(nombreDeFuente(o.fuente, { minuscula: true }))}${cuando} · ya venció: confírmalo con uno nuevo</span>`;
  return `<span class="reg-origen">sin papel todavía</span>`;
}

// ── la ficha (el formulario) ─────────────────────────────────────────────────────────────────────

/** Lo que el control muestra: lo tecleado (tras simular) o lo guardado. */
const valorDelControl = (e, c) => (e.tecleado ? e.tecleado.valores?.[c.bandera] ?? "" : textoDeValor(c));
const errores = (e, bandera) => (e.simulacion && !e.simulacion.ok ? e.simulacion.por_campo?.[bandera] ?? [] : []);
/** Each message gets an id so its field can point to it (`aria-describedby`, WCAG 3.3.1); `base` is the field's id. */
const lineasDeError = (lista, base) => lista.map((g, i) => `<span class="reg-error" id="${base}-err-${i}">✗ ${esc(g)}</span>`).join("");
/** The field's half of the pair: marked invalid and described by the messages `lineasDeError` wrote. */
const ariaDeError = (lista, base) => (lista.length ? ` aria-invalid="true" aria-describedby="${lista.map((_, i) => `${base}-err-${i}`).join(" ")}"` : "");

/** Sólo presentación: compara con la conversión del acto, sin otra regla de escritura. */
function campoCambiado(e, c) {
  if (!e.tecleado) return false;
  let v = e.tecleado.valores?.[c.bandera];
  if (e.entidad === "prestamo" && c.bandera === "tasa") {
    if (e.tecleado.interes === "nose") return false;
    if (e.tecleado.interes === "cero") v = "0";
  }
  if (v == null || String(v).trim() === "" && c.valor == null) return false;
  if (c.importe) v = normalizarImporte(v);
  const valor = convertirCampo(e.entidad, c.campo, v)?.valor;
  return e.modo === "alta" || valor !== c.valor;
}

/** The shared question offers exactly these sources, in this order; «Contrato» only applies to one field (the CAT). */
const SOURCE_LABELS = Object.freeze({ "estado-de-cuenta": "Del estado de cuenta", portal: "De la app o el portal del banco", declarado: "De memoria" });
export const SHARED_SOURCES = Object.keys(SOURCE_LABELS);
const sourceLabel = (f) => SOURCE_LABELS[f] ?? nombreDeFuente(f);

/** Scope: only a NEW CARD asks once; accounts and loans keep their per-field «De dónde». */
const asksSharedSource = (e) => e.modo === "alta" && e.entidad === "tarjeta" && e.campos.some((c) => c.verificable);
const sharedSourcePicked = (e) => e.tecleado?.fuente_comun ?? "";

/** «De dónde»: only the papers that confirm THIS figure; it starts empty (the system never picks). */
function deDonde(e, c) {
  if (!c.verificable || !campoCambiado(e, c)) return "";
  const elegido = e.tecleado?.fuentes?.[c.bandera] ?? "";
  // Without an answer above no per-field picker is drawn, unless the person already chose one: the rejection
  // says it once, at the shared question, and keeps those choices.
  if (asksSharedSource(e) && !sharedSourcePicked(e) && !elegido) return "";
  const id = `f-${c.bandera}`;
  // «Igual que arriba» only where the shared source really applies to this field.
  const inherits = asksSharedSource(e) && c.fuentes.includes(sharedSourcePicked(e));
  const ops = [`<option value="">${inherits ? "Igual que arriba" : "Elige"}</option>`,
    ...c.fuentes.map((f) => `<option value="${esc(f)}" title="${esc(f)}"${f === elegido ? " selected" : ""}>${esc(asksSharedSource(e) ? sourceLabel(f) : nombreDeFuente(f))}</option>`)].join("");
  // The save button below still carries the previous simulation: a changed source takes effect on the next Simular.
  const rerunNote = e.simulacion?.ok && asksSharedSource(e) ? `<span class="reg-glosa">Si lo cambias, vuelve a simular antes de dar de alta.</span>` : "";
  return `<div class="reg-de-donde"><label class="reg-campo-t" for="${id}">De dónde</label><select id="${id}" class="reg-entrada" name="f.${esc(c.bandera)}">${ops}</select>${rerunNote}</div>`;
}

/** «¿De dónde sacas estos datos?»: one answer for everything typed; each figure may change it in its own «De dónde». */
function sharedSourceQuestion(e) {
  if (!asksSharedSource(e)) return "";
  const verifiable = e.campos.filter((c) => c.verificable);
  const picked = sharedSourcePicked(e);
  const paperOnly = verifiable.filter((c) => !(c.fuentes ?? []).includes("declarado")).map((c) => nombreDeCampo(e.entidad, c.bandera));
  const errs = e.simulacion && !e.simulacion.ok ? e.simulacion.errores.filter((x) => x.cat === "falta-fuente-comun").map((x) => x.glosa) : [];
  const ops = [`<option value="">Elige</option>`, ...SHARED_SOURCES.map((f) => `<option value="${esc(f)}"${f === picked ? " selected" : ""}>${esc(sourceLabel(f))}</option>`)].join("");
  const paperOnlyNote = paperOnly.length ? ` Sólo salen de un papel: ${paperOnly.join(", ")}.` : "";
  return `<section class="reg-seccion"><h2>¿De dónde sacas estos datos?</h2><div class="reg-campo ancho${errs.length ? " reg-con-error" : ""}" data-campo="fuente-comun"><label class="reg-campo-t" for="f-comun">Lo que escribas abajo sale de</label><select id="f-comun" class="reg-entrada" name="fuente_comun"${ariaDeError(errs, "f-comun")}>${ops}</select><span class="reg-glosa">Vale para todos los datos de ${esc(ARTICULO[e.entidad])}; puedes cambiarlo dato por dato.${esc(paperOnlyNote)}</span>${lineasDeError(errs, "f-comun")}</div></section>`;
}

/** Un dato con su control, su origen, sus errores y —si se confirma con papel— su «de dónde». */
function dato(e, c, { rotulo = null, pide = false } = {}) {
  const id = `v-${c.bandera}`;
  const pendiente = e.pendientes?.find((p) => p.alcance === c.campo);
  const identidad = pendiente ? ` data-pendiente="${esc(pendiente.clave)}"` : "";
  const forma = formaDe(c);
  const errs = errores(e, c.bandera);
  const nombre = rotulo ?? esc(nombreDeCampo(e.entidad, c.bandera));
  const ayuda = AYUDA[`${e.entidad}|${c.bandera}`];
  const valor = valorDelControl(e, c);
  let control;
  if (e.entidad === "cuenta" && c.bandera === "de-gasto") {
    const elegido = e.tecleado ? valor : c.valor === 1 ? "si" : c.valor === 0 ? "no" : "";
    control = `<select id="${id}" class="reg-entrada" name="v.de-gasto"${ariaDeError(errs, id)}>${[["", "Sin declarar"], ["si", "Sí"], ["no", "No"]].map(([v, t]) => `<option value="${v}"${v === elegido ? " selected" : ""}>${t}</option>`).join("")}</select>`;
  } else if (forma === "titular") {
    const elegido = e.tecleado ? valor : (c.valor ?? "");
    const ops = [`<option value=""${elegido === "" ? " selected" : ""}>Por asignar</option>`,
      ...e.participantes.map((p) => `<option value="${esc(p)}"${p === elegido ? " selected" : ""}>${esc(p)}</option>`),
      `<option value="mancomunada"${elegido === "mancomunada" ? " selected" : ""}>De los dos</option>`].join("");
    control = `<select id="${id}" class="reg-entrada" name="v.titular"${ariaDeError(errs, id)}>${ops}</select>`;
  } else {
    const modo = forma === "importe" || forma === "pct" ? ` inputmode="decimal"` : forma === "dia" || forma === "num" ? ` inputmode="numeric"` : "";
    const clase = `reg-entrada${forma === "texto" ? "" : " cifra-e"}${forma === "dia" || forma === "num" || forma === "pct" ? " corta" : ""}`;
    const input = `<input id="${id}" class="${clase}" type="text" name="v.${esc(c.bandera)}" value="${esc(valor)}" autocomplete="off"${modo}${ariaDeError(errs, id)}>`;
    control = forma === "importe" ? `<span class="reg-pesos">${input}</span>` : input;
  }
  const alcance = e.entidad === "tarjeta" && c.bandera === "saldo"
    ? `<span class="reg-glosa">Si ves otro tipo de saldo o no sabes qué incluye, usa <a href="${RUTAS.saldoHoy}">Aportar saldo de hoy</a> para confirmar su alcance.</span>` : "";
  const cuerpo = `<label class="reg-campo-t" for="${id}">${nombre}</label>${control}${ayuda ? `<span class="reg-glosa">${esc(ayuda)}</span>` : ""}${alcance}${lineasDeError(errs, id)}${e.modo === "editar" ? origenDe(c) : ""}`;
  const campo = pide
    ? `<div class="reg-campo reg-pide${errs.length ? " reg-con-error" : ""}"${identidad} data-campo="${esc(c.bandera)}"><span class="reg-pide-t">El tablero te lo pide · ${esc(porQueSePide(e.entidad, c.bandera))}</span>${cuerpo}</div>`
    : `<div class="reg-campo${errs.length ? " reg-con-error" : ""}"${identidad} data-campo="${esc(c.bandera)}">${cuerpo}</div>`;
  const fuente = deDonde(e, c);
  return fuente ? `<div class="reg-par">${campo}${fuente}</div>` : campo;
}

/** «Va primero»: una casilla (desmarcarla sólo dice «no» si hoy iba primero: lo resuelve el despacho). */
function casillaPrimero(e, c) {
  const marcada = e.tecleado ? e.tecleado.valores?.prioritaria === "si" : Number(c.valor) === 1;
  const errs = errores(e, "prioritaria");
  return `<label class="reg-op marcar ancho${errs.length ? " reg-con-error" : ""}" data-campo="prioritaria"><input type="checkbox" name="v.prioritaria" value="si"${marcada ? " checked" : ""}${ariaDeError(errs, "v-prioritaria")}><span><b>${esc(nombreDeCampo("prestamo", "prioritaria"))}</b><span class="reg-glosa">Es una deuda con una persona: se paga antes que las demás, aunque no cobre interés. Sólo una deuda puede ir primero.</span>${lineasDeError(errs, "v-prioritaria")}</span></label>`;
}

/** El interés de un préstamo: cobra (con su %) · no cobra (0 %, un dato, no un hueco) · no lo sé. */
function interesDePrestamo(e, c) {
  const guardado = c.valor == null || String(c.valor).trim() === "" ? "nose" : Number(c.valor) === 0 ? "cero" : "cobra";
  const elegido = e.tecleado ? e.tecleado.interes ?? guardado : guardado;
  const tasa = e.tecleado ? e.tecleado.valores?.tasa ?? "" : (guardado === "cobra" ? String(c.valor) : "");
  const op = (v, cuerpo) => `<label class="reg-op marcar"><input type="radio" name="interes" value="${v}"${elegido === v ? " checked" : ""}><span>${cuerpo}</span></label>`;
  const errs = errores(e, "tasa");
  const campo = `<div class="reg-campo${errs.length ? " reg-con-error" : ""}" data-campo="tasa"><span class="reg-campo-t">${esc(nombreDeCampo("prestamo", "tasa"))}</span><div class="reg-interes" role="radiogroup" aria-label="Interés">
${op("cobra", `<b>Cobra interés</b><span class="reg-mini"><input class="reg-entrada cifra-e" type="text" inputmode="decimal" name="v.tasa" value="${esc(tasa)}" aria-label="por ciento anual" autocomplete="off"${ariaDeError(errs, "v-tasa")}> <span>% anual</span></span>`)}
${op("cero", `<b>No cobra interés (0 %)</b><span class="reg-glosa">un préstamo de familia o de un amigo. Es un dato, no un hueco.</span>`)}
${op("nose", `<b>Todavía no lo sé</b><span class="reg-glosa">queda como «falta dato»: no se escribe un cero por ti.</span>`)}
</div>${lineasDeError(errs, "v-tasa")}${e.modo === "editar" ? origenDe(c) : ""}</div>`;
  const fuente = deDonde(e, c);
  return fuente ? `<div class="reg-par">${campo}${fuente}</div>` : campo;
}

function controlDe(e, c, opciones = {}) {
  if (e.entidad === "prestamo" && c.bandera === "prioritaria") return casillaPrimero(e, c);
  if (e.entidad === "prestamo" && c.bandera === "tasa") return interesDePrestamo(e, c);
  return dato(e, c, opciones);
}

/** El nombre: en un alta se escribe; en una edición es la identidad y no se cambia acá. */
function campoDeNombre(e) {
  const errs = errores(e, "etiqueta");
  if (e.modo === "alta") {
    const v = e.tecleado?.etiqueta ?? "";
    const glosa = e.simulacion && !e.simulacion.ok ? e.simulacion.errores.filter((x) => x.cat === "nombre-ya-existe" || x.cat === "etiqueta-requerida").map((x) => x.glosa) : [];
    return `<div class="reg-campo ancho${glosa.length ? " reg-con-error" : ""}" data-campo="etiqueta"><label class="reg-campo-t" for="v-etiqueta">¿Cómo le dices?</label><input id="v-etiqueta" class="reg-entrada" type="text" name="etiqueta" value="${esc(v)}" autocomplete="off"${ariaDeError([...errs, ...glosa], "v-etiqueta")}><span class="reg-glosa">Es su nombre en el tablero. Después no se cambia.</span>${lineasDeError([...errs, ...glosa], "v-etiqueta")}</div>`;
  }
  return `<div class="reg-campo" data-campo="etiqueta"><label class="reg-campo-t" for="v-etiqueta">Nombre</label><input id="v-etiqueta" class="reg-entrada" type="text" value="${esc(e.etiqueta)}" readonly><span class="reg-glosa">Es su identidad en el tablero: no se cambia aquí.</span></div>`;
}

/** «¿De cuándo son tus papeles?»: una fecha por papel; la marca ✓ lleva la del papel. */
function fechasDePapeles(e) {
  // A new card renders every paper's date from the start and CSS reveals each once that paper is picked: the
  // form has no JavaScript to add it after the pick.
  const usados = new Set(Object.values(e.tecleado?.fuentes ?? {}));
  const papeles = asksSharedSource(e) ? e.papeles : e.papeles.filter((p) => usados.has(p));
  if (!papeles.length) return "";
  const rotulo = { "estado-de-cuenta": "Estado de cuenta: ¿de qué corte es?", contrato: "Contrato: ¿de qué fecha es?" };
  const campos = papeles.map((p) => {
    const id = `fecha-${p}`;
    const v = e.tecleado?.fechas?.[p] ?? "";
    return `<div class="reg-campo${asksSharedSource(e) ? " reg-fecha-condicional" : ""}" data-papel="${esc(p)}"><label class="reg-campo-t" for="${id}">${esc(rotulo[p] ?? nombreDeFuente(p))}</label><input id="${id}" class="reg-entrada fecha-e" type="date" name="fecha.${esc(p)}" value="${esc(v)}"${asksSharedSource(e) ? "" : ` max="${esc(e.hoy)}"`}></div>`;
  }).join("");
  return `<section class="reg-seccion${asksSharedSource(e) ? " reg-fecha-condicional" : ""}"><h2>Fecha del documento elegido</h2><div class="reg-campos">${campos}</div><p class="reg-glosa">La marca <span class="reg-ok">✓</span> lleva la fecha del papel, no la de hoy; una fecha futura no se acepta. El portal y lo de memoria llevan la de hoy. Sólo llena la del papel que usaste.</p></section>`;
}

/** «Papel por papel»: lo que cada papel confirmó de esta cosa (sólo lectura). */
function papelPorPapel(e, abierto) {
  if (e.modo !== "editar") return "";
  const grupos = new Map();
  const anotar = (clave, texto, dato) => { const g = grupos.get(clave) ?? { texto, datos: [] }; g.datos.push(dato); grupos.set(clave, g); };
  for (const c of e.campos) {
    const nombre = nombreDeCampo(e.entidad, c.bandera);
    if (c.pide) { anotar("~falta", "Falta", nombre); continue; }
    if (c.valor == null || String(c.valor).trim() === "") continue;
    if (!c.verificable) { anotar("~palabra", "Tu palabra", nombre); continue; }
    const o = c.origen;
    if (o && (o.estado === "verificado" || o.estado === "vencido")) anotar(`${o.fuente}|${o.fecha}`, `${o.estado === "vencido" ? "⏰" : "✓"} ${fechaCorta(o.fecha)}`, nombre);
    else if (o?.estado === "solo-declarado") anotar(`declarado|${o.fecha}`, `declarado · ${fechaCorta(o.fecha)}`, nombre);
    else anotar("~sin", "Sin papel todavía", nombre);
  }
  const titulo = (clave) => (clave === "~falta" ? "Falta" : clave === "~palabra" ? "Tu palabra" : clave === "~sin" ? "Sin papel" : nombreDeFuente(clave.split("|")[0]));
  const filas = [...grupos.entries()].map(([clave, g]) => `<li><span><b>${esc(titulo(clave))}</b></span><span class="o">${esc(clave.startsWith("~") ? g.datos.join(", ") : `${g.texto} · ${g.datos.join(", ")}`)}</span></li>`).join("");
  return `<details class="reg-mas"${abierto ? " open" : ""}><summary>¿De dónde sale cada dato?</summary><div class="reg-mas-cuerpo"><ul class="reg-papeles">${filas || `<li><span>Nada todavía</span></li>`}</ul></div></details>`;
}

function formularioDeFicha(e) {
  const porBandera = new Map(e.campos.map((c) => [c.bandera, c]));
  const marcado = e.marcado ? e.campos.find((c) => c.campo === e.marcado) ?? null : null;
  const arriba = marcado ? `<section class="reg-seccion primera">${controlDe(e, marcado, { pide: true })}</section>` : "";
  const secciones = SECCIONES[e.entidad].map((s, i) => {
    const datos = s.datos.filter((b) => porBandera.has(b) && b !== marcado?.bandera).map((b) => controlDe(e, porBandera.get(b)));
    const plegado = s.plegado ? (() => {
      const ds = s.plegado.datos.filter((b) => porBandera.has(b) && b !== marcado?.bandera);
      if (!ds.length) return "";
      const abierto = ds.some((b) => { const c = porBandera.get(b); return c.valor != null || e.tecleado?.valores?.[b] || errores(e, b).length; });
      return `<details class="reg-mas"${abierto ? " open" : ""}><summary>${esc(s.plegado.titulo)}</summary><div class="reg-mas-cuerpo">${ds.map((b) => controlDe(e, porBandera.get(b))).join("")}</div></details>`;
    })() : "";
    const nombre = i === 0 ? campoDeNombre(e) : "";
    if (!datos.length && !plegado && !nombre) return "";
    return `<section class="reg-seccion${!arriba && i === 0 ? " primera" : ""}"><h2>${esc(s.titulo)}</h2><div class="reg-campos${i === 0 ? "" : " una"}">${nombre}${datos.join("")}</div>${plegado}</section>${i === 0 ? sharedSourceQuestion(e) : ""}`;
  }).join("\n");
  const era = e.entidad === "prestamo" ? oculto("prioritaria_era", Number(porBandera.get("prioritaria")?.valor) === 1 ? "si" : "no") : "";
  return `<section class="reg-panel" aria-label="La ficha">
<form method="post" action="${RUTAS.registroSimular}">${oculto("entidad", e.entidad)}${oculto("modo", e.modo)}${e.modo === "editar" ? oculto("etiqueta", e.etiqueta) : ""}${e.marcado ? oculto("campo", e.marcado) : ""}${ocultosDeVuelta(e.vuelta)}${era}
${arriba}
${secciones}
${fechasDePapeles(e)}
<div class="reg-acciones"><button class="k-boton is-preview" type="submit">Simular</button><span class="reg-glosa">Simular no guarda nada.${e.modo === "alta" ? " Lo que dejes vacío queda como «falta dato», nunca como cero." : ""}</span></div>
</form>
${panelDeBuscar(e)}
${papelPorPapel(e, Boolean(e.acuse))}
${e.modo === "editar" ? seccionDeBaja({ entidad: e.entidad, etiqueta: e.etiqueta, opciones: e.baja }) : ""}
</section>`;
}

// ── I5 · un dato entre dos fuentes (recibo 0400) ──────────────────────────────────────────────────

/** Un botón que simula un acto sobre UN dato (identidad en el cuerpo; formulario EXACTO). */
function formDeDato(e, c, acto, observacion, texto, clase = "") {
  return `<form method="post" action="${RUTAS.registroDatoSimular}">${oculto("entidad", e.entidad)}${oculto("etiqueta", e.etiqueta)}${oculto("bandera", c.bandera)}${oculto("acto", acto)}${observacion != null ? oculto("observacion", String(observacion)) : ""}${ocultosDeVuelta(e.vuelta)}<button${clase ? ` class="${clase}"` : ""} type="submit">${esc(texto)}</button></form>`;
}
/** El rótulo de una observación en la comparación: «Tu respuesta · 19 nov» · «Contrato · 3 nov». */
const rotuloDe = (o) => (o.canal === "documento" ? `${nombreDeFuente(o.fuente)} · ${fechaCorta(o.fecha)}`
  : o.canal === "no-documentado" ? "Lo de antes · origen no documentado" : `Tu respuesta${o.fecha ? ` · ${fechaCorta(o.fecha)}` : ""}`);

/**
 * «ANTES DE USAR ESTE DATO» (C05/C08, D1 = a): las dos observaciones lado a lado y los dos actos
 * explícitos. La selección no cambió sola; mientras tanto, la confianza de este dato está cerrada.
 */
function panelesDeDiferencia(e) {
  if (e.modo !== "editar" || e.dato_sim) return "";
  return e.campos.filter((c) => c.dato?.estado === "diferencia").map((c) => {
    const d = c.dato;
    const nombre = nombreDeCampo(e.entidad, c.bandera);
    const obs = (o, usado, glosa) => `<div class="dato-obs${usado ? " usado" : ""}"><p class="reg-ceja">${esc(rotuloDe(o))}</p><p class="dato-v">${esc(valorDicho(e.entidad, c.bandera, o.valor))}</p><p class="reg-glosa">${esc(glosa)}</p></div>`;
    const papel = d.contra.canal === "documento" ? `el ${nombreDeFuente(d.contra.fuente, { minuscula: true })}` : "lo otro";
    return `<section class="reg-panel dato-dif" aria-labelledby="dif-${esc(c.bandera)}" data-diferencia="${esc(c.bandera)}"><div class="reg-cab"><h2 id="dif-${esc(c.bandera)}">Antes de usar este dato</h2><span class="reg-tag ojo">${esc(nombre)}: el documento dice otra cosa</span></div>
<div class="dato-par">${obs(d.seleccion, true, "Es el que se usa por ahora, sin ✓; sigue conservado.")}${obs(d.contra, false, "Encontrado en el documento. No cambió tu dato sin avisar.")}</div>
<p>Puedes usar ${esc(papel)} o mantener tu respuesta mientras lo revisas. Las dos quedan guardadas para entender la diferencia.</p>
<div class="reg-acciones">${formDeDato(e, c, "usar-documento", d.contra.id, `Ver resultado: usar ${papel}`)}${formDeDato(e, c, "mantener-respuesta", d.seleccion.id, "Mantener mi respuesta en revisión", "reg-sec")}</div>
</section>`;
  }).join("\n");
}

/**
 * «¿NO LO SABES? BÚSCALO EN UN DOCUMENTO»: para cada dato que falta, pedir que se lea de un papel. La
 * lectura es de la Mac (H8); pedirla no lee nada ni promete un lector. Lo ya pedido se dice.
 */
function panelDeBuscar(e) {
  if (e.modo !== "editar") return "";
  const vacio = (c) => c.valor == null || String(c.valor).trim() === "";
  const datos = e.campos.filter((c) => c.dato && (c.dato.solicitud || (vacio(c) && c.dato.estado === "sin-observaciones")));
  if (!datos.length) return "";
  const filas = datos.map((c) => `<li data-buscar="${esc(c.bandera)}"><span><b>${esc(nombreDeCampo(e.entidad, c.bandera))}</b>${c.dato.solicitud ? ` · <span class="reg-glosa">pedido el ${esc(fechaCorta(String(c.dato.solicitud.pedido_en).slice(0, 10)))}: espera un contrato o estado que lo imprima</span>` : ""}</span>${c.dato.solicitud ? "" : formDeDato(e, c, "solicitar", null, "Pedir que se lea del documento", "reg-sec reg-chico")}</li>`).join("");
  return `<details class="reg-mas dato-buscar"${datos.some((c) => c.dato.solicitud) ? " open" : ""}><summary>¿No lo sabes? Búscalo en un documento</summary><div class="reg-mas-cuerpo"><p class="reg-glosa">Se lee en la Mac, del contrato o un estado de cuenta que ya tengas. Pedirlo no promete que se pueda leer: si no aparece, la pregunta sigue y la puedes contestar arriba.</p><ul>${filas}</ul></div></details>`;
}

/** «Antes de guardar» de un acto sobre un dato: qué pasaría con él, y el botón con su token. */
function panelDeDatoSimulado(e) {
  const d = e.dato_sim;
  const nombre = nombreDeCampo(e.entidad, d.bandera);
  const contra = d.dato?.contra;
  const titulo = d.acto === "usar-documento" ? `Usarías ${contra?.canal === "documento" ? `el ${nombreDeFuente(contra.fuente, { minuscula: true })} del ${fechaCorta(contra.fecha)}` : "el documento"}`
    : d.acto === "mantener-respuesta" ? "Mantendrías tu respuesta, en revisión" : "Pedirías que se lea de un documento";
  const filas = d.acto === "solicitar"
    ? [renglon(nombre, "espera un documento", valorDicho(e.entidad, d.bandera, d.antes.valor), null), renglon("Quién lo lee", "", null, "en la Mac")]
    : [renglon(nombre, d.acto === "usar-documento" ? "del documento" : "tu respuesta, sin ✓ mientras se revisa",
      valorDicho(e.entidad, d.bandera, d.antes.valor), valorDicho(e.entidad, d.bandera, d.despues.valor))];
  const glosa = d.acto === "usar-documento" ? "Tu respuesta queda guardada como historia. El ✓ lo da el papel sólo si este dato lo admite."
    : d.acto === "mantener-respuesta" ? "La diferencia sigue a la vista y el dato no lleva ✓: un papel nuevo que coincida la cierra."
      : "No se lee nada ahora ni se cambia el dato.";
  const texto = d.acto === "usar-documento" ? "Usar el documento" : d.acto === "mantener-respuesta" ? "Mantener mi respuesta" : "Pedir la lectura";
  return `<section class="reg-panel reg-efecto is-filled" aria-labelledby="reg-ef-t"><div class="reg-cab"><h2 id="reg-ef-t">Antes de guardar</h2><span class="reg-tag calc">simulado</span></div>
<p class="reg-sim-t">${esc(titulo)}</p>
<ul class="reg-cambios">${filas.join("")}</ul>
<p class="reg-glosa">${esc(glosa)}</p>
<form method="post" action="${RUTAS.registroDatoGuardar}">${oculto("entidad", e.entidad)}${oculto("etiqueta", e.etiqueta)}${oculto("bandera", d.bandera)}${oculto("acto", d.acto)}${d.observacion != null ? oculto("observacion", String(d.observacion)) : ""}${oculto("token", d.token)}${ocultosDeVuelta(e.vuelta)}<button type="submit">${esc(texto)}</button></form>
${botonDeFicha({ entidad: e.entidad, modo: "editar", etiqueta: e.etiqueta, texto: "No guardar", clase: "reg-enlace", vuelta: e.vuelta })}
<p class="reg-glosa">El botón está atado a lo que ves: si el dato cambia antes de que lo toques, no guarda nada y te lo dice.</p>
</section>`;
}

/** El acuse de un acto sobre un dato, en «tú». */
export function textoDeAcuseDeDato(plan) {
  const nombre = nombreDeCampo(plan.entidad, plan.bandera);
  if (plan.acto === "usar-documento") return `✓ ${nombre} de ${plan.etiqueta} ahora es el del documento. Tu respuesta queda como historia.`;
  if (plan.acto === "mantener-respuesta") return `✓ ${nombre} de ${plan.etiqueta} sigue con tu respuesta, en revisión.`;
  return `✓ Pediste que ${nombre} de ${plan.etiqueta} se lea de un documento: se hace en la Mac.`;
}

// ── «¿Ya no la tienes?» (Altas PR 5, recibo 0314) ────────────────────────────────────────────────

/** El pronombre de cada cosa («¿ya no LA tienes?» · «¿ya no LO tienes?»). Presentación. */
const LO = Object.freeze({ tarjeta: "la", prestamo: "lo", cuenta: "la" });
/** Cada baja como la dice la ficha: el porqué que el capitán reconoce y lo que pasa. */
const OPCION_DE_BAJA = Object.freeze({
  tarjeta: {
    retirar: ["La cancelé en el banco", "Se retira: deja de contar en el tablero y de pedirte datos. Su historia y sus papeles se quedan. La puedes reactivar."],
    quitar: ["La di de alta por error", "Se quita de tu registro: se borran la tarjeta y sus marcas de papel. Pide un segundo «sí»."],
    reactivar: ["Reactivarla", "Vuelve a contar en tu tablero con los datos y los papeles que tenía."],
  },
  prestamo: {
    retirar: ["Ya lo terminé de pagar", "Se retira: deja de contar en el tablero y de pedirte datos. Su historia se queda. Lo puedes reactivar."],
    reactivar: ["Reactivarlo", "Vuelve a contar en tu tablero con los datos y los papeles que tenía."],
  },
});
const capital = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);

/**
 * DAR DE BAJA desde la ficha: las bajas que la cosa tiene (`opciones` del acto `baja`, ya juzgadas) y
 * un botón que SIMULA. Lo que no existe se DICE con la glosa del acto, sin control: una cuenta no tiene
 * baja y un préstamo no se quita. Una baja que existe pero no aplica (quitar una tarjeta con estados de
 * cuenta) va deshabilitada con su porqué. Retirar, la reversible, va elegida.
 */
export function seccionDeBaja({ entidad, etiqueta, opciones: o, accion = null, abierta = false }) {
  const titulo = o?.retirada ? `¿${capital(LO[entidad])} quieres de vuelta?` : `¿Ya no ${LO[entidad]} tienes?`;
  const envolver = (dentro, marca) => `<details class="reg-mas"${abierta ? " open" : ""} data-baja="${marca}"><summary>${esc(titulo)}</summary><div class="reg-mas-cuerpo">${dentro}</div></details>`;
  if (!o?.baja) return envolver(`<p class="reg-glosa">${esc(capital(o?.glosa ?? ""))}.</p>`, "sin-baja");
  const disponibles = o.retirada ? ["reactivar"] : ["retirar", ...(o.quitar?.ok ? ["quitar"] : [])];
  const elegida = disponibles.includes(accion) ? accion : disponibles[0];
  const radio = (valor) => {
    const [que, glosa] = OPCION_DE_BAJA[entidad][valor];
    return `<label class="reg-op marcar"><input type="radio" name="accion" value="${valor}"${valor === elegida ? " checked" : ""}><span><b>${esc(que)}</b><span class="reg-glosa">${esc(glosa)}</span></span></label>`;
  };
  const ops = o.retirada ? [radio("reactivar")] : [radio("retirar")];
  let nota = "";
  if (!o.retirada && entidad === "tarjeta") {
    ops.push(o.quitar.ok ? radio("quitar")
      : `<label class="reg-op marcar no" data-no="${esc(o.quitar.motivo)}"><input type="radio" name="accion" value="quitar" disabled><span><b>${esc(OPCION_DE_BAJA.tarjeta.quitar[0])}</b><span class="reg-glosa">Se quitaría de tu registro. No se puede: ${esc(o.quitar.glosa)}.</span></span></label>`);
  } else if (!o.retirada) {
    nota = `<p class="reg-glosa" data-sin="quitar">${esc(capital(o.quitar?.glosa ?? ""))}.</p>`;
  }
  return envolver(`<form method="post" action="${RUTAS.registroBajaSimular}">${oculto("entidad", entidad)}${oculto("etiqueta", etiqueta)}<div class="reg-baja">
<div class="reg-bajas" role="radiogroup" aria-label="Por qué">${ops.join("")}</div>${nota}
<div class="reg-acciones"><button class="reg-sec" type="submit">Simular la baja</button><span class="reg-glosa">Simular no guarda nada.</span></div></div></form>`, o.retirada ? "retirada" : "activa");
}

// ── «Antes de guardar» ───────────────────────────────────────────────────────────────────────────

/** Un renglón «antes → después»; `despues` null = igual; `antes` null = sólo el resultado. */
export function renglon(que, glosa, antes, despues) {
  const ad = antes == null ? `<span class="desp">${esc(despues)}</span>`
    : despues == null || despues === antes ? `<span class="igual">${esc(antes)} · igual</span>`
      : `<span class="antes">${esc(antes)}</span><span class="fl">→</span><span class="desp">${esc(despues)}</span>`;
  return `<li class="reg-cambio"><span class="que"><b>${esc(que)}</b>${glosa ? `<br>${esc(glosa)}` : ""}</span><span class="ad">${ad}</span></li>`;
}

export const deuda = (d) => (Number.isInteger(d?.centavos) ? monto(d.centavos) : "— sin dato");
export const libre = (l) => (l?.mes ? mesCorto(l.mes) : "— sin dato");
export const lugar = (orden, etiqueta) => {
  const i = orden.filas.findIndex((f) => f.etiqueta === etiqueta);
  return i < 0 ? null : `${i + 1}.º de ${orden.filas.length}`;
};

/** Lo que dice la marca de un dato simulado: «✓ estado de cuenta, 3 oct» · «de memoria» · «tu palabra». */
function marcaDicha(s, campo, verificable) {
  const m = s.marcas.find((x) => x.campo === campo);
  if (!m) return verificable ? "" : "tu palabra · no lleva papel";
  if (m.fuente === "declarado") return "de memoria";
  return `✓ ${nombreDeFuente(m.fuente, { minuscula: true })}, ${fechaCorta(m.fecha)}`;
}

function enTuTablero(e, s) {
  const a = s.antes;
  const d = s.despues;
  const filas = [renglon("Deuda total hoy", "", deuda(a.deuda_total), deuda(d.deuda_total)),
    renglon("Libre de deudas", "", libre(a.libre_en), libre(d.libre_en)),
    renglon("Datos que el tablero te pide", "", String(a.pide.n), String(d.pide.n))];
  if (e.entidad !== "cuenta") {
    const la = lugar(a.orden, s.etiqueta);
    const ld = lugar(d.orden, s.etiqueta);
    if (la || ld) filas.push(renglon("Lugar en el orden de pago", "", la, ld ?? "— fuera del orden"));
  }
  if (e.entidad === "prestamo") {
    filas.push(renglon("Préstamos sin fecha", "", String(a.prestamos_sin_fecha.length), String(d.prestamos_sin_fecha.length)));
    const ma = a.mensualidades.find((x) => x.etiqueta === s.etiqueta);
    const md = d.mensualidades.find((x) => x.etiqueta === s.etiqueta);
    const men = (x) => (Number.isInteger(x?.centavos) ? monto(x.centavos) : "— sin dato");
    if (md) filas.push(renglon("Su mensualidad", "la que calcula el tablero", ma ? men(ma) : null, men(md)));
    const cd = d.cruces.find((x) => x.etiqueta === s.etiqueta)?.cruce;
    if (cd && cd !== "sin-contrato") filas.push(renglon("Mensualidad del contrato", "", null, nombreDeCruce(cd)));
  }
  return `<p class="reg-ceja">En tu tablero</p><ul class="reg-cambios">${filas.join("")}</ul>`;
}

/** Los campos ocultos que llevan lo simulado al botón de guardar (la identidad, en el cuerpo). */
function ocultosDelPedido(p, e) {
  // A new card sends the person's ORIGINAL choice (shared pick plus own exceptions), and Simular and Guardar resolve
  // it the same way; effective sources would turn every inherited one into an exception on a retry.
  const sources = asksSharedSource(e) ? Object.entries(e.tecleado?.fuentes ?? {}).filter(([, v]) => v) : Object.entries(p.fuentes);
  return [...(asksSharedSource(e) ? [oculto("fuente_comun", e.tecleado?.fuente_comun ?? "")] : []), oculto("entidad", p.entidad), oculto("modo", p.modo), oculto("etiqueta", p.etiqueta),
    ...Object.entries(p.valores).map(([k, v]) => oculto(`v.${k}`, v)),
    ...sources.map(([k, v]) => oculto(`f.${k}`, v)),
    ...Object.entries(p.fechas).map(([k, v]) => oculto(`fecha.${k}`, v))].join("");
}

/** El texto del botón de guardar: nombra lo que guarda. */
function textoDeGuardar(e, s) {
  if (s.modo === "alta") return `Dar de alta ${s.etiqueta}`;
  if (s.pierde.length) return "Guardar de memoria";
  if (!s.detalle.length) return "Confirmar con su papel";
  if (s.detalle.length === 1) return `Guardar «${nombreDeCampo(e.entidad, s.detalle[0].bandera)}»`;
  return `Guardar ${s.detalle.length} cambios`;
}

function panelSimulado(e, s) {
  const verif = new Map(e.campos.map((c) => [c.bandera, c.verificable]));
  const n = s.detalle.length;
  const titulo = s.modo === "alta" ? `Darías de alta ${s.etiqueta}`
    : n ? `Guardarías ${n} ${n === 1 ? "cambio" : "cambios"}${s.atestigua.length ? ` y confirmarías ${s.atestigua.length} con su papel` : ""}`
      : `Confirmarías ${s.atestigua.length} ${s.atestigua.length === 1 ? "dato" : "datos"} con su papel`;
  const cambios = s.detalle.map((x) => renglon(nombreDeCampo(e.entidad, x.bandera), marcaDicha(s, x.campo, verif.get(x.bandera)),
    s.modo === "alta" ? null : valorDicho(e.entidad, x.bandera, x.antes), valorDicho(e.entidad, x.bandera, x.despues)));
  const atestiguados = s.atestigua.map((campo) => {
    const c = e.campos.find((x) => x.campo === campo);
    return renglon(nombreDeCampo(e.entidad, c?.bandera ?? campo), marcaDicha(s, campo, true), valorDicho(e.entidad, c?.bandera ?? campo, c?.valor ?? null), null);
  });
  const pierde = s.pierde.map((campo) => {
    const c = e.campos.find((x) => x.campo === campo);
    const nombre = nombreDeCampo(e.entidad, c?.bandera ?? campo);
    const hoy = c?.origen ? `Hoy lo confirma el ${nombreDeFuente(c.origen.fuente, { minuscula: true })} del ${fechaCorta(c.origen.fecha)}.` : "";
    return `<div class="reg-pierde" role="note" data-pierde="${esc(campo)}"><p class="reg-pierde-t">⚠ ${esc(nombre)} pierde su ✓</p><p>${esc(hoy)} Guardado de memoria queda «declarado» hasta que un papel lo confirme otra vez.</p></div>`;
  }).join("");
  // I5: lo que pasa con cada dato que se resuelve entre fuentes, dicho antes de guardar.
  const datos = (s.datos ?? []).map((d) => {
    const nombre = nombreDeCampo(e.entidad, d.bandera);
    const texto = d.historia ? `${nombre}: ese papel es más viejo que el que ya rige; se guarda como historia y no cambia el dato.`
      : d.despues === "diferencia" ? `${nombre}: el documento dice otra cosa que lo que se usa; no se cambia sin que elijas.`
        : d.despues === "ajuste" ? `${nombre}: queda como tu ajuste, por revisar con documento.`
          : d.despues === "confirmada" ? `${nombre}: coincide con lo que ya estaba; queda una sola cifra.` : null;
    return texto ? `<p class="reg-glosa" data-dato-sim="${esc(d.campo)}">${esc(texto)}</p>` : "";
  }).join("");
  return `<section class="reg-panel reg-efecto is-filled" aria-labelledby="reg-ef-t"><div class="reg-cab"><h2 id="reg-ef-t">Antes de guardar</h2><span class="reg-tag calc">simulado</span></div>
<p class="reg-sim-t">${esc(titulo)}</p>
<ul class="reg-cambios">${[...cambios, ...atestiguados].join("")}</ul>
${datos}
${pierde}
${enTuTablero(e, s)}
<form method="post" action="${RUTAS.registroGuardar}">${ocultosDelPedido(s.pedido, e)}${oculto("token", s.token)}${ocultosDeVuelta(e.vuelta)}<button type="submit">${esc(textoDeGuardar(e, s))}</button></form>
${botonDeFicha({ entidad: e.entidad, modo: e.modo, etiqueta: e.modo === "editar" ? e.etiqueta : null, texto: "No guardar", clase: "reg-enlace", vuelta: e.vuelta })}
<p class="reg-glosa">${s.modo === "alta" ? "Se guarda todo junto o nada: si un dato no pasa, no se escribe ninguno. " : ""}El botón está atado a lo que ves: si tu libro cambia antes de que lo toques, no guarda nada y te lo dice.</p>
</section>`;
}

function panelRechazo(s) {
  const clase = s.huecos[0]?.clase ?? "registro-rechazado";
  return `<section class="reg-panel reg-efecto" aria-labelledby="reg-ef-t"><h2 id="reg-ef-t">Antes de guardar</h2>
<div class="reg-malo" role="alert" data-hueco="${esc(clase)}"><p class="reg-malo-t">✗ No se guardó nada</p><p>${s.errores.length === 1 ? "Hay 1 cosa que arreglar; está marcada en su lugar, con lo que la cierra:" : `Hay ${s.errores.length} cosas que arreglar; cada una está marcada en su lugar, con lo que la cierra:`}</p>
<ul>${s.errores.map((x) => `<li data-error="${esc(x.cat)}">${esc(x.glosa)}</li>`).join("")}</ul></div>
${clase === "registro-rechazado" ? "" : s.huecos.map(bloqueHueco).join("")}
<p class="reg-glosa">Lo que escribiste sigue en la ficha: corrige y vuelve a simular.</p>
</section>`;
}

const VACIO = `<section class="reg-panel reg-efecto" aria-labelledby="reg-ef-t"><h2 id="reg-ef-t">Antes de guardar</h2>
<div class="vacio"><b>Nada se guarda todavía.</b> Cambia lo que quieras y toca <b>Simular</b>: aquí verás qué cambia en tu tablero (deuda, fechas, orden de pago) y el botón para guardar.</div>
</section>`;

// ── la cifra de arriba ───────────────────────────────────────────────────────────────────────────

const ARTICULO = { prestamo: "este préstamo", tarjeta: "esta tarjeta", cuenta: "esta cuenta" };
const QUE_NECESITA = {
  prestamo: "Cuánto debes hoy, su interés, cuántas mensualidades faltan y qué día pagas. Lo que no sepas, déjalo vacío: queda como «falta dato», nunca como cero.",
  tarjeta: "Su carpeta de estados de cuenta, cuánto debes, su límite y mínimo, sus fechas y su tasa. Lo que no sepas, déjalo vacío: queda como «falta dato», nunca como cero.",
  cuenta: "Su nombre, su banco y cuánto tiene hoy. Las metas de ahorro miden su avance con ella.",
};

function panelDeLaCifra(e) {
  const s = e.simulacion?.ok ? e.simulacion : null;
  const tag = `<span class="reg-tag calc">${s ? "simulado" : "calculado"}</span>`;
  if (e.modo === "editar") {
    return "";
  }
  if (!s) return `<section class="reg-panel reg-resp"><p class="reg-ceja">Lo que el tablero necesita de ${esc(ARTICULO[e.entidad].replace(/^est[ae] /, e.entidad === "prestamo" ? "un " : "una "))}</p><p>${esc(QUE_NECESITA[e.entidad])}</p></section>`;
  const [ceja, antes, despues] = e.entidad === "cuenta"
    ? ["Datos que el tablero te pide", String(s.antes.pide.n), String(s.despues.pide.n)]
    : ["Deuda total hoy", deuda(s.antes.deuda_total), deuda(s.despues.deuda_total)];
  const glosa = e.entidad === "cuenta" ? `si das de alta ${s.etiqueta}.`
    : `si das de alta ${s.etiqueta}. Libre de deudas: ${libre(s.antes.libre_en)} → ${libre(s.despues.libre_en)}.`;
  return `<section class="reg-panel reg-resp" aria-labelledby="reg-cifra-t"><p class="reg-ceja" id="reg-cifra-t">${esc(ceja)} ${tag}</p>
<div class="reg-resp-fila"><span class="reg-cifra">${esc(antes)} <span class="flecha">→</span> <span class="despues">${esc(despues)}</span></span><div class="reg-resp-der"><span class="reg-glosa">${esc(glosa)}</span></div></div></section>`;
}

// ── la página ────────────────────────────────────────────────────────────────────────────────────

/** El acuse de un guardado, en «tú» y con los nombres de la ficha (lo arma el despacho con el plan). */
export function textoDeAcuse(plan) {
  if (plan.modo === "alta") return `✓ Diste de alta ${plan.etiqueta}. Ya cuenta en tu tablero.`;
  const n = plan.detalle.length;
  const nombres = plan.detalle.map((x) => nombreDeCampo(plan.entidad, x.bandera));
  const conf = plan.atestigua.length ? ` y confirmaste ${plan.atestigua.length} ${plan.atestigua.length === 1 ? "dato" : "datos"} con su papel` : "";
  if (!n) return `✓ Confirmaste ${plan.atestigua.length} ${plan.atestigua.length === 1 ? "dato" : "datos"} de ${plan.etiqueta} con su papel.`;
  return `✓ Guardaste ${n === 1 ? `«${nombres[0]}»` : `${n} cambios (${nombres.join(", ")})`} de ${plan.etiqueta}${conf}.`;
}

export function paginaFicha(e) {
  const prioritaria = e.entidad === "prestamo" && Number(e.campos.find((c) => c.bandera === "prioritaria")?.valor) === 1;
  const titular = e.campos.find((c) => c.bandera === "titular")?.valor ?? null;
  const ceja = e.modo === "alta" ? `${nombreDeEntidad(e.entidad)} ${e.entidad === "prestamo" ? "nuevo" : "nueva"}`
    : [nombreDeEntidad(e.entidad), deQuien(titular), prioritaria ? "★ va primero" : null].filter(Boolean).join(" · ");
  const titulo = e.modo === "alta" ? `${nombreDeEntidad(e.entidad)} ${e.entidad === "prestamo" ? "nuevo" : "nueva"}` : `Ver todos los datos · ${e.etiqueta}`;
  // I2: abierta desde la puesta a punto, la vuelta lleva a ese MISMO pendiente (y a su filtro).
  const cabecera = e.vuelta
    ? cabeceraDeRegistro({ ceja, titulo, volver: "← Puesta a punto", href: hrefDePuesta(e.vuelta.de) })
    : cabeceraDeRegistro({ ceja, titulo, volver: "← Tu registro", href: RUTAS.registro });
  const s = e.simulacion;
  const efecto = e.dato_sim ? panelDeDatoSimulado(e) : !s ? VACIO : s.ok ? panelSimulado(e, s) : panelRechazo(s);
  const cuerpo = `<div class="registro">
${panelDeLaCifra(e)}
${panelesDeDiferencia(e)}
<div class="reg-mesa${s || e.dato_sim ? " con-sim" : ""}">
${formularioDeFicha(e)}
${efecto}
</div>
</div>`;
  return pagina({
    actual: "ficha",
    titulo: `finco · ${titulo}`, encabezado: titulo, cabecera, css: `${CSS_REGISTRO}\n${CSS_FICHA}`,
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}
