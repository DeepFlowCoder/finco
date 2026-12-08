// msi — la tabla de promociones a meses del estado de cuenta → CALENDARIO DE LIBERACIÓN.
//
// LA PREGUNTA que esto responde, y que el ledger NO puede responder: cuánto de cada mes
// ya está comprometido antes de gastar un peso, y en qué mes se libera.
//
// POR QUÉ NO SALE DEL LEDGER: las parcialidades que llegan como movimiento son ANÓNIMAS
// —el descriptor no dice a qué compra pertenece, ni cuántas van, ni cuántas faltan—. El
// dato existe una sola vez en el documento: en la tabla de promociones. Este módulo la lee.
//
// Función PURA sobre páginas ya extraídas (`lib/extraer-paginas.mjs`). Nunca abre un PDF.
//
// LEAK RULE (heredada de `pdf-estado`): los diagnósticos cargan FILA + MOTIVO, jamás el
// valor. Las descripciones y los montos viajan dentro de la estructura de retorno hacia
// quien corre el CLI en su propia terminal; el CLI no imprime descripciones nunca, y los
// montos sólo bajo `--montos` explícito.
//
// ─────────────────────────────────────────────────────────────────────────────
// LO QUE SE MIDIÓ ANTES DE ESCRIBIR ESTO (8 estados reales, 44 filas de la tabla)
//
// 1. LA DESCRIPCIÓN TIENE LARGO VARIABLE (se midieron filas de 11, 14 y 16 tokens, con
//    1, 4 y 6 tokens de descripción). Indexar columnas DESDE LA IZQUIERDA se rompe con
//    la primera promo de nombre largo — y se rompe en silencio, corriendo cada columna
//    un lugar. Por eso las columnas se declaran como OFFSETS DESDE EL FINAL de la fila:
//    el sufijo de 10 tokens es idéntico en las 44 filas de los 8 estados.
//
// 2. QUÉ ES CADA COLUMNA NO SE ADIVINÓ: se leyó del ENCABEZADO QUE IMPRIME EL PROPIO
//    BANCO, alineado por geometría (solapamiento de bandas en x) contra las columnas de
//    datos. Y esa alineación no es un dato de diseño que se usó una vez y se tiró:
//    `verificarEncabezado` la vuelve a exigir en CADA lectura. Una tabla con la misma
//    firma pero otro encabezado se RECHAZA en vez de leerse con los roles equivocados.
//
// 3. LA TRAMPA QUE PODÍA INVERTIR LA RESPUESTA. La columna "número de mensualidad" viene
//    como `n de m`. Si uno confunde n (la que va) con las que FALTAN, el horizonte se
//    invierte: una promo de 1 de 3 se leería como "1 mes y se acaba" cuando le quedan 2.
//    La ecuación de coherencia NO distingue las dos lecturas por sí sola. Se cerró con
//    DOS pruebas independientes:
//      a) `saldo pendiente = mensualidad × (m − n)` — sostiene en las 28 filas con saldo.
//         Con `(m − n + 1)` no sostiene en ninguna. La ecuación elige, no el criterio.
//      b) `avanceEntreEstados`: siguiendo cada promo a través de estados consecutivos,
//         n AVANZA +1 por mes (15 de 15 promos con 2+ apariciones, cero contraejemplos).
//         Si n fuera "las que faltan", decrecería. Esta prueba está en el CLI (`--validar`)
//         y no es opcional: es la única que puede refutar la dirección.
//
// 4. TOLERANCIA, medida y no elegida a ojo: con tolerancia de 1 centavo las ecuaciones
//    sostienen en 19/28 y 22/44; con 50 centavos, en 28/28 y 44/44. El desvío es siempre
//    menor al 1% de UNA mensualidad ⇒ es el redondeo con que el banco reparte el importe
//    entre parcialidades, no un error de lectura. El default es 50 centavos y `meta` dice
//    cuántas filas necesitaron más de 1 centavo, para que la holgura se vea y no se olvide.
//
// LO QUE ESTO **NO** PRUEBA (mismo límite que el cuadre de totales en `pdf-estado`):
// las ecuaciones validan importes y conteos, NUNCA el mes. Que la aritmética cierre no
// dice que el periodo del estado sea el correcto — el periodo viene de afuera (nombre de
// archivo o `--periodo`) y es lo único que ancla el calendario en el tiempo.

