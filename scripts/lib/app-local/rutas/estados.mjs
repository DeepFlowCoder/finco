import { RUTAS } from "../contrato.mjs";
import { cargar as actoCargar } from "../../acciones/cargar.mjs";
import { estados as actoEstados, GLOSAS_DE_RECEPCION, GLOSAS_DE_FORMULARIO } from "../../acciones/estados.mjs";
import { textoDeCarga } from "../pantallas/bandeja.mjs";
import { puestaDeRegistro } from "../../acciones/registro.mjs";
import { codigoDe, dibujar, hueco, rechazo } from "./comun.mjs";
import { leerRegistro } from "./registro.mjs";
import { RUTEO_BANDEJA, bandejaNegada, entradaBandeja, estadoDeBandeja, leerBandeja } from "./bandeja.mjs";
import { estadoEstados, puertaDe } from "./estados-base.mjs";
import { fichaDeRecibido } from "../pdf-recibido.mjs";
import { dibujarTarjetas } from "./tarjetas.mjs";
import { leerInsumos } from "../insumos.mjs";

/** La pantalla única (FIC-99): lo de elegir y revisar más la lista de la bandeja, leída DESPUÉS del acto. */
async function pantalla(ctx, ejecutar, extra = {}, { refrescar = false, compartida = false } = {}) {
  return estadoEstados(ctx, { ...extra, bandeja: estadoDeBandeja(await leerBandeja(ctx, ejecutar, { compartida })), refrescar });
}

const esRemoto = (ctx) => ctx?.via === "hogar";

/** 0421: el PDF elegido que ya estaba en la bandeja no se copia otra vez, pero tampoco se pierde: se revisa. */
const GLOSA_YA_EN_BANDEJA = "ya estaba en tu bandeja, así que no se copió otra vez: está en «Revisa antes de incorporar», con su botón";
const GLOSA_YA_EN_BANDEJA_REMOTO = "ese mismo archivo ya estaba en la bandeja de tu Mac: no se guardó otra vez";

/** Lo que la vista muestra de un documento del lote: sin su sha. */
const docDeLote = (d) => ({ estado: d.estado, archivo: d.archivo, nombre: d.nombre, destino: d.destino, periodo: d.periodo, glosa: d.glosa ?? null });

/** El panel del lote desde una simulación (con token) o desde su negativa «nada que incorporar» (sin él). */
function vistaDeLote(lote, plan) {
  if (plan.ok) return { lote: { lote: lote.join(","), token: plan.token, docs: plan.docs.map(docDeLote) }, en_bandeja_otros: plan.en_bandeja_otros, huecos: [] };
  if (plan.motivo === "nada-que-incorporar") return { lote: { lote: lote.join(","), token: null, docs: plan.docs.map(docDeLote) }, en_bandeja_otros: plan.en_bandeja_otros, huecos: [] };
  return { lote: null, en_bandeja_otros: null, huecos: [hueco(plan.motivo, plan.detalle ?? (plan.codigo != null ? `código ${plan.codigo}` : null))] };
}

// PP5: la identidad opaca se resuelve de nuevo desde PP3, nunca de una carpeta del navegador.
export function contextoEstados(ctx, hoy, consulta) {
  // Elegir una cuenta lee el registro, y la pareja no elige: ve la lista de la bandeja y los bloques de lectura de arriba (que leen el libro), nada de este contexto.
  if (!consulta.cuenta || puertaDe(ctx) === "pareja") return { cuenta: null, destino: null };
  const r = leerRegistro(ctx, hoy);
  if (r.negativa) return { negativa: r.negativa };
  const p = puestaDeRegistro(r.v, { de: consulta.de });
  const c = p.pasos.cuentas.find((x) => x.clave === consulta.cuenta && x.lector_estados === true);
  if (!c) return { negativa: rechazo("Vuelve a tu registro", [hueco("peticion-incompleta")], 400) };
  const ficha = r.v.fichas[c.objeto.entidad]?.find((f) => f.etiqueta === c.etiqueta);
  const destino = ficha?.campos.find((f) => f.bandera === "institucion")?.valor;
  if (!destino) return { negativa: rechazo("Vuelve a tu registro", [hueco("peticion-incompleta")], 400) };
  // Un vínculo compartido no permite atribuir un documento a una de las dos cuentas.
  const vinculadas = Object.values(r.v.fichas).flat().filter((f) => f.campos.some((x) => x.bandera === "institucion" && x.valor === destino));
  if (vinculadas.length !== 1) return { negativa: rechazo("Revisa el vínculo en tu registro", [hueco("peticion-incompleta")], 400) };
  const paso = c.pasos.find((x) => x.paso === "estados");
  return { destino, cuenta: { clave: c.clave, etiqueta: c.etiqueta, de: p.filtro, entidad: c.objeto.entidad,
    meses: paso?.meses ?? [], sin_mes: paso?.sin_mes ?? false, primero: paso?.primero ?? null,
    corte_sin_leer: paso?.corte_sin_leer ?? [], ultimo: paso?.ultimo ?? null } };
}

