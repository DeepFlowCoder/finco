-- 0021_transaccion_reconstruida.sql — un movimiento RECONSTRUIDO no es igual que uno LEÍDO, y
-- el ledger tiene que saberlo (SPEC-F2§DL-R).
--
-- POR QUÉ EXISTE. Desde el carril de reconstrucción (`scripts/lib/fila-reconstruida.mjs`) una
-- fila que el OCR perdió entera puede volver al mes: su IMPORTE lo aporta el salto del saldo
-- corrido del propio documento y el RESTO de la fila —fecha y descripción— es lo que el
-- extractor SÍ leyó antes de descartarla. Es legítimo, y pasa por el mismo cuadre exacto que
-- todo lo demás. Pero NO es lo mismo que un renglón que se leyó: nadie leyó su monto. Sin estas
-- columnas ese movimiento quedaría en `transaccion` indistinguible de sus vecinos, y la
-- pregunta que una sesión futura tiene todo el derecho a hacer —«¿cuáles de mis movimientos no
-- se leyeron, se dedujeron?»— no tendría respuesta. Un dato deducido que se hace pasar por leído
-- es exactamente la clase de defecto que este repo persigue: el que no se queja.
--
-- SON DOS COLUMNAS Y NO UNA, A PROPÓSITO. Lo que vuelve legítima una reconstrucción es que las
-- dos mitades vengan de fuentes que NO dependen la una de la otra: si las dos salieran del mismo
-- lugar, sería una lectura sola disfrazada de corroboración. Un solo campo `reconstruida = 1`
-- borraría justo esa propiedad — diría QUE se dedujo y perdería CON QUÉ. Cada columna nombra su
-- mitad, y el día que aparezca otro proponente para alguna de las dos, se ve en la columna.
--
-- ADITIVAS y NULLABLES las dos. Ninguna fila existente cambia de valor, ninguna lectura previa
-- deja de funcionar, no hay backfill. NULL = se LEYÓ del documento, que es lo que fueron todas
-- las transacciones hasta hoy y lo que serán casi todas siempre. Acá el default sí es honesto y
-- no es un `?? "gasto-real"` disfrazado: la ausencia de marca describe el caso normal, y la
-- marca es la EXCEPCIÓN que se agrega. Reversión = ignorar las columnas.
--
-- NO TOCAN `linea_hash`. `lineHash` (`scripts/lib/ingesta.mjs`) mezcla origen, ordinal, fecha,
-- descripción y monto, leídos POR NOMBRE: dos columnas más no cambian ni un hash, así que la
-- idempotencia de la re-ingesta queda igual. Y no participan del UNIQUE por la misma razón —
-- una fila no es "otra fila" por haberse reconstruido: es la misma fila del mismo documento.
--
-- El vocabulario de los dos campos vive en `scripts/lib/fila-reconstruida.mjs` (`IMPORTE_POR`,
-- `RESTO_POR`), no en un CHECK: misma razón que 0018/0019/0020 — un rechazo de sqlite dice
-- "constraint failed" y no puede nombrar quién sí puede firmar cada mitad.

-- Quién aportó el IMPORTE de esta fila cuando NO se pudo leer: hoy 'cadena-de-saldo' (el salto
-- del saldo corrido que el propio estado imprime, con los dos saldos del paso corroborados).
ALTER TABLE transaccion ADD COLUMN reconstruida_importe_por TEXT;

-- De dónde salió el RESTO de la fila —fecha y descripción—: hoy 'fila-descartada' (lo que el
-- extractor leyó del renglón antes de descartarlo por `importe-no-parseable`).
ALTER TABLE transaccion ADD COLUMN reconstruida_resto_por TEXT;

-- Y el índice que vuelve barata LA PREGUNTA: cuáles de mis movimientos se dedujeron. Parcial,
-- porque la respuesta normal es "ninguno" y un índice completo sobre una columna casi toda NULL
-- sería peso muerto.
CREATE INDEX IF NOT EXISTS ix_transaccion_reconstruida
  ON transaccion(reconstruida_importe_por)
  WHERE reconstruida_importe_por IS NOT NULL;
