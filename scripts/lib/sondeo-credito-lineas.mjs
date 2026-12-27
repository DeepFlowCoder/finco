// sondeo-credito-lineas — the lines the probe prints, one block per statement and one for the
// aggregate. Pure: the leak-safe guarantee is tested on these strings, with sentinels, without
// starting a process. `sondeo-credito.mjs` re-exports both functions (callers import from there)
// and counts with the `MIN_FECHADAS` declared here, the one the aggregate prints.

import { MIN_FECHADAS_EN_REJILLA } from "./pdf-estado.mjs";

/**
 * Cuántas filas fechadas hacen que una rejilla sea candidata a ser el DETALLE. Se IMPORTA la
 * misma constante que usa el lector (`MIN_FECHADAS_EN_REJILLA`) en vez de escribir un tres acá:
 * el instrumento tiene que contar lo que el lector cuenta, o su número no dice nada sobre él.
 */
export const MIN_FECHADAS = MIN_FECHADAS_EN_REJILLA;

/** Un porcentaje ENTERO que no redondea hacia la conclusión cómoda (misma regla que 0116). */
function pct(parte, total) {
  if (!total) return null;
  if (parte === total) return 100;
  return Math.min(99, Math.round((parte / total) * 100));
}

const TOP_FIRMAS = 6;

/**
 * LAS LÍNEAS DE UN ESTADO. PURA, y es la razón de que el render viva acá y no en el CLI: la
 * garantía leak-safe se falsa sobre ESTAS cadenas, con centinelas, sin correr un proceso.
 *
 * `etiqueta` es lo único que entra de afuera, y el CLI le pasa el PERIODO (`YYYY-MM`), jamás la
 * ruta ni el nombre del archivo: un mes es el mes del documento, no la fecha de una fila.
 */
