// @ts-check
// ingesta-pdf/anuncios — what the extraction announces on both the success and the rejection path:
// rejoined rows, an empty detail, signs, closings on a rule and unreadable dates. Counts and reasons only.

import { DETALLE_DECLARADO_VACIO, glosaDeDetalleVacio } from "../pdf-estado.mjs";

// SPEC-F1§A2 (recibo 0214) — CUÁNTOS RENGLONES HUBO QUE REUNIR DE SUS BANDAS. Una fila de alto
// no uniforme se parte y ninguna mitad sobrevive al predicado, así que antes se perdía sin caer
// en `omitidas` ni en `perdidas`: el silencio era el defecto. Se dice SIEMPRE que pase —en el
// camino de éxito y en el de rechazo, donde más falta hace— y leak-safe: conteos y motivos en
// kebab, jamás un token ni un importe.
// ⚠ EL CERO SE DICE, Y ES LA CURA DE UN DEFECTO QUE COSTÓ UNA ITERACIÓN (recibo 0214 §red-2).
// La primera versión guardaba el anuncio con `if (meta?.filas_reunidas)`, que es falsy para `0`
// Y para `undefined` — y los contadores sólo se inicializan cuando el perfil declara el hook. O
// sea que «el mecanismo no corrió» y «corrió y no encontró nada» salían IDÉNTICOS: silencio. Es
// exactamente la ambigüedad que este instrumento existía para cerrar, puesta en el instrumento.
// MEDIDO sobre un estado real: el capitán reportó «no apareció la línea» y hubo que sondear el
// `meta` a mano para saber que el hook SÍ había corrido y había visto 0.
//
// La compuerta ahora es `== null` (el hook no existe para este perfil ⇒ no hay nada que decir) y
// el conteo se imprime SIEMPRE que exista, aunque sea cero. Una línea de más en los perfiles que
// declaran el hook es el precio; no poder distinguir cero de ausente es el defecto.
export function anunciarFilasReunidas(meta) {
  if (meta?.filas_reunidas == null) return; // el perfil no declara la reunión: nada que anunciar
  // La DIRECCIÓN viaja porque es el diagnóstico: `arriba` significa que la banda de la fecha no
  // está alineada con el primer renglón de su celda, y eso es un hecho del emisor que conviene
  // ver. Leak-safe: conteos.
  const h = meta.reunidas_hacia;
  const dir = h ? ` (hacia abajo ${h.abajo} · hacia arriba ${h.arriba})` : "";
  const noEntraron = meta.filas_partidas_sin_reunir ?? 0;
  if (meta.filas_reunidas > 0) {
    console.error(`  reunión de filas partidas: ${meta.filas_reunidas} renglón(es) impreso(s) venían PARTIDOS en bandas distintas y se reunieron sin pasar de la fila vecina${dir} · ${noEntraron} que abren y no entraron. Quien autoriza es el CUADRE, EXACTO para este perfil.`);
  } else {
    console.error(`  reunión de filas partidas: 0 reunidas · ${noEntraron} que abren y no entraron — el mecanismo CORRIÓ y no encontró ninguna (no es lo mismo que no haber corrido).`);
  }
  if (noEntraron > 0) {
    const motivos = meta.motivos_de_fila_partida || {};
    const mot = Object.entries(motivos).map(([m, n]) => `${m}:${n}`).join(" ");
    console.error(`     motivos: ${mot}`);
    // Una glosa por motivo PRESENTE, de la tabla de abajo: el renglón no explica lo que no pasó.
    for (const m of Object.keys(motivos)) {
      const glosa = GLOSAS_DE_FILA_PARTIDA[m] ?? GLOSAS_DE_FILA_PARTIDA[m.split(":")[0]];
      if (glosa) console.error(`     ${m.split(":")[0]} = ${glosa}`);
    }
  }
}

