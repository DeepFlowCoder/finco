// documentos — el REGISTRO de documentos que no son estados de cuenta, en su mitad PURA
// (SPEC-finanzas§documentos-1/-2; PR 3 de §documentos-PR).
//
// Pólizas y contratos entran por un carril HERMANO de los estados: el capitán los tira en
// `data/documentos/_bandeja/`, `scripts/documentos.mjs ordenar` PROPONE su tipo por el vocabulario
// público del papel y los mueve a la carpeta de su sujeto, y la tabla `documento` (migración 0041)
// guarda una fila por archivo con su huella. Acá vive todo lo que se puede DECIDIR sin tocar el
// disco: el vocabulario cerrado de tipos, qué tipo propone un texto, qué sujeto nombra una carpeta,
// qué documento quedó sin leer y cuál venció. El armado impuro (caminar el árbol, hashear, medir la
// capa de texto, abrir el libro) vive UNA vez en `documentos-disco.mjs`.
//
// LEAK-SAFE: nada de lo que este módulo devuelve lleva un nombre de archivo salvo el campo `archivo`
// de una fila, que el CLI sólo escribe por `/dev/tty`. Un nombre de aseguradora puede llevar el
// número de póliza; por eso vive en `data/` y no sale de la terminal. Ninguna función de acá
// devuelve una línea del documento: `proponerTipo` recibe el texto y devuelve un TIPO.

import { normalizar } from "./clasificar-estado.mjs";
import { etiquetasEquivalentes } from "./identidad-entidad.mjs";
import { vigenciaDeSeguro } from "./seguros.mjs";

/** El vocabulario CERRADO de tipos (`§documentos-1`, D-J (b)). Es el MISMO CHECK de la 0041. */
export const TIPOS_DOCUMENTO = [
  "poliza-vida", "poliza-gmm", "poliza-auto", "poliza-hogar", "poliza-otro",
  "contrato-credito", "contrato-renta", "contrato-tarjeta",
  "recibo-nomina", "carta-oferta",
];

/** Qué entidad del modelo respalda cada tipo. */
export const ENTIDAD_DE_TIPO = {
  "poliza-vida": "seguro", "poliza-gmm": "seguro", "poliza-auto": "seguro",
  "poliza-hogar": "seguro", "poliza-otro": "seguro",
  "contrato-credito": "prestamo",
  "contrato-renta": "gasto_fijo",
  "contrato-tarjeta": "tarjeta",
  "recibo-nomina": "ingreso", "carta-oferta": "ingreso",
};

/**
 * La carpeta de cada entidad bajo `data/documentos/` (`§documentos-2`). La carpeta ES el vínculo:
 * `seguros/<etiqueta>/`, `prestamos/<etiqueta>/`, `renta/<etiqueta-del-gasto>/`,
 * `tarjetas/<carpeta-de-estados>/`, `nomina/<etiqueta-del-ingreso>/`.
 */
export const CARPETA_DE_ENTIDAD = {
  seguro: "seguros",
  prestamo: "prestamos",
  gasto_fijo: "renta",
  tarjeta: "tarjetas",
  ingreso: "nomina",
};

export const BANDEJA = "_bandeja";

/** Los tipos que en v1 sólo se REGISTRAN: su lectura es otro acto (D-J (b)). No cuentan «sin leer». */
export const TIPOS_SOLO_REGISTRO = new Set(["recibo-nomina", "carta-oferta"]);

/**
 * EL VOCABULARIO PÚBLICO de cada tipo. Cada tipo es una lista de GRUPOS y TODOS los grupos tienen
 * que aparecer (cualquiera de sus alternativas): una póliza de vida dice «póliza» Y nombra el ramo.
 * Son rótulos que imprime la carátula de cualquier aseguradora o banco (CUSF 4.1.18, carátula
 * CONDUSEF), no datos de nadie, y se comparan normalizados (sin acentos, minúsculas).
 *
 * `poliza-otro` NO tiene vocabulario A PROPÓSITO: «es una póliza y no reconozco el ramo» no es una
 * certeza, y lo que no clasifica con certeza se queda en la bandeja. Entra por `registrar`, desde la
 * carpeta que el capitán eligió, donde el tipo lo elige él de la lista cerrada.
 */
