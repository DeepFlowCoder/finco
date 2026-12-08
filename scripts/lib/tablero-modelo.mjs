// tablero-modelo — el CONSTRUCTOR del modelo real del tablero (SPEC-tablero§8 enmienda --db).
//
// `renderTablero` (lib/tablero.mjs) es PURO: recibe el modelo como OBJETO y devuelve HTML.
// Este módulo es la mitad que faltaba para cablearlo al ledger REAL: construye ese objeto
// leyendo la base en SÓLO LECTURA, por las librerías del repo (lib/ledger.mjs), jamás con
// sqlite a mano. Es el espejo del fixture sintético: mismo contrato de modelo, distinta fuente.
//
// QUÉ SE DERIVA Y QUÉ NO (§8: el tablero no es un segundo modelo):
//   - tarjetas / préstamos / cuentas / gastos fijos / eventos (→ pendientes) / verificaciones:
//     se leen tal cual del modelo materializado.
//   - `rango`, `patrimonio`, `vida`, `deuda.interes` y `ritual` NO se calculan: se DECLARAN
//     en el fixture y su lógica real es de una entrega posterior. Acá se omiten, y la
//     compuerta de render (§3) los deja cerrados mientras sus campos subyacentes no estén
//     verificados. Los que dependen de valores DECLARADOS (patrimonio, vida) quedan cerrados
//     hoy porque sus campos subyacentes no están verificados; si mañana se verifican antes de
//     que exista esa lógica real, el render los declararía vacíos — riesgo conocido de la
//     deferencia de §8, no de este cableado.
//   - `documentos` (cargados/meses) sale de `mapaDeCobertura`, que lee el DISCO (data/), no el
//     ledger: reimplementarlo acá desde la base sería un segundo modelo de cobertura. Se omite;
//     el marcador de verificación sigue rindiendo N de M campos sin esa línea.
//
// PRIVACIDAD: el modelo construido CONTIENE cifras reales. Vive en memoria y en `output/`
// (gitignored). Este módulo jamás imprime un monto; el CLI reporta conteos, veredictos y
// nombres de panel.

import {
  leerTarjetas,
  leerPrestamos,
  leerCuentas,
  leerGastosFijos,
  leerIngresos,
  leerPrestaciones,
  leerSeguros,
  leerEventos,
  leerVerificaciones,
  leerParticipantes,
  leerPagosHechos,
  evidenciaDePagosHechos,
} from "./ledger.mjs";
import { pagosHechosDesde, resumenDeMarcas } from "./pago-hecho.mjs";
import { diasEnMes } from "./tarjetas.mjs";

const MESES_ES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

/**
 * La quincena que contiene a `hoy` (SPEC-tablero§4: ventana corta, jamás mensual).
 * Día ≤ 15 ⇒ del 1 al 15; si no, del 16 al último día real del mes. Pura y determinista.
 */
