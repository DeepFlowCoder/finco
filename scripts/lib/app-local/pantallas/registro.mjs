// app-local/pantallas/registro — «Tu registro» (Altas PR 3, recibo 0312). Vista PURA.
//
// La entrada de la dirección A «La ficha» que el capitán eligió (2026-10-08, informe
// `finanzas-ux-diseno-altas`): lo que el tablero usa de tus préstamos, tarjetas y cuentas, en una
// hoja.
//
//   · LA RESPUESTA PRIMERO: la cifra grande es cuántos datos te pide el tablero, con la barra de cómo
//     está todo lo demás (lo que confirma un papel · lo que dijiste de memoria o es tu palabra · lo que
//     tiene valor sin papel vigente · lo que falta), y debajo cada dato que falta con «Completar».
//   · DESPUÉS, LAS COSAS: préstamos, tarjetas y cuentas, cada una con su resumen, su conteo y
//     «Abrir»; «+ Agregar» por cada clase; y las retiradas.
//
// Abrir, completar y agregar son FORMULARIOS POST a `/registro/ficha`: la identidad de la cosa viaja
// en el cuerpo, nunca en la URL (`contrato.mjs`). Nada de esto se calcula acá: los conteos, lo que se
// pide y el origen de cada dato vienen en el estado (`acciones/registro.mjs`, `ver`). La hoja de esta
// pantalla la comparte la ficha (`CSS_REGISTRO`): todo lleva el prefijo `reg-`, porque las clases de
// la hoja base (`.campo`, `.op`, `.volver`, `.pie`) y del tablero (`.panel`, `.barra`) chocan.

import { avisoDeCopias } from "../../copias-que-caducan.mjs";
import { esc, cabezaDePagina, franja, tabs, chip } from "../../pagina-local.mjs";
import { RUTAS, LISTA_DE_LA_BANDEJA, PASO_CONFIRMAR_UN_DATO } from "../contrato.mjs";
import { CSS_HUECOS, pasoConfirmarUnDato, resumenDeConfianza } from "./huecos.mjs";
import { COMANDO_ENROLAR } from "../../pagos-app.mjs";
import { CSS_SALUD, bloqueCampos, enHoja } from "./salud-bloques.mjs";
import { CSS_AGENTES, bloqueDeAgentesPantalla } from "./agentes.mjs";
import { CSS_SALIDAS, bloqueDeSalidasPantalla } from "./salidas.mjs";
import { pagina, pesos, pesosRedondos, oculto, GUARDA_RECIBIR } from "./marco.mjs";
import { nombreDeEntidad, nombreDeCampo, nombreDeFuente, porQueSePide, mesCorto, fechaCorta, nombreDeCuentaDeCobertura } from "../../nombres-del-hogar.mjs";
import { NOMBRES_DE_PENDIENTE } from "../../pendientes-datos.mjs";
import { agruparPorTarea, viaDePendiente, etapaDePendiente, ETAPAS } from "../../puesta-a-punto.mjs";
import { archivosIguales } from "../../datos-hogar.mjs";
import { estadoDelInicio, panelDeInicio, CSS_INICIO } from "./inicio.mjs";


// Links to «Confirmar un dato» open /registro#confirmar-un-dato, and the browser scrolls that step to the window's top
// edge, under the sticky bar. `scroll-margin-top` stops it below the bar (`--alto-cabeza`, marco.mjs) so its heading
// stays readable.
export const CSS_REGISTRO = `
.reg-ceja{font-size:var(--t-xs);letter-spacing:.08em;text-transform:uppercase;font-weight:600;color:var(--suave);line-height:1.3;margin:0 0 4px}
.reg-volver{display:inline-flex;align-items:center;min-height:44px;font-size:14px;font-weight:600;text-decoration:none}
.registro{display:flex;flex-direction:column;gap:20px;margin:0 0 20px}
.registro p{margin:0}
.registro h2,.registro h3{margin:0;font-size:18px;line-height:1.3}
.registro h3{font-size:var(--t-md)}
.registro form{margin:0}
.registro button{width:auto;min-height:44px;margin:0;padding:10px 18px;font-size:15px;font-weight:600;line-height:1.25}
.registro button.otra{margin:0}
.registro .marca-hueco,.registro .vacio{margin:0}
.reg-panel{background:var(--caja);border:1px solid var(--linea);border-radius:14px;padding:20px;display:flex;flex-direction:column;gap:12px;min-width:0;overflow-wrap:anywhere}
.reg-cab{display:flex;justify-content:space-between;align-items:center;gap:8px 12px;flex-wrap:wrap}
.reg-glosa{font-size:var(--t-xs);line-height:1.4;color:var(--suave)}
.reg-tag{display:inline-block;font-size:var(--t-xs);font-weight:600;padding:1px 7px;border-radius:5px;line-height:1.5;white-space:nowrap;vertical-align:baseline;letter-spacing:0;text-transform:none}
.reg-tag.calc{color:var(--t-acento-texto);background:var(--t-acento-suave)}
.reg-tag.decl{color:var(--t-nec);background:color-mix(in srgb,var(--t-nec) 12%,var(--t-sup))}
.reg-tag.ojo{font-size:var(--t-xs);color:var(--t-ojo-texto);background:var(--t-ojo-suave)}
.reg-tag.neutro{color:var(--suave);background:var(--papel);border:1px solid var(--linea);padding:0 6px;font-weight:500}
/* A tag that says something long ("Saldo hoy: el documento dice otra cosa") is wider than a 320 px phone: let it wrap instead of being cut by the card. */
@media (max-width:480px){.reg-tag{white-space:normal;max-width:100%}}
.reg-ok{color:var(--acento);font-weight:700}
.reg-estrella{color:var(--acento)}
.reg-resp{padding:22px}
.reg-resp-fila{display:flex;align-items:center;gap:14px 28px;flex-wrap:wrap}
.reg-resp-der{display:flex;flex-direction:column;gap:8px;flex:1 1 300px;min-width:0}
.reg-resp-par{display:flex;justify-content:space-between;gap:14px 20px;flex-wrap:wrap}
.reg-resp-par>div{display:flex;flex-direction:column;gap:8px;min-width:0}
.reg-lateral{flex:0 1 380px;align-items:flex-end;gap:4px!important}
.reg-lateral .reg-leyenda{justify-content:flex-end}
.reg-rot{font-size:var(--t-xs);color:var(--suave)}
.reg-nota{font-size:14px;color:var(--suave)}
.reg-hoja{gap:28px}
.reg-hoja .k-franja{margin:0}
#confirmar-un-dato{scroll-margin-top:calc(var(--alto-cabeza) + var(--sp-1))}
.reg-pedidos{border-top:1px solid var(--linea)}
.reg-pedidos .reg-fila:first-child{border-top:0}
.reg-cosas .reg-fila{align-items:start}
.reg-cosas h3{font-size:18px}
.reg-cosas .vacio{display:flex;flex-direction:column;gap:4px}
.reg-cosas .reg-cab{align-items:baseline}
.reg-agregar{display:flex;flex-wrap:wrap;gap:8px}
.reg-enlaces{column-gap:24px}
.registro button.reg-chico{padding:8px 14px;font-size:14px}
.reg-cifra{font-family:var(--t-display);font-size:var(--t-2xl);font-weight:600;line-height:1.05;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.reg-cifra .flecha{color:var(--suave);font-weight:400}
.reg-cifra .despues{color:var(--acento)}
.reg-barra{display:flex;width:100%;height:10px;border-radius:5px;background:var(--linea);overflow:hidden}
.reg-barra i{display:block;height:100%}
.registro .b-papel{background:var(--acento)}
.registro .b-palabra{background:var(--t-nec)}
.registro .b-sin{background:var(--t-unk)}
.registro .b-falta{background:repeating-linear-gradient(135deg,var(--t-ojo) 0 3px,transparent 3px 6px)}
.reg-leyenda{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:var(--t-xs);color:var(--suave)}
.reg-leyenda i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
.reg-lista{list-style:none;margin:0;padding:0}
.reg-fila{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 14px;align-items:center;padding:12px 0;border-top:1px solid var(--linea)}
.reg-lista.sin-borde .reg-fila:first-child{border-top:0}
.reg-nombre{font-weight:600;font-size:15px}
.reg-conteo{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}
.reg-rejilla{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;align-items:start}
.registro button.reg-sec{background:var(--caja);color:var(--tinta);border:1px solid var(--t-linea-fuerte)}
.registro button.reg-sec:hover{border-color:var(--acento)}
.registro .vacio b{color:var(--tinta);font-weight:600}
.pap-avance{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px}
.pap-cifra{font-family:var(--t-display);font-size:var(--t-2xl);font-weight:600;line-height:1.05;font-variant-numeric:tabular-nums}
.pap-avance-t{font-size:var(--t-md);font-weight:600}
.pap-avance .reg-glosa{flex-basis:100%}
.pap-cuenta .reg-glosa{font-size:13px}
.pap-filtro{display:flex;flex-direction:column;gap:6px}
.pap-filtro .k-selector{align-self:flex-start}
.pap-paso{border-left:4px solid var(--t-acento)}
.pap-paso .pap-lead{font-family:var(--t-display);font-size:var(--t-xl);font-weight:700;line-height:1.25}
.pap-acciones{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.pap-fichas{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px}
.reg-tareas{display:block;margin-top:6px}
.pap-ir{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border:1px solid var(--t-linea-fuerte);border-radius:10px;background:var(--t-sup);color:var(--t-tinta);font-size:14px;font-weight:600;text-decoration:none;white-space:nowrap}
.pap-ir:hover{border-color:var(--t-acento)}
.pap-ir.primero{background:var(--t-acento);border-color:var(--t-acento);color:var(--t-sobre-acento)}
.registro button.pap-primero{background:var(--t-acento);border-color:var(--t-acento);color:var(--t-sobre-acento)}
.reg-mantenimiento{margin-top:16px}
.reg-mantenimiento>:not(summary){margin-left:12px;margin-right:12px}
.reg-mantenimiento ul{list-style:none;margin-top:8px;padding:0;display:grid;gap:8px}
.reg-mantenimiento li{display:flex;flex-direction:column;gap:2px;font-size:13px}
.reg-mantenimiento code{font-size:13px;color:var(--t-tinta)}
.reg-fila>.pap-ancho{grid-column:1/-1}
.pap-foco{border:1px solid var(--t-acento);border-radius:10px;padding:12px 16px;background:var(--t-sup)}
.reg-progress{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--sp-6);align-items:center}
.reg-progress>.reg-panel{padding:0 0 0 var(--sp-5);border:0;border-left:3px solid var(--t-acento);border-radius:0;gap:var(--sp-2)}
.reg-progress>.reg-panel:only-child{grid-column:1/-1}
.pap-avance progress{width:100%;height:8px;appearance:none;color:var(--t-acento);background:var(--t-pista);border:0;border-radius:var(--r-1);overflow:hidden}
.pap-avance progress::-webkit-progress-bar{background:var(--t-pista)}.pap-avance progress::-webkit-progress-value{background:var(--t-acento)}.pap-avance progress::-moz-progress-bar{background:var(--t-acento)}
.pap-faltan,.pap-numero{font-size:var(--t-sm);color:var(--t-suave)}
.account-steps{width:100%;table-layout:fixed;border-collapse:collapse}.account-steps th,.account-steps td{padding:var(--sp-2);border:0;border-bottom:1px solid var(--t-linea);text-align:left;white-space:normal;vertical-align:middle}
.account-steps thead th{color:var(--t-suave);font-size:var(--t-xs);text-transform:none;letter-spacing:0}
.account-steps tbody th{font-weight:400;overflow-wrap:anywhere}.account-steps details :is(a,button){max-width:100%;white-space:normal}.account-steps td:last-child,.account-steps th:last-child{text-align:right}
.account-steps details{margin:0;background:transparent;border:0}.account-steps summary{min-height:var(--ctl);padding:var(--sp-3) 0;cursor:pointer;color:var(--t-tinta)}
.account-steps .pap-tira{grid-template-columns:repeat(auto-fit,minmax(min(100%,6ch),1fr))}.account-steps .step-label{display:none}
@media(max-width:760px){.reg-progress{grid-template-columns:minmax(0,1fr);gap:var(--sp-4)}
.account-steps,.account-steps tbody{display:block}.account-steps thead{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
.account-steps tr.pap-cuenta{display:grid;gap:var(--sp-2);border-top:1px solid var(--t-linea);padding:var(--sp-3) 0}.account-steps tr.pap-cuenta>*{padding:0;border:0}
.account-steps .step-label{display:inline-block;min-width:45%;font-size:var(--t-xs);color:var(--t-suave)}}
.pap-tira{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:4px;max-width:480px}
.pap-mes>a,.pap-mes>span{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:44px;padding:4px;border:1px solid var(--linea);border-radius:8px;font-size:var(--t-xs);text-decoration:none;color:var(--tinta)}
.pap-mes[data-estado="vacio"]>span{border-style:dotted;color:var(--suave)}
.pap-mes.obligatorio>a,.pap-mes.obligatorio>span{border:2px solid var(--t-acento)}
.pap-mes-g{font-size:14px;font-weight:700}
.reg-editor{border:1px solid var(--linea);border-radius:14px;background:var(--caja)}
.reg-editor>summary{padding:14px 20px;min-height:44px;font-weight:600;cursor:pointer}
.reg-editor[open]>summary{border-bottom:1px solid var(--linea)}
.reg-editor>.k-franja{padding:20px}
.pap-filtro>summary{min-height:44px;display:flex;align-items:center;cursor:pointer;font-size:14px;font-weight:600}
@media (max-width:760px){.pap-cifra{font-size:var(--t-xl);font-variant-numeric:tabular-nums}.reg-rejilla{grid-template-columns:minmax(0,1fr)}.reg-hoja{gap:18px}.reg-panel,.reg-resp{padding:16px}.reg-lateral{flex-basis:100%;align-items:stretch}.reg-lateral .reg-leyenda{justify-content:flex-start}}
`.trim();

