-- 0009_entidad_retirada.sql — dar de baja una entidad del modelo SIN borrar nada.
--
-- POR QUÉ EN SU PROPIA TABLA: el modelo (`tarjeta`, `prestamo`) se RE-PROYECTA desde las
-- sesiones de onboarding en cada `set-*`. Una columna `retirada` sobre `tarjeta` se
-- borraría en la siguiente re-proyección. Acá sobrevive, igual que `verificacion`.
--
-- NO SE BORRA LA ENTIDAD. Un registro a medio llenar sigue existiendo en el modelo y su
-- historia queda intacta; simplemente deja de aparecer en las herramientas y de exigir
-- verificación. Es reversible: `reactivar` borra la fila.

CREATE TABLE IF NOT EXISTS entidad_retirada (
  id          INTEGER PRIMARY KEY,
  entidad     TEXT NOT NULL,   -- 'tarjeta' | 'prestamo'
  etiqueta    TEXT NOT NULL,
  motivo      TEXT,
  retirada_en TEXT NOT NULL,   -- ISO date
  UNIQUE(entidad, etiqueta)
);
