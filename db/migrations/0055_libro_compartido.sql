-- 0055_libro_compartido.sql — the tables of the household kind «Libro compartido». They sit in the household's
-- own ledger so its volume, restore points and export cover them, and stay empty in a household of the other kind.
-- SQLite does not enforce column types, so every number carries typeof() = 'integer' and an upper bound that keeps
-- sums of twelve people inside exact integers.
-- Balances are never stored: they are derived on every read (scripts/lib/libro-cuentas.mjs).
-- Nothing is deleted: a state says «retirado», and the history only grows.
CREATE TABLE IF NOT EXISTS lc_persona (
  id             INTEGER PRIMARY KEY,
  nombre         TEXT    NOT NULL CHECK (length(trim(nombre)) > 0 AND length(nombre) <= 80),
  peso           INTEGER NOT NULL DEFAULT 1 CHECK (typeof(peso) = 'integer' AND peso BETWEEN 1 AND 1000),
  persona_hogar  TEXT,                 -- identity «<id>:<login>» of the household's list (personas-hogar.mjs); NULL = counted without entering
  retirada_en    TEXT                  -- ISO UTC; NULL = active. Withdrawing also clears the link (the history keeps it)
);
-- A link names one person once, whatever the state of the rows that held it.
CREATE UNIQUE INDEX IF NOT EXISTS lc_persona_hogar_unica ON lc_persona(persona_hogar) WHERE persona_hogar IS NOT NULL;
-- At most 12 active people, the household list's own cap: when one is added and when one is made active again.
CREATE TRIGGER IF NOT EXISTS lc_persona_tope BEFORE INSERT ON lc_persona
WHEN NEW.retirada_en IS NULL AND (SELECT count(*) FROM lc_persona WHERE retirada_en IS NULL) >= 12
BEGIN SELECT RAISE(ABORT, 'lc_persona: mas de 12 personas'); END;
CREATE TRIGGER IF NOT EXISTS lc_persona_tope_reactivar BEFORE UPDATE OF retirada_en ON lc_persona
WHEN OLD.retirada_en IS NOT NULL AND NEW.retirada_en IS NULL AND (SELECT count(*) FROM lc_persona WHERE retirada_en IS NULL) >= 12
BEGIN SELECT RAISE(ABORT, 'lc_persona: mas de 12 personas'); END;

