// app-local/pantallas/estados — I4 «TUS ESTADOS DE CUENTA»: elegir PDF en la Mac, o mandarlo desde el teléfono del capitán. Vista PURA.
//
// El recorrido del mockup aprobado (cargar → revisar → confirmar → resultado), en UNA pantalla del
// kit (recibo 0392):
//   · ELEGIR: el selector NATIVO de archivos (`<input type="file" multiple>`, sin JavaScript), con los
//     topes dichos. Se copia a la bandeja; tu original no se mueve.
//   · LO QUE RECIBISTE: por archivo, copiado (y como qué) o por qué no.
//   · REVISA ANTES DE INCORPORAR: por documento, a qué carpeta y mes iría y qué se intentará (cargar,
//     OCR aparte, o por qué se queda). Nada entra al libro hasta el botón con su token.
//   · CÓMO LE FUE A CADA UNO: entró, no entró (con «corregir este mes»), requiere OCR (su botón) o el
//     plan lo detiene. Un rechazo no frena a los demás.
// Sin «mover a carpeta» ni «escoger DPI» como pasos: los dos quedan detrás (la resolución es la del
// perfil). Nada de esto se calcula acá: lo deciden `ordenar-estados`, el plan y `ingesta-pdf`.

import { esc, panel } from "../../pagina-local.mjs";
import { mesCorto, fechaCorta, porQueNoSePudo, DIFERENCIA_EXPLICADA } from "../../nombres-del-hogar.mjs";
import { RUTAS } from "../contrato.mjs";
import { pagina, oculto } from "./marco.mjs";
import { corteSinLeerDicho, salidaDelCorte, salidasDelCorte } from "./registro.mjs";
import { bloqueBandeja, REFRESCO_MIENTRAS_CARGA_S } from "./bandeja.mjs";
import { CSS_SALUD, bloqueFaltantes, bloqueCuadre, cuentaPorMesPlegada, enHoja } from "./salud-bloques.mjs";

// Lo propio de esta pantalla (prefijo `es-`: las clases de la hoja base y del tablero chocan).
const CSS_ESTADOS = `
.es-hoja{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;min-width:0}
@media(min-width:900px){.es-hoja{grid-template-columns:minmax(0,3fr) minmax(0,2fr);align-items:start}}
.es-col{display:flex;flex-direction:column;gap:16px;min-width:0}
.es-meses{display:flex;flex-wrap:wrap;gap:8px;list-style:none;margin:8px 0;padding:0}.es-meses li{padding:6px 12px;border:1px solid var(--t-linea);border-radius:8px}
.es-hoja p{margin:0 0 8px}
.es-nota{font-size:13px;color:var(--t-suave)}
.es-elegir{display:flex;flex-direction:column;gap:8px;padding:16px;border:1px dashed var(--t-linea);border-radius:12px;background:var(--t-bg)}
.es-elegir label{display:flex;flex-direction:column;gap:8px;font-weight:600}
.es-elegir input[type=file]{min-height:44px;max-width:100%;font-size:14px}
.es-lista{list-style:none;margin:0;padding:0}
.es-lista>li{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px 12px;padding:12px 0;border-top:1px solid var(--t-linea)}
.es-lista>li:first-child{border-top:0;padding-top:0}
.es-que{display:flex;flex-direction:column;gap:2px;min-width:0;overflow-wrap:anywhere}
.es-que b{font-weight:600}
.es-que .es-sub{font-size:13px;color:var(--t-suave)}
.es-tag{display:inline-flex;align-items:center;gap:4px;font-size:13px;font-weight:600;padding:2px 10px;border-radius:999px;border:1px solid var(--t-linea);white-space:nowrap}
.es-tag.ok{border-color:var(--t-acento);color:var(--t-acento)}
.es-tag.espera{border-color:var(--t-ojo)}
.es-hoja form{margin:0}
.es-hoja .botones{margin:8px 0 0}
.es-lista form .botones{margin:0}
.es-enlace{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
`.trim();