export const VOCABULARIO = {
  "poliza-vida": [["poliza"], ["seguro de vida", "vida individual", "vida grupo"]],
  "poliza-gmm": [["poliza"], ["gastos medicos mayores", "gastos medicos menores", "gastos medicos"]],
  "poliza-auto": [["poliza"], ["seguro de automovil", "seguro de auto", "automoviles residentes", "vehiculo asegurado"]],
  "poliza-hogar": [["poliza"], ["casa habitacion", "seguro de hogar"]],
  "contrato-credito": [["caratula de credito", "contrato de credito", "credito personal", "credito de nomina", "credito automotriz", "credito hipotecario", "prestamo personal"], ["cat"]],
  "contrato-renta": [["contrato de arrendamiento"], ["arrendador", "arrendatario"]],
  "contrato-tarjeta": [["tarjeta de credito"], ["contrato"], ["cat"]],
  "recibo-nomina": [["recibo de nomina", "comprobante de nomina"], ["percepciones"]],
  "carta-oferta": [["carta oferta", "oferta laboral", "oferta de empleo"]],
};

// «cat» suelto es una palabra de tres letras: se exige como PALABRA (no dentro de «catálogo»).
const palabra = (t, alt) => new RegExp(`(^|[^a-z0-9])${alt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(t);

/**
 * ¿Qué tipo propone el vocabulario de este texto? Se lee el texto de TODAS las páginas (la carátula
 * no siempre nombra el ramo en la primera).
 *
 * Devuelve `{ok:true, tipo}` sólo si EXACTAMENTE un tipo casa todos sus grupos. `sin-texto` (PDF de
 * imagen o vacío), `sin-vocabulario` (ninguno) y `dos-tipos` (con `candidatos`) son `ok:false`: dos
 * tipos o ninguno ⇒ el documento no se mueve (`§documentos-2`). Jamás devuelve un fragmento.
 */
export function proponerTipo(texto) {
  const t = normalizar(texto);
  if (!t) return { ok: false, motivo: "sin-texto" };
  const casan = Object.entries(VOCABULARIO)
    .filter(([, grupos]) => grupos.every((alts) => alts.some((a) => palabra(t, normalizar(a)))))
    .map(([tipo]) => tipo);
  if (casan.length === 0) return { ok: false, motivo: "sin-vocabulario" };
  if (casan.length > 1) return { ok: false, motivo: "dos-tipos", candidatos: casan.sort() };
  return { ok: true, tipo: casan[0] };
}

/** Los tipos que puede tener un documento de esta entidad (la lista cerrada para elegir). */
export function tiposDeEntidad(entidad) {
  return TIPOS_DOCUMENTO.filter((t) => ENTIDAD_DE_TIPO[t] === entidad);
}

/** Las etiquetas del modelo de una entidad (el `modelo` lo arma `documentos-disco`). */
const etiquetasDe = (modelo, entidad) => (modelo?.[entidad] ?? []).map((f) => f.etiqueta);

/**
 * La CARPETA (relativa a `data/documentos/`) del sujeto `entidad|etiqueta`.
 *
 * Para una tarjeta NO es su etiqueta: es su carpeta de estados (`tarjeta.institucion`, la fuente
 * autoritativa), así el contrato vive bajo el MISMO nombre que sus estados. Una tarjeta sin
 * institución no tiene dónde ir y se dice (`tarjeta-sin-carpeta`); jamás se inventa un nombre.
 */
export function carpetaDeSujeto(entidad, etiqueta, modelo) {
  const base = CARPETA_DE_ENTIDAD[entidad];
  if (!base) return { ok: false, motivo: "entidad-sin-carpeta" };
  const fila = (modelo?.[entidad] ?? []).find((f) => etiquetasEquivalentes(f.etiqueta, etiqueta));
  if (!fila) return { ok: false, motivo: "sujeto-inexistente" };
  if (entidad === "tarjeta") {
    const inst = String(fila.institucion ?? "").trim();
    if (!inst) return { ok: false, motivo: "tarjeta-sin-carpeta" };
    return { ok: true, carpeta: `${base}/${inst}` };
  }
  return { ok: true, carpeta: `${base}/${fila.etiqueta}` };
}

/**
 * EL SUJETO QUE NOMBRA UNA CARPETA — la inversa de `carpetaDeSujeto`. `dir` es el directorio del
 * archivo relativo a `data/documentos/`, con `/`.
 *
 * Fail-closed: una carpeta que no es de ninguna entidad (`fuera-del-arbol`), un archivo suelto en
 * la carpeta de la entidad (`sin-carpeta-de-sujeto`) o una carpeta que no nombra a nadie del
 * modelo (`sujeto-inexistente`) no se atan a nadie. Dos sujetos para una carpeta (`sujeto-ambiguo`)
 * tampoco: la carpeta es el vínculo, y un vínculo con dos extremos no vincula.
 */
export function sujetoDeCarpeta(dir, modelo) {
  const partes = String(dir ?? "").split("/").filter(Boolean);
  const entidad = Object.keys(CARPETA_DE_ENTIDAD).find((e) => CARPETA_DE_ENTIDAD[e] === partes[0]);
  if (!entidad) return { ok: false, motivo: "fuera-del-arbol" };
  const resto = partes.slice(1).join("/");
  if (!resto) return { ok: false, motivo: "sin-carpeta-de-sujeto", entidad };
  const filas = modelo?.[entidad] ?? [];
  const casan = entidad === "tarjeta"
    ? filas.filter((f) => String(f.institucion ?? "").trim() === resto)
    : filas.filter((f) => etiquetasEquivalentes(f.etiqueta, resto));
  if (casan.length === 0) return { ok: false, motivo: "sujeto-inexistente", entidad };
  if (casan.length > 1) return { ok: false, motivo: "sujeto-ambiguo", entidad };
  return { ok: true, entidad, etiqueta: casan[0].etiqueta };
}

/**
 * ¿Esta nota de marca CITA el documento de esta huella? La nota de una marca nacida de un documento
 * lleva su sha256 entero (la plantilla la escribe la LECTURA, PR 4); acá se reconoce por la huella
 * completa, que es lo único que no puede casar por accidente. Lo usan dos jueces: «sin leer» (ninguna
 * marca lo cita) y el RETIRO (las marcas que lo citan se borran con él).
 */
export function citaDocumento(nota, sha) {
  const s = String(sha ?? "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(s)) return false;
  return typeof nota === "string" && nota.toLowerCase().includes(s);
}

/** Un documento está LEÍDO si al menos una marca de verificación lo cita. */
export function documentoLeido(doc, verificaciones = []) {
  return verificaciones.some((v) => citaDocumento(v.nota, doc.origen_sha256));
}

/** Los documentos que piden LECTURA y ninguna marca cita todavía (los de sólo registro no cuentan). */
export function documentosSinLeer(documentos = [], verificaciones = [], evidencias = []) {
  // I5: leer un contrato deja OBSERVACIONES con su huella aunque su dato quede en diferencia (sin ✓).
  const leidos = new Set(evidencias.map((x) => String(x).toLowerCase()));
  return [...documentos]
    .sort((x, y) => x.id - y.id)
    .filter((d) => !TIPOS_SOLO_REGISTRO.has(d.tipo) && !documentoLeido(d, verificaciones) && !leidos.has(String(d.origen_sha256).toLowerCase()));
}

/**
 * EL PLAN, PURO: qué hay en el árbol y en el registro, y qué falta hacer con cada cosa.
 *
 * @param p.archivos       [{dir, sha, legible, paginas, propuesta}] — cada PDF bajo `data/documentos/`
 *                         (`dir` relativo, `propuesta` = `proponerTipo` de su texto). Sin nombre.
 * @param p.documentos     filas de `documento`.
 * @param p.retirados      filas de `documento_retirado`.
 * @param p.verificaciones filas de `verificacion` (para «sin leer»).
 * @param p.modelo         {entidad: filas} (para atar una carpeta a su sujeto).
 */
export function planDeDocumentos({ archivos = [], documentos = [], retirados = [], verificaciones = [], modelo = {} } = {}) {
  const registradosPorSha = new Map(documentos.map((d) => [d.origen_sha256, d]));
  const retiradosSha = new Set(retirados.map((r) => r.origen_sha256));
  const enDisco = new Set(archivos.map((a) => a.sha));
  const bandeja = [];
  const sinRegistrar = [];
  let fueraDelArbol = 0;
  let retiradosEnDisco = 0;
  let duplicadosEnDisco = 0;
  const vistos = new Set();
  for (const a of archivos) {
    // La bandeja se lista ENTERA (un duplicado ahí lo dice `ordenar`); fuera de ella, dos archivos
    // con la misma huella son uno solo, contado aparte.
    if (a.dir === BANDEJA) {
      bandeja.push({ ...a, yaRegistrado: registradosPorSha.has(a.sha) });
      continue;
    }
    if (vistos.has(a.sha)) { duplicadosEnDisco++; continue; }
    vistos.add(a.sha);
    if (registradosPorSha.has(a.sha)) continue;
    if (retiradosSha.has(a.sha)) { retiradosEnDisco++; continue; }
    const sujeto = sujetoDeCarpeta(a.dir, modelo);
    if (!sujeto.ok && sujeto.motivo === "fuera-del-arbol") { fueraDelArbol++; continue; }
    sinRegistrar.push({ ...a, sujeto });
  }
  const registrados = [...documentos]
    .sort((x, y) => x.id - y.id)
    .map((d) => ({
      ...d,
      enDisco: enDisco.has(d.origen_sha256),
      soloRegistro: TIPOS_SOLO_REGISTRO.has(d.tipo),
      leido: documentoLeido(d, verificaciones),
    }));
  return {
    bandeja,
    sinRegistrar,
    registrados,
    sinLeer: documentosSinLeer(documentos, verificaciones),
    sinArchivo: registrados.filter((d) => !d.enDisco).length,
    fueraDelArbol,
    retiradosEnDisco,
    duplicadosEnDisco,
  };
}

/**
 * LO QUE VENCIÓ, POR SUJETO. «Pólizas y contratos cuya vigencia pasó sin documento nuevo»: de cada
 * sujeto manda el documento de vigencia MÁS LEJANA (uno nuevo reemplaza al viejo), y el juez de la
 * fecha es `vigenciaDeSeguro` (el MISMO de la entidad `seguro`: vencido · por-vencer ≤ 30 d ·
 * vigente). Un sujeto sin ninguna vigencia leída es `sin-vigencia`: no se sabe, y no se dice «vigente».
 * Los tipos de sólo registro (nómina) no tienen vigencia y no entran.
 */
export function vencimientosDeDocumentos(documentos = [], hoy) {
  const porSujeto = new Map();
  for (const d of documentos) {
    if (TIPOS_SOLO_REGISTRO.has(d.tipo)) continue;
    const clave = `${d.sujeto_entidad}|${d.sujeto_etiqueta}`;
    const g = porSujeto.get(clave) ?? { entidad: d.sujeto_entidad, etiqueta: d.sujeto_etiqueta, tipos: new Set(), hasta: null, documentos: 0 };
    g.tipos.add(d.tipo);
    g.documentos++;
    if (d.vigencia_hasta && (!g.hasta || d.vigencia_hasta > g.hasta)) g.hasta = d.vigencia_hasta;
    porSujeto.set(clave, g);
  }
  return [...porSujeto.values()]
    .map((g) => {
      const v = vigenciaDeSeguro({ vigencia_hasta: g.hasta }, hoy);
      return { entidad: g.entidad, etiqueta: g.etiqueta, tipos: [...g.tipos].sort(), documentos: g.documentos, hasta: g.hasta, estado: v.estado, dias: v.dias };
    })
    .sort((a, b) => `${a.entidad}|${a.etiqueta}`.localeCompare(`${b.entidad}|${b.etiqueta}`));
}

/**
 * LOS CONTEOS que leen el checklist y el self-audit: los MISMOS objetos del plan, contados. Sólo
 * números; ni un nombre, ni una etiqueta.
 */
export function resumenDeDocumentos(plan, vencimientos = []) {
  const polizas = vencimientos.filter((v) => v.entidad === "seguro");
  return {
    bandeja: plan.bandeja.length,
    sinRegistrar: plan.sinRegistrar.length,
    registrados: plan.registrados.length,
    sinLeer: plan.sinLeer.length,
    sinArchivo: plan.sinArchivo,
    polizasVencidas: polizas.filter((v) => v.estado === "vencido").length,
    polizasPorVencer: polizas.filter((v) => v.estado === "por-vencer").length,
    polizasSinVigencia: polizas.filter((v) => v.estado === "sin-vigencia").length,
  };
}

/** La invocación corta del atajo: toda línea pegable cabe en 40 columnas (`LIMITE_COLUMNAS`). */
export const INVOCACION_DOCUMENTOS = "sh ops/documentos.sh";

const textoDeMotivo = {
  "sin-texto": "sin capa de texto (PDF de imagen)",
  "sin-vocabulario": "su vocabulario no nombra un tipo",
  "dos-tipos": "nombra dos tipos",
  "fuera-del-arbol": "carpeta que no es de ninguna entidad",
  "sin-carpeta-de-sujeto": "suelto en la carpeta de la entidad",
  "sujeto-inexistente": "su carpeta no nombra a nadie del modelo",
  "sujeto-ambiguo": "su carpeta nombra a dos del modelo",
};
export const motivoLegible = (m) => textoDeMotivo[m] ?? m;

/**
 * Las líneas del PLAN para stdout. Leak-safe por construcción: conteos, tipos, sujetos
 * (`entidad|etiqueta`), legibilidad y motivos. El nombre de cada archivo NO pasa por acá: lo escribe
 * el CLI por `/dev/tty`, y el número que lo acompaña acá es su ORDINAL en la bandeja de hoy (no es
 * una identidad; la de un registrado es su `#id`, que no se renumera).
 */
export function lineasPlanDocumentos(plan) {
  const L = [];
  L.push("documentos — el registro (esto no escribe)");
  L.push("");
  L.push(`bandeja: ${plan.bandeja.length} sin ordenar`);
  plan.bandeja.forEach((b, i) => {
    const p = b.propuesta;
    const que = b.yaRegistrado ? "ya registrado (duplicado: se queda)"
      : p?.ok ? `propone ${p.tipo}`
      : `se queda: ${motivoLegible(p?.motivo)}${p?.candidatos ? ` (${p.candidatos.join(", ")})` : ""}`;
    L.push(`  ${i + 1}. ${b.legible} · ${que}`);
  });
  if (plan.bandeja.length) L.push(`  ${INVOCACION_DOCUMENTOS} ordenar`);
  L.push("");
  L.push(`en su carpeta, sin registrar: ${plan.sinRegistrar.length}`);
  plan.sinRegistrar.forEach((s, i) => {
    const que = s.sujeto.ok ? `${s.sujeto.entidad}|${s.sujeto.etiqueta}` : `se queda: ${motivoLegible(s.sujeto.motivo)}`;
    L.push(`  ${i + 1}. ${s.legible} · ${que}`);
  });
  if (plan.sinRegistrar.some((s) => s.sujeto.ok)) L.push(`  ${INVOCACION_DOCUMENTOS} registrar`);
  L.push("");
  L.push(`registrados: ${plan.registrados.length} · sin leer: ${plan.sinLeer.length}`);
  for (const d of plan.registrados) {
    const lectura = d.soloRegistro ? "sólo registro" : d.leido ? "leído" : "sin leer";
    L.push(`  #${d.id} ${d.tipo} · ${d.sujeto_entidad}|${d.sujeto_etiqueta}`);
    L.push(`     ${d.legible} · ${lectura}${d.enDisco ? "" : " · SIN ARCHIVO EN DISCO"}`);
  }
  if (plan.sinLeer.length) L.push(`  leer uno: ${INVOCACION_DOCUMENTOS} leer <#>`);
  if (plan.registrados.length) L.push(`  retirar uno: ${INVOCACION_DOCUMENTOS} retirar <#>`);
  if (plan.retiradosEnDisco) L.push(`  ${plan.retiradosEnDisco} retirado(s) siguen en disco (no se re-registran solos)`);
  if (plan.duplicadosEnDisco) L.push(`  ${plan.duplicadosEnDisco} archivo(s) repetido(s) en disco (misma huella)`);
  if (plan.fueraDelArbol) L.push(`  ${plan.fueraDelArbol} archivo(s) fuera del árbol (${Object.values(CARPETA_DE_ENTIDAD).join("·")})`);
  L.push("");
  L.push(`vigencias: ${INVOCACION_DOCUMENTOS} vencidos`);
  return L;
}

/** Las líneas PEGABLES que emite el plan: sobre éstas manda el techo de 40 columnas. */
export function comandosDePlanDocumentos(plan) {
  const c = [];
  if (plan.bandeja.length) c.push(`${INVOCACION_DOCUMENTOS} ordenar`);
  if (plan.sinRegistrar.some((s) => s.sujeto.ok)) c.push(`${INVOCACION_DOCUMENTOS} registrar`);
  if (plan.sinLeer.length) c.push(`${INVOCACION_DOCUMENTOS} leer <#>`);
  if (plan.registrados.length) c.push(`${INVOCACION_DOCUMENTOS} retirar <#>`);
  c.push(`${INVOCACION_DOCUMENTOS} vencidos`);
  return c;
}
