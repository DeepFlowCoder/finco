// app-local/pantallas/suscripciones — «Suscripciones y comisiones» (`SPEC-app-local§suscripciones`,
// D1 = a, PR 6). Vista PURA, en el orden del mock aprobado: «← Tu gasto» y la promesa · banda de
// confianza · dos cifras · cómo leer la confianza · Atención · Suscripciones por decidir ·
// Comisiones del banco · Ya decidiste · Ya no cobran · Patrones débiles · Lo que esta pantalla no ve ·
// «Antes de guardar».
//
// LA VISTA NO JUZGA: qué es recurrente, su confianza, su evidencia, su estado, su costo y su efecto
// en el plan llegan del estado (el detector, el acto y la simulación de «Plan»). En qué sección va
// cada cargo lo dice el contrato (`seccionDeRecurrente`); cómo se dice cada id, `nombres-del-hogar`.
//
// SIN SEMÁFORO: la confianza es punto + palabra en UN color; lo posible usa el borde punteado `ojo`
// (hueco/duda) y va plegado, fuera de toda suma (D5), con sus radios DENTRO de su evidencia.
//
// SIN JAVASCRIPT (D6; la excepción de «Tu gasto» no se extiende acá): cada cargo es un grupo de tres
// radios dentro de UN `<form method="post" action="…">`; «Ver qué pasaría» simula y «Guardar
// decisiones» aplica con su token. Desde 900 px «Antes de guardar» queda fijo a la derecha; debajo,
// cerrado es una barra pegada abajo con el botón y, abierto, va primero.
//
// LOS NOMBRES DE COMERCIO SÓLO VIVEN AQUÍ, en la Mac (recibo 0328): la puerta del teléfono no sirve
// esta pantalla.

import { esc, franja, panel } from "../../pagina-local.mjs";
import { RUTAS, LISTA_DE_LA_BANDEJA, seccionDeRecurrente } from "../contrato.mjs";
import { pagina, oculto, pesosRedondos, carpeta, procedencia, categoria, fecha, nombreDeCategoria } from "./marco.mjs";
import {
  mesCorto, NOMBRES_DE_CONFIANZA, LECTURA_DE_CONFIANZA, NOMBRES_DE_DECISION, NOMBRES_DE_ESTADO_DE_DECISION,
  NOMBRES_DE_COMISION, GLIFO_DE_CUMPLE,
} from "../../nombres-del-hogar.mjs";

