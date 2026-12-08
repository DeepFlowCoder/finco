-- 0027_aprendizaje_ingesta.sql — el registro de APRENDIZAJE del carril manual de ingesta
-- (SPEC: reporte «Carril manual de ingesta con registro de aprendizaje»).
--
-- POR QUÉ EXISTE. El carril manual deja que el capitán corrija, contra el papel, lo que el OCR
-- leyó mal o no leyó. Cada corrección exitosa es un HECHO medible sobre dónde falla la lectura
-- de un emisor, y ese hecho vale para orientar el siguiente arreglo del lector. Hasta hoy no
-- quedaba registrado en ningún lado estructurado: la huella append-only
-- (`correcciones-de-fila.log`) registra el acto, pero no agrega por CAUSA para que el resumen
-- pueda decir «de 20 correcciones, 14 fueron importe mal leído en hsbc». Esta tabla es ese
-- denominador.
--
-- PRIVACIDAD — LA AUSENCIA ES ESTRUCTURAL, NO UNA CONVENCIÓN. Son las finanzas reales del
-- capitán; el repo nunca contiene cifras reales. Por eso esta tabla NO tiene columnas de
-- importe, descripción, fecha de movimiento, token anterior, token posterior ni motivo libre:
-- sencillamente no existen, y nadie puede insertarlas sin tocar el esquema. El valor corregido
-- vive UNA sola vez, en sus tablas normales (`transaccion`, `asercion_saldo`); acá queda la
-- CAUSA y la FORMA del error, no una segunda copia del dato. Para los dos modos de lectura
-- errónea (`importe-mal-leido`, `fecha-mal-leida`) se guarda SÓLO el delta de glifos — un glifo
-- por lado o la marca de ausencia —, jamás el token completo ni su contexto: es IMPOSIBLE
-- reconstruir el token desde `delta_glifos` (probado en scripts/lib/correccion-manual.test.mjs).
--
-- APPEND-ONLY DESDE LAS SUPERFICIES DE PRODUCTO. No hay comandos de edición ni borrado: una
-- rectificación posterior agrega OTRO evento. El resumen cuenta sólo `decidido_por_capitan = 1`
-- (el aprendizaje humano), para que la doble lectura y la reconstrucción automática —que
-- conservan sus huellas— no contaminen la medición de lo que el capitán tuvo que corregir.
--
-- LAS TRES POSTCONDICIONES SON VERDADERAS EN TODA FILA. Una corrección manual sólo se persiste
-- si el conjunto pasó por el MISMO juez de siempre (`asercionSeriaPosible`, `verificarContraTotales`
-- con tolerancia CERO, y los dos lados de la composición). Una negativa pertenece al diagnóstico
-- efímero, no al corpus de correcciones exitosas; por eso `asercion_posible`, `cuadre_exacto` y
-- `composicion_cierra` llevan CHECK que las obliga a 1. Igual `fuente_estado` (el capitán leyó
-- el estado, no lo declaró de memoria) y `decidido_por_capitan`.

CREATE TABLE aprendizaje_ingesta (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  creado_en          TEXT NOT NULL,                    -- instante del acto (auditoría, no fecha financiera)
  estado_id          INTEGER NOT NULL REFERENCES estado_cuenta(id) ON DELETE CASCADE,
  perfil             TEXT NOT NULL,                    -- identificador cerrado del lector
  fila_ref           TEXT,                             -- referencia opaca del renglón, o NULL (sin-asercion)
  modo_fallo         TEXT NOT NULL
                     CHECK (modo_fallo IN ('fila-ausente', 'importe-mal-leido', 'fecha-mal-leida', 'sin-asercion')),
  operacion          TEXT NOT NULL CHECK (operacion IN ('agregar', 'sustituir')),
  direccion          TEXT CHECK (direccion IN ('cargo', 'abono')),
  campo_asercion     TEXT,                             -- qué pieza no pudo leer el OCR, jamás su valor
  delta_glifos       TEXT NOT NULL DEFAULT '[]',       -- lista de cambios unitarios (JSON); SÓLO glifos cambiados
  n_cambios_glifo    INTEGER NOT NULL DEFAULT 0,
  campos_provistos   TEXT,                             -- mapa de booleanos (fila-ausente): cobertura, no datos
  fuente_estado      INTEGER NOT NULL CHECK (fuente_estado = 1),
  decidido_por_capitan INTEGER NOT NULL CHECK (decidido_por_capitan = 1),
  asercion_posible   INTEGER NOT NULL CHECK (asercion_posible = 1),
  cuadre_exacto      INTEGER NOT NULL CHECK (cuadre_exacto = 1),
  composicion_cierra INTEGER NOT NULL CHECK (composicion_cierra = 1),
  -- `delta_glifos` VACÍO para las causas que no son de lectura errónea, y con AL MENOS un
  -- cambio para las dos que sí. El juicio se hace sobre `n_cambios_glifo` (columna dedicada)
  -- para no depender de funciones JSON del motor.
  CHECK (
    (modo_fallo IN ('fila-ausente', 'sin-asercion') AND n_cambios_glifo = 0)
    OR
    (modo_fallo IN ('importe-mal-leido', 'fecha-mal-leida') AND n_cambios_glifo >= 1)
  )
);

-- El resumen agrega por `modo_fallo` y cruza por `perfil`; el índice hace barato el
-- denominador del aprendizaje.
CREATE INDEX IF NOT EXISTS ix_aprendizaje_ingesta_modo ON aprendizaje_ingesta(modo_fallo);
