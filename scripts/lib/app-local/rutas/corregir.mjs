import { mesLargo } from "../../fecha-palabras.mjs";
import { RUTAS } from "../contrato.mjs";
import { GLOSAS_DE_ACCION } from "../../acciones/comun.mjs";
import { corregir as actoCorregir, CAUSAS_DE_CORRECCION, COMPONENTES_DE_ASERCION, correccionDeFormulario } from "../../acciones/corregir.mjs";
import { recorte as actoRecorte, entradaDeLectura, BASES_DE_LECTURA } from "../../acciones/recorte.mjs";
import { revision as actoRevision } from "../../acciones/revision.mjs";
import { registro } from "../../acciones/registro.mjs";
import { GLOSAS_DEL_DESPACHO, base, codigoDe, dibujar, hueco, rechazo } from "./comun.mjs";

function estadoCorregir({ filtros = {}, documento = null, correcciones = [], revision = null, otras = [], esperas = null, ref = null, modo = null, simulacion = null, auto = null, csv = null, sinCuadrar = null, marcados = null, acuse = null, huecos = [] } = {}) {
  return base("corregir", {
    filtros, documento, correcciones, revision, otras, esperas, ref, modo, simulacion, auto, csv, sinCuadrar, marcados, acuse, huecos,
    causas: [...CAUSAS_DE_CORRECCION], componentes: [...COMPONENTES_DE_ASERCION],
  });
}

function identidadDeCorreccion(x = {}) {
  return {
    institucion: String(x.institucion ?? "").trim(), periodo: String(x.periodo ?? "").trim(),
    base: String(x.base ?? "produccion").trim(), sha: x.sha ? String(x.sha) : null,
  };
}

/** La `rev` que la pantalla dibujó: un entero ≥ 0 (0 = «no había revisión»), o `null` si no vino. */
const revDelCuerpo = (cuerpo) => (/^\d{1,9}$/.test(String(cuerpo.rev ?? "")) ? Number(cuerpo.rev) : null);

/** La MISMA lectura que el detalle y el recorte (`entradaDeLectura`): las `ref` coinciden por construcción. */
const entradaManual = (d, ctx) => entradaDeLectura(
  { archivo: d.archivo, institucion: d.carpeta, periodo: d.periodo, perfil: d.perfil, ocr: d.ocr },
  { base: d.base, db: ctx.rutas.db },
);

function normalizarDetalle(d) {
  const fila = (f) => ({
    ref: f.ref, pagina: f.pagina, y0: f.y0, y1: f.y1 ?? null, fecha: f.fecha ?? null,
    descripcion: f.descripcion ?? "", monto_centavos: Number.isInteger(f.monto_centavos) ? f.monto_centavos : null,
    perdida: f.perdida === true,
  });
  return {
    ...d, filas: (d.filas ?? []).map(fila), perdidas: (d.perdidas ?? []).map(fila),
    omitidas: Array.isArray(d.omitidas) ? d.omitidas : [], acusadas: Array.isArray(d.acusadas) ? d.acusadas : [],
    implicaciones: Array.isArray(d.implicaciones) ? d.implicaciones : [],
  };
}

/** plan-item → sha → detalle de ESA lectura (y su geometría en la caché, para los `<img>`). */
async function leerDocumentoCorregible(identidad, ctx, ejecutar) {
  if (!identidad.institucion || !/^\d{4}-(0[1-9]|1[0-2])$/.test(identidad.periodo) || !BASES_DE_LECTURA.includes(identidad.base)) {
    return { ok: false, motivo: "peticion-incompleta" };
  }
  const r = await actoRecorte.detalleDelPlan({
    institucion: identidad.institucion, periodo: identidad.periodo, raiz: ctx.raiz ?? null, db: ctx.rutas.db,
    base: identidad.base, sha: identidad.sha,
  }, { ejecutar, cacheDir: ctx.rutas.geometria });
  if (!r.ok) return { ok: false, motivo: r.motivo, detalle: r.detalle ?? null };
  const doc = r.documento;
  return { ok: true, documento: {
    institucion: identidad.institucion, periodo: doc.periodo, base: r.base,
    sha: doc.sha, archivo: doc.archivo, carpeta: doc.institucion, perfil: doc.perfil, ocr: doc.ocr,
    // La versión de la lectura (I3): la revisión se ata a ella; otra firma = otras `ref`.
    lectura: actoRevision.lecturaDe({ carpeta: doc.institucion, ocr: doc.ocr }),
    // Las filas de una página sin PASO DE RENGLÓN (§9): su recorte es la página entera, y se DICE.
    sin_paso: r.geometria.filter((g) => g.paso == null).map((g) => g.ref),
    detalle: normalizarDetalle(r.detalle),
  } };
}

