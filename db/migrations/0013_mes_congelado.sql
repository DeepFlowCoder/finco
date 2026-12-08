-- 0013_mes_congelado — cleared→locked: el mes que cuadra se puede CONGELAR (SPEC-F1§C1).
--
-- Patrón entidad_retirada llevado un paso más lejos: DESCONGELAR NO BORRA LA FILA — la
-- marca con fecha y motivo. El historial de "quién abrió el pasado y por qué" es en sí
-- evidencia de integridad; borrarlo sería que el descongelo no deje huella.
--
-- "Congelado" se DERIVA: existe fila con descongelado_en IS NULL para (institucion, periodo).
-- El índice parcial permite re-congelar después (fila nueva) sin perder la historia, y hace
-- IMPOSIBLE dos congelamientos VIGENTES del mismo (institucion, periodo) a la vez.

CREATE TABLE IF NOT EXISTS mes_congelado (
  id               INTEGER PRIMARY KEY,
  institucion      TEXT NOT NULL,
  periodo          TEXT NOT NULL,        -- YYYY-MM
  congelado_en     TEXT NOT NULL,        -- ISO date
  motivo           TEXT,                 -- por qué se congela (opcional)
  descongelado_en  TEXT,                 -- NULL = sigue congelado
  motivo_descongelo TEXT                 -- OBLIGATORIO al descongelar (lo exige el comando)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_mes_congelado_vigente
  ON mes_congelado(institucion, periodo) WHERE descongelado_en IS NULL;
