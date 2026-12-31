import { RUTAS } from "../contrato.mjs";
import { etiquetas as actoEtiquetas, validarFiltros as validarFiltrosEtiquetas } from "../../acciones/etiquetas.mjs";
import { BENEFICIARIOS, ATRIBUCIONES } from "../../etiquetas.mjs";
import { base, codigoDe, dibujar, filaVista, hueco, rechazo } from "./comun.mjs";
import { dibujarTarjetas, EN_RATOS_LIBRES } from "./tarjetas.mjs";

/** Los filtros de la vista, del query (GET) o del cuerpo (POST): strings, sin defaults escondidos. */
function filtrosEtiquetasDe({ consulta = {}, cuerpo = {} }, metodo) {
  const f = metodo === "GET" ? consulta : cuerpo;
  return {
    lado: f.lado ?? null, convencion: f.convencion ?? null, mes: f.mes ?? null,
    desde: f.desde ?? null, hasta: f.hasta ?? null,
    beneficiario: f.beneficiario ?? null, atribucion: f.atribucion ?? null,
    sinEtiqueta: f.sinEtiqueta === "1" || f.sinEtiqueta === true ? true : null,
    institucion: f.institucion ?? null, limite: f.limite ?? null,
  };
}

/** El estado de la página: la cola con su etiqueta al lado y los totales base/vista. */
function estadoDeEtiquetas(insumos, filtros, { simulacion = null, acuse = null, huecos = [] } = {}) {
  const vacio = base("etiquetas", {
    filtros, filas: [], total: 0,
    base: { n: 0, peso_centavos: 0 },
    vista: { n: 0, peso_centavos: 0, con_etiqueta: 0, sin_asignar: 0 },
    simulacion, acuse, huecos,
  });
  const juicio = validarFiltrosEtiquetas(filtros, insumos);
  // El juez se negó: la página dibuja el hueco, pero con los filtros SANITIZADOS — un estado que
  // lleva una etiqueta inventada no cumple el contrato y no se dibuja (fail-closed de verdad).
  if (!juicio.ok) {
    const limpios = {
      ...filtros,
      beneficiario: BENEFICIARIOS.includes(filtros.beneficiario) ? filtros.beneficiario : null,
      atribucion: ATRIBUCIONES.includes(filtros.atribucion) ? filtros.atribucion : null,
      lado: filtros.lado === "cargo" || filtros.lado === "abono" ? filtros.lado : null,
      convencion: filtros.convencion === "deuda" || filtros.convencion === "activo" ? filtros.convencion : null,
    };
    return { negativa: dibujar({ ...vacio, filtros: limpios, huecos: [...huecos, hueco(juicio.motivo)] }, 400) };
  }
  const est = actoEtiquetas.ver(insumos, filtros, juicio);
  if (!est.ok) return { negativa: dibujar({ ...vacio, huecos: [...huecos, hueco(est.motivo)] }, 400) };
  return {
    est,
    estado: {
      ...vacio, total: est.total, base: est.base, vista: est.vista,
      filas: est.cola.map((f) => filaVista(f, { etiqueta: f.etiqueta })),
    },
  };
}

function verEtiquetas(insumos, { metodo, consulta, cuerpo }) {
  const r = estadoDeEtiquetas(insumos, filtrosEtiquetasDe({ consulta, cuerpo }, metodo));
  return r.negativa ?? dibujar(r.estado);
}

/**
 * Las respuestas del formulario: por fila, la casilla `b.<hash>` (beneficiario padres) y el
 * selector `a.<hash>` (atribución). Sólo entran al plan las filas cuya etiqueta QUEDÓ distinta
 * de la que se dibujó, y cada respuesta nombra sólo las dimensiones que cambiaron (un campo en
 * `null` LIMPIA esa dimensión: vuelve a «sin asignar», jamás a un default).
 */