const esperasDe = (ctx) => actoRevision.esperas(ctx);
const revisionDelDocumento = (ctx, documento) => actoRevision.deDocumento(ctx, documento);

function negativaDeCorreccion(identidad, motivo, detalle = null, codigo = codigoDe(motivo), ctx = null) {
  const clase = GLOSAS_DE_ACCION[motivo] || GLOSAS_DEL_DESPACHO[motivo] ? motivo : "ingesta-rechazo";
  return dibujar(estadoCorregir({ filtros: identidad, esperas: ctx ? esperasDe(ctx) : null, huecos: [hueco(clase, detalle ?? (clase !== motivo ? motivo : null))] }), codigo === 200 ? 400 : codigo);
}

async function conDocumento(cuerpo, ctx, ejecutar) {
  const identidad = identidadDeCorreccion(cuerpo);
  // Todo formulario de P2 lleva la huella del documento que dibujó: sin ella, una `ref` no nombra nada.
  if (!identidad.sha) return { negativa: negativaDeCorreccion(identidad, "fila-sin-huella", null, 400) };
  const r = await leerDocumentoCorregible(identidad, ctx, ejecutar);
  if (!r.ok) return { negativa: negativaDeCorreccion(identidad, r.motivo, r.detalle, codigoDe(r.motivo), ctx) };
  const rv = revisionDelDocumento(ctx, r.documento);
  if (!rv.ok) return { negativa: negativaDeCorreccion(identidad, rv.motivo, null, 409) };
  return { identidad, documento: r.documento, revision: rv, correcciones: rv.correcciones };
}

/** Lo que cualquier estado de un documento abierto lleva: su revisión vista y las de otro archivo. */
const delDocumento = (r, extra = {}) => ({
  filtros: r.identidad, documento: r.documento, correcciones: r.correcciones,
  revision: r.revision.vista, otras: r.revision.otras, ...extra,
});

const refsDe = (documento) => new Set([...documento.detalle.filas, ...documento.detalle.perdidas].map((f) => f.ref));

/** Una escritura de revisión que no pasó: se dibuja el documento con lo que HAY ahora (la otra pestaña, si fue eso). */
async function revisionNegada(r, motivo, ctx, extra = {}) {
  const rv = revisionDelDocumento(ctx, r.documento);
  const actual = rv.ok ? { ...r, revision: rv, correcciones: rv.correcciones } : r;
  return dibujar(estadoCorregir(delDocumento(actual, { ...extra, huecos: [hueco(motivo)] })), codigoDe(motivo) === 200 ? 409 : codigoDe(motivo));
}

/**
 * Lo que la pantalla dibuja de la simulación: el acuse LEAK-SAFE del hijo (aserción, cuadre, los dos
 * lados), también cuando el conjunto todavía no cierra —es lo que dice «falta un renglón» o «una
 * dirección»—. Sólo un plan que cierra lleva token, y sólo con token hay botón de escribir.
 */
function simulacionManualVista(plan) {
  if (plan.ok) return { ok: true, token: plan.token, acuse: plan.acuse };
  const a = plan.dato;
  const diagnostico = a && typeof a.asercion_posible === "boolean"
    ? { asercion_posible: a.asercion_posible, cuadre_exacto: a.cuadre_exacto === true, composicion_cierra: a.composicion_cierra === true, lados: a.lados ?? null }
    : null;
  return { ok: false, huecos: [hueco("ingesta-rechazo", plan.motivo)], ...(diagnostico ? { diagnostico } : {}) };
}

/** Qué dijo el juez de la ingesta, en el vocabulario cerrado de la revisión. */
const intentoDe = (plan) => (plan.ok ? "cierra" : plan.dato && typeof plan.dato.asercion_posible === "boolean" ? "no-cierra" : "sin-probar");

