// The helpers the tests of the payroll form share. Every amount here is invented and obvious (11111.11,
// 22222.22…), so a test can assert that none of them leaks out.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { nombreDeControl, nombreDeCasilla } from "../../scripts/lib/formulario-nomina.mjs";
import { recordatorioDeGastos } from "../../scripts/lib/recordatorio-gastos.mjs";

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** El recordatorio REAL: el que sale de `taxonomy.json`, el mismo que le pasa el receptor.
 *  Se lee del archivo y no se escribe acá, porque el punto entero de la lista es que salga de
 *  SU gasto medido y no de un catálogo inventado — tampoco inventado en un test. */
export const recordatorioReal = () =>
  recordatorioDeGastos(JSON.parse(readFileSync(join(RAIZ, "taxonomy.json"), "utf8"))).items;

// Montos INVENTADOS. Si alguno aparece en una salida leak-safe, el test lo caza.
export const INVENTADO = {
  sueldo: "11111.11",
  fondo: "22222.22",
  saldo: "33333.33",
  limite: "44444.44",
  gasto: "55555.55",
};

/** Un envío completo con datos inventados — el que llenaría alguien de verdad, pero sin serlo. */
export function envioCompleto() {
  return {
    "ingreso.modalidad": "observado",
    "ingreso.monto": INVENTADO.sueldo,
    "ingreso.periodicidad_pago": "quincenal",
    "ingreso.dia_pago": "15",
    "ingreso.dia_pago_2": "30",
    "ingreso.inicio": "2023-03-01",
    "ingreso.aguinaldo_dias": "15",
    "ingreso.dias_vacaciones": "12",
    "ingreso.prima_vacacional_pct": "25",
    "prestacion.1.tipo": "fondo_ahorro",
    "prestacion.1.clase_flujo": "entrada-real",
    "prestacion.1.monto": INVENTADO.fondo,
    "prestacion.1.pct_propia": "6.5",
    "prestacion.1.base_neto": "neto-ya-descuenta-aporte",
    "prestacion.1.cadencia": "quincenal",
    // DOS disposiciones al año, marcadas casilla por casilla. No es una ventana de dos meses
    // seguidos: son dos meses cualesquiera, y por eso son dos casillas y no una combinación.
    "prestacion.1.dispone_en.01": "01",
    "prestacion.1.dispone_en.12": "12",
    "tarjeta.1.etiqueta": "tarjeta-inventada",
    "tarjeta.1.institucion": "banco-inventado",
    "tarjeta.1.saldo": INVENTADO.saldo,
    "tarjeta.1.limite": INVENTADO.limite,
    "tarjeta.1.corte": "5",
  };
}

/** Marca los meses `MM` de un bloque de prestación, como lo haría el teléfono. */
export function marcarMeses(bloque, ...meses) {
  const base = nombreDeControl("prestacion", "dispone_en", bloque);
  return Object.fromEntries(meses.map((m) => [nombreDeCasilla(base, m), m]));
}