/** Qué le pasará a cada documento del lote, dicho para personas (etiqueta corta y frase). */
const DICHO_DE_LOTE = Object.freeze({
  "se-intentara": ["Listo para incorporar", "ok", "Tiene capa de texto: se lleva a su carpeta y se intenta cargar. El cuadre contra sus totales decide si entra."],
  "requiere-ocr": ["Requiere OCR", "espera", "Es un PDF de imagen: se lleva a su carpeta y después tú pides leerlo por OCR. El saldo no nace verificado por el OCR."],
  "mes-ocupado": ["Ya hay uno de ese mes", "espera", "Su carpeta ya tiene un estado de ese mes: no se mueve ni se borra el anterior. Se queda en la bandeja para revisar el reemplazo."],
  "mes-repetido": ["Dos del mismo mes", "espera", "Otro documento de este lote es del mismo mes y cuenta: ninguno se mueve hasta que elijas cuál vale."],
  "sin-mes": ["Falta el mes", "espera", "No pude reconocer el mes del estado. Ponlo en el nombre (AAAA-MM.pdf) y vuelve a elegir el PDF aquí; no se copiará dos veces."],
  "otra-cuenta": ["Es de otra cuenta", "espera", "La cuenta reconocida en este PDF es otra. Se queda en la bandeja: vuelve a Tu registro y abre el paso de esa cuenta para incorporarlo."],
  "sin-cuenta": ["Sin cuenta reconocida", "espera", "No se reconoce a qué cuenta pertenece: se queda en la bandeja."],
  "en-su-carpeta": ["Ya en su carpeta", "ok", "Ya no está en la bandeja: se llevó a la carpeta de su banco."],
  "ya-no-esta": ["Ya no está", "espera", "No está ni en la bandeja ni en tu archivo."],
});

const tag = (texto, clase) => `<span class="es-tag ${clase}">${esc(texto)}</span>`;
const mes = (p) => (p ? mesCorto(p) : "sin mes");

const rutaDePaso = (ruta, c) => c ? `${ruta}?cuenta=${c.clave}&amp;de=${esc(c.de)}` : ruta;

