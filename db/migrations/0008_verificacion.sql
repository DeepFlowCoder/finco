-- 0008_verificacion.sql — procedencia por campo (declarado vs verificado).
--
-- POR QUÉ EXISTE: el modelo no distinguía un dato tecleado para salir del paso de uno
-- copiado de un estado de cuenta. Los dos se ven idénticos en la base, y todo lo que
-- corre encima los trata igual. Resultado medido: un orden de payoff completo calculado
-- sobre tasas de relleno, presentado con confianza. Fail-open en el camino del dinero.
--
-- El schema NO es sensible (nombres de campo y fuentes); los VALORES siguen viviendo en
-- `ledger.sqlite`, gitignored. Un campo SIN fila acá = NO verificado (fail-closed por
-- ausencia: no hay que acordarse de marcar lo dudoso, hay que marcar lo confiable).

CREATE TABLE IF NOT EXISTS verificacion (
  id            INTEGER PRIMARY KEY,
  entidad       TEXT NOT NULL,   -- 'tarjeta' | 'prestamo'
  etiqueta      TEXT NOT NULL,
  campo         TEXT NOT NULL,   -- 'tasa' | 'corte' | 'pago' | 'saldo' | 'limite' | 'monto' | 'plazo'
  fuente        TEXT NOT NULL,   -- 'estado-de-cuenta' | 'portal' | 'contrato' | 'declarado'
  verificado_en TEXT NOT NULL,   -- ISO date
  nota          TEXT,
  UNIQUE(entidad, etiqueta, campo)  -- la verificación más reciente reemplaza a la anterior
);

CREATE INDEX IF NOT EXISTS ix_verificacion_entidad ON verificacion(entidad, etiqueta);
