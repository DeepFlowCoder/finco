import { RUTAS } from "../contrato.mjs";
import { textoDeAcuseBuscar } from "../pantallas/buscar.mjs";
import { buscarEnEstado, CAMPOS_BUSCABLES } from "../../acciones/buscar-en-estado.mjs";
import { base, codigoDe, dibujar, hueco, rechazo } from "./comun.mjs";
import { estadoDeRegistro, leerRegistro, vueltaDe } from "./registro.mjs";
import { esDeIdentidad, leerHuecos } from "./huecos.mjs";

const pedidoDeBuscar = (c) => ({
  entidad: c.entidad, etiqueta: c.etiqueta, campo: c.campo, indice: c.indice ?? null, huella: c.huella ?? null,
  ocr: c.ocr === "1", dudoso: c.dudoso === "1", acepto: c["acepto-dudoso"] === "1",
});
const estadoDeBuscar = (p, de, extra) => base("buscar", { entidad: p.entidad, etiqueta: p.etiqueta, campo: p.campo, de, mes: null, renglones: null, simulacion: null, ...extra });

/** Un pedido que ya no aplica (el dato se cerró o la tarjeta no está) vuelve a Poner al día, dicho. */
function aPonerAlDia(ctx, hoy, motivo, de) {
  const l = leerRegistro(ctx, hoy);
  if (l.negativa) return l.negativa;
  return l.v.drawWithAgents((v) => estadoDeRegistro(v, { huecos: [hueco(motivo)], vuelta: de ? { de, pendiente: null } : null }), 409);
}

/** Los renglones del estado (o por qué no hay), con los huecos que traiga la vuelta. */
async function renglonesDeBuscar(est, pedido, de, ejecutar, huecos = [], codigo = 200) {
  const v = await buscarEnEstado.ver(est, pedido, ejecutar);
  if (!v.ok) return { motivo: v.motivo, estado: estadoDeBuscar(pedido, de, { paso: "sin-renglones", huecos: [...huecos, hueco(v.motivo, v.detalle ?? null)] }), codigo: codigo === 200 ? 200 : codigo };
  if (!v.candidatos.length) return { estado: estadoDeBuscar(pedido, de, { paso: "sin-renglones", mes: v.periodo, huecos }), codigo };
  return {
    estado: estadoDeBuscar(pedido, de, {
      paso: "renglones", mes: v.periodo, huecos,
      renglones: { nombre_archivo: v.nombre_archivo, huella: v.huella, ocr: v.ocr, lista: v.candidatos.map((x) => ({ indice: x.indice, valor: String(x.valor ?? ""), contexto: x.contexto ?? "", dudoso: x.dudoso === true })) },
    }),
    codigo,
  };
}

/** Lo que no se busca en tu estado no tiene página: se dice con su motivo (la página sólo dibuja el mínimo). */
const negarBuscar = (c) => (!c.entidad || !c.etiqueta || !c.campo ? rechazo("Faltan datos", [hueco("peticion-incompleta")], 400)
  : !CAMPOS_BUSCABLES.includes(c.campo) || c.entidad !== "tarjeta" ? rechazo("No se busca en tu estado", [hueco("campo-no-buscable")], 400) : null);

async function abrirBuscar(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  const no = negarBuscar(cuerpo);
  if (no) return no;
  const de = vueltaDe(cuerpo)?.de ?? null;
  const r = leerHuecos(ctx, hoy);
  if (r.negativa) return r.negativa;
  const x = await renglonesDeBuscar(r.est, pedidoDeBuscar(cuerpo), de, ejecutar);
  if (x.motivo && esDeIdentidad(x.motivo)) return aPonerAlDia(ctx, hoy, x.motivo, de);
  return dibujar(x.estado, x.codigo);
}