function respuestasDeEtiquetas(cuerpo, est) {
  const deFila = new Map(est.cola.map((f) => [f.linea_hash, f]));
  const respuestas = [];
  for (const k of Object.keys(cuerpo ?? {})) {
    if (!k.startsWith("b.") && !k.startsWith("a.")) continue;
    const hash = k.slice(2);
    const fila = deFila.get(hash);
    if (!fila) continue;
    const b = cuerpo[`b.${hash}`];
    const a = cuerpo[`a.${hash}`];
    const actual = fila.etiqueta ?? { beneficiario: null, atribucion: null };
    const deseadoB = b === "1" ? "padres" : null;
    const deseadoA = a === "propia" || a === "hermano" ? a : null;
    const r = { linea_hash: hash };
    if ((actual.beneficiario ?? null) !== deseadoB) r.beneficiario = deseadoB;
    if ((actual.atribucion ?? null) !== deseadoA) r.atribucion = deseadoA;
    if ("beneficiario" in r || "atribucion" in r) respuestas.push(r);
    deFila.delete(hash); // una sola pasada por fila
  }
  return respuestas;
}

/** The mark was asked for from «Tus tarjetas» (`origen`; `desde` is already this act's first-month filter): its answer is drawn there, with the same act and the same token. */
const desdeTarjetas = (cuerpo) => cuerpo.origen === "tarjetas";
/** Marks live on the cards of «Ratos libres», so their answer is drawn in that lane, beside the card that asked. */
const enTarjetas = (ctx, hoy, opciones, codigo) => dibujarTarjetas(ctx, hoy, { consulta: EN_RATOS_LIBRES, ...opciones }, codigo);

function simularEtiquetas(insumos, { cuerpo, ctx, hoy }) {
  const filtros = filtrosEtiquetasDe({ cuerpo }, "POST");
  const r = estadoDeEtiquetas(insumos, filtros);
  if (r.negativa) return r.negativa;
  const respuestas = respuestasDeEtiquetas(cuerpo, r.est);
  const desde = desdeTarjetas(cuerpo);
  if (!respuestas.length) return desde ? enTarjetas(ctx, hoy, { huecos: [hueco("sin-respuestas")], insumos }, 400) : dibujar({ ...r.estado, huecos: [hueco("sin-respuestas")] });
  const plan = actoEtiquetas.simular(r.est, respuestas);
  if (!plan.ok) {
    const codigo = codigoDe(plan.motivo) === 200 ? 409 : codigoDe(plan.motivo);
    return desde ? enTarjetas(ctx, hoy, { huecos: [hueco(plan.motivo)], insumos }, codigo) : dibujar({ ...r.estado, huecos: [hueco(plan.motivo)] }, codigo);
  }
  if (desde) {
    const [hash] = plan.aceptadas.map((x) => x.linea_hash);
    const fila = r.est.cola.find((f) => f.linea_hash === hash);
    const [a] = plan.aceptadas;
    return enTarjetas(ctx, hoy, { insumos, etiquetada: { id: `categoria|${hash}`, hash, mes: filtros.mes, limite: filtros.limite, token: plan.token, descripcion: fila?.descripcion ?? "", padres: a?.beneficiario === "padres", atribucion: a?.atribucion ?? null } });
  }
  // Las respuestas que viajan al formulario de guardar llevan el ESTADO DESEADO entero de cada fila
  // aceptada (no sólo lo que cambió): así el guardar vuelve a derivar el MISMO plan y el token
  // cierra el círculo. Un valor vacío en `e.<hash>.b|a` significa «quítala».
  const deseadoDe = (hash) => ({
    beneficiario: cuerpo[`b.${hash}`] === "1" ? "padres" : null,
    atribucion: cuerpo[`a.${hash}`] === "propia" || cuerpo[`a.${hash}`] === "hermano" ? cuerpo[`a.${hash}`] : null,
  });
  const simulacion = {
    ok: true, token: plan.token, aceptadas: plan.aceptadas.length,
    respuestas: plan.aceptadas.map((x) => ({ linea_hash: x.linea_hash, ...deseadoDe(x.linea_hash) })),
    rechazadas: plan.veredictos.filter((v) => !v.ok).map((v) => ({ linea_hash: v.linea_hash, errores: v.errores })),
  };
  return dibujar({ ...r.estado, simulacion });
}

