// pdf-estado — extractor puro de estados de cuenta PDF (SPEC-finanzas§ingesta, extensión PDF).
//
// ENTRADA: la salida XHTML de `pdftotext -bbox-layout` (poppler, binario de sistema).
// Este módulo NUNCA abre un PDF: es una función pura sobre TEXTO. Por eso los fixtures
// de test son XHTML sintético y NO hay un solo PDF en el árbol trackeado.
//
// POR QUÉ bbox y no `-layout`: medido sobre un estado real, `pdftotext -layout` linealiza
// el documento y deja fecha e importe en LÍNEAS DISTINTAS (0 filas recuperadas de ~34).
// Con coordenadas por palabra y agrupamiento por banda horizontal, se recuperan todas.
//
// LEAK RULE (regla de hierro, heredada del gate): errores, omitidas y diagnósticos cargan
// FILA + CATEGORÍA + FORMA, jamás el valor. Las descripciones y montos viajan dentro de la
// estructura de retorno hacia el ledger (gitignored), nunca hacia stdout.
//
// FAIL-CLOSED (FC decisión 6): mes ambiguo, orden no monótono, día inválido para el mes,
// o importe no parseable ⇒ se RECHAZA el estado entero. El costo de un falso rechazo es
// fricción; el de un ledger con basura, corrupción silenciosa.

export {
  desescapar, parsePaginas, TOL_BANDA, agruparFilas,
} from "./pdf-estado/paginas.mjs";
export {
  reunirFilaPartida, mitadesDeUnRenglon, reunirPiezaDeArriba, GLIFOS_DE_RAYA, cierreSobreRaya,
} from "./pdf-estado/reparaciones.mjs";
export {
  columnasDisputadas, columnasSantanderDebito, columnasDeLaFilaSantanderDebito, limiteDetalleSantanderDebito, columnaDeImporte, importeNoParseableSantanderDebito, extraerTotalesSantanderDebito, bandaDelBloqueSantanderDebito, DETALLE_DECLARADO_VACIO, glosaDeDetalleVacio, esRenglonDePie, detalleDeclaradoVacioSantanderDebito,
} from "./pdf-estado/santander-debito.mjs";
export {
  formaToken, firmaFila, parsePorcentaje, parseImporteACentavos,
} from "./pdf-estado/tokens.mjs";
export {
  importeConMilesConPunto, HOMOGLIFOS_MES_SANTANDER_CREDITO, mesPorHomoglifos, parseFechaSantanderCredito, formaDeFechaIlegible, filaConFechaIlegibleSantanderCredito, limiteDetalleSantanderCredito, detalleGeometricoSantanderCredito, limiteGeometricoSantanderCredito, limiteGeometricoInferido,
} from "./pdf-estado/santander-credito.mjs";
export {
  resolverFechas, resolverFechasPorCorte, parseFechaBBVA, resolverFechasExplicitas, esCreditoSinDia,
} from "./pdf-estado/fechas.mjs";
export {
  esMovimientoHSBC, extraerTotalesHSBC, TOL_COLUMNA_MONTO_HSBC, alcanceDelDesgloseHSBC, esFilaDelDesgloseHSBC, montoDelDesgloseHSBC, COLUMNA_MONTO_ORIGINAL, COLUMNA_CONTADOR_DE_PAGO, comprasNuevasAMesesHSBC, columnaDeMarcadorHSBC, bandaDelBloqueHSBC,
} from "./pdf-estado/hsbc.mjs";
export {
  SEPARACION_DE_COLUMNA, HOLGURA_DE_COLUMNA, columnasDeEncabezado, columnaLlamada, caeEnLaColumna, encabezadoDeLaTabla, seccionDeLaFila,
} from "./pdf-estado/columnas.mjs";
export {
  NOMBRE_COLUMNA_IMPORTE, MIN_RENGLONES_DE_COLUMNA, HOLGURA_DE_EJE, MAX_HUECO_DE_BANDA, MIN_COLUMNAS_CORROBORADAS, SIN_ESTRUCTURA, SIN_PARTE, ejesDeImporte, tablasDelEje, pieCierraLaTabla, encabezadoDeLaBanda, estructuraDePagina, estructuraDelDocumento, MIN_FECHADAS_EN_REJILLA, filaEnRejilla, rejillasDelDocumento, estructuraInferida, columnaDeLaFila, importesEnLaColumna,
} from "./pdf-estado/estructura.mjs";
export {
  PERFILES, perfilesDisponibles,
} from "./pdf-estado/perfiles.mjs";
export {
  extraerMovimientos,
} from "./pdf-estado/motor.mjs";
export {
  contarMarcadoresCR, clasificarMarcadoresCR,
} from "./pdf-estado/amex.mjs";
export {
  extraerTotalesTabla, extraerTotales, verificarContraTotales,
} from "./pdf-estado/totales.mjs";
export {
  limiteDetalleBBVA, extraerTotalesBBVA, leerResumenBBVA,
} from "./pdf-estado/bbva.mjs";
export {
  bandasDeTotalesSantanderCredito, extraerTotalesSantanderCredito, REDACCIONES_DE_PIE, redaccionesDePieNoReconocidas, renglonesDePie,
} from "./pdf-estado/santander-credito-pie.mjs";
export {
  TOL_COLUMNA_TOTALES, importePartidoEnTokens, MARGEN_BANDA_BLOQUE,
} from "./pdf-estado/pie-comun.mjs";