/** La ficha y la baja usan la MISMA cabeza del kit; su vuelta va arriba de la ceja. */
export function cabeceraDeRegistro({ ceja, titulo, volver, href }) {
  return cabezaDePagina({ ceja, titulo, volver: { texto: volver, href } });
}

/** Un importe como se lee en una ficha: sin centavos si son cero (`$12,000`), con ellos si no. */
export const monto = (c) => (c % 100 === 0 ? pesosRedondos(c) : pesos(c));

const valorDe = (campos, bandera) => campos.find((c) => c.bandera === bandera)?.valor ?? null;
const hay = (v) => v != null && String(v).trim() !== "";

/** «de Uno» · «de los dos». */
export const deQuien = (titular) => (titular == null ? "titular por asignar" : titular === "mancomunada" ? "de los dos" : `de ${titular}`);

/** El resumen de una cosa en un renglón, de los valores que ya trae su ficha. Formato, no juicio. */
export function resumenDe(entidad, campos) {
  const v = (b) => valorDe(campos, b);
  const partes = [];
  if (entidad === "prestamo") {
    partes.push(hay(v("monto")) ? monto(v("monto")) : "sin saldo");
    if (hay(v("tasa"))) partes.push(Number(v("tasa")) === 0 ? "sin intereses" : `${v("tasa")} %`);
    if (hay(v("plazo"))) partes.push(`${v("plazo")} mensualidades`);
    partes.push(hay(v("dia-pago")) ? `el ${v("dia-pago")}` : "sin fecha");
    partes.push(deQuien(v("titular")));
  } else if (entidad === "tarjeta") {
    partes.push(hay(v("saldo")) ? `${monto(v("saldo"))}${hay(v("limite")) ? ` de ${monto(v("limite"))}` : ""}` : "sin saldo");
    if (hay(v("tasa"))) partes.push(`${v("tasa")} %`);
    if (hay(v("corte")) || hay(v("pago"))) partes.push([hay(v("corte")) ? `corta el ${v("corte")}` : "", hay(v("pago")) ? `pagas el ${v("pago")}` : ""].filter(Boolean).join(", "));
    partes.push(deQuien(v("titular")));
  } else {
    if (hay(v("institucion"))) partes.push(v("institucion"));
    partes.push(hay(v("saldo")) ? monto(v("saldo")) : "sin saldo");
  }
  return partes.join(" · ");
}

/** Los conteos de una cosa, como etiquetas: «✓ 4 con papel» · «1 de memoria o tu palabra» · «falta 1». */
/** Un botón que abre una ficha: un formulario POST con la identidad en el cuerpo. */
export function botonDeFicha({ entidad, modo, etiqueta = null, campo = null, texto, clase = "reg-sec", vuelta = null }) {
  return `<form method="post" action="${RUTAS.registroFicha}">${oculto("entidad", entidad)}${oculto("modo", modo)}${etiqueta != null ? oculto("etiqueta", etiqueta) : ""}${campo ? oculto("campo", campo) : ""}${ocultosDeVuelta(vuelta)}<button class="${clase}" type="submit">${esc(texto)}</button></form>`;
}

/** I2: el filtro y el pendiente de los que se viene, para volver a ellos tras guardar. */
export const ocultosDeVuelta = (vuelta) => (vuelta ? `${vuelta.de ? oculto("de", vuelta.de) : ""}${vuelta.pendiente ? oculto("pendiente", vuelta.pendiente) : ""}` : "");
/** La URL de la puesta a punto con su filtro (`todo` no viaja). */
export const hrefDePuesta = (de) => (/^(los-dos|por-asignar|persona-\d+)$/.test(de ?? "") ? `${RUTAS.registro}?de=${de}` : RUTAS.registro);

// ── I2 · LA PUESTA A PUNTO: una puerta, por persona ──────────────────────────────────────────
// La MISMA lista de I1, ordenada (`puesta-a-punto.mjs`). Cada pendiente lleva al acto que YA existe
// (ficha, bandeja, documentos en la terminal); filtrar es un enlace GET que no toca sesión.

