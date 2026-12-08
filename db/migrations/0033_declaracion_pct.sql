-- 0033_declaracion_pct.sql — el MODO AHORRO entra a las declaraciones (SPEC-tablero§14-I, enmienda
-- de D2; plan de salida de deudas PR-2, decisiones D-A y D-D del capitán 2026-10-06).
--
-- POR QUÉ. El plan de salida de deudas necesita TRES palabras del capitán que ningún documento
-- imprime y que NO son dinero: el NIVEL DE AJUSTE del gasto libre (qué porcentaje del gasto libre
-- reciente se conserva: conservador 100 · moderado 60 · agresivo 30 · otro) y los dos porcentajes de
-- D-D (qué parte de lo MIXTO y de lo SIN CATEGORÍA cuenta como necesario). Sin guardarlos, cada
-- corrida nacería con el default y el plan no diría QUÉ nivel eligió el capitán ni DESDE CUÁNDO.
--
-- LAS TRES CLASES NUEVAS (vocabulario CERRADO, la misma tabla que `FORMA_DE_CLASE` de
-- `scripts/lib/declaraciones.mjs`; un test las cruza):
--   nivel-de-ajuste       · mes (vigente DESDE) · sin sujeto · pct 0..100
--   pct-mixto-necesario   · mes (vigente DESDE) · sin sujeto · pct 0..100
--   pct-sincat-necesario  · mes (vigente DESDE) · sin sujeto · pct 0..100
-- Un porcentaje NO es un monto: viaja en su PROPIA columna (`pct`) y no en `centavos`. Meterlo en
-- `centavos` sería un segundo significado escrito en la misma columna, y el primer lector que sume
-- centavos sumaría un 60 como sesenta centavos.
--
-- POR QUÉ UNA RECONSTRUCCIÓN. La 0031 cierra el vocabulario y la FORMA con CHECKs, y SQLite no altera
-- un CHECK: se crea la tabla nueva, se copia, se borra la vieja y se renombra (la forma de la 0028).
-- Nada referencia a `declaracion`, así que el rename no toca otra tabla. Las filas existentes se
-- copian tal cual, con su `id` y su `pct` en NULL (las cuatro clases viejas son de dinero).
-- `declaracion` no es una tabla del modelo del hogar (§VAC-8 la deja fuera: no la re-proyecta
-- `persistirModelo`); reconstruirla no vacía ningún valor declarado — se COPIAN todos.
--
-- La regla de las dos unidades, en la BASE además de en el validador: una clase de dinero lleva
-- `centavos` y no `pct`; una de porcentaje lleva `pct` y no `centavos`. «No lo declaro» sigue siendo
-- la AUSENCIA de la fila; un cero declarado es un hecho.

CREATE TABLE declaracion_0033 (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  clase          TEXT NOT NULL
                 CHECK (clase IN ('disponible-mes', 'abono-extra-mes', 'diferido', 'parcialidad', 'nivel-de-ajuste', 'pct-mixto-necesario', 'pct-sincat-necesario')),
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
  )
);

INSERT INTO declaracion_0033 (id, clase, sujeto, mes, centavos, pct, fuente, declarado_en)
  SELECT id, clase, sujeto, mes, centavos, NULL, fuente, declarado_en FROM declaracion;

DROP TABLE declaracion;
ALTER TABLE declaracion_0033 RENAME TO declaracion;

CREATE UNIQUE INDEX declaracion_una_por_clave
  ON declaracion (clase, COALESCE(sujeto, ''), COALESCE(mes, ''));
