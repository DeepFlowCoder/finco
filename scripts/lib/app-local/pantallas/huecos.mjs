// app-local/pantallas/huecos — el paso «Confirmar un dato» de Tu registro (D-8, recibo 0319; FIC-48 pregunta 3 = juntar).
// Vista PURA. Ya no es una pantalla propia: la lista y el resumen de confianza se dibujan DENTRO de Tu registro
// (`paginaRegistro` los pide a `pasoConfirmarUnDato` y `resumenDeConfianza`) y acá viven esas dos piezas y la página de los pasos de UN
// dato (el documento, el renglón, la simulación). El ACTO es el de siempre: confirmar, escribir o leer un dato del
// documento se SIMULA antes de guardarse. Lo que dibuja ya viene decidido por el acto `huecos` (las mismas derivaciones de siempre:
// el filtro por panel con su cajón, el orden por la marca más vieja, la cara del cero, la marca, el
// contador, los verificados); acá sólo se NOMBRA (`nombres-del-hogar`) y se dibuja.
//
// TRES PREGUNTAS, en el orden en que se leen: ¿en qué puedo confiar hoy? (un renglón por panel, que
// filtra la lista) · ¿qué datos faltan por confirmar? (agrupados por cosa) · ¿cómo cierro éste? (su
// vía: confirmar lo que ya está, escribir lo que falta, o leerlo de un documento).
//
// LOS ESTADOS NO SE DISTINGUEN POR COLOR: glifo y palabra dentro del renglón. LA AUSENCIA SE PINTA COMO
// NO VERIFICADO. UN DATO SE NOMBRA POR SU IDENTIDAD (cosa · nombre · dato) en cada formulario, jamás
// por su número. Los MONTOS se dibujan (D2): la cookie de la app es el permiso que en el puerto de
// antes pedía dos. Cero JavaScript: filtrar es un enlace, plegar es un `<details>`.

import { esc, plural } from "../../pagina-local.mjs";
import { RUTAS, PASO_CONFIRMAR_UN_DATO } from "../contrato.mjs";
import { pagina, bloqueHueco, oculto } from "./marco.mjs";
import { fechaOMes } from "../../fecha-palabras.mjs";
import {
  nombreDeEntidad, nombreDeCampo, nombreDeFuente, nombreDeTablero, fechaCorta, POR_QUE_SE_PIDE, BOTON_COMPLETAR,
} from "../../nombres-del-hogar.mjs";

const SIN_TABLERO = "(sin tablero)";

/** Las clases propias, con prefijo (`hx-`): las de la hoja base y las del tablero chocan. */
export const CSS_HUECOS = `
.hx-cuenta{display:flex;flex-wrap:wrap;gap:6px 18px;margin:0 0 16px;font-size:14px}
.hx-cuenta b{font-family:var(--t-cifra);font-weight:600;font-variant-numeric:tabular-nums}
.hx-paneles{list-style:none;margin:0;padding:0}
.hx-paneles li{display:grid;grid-template-columns:2.4em minmax(0,1fr) auto;gap:2px 10px;align-items:center;padding:4px 0;border-top:1px solid var(--linea)}
.hx-paneles li:first-child{border-top:0}
.hx-paneles a{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
.hx-paneles a.hx-puesto{text-decoration:underline;text-decoration-thickness:2px}
.hx-grupo>summary{min-height:44px;display:flex;align-items:center;cursor:pointer}
.hx-grupo>summary h3{margin:0}
.hx-n{font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-weight:600;text-align:right}
.hx-n.mudo{color:var(--suave);font-weight:400}
.hx-est{white-space:nowrap;font-size:13px;font-weight:600}
.hx-est.no-confiable{color:var(--alarma)}
.hx-est.sin-datos{color:var(--suave)}
.hx-barra{display:block;height:6px;border-radius:3px;background:var(--linea);margin:2px 0;max-width:16em}
.hx-barra i{display:block;height:6px;border-radius:3px;background:var(--acento)}
.hx-pill{display:inline-block;border:1px solid var(--linea);border-radius:999px;padding:1px 10px;font-size:13px;font-weight:600;white-space:nowrap}
.hx-pill.vencido{border-color:var(--alarma);color:var(--alarma);border-width:2px}
.hx-pill.solo-declarado{border-style:dashed;color:var(--suave)}
.hx-pill.nunca-verificado{border-style:dotted;color:var(--suave)}
.hx-pill.verificado{border-color:var(--acento);color:var(--acento)}
.hx-sello{display:inline-block;font-weight:700;color:var(--alarma);margin-left:6px}
.hx-dato{border-top:1px solid var(--linea);padding:14px 0 4px}
.hx-dato:first-of-type{border-top:0;padding-top:0}
.hx-dato h3{font-size:var(--t-md);margin:0 0 4px}
.hx-valor{font-family:var(--t-cifra);font-variant-numeric:tabular-nums;font-size:var(--t-xl);font-weight:600;margin:6px 0}
.hx-vida{position:relative;height:6px;border-radius:3px;background:var(--linea);margin:8px 0 18px;max-width:22em}
.hx-vida i{display:block;height:6px;border-radius:3px;background:var(--acento)}
.hx-vida.pasado i{background:var(--alarma)}
.hx-vida span{position:absolute;top:8px;font-size:var(--t-xs);color:var(--tinta);white-space:nowrap}
.hx-paneles-de{list-style:none;margin:6px 0 8px;padding:0;display:flex;flex-wrap:wrap;gap:4px}
.hx-paneles-de li{font-size:var(--t-xs);border:1px solid var(--linea);border-radius:5px;padding:0 6px;color:var(--suave)}
.hx-form label{display:block;font-size:14px;font-weight:600;margin:10px 0 4px}
.hx-form select,.hx-form input[type=text]{width:100%;font-size:16px;font-family:inherit;color:inherit;padding:10px 12px;min-height:48px;border:1px solid var(--t-linea-fuerte);border-radius:8px;background:var(--papel)}
.hx-op,.marcar.hx-op{display:flex;gap:10px;align-items:flex-start;min-height:44px;padding:8px 0;border-top:1px solid var(--linea);white-space:normal}
.hx-op input{width:22px;height:22px;margin-top:2px;flex:none}
.hx-op .ctx{display:block;color:var(--suave);font-size:13px;overflow-wrap:anywhere}
.hx-ley{list-style:none;margin:0;padding:0;font-size:13px;color:var(--suave)}
.hx-ley li{margin:0 0 4px}
.hx-volver{display:inline-flex;align-items:center;min-height:44px}
`.trim();

