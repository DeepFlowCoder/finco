// Herramientas PURAS del asesor. Reciben un modelo ya leído y sólo devuelven agregados.
// No abren sqlite, no leen disco y no conocen el protocolo MCP.

import { calendarioDePagos, ordenPayoff, tasaNumerica, totalDeuda } from "../tarjetas.mjs";
import { composicionPorMes, capacidadDeAbono } from "../presupuesto-modelo.mjs";
import { abonoParaSaldarTodoEn, simularPlanDeuda } from "../abono-deuda.mjs";
import { estadoDeConfianza, confianzaDeSalida } from "../verificacion.mjs";
import { bloqueDePreguntas, coberturaDeSeguros, estadosDelModelo, huecosDeLaEntrevista } from "./entrevista.mjs";
import { MAX_POR_BLOQUE } from "./cuestionario.mjs";
import { huellaDeIdentidad } from "./huella-identidad.mjs";
import { APLICA_CON_PREPARADO, juzgarPreparado, pendientesDe, sellarPreparado } from "./preparados.mjs";
import { estadosPorTraer } from "../puesta-a-punto.mjs";
import {
  APLICA_CON, MAX_RESPUESTAS_POR_LOTE, conteosDePropuestas, instanciasSuprimidas,
  juzgarLote, sellarPropuesta,
} from "./propuestas.mjs";

export const NOMBRES_DE_HERRAMIENTA = Object.freeze([
  "proximos-cortes",
  "alcanza-este-mes",
  "deuda-total",
  "gasto-por-categoria",
  "por-que-subio-la-deuda",
  "cuando-libre-de-deudas",
  "escenario-de-recorte",
  "que-falta-verificar",
  // §asesor-A8 (PR 1): la primera de las tres herramientas de la entrevista. Nivel C.
  "siguiente-pregunta",
  // §asesor-A8 (PR 2): las otras dos. Nivel C; ninguna escribe el ledger.
  "proponer-cambio",
  "propuestas-pendientes",
  // The phone's cards (FC-Entry 116): the waiting ones as kind, pseudonym, due date and totals; and a sealed draft of an act.
  "tus-tarjetas",
  "preparar-acto",
]);

/**
 * El NIVEL de cada herramienta, declarado UNA vez (`SPEC-finanzas§asesor`). La bitácora lo anota
 * sin calcular el sobre — una negativa por tope no corre la herramienta — y un test cruza esta
 * tabla contra el `nivel` que cada sobre dice de sí mismo.
 */
export const NIVEL_DE_HERRAMIENTA = Object.freeze({
  "proximos-cortes": "B+C",
  "alcanza-este-mes": "B+C",
  "deuda-total": "B+C",
  "gasto-por-categoria": "B+C",
  "por-que-subio-la-deuda": "B+C",
  "cuando-libre-de-deudas": "B+C",
  "escenario-de-recorte": "B+C",
  "que-falta-verificar": "C",
  "siguiente-pregunta": "C",
  "proponer-cambio": "C",
  "propuestas-pendientes": "C",
  "tus-tarjetas": "C",
  "preparar-acto": "C",
});

const METODOS = new Set(["avalancha", "bola-de-nieve", "utilizacion"]);
const RE_MES = /^\d{4}-\d{2}$/;

function letra(n) {
  let out = "";
  for (let x = n + 1; x > 0; x = Math.floor((x - 1) / 26)) {
    out = String.fromCharCode(65 + ((x - 1) % 26)) + out;
  }
  return out;
}

/** Mapa local y estable por llamada; la etiqueta original nunca sale. */
export function mapaDeEtiquetas(tarjetas = [], prestamos = [], seguros = []) {
  return new Map([
    ...tarjetas.map((t, i) => [`tarjeta\0${t.etiqueta}`, `tarjeta ${letra(i)}`]),
    ...prestamos.map((p, i) => [`prestamo\0${p.etiqueta}`, `préstamo ${i + 1}`]),
    // §documentos-6 (D-H (a)): el seguro viaja como `seguro N`, como el préstamo.
    ...(seguros ?? []).map((x, i) => [`seguro\0${x.etiqueta}`, `seguro ${i + 1}`]),
  ]);
}

