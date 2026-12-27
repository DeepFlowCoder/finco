// @ts-check
// ingesta-pdf/lectura — reading the statement's pages: text layer or OCR, with the resolution, engine,
// layers and readings its profile declares, and what the reading announces about itself.

import { extraerTotales } from "../pdf-estado.mjs";
import { extraerPaginas, LANG_OCR, MOTORES, MOTOR_DEFAULT } from "../extraer-paginas.mjs";
import { resumenConfianza } from "../ocr-tsv.mjs";
import { reforzarLecturaPorPie } from "../ocr-pie.mjs";
import { resolverPerfil, dpiOcrDeArtefacto, refuerzoPieOcrDeArtefacto, lecturaOcrDeArtefacto, sinTrazosDeArtefacto, rayasDeArtefacto, psmOcrDeArtefacto, refuerzoDetalleOcrDeArtefacto } from "../perfil-de-artefacto.mjs";

export function leerPaginas(args) {
  // --- Gate del extractor: fail-closed, nunca degradar en silencio ---
  // La extracción vive en lib/extraer-paginas.mjs, la MISMA puerta que usa `señalar`. Si
  // cada CLI tuviera la suya, la regla aprendida en uno podría no resolver en el otro —
  // leerían el mismo archivo distinto, y nada avisaría.
  let paginas;
  // SPEC-F2§B11 — la RESOLUCIÓN del OCR sale del perfil del artefacto cuando ese perfil la
  // declara (`dpiOcr`), porque es un hecho medido de esa familia de documentos, no una
  // preferencia. `--dpi` explícito gana; un perfil que no la declara se queda con el default de
  // `extraerPaginas`. Se consulta por la ÚNICA resolución de perfil del sistema — no una copia.
  const dpiDelPerfil = args.ocr ? dpiOcrDeArtefacto({ institucion: args.institucion, override: args.perfil }) : null;
  // --base-refuerzo (§5.1 del informe de meses pendientes, 2026-10-04) — el carril manual puede
  // ARRANCAR desde la lectura del REFUERZO del detalle en vez de la de producción. MEDIDO en
  // santander-crédito: la lectura de producción (tesseract 450) es la que más importes infla en esa
  // familia, y corregir sobre ella le cuesta al capitán un orden de magnitud más de filas que sobre
  // la del refuerzo (Vision 600). La CONFIGURACIÓN sale del PERFIL (`refuerzoDetalleOcr`), por la
  // MISMA resolución que usa el refuerzo automático, y por eso CHOCA con --motor/--dpi: dos fuentes
  // del mismo hecho pueden discrepar, y la que discrepa abre el carril con una lectura que nadie
  // midió. Sólo en el carril MANUAL: fuera de él el refuerzo automático ya intenta esa lectura.
  let baseRefuerzo = null;
  if (args["base-refuerzo"]) {
    const negar = (codigo, msg, exit = 2) => {
      console.error(`ingesta-pdf: RECHAZADO — [${codigo}] ${msg} NADA se escribió.`);
      process.exit(exit);
    };
    baseRefuerzo = refuerzoDetalleOcrDeArtefacto({ institucion: args.institucion, override: args.perfil });
    if (!baseRefuerzo) negar("perfil-sin-refuerzo", `el perfil de '${args.institucion}' no declara un refuerzo del detalle (\`refuerzoDetalleOcr\`): no hay lectura de refuerzo desde la cual arrancar.`, 1);
    if (!args.ocr) negar("base-refuerzo-sin-ocr", "la lectura del refuerzo es una lectura OCR: agrega --ocr.");
    if (!args.manual) negar("base-refuerzo-sin-manual", "--base-refuerzo es la base del carril MANUAL: agrega --manual (sin él, el refuerzo automático ya intenta esa lectura).");
    if (args.motor != null || args.dpi != null) negar("base-refuerzo-con-motor-o-dpi", "el motor y el dpi de la base salen del PERFIL; --motor/--dpi serían una segunda fuente del mismo hecho.");
  }
  // ⚠ `?? undefined` y no `dpi` a secas: un refuerzo sin dpi declarado significa "el default del
  // rasterizador" (recibo 0215), NO el `dpiOcr` del perfil ni `null` (que hace abortar a pdftoppm).
  const dpiEfectivo = baseRefuerzo ? (baseRefuerzo.dpi ?? undefined) : (Number(args.dpi) || dpiDelPerfil || undefined);
  // SPEC-F2§H1 — y por el mismo camino, CUÁNTAS LECTURAS pide esta familia de documentos. Un
  // perfil que no lo declara sigue haciendo una sola: leer dos veces no compra nada donde una
  // alcanza, y cuesta el doble de tesseract.
  const lecturaDelPerfil = args.ocr ? lecturaOcrDeArtefacto({ institucion: args.institucion, override: args.perfil }) : null;
  // EL MOTOR QUE LEE EL RÁSTER. Default `tesseract`; `vision` es el framework de macOS detrás de
  // la MISMA puerta. Cambiar de motor cambia QUÉ SE LEYÓ, jamás QUIÉN JUZGA: perfil, aserción,
  // CUADRE, dedup y congelado corren idénticos (un saldo leído por Vision confirma bajo las
  // mismas condiciones que uno leído por tesseract: si cuadra).
  const motor = baseRefuerzo ? baseRefuerzo.motor : (args.motor || MOTOR_DEFAULT);
  if (!MOTORES.has(motor)) {
    console.error(`ingesta-pdf: ABORTA — [motor-desconocido] motor '${motor}' desconocido (${[...MOTORES].join(" | ")})`);
    process.exit(3);
  }
  // El SEGUNDO LECTOR se define como "la otra configuración de `psm` que el perfil declara"
  // (§DL): es un concepto de tesseract y no tiene traducción con otro motor. Se rechaza por su
  // nombre en vez de correr un segundo lector que no es el que la doctrina describe.
  if (motor !== MOTOR_DEFAULT && args["doble-lectura"]) {
    console.error(`ingesta-pdf: ABORTA — [doble-lectura-sin-traduccion] el segundo lector es una configuración de psm de tesseract; con --motor ${motor} no existe.`);
    process.exit(3);
  }
  // Las REGIONES del perfil también son la cura del tradeoff de psm: no se le pasan a otro motor.
  // `extraerPaginas` lo rechazaría igual; acá simplemente no se arman.
  const usaRegiones = motor === MOTOR_DEFAULT && lecturaDelPerfil;
  // SPEC-F2§B11 — la QUINTA cosa que el artefacto declara sobre cómo se lee: la SEGMENTACIÓN del
  // fondo, POR PRODUCTO (`psmOcrPorProducto`, lista cerrada). Sólo aplica donde NO hay regiones:
  // con regiones el fondo ya trae la suya declarada en `lecturaOcr`, y dos fuentes del mismo
  // fondo podrían discrepar. Medida por el sondeo (recibo 0208): el detalle de `likeu` no imprime
  // fecha legible con el psm default y sí con el suyo.
  // El `psm` es un concepto de TESSERACT: con otro motor no se arma (Vision lo ignoraría, y
  // anunciarlo engañaría a quien lea el log).
  const psmDelProducto = args.ocr && !usaRegiones && motor === MOTOR_DEFAULT
    ? psmOcrDeArtefacto({ institucion: args.institucion, override: args.perfil }) : null;
  // SPEC-F2§H1 — y por el MISMO camino que el dpi y las lecturas: con qué CAPAS se rasteriza.
  // El des-lineado no se activa solo y no tiene bandera: lo declara el perfil del emisor
  // (`sinTrazosOcr`, lista cerrada), porque es un hecho medido de esa familia de documentos.
  const sinTrazos = !!args.ocr && sinTrazosDeArtefacto({ institucion: args.institucion, override: args.perfil });
  // SPEC-F2§B11-GEO — y la CUARTA cosa que el perfil declara sobre cómo se lee: si se le leen las
  // RAYAS de su capa vectorial. NO lleva `!!args.ocr`, a diferencia del des-lineado: aquél actúa
  // sobre el ráster y sin rasterizador no querría decir nada; las rayas se leen del ARCHIVO y valen
  // igual por el camino de la capa de texto.
  const conRayas = rayasDeArtefacto({ institucion: args.institucion, override: args.perfil });
  // SPEC-F2§B11-refuerzo — la SEXTA cosa que el artefacto declara sobre cómo se lee: la segunda
  // lectura OCR con la que se intenta cerrar un descuadre del detalle. Colgada de `--ocr` porque
  // el refuerzo ES una lectura OCR (Vision lee el RÁSTER); la lista cerrada vive en el perfil y se
  // consulta por la ÚNICA resolución de perfil del sistema, igual que sus cinco hermanas.
  const refuerzoDelPerfil = args.ocr ? refuerzoDetalleOcrDeArtefacto({ institucion: args.institucion, override: args.perfil }) : null;
  let infoTrazos = null;
  let infoRayas = null;
  try {
    paginas = extraerPaginas(args.file, {
      ocr: !!args.ocr, lang: args.lang || LANG_OCR, dpi: dpiEfectivo, motor,
      sinTrazos, informarTrazos: (i) => { infoTrazos = i; },
      rayas: conRayas, informarRayas: (i) => { infoRayas = i; },
      ...(usaRegiones ? { lectura: lecturaDelPerfil.fondo, regiones: lecturaDelPerfil.regiones } : {}),
      ...(psmDelProducto ? { lectura: { psm: psmDelProducto } } : {}),
    });
  } catch (e) {
    const salida = ["pdftotext-ausente", "ocr-ausente", "ocr-idioma-ausente", "motor-desconocido",
      "motor-sin-ocr", "vision-ausente", "vision-sin-fuente", "vision-compilacion-fallo",
      "vision-idioma-desconocido", "sin-trazos-sin-ocr", "sin-trazos-sin-contenido",
      "sin-trazos-sin-streams", "sin-trazos-fallo", "lector-de-pdf-ausente"].includes(e.codigo) ? 3 : 1;
    console.error(`ingesta-pdf: ${salida === 3 ? "ABORTA" : "RECHAZADO"} — [${e.codigo || "extraccion"}] ${e.message}`);
    if (e.codigo === "pdftotext-ausente") console.error("  brew install poppler   (binario local; sin red en runtime)");
    if (e.codigo === "ocr-ausente") console.error("  brew install tesseract poppler");
    if (e.codigo === "vision-ausente") console.error("  xcode-select --install   (Vision necesita swiftc; no descarga nada más)");
    if (e.codigo === "motor-sin-ocr") console.error("  Vision lee el RÁSTER: agrega --ocr.");
    if (e.codigo === "ocr-idioma-ausente") console.error("  brew install tesseract-lang   (trae 'spa'; o pasa --lang <instalado>)");
    if (e.codigo === "sin-capa-de-texto") console.error("  Es un PDF de imagen (así los manda Santander). Vuelve a correr con --ocr.");
    if (e.codigo === "pdftotext-fallo") console.error("  Si el estado pide contraseña, quítasela tú con qpdf y vuelve a ingresarlo por custodia.");
    process.exit(salida);
  }
  // Segunda LECTURA, no corrección de caracteres. Sólo se paga cuando el localizador ya
  // distinguió el caso exacto: el renglón del pie está, pero su importe es ilegible. Si el
  // refuerzo tampoco forma el pie, la primera lectura y su rechazo quedan intactos. Si lo forma,
  // reemplaza la lectura COMPLETA: mezclar bandas de dos OCR con distinta segmentación vertical
  // dejó campos ausentes en la medición. El cuadre exacto juzga de nuevo todo.
  let refuerzoPie = null;
  if (args.ocr) {
    const cfg = refuerzoPieOcrDeArtefacto({ institucion: args.institucion, override: args.perfil });
    const perfilParaPie = resolverPerfil({ institucion: args.institucion, override: args.perfil }).perfil;
    // Releer con la MISMA configuración que la base no es una segunda lectura: es la misma, otra
    // vez, con el doble de memoria (pasa con --base-refuerzo, cuya base ya es Vision 600).
    const mismaLectura = cfg && cfg.motor === motor && (cfg.dpi ?? undefined) === dpiEfectivo;
    if (cfg && !mismaLectura && extraerTotales(paginas, perfilParaPie)?.motivo === "importe-del-pie-ilegible") {
      try {
        const paginasRefuerzo = extraerPaginas(args.file, {
          ocr: true, lang: args.lang || LANG_OCR, dpi: cfg.dpi, motor: cfg.motor,
          sinTrazos, rayas: conRayas,
        });
        const elegido = reforzarLecturaPorPie({ paginas, refuerzo: paginasRefuerzo, perfil: perfilParaPie });
        paginas = elegido.paginas;
        refuerzoPie = { ...cfg, aplicado: elegido.aplicado, motivo: elegido.motivo };
      } catch (e) {
        // El refuerzo es una oportunidad de lectura sobre un documento YA rechazado. Que falle
        // no borra el diagnóstico original ni convierte una dependencia opcional en otro bloqueo.
        refuerzoPie = { ...cfg, aplicado: false, motivo: e.codigo || "refuerzo-fallo" };
      }
    }
  }
  if (args.ocr) {
    console.error("ingesta-pdf: leído por OCR — lo que entra se lee de una imagen.");
    console.error("  El cuadre contra totales sigue siendo el juez: si no cuadra, no entra.");
    // La resolución se DICE. Un default con procedencia que no se anuncia es un default a secas.
    if (baseRefuerzo) {
      console.error(`  lectura de base: la del REFUERZO del detalle que declara el perfil — motor ${baseRefuerzo.motor} · dpi ${baseRefuerzo.dpi ?? "default"} (--base-refuerzo)`);
    } else if (dpiEfectivo) {
      console.error(`  resolución: ${dpiEfectivo} dpi${!Number(args.dpi) && dpiDelPerfil ? " (declarada por el perfil; --dpi la pisa)" : ""}`);
    }
    // Y cuántas lecturas hubo. Que una página se haya leído DOS VECES cambia de qué se está
    // hablando cuando algo no cuadra: callarlo deja creer que hubo una.
    if (usaRegiones) {
      console.error(`  lecturas: ${1 + lecturaDelPerfil.regiones.length} (el perfil declara regiones que piden distinta segmentación)`);
    }
    // Y CON QUÉ SEGMENTACIÓN se leyó el fondo, cuando el producto declara una distinta. Misma
    // regla que el dpi: un default con procedencia que no se anuncia es un default a secas.
    if (psmDelProducto) {
      console.error(`  segmentación del fondo: psm ${psmDelProducto} (declarada por el perfil para este producto)`);
    }
    // CON QUÉ CAPAS SE LEYÓ. Es lo MÁS importante de anunciar de las tres: el dpi y las lecturas
    // cambian cómo se mira el mismo dibujo; esto cambia EL DIBUJO. Una capa quitada en silencio
    // es una lectura distinta que nadie eligió, y quien después mire un conteo no podría saber
    // cuál de las dos lecturas lo produjo. El original no se tocó: se rasterizó una copia.
    if (infoTrazos) {
      console.error(`  capa de trazos: QUITADA — ${infoTrazos.anulados} operador(es) de trazo anulado(s) en ${infoTrazos.parchados} de ${infoTrazos.paginas} stream(s) de contenido (el archivo original no se tocó)`);
      if (infoTrazos.saltados) console.error(`  ⚠ ${infoTrazos.saltados} stream(s) quedaron CON sus trazos (el re-deflado no entró en su hueco): des-lineado a medias`);
      if (infoTrazos.conTrazo) console.error(`  ⚠ ${infoTrazos.conTrazo} operador(es) que pintan Y trazan quedaron enteros: des-lineado a medias`);
      if (infoTrazos.noInflables) console.error(`  ⚠ ${infoTrazos.noInflables} stream(s) de contenido no se dejaron inflar`);
      if (infoTrazos.excedenTope) console.error(`  ⚠ ${infoTrazos.excedenTope} stream(s) de contenido se negaron: se inflarían más allá del tope (inflado-excede-tope); quedaron CON sus trazos`);
      if (!infoTrazos.anulados) console.error("  ⚠ CERO trazos anulados: este documento no dibujaba rayas vectoriales, así que se leyó igual que siempre");
    }
    // QUIÉN LEYÓ. Callarlo deja creer que fue el de siempre — y los dos motores no leen lo mismo.
    console.error(`  motor: ${motor}${motor !== MOTOR_DEFAULT ? " (lectura ÚNICA: la partición por regiones es de tesseract)" : ""}`);
    if (refuerzoPie) {
      console.error(`  refuerzo del pie: ${refuerzoPie.aplicado ? "APLICADO" : "NO APLICADO"} — motor ${refuerzoPie.motor} a ${refuerzoPie.dpi} dpi [${refuerzoPie.motivo}]`);
    }
    if (motor === "vision") {
      console.error("  (la confianza de Vision es por RENGLÓN, no por palabra: el umbral de duda es menos sensible por acá.)");
    }
    // CUÁNTO DUDÓ LA MÁQUINA, dicho en conteos. `parseTsv` viene cargando la confianza de cada
    // palabra desde que existe y ningún llamador la miraba: el dato estaba, la pregunta no.
    // Leak-safe por construcción — `resumenConfianza` devuelve agregados, nunca una palabra.
    const rc = resumenConfianza(paginas);
    if (rc.medible) {
      console.error(`  confianza de la lectura: ${rc.palabras} palabra(s) · ${rc.dudosas} por debajo de ${rc.umbral}% · mínima ${rc.minima != null ? Math.round(rc.minima) : "?"}%`);
      if (rc.dudosas > 0) console.error("  (dudosas ≠ mal leídas: son las que hay que mirar si el cuadre falla. --dpi sube la resolución.)");
    }
  }

  // SPEC-F2§B11-GEO — SE ANUNCIA FUERA DEL BLOQUE DE OCR, Y NO ES UN DETALLE DE ORDEN: la capa
  // vectorial se lee del ARCHIVO, no del ráster, así que esta lectura ocurre por los dos caminos y
  // anunciarla sólo con `--ocr` la escondería justo donde no hay OCR que culpar.
  // Leak-safe: conteos. Una raya es geometría del papel, jamás su tinta.
  if (conRayas) {
    if (!infoRayas) {
      console.error("ingesta-pdf: ⚠ capa vectorial NO leída — el alcance se queda con sus dos fuentes de siempre.");
    } else {
      console.error(`ingesta-pdf: capa vectorial: ${infoRayas.rayas} raya(s) en ${infoRayas.paginas} página(s)` +
        ` (de ${infoRayas.segmentos} segmento(s) y ${infoRayas.rectangulos} rectángulo(s) pintados)`);
      // CERO RAYAS ES UNA MEDICIÓN Y SE DICE, porque es la que decide si este carril sirve en este
      // documento — y porque un cero callado se lee como «no hace falta».
      if (!infoRayas.rayas) console.error("  ⚠ CERO rayas: este documento no dibuja su tabla, o la dibuja donde esto no mira.");
      // LOS `Do` SE ABREN DESDE EL RECIBO 0150, y esta línea tuvo que cambiar con ellos: decía «sin
      // abrir» y eso ya sería un motivo FALSO — la clase de mensaje que 0121 y 0130 existen para no
      // repetir. El censo se imprime CERRADO (vistos = abiertos + negativas) porque un censo que no
      // cierra esconde un camino.
      if (infoRayas.formas) {
        const neg = Object.entries(infoRayas.motivos_de_forma || {}).map(([k, n]) => `${k}=${n}`).join(" · ");
        console.error(`  ${infoRayas.formas} \`Do\` visto(s): ${infoRayas.formas_abiertas} forma(s) ABIERTA(s)` +
          (neg ? ` · ${neg}` : ""));
      }
      if (infoRayas.paginas_ciegas) console.error(`  ⚠ ${infoRayas.paginas_ciegas} página(s) sin geometría legible: ${Object.entries(infoRayas.motivos).map(([k, n]) => `${k}=${n}`).join(" · ")}`);
      if (infoRayas.rellenos_gruesos) console.error(`  (${infoRayas.rellenos_gruesos} relleno(s) demasiado gruesos para ser rayas: son fondos, y no se cuentan)`);
      // SPEC-F2§B11-SIGNO — los SELLOS se leen en el MISMO recorrido. Se dice cuántos hay y cuántos
      // tienen forma de signo: un documento cuyos sellos no tienen ninguno es uno donde el lector del
      // signo no va a poder decidir nada, y eso se ve acá antes de buscarlo renglón por renglón.
      if (infoRayas.glifos != null) {
        const f = infoRayas.glifos_por_forma || {};
        console.error(`  sellos de 1 bit: ${infoRayas.glifos} (con forma de signo: + ${f["+"] ?? 0} · − ${f["-"] ?? 0}; el resto no tiene forma de signo)`);
      }
    }
  }
  return { paginas, refuerzoDelPerfil, baseRefuerzo, conRayas, dpiEfectivo };
}
