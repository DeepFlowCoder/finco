// acciones/recurrentes — el ACTO de la auditoría de suscripciones y comisiones
// (`SPEC-app-local§suscripciones`, PR 5): leer lo que se cobra solo, ver cada cargo con su decisión
// y su estado derivado, simular un lote de decisiones con token y aplicarlo por el plan protegido.
//
// LA FORMA de `acciones/etiquetas.mjs`: `{leer, ver, simular, aplicar}`. La diferencia es que este
// acto NO tiene gemelo de terminal para decidir: decidir exige ver el comercio, y el comercio no sale
// a la terminal (recibo 0328). La terminal sólo cuenta (`estadoDe`, `scripts/recurrentes.mjs`).
//
// LO DECIDIBLE es cada suscripción del detector (activa o «ya no cobra») y cada grupo de comisiones
// del banco. Su ANCLA es el `linea_hash` de su ÚLTIMO cobro: una respuesta con otra ancla habla de un
// grupo que ya cambió (llegó otro cobro, se re-ingirió) y NIEGA el lote (`recurrente-cambio`).
//
// EL TOKEN cubre lo que el capitán vio: los conteos por decisión, la huella de las anclas, la huella
// de lo detectado (cobros, importes, confianza, categoría) y el EFECTO EN EL PLAN de todo lo marcado
// «Cancelar». Si el libro cambia entre simular y guardar, la pantalla vuelve a simular desde el estado
// deseado y el token ya no coincide (`simulacion-caducada`); si cambió el store, lo atrapa su huella.
// Sin segundo «sí»: nada se borra y toda decisión se cambia con el mismo acto.
//
// PURO salvo `leer` (abre el libro por el armado único) y `aplicar` (escribe por el io que recibe).
// Nada de acá imprime.

import { createHash } from "node:crypto";
import { leerRecurrentes } from "../recurrentes-disco.mjs";
import {
  DECISIONES, ESTADOS_DE_DECISION, CICLOS_DE_GRACIA, validarDecision, poner, quitar, decisionDe, estadoDeDecision, huerfanas,
} from "../decisiones-recurrentes.mjs";
import { CONFIANZAS } from "../recurrentes-modelo.mjs";
import { variablesVigentes, calcularEscenario, identidadConElPlan, diferenciaConPlan } from "../escenario.mjs";
import { cuerpoDeVariables } from "./escenario.mjs";
import { armarPlan, negativa, aplicarPlan, estable } from "./comun.mjs";

export const TIPOS_DE_RECURRENTE = Object.freeze(["suscripcion", "comision"]);
const CATEGORIA_COMISIONES = "gasto.comisiones";

const sha = (t) => createHash("sha256").update(t).digest("hex");

/** LEER: la única apertura del libro (sólo lectura). `rutas` = las de `leerRecurrentes`. */
export function leer(rutas, { hoy } = {}) {
  let r;
  try {
    r = leerRecurrentes({ rutas, hoy, cuerpoDeVariables, quien: "app-local /suscripciones" });
  } catch (e) {
    return negativa("modelo-ilegible", { detalle: e?.codigo ?? e?.code ?? "recurrentes-ilegibles" });
  }
  if (!r.ok) return negativa(r.motivo, r.detalle ? { detalle: r.detalle } : {});
  return { ok: true, ...r.leido };
}

/**
 * Lo DECIDIBLE, en una forma: suscripciones (las listadas y las que ya no cobran) y grupos de
 * comisiones. `ciclo` es `null` para una comisión «a tu ritmo». `suma` dice si su costo entra a «Se
 * cobra solo» (Segura o Probable y activa; para una comisión, con costo medido): lo posible no entra a
 * ninguna suma (D5), y tampoco al efecto en el plan.
 */
export function decidiblesDe(est) {
  const sus = [...est.deteccion.recurrentes, ...est.deteccion.ya_no_cobran].map((r) => ({
    tipo: "suscripcion", id: r.id, institucion: r.institucion, categoria: r.categoria, confianza: r.confianza,
    ciclo: r.cadencia, cobros: r.cobros, costo: r.costo, vida: r.vida.estado,
    suma: (r.confianza === "segura" || r.confianza === "probable") && r.vida.estado !== "ya-no-cobra",
  }));
  const com = est.comisiones.grupos.map((g) => ({
    tipo: "comision", id: g.id, institucion: g.institucion, categoria: CATEGORIA_COMISIONES, confianza: g.confianza,
    ciclo: g.ritmo.tipo === "cadencia" ? g.ritmo.cadencia : null, cobros: g.cobros, costo: g.ritmo.costo, vida: g.ritmo.vida?.estado ?? null,
    suma: g.ritmo.costo != null,
  }));
  return [...sus, ...com].map((d) => ({ ...d, ancla: d.cobros.at(-1)?.linea_hash ?? null }));
}