import { agruparFilas, firmaFila, formaToken, parseImporteACentavos, parsePorcentaje } from "./pdf-estado.mjs";
import { normalizarAncla } from "./pdf-anclas.mjs";
import { mesSiguiente } from "./cobertura.mjs";

/**
 * PERFIL declarativo (datos, no código). Los offsets son desde el FINAL de la fila.
 *
 * `encabezado` sólo declara las columnas cuya etiqueta resultó ESTABLE entre el primer y
 * el último estado. La columna de la parcialidad en curso (-4) comparte encabezado con el
 * plazo (-2) y su recorte varía, así que no se declara: exigirla sería un guard que falla
 * por motivos de tipografía, no de semántica.
 *
 * Las etiquetas son boilerplate bancario, no PII — misma clase que `etiquetasTotales` de
 * `pdf-estado` — y hay un test que las pasa por `anclaEsSegura` para que eso no dependa
 * de que alguien se acuerde de revisarlo.
 */
export const PERFIL_MSI_AMEX = {
  id: "amex-msi",
  // El PERFIL DE ESTADO (`claveDePerfil` de `perfil-de-artefacto`) cuyos documentos lee este lector.
  // Es OTRO nombre que el `id`: compararlos directo (como hacía el constructor de pagos) da «sin
  // lector» siempre, en silencio.
  perfilDeEstado: "amex",
  firma: "TXT|DD|TXT|IMPORTE|PORCENTAJE|IMPORTE|DD|TXT|DD|IMPORTE",
  columnas: {
    dia_original: -10,
    mes_original: -8,
    monto_original: -7,
    tasa_anual: -6,
    saldo_pendiente: -5,
    parcialidad_en_curso: -4,
    plazo: -2,
    mensualidad: -1,
  },
  encabezado: {
    dia_original: "fecha original",
    monto_original: "monto original",
    tasa_anual: "tasa de interes anual",
    saldo_pendiente: "saldo pendiente",
    plazo: "numero de mensualidad",
    mensualidad: "monto total a pagar",
  },
  tolerancia_centavos: 50,
  // cuánto arriba de la primera fila de datos se busca el encabezado, en puntos PDF
  ventana_encabezado: 60,
};

export function perfilesMsiDisponibles() {
  return [PERFIL_MSI_AMEX.id];
}

/** Los perfiles de ESTADO (`claveDePerfil`) que tienen lector de promociones: la pregunta de quien parte de una carpeta. */
export function perfilesDeEstadoConMsi() {
  return [PERFIL_MSI_AMEX.perfilDeEstado];
}

const PERFILES_MSI = { [PERFIL_MSI_AMEX.id]: PERFIL_MSI_AMEX };

export function perfilMsi(id) {
  return PERFILES_MSI[id] || null;
}

/** Token en un offset negativo. `-1` = último. */
function enOffset(arr, off) {
  return arr[arr.length + off];
}

/**
 * Filas de la tabla, con las palabras posicionadas intactas (las necesita el encabezado).
 * @returns {Array<{pagina:number, idx:number, palabras:Array, tokens:string[]}>}
 */
export function filasCandidatas(paginas, perfil = PERFIL_MSI_AMEX) {
  const out = [];
  for (const pg of paginas) {
    agruparFilas(pg.palabras).forEach((fila, idx) => {
      const tokens = fila.map((w) => w.texto);
      if (firmaFila(tokens) !== perfil.firma) return;
      out.push({ pagina: pg.numero, idx: idx + 1, palabras: fila, tokens });
    });
  }
  return out;
}

/** Banda [x, x2] que ocupa una columna, tomada de TODAS las filas de datos. */
function bandaDeColumna(filas, off) {
  const ws = filas.map((f) => enOffset(f.palabras, off));
  return { x: Math.min(...ws.map((w) => w.x)), x2: Math.max(...ws.map((w) => w.x2)) };
}

/**
 * ¿La tabla que encontramos es LA tabla? Se exige que, arriba de la primera fila de datos,
 * el banco imprima su propio encabezado ALINEADO con cada columna declarada.
 *
 * POR QUÉ ES UN GUARD Y NO UNA CURIOSIDAD: la firma de fila es una forma, y una forma la
 * puede tener otra tabla del mismo estado. Sin esta verificación, el día que el banco
 * agregue un bloque con la misma silueta lo leeríamos con estos roles y el resultado
 * cuadraría igual — la aritmética interna de OTRA tabla también cierra consigo misma.
 * La comparación es EN UNA SOLA DIRECCIÓN (el texto del encabezado CONTIENE la etiqueta),
 * la misma lección que en `pdf-anclas.resolverRegla`.
 */