const FILTRO = { todo: "Todo el hogar", "los-dos": "De los dos", "por-asignar": "Por asignar" };
const textoDeFiltro = (o) => FILTRO[o.valor] ?? o.texto;
const FUENTE = { registro: "tu registro", verificacion: "las marcas de papel", cobertura: "los estados de cuenta en disco", documentos: "los documentos" };
const NADA_EN = { todo: "hoy", "los-dos": "en lo que es de los dos", "por-asignar": "en lo que no tiene titular" };
const MOTIVO_DE_DATO = { "campo-vacio": "falta", vencido: "su papel venció", "solo-declarado": "sólo de memoria", "nunca-verificado": "ningún papel lo confirma", "documento-discrepa": "el documento dice otra cosa: elige cuál usar" };
const ESTADO_DE_MES = { "falta-descargar": "falta bajarlo del portal de tu banco", "requiere-ocr": "es una imagen: se carga con OCR", "por-incorporar": "está en disco y no se ha cargado", "lectura-desconocida": "su lectura está por revisar" };
const VINCULO = { "sin-vinculo": "no tiene carpeta de estados", "vinculo-ambiguo": "su carpeta la comparten varias cosas: no se elige sola", "sin-cuenta": "tiene estados y ninguna tarjeta o cuenta en tu registro" };

/** El NOMBRE de la cosa: su etiqueta, o la carpeta sin dígitos (una terminación no sale). */
const nombreDeCosa = (t) => (t.causa === "objeto-faltante" ? "Tu ingreso" : t.entidad === "documental" ? nombreDeCuentaDeCobertura(t.etiqueta, "").replace(/^Cuenta\s*/, "Carpeta ").trim() : t.etiqueta);

// ── «NUNCA DOCUMENTADA», dicha UNA vez (recibo 0421) ─────────────────────────────────────────
// Una cuenta sin ningún estado no «tiene uno por incorporar»: le falta el PRIMERO, y la app sabe
// cuál (`primerEstadoATraer`: el más reciente que su banco ya publicó). Sin día de corte, el mes es
// la COTA del cierre de mes y el texto admite la duda. Un préstamo no trae estados: registra su
// documento. Las pantallas (paso, «Sigue», Confirmar, «Lo que debes», Estados) dicen esto y nada más.

/** El mes del primer estado, corto: «nov 2026»; sin corte, «oct 2026 o nov 2026». */
export const mesDelPrimero = (primero) => !primero ? "el más reciente"
  : primero.exacto ? mesCorto(primero.periodo) : `${mesCorto(primero.periodo)} o ${mesCorto(primero.siguiente)}`;

/** Qué traer, en una frase: «Falta su primer estado de cuenta: trae el de nov 2026 (cortó el 12 nov)». */
export function primerEstadoDicho(primero) {
  if (!primero) return "Falta su primer estado de cuenta: trae el más reciente que ya publicó tu banco";
  return primero.exacto ? `Falta su primer estado de cuenta: trae el de ${mesCorto(primero.periodo)} (cortó el ${fechaCorta(primero.corte)})`
    : `Falta su primer estado de cuenta: trae el más reciente (${mesCorto(primero.periodo)}, o ${mesCorto(primero.siguiente)} si ya te llegó)`;
}

/**
 * EL PAPEL QUE LO CONFIRMARÍA, en palabras (P5, recibo 0425): `papel` = `papelQueConfirma`. El estado
 * de cuenta con su mes si se sabe («tu estado de cuenta de dic 2026»), el portal como «la app de tu
 * banco», el contrato como «tu contrato». Sin fuentes: «un papel».
 */
export function papelDicho(papel) {
  const nombres = (papel?.fuentes ?? []).map((f) => f === "estado-de-cuenta" ? (papel.periodo ? `tu estado de cuenta de ${mesCorto(papel.periodo)}` : "tu estado de cuenta")
    : f === "portal" ? "la app de tu banco" : f === "contrato" ? "tu contrato" : nombreDeFuente(f, { minuscula: true }));
  if (!nombres.length) return "un papel";
  return nombres.length === 1 ? nombres[0] : `${nombres.slice(0, -1).join(", ")} o ${nombres.at(-1)}`;
}

/** P8 (recibo 0426): por qué importa el ingreso que falta, y dónde se agrega (la puerta que ya existe). */
export const SIN_INGRESO = "sin él no salen «A deudas al mes» ni «Libre de deudas»";

/** El préstamo sin ningún documento: su contrato (o un estado del préstamo) se registra en la Mac. */
export const PRIMER_DOCUMENTO = "Ningún documento de este préstamo todavía: registra su contrato o un estado del préstamo, en la Mac";
const esPrimerEstado = (t) => t?.clase === "estado" && t.motivo === "nunca-documentada";

/** Qué le falta, en una frase. Nunca una cifra: el pendiente no la guarda. */
export function glosaDeTarea(t) {
  if (t.causa === 'compra-por-confirmar') return 'Compra con una posible coincidencia: falta revisar si es la misma';
  if (t.causa === 'saldo-hoy-en-espera') return 'Saldo del portal en espera: falta confirmar su alcance';
  if (t.causa === "objeto-faltante") return `Falta tu ingreso: ${SIN_INGRESO}`;
  if (t.clase === "dato") return `${nombreDeCampo(t.entidad, t.bandera ?? t.alcance)}: ${t.etapa === "bloquea" ? "el tablero lo necesita" : MOTIVO_DE_DATO[t.motivo] ?? "por confirmar"}`;
  if (t.clase === "titular") return "¿De quién es? Titular por asignar";
  if (t.clase === "vinculo") return `Su vínculo con los estados: ${VINCULO[t.motivo] ?? "por revisar"}`;
  if (esPrimerEstado(t)) return t.entidad === "prestamo" ? PRIMER_DOCUMENTO : primerEstadoDicho(t.primero);
  if (t.clase === "estado") return `Estado de ${mesCorto(t.alcance)}: ${ESTADO_DE_MES[t.motivo] ?? "por revisar"}`;
  if (t.clase === "documento") return t.causa === "documento-sin-leer" ? "Un documento registrado sin leer"
    : t.causa === "esperando-documento" ? `${nombreDeCampo(t.entidad, t.bandera ?? t.alcance)}: espera que se lea de un documento` : "Un documento vencido o sin vigencia";
  return "Pendiente por revisar";
}

/** El acto de una tarea: el botón de la ficha o el enlace a su pantalla de siempre. */
export function accionDeTarea(t, de, { primero = false, texto = "Completar" } = {}) {
  const vuelta = { de: de === "todo" ? null : de, pendiente: t.clave };
  const ir = (ruta, texto, guarda = "") => `<a class="pap-ir${primero ? " primero" : ""}" href="${esc(ruta)}"${guarda}>${esc(texto)}</a>`;
  if (t.via === 'anotar') return ir(RUTAS.anotar, 'Confirmar sin duplicar');
  if (t.via === "ficha") return botonDeFicha({ entidad: t.entidad, modo: "editar", etiqueta: t.etiqueta, campo: t.campo, texto, clase: primero ? "pap-primero" : "reg-sec reg-chico", vuelta });
  if (t.via === 'saldo') return `<form method="post" action="${RUTAS.saldoHoy}">${oculto('entidad', t.entidad)}${oculto('etiqueta', t.etiqueta)}${oculto('retomar_fecha', t.alcance)}<button class="${primero ? 'pap-primero' : 'reg-sec reg-chico'}" type="submit">${!primero && texto === 'Continuar' ? texto : 'Retomar saldo'}</button></form>`;
  if (t.via === "alta") return ir("#reg-debes-t", "Agregarla");
  if (t.via === "perfil") return ir(RUTAS.registroIngreso, "Agregar ingreso");
  // I4 (recibo 0392): un estado por bajar se elige con el selector de la Mac, sin carpetas de por medio.
  if (t.via === "portal") return ir(RUTAS.estados, "Elegir los PDF descargados", GUARDA_RECIBIR);
  if (t.via === "bandeja") return ir(LISTA_DE_LA_BANDEJA, "Abrir la bandeja");
  // El paso vive en esta misma página: un ancla, jamás una redirección (I10, recibo 0416: sin bucle).
  if (t.via === "huecos") return ir(PASO_CONFIRMAR_UN_DATO, "Confirmar un dato");
  // 0421: el documento del préstamo entra por la bandeja de documentos, no por la de estados.
  // El documento no tiene pantalla todavía: se dice dónde queda el paso, sin comando.
  return `<a class="pap-ir${primero ? " primero" : ""}" href="${RUTAS.registro}#mantenimiento">Ver cómo, al final de Tu registro</a>`;
}
const enLaMac = (t) => (["estado", "documento"].includes(t.clase) ? " · se hace en la Mac" : "");

