-- 0010_boda_pago.sql — la tabla de gastos de la boda entra al modelo.
--
-- POR QUÉ EXISTE: muchos pagos de la boda son en EFECTIVO — el ledger (estados de
-- cuenta) nunca los ve. La tabla de gastos de la boda (un CSV en data/boda/) es la
-- FUENTE DE VERDAD de la boda. El ledger (`gasto.boda`) se cuenta APARTE y nunca se
-- suma junto: mismo patrón anti-doble-conteo que `mecanica.*`.
--
-- SEMÁNTICA DE FOTO: `restante_centavos` es CUÁNTO FALTA HOY, no el valor del gasto.
-- Cambia con cada pago. Por eso cada carga REEMPLAZA la tabla entera
-- (DELETE + INSERT) y se sella con `importado_en`. No hay historia acá: la historia
-- vive en el CSV y en los re-imports.
--
-- `fecha_estimada` se DERIVA de `observacion` (plazos relativos: "1 semana antes")
-- anclada a la fecha del evento. Es un dato DERIVADO: `regla_fecha` dice cómo salió,
-- y 'sin-parsear' significa "cayó al día del evento por default, no porque lo diga
-- la tabla" — la distinción existe para que el default conservador no se disfrace
-- de dato real (POBLADO ≠ REAL).

CREATE TABLE IF NOT EXISTS boda_pago (
  id                INTEGER PRIMARY KEY,
  proveedor         TEXT NOT NULL,
  restante_centavos INTEGER NOT NULL,
  observacion       TEXT,
  fecha_estimada    TEXT NOT NULL,  -- ISO YYYY-MM-DD
  regla_fecha       TEXT NOT NULL,  -- 'dias-antes'|'semanas-antes'|'meses-antes'|'dia-evento'|'sin-parsear'
  importado_en      TEXT NOT NULL   -- ISO date de la carga (foto)
);