/**
 * GET: sin filtros, la lista «En espera»; con filtros, el mes. Una revisión VIGENTE con correcciones
 * se vuelve a probar contra el libro de hoy (el hijo es dry-run: GET no escribe) y sólo esa prueba
 * fresca puede ofrecer guardar.
 */
async function verCorregir(_ins, { consulta, ctx, ejecutar }) {
  const identidad = identidadDeCorreccion(consulta);
  if (!identidad.institucion && !identidad.periodo) {
    const esperas = esperasDe(ctx);
    return dibujar(estadoCorregir({ filtros: identidad, esperas, marcados: actoCorregir.marcados(ctx.rutas.db), huecos: esperas ? [] : [hueco("revisiones-ilegibles")] }));
  }
  const r = await leerDocumentoCorregible(identidad, ctx, ejecutar);
  if (!r.ok) return negativaDeCorreccion(identidad, r.motivo, r.detalle, codigoDe(r.motivo), ctx);
  const rv = revisionDelDocumento(ctx, r.documento);
  if (!rv.ok) return negativaDeCorreccion(identidad, rv.motivo, null, 409);
  const abierto = { identidad, documento: r.documento, revision: rv, correcciones: rv.correcciones };
  const simulacion = rv.correcciones.length
    ? simulacionManualVista(await actoCorregir.simular(entradaManual(r.documento, ctx), rv.correcciones, ejecutar)) : null;
  return dibujar(estadoCorregir(delDocumento(abierto, { simulacion })));
}

/** Tocar el renglón: la `ref` sale del botón y TIENE que estar en el detalle de esta lectura. */
async function elegirFilaCorregir(_ins, { cuerpo, ctx, ejecutar }) {
  const r = await conDocumento(cuerpo, ctx, ejecutar);
  if (r.negativa) return r.negativa;
  if (!refsDe(r.documento).has(cuerpo.ref)) return negativaDeCorreccion(r.identidad, "fila-no-esta", null, 409);
  return dibujar(estadoCorregir(delDocumento(r, { ref: cuerpo.ref })));
}

/**
 * Tocar la causa (un botón por cada una de las cinco). `fila-ausente` no lleva `ref` —el renglón
 * NO está en el detalle—; las otras cuatro corrigen un renglón leído y lo exigen.
 */
async function elegirCausaCorregir(_ins, { cuerpo, ctx, ejecutar }) {
  const r = await conDocumento(cuerpo, ctx, ejecutar);
  if (r.negativa) return r.negativa;
  if (!CAUSAS_DE_CORRECCION.includes(cuerpo.modo)) return negativaDeCorreccion(r.identidad, "peticion-incompleta", null, 400);
  const conRef = cuerpo.modo !== "fila-ausente";
  if (conRef && !refsDe(r.documento).has(cuerpo.ref)) return negativaDeCorreccion(r.identidad, "fila-no-esta", null, 409);
  return dibujar(estadoCorregir(delDocumento(r, {
    ref: conRef ? cuerpo.ref : (refsDe(r.documento).has(cuerpo.ref) ? cuerpo.ref : null), modo: cuerpo.modo,
  })));
}

/** Agregar una corrección: el conjunto se prueba y se GUARDA en la revisión (rev vista = rev guardada). */
async function simularCorreccion(_ins, { cuerpo, ctx, ejecutar }) {
  const r = await conDocumento(cuerpo, ctx, ejecutar);
  if (r.negativa) return r.negativa;
  const revVista = revDelCuerpo(cuerpo);
  if (revVista === null) return negativaDeCorreccion(r.identidad, "peticion-incompleta", null, 400);
  if (r.revision.vista && !r.revision.vista.vigente) return revisionNegada(r, "revision-de-otra-lectura", ctx);
  const c = correccionDeFormulario(cuerpo);
  if (!c.ok || actoRevision.errorDeCorreccion(c.correccion)) return negativaDeCorreccion(r.identidad, "peticion-incompleta", c.motivo ?? null, 400);
  if (c.correccion.ref != null && !refsDe(r.documento).has(c.correccion.ref)) return negativaDeCorreccion(r.identidad, "fila-no-esta", null, 409);
  const correcciones = [...r.correcciones, c.correccion];
  const plan = await actoCorregir.simular(entradaManual(r.documento, ctx), correcciones, ejecutar);
  const w = actoRevision.guardar(ctx, r.documento, { revVista, estado: "en-revision", intento: intentoDe(plan), correcciones });
  if (!w.ok) return revisionNegada(r, w.motivo, ctx);
  const rv = revisionDelDocumento(ctx, r.documento);
  return dibujar(estadoCorregir(delDocumento({ ...r, revision: rv, correcciones }, { simulacion: simulacionManualVista(plan) })));
}

