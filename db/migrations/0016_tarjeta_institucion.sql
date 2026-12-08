-- 0016_tarjeta_institucion.sql — tarjeta declara su carpeta de estados de cuenta.
--
-- `cuenta` ya declara `institucion` (0006): el vínculo entre la entidad del modelo y la
-- carpeta bajo data/estados_cuenta/ de donde salen sus documentos. `tarjeta` no lo tenía,
-- así que una ingesta de estado de cuenta no podía saber A QUÉ tarjeta del modelo
-- correspondía el saldo de cierre que acababa de extraer, y la verificación quedaba como un
-- paso manual aparte. Esta columna cierra ese hueco: la tarjeta declara su carpeta y la
-- ingesta puede marcar su saldo verificado en el MISMO acto.
--
-- ADITIVA y NULLABLE a propósito: ninguna fila existente cambia de valor, ninguna lectura
-- previa deja de funcionar, y no hay backfill que revisar. NULL = no declarado (esa tarjeta
-- no se auto-verifica; todo lo demás sigue igual). Reversión = la columna se ignora.
--
-- `tarjeta` está en TABLAS_MODELO: persistirModelo la BORRA y re-inserta en cada
-- re-proyección. Por eso el valor entra por el INSERT de la proyección (mismo criterio que
-- 0012 para `cuenta.saldo_centavos`), NO por un UPDATE suelto que moriría en el próximo set-*.

ALTER TABLE tarjeta ADD COLUMN institucion TEXT;
