import { RUTAS, RESPUESTAS_DE_CONFIRMACION } from "../contrato.mjs";
import { leerDisco } from "../../acciones/disco.mjs";
import { leerImportacion, hogarConDatos, comprobarVolumen, copiasQueQuedan } from "../../acciones/datos.mjs";
import { administraEnLaMac } from "../quien-mac.mjs";
import { leerInicio } from "../insumos.mjs";
import { registro, glosaDeRegistro, PAPELES_CON_FECHA, puestaDeRegistro, esClaveDePendiente, puertaDePersona } from "../../acciones/registro.mjs";
import { sinNingunaCosa } from "../pantallas/registro.mjs";
import { textoDeAcuse, textoDeAcuseDeDato, SHARED_SOURCES } from "../pantallas/ficha.mjs";
import { textoDeAcuseConfirmar } from "../pantallas/confirmar.mjs";
import { tarjetasDeConfirmar, tarjetaDeDeudaHoy } from "../../paso-confirmar.mjs";
import { normalizarEtiqueta } from "../../identidad-entidad.mjs";
import { dato as actoDato } from "../../acciones/dato.mjs";
import { baja } from "../../acciones/baja.mjs";
import { huecos as actoHuecos } from "../../acciones/huecos.mjs";
import { atribucionDelConflicto } from "../../escritura-real.mjs";
import { bloqueDeAgentes } from "./agentes-bloque.mjs";
import { HTML, base, codigoDe, dibujar, glosa, hueco, rechazo, saludDe } from "./comun.mjs";

/**
 * Las rutas del acto: el libro, el STORE DE SESIONES del modelo (`ctx.rutas.sesiones`, el par de
 * `--db` que la puerta exige: recibo 0277) y la raíz de la cobertura, como `/tablero`.
 */
export const rutasDeRegistro = (ctx) => ({ ...ctx.rutas, db: ctx.rutas.db, reclasificaciones: ctx.rutas.store, store: ctx.rutas.sesiones ?? null, raiz: ctx.raiz ?? null });

/** Los campos de una ficha con la marca de lo que el tablero pide de ELLA (identidad exacta). */
const conPide = (entidad, etiqueta, campos, pide) => campos.map((c) => ({
  ...c, pide: pide.some((p) => p.entidad === entidad && p.etiqueta === etiqueta && p.campo === c.campo),
}));

/** Las rutas de «Confirmar un dato»: el libro, el STORE DE SESIONES del modelo (los `set-*` lo exigen con `--db`). */
export const rutasDeHuecos = (ctx) => ({ db: ctx.rutas.db, store: ctx.rutas.sesiones ?? null, perfiles: ctx.rutas.perfiles ?? null, estados: ctx.rutas.estados ?? null });

/**
 * El paso «Confirmar un dato» de Tu registro: la lista del acto `huecos` con su filtro de panel y, tras un cierre, lo
 * que se midió. Lo que `v.huecosEst` no pudo leer se DICE en el paso con su motivo: los enlaces a él no llegan a una página sin él.
 */
function pasoConfirmarUnDato(v, tablero, resultado) {
  const est = v.huecosEst;
  if (!est?.ok) return { tablero: "", lista: null, motivo: est?.motivo ?? "huecos-ilegible", resultado };
  const lista = actoHuecos.lista(est, { tablero });
  return { tablero: lista.filtro.tablero, lista, resultado };
}

export function estadoDeRegistro(v, { acuse = null, huecos = [], vuelta = null, tablero = "", resultado = null, confirmarAgente = null } = {}) {
  const fichas = Object.fromEntries(Object.entries(v.fichas).map(([entidad, lista]) => [entidad,
    lista.map((f) => ({ etiqueta: f.etiqueta, conteo: f.conteo, pendientes: f.pendientes, primer_estado: f.primer_estado ?? null, campos: conPide(entidad, f.etiqueta, f.campos, v.pide.pide) }))]));
  // Cada dato pedido lleva su BANDERA (el nombre del dato en la ficha), de la plantilla de su cosa.
  const pide = v.pide.pide.map((p) => ({ ...p, bandera: v.plantillas[p.entidad]?.find((c) => c.campo === p.campo)?.bandera ?? null }));
  const puesta = puestaDeRegistro(v, { de: vuelta?.de ?? null, foco: vuelta?.pendiente ?? null });
  // I10: abrir un pendiente concreto conserva el expediente de I1 y relee su vigencia.
  if (puesta.foco?.sigue && puesta.n > 0) puesta.siguiente = puesta.foco.sigue;
  const confirmar = pasoConfirmarUnDato(v, typeof tablero === "string" ? tablero : "", resultado);
  // «Lo que corre solo» goes with every page of Tu registro, so saving a ficha or a dato never makes it vanish.
  const agentes = v.agentes;
  return base("registro", { acuse, huecos, hoy: v.hoy, fichas, pide, resumen: v.resumen, retiradas: v.retiradas, participantes: v.participantes, puesta, salud: v.salud, ...(confirmar ? { confirmar } : {}), ...(agentes ? { agentes: { ...agentes, confirmar: confirmarAgente } } : {}) });
}