/**
 * El estado derivado de UN decidible. Con ciclo, el juez es `estadoDeDecision`. Una comisión «a tu
 * ritmo» no tiene ciclo que observar: una cancelación NUNCA se confirma sola (se dice esperando) y sigue
 * la misma gracia de cobros; jamás se afirma «ya no cobra» sin un ciclo observado.
 */
function estadoDe1(store, d, est) {
  const reg = decisionDe(store, d);
  const intervalos = est.intervalos.filter((v) => v.institucion === d.institucion);
  if (d.ciclo) return { reg, ...estadoDeDecision(reg, { ciclo: d.ciclo, cobros: d.cobros }, { intervalos, hoy: est.hoy }) };
  if (!reg) return { reg, estado: "sin-decidir", cobros_despues: 0, confirma_hasta: null };
  const i = d.cobros.findIndex((c) => c.linea_hash === reg.ancla);
  const n = d.cobros.length - 1 - i;
  // Conservar y revisar no miran el ciclo: el juez de siempre (el ciclo que se le pasa no se lee).
  if (reg.decision !== "cancelar") return { reg, ...estadoDeDecision(reg, { ciclo: "mensual", cobros: d.cobros }, { intervalos, hoy: est.hoy }) };
  return { reg, estado: n > CICLOS_DE_GRACIA ? "cancelar-sigue-cobrando" : "cancelar-esperando", cobros_despues: n, confirma_hasta: null };
}

/** VER: cada decidible con su decisión vigente y su estado, más las decisiones huérfanas. PURO. */
export function ver(est, store = est.decisiones) {
  const items = decidiblesDe(est).map((d) => {
    const e = estadoDe1(store, d, est);
    return { ...d, decision: e.reg?.decision ?? null, estado: e.estado, cobros_despues: e.cobros_despues, confirma_hasta: e.confirma_hasta };
  });
  return { ok: true, hoy: est.hoy, items, huerfanas: huerfanas(store, items).map((h) => ({ ancla: h.ancla, decision: h.decision, fecha: h.fecha })) };
}

/**
 * EL EFECTO EN EL PLAN de todo lo marcado «Cancelar» que todavía suma: la MISMA simulación de «Plan»
 * con `baja.<categoría>` (PR 4), sin guardar nada. Una categoría que el plan no puede dar de baja se
 * CUENTA aparte, jamás se reparte en otra. Sin plan comparable, el motivo y ninguna cifra.
 */
export function efectoEnElPlan(est, vista) {
  const bajas = {};
  let fuera = 0;
  for (const it of vista.items) {
    if (it.decision !== "cancelar" || !it.suma || it.estado === "cancelar-confirmada") continue;
    const bajable = est.base?.bajables?.some((c) => c.categoria === it.categoria);
    if (!bajable) { fuera += 1; continue; }
    bajas[it.categoria] = (bajas[it.categoria] ?? 0) + it.costo.al_mes_centavos;
  }
  const lista = Object.keys(bajas).sort().map((categoria) => ({ categoria, centavos: bajas[categoria] }));
  if (!est.base?.vigente) return { bajas: lista, fuera, motivo: "sin-plan", escenario: null, diferencia: null };
  const identidad = identidadConElPlan(est.base, calcularEscenario(est.base, variablesVigentes(est.base)));
  if (!identidad.ok) return { bajas: lista, fuera, motivo: "escenario-no-reproduce-el-plan", escenario: null, diferencia: null };
  if (!lista.length) return { bajas: lista, fuera, motivo: null, escenario: null, diferencia: null };
  const esc = calcularEscenario(est.base, { ...variablesVigentes(est.base), bajas });
  return {
    bajas: lista, fuera, motivo: esc.motivo ?? null,
    escenario: { libre_en: esc.libre_en, meses: esc.meses, interes_centavos: esc.interes_centavos, deja_de_salir_centavos: esc.deja_de_salir_centavos, abono_centavos: esc.abono_centavos },
    diferencia: diferenciaConPlan(est.base, esc),
  };
}

/** La huella de lo DETECTADO (lo que el capitán vio del libro): si el libro cambia, cambia. */
export function huellaDeLoDetectado(est) {
  return sha(estable(decidiblesDe(est).map((d) => ({
    tipo: d.tipo, id: d.id, ciclo: d.ciclo, confianza: d.confianza, categoria: d.categoria, vida: d.vida, suma: d.suma, costo: d.costo,
    cobros: d.cobros.map((c) => [c.linea_hash, c.fecha, c.importe_centavos]),
  }))));
}