const CSS = `
.sus-hoja{display:flex;flex-direction:column;gap:20px;min-width:0}
.sus-hoja p{margin:0}
.sus-promesa{font-size:15px;color:var(--t-suave);max-width:46em}
.sus-conf{border:1px dashed var(--t-ojo);border-radius:10px;padding:11px 14px;font-size:14px;background:var(--t-sup)}
.sus-conf b{color:var(--t-ojo-texto)}
.sus-conf a{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
.sus-cifra{font:600 var(--t-2xl)/1.15 var(--t-display);letter-spacing:-.01em;font-variant-numeric:tabular-nums}
.sus-cifra small{font:400 14px var(--t-cuerpo);color:var(--t-suave)}
.sus-nota{font-size:13px;color:var(--t-suave)}
.sus-nota a{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
.sus-leer{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;font-size:14px}
.sus-punto{display:inline-flex;align-items:center;gap:6px;font-weight:600;white-space:nowrap}
.sus-punto i{display:inline-block;width:9px;height:9px;border-radius:50%;border:2px solid var(--t-tinta)}
.sus-punto.segura i{background:var(--t-tinta)}
.sus-punto.probable i{background:linear-gradient(90deg,var(--t-tinta) 50%,transparent 50%)}
.sus-punto.posible i{border-style:dashed;border-color:var(--t-ojo)}
.sus-lista{display:flex;flex-direction:column;gap:14px;min-width:0}
.sus-rec{background:var(--t-sup);border:1px solid var(--t-linea);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:10px;min-width:0;overflow-wrap:anywhere}
.sus-rec.posible{border-style:dashed;border-color:var(--t-ojo)}
.sus-rec.alerta{border-left:4px solid var(--t-mal)}
.sus-cab{display:flex;justify-content:space-between;align-items:flex-start;gap:8px 16px;flex-wrap:wrap}
.sus-nombre{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1 1 220px}
.sus-nombre b{font-size:var(--t-md)}
.sus-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;font-size:13px;color:var(--t-suave)}
.sus-monto{display:flex;flex-direction:column;align-items:flex-end;text-align:right;gap:2px;font:600 var(--t-lg) var(--t-cifra);font-variant-numeric:tabular-nums;white-space:nowrap}
.sus-monto small{font:400 var(--t-xs) var(--t-cuerpo);color:var(--t-suave)}
.sus-estado{font-size:14px}
.sus-estado b{font-weight:700}
.sus-avisos{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;font-size:14px}
.sus-efecto{font-size:14px;border-left:3px solid var(--t-acento);padding:.4em .8em;background:var(--t-bg);border-radius:0 10px 10px 0}
.sus-rec details,.sus-hoja details.sus-pliego{border:0;border-top:1px solid var(--t-linea);border-radius:0;margin:0;background:transparent}
.sus-rec details>summary,.sus-hoja details.sus-pliego>summary{min-height:44px;display:flex;align-items:center;padding:0;font-size:13px;font-weight:600;color:var(--t-acento);cursor:pointer}
.sus-hoja details.sus-pliego>summary{font-size:var(--t-md);font-family:var(--t-display);color:var(--t-tinta)}
.sus-rec details[open]>summary{margin-bottom:6px}
.sus-evid{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;font-size:13px}
.sus-evid li{display:grid;grid-template-columns:20px minmax(0,1fr);gap:6px}
.sus-evid .g{font-weight:700}
.sus-evid .sin-observar .g{color:var(--t-ojo-texto)}
.sus-decidir{border:0;margin:0;padding:0;min-width:0}
.sus-decidir legend{font-size:13px;color:var(--t-suave);padding:0;margin:0 0 4px}
.sus-seg{display:flex;flex-wrap:wrap;gap:6px}
.sus-seg label.marcar{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 14px;border:1px solid var(--t-linea);border-radius:10px;font-size:14px;cursor:pointer;background:var(--t-bg);white-space:normal}
.sus-seg label.marcar:has(input:checked){border-color:var(--t-acento);background:var(--t-acento-suave);font-weight:600}
.sus-seg input{width:18px;height:18px;margin:0}
.sus-vacio{border:1px dashed var(--t-linea);border-radius:10px;padding:12px 16px;font-size:14px;color:var(--t-suave)}
.sus-vacio a{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
.sus-decidida{display:flex;flex-direction:column;gap:6px;padding:10px 0;border-top:1px solid var(--t-linea)}
.sus-decidida:first-child{border-top:0}
.sus-enviar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;background:var(--t-sup);border:1px solid var(--t-linea);border-radius:14px;padding:10px 14px}
.sus-enviar p{font-size:13px;color:var(--t-suave);flex:1 1 200px}
.sus-hoja button.sus-boton{width:auto;min-height:44px;margin:0;padding:8px 18px;font-size:14px;font-weight:600;border-radius:10px}
.sus-hoja button.sus-boton.otra{background:var(--t-sup);color:var(--t-tinta);border:1px solid var(--t-linea-fuerte)}
.sus-mesa{display:flex;flex-direction:column;gap:12px}
.sus-mesa form{margin:0}
.sus-filas{list-style:none;margin:0;padding:0}
.sus-filas li{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:2px 12px;padding:8px 0;border-top:1px solid var(--t-linea);font-size:14px}
.sus-filas li:first-child{border-top:0}
.sus-filas b{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums}
.sus-filas small{flex-basis:100%;font-size:var(--t-xs);color:var(--t-suave)}
.sus-ciegos{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;font-size:14px}
.sus-botones{display:flex;flex-wrap:wrap;gap:8px}
.sus-botones a{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
@media (min-width:900px){.sus-fija{position:sticky;top:76px}}
@media (max-width:899px){.grid.con-sim.sin-sim>.derecha{display:none}.sus-enviar{position:sticky;bottom:0;z-index:5}}
@media (max-width:760px){.sus-enviar{bottom:calc(72px + env(safe-area-inset-bottom))}.sus-monto{align-items:flex-start;text-align:left}.sus-cifra{font-size:var(--t-xl);font-variant-numeric:tabular-nums}}
`;