/** El dato, dicho: «CAT» de la tarjeta; uno que no tiene nombre, por su forma. */
const nombreDelDato = (h) => nombreDeCampo(h.entidad, h.bandera);
/** El sujeto: «Alfa · Tarjeta». */
const sujeto = (h) => `${h.etiqueta} · ${nombreDeEntidad(h.entidad)}`;
/** Un panel, por su nombre, con su id en `title=`. */
const panel = (id) => `<span title="${esc(id)}">${esc(nombreDeTablero(id))}</span>`;
const hrefLista = (tablero = "") => (tablero ? PASO_CONFIRMAR_UN_DATO.replace("#", `?tablero=${encodeURIComponent(tablero)}#`) : PASO_CONFIRMAR_UN_DATO);

/** La pastilla de un estado: glifo y palabra (no sólo color). */
const pastilla = (estado, cara) => `<span class="hx-pill ${esc(estado)}">${esc(cara?.glifo ?? "")} ${esc(cara?.rotulo ?? estado)}</span>`;

/**
 * La marca que el dato YA tiene, en palabras: de qué papel, de cuándo, y cuánto vale. Sin cifras: son
 * hechos declarados (la resta la hace quien mira, como en la terminal).
 */
function marcaEnPalabras(m) {
  if (!m) return "";
  const partes = [`papel: ${nombreDeFuente(m.fuente ?? "—")}`];
  if (m.verificado_en) partes.push(`marcado el ${fechaCorta(m.verificado_en)}`);
  if (m.dias_desde != null) partes.push(`hace ${Number(m.dias_desde)} ${plural(m.dias_desde, "día", "días")}`);
  partes.push(m.caduca_dias == null ? "no caduca" : `caduca a los ${Number(m.caduca_dias)} días`);
  if (m.origen) partes.push(m.origen);
  return partes.join(" · ");
}

/** La edad de la marca, dibujada: cuánto de su vida ya pasó. Los dos números siguen dichos arriba. */
function riel(v) {
  if (!v) return "";
  return `<div class="hx-vida${v.pasado ? " pasado" : ""}"><i style="width:${Math.round(v.fraccion * 100)}%"></i>`
    + `<span style="left:0">hoy · ${esc(v.edad)} ${plural(v.edad, "día", "días")}${v.pasado ? ` · caducó a los ${esc(v.vida)}` : ` de ${esc(v.vida)}`}</span></div>`;
}

const VIA = {
  atestiguar: "el valor ya está: confírmalo con su papel",
  teclear: "falta el valor: escríbelo",
  "señalar": "el valor está en un documento: elígelo ahí",
};

