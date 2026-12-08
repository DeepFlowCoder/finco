// acciones/refinanciar — REGISTRAR UN REFINANCIAMIENTO como acto de la app local (recibo 0402;
// SPEC-onboarding§refinanciamiento, SPEC-finanzas§pago-hecho-6, SPEC-app-local§refinanciar).
//
// Un préstamo NUEVO liquidó tarjetas. El acto es la composición de dos puertas que ya existen, sin
// otro editor ni otra precedencia:
//   1. EL ALTA DEL PRÉSTAMO es la de la ficha (`registro.simular`/`registro.aplicar`, `set-prestamo`):
//      cada dato es tu respuesta (`declarado`) o —si lo tecleas del contrato— el contrato con su fecha.
//      Su estado de cuenta lo confirma después por la puerta de I5 (`set-prestamo --fuente
//      estado-de-cuenta --fecha`), y una diferencia se pregunta en la ficha (D1 = a).
//   2. CADA TARJETA LIQUIDADA es `marcar-pago --tipo otro --traspaso-de <préstamo>` (migración 0051):
//      baja su deuda y su corte, NO sale de lo disponible y su estado de cuenta la confirma con la regla
//      de casado de «ya lo pagué»; la regla de la resta impide contarla dos veces.
//
// UN ACTO = `{leer, ver, simular, aplicar}` + `{simularDeshacer, aplicarDeshacer}`:
//   · `leer(rutas, {hoy})` — el estado de `registro.leer` (sólo lectura; su huella cubre filas, marcas,
//     datos entre fuentes y el modelo, que ya trae las marcas de pago).
//   · `simular(est, pedido)` — PURO. Juzga el alta con el MISMO juicio de la ficha, las liquidaciones
//     contra el monto del préstamo, arma el `ModeloPagos` EN MEMORIA con el préstamo y las marcas, y
//     enseña el antes/después. Devuelve los actos y su TOKEN. No escribe.
//   · `aplicar(plan, {token})` — compara el token y escribe por los CLI HIJOS de siempre: primero el
//     préstamo (sin él, ninguna marca encuentra su préstamo y la puerta las niega), después una marca por
//     tarjeta, con el monto por STDIN. Si una marca falla, el préstamo ya quedó: se dice
//     `refinanciamiento-incompleto` y deshacer lo limpia.
//   · DESHACER (es REVERSIBLE, por eso es un acto `cotidiana`): retira cada marca del traspaso
//     (`retirar-pago --motivo error-de-captura`) y retira el préstamo (`retirar`, que se reactiva). No se
//     borra nada: las marcas y el alta quedan como historia.
//
// La atribución (FC_QUIEN) la pone el candado de la app a cada hijo (`conEscritura`); este acto no
// elige quién escribe. CERO ESTADO EN RAM. Nada de acá imprime.

import { createHash } from "node:crypto";
import { construirModeloPagos } from "../pagos-modelo.mjs";
import { validarModeloPagos } from "../pagos-contrato.mjs";
import { normalizarEtiqueta } from "../identidad-entidad.mjs";
import { correr } from "../verificar-receptor.mjs";
import { estable, negativa } from "./comun.mjs";
import { convertirCampo } from "../onboarding-proyeccion.mjs";
import { normalizarImporte } from "../juzgar-set.mjs";
import { registro, fotoDelRegistro, glosaDeRegistro, CLI_MANTENIMIENTO, ESPERA_REGISTRO_MS } from "./registro.mjs";
import { juzgarLiquidaciones, marcasDeTraspaso, refinanciamientosDelModelo, fotoDelCambio, glosaDeRefinanciamiento } from "../refinanciamiento.mjs";

const sha = (t) => createHash("sha256").update(t).digest("hex");
const mismo = (a, b) => normalizarEtiqueta(a) === normalizarEtiqueta(b);
const pesosTexto = (c) => `${Math.trunc(c / 100)}.${String(c % 100).padStart(2, "0")}`;

/** El motivo con que `retirar` deja el préstamo de un refinanciamiento deshecho. */
export const MOTIVO_DE_DESHACER = "refinanciamiento deshecho";

/** La glosa de una categoría: la del acto o, si viene del alta, la de la ficha. */
export const glosaDeRefinanciar = (cat) => glosaDeRefinanciamiento(cat) ?? glosaDeRegistro(cat);

// ── LEER y VER ───────────────────────────────────────────────────────────────────────────────

/** El estado del acto: el de la ficha (sólo lectura). `rutas` = {db, store, raiz?}. */
export function leer(rutas, { hoy } = {}) {
  return registro.leer(rutas, { hoy });
}

