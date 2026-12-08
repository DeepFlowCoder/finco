-- 0007_transaccion_ordinal.sql — ordinal del registro dentro del archivo parseado
-- (SPEC-finanzas§ingesta; cierra la RESERVA 1 de FC-027). DDL trackeado; datos gitignored.
--
-- PROVISIONAL (mismo criterio que 0001–0006). `linea_hash = sha256(origen|fecha|desc|monto)` sin
-- ordinal COLAPSABA dos movimientos genuinamente distintos e idénticos en campos (se perdieron 3
-- de 465 en la primera ingesta real, sin reporte). El ordinal (índice del registro en el archivo,
-- determinista porque el parser lo es) entra al hash Y se guarda como COLUMNA — hace el ledger
-- auditable y permite detectar huecos.
--
-- ADVERTENCIA (asentada en el recibo): las filas YA ingeridas tienen hash de la fórmula VIEJA y
-- `ordinal` NULL. NO son comparables con las nuevas. `origen_sha256 UNIQUE` bloquea re-ingerir el
-- mismo archivo, así que el arreglo del ledger real requiere el camino `--reingerir` (destructivo).

ALTER TABLE transaccion ADD COLUMN ordinal INTEGER;

-- Índice para auditar el orden / detectar huecos por estado.
CREATE INDEX IF NOT EXISTS ix_transaccion_ordinal ON transaccion(estado_id, ordinal);
