-- 0057_puente_finanzas.sql — the bridge between this household and the shared book of the administrator's parents on
-- the same Mac (FC-Entry 153). Only this side keeps the link: the shared book never stores anything of this row.
-- No name, concept, merchant or bank text is kept here: the row's hash, the other book's id and numbers.
-- Both tables stay empty in a household that never uses the bridge, and in the shared book's own ledger.
-- Nothing is deleted: a row only moves forward through its states (the guards below).

-- A row of this ledger sent to the shared book as an expense. `centavos` is the bank amount, positive; `parte` is the
-- administrator's share in the book, which spending counts instead of the bank amount while `estado` is «anotado».
CREATE TABLE IF NOT EXISTS puente_gasto (
  linea_hash TEXT    PRIMARY KEY,
  libro      TEXT    NOT NULL CHECK (length(libro) = 32),
  gasto_id   INTEGER CHECK (gasto_id IS NULL OR (typeof(gasto_id) = 'integer' AND gasto_id BETWEEN 1 AND 9007199254740991)),
  destino    TEXT    NOT NULL CHECK (destino IN ('padres', 'hermano')),
  centavos   INTEGER NOT NULL CHECK (typeof(centavos) = 'integer' AND centavos BETWEEN 1 AND 9007199254740991),
  parte      INTEGER CHECK (parte IS NULL OR (typeof(parte) = 'integer' AND parte >= 0)),
  estado     TEXT    NOT NULL CHECK (estado IN ('enviando', 'anotado', 'en-duda', 'retirado')),
  envio      TEXT    NOT NULL UNIQUE CHECK (length(envio) = 32),
  en         TEXT    NOT NULL,                        -- ISO UTC of the last change
  -- «enviando» is the only state with no answer yet: no expense number and no share.
  CHECK ((estado = 'enviando') = (gasto_id IS NULL) AND (estado = 'enviando') = (parte IS NULL))
);
CREATE TRIGGER IF NOT EXISTS puente_gasto_sin_borrar BEFORE DELETE ON puente_gasto
BEGIN SELECT RAISE(ABORT, 'puente_gasto: no se borra'); END;
-- What was sent stays as it was sent; only the book's answer (number, share, state) moves, and never back to «enviando».
CREATE TRIGGER IF NOT EXISTS puente_gasto_fijo BEFORE UPDATE ON puente_gasto
WHEN NEW.linea_hash IS NOT OLD.linea_hash OR NEW.libro IS NOT OLD.libro OR NEW.destino IS NOT OLD.destino
  OR NEW.centavos IS NOT OLD.centavos OR NEW.envio IS NOT OLD.envio
  OR (OLD.gasto_id IS NOT NULL AND NEW.gasto_id IS NOT OLD.gasto_id)
  OR (OLD.estado <> 'enviando' AND NEW.estado = 'enviando')
BEGIN SELECT RAISE(ABORT, 'puente_gasto: lo enviado no cambia'); END;

-- An incoming transfer of this ledger answered on «¿Es su pago?». «confirmado» names the payment in the book; «no-es»
-- was decided here alone and never reached the book, so it carries no send.
CREATE TABLE IF NOT EXISTS puente_pago (
  linea_hash TEXT    PRIMARY KEY,
  libro      TEXT    NOT NULL CHECK (length(libro) = 32),
  pago_id    INTEGER CHECK (pago_id IS NULL OR (typeof(pago_id) = 'integer' AND pago_id BETWEEN 1 AND 9007199254740991)),
  centavos   INTEGER NOT NULL CHECK (typeof(centavos) = 'integer' AND centavos BETWEEN 1 AND 9007199254740991),
  estado     TEXT    NOT NULL CHECK (estado IN ('enviando', 'confirmado', 'no-es')),
  envio      TEXT    UNIQUE CHECK (envio IS NULL OR length(envio) = 32),
  en         TEXT    NOT NULL,
  CHECK ((estado = 'confirmado') = (pago_id IS NOT NULL) AND (estado = 'no-es') = (envio IS NULL))
);
CREATE TRIGGER IF NOT EXISTS puente_pago_sin_borrar BEFORE DELETE ON puente_pago
BEGIN SELECT RAISE(ABORT, 'puente_pago: no se borra'); END;
-- A decided row is final; a row still «enviando» only moves to «confirmado» with the same send.
CREATE TRIGGER IF NOT EXISTS puente_pago_fijo BEFORE UPDATE ON puente_pago
WHEN NEW.linea_hash IS NOT OLD.linea_hash OR NEW.libro IS NOT OLD.libro OR NEW.centavos IS NOT OLD.centavos
  OR NEW.envio IS NOT OLD.envio OR OLD.estado <> 'enviando' OR NEW.estado <> 'confirmado'
BEGIN SELECT RAISE(ABORT, 'puente_pago: lo decidido no cambia'); END;