/**
 * GUARDAR: reconstruye las respuestas ACEPTADAS de la simulación (los campos `e.<hash>.b|a`, con
 * valor vacío = «quítala») y las vuelve a derivar con el MISMO criterio del simular —sólo lo que
 * CAMBIÓ respecto de lo que se dibujó—, así el plan rearmado firma IGUAL que el simulado. Vuelve
 * a simular sobre lo que HAY y deja que el token y la huella digan si lo visto es lo que quedó.
 */
function respuestasGuardadasDe(cuerpo, est) {
  const deFila = new Map(est.cola.map((f) => [f.linea_hash, f]));
  const deseados = new Map();
  for (const k of Object.keys(cuerpo ?? {})) {
    const m = /^e\.([0-9a-f]{16,})\.(b|a)$/i.exec(k);
    if (!m || !deFila.has(m[1])) continue;
    const d = deseados.get(m[1]) ?? {};
    if (m[2] === "b") d.beneficiario = cuerpo[k] === "padres" ? "padres" : null;
    else d.atribucion = cuerpo[k] === "propia" || cuerpo[k] === "hermano" ? cuerpo[k] : null;
    deseados.set(m[1], d);
  }
  const respuestas = [];
  for (const [hash, deseado] of deseados) {
    const actual = deFila.get(hash).etiqueta ?? { beneficiario: null, atribucion: null };
    const r = { linea_hash: hash };
    if ((actual.beneficiario ?? null) !== (deseado.beneficiario ?? null)) r.beneficiario = deseado.beneficiario ?? null;
    if ((actual.atribucion ?? null) !== (deseado.atribucion ?? null)) r.atribucion = deseado.atribucion ?? null;
    if ("beneficiario" in r || "atribucion" in r) respuestas.push(r);
  }
  return respuestas;
}

function guardarEtiquetas(insumos, { cuerpo, releer, ctx, hoy }) {
  if (!cuerpo.token) return rechazo("Falta la simulación", [hueco("peticion-incompleta")], 400);
  const desde = desdeTarjetas(cuerpo);
  const filtros = filtrosEtiquetasDe({ cuerpo }, "POST");
  const r = estadoDeEtiquetas(insumos, filtros);
  if (r.negativa) return r.negativa;
  const respuestas = respuestasGuardadasDe(cuerpo, r.est);
  const codigoDeNegativa = (motivo) => (codigoDe(motivo) === 200 ? 409 : codigoDe(motivo));
  const negar = (motivo) => (desde ? enTarjetas(ctx, hoy, { huecos: [hueco(motivo)], insumos }, codigoDeNegativa(motivo)) : dibujar({ ...r.estado, huecos: [hueco(motivo)] }, codigoDeNegativa(motivo)));
  const sinRespuestas = () => (desde ? negar("sin-respuestas") : dibujar({ ...r.estado, huecos: [hueco("sin-respuestas")] }, 400));
  if (!respuestas.length) return sinRespuestas();
  const plan = actoEtiquetas.simular(r.est, respuestas);
  if (!plan.ok) return negar(plan.motivo);
  if (!plan.aceptadas.length) return sinRespuestas();
  const acuse = actoEtiquetas.aplicar(plan, { token: cuerpo.token });
  if (!acuse.ok) return negar(acuse.motivo);
  const despues = releer();
  if (!despues.ok) return rechazo("Se escribió, pero no se pudo releer", [hueco("insumos-invalidos", despues.motivo)], 500);
  if (desde) return enTarjetas(ctx, hoy, { acuse: "✓ Marca guardada. La categoría y la deuda del instrumento no cambiaron.", insumos: despues.insumos });
  const nuevo = estadoDeEtiquetas(despues.insumos, filtros, { acuse: `✓ ${plan.aceptadas.length} etiqueta(s) guardada(s). La categoría y la deuda del instrumento no cambiaron.` });
  return nuevo.negativa ?? dibujar(nuevo.estado);
}

// ── P1 · LAS PROPUESTAS (paso 5, D2) ───────────────────────────────────────────────────────────

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_ETIQUETAS = Object.freeze({
  [`GET ${RUTAS.etiquetas}`]: verEtiquetas,
  [`POST ${RUTAS.etiquetas}`]: verEtiquetas,
  [`POST ${RUTAS.etiquetasSimular}`]: simularEtiquetas,
  [`POST ${RUTAS.etiquetasGuardar}`]: guardarEtiquetas,
});