// ── una fila por TAREA (recibo 0399) ─────────────────────────────────────────────────────────
// Cada número dice qué cuenta. La tarea es `clase|via` (`agruparPorTarea`): el sitio donde se
// resuelve decide la fila, no la cosa de la que cuelga.
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const QUE_CUENTA = {
  'dato|anotar': (g) => `${plural(g.n, 'compra provisional', 'compras provisionales')} con coincidencias por revisar`,
  'dato|saldo': (g) => `${plural(g.n, 'observación de saldo', 'observaciones de saldo')} en espera de confirmar su alcance`,
  "dato|ficha": (g) => `${plural(g.n, "dato", "datos")} de tus préstamos, tarjetas y cuentas por completar o confirmar`,
  // I5 (recibo 0400): tu respuesta y un documento dicen cosas distintas; se elige en la ficha.
  "diferencia|ficha": (g) => `${plural(g.n, "dato", "datos")} donde el documento dice otra cosa que tu respuesta: elige cuál usar`,
  "dato|huecos": (g) => `${plural(g.n, "dato", "datos")} de gastos fijos, ingresos y demás por confirmar`,
  "dato|perfil": () => "Falta tu ingreso",
  "titular|ficha": (g) => `${plural(g.n, "ficha sin titular", "fichas sin titular")}: ¿de quién es?`,
  "vinculo|ficha": (g) => `${plural(g.n, "ficha sin su carpeta", "fichas sin su carpeta")} de estados de cuenta`,
  "vinculo|alta": (g) => `${plural(g.n, "carpeta de estados", "carpetas de estados")} sin tarjeta o cuenta en tu registro`,
  "estado|portal": (g) => `${plural(g.n, "estado de cuenta", "estados de cuenta")} por bajar del portal de tu banco`,
  "estado|bandeja": (g) => `${plural(g.n, "estado de cuenta", "estados de cuenta")} por incorporar`,
  "documento|documentos": (g) => `${plural(g.n, "documento", "documentos")} por revisar`,
  // 0421: el único `estado` que va a documentos es el préstamo sin ningún documento.
  "estado|documentos": (g) => `${plural(g.n, "préstamo sin ningún documento", "préstamos sin ningún documento")}: su contrato o un estado del préstamo`,
};
// Dentro de UNA ficha (su caja y su tarjeta en «Lo que debes/tienes»), lo de la ficha se dice de ella.
const QUE_CUENTA_EN_FICHA = {
  "dato|ficha": (g) => `${plural(g.n, "dato", "datos")} por completar o confirmar`,
  "diferencia|ficha": (g) => `${plural(g.n, "dato", "datos")} donde el documento dice otra cosa: elige cuál usar`,
  "titular|ficha": () => "falta su titular: ¿de quién es?",
  "vinculo|ficha": () => "falta su carpeta de estados de cuenta",
  // 0421: una ficha sin ningún estado no tiene «uno por bajar» con mes: le falta el primero.
  "estado|portal": (g) => (g.por_cosa.every((c) => esPrimerEstado(c.primera)) ? `falta su primer estado de cuenta (${mesDelPrimero(g.primera.primero)})` : null),
  "estado|documentos": () => "falta su primer documento: su contrato o un estado del préstamo",
};
/** Qué cuenta una tarea, en una frase con su número. Lo que no tiene frase propia nombra su clase. */
export const queCuentaLaTarea = (g, { enFicha = false } = {}) => {
  const propio = (enFicha ? QUE_CUENTA_EN_FICHA : {})[g.tarea]?.(g);
  if (propio && g.tarea === "estado|portal") return propio;
  const texto = propio ?? QUE_CUENTA[g.tarea]?.(g) ?? `${plural(g.n, "pendiente", "pendientes")}: ${NOMBRES_DE_PENDIENTE[g.clase].toLowerCase()}`;
  // Cada cosa con sus meses; la que no tiene ninguno todavía, con el de su primer estado.
  const periodos = g.tarea === "estado|portal" ? g.por_cosa.map((c) => `${nombreDeCosa(c.primera)}: ${esPrimerEstado(c.primera)
    ? `su primer estado, ${mesDelPrimero(c.primera.primero)}` : [...new Set(c.periodos)].sort().map(mesCorto).join(", ")}`
  ).join("; ") : "";
  return periodos ? `${texto} · ${periodos}` : texto;
};
const mayuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const DE_COSAS = { ficha: ["ficha", "fichas"], portal: ["carpeta", "carpetas"], bandeja: ["carpeta", "carpetas"] };
/** Lo que acompaña al número: cuántas cosas toca, cuántos necesita hoy el tablero, por dónde se empieza. */
function glosaDeLaTarea(g) {
  const partes = [];
  if (g.bloquean) partes.push(g.bloquean === g.n ? `el tablero ${g.n === 1 ? "lo" : "los"} necesita hoy` : `el tablero necesita ${g.bloquean} hoy`);
  const cosas = DE_COSAS[g.via];
  // Titular y vínculo ya cuentan fichas en su frase: no se repite «en N fichas».
  if (cosas && g.cosas > 1 && !["titular", "vinculo"].includes(g.clase)) partes.push(`en ${plural(g.cosas, ...cosas)}`);
  if ((g.via === "ficha" || g.via === "huecos") && g.n === 1) partes.push(`${nombreDeCosa(g.primera)} · ${glosaDeTarea(g.primera)}`);
  if (g.via === "perfil") partes.push(SIN_INGRESO);
  if (["estado", "documento"].includes(g.clase)) partes.push("se hace en la Mac");
  return partes.join(" · ");
}
/**
 * La fila de una tarea: qué cuenta, su glosa y el botón a donde se resuelve. `enFicha`: la tarea
 * vive en la ficha abierta (su formulario está debajo), así que no lleva botón a sí misma.
 */
export function filaDeTarea(g, { de = "todo", enFicha = false } = {}) {
  const glosa = enFicha && g.via === "ficha" ? "aquí abajo, en esta ficha" : glosaDeLaTarea(g);
  // Responsable sólo cuando hay uno asignado: «por asignar» en cada fila es ruido (I1 lo deja vacío).
  const responsable = g.primera.responsable ? ` · le toca a ${g.primera.responsable}` : "";
  // Una tarea de ficha en varias fichas: un botón por ficha, con su nombre y su conteo.
  const accion = enFicha && g.via === "ficha" ? ""
    : g.via === "ficha" && g.por_cosa.length > 1 ? `<span class="pap-fichas">${g.por_cosa.map((c) => accionDeTarea(c.primera, de, { texto: `${nombreDeCosa(c.primera)} · ${c.n}` })).join("")}</span>`
      : accionDeTarea(g.primera, de);
  return `<li class="reg-fila" data-tarea="${esc(g.tarea)}" data-pendiente="${esc(g.primera.clave)}"><span><span class="reg-nombre">${esc(mayuscula(queCuentaLaTarea(g, { enFicha })))}</span><br><span class="reg-glosa">${esc(glosa)}${esc(responsable)}</span></span>${accion}</li>`;
}
/** Las tareas de los pendientes CRUDOS de una ficha (los de I1, sin etapa ni vía todavía). `primero`: el de su ficha (0421). */
export const tareasDeFicha = (pendientes, { primero = null } = {}) => agruparPorTarea(pendientes
  .map((p) => ({ ...p, entidad: p.objeto.entidad, etiqueta: p.objeto.etiqueta, etapa: etapaDePendiente(p), ...viaDePendiente(p),
    ...(esPrimerEstado(p) ? { primero } : {}) }))
  .sort((a, b) => ETAPAS.indexOf(a.etapa) - ETAPAS.indexOf(b.etapa)));
/** El resumen de una tarjeta de «Lo que debes/tienes»: cada número con su nombre, jamás un total mezclado. */
export const resumenDeTareas = (tareas) => mayuscula(tareas.map((g) => queCuentaLaTarea(g, { enFicha: true })).join(" · "));

function bloqueDeFoco(p) {
  if (!p.foco) return "";
  if (p.foco.sigue) {
    const t = p.foco.sigue;
    return `<div class="pap-foco" data-foco="sigue"><p><b>Aquí te quedaste:</b> ${esc(nombreDeCosa(t))} · ${esc(glosaDeTarea(t))}. Sigue pendiente.</p></div>`;
  }
  // Fuera de la lista ⇒ resuelto, salvo que sus fuentes no se pudieron leer: entonces no se afirma.
  return !p.foco.decidible
    ? `<div class="pap-foco" data-foco="desconocido"><p>⊘ No se puede confirmar si lo que acabas de responder cerró su pendiente: una fuente no se pudo leer.</p></div>`
    : `<div class="pap-foco" data-foco="resuelto"><p><b>✓ Ese pendiente ya no está en la lista.</b> Sigue con el siguiente paso.</p></div>`;
}

/** Un panel de esta hoja (`reg-panel`). */
const panelPap = (id, titulo, glosa, cuerpo, clase = "") => `<section class="reg-panel${clase}" aria-labelledby="${id}"><div class="reg-cab"><h3 id="${id}">${esc(titulo)}</h3>${glosa ? `<span class="reg-glosa">${esc(glosa)}</span>` : ""}</div>${cuerpo}</section>`;

// ── D2 = b (recibo 0424): «X de N cuentas al día» y, por cuenta, sus tres pasos siempre a la vista ──
const esperanPapel = (n) => (n ? `${plural(n, "dato contestado espera", "datos contestados esperan")} papel` : "");

/** El número de una cuenta, UNO: «Al día» o «N por hacer», y lo que sólo espera papel dicho aparte. */
function estadoDeCuenta(c) {
  if (c.estado === "desconocido") return "⊘ No se pudo confirmar si está al día";
  const papel = c.esperan_papel ? ` · ${esperanPapel(c.esperan_papel)}` : "";
  if (c.estado === "al-dia") return `✓ Al día${papel}`;
  return `${c.por_hacer} por hacer${papel}${c.estado === "defecto" ? " · hay cosas por revisar" : ""}`;
}