// Mientras una carga corre, la página se vuelve a pedir sola: sólo el GET, que se puede pedir otra vez.
async function verEstados(_ins, { ctx, ejecutar, cuentaEstados }) {
  return dibujar(await pantalla(ctx, ejecutar, { cuenta: cuentaEstados }, { refrescar: true, compartida: true }));
}

/** RECIBIR: el formulario multipart, juzgado y copiado; después, el lote ya revisado con su token. */
async function recibirEstados(_ins, { ctx, archivos, ejecutar, cuentaEstados, destinoEstados, consulta, hoy }) {
  const remoto = esRemoto(ctx);
  // «Tus tarjetas» (its clip and a card's «Subir el PDF») asks for `?desde=tarjetas`: each PDF comes back as a card there.
  const desdeTarjetas = consulta?.desde === "tarjetas";
  const aTarjetas = (recibidos, codigo = 200) => {
    const li = leerInsumos(ctx.rutas, { hoy });
    return dibujarTarjetas(ctx, hoy, { insumos: li.ok ? li.insumos : null, recibidos }, codigo);
  };
  const estado = (extra = {}) => pantalla(ctx, ejecutar, { ...extra, cuenta: cuentaEstados });
  const r = actoEstados.recibir(entradaBandeja(ctx), archivos ?? {});
  if (!r.ok && desdeTarjetas) return aTarjetas([{ archivo: "Tu envío", ok: false, linea: `No se guardó: ${GLOSAS_DE_FORMULARIO[r.motivo] ?? "no se pudo leer el envío"}.` }], r.motivo === "lote-muy-grande" ? 413 : 400);
  if (!r.ok) return dibujar(await estado({ huecos: [hueco(r.motivo)] }), r.motivo === "lote-muy-grande" ? 413 : 400);
  // 0421: lo que ya esperaba en la bandeja se revisa con lo copiado; su renglón lo dice.
  const recepcion = r.resultados.map((x) => ({ nombre: x.nombre, ok: x.ok, guardado_como: x.guardado_como, motivo: x.motivo, nota: x.nota ?? null,
    glosa: x.ok ? null : x.motivo === "ya-en-la-bandeja" ? (remoto ? GLOSA_YA_EN_BANDEJA_REMOTO : GLOSA_YA_EN_BANDEJA) : GLOSAS_DE_RECEPCION[x.motivo] }));
  if (!r.revisar.length) return desdeTarjetas ? aTarjetas(recepcion.map((x) => fichaDeRecibido(x))) : dibujar(await estado({ recepcion }));
  const plan = await actoEstados.simular(entradaBandeja(ctx), { lote: r.revisar, cuenta: destinoEstados }, ejecutar);
  if (desdeTarjetas) {
    const docs = plan.ok || plan.motivo === "nada-que-incorporar" ? plan.docs : [];
    return aTarjetas(recepcion.map((x) => fichaDeRecibido(x, docs.find((d) => d.archivo === x.guardado_como))));
  }
  const copiados = r.lote.length;
  const acuse = remoto ? (copiados ? `✓ ${copiados} PDF ${copiados === 1 ? "llegó" : "llegaron"} a la bandeja de tu Mac. Todavía no entra nada al libro: incorpóralo en finco de tu Mac.`
    : "Lo que mandaste ya estaba en la bandeja de tu Mac. Todavía no entra nada al libro: incorpóralo en finco de tu Mac.") : copiados ? `✓ ${copiados} PDF copiado${copiados === 1 ? "" : "s"} a tu bandeja. Todavía no entra nada al libro.`
    : "Lo que elegiste ya estaba en tu bandeja: revísalo abajo antes de incorporarlo. Todavía no entra nada al libro.";
  return dibujar(await estado({ recepcion, ...vistaDeLote(r.revisar, plan), acuse }));
}

/** Volver a revisar un lote (después de un 409, o al regresar): la misma simulación. */
async function simularEstados(_ins, { cuerpo, ctx, ejecutar, cuentaEstados, destinoEstados }) {
  const estado = (extra = {}) => pantalla(ctx, ejecutar, { ...extra, cuenta: cuentaEstados });
  const l = actoEstados.loteDeFormulario(cuerpo.lote);
  if (!l.ok) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const plan = await actoEstados.simular(entradaBandeja(ctx), { lote: l.lote, cuenta: destinoEstados }, ejecutar);
  return dibujar(await estado(vistaDeLote(l.lote, plan)));
}