/** Los campos ocultos que NOMBRAN el dato (y el panel de vuelta): van en todo formulario. */
const identidad = (h, tablero) => oculto("entidad", h.entidad) + oculto("etiqueta", h.etiqueta) + oculto("campo", h.campo) + oculto("via", h.via) + oculto("tablero", tablero ?? "");

/**
 * El papel de un dato. UNO posible ⇒ se dice cuál y viaja oculto; VARIOS ⇒ `<select>` SIN uno por
 * defecto (el default es el sello que miente). El que registra y no verifica lo DICE.
 */
function selectorDePapel(h, elegido = null) {
  if (!h.fuentes.length) return `<p class="meta">Este dato no tiene una tabla de papeles: no se puede cerrar desde aquí.</p>`;
  if (h.fuentes.length === 1) {
    const f = h.fuentes[0];
    return `<p class="meta">papel: <b>${esc(nombreDeFuente(f.id))}</b> (es el único que puede confirmar este dato)</p>${oculto("fuente", f.id)}`;
  }
  const ops = h.fuentes.map((f) => `<option value="${esc(f.id)}"${f.id === elegido ? " selected" : ""}>${esc(nombreDeFuente(f.id))}${f.verifica ? "" : " — se registra y NO lo verifica"}</option>`).join("");
  return `<label>¿De qué papel sale?</label><select name="fuente" aria-label="papel"><option value="">— elige (no hay uno por defecto) —</option>${ops}</select>`;
}

/** El dato que acompaña (SPEC-finanzas§CAT): un CAT sin su letra chica no es un dato. */
function campoAcompanante(h, { opcional = false, valor = null } = {}) {
  const c = h.acompanante;
  if (!c) return "";
  const vacioVale = opcional && c.registrado;
  return `<label>${esc(c.pregunta)}</label><input type="text" name="acompanante" autocomplete="off" aria-label="${esc(nombreDeCampo(h.entidad, c.bandera))}" value="${esc(valor ?? "")}">`
    + `<p class="meta">${vacioVale ? "Ya tiene la suya registrada: déjala vacía para conservarla tal como está." : "Sin esto el valor no significa nada: se escriben los dos juntos o ninguno."}</p>`;
}

/**
 * LA CABEZA DE UN DATO: su nombre, su estado, la marca que ya tiene (con su edad), el contador si su
 * valor decrece solo, lo que hay guardado cuando no sirve, por qué se pide y qué paneles sostiene.
 */
function cabezaDeDato(h, { titulo = "dato", nivel = 3 } = {}) {
  const sello = h.agotado ? ` <span class="hx-sello">⏳ agotado</span>` : "";
  const porque = POR_QUE_SE_PIDE[h.entidad]?.[h.bandera] ?? h.porque;
  const paneles = h.tableros.length
    ? `<ul class="hx-paneles-de">${h.tableros.map((t) => `<li>${panel(t)}</li>`).join("")}</ul>`
    : `<ul class="hx-paneles-de"><li title="${esc(SIN_TABLERO)}">${esc(nombreDeTablero(SIN_TABLERO))}</li></ul>`;
  return `<h${nivel}>${esc(titulo === "sujeto" ? `${nombreDelDato(h)} · ${sujeto(h)}` : nombreDelDato(h))}</h${nivel}>
<p class="meta">${pastilla(h.estado, h.cara)}${sello}</p>
${h.marca ? `<p class="meta">${esc(marcaEnPalabras(h.marca))}</p>${riel(h.vida)}` : ""}
${h.contador ? `<p class="meta">${esc(h.contador)}</p>` : ""}
<p class="meta"><b>${esc(VIA[h.via] ?? h.via)}</b></p>
${h.sin_valor ? `<p class="meta">${esc(h.sin_valor)}</p>` : ""}
${porque ? `<p class="meta">${esc(porque)}</p>` : ""}
${paneles}`;
}