/** «Dejar en espera y seguir»: la revisión queda `pausada` con su avance; no prueba ni escribe el libro. */
async function pausarCorreccion(_ins, { cuerpo, ctx, ejecutar }) {
  const r = await conDocumento(cuerpo, ctx, ejecutar);
  if (r.negativa) return r.negativa;
  const revVista = revDelCuerpo(cuerpo);
  if (revVista === null) return negativaDeCorreccion(r.identidad, "peticion-incompleta", null, 400);
  if (r.revision.vista && !r.revision.vista.vigente) return revisionNegada(r, "revision-de-otra-lectura", ctx);
  const previa = r.revision.guardada;
  const w = actoRevision.guardar(ctx, r.documento, {
    revVista, estado: "pausada", intento: previa?.intento ?? "sin-probar", correcciones: r.correcciones,
    libro: previa?.libro ?? null, acto: "corregir.pausar",
  });
  if (!w.ok) return revisionNegada(r, w.motivo, ctx);
  return dibujar(estadoCorregir({
    filtros: {}, esperas: esperasDe(ctx),
    acuse: `Quedó en espera: ${mesLargo(r.documento.periodo)} con ${r.correcciones.length} corrección(es). No se incorporó nada y el mes sigue contando como faltante.`,
  }));
}

/**
 * Descartar la revisión de un documento: sólo por su sha y la `rev` vista, SIN leer el documento
 * (el PDF pudo cambiar o el mes ya entró por otro camino: también se descarta). No toca el libro.
 */
async function descartarCorreccion(_ins, { cuerpo, ctx, ejecutar }) {
  const sha = String(cuerpo.sha ?? "");
  const revVista = revDelCuerpo(cuerpo);
  const identidad = identidadDeCorreccion(cuerpo);
  if (!/^[0-9a-f]{64}$/.test(sha) || revVista === null) return negativaDeCorreccion(identidad, "peticion-incompleta", null, 400, ctx);
  const w = actoRevision.descartar(ctx, { sha, revVista });
  if (!w.ok) return negativaDeCorreccion(identidad, w.motivo, null, codigoDe(w.motivo) === 200 ? 409 : codigoDe(w.motivo), ctx);
  const acuse = "Revisión descartada: sus correcciones se borraron. El libro no cambió.";
  if (identidad.institucion && identidad.periodo) {
    const r = await leerDocumentoCorregible({ ...identidad, sha: null }, ctx, ejecutar);
    if (r.ok) {
      const rv = revisionDelDocumento(ctx, r.documento);
      if (rv.ok) return dibujar(estadoCorregir(delDocumento({ identidad, documento: r.documento, revision: rv, correcciones: rv.correcciones }, { acuse })));
    }
  }
  return dibujar(estadoCorregir({ filtros: {}, esperas: esperasDe(ctx), acuse }));
}

/** Cierra la revisión de un documento que ya entró al libro (si la hay). Devuelve una nota si no pudo. */
function cerrarRevision(ctx, sha) {
  const w = actoRevision.cerrar(ctx, sha);
  return w.ok ? "" : ` La revisión de este documento no se pudo cerrar (${w.motivo}): descártala desde «En espera».`;
}

