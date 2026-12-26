// acciones/pagos-hechos — «ya lo pagué» como ACTO de la app local (SPEC-finanzas§pago-hecho-4;
// SPEC-app-local§2, §4: la pantalla P6 «Pagos hechos»).
//
// UN ACTO = `{ver, simular, aplicar}`, como todo acto de la app:
//   · `ver(rutas, {hoy})`   — lee el `ModeloPagos` (sólo lectura, `pagos-disco`) y entrega lo «por
//     pagar» (`porPagarDelModelo`, la MISMA lista de `ops/pagos.sh pague`) y las marcas con su estado.
//   · `simular(est, pedido)` — arma el modelo CON la marca EN MEMORIA (o con la marca retirada) y
//     enseña el antes/después: lo por pagar de esa deuda, su deuda tras pagos, lo que queda del mes y
//     el veredicto. Devuelve el plan y su TOKEN (la huella del pedido más la del modelo leído). NO
//     escribe nada.
//   · `aplicar(plan, {token})` — compara el token (distinto ⇒ `simulacion-caducada`, nada escrito) y
//     escribe por el CLI HIJO —`onboarding-mantenimiento marcar-pago|retirar-pago --json`, la MISMA
//     puerta de la terminal—, con el monto por STDIN. La acción no reimplementa un juez ni abre el
//     ledger para escribir: el hijo vuelve a juzgar la forma y la deuda.
//
// EL MONTO DEL MODELO NO SE RETECLEA: para `minimo`, `pngi` y `previsto` lo toma `montoDelModelo`
// del modelo leído (el capitán lo VE en la simulación) y viaja al hijo por stdin; el token lo cubre,
// así que lo escrito es lo que se vio. `otro` lo teclea el capitán en el formulario.
//
// LA DECISIÓN DE SI UN PAGO CUENTA NO VIVE ACÁ: el estado y el efecto los deriva `pago-hecho.mjs`
// dentro del constructor. Esta acción sólo LEE el modelo de antes y el de después.
//
// CERO ESTADO EN RAM: cada petición relee el ledger. Nada de acá imprime.

import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { abrirLedgerDeLectura, insumosDePagos } from "../pagos-disco.mjs";
import { tablaExiste } from "../ledger.mjs";
import { construirModeloPagos, glosaDeMotivo } from "../pagos-modelo.mjs";
import { interesPlano } from "../pagos-interes.mjs";
import { validarModeloPagos } from "../pagos-contrato.mjs";
import { porPagarDelModelo, pagadoDelPeriodo, montoDelModelo, montoDeLaCelda, celdaDelModelo, erroresDePagoHecho, MOTIVOS_DE_RETIRO, TIPOS_POR_ENTIDAD } from "../pago-hecho.mjs";
import { normalizarEtiqueta } from "../identidad-entidad.mjs";
import { parseAmountToCentavos } from "../ingesta.mjs";
import { correr } from "../verificar-receptor.mjs";
import { estable, negativa } from "./comun.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const CLI_MANTENIMIENTO = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
export const ESPERA_MARCAR_MS = 30000;

const sha = (t) => createHash("sha256").update(t).digest("hex");
/** La huella del modelo LEÍDO (con sus montos, sólo en RAM): si el ledger cambia, cambia el token. */
const huellaDelModelo = (m) => sha(estable(m));
const pesosTexto = (c) => (c / 100).toFixed(2);

/** Lee los insumos y el modelo, una vez. `rutas.raiz` es la de la cobertura y el presupuesto. */
function leer(rutas, hoy) {
  const db = abrirLedgerDeLectura(rutas.db, "app-local");
  if (!db) return negativa("modelo-ilegible", { detalle: "libro-ausente" });
  try {
    if (!tablaExiste(db, "tarjeta")) return negativa("modelo-ilegible", { detalle: "sin-modelo-del-hogar" });
    const insumos = insumosDePagos({ db, dbPath: rutas.db, raiz: rutas.raiz ?? null, hoy });
    const modelo = construirModeloPagos(insumos, { hoy });
    const v = validarModeloPagos(modelo);
    if (!v.ok) return negativa("modelo-ilegible", { detalle: "modelo-invalido" });
    return { ok: true, insumos, modelo };
  } finally { db.close(); }
}