/** LA ACCIÓN de un dato, por su vía. Todas SIMULAN primero: ningún botón de esta lista escribe. */
function accionDeDato(h, tablero, { tecleado, retry = false } = {}) {
  const t = tecleado ?? {};
  const primary = retry ? ' class="k-boton is-filled"' : "";
  const aviso = h.acompanante
    ? `<p class="meta">Este dato no se escribe solo: en el mismo acto va también «${esc(nombreDeCampo(h.entidad, h.acompanante.bandera))}».</p>` : "";
  if (h.via === "señalar") {
    return `${aviso}<form method="post" action="${RUTAS.huecosDocumento}">${identidad(h, tablero)}
<div class="botones"><button type="submit">Buscarlo en el documento →</button></div></form>`;
  }
  if (h.via === "atestiguar") {
    if (h.valor == null) return `<p class="marca-hueco">⊘ No hay un valor que puedas ver: no se confirma a ciegas.</p>`;
    return `<p class="hx-valor">${esc(fechaOMes(h.valor))}</p>
<form method="post" action="${RUTAS.huecosSimular}"><div class="hx-form">${identidad(h, tablero)}
${selectorDePapel(h, t.fuente)}
<div class="botones"><button${primary} type="submit">Simular: confirmo este dato tal como está</button></div></div></form>
<p class="meta">Se escribe SÓLO la marca: el valor no se toca.</p>`;
  }
  return `${aviso}<form method="post" action="${RUTAS.huecosSimular}"><div class="hx-form">${identidad(h, tablero)}
<label>Valor</label><input type="text" name="valor" inputmode="decimal" autocomplete="off" aria-label="${esc(nombreDelDato(h))}" value="${esc(t.valor ?? "")}">
${campoAcompanante(h, { valor: t.acompanante })}
${selectorDePapel(h, t.fuente)}
<div class="botones"><button${primary} type="submit">Simular</button></div></div></form>`;
}

// ── la LISTA ──────────────────────────────────────────────────────────────────────────────────

function cuentas(l) {
  const r = l.resumen;
  const en = l.filtro.tablero && l.aqui
    ? `<span>En «${esc(nombreDeTablero(l.filtro.tablero))}»: <b>${l.aqui.huecos}</b> por verificar · <b>${l.aqui.verificados}</b> verificados</span>` : "";
  return `<div class="hx-cuenta">
<span>De tus deudas (tarjetas y préstamos): <b>${l.deudas.verificados}</b> de <b>${l.deudas.total}</b> datos verificados</span>
<span>De todo tu registro: <b>${r.verificados}</b> de <b>${r.total}</b> · <b>${r.huecos}</b> por verificar${r.desglose ? ` <span class="meta">(${esc(r.desglose)})</span>` : ""}</span>
${en}</div>`;
}

/** ¿EN QUÉ PUEDO CONFIAR HOY? Un renglón por panel, ordenado por lo que le falta; cada uno filtra el paso. */
function zonaConfianza(l) {
  const puesto = l.filtro.tablero;
  const fila = (c) => {
    const n = c.estado === "sin-datos" ? "—" : String(c.n_faltan);
    const barra = c.n_evaluados > 0
      ? `<span class="hx-barra"><i style="width:${Math.round(((c.n_evaluados - c.n_faltan) / c.n_evaluados) * 100)}%"></i></span><span class="meta">${c.n_evaluados - c.n_faltan} de ${c.n_evaluados} datos verificados${c.faltan_de ? ` · faltan: ${esc(c.faltan_de)}` : ""}</span>` : "";
    return `<li><span class="hx-n${c.estado === "no-confiable" ? "" : " mudo"}">${esc(n)}</span>`
      + `<span><a href="${hrefLista(c.salida)}"${c.salida === puesto ? ' class="hx-puesto" aria-current="page"' : ""}>${panel(c.salida)}</a>${barra}</span>`
      + `<span class="hx-est ${esc(c.estado)}">${esc(c.cara?.glifo ?? "")} ${esc(c.cara?.rotulo ?? c.estado)}</span></li>`;
  };
  const cajon = l.cajon > 0
    ? `<li><span class="hx-n mudo">${l.cajon}</span><span><a href="${hrefLista(SIN_TABLERO)}"${puesto === SIN_TABLERO ? ' class="hx-puesto" aria-current="page"' : ""}><span title="${esc(SIN_TABLERO)}">${esc(nombreDeTablero(SIN_TABLERO))}</span></a><span class="meta">datos que ningún panel usa: por eso no salen bajo ningún filtro</span></span><span class="hx-est sin-datos">—</span></li>`
    : "";
  const hayVacios = l.confianza.some((c) => c.estado === "sin-datos");
  return `<p class="meta">ordenados por lo que les falta · un panel es confiable cuando TODOS los datos que usa están verificados <b>y hay al menos uno</b>. Toca uno para ver sólo sus datos.</p>
<ul class="hx-paneles">${l.confianza.map(fila).join("")}${cajon}</ul>
${hayVacios ? `<p class="meta"><b>⊘ sin datos no es un visto bueno:</b> tu registro todavía no tiene las cosas que ese panel necesita, así que no hay nada que medir.</p>` : ""}
${puesto ? `<p><a class="hx-volver" href="${hrefLista()}">Ver todos los datos</a></p>` : ""}`;
}