/**
 * I2 · LA VUELTA AL PENDIENTE: el filtro (`de`, un token sin nombre) viaja por la URL o por los ocultos
 * de la ficha; la clave del pendiente (`pendiente`), SÓLO por el cuerpo de un POST (una URL se queda en
 * el historial, y la clave es la huella de una cosa). Sólo texto acotado y una clave con forma: no es una
 * identidad, no entra al pedido ni al token, y jamás cambia quién escribe.
 */
export function vueltaDe(fuente, { conPendiente = true } = {}) {
  const de = typeof fuente?.de === "string" && fuente.de.length <= 80 ? fuente.de : null;
  const pendiente = conPendiente && esClaveDePendiente(fuente?.pendiente) ? fuente.pendiente : null;
  return de || pendiente ? { de, pendiente } : null;
}

/**
 * `conBaja`: leer con el acto `baja` (el MISMO estado de `registro`, más el store y el plan de quitar
 * cada tarjeta) — lo que la ficha necesita para ofrecer sus bajas. La lista no lo necesita.
 */
export function leerRegistro(ctx, hoy, { conBaja = false } = {}) {
  const est = (conBaja ? baja : registro).leer(rutasDeRegistro(ctx), { hoy });
  if (!est.ok) return { negativa: rechazo("No se pudo leer tu registro", [hueco("registro-ilegible", est.detalle ?? est.motivo)], 500) };
  const v = registro.ver(est);
  // Leer los datos por confirmar cuesta una lectura más: sólo si la página los dibuja, y releída tras cada escritura.
  let porConfirmar;
  Object.defineProperty(v, "huecosEst", { get: () => (porConfirmar ??= actoHuecos.ver(rutasDeHuecos(ctx), { hoy })) });
  // FIC-101: «Campos verificados» (antes en Salud) va junto al resumen de confianza; misma razón: sólo si se dibuja.
  let camposVerificados;
  Object.defineProperty(v, "salud", { get: () => (camposVerificados ??= saludDe(ctx, hoy, ["campos"])) });
  // «Lo que corre solo» is read from launchd (asynchronously) only by the response that draws the registro page: it awaits
  // `v.withAgents()` before `estadoDeRegistro`, so a slow launchd holds that request and no other screen. A response that does
  // not call it, or a window without `ctx.agentes`, draws no block and never asks launchd.
  let agentes = ctx.agentesLeidos;
  let agentsRead = agentes !== undefined || !ctx.agentes;
  Object.defineProperty(v, "agentes", { get: () => agentes });
  // `withAgents(proceed)` runs `proceed(v)` at once when there is nothing to read (a window without launchd access) and after the
  // read otherwise; `readAgents()` is the same for a handler that is already async.
  Object.defineProperty(v, "withAgents", { value: (proceed) => agentsRead ? proceed(v) : bloqueDeAgentes(ctx).then((b) => { agentes = b; agentsRead = true; return proceed(v); }) });
  Object.defineProperty(v, "readAgents", { value: () => v.withAgents((x) => x) });
  // For a response drawn inside the home's write lock: the read of launchd must not be waited on while the lock is held (another
  // window would get a 409 after the write was done). What the write decided stays with the response: its status (`codigo`, which
  // the write log reads) and, for a 409, whom the conflict is attributed to (known only while the lock is held). It answers
  // `{codigo, deferred}`, which `manejar` resolves once the lock is released.
  Object.defineProperty(v, "drawWithAgents", { value: (stateOf, codigo = 200, confirmarAgente = null) => {
    if (agentsRead) return dibujar(stateOf(v), codigo);
    const attribution = codigo === 409 ? atribucionDelConflicto() : null;
    // The household part (cards, unconfirmed data, health) is built NOW, from the home this write left; only the agents block is
    // added after launchd answers, so another write in the meantime cannot make the blocks of one page disagree.
    const estado = stateOf(v);
    return { codigo, deferred: () => v.withAgents((w) => dibujar(w.agentes ? { ...estado, agentes: { ...w.agentes, confirmar: confirmarAgente } } : estado, codigo, [], attribution)) };
  } });
  return { est, v };
}

const filtroDelPaso = (consulta) => (typeof consulta?.tablero === "string" ? consulta.tablero : "");

