import { RUTAS } from "../contrato.mjs";
import { reclasificar, validarFiltros, filtrosDeCola } from "../../acciones/reclasificar.mjs";
import { nombreDeCategoria } from "../pantallas/marco.mjs";
import { base, codigoDe, dibujar, filaVista, glosa, hueco, rechazo } from "./comun.mjs";
import { PARA_QUE_SURTA } from "./compartido.mjs";

/** La ventana de MARCAR, del cuerpo del POST (jamás de la URL). */
function ventanaDe(cuerpo) {
  return { desde: cuerpo.desde || null, hasta: cuerpo.hasta || null, texto: cuerpo.texto || null };
}

/**
 * Las respuestas del formulario, en el ORDEN DE LA COLA (los bytes del archivo dependen del orden).
 * Una respuesta a una fila que ya no está en la cola va AL FINAL: la acción la niega
 * (`fila-no-esta`) en vez de que se pierda en silencio.
 */
function respuestasDe(cuerpo, est) {
  const marcar = est.modo === "marcar";
  const pedidas = new Map();
  for (const [k, v] of Object.entries(cuerpo ?? {})) {
    if (marcar && k.startsWith("s.") && v === "1") pedidas.set(k.slice(2), est.destino);
    if (!marcar && k.startsWith("r.") && typeof v === "string" && v !== "") pedidas.set(k.slice(2), v);
  }
  const enCola = est.cola.map((f) => f.linea_hash).filter((h) => pedidas.has(h));
  const fuera = [...pedidas.keys()].filter((h) => !enCola.includes(h));
  return [...enCola, ...fuera].map((linea_hash) => ({ linea_hash, categoria: pedidas.get(linea_hash) }));
}

function estadoDeCola(insumos, nombre, ventana, { respuestas = [], simulacion = null, acuse = null, huecos = [] } = {}) {
  const filtros = filtrosDeCola(nombre, ventana);
  if (!filtros) return { negativa: rechazo("Esa cola no existe", [hueco("cola-desconocida")], 404) };
  const juicio = validarFiltros(filtros, insumos.tax);
  const marcar = filtros.marcar != null;
  const vacio = base("cola", {
    cola: nombre, modo: marcar ? "marcar" : "revisar", destino: filtros.marcar ?? null, objetivo: filtros.categoria ?? insumos.tax.sin_categoria,
    total: 0, filtros: ventana, cats: [], filas: [], simulacion: null, acuse, huecos,
  });
  if (!juicio.ok) return { negativa: dibujar({ ...vacio, huecos: [...huecos, hueco(juicio.motivo)] }, 400) };
  const est = reclasificar.ver(insumos, filtros, juicio);
  if (!est.ok) return { negativa: dibujar({ ...vacio, huecos: [...huecos, hueco(est.motivo, est.detalle)] }, 400) };
  const elegidas = new Map(respuestas.map((r) => [r.linea_hash, r.categoria]));
  return {
    est,
    estado: {
      ...vacio, objetivo: est.objetivo, total: est.total, cats: est.cats, simulacion,
      filas: est.cola.map((f) => filaVista(f, { manual: Boolean(f.manual), respuesta: elegidas.get(f.linea_hash) ?? null })),
    },
  };
}

function verCola(insumos, { consulta, cuerpo, metodo }) {
  const nombre = metodo === "POST" ? cuerpo.c : consulta.c;
  const r = estadoDeCola(insumos, nombre, metodo === "POST" ? ventanaDe(cuerpo) : {});
  return r.negativa ?? dibujar(r.estado);
}

function simulacionDeCola(plan) {
  if (!plan.ok) return { ok: false, huecos: [hueco(plan.motivo)] };
  return {
    ok: true, token: plan.token,
    aceptadas: plan.aceptadas.length,
    respuestas: plan.aceptadas.map((o) => ({ linea_hash: o.linea_hash, categoria: o.categoria })),
    rechazadas: plan.veredictos.filter((v) => !v.ok).map((v) => ({ linea_hash: v.linea_hash, errores: v.errores, glosa: glosa("respuesta-rechazada") })),
    efecto: Object.entries(plan.efecto ?? {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => {
      const [de, a] = k.split("→");
      return { de, a, n };
    }),
  };
}

function simularCola(insumos, { cuerpo }) {
  const ventana = ventanaDe(cuerpo);
  const primero = estadoDeCola(insumos, cuerpo.c, ventana);
  if (primero.negativa) return primero.negativa;
  const respuestas = respuestasDe(cuerpo, primero.est);
  const r = estadoDeCola(insumos, cuerpo.c, ventana, { respuestas });
  if (!respuestas.length) return dibujar({ ...r.estado, huecos: [hueco("sin-respuestas")] });
  const plan = reclasificar.simular(r.est, respuestas);
  r.estado.simulacion = simulacionDeCola(plan);
  return dibujar(r.estado, plan.ok ? 200 : codigoDe(plan.motivo));
}

function guardarCola(insumos, { cuerpo, releer }) {
  const ventana = ventanaDe(cuerpo);
  if (!cuerpo.token) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = estadoDeCola(insumos, cuerpo.c, ventana);
  if (r.negativa) return r.negativa;
  const respuestas = respuestasDe(cuerpo, r.est);
  const negar = (motivo) => dibujar({ ...r.estado, huecos: [hueco(motivo)] }, codigoDe(motivo) === 200 ? 409 : codigoDe(motivo));
  if (!respuestas.length) return dibujar({ ...r.estado, huecos: [hueco("sin-respuestas")] }, 400);
  const plan = reclasificar.simular(r.est, respuestas);
  if (!plan.ok) return negar(plan.motivo);
  if (!plan.aceptadas.length) return dibujar({ ...r.estado, huecos: [hueco("sin-respuestas")] }, 400);
  const acuse = reclasificar.aplicar(plan, { token: cuerpo.token });
  if (!acuse.ok) return negar(acuse.motivo);
  const despues = releer();
  if (!despues.ok) return rechazo("Se escribió, pero no se pudo releer", [hueco("insumos-invalidos", despues.motivo)], 500);
  const texto = r.est.modo === "marcar"
    ? `✓ ${plan.aceptadas.length} marcada(s) como ${nombreDeCategoria(r.est.destino)} y guardada(s). ${PARA_QUE_SURTA}`
    : `✓ ${plan.aceptadas.length} corrección(es) guardada(s). ${PARA_QUE_SURTA}`;
  const nuevo = estadoDeCola(despues.insumos, cuerpo.c, ventana, { acuse: texto });
  return nuevo.negativa ?? dibujar(nuevo.estado);
}

// ── LAS ETIQUETAS (recibo 0346): beneficiario y atribución manuales ──────────────────────────────
//
// La MISMA acción que la terminal (`acciones/etiquetas`), con la MISMA forma de acto: VER trae la
// historia (categoría al lado, «sin asignar» visible, mayor peso primero, la BASE intacta contra
// la VISTA), SIMULAR no escribe y GUARDAR compara el token y la huella del store. Cada fila se
// contesta con DOS controles independientes (beneficiario: casilla · atribución: selector), así
// que las dimensiones no se pisan: una respuesta sólo nombra lo que CAMBIÓ respecto de lo que se
// dibujó. Nada de esto toca la categoría ni la deuda del instrumento.

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_COLAS = Object.freeze({
  [`GET ${RUTAS.cola}`]: verCola,
  [`POST ${RUTAS.cola}`]: verCola,
  [`POST ${RUTAS.colaSimular}`]: simularCola,
  [`POST ${RUTAS.colaGuardar}`]: guardarCola,
});