const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const plata = (c) => esc(pesosRedondos(c));
const dia = (f) => (f ? fecha(f) : "");

/** La confianza: punto + palabra, un solo color; el id viaja en `title=`. */
const punto = (c) => `<span class="sus-punto ${esc(c)}" title="${esc(c)}"><i aria-hidden="true"></i>${esc(NOMBRES_DE_CONFIANZA[c])}</span>`;

/** El nombre de un cargo: el comercio, la clase de comisión, o «sin nombre legible», dicho. */
function nombreDe(it) {
  if (it.tipo === "comision") return `<span title="${esc(it.clase)}">${esc(NOMBRES_DE_COMISION[it.clase])}</span>`;
  return it.nombre ? esc(it.nombre) : "Sin nombre legible";
}

function montoDe(it) {
  const c = it.costo;
  if (!c) return `<span class="sus-monto"><span>⊘ sin dato</span><small>ningún mes completo con que medirlo</small></span>`;
  if (it.ciclo === "anual") return `<span class="sus-monto"><span>${plata(c.al_anio_centavos)} <small>al año</small></span><small>≈ ${plata(c.al_mes_centavos)} al mes</small></span>`;
  if (c.a_tu_ritmo) return `<span class="sus-monto"><span>${plata(c.al_mes_centavos)} <small>al mes</small></span><small>a tu ritmo · ${plata(c.al_anio_centavos)} al año</small></span>`;
  return `<span class="sus-monto"><span>${plata(c.al_mes_centavos)} <small>al mes</small></span><small>${plata(c.al_anio_centavos)} al año</small></span>`;
}

/** Lo que dice el estado de una decisión, con qué hacer cuando pide algo. */
function estadoDe(it) {
  const nombre = NOMBRES_DE_ESTADO_DE_DECISION[it.estado];
  const que = {
    "cancelar-sigue-cobrando": `Cobró ${cuantos(it.cobros_despues, "vez", "veces")} después de que decidiste cancelarla. Revisa en el servicio si la cancelación se completó; si ya la cancelaste, pide a tu banco que rechace ese cargo recurrente.`,
    "conservar-subio": "Subió de precio desde que decidiste conservarla: vuelve a decidir con el precio de hoy.",
    "cancelar-esperando": it.confirma_hasta ? `Sigue sumando hasta que se confirme: cuando tus estados de esta carpeta lleguen al ${fechaCortaTexto(it.confirma_hasta)} sin cobro, se confirma sola.` : "Sigue sumando hasta que un ciclo sin cobro quede en tus estados.",
    "cancelar-confirmada": "Un ciclo completo quedó en tus estados sin cobro: salió de las sumas.",
    conservar: "Sólo vuelve a «Atención» si cambia de precio.",
    revisar: "Queda aquí, por decidir.",
  }[it.estado] ?? "";
  return `<p class="sus-estado" title="${esc(it.estado)}"><b>${esc(nombre)}.</b> ${esc(que)}</p>`;
}
const fechaCortaTexto = (f) => fecha(f).replace(/<[^>]+>/g, "");

function avisosDe(it) {
  const a = it.avisos;
  const xs = [];
  if (a.subio) xs.push(`↑ Subió de precio: de ${plata(a.subio.antes_centavos)} a ${plata(a.subio.ahora_centavos)} desde el ${dia(a.subio.desde)}.`);
  if (a.tambien_en.length) xs.push(`⧉ También se cobra en ${a.tambien_en.map((i) => `<span title="${esc(i)}">${esc(carpeta(i))}</span>`).join(", ")}: revisa si pagas dos veces.`);
  if (a.nueva) xs.push(`✦ Nueva: su primer cobro fue el ${dia(it.desde)}.`);
  if (it.etiqueta?.beneficiario === "padres") xs.push("Para tus padres: suma a todo, con su subtotal arriba.");
  if (it.etiqueta?.atribucion === "hermano") xs.push("La hizo tu hermano: suma a todo, con su subtotal arriba.");
  return xs.length ? `<ul class="sus-avisos">${xs.map((x) => `<li>${x}</li>`).join("")}</ul>` : "";
}

