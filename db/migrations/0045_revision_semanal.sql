-- Número reclamado para la revisión semanal y la bitácora local de decisiones.
-- Fuera de TABLAS_MODELO: re-proyectar el hogar no borra la memoria de sus revisiones.
CREATE TABLE revision_semanal (
  id INTEGER PRIMARY KEY,
  fecha TEXT NOT NULL,
  foto TEXT NOT NULL CHECK (json_valid(foto)),
  recomendacion TEXT NOT NULL CHECK (json_valid(recomendacion)),
  huella TEXT NOT NULL UNIQUE CHECK (length(huella) = 64),
  creado_en TEXT NOT NULL
);
CREATE TABLE decision (
  id INTEGER PRIMARY KEY,
  revision_id INTEGER NOT NULL REFERENCES revision_semanal(id),
  fecha TEXT NOT NULL,
  respuesta TEXT NOT NULL CHECK (respuesta IN ('hecho', 'despues', 'no')),
  porque TEXT NOT NULL CHECK (length(trim(porque)) BETWEEN 1 AND 280 AND instr(porque, char(10)) = 0 AND instr(porque, char(13)) = 0),
  creado_en TEXT NOT NULL
);
CREATE INDEX decision_por_revision ON decision(revision_id, id);
CREATE TRIGGER decision_no_borra BEFORE DELETE ON decision BEGIN SELECT RAISE(ABORT, 'decision-inmutable'); END;
CREATE TRIGGER decision_no_edita BEFORE UPDATE ON decision BEGIN SELECT RAISE(ABORT, 'decision-inmutable'); END;
CREATE TRIGGER revision_no_borra BEFORE DELETE ON revision_semanal BEGIN SELECT RAISE(ABORT, 'revision-inmutable'); END;
CREATE TRIGGER revision_no_edita BEFORE UPDATE ON revision_semanal BEGIN SELECT RAISE(ABORT, 'revision-inmutable'); END;