export function quincenaDe(hoy) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(hoy || ""));
  if (!m) return null;
  const anio = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  const desdeDia = dia <= 15 ? 1 : 16;
  const hastaDia = dia <= 15 ? 15 : diasEnMes(anio, mes);
  const iso = (d) => `${anio}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return {
    etiqueta: `quincena del ${desdeDia} al ${hastaDia} de ${MESES_ES[mes - 1]}`,
    desde: iso(desdeDia),
    hasta: iso(hastaDia),
  };
}

// SPEC-tablero§9 fija DOS personas arriba: El titular | Pareja. El render (CSS del selector) y la
// spec usan esas dos claves canónicas; el ledger guarda las ETIQUETAS libres del onboarding.
// Se mapea posicionalmente: el primer participante materializado es "titular", el segundo
// "pareja". Un tercero (hoy no existe) cae a su etiqueta normalizada — y su panel de gasto no
// conmutaría con el CSS actual, limitación documentada, no silenciosa.
const PERSONAS_CANONICAS = ["titular", "pareja"];

export function personaDeParticipante(participantes, participanteId) {
  const i = participantes.findIndex((p) => p.id === participanteId);
  if (i < 0) return null;
  return PERSONAS_CANONICAS[i] ?? String(participantes[i].nombre ?? `participante-${i + 1}`).toLowerCase();
}

/**
 * Construye el modelo del hogar desde un ledger ABIERTO (sólo lectura). `hoy` entra como
 * argumento (el reloj lo pone el llamador). No migra, no escribe, no imprime montos.
 *
 * @param {import("node:sqlite").DatabaseSync} db  ledger ya abierto (openLedger).
 * @param {{ hoy: string }} opts  ISO `YYYY-MM-DD`.
 * @returns el mismo objeto-modelo que consume `renderTablero`.
 */
export function construirModelo(db, { hoy }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(hoy || ""))) throw new Error("tablero-modelo: hoy debe ser YYYY-MM-DD");

  const participantes = leerParticipantes(db);
  const personaDe = (id) => personaDeParticipante(participantes, id);

  const tarjetas = leerTarjetas(db).map((t) => ({
    etiqueta: t.etiqueta,
    persona: personaDe(t.participante_id),
    saldo_centavos: t.saldo_centavos,
    limite_centavos: t.limite_centavos,
    tasa: t.tasa,
    corte: t.corte,
    pago: t.pago,
  }));

  const prestamos = leerPrestamos(db).map((p) => ({
    etiqueta: p.etiqueta,
    monto_centavos: p.monto_centavos,
    tasa: p.tasa,
    plazo: p.plazo,
    prioritaria: p.prioritaria,
    dia_pago: p.dia_pago ?? null,
  }));

  const cuentas = leerCuentas(db).map((c) => ({
    etiqueta: c.etiqueta,
    saldo_centavos: c.saldo_centavos,
  }));

  const gastos_fijos = leerGastosFijos(db).map((g) => ({
    etiqueta: g.etiqueta,
    monto_centavos: g.monto_centavos,
  }));

  // Los `evento` del modelo son los pendientes del tablero: fecha (deadline), no estado.
  const pendientes = leerEventos(db).map((e) => ({
    titulo: e.etiqueta,
    deadline: e.deadline,
    estado: "abierto",
  }));

  // SPEC-PL§E1/§E2 — el lado del ingreso viaja TAL CUAL (campos ausentes = null, jamás 0);
  // el tablero sólo lo usa para el marcador de verificación, no rinde cifras con él todavía.
  const ingresos = leerIngresos(db);
  const prestaciones = leerPrestaciones(db);

  const verificaciones = leerVerificaciones(db).map((v) => ({
    entidad: v.entidad,
    etiqueta: v.etiqueta,
    campo: v.campo,
    fuente: v.fuente,
    verificado_en: v.verificado_en,
    ...(v.nota != null && v.nota !== "" ? { nota: v.nota } : {}),
  }));

  // «ya lo pagué» (SPEC-finanzas§pago-hecho-5): qué restarle a cada tarjeta lo decide la MISMA lib que
  // el `ModeloPagos`; la hoja sólo lo compone (`deudaTrasPagos`). Leak-safe hacia la terminal: el CLI
  // del tablero no imprime montos.
  const ph = pagosHechosDesde({
    marcas: leerPagosHechos(db), tarjetas: leerTarjetas(db), prestamos: leerPrestamos(db), gastosFijos: leerGastosFijos(db),
    evidencia: evidenciaDePagosHechos(db), verificaciones: leerVerificaciones(db),
  });
  const rph = resumenDeMarcas(ph.evaluaciones);
  const pagos_hechos = { vivas: rph.vivas, alertas: rph.alertas.map((x) => ({ etiqueta: x.etiqueta, estado: x.estado })), pagado_por_tarjeta: ph.pagadoCortePorEtiqueta };

  // Cero participantes ⇒ `[]` ⇒ el render cae a su default (["titular","pareja"]) — el mismo
  // contrato que el fixture. Con participantes, se mapean posicionalmente a las claves canónicas.
  const personas = participantes.length > 0 ? PERSONAS_CANONICAS.slice(0, participantes.length) : [];

  return {
    personas,
    quincena: quincenaDe(hoy),
    hoy,
    tarjetas,
    prestamos,
    cuentas,
    gastos_fijos,
    pendientes,
    ingresos,
    prestaciones,
    // SPEC-finanzas§documentos-6 (PR 5): las pólizas TAL CUAL; el panel «Vida» nombra su prima al mes.
    seguros: leerSeguros(db),
    verificaciones,
    pagos_hechos,
    // Lo declarado, que el fixture sí trae y el ledger (todavía) no: rango, patrimonio, vida,
    // deuda.interes, ritual, documentos. Se omite A PROPÓSITO — la compuerta lo cierra (§3/§8).
  };
}