/** «Si la cancelas…»: el hecho y lo que el MISMO juez del plan dice de ESE cargo. */
function efectoDe(it, glosas) {
  const f = it.efecto;
  if (!f) return "";
  const que = it.tipo === "comision" ? "Si la quitas" : "Si la cancelas";
  if (!f.deja_de_salir_centavos) return "";
  const hecho = `${que}: dejan de salir <b>${plata(f.deja_de_salir_centavos)}</b> al mes`;
  if (f.motivo) return `<p class="sus-efecto">${hecho}. ${esc(glosas[f.motivo])}.</p>`;
  const fechaDicha = f.meses_direccion === "antes" && f.meses ? `te deja libre de deudas ${cuantos(f.meses, "mes", "meses")} antes` : "no mueve tu fecha de libre de deudas";
  const interes = f.interes_direccion === "menos" && f.interes_centavos ? ` y ahorras <b>${plata(f.interes_centavos)}</b> de interés` : "";
  return `<p class="sus-efecto">${hecho}; en tu plan ${fechaDicha}${interes}.</p>`;
}

function evidenciaDe(it, titulo = "Por qué lo creemos", extra = "") {
  return `<details><summary>${esc(titulo)}</summary><ul class="sus-evid">${it.evidencia.map((x) => `<li class="${esc(x.cumple)}" title="${esc(x.criterio)}"><span class="g" aria-hidden="true">${GLIFO_DE_CUMPLE[x.cumple]}</span><span>${esc(x.dicho)}</span></li>`).join("")}</ul>${extra}</details>`;
}

const LUGAR = Object.freeze({ plan: [RUTAS.escenario, "Ver tu plan →"], semana: [RUTAS.semana, "Ver Tu semana →"] });
function comoDe(it) {
  if (it.tipo === "comision") {
    const ir = it.como_se_evita.lleva_a.map((l) => `<a href="${LUGAR[l][0]}">${esc(LUGAR[l][1])}</a>`).join(" ");
    return `<details><summary>Cómo se evita</summary><p>${esc(it.como_se_evita.texto)}</p>${ir ? `<p class="sus-botones">${ir}</p>` : ""}</details>`;
  }
  return `<details><summary>Cómo cancelarla</summary><p>Cancélala en la app o el sitio del servicio, no en el banco. Si no te deja, pide a tu banco que deje de aceptar ese cargo recurrente. Cuando cargues el siguiente estado, aquí se confirma sola.</p></details>`;
}

/** Los tres radios de un cargo, con la decisión que rige marcada (o ninguna: sin decidir). */
function radios(it) {
  const nombres = NOMBRES_DE_DECISION[it.tipo];
  return `<fieldset class="sus-decidir"><legend>¿Qué decides?</legend><div class="sus-seg">`
    + Object.entries(nombres).map(([v, t]) => `<label class="marcar"><input type="radio" name="d.${esc(it.ancla)}" value="${esc(v)}"${it.decision === v ? " checked" : ""}><span>${esc(t)}</span></label>`).join("")
    + `</div></fieldset>`;
}

function meta(it) {
  const donde = `<span title="${esc(it.institucion ?? "")}">${esc(carpeta(it.institucion) || "sin carpeta")}</span>`;
  const cat = it.tipo === "suscripcion" ? procedencia(it) : categoria(it.categoria);
  return `<div class="sus-meta">${punto(it.confianza)}<span>${cat}</span>${donde}</div>`;
}

function veces(it) {
  if (it.ritmo) return esc(it.ritmo);
  const ciclo = it.ciclo === "anual" ? "anuales" : "mensuales";
  return `${esc(cuantos(it.cobros_n, `cobro ${ciclo.slice(0, -2)}`, `cobros ${ciclo}`))} desde ${esc(mesCorto(it.desde.slice(0, 7)))} · último el ${dia(it.ultimo.fecha)}`;
}

