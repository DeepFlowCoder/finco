// pdf-estado/amex — perfil de American Express.

import { esMovimientoGenerico } from "./fechas.mjs";
import { agruparFilas } from "./paginas.mjs";
import { formaToken, normalizarTexto } from "./tokens.mjs";
  // SPEC-F2§B3 + §B3a — el resumen de Amex NO es same-row: es una TABLA horizontal (fila de
  // encabezados + fila de 5 valores). `formaTotales: "tabla"` activa el modo tabla-resumen de
  // extraerTotales; el mapeo columna→campo lo derivan las ETIQUETAS del encabezado alineadas por
  // posición horizontal, no el orden. Calibrado contra los 8 PDFs reales (leak-safe): las 5
  // columnas son saldo anterior · créditos/pagos · nuevos cargos · pago para no generar intereses
  // · pago mínimo. Identidad interna verificada 8/8: saldo_anterior − pagos + nuevos_cargos =
  // pago_no_intereses (= saldo al corte) — un swap de columnas la rompe.
export const AMEX = {
    id: "amex",
    signo: -1,
    minTokens: 3,
    corte: 19, // día de corte del emisor; --corte lo pisa
    convencionSaldo: "deuda",
    // SPEC-finanzas§calendario-pagos (ENMIENDA 2026-10-06, D9) — QUÉ ES `saldo_cierre` en este
    // documento: la columna «pago para no generar intereses» (la tabla de abajo), o sea lo
    // REVOLVENTE, SIN el diferido a meses. Ver `CIERRES` en `tres-numeros.mjs`.
    cierreEs: "pngi",
    // SPEC-F2§B3d — tolerancia de REDONDEO para el cuadre de movimientos. Las conversiones FX
    // redondean al centavo por transacción; medido sobre los 8 reales, el descuadre residual real
    // salta a >500¢, así que 50¢ separa el redondeo del residuo sin enmascarar nada (3 meses dan
    // delta=0 exacto, uno da 2¢ de redondeo FX, los otros 4 dan >500¢ = residual explicable).
    tolerancia_centavos: 50,
    esMovimiento(tokens) { return esMovimientoGenerico(tokens, this.minTokens); },
    // SPEC-F2§B8 — activa el rescate de la fila-crédito sin día (amex-only; `generico` intacto).
    capturaCreditoSinDia: true,
    formaTotales: "tabla",
    tablaResumen: {
      // regex (sobre texto NORMALIZADO: sin acentos, minúsculas) que localiza la fila de encabezados
      header: /saldo anterior creditos cargos/,
      headerFilas: 2, // combina la fila que matchea + (headerFilas-1) filas de encabezado arriba
      minImportes: 4, // la fila de valores trae ≥ esto de importes
      tol: 40, // umbral de ALINEACIÓN horizontal etiqueta↔valor (bbox px). Load-bearing: §B3a lo sabotea.
      // orden = prioridad; `campo: null` ⇒ columna DESCARTADA con nombre (citada en el recibo).
      columnas: [
        { campo: "saldo_anterior", nombre: "saldo anterior", etiqueta: /saldo anterior/ },
        { campo: "pagos", nombre: "pagos y creditos", etiqueta: /credito/ },
        { campo: "cargos", nombre: "nuevos cargos", etiqueta: /nuevos cargos|(^| )cargos( |$)/ },
        { campo: "saldo_cierre", nombre: "pago para no generar intereses", etiqueta: /generar/ },
        { campo: null, nombre: "pago minimo", etiqueta: /minimo/ },
      ],
    },
    // el modo tabla compone los mismos campos que espera verificarContraTotales (cargos, pagos)
    // y persistirAsercionDeIngesta (saldo_anterior, saldo_cierre). etiquetasTotales queda por
    // compat de introspección; el modo tabla NO usa el camino same-row.
    etiquetasTotales: { saldo_anterior: /saldo anterior/, pagos: /credito/, cargos: /cargos/, saldo_cierre: /no generar/ },
    // SPEC-F2§B3b — TABLA DE COMPOSICIÓN de movimientos. Cada fila capturada se clasifica por su
    // ancla (primera regla que matchea; `ancla: null` = default). Firma: +1 crédito · −1 cargo.
    // Reglas PROBADAS contra el documento, no calibradas:
    //  · pago/credito → +1: la firma que satisface la ecuación de encadenamiento de F1, citando la
    //    columna "pagos y créditos" del resumen. Anclas CALIBRADAS contra los PDFs reales (jamás de
    //    memoria): `gracias por su pago` (amex principal) · `bonificacion` · y las DOS etiquetas de
    //    crédito de amex/Amex2 que el diagnóstico 0094 NO distinguió y que estaban cayendo a cargo:
    //    `pago recibido gracias` (el pago del tarjetahabiente adicional) y `credito por redencion mr`
    //    (recompensas MR aplicadas). NO `/pago/` suelto (matchearía `mercadopago*`, que es un CARGO),
    //    NI `/redencion/` suelto (matchearía `servicio de facturacion por redencion`, que es cargo/cero).
    //  · subtotal-capturado → excluir: no es transacción del detalle; se cuenta CON NOMBRE.
    //  · moneda-extranjera → −1, importe = ÚLTIMO (MXN): en la fila FX el importe en MN va a la
    //    derecha (última columna); el USD y el TC quedan a su izquierda. Probado: de 576 filas
    //    sólo 1 trae 2 importes, y el MXN es el último (parseImporte toma el último token).
    //  · cargo-financiero → −1: la identidad interna (recibo 0057) probó que `nuevos_cargos` es el
    //    total COMPLETO de cargos ⇒ comisiones/intereses/IVA están DENTRO ⇒ se INCLUYEN (excluirlos
    //    rompería el cuadre). El sub-chequeo Σ-por-clase vs nuevos_cargos lo verifica en el recibo.
    //  · msi/diferido → −1: cargo del periodo (si estuviera fuera de nuevos_cargos, la identidad no
    //    habría cerrado). El residual de compras MSI diferidas SIN ancla se reporta explicable.
    //  · credito-diferimiento → +1: SPEC-F2§B3d — el crédito del auto-diferido (dato contractual del
    //    dueño). La compra completa entra como cargo y esta fila la NETEA; queda el 1/3 en
    //    nuevos_cargos. Ancla CALIBRADA contra los 8 PDFs (jamás de memoria): "monto a diferir meses"
    //    (×11) y "a diferir meses en" (×2) ⇒ /a diferir/. El bug que la parió: `/diferid/` NO matchea
    //    "diferiR" — una clase que casi-matchea caía SILENCIOSA al default (cargo). El canario CR
    //    (dry-run) vigila que no vuelva a morir callada.
    //  · transaccion-comun → −1 (default).
    composicionMovimientos: [
      { clase: "pago/credito", ancla: /gracias por su pago|bonificacion|pago recibido|credito por redencion/, accion: "incluir", firma: 1 },
      { clase: "credito-diferimiento", ancla: /a diferir/, accion: "incluir", firma: 1 },
      { clase: "subtotal-capturado", ancla: /^total |^subtotal |total de las transacciones|importe total de las operaciones/, accion: "excluir" },
      { clase: "moneda-extranjera", ancla: /(^| )mn( |$)|dolar|u s a| tc /, accion: "incluir", firma: -1, importe: "ultimo-mxn" },
      { clase: "cargo-financiero", ancla: /comision|interes|iva|impuesto|anualidad|cuota anual/, accion: "incluir", firma: -1 },
      // SPEC-F2§B9 (poda firmada, recibo 0076): se quitó la rama MUERTA `|a \d+ meses` — el ancla de
      // fila se normaliza SIN dígitos (~L383), así que "a 3 meses" llega como "a meses" y `\d+` jamás
      // matchea. Poda sum-neutral (0 filas cambian de clase, verificado en disco). Las ramas vivas quedan.
      { clase: "msi/diferido", ancla: /mensualidad|meses sin inter/, accion: "incluir", firma: -1 },
      { clase: "transaccion-comun", ancla: null, accion: "incluir", firma: -1 },
    ],
};