/** El resumen de confianza por panel, PLEGADO dentro de la puesta a punto (el panel abierto lo deja desplegado). */
export function resumenDeConfianza(c) {
  const l = c.lista;
  if (!l) return "";
  return `<details class="pap-filtro pap-confianza" id="confianza"${c.tablero ? " open" : ""}><summary>¿En qué puedo confiar hoy?</summary>${cuentas(l)}${zonaConfianza(l)}</details>`;
}

/** Los cuatro estados de un dato, con su glosa: un glifo sin glosa se aprende mal una vez. */
const leyenda = (l) => `<details class="caja"><summary>Qué significa cada estado</summary><ul class="hx-ley">${l.leyenda.map((x) => `<li>${pastilla(x.estado, x)} — ${esc(x.glosa)}</li>`).join("")}</ul></details>`;

/** LA LISTA VACÍA TIENE VARIAS CARAS, y cuál es la decide el MISMO juez que el panel de arriba. */
function vacio(l) {
  const v = l.vacio;
  if (!v) return "";
  const nombre = nombreDeTablero(l.filtro.tablero);
  const texto = {
    todos: `No queda ningún dato por verificar.${v.sin_datos.length ? ` Eso NO es «puedes confiar en todo»: ${v.sin_datos.length} panel(es) siguen ⊘ sin datos — ${v.sin_datos.map(nombreDeTablero).join(", ")} — y ahí no hay nada que verificar porque no hay nada que medir.` : ""}`,
    "sin-tablero": "No queda ningún dato fuera de los paneles. Aquí caen los que ningún panel usa: cerrarlos no cambia de color a ninguno.",
    "sin-medir": `⊘ No hay datos por verificar de «${nombre}», pero ese panel tampoco aparece arriba: no se pudo medir en qué estado está. No lo leas como terminado.`,
    "sin-datos": `⊘ sin datos: tu registro todavía no tiene ninguna de las cosas que «${nombre}» necesita. Cero datos por verificar aquí no es trabajo terminado: es que no hay nada que medir.`,
    "no-confiable": `⚠ Arriba dice que a «${nombre}» le faltan ${esc(v.n_faltan ?? "?")} dato(s) y aquí no hay ninguno que cerrar. Las dos cuentas no concuerdan: recarga, y si sigue igual es un desacuerdo del modelo, no un panel terminado.`,
    confiable: `✓ «${nombre}» no tiene datos por verificar: todos los que usa están verificados.`,
  }[v.caso] ?? "No hay datos por verificar aquí.";
  return `<p class="${v.alarma ? "marca-hueco" : "vacio"}">${esc(texto)}</p>`;
}

/** Un GRUPO: la cosa se nombra una vez; cada dato conserva su renglón entero y su puerta. */
function grupo(g, tablero, abierto) {
  const uno = g.huecos.length === 1;
  const datos = g.huecos.map((h) => `<div class="hx-dato" data-dato="${esc(`${h.entidad}|${h.etiqueta}|${h.campo}`)}">${cabezaDeDato(h, { nivel: 4 })}${accionDeDato(h, tablero)}</div>`).join("\n");
  return `<details class="caja hx-grupo"${abierto ? " open" : ""}><summary><h3>${esc(g.etiqueta)} <span class="meta">· ${esc(nombreDeEntidad(g.entidad))}${uno ? "" : ` · ${g.huecos.length} datos`}</span></h3></summary>
${datos}</details>`;
}

/** Lo que ya está verificado, PLEGADO: no es trabajo pendiente, pero su conteo no desaparece. */
function zonaVerificados(l) {
  const donde = l.filtro.tablero ? ` en «${nombreDeTablero(l.filtro.tablero)}»` : "";
  const vs = l.verificados;
  const cuerpo = vs.length
    ? `<ul class="hx-ley">${vs.map((v) => `<li><b>${esc(nombreDeCampo(v.entidad, v.bandera))} · ${esc(v.etiqueta)} · ${esc(nombreDeEntidad(v.entidad))}</b> ${pastilla("verificado", v.cara)}<br>${esc(marcaEnPalabras(v.marca))}${v.contador ? `<br>${esc(v.contador)}` : ""}${v.sin_valor ? `<br>${esc(v.sin_valor)}` : ""}</li>`).join("")}</ul>
<p class="meta">No son pendientes: están aquí para que «verificado» se pueda VER, y para que se note cuándo una marca se está poniendo vieja.</p>`
    : `<p class="vacio">Todavía no hay ningún dato verificado${esc(donde)}.${l.grupos.length ? " Todo lo de arriba sigue por confirmar." : ""}</p>`;
  return `<details class="caja"><summary>${vs.length} dato(s) ya verificado(s)${esc(donde)}</summary>${cuerpo}</details>`;
}