/** The interest cell as the screen reads it: the number or, without one, the reason; a gap is never a zero. */
const interesDeCelda = (c) => ({ estado: c.centavos == null ? "sin-dato" : "derivado", centavos: Number.isInteger(c.centavos) ? c.centavos : null, motivo: c.motivo ?? null, glosa: c.glosa ?? glosaDeMotivo(c.motivo ?? null) });

/**
 * The interest a TYPED amount costs for ONE month (a floor, IVA included): `interesPlano` over what is left to pay
 * after the marks already made, the same account as the model's `costo.por_pago` cells that the buttons read. Only a
 * card has one; a loan or a fixed cost returns null and the screen says nothing.
 */
function interesDelPago(modelo, { entidad, etiqueta }, pago) {
  if (entidad !== "tarjeta") return null;
  const f = modelo.fichas.find((y) => normalizarEtiqueta(y.etiqueta) === normalizarEtiqueta(etiqueta));
  const base = f?.costo?.por_pago?.base;
  if (!base) return null;
  const c = interesPlano({ pngi: base.pngi, tasa: base.tasa_pct, pago });
  return interesDeCelda({ centavos: c.centavos, motivo: c.motivo });
}

/** The model's own interest cell of a card's button (`costo.por_pago`), never recalculated here. */
function interesDelBoton(modelo, { entidad, etiqueta }, tipo) {
  if (entidad !== "tarjeta") return null;
  const c = modelo.fichas.find((y) => normalizarEtiqueta(y.etiqueta) === normalizarEtiqueta(etiqueta))?.costo?.por_pago?.[tipo];
  return c ? interesDeCelda(c) : null;
}

/**
 * What the model already holds for each payment type of a debt (`celdaDelModelo`, never recalculated):
 * the cell with its state, validity and gloss, plus whether it can be marked at all (`registrable`: a
 * positive whole amount, the same test `simular` applies). A zero or a credit is shown as what it is.
 */
function montosDe(modelo, x) {
  return Object.fromEntries(x.tipos.filter((t) => t !== "otro").map((t) => {
    const r = celdaDelModelo(modelo, { entidad: x.entidad, etiqueta: x.etiqueta, tipo: t });
    const c = r.ok ? r.celda : null;
    return [t, {
      estado: c?.estado ?? "sin-dato", centavos: Number.isInteger(c?.centavos) ? c.centavos : null,
      vigente: c?.vigente !== false, glosa: c?.glosa ?? null, motivo: c?.motivo ?? r.motivo ?? null,
      registrable: montoDeLaCelda(r).ok,
      interes: interesDelBoton(modelo, x, t),
    }];
  }));
}

/** Whether the card's sheet gate is open: closed, its amounts are the model's but not yet checked against the statement. */
function fichaAbierta(modelo, x) {
  if (x.entidad !== "tarjeta") return null;
  const f = modelo.fichas.find((y) => normalizarEtiqueta(y.etiqueta) === normalizarEtiqueta(x.etiqueta));
  return f ? f.compuerta?.estado === "confiable" : null;
}

/** The day a loan or a fixed cost falls due when the model knows it (the earliest valid cut of the loan, or the cost's own day); null keeps the month. */
function vencimientoDe(modelo, x) {
  if (x.entidad === "gasto_fijo") return modelo.necesarios.find((y) => normalizarEtiqueta(y.etiqueta) === normalizarEtiqueta(x.etiqueta))?.fecha ?? null;
  if (x.entidad !== "prestamo") return null;
  const dias = modelo.veredicto.meses.flatMap((m) => m.cortes)
    .filter((c) => c.entidad === "prestamo" && c.vigente && normalizarEtiqueta(c.etiqueta) === normalizarEtiqueta(x.etiqueta)).map((c) => c.fecha).sort();
  return dias[0] ?? null;
}

/** VER: lo por pagar y las marcas, con su estado. */
export function ver(rutas, { hoy } = {}) {
  const l = leer(rutas, hoy);
  if (!l.ok) return l;
  const porPagar = porPagarDelModelo(l.modelo).map((x) => {
    const montos = montosDe(l.modelo, x);
    const vence = vencimientoDe(l.modelo, x);
    // What the row shows decides which marks it answers to: its due date, or the model's month when a card has no day.
    const periodo = x.entidad === "tarjeta" ? x.cuando ?? l.modelo.veredicto?.mes : vence ?? x.cuando;
    const marcado = pagadoDelPeriodo(l.modelo.pagos_hechos, { entidad: x.entidad, etiqueta: x.etiqueta, periodo }).centavos;
    for (const t of ["pngi", "previsto"]) if (montos[t]) montos[t].cubierto = marcado > 0 && Number.isInteger(montos[t].centavos) && marcado >= montos[t].centavos;
    return { ...x, montos, marcado_centavos: marcado, ficha_abierta: fichaAbierta(l.modelo, x), vence };
  });
  return { ok: true, hoy, rutas, insumos: l.insumos, modelo: l.modelo, porPagar, marcas: l.modelo.pagos_hechos };
}

