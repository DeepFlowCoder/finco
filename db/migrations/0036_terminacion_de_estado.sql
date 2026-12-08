-- 0036_terminacion_de_estado.sql — qué TARJETAS imprime cada estado de cuenta, por su terminación.
--
-- Pedido del capitán 2026-10-07: que la carga de actividad provisional ate cada cuenta del export a
-- su carpeta SOLA, sin que él escriba el mapa cuenta → carpeta. La evidencia más directa es lo que
-- el propio estado de esa carpeta imprime: la tarjeta titular y las adicionales que facturan a él.
--
-- SÓLO LA TERMINACIÓN (4 o 5 dígitos), JAMÁS EL NÚMERO COMPLETO: el CHECK lo hace estructural, no
-- una disciplina del llamador. `rol` dice si el estado la imprime como su titular o como una
-- adicional; `fuente` dice si la escribió la ingesta o el relleno de estados ya ingeridos.
--
-- Aditiva. Cuelga del estado con ON DELETE CASCADE y, además, `borrarEstado` la borra explícita
-- (la lección de §D1: una tabla con FK a `estado_cuenta` que nadie borra rompe el próximo retiro).

CREATE TABLE terminacion_de_estado (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  estado_id    INTEGER NOT NULL REFERENCES estado_cuenta(id) ON DELETE CASCADE,
  terminacion  TEXT NOT NULL CHECK (length(terminacion) BETWEEN 4 AND 5 AND terminacion NOT GLOB '*[^0-9]*'),
  rol          TEXT NOT NULL CHECK (rol IN ('titular', 'adicional')),
  fuente       TEXT NOT NULL CHECK (fuente IN ('ingesta', 'relleno')),
  UNIQUE (estado_id, terminacion)
);

CREATE INDEX terminacion_de_estado_por_terminacion ON terminacion_de_estado (terminacion);