async function guardarCorreccion(_ins, { cuerpo, ctx, ejecutar }) {
  const r = await conDocumento(cuerpo, ctx, ejecutar);
  if (r.negativa) return r.negativa;
  const revVista = revDelCuerpo(cuerpo);
  if (!cuerpo.token || revVista === null) return negativaDeCorreccion(r.identidad, "peticion-incompleta", null, 400);
  // Lo que se guarda es la revisión que la pantalla dibujó: otra pestaña la cambió ⇒ nada se escribe.
  if (!r.revision.vista || r.revision.vista.rev !== revVista) return revisionNegada(r, "revision-cambio", ctx);
  if (!r.revision.vista.vigente) return revisionNegada(r, "revision-de-otra-lectura", ctx);
  if (!r.correcciones.length) return negativaDeCorreccion(r.identidad, "peticion-incompleta", null, 400);
  const plan = await actoCorregir.simular(entradaManual(r.documento, ctx), r.correcciones, ejecutar);
  if (!plan.ok) return dibujar(estadoCorregir(delDocumento(r, { simulacion: simulacionManualVista(plan) })), 409);
  const acuse = await actoCorregir.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!acuse.ok) {
    // El rechazo del JUEZ es resultado del intento: la revisión sigue, con lo que dijo. Un token
    // caducado no es un intento (nada se probó contra el libro): la revisión no cambia.
    if (!["simulacion-caducada", "plan-invalido", "escritura-en-curso"].includes(acuse.motivo)) {
      actoRevision.guardar(ctx, r.documento, { revVista, estado: "en-revision", intento: "rechazo-al-escribir", correcciones: r.correcciones });
    }
    const rv = revisionDelDocumento(ctx, r.documento);
    return dibujar(estadoCorregir(delDocumento(rv.ok ? { ...r, revision: rv, correcciones: rv.correcciones } : r, {
      huecos: [hueco(GLOSAS_DE_ACCION[acuse.motivo] ? acuse.motivo : "ingesta-rechazo", GLOSAS_DE_ACCION[acuse.motivo] ? null : acuse.motivo)],
    })), codigoDe(acuse.motivo) === 200 ? 409 : codigoDe(acuse.motivo));
  }
  const res = acuse.acuse?.resultado ?? {};
  const nota = cerrarRevision(ctx, r.documento.sha);
  // El mes ya entró: el plan no vuelve a ofrecer su PDF, así que el acuse no lleva recortes que no cargarían.
  return dibujar(estadoCorregir({
    filtros: r.identidad, correcciones: [], esperas: esperasDe(ctx),
    acuse: `✓ Ingesta, aserción y aprendizaje escritos en un solo acto · ${res.correcciones ?? r.correcciones.length} corrección(es) · ${res.aprendizaje ?? 0} registro(s) de aprendizaje · verificación automática: NO [correccion-manual].${nota}`,
  }));
}

async function simularAutoCorregir(_ins, { cuerpo, ctx, ejecutar }) {
  const r = await conDocumento(cuerpo, ctx, ejecutar);
  if (r.negativa) return r.negativa;
  const plan = await actoCorregir.simularAuto(entradaManual(r.documento, ctx), ejecutar);
  const auto = plan.ok ? { ok: true, token: plan.token } : { ok: false, huecos: [hueco("ingesta-rechazo", plan.motivo)] };
  return dibujar(estadoCorregir(delDocumento(r, { auto })));
}

async function guardarAutoCorregir(_ins, { cuerpo, ctx, ejecutar }) {
  const r = await conDocumento(cuerpo, ctx, ejecutar);
  if (r.negativa) return r.negativa;
  if (!cuerpo.token) return negativaDeCorreccion(r.identidad, "peticion-incompleta", null, 400);
  const plan = await actoCorregir.simularAuto(entradaManual(r.documento, ctx), ejecutar);
  if (!plan.ok) return dibujar(estadoCorregir(delDocumento(r, { auto: { ok: false, huecos: [hueco("ingesta-rechazo", plan.motivo)] } })), 409);
  const acuse = await actoCorregir.aplicarAuto(plan, { token: cuerpo.token }, ejecutar);
  if (!acuse.ok) return dibujar(estadoCorregir(delDocumento(r, { huecos: [hueco(GLOSAS_DE_ACCION[acuse.motivo] ? acuse.motivo : "ingesta-rechazo", GLOSAS_DE_ACCION[acuse.motivo] ? null : acuse.motivo)] })), codigoDe(acuse.motivo) === 200 ? 409 : codigoDe(acuse.motivo));
  const nota = cerrarRevision(ctx, r.documento.sha);
  return dibujar(estadoCorregir({ filtros: r.identidad, esperas: esperasDe(ctx), acuse: `✓ El intento automático cerró exacto y el mes entró por ingesta-pdf.${nota}` }));
}

/** Un CSV pegado, sin su texto en la respuesta si no cierra: sólo el motivo cerrado que dio el juez. */
const csvDelCuerpo = (cuerpo) => (typeof cuerpo.csv === "string" ? cuerpo.csv : "");