/** Una tarjeta entera. Lo posible guarda sus radios dentro de su evidencia (no se cancela sin verla). */
function tarjeta(it, glosas, { alerta = false } = {}) {
  const posible = it.confianza === "posible";
  return `<article class="sus-rec${posible ? " posible" : ""}${alerta ? " alerta" : ""}" data-ancla="${esc(it.ancla)}">`
    + `<div class="sus-cab"><div class="sus-nombre"><b>${nombreDe(it)}</b>${meta(it)}</div>${montoDe(it)}</div>`
    + `<p class="sus-nota">${veces(it)}</p>`
    + (it.decision ? estadoDe(it) : "")
    + avisosDe(it)
    + efectoDe(it, glosas)
    + (posible
      ? evidenciaDe(it, "Ver su evidencia y decidir", radios(it))
      : `${evidenciaDe(it)}${comoDe(it)}${radios(it)}`)
    + `</article>`;
}

function bandaDe(s) {
  if (!s.banda.length) return "";
  const partes = s.banda.map((b) => `<b>${esc(carpeta(b.institucion))}</b> llega hasta el ${b.hasta ? dia(b.hasta) : "⊘ sin estado"}: ${esc(cuantos(b.esperados, "cobro ya tocaba", "cobros ya tocaban"))} después y no se ${b.esperados === 1 ? "puede" : "pueden"} confirmar ni negar`);
  return `<p class="sus-conf">⚠ ${partes.join("; ")}. Ninguno cuenta como cero. <a href="${LISTA_DE_LA_BANDEJA}">Ir a la bandeja →</a></p>`;
}

function cifras(s) {
  const t = s.se_cobra;
  const fuera = [
    t.fuera.posibles ? `${cuantos(t.fuera.posibles, "posible", "posibles")} (no suman)` : "",
    t.fuera.ya_no_cobran ? `${cuantos(t.fuera.ya_no_cobran, "que ya no cobra", "que ya no cobran")}` : "",
    t.fuera.confirmadas ? `${cuantos(t.fuera.confirmadas, "cancelada y confirmada", "canceladas y confirmadas")}` : "",
  ].filter(Boolean);
  const etiquetas = s.etiquetadas.map((x) => `${x.etiqueta === "padres" ? "para tus padres" : "de tu hermano"}: ${plata(x.al_mes_centavos)} al mes (${esc(cuantos(x.n, "cargo", "cargos"))})`);
  const solo = panel("Se cobra solo", "segura y probable",
    `<p class="sus-cifra">${t.aproximado ? "≈ " : ""}${plata(t.al_mes_centavos)} <small>al mes</small></p>`
    + `<p class="sus-nota">${plata(t.al_anio_centavos)} al año · ${esc(cuantos(t.suscripciones, "suscripción", "suscripciones"))} y ${esc(cuantos(t.comisiones, "comisión", "comisiones"))}, más lo cancelado que todavía no se confirma.${fuera.length ? ` Fuera de la suma: ${fuera.join(" · ")}.` : ""}</p>`
    + (etiquetas.length ? `<p class="sus-nota">Dentro de la suma, ${etiquetas.join("; ")}.</p>` : ""));
  const c = s.contexto;
  const banco = panel("Intereses e IVA de tus tarjetas", "no son una decisión",
    c && c.n_meses_medidos
      ? `<p class="sus-cifra">${plata(c.intereses_centavos + c.iva_centavos)} <small>en ${esc(cuantos(c.n_meses_medidos, "mes medido", "meses medidos"))}</small></p><p class="sus-nota">No se cancelan: los baja tu plan de pagos. <a href="${RUTAS.escenario}">Ver tu plan →</a></p>`
      : `<p class="sus-nota">⊘ Ningún mes tiene estado de cuenta con intereses todavía. No se cancelan: los baja tu plan de pagos. <a href="${RUTAS.escenario}">Ver tu plan →</a></p>`);
  return `<div class="k-par">${solo}${banco}</div>`;
}

function comoLeer() {
  return panel("Cómo leer la confianza", "antes que la cifra",
    `<ul class="sus-leer">${Object.keys(NOMBRES_DE_CONFIANZA).map((c) => `<li>${punto(c)} ${esc(LECTURA_DE_CONFIANZA[c])}</li>`).join("")}</ul>`
    + `<p class="sus-nota">Un mes sin estado de cuenta cargado no cuenta ni rompe una racha: se dice como hueco, nunca como «no cobró».</p>`);
}