function stepCells(account) {
  return account.medidor.map(({ paso, marca, por_hacer, esperan_papel }) => {
    // An answered step can be done for now without any document confirming the answer.
    const waiting = marca === "hecho" && esperan_papel > 0;
    const state = waiting ? "neutral" : { hecho: "ok", falta: "warn" }[marca];
    const text = marca === "desconocido" ? "No se pudo confirmar"
      : marca === "no-aplica" ? (paso === "saldo-hoy" ? "Opcional" : "No aplica")
      : marca === "hecho" ? (waiting ? "Espera papel" : "Al día")
      : paso === "confirmar" ? plural(por_hacer, "dato", "datos") : "Pendiente";
    return `<td data-paso="${paso}" data-marca="${marca}"><span class="step-label">${esc(TITULO_DE_PASO[paso])}</span>${chip(text, state)}</td>`;
  }).join("");
}

/**
 * La tira de seis meses de una cuenta (`tira`, de `tiraDeCuenta`): ✓ cargado · ⚠ en tu Mac sin cargar ·
 * ? por traer · en blanco si la cuenta no tiene registro de ese mes. El último mes, el obligatorio, lleva borde. Cada mes
 * que pide algo es un enlace: traerlo a «Tus estados de cuenta», cargarlo desde la lista de la bandeja de la misma pantalla.
 */
const MES_DE_TIRA = { cargado: ["✓", "cargado"], "en-disco": ["⚠", "en tu Mac, sin cargar"], falta: ["?", "por traer"] };
function tiraDeMeses(c, de) {
  if (!c.tira) return "";
  const celdas = c.tira.meses.map((m) => {
    const [glifo, dicho] = MES_DE_TIRA[m.estado] ?? ["", "sin registro de este mes"];
    const dentro = `<span class="pap-mes-n">${esc(mesCorto(m.periodo))}</span><span class="pap-mes-g" aria-hidden="true">${glifo}</span>`;
    const href = m.estado === "falta" ? `${RUTAS.estados}?cuenta=${c.clave}&amp;de=${esc(de)}` : m.estado === "en-disco" ? LISTA_DE_LA_BANDEJA : null;
    const cuerpo = href ? `<a href="${href}"${m.estado === "falta" ? GUARDA_RECIBIR : ""} title="${esc(`${mesCorto(m.periodo)}: ${dicho}`)}">${dentro}</a>` : `<span title="${esc(`${mesCorto(m.periodo)}: ${dicho}`)}">${dentro}</span>`;
    return `<li class="pap-mes${m.obligatorio ? " obligatorio" : ""}" data-mes="${m.periodo}" data-estado="${m.estado ?? "vacio"}">${cuerpo}</li>`;
  }).join("");
  return `<ol class="pap-tira" aria-label="Últimos seis meses de ${esc(c.etiqueta)}">${celdas}</ol>`;
}

/** Lo que falta de la cuenta, en una línea: el primer paso que pide algo de ti. */
function glosaDeCuenta(c) {
  const s = c.pasos.find((x) => x.marca === "falta");
  return s ? glosaDePaso(s) : "";
}

/** El diferido a meses de una tarjeta sólo se dice mientras falta: el chip del tablero lleva a su ancla. */
function filaDeDiferido(c, ancla) {
  const d = c.diferido;
  if (!d || c.objeto.entidad !== "tarjeta" || ["medido", "declarado"].includes(d.estado)) return "";
  const glosa = d.periodo || d.estado !== "sin-leer" ? DIFERIDO[d.estado](d) : "";
  return `<p class="reg-glosa" data-extra="diferido" data-diferido="${esc(d.estado)}"${ancla ? ` id="pap-diferido"` : ""}><b>Diferido a meses:</b> ${esc(glosa)}</p>`;
}
const DIFERIDO = {
  "sin-leer": (d) => `Tu estado de ${mesCorto(d.periodo)} ya está, pero su lector no lo trajo: por ahora la tarjeta se simula entera`,
  "espera-estado": () => "Llega con su estado de cuenta: nadie te lo pregunta. Mientras, la tarjeta se simula entera",
};

/** «¿Cuánto debes hoy?» de una tarjeta o préstamo: abre su paso Confirmar en esa tarjeta (D1, recibo 0423). */
const enlaceDeDeudaHoy = (c, de) => (["tarjeta", "prestamo"].includes(c.objeto.entidad)
  ? `<form method="post" action="${RUTAS.registroConfirmar}#cnf-deuda-hoy">${oculto("entidad", c.objeto.entidad)}${oculto("etiqueta", c.etiqueta)}${ocultosDeVuelta({ de: de === "todo" ? null : de })}<button class="reg-sec reg-chico" type="submit">¿Cuánto debes hoy?</button></form>` : "");


function panelDePuesta(e) {
  const p = e.puesta;
  const choices = p.opciones.map((o) => ({
    href: o.valor === "todo" ? `${RUTAS.registro}?de=todo` : hrefDePuesta(o.valor),
    text: textoDeFiltro(o), current: o.valor === p.filtro, count: o.n,
  }));
  const filtro = `<details class="pap-filtro"><summary>De quién: ${esc(textoDeFiltro(p.opciones.find((o) => o.valor === p.filtro) ?? p.opciones[0]))}</summary>${tabs("De quién son las cosas por hacer", choices)}
<p class="reg-glosa">Filtra por titular de cada cosa. No cambia con quién entraste ni lo que puedes hacer.</p></details>`;
  const aviso = p.filtro_invalido ? `<p class="pap-aviso" role="status" data-filtro="invalido">⊘ Ese filtro no es una persona de tu hogar: se muestra todo el hogar.</p>` : "";
  const desconocido = p.estado === "desconocido" ? `<p class="marca-hueco">⊘ No se pudo leer: ${esc(p.desconocidas.map((f) => FUENTE[f] ?? f).join(", "))}. La lista puede estar incompleta.</p>` : "";
  const modelo = p.pasos;
  // Waiting for a statement is not another action: keep both model counts separate.
  const a = p.avance;
  const cuentasAlDia = a?.total ? `<span class="pap-cifra">${a.al_dia} de ${a.total}</span><span class="pap-avance-t">${a.total === 1 ? "cuenta al día" : "cuentas al día"}</span>` : "";
  const faltan = a ? `<p class="pap-faltan" data-por-hacer="${a.por_hacer}" data-esperan-papel="${a.esperan_papel}">${a.por_hacer === 1 ? "Te falta" : "Te faltan"} ${plural(a.por_hacer, "cosa", "cosas")} · ${a.esperan_papel} ${a.esperan_papel === 1 ? "espera" : "esperan"} papel</p>` : "";
  const avance = a?.total ? `<div class="pap-avance" data-avance="${a.al_dia}/${a.total}">${cuentasAlDia}<progress value="${a.al_dia}" max="${a.total}" aria-label="Cuentas al día"></progress>${faltan}</div>` : "";
  const sg = p.sigue;
  const sigue = sg?.tipo === "paso"
    ? panelPap("pap-paso-t", "Sigue", TITULO_DE_PASO[sg.paso.paso], `<p class="pap-lead">${esc(sg.cuenta.etiqueta)}</p><p>${esc(glosaDePaso(sg.paso))}.</p><div class="pap-acciones">${accionesDePaso(sg.paso, p.filtro, true, sg.cuenta, sg.foco ?? null).join("")}</div>`, " pap-paso")
    : sg?.tipo === "tarea"
      ? panelPap("pap-paso-t", "Sigue", NOMBRES_DE_PASO[sg.tarea.etapa], `<p class="pap-lead">${esc(nombreDeCosa(sg.tarea))}</p><p>${esc(glosaDeTarea(sg.tarea))}${esc(enLaMac(sg.tarea))}.</p><div class="pap-acciones">${accionDeTarea(sg.tarea, p.filtro, { primero: true })}</div>`, " pap-paso")
      : panelPap("pap-paso-t", "Sigue", "", p.estado === "desconocido" ? `<p>⊘ No se puede decir qué sigue: hay fuentes que no se pudieron leer.</p>`
        : p.estado === "sin-datos" ? `<p>⊘ Todavía no hay datos para evaluar. Empieza por agregar tus préstamos, tarjetas y cuentas.</p>`
          : `<p><b>Nada por hacer ${esc(NADA_EN[p.filtro] ?? `de ${p.persona}`)}.</b></p><p class="reg-glosa">${a?.esperan_papel ? `${esc(mayuscula(esperanPapel(a.esperan_papel)))}: llegan solos con tus estados o los confirmas en «Confirmar un dato». ` : ""}Esto no declara completas tus finanzas: la cobertura sigue en «Tus estados de cuenta».</p>`);
  // El primer diferido que todavía no llegó lleva el ancla del chip del tablero (P8).
  let anclaDiferido = true;
  const cuentas = modelo?.cuentas.map((c) => {
    const ancla = anclaDiferido && c.diferido && !["medido", "declarado"].includes(c.diferido.estado) && c.objeto.entidad === "tarjeta";
    if (ancla) anclaDiferido = false;
    const glosa = glosaDeCuenta(c);
    const next = c.pasos.find((step) => step.marca === "falta");
    const [primary = "", fallback = ""] = next ? accionesDePaso(next, p.filtro, false, c, null, "Continuar") : [];
    const more = `<span class="pap-numero">${esc(estadoDeCuenta(c))}</span>${tiraDeMeses(c, p.filtro)}`
      + (c.objeto.entidad === "prestamo" ? `<p class="reg-glosa">Este préstamo no trae estados de cuenta.</p>` : "")
      + (glosa ? `<p class="reg-glosa">${esc(glosa)}</p>` : "") + filaDeDiferido(c, ancla)
      + `<div class="pap-acciones">${fallback}${enlaceDeDeudaHoy(c, p.filtro)}</div>`;
    return `<tr class="pap-cuenta" data-cuenta-estado="${esc(c.estado)}"><th scope="row"><details><summary><span class="reg-nombre">${esc(c.etiqueta)}</span></summary>${more}</details></th>`
      + `${stepCells(c)}<td class="row-action">${primary}</td></tr>`;
  }).join("") ?? "";
  const porCuenta = cuentas ? panelPap("pap-cuentas-t", "Tus cuentas", "tres pasos por cuenta",
    `<table class="account-steps" aria-labelledby="pap-cuentas-t"><thead><tr><th scope="col">Cuenta</th>${Object.values(TITULO_DE_PASO).map((title) => `<th scope="col">${esc(title)}</th>`).join("")}<th scope="col">Siguiente paso</th></tr></thead><tbody>${cuentas}</tbody></table>`) : "";
  const delHogar = modelo?.del_hogar.length ? panelPap("pap-hogar-t", "Del hogar", "datos que necesita el plan", `<ul class="reg-lista">${agruparPorTarea(modelo.del_hogar).map((g) => filaDeTarea(g, { de: p.filtro })).join("")}</ul>`) : "";
  const sinPaso = modelo?.sin_paso.length ? panelPap("pap-revisar-t", "Por revisar", "estas cosas aún no tienen un paso de cuenta", `<ul class="reg-lista">${agruparPorTarea(modelo.sin_paso).map((g) => filaDeTarea(g, { de: p.filtro })).join("")}</ul>`) : "";
  // FIC-101: «Campos verificados» vive junto al resumen de confianza, con el mismo juez que era el de Salud.
  const campos = e.salud ? enHoja(bloqueCampos(e.salud)) : "";
  return franja("pap-t", "Poner al día", "una cuenta a la vez", `${bloqueDeFoco(p)}${aviso}<div class="reg-progress reg-panel">${avance}${sigue}</div>${desconocido}${porCuenta}<div class="reg-rejilla">${delHogar}${sinPaso}</div>${e.confirmar ? resumenDeConfianza(e.confirmar) : ""}${campos}${filtro}`);
}
const TITULO_DE_PASO = { estados: "Estados de cuenta", "saldo-hoy": "Saldo de hoy", confirmar: "Confirmar" };
function glosaDePaso(s) {
  if (s.paso === "estados") {
    // 0421: sin ningún estado, cuál traer; con meses, lo que se baja aparte de lo que ya está en la Mac.
    if (s.sin_mes) return primerEstadoDicho(s.primero);
    const bajar = s.meses.filter((m) => !m.en_disco).map((m) => m.nombre), enMac = s.meses.filter((m) => m.en_disco).map((m) => m.nombre);
    const partes = [bajar.length ? `Por bajar del portal: ${bajar.join(", ")}` : "", enMac.length ? `Ya en tu Mac, sin cargar: ${enMac.join(", ")}` : ""].filter(Boolean);
    if (partes.length) return partes.join(" · ");
    return s.corte_sin_leer?.length ? `${corteSinLeerDicho(s)}. ${salidaDelCorte(s)}` : "Datos del corte: hace falta el estado de cuenta";
  }
  if (s.paso === "saldo-hoy") return "Saldo de hoy: confirma el alcance de lo que ves en tu app";
  return `${plural(s.por_hacer ?? s.n, "dato", "datos")} por confirmar${s.pendientes.some((p) => p.causa === "diferencia-de-fuentes") ? ": el documento dice otra cosa" : ""}`;
}