function verRegistro(_ins, { metodo, consulta, cuerpo, ctx, hoy }) {
  const r = leerRegistro(ctx, hoy);
  if (r.negativa) return r.negativa;
  // PP8: «Completar» lleva al paso de la cuenta, por la tabla cerrada del tablero.
  // La identidad sigue en el POST y estados recibe sólo la clave opaca de PP4.
  if (metodo === "POST" && cuerpo?.campo) {
    const destino = registro.pasoParaCompletar(cuerpo);
    const p = puestaDeRegistro(r.v, { de: vueltaDe(cuerpo)?.de ?? null });
    const cuenta = p.pasos.cuentas.find((c) => c.objeto.entidad === cuerpo.entidad && c.objeto.etiqueta === normalizarEtiqueta(cuerpo.etiqueta ?? ""));
    if (!destino || !cuenta) return rechazo("Vuelve a tu registro", [hueco("peticion-incompleta")], 400);
    if (destino === "estados") return { codigo: 303, tipo: HTML, cuerpo: "", cabeceras: { location: `${RUTAS.estados}?cuenta=${cuenta.clave}&de=${encodeURIComponent(p.filtro)}` } };
    return abrirConfirmar(null, { cuerpo, ctx, hoy });
  }
  // Sin filtro pedido, quien eligió en la Mac abre en SU puerta (recibo 0396); «todo» se pide con `?de=todo`.
  const propia = ctx.persona ? puertaDePersona(ctx.persona.nombre, r.v.participantes) : null;
  return r.v.drawWithAgents((v) => {
    const estado = estadoDeRegistro(v, { tablero: filtroDelPaso(consulta), vuelta: (metodo === "POST" ? vueltaDe(cuerpo) : vueltaDe(consulta, { conPendiente: false })) ?? (propia ? { de: propia, pendiente: null } : null) });
    // Desde el tablero también llegan estados/documentos: una fuente ilegible no prueba su cierre.
    if (metodo === "POST" && estado.puesta.foco) estado.puesta.foco.decidible = estado.puesta.desconocidas.length === 0;
    conTusDatos(estado, { metodo, consulta, ctx });
    // Without accounts, cards or loans the welcome says «empty» only when the household really is.
    // The volume check only measures: it must not run `hogarConDatos`, which copies the ledger to a temporary folder to see whether it is empty.
    if (sinNingunaCosa(estado)) { estado.enUso = comprobandoVolumen({ metodo, consulta, ctx }) || hogarConDatos(ctx.raiz); estado.inicio = leerInicio(ctx.rutas.db); }
    return estado;
  });
}

// The volume check exists only on the local GET: on a phone or in a POST the query measures nothing and changes nothing.
const comprobandoVolumen = ({ metodo, consulta, ctx }) => ctx.via !== "hogar" && metodo === "GET" && consulta?.volumen === "comprobar";

/** «Tus datos» and the disk line, which exist only in the Mac window: it handles their links, and a phone does not understand them. */
function conTusDatos(estado, { metodo, consulta, ctx }) {
  if (ctx.via === "hogar") return estado;
  // The button that deletes an earlier copy is drawn only for who administers (no choice made = the captain) and only when a copy exists.
  const administra = administraEnLaMac(ctx.quien);
  estado.datos = { importacion: leerImportacion(ctx.raiz), volumen: comprobandoVolumen({ metodo, consulta, ctx }) ? comprobarVolumen(ctx.raiz) : null, copias: administra ? copiasQueQuedan(ctx.raiz) : undefined };
  // Whether the Mac encrypts its disk: read only when the window gave the dependency (`ctx.disco`), like launchd above.
  if (ctx.disco) estado.disco = leerDisco(ctx.disco);
  return estado;
}

/**
 * «Tu registro» of a shared book in the Mac window (`rutas/libro.mjs`): exporting, importing and deleting the earlier copy belong to
 * the household, not to its finances, so they stay while the accounts, cards and loans a book does not have are left out.
 */
export const verTusDatos = ({ consulta, ctx }) => dibujar(conTusDatos(base("datos"), { metodo: "GET", consulta, ctx }));

/**
 * EL FORMULARIO → EL PEDIDO del acto. Los datos van como `v.<bandera>`, su papel como
 * `f.<bandera>` y la fecha de cada papel como `fecha.<fuente>`. Dos controles no son un campo de
 * texto: el interés de un préstamo (cobra · no cobra = 0 · no lo sé = no se escribe) y «va primero»
 * (una casilla: desmarcarla sólo dice «no» si hoy iba primero).
 */
export function pedidoDeCuerpo(c) {
  const valores = {};
  const fuentes = {};
  const fechas = {};
  for (const [k, v] of Object.entries(c ?? {})) {
    if (k.startsWith("v.")) valores[k.slice(2)] = v;
    else if (k.startsWith("f.")) fuentes[k.slice(2)] = v;
    else if (k.startsWith("fecha.")) fechas[k.slice(6)] = v;
  }
  if (c.entidad === "prestamo") {
    if (c.interes === "cero") valores.tasa = "0";
    if (c.interes === "nose") delete valores.tasa;
    if (valores.prioritaria == null && c.prioritaria_era === "si") valores.prioritaria = "no";
  }
  return { entidad: c.entidad, modo: c.modo, etiqueta: c.etiqueta ?? "", valores, fuentes, fechas };
}