async function simularCsvCorregir(_ins, { cuerpo, ctx, ejecutar }) {
  const r = await conDocumento(cuerpo, ctx, ejecutar);
  if (r.negativa) return r.negativa;
  const csv = csvDelCuerpo(cuerpo);
  const plan = await actoCorregir.simularCsv(entradaManual(r.documento, ctx), { csv }, ejecutar);
  const vista = plan.ok ? { ok: true, token: plan.token, csv }
    : { ok: false, huecos: [hueco(GLOSAS_DE_ACCION[plan.motivo] ? plan.motivo : "ingesta-rechazo", plan.rechazo ?? (GLOSAS_DE_ACCION[plan.motivo] ? null : plan.motivo))] };
  return dibujar(estadoCorregir(delDocumento(r, { csv: vista })));
}

async function guardarCsvCorregir(_ins, { cuerpo, ctx, ejecutar }) {
  const r = await conDocumento(cuerpo, ctx, ejecutar);
  if (r.negativa) return r.negativa;
  if (!cuerpo.token) return negativaDeCorreccion(r.identidad, "peticion-incompleta", null, 400);
  const csv = csvDelCuerpo(cuerpo);
  const plan = await actoCorregir.simularCsv(entradaManual(r.documento, ctx), { csv }, ejecutar);
  const acuse = plan.ok ? await actoCorregir.aplicarCsv(plan, { token: cuerpo.token, csv }, ejecutar) : plan;
  if (!acuse.ok) {
    const clase = GLOSAS_DE_ACCION[acuse.motivo] ? acuse.motivo : "ingesta-rechazo";
    return dibujar(estadoCorregir(delDocumento(r, { huecos: [hueco(clase, acuse.rechazo ?? (clase !== acuse.motivo ? acuse.motivo : null))] })), codigoDe(acuse.motivo) === 200 ? 409 : codigoDe(acuse.motivo));
  }
  const nota = cerrarRevision(ctx, r.documento.sha);
  return dibujar(estadoCorregir({ filtros: r.identidad, esperas: esperasDe(ctx), acuse: `✓ El CSV del banco corrigió los importes distintos, el mes cuadró exacto y entró por ingesta-pdf. Quedó marcado en la huella de correcciones.${nota}` }));
}

/** FINC-322 — cargarlo sin cuadrar: primero se ve la diferencia exacta, después se decide con un motivo. */
const motivoDelCuerpo = (cuerpo) => (typeof cuerpo.motivo === "string" ? cuerpo.motivo : "");

async function simularSinCuadrarCorregir(_ins, { cuerpo, ctx, ejecutar }) {
  const r = await conDocumento(cuerpo, ctx, ejecutar);
  if (r.negativa) return r.negativa;
  const motivo = motivoDelCuerpo(cuerpo);
  const csv = csvDelCuerpo(cuerpo);
  const plan = await actoCorregir.simularSinCuadrar(entradaManual(r.documento, ctx), { motivo, csv }, ejecutar);
  const vista = plan.ok ? { ok: true, token: plan.token, diferencia: plan.diferencia, motivo: plan.motivo, csv }
    : { ok: false, huecos: [hueco(GLOSAS_DE_ACCION[plan.motivo] ? plan.motivo : "ingesta-rechazo", plan.rechazo ?? (GLOSAS_DE_ACCION[plan.motivo] ? null : plan.motivo))] };
  return dibujar(estadoCorregir(delDocumento(r, { sinCuadrar: vista })));
}

async function guardarSinCuadrarCorregir(_ins, { cuerpo, ctx, ejecutar }) {
  const r = await conDocumento(cuerpo, ctx, ejecutar);
  if (r.negativa) return r.negativa;
  if (!cuerpo.token) return negativaDeCorreccion(r.identidad, "peticion-incompleta", null, 400);
  const csv = csvDelCuerpo(cuerpo);
  const plan = await actoCorregir.simularSinCuadrar(entradaManual(r.documento, ctx), { motivo: motivoDelCuerpo(cuerpo), csv }, ejecutar);
  const acuse = plan.ok ? await actoCorregir.aplicarSinCuadrar(plan, { token: cuerpo.token, csv }, ejecutar) : plan;
  if (!acuse.ok) {
    const clase = GLOSAS_DE_ACCION[acuse.motivo] ? acuse.motivo : "ingesta-rechazo";
    return dibujar(estadoCorregir(delDocumento(r, { huecos: [hueco(clase, acuse.rechazo ?? (clase !== acuse.motivo ? acuse.motivo : null))] })), codigoDe(acuse.motivo) === 200 ? 409 : codigoDe(acuse.motivo));
  }
  const nota = cerrarRevision(ctx, r.documento.sha);
  return dibujar(estadoCorregir({ filtros: r.identidad, esperas: esperasDe(ctx), acuse: `✓ El mes entró marcado «sin cuadrar, por tu decisión»: no cuadra con sus totales y no afirma ningún saldo. Se puede retirar cuando quieras.${nota}` }));
}