export function verificarEncabezado(paginas, filas, perfil = PERFIL_MSI_AMEX) {
  if (filas.length === 0) return { ok: false, motivo: "sin-filas", faltantes: [] };
  const porPagina = new Map();
  for (const f of filas) {
    const y = enOffset(f.palabras, -1).y;
    const prev = porPagina.get(f.pagina);
    if (prev == null || y < prev) porPagina.set(f.pagina, y);
  }
  // El encabezado viene PARTIDO EN VARIOS RENGLONES ("fecha" arriba de "original"), así que
  // se junta la columna entera —todos los renglones de encabezado de esa página, de arriba
  // hacia abajo— y recién ahí se compara. Mirarlo renglón por renglón no encontraría nunca
  // una etiqueta de dos palabras: es un guard que fallaría cerrado por la razón equivocada.
  const encabezadosPorPagina = new Map();
  for (const pg of paginas) {
    const yTabla = porPagina.get(pg.numero);
    if (yTabla == null) continue;
    const filasEnc = agruparFilas(pg.palabras).filter(
      (fila) => fila[0].y < yTabla && fila[0].y > yTabla - perfil.ventana_encabezado
        && fila.every((w) => formaToken(w.texto) === "TXT"),
    );
    encabezadosPorPagina.set(pg.numero, filasEnc);
  }

  const faltantes = [];
  const columnas = {};
  for (const [rol, etiqueta] of Object.entries(perfil.encabezado)) {
    const banda = bandaDeColumna(filas, perfil.columnas[rol]);
    let visto = false;
    for (const [, filasEnc] of encabezadosPorPagina) {
      const solapan = [];
      for (const fila of filasEnc) {
        for (const w of fila) {
          if (Math.min(banda.x2, w.x2) - Math.max(banda.x, w.x) > 0) solapan.push(w);
        }
      }
      if (!solapan.length) continue;
      const texto = normalizarAncla(
        solapan.sort((a, b) => a.y - b.y || a.x - b.x).map((w) => w.texto).join(" "),
      );
      // Una sola dirección: el encabezado leído CONTIENE la etiqueta declarada. Bidireccional
      // fue un error medido en `pdf-anclas.resolverRegla` y no hay por qué repetirlo.
      if (texto.includes(etiqueta)) { visto = true; break; }
    }
    columnas[rol] = visto;
    if (!visto) faltantes.push(rol);
  }
  return { ok: faltantes.length === 0, columnas, faltantes };
}

/** Una fila cruda → promo, o el motivo por el que no. Sin efectos, sin imprimir nada. */
export function leerFila(tokens, perfil = PERFIL_MSI_AMEX) {
  const c = perfil.columnas;
  const promo = {
    descripcion: tokens.slice(0, tokens.length - 10).join(" ").trim(),
    dia_original: Number(enOffset(tokens, c.dia_original)),
    mes_original: String(enOffset(tokens, c.mes_original)),
    monto_original_centavos: parseImporteACentavos(enOffset(tokens, c.monto_original)),
    tasa_anual: parsePorcentaje(enOffset(tokens, c.tasa_anual)),
    saldo_centavos: parseImporteACentavos(enOffset(tokens, c.saldo_pendiente)),
    parcialidad: Number(enOffset(tokens, c.parcialidad_en_curso)),
    plazo: Number(enOffset(tokens, c.plazo)),
    mensualidad_centavos: parseImporteACentavos(enOffset(tokens, c.mensualidad)),
  };
  // Guard de parseo: un campo que dice ser número y no lo es NO se deja pasar como 0.
  // Es el modo de falla que ya mordió una vez: un número que existe, es falso y no se queja.
  for (const k of ["monto_original_centavos", "saldo_centavos", "mensualidad_centavos"]) {
    if (promo[k] === null) return { ok: false, motivo: "importe-no-parseable" };
  }
  if (promo.tasa_anual === null) return { ok: false, motivo: "tasa-no-parseable" };
  if (!Number.isInteger(promo.parcialidad) || !Number.isInteger(promo.plazo)) {
    return { ok: false, motivo: "parcialidad-no-parseable" };
  }
  if (promo.descripcion === "") return { ok: false, motivo: "descripcion-vacia" };
  if (promo.plazo < 1 || promo.parcialidad < 1 || promo.parcialidad > promo.plazo) {
    return { ok: false, motivo: "parcialidad-fuera-de-rango" };
  }
  promo.restantes = promo.plazo - promo.parcialidad;
  return { ok: true, promo };
}

