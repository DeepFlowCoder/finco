-- 0019_quincena_y_ventana.sql — el ingreso deja de asumir que se cobra UNA vez al mes, y el
-- fondo de ahorro puede decir CUÁNDO se dispone (SPEC-PL§E1 enmienda 2026-09-05, §E2 idem).
--
-- POR QUÉ EXISTE. `ingreso` tenía `dia_pago` (un entero 1-31) y nada más, así que un sueldo
-- QUINCENAL —dos entradas al mes, en dos días distintos— sólo se podía declarar a medias.
-- Poner un solo día no aproxima: DECLARA un calendario que no existe, y la mitad de las
-- entradas caen el día equivocado. El campo que faltaba no es el segundo día: es el que dice
-- CUÁNTOS días hay que esperar. Sin él, `dia_pago = 15` y silencio son indistinguibles de
-- "le pagan el 15 y ya", que es justo la lectura equivocada.
--
-- ADITIVA y NULLABLE, las tres. Ninguna fila existente cambia de valor, ninguna lectura previa
-- deja de funcionar, no hay backfill. NULL = NO DECLARADO, y el lector lo declara ausente
-- (`calendarioDePago`, perfil-laboral.mjs) en vez de suponer `mensual`: suponer mensual para
-- alguien a quien le pagan por quincena es exactamente el defecto que esta migración cierra.
-- Reversión = ignorar las columnas.
--
-- `ingreso` y `prestacion` están en TABLAS_MODELO: `persistirModelo` las BORRA y re-inserta en
-- cada re-proyección, así que estos valores entran por el INSERT de la proyección (mismo
-- criterio que 0012/0016), NUNCA por un UPDATE suelto que moriría en el próximo set-*.
--
-- Los VOCABULARIOS siguen sin ser CHECK del schema (misma razón que 0018): viven en
-- `scripts/lib/perfil-laboral.mjs`, donde el rechazo puede NOMBRAR la categoría y listar lo
-- válido. Un CHECK de sqlite aborta con "constraint failed" y no dice cuál era la palabra buena.

-- Periodicidad del pago: 'mensual' | 'quincenal' (vocabulario cerrado, PERIODICIDADES_PAGO).
-- FUERA a propósito: 'catorcenal' y 'semanal'. No son ciclos de DÍA DEL MES —se anclan a una
-- fecha y corren cada 14/7 días—, así que meterlas en un modelo cuyos días son días del mes
-- sería declarar un calendario que tampoco existe. El día que hagan falta piden otra forma
-- (fecha ancla + largo del ciclo), no otro valor de esta lista.
ALTER TABLE ingreso ADD COLUMN periodicidad_pago TEXT;

-- El SEGUNDO día de la quincena (1-31). Bajo 'quincenal', `dia_pago` es el PRIMERO y éste el
-- segundo; los dos son obligatorios y tienen que ser DISTINTOS (validarIngreso). Bajo
-- 'mensual' no se declara: un segundo día que nadie lee sería un número que no se queja.
ALTER TABLE ingreso ADD COLUMN dia_pago_2 INTEGER;

-- La VENTANA de disposición de una prestación que acumula: los meses del año en que el dinero
-- ya acumulado se puede sacar, como lista de `MM` separados por coma (ej. `12,01`).
--
-- No reemplaza a `disponibilidad`, la divide: los MESES tienen forma y se declaran acá; las
-- CONDICIONES ("al salir de la empresa", "martes y jueves") no la tienen y siguen en el texto
-- descriptivo. Un campo con forma guardado como texto libre es la lección `tasa =
-- "LA_QUE_VISTE"`; un campo sin forma metido a la fuerza en una estructura es peor.
ALTER TABLE prestacion ADD COLUMN dispone_en TEXT;