CREATE TABLE IF NOT EXISTS lc_gasto (
  id            INTEGER PRIMARY KEY,
  fecha         TEXT    NOT NULL CHECK (fecha GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  concepto      TEXT    NOT NULL CHECK (length(trim(concepto)) > 0 AND length(concepto) <= 120),
  centavos      INTEGER NOT NULL CHECK (typeof(centavos) = 'integer' AND centavos BETWEEN 1 AND 100000000000),
  categoria     TEXT    NOT NULL CHECK (length(trim(categoria)) > 0),
  pagador_id    INTEGER NOT NULL REFERENCES lc_persona(id),
  prueba        TEXT    NOT NULL CHECK (prueba IN ('dicho', 'con-recibo', 'visto-en-banco')),
  recibo_ruta   TEXT,                  -- relative to data/, inside the volume; derived from the hash, never typed
  recibo_sha256 TEXT,
  estado        TEXT    NOT NULL DEFAULT 'anotado' CHECK (estado IN ('anotado', 'en-duda', 'retirado')),
  autor         TEXT    NOT NULL,      -- identity «<id>:<login>» of the household's list
  creado_en     TEXT    NOT NULL,
  CHECK ((recibo_ruta IS NULL) = (recibo_sha256 IS NULL)),
  CHECK ((prueba = 'con-recibo') = (recibo_ruta IS NOT NULL)),
  CHECK (recibo_sha256 IS NULL OR (length(recibo_sha256) = 64 AND recibo_sha256 NOT GLOB '*[^0-9a-f]*'
    AND recibo_ruta IN ('libro/recibos/' || recibo_sha256 || '.pdf', 'libro/recibos/' || recibo_sha256 || '.jpg', 'libro/recibos/' || recibo_sha256 || '.png')))
);
-- The weight is frozen when the expense is noted, so changing a person's weight never rewrites the past.
CREATE TABLE IF NOT EXISTS lc_gasto_parte (
  gasto_id   INTEGER NOT NULL REFERENCES lc_gasto(id),
  persona_id INTEGER NOT NULL REFERENCES lc_persona(id),
  peso       INTEGER NOT NULL CHECK (typeof(peso) = 'integer' AND peso BETWEEN 1 AND 1000),
  PRIMARY KEY (gasto_id, persona_id)
);

CREATE TABLE IF NOT EXISTS lc_pago (
  id        INTEGER PRIMARY KEY,
  de_id     INTEGER NOT NULL REFERENCES lc_persona(id),
  a_id      INTEGER NOT NULL REFERENCES lc_persona(id),
  centavos  INTEGER NOT NULL CHECK (typeof(centavos) = 'integer' AND centavos BETWEEN 1 AND 100000000000),
  fecha     TEXT    NOT NULL CHECK (fecha GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  estado    TEXT    NOT NULL DEFAULT 'dicho' CHECK (estado IN ('dicho', 'confirmado', 'no-lo-ve', 'en-duda', 'retirado')),
  autor     TEXT    NOT NULL,
  creado_en TEXT    NOT NULL,
  CHECK (de_id <> a_id)
);

CREATE TABLE IF NOT EXISTS lc_plantilla (
  id        INTEGER PRIMARY KEY,
  concepto  TEXT    NOT NULL CHECK (length(trim(concepto)) > 0 AND length(concepto) <= 120),
  centavos  INTEGER NOT NULL CHECK (typeof(centavos) = 'integer' AND centavos BETWEEN 1 AND 100000000000),
  cadencia  TEXT    NOT NULL CHECK (cadencia IN ('semanal', 'quincenal', 'mensual', 'anual')),
  categoria TEXT    NOT NULL CHECK (length(trim(categoria)) > 0),
  estado    TEXT    NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'en-pausa', 'retirada')),
  autor     TEXT    NOT NULL,
  creado_en TEXT    NOT NULL
);
CREATE TABLE IF NOT EXISTS lc_plantilla_parte (
  plantilla_id INTEGER NOT NULL REFERENCES lc_plantilla(id),
  persona_id   INTEGER NOT NULL REFERENCES lc_persona(id),
  peso         INTEGER NOT NULL CHECK (typeof(peso) = 'integer' AND peso BETWEEN 1 AND 1000),
  PRIMARY KEY (plantilla_id, persona_id)
);

CREATE TABLE IF NOT EXISTS lc_historial (
  id        INTEGER PRIMARY KEY,
  en        TEXT NOT NULL,             -- ISO UTC
  autor     TEXT NOT NULL,             -- identity «<id>:<login>» of the household's list
  acto      TEXT NOT NULL,
  objeto    TEXT NOT NULL CHECK (objeto IN ('persona', 'gasto', 'pago', 'plantilla')),
  objeto_id INTEGER NOT NULL,
  detalle   TEXT NOT NULL CHECK (json_valid(detalle))
);
-- INSERT OR REPLACE would swap a row without firing the delete trigger, so an id already taken is refused up front.
CREATE TRIGGER IF NOT EXISTS lc_historial_id_nuevo BEFORE INSERT ON lc_historial
WHEN NEW.id IS NOT NULL AND EXISTS (SELECT 1 FROM lc_historial WHERE id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'lc_historial: solo se anade'); END;
CREATE TRIGGER IF NOT EXISTS lc_historial_sin_cambios BEFORE UPDATE ON lc_historial
BEGIN SELECT RAISE(ABORT, 'lc_historial: solo se anade'); END;
CREATE TRIGGER IF NOT EXISTS lc_historial_sin_borrar BEFORE DELETE ON lc_historial
BEGIN SELECT RAISE(ABORT, 'lc_historial: solo se anade'); END;

-- Nothing is deleted from the book: a row leaves by changing its state.
CREATE TRIGGER IF NOT EXISTS lc_gasto_sin_borrar BEFORE DELETE ON lc_gasto BEGIN SELECT RAISE(ABORT, 'lc_gasto: no se borra'); END;
CREATE TRIGGER IF NOT EXISTS lc_pago_sin_borrar BEFORE DELETE ON lc_pago BEGIN SELECT RAISE(ABORT, 'lc_pago: no se borra'); END;
CREATE TRIGGER IF NOT EXISTS lc_persona_sin_borrar BEFORE DELETE ON lc_persona BEGIN SELECT RAISE(ABORT, 'lc_persona: no se borra'); END;
CREATE TRIGGER IF NOT EXISTS lc_plantilla_sin_borrar BEFORE DELETE ON lc_plantilla BEGIN SELECT RAISE(ABORT, 'lc_plantilla: no se borra'); END;