// Qué dice cada motivo de una fila que ABRE un movimiento y no entró. Los dos primeros son de la
// reunión de `santander-débito` (recibo 0214); el resto, de la de `santander-crédito`
// (SPEC-F2§B11-PARTIDA), cuya evidencia es la tabla que el documento DIBUJA.
const GLOSAS_DE_FILA_PARTIDA = {
  "no-se-completo": "el renglón abre con su fecha y no encontré sus piezas en las direcciones que el perfil mira;",
  "columna-disputada": "las encontré y el perfil las VETÓ (dos importes para una columna: acá no se elige);",
  "a-mas-de-media-celda": "la pieza lo completaría pero está a MEDIA CELDA o más de la tabla dibujada: es otro renglón;",
  "columna-compartida": "la pieza lo completaría pero cae en una columna que el renglón ya ocupa: no son dos mitades;",
  "pieza-disputada": "la pieza también podría ser del renglón de ENCIMA, con la misma evidencia: no se elige;",
  "fuera-de-la-rejilla": "la pieza o el renglón caen fuera de la tabla dibujada: no hay evidencia para reunirlos;",
  "sin-celda": "no hay dos rayas que encierren el renglón: no hay celda contra la cual medir;",
  "sin-rejilla": "la página no trae la capa vectorial: sin la tabla dibujada no se reúne nada (ciego no es verde).",
};

// SPEC-F2§SD2 — EL MES SIN MOVIMIENTOS, DICHO EN VOZ ALTA. «Se miró y el documento dice cero»
// y «no se pudo leer ninguna fila» salían con la misma cara; desde que el perfil puede reconocer la
// primera, cada corrida que lo consultó DICE qué concluyó, en los DOS caminos: el de éxito (para
// que un `0 movimiento(s)` no se lea como una lectura vacía) y el de rechazo (para que el capitán
// sepa por qué el documento NO se pudo tomar por vacío). Leak-safe: motivo en kebab y refs de
// maquetación, jamás un importe. `== null` es «el perfil no declara el hook»: nada que decir.
export function anunciarDetalleVacio(meta) {
  const d = meta?.detalle_vacio;
  if (d == null) return;
  const glosa = glosaDeDetalleVacio(d.motivo);
  if (d.motivo === DETALLE_DECLARADO_VACIO) {
    console.error(`  detalle declarado vacío: SÍ [${d.motivo}] (encabezado ${d.encabezado} → pie ${d.pie} · apertura ${d.apertura} · bloque en la página ${d.bloque_pagina}) — ${glosa}.`);
    console.error("     0 movimientos acá es una MEDICIÓN del documento; el mes entra con su aserción de saldo y sin una sola fila.");
  } else {
    console.error(`  detalle declarado vacío: NO [${d.motivo}]${d.bloque_motivo ? ` [${d.bloque_motivo}]` : ""}${glosa ? ` — ${glosa}` : ""}.`);
  }
}