/**
 * Coherencia interna de UNA fila. Las dos identidades que el propio documento sostiene:
 *   monto original   = mensualidad × plazo
 *   saldo pendiente  = mensualidad × (plazo − parcialidad en curso)
 * La segunda es la que fija la DIRECCIÓN del horizonte, y por eso importa que se exija
 * fila por fila y no en agregado: un promedio que cierra tapa una fila que no.
 */
export function coherenciaDeFila(promo, tolerancia = PERFIL_MSI_AMEX.tolerancia_centavos) {
  const dOriginal = promo.monto_original_centavos - promo.mensualidad_centavos * promo.plazo;
  const dSaldo = promo.saldo_centavos - promo.mensualidad_centavos * promo.restantes;
  const fallas = [];
  if (Math.abs(dOriginal) > tolerancia) fallas.push("original-no-cuadra");
  if (Math.abs(dSaldo) > tolerancia) fallas.push("saldo-no-cuadra");
  return {
    ok: fallas.length === 0,
    fallas,
    // magnitudes en centavos: viajan en la estructura, el CLI decide si las imprime
    delta_original: dOriginal,
    delta_saldo: dSaldo,
    holgura_usada: Math.max(Math.abs(dOriginal), Math.abs(dSaldo)),
  };
}

/**
 * Páginas → promociones vigentes.
 *
 * FAIL-CLOSED, y en la dirección que importa: si una fila no cuadra se RECHAZA LA LECTURA
 * ENTERA en vez de descartar esa fila. Descartarla dejaría un compromiso afuera del
 * calendario, y el error apuntaría al lado peligroso — el titular creería que le sobra mes.
 *
 * INVARIANTE DE CONTEO (espeja `extraerMovimientos`): promos + omitidas === candidatas.
 */
export function leerPromos(paginas, { perfil = PERFIL_MSI_AMEX, tolerancia } = {}) {
  const tol = tolerancia ?? perfil.tolerancia_centavos;
  const filas = filasCandidatas(paginas, perfil);
  const meta = {
    perfil: perfil.id,
    paginas: paginas.length,
    candidatas: filas.length,
    encabezado_verificado: false,
    filas_con_holgura: 0,
    tolerancia_centavos: tol,
    reconciliado: false,
  };
  const errores = [];
  const omitidas = [];

  if (filas.length === 0) {
    errores.push({ fila: 0, motivo: "sin-tabla-de-promociones" });
    return { ok: false, promos: [], errores, omitidas, meta };
  }

  const enc = verificarEncabezado(paginas, filas, perfil);
  meta.encabezado_verificado = enc.ok;
  if (!enc.ok) {
    errores.push({ fila: 0, motivo: "encabezado-no-verificado", faltantes: enc.faltantes });
    return { ok: false, promos: [], errores, omitidas, meta };
  }

  const promos = [];
  for (const f of filas) {
    const ref = `p${f.pagina}:${f.idx}`;
    const r = leerFila(f.tokens, perfil);
    if (!r.ok) { omitidas.push({ fila: ref, motivo: r.motivo }); continue; }
    const co = coherenciaDeFila(r.promo, tol);
    if (!co.ok) { errores.push({ fila: ref, motivo: co.fallas.join("+") }); continue; }
    if (co.holgura_usada > 1) meta.filas_con_holgura += 1;
    promos.push({ ...r.promo, ref });
  }

  // Una fila que no se pudo leer NO se descarta con una nota al pie. Descartarla sacaría un
  // compromiso del calendario, y el error caería del lado peligroso: mes con más aire del
  // que hay. `omitidas` queda para decir CUÁL fila y por qué, pero la lectura se rechaza.
  if (omitidas.length) errores.push({ fila: 0, motivo: "filas-omitidas", n: omitidas.length });
  if (errores.length) return { ok: false, promos: [], errores, omitidas, meta };

  meta.reconciliado = promos.length + omitidas.length === meta.candidatas;
  if (!meta.reconciliado) {
    errores.push({ fila: 0, motivo: "conteo-no-reconcilia" });
    return { ok: false, promos: [], errores, omitidas, meta };
  }
  return { ok: true, promos, errores, omitidas, meta };
}