/** INCORPORAR: el MISMO lote vuelto a simular; el token decide si lo visto es lo que hay. */
async function guardarEstados(_ins, { cuerpo, ctx, ejecutar, cuentaEstados, destinoEstados, consulta, hoy }) {
  const estado = (extra = {}) => pantalla(ctx, ejecutar, { ...extra, cuenta: cuentaEstados });
  const l = actoEstados.loteDeFormulario(cuerpo.lote);
  if (!l.ok || !cuerpo.token) return rechazo("Falta la simulación", [hueco("peticion-incompleta")], 400);
  const plan = await actoEstados.simular(entradaBandeja(ctx), { lote: l.lote, cuenta: destinoEstados }, ejecutar);
  const acuse = plan.ok ? await actoEstados.aplicar(plan, { token: cuerpo.token }, ejecutar) : plan;
  if (!acuse.ok) {
    const vista = await actoEstados.simular(entradaBandeja(ctx), { lote: l.lote, cuenta: destinoEstados }, ejecutar);
    const c = codigoDe(acuse.motivo);
    const v = vistaDeLote(l.lote, vista);
    return dibujar(await estado({ ...v, huecos: [hueco(acuse.motivo, acuse.detalle ?? null), ...v.huecos] }), c === 200 ? 409 : c);
  }
  const entraron = acuse.resultados.filter((x) => x.estado === "entro").length;
  const actualizado = contextoEstados(ctx, hoy, consulta);
  if (actualizado.negativa) return actualizado.negativa;
  const restantes = plan.docs.filter((d) => !plan.mueven.includes(d));
  return dibujar(await pantalla(ctx, ejecutar, { cuenta: actualizado.cuenta,
    lote: restantes.length ? { lote: l.lote.join(","), token: null, docs: restantes.map(docDeLote) } : null,
    resultados: acuse.resultados, acuse: `resumen: ${entraron} de ${acuse.resultados.length} entraron al libro. Lo que no, sigue con su motivo: nada se forzó.` }));
}

/** El pedido de OCR de un documento: alias y mes de un BOTÓN, vía OCR, jamás una resolución. */
const pedidoOcr = (cuerpo) => actoCargar.pedidoDeCarga({ alias: cuerpo.alias, periodo: cuerpo.periodo, via: "ocr" });

async function simularOcrEstados(_ins, { cuerpo, ctx, ejecutar, cuentaEstados }) {
  const estado = (extra = {}) => pantalla(ctx, ejecutar, { ...extra, cuenta: cuentaEstados });
  const p = pedidoOcr(cuerpo);
  const plan = p.ok ? await actoCargar.simular(entradaBandeja(ctx), p.pedido, ejecutar) : p;
  const ocr = plan.ok ? { ok: true, token: plan.token, alias: plan.pedido.alias, periodo: plan.pedido.periodo } : bandejaNegada(plan);
  return dibujar(await estado({ ocr }), plan.ok ? 200 : codigoDe(plan.motivo));
}

async function guardarOcrEstados(_ins, { cuerpo, ctx, ejecutar, cuentaEstados, consulta, hoy }) {
  const estado = (extra = {}) => pantalla(ctx, ejecutar, { ...extra, cuenta: cuentaEstados });
  const p = pedidoOcr(cuerpo);
  if (!p.ok || !cuerpo.token) return rechazo("Falta la simulación", [hueco("peticion-incompleta")], 400);
  const plan = await actoCargar.simular(entradaBandeja(ctx), p.pedido, ejecutar);
  const acuse = plan.ok ? await actoCargar.aplicar(plan, { token: cuerpo.token }, ejecutar) : plan;
  if (!acuse.ok) {
    const c = codigoDe(acuse.motivo);
    return dibujar(await estado({ huecos: [hueco(acuse.motivo, acuse.detalle ?? null)] }), c === 200 ? 409 : c);
  }
  const resultados = acuse.resultados.map((x) => ({ estado: x.ok ? "entro" : "no-entro", archivo: x.archivo, destino: x.institucion, periodo: x.periodo, alias: x.alias, filas_nuevas: x.filas_nuevas, verificacion: x.ok ? x.verificacion ?? null : null, motivo: x.ok ? null : x.motivo }));
  const actualizado = contextoEstados(ctx, hoy, consulta);
  if (actualizado.negativa) return actualizado.negativa;
  return dibujar(await pantalla(ctx, ejecutar, { cuenta: actualizado.cuenta, resultados, acuse: textoDeCarga(acuse) }));
}

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_ESTADOS = Object.freeze({
  ...RUTEO_BANDEJA,
  [`GET ${RUTAS.estados}`]: verEstados,
  [`POST ${RUTAS.estadosRecibirGuardar}`]: recibirEstados,
  [`POST ${RUTAS.estadosSimular}`]: simularEstados,
  [`POST ${RUTAS.estadosGuardar}`]: guardarEstados,
  [`POST ${RUTAS.estadosOcrSimular}`]: simularOcrEstados,
  [`POST ${RUTAS.estadosOcrGuardar}`]: guardarOcrEstados,
});