/** Las cosas que diste de baja no desaparecen en silencio: se DICEN, con su fecha y su motivo. */
function retiradas(l) {
  if (!l.retiradas.length) return "";
  const li = (x) => `<li>${esc(x.etiqueta)} · ${esc(x.entidad ? nombreDeEntidad(x.entidad) : "cosa sin tipo")} — ${x.retirada_en ? `retirada el ${esc(fechaCorta(x.retirada_en))}` : "sin fecha de retiro"} · ${x.motivo ? `motivo: ${esc(x.motivo)}` : "sin motivo dicho"}</li>`;
  return `<section class="caja"><h3>Dadas de baja</h3><p class="meta">no cuentan en ningún panel ni tienen datos por verificar</p><ul class="hx-ley">${l.retiradas.map(li).join("")}</ul></section>`;
}

/** EL RESULTADO de un cierre: lo MEDIDO releyendo el ledger (antes → después), y si sigue abierto. */
function resultado(r) {
  if (!r) return "";
  const a = r.antes ?? {};
  const d = r.despues;
  const medida = d ? `verificados: ${a.verificados} → <b>${d.verificados}</b> de ${d.total} · por verificar: ${a.huecos} → <b>${d.huecos}</b>` : "se escribió, pero no se pudo releer tu registro para medirlo";
  const sigue = r.sigue_abierto
    ? `<p class="marca-hueco">⊘ Ese dato <b>sigue por verificar</b>: pasa cuando el papel lo registra y no lo verifica («De memoria»), o cuando el carril lo rechazó.</p>` : "";
  return `<section class="caja"><p class="meta">${medida}</p>${sigue}</section>`;
}

/** EL PASO dentro de Tu registro: lo que falta por confirmar, agrupado por cosa, y lo ya verificado plegado. */
export function pasoConfirmarUnDato(c) {
  const l = c.lista;
  if (!l) return `<p class="marca-hueco">⊘ <b>No se pudieron leer tus datos por verificar</b>${c.motivo === "sin-modelo" ? ": tu registro todavía no tiene el modelo del hogar." : ": el libro no se pudo leer. Vuelve a intentarlo; no se perdió nada."} No es «no falta nada».</p>`;
  const desconocido = l.filtro.desconocido != null
    ? `<p class="marca-hueco">⊘ No existe un panel llamado «${esc(l.filtro.desconocido)}». Te muestro TODOS los datos, para que no leas una lista corta creyendo que es la completa.</p>` : "";
  const sinModelo = l.sin_modelo
    ? `<p class="marca-hueco">⊘ <b>Tu registro todavía no tiene el modelo del hogar.</b> Cero datos que medir no es cero por verificar: es que no hay nada cargado, y ningún panel dice que puedas confiar en él.</p>` : "";
  // Cada cosa llega CERRADA (Tu registro se lee de un vistazo): abierta si llega filtrada, si es la única o si es la que se acaba de guardar.
  const guardado = c.resultado?.dato;
  const abre = (g) => Boolean(l.filtro.tablero) || l.grupos.length === 1 || (guardado != null && g.entidad === guardado.entidad && g.etiqueta === guardado.etiqueta);
  const lista = l.sin_modelo ? "" : (l.grupos.length ? l.grupos.map((g) => grupo(g, l.filtro.tablero, abre(g))).join("\n") : vacio(l));
  const filtro = l.filtro.tablero ? `<p><a class="hx-volver" href="${hrefLista()}">Ver todos los datos</a></p>` : "";
  return `${resultado(c.resultado)}${desconocido}${sinModelo}
<h3>${l.filtro.tablero ? `Por verificar en «${esc(nombreDeTablero(l.filtro.tablero))}»` : "Por verificar"} <span class="meta">ordenados por la marca más vieja primero</span></h3>
${filtro}${lista}
${leyenda(l)}
${retiradas(l)}
${l.sin_modelo ? "" : zonaVerificados(l)}`;
}

// ── los PASOS de un dato ────────────────────────────────────────────────────────────────────────

const volver = (tablero, texto = "← Volver a Tu registro") => `<p><a class="hx-volver" href="${hrefLista(tablero)}">${esc(texto)}</a></p>`;
const cajaDelDato = (h) => `<section class="caja">${cabezaDeDato(h, { titulo: "sujeto" })}</section>`;