export function lineasDeSondeo(censo, etiqueta = "?") {
  if (!censo || !censo.ok) {
    return [`${etiqueta}  NO SONDEADO — [${censo?.motivo || "sin-censo"}]` +
      (censo?.sondeable ? `  (este instrumento sólo sondea '${censo.sondeable}')` : "")];
  }
  const L = [];
  const p = censo.pie;
  L.push(`${etiqueta}  paginas=${censo.paginas}  filas=${censo.filas_visuales}  capturadas=${censo.capturadas.total}`);
  L.push(`   (a) pie: renglones=${p.total} (cargos=${p.por_campo.cargos || 0} abonos=${p.por_campo.pagos || 0})` +
    `  primero=${p.primero ?? "—"}` +
    `  bloque=${p.bloque ? (p.bloque.verificable ? "formado" : `NO [${p.bloque.motivo}]`) : "?"}` +
    (p.bloque?.faltantes?.length ? ` faltan=${p.bloque.faltantes.join(",")}` : "") +
    (p.bloque?.redacciones?.length ? ` redaccion=${p.bloque.redacciones.join("/")}` : ""));
  if (p.mas_de_un_pie) {
    L.push(`       ⚠ MÁS DE UN PIE — el segundo en ${p.segundo}. El alcance corta en el primero:` +
      ` ${p.candidatas_entre_pies} fila(s) del detalle quedan entre los dos y salen como`);
    L.push("         fuera-del-detalle-cuadrable, sin que nada diga que a `cargos` le faltan.");
  } else if (p.total === 0) {
    L.push("       (sin pie: el alcance queda ABIERTO y la sección A MESES entra al cuadre)");
  }
  L.push(`       candidatas después del pie que usa el alcance=${p.candidatas_tras_el_primero}` +
    `  (alcance según: ${p.alcance_segun ?? "?"})`);
  const nc = censo.no_capturadas;
  L.push(`   (b) fechadas con importe que la silueta NO captura, en alcance=${nc.en_alcance}` +
    `  (fuera de alcance=${nc.fuera_de_alcance})`);
  if (nc.en_alcance) {
    L.push(`       por qué: ${Object.entries(nc.motivos).filter(([, n]) => n).map(([k, n]) => `${k}=${n}`).join(" · ") || "—"}`);
    L.push(`       importe bajo la columna IMPORTE=${nc.con_importe_en_columna}` +
      `  ·  …Y CON ≥1 TOKEN DESPUÉS=${nc.con_importe_en_columna_y_cola}` +
      `  (cola 1=${nc.cola[1]} 2=${nc.cola[2]} 3+=${nc.cola["3+"]})`);
    const firmas = Object.entries(nc.firmas).sort((a, b) => b[1] - a[1]).slice(0, TOP_FIRMAS);
    if (firmas.length) L.push(`       firmas: ${firmas.map(([f, n]) => `${f}×${n}`).join("  ")}`);
    L.push(`       refs: ${nc.refs.slice(0, 12).join(" ")}${nc.refs.length > 12 ? ` …(+${nc.refs.length - 12})` : ""}`);
  }
  const ciegas = Object.entries(nc.ciegas).filter(([, n]) => n);
  if (ciegas.length) {
    L.push(`       ⚠ NO CONTESTADAS: ${ciegas.map(([k, n]) => `${k}=${n}`).join(" · ")}` +
      "  — no se pudo mirar la columna, que NO es «no estaba ahí».");
  }
  const cap = censo.capturadas;
  L.push(`   (c) capturadas por tokens-fecha: ${Object.entries(cap.por_tokens_fecha).map(([k, n]) => `${k}=${n}`).join(" ")}` +
    `  ·  FUSIONADAS (>2)=${cap.fusionadas}`);
  if (cap.fusionadas) {
    L.push(`       ⚠ ${cap.fusionadas} fila(s) son dos renglones visuales juntos: ${cap.refs_fusionadas.slice(0, 12).join(" ")}`);
  }
  L.push(`       con más de un importe=${cap.con_varios_importes}` +
    `  ·  importes que el lector DESCARTA (lee el último)=${cap.importes_que_el_lector_descarta}`);
  const ae = censo.antes_del_encabezado;
  L.push(`   (d) primer encabezado del detalle=${ae.primer_encabezado ?? "—"}` +
    `  ·  fechadas ARRIBA=${ae.fechadas} (con importe=${ae.fechadas_con_importe}, que la silueta capturaría=${ae.capturables})`);
  if (ae.capturables) {
    L.push(`       ⚠ ${ae.capturables} entrarían al cuadre por SOBRE-CAPTURA: ${ae.refs.slice(0, 12).join(" ")}`);
    L.push("         es el caso que a hsbc le exigió un `inicioDeDetalle`. Este perfil no lo declara.");
  }
  if (ae.primer_encabezado === null) {
    L.push("       ⚠ NO SE HALLÓ ENCABEZADO de detalle (fecha+descripción+importe): (d) no se contesta.");
  }
  L.push(`       encabezados=${censo.encabezados.length}` +
    `  ·  con columna IMPORTE=${censo.encabezados.filter((e) => e.columna_importe).length}`);
  const E = censo.estructura;
  if (E) {
    const quien = E.pie_coinciden ? "literal e inferido COINCIDEN"
      : E.pie_solo_inferido ? "SÓLO la estructura (el literal no lo ve)"
        : E.pie_solo_literal ? "sólo el literal (la estructura no halló tabla)"
          : E.pie_discrepan ? "DISCREPAN" : "ninguno de los dos";
    L.push(`   (e) estructura inferida: tablas=${E.tablas}` +
      `  con pie=${E.tablas_con_pie}  con encabezado=${E.tablas_con_encabezado}` +
      `  con columna IMPORTE=${E.tablas_con_columna_importe}`);
    L.push(`       pie: literal=${censo.pie.primero ?? "—"}  inferido=${E.pie_inferido ?? "—"}  ⇒ ${quien}`);
    L.push(`       encabezado inferido=${E.encabezado_inferido ?? "—"}` +
      `  ·  capturadas con columna=${E.capturadas_con_columna} (declarada=${E.capturadas_con_columna_declarada})` +
      `  sin columna=${E.capturadas_sin_columna}`);
    L.push(`       COLUMNA ≠ ÚLTIMO TOKEN en ${E.columna_y_orden_discrepan} fila(s)` +
      (E.refs_discrepan.length ? `: ${E.refs_discrepan.slice(0, 12).join(" ")}` : "") +
      "  — ahí el lector viejo leía otro importe.");
    const pm = Object.entries(E.pagina_motivos).filter(([, n]) => n);
    if (pm.length) L.push(`       páginas SIN tabla: ${pm.map(([k, n]) => `${k}=${n}`).join(" · ")}`);
    const em = Object.entries(E.encabezado_motivos).filter(([, n]) => n);
    if (em.length) L.push(`       tablas SIN encabezado: ${em.map(([k, n]) => `${k}=${n}`).join(" · ")}`);
  }
  const G = censo.geometria;
  if (G && !G.mirada) {
    L.push("   (f) geometría: ⚠ NO SE MIRÓ la capa vectorial — que NO es «este documento no dibuja».");
  } else if (G) {
    L.push(`   (f) geometría: rayas=${G.rayas} (horiz=${G.horizontales} vert=${G.verticales})` +
      ` en ${G.paginas_con_rayas} de ${censo.paginas} página(s)  ·  rejillas=${G.rejillas}` +
      ` (con ≥${MIN_FECHADAS} filas fechadas: ${G.rejillas_con_fechadas})`);
    const H = G.horizontal_mas_cercana;
    L.push(`       ¿ESTORBA? (vertical, EXACTO) palabras CRUZADAS=${G.palabras_cruzadas}` +
      `  ·  PEGADAS (≤1pt)=${G.palabras_pegadas}  de ${G.palabras}` +
      (G.palabras ? `  ⇒ ${pct(G.palabras_cruzadas + G.palabras_pegadas, G.palabras)}%` : ""));
    L.push(`                 (horizontal más cercana, en pt desde el tope de la tinta:` +
      ` ≤2=${H["0-2"]}  2-6=${H["2-6"]}  >6=${H["6+"]}  ninguna=${H.sin_horizontal})`);
    L.push(`       ¿INFORMA?  dentro de una rejilla=${G.palabras_en_rejilla}` +
      `  ·  EN una celda=${G.palabras_en_celda}  ·  cruzando una columna=${G.palabras_que_cruzan_columna}` +
      ``);
    const V = G.eje_a_vertical;
    L.push(`                 (de ${G.ejes_del_texto} eje(s) del texto, distancia en pt a la vertical que lo cierra:` +
      ` ≤2=${V["0-2"]}  2-8=${V["2-8"]}  >8=${V["8+"]}  ninguna=${V.ninguna})`);
    const cols = Object.entries(G.columnas_por_rejilla).filter(([, n]) => n);
    if (cols.length) L.push(`       columnas por rejilla: ${cols.map(([k, n]) => `${k}=${n}`).join(" ")}`);
    L.push(`       pie geométrico=${G.pie_geometrico ?? "—"}` +
      (G.alcance_solo_geometrico ? "  ⇐ ALCANCE QUE SÓLO DA LA GEOMETRÍA (literal y estructura callan)" : "") +
      (G.pie_geometrico_coincide ? "  ⇐ COINCIDE con el literal (control: no inventa)" : "") +
      (G.pie_geometrico_discrepa ? "  ⚠ DISCREPA del literal — manda el literal; esto es un HALLAZGO" : ""));
    if (!G.rayas) L.push("       ⚠ CERO rayas: o no dibuja su tabla, o la dibuja donde esto no mira (`Do` sin abrir).");
    // ── (g) LA BANDA DEL DETALLE SEGÚN LA GEOMETRÍA — el denominador que el OCR no puede dañar ──
    const D = G.detalle;
    if (D && D.mirada) {
      L.push(`   (g) banda del detalle según la GEOMETRÍA: rejillas=${D.rejillas}  ·  filas=${D.filas}` +
        `  ·  con fecha=${D.fechadas} (con importe=${D.fechadas_con_importe})` +
        `  ·  la silueta captura=${D.capturadas}`);
      if (!D.rejillas) {
        L.push("       ⚠ SIN BANDA: la geometría no acotó el detalle — (g) NO se contesta, que no es «no hay filas».");
      } else if (D.no_capturadas) {
        L.push(`       fechadas que NO entran a la Σ=${D.no_capturadas}: ${D.refs_no_capturadas.slice(0, 12).join(" ")}` +
          `${D.refs_no_capturadas.length > 12 ? ` …(+${D.refs_no_capturadas.length - 12})` : ""}`);
        L.push("       si las fechas de la banda superan largo a las capturadas, la pérdida es de segmentación/fecha;");
        L.push("       si son parejas, las filas SÍ se forman y lo que falla es el importe.");
      }
    }
  }
  if (censo.cierres_sobre_raya) {
    L.push(`   filas con la RAYA de la tabla pegada al importe, reparadas por el perfil=${censo.cierres_sobre_raya}`);
  }
  if (censo.filas_reunidas) {
    L.push(`   filas PARTIDAS en dos bandas, reunidas por el perfil=${censo.filas_reunidas}`);
  }
  if (censo.signos) {
    const g = censo.signos;
    const sin = Object.entries(g.sin_signo).map(([k, n]) => `${k}:${n}`).join(" ");
    L.push(`   SIGNO de la celda: + ${g.mas} · − ${g.menos}${sin ? ` · sin signo ${sin}` : ""} · decidieron ${g.decidieron}` +
      (g.contradicen ? ` · ⚠ CONTRADICEN al ancla ${g.contradicen}` : ""));
  }
  const C = censo.cuadre;
  if (C) {
    L.push(`   CUADRE: ${C.verificable ? (C.ok ? "CUADRA" : `NO — ${C.direccion}`) : `no verificable [${C.motivo ?? "?"}]`}` +
      `  ·  filas en la Σ=${C.filas ?? "—"}`);
  }
  if (censo.cruce.coincide === false) {
    L.push(`   ⚠ CRUCE ROTO — el extractor cuenta ${censo.cruce.candidatas_extractor} candidatas y este sondeo ${censo.cruce.candidatas_sondeo}.`);
    L.push("     Este instrumento está mirando otro documento que el que se ingiere: NO uses estos números.");
  } else if (censo.cruce.coincide === null) {
    L.push("   ⚠ CRUCE CIEGO — el extractor no pudo contar candidatas; los números de arriba no están confirmados.");
  }
  return L;
}