// ── P4 (recibo 0425): el estado ya está y falta un dato del corte que el lector no leyó ───────────
// Se dice la verdad —qué estado ya está y qué dato falta— y su salida. D4 (recibo 0427): el pago mínimo
// se BUSCA en tu estado (`/registro/buscar`: lo señalas una vez y el lector aprende la regla de tu banco)
// y la app del banco en «Ver todos los datos» (0408) queda de respaldo; el saldo conserva esa salida.
const DATO_DEL_CORTE = { pago_minimo: ["el pago mínimo", "su lector todavía no lo lee"], saldo: ["el saldo al corte", "la lectura de tu estado no lo pudo confirmar"] };
/** «Tu estado de nov 2026 ya está. Falta el pago mínimo: su lector todavía no lo lee». */
export function corteSinLeerDicho(s) {
  const ya = s.ultimo ? `Tu estado de ${mesCorto(s.ultimo)} ya está` : "Tus estados ya están";
  return `${ya}. Falta ${s.corte_sin_leer.map((c) => (DATO_DEL_CORTE[c] ?? [nombreDeCampo("tarjeta", c).toLowerCase(), "su lector todavía no lo lee"]).join(": ")).join("; ")}`;
}
/** La salida que ya existe: anotarlo desde la app del banco en la ficha (el editor avanzado, fuente portal). */
export const SALIDA_DEL_CORTE = "Si lo ves en la app de tu banco, anótalo en «Ver todos los datos»";
export const botonDelCorte = (s, cuenta, de, { primero = false, texto = null } = {}) => botonDeFicha({ entidad: cuenta.objeto?.entidad ?? cuenta.entidad, modo: "editar",
  etiqueta: cuenta.etiqueta, campo: s.corte_sin_leer[0], texto: texto ?? (primero ? verboDelCorte(s) : "Anotarlo desde la app"), clase: primero ? "pap-primero" : "reg-sec reg-chico",
  vuelta: { de: de === "todo" ? null : de, pendiente: null } });
/** D4: lo que se busca en tu estado. Cerrada como `CAMPOS_BUSCABLES` del acto (un test las cruza). */
export const CAMPOS_BUSCABLES_EN_ESTADO = Object.freeze(["pago_minimo"]);
const buscable = (s) => CAMPOS_BUSCABLES_EN_ESTADO.includes(s.corte_sin_leer?.[0]);
export const SALIDA_DEL_MINIMO = "Señálalo una vez en tu estado y los meses siguientes se llenan solos. Si no lo encuentras ahí, anótalo desde la app de tu banco";
export const salidaDelCorte = (s) => (buscable(s) ? SALIDA_DEL_MINIMO : SALIDA_DEL_CORTE);
/** «Búscalo en tu estado de nov 2026». */
export const textoDeBuscar = (s) => `Búscalo en tu estado${s.ultimo ? ` de ${mesCorto(s.ultimo)}` : ""}`;
/** El botón que abre el estado ya cargado para señalar el dato (la identidad viaja en el cuerpo). */
export const botonDeBuscar = (s, cuenta, de, { primero = false, texto = null } = {}) => `<form method="post" action="${RUTAS.registroBuscar}">${oculto("entidad", cuenta.objeto?.entidad ?? cuenta.entidad)}${oculto("etiqueta", cuenta.etiqueta)}${oculto("campo", s.corte_sin_leer[0])}${ocultosDeVuelta({ de: de === "todo" ? null : de })}<button class="${primero ? "pap-primero" : "reg-sec reg-chico"}" type="submit">${esc(texto ?? textoDeBuscar(s))}</button></form>`;
/** Las salidas del dato del corte: buscarlo en tu estado y, de respaldo, la app del banco; o sólo la app. */
const cutActions = (s, cuenta, de, opts) => buscable(s)
  ? [botonDeBuscar(s, cuenta, de, opts), botonDelCorte(s, cuenta, de, { texto: "Lo veo en la app de mi banco" })]
  : [botonDelCorte(s, cuenta, de, opts)];
export const salidasDelCorte = (s, cuenta, de, opts = {}) => cutActions(s, cuenta, de, opts).join("");
// Reads only the missing datum, never `s.paso`: Estados passes its account, which is not a step.
const verboDelCorte = (s) => (buscable(s) ? textoDeBuscar(s) : `Anotar ${DATO_DEL_CORTE[s.corte_sin_leer[0]]?.[0] ?? "el dato"} desde la app`);

