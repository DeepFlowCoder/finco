-- 0006_modelo_editable.sql — modelo del hogar EDITABLE por etiqueta (SPEC-onboarding§proyeccion-derivada).
--
-- PROVISIONAL (mismo criterio que 0001–0005). La primera carga real destapó que el modelo no era
-- editable: INSERT plano sin clave natural → duplica al re-correr, sin update posible. Este DDL
-- da a tarjeta/prestamo/meta una `etiqueta` (clave natural, provista por la persona en la entrevista)
-- con UNIQUE INDEX, y agrega las entidades que faltaban (`cuenta`/`gasto_fijo`/`evento` — las dos
-- que el veredicto de FC-023 marcó ❌/⚠️ para SPEC-finanzas§2). El modelo sqlite es una
-- MATERIALIZACIÓN reconstruible de `estadoVigente` (delete+re-insert): los ids de fila NO son
-- estables, la clave es la etiqueta. DDL trackeado (schema no sensible); DATOS gitignored.

-- Etiqueta = clave natural editable. NULL en filas viejas (se limpian al re-proyectar).
ALTER TABLE tarjeta  ADD COLUMN etiqueta TEXT;
ALTER TABLE prestamo ADD COLUMN etiqueta TEXT;
ALTER TABLE meta     ADD COLUMN etiqueta TEXT;

-- UNIQUE por etiqueta (SQLite permite múltiples NULL → no choca con filas viejas).
CREATE UNIQUE INDEX IF NOT EXISTS ux_tarjeta_etiqueta  ON tarjeta(etiqueta);
CREATE UNIQUE INDEX IF NOT EXISTS ux_prestamo_etiqueta ON prestamo(etiqueta);
CREATE UNIQUE INDEX IF NOT EXISTS ux_meta_etiqueta     ON meta(etiqueta);

-- Cuenta bancaria declarada (reemplaza el slot escalar `perfil.bancos[]`). §2: entidad `cuenta`.
CREATE TABLE IF NOT EXISTS cuenta (
  id          INTEGER PRIMARY KEY,
  etiqueta    TEXT,
  institucion TEXT,
  sesion_id   TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_cuenta_etiqueta ON cuenta(etiqueta);

-- Gasto fijo mensual tipado (renta/servicios/colegiatura…).
CREATE TABLE IF NOT EXISTS gasto_fijo (
  id             INTEGER PRIMARY KEY,
  etiqueta       TEXT,
  monto_centavos INTEGER,
  sesion_id      TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_gasto_fijo_etiqueta ON gasto_fijo(etiqueta);

-- Evento/proyecto con deadline (boda, compra de terreno…). §2: entidad `evento` (❌ en FC-023).
CREATE TABLE IF NOT EXISTS evento (
  id          INTEGER PRIMARY KEY,
  etiqueta    TEXT,
  descripcion TEXT,
  deadline    TEXT,
  sesion_id   TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_evento_etiqueta ON evento(etiqueta);