/** El mapa de TODOS los sujetos con seudónimo del modelo (deudas y seguros). */
const mapaDelModelo = (modelo) => mapaDeEtiquetas(modelo.tarjetas, modelo.prestamos, modelo.seguros);

const etiquetaGenerica = (mapa, tipo, etiqueta) => mapa.get(`${tipo}\0${etiqueta}`) ?? null;

function procedencia(modelo, salida) {
  const estados = estadosDelModelo(modelo);
  const conf = confianzaDeSalida(salida, estados);
  return {
    cobertura: modelo.cobertura ?? { nivel: "ciego", exigibles: null, cargados: null },
    confianza: conf.ok ? {
      estado: estadoDeConfianza(conf), n_evaluados: conf.n_evaluados,
      n_faltan: conf.n_faltan, por_motivo: conf.por_motivo,
    } : { estado: "no-confiable", n_evaluados: 0, n_faltan: 0, por_motivo: {} },
  };
}

function validarMes(mes) {
  if (!RE_MES.test(String(mes ?? ""))) throw new Error("mes-invalido");
}

function validarMetodo(metodo) {
  if (!METODOS.has(metodo)) throw new Error("metodo-desconocido");
}

export function proximosCortes(modelo, { alertaDias = 7 } = {}) {
  const mapa = mapaDeEtiquetas(modelo.tarjetas, modelo.prestamos);
  const calendario = calendarioDePagos(modelo.tarjetas ?? [], modelo.hoy, { alertaDias });
  return {
    herramienta: "proximos-cortes", nivel: "B+C", hoy_mes: String(modelo.hoy).slice(0, 7),
    n_alerta: calendario.n_alerta,
    cortes: calendario.filas.map((f) => ({
      deuda: etiquetaGenerica(mapa, "tarjeta", f.etiqueta),
      corte_dia: f.corte, pago_dia: f.pago,
      corte_mes: f.proximoCorte?.slice(0, 7) ?? null,
      pago_mes: f.proximoPago?.slice(0, 7) ?? null,
      dias_a_pago: f.diasAPago, alerta: f.alerta,
    })),
    procedencia: procedencia(modelo, "calendario-pagos"),
  };
}

export function alcanzaEsteMes(modelo, { nivel = "conservador" } = {}) {
  const p = modelo.presupuesto;
  const fila = p?.capacidad?.find((x) => x.nombre === nivel) ?? null;
  if (!fila) throw new Error("nivel-desconocido");
  return {
    herramienta: "alcanza-este-mes", nivel: "B+C", mes: String(modelo.hoy).slice(0, 7),
    ajuste: nivel, abono_disponible_centavos: fila.abono,
    veredicto: fila.abono == null ? "sin-datos" : fila.abono >= 0 ? "alcanza" : "no-alcanza",
    motivo: fila.motivo,
    procedencia: modelo.procedenciaPresupuesto ?? {
      cobertura: modelo.cobertura ?? { nivel: "ciego", exigibles: null, cargados: null },
      confianza: { estado: p?.ingreso?.completo ? "confiable" : "no-confiable", n_evaluados: p?.ingreso?.filas?.length ?? 0, n_faltan: p?.ingreso?.completo ? 0 : 1, por_motivo: p?.ingreso?.completo ? {} : { "ingreso-incompleto": 1 } },
    },
  };
}

export function deudaTotal(modelo, { metodo = "avalancha" } = {}) {
  validarMetodo(metodo);
  const mapa = mapaDeEtiquetas(modelo.tarjetas, modelo.prestamos);
  const total = totalDeuda(modelo.tarjetas ?? [], modelo.prestamos ?? []);
  const orden = ordenPayoff(modelo.tarjetas ?? [], modelo.prestamos ?? [], metodo);
  if (!orden.ok) throw new Error(orden.motivo);
  return {
    herramienta: "deuda-total", nivel: "B+C", metodo,
    deuda_centavos: total.deuda_centavos, a_favor_centavos: total.a_favor_centavos,
    neto_centavos: total.neto_centavos, completo: total.completo,
    por_tipo: total.por_tipo,
    orden: orden.filas.map((f) => ({
      posicion: f.posicion, deuda: etiquetaGenerica(mapa, f.tipo, f.etiqueta),
      tipo: f.tipo, saldo_centavos: f.saldo_centavos, tasa_pct: f.tasa,
      grupo_tasa: f.grupo_tasa,
    })),
    n_sin_dato: total.sin_dato.length,
    procedencia: procedencia(modelo, "deuda-total"),
  };
}