const mismo = (a, b) => normalizarEtiqueta(a) === normalizarEtiqueta(b);

/** Lo que la simulación enseña de UNA deuda y del mes: antes y después, mismos campos. */
function foto(m, entidad, etiqueta) {
  const v = m.veredicto;
  const base = {
    queda_mes: v.queda.centavos ?? null, pagado_mes: v.pagado.centavos ?? null,
    disponible: v.disponible.centavos ?? null, cabe: v.cabe, motivo: v.motivo,
  };
  if (entidad === "tarjeta") {
    const f = m.fichas.find((x) => mismo(x.etiqueta, etiqueta));
    const corte = v.meses.flatMap((x) => x.cortes).find((c) => c.vigente && mismo(c.etiqueta, etiqueta));
    return { ...base, por_pagar: corte?.monto.centavos ?? null, deuda: f?.deuda_modelo_tras_pagos.centavos ?? null };
  }
  if (entidad === "prestamo") {
    const p = m.prestamos.find((x) => mismo(x.etiqueta, etiqueta));
    const mens = p?.mensualidad.centavos;
    const pag = p?.pagado_del_mes.centavos ?? 0;
    return { ...base, por_pagar: Number.isInteger(mens) ? Math.max(0, mens - pag) : null, deuda: p?.total_tras_pagos.centavos ?? null };
  }
  const g = m.necesarios.find((x) => mismo(x.etiqueta, etiqueta));
  return { ...base, por_pagar: g?.pendiente.centavos ?? null, deuda: null };
}

/**
 * SIMULAR una marca. `pedido` = {entidad, etiqueta, tipo, fecha, monto?} — el `monto` (texto, en
 * pesos) sólo para `otro`. Niega con su nombre: una deuda que ya no está en lo por pagar, un tipo
 * que no admite, un monto que el modelo no tiene, la forma (`erroresDePagoHecho`) y la marca
 * duplicada.
 */
export function simular(est, pedido = {}) {
  const item = est.porPagar.find((x) => x.entidad === pedido.entidad && mismo(x.etiqueta, pedido.etiqueta));
  if (!item) return negativa("deuda-cambio");
  if (!TIPOS_POR_ENTIDAD[item.entidad].includes(pedido.tipo)) return negativa("pago-rechazado", { errores: ["tipo-no-aplica"] });
  let centavos;
  if (pedido.tipo === "otro") {
    centavos = parseAmountToCentavos(String(pedido.monto ?? "").trim().replace(/^\$/, "").replace(/\s+/g, ""));
  } else {
    const r = montoDelModelo(est.modelo, { entidad: item.entidad, etiqueta: item.etiqueta, tipo: pedido.tipo });
    if (!r.ok) return negativa("monto-sin-dato", { detalle: r.motivo, palabras: glosaDeMotivo(r.motivo) });
    centavos = r.centavos;
  }
  const marca = { entidad: item.entidad, etiqueta: item.etiqueta, fecha: pedido.fecha || est.hoy, centavos: centavos ?? NaN, tipo: pedido.tipo };
  const errores = erroresDePagoHecho(marca, { hoy: est.hoy });
  if (errores.length) return negativa("pago-rechazado", { errores });
  const viva = est.insumos.pagos_hechos.find((x) => x.retirado_en == null && x.entidad === marca.entidad && mismo(x.etiqueta, marca.etiqueta) && x.fecha === marca.fecha && x.centavos === marca.centavos);
  if (viva) return negativa("marca-duplicada", { detalle: `#${viva.id}` });
  const simulada = { id: 0, ...marca, fuente: "declarado", declarado_en: est.hoy, retirado_en: null, retiro_motivo: null };
  const despues = construirModeloPagos({ ...est.insumos, pagos_hechos: [...est.insumos.pagos_hechos, simulada] }, { hoy: est.hoy });
  const nueva = despues.pagos_hechos.find((x) => x.id === 0);
  const firma = { accion: "pagos-hechos.marcar", marca, base: huellaDelModelo(est.modelo) };
  return {
    ok: true, accion: "marcar", marca, rutas: est.rutas, interes: (pedido.tipo === "otro" ? interesDelPago(est.modelo, item, centavos) : interesDelBoton(est.modelo, item, pedido.tipo)),
    antes: foto(est.modelo, marca.entidad, marca.etiqueta), despues: foto(despues, marca.entidad, marca.etiqueta),
    estado: nueva ? { estado: nueva.estado, por: nueva.por, aplica: nueva.aplica, glosa: nueva.glosa, efecto: nueva.efecto, efecto_glosa: nueva.efecto_glosa } : null,
    token: sha(estable(firma)),
  };
}