/** Lo que la pantalla ofrece: las tarjetas vivas con su deuda hoy y los refinanciamientos registrados. */
export function ver(est) {
  const tarjetas = est.filas.activas.tarjeta.map((t) => {
    const f = est.modelo.fichas.find((x) => mismo(x.etiqueta, t.etiqueta));
    return { etiqueta: t.etiqueta, deuda_centavos: f?.deuda_modelo_tras_pagos?.centavos ?? null };
  }).sort((a, b) => a.etiqueta.localeCompare(b.etiqueta));
  return { ok: true, hoy: est.hoy, tarjetas, refinanciamientos: refinanciamientosDelModelo(est.modelo) };
}

// ── SIMULAR ──────────────────────────────────────────────────────────────────────────────────

const texto = (v) => (v == null ? "" : String(v).trim());

/** El pedido recortado: `prestamo` (los datos del alta), `fecha` del traspaso y las tarjetas elegidas. */
function normalizarPedido(p = {}) {
  const pr = p.prestamo ?? {};
  return {
    prestamo: {
      etiqueta: texto(pr.etiqueta), institucion: texto(pr.institucion), monto: texto(pr.monto), tasa: texto(pr.tasa),
      plazo: texto(pr.plazo), dia_pago: texto(pr.dia_pago), pago_mensual: texto(pr.pago_mensual), contrato_fecha: texto(pr.contrato_fecha),
    },
    fecha: texto(p.fecha),
    tarjetas: (Array.isArray(p.tarjetas) ? p.tarjetas : []).map((t) => ({ etiqueta: texto(t?.etiqueta), monto: texto(t?.monto) })).filter((t) => t.etiqueta !== ""),
  };
}

/**
 * EL ALTA DEL PRÉSTAMO como pedido de la ficha. De memoria, todo dato que se confirma con papeles es tu
 * respuesta (`declarado`); con la fecha del contrato, tasa, plazo y mensualidad son del contrato (el
 * monto no: lo confirma su estado de cuenta). Sin contrato no hay mensualidad: el plan la calcula.
 */
function pedidoDeFicha(pr) {
  const conContrato = pr.contrato_fecha !== "";
  // La mensualidad sin contrato no viaja: la niega `mensualidad-pide-contrato` con su nombre.
  const conMensualidad = pr.pago_mensual !== "" && conContrato;
  const valores = { monto: pr.monto, tasa: pr.tasa, plazo: pr.plazo, "dia-pago": pr.dia_pago, institucion: pr.institucion };
  if (conMensualidad) valores["pago-mensual"] = pr.pago_mensual;
  const papel = conContrato ? "contrato" : "declarado";
  const fuentes = { monto: "declarado", tasa: papel, plazo: papel, ...(conMensualidad ? { "pago-mensual": "contrato" } : {}) };
  return { entidad: "prestamo", modo: "alta", etiqueta: pr.etiqueta, valores, fuentes, fechas: conContrato ? { contrato: pr.contrato_fecha } : {} };
}

/** Las negativas del acto que la ficha no conoce: lo que un refinanciamiento exige además del alta. */
function exigenciasPropias(pr) {
  const e = [];
  if (pr.institucion === "") e.push("acreedor-requerido");
  if (pr.monto === "") e.push("monto-del-prestamo-requerido");
  if (pr.dia_pago === "") e.push("dia-de-pago-requerido");
  if (pr.pago_mensual !== "" && pr.contrato_fecha === "") e.push("mensualidad-pide-contrato");
  return e;
}

const rechazo = (errores) => negativa("refinanciamiento-rechazado", { errores, glosas: errores.map((c) => glosaDeRefinanciar(c) ?? c) });

/**
 * SIMULAR un refinanciamiento. `pedido` = {prestamo: {etiqueta, institucion, monto, tasa, plazo,
 * dia_pago, pago_mensual?, contrato_fecha?}, fecha, tarjetas: [{etiqueta, monto}]} — los importes en
 * pesos como se teclean. Niega TODO O NADA con `refinanciamiento-rechazado` y sus categorías.
 */
