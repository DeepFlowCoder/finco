-- 0034_actividad_provisional.sql — seguimiento intra-mes del presupuesto (PR-5).
--
-- El export de actividad llega antes que el estado de cuenta. Sus filas sirven SÓLO para medir
-- el gasto libre del mes en curso: no son `transaccion`, no tienen `estado_id`, no participan en
-- aserciones ni en el cuadre. Se guardan aparte y se reemplazan como una foto provisional.
--
-- El trigger es la garantía de descarte para TODAS las ingestas. Cuando aparece el estado de la
-- misma institución y periodo, la fuente provisional deja de existir en el mismo acto que inserta
-- `estado_cuenta`; ningún CLI nuevo puede olvidarse de limpiar su copia.

CREATE TABLE actividad_provisional (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  institucion     TEXT NOT NULL CHECK (institucion <> ''),
  periodo         TEXT NOT NULL CHECK (periodo GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  fecha           TEXT NOT NULL CHECK (fecha GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  descripcion     TEXT NOT NULL CHECK (descripcion <> ''),
  monto_centavos  INTEGER NOT NULL,
  moneda          TEXT NOT NULL DEFAULT 'MXN' CHECK (moneda = 'MXN'),
  archivo         TEXT NOT NULL CHECK (archivo <> ''),
  origen_sha256   TEXT NOT NULL CHECK (length(origen_sha256) = 64),
  linea_hash      TEXT NOT NULL,
  ordinal         INTEGER NOT NULL CHECK (ordinal >= 0),
  ingerido_en     TEXT NOT NULL,
  CHECK (substr(fecha, 1, 7) = periodo),
  UNIQUE (institucion, periodo, linea_hash)
);

CREATE INDEX actividad_provisional_por_periodo
  ON actividad_provisional (periodo, institucion, fecha, ordinal);

CREATE TRIGGER descartar_actividad_al_ingerir_estado
AFTER INSERT ON estado_cuenta
BEGIN
  DELETE FROM actividad_provisional
   WHERE institucion = NEW.institucion AND periodo = NEW.periodo;
END;
