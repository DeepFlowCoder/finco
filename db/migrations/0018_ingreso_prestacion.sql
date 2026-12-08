-- 0018_ingreso_prestacion.sql — el lado del INGRESO del modelo (SPEC-PL§E1, SPEC-PL§E2).
--
-- POR QUÉ EXISTE: hasta hoy el modelo sabía todo del lado que SALE (tarjetas, préstamos,
-- gastos fijos) y casi nada del que ENTRA. El ingreso vivía en tres lugares que no se
-- hablaban: `perfil.ingreso_fijo` como TEXT que nadie consume, constantes horneadas en el
-- generador del HTML de escenarios, y campos que se tecleaban de memoria en cada corrida.
-- La pregunta "¿dónde declaro el aguinaldo de ella?" no tenía respuesta: en ningún lado.
--
-- ADITIVA. Dos tablas NUEVAS: ninguna fila existente cambia, ninguna lectura previa deja de
-- funcionar, no hay backfill que revisar. Reversión = ignorar las tablas. NO se borra el DDL
-- viejo (`perfil.ingreso_fijo/variable` siguen ahí, append-only): lo que se retira son los
-- SLOTS que los llenaban, en `SLOTS_DEPRECADOS`, con conteo.
--
-- La ETIQUETA es la clave natural (mismo criterio que tarjeta/cuenta desde 0006): los ids de
-- fila NO son estables porque `persistirModelo` reconstruye por delete+re-insert. Por eso
-- `prestacion.titular` referencia la ETIQUETA de un `ingreso`, no su id — un id apuntaría a
-- una fila que la próxima re-proyección borra.
--
-- Ambas tablas entran a TABLAS_MODELO: se pueblan por la PROYECCIÓN (INSERT de
-- `persistirModelo`), nunca por un UPDATE suelto que moriría en el próximo set-* (la trampa
-- documentada en 0012 para `cuenta.saldo_centavos` y en 0016 para `tarjeta.institucion`).
--
-- Los VOCABULARIOS cerrados (`modalidad`, `tipo`, `clase_flujo`, `base_neto`) NO se declaran
-- como CHECK del schema: viven en `scripts/lib/perfil-laboral.mjs`, donde el rechazo puede
-- NOMBRAR la categoría y listar lo válido. Un CHECK de sqlite aborta con "constraint failed"
-- y no le dice a nadie cuál era la palabra buena.

-- Ingreso por participante. `modalidad` decide cuál de los dos montos manda:
--   modelo    → el bruto es el dato; el neto se DERIVA (lib/neto.mjs).
--   observado → el neto salió de un recibo real y GANA (doctrina de neto.mjs).
-- Los dos pueden convivir: al pasar a `observado` el bruto NO se borra — el modelo sigue
-- proyectando el aguinaldo mientras el neto mensual pasa a ser el observado (SPEC-PL§N2).
CREATE TABLE IF NOT EXISTS ingreso (
  id                      INTEGER PRIMARY KEY,
  etiqueta                TEXT,
  modalidad               TEXT,      -- 'modelo' | 'observado' (vocabulario cerrado)
  bruto_centavos          INTEGER,   -- obligatorio si modalidad = 'modelo'
  neto_centavos           INTEGER,   -- obligatorio si modalidad = 'observado'
  dia_pago                INTEGER,   -- 1-31
  inicio                  TEXT,      -- YYYY-MM-DD; deriva el prorrateo del 1er aguinaldo
  aguinaldo_dias          INTEGER,   -- insumo de factorIntegracion (carta/ley del titular)
  dias_vacaciones         INTEGER,   -- idem
  prima_vacacional_pct    REAL,      -- idem
  pct_destinado_aguinaldo REAL,      -- 0-100; alimenta SPEC-DP§P3 enmienda 2
  sesion_id               TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ingreso_etiqueta ON ingreso(etiqueta);

-- Prestación. El campo portante es `clase_flujo`: la semántica de flujo es DATO, no
-- interpretación de quien lee. Sin él, "fondo de ahorro" es una palabra que cada consumidor
-- interpreta distinto (¿entra a caja? ¿ya está en el neto? ¿existe todavía?).
CREATE TABLE IF NOT EXISTS prestacion (
  id             INTEGER PRIMARY KEY,
  etiqueta       TEXT,
  titular        TEXT,      -- → ingreso.etiqueta (clave natural, no id)
  tipo           TEXT,      -- 'fondo_ahorro' | 'vales' | 'prima_vacacional' | 'bono'
  clase_flujo    TEXT,      -- 'entrada-real' | 'transferencia-interna' | 'reduce-vida' | 'latente'
  monto_centavos INTEGER,
  pct_propia     REAL,
  pct_patronal   REAL,
  cadencia       TEXT,      -- 'mensual' | 'anual' | YYYY-MM
  desde          TEXT,      -- YYYY-MM; obligatorio si clase_flujo = 'reduce-vida'
  cuenta_destino TEXT,      -- → cuenta.etiqueta; obligatorio si 'transferencia-interna'
  base_neto      TEXT,      -- 'neto-ya-descuenta-aporte' | 'neto-incluye-aporte' (SPEC-PL§C4)
  disponibilidad TEXT,      -- descriptivo, se imprime; NO modela liquidez fina
  sesion_id      TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_prestacion_etiqueta ON prestacion(etiqueta);
CREATE INDEX IF NOT EXISTS ix_prestacion_titular ON prestacion(titular);
