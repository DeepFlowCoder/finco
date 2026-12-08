// rellenar-alcance — el RELLENO del término de alcance pie↔resumen (migración 0030) para las
// aserciones que se persistieron ANTES de que existiera. La mitad PURA del orquestador
// `verificar.mjs rellenar-alcance`: qué aserciones se releen, contra qué archivo, por qué carril,
// y cómo se lee el veredicto de cada relectura. El I/O (caminar el disco, correr `ingesta-pdf`)
// vive en el CLI.
//
// POR QUÉ UN ORQUESTADOR Y NO UNA LECTURA PROPIA. El término sale de los totales que el documento
// imprime, y leerlos bien exige la MISMA selección de lectura que la ingesta (dpi, regiones,
// segmentación, capa de trazos, rayas, refuerzos, la adopción de C3). Esa selección vive escrita
// UNA vez, en `ingesta-pdf.mjs`; una segunda copia acá sería la que un día relee distinto y llena
// un término con otra lectura. Por eso cada documento se relee con `ingesta-pdf --rellenar-alcance`,
// que comprueba que la lectura de hoy REPRODUCE la aserción guardada antes de calcular nada.
//
// LEAK-SAFE: instituciones, periodos, rutas (en la terminal del capitán) y códigos en kebab. Ni
// un monto: el término se calcula y se escribe en el proceso hijo, y no sale de él.

/**
 * Los perfiles cuyo extractor DECLARA un bloque de resumen (la clave `resumen` en `extraerTotales`):
 * bbva §D1 y hsbc §H1. LISTA CERRADA con test (`rellenar-alcance.test.mjs` la cruza contra las
 * fixtures de cada perfil y exige que un perfil nuevo se clasifique). Es sólo un FILTRO de costo:
 * quien decide si hay término es `alcanceDePieYResumen` en el hijo, que mira la clave. Una lista
 * corta deja meses en NULL (E1/E2 como siempre, ruidoso); una larga relee de más y el hijo lo
 * rechaza nombrado (`sin-bloque-de-resumen`). Ninguna de las dos escribe un término equivocado.
 */
export const PERFILES_CON_BLOQUE_DE_RESUMEN = new Set(["bbva", "hsbc"]);

/** Los veredictos del hijo que NO son un fracaso: lo hizo, lo haría, o ya estaba hecho. */
export const VEREDICTOS_POSITIVOS = new Set(["rellenado", "rellenaria", "ya-relleno"]);

/**
 * Qué se relee. SÓLO las aserciones de documento, de un perfil con bloque de resumen y con el
 * término en NULL; cada una contra el archivo en disco CON SU MISMA HUELLA (la identidad del
 * documento es su sha, no su nombre ni su carpeta). El carril sale de la capa de texto medida,
 * la misma regla del plan de carga: un PDF de imagen se relee por OCR, uno con texto jamás.
 *
 * @param {object} p
 * @param {Array} p.aserciones  filas de `leerAserciones`
 * @param {Array} p.archivos  `insumosDeCobertura().archivos` ({ruta, sha, legible})
 * @param {(institucion:string)=>string|null} p.perfilDe  el perfil que resuelve la institución
 * @param {string|null} [p.institucion]  sólo esta institución (opcional)
 * @param {string|null} [p.periodo]  sólo este periodo (opcional)
 * @returns {{candidatos:Array, yaLlevan:Array, sinDocumento:Array, noAplica:number, fueraDelFiltro:number}}
 */
export function planDeRelleno({ aserciones, archivos, perfilDe, institucion = null, periodo = null }) {
  const porSha = new Map();
  for (const f of archivos) if (!porSha.has(f.sha)) porSha.set(f.sha, f);
  const candidatos = [], yaLlevan = [], sinDocumento = [];
  let noAplica = 0, fueraDelFiltro = 0;
  for (const a of aserciones) {
    // El filtro existe para el mes que entró con una lectura distinta de la de producción (un
    // `dpi` explícito): ese mes se relee SOLO, con esa lectura, y los demás no se tocan.
    if ((institucion && a.institucion !== institucion) || (periodo && a.periodo !== periodo)) { fueraDelFiltro++; continue; }
    if (a.fuente !== "documento" || !PERFILES_CON_BLOQUE_DE_RESUMEN.has(perfilDe(a.institucion))) { noAplica++; continue; }
    const mes = { institucion: a.institucion, periodo: a.periodo };
    if (Number.isFinite(a.alcance_pie_resumen_centavos)) { yaLlevan.push(mes); continue; }
    const f = porSha.get(a.origen_sha256);
    if (!f) { sinDocumento.push({ ...mes, motivo: "documento-no-encontrado" }); continue; }
    // Sin medir la capa de texto no se sabe por qué carril leer, y adivinarlo es pedirle OCR a un
    // PDF con texto (la lectura aproximada en vez de la exacta) o al revés. Se niega nombrado.
    if (f.legible !== "texto" && f.legible !== "imagen") { sinDocumento.push({ ...mes, motivo: "legibilidad-no-medida" }); continue; }
    candidatos.push({ ...mes, ruta: f.ruta, ocr: f.legible === "imagen" });
  }
  return { candidatos, yaLlevan, sinDocumento, noAplica, fueraDelFiltro };
}

/**
 * El veredicto de UNA relectura, leído de la salida del hijo. Su línea propia es
 * `ingesta-pdf: ALCANCE — [codigo] …`; si el hijo se cayó antes (la extracción, un gate de la
 * ingesta) lo que hay es su `RECHAZADO — [codigo]` o `ABORTA — [codigo]`, y eso también es un
 * veredicto: el documento no se reprodujo. Un token entre corchetes por línea, y es el motivo.
 * La transición de E1/E2 viaja tal cual (estados, jamás montos).
 *
 * @returns {{codigo:string, positivo:boolean, transicion:string|null}}
 */
export function veredictoDeRelectura(salida, status) {
  const texto = String(salida || "");
  const propio = /ALCANCE — \[([a-z0-9-]+)\]/.exec(texto);
  const ajeno = /(?:RECHAZADO|ABORTA) — \[([a-z0-9-]+)\]/.exec(texto);
  const codigo = propio?.[1] ?? ajeno?.[1] ?? `sin-veredicto-exit-${status ?? "?"}`;
  const transicion = /^\s+(E1: .+ → .+)$/m.exec(texto)?.[1] ?? null;
  return { codigo, positivo: !!propio && VEREDICTOS_POSITIVOS.has(codigo) && status === 0, transicion };
}