/** SEÑALAR, paso 1: en qué documento. Que no haya ninguno se DICE, con lo que lo destraba. */
function pasoDocumento(e) {
  const h = e.hueco;
  const d = e.documento;
  if (!d.archivos.length) {
    const p = d.puerta;
    const puerta = !p ? ""
      : p.tipo === "ficha"
        ? `<form method="post" action="${RUTAS.registroFicha}">${oculto("entidad", p.entidad)}${oculto("modo", "editar")}${oculto("etiqueta", p.etiqueta)}${oculto("campo", p.bandera)}<div class="botones"><button type="submit">${esc(BOTON_COMPLETAR)} «${esc(nombreDeCampo(p.entidad, p.bandera))}» en su ficha</button></div></form>`
        : `<p class="meta">Lo que lo destraba: pon el PDF dentro de la carpeta de su banco, en una carpeta con el nombre de esta cuenta.</p>`;
    return `${cajaDelDato(h)}<section class="caja"><h2>No encuentro el documento</h2>
<p class="marca-hueco">⊘ ${esc(d.glosa ?? d.motivo ?? "no hay documentos")} — no elijo una carpeta en silencio.</p>${puerta}</section>${volver(e.tablero)}`;
  }
  const ops = d.archivos.map((a, i) => `<label class="marcar hx-op"><input type="radio" name="archivo" value="${esc(a.ruta)}"${i === d.archivos.length - 1 ? " checked" : ""}><span>${esc(a.nombre)}</span></label>`).join("\n");
  return `${cajaDelDato(h)}<section class="caja"><h2>¿En qué estado de cuenta?</h2>
<p class="meta">en la carpeta ${esc(d.carpeta ?? "")} · el último viene marcado · leerlo puede tardar si el PDF es una imagen</p>
<form method="post" action="${RUTAS.huecosCandidatos}">${identidad(h, e.tablero)}${oculto("emisor", d.emisor ?? "")}
${ops}
<div class="botones"><button class="k-boton is-filled" type="submit">Leer este documento</button></div></form></section>${volver(e.tablero)}`;
}

/**
 * SEÑALAR, paso 2: cuál renglón. La lista sale de `señalar --listar` y el número significa lo mismo
 * al escribir; la HUELLA del documento viaja oculta junto al número (si los bytes cambian, se niega).
 */
function pasoCandidatos(e) {
  const h = e.hueco;
  const c = e.candidatos;
  if (!c.lista.length) {
    return `${cajaDelDato(h)}<section class="caja"><h2>No encontré ese dato en el documento</h2>
<p class="marca-hueco">⊘ Ningún renglón de ${esc(c.nombre_archivo)} tiene algo con la forma de «${esc(nombreDelDato(h))}».</p></section>${volver(e.tablero)}`;
  }
  const dudosos = c.lista.some((x) => x.dudoso);
  const ops = c.lista.map((x) => `<label class="marcar hx-op"><input type="radio" name="indice" value="${Number(x.indice)}"><span><b>${esc(x.valor)}</b>${x.dudoso ? " ⚠" : ""}<span class="ctx">${esc(x.contexto || "(renglón sin texto)")}</span></span></label>${oculto(`visto.${x.indice}`, x.valor)}`).join("\n");
  return `${cajaDelDato(h)}<section class="caja"><h2>¿Cuál de estos es?</h2>
<p class="meta">${esc(c.nombre_archivo)}</p>
${c.ocr ? `<p class="marca-hueco">Este PDF es una IMAGEN: lo de abajo es una lectura hecha por una máquina, no lo que el banco imprimió. Los marcados ⚠ se leyeron con poca confianza.</p>` : ""}
<form method="post" action="${RUTAS.huecosSimular}"><div class="hx-form">${identidad(h, e.tablero)}${oculto("archivo", c.archivo)}${oculto("huella", c.huella)}${oculto("ocr", c.ocr ? "1" : "")}${oculto("dudoso", dudosos ? "1" : "")}
${ops}
<label>Banco (la bolsa donde se guarda dónde está este dato)</label><input type="text" name="emisor" autocomplete="off" aria-label="banco" value="${esc(c.emisor)}">
${dudosos ? `<label class="marcar hx-op"><input type="checkbox" name="acepto-dudoso" value="1"><span>Miré el estado y el valor marcado ⚠ coincide EXACTO con lo impreso</span></label>` : ""}
${campoAcompanante(h, { opcional: true })}
<p class="meta">papel: <b>${esc(nombreDeFuente("estado-de-cuenta"))}</b> (sale del documento: no se elige)</p>
<div class="botones"><button class="k-boton is-filled" type="submit">Simular</button></div></div></form></section>${volver(e.tablero, "← Volver sin elegir")}`;
}

