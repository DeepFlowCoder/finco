-- 0011_asercion_saldo — la aserción de saldo como tabla que SOBREVIVE (SPEC-F1§A1).
--
-- El cuadre contra los totales que declara el documento ocurría UNA vez, al ingerir,
-- y se tiraba. Esta tabla lo PERSISTE como aserción fechada, re-verificable en cada
-- corrida (patrón Beancount/hledger: las balance assertions truenan, todas, siempre).
--
-- SIN foreign key a estado_cuenta — a propósito, patrón entidad_retirada: la aserción
-- es un hecho DEL DOCUMENTO, no de una ingesta particular. borrarEstado NO la arrastra;
-- queda esperando juzgar al pasado nuevo. Un estado borrado sin reemplazo deja la
-- aserción huérfana y `verificar.mjs saldos` la reporta (sin-transacciones), jamás
-- desaparece en silencio.
--
-- periodo es el del ESTADO (estado_cuenta.periodo), no el de las fechas de los
-- movimientos: un ciclo con corte cruza meses y el documento afirma su ciclo.
-- La validación de `convencion` vive en la puerta única (lib), no en el DDL: mismo
-- criterio que el resto de las migraciones (DDL mínimo, guards en la puerta).

CREATE TABLE IF NOT EXISTS asercion_saldo (
  id                      INTEGER PRIMARY KEY,
  institucion             TEXT NOT NULL,       -- la clave de cuenta del ledger (transversal)
  periodo                 TEXT NOT NULL,       -- YYYY-MM (el del ESTADO, no el de las fechas)
  convencion              TEXT NOT NULL,       -- 'deuda' | 'activo' (decide el signo de Δ)
  saldo_anterior_centavos INTEGER,             -- NULL si el documento no lo declara
  saldo_cierre_centavos   INTEGER NOT NULL,    -- lo que el documento DECLARA al cierre
  origen_sha256           TEXT NOT NULL,       -- huella del documento que la declara
  fuente                  TEXT NOT NULL,       -- 'documento' | 'backfill'
  creada_en               TEXT NOT NULL,       -- ISO timestamp
  UNIQUE(institucion, periodo)                 -- una aserción por cuenta-mes; la nueva reemplaza
);
