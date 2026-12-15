import { RUTAS } from "../contrato.mjs";
import { huecos as actoHuecos, GLOSAS_DE_DOCUMENTO, puertaDeDocumento, erroresDeCierre, pedidoDeFormulario } from "../../acciones/huecos.mjs";
import { textoDeCierre } from "../pantallas/huecos.mjs";
import { base, codigoDe, dibujar, glosa, hueco, rechazo } from "./comun.mjs";
import { leerRegistro, estadoDeRegistro, rutasDeHuecos } from "./registro.mjs";

const filtroDe = (x) => (typeof x === "string" ? x : "");

export function leerHuecos(ctx, hoy) {
  const est = actoHuecos.ver(rutasDeHuecos(ctx), { hoy });
  if (!est.ok) return { negativa: rechazo("No se pudieron leer tus datos por verificar", [hueco(est.motivo)], est.motivo === "sin-modelo" ? 200 : 500) };
  return { est };
}

/** La lista vive dentro de Tu registro: se dibuja esa página, con el paso y su filtro de panel. */
function aRegistro(ctx, hoy, opciones, codigo = 200) {
  const r = leerRegistro(ctx, hoy);
  return r.negativa ?? r.v.dibujaConAgentes((v) => dibujar(estadoDeRegistro(v, opciones), codigo));
}

/** Un dato que ya no está (o que cambió de vía) vuelve al PASO con su motivo: la pantalla era vieja. */
const aLaLista = (ctx, hoy, motivo, tablero) => aRegistro(ctx, hoy, { tablero, huecos: [hueco(motivo)] }, codigoDe(motivo) === 200 ? 409 : codigoDe(motivo));
export const esDeIdentidad = (motivo) => ["hueco-no-esta-abierto", "via-cambio", "identidad-incompleta", "via-desconocida"].includes(motivo);

const pasoDe = (est, paso, h, tablero, extra = {}) => base("huecos", { paso, hoy: est.hoy, tablero, hueco: actoHuecos.dato(est, h), ...extra });

/** El documento del dato: los PDFs de su carpeta, o por qué no hay y qué lo destraba. */
function estadoDeDocumento(est, d, tablero, huecos = []) {
  return pasoDe(est, "documento", d.hueco, tablero, {
    huecos,
    documento: {
      archivos: d.archivos.map((a) => ({ ruta: a.ruta, nombre: a.nombre })), carpeta: d.carpeta, emisor: d.emisor,
      motivo: d.motivo, glosa: d.motivo ? GLOSAS_DE_DOCUMENTO[d.motivo] ?? d.motivo : null, puerta: d.motivo ? puertaDeDocumento(d.motivo, d.hueco) : null,
    },
  });
}

function buscarDocumento(_ins, { cuerpo, ctx, hoy }) {
  const tablero = filtroDe(cuerpo.tablero);
  const r = leerHuecos(ctx, hoy);
  if (r.negativa) return r.negativa;
  const d = actoHuecos.documentos(r.est, pedidoDeFormulario(cuerpo));
  if (!d.ok) return aLaLista(ctx, hoy, d.motivo, tablero);
  return dibujar(estadoDeDocumento(r.est, d, tablero));
}

/** Los renglones de ESE documento, con la huella de sus bytes. Leer no escribe nada. */
async function leerCandidatos(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  const tablero = filtroDe(cuerpo.tablero);
  const r = leerHuecos(ctx, hoy);
  if (r.negativa) return r.negativa;
  const pedido = { ...pedidoDeFormulario(cuerpo), archivo: cuerpo.archivo ?? "" };
  const c = await actoHuecos.candidatos(r.est, pedido, ejecutar);
  if (!c.ok) {
    if (esDeIdentidad(c.motivo)) return aLaLista(ctx, hoy, c.motivo, tablero);
    const d = actoHuecos.documentos(r.est, pedido);
    if (!d.ok) return aLaLista(ctx, hoy, d.motivo, tablero);
    return dibujar(estadoDeDocumento(r.est, d, tablero, [hueco(c.motivo, c.detalle ?? null)]), codigoDe(c.motivo) === 200 ? 400 : codigoDe(c.motivo));
  }
  return dibujar(pasoDe(r.est, "candidatos", c.hueco, tablero, {
    candidatos: {
      archivo: c.archivo, nombre_archivo: c.nombre_archivo, huella: c.huella, ocr: c.ocr, emisor: c.emisor,
      lista: c.candidatos.map((x) => ({ indice: x.indice, valor: String(x.valor ?? ""), contexto: x.contexto ?? "", dudoso: x.dudoso === true })),
    },
  }));
}

/**
 * Lo que el formulario de GUARDAR lleva oculto: el pedido tal como se simuló (los `name=` de
 * `pedidoDeFormulario`). `visto.<n>` es el valor del renglón que se eligió, sólo para decirlo.
 */