/** EL VERBO del botón de un paso (D2 = b): lo que vas a hacer, no «Sigue». */
export function verboDePaso(s) {
  if (s.paso === "estados") {
    if (s.sin_mes) return `Traer el estado de ${mesDelPrimero(s.primero)}`;
    const bajar = s.meses.filter((m) => !m.en_disco), enMac = s.meses.filter((m) => m.en_disco);
    if (bajar.length) return bajar.length === 1 ? `Traer el estado de ${bajar[0].nombre}` : `Traer ${bajar.length} estados`;
    if (enMac.length) return enMac.length === 1 ? `Cargar el estado de ${enMac[0].nombre}` : `Cargar ${enMac.length} estados`;
    if (s.corte_sin_leer?.length) return verboDelCorte(s);
    return "Ver qué falta del corte";
  }
  if (s.paso === "saldo-hoy") return "Retomar tu saldo de hoy";
  return s.pendientes.some((p) => p.causa === "diferencia-de-fuentes") && (s.por_hacer ?? s.n) === 1 ? "Elegir cuál usar"
    : `Confirmar ${plural(s.por_hacer ?? s.n, "dato", "datos")}`;
}
function accionesDePaso(s, de, primero = false, cuenta = null, foco = null, rotulo = null) {
  const texto = rotulo ?? (primero ? verboDePaso(s) : "Continuar");
  // P4 + D4: con sus estados ya cargados, el mínimo se busca en tu estado (la app del banco, de respaldo).
  if (s.paso === "estados" && cuenta && s.corte_sin_leer?.length) return cutActions(s, cuenta, de, { primero, texto: rotulo });
  // PP5: el paso «estados» enlaza a la recepción con la cuenta (su clave opaca) ya elegida.
  if (s.paso === "estados" && cuenta) return [`<a class="pap-ir${primero ? " primero" : ""}" href="${RUTAS.estados}?cuenta=${cuenta.clave}&amp;de=${esc(de)}"${GUARDA_RECIBIR}>${esc(texto)}</a>`];
  // PP7: el paso «confirmar» tiene su propia pantalla (la identidad de la cuenta, en el cuerpo).
  if (s.paso === "confirmar" && cuenta) {
    return [`<form method="post" action="${RUTAS.registroConfirmar}">${oculto("entidad", cuenta.objeto.entidad)}${oculto("etiqueta", cuenta.etiqueta)}${ocultosDeVuelta({ de: de === "todo" ? null : de })}<button class="${primero ? "pap-primero" : "reg-sec reg-chico"}" type="submit">${esc(texto)}</button></form>`];
  }
  // Un campo reservado al corte nunca abre la pregunta manual de la ficha.
  const t = s.paso === "estados" ? s.pendientes.find((p) => p.clase === "estado") ?? { ...s.pendientes[0], via: "portal" } : s.pendientes.find((p) => p.clave === foco) ?? s.pendientes[0];
  return [accionDeTarea(t, de, { primero, texto })];
}

const NOMBRES_DE_PASO = { bloquea: "el tablero lo necesita hoy", "documento-recibido": "un documento espera", "dato-necesario": "un dato que falta", "por-descargar": "un estado por bajar", actualidad: "para tenerlo al día" };

function filaDeCosa(entidad, f) {
  const primero = entidad === "prestamo" && Number(valorDe(f.campos, "prioritaria")) === 1;
  return `<li class="reg-fila" data-ficha="${esc(`${entidad}|${f.etiqueta}`)}"><span><span class="reg-nombre">${primero ? `<span class="reg-estrella" title="va primero">★</span> ` : ""}${esc(f.etiqueta)}</span><br><span class="reg-glosa">${esc(resumenDe(entidad, f.campos))}</span></span>${botonDeFicha({ entidad, modo: "editar", etiqueta: f.etiqueta, texto: "Abrir", clase: "reg-sec reg-chico" })}</li>`;
}

const AGREGAR = { prestamo: "+ Agregar préstamo", tarjeta: "+ Agregar tarjeta", cuenta: "+ Agregar cuenta" };
const VACIA = {
  prestamo: "Ningún préstamo todavía. Un préstamo es lo que debes con un plazo y una mensualidad.",
  tarjeta: "Ninguna tarjeta todavía. Una tarjeta de crédito: lo que debes, su límite y sus fechas.",
  cuenta: "Ninguna cuenta todavía.",
};

function panelDeCosas(e, entidad) {
  const lista = e.fichas[entidad];
  const id = `reg-${entidad}-t`;
  const cuerpo = lista.length ? `<ul class="reg-lista sin-borde">${lista.map((f) => filaDeCosa(entidad, f)).join("\n")}</ul>` : `<div class="vacio">${esc(VACIA[entidad])}</div>`;
  const nota = entidad === "cuenta" ? `<p class="reg-glosa">Una cuenta dice cuánto HAY: el lado de lo que tienes. Las metas de ahorro miden su avance con ella.</p>` : "";
  const glosa = entidad === "cuenta" ? `<span class="reg-glosa">lo que tienes</span>` : "";
  // Un préstamo NUEVO que liquidó tarjetas no es un alta suelta (recibo 0402): su pantalla también marca
  // las tarjetas pagadas por traspaso, para que la deuda se mude sin contarse dos veces.
  const refinanciar = entidad === "prestamo" ? `<a class="reg-volver" href="${RUTAS.refinanciar}">Registrar un refinanciamiento</a>` : "";
  return `<section class="reg-panel reg-cosas" aria-labelledby="${id}"><div class="reg-cab"><h3 id="${id}">${esc(nombreDeEntidad(entidad, { plural: true }))}</h3>${glosa}</div>${cuerpo}${nota}<div class="reg-agregar">${botonDeFicha({ entidad, modo: "alta", texto: AGREGAR[entidad], clase: "reg-sec reg-chico" })}${refinanciar}</div></section>`;
}

function panelDeRetiradas(e) {
  // «Reactivar» SIMULA (como toda baja): la identidad y la baja viajan en el cuerpo del POST.
  const reactivar = (ent, et) => `<form method="post" action="${RUTAS.registroBajaSimular}">${oculto("entidad", ent)}${oculto("etiqueta", et)}${oculto("accion", "reactivar")}<button class="reg-sec reg-chico" type="submit">Reactivar</button></form>`;
  const filas = ["tarjeta", "prestamo"].flatMap((ent) => e.retiradas[ent].map((et) => `<li class="reg-fila" data-retirada="${esc(`${ent}|${et}`)}"><span><span class="reg-nombre">${esc(et)}</span><br><span class="reg-glosa">${esc(nombreDeEntidad(ent))} retirada: ya no cuenta en el tablero; su historia se queda</span></span>${reactivar(ent, et)}</li>`));
  const cuerpo = filas.length ? `<ul class="reg-lista sin-borde">${filas.join("\n")}</ul>`
    : `<div class="vacio"><b>Ninguna todavía</b> Una tarjeta o un préstamo que ya no tienes se retira: deja de contar en el tablero y su historia se queda.</div>`;
  return `<section class="reg-panel reg-cosas" aria-labelledby="reg-ret-t"><h3 id="reg-ret-t">Retiradas</h3>${cuerpo}</section>`;
}

// Lo que todavía no tiene pantalla: un sitio donde un comando se nombra, plegado y al final (lenguaje-claro.mjs;
// el otro es «Aparatos»). Ninguna otra pantalla de uso diario manda a la terminal.
export const PARA_QUIEN_MANTIENE = [
  ["Registrar un documento (préstamo, seguro): deja su PDF en la bandeja data/documentos/_bandeja (dónde está hoy: sh ops/hogar-unidad.sh consultar data/documentos/_bandeja) y ordénalo", "sh ops/documentos.sh ordenar"],
  ["Ver los documentos registrados", "sh ops/documentos.sh"],
  ["Declarar tus cuentas propias", "sh ops/categorias.sh cuenta-propia"],
  ["Declarar tu nombre para reconocer tus transferencias", "sh ops/categorias.sh nombre-propio"],
  ["Corregir un mes que no entra", "sh ops/dev/corregir.sh ver <emisor> <mes>"],
  ["Abrir la vista de solo lectura en un teléfono (para parear un teléfono al hogar usa «Aparatos»): su código vale dos minutos", COMANDO_ENROLAR],
  ["Declarar lo que tienes disponible y el abono extra a tus deudas", "sh ops/pagos.sh declarar"],
  ["Registrar un seguro (vida, gastos médicos mayores) o su deducible", "sh ops/seguro.sh alta"],
  ["Crear o cerrar una meta de ahorro", "sh ops/metas.sh nueva"],
  ["Cambiar de versión una copia de finco que corres desde el código (no la app instalada): sigue los pasos 1 a 5 de «Versiones y actualizaciones» en README.md; el acto del teléfono se corre desde una copia guardada fuera del código, tomada de una revisión que lo trae", "README.md, «Versiones y actualizaciones»"],
];
const mantenimiento = () => `<details class="reg-mantenimiento" id="mantenimiento" data-mantenimiento><summary>Para quien mantiene la app</summary>
<p class="meta">Estos pasos todavía no tienen pantalla. Se hacen en la terminal de la Mac.</p>
<ul>${PARA_QUIEN_MANTIENE.map(([que, cmd]) => `<li><span>${esc(que)}</span><code>${esc(cmd)}</code></li>`).join("")}</ul></details>`;

const bytesLegibles = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