/** Las líneas del AGREGADO. Mismas cinco clases de salida. */
export function lineasDeAgregado(agg) {
  const L = [];
  L.push(`AGREGADO — ${agg.sondeados}/${agg.estados} estado(s) sondeado(s)` +
    (agg.no_sondeados ? `, ${agg.no_sondeados} fuera de alcance` : ""));
  L.push(`  (a) estados con MÁS DE UN PIE: ${agg.a.estados_con_mas_de_un_pie}/${agg.sondeados}` +
    `  ·  renglones de pie=${agg.a.renglones_de_pie}  sin pie=${agg.a.estados_sin_pie}` +
    `  ·  bloque formado por el localizador=${agg.a.bloque_formado}/${agg.sondeados}`);
  L.push(`      filas del detalle atrapadas ENTRE dos pies: ${agg.a.candidatas_entre_pies}` +
    `  (tras el primer pie, en total: ${agg.a.candidatas_tras_el_primero})`);
  L.push(`  (b) estados con fechadas-con-importe NO capturadas: ${agg.b.estados_con_no_capturadas}/${agg.sondeados}` +
    `  ·  filas=${agg.b.no_capturadas}`);
  L.push(`      de ésas, con el importe bajo la columna IMPORTE: ${agg.b.con_importe_en_columna}` +
    `  ·  Y CON UN TOKEN DESPUÉS: ${agg.b.con_importe_en_columna_y_cola}`);
  if (agg.b.cierres_sobre_raya) L.push(`      filas con la RAYA de la tabla pegada al importe, reparadas por el perfil: ${agg.b.cierres_sobre_raya}`);
  if (agg.b.filas_reunidas) L.push(`      filas PARTIDAS en dos bandas, reunidas por el perfil: ${agg.b.filas_reunidas}`);
  if (agg.b.estados_ciegos) L.push(`      ⚠ ${agg.b.estados_ciegos} estado(s) con filas que NO se pudieron contestar (sin columna que mirar)`);
  if (agg.b.motivo_desconocido) L.push(`      ⚠ ${agg.b.motivo_desconocido} rechazo(s) que este instrumento NO supo explicar: el predicado y estas preguntas se separaron.`);
  L.push(`  (c) estados con filas FUSIONADAS (>2 tokens-fecha): ${agg.c.estados_con_fusionadas}/${agg.sondeados}` +
    `  ·  filas=${agg.c.fusionadas} de ${agg.c.capturadas} capturadas`);
  L.push(`      importes que el lector descarta por leer sólo el último: ${agg.c.importes_que_el_lector_descarta}`);
  L.push(`  (d) estados con filas fechadas ARRIBA del primer encabezado: ${agg.d.estados_con_fechadas_arriba}/${agg.sondeados}` +
    `  ·  filas=${agg.d.fechadas_arriba}  ·  que la silueta capturaría=${agg.d.capturables_arriba}`);
  if (agg.d.estados_sin_encabezado) L.push(`      ⚠ ${agg.d.estados_sin_encabezado} estado(s) sin encabezado hallado: ahí (d) NO se contestó`);
  if (agg.e) {
    L.push(`  (e) estados donde la ESTRUCTURA halla una tabla: ${agg.e.estados_con_tabla}/${agg.sondeados}` +
      `  ·  con encabezado inferido: ${agg.e.estados_con_encabezado_inferido}/${agg.sondeados}` +
      `  ·  tablas con columna IMPORTE: ${agg.e.tablas_con_columna_importe}`);
    L.push(`      el PIE lo halla: sólo la estructura=${agg.e.estados_pie_solo_inferido}` +
      `  ·  los dos y coinciden=${agg.e.estados_pie_coinciden}` +
      `  ·  DISCREPAN=${agg.e.estados_pie_discrepan}` +
      `  ·  sólo el literal=${agg.e.estados_pie_solo_literal}` +
      `  ·  ninguno=${agg.e.estados_sin_pie_por_ninguno}`);
    L.push(`      filas donde la COLUMNA señala otro importe que el ÚLTIMO TOKEN: ${agg.e.filas_columna_distinta_del_ultimo}` +
      `  (filas capturadas sin columna que mirar: ${agg.e.filas_sin_columna})`);
    if (agg.e.estados_pie_discrepan) {
      L.push("      ⚠ DISCREPAN: el banco imprimió su etiqueta en un renglón y la tabla se corta en otro.");
      L.push("        Manda el LITERAL (es la palabra del banco); esto es un HALLAZGO que hay que mirar.");
    }
  }
  if (agg.f) {
    L.push(`  (f) estados con RAYAS: ${agg.f.estados_con_rayas}/${agg.sondeados}` +
      `  ·  con REJILLA: ${agg.f.estados_con_rejilla}/${agg.sondeados}` +
      `  ·  con rejilla de DETALLE: ${agg.f.estados_con_rejilla_de_detalle}/${agg.sondeados}` +
      `  (rayas=${agg.f.rayas}: horiz=${agg.f.horizontales} vert=${agg.f.verticales})`);
    L.push(`      ¿LA RAYA ESTORBA? (vertical, EXACTO) CRUZADAS=${agg.f.palabras_cruzadas}` +
      `  ·  PEGADAS=${agg.f.palabras_pegadas}  de ${agg.f.palabras}` +
      (agg.f.palabras ? `  ⇒ ${pct(agg.f.palabras_cruzadas + agg.f.palabras_pegadas, agg.f.palabras)}%` : "") +
      `   ·  horizontal a ≤2pt del tope: ${agg.f.h_0_2}  ·  a 2-6pt: ${agg.f.h_2_6}`);
    L.push(`      ¿LA RAYA INFORMA? palabras EN una celda=${agg.f.palabras_en_celda}` +
      `  ·  cruzando una columna=${agg.f.palabras_que_cruzan_columna}  de ${agg.f.palabras_en_rejilla} dentro de rejilla` +
      `  ·  ejes del texto con una vertical a ≤8pt=${agg.f.eje_cerca_de_vertical}/${agg.f.ejes_del_texto}`);
    L.push(`      el alcance lo da SÓLO la geometría en: ${agg.f.estados_alcance_solo_geometrico}/${agg.sondeados}` +
      `  (pie geométrico hallado en ${agg.f.estados_con_pie_geometrico})`);
    L.push(`      control — donde el LITERAL habla, la tabla dibujada acaba en el mismo renglón:` +
      ` COINCIDEN ${agg.f.estados_pie_geometrico_coincide}  ·  DISCREPAN ${agg.f.estados_pie_geometrico_discrepa}`);
    if (agg.f.estados_pie_geometrico_discrepa) {
      L.push("      ⚠ DISCREPAN: manda el LITERAL (es la palabra del banco); esto es un HALLAZGO que hay que mirar.");
    }
    if (agg.f.estados_ciegos) {
      L.push(`      ⚠ ${agg.f.estados_ciegos} estado(s) SIN capa vectorial leída: ahí (f) NO se contestó.`);
    }
    // LA MITAD VERTICAL ES EXACTA Y LA HORIZONTAL SE RINDE COMO DISTANCIA, no como veredicto:
    // una palabra de este repo no guarda el alto de su tinta, así que «la raya de abajo la toca»
    // no se puede afirmar — se dice a cuántos puntos pasa y quien lee sabe qué cuerpo tiene el
    // documento. Ver la cabecera de `rejilla.mjs`.
    // LAS DOS MITADES SE LEEN JUNTAS Y POR SEPARADO, y por eso se dicen acá: son decisiones
    // distintas. «Estorba» decide si santander entra en `sinTrazosOcr` (hoy NO está, y esa lista
    // es cerrada porque cada entrada es un hecho medido). «Informa» decide si la rejilla puede
    // dar además la COLUMNA y el RENGLÓN, que es un acto aparte del alcance.
    L.push("      (estorba ⇒ candidato a des-linear, como hsbc · informa ⇒ candidato a dar columna y renglón)");
  }
  if (agg.g) {
    L.push(`  (g) estados con banda geométrica de detalle: ${agg.g.estados_con_banda}/${agg.g.estados_mirados}` +
      `  ·  con fechadas que la silueta NO captura: ${agg.g.estados_con_brecha}/${agg.g.estados_mirados}`);
    L.push(`      fechadas en la banda=${agg.g.fechadas} (con importe=${agg.g.fechadas_con_importe})` +
      `  ·  capturadas=${agg.g.capturadas}  ·  NO capturadas=${agg.g.no_capturadas}`);
    if (agg.g.estados_mirados > agg.g.estados_con_banda) {
      L.push(`      ⚠ ${agg.g.estados_mirados - agg.g.estados_con_banda} estado(s) SIN banda geométrica: ahí (g) NO se contestó.`);
    }
  }
  if (agg.cuadre) {
    L.push(`  CUADRE: CUADRAN ${agg.cuadre.cuadran}/${agg.sondeados}` +
      `  ·  descuadran ${agg.cuadre.descuadran} (sobra=${agg.cuadre.sobra} falta=${agg.cuadre.falta})` +
      `  ·  no verificables ${agg.cuadre.no_verificables}`);
    L.push("      es el JUEZ, y el único número de arriba que dice si un cambio SIRVIÓ: capturar más");
    L.push("      filas con el mismo descuadre no es una mejora, y el conteo solo no los distingue.");
  }
  if (agg.cruce_discrepante) L.push(`  ⚠ ${agg.cruce_discrepante} estado(s) con el CRUCE ROTO contra el extractor: sus números NO valen.`);
  if (agg.cruce_ciego) L.push(`  ⚠ ${agg.cruce_ciego} estado(s) con el cruce CIEGO.`);
  return L;
}