const vacio = (texto) => `<p class="sus-vacio">${texto}</p>`;

function decididas(items, huerfanas) {
  const filas = items.map((it) => `<div class="sus-decidida" data-ancla="${esc(it.ancla)}"><b>${nombreDe(it)} <span class="sus-nota">· ${esc(carpeta(it.institucion))}</span></b>${estadoDe(it)}<details><summary>Cambiar</summary>${radios(it)}</details></div>`);
  const orfanas = huerfanas.map((h) => `<div class="sus-decidida"><b>${esc(NOMBRES_DE_ESTADO_DE_DECISION.huerfana)}</b><p class="sus-nota">Decidiste «${esc(NOMBRES_DE_DECISION.suscripcion[h.decision])}» el ${dia(h.fecha)}, pero ese cobro ya no está en tus estados (se volvió a cargar o se corrigió): no se aplica a ciegas. Decide otra vez en su tarjeta.</p><label class="marcar"><input type="checkbox" name="q.${esc(h.ancla)}" value="1"> Olvidar esta decisión</label></div>`);
  const todas = [...filas, ...orfanas];
  return `<details class="sus-pliego"><summary>Ya decidiste (${todas.length})</summary>${todas.length ? todas.join("") : vacio("Todavía no decides ningún cargo.")}</details>`;
}

function debiles(s, posibles, glosas) {
  const comis = s.comisiones_posibles.map((p) => `<article class="sus-rec posible"><div class="sus-cab"><div class="sus-nombre"><b>Parece comisión: ${esc(NOMBRES_DE_COMISION[p.clase])}</b><div class="sus-meta">${punto("posible")}<span>${categoria(p.categoria)}</span><span title="${esc(p.institucion ?? "")}">${esc(carpeta(p.institucion))}</span><span>${dia(p.fecha)}</span></div></div><span class="sus-monto"><span>${plata(p.importe_centavos)}</span></span></div><p class="sus-nota">Su texto parece comisión pero no está en Comisiones: aquí no se recategoriza sola. <a href="${RUTAS.cola}?c=pendientes">Llévala a Revisar movimientos →</a></p></article>`);
  const n = posibles.length + comis.length;
  return `<details class="sus-pliego"><summary>Patrones débiles (${n}) · no entran a las sumas</summary><div class="sus-lista">`
    + (n ? [...posibles.map((it) => tarjeta(it, glosas)), ...comis].join("") : vacio("Ningún patrón débil que listar."))
    + (s.debiles ? `<p class="sus-nota">Y ${esc(cuantos(s.debiles, "patrón aún más débil", "patrones aún más débiles"))}: se cuentan, no se listan.</p>` : "")
    + `</div></details>`;
}

function ciegos(s) {
  const carpetas = s.carpetas.map((c) => `${esc(carpeta(c.institucion))}, hasta el ${c.hasta ? dia(c.hasta) : "⊘ sin estado"}`).join("; ");
  return panel("Lo que esta pantalla no ve", "", `<ul class="sus-ciegos">`
    + `<li><b>Lo anual con un solo cobro.</b> Una suscripción anual se reconoce con 2 cobros a 12 meses; con uno solo, todavía no.</li>`
    + `<li><b>Lo pagado por una pasarela.</b> Si el estado sólo dice el nombre de la pasarela y no el del servicio, el cargo cae en «sin nombre legible».</li>`
    + `<li><b>El efectivo y lo de otras personas.</b> Lo que no pasa por tus cuentas cargadas no está.</li>`
    + (carpetas ? `<li><b>Cada carpeta llega hasta su último estado.</b> ${carpetas}.</li>` : "")
    + `</ul>`);
}