export function simular(est, pedidoCrudo = {}) {
  const pedido = normalizarPedido(pedidoCrudo);
  const pr = pedido.prestamo;
  const errores = exigenciasPropias(pr);
  const ficha = registro.simular(est, pedidoDeFicha(pr));
  if (!ficha.ok) for (const c of ficha.errores ?? [ficha.motivo]) if (!errores.includes(c)) errores.push(c);
  // El monto del préstamo como lo guardará la proyección (la MISMA conversión de la ficha): las
  // liquidaciones se juzgan contra él aunque el alta se niegue por otra cosa, y se dicen juntas.
  const montoPrestamo = pr.monto === "" ? null : convertirCampo("prestamo", "monto", normalizarImporte(pr.monto))?.valor ?? null;
  const liq = juzgarLiquidaciones({ tarjetas: pedido.tarjetas, vivas: est.filas.activas.tarjeta, prestamoCentavos: montoPrestamo, fecha: pedido.fecha, hoy: est.hoy });
  // Sin monto del alta, el alta ya dijo por qué (vacío, mal escrito o la ficha se negó): no se repite.
  if (!liq.ok) for (const c of liq.errores) if (!errores.includes(c) && !(c === "monto-del-prestamo-requerido" && montoPrestamo == null)) errores.push(c);
  if (errores.length) return rechazo(errores);

  // EL HOGAR CON EL REFINANCIAMIENTO, en memoria: el alta de la ficha y las marcas del traspaso.
  const etiqueta = ficha.etiqueta;
  const marcas = marcasDeTraspaso({ prestamo: etiqueta, fecha: pedido.fecha, liquidaciones: liq.liquidaciones, hoy: est.hoy });
  const insumosDespues = { ...ficha.insumosDespues, pagos_hechos: [...(ficha.insumosDespues.pagos_hechos ?? []), ...marcas] };
  const despues = construirModeloPagos(insumosDespues, { hoy: est.hoy });
  if (!validarModeloPagos(despues).ok) return negativa("modelo-ilegible", { detalle: "simulacion-invalida" });

  const cuales = { prestamo: etiqueta, tarjetas: liq.liquidaciones.map((l) => l.etiqueta) };
  const actos = {
    marcas: liq.liquidaciones.map((l) => ({
      etiqueta: l.etiqueta,
      args: ["marcar-pago", "--entidad", "tarjeta", "--etiqueta", l.etiqueta, "--fecha", pedido.fecha, "--tipo", "otro", "--traspaso-de", etiqueta, "--json"],
      stdin: `${pesosTexto(l.centavos)}\n`,
    })),
  };
  const firma = { accion: "refinanciar", pedido: { ...pedido, prestamo: { ...pr, etiqueta } }, ficha: ficha.token, actos, base: est.huella };
  return {
    ok: true, accion: "refinanciar", rutas: est.rutas, etiqueta, fecha: pedido.fecha,
    liquidaciones: liq.liquidaciones, liquidado_centavos: liq.liquidado_centavos, resto_centavos: liq.resto_centavos,
    prestamo_centavos: montoPrestamo, con_contrato: pr.contrato_fecha !== "",
    antes: fotoDelCambio(est.modelo, cuales), despues: fotoDelCambio(despues, cuales),
    registro_antes: fotoDelRegistro(est.modelo, est.insumos, est.hoy), registro_despues: fotoDelRegistro(despues, insumosDespues, est.hoy),
    pedido: firma.pedido, ficha, actos, token: sha(estable(firma)),
  };
}

// ── APLICAR ──────────────────────────────────────────────────────────────────────────────────

/** El acuse JSON de una marca hija (la última línea de stdout, versión 1), o null. */
function acuseDeMarca(r) {
  try {
    const a = JSON.parse(String(r?.stdout ?? "").trim().split("\n").at(-1));
    return a && typeof a === "object" && a.version === 1 ? a : null;
  } catch { return null; }
}

/**
 * APLICAR: con el token de lo simulado. Primero el préstamo, por la puerta de la ficha (que vuelve a
 * juzgar todo); si se niega, nada se escribió. Después una marca por tarjeta. Una marca que falla deja
 * el préstamo escrito y lo dice (`refinanciamiento-incompleto`, `escrito: true`), con las que sí entraron.
 */
export async function aplicar(plan, { token } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || typeof plan.token !== "string" || plan.accion !== "refinanciar") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  const alta = await registro.aplicar(plan.ficha, { token: plan.ficha.token }, ejecutar);
  if (!alta.ok && !alta.escrito) return alta;
  const marcadas = [];
  const fallidas = [];
  for (const m of plan.actos.marcas) {
    const r = await ejecutar([CLI_MANTENIMIENTO, ...m.args, "--db", plan.rutas.db], { esperaMs: ESPERA_REGISTRO_MS, entrada: m.stdin });
    const a = acuseDeMarca(r);
    if (r?.motivo !== "tiempo-agotado" && r?.codigo === 0 && a?.ok === true && a.traspaso_de != null) marcadas.push(m.etiqueta);
    else fallidas.push({ etiqueta: m.etiqueta, motivo: r?.motivo === "tiempo-agotado" ? "tiempo-agotado" : a?.motivo ?? "marca-rechazada" });
  }
  if (fallidas.length) return negativa("refinanciamiento-incompleto", { escrito: true, marcadas, fallidas, alta_completa: alta.ok === true });
  return { ok: true, escrito: true, etiqueta: plan.etiqueta, marcadas, alta_completa: alta.ok === true };
}

