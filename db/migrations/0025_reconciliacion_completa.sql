-- 0025_reconciliacion_completa.sql — deuda + metas dentro del snapshot point-in-time.
--
-- Los valores viven sólo en ledger.sqlite (gitignored). Las tablas trackeadas declaran la
-- forma. Cada fila cuelga de un snapshot y es APPEND-ONLY: corregir una foto financiera
-- significa emitir otra, nunca reescribir la anterior.

CREATE TABLE snapshot_deuda_resumen (
  snapshot_id       INTEGER PRIMARY KEY REFERENCES snapshot(id),
  metodo            TEXT NOT NULL,
  politica          TEXT NOT NULL,
  completo          INTEGER NOT NULL CHECK (completo IN (0, 1)),
  deuda_centavos    INTEGER NOT NULL,
  a_favor_centavos  INTEGER NOT NULL,
  n_deudas          INTEGER NOT NULL,
  n_listos          INTEGER NOT NULL,
  n_sin_dato        INTEGER NOT NULL
);

CREATE TABLE snapshot_deuda_hito (
  id                INTEGER PRIMARY KEY,
  snapshot_id       INTEGER NOT NULL REFERENCES snapshot(id),
  etiqueta          TEXT NOT NULL,
  tipo              TEXT NOT NULL CHECK (tipo IN ('tarjeta', 'prestamo')),
  estado            TEXT NOT NULL CHECK (estado IN ('listo', 'siguiente', 'pendiente', 'sin-dato')),
  posicion          INTEGER,
  precedida_por     TEXT,
  motivo            TEXT,
  saldo_centavos    INTEGER,
  UNIQUE(snapshot_id, tipo, etiqueta)
);

CREATE INDEX ix_snapshot_deuda_hito_snapshot ON snapshot_deuda_hito(snapshot_id);

CREATE TABLE snapshot_meta (
  id                   INTEGER PRIMARY KEY,
  snapshot_id          INTEGER NOT NULL REFERENCES snapshot(id),
  etiqueta             TEXT NOT NULL,
  declarado            INTEGER NOT NULL CHECK (declarado IN (0, 1)),
  motivo               TEXT,
  target_centavos      INTEGER,
  acumulado_centavos   INTEGER,
  brecha_centavos      INTEGER,
  progreso_pct         REAL,
  deadline             TEXT,
  estado               TEXT NOT NULL,
  n_movimientos        INTEGER NOT NULL,
  UNIQUE(snapshot_id, etiqueta)
);

CREATE INDEX ix_snapshot_meta_snapshot ON snapshot_meta(snapshot_id);

-- El contrato append-only también muerde a quien escriba SQL directo. Sin estos guards,
-- "append-only" sería sólo la ausencia accidental de un UPDATE en el CLI.
CREATE TRIGGER snapshot_no_update BEFORE UPDATE ON snapshot
BEGIN SELECT RAISE(ABORT, 'snapshot-append-only'); END;
CREATE TRIGGER snapshot_no_delete BEFORE DELETE ON snapshot
BEGIN SELECT RAISE(ABORT, 'snapshot-append-only'); END;
CREATE TRIGGER snapshot_linea_no_update BEFORE UPDATE ON snapshot_linea
BEGIN SELECT RAISE(ABORT, 'snapshot-append-only'); END;
CREATE TRIGGER snapshot_linea_no_delete BEFORE DELETE ON snapshot_linea
BEGIN SELECT RAISE(ABORT, 'snapshot-append-only'); END;
CREATE TRIGGER snapshot_deuda_resumen_no_update BEFORE UPDATE ON snapshot_deuda_resumen
BEGIN SELECT RAISE(ABORT, 'snapshot-append-only'); END;
CREATE TRIGGER snapshot_deuda_resumen_no_delete BEFORE DELETE ON snapshot_deuda_resumen
BEGIN SELECT RAISE(ABORT, 'snapshot-append-only'); END;
CREATE TRIGGER snapshot_deuda_hito_no_update BEFORE UPDATE ON snapshot_deuda_hito
BEGIN SELECT RAISE(ABORT, 'snapshot-append-only'); END;
CREATE TRIGGER snapshot_deuda_hito_no_delete BEFORE DELETE ON snapshot_deuda_hito
BEGIN SELECT RAISE(ABORT, 'snapshot-append-only'); END;
CREATE TRIGGER snapshot_meta_no_update BEFORE UPDATE ON snapshot_meta
BEGIN SELECT RAISE(ABORT, 'snapshot-append-only'); END;
CREATE TRIGGER snapshot_meta_no_delete BEFORE DELETE ON snapshot_meta
BEGIN SELECT RAISE(ABORT, 'snapshot-append-only'); END;
