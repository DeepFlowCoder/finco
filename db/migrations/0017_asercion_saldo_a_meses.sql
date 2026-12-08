-- 0017_asercion_saldo_a_meses — la aserción de saldo aprende el componente NO-revolvente
-- (compras/cargos a meses) que BBVA imprime APARTE del saldo regular.
--
-- POR QUÉ: el estado BBVA parte la deuda en dos —"saldo cargos regulares" (revolvente) y
-- "saldo cargo a meses" (instalaciones diferidas)— y su "saldo deudor total" es la SUMA de
-- ambas. La identidad interna (saldo_anterior − pagos + cargos = saldo_cierre) sólo modela
-- la parte REVOLVENTE; sin este componente, E1 queda rota (sobra) en todo mes con saldo a
-- meses, aun con el CUADRE movimientos↔totales exacto. El componente viaja con la aserción
-- para que E1/E2/E3 lo sumen/encadenen (SPEC-F2§D1, recibo 0095 §4-§5).
--
-- NULLABLE: sólo los emisores con deuda diferida (hoy BBVA) lo declaran. Amex no lo trae
-- (su MSI vive en la tabla de promociones, msi.mjs, no en el saldo de la aserción).

ALTER TABLE asercion_saldo ADD COLUMN saldo_a_meses_centavos INTEGER; -- NULL salvo emisor con deuda a meses