export function gastoPorCategoria(modelo, { mes } = {}) {
  validarMes(mes);
  const { porMes } = composicionPorMes({ filas: modelo.filas ?? [], tax: modelo.tax });
  const b = porMes[mes] ?? null;
  const categorias = {};
  for (const f of modelo.filas ?? []) {
    if (String(f.fecha ?? "").slice(0, 7) !== mes || !(f.monto_centavos < 0)) continue;
    const id = modelo.tax?.categorias?.some((c) => c.id === f.categoria) ? f.categoria : "sin-categoria";
    categorias[id] = (categorias[id] ?? 0) - f.monto_centavos;
  }
  return {
    herramienta: "gasto-por-categoria", nivel: "B+C", mes,
    n_movimientos: b?.n ?? 0,
    por_categoria: categorias,
    por_necesidad: b ? {
      necesario: b.necesario, discrecional: b.discrecional, mixto: b.mixto,
      deuda: b.deuda, sin_categoria: b["sin-categoria"],
    } : { necesario: 0, discrecional: 0, mixto: 0, deuda: 0, sin_categoria: 0 },
    cobertura: modelo.cobertura ?? { nivel: "ciego", exigibles: null, cargados: null },
  };
}

export function porQueSubioLaDeuda(modelo, { mes } = {}) {
  validarMes(mes);
  const serie = (modelo.trayectoriaDeuda ?? []).filter((x) => RE_MES.test(String(x.fecha ?? "").slice(0, 7)));
  const actual = [...serie].reverse().find((x) => String(x.fecha).slice(0, 7) === mes) ?? null;
  const anteriores = serie.filter((x) => String(x.fecha).slice(0, 7) < mes);
  const anterior = anteriores.at(-1) ?? null;
  const delta = actual && anterior ? actual.deuda_centavos - anterior.deuda_centavos : null;
  return {
    herramienta: "por-que-subio-la-deuda", nivel: "B+C", mes,
    delta_total_centavos: delta,
    direccion: delta == null ? "sin-datos" : delta > 0 ? "sube" : delta < 0 ? "baja" : "igual",
    atribucion: "no-disponible",
    n_snapshots_comparados: actual && anterior ? 2 : 0,
    cobertura: modelo.cobertura ?? { nivel: "ciego", exigibles: null, cargados: null },
  };
}

function deudasParaMotor(modelo, metodo) {
  const orden = ordenPayoff(modelo.tarjetas ?? [], modelo.prestamos ?? [], metodo);
  if (!orden.ok) throw new Error(orden.motivo);
  const programados = new Map((modelo.presupuesto?.programado?.prestamosV ?? []).map((p) => [p.etiqueta, p]));
  return orden.filas.map((f) => ({
    etiqueta: f.etiqueta, tipo: f.tipo, saldoCentavos: f.saldo_centavos,
    tasaAnualPct: f.tasa,
    programadoCentavos: f.tipo === "prestamo" ? (programados.get(f.etiqueta)?.mensual ?? 0) : 0,
    programadoRestantes: f.tipo === "prestamo" ? (programados.get(f.etiqueta)?.restantes ?? null) : null,
  }));
}

export function cuandoLibreDeDeudas(modelo, { metodo = "avalancha", abonoMensualCentavos = null, saldarEn = null } = {}) {
  validarMetodo(metodo);
  const inicioMes = String(modelo.hoy).slice(0, 7);
  const mapa = mapaDeEtiquetas(modelo.tarjetas, modelo.prestamos);
  const deudas = deudasParaMotor(modelo, metodo);
  let r;
  if (saldarEn != null) {
    validarMes(saldarEn);
    r = abonoParaSaldarTodoEn({ deudas, inicioMes, saldarMes: saldarEn });
  } else {
    if (!Number.isInteger(abonoMensualCentavos) || abonoMensualCentavos < 0) throw new Error("abono-invalido");
    r = simularPlanDeuda({ deudas, inicioMes, abonoMensualCentavos });
  }
  if (!r.ok) throw new Error(r.motivo);
  const plan = r.plan ?? r;
  return {
    herramienta: "cuando-libre-de-deudas", nivel: "B+C", metodo, inicio_mes: inicioMes,
    saldado_todo_mes: plan.saldadoMes, abono_mensual_centavos: r.abonoCentavos ?? abonoMensualCentavos,
    interes_total_centavos: plan.interesTotalCentavos,
    por_deuda: plan.porDeuda.map((d) => ({ deuda: etiquetaGenerica(mapa, d.tipo, d.etiqueta), saldado_mes: d.saldadoMes })),
    n_sin_tasa: plan.sinTasa.length,
    procedencia: procedencia(modelo, "tablero:gestion-deuda"),
  };
}