/**
 * SIMULAR un lote. Cada respuesta es `{ancla, decision | null}` (null = quitar la decisión). El ancla
 * es la del ÚLTIMO cobro de un decidible; también se admite, SÓLO para quitarla, la de una decisión
 * huérfana. Cualquier otra ancla niega el lote (`recurrente-cambio`). Una decisión fuera del catálogo
 * queda en `veredictos` y no entra; una igual a la que ya rige no se reescribe (cambiaría su ancla y
 * reiniciaría su espera).
 */
export function simular(est, respuestas = []) {
  const items = decidiblesDe(est);
  const porAncla = new Map(items.filter((d) => d.ancla).map((d) => [d.ancla, d]));
  const vistaAntes = ver(est);
  const deHuerfana = new Set(vistaAntes.huerfanas.map((h) => h.ancla));
  let store = est.decisiones;
  const aceptadas = [];
  const veredictos = [];
  const vistas = new Set();
  for (const r of respuestas) {
    const ancla = r?.ancla;
    if (typeof ancla !== "string" || vistas.has(ancla)) return negativa("recurrente-cambio");
    vistas.add(ancla);
    const d = porAncla.get(ancla);
    const decision = r.decision ?? null;
    if (!d) {
      if (decision === null && deHuerfana.has(ancla)) { store = quitar(store, ancla); aceptadas.push({ ancla, decision: null }); continue; }
      return negativa("recurrente-cambio");
    }
    if (decision !== null) {
      const val = validarDecision({ ancla, decision, fecha: est.hoy });
      veredictos.push({ ancla, ok: val.ok, errores: val.errores });
      if (!val.ok) continue;
    }
    const vigente = decisionDe(store, d)?.decision ?? null;
    if (vigente === decision) continue;
    // Una sola decisión por recurrente: las de cobros anteriores del mismo grupo se retiran.
    for (const c of d.cobros) if (c.linea_hash) store = quitar(store, c.linea_hash);
    if (decision !== null) store = poner(store, { ancla, decision, fecha: est.hoy });
    aceptadas.push({ ancla, decision });
  }
  const despues = ver(est, store);
  const efecto = efectoEnElPlan(est, despues);
  const conteos = Object.fromEntries([...DECISIONES, "quitar"].map((k) => [k, aceptadas.filter((a) => (a.decision ?? "quitar") === k).length]));
  return armarPlan({
    accion: "recurrentes.decidir",
    escrituras: aceptadas.length ? [{ ruta: est.rutas.recurrentes, sha_antes: est.shas.recurrentes, valor: store }] : [],
    firma: {
      conteos,
      invalidas: veredictos.filter((v) => !v.ok).length,
      anclas: sha(aceptadas.map((a) => `${a.ancla}:${a.decision ?? "quitar"}`).sort().join("\n")),
      detectado: huellaDeLoDetectado(est),
      etiquetas: est.shas.etiquetas,
      efecto,
    },
    despues: { decisiones: store },
    aceptadas,
    veredictos,
    vista: despues,
    efecto,
  });
}

/**
 * Lo que el `--estado` de la terminal imprime: SÓLO CONTEOS (sin montos, sin nombres, sin anclas).
 * Es la frontera de la terminal: ninguna clave lleva un valor del libro.
 */
export function estadoDe(est) {
  const v = ver(est);
  const cuenta = (xs, campo, catalogo) => Object.fromEntries(catalogo.map((k) => [k, xs.filter((x) => x[campo] === k).length]));
  const sus = v.items.filter((i) => i.tipo === "suscripcion");
  const com = v.items.filter((i) => i.tipo === "comision");
  return {
    suscripciones: { n: sus.length, por_confianza: cuenta(sus, "confianza", CONFIANZAS), ya_no_cobran: sus.filter((i) => i.vida === "ya-no-cobra").length },
    comisiones: { n: com.length, con_cadencia: com.filter((i) => i.ciclo).length, posibles: est.comisiones.posibles.length },
    debiles: est.deteccion.debiles,
    decisiones: { n: est.decisiones.decisiones.length, por_estado: cuenta(v.items, "estado", ESTADOS_DE_DECISION.filter((e) => e !== "huerfana")), huerfanas: v.huerfanas.length },
  };
}

export const aplicar = aplicarPlan;
export const recurrentes = Object.freeze({ leer, ver, simular, aplicar });