// SPEC-F2§B11-RAYA — CUÁNTAS FILAS TRAÍAN LA RAYA DE LA TABLA PEGADA AL IMPORTE. El motor lee la
// raya vertical derecha de la tabla como un glifo al final del importe, el último token deja de
// ser un IMPORTE y la fila se perdía sin caer en `omitidas` ni en `perdidas` (fiesta 2026-03: dos
// cargos, y el único síntoma era el lado de los cargos corto). La reparación sólo ocurre con la
// raya vectorial DEBAJO del glifo, y se DICE: una reparación callada se lee igual que una lectura
// limpia. Misma regla que la reunión de arriba: el CERO se dice cuando el perfil declara el hook
// («corrió y no halló nada» no es «no corrió»). Leak-safe: un conteo.
// SPEC-F2§B11-SIGNO — EL SIGNO QUE EL BANCO IMPRIME EN LA CELDA DE CADA RENGLÓN, contado. Sale en los
// DOS caminos cuando el perfil lo lee (`meta.signos`): cuántos renglones trajeron `+` o `-` legible,
// cuántos se quedaron sin signo y por qué (esos se componen como siempre), y cuáles tomaron su
// dirección del sello porque ninguna ancla la nombraba —el cambio que esto trae, dicho con sus refs—.
// Leak-safe: conteos, motivos en kebab y refs de maquetación.
export function anunciarSignos(meta, errores = []) {
  const s = meta?.signos;
  if (s == null) return; // el perfil no lee el signo: nada que anunciar
  const sin = Object.entries(s.sin_signo || {}).map(([k, n]) => `${k}:${n}`).join(" ");
  const nSin = Object.values(s.sin_signo || {}).reduce((a, n) => a + n, 0);
  console.error(`  celda del signo: + ${s["+"]} · − ${s["-"]} renglón(es) con el sello legible${nSin ? ` · ${nSin} sin signo [${sin}] (se componen como siempre: ancla o default)` : ""}.`);
  if (s.decidieron?.length) {
    console.error(`     ${s.decidieron.length} renglón(es) sin ancla toman la dirección que imprime su sello (${s.decidieron.join(", ")}). Quien autoriza sigue siendo el CUADRE, EXACTO.`);
  }
  const contra = (errores || []).filter((e) => e.motivo === "signo-contradice-ancla").map((e) => e.fila);
  if (contra.length) {
    console.error(`     ⚠ ${contra.length} renglón(es) con el sello impreso CONTRARIO al ancla de su descripción (${contra.join(", ")}): ninguna de las dos lecturas manda sobre la otra, así que el mes NO se compone.`);
    console.error("       Contra el papel: si el sello es el correcto, el ancla del perfil está nombrando mal ese renglón; si el ancla es la correcta, el sello se leyó mal. Ninguno de los dos se arregla desde esta corrida.");
  }
}

export function anunciarCierresSobreRaya(meta) {
  if (meta?.cierres_sobre_raya == null) return; // el perfil no declara el hook: nada que anunciar
  if (meta.cierres_sobre_raya > 0) {
    console.error(`  raya de la tabla pegada al importe: ${meta.cierres_sobre_raya} fila(s) traían la raya VERTICAL de la tabla leída como un glifo al final del importe; se quitó SÓLO donde la capa vectorial del PDF dibuja esa raya. Quien autoriza es el CUADRE, EXACTO para este perfil.`);
  } else {
    console.error("  raya de la tabla pegada al importe: 0 filas — el mecanismo CORRIÓ y no encontró ninguna (no es lo mismo que no haber corrido).");
  }
}

// SPEC-F2§B11-FNL (recibo 0225) — LAS FILAS CUYA FECHA NO SE PUDO LEER, NOMBRADAS. En
// `santander-crédito` una fila con la fecha dañada por el OCR se iba sin dejar rastro, y el lado del
// cuadre al que pertenecía quedaba corto sin un renglón que lo explicara (lo que se leyó como un
// «signo perdido» en Fiesta 2026-01 era esto). Ahora es una omitida `fecha-no-legible`, y este
// anuncio la dice en los DOS caminos —el reporte del dry-run no desglosa las omitidas— con sus refs
// de maquetación y la puerta del capitán. Leak-safe: refs y conteos. Sin omitidas de esta clase
// no imprime nada, así que ningún otro mes cambia de salida.
export function anunciarFechasIlegibles(omitidas, periodo) {
  const refs = (omitidas || []).filter((o) => o.motivo === "fecha-no-legible").map((o) => o.fila);
  if (!refs.length) return;
  console.error(`  fecha ilegible: ${refs.length} fila(s) con forma de movimiento y la FECHA dañada por la lectura quedaron OMITIDAS [fecha-no-legible] (${refs.join(", ")}) — no entran al cuadre ni reciben clase: el lado al que pertenecen queda corto.`);
  console.error(`     Contra el papel: sh ops/dev/corregir.sh manual <emisor> ${periodo}  (causa fila-ausente).`);
}