/**
 * A new card asks its data source once. The pick applies to every typed figure that source can confirm; a
 * per-field pick wins. Nothing is inferred: without a pick no source is written (the act denies each figure
 * without one) and a figure the source cannot confirm (a rate «de memoria») stays without a source.
 * Edits and other entities do not use it: untouched values travel too and must not become confirmed.
 */
const usesSharedSource = (c) => c.modo === "alta" && c.entidad === "tarjeta";
// A shared pick the form cannot offer (such as «contrato», which only the CAT takes) counts as no answer.
const sharedPick = (c) => (usesSharedSource(c) && SHARED_SOURCES.includes(String(c.fuente_comun ?? "").trim()) ? String(c.fuente_comun).trim() : "");
function withSharedSource(request, template, picked) {
  if (!usesSharedSource(request) || !picked) return request;
  const sources = { ...request.fuentes };
  for (const c of template) {
    const typed = String(request.valores[c.bandera] ?? "").trim() !== "";
    if (c.verificable && typed && !sources[c.bandera]?.trim() && (c.fuentes ?? []).includes(picked)) sources[c.bandera] = picked;
  }
  return { ...request, fuentes: sources };
}

/**
 * What was typed, to redraw it as it was (a simulation does not erase it). `fuentes` stays the person's own
 * exceptions; the sources the shared pick resolves to are rebuilt by `withSharedSource`, never stored here.
 */
function tecleadoDe(c) {
  const base = pedidoDeCuerpo({ ...c, interes: null });
  return { ...base, interes: c.interes ?? null, campo: c.campo ?? null, fuente_comun: sharedPick(c) };
}

const SHARED_SOURCE_MISSING = "falta-fuente-comun";

/** La simulación como la dibuja la ficha: el plan, o cada error con su glosa y en su lugar. */
function simulacionDeFicha(plan, { noSharedSource = false } = {}) {
  if (!plan.ok) {
    // New card without the shared pick: figures without a source are said ONCE, at the shared question.
    const missingSource = (cat) => noSharedSource && cat === "fuente-obligatoria";
    const cats = (plan.errores?.length ? plan.errores : [plan.motivo]);
    const hadMissing = cats.some(missingSource) || Object.values(plan.por_campo ?? {}).some((l) => l.some(missingSource));
    const errores = [...cats.filter((c) => !missingSource(c)), ...(hadMissing ? [SHARED_SOURCE_MISSING] : [])].map((cat) => ({ cat, glosa: cat === SHARED_SOURCE_MISSING ? "elige de dónde sacas estos datos en «¿De dónde sacas estos datos?»" : glosaDeRegistro(cat) }));
    const porCampo = Object.fromEntries(Object.entries(plan.por_campo ?? {}).map(([b, l]) => [b, l.filter((c) => !missingSource(c)).map(glosaDeRegistro)]));
    return { ok: false, huecos: [hueco(plan.motivo, plan.detalle ?? null)], errores: errores.map((x) => ({ ...x, glosa: x.glosa.length >= 8 ? x.glosa : `la puerta lo negó: ${x.glosa}` })), por_campo: porCampo };
  }
  return {
    ok: true, token: plan.token, modo: plan.modo, etiqueta: plan.etiqueta,
    detalle: plan.detalle, atestigua: plan.atestigua, marcas: plan.marcas, pierde: plan.pierde, datos: plan.datos ?? [],
    antes: plan.antes, despues: plan.despues, pedido: plan.pedido, huecos: [],
  };
}

/**
 * La FICHA: editar una que existe (sus campos con su origen) o dar de alta una nueva (la plantilla
 * vacía). `marcado` es el dato que el tablero pidió y por el que se abrió; `tecleado`, lo que el
 * capitán escribió antes de simular.
 */
