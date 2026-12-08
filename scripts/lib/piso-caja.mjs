// «piso b», capitán 2026-11-11: sólo gasto declarado, sin tocar ahorro de metas.
import { estadoDeEntidad, confianzaDeSalida, estadoDeConfianza, indexar } from "./verificacion.mjs";
import { rastroDeFaltantes } from "./huecos-estado.mjs";
import { normalizarEtiqueta } from "./identidad-entidad.mjs";
import { celda } from "./pagos-contrato.mjs";

export const MOTIVOS_DE_CAJA = Object.freeze({
  "sin-cuentas-de-gasto": "Piso de caja no disponible: no has declarado una cuenta para gasto. Se conserva el rango del presupuesto.",
  "cuentas-reservadas-para-metas": "Piso de caja no disponible: las cuentas declaradas para gasto están reservadas para metas. Su ahorro no se cuenta como dinero para gastar.",
  "saldo-de-gasto-no-vigente": "Piso de caja no disponible: falta saldo con verificación vigente en alguna cuenta de gasto. Se conserva el rango del presupuesto.",
  "metas-de-caja-sin-leer": "Piso de caja no disponible: no se pudieron leer las metas para excluir sus cuentas de ahorro. Se conserva el rango del presupuesto.",
});

export function pisoDeCaja({ cuentas = [], verificaciones = [], metas = [], hoy } = {}) {
  const ahorro = new Set((metas ?? []).filter((m) => m.cuenta).map((m) => normalizarEtiqueta(m.cuenta)));
  const declaradas = cuentas.filter((c) => c.de_gasto === 1);
  const elegidas = metas === null ? [] : declaradas.filter((c) => !ahorro.has(normalizarEtiqueta(c.etiqueta)));
  const estados = estadoDeEntidad("cuenta", elegidas, indexar(verificaciones), hoy).map((e, i) => ({
    ...e, campos: e.campos.map((c) => ({ ...c, verificado: c.verificado && c.presente
      && Number.isInteger(elegidas[i].saldo_centavos) && Number.isInteger(c.dias_desde) && c.dias_desde >= 0 })),
  }));
  const conf = confianzaDeSalida("presupuesto:piso-caja", { cuenta: estados });
  const estado = estadoDeConfianza(conf);
  const motivo = metas === null ? "metas-de-caja-sin-leer" : !declaradas.length ? "sin-cuentas-de-gasto"
    : !elegidas.length ? "cuentas-reservadas-para-metas" : estado !== "confiable" ? "saldo-de-gasto-no-vigente" : null;
  const saldo = motivo ? celda({ estado: "sin-dato", centavos: null, motivo, glosa: MOTIVOS_DE_CAJA[motivo] })
    : celda({ estado: "derivado", fuente: "modelo", centavos: elegidas.reduce((s, c) => s + c.saldo_centavos, 0),
      supuesto: "Suma de saldos con verificación vigente de las cuentas declaradas de gasto, excluyendo toda cuenta de una meta; caducidad del juez de verificación." });
  const compuerta = { ...conf, clave: "presupuesto:piso-caja", estado, desglose: rastroDeFaltantes(conf),
    precondicion: estado === "no-confiable" ? { tipo: "comando", texto: "node scripts/verificar.mjs listar --plan" } : { tipo: "ninguna", texto: null } };
  return { compuerta, saldo, motivo, n_excluidas_meta: declaradas.length - elegidas.length };
}
