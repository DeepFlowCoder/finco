-- 0015_estado_retirado — retirar un estado ingerido SIN documento deja HUELLA, no hueco.
--
-- Tercer eslabón del linaje entidad_retirada (0009) → mes_congelado (0013): lo que se saca
-- del ledger deja rastro append-only. Mismo espíritu — "lo retirado deja rastro, no hueco" —
-- pero acá el sujeto es un `estado_cuenta` entero (con sus transacciones y su capa derivada),
-- no una entidad del modelo.
--
-- POR QUÉ EN SU PROPIA TABLA (no una columna sobre estado_cuenta): el retiro BORRA la fila de
-- estado_cuenta (esa es su razón de ser — el consumidor que lee `transaccion` sin filtrar por
-- estado dejó de contar el gasto doble). Una columna `retirado` sobre una fila borrada no
-- existe. La huella tiene que sobrevivir al sujeto: por eso vive aparte, y guarda el sha del
-- documento retirado aunque el documento ya no esté en disco ni en el ledger.
--
-- APPEND-ONLY, SIN UNIQUE: cada retiro deja una fila. No hay "última gana" — el historial de
-- qué se sacó, cuánto, y por qué ES la evidencia de integridad. Retirar dos estados del mismo
-- (institucion, periodo) en momentos distintos deja DOS filas, a propósito.
--
-- LEAK-SAFE POR CONSTRUCCIÓN: guarda conteos (transacciones, categorizaciones) y el sha del
-- origen — nunca un monto ni una descripción. El sha identifica el documento sin revelar su
-- contenido (mismo criterio que `estado_cuenta.origen_sha256`).

CREATE TABLE IF NOT EXISTS estado_retirado (
  id               INTEGER PRIMARY KEY,
  institucion      TEXT NOT NULL,
  periodo          TEXT NOT NULL,        -- YYYY-MM
  origen_sha256    TEXT NOT NULL,        -- sha del documento retirado (aunque ya no esté en disco)
  transacciones    INTEGER NOT NULL,     -- cuántas filas se borraron
  categorizaciones INTEGER NOT NULL,     -- cuánta capa derivada colgaba de ellas
  motivo           TEXT NOT NULL,        -- OBLIGATORIO (la huella no nace vacía; lo exige el comando)
  retirado_en      TEXT NOT NULL         -- ISO
);