export function estadoDeFicha({ est, v }, { entidad, modo, etiqueta, marcado = null, tecleado = null, simulacion = null, acuse = null, huecos = [], vuelta = null, datoSim = null }) {
  const ficha = modo === "editar" ? v.fichas[entidad]?.find((f) => f.etiqueta === etiqueta) ?? null : null;
  if (modo === "editar" && !ficha) return null;
  const campos = conPide(entidad, etiqueta, ficha ? ficha.campos : v.plantillas[entidad], v.pide.pide);
  const usados = new Set(campos.flatMap((c) => c.fuentes ?? []));
  const faltanDespues = simulacion?.ok ? simulacion.despues.pide.pide.filter((p) => p.entidad === entidad && p.etiqueta === etiqueta).length : null;
  return base("ficha", {
    acuse, huecos, hoy: v.hoy, entidad, modo, etiqueta: ficha ? ficha.etiqueta : etiqueta,
    marcado: campos.some((c) => c.campo === marcado && c.pide) ? marcado : null,
    campos, pendientes: ficha?.pendientes ?? [], conteo: ficha?.conteo ?? null, faltan: ficha ? { antes: ficha.conteo.falta, despues: faltanDespues } : null,
    participantes: v.participantes, papeles: PAPELES_CON_FECHA.filter((p) => usados.has(p)),
    pide_global: v.pide.n, tecleado, simulacion, vuelta, dato_sim: datoSim,
    // Altas PR 5: las bajas que ESTA cosa tiene (o por qué no), juzgadas por el acto `baja`.
    ...(ficha ? { baja: baja.opciones(est, entidad, ficha.etiqueta) } : {}),
  });
}

export const noEsta = (v) => v.drawWithAgents((w) => estadoDeRegistro(w, { huecos: [hueco("ficha-no-esta")] }), 409);

function abrirFicha(_ins, { cuerpo, ctx, hoy }) {
  if (!cuerpo.entidad || !cuerpo.modo || (cuerpo.modo === "editar" && !cuerpo.etiqueta)) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = leerRegistro(ctx, hoy, { conBaja: true });
  if (r.negativa) return r.negativa;
  const e = estadoDeFicha(r, { entidad: cuerpo.entidad, modo: cuerpo.modo, etiqueta: cuerpo.modo === "editar" ? cuerpo.etiqueta : "", marcado: cuerpo.campo ?? null, vuelta: vueltaDe(cuerpo) });
  return e ? dibujar(e) : noEsta(r.v);
}

function simularFicha(_ins, { cuerpo, ctx, hoy }) {
  if (!cuerpo.entidad || !cuerpo.modo) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = leerRegistro(ctx, hoy, { conBaja: true });
  if (r.negativa) return r.negativa;
  const request = withSharedSource(pedidoDeCuerpo(cuerpo), r.v.plantillas[cuerpo.entidad] ?? [], sharedPick(cuerpo));
  const noSharedSource = usesSharedSource(cuerpo) && !sharedPick(cuerpo);
  // Simular refuses an unanswered shared question even when every figure has its own source.
  const hasFigures = (r.v.plantillas[cuerpo.entidad] ?? []).some((c) => c.verificable && String(request.valores[c.bandera] ?? "").trim() !== "");
  // Blocking re-simulates without sources, so the denial is the act's own (a stand-in plan fails the page contract).
  const plan = registro.simular(r.est, noSharedSource && hasFigures ? { ...request, fuentes: {} } : request);
  const etiqueta = cuerpo.modo === "editar" ? cuerpo.etiqueta ?? "" : "";
  const e = estadoDeFicha(r, { entidad: cuerpo.entidad, modo: cuerpo.modo, etiqueta, marcado: cuerpo.campo ?? null, tecleado: tecleadoDe(cuerpo), simulacion: simulacionDeFicha(plan, { noSharedSource }), vuelta: vueltaDe(cuerpo) });
  return e ? dibujar(e, plan.ok ? 200 : codigoDe(plan.motivo)) : noEsta(r.v);
}

/** GUARDAR: re-simula sobre lo que hay HOY, compara el token y escribe por los hijos. */
async function guardarFicha(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  if (!cuerpo.token || !cuerpo.entidad || !cuerpo.modo) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  if (!ctx.rutas.sesiones) return rechazo("No se puede guardar", [hueco("registro-sin-store")], 500);
  const r = leerRegistro(ctx, hoy, { conBaja: true });
  if (r.negativa) return r.negativa;
  // Same resolution as Simular: the token covers the resolved sources, never a second set of hidden fields.
  const pedido = withSharedSource(pedidoDeCuerpo(cuerpo), r.v.plantillas[cuerpo.entidad] ?? [], sharedPick(cuerpo));
  const etiqueta = cuerpo.modo === "editar" ? cuerpo.etiqueta ?? "" : "";
  const plan = registro.simular(r.est, pedido);
  const negar = (motivo, detalle = null, simulacion = null) => {
    const e = estadoDeFicha(r, { entidad: cuerpo.entidad, modo: cuerpo.modo, etiqueta, tecleado: tecleadoDe(cuerpo), simulacion, huecos: simulacion ? [] : [hueco(motivo, detalle)], vuelta: vueltaDe(cuerpo) });
    return e ? dibujar(e, codigoDe(motivo) === 200 ? 409 : codigoDe(motivo)) : noEsta(r.v);
  };
  if (!plan.ok) return negar(plan.motivo, null, simulacionDeFicha(plan));
  const acuse = await registro.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!acuse.ok && !acuse.escrito) return negar(acuse.motivo, (acuse.errores ?? []).join(", ") || null);
  // Escrito (entero, o con alguna marca que no entró): la ficha se relee del disco, ya en «editar».
  const despues = leerRegistro(ctx, hoy, { conBaja: true });
  if (despues.negativa) return despues.negativa;
  // I2: abierta desde la puesta a punto y escrita ENTERA, se vuelve al MISMO pendiente (releído:
  // resuelto o todavía ahí). Una marca que no entró se queda en la ficha, que lo dice.
  const vuelta = vueltaDe(cuerpo);
  if (vuelta && acuse.ok) return despues.v.drawWithAgents((v) => estadoDeRegistro(v, { acuse: textoDeAcuse(plan), vuelta }));
  const e = estadoDeFicha(despues, {
    entidad: plan.entidad, modo: "editar", etiqueta: plan.etiqueta,
    acuse: textoDeAcuse(plan), huecos: acuse.ok ? [] : [hueco(acuse.motivo, (acuse.marcas_no_escritas ?? []).map((m) => m.campo).join(", ") || null)], vuelta,
  });
  return e ? dibujar(e) : noEsta(despues.v);
}

