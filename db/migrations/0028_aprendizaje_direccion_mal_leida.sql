-- 0028_aprendizaje_direccion_mal_leida.sql — la QUINTA causa cerrada del carril manual
-- (SPEC-F2§MANUAL; decisión del capitán 2026-10-04, recibo 0222).
--
-- POR QUÉ. El defecto de lectura más frecuente del historial es un ABONO leído como CARGO: el
-- documento imprime el `-` en su propia celda de signo y ningún motor lo lee. Con las cuatro
-- causas de la 0027 el carril manual no podía curarlo — `importe-mal-leido` HEREDA la dirección y
-- `fila-ausente` deja el cargo falso en el detalle. `direccion-mal-leida` invierte la dirección de
-- UNA fila existente y nada más.
--
-- POR QUÉ UNA RECONSTRUCCIÓN. La 0027 cierra el vocabulario con un CHECK, y SQLite no altera un
-- CHECK: se crea la tabla nueva, se copia, se borra la vieja y se renombra. Nada referencia a
-- `aprendizaje_ingesta`, así que el rename no toca otra tabla. Las filas existentes se copian tal
-- cual (su `ancla_de_clase` queda NULL: no aplica a las cuatro causas viejas).
--
-- LA FORMA QUE SE APRENDE, Y NADA MÁS. Para `direccion-mal-leida`:
--   · `direccion` es la dirección CORREGIDA (la del papel); la de origen es su contraria por
--     construcción, así que «de cargo a abono» se lee de UNA columna sin guardar dos;
--   · `ancla_de_clase` dice si la fila traía ancla de clase en la tabla de composición del perfil
--     (1 = su clase salió de un ancla · 0 = del default de la tabla · NULL = el perfil no
--     clasifica por tabla: en débito la dirección es la columna). Es UN bit, no la clase ni el
--     texto que matcheó;
--   · sin delta de glifos: el signo mal leído nunca llegó a ser un glifo.
-- Siguen SIN existir columnas de importe, descripción, fecha de movimiento, token ni motivo libre.

CREATE TABLE aprendizaje_ingesta_0028 (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  creado_en          TEXT NOT NULL,
  estado_id          INTEGER NOT NULL REFERENCES estado_cuenta(id) ON DELETE CASCADE,
  perfil             TEXT NOT NULL,
  fila_ref           TEXT,
  modo_fallo         TEXT NOT NULL
                     CHECK (modo_fallo IN ('fila-ausente', 'importe-mal-leido', 'fecha-mal-leida', 'sin-asercion', 'direccion-mal-leida')),
  operacion          TEXT NOT NULL CHECK (operacion IN ('agregar', 'sustituir')),
  direccion          TEXT CHECK (direccion IN ('cargo', 'abono')),
  campo_asercion     TEXT,
  delta_glifos       TEXT NOT NULL DEFAULT '[]',
  n_cambios_glifo    INTEGER NOT NULL DEFAULT 0,
  campos_provistos   TEXT,
  ancla_de_clase     INTEGER CHECK (ancla_de_clase IN (0, 1)),
  fuente_estado      INTEGER NOT NULL CHECK (fuente_estado = 1),
  decidido_por_capitan INTEGER NOT NULL CHECK (decidido_por_capitan = 1),
  asercion_posible   INTEGER NOT NULL CHECK (asercion_posible = 1),
  cuadre_exacto      INTEGER NOT NULL CHECK (cuadre_exacto = 1),
  composicion_cierra INTEGER NOT NULL CHECK (composicion_cierra = 1),
  CHECK (
    (modo_fallo IN ('fila-ausente', 'sin-asercion', 'direccion-mal-leida') AND n_cambios_glifo = 0)
    OR
    (modo_fallo IN ('importe-mal-leido', 'fecha-mal-leida') AND n_cambios_glifo >= 1)
  ),
  -- Una inversión nombra SU fila y SU dirección resultante: sin cualquiera de las dos no hay forma.
  CHECK (modo_fallo <> 'direccion-mal-leida' OR (fila_ref IS NOT NULL AND direccion IS NOT NULL AND operacion = 'sustituir')),
  -- El bit del ancla pertenece SÓLO a la inversión: en otra causa sería un dato sin pregunta.
  CHECK (ancla_de_clase IS NULL OR modo_fallo = 'direccion-mal-leida')
);

INSERT INTO aprendizaje_ingesta_0028
  (id, creado_en, estado_id, perfil, fila_ref, modo_fallo, operacion, direccion, campo_asercion,
   delta_glifos, n_cambios_glifo, campos_provistos, ancla_de_clase, fuente_estado,
   decidido_por_capitan, asercion_posible, cuadre_exacto, composicion_cierra)
SELECT id, creado_en, estado_id, perfil, fila_ref, modo_fallo, operacion, direccion, campo_asercion,
       delta_glifos, n_cambios_glifo, campos_provistos, NULL, fuente_estado,
       decidido_por_capitan, asercion_posible, cuadre_exacto, composicion_cierra
  FROM aprendizaje_ingesta;

DROP TABLE aprendizaje_ingesta;
ALTER TABLE aprendizaje_ingesta_0028 RENAME TO aprendizaje_ingesta;

CREATE INDEX IF NOT EXISTS ix_aprendizaje_ingesta_modo ON aprendizaje_ingesta(modo_fallo);