const CAMPOS_DE_PEDIDO = ["entidad", "etiqueta", "campo", "via", "fuente", "valor", "acompanante", "archivo", "indice", "emisor", "huella", "ocr", "dudoso", "acepto-dudoso"];
const pedidoOculto = (c) => Object.fromEntries(CAMPOS_DE_PEDIDO.filter((k) => typeof c[k] === "string" && c[k].trim() !== "").map((k) => [k, c[k].trim()]));
const tecleadoDeHueco = (c) => ({ fuente: c.fuente ?? null, valor: c.valor ?? null, acompanante: c.acompanante ?? null });

/** Una simulación negada, como la dibuja el paso: cada motivo con su glosa, y lo tecleado intacto. */
function simulacionNegada(plan) {
  const errores = plan.motivo === "cierre-rechazado" ? erroresDeCierre(plan.errores) : [{ motivo: plan.motivo, glosa: glosa(plan.motivo) }];
  return { ok: false, errores: errores.map((x) => ({ ...x, glosa: x.glosa.length >= 8 ? x.glosa : `el carril lo negó: ${x.glosa}` })) };
}

function simularHueco(_ins, { cuerpo, ctx, hoy }) {
  const tablero = filtroDe(cuerpo.tablero);
  const r = leerHuecos(ctx, hoy);
  if (r.negativa) return r.negativa;
  const pedido = pedidoDeFormulario(cuerpo);
  const plan = actoHuecos.simular(r.est, pedido);
  if (!plan.ok && esDeIdentidad(plan.motivo)) return aLaLista(ctx, hoy, plan.motivo, tablero);
  const h = plan.ok ? plan.hueco : actoHuecos.hueco(r.est, pedido).hueco;
  const visto = cuerpo.indice != null ? { valor: cuerpo[`visto.${cuerpo.indice}`] ?? null } : null;
  const simulacion = plan.ok
    ? { ok: true, token: plan.token, paso: plan.paso, antes: plan.antes, despues: plan.despues, pedido: pedidoOculto(cuerpo), visto }
    : simulacionNegada(plan);
  return dibujar(pasoDe(r.est, "simulacion", h, tablero, { simulacion, tecleado: tecleadoDeHueco(cuerpo) }), plan.ok ? 200 : codigoDe(plan.motivo) === 200 ? 400 : codigoDe(plan.motivo));
}

/** GUARDAR: re-simula sobre lo que hay HOY, compara el token y escribe por el carril de siempre. */
async function guardarHueco(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  const tablero = filtroDe(cuerpo.tablero);
  if (!cuerpo.token) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  if (!ctx.rutas.sesiones) return rechazo("No se puede guardar", [hueco("registro-sin-store")], 500);
  const r = leerHuecos(ctx, hoy);
  if (r.negativa) return r.negativa;
  const pedido = pedidoDeFormulario(cuerpo);
  const plan = actoHuecos.simular(r.est, pedido);
  if (!plan.ok) {
    if (esDeIdentidad(plan.motivo)) return aLaLista(ctx, hoy, plan.motivo, tablero);
    const h = actoHuecos.hueco(r.est, pedido).hueco;
    return dibujar(pasoDe(r.est, "simulacion", h, tablero, { simulacion: simulacionNegada(plan), tecleado: tecleadoDeHueco(cuerpo) }), codigoDe(plan.motivo) === 200 ? 409 : codigoDe(plan.motivo));
  }
  const acuse = await actoHuecos.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!acuse.ok && acuse.motivo === "simulacion-caducada") return aLaLista(ctx, hoy, "simulacion-caducada", tablero);
  // Escrito (o rechazado por el carril): Tu registro se relee del disco y dice lo que MIDIÓ; si no se puede leer, el paso lo dice.
  const h = plan.hueco;
  const resultado = {
    ok: acuse.ok, escritos: acuse.escritos, fallidos: acuse.fallidos, antes: acuse.antes, despues: acuse.despues,
    sigue_abierto: acuse.sigue_abierto, paso: plan.paso, dato: { entidad: h.entidad, etiqueta: h.etiqueta, campo: h.campo, bandera: actoHuecos.dato(r.est, h).bandera },
  };
  return aRegistro(ctx, hoy, { tablero, acuse: textoDeCierre(resultado), resultado, huecos: acuse.ok ? [] : [hueco("cierre-fallido")] });
}

// ── «BÚSCALO EN TU ESTADO» (D4 del capitán 2026-12-01, recibo 0427) ─────────────────────────────────
//
// El paso «estados» de una tarjeta con su estado ya cargado y sin pago mínimo abre ESE estado: eliges el
// renglón, se prueba como ancla al simular y guardar escribe por `señalar` (aprende la regla de su banco).
// El acto (`acciones/buscar-en-estado.mjs`) compone el de Huecos; acá sólo se traduce el formulario y se
// vuelve a Poner al día con lo que se MIDIÓ. La identidad viaja en el cuerpo; el archivo, jamás.

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_HUECOS = Object.freeze({
  [`POST ${RUTAS.huecosDocumento}`]: buscarDocumento,
  [`POST ${RUTAS.huecosCandidatos}`]: leerCandidatos,
  [`POST ${RUTAS.huecosSimular}`]: simularHueco,
  [`POST ${RUTAS.huecosGuardar}`]: guardarHueco,
});