/**
 * `/recorte`: la ÚNICA respuesta de la app que no es HTML (§6.5). Un sha que no es el del documento
 * del plan es 409 y CERO bytes (ni una página de error que alguien pudiera tomar por el documento);
 * lo demás es su negativa nombrada (400 una petición que nombra algo fuera del plan).
 */
async function servirRecorte(_ins, { consulta, ctx, ejecutar }) {
  const r = await actoRecorte.recortar(consulta, { ejecutar, cacheDir: ctx.rutas.geometria, raiz: ctx.raiz ?? null, db: ctx.rutas.db });
  if (r.ok) return { codigo: 200, tipo: "image/png", cuerpo: r.png, cabeceras: { "x-recorte-banda": r.banda } };
  if (r.motivo === "documento-cambio") return { codigo: 409, tipo: "image/png", cuerpo: Buffer.alloc(0), cabeceras: { "x-recorte-motivo": "documento-cambio" } };
  return rechazo("No hay recorte para esa petición", [hueco(GLOSAS_DE_ACCION[r.motivo] || GLOSAS_DEL_DESPACHO[r.motivo] ? r.motivo : "recorte-fallido")], codigoDe(r.motivo) === 200 ? 400 : codigoDe(r.motivo));
}

// ── P4 «BANDEJA Y CARGA» (PR 6; la pantalla clara del recibo 0429) ─────────────────────────────
//
// Dos actos de clase B y ningún juez de este lado: `acciones/ordenar` corre `ordenar-estados --json`
// (qué PDF va a qué carpeta) y `acciones/cargar` corre el plan y una `ingesta-pdf` por documento (quién
// entra). Acá sólo se transporta el pedido (emisor, mes y vía, de un BOTÓN; el día de corte, tecleado)
// y se relee todo después de cada acto. La página es UN renglón por estado de cuenta con UN estado
// (`filasDeCarga`, en el acto). «Cargar todo» lleva su token desde la página misma (un solo clic) y
// la carga sigue en SEGUNDO PLANO, de a uno y el OCR después: la respuesta es un 303 a la página, que
// se vuelve a pedir sola mientras carga. El candado de escritura se toma ANTES de re-simular y se
// SUELTA cuando termina la última ingesta, no cuando termina la petición.

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_CORREGIR = Object.freeze({
  [`GET ${RUTAS.corregir}`]: verCorregir,
  [`POST ${RUTAS.corregirElegir}`]: elegirFilaCorregir,
  [`POST ${RUTAS.corregirCausa}`]: elegirCausaCorregir,
  [`POST ${RUTAS.corregirSimular}`]: simularCorreccion,
  [`POST ${RUTAS.corregirPausar}`]: pausarCorreccion,
  [`POST ${RUTAS.corregirDescartar}`]: descartarCorreccion,
  [`POST ${RUTAS.corregirGuardar}`]: guardarCorreccion,
  [`POST ${RUTAS.corregirAutoSimular}`]: simularAutoCorregir,
  [`POST ${RUTAS.corregirAutoGuardar}`]: guardarAutoCorregir,
  [`POST ${RUTAS.corregirCsvSimular}`]: simularCsvCorregir,
  [`POST ${RUTAS.corregirCsvGuardar}`]: guardarCsvCorregir,
  [`POST ${RUTAS.corregirSinCuadrarSimular}`]: simularSinCuadrarCorregir,
  [`POST ${RUTAS.corregirSinCuadrarGuardar}`]: guardarSinCuadrarCorregir,
  [`GET ${RUTAS.recorte}`]: servirRecorte,
});