/** «Antes de guardar»: sin simular, la invitación; simulado, lo que pasaría y el botón de guardar. */
function mesa(e) {
  const sim = e.simulacion;
  if (!sim) {
    return panel("Antes de guardar", "", `<div class="sus-mesa"><p>Marca Conservar, Cancelar o Revisar en cada cargo y toca «Ver qué pasaría». Mirar no guarda nada.</p>`
      + `<p class="sus-nota">Corre la misma simulación de tu plan con lo que marques cancelar. Guardar viene después, y sólo si nada cambió debajo.</p></div>`);
  }
  const c = sim.conteos;
  const partes = [["cancelar", "cancelar o quitar"], ["conservar", "conservar"], ["revisar", "revisar después"], ["quitar", "olvidar"]]
    .filter(([k]) => c[k]).map(([k, t]) => `${c[k]} ${t}`).join(" · ");
  const n = sim.deseadas.length;
  const f = sim.efecto;
  let efecto;
  if (f.deja_de_salir_centavos === null) efecto = `<p>Nada de lo marcado se cancela: tu plan no cambia.</p>`;
  else if (f.motivo) efecto = `<p>Dejarían de salir <b>${plata(f.deja_de_salir_centavos)}</b> al mes, si de verdad lo cancelas. ${esc(e.glosas[f.motivo])}.</p>`;
  else {
    const fechaDicha = f.meses_direccion === "antes" && f.meses ? `${cuantos(f.meses, "mes", "meses")} antes` : "la fecha no se mueve";
    efecto = `<p class="sus-nota">Con lo que marcaste cancelar o quitar, dejarían de salir</p><p class="sus-cifra">${plata(f.deja_de_salir_centavos)} <small>al mes</small></p><p class="sus-nota">Si de verdad lo cancelas.</p>`
      + `<ul class="sus-filas">`
      + `<li><span>Libre de deudas</span><b>${f.libre_antes ? esc(mesCorto(f.libre_antes)) : "⊘"} → ${f.libre_despues ? esc(mesCorto(f.libre_despues)) : "⊘"}</b><small>${esc(fechaDicha)} · la misma simulación de «Plan»</small></li>`
      + `<li><span>Interés que te ahorras</span><b>${f.interes_direccion === "menos" && f.interes_centavos !== null ? plata(f.interes_centavos) : "$0"}</b></li>`
      + (f.abono_suma_centavos !== null ? `<li><span>Abono que tu plan suma</span><b>+${plata(f.abono_suma_centavos)} al mes</b>${f.ya_lo_pedia_centavos ? `<small>El resto (${plata(f.ya_lo_pedia_centavos)}) ya lo pedía tu nivel de ajuste: no se cuenta dos veces.</small>` : ""}</li>` : "")
      + `</ul>`
      + `<p class="sus-nota">Después de tu fecha de libre de deudas, esos ${plata(f.deja_de_salir_centavos)} al mes quedan para tu siguiente meta. <a href="${RUTAS.registro}">Tus metas viven en Tu registro →</a></p>`
      + (f.plan ? `<form method="post" action="${RUTAS.escenario}">${Object.entries(f.plan).map(([k, v]) => oculto(k, v)).join("")}<button class="sus-boton otra" type="submit">Verlo en Plan →</button></form>` : "");
  }
  const fuera = f.fuera ? `<p class="sus-nota">${esc(cuantos(f.fuera, "cargo marcado es", "cargos marcados son"))} de una categoría que tu plan no puede dar de baja: no ${f.fuera === 1 ? "entra" : "entran"} al efecto.</p>` : "";
  const invalidas = sim.invalidas ? `<p class="sus-nota">✗ ${esc(cuantos(sim.invalidas, "respuesta no se entendió", "respuestas no se entendieron"))} y no ${sim.invalidas === 1 ? "entra" : "entran"}.</p>` : "";
  const guardar = `<form method="post" action="${RUTAS.suscripcionesGuardar}">${oculto("token", sim.token)}${sim.deseadas.map((r) => oculto(`e.${r.ancla}`, r.decision ?? "")).join("")}`
    + `<div class="sus-botones"><button class="sus-boton k-boton is-filled" type="submit">Guardar decisiones</button><a href="${RUTAS.suscripciones}">Seguir revisando</a></div></form>`;
  return panel("Antes de guardar", "", `<div class="sus-mesa"><p>Vas a guardar ${esc(cuantos(n, "decisión", "decisiones"))}: ${esc(partes)}.</p>${efecto}${fuera}${invalidas}`
    + `<p class="sus-nota">Guardar no cancela nada ni mueve tu plan: el plan cambia cuando el cargo deje de aparecer en tus estados. Si el libro cambia antes de guardar, no se guarda nada y se te pide simular otra vez.</p>${guardar}</div>`);
}