export function escenarioDeRecorte(modelo, { categoria, factor = 0.5, nivel = "conservador" } = {}) {
  if (!modelo.tax?.categorias?.some((c) => c.id === categoria)) throw new Error("categoria-desconocida");
  if (!(factor >= 0 && factor <= 1)) throw new Error("factor-invalido");
  const p = modelo.presupuesto;
  const base = p?.capacidad?.find((x) => x.nombre === nivel) ?? null;
  if (!base) throw new Error("nivel-desconocido");
  const { porMes } = composicionPorMes({ filas: modelo.filas ?? [], tax: modelo.tax });
  const ventana = p.ventana ?? [];
  const totalCategoria = (modelo.filas ?? []).filter((f) => ventana.includes(String(f.fecha).slice(0, 7)) && f.categoria === categoria && f.monto_centavos < 0)
    .reduce((a, f) => a - f.monto_centavos, 0);
  const promedio = Math.round(totalCategoria / Math.max(1, ventana.length));
  const liberado = Math.round(promedio * (1 - factor));
  const capacidad = capacidadDeAbono({
    ingresoTotal: p.ingreso.total, ingresoCompleto: p.ingreso.completo,
    necesarioTotal: p.necesarioTotal, libreActual: Math.max(0, p.libreActual - liberado),
    programadoNoDescontado: p.programado.programadoNoDescontado,
    niveles: [{ nombre: nivel, pct: base.nivel }],
  })[0];
  return {
    herramienta: "escenario-de-recorte", nivel: "B+C", categoria, factor_pct: Math.round(factor * 100),
    delta_abono_centavos: base.abono == null || capacidad.abono == null ? null : capacidad.abono - base.abono,
    abono_resultante_centavos: capacidad.abono,
    veredicto: capacidad.abono == null ? "sin-datos" : capacidad.abono >= 0 ? "alcanza" : "no-alcanza",
    n_meses_base: ventana.length,
    cobertura: modelo.cobertura ?? { nivel: "ciego", exigibles: null, cargados: null },
  };
}

/**
 * `seguros:cobertura` (`SPEC-finanzas§documentos-6`, D-H (a)): por fila, su TIPO, su ESTADO de
 * cobertura y su MES de vencimiento, con seudónimo y huella; por tipo preguntado sin fila,
 * `sin-dato`; y dos conteos. Es lo único que el GO ensanchó: ni aseguradora, ni fecha con día, ni
 * prima, ni suma. Sin el insumo, `seguros` es null (ciego ≠ vacío).
 */
function coberturaDelSobre(modelo, mapa, clave) {
  const c = coberturaDeSeguros(modelo);
  if (!c) return { seguros: null, n_sin_poliza: null, n_sin_leer: null };
  return {
    seguros: c.filas.map((f) => ({
      tipo: f.tipo, estado_vigencia: f.estado, vence_mes: f.vence_mes,
      deuda: f.etiqueta == null ? null : etiquetaGenerica(mapa, "seguro", f.etiqueta),
      huella_identidad: f.etiqueta != null && clave ? huellaDeIdentidad("seguro", f.etiqueta, clave) : null,
    })),
    n_sin_poliza: c.n_sin_poliza, n_sin_leer: c.n_sin_leer,
  };
}

