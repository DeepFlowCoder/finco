-- 0055_libro_compartido.sql — the tables of the household kind «Libro compartido» (FINC-379, plan card
-- plan-dos-hogares; shapes approved on card diseno-libro-compartido). They sit in the household's own ledger so its
-- volume, restore points and export cover them, and stay empty in a household of the other kind.
-- Balances are never stored: they are derived on every read (scripts/lib/libro-cuentas.mjs).
-- Nothing is deleted: a state says «retirado», and the history only grows.
CREATE TABLE IF NOT EXISTS lc_persona (
  id             INTEGER PRIMARY KEY,
  nombre         TEXT    NOT NULL CHECK (length(trim(nombre)) > 0 AND length(nombre) <= 80),
  peso           INTEGER NOT NULL DEFAULT 1 CHECK (peso >= 1),
  persona_hogar  TEXT,                 -- id in the household's list (personas-hogar.mjs); NULL = counted without entering
  retirada_en    TEXT                  -- ISO UTC; NULL = active
);
CREATE UNIQUE INDEX IF NOT EXISTS lc_persona_hogar_activa ON lc_persona(persona_hogar)
  WHERE persona_hogar IS NOT NULL AND retirada_en IS NULL;
-- At most 12 active people, the household list's own cap.
CREATE TRIGGER IF NOT EXISTS lc_persona_tope BEFORE INSERT ON lc_persona
WHEN (SELECT count(*) FROM lc_persona WHERE retirada_en IS NULL) >= 12
BEGIN SELECT RAISE(ABORT, 'lc_persona: mas de 12 personas'); END;

CREATE TABLE IF NOT EXISTS lc_gasto (
  id            INTEGER PRIMARY KEY,
  fecha         TEXT    NOT NULL CHECK (fecha GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  concepto      TEXT    NOT NULL CHECK (length(trim(concepto)) > 0 AND length(concepto) <= 120),
  centavos      INTEGER NOT NULL CHECK (centavos > 0),
  categoria     TEXT    NOT NULL CHECK (length(trim(categoria)) > 0),
  pagador_id    INTEGER NOT NULL REFERENCES lc_persona(id),
  prueba        TEXT    NOT NULL CHECK (prueba IN ('dicho', 'con-recibo', 'visto-en-banco')),
  recibo_ruta   TEXT,                  -- relative to data/, inside the volume
  recibo_sha256 TEXT,
  estado        TEXT    NOT NULL DEFAULT 'anotado' CHECK (estado IN ('anotado', 'en-duda', 'retirado')),
  autor         TEXT    NOT NULL,      -- id in the household's list
  creado_en     TEXT    NOT NULL,
  CHECK ((recibo_ruta IS NULL) = (recibo_sha256 IS NULL)),
  CHECK (recibo_ruta IS NULL OR prueba = 'con-recibo')
);
-- The weight is frozen when the expense is noted, so changing a person's weight never rewrites the past.
CREATE TABLE IF NOT EXISTS lc_gasto_parte (
  gasto_id   INTEGER NOT NULL REFERENCES lc_gasto(id),
  persona_id INTEGER NOT NULL REFERENCES lc_persona(id),
  peso       INTEGER NOT NULL CHECK (peso >= 1),
  PRIMARY KEY (gasto_id, persona_id)
);

CREATE TABLE IF NOT EXISTS lc_pago (
  id        INTEGER PRIMARY KEY,
  de_id     INTEGER NOT NULL REFERENCES lc_persona(id),
  a_id      INTEGER NOT NULL REFERENCES lc_persona(id),
  centavos  INTEGER NOT NULL CHECK (centavos > 0),
  fecha     TEXT    NOT NULL CHECK (fecha GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  estado    TEXT    NOT NULL DEFAULT 'dicho' CHECK (estado IN ('dicho', 'confirmado', 'no-lo-ve', 'retirado')),
  autor     TEXT    NOT NULL,
  creado_en TEXT    NOT NULL,
  CHECK (de_id <> a_id)
);

CREATE TABLE IF NOT EXISTS lc_plantilla (
  id        INTEGER PRIMARY KEY,
  concepto  TEXT    NOT NULL CHECK (length(trim(concepto)) > 0 AND length(concepto) <= 120),
  centavos  INTEGER NOT NULL CHECK (centavos > 0),
  cadencia  TEXT    NOT NULL CHECK (cadencia IN ('semanal', 'quincenal', 'mensual', 'anual')),
  categoria TEXT    NOT NULL CHECK (length(trim(categoria)) > 0),
  estado    TEXT    NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'en-pausa', 'retirada')),
  autor     TEXT    NOT NULL,
  creado_en TEXT    NOT NULL
);
CREATE TABLE IF NOT EXISTS lc_plantilla_parte (
  plantilla_id INTEGER NOT NULL REFERENCES lc_plantilla(id),
  persona_id   INTEGER NOT NULL REFERENCES lc_persona(id),
  peso         INTEGER NOT NULL CHECK (peso >= 1),
  PRIMARY KEY (plantilla_id, persona_id)
);

CREATE TABLE IF NOT EXISTS lc_historial (
  id        INTEGER PRIMARY KEY,
  en        TEXT NOT NULL,             -- ISO UTC
  autor     TEXT NOT NULL,             -- id in the household's list
  acto      TEXT NOT NULL,
  objeto    TEXT NOT NULL CHECK (objeto IN ('persona', 'gasto', 'pago', 'plantilla')),
  objeto_id INTEGER NOT NULL,
  detalle   TEXT NOT NULL CHECK (json_valid(detalle))
);
CREATE TRIGGER IF NOT EXISTS lc_historial_sin_cambios BEFORE UPDATE ON lc_historial
BEGIN SELECT RAISE(ABORT, 'lc_historial: solo se anade'); END;
CREATE TRIGGER IF NOT EXISTS lc_historial_sin_borrar BEFORE DELETE ON lc_historial
BEGIN SELECT RAISE(ABORT, 'lc_historial: solo se anade'); END;

-- Nothing is deleted from the book: a row leaves by changing its state.
CREATE TRIGGER IF NOT EXISTS lc_gasto_sin_borrar BEFORE DELETE ON lc_gasto BEGIN SELECT RAISE(ABORT, 'lc_gasto: no se borra'); END;
CREATE TRIGGER IF NOT EXISTS lc_pago_sin_borrar BEFORE DELETE ON lc_pago BEGIN SELECT RAISE(ABORT, 'lc_pago: no se borra'); END;
CREATE TRIGGER IF NOT EXISTS lc_persona_sin_borrar BEFORE DELETE ON lc_persona BEGIN SELECT RAISE(ABORT, 'lc_persona: no se borra'); END;
CREATE TRIGGER IF NOT EXISTS lc_plantilla_sin_borrar BEFORE DELETE ON lc_plantilla BEGIN SELECT RAISE(ABORT, 'lc_plantilla: no se borra'); END;