// «Tus datos»: `finco-ventana:` links are not routes of this app. Only the finco window on the Mac handles them
// (it picks where to save or what to import, and confirms); a browser does not open them, so this panel is not drawn on the phone.
const tamanoLegible = (b) => (b === 0 ? "0 KB" : b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : bytesLegibles(b));
/** When rounding shows the same figure on both sides of «no cabe», the exact shortfall says which side is bigger. */
const deficit = (necesita, limite) => (tamanoLegible(necesita) === tamanoLegible(limite) ? ` Faltan ${necesita - limite} bytes.` : "");
const VEREDICTO_DEL_VOLUMEN = {
  cabe: (v) => `Tu hogar cabe en el volumen cifrado: ${v.archivos} archivos, ${tamanoLegible(v.bytes)} (con margen, ${tamanoLegible(v.necesita)}) de ${tamanoLegible(v.volumen)} del volumen, y el disco tiene ${tamanoLegible(v.libre)} libres.`,
  "no-cabe-en-el-volumen": (v) => `Tu hogar no cabe en el volumen cifrado: necesita ${tamanoLegible(v.necesita)} y el volumen es de ${tamanoLegible(v.volumen)}.${deficit(v.necesita, v.volumen)}`,
  "no-cabe-en-el-disco": (v) => `El disco no tiene espacio para copiar tu hogar al volumen cifrado: necesita ${tamanoLegible(v.necesita)} libres y hay ${tamanoLegible(v.libre)}.${deficit(v.necesita, v.libre)}`,
  "volumen-existente": (v) => `Ya hay un volumen cifrado creado y no sé su tamaño real sin abrirlo, así que no te prometo que quepa. Con el tamaño estándar de ${tamanoLegible(v.volumen)}, tu hogar (${v.archivos} archivos, ${tamanoLegible(v.bytes)}, con margen ${tamanoLegible(v.necesita)}) ${v.superaElEstandar ? "no cabría" : "cabría"}.`,
  "volumen-incoherente": () => "La carpeta del volumen cifrado no está completa o no es la que crea finco, así que no sé qué capacidad tendría y no te prometo que tu hogar quepa.",
  "inventario-incompleto": () => "No pude medir todo tu hogar: hay un enlace, un disco distinto u otra clase de entrada dentro de sus carpetas, y no doy un total que no sea suyo.",
  "ya-en-volumen": () => "Tu hogar ya vive en el volumen cifrado.",
  "no-se-pudo": () => "No pude leer tu hogar para medirlo. No cambié nada.",
};
/** What the check found. It is a measurement: nothing was moved, copied, overwritten or deleted. */
/** «Cabe» measures the household in force, its restore points and the .zip copies; the copies an import left in hogares/ are not in it. */
const ALCANCE_DEL_VOLUMEN = " No cuenta la copia anterior de tu hogar que sigue guardada: de ella no prometo nada.";
const comprobacionDelVolumen = (v, copias) => (v ? `<p class="reg-glosa" data-volumen="${esc(v.veredicto)}">${esc((VEREDICTO_DEL_VOLUMEN[v.veredicto] ?? VEREDICTO_DEL_VOLUMEN["no-se-pudo"])(v))} No moví, copié ni borré nada.${v.veredicto === "cabe" && copias !== undefined && copias !== 0 ? ALCANCE_DEL_VOLUMEN : ""}</p>` : "");

/** `contador: false` leaves out «Paquete para tu contador»: a shared book has no statements to put in it. */
export function panelDeDatos(e, { contador = true } = {}) {
  if (!e.datos) return "";
  const i = e.datos.importacion;
  const ultima = i ? `<p class="reg-glosa" data-importacion>Última importación: ${archivosIguales(i.archivos, i.origen === "zip" ? "al .zip" : "a la carpeta")} (${esc(bytesLegibles(i.bytes))}).${i.migrado ? ` Tu libro pasó de la versión ${esc(i.migrado.de)} a la ${esc(i.migrado.a)}; quedó un punto de restauración.` : ""}${i.guardado ? " Lo que tenías se guardó antes en un .zip." : ""}</p>${i.falta.length ? `<div data-lo-que-falta><b>Lo que falta</b><ul>${i.falta.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>` : ""}` : "";
  return `<section class="reg-panel" id="tus-datos" aria-labelledby="reg-datos-t"><div class="reg-cab"><h3 id="reg-datos-t">Tus datos</h3><span class="reg-glosa">la copia sale a la carpeta que eliges; finco no la cifra</span></div>
<p>Exporta todo a un .zip que se abre con cualquier programa, o importa una carpeta o un .zip de finco. El .zip va en claro, sin contraseña: guárdalo donde sólo tú lo veas. Una copia de tus datos se protege con ese .zip, que resguardas tú, y con la herramienta de respaldo de tu propia Mac; finco no cifra copias por su cuenta.</p>
<p class="reg-glosa" data-copias>${esc(avisoDeCopias())}</p>
<div class="reg-agregar reg-enlaces"><a class="reg-volver" href="finco-ventana:exportar">Exportar mis datos</a>${contador ? `<a class="reg-volver" href="${RUTAS.registroContador}">Paquete para tu contador</a>` : ""}<a class="reg-volver" href="finco-ventana:importar">Importar una carpeta o un .zip</a>${enlaceDeBorrarCopia(e.datos.copias)}<a class="reg-volver" href="${RUTAS.registro}?volumen=comprobar#tus-datos">Comprobar si cabe en el volumen cifrado</a></div>${e.datos.copias === null ? '<p class="reg-glosa" data-copias-sin-leer>No pude comprobar si queda una copia anterior de tu hogar.</p>' : ""}${comprobacionDelVolumen(e.datos.volumen, e.datos.copias)}${ultima}</section>`;
}

/** The destructive link exists only when an eligible copy does: `undefined` = not who administers, `null` = the read failed (said on its own line below the links, not taken as zero). */
function enlaceDeBorrarCopia(copias) {
  if (copias === undefined || copias === 0) return "";
  if (copias === null) return "";
  return `<a class="reg-volver" href="finco-ventana:borrarcopia" data-borrar-copia>Borrar la copia anterior de mi hogar</a>`;
}

const DISCO = {
  activado: "El disco de esta Mac está cifrado (FileVault está encendido): quien se lleve la Mac apagada no puede leer tus datos.",
  desactivado: "El disco de esta Mac no está cifrado (FileVault está apagado): quien tenga la Mac en sus manos, o su disco, puede leer tus datos sin tu contraseña. Puedes encenderlo en Ajustes del Sistema, Privacidad y seguridad, FileVault.",
  "en-curso": "El cifrado del disco de esta Mac (FileVault) está en marcha: mientras no termine, tus datos no están del todo protegidos.",
  desconocido: "No pude comprobar si el disco de esta Mac está cifrado (FileVault). Revisa en Ajustes del Sistema, Privacidad y seguridad.",
};
/** One line about the Mac's disk. It informs and never blocks anything. */
export function lineaDeDisco(e) {
  if (!e.disco) return "";
  const t = DISCO[e.disco.estado] ?? DISCO.desconocido;
  return `<p class="reg-glosa" data-disco="${esc(e.disco.estado)}">${esc(t)}</p>`;
}

/** El libro recién creado: nada que mostrar todavía, sólo por dónde empezar. Se va con la primera cosa agregada. */
export const sinNingunaCosa = (e) => ["prestamo", "tarjeta", "cuenta"].every((ent) => !e.fichas[ent].length) && ["tarjeta", "prestamo"].every((ent) => !e.retiradas[ent].length);
/** First run: the guided start heads the page. «Trae tus datos» is its secondary link, only where `finco-ventana:` links work. */
function bienvenida(e) {
  if (!sinNingunaCosa(e)) return "";
  const estado = estadoDelInicio({ ...(e.inicio ?? {}), cosas: 0 });
  return panelDeInicio(estado, { donde: "registro", ventana: Boolean(e.datos), enUso: Boolean(e.enUso) });
}

export function paginaRegistro(e) {
  // La cara del mockup aprobado (recibo 0368): la respuesta primero, luego dos franjas —lo que
  // debes, lo que tienes— con los paneles del kit en dos columnas.
  const par = (a, b) => `<div class="reg-rejilla">${a}${b}</div>`;
  const cuerpo = `<div class="registro reg-hoja">
${bienvenida(e)}
${e.puesta && !sinNingunaCosa(e) ? panelDePuesta(e) : ""}
${e.confirmar ? `<div id="confirmar-un-dato">${franja("cud-t", "Confirmar un dato", "gastos fijos, ingresos y demás por verificar", pasoConfirmarUnDato(e.confirmar))}</div>` : ""}
<details class="reg-editor" id="reg-editor"><summary>Ver todos tus datos</summary>
${franja("reg-debes-t", "Lo que debes", "préstamos y tarjetas", par(panelDeCosas(e, "prestamo"), panelDeCosas(e, "tarjeta")))}
${franja("reg-tienes-t", "Lo que tienes", "cuentas y lo que ya no cuenta", par(panelDeCosas(e, "cuenta"), panelDeRetiradas(e)))}
</details>
${bloqueDeAgentesPantalla(e)}
${bloqueDeSalidasPantalla(e.agentes?.salidas)}
${lineaDeDisco(e)}
${panelDeDatos(e)}
${mantenimiento()}
</div>`;
  return pagina({
    actual: "registro",
    titulo: "finco · tu registro", encabezado: "Tu registro", ceja: "Lo que el tablero usa para calcular", css: `${CSS_REGISTRO}\n${CSS_INICIO}\n${CSS_HUECOS}\n${CSS_SALUD}\n${CSS_AGENTES}\n${CSS_SALIDAS}`,
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}

/** A shared book's «Tu registro» in the Mac window: a book registers no accounts, cards or loans, so only its data and the disk line. */
export function paginaDatos(e) {
  return pagina({
    actual: "registro",
    titulo: "finco · tu registro", encabezado: "Tu registro", ceja: "Tus datos y dónde quedan", css: CSS_REGISTRO,
    cuerpo: `<div class="registro reg-hoja">
${lineaDeDisco(e)}
${panelDeDatos(e, { contador: false })}
</div>`,
    acuse: e.acuse ?? null, huecos: e.huecos ?? [],
  });
}
