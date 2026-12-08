-- I9: el export conserva observaciones y evidencia, no se borra por la fecha de un estado.
-- La foto antigua sigue disponible para sus consumidores de compatibilidad.
DROP TRIGGER IF EXISTS descartar_actividad_cubierta_por_estado;

CREATE TABLE actividad_observada (
  id INTEGER NOT NULL,
  institucion TEXT NOT NULL CHECK (institucion <> ''),
  periodo TEXT NOT NULL,
  fecha TEXT NOT NULL CHECK (fecha GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  descripcion TEXT NOT NULL CHECK (descripcion <> ''),
  monto_centavos INTEGER NOT NULL,
  moneda TEXT NOT NULL CHECK (moneda = 'MXN'),
  archivo TEXT NOT NULL CHECK (archivo <> ''),
  origen_sha256 TEXT NOT NULL CHECK (length(origen_sha256) = 64),
  linea_hash TEXT NOT NULL,
  ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
  ingerido_en TEXT NOT NULL,
  PRIMARY KEY (institucion, linea_hash),
  CHECK (substr(fecha, 1, 7) = periodo)
);
INSERT INTO actividad_observada SELECT * FROM actividad_provisional;
CREATE TRIGGER conservar_actividad_observada AFTER INSERT ON actividad_provisional
BEGIN
  INSERT OR IGNORE INTO actividad_observada SELECT * FROM actividad_provisional WHERE id = NEW.id;
END;

-- Sólo referencias inmutables y evidencia; nunca otra copia editable del movimiento.
-- Sin FK al modelo ni a transaccion: retirar un estado no borra la historia del casado.
CREATE TABLE casado_gasto (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  acto TEXT NOT NULL CHECK (acto IN ('vincular', 'distintos', 'revertir')),
  izquierda TEXT NOT NULL,
  derecha TEXT NOT NULL,
  evidencia_izquierda TEXT NOT NULL,
  evidencia_derecha TEXT NOT NULL,
  autor TEXT NOT NULL,
  creado_en TEXT NOT NULL,
  automatico INTEGER NOT NULL DEFAULT 0 CHECK (automatico IN (0, 1)),
  CHECK (izquierda <> derecha)
);