/**
 * ¿Esta firma de fila puede ser una tabla tabular con dinero? Filtro grueso para descubrir
 * emisores nuevos: no afirma nada sobre QUÉ tabla es — eso lo dice el encabezado.
 */
export function esCandidataATabla(firma, { minImportes = 2 } = {}) {
  return (String(firma).match(/IMPORTE/g) || []).length >= minImportes;
}

/**
 * Distribución de firmas a través de VARIOS estados del mismo emisor.
 *
 * LA SEÑAL QUE IMPORTA no es cuántas filas tiene una firma, sino **en cuántos meses
 * aparece**. Una tabla de verdad la imprime el banco todos los meses; el ruido de OCR y las
 * coincidencias de una página suelta no se repiten. Por eso el orden es por `archivos`
 * primero y por `filas` después.
 *
 * Está acá y no en el CLI a propósito: lo que vive en el CLI no lo cubre ningún test, y ese
 * error ya se pagó dos veces en este repo (el `excl` muerto del tablero, el emisor por
 * default de `señalar`).
 *
 * @param {Array<Map<string,number>|Record<string,number>>} porArchivo una entrada por estado
 */
export function distribucionDeFirmas(porArchivo, { minImportes = 2 } = {}) {
  const acc = new Map();
  for (const firmas of porArchivo) {
    const pares = firmas instanceof Map ? [...firmas.entries()] : Object.entries(firmas || {});
    for (const [firma, n] of pares) {
      if (!(n > 0)) continue;
      if (!acc.has(firma)) acc.set(firma, { firma, archivos: 0, filas: 0 });
      const g = acc.get(firma);
      g.archivos += 1;
      g.filas += n;
    }
  }
  return [...acc.values()]
    .filter((g) => esCandidataATabla(g.firma, { minImportes }))
    .sort((a, b) => b.archivos - a.archivos || b.filas - a.filas || a.firma.localeCompare(b.firma));
}

/**
 * Censo de FORMAS de token de un documento. Cero contenido: sólo cuántos hay de cada clase.
 *
 * POR QUÉ EXISTE: "no encontré la tabla" y "no estoy reconociendo los montos" producen
 * exactamente la misma salida —firmas pobres, pocas filas candidatas— y llevan a conclusiones
 * opuestas. Sobre un PDF de imagen leído por OCR, la segunda es la hipótesis probable: el
 * OCR confunde `.` con `,` y `0` con `O`, y ahí un importe deja de parsear y la tabla que lo
 * contenía se vuelve invisible. Sin este censo, la ausencia de evidencia se lee como
 * evidencia de ausencia.
 *
 * `casi_importes` = tokens con dígitos y separador que NO parsean como importe, agrupados
 * por el MOTIVO por el que fallan. Es el número que distingue las dos hipótesis.
 */