export function queFaltaVerificar(modelo, _args = {}, { clave = null } = {}) {
  const estados = estadosDelModelo(modelo);
  const mapa = mapaDelModelo(modelo);
  const salidas = ["calendario-pagos", "deuda-total", "tablero:gestion-deuda", "seguros:cobertura"];
  return {
    herramienta: "que-falta-verificar", nivel: "C",
    salidas: salidas.map((salida) => {
      const c = confianzaDeSalida(salida, estados);
      return {
        salida, estado: estadoDeConfianza(c), n_evaluados: c.n_evaluados,
        n_faltan: c.n_faltan, por_motivo: c.por_motivo,
        faltantes: c.faltan.map((f) => ({
          tipo: f.entidad, deuda: etiquetaGenerica(mapa, f.entidad, f.etiqueta),
          campo: f.campo, motivo: f.motivo,
        })),
        ...(salida === "seguros:cobertura" ? coberturaDelSobre(modelo, mapa, clave) : {}),
      };
    }),
    cobertura: modelo.cobertura ?? { nivel: "ciego", exigibles: null, cargados: null },
  };
}

/**
 * La entrevista, de a un bloque (`SPEC-finanzas§asesor-A8.2`). Nivel C: catálogo, seudónimos,
 * conteos y huellas. La `clave` es la de la bitácora y la pasa el transmisor: sin ella no hay
 * `huella_identidad` y la herramienta se NIEGA en vez de emitir preguntas sin identidad.
 */
export function siguientePregunta(modelo, { bloque = null, max = MAX_POR_BLOQUE } = {}, { clave = null, propuestas = [], ahora = new Date() } = {}) {
  if (typeof clave !== "string" || clave.length < 32) throw new Error("clave-ausente");
  const mapa = mapaDelModelo(modelo);
  const instancias = huecosDeLaEntrevista(modelo, {
    seudonimo: (entidad, etiqueta) => etiquetaGenerica(mapa, entidad, etiqueta),
    huella: (entidad, etiqueta) => huellaDeIdentidad(entidad, etiqueta, clave),
    // Una pregunta con propuesta pendiente no se repite (PR 2).
    suprimidas: instanciasSuprimidas(propuestas, ahora),
  });
  return { herramienta: "siguiente-pregunta", nivel: "C", ...bloqueDePreguntas(instancias, { bloque, max }) };
}

/** Huella de identidad → sujeto (etiqueta REAL, sólo adentro) de cada deuda viva o retirada, y de cada seguro. */
function identidadesDelModelo(modelo, clave) {
  const mapa = mapaDelModelo(modelo);
  const out = new Map();
  const poner = (entidad, etiqueta) => out.set(huellaDeIdentidad(entidad, etiqueta, clave), {
    entidad, etiqueta, seudonimo: etiquetaGenerica(mapa, entidad, etiqueta),
  });
  for (const t of modelo.tarjetas ?? []) poner("tarjeta", t.etiqueta);
  for (const p of modelo.prestamos ?? []) poner("prestamo", p.etiqueta);
  for (const x of modelo.seguros ?? []) poner("seguro", x.etiqueta);
  for (const r of modelo.retiradas ?? []) if (!out.has(huellaDeIdentidad(r.entidad, r.etiqueta, clave))) poner(r.entidad, r.etiqueta);
  return out;
}

/**
 * Las respuestas de la entrevista → PROPUESTAS sin cifras (`SPEC-finanzas§asesor-A8.5`). Nivel C.
 * No escribe nada: deja los borradores SELLADOS en `ctx.borradores` y el transmisor los escribe
 * sólo si el sobre pasa la compuerta. El sobre dice, por respuesta, el id, la pregunta, el
 * seudónimo y la validación; **ninguna clave ECHA la respuesta**.
 *
 * `ctx`: `clave` (la de la bitácora), `creado_en` (marca local), `hoy`, `nuevoId` (la secuencia del
 * disco), `propuestas` (las que ya hay) y `borradores` (el arreglo donde quedan las nuevas).
 */