/** Simular (o re-simular al guardar): un rechazo vuelve a los renglones con su motivo y el respaldo. */
async function simulacionDeBuscar(ctx, hoy, cuerpo, ejecutar) {
  const de = vueltaDe(cuerpo)?.de ?? null;
  const r = leerHuecos(ctx, hoy);
  if (r.negativa) return { negativa: r.negativa };
  const pedido = pedidoDeBuscar(cuerpo);
  const plan = await buscarEnEstado.simular(r.est, pedido, ejecutar);
  if (plan.ok) return { plan, pedido, de };
  if (esDeIdentidad(plan.motivo)) return { negativa: aPonerAlDia(ctx, hoy, plan.motivo, de) };
  const errores = plan.motivo === "cierre-rechazado" ? [hueco("cierre-rechazado", (plan.errores ?? []).join(", ") || null)] : [hueco(plan.motivo, plan.detalle ?? null)];
  const x = await renglonesDeBuscar(r.est, pedido, de, ejecutar, errores, codigoDe(plan.motivo) === 200 ? 409 : codigoDe(plan.motivo));
  return { negativa: dibujar(x.estado, x.codigo) };
}

async function simularBuscar(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  const no = negarBuscar(cuerpo);
  if (no) return no;
  const s = await simulacionDeBuscar(ctx, hoy, cuerpo, ejecutar);
  if (s.negativa) return s.negativa;
  const { plan, pedido, de } = s;
  return dibujar(estadoDeBuscar(pedido, de, {
    paso: "simulacion", mes: plan.periodo,
    simulacion: { token: plan.token, indice: Number(pedido.indice), valor: cuerpo[`visto.${pedido.indice}`] ?? null, huella: pedido.huella, ocr: pedido.ocr, dudoso: pedido.dudoso, acepto: pedido.acepto },
  }));
}

/** GUARDAR: re-simula sobre lo que hay HOY (con la prueba del ancla), compara el token y escribe. */
async function guardarBuscar(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  const no = negarBuscar(cuerpo) ?? (!cuerpo.token ? rechazo("Faltan datos", [hueco("peticion-incompleta")], 400) : null);
  if (no) return no;
  if (!ctx.rutas.sesiones) return rechazo("No se puede guardar", [hueco("registro-sin-store")], 500);
  const s = await simulacionDeBuscar(ctx, hoy, cuerpo, ejecutar);
  if (s.negativa) return s.negativa;
  const { plan, pedido, de } = s;
  const acuse = await buscarEnEstado.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!acuse.ok) {
    const r = leerHuecos(ctx, hoy);
    if (r.negativa) return r.negativa;
    const motivo = acuse.motivo === "simulacion-caducada" ? "simulacion-caducada" : "cierre-fallido";
    const x = await renglonesDeBuscar(r.est, pedido, de, ejecutar, [hueco(motivo)], 409);
    return dibujar(x.estado, x.codigo);
  }
  // Escrito: Poner al día se relee del disco y dice lo que MIDIÓ (el dato cerrado, o por qué sigue).
  const l = leerRegistro(ctx, hoy);
  if (l.negativa) return l.negativa;
  return l.v.drawWithAgents((v) => estadoDeRegistro(v, {
    acuse: textoDeAcuseBuscar({ ok: true, sigue_abierto: acuse.sigue_abierto === true, etiqueta: pedido.etiqueta, campo: pedido.campo, mes: plan.periodo }),
    vuelta: de ? { de, pendiente: null } : null,
  }));
}

// ── «ARMAR ESCENARIO» (recibo 0331) ──────────────────────────────────────────────────────────────
//
// Mirar y recalcular NO escriben: releen el libro y arman el escenario del formulario con el acto
// (`acciones/escenario.mjs`, que compone `escenario.mjs`). «Usar este escenario» SIMULA (qué
// declaraciones se escribirían, antes/después, y el token); guardar vuelve a leer TODO, vuelve a
// simular las MISMAS variables, compara el token y escribe por el hijo de la terminal.

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_BUSCAR = Object.freeze({
  [`POST ${RUTAS.registroBuscar}`]: abrirBuscar,
  [`POST ${RUTAS.registroBuscarSimular}`]: simularBuscar,
  [`POST ${RUTAS.registroBuscarGuardar}`]: guardarBuscar,
});