export function censoDeFormas(paginas) {
  const formas = { TXT: 0, NUM: 0, DD: 0, IMPORTE: 0, PORCENTAJE: 0 };
  const casi = { coma_decimal: 0, miles_sin_decimal: 0, con_letras: 0, otro: 0 };
  let total = 0;
  for (const pg of paginas) {
    for (const w of pg.palabras) {
      const t = String(w.texto);
      total += 1;
      const f = formaToken(t);
      formas[f] = (formas[f] || 0) + 1;
      if (f === "IMPORTE" || f === "PORCENTAJE" || f === "DD" || f === "NUM") continue;
      if (!/\d/.test(t)) continue;
      const limpio = t.replace(/[$\s]/g, "");
      // Un "casi-importe" tiene que PARECER un monto roto, no cualquier cosa con dígitos.
      // Sin filtro la bolsa se llena de fechas (`19/07/26`, `2026-07`) y de códigos: medido
      // sobre un Amex con capa de texto LIMPIA daba 26 falsos positivos contra 89 importes
      // bien leídos, y con eso el veredicto de "no concluyente" se dispara solo. Un guard
      // que grita siempre es un guard apagado.
      //
      // Dos condiciones, las dos necesarias:
      //   1. sólo dígitos, separadores y las letras que el OCR confunde (O/o→0, l/I→1, S→5)
      //   2. tiene CENTAVOS (termina en separador + dos dígitos) o está agrupado de a miles
      // "1.2" no pasa: es number-like, pero ningún banco imprime un monto así.
      if (!/^-?[\dOolIS.,]+-?$/.test(limpio)) continue;
      const confusas = /[OolIS]/.test(limpio);
      const numerico = limpio.replace(/[Oo]/g, "0").replace(/[lI]/g, "1").replace(/S/g, "5");
      const agrupado = /^-?\d{1,3}(?:,\d{3})+-?$/.test(numerico);
      if (!/[.,]\d{2}-?$/.test(numerico) && !agrupado) continue;
      if (confusas) casi.con_letras += 1;
      else if (/^-?\d{1,3}(?:[.\s]\d{3})*,\d{2}-?$/.test(numerico)) casi.coma_decimal += 1;
      else if (agrupado) casi.miles_sin_decimal += 1;
      else casi.otro += 1;
    }
  }
  const casi_total = Object.values(casi).reduce((a, b) => a + b, 0);
  return {
    total,
    formas,
    casi_importes: casi,
    casi_total,
    // Sospecha = se cayeron TANTOS como los que se leyeron (o más), y son al menos unos
    // cuantos. El piso de 3 evita gritar por dos tokens raros; la comparación contra
    // IMPORTE es lo que importa: un documento con cero importes reconocidos y varios
    // caídos no está diciendo "no hay tabla", está diciendo "no te estoy leyendo".
    sospecha_de_lectura: casi_total >= 3 && casi_total >= formas.IMPORTE,
  };
}

/**
 * ¿Alguna firma de estos estados coincide con un perfil YA declarado?
 *
 * POR QUÉ SE PREGUNTA UNA SOLA VEZ, AL FINAL, y no archivo por archivo: preguntarle a un
 * estado de Santander cuántas filas tiene con la firma de Amex da cero SIEMPRE, y ese cero
 * no significa "no hay tabla" sino "le pregunté por el banco equivocado". Peor: imprime el
 * nombre del otro emisor en cada renglón, que es exactamente cómo se lee un tablero que
 * cree estar mirando otra cosa. La pregunta útil es "¿esto ya lo sé leer?", y se contesta
 * una vez sobre el conjunto.
 *
 * @param {Array<Map<string,number>|Record<string,number>>} porArchivo una entrada por estado
 */
export function coincidenciaConPerfiles(porArchivo, perfiles = Object.values(PERFILES_MSI)) {
  return perfiles.map((p) => {
    let archivos = 0;
    let filas = 0;
    for (const f of porArchivo) {
      const n = (f instanceof Map ? f.get(p.firma) : f?.[p.firma]) || 0;
      if (n > 0) { archivos += 1; filas += n; }
    }
    return { perfil: p.id, archivos, filas, reconocido: archivos > 0 };
  });
}

/** Identidad de una promo A TRAVÉS de estados: descripción + fecha de compra. */
export function claveDePromo(promo) {
  return `${normalizarAncla(promo.descripcion)}|${promo.dia_original}|${String(promo.mes_original).slice(0, 3).toLowerCase()}`;
}

/** Distancia en meses entre dos periodos `YYYY-MM`. */
export function distanciaEnMeses(a, b) {
  const [aa, am] = String(a).split("-").map(Number);
  const [ba, bm] = String(b).split("-").map(Number);
  return (ba - aa) * 12 + (bm - am);
}

/**
 * LA FALSACIÓN de la dirección del horizonte. Recibe la lectura de VARIOS estados y sigue
 * cada promoción a través del tiempo: la parcialidad en curso tiene que AVANZAR exactamente
 * un lugar por mes transcurrido.
 *
 * Si la columna que estamos leyendo como "la que va" fuera en realidad "las que faltan",
 * decrecería, y esto lo diría. Es la única prueba que puede refutar la dirección: la
 * coherencia interna de una fila sola no distingue las dos lecturas.
 *
 * @param {Array<{periodo:string, promos:Array}>} estados
 */