export function proponerCambio(modelo, { respuestas } = {}, ctx = {}) {
  const { clave = null, creado_en = null, hoy = modelo.hoy, nuevoId = null, propuestas = [], borradores = null, ahora = new Date(), origen } = ctx;
  if (typeof clave !== "string" || clave.length < 32) throw new Error("clave-ausente");
  if (typeof nuevoId !== "function" || !Array.isArray(borradores) || typeof creado_en !== "string") throw new Error("sin-disco-de-propuestas");
  if (!Array.isArray(respuestas) || respuestas.length < 1 || respuestas.length > MAX_RESPUESTAS_POR_LOTE) throw new Error("lote-invalido");
  const mapa = mapaDelModelo(modelo);
  const instancias = huecosDeLaEntrevista(modelo, {
    seudonimo: (entidad, etiqueta) => etiquetaGenerica(mapa, entidad, etiqueta),
    huella: (entidad, etiqueta) => huellaDeIdentidad(entidad, etiqueta, clave),
  });
  const juicios = juzgarLote({
    respuestas, instancias, identidades: identidadesDelModelo(modelo, clave),
    suprimidas: instanciasSuprimidas(propuestas, ahora), hoy, seguros: modelo.seguros ?? [], origen,
  });
  const salida = juicios.map((j) => {
    let id = null;
    if (j.borrador) {
      id = nuevoId();
      borradores.push(sellarPropuesta(j.borrador, { id, creado_en, clave }));
    }
    return {
      // «la-subo» vale sin propuesta: no hay nada que aplicar (la póliza se sube en la terminal).
      propuesta: id, pregunta_id: j.pregunta_id, deuda: j.deuda,
      validacion: j.errores.length ? "rechazada" : "ok", errores: j.errores,
    };
  });
  return {
    herramienta: "proponer-cambio", nivel: "C",
    n_propuestas: salida.filter((x) => x.propuesta).length,
    n_rechazadas: salida.filter((x) => x.validacion === "rechazada").length,
    propuestas: salida,
    aplica_con: APLICA_CON,
  };
}

/** Sólo conteos por estado (`SPEC-finanzas§asesor-A8.2`). Nivel C. */
export function propuestasPendientes(_modelo, _args = {}, { propuestas = [], ahora = new Date() } = {}) {
  return { herramienta: "propuestas-pendientes", nivel: "C", ...conteosDePropuestas(propuestas, ahora) };
}

/** How many days ahead a payment is a waiting card: the phone's own horizon for «Te esperan». */
const HORIZONTE_DE_PAGOS_DIAS = 45;
/** The expense rows without a category that count as a card of «Ratos libres» are the ones of the last 90 days. */
const DIAS_DE_CLASIFICAR = 90;

const diasAtras = (hoy, n) => {
  const [a, m, d] = String(hoy).split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d - n)).toISOString().slice(0, 10);
};

const CIEGO = Object.freeze({ nivel: "ciego", exigibles: null, cargados: null });

/**
 * The statement cards, by count only: the missing statement of each account that waits («Te esperan»), its older missing months
 * («Ratos libres») and the statements the other ways wait for. `estados` is what the transmitter read from the household's
 * statements folder (`leerEstadosDelHogar`): the setup tasks and the coverage of the same map. Without it, or with a coverage the
 * judge could not read, every count is `null` and the coverage says `ciego`: a gap is never a zero.
 */
function estadosDeLasTarjetas(estados) {
  const vistos = estados?.cobertura?.nivel && estados.cobertura.nivel !== "ciego" ? estadosPorTraer(estados.tareas) : null;
  if (!vistos) return { n_estados_faltantes: null, n_estados_atrasados: null, n_estados_por_incorporar: null, cobertura: CIEGO };
  return {
    n_estados_faltantes: vistos.porBajar.length,
    n_estados_atrasados: vistos.porBajar.reduce((n, x) => n + Math.max(0, x.meses.length - 1), 0),
    n_estados_por_incorporar: vistos.porIncorporar,
    cobertura: { nivel: estados.cobertura.nivel, exigibles: estados.cobertura.exigibles, cargados: estados.cobertura.cargados },
  };
}

/**
 * The waiting cards, as the phone's «Tus tarjetas» would count them, and nothing about what they say: per payment card its kind,
 * the pseudonym of the account, the due date, the statement's minimum and the balance (the balance already crosses in
 * `deuda-total`); three counts; and the statement cards as three more counts with the coverage they were judged on. NEVER a
 * merchant, a description, a file name, a note, an account's name or a statement's month (the gate denies those keys by name).
 */