const enLista = (xs) => (xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`);
const meses = (xs, rotulo) => `<ul class="es-meses" aria-label="${esc(rotulo)}">${xs.map((m) => `<li>${esc(m.nombre)}</li>`).join("")}</ul>`;

/**
 * 0421: la cuenta sin NINGÚN estado dice cuál traer —el más reciente que su banco ya publicó, con su
 * corte— y por qué ése: con él empieza su historial. Sin día de corte, el mes es la cota del cierre
 * de mes y se admite la duda (el siguiente pudo haber llegado ya).
 */
function primerEstado(c) {
  const p = c.primero;
  const historial = `Todavía no hay ningún estado de cuenta de ${esc(c.etiqueta)}.`;
  if (!p) return `<p><b>Trae el estado más reciente que ya publicó tu banco.</b></p><p>${historial} Con ése empieza su historial; los meses siguientes se piden solos.</p>`;
  if (p.exacto) return `<p><b>Trae el estado de ${esc(mesCorto(p.periodo))}</b> (cortó el ${esc(fechaCorta(p.corte))}).</p>
<p>${historial} Ése es el más reciente que tu banco ya publicó: con él empieza su historial y los meses siguientes se piden solos.</p>`;
  return `<p><b>Trae tu estado más reciente</b>: debería ser el de ${esc(mesCorto(p.periodo))}; si ya te llegó el de ${esc(mesCorto(p.siguiente))}, mejor ése.</p>
<p>${historial} Con él empieza su historial y los meses siguientes se piden solos.</p>
<p class="es-nota">Sin su día de corte no se sabe la fecha exacta en que lo publica tu banco: se cuenta hasta el cierre del mes.</p>`;
}

function panelCuenta(c) {
  if (!c) return "";
  // 0421: lo que se baja del portal y lo que ya está en la Mac son dos tareas distintas.
  const bajar = c.meses.filter((m) => !m.en_disco), enMac = c.meses.filter((m) => m.en_disco);
  const cuerpo = c.sin_mes ? primerEstado(c)
    : c.meses.length ? [bajar.length ? `<p>${bajar.length === 1 ? "Bájalo" : "Bájalos"} del portal de tu banco: ${esc(enLista(bajar.map((m) => m.nombre)))}.</p>${meses(bajar, "Meses por bajar del portal")}` : "",
      enMac.length ? `<p>${enMac.length === 1 ? "Ya está en tu Mac, falta cargarlo" : "Ya están en tu Mac, falta cargarlos"}: ${esc(enLista(enMac.map((m) => m.nombre)))}.</p>${meses(enMac, "Meses ya en tu Mac")}<a class="es-enlace" href="#bandeja">${enMac.length === 1 ? "Cargarlo" : "Cargarlos"} en la lista de abajo →</a>` : ""].join("")
      // P4 (recibo 0425): el estado ya está; lo que falta es un dato que su lector no leyó. D4 (0427): el mínimo se busca en él.
      : c.corte_sin_leer?.length ? `<p><b>${esc(corteSinLeerDicho(c))}.</b></p><p>${esc(salidaDelCorte(c))}.</p><div class="botones">${salidasDelCorte(c, c, c.de, { primero: true })}</div>`
        : "<p>Si falta un dato del corte, trae su estado de cuenta.</p>";
  return panel("Estados de cuenta · " + c.etiqueta, "Poner al día · Estados", `${cuerpo}<a class="es-enlace" href="${RUTAS.registro}?de=${esc(c.de)}">← Volver a Poner al día</a>`);
}

function panelElegir(e) {
  const l = e.limites;
  return panel(e.remoto ? "Elige los PDF que vas a mandar" : "Elige los PDF que descargaste", e.remoto ? "" : "en tu Mac", `<p>${e.cuenta ? `Trae los estados de ${esc(e.cuenta.etiqueta)}. Un PDF de otra cuenta se queda en la bandeja para su propio paso.` : "Puedes elegir varios bancos y varios meses a la vez."} Se reconoce la cuenta y el mes de cada uno; sólo se pregunta lo que no se puede reconocer.</p>
<form method="post" action="${rutaDePaso(RUTAS.estadosRecibirGuardar, e.cuenta)}" enctype="multipart/form-data"><div class="es-elegir"><label>Estados de cuenta en PDF<input type="file" name="pdf" accept="application/pdf,.pdf" multiple required></label>
<p class="es-nota">Hasta ${l.archivos} archivos por vuelta, ${l.mb_por_archivo} MB cada uno y ${l.mb_lote} MB en total. Se COPIAN a tu bandeja privada: tus originales se quedan donde están.</p></div>
<div class="botones"><button class="k-boton is-preview" type="submit">${e.remoto ? "Mandar a la Mac" : "Copiar y revisar"}</button></div></form>`);
}

/** Lo que el teléfono del capitán dice en vez de «Antes de incorporarlos»: mandar no incorpora. */
function panelMandar() {
  return panel("Qué pasa con lo que mandas", "", `<p>El PDF llega a la bandeja de tu Mac. Aquí ves a qué cuenta y mes va; no entra nada al libro.</p>
<p>Incorporarlo es un clic en finco de tu Mac, donde se compara contra sus propios totales.</p>
<p class="es-nota">El mismo archivo no se guarda dos veces. Sólo viaja por la red privada del hogar.</p>`);
}

function panelAntes() {
  return panel("Antes de incorporarlos", "", `<p>Copiar no carga nada. Primero ves, documento por documento, a qué cuenta y mes iría y qué se intentará; nada entra al libro hasta que lo confirmas.</p>
<p>Cada estado se compara contra sus propios totales. El que no cuadra no entra y queda con su motivo; los demás siguen.</p>
<p class="es-nota">Si un PDF de imagen no se reconoce por su nombre, se lee sólo la primera página para identificar su cuenta y mes. La lectura completa por OCR sigue pidiendo tu confirmación. El mismo archivo no se copia dos veces: si ya estaba en tu bandeja, aparece para revisarlo.</p>`);
}

function panelRecepcion(rs) {
  if (!rs) return "";
  const copiados = rs.filter((r) => r.ok).length;
  const fila = (r) => r.ok
    ? `<li data-recibido="copiado"><span class="es-que"><b>${esc(r.nombre)}</b><span class="es-sub">Copiado a la bandeja${r.guardado_como !== r.nombre ? ` como ${esc(r.guardado_como)}` : ""}.</span></span>${tag("Copiado", "ok")}</li>`
    : r.motivo === "ya-en-la-bandeja" ? `<li data-recibido="${esc(r.motivo)}"><span class="es-que"><b>${esc(r.nombre)}</b><span class="es-sub">${esc(r.glosa)}.</span></span>${tag("Ya en tu bandeja", "ok")}</li>`
      : `<li data-recibido="${esc(r.motivo)}"><span class="es-que"><b>${esc(r.nombre)}</b><span class="es-sub">✗ ${esc(r.glosa)}.</span></span>${tag("No se copió", "espera")}</li>`;
  return panel("Lo que recibiste", `${copiados} de ${rs.length} copiados`, `<ul class="es-lista">${rs.map(fila).join("")}</ul>`);
}

/** El lote visto desde el teléfono: cuenta y mes de cada PDF, y dónde se incorpora. Sin botón ni token. */
function panelLoteRemoto(lt) {
  const fila = (d) => {
    const reconocido = d.destino && d.periodo;
    const sub = d.destino ? `${esc(d.destino)} · ${esc(mes(d.periodo))}${reconocido ? "" : ": se queda en la bandeja de tu Mac"}` : "No se reconoció su cuenta: se queda en la bandeja de tu Mac.";
    return `<li data-lote="${esc(d.estado)}"><span class="es-que"><b>${esc(d.nombre ?? d.archivo ?? "documento")}</b><span class="es-sub">${sub}</span></span>${tag(reconocido ? "Recibido" : "Por revisar", reconocido ? "ok" : "espera")}</li>`;
  };
  return panel("En la bandeja de tu Mac", "todavía sin incorporar", `<ul class="es-lista">${lt.docs.map(fila).join("")}</ul>
<p><b>Incorpóralo en finco de tu Mac.</b></p>`);
}

function panelLote(lt, otros, cuenta, remoto = false) {
  if (!lt) return "";
  if (remoto) return panelLoteRemoto(lt);
  const fila = (d) => {
    const [etq, clase, frase] = DICHO_DE_LOTE[d.estado];
    const donde = d.destino ? `<span class="es-sub" title="${esc(d.destino)}">${esc(d.destino)} · ${esc(mes(d.periodo))}</span>` : "";
    return `<li data-lote="${esc(d.estado)}"><span class="es-que"><b>${esc(d.nombre ?? d.archivo ?? "documento")}</b>${donde}<span class="es-sub">${esc(frase)}${d.glosa ? ` (${esc(d.glosa)})` : ""}</span></span>${tag(etq, clase)}</li>`;
  };
  const listos = lt.docs.filter((d) => ["se-intentara", "requiere-ocr"].includes(d.estado)).length;
  const boton = lt.token
    ? `<form method="post" action="${rutaDePaso(RUTAS.estadosGuardar, cuenta)}">${oculto("lote", lt.lote)}${oculto("token", lt.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">Incorporar ${listos} documento${listos === 1 ? "" : "s"}</button></div></form>
<p class="es-nota">Se llevan a la carpeta de su banco y se carga cada uno con su propio cuadre. Los de imagen quedan esperando tu OCR. El botón está atado a esta vista: si algo cambia antes, se niega y no escribe nada.</p>`
    : `<p class="es-nota">Revisa el motivo de cada PDF antes de incorporarlo.</p>`;
  const salida = lt.docs.some((d) => ["sin-cuenta", "otra-cuenta"].includes(d.estado))
    ? `<a class="es-enlace" href="${RUTAS.registro}?de=${esc(cuenta?.de ?? "todo")}">Elegir la cuenta de este PDF →</a><p class="es-nota">Abre Estados desde esa cuenta y vuelve a elegir el PDF. Se usará esa cuenta si la lectura no dice otra cosa; el archivo no se copia dos veces.</p>` : "";
  const resto = otros ? `<p class="es-nota">Además, en la bandeja ya había ${otros} PDF de antes: <a class="k-action" href="#bandeja">ver la lista de la bandeja →</a></p>` : "";
  return panel("Revisa antes de incorporar", "todavía sin incorporar", `<ul class="es-lista">${lt.docs.map(fila).join("")}</ul>${boton}${salida}${resto}`);
}

/** El botón de OCR de un documento: la palabra en el botón, sin elegir resolución. */
const botonOcr = (x, cuenta) => `<form method="post" action="${rutaDePaso(RUTAS.estadosOcrSimular, cuenta)}">${oculto("alias", x.alias)}${oculto("periodo", x.periodo)}<div class="botones"><button class="otra" type="submit">Leer por OCR</button></div></form>`;

function panelResultados(rs, cuenta) {
  if (!rs) return "";
  const fila = (r) => {
    const que = `<span class="es-que"><b>${esc(r.archivo)}</b><span class="es-sub">${esc(r.destino ?? "")}${r.periodo ? ` · ${esc(mes(r.periodo))}` : ""}</span>`;
    if (r.estado === "entro") return `<li data-resultado="entro">${que}<span class="es-sub">✓ Entró al libro (${r.filas_nuevas ?? "?"} movimientos nuevos).${r.verificacion === "explicable" ? ` ${esc(DIFERENCIA_EXPLICADA)}` : ""}</span></span>${tag("Incorporado", "ok")}</li>`;
    if (r.estado === "requiere-ocr") return `<li data-resultado="requiere-ocr">${que}<span class="es-sub">Está en su carpeta. Es de imagen: léelo por OCR cuando quieras.</span></span>${botonOcr(r, cuenta)}</li>`;
    if (r.estado === "no-entro") {
      const p = porQueNoSePudo(r.motivo);
      const salida = p.ocr
        // Corregir juzgaría contra los totales del texto oculto: primero se lee lo que se ve.
        ? (r.alias && r.periodo ? botonOcr(r, cuenta) : "")
        : `<a class="es-enlace" href="${RUTAS.corregir}?institucion=${esc(encodeURIComponent(r.alias))}&amp;periodo=${esc(r.periodo)}">Ayudar a revisar la lectura →</a>`;
      return `<li data-resultado="${esc(r.motivo)}">${que}<span class="es-sub">✗ No entró. ${esc(p.porque)} Queda en su carpeta, en espera.</span></span>${salida}</li>`;
    }
    return `<li data-resultado="${esc(r.motivo)}">${que}<span class="es-sub">Está en su carpeta, pero el plan no lo ofrece para cargar.</span></span><a class="es-enlace" href="#bandeja">Ver el plan completo →</a></li>`;
  };
  return panel("Cómo le fue a cada uno", "", `<ul class="es-lista">${rs.map(fila).join("")}</ul>
<p class="es-nota">Lo que no entró sigue visible con su motivo: no se cambió ningún importe para hacerlo cuadrar. <a class="k-action" href="${RUTAS.registro}">Seguir con Poner al día →</a></p>`);
}

/** La salida de un resultado que no entró: leer por OCR o ayudar a revisar la lectura (la misma que su fila de abajo). */
function salidaDeResultado(r, cuenta) {
  const p = porQueNoSePudo(r.motivo);
  if (p.ocr) return r.alias && r.periodo ? botonOcr(r, cuenta) : "";
  return `<a class="es-enlace" href="${RUTAS.corregir}?institucion=${esc(encodeURIComponent(r.alias))}&amp;periodo=${esc(r.periodo)}">Ayudar a revisar la lectura →</a>`;
}

/**
 * El acuse de «Incorporar»: verde sólo si todo entró; si algo no, una advertencia que dice cuál, por qué, qué hacer y su
 * salida, arriba de todo (el verde decía «entraron» sobre un estado rechazado). Devuelve el acuse que `pagina` dibuja.
 */
function acuseDeResultados(rs, texto, cuenta) {
  if (!rs?.length || rs.every((r) => r.estado === "entro")) return texto;
  const fuera = rs.filter((r) => r.estado !== "entro");
  const titulo = rs.length === 1 && fuera[0].periodo
    ? `⚠ Tu estado de ${esc(mes(fuera[0].periodo))} no entró: 0 de 1`
    : `⚠ ${fuera.length} de ${rs.length} no entraron`;
  const fila = (r) => {
    const donde = `<span class="acuse-archivo">${esc(r.archivo)}${r.periodo ? ` · ${esc(mes(r.periodo))}` : ""} · Queda en su carpeta, en espera.</span>`;
    if (r.estado === "requiere-ocr") return `<p class="acuse-fila"><b>Espera su lectura por OCR.</b> Es de imagen. ${donde}</p>${botonOcr(r, cuenta)}`;
    if (r.estado !== "no-entro") return `<p class="acuse-fila"><b>No se ofrece para cargar.</b> ${donde}</p>`;
    const p = porQueNoSePudo(r.motivo);
    return `<p class="acuse-fila"><b>${esc(p.porque)}</b> ${esc(p.haz)} ${donde}</p>${salidaDeResultado(r, cuenta)}`;
  };
  return { tono: "ojo", html: `<p class="acuse-titulo">${titulo}</p>${fuera.map(fila).join("")}<p class="acuse-archivo">Nada se forzó: ningún importe se cambió para hacerlo cuadrar.</p>` };
}

function panelOcr(o, cuenta) {
  if (!o || !o.ok) return "";
  return panel("Leer por OCR", `${o.alias} · ${mes(o.periodo)}`, `<p>Lo que entra por OCR es una LECTURA del estado: el cuadre contra sus totales sigue decidiendo y el saldo no nace verificado. Tarda minutos, no segundos.</p>
<form method="post" action="${rutaDePaso(RUTAS.estadosOcrGuardar, cuenta)}">${oculto("alias", o.alias)}${oculto("periodo", o.periodo)}${oculto("token", o.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">Sí, leer por OCR</button></div></form>`);
}

/**
 * Quién mira decide qué se dibuja (FIC-99, que junta «Bandeja y carga» aquí): la lista de la bandeja es
 * lectura, como lo fue `GET /bandeja`; elegir o mandar un PDF es de la Mac y del capitán por su teléfono
 * (`solo-capitan`), y quien no llega a eso —la pareja— no ve ni sus bloques ni el panel por cuenta.
 */
export function paginaEstados(e) {
  const bandeja = e.bandeja ? bloqueBandeja(e.bandeja) : null;
  const debajo = bandeja ? `<section class="es-bandeja" aria-label="Tu bandeja">${bandeja.html}</section>` : "";
  // Una carga en curso tiene el candado de escritura y la página se recarga sola: un selector de archivos se perdería y mandar daría 409.
  const arriba = e.puerta === "pareja" ? "" : bandeja?.enCurso
    ? `<div class="es-hoja"><div class="es-col">${panel("Hay una carga en curso", "", "<p>Podrás elegir o mandar PDF cuando termine. Mientras tanto, abajo ves cómo va.</p>")}</div></div>` : (() => {
    const principal = [panelCuenta(e.cuenta), panelOcr(e.ocr, e.cuenta), panelResultados(e.resultados, e.cuenta), panelLote(e.lote, e.en_bandeja_otros, e.cuenta, e.remoto), panelRecepcion(e.recepcion), panelElegir(e)].join("");
    return `<div class="es-hoja"><div class="es-col">${principal}</div><aside class="es-col">${e.remoto ? panelMandar() : panelAntes()}</aside></div>`;
  })();
  // FIC-101: lo que faltaba de Salud, con el mismo juez: qué estados te faltan (los vencidos primero, recibo 0375) y su
  // cuadre arriba; el mapa por cuenta, plegado al final.
  const faltan = e.salud ? enHoja(`${bloqueFaltantes(e.salud)}${bloqueCuadre(e.salud)}`) : "";
  const cobertura = e.salud ? cuentaPorMesPlegada(e.salud) : "";
  return pagina({
    titulo: "finco · tus estados de cuenta",
    encabezado: "Tus estados de cuenta",
    ceja: e.puerta === "mac" ? "Tus documentos · en tu Mac" : "Tus documentos",
    actual: "registro",
    cuerpo: `${faltan}${arriba}${debajo}${cobertura}`,
    css: `${CSS_SALUD}\n${bandeja ? `${CSS_ESTADOS}\n.es-bandeja{margin-top:16px;min-width:0}\n${bandeja.css}` : CSS_ESTADOS}`,
    acuse: acuseDeResultados(e.resultados, e.acuse ?? null, e.cuenta), huecos: e.huecos ?? [],
    refrescar: e.refrescar && bandeja?.enCurso ? REFRESCO_MIENTRAS_CARGA_S : null,
  });
}