/** El acuse de «Guardar decisiones». */
export function textoDeDecisiones(n) {
  return `✓ Guardaste ${n} ${n === 1 ? "decisión" : "decisiones"}. Decidir no cancela nada: cuando cargues tus próximos estados, aquí se confirma qué dejó de cobrar.`;
}

/** Cuántos cargos se ven de entrada por sección; el resto sigue en el formulario, plegado, y se decide igual. */
const TOPE_DE_CARGOS_VISIBLES = 6;

/** La lista sin tope crecía con cada cargo detectado: se ven los de más peso (ya vienen ordenados) y el resto queda a un toque. */
function listaAcotada(tarjetas) {
  const resto = tarjetas.slice(TOPE_DE_CARGOS_VISIBLES);
  return `<div class="sus-lista">${tarjetas.slice(0, TOPE_DE_CARGOS_VISIBLES).join("")}</div>`
    + (resto.length ? `<details class="sus-pliego sus-resto"><summary>Ver ${resto.length === 1 ? "el otro cargo" : `los otros ${resto.length} cargos`}</summary><div class="sus-lista">${resto.join("")}</div></details>` : "");
}

export function paginaSuscripciones(e) {
  const s = e.suscripciones;
  const por = (sec) => s.items.filter((it) => seccionDeRecurrente(it) === sec);
  const atencion = por("atencion");
  const sus = por("por-decidir");
  const com = por("comisiones");
  const lista = (xs, opciones) => listaAcotada(xs.map((it) => tarjeta(it, e.glosas, opciones)));
  const yaNo = por("ya-no-cobran");
  const izquierda = `<form method="post" action="${RUTAS.suscripcionesSimular}"><div class="sus-hoja">`
    + (atencion.length ? franja("sus-atencion", "Atención", cuantos(atencion.length, "cargo", "cargos"), lista(atencion, { alerta: true })) : "")
    + franja("sus-decidir", "Suscripciones por decidir", "ordenadas por lo que cuestan al año", sus.length ? lista(sus) : vacio("Ninguna suscripción por decidir."))
    + franja("sus-comisiones", nombreDeCategoria("gasto.comisiones"), "lo que no es interés ni IVA", `<p class="sus-nota">Se leen de tu categoría Comisiones. Cada una dice cómo se evita; «quitarla» es tu compromiso, y aquí se confirma cuando deje de aparecer.</p>`
      + (com.length ? lista(com) : vacio("Ninguna comisión del banco en tus estados.")))
    + decididas(por("decididas"), s.huerfanas)
    + (yaNo.length ? `<details class="sus-pliego"><summary>Ya no cobran (${yaNo.length}) · fuera de las sumas</summary><div class="sus-lista">${yaNo.map((it) => tarjeta(it, e.glosas)).join("")}</div></details>` : "")
    + debiles(s, por("posibles"), e.glosas)
    + `<div class="sus-enviar"><p>Mirar no guarda nada: primero ves qué pasaría.</p><button class="sus-boton k-boton is-preview" type="submit">Ver qué pasaría →</button></div>`
    + `</div></form>`;
  const cuerpo = `<div class="sus-hoja">`
    + `<p class="sus-promesa">Lo que se cobra solo cada mes, cuánto te cuesta al año y qué decides con cada cargo. Decidir no cancela nada: cancelas tú en cada servicio, y aquí se confirma solo cuando deje de cobrar.</p>`
    + bandaDe(s) + cifras(s) + comoLeer()
    + `<div class="grid con-sim${e.simulacion ? "" : " sin-sim"}"><div class="izquierda">${izquierda}</div><div class="derecha"><div class="sus-fija">${mesa(e)}</div></div></div>`
    + ciegos(s) + `</div>`;
  return pagina({
    actual: "suscripciones",
    titulo: "finco · suscripciones y comisiones",
    encabezado: "Suscripciones y comisiones",
    ceja: "Tu gasto · decidir no cancela nada",
    volver: { href: RUTAS.gasto, texto: "← Tu gasto" },
    cuerpo,
    acuse: e.acuse ?? null,
    huecos: e.huecos ?? [],
    css: CSS,
  });
}