// ── I5 · UN DATO ENTRE DOS FUENTES (recibo 0400) ────────────────────────────────────────────────
//
// Usar el documento, mantener tu respuesta en revisión o pedir que se lea de un documento: el acto
// `acciones/dato.mjs` sobre el MISMO estado de la ficha. Simular no escribe; guardar vuelve a leer,
// vuelve a simular el MISMO pedido y compara el token. La identidad viaja en el CUERPO.

const pedidoDeDato = (c) => ({ entidad: c.entidad, etiqueta: c.etiqueta ?? "", bandera: c.bandera ?? "", acto: c.acto, observacion: c.observacion ?? null });
/** El plan como lo dibuja la ficha (sin rutas). */
const simDeDato = (plan) => plan.ok
  ? { ok: true, acto: plan.acto, bandera: plan.bandera, campo: plan.campo, observacion: plan.observacion, antes: plan.antes, despues: plan.despues, dato: plan.dato, token: plan.token }
  : { ok: false, motivo: plan.motivo };

function simularDato(_ins, { cuerpo, ctx, hoy }) {
  if (!cuerpo.entidad || !cuerpo.etiqueta || !cuerpo.bandera || !cuerpo.acto) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = leerRegistro(ctx, hoy, { conBaja: true });
  if (r.negativa) return r.negativa;
  const plan = actoDato.simular(r.est, pedidoDeDato(cuerpo));
  const e = estadoDeFicha(r, { entidad: cuerpo.entidad, modo: "editar", etiqueta: cuerpo.etiqueta, vuelta: vueltaDe(cuerpo),
    datoSim: plan.ok ? simDeDato(plan) : null, huecos: plan.ok ? [] : [hueco(plan.motivo)] });
  return e ? dibujar(e, plan.ok ? 200 : 409) : noEsta(r.v);
}

async function guardarDato(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  if (!cuerpo.token || !cuerpo.entidad || !cuerpo.etiqueta || !cuerpo.bandera || !cuerpo.acto) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  if (!ctx.rutas.sesiones) return rechazo("No se puede guardar", [hueco("registro-sin-store")], 500);
  const r = leerRegistro(ctx, hoy, { conBaja: true });
  if (r.negativa) return r.negativa;
  const plan = actoDato.simular(r.est, pedidoDeDato(cuerpo));
  const negar = (motivo) => {
    const e = estadoDeFicha(r, { entidad: cuerpo.entidad, modo: "editar", etiqueta: cuerpo.etiqueta, vuelta: vueltaDe(cuerpo), huecos: [hueco(motivo)] });
    return e ? dibujar(e, 409) : noEsta(r.v);
  };
  if (!plan.ok) return negar(plan.motivo);
  const acuse = await actoDato.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!acuse.ok) return negar(acuse.motivo);
  const despues = leerRegistro(ctx, hoy, { conBaja: true });
  if (despues.negativa) return despues.negativa;
  const texto = textoDeAcuseDeDato(plan);
  const vuelta = vueltaDe(cuerpo);
  if (vuelta) return despues.v.drawWithAgents((v) => estadoDeRegistro(v, { acuse: texto, vuelta }));
  const e = estadoDeFicha(despues, { entidad: plan.entidad, modo: "editar", etiqueta: plan.etiqueta, acuse: texto, vuelta });
  return e ? dibujar(e) : noEsta(despues.v);
}