/**
 * SPEC-F2§B3d — cuenta los marcadores "CR" (crédito) que el documento imprime, salvo la fila de
 * LEYENDA ("CR = Crédito"). El documento trae su propia bandera de diferimiento; el canario
 * compara este conteo con las filas clasificadas como crédito para que un ancla que deje de
 * matchear no muera en silencio. LEAK-SAFE: sólo un conteo de marcadores.
 */
export function contarMarcadoresCR(paginas) {
  let n = 0;
  for (const pg of paginas) {
    for (const fila of agruparFilas(pg.palabras)) {
      const texto = normalizarTexto(fila.map((w) => w.texto).join(" "));
      if (/cr *credito|abreviacion|significado/.test(texto)) continue; // fila de leyenda, no un movimiento
      for (const w of fila) if (/^cr$/i.test(w.texto)) n++;
    }
  }
  return n;
}

/**
 * Implements: SPEC-F2§B5 — el canario CR aprende a distinguir el marcador HUÉRFANO del crédito
 * NO capturado. El diagnóstico (tmp, leak-safe) probó que el `nCR≠nCred` de §B3d dispara +N
 * TODOS los meses: los marcadores son tokens `CR` DESNUDOS que `agruparFilas` separó de su
 * movimiento adyacente (benignos). Lo que SÍ importa es la fila `CR` con IMPORTE que
 * `esMovimiento` rechazó — un crédito real perdido. Parte los marcadores en tres clases:
 *   · `en_movimiento`      → el CR vive en una fila ya capturada (esMovimiento true). Benigno.
 *   · `credito_no_capturado` → fila CR con ≥1 IMPORTE que esMovimiento NO capturó. LA ALARMA.
 *   · `huerfano`           → token CR desnudo (sin importe), no-movimiento. Marcador visual, benigno.
 * La fila de LEYENDA ("CR = Crédito") no cuenta, igual que contarMarcadoresCR. LEAK-SAFE: conteos.
 *
 * SPEC-F2§B8 — cierra el loop del canario con la captura: si se pasa `esCreditoSinDia`, una fila
 * CR-con-importe que ese predicado reconoce YA está capturada por §B8 ⇒ se cuenta `capturado_sin_dia`
 * (benigna), NO `credito_no_capturado`. Sin el predicado (llamada legacy, p. ej. `generico`) el
 * comportamiento es idéntico al de §B5 — la fila sigue alarmando (preserva §B5.1). El predicado que
 * captura y el que evalúa el canario son EL MISMO (`esCreditoSinDia`): no pueden divergir.
 * @param {Function} esMovimiento     el predicado del perfil (perfil.esMovimiento)
 * @param {Function=} esCreditoSinDiaFn  predicado §B8 (perfil.capturaCreditoSinDia ? esCreditoSinDia : null)
 */
export function clasificarMarcadoresCR(paginas, esMovimiento, esCreditoSinDiaFn = null) {
  let huerfano = 0, credito_no_capturado = 0, en_movimiento = 0, capturado_sin_dia = 0;
  for (const pg of paginas) {
    for (const fila of agruparFilas(pg.palabras)) {
      const tokens = fila.map((w) => w.texto);
      const texto = normalizarTexto(tokens.join(" "));
      if (/cr *credito|abreviacion|significado/.test(texto)) continue; // leyenda
      if (!tokens.some((t) => /^cr$/i.test(t))) continue;
      if (esMovimiento(tokens)) { en_movimiento += 1; continue; }
      if (esCreditoSinDiaFn && esCreditoSinDiaFn(tokens)) { capturado_sin_dia += 1; continue; } // §B8: capturada, benigna
      if (tokens.some((t) => formaToken(t) === "IMPORTE")) credito_no_capturado += 1;
      else huerfano += 1;
    }
  }
  return { total: huerfano + credito_no_capturado + en_movimiento + capturado_sin_dia, huerfano, credito_no_capturado, en_movimiento, capturado_sin_dia };
}
