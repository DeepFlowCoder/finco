-- 0053_declaracion_limite_categoria.sql — el LÍMITE MENSUAL por categoría entra a las
-- declaraciones (SPEC-tablero§4, plan del presupuesto FIC-27; decisión del capitán: «Ustedes
-- ponen cada límite; finco propone la cifra y avisa»).
--
-- POR QUÉ. finco propone una cifra por categoría (la referencia del nivel); el hogar puede ponerle
-- su propio límite. Ese límite es una PALABRA del hogar con su fecha, no una medición: vive en
-- `declaracion`, como el nivel de ajuste, y «no lo declaro» sigue siendo la AUSENCIA de la fila.
-- Un cero declarado es un hecho («esta categoría no se gasta»). VOLVER A LA PROPUESTA también es una
-- palabra con fecha (FC-Entry 057): una fila con `centavos` NULL dice «desde este mes rige la
-- propuesta», y los límites de meses anteriores se conservan para juzgar esos meses.
--
-- LA CLASE NUEVA (vocabulario CERRADO, la misma tabla que `FORMA_DE_CLASE` de
-- `scripts/lib/declaraciones.mjs`; un test las cruza):
--   limite-categoria · sujeto = id de la taxonomía · mes (vigente DESDE) · centavos >= 0, o NULL
--                      (retirado desde ese mes) · sin pct
--
-- POR QUÉ UNA RECONSTRUCCIÓN. La 0033 cerró el vocabulario y la forma con CHECKs y SQLite no altera
-- un CHECK: se crea la tabla nueva, se copia, se borra la vieja y se renombra (la forma de la 0033).
-- Nada referencia a `declaracion`. Las filas existentes se copian TAL CUAL, con su `id`.

CREATE TABLE declaracion_0053 (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  clase          TEXT NOT NULL
                 CHECK (clase IN ('disponible-mes', 'abono-extra-mes', 'diferido', 'parcialidad', 'nivel-de-ajuste', 'pct-mixto-necesario', 'pct-sincat-necesario', 'limite-categoria')),
  sujeto         TEXT,
  mes            TEXT CHECK (mes IS NULL OR mes GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  centavos       INTEGER CHECK (centavos IS NULL OR centavos >= 0),
  pct            INTEGER CHECK (pct IS NULL OR (pct >= 0 AND pct <= 100)),
  fuente         TEXT NOT NULL DEFAULT 'declarado' CHECK (fuente = 'declarado'),
  declarado_en   TEXT NOT NULL CHECK (declarado_en GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  CHECK (
    (clase IN ('disponible-mes', 'abono-extra-mes') AND mes IS NOT NULL AND sujeto IS NULL AND centavos IS NOT NULL AND pct IS NULL)
    OR (clase IN ('diferido', 'parcialidad') AND sujeto IS NOT NULL AND sujeto <> '' AND mes IS NULL AND centavos IS NOT NULL AND pct IS NULL)
    OR (clase IN ('nivel-de-ajuste', 'pct-mixto-necesario', 'pct-sincat-necesario') AND mes IS NOT NULL AND sujeto IS NULL AND pct IS NOT NULL AND centavos IS NULL)
    OR (clase = 'limite-categoria' AND mes IS NOT NULL AND sujeto IS NOT NULL AND sujeto <> '' AND pct IS NULL)
  )
);

INSERT INTO declaracion_0053 (id, clase, sujeto, mes, centavos, pct, fuente, declarado_en)
  SELECT id, clase, sujeto, mes, centavos, pct, fuente, declarado_en FROM declaracion;

DROP TABLE declaracion;
ALTER TABLE declaracion_0053 RENAME TO declaracion;

CREATE UNIQUE INDEX declaracion_una_por_clave
  ON declaracion (clase, COALESCE(sujeto, ''), COALESCE(mes, ''));