// ── DESHACER ─────────────────────────────────────────────────────────────────────────────────

/**
 * SIMULAR DESHACER el refinanciamiento de `prestamo`: sus marcas vivas se retiran y el préstamo (si
 * sigue vivo) se retira. El antes/después sale del MISMO constructor, sin el préstamo y con las
 * marcas retiradas.
 */
export function simularDeshacer(est, pedido = {}) {
  const nombre = texto(pedido.prestamo);
  const grupo = refinanciamientosDelModelo(est.modelo).find((g) => mismo(g.prestamo, nombre)) ?? null;
  if (!grupo) return rechazo(["nada-que-deshacer"]);
  const ids = new Set(grupo.tarjetas.map((t) => t.id));
  const insumosDespues = {
    ...est.insumos,
    prestamos: est.insumos.prestamos.filter((p) => !mismo(p.etiqueta, grupo.prestamo)),
    pagos_hechos: est.insumos.pagos_hechos.map((m) => (ids.has(m.id) ? { ...m, retirado_en: est.hoy, retiro_motivo: "error-de-captura" } : m)),
  };
  const despues = construirModeloPagos(insumosDespues, { hoy: est.hoy });
  if (!validarModeloPagos(despues).ok) return negativa("modelo-ilegible", { detalle: "simulacion-invalida" });
  const cuales = { prestamo: grupo.prestamo, tarjetas: grupo.tarjetas.map((t) => t.etiqueta) };
  const actos = {
    marcas: grupo.tarjetas.map((t) => ({ id: t.id, etiqueta: t.etiqueta, args: ["retirar-pago", "--id", String(t.id), "--motivo", "error-de-captura", "--json"] })),
    prestamo: grupo.vivo ? ["retirar", "--entidad", "prestamo", "--etiqueta", grupo.prestamo, "--motivo", MOTIVO_DE_DESHACER] : null,
  };
  const firma = { accion: "refinanciar.deshacer", prestamo: grupo.prestamo, actos, base: est.huella };
  return {
    ok: true, accion: "refinanciar.deshacer", rutas: est.rutas, etiqueta: grupo.prestamo, vivo: grupo.vivo,
    tarjetas: grupo.tarjetas.map((t) => ({ etiqueta: t.etiqueta, centavos: t.centavos })),
    antes: fotoDelCambio(est.modelo, cuales), despues: fotoDelCambio(despues, cuales),
    actos, token: sha(estable(firma)),
  };
}

/** APLICAR DESHACER: compara el token; retira cada marca y después el préstamo. Lo que falle se dice. */
export async function aplicarDeshacer(plan, { token } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || typeof plan.token !== "string" || plan.accion !== "refinanciar.deshacer") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  const retiradas = [];
  const fallidas = [];
  for (const m of plan.actos.marcas) {
    const r = await ejecutar([CLI_MANTENIMIENTO, ...m.args, "--db", plan.rutas.db], { esperaMs: ESPERA_REGISTRO_MS });
    const a = acuseDeMarca(r);
    if (r?.codigo === 0 && a?.ok === true) retiradas.push(m.etiqueta);
    else fallidas.push({ etiqueta: m.etiqueta, motivo: r?.motivo === "tiempo-agotado" ? "tiempo-agotado" : a?.motivo ?? "retiro-rechazado" });
  }
  let prestamoRetirado = false;
  if (plan.actos.prestamo && !fallidas.length) {
    const r = await ejecutar([CLI_MANTENIMIENTO, ...plan.actos.prestamo, "--db", plan.rutas.db], { esperaMs: ESPERA_REGISTRO_MS });
    prestamoRetirado = r?.codigo === 0 && /RETIRADA —/.test(String(r?.stdout ?? ""));
    if (!prestamoRetirado) fallidas.push({ etiqueta: plan.etiqueta, motivo: r?.motivo === "tiempo-agotado" ? "tiempo-agotado" : "retiro-rechazado" });
  }
  if (fallidas.length) return negativa("deshacer-incompleto", { escrito: retiradas.length > 0, retiradas, fallidas });
  return { ok: true, escrito: true, etiqueta: plan.etiqueta, retiradas, prestamo_retirado: prestamoRetirado };
}

export const refinanciar = Object.freeze({ leer, ver, simular, aplicar, simularDeshacer, aplicarDeshacer });