/** SIMULAR el retiro de UNA marca viva, con su motivo (vocabulario cerrado). */
export function simularRetiro(est, { id, motivo } = {}) {
  const n = Number(id);
  const fila = est.insumos.pagos_hechos.find((x) => x.id === n);
  if (!fila) return negativa("marca-cambio");
  if (fila.retirado_en != null) return negativa("marca-cambio");
  if (!MOTIVOS_DE_RETIRO.includes(motivo)) return negativa("pago-rechazado", { errores: ["motivo-invalido"] });
  const despues = construirModeloPagos({
    ...est.insumos,
    pagos_hechos: est.insumos.pagos_hechos.map((x) => (x.id === n ? { ...x, retirado_en: est.hoy, retiro_motivo: motivo } : x)),
  }, { hoy: est.hoy });
  const firma = { accion: "pagos-hechos.retirar", id: n, motivo, base: huellaDelModelo(est.modelo) };
  return {
    ok: true, accion: "retirar", id: n, motivo, rutas: est.rutas,
    marca: { entidad: fila.entidad, etiqueta: fila.etiqueta, fecha: fila.fecha, centavos: fila.centavos, tipo: fila.tipo },
    antes: foto(est.modelo, fila.entidad, fila.etiqueta), despues: foto(despues, fila.entidad, fila.etiqueta),
    token: sha(estable(firma)),
  };
}

/** El acuse del hijo: la ÚLTIMA línea de stdout, como JSON (versión 1). */
export function acuseDelHijo(r) {
  if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
  let acuse;
  try { acuse = JSON.parse(String(r?.stdout ?? "").trim().split("\n").at(-1)); } catch { return negativa("acuse-ilegible", { codigo: r?.codigo ?? null }); }
  if (!acuse || typeof acuse !== "object" || acuse.version !== 1) return negativa("acuse-ilegible", { codigo: r?.codigo ?? null });
  if (acuse.ok !== true && acuse.motivo === "marca-duplicada" && Number.isSafeInteger(acuse.id) && acuse.id > 0) return negativa("marca-duplicada", { detalle: `#${acuse.id}` });
  if (acuse.ok !== true) return negativa("pago-rechazado", { errores: acuse.errores ?? [acuse.motivo] });
  return { ok: true, acuse };
}

/** Los argumentos del hijo: las MISMAS banderas que `ops/pagos.sh` (sin un monto: va por stdin). */
export function argumentosDelHijo(plan) {
  if (plan.accion === "retirar") {
    return [CLI_MANTENIMIENTO, "retirar-pago", "--db", plan.rutas.db, "--id", String(plan.id), "--motivo", plan.motivo, "--json"];
  }
  const m = plan.marca;
  return [CLI_MANTENIMIENTO, "marcar-pago", "--db", plan.rutas.db, "--entidad", m.entidad, "--etiqueta", m.etiqueta, "--fecha", m.fecha, "--tipo", m.tipo, "--json"];
}

/**
 * APLICAR: con el token de lo simulado (el capitán vio ESE plan) y por el CLI hijo. No decide: compara
 * y entrega. El monto viaja por STDIN, jamás en el argv del hijo.
 */
export async function aplicar(plan, { token } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || typeof plan.token !== "string") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  const entrada = plan.accion === "marcar" ? `${pesosTexto(plan.marca.centavos)}\n` : "";
  return acuseDelHijo(await ejecutar(argumentosDelHijo(plan), { esperaMs: ESPERA_MARCAR_MS, entrada }));
}

export const pagosHechos = Object.freeze({ ver, simular, simularRetiro, aplicar });