// ── PP7 · EL PASO «CONFIRMAR» DE UNA CUENTA (recibo 0418) ────────────────────────────────────────
//
// Las tarjetas de una pregunta del paso «confirmar» (PP3) de UNA cuenta. ESCRIBEN por los actos de
// siempre: «Sí, es ese» y «Cambió» por el acto `registro` (el MISMO pedido que la ficha: un valor y
// su fuente — «Sí» re-declara con `declarado` y JAMÁS fabrica un ✓) y la diferencia lado a lado por
// el acto `dato` (`usar-documento` · `mantener-respuesta`, C05/C06). Simular no escribe; guardar
// vuelve a leer TODO, re-simula lo MISMO y compara el token. La identidad (qué cuenta) viaja en el
// CUERPO y se re-deriva del modelo de PP3: una cuenta que ya no está es 409, no una puerta falsa.

/** La cuenta del paso, re-derivada del modelo de PP3 (sin filtro de persona: el paso ya es de UNA). */
function leerPasoConfirmar(ctx, hoy, cuerpo) {
  if (!cuerpo?.entidad || !cuerpo?.etiqueta) return { negativa: rechazo("Faltan datos", [hueco("peticion-incompleta")], 400) };
  const r = leerRegistro(ctx, hoy);
  if (r.negativa) return r;
  const p = puestaDeRegistro(r.v, { de: null });
  const clave = normalizarEtiqueta(cuerpo.etiqueta);
  const cuenta = p.pasos.cuentas.find((c) => c.objeto.entidad === cuerpo.entidad && c.objeto.etiqueta === clave) ?? null;
  const ficha = (r.v.fichas[cuerpo.entidad] ?? []).find((f) => normalizarEtiqueta(f.etiqueta) === clave) ?? null;
  if (!cuenta || !ficha) return { negativa: rechazo("Vuelve a tu registro", [hueco("ficha-no-esta")], 409) };
  return { r, cuenta, ficha };
}

function estadoDeConfirmar(l, { de = null, acuse = null, huecos = [], simulacion = null, dato_sim = null } = {}) {
  const { r, cuenta, ficha } = l;
  const paso = cuenta.pasos.find((s) => s.paso === "confirmar") ?? null;
  const tarjetas = tarjetasDeConfirmar(paso, ficha.campos);
  const corte = Number(ficha.campos.find((c) => c.bandera === "corte")?.valor ?? NaN);
  return base("confirmar", {
    acuse, huecos, hoy: r.v.hoy, entidad: cuenta.objeto.entidad, etiqueta: cuenta.etiqueta, de,
    pasos: cuenta.pasos.map((s) => s.paso), al_dia: cuenta.estado === "al-dia", n: tarjetas.filter((t) => !t.espera_papel).length,
    esperan: tarjetas.filter((t) => t.espera_papel).length,
    tarjetas,
    // D1 (recibo 0423): «¿cuánto debes hoy?», en toda tarjeta y préstamo (también al día).
    deuda_hoy: tarjetaDeDeudaHoy(cuenta.objeto.entidad, ficha.campos, tarjetas, { corte: Number.isInteger(corte) ? corte : null, hoy: r.v.hoy }),
    campos: conPide(cuenta.objeto.entidad, ficha.etiqueta, ficha.campos, r.v.pide.pide),
    simulacion, dato_sim,
  });
}

function abrirConfirmar(_ins, { cuerpo, ctx, hoy }) {
  const l = leerPasoConfirmar(ctx, hoy, cuerpo);
  if (l.negativa) return l.negativa;
  return dibujar(estadoDeConfirmar(l, { de: vueltaDe(cuerpo)?.de ?? null }));
}

/** La respuesta de una tarjeta «valor»/«vacia»: «si» (re-declarar) o «cambio» (valor nuevo + fuente). */
const respuestaDe = (c) => (RESPUESTAS_DE_CONFIRMACION.includes(c?.respuesta) ? c.respuesta : null);

function simularConfirmar(_ins, { cuerpo, ctx, hoy }) {
  const respuesta = respuestaDe(cuerpo);
  if (!cuerpo.bandera || !respuesta) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const l = leerPasoConfirmar(ctx, hoy, cuerpo);
  if (l.negativa) return l.negativa;
  const plan = registro.simular(l.r.est, pedidoDeCuerpo({ ...cuerpo, modo: "editar" }));
  const simulacion = { ...simulacionDeFicha(plan), respuesta, bandera: cuerpo.bandera };
  return dibujar(estadoDeConfirmar(l, { de: vueltaDe(cuerpo)?.de ?? null, simulacion }), plan.ok ? 200 : codigoDe(plan.motivo));
}

