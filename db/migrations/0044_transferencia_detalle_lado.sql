-- 0044_transferencia_detalle_lado.sql — el REMITENTE de una entrada SPEI de `santander-débito`
-- (decisión del capitán 2026-10-14, opción (a) del informe `finanzas-entradas-estado-sin-leer`;
-- recibo 0332).
--
-- 0043 guardaba la cola de una transferencia de SALIDA (el beneficiario). El estado también la
-- imprime DEBAJO de una ENTRADA: `RECIBIDO DE <banco>` · `DE LA CUENTA …` · `DEL CLIENTE
-- <nombre>` — el remitente. Las mismas columnas la guardan (`beneficiario` ES quien pone el
-- nombre en la cola: quien recibe en una salida, quien manda en una entrada); esta columna dice
-- de qué lado cayó la transferencia, para que ninguna superficie confunda al que manda con el
-- que recibe ni cuente una entrada como «salida con detalle».
--
-- ADITIVA con backfill por DEFAULT: las filas de 0043 son todas salidas, así que `DEFAULT
-- 'salida'` las declara bien y ninguna cambia de valor. Clase CERRADA por CHECK. Reversión = la
-- columna se ignora.

ALTER TABLE transferencia_detalle ADD COLUMN lado TEXT NOT NULL DEFAULT 'salida' CHECK (lado IN ('salida', 'entrada'));
