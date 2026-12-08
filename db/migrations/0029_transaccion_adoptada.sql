-- 0029_transaccion_adoptada.sql — un movimiento ADOPTADO de otra tabla del documento no es igual
-- que uno leído del desglose, y el ledger tiene que saberlo (SPEC-F2§H1, arreglo C3; decisión del
-- capitán 2026-10-05).
--
-- POR QUÉ EXISTE. En hsbc el `TOTAL CARGOS` del pie cuenta COMPLETA la compra NUEVA a meses del
-- periodo, y en algunos meses el banco la imprime SÓLO en la tabla «A) COMPRAS Y CARGOS DIFERIDOS
-- A MESES SIN INTERESES», no en la tabla C que el lector lee. Desde `compras-nuevas-a-meses.mjs`
-- ese renglón («1 de N», por su MONTO ORIGINAL) puede entrar al mes como CARGO, pero sólo si con él
-- el mes cuadra EXACTO y cierran los dos lados. Es legítimo —lo leyó el OCR del propio documento y
-- lo confirmó el pie—, pero NO es lo mismo que un renglón del desglose: salió de una tabla que el
-- pie no encabeza, y entró porque el cuadre lo pidió. Sin esta columna quedaría indistinguible de
-- sus vecinas, y la pregunta «¿cuáles de mis movimientos no salieron del desglose?» no tendría
-- respuesta — el mismo defecto que la 0021 nombró para las filas reconstruidas.
--
-- UNA COLUMNA Y NO DOS, a propósito y al revés que la 0021: allá las dos mitades de la fila venían
-- de fuentes independientes (la cadena de saldo y el renglón descartado) y un solo campo habría
-- borrado esa propiedad. Acá la fila entera —fecha, descripción y monto— sale de UN renglón de la
-- tabla A; partirla en dos inventaría una independencia que no hay.
--
-- ADITIVA y NULLABLE. Ninguna fila existente cambia, no hay backfill. NULL = se leyó del desglose
-- que el pie totaliza, que es lo que fueron todas las transacciones hasta hoy. La marca es la
-- EXCEPCIÓN. Reversión = ignorar la columna.
--
-- NO TOCA `linea_hash`: `lineHash` lee origen, ordinal, fecha, descripción y monto por NOMBRE, así
-- que la idempotencia de la re-ingesta queda igual. Y no participa del UNIQUE: la fila no es otra
-- por haberse adoptado.
--
-- El vocabulario vive en `scripts/lib/compras-nuevas-a-meses.mjs` (`ADOPTADAS_DE`), no en un
-- CHECK: misma razón que 0018-0021 — un rechazo de sqlite dice «constraint failed» y no puede
-- nombrar de dónde sí puede salir una fila.

-- De qué tabla del documento salió este movimiento cuando NO salió del desglose: hoy 'tabla-a-meses'.
ALTER TABLE transaccion ADD COLUMN adoptada_de TEXT;

-- La pregunta barata: cuáles se adoptaron. Parcial, porque la respuesta normal es "ninguno".
CREATE INDEX IF NOT EXISTS ix_transaccion_adoptada
  ON transaccion(adoptada_de)
  WHERE adoptada_de IS NOT NULL;