function tusTarjetas(modelo, _args = {}, { preparados = [], ahora = new Date(), estados = null } = {}) {
  const mapa = mapaDeEtiquetas(modelo.tarjetas, modelo.prestamos);
  const porEtiqueta = new Map((modelo.tarjetas ?? []).map((t) => [t.etiqueta, t]));
  const tarjetas = calendarioDePagos(modelo.tarjetas ?? [], modelo.hoy).filas
    .filter((f) => f.diasAPago != null && f.diasAPago <= HORIZONTE_DE_PAGOS_DIAS && (f.saldo_centavos ?? 0) > 0)
    .map((f) => ({
      tipo: "pago", deuda: etiquetaGenerica(mapa, "tarjeta", f.etiqueta), vence: f.proximoPago, dias_a_pago: f.diasAPago,
      saldo_centavos: f.saldo_centavos, pago_minimo_centavos: porEtiqueta.get(f.etiqueta)?.pago_minimo_centavos ?? null,
    }));
  const desde = diasAtras(modelo.hoy, DIAS_DE_CLASIFICAR);
  const categorias = new Set((modelo.tax?.categorias ?? []).map((c) => c.id));
  const porClasificar = (modelo.filas ?? []).filter((f) => f.monto_centavos < 0 && String(f.fecha) >= desde && String(f.fecha) <= modelo.hoy && !categorias.has(f.categoria)).length;
  const confianza = confianzaDeSalida("calendario-pagos", estadosDelModelo(modelo));
  return {
    herramienta: "tus-tarjetas", nivel: "C", hoy_mes: String(modelo.hoy).slice(0, 7),
    n_tarjetas: tarjetas.length, tarjetas,
    n_por_clasificar: porClasificar,
    n_a_confirmar: confianza.ok ? confianza.n_faltan : null,
    n_preparados: pendientesDe(preparados, ahora),
    ...estadosDeLasTarjetas(estados),
  };
}

/**
 * Leaves ONE sealed draft of an act of the closed list (`preparados.mjs`). It writes nothing by itself: the transmitter writes the
 * draft only if the envelope passes the gate, and the person's tap on the card is what saves it. The envelope says the act, the
 * draft's id and the validation: never the account, the date or the amount.
 */
function prepararActo(modelo, args = {}, ctx = {}) {
  const { clave = null, creado_en = null, hoy = modelo.hoy, nuevoId = null, borradores = null } = ctx;
  if (typeof clave !== "string" || clave.length < 32) throw new Error("clave-ausente");
  if (typeof nuevoId !== "function" || !Array.isArray(borradores) || typeof creado_en !== "string") throw new Error("sin-disco-de-preparados");
  const inverso = new Map([...mapaDelModelo(modelo)].map(([llave, seudonimo]) => [seudonimo, llave.split("\0")]));
  const etiquetaDe = (seudonimo) => {
    const x = inverso.get(seudonimo);
    return x && ["tarjeta", "prestamo"].includes(x[0]) ? { entidad: x[0], etiqueta: x[1] } : null;
  };
  const { borrador, errores } = juzgarPreparado(modelo, args, { hoy, etiquetaDe });
  let id = null;
  if (borrador) {
    id = nuevoId();
    borradores.push(sellarPreparado(borrador, { id, creado_en, clave }));
  }
  return {
    herramienta: "preparar-acto", nivel: "C", acto: borrador?.acto ?? null, preparado: id,
    validacion: errores.length ? "rechazada" : "ok", errores,
    aplica_con: APLICA_CON_PREPARADO,
  };
}

export const HERRAMIENTAS = Object.freeze({
  "proximos-cortes": proximosCortes,
  "alcanza-este-mes": alcanzaEsteMes,
  "deuda-total": deudaTotal,
  "gasto-por-categoria": gastoPorCategoria,
  "por-que-subio-la-deuda": porQueSubioLaDeuda,
  "cuando-libre-de-deudas": cuandoLibreDeDeudas,
  "escenario-de-recorte": escenarioDeRecorte,
  "que-falta-verificar": queFaltaVerificar,
  "siguiente-pregunta": siguientePregunta,
  "proponer-cambio": proponerCambio,
  "propuestas-pendientes": propuestasPendientes,
  "tus-tarjetas": tusTarjetas,
  "preparar-acto": prepararActo,
});