/** Lo que el plan escribiría, en palabras: SÓLO la marca, el valor nuevo, o el renglón del documento. */
function queEscribe(h, s) {
  const p = s.paso;
  const papel = `«${nombreDeFuente(p.fuente)}»`;
  if (p.tipo === "marcar") return `Se escribe SÓLO la marca de «${nombreDelDato(h)}» con el papel ${papel}, fechada hoy. El valor guardado (${h.valor ?? "—"}) no se toca.`;
  if (p.tipo === "senalar") return `Se lee de ${s.pedido.archivo ? s.pedido.archivo.split("/").pop() : "el documento"} el renglón que elegiste${s.visto?.valor ? ` (${s.visto.valor})` : ""}, se aprende dónde está para «${s.pedido.emisor ?? ""}» y se guarda como «${nombreDelDato(h)}» con el papel ${papel}.`;
  return `Se guarda «${nombreDelDato(h)}» = ${s.pedido.valor ?? ""}${s.pedido.acompanante ? ` con su «${nombreDeCampo(h.entidad, h.acompanante?.bandera ?? "")}»: ${s.pedido.acompanante}` : ""}, con el papel ${papel}.`;
}

/** LA SIMULACIÓN: lo que se escribiría y lo que cambiaría, con su botón de guardar (y su TOKEN). */
function pasoSimulacion(e) {
  const h = e.hueco;
  const s = e.simulacion;
  if (!s.ok) {
    const otra = h.via === "señalar"
      ? `<form method="post" action="${RUTAS.huecosDocumento}">${identidad(h, e.tablero)}<div class="botones"><button class="k-boton is-filled" type="submit">Volver a buscarlo en el documento</button></div></form>`
      : accionDeDato(h, e.tablero, { tecleado: e.tecleado, retry: true });
    return `<section class="caja">${cabezaDeDato(h, { titulo: "sujeto" })}
${s.errores.map((x) => `<div class="marca-hueco"><span class="clase">✗ no se guarda</span> — ${esc(x.glosa)}</div>`).join("\n")}
<p class="meta">no se escribió nada.</p>
${otra}</section>${volver(e.tablero)}`;
  }
  const a = s.antes;
  const d = s.despues;
  const cierra = s.paso.verifica
    ? "El dato quedaría verificado (si el carril lo acepta: al guardar se mide de verdad)."
    : `«${nombreDeFuente(s.paso.fuente)}» lo registra y NO lo verifica: el dato seguiría por verificar.`;
  const ocultos = Object.entries(s.pedido).map(([k, v]) => oculto(k, v)).join("");
  return `<section class="caja">${cabezaDeDato(h, { titulo: "sujeto" })}
<div class="sim">${esc(queEscribe(h, s))}<br>${esc(cierra)}</div>
<div class="tabla"><table><thead><tr><th></th><th class="num">antes</th><th class="num">después</th></tr></thead><tbody>
<tr><td>datos verificados</td><td class="num">${esc(a.verificados)} de ${esc(a.total)}</td><td class="num">${esc(d.verificados)} de ${esc(d.total)}</td></tr>
<tr><td>por verificar</td><td class="num">${esc(a.huecos)}</td><td class="num">${esc(d.huecos)}</td></tr>
</tbody></table></div>
<form method="post" action="${RUTAS.huecosGuardar}">${ocultos}${oculto("tablero", e.tablero)}${oculto("token", s.token)}
<div class="botones"><button class="k-boton is-filled" type="submit">✓ Guardar</button></div></form></section>${volver(e.tablero, "← Volver sin guardar")}`;
}

/** El acuse de un cierre, en palabras (lo usa el despacho para el aviso de arriba). */
export function textoDeCierre(r) {
  const h = r.dato;
  const que = `«${nombreDeCampo(h.entidad, h.bandera ?? h.campo)}» de ${h.etiqueta}`;
  if (!r.ok) return `✗ ${que}: el carril rechazó la escritura. No se afirma nada escrito.`;
  if (r.sigue_abierto) return `· ${que}: guardado con el papel «${nombreDeFuente(r.paso.fuente)}», que lo registra y no lo verifica.`;
  return `✓ ${que}: verificado con el papel «${nombreDeFuente(r.paso.fuente)}».`;
}

/** La página de los pasos de UN dato: la lista vive en Tu registro, y volver a ella conserva el filtro de panel. */
export function paginaHuecos(e) {
  const cuerpo = e.paso === "documento" ? pasoDocumento(e)
    : e.paso === "candidatos" ? pasoCandidatos(e)
      : pasoSimulacion(e);
  return pagina({
    actual: "registro",
    titulo: "finco · confirmar un dato",
    encabezado: "Confirmar un dato",
    ceja: "Tu registro",
    volver: { texto: "← Tu registro", href: hrefLista(e.tablero) },
    cuerpo, acuse: e.acuse ?? null, huecos: e.huecos ?? [], css: CSS_HUECOS,
  });
}