export function avanceEntreEstados(estados) {
  const orden = [...estados].sort((a, b) => a.periodo.localeCompare(b.periodo));
  const porClave = new Map();
  for (const e of orden) {
    for (const p of e.promos) {
      const k = claveDePromo(p);
      if (!porClave.has(k)) porClave.set(k, []);
      porClave.get(k).push({ periodo: e.periodo, parcialidad: p.parcialidad, plazo: p.plazo });
    }
  }
  const violaciones = [];
  let seguidas = 0;
  let transiciones = 0;
  for (const [, apariciones] of porClave) {
    if (apariciones.length < 2) continue;
    seguidas += 1;
    for (let i = 1; i < apariciones.length; i++) {
      const a = apariciones[i - 1];
      const b = apariciones[i];
      transiciones += 1;
      const meses = distanciaEnMeses(a.periodo, b.periodo);
      if (b.parcialidad - a.parcialidad !== meses) {
        violaciones.push({ de: a.periodo, a: b.periodo, esperado: meses, observado: b.parcialidad - a.parcialidad });
      }
      if (b.plazo !== a.plazo) {
        violaciones.push({ de: a.periodo, a: b.periodo, motivo: "plazo-cambio" });
      }
    }
  }
  return {
    ok: violaciones.length === 0 && transiciones > 0,
    promos_seguidas: seguidas,
    transiciones,
    violaciones,
    // sin transiciones no hay nada que refutar: NO es un verde
    concluyente: transiciones > 0,
  };
}

/**
 * Calendario de liberación: qué se paga cada mes que VIENE, y cuándo se libera cada peso.
 *
 * El estado del periodo P ya cobró la parcialidad en curso. Las `restantes` se cobran en
 * los estados P+1 … P+restantes. Una promo con `restantes === 0` no aporta a ningún mes
 * futuro: ya terminó, y aparece en el estado sólo como cierre.
 */
export function calendario(promos, periodo, { horizonte, tolerancia_reconciliacion = PERFIL_MSI_AMEX.tolerancia_centavos } = {}) {
  const maxR = promos.reduce((a, p) => Math.max(a, p.restantes), 0);
  const n = horizonte ?? maxR;
  const meses = [];
  let m = periodo;
  for (let i = 1; i <= n; i++) {
    m = mesSiguiente(m);
    const vivas = promos.filter((p) => p.restantes >= i);
    meses.push({
      periodo: m,
      centavos: vivas.reduce((a, p) => a + p.mensualidad_centavos, 0),
      promos: vivas.length,
      // las que se apagan JUSTO en este mes: es el dato de "en qué mes se libera"
      liberan: promos.filter((p) => p.restantes === i).length,
      centavos_que_liberan: promos.filter((p) => p.restantes === i)
        .reduce((a, p) => a + p.mensualidad_centavos, 0),
    });
  }
  // DOS NÚMEROS QUE MIDEN LO MISMO POR CAMINOS DISTINTOS, y hay que decir cuándo difieren.
  //   suma de los meses = mensualidad × restantes  → DERIVADO por nosotros
  //   saldo total       = lo que el banco DECLARA  → el que manda
  // En la última parcialidad el banco ajusta centavos, así que un delta chico es esperable.
  // Dejarlos impresos uno al lado del otro sin explicar la diferencia sería un descuadre
  // que existe, es real y no se queja — el modo de falla que este repo persigue.
  const suma = meses.reduce((a, m) => a + m.centavos, 0);
  const declarado = promos.reduce((a, p) => a + p.saldo_centavos, 0);
  const delta = suma - declarado;
  const techo = Math.max(1, tolerancia_reconciliacion) * Math.max(1, promos.length);
  return {
    desde: periodo,
    meses,
    ultimo_mes_comprometido: meses.length ? meses[meses.length - 1].periodo : null,
    total_comprometido_centavos: declarado,
    promos_vivas: promos.filter((p) => p.restantes > 0).length,
    promos_cerradas: promos.filter((p) => p.restantes === 0).length,
    reconciliacion: {
      suma_meses_centavos: suma,
      total_declarado_centavos: declarado,
      delta_centavos: delta,
      // dentro del techo = redondeo del banco. Fuera = otra cosa, y merece mirarse.
      es_redondeo: Math.abs(delta) <= techo,
      techo_centavos: techo,
    },
  };
}