async function guardarConfirmar(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  const respuesta = respuestaDe(cuerpo);
  if (!cuerpo.token || !cuerpo.bandera || !respuesta) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  if (!ctx.rutas.sesiones) return rechazo("No se puede guardar", [hueco("registro-sin-store")], 500);
  const l = leerPasoConfirmar(ctx, hoy, cuerpo);
  if (l.negativa) return l.negativa;
  const de = vueltaDe(cuerpo)?.de ?? null;
  const plan = registro.simular(l.r.est, pedidoDeCuerpo({ ...cuerpo, modo: "editar" }));
  if (!plan.ok) return dibujar(estadoDeConfirmar(l, { de, simulacion: { ...simulacionDeFicha(plan), respuesta, bandera: cuerpo.bandera } }), codigoDe(plan.motivo));
  const acuse = await registro.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!acuse.ok && !acuse.escrito) return dibujar(estadoDeConfirmar(l, { de, huecos: [hueco(acuse.motivo, (acuse.errores ?? []).join(", ") || null)] }), codigoDe(acuse.motivo) === 200 ? 409 : codigoDe(acuse.motivo));
  // Escrito: el paso se relee del disco (la tarjeta contestada sale de la lista — o se dice por qué no).
  const despues = leerPasoConfirmar(ctx, hoy, cuerpo);
  if (despues.negativa) return despues.negativa;
  // P5: el acuse nombra el papel que confirmaría lo contestado (el de su tarjeta, ya en su grupo).
  const papel = estadoDeConfirmar(despues).tarjetas.find((t) => t.bandera === cuerpo.bandera)?.papel ?? null;
  return dibujar(estadoDeConfirmar(despues, { de, acuse: textoDeAcuseConfirmar(plan, { respuesta, bandera: cuerpo.bandera, papel }),
    huecos: acuse.ok ? [] : [hueco(acuse.motivo, (acuse.marcas_no_escritas ?? []).map((m) => m.campo).join(", ") || null)] }));
}

function simularConfirmarDato(_ins, { cuerpo, ctx, hoy }) {
  if (!cuerpo.entidad || !cuerpo.etiqueta || !cuerpo.bandera || !cuerpo.acto) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const l = leerPasoConfirmar(ctx, hoy, cuerpo);
  if (l.negativa) return l.negativa;
  const plan = actoDato.simular(l.r.est, pedidoDeDato(cuerpo));
  return dibujar(estadoDeConfirmar(l, { de: vueltaDe(cuerpo)?.de ?? null,
    dato_sim: plan.ok ? simDeDato(plan) : null, huecos: plan.ok ? [] : [hueco(plan.motivo)] }), plan.ok ? 200 : 409);
}

async function guardarConfirmarDato(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  if (!cuerpo.token || !cuerpo.entidad || !cuerpo.etiqueta || !cuerpo.bandera || !cuerpo.acto) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  if (!ctx.rutas.sesiones) return rechazo("No se puede guardar", [hueco("registro-sin-store")], 500);
  const l = leerPasoConfirmar(ctx, hoy, cuerpo);
  if (l.negativa) return l.negativa;
  const de = vueltaDe(cuerpo)?.de ?? null;
  const plan = actoDato.simular(l.r.est, pedidoDeDato(cuerpo));
  if (!plan.ok) return dibujar(estadoDeConfirmar(l, { de, huecos: [hueco(plan.motivo)] }), 409);
  const acuse = await actoDato.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!acuse.ok) return dibujar(estadoDeConfirmar(l, { de, huecos: [hueco(acuse.motivo)] }), 409);
  const despues = leerPasoConfirmar(ctx, hoy, cuerpo);
  if (despues.negativa) return despues.negativa;
  return dibujar(estadoDeConfirmar(despues, { de, acuse: textoDeAcuseDeDato(plan) }));
}

// ── REGISTRAR UN REFINANCIAMIENTO (recibo 0402) ──────────────────────────────────────────────────
//
// El MISMO acto que la terminal llamaría (`acciones/refinanciar.mjs`): el alta del préstamo por la
// puerta de la ficha y una marca de «ya lo pagué» por traspaso por cada tarjeta. Simular no escribe;
// guardar vuelve a leer TODO, vuelve a simular lo MISMO y compara el token. Deshacer igual.

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_REGISTRO = Object.freeze({
  [`GET ${RUTAS.registro}`]: verRegistro,
  [`POST ${RUTAS.registro}`]: verRegistro,
  [`POST ${RUTAS.registroFicha}`]: abrirFicha,
  [`POST ${RUTAS.registroSimular}`]: simularFicha,
  [`POST ${RUTAS.registroGuardar}`]: guardarFicha,
  [`POST ${RUTAS.registroDatoSimular}`]: simularDato,
  [`POST ${RUTAS.registroDatoGuardar}`]: guardarDato,
  [`POST ${RUTAS.registroConfirmar}`]: abrirConfirmar,
  [`POST ${RUTAS.registroConfirmarSimular}`]: simularConfirmar,
  [`POST ${RUTAS.registroConfirmarGuardar}`]: guardarConfirmar,
  [`POST ${RUTAS.registroConfirmarDatoSimular}`]: simularConfirmarDato,
  [`POST ${RUTAS.registroConfirmarDatoGuardar}`]: guardarConfirmarDato,
});
