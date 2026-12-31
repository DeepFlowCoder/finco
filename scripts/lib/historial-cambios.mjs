// A1 history, a PURE projection: no free field of the log reaches the view. The author travels as a household person id,
// which the view names only from the household list.
import { esIdPersona } from "./personas-hogar.mjs";
export const REGISTROS_POR_PAGINA = 50;
export const ACCIONES_DE_HISTORIAL = Object.freeze(["editar", "retirar", "reactivar", "quitar", "marcar", "verificar", "categorizar", "cargar", "ordenar", "guardar", "otro"]);
export const ENTIDADES_DE_HISTORIAL = Object.freeze(["tarjeta", "prestamo", "cuenta", "ingreso", "prestacion", "gasto_fijo", "evento", "meta", "seguro", "regla", "etiqueta", "modelo", "documento", "pago", "declaracion", "categorizacion", "semana", "actividad", "comentario", "suscripcion", "sin-registro"]);
/** The authors the history names without the household list; any other author passes as its person id, named from the list. */
export const PERSONAS_DE_HISTORIAL = Object.freeze(["titular", "pareja", "cfo", "otra", "sin-registro"]);
export const DISPOSITIVOS_DE_HISTORIAL = Object.freeze(["mac", "telefono", "laptop", "otro", "sin-registro"]);
export const VIAS_DE_HISTORIAL = Object.freeze(["terminal", "app-local", "hogar", "sin-registro"]);
export const RESULTADOS_DE_HISTORIAL = Object.freeze(["guardado", "sin-cambios", "cambios-con-error", "rechazado", "sin-detalle"]);

const ACTOS = Object.freeze({
  registro: "editar", "registro.guardar": "editar", "registro.baja.guardar": "guardar",
  "reglas.agregar": "guardar", "reglas.guardar": "guardar", "reglas.quitar": "quitar", "reglas.quitar.guardar": "quitar",
  "grupos.saltar": "guardar", "grupos.partir": "guardar", "grupos.regla": "categorizar", "grupos.marcar": "categorizar", "grupos.guardar": "categorizar",
  "reclasificar.marcar": "categorizar", "reclasificar.quitar": "quitar", "cola.guardar": "categorizar", reclasificar: "categorizar", categorizar: "categorizar", "aplicar.guardar": "categorizar", "aplicar.categorizar": "categorizar",
  // FIC-91: lo que el CFO hace solo (cargar y volver regla) y el «Deshacer» del capitán.
  "cfo.regla": "categorizar", "cfo.deshacer": "retirar",
  "propuestas.guardar": "guardar", "asesor.propuestas.aplicar": "guardar",
  "vivienda.declarar": "guardar", "vivienda.declarar.guardar": "guardar", "vivienda.marcar": "marcar", "vivienda.guardar": "marcar", "vivienda.quitar": "quitar", "vivienda.quitar.guardar": "quitar",
  "etiquetas.marcar": "marcar", "etiquetas.guardar": "marcar", "etiquetas.quitar": "quitar", etiquetas: "marcar",
  "cuentas-propias.declarar": "guardar", "cuentas-propias.quitar": "quitar", "nombres-propios.declarar": "guardar", "nombres-propios.quitar": "quitar",
  "pagos.guardar": "marcar", "pagos.retirar.guardar": "retirar",
  nivel: "guardar", "tablero.nivel.guardar": "guardar", escenario: "guardar", "escenario.guardar": "guardar",
  "huecos.guardar": "verificar", "semana.guardar": "guardar", "comentarios.guardar": "guardar",
  "actividad.cargar": "cargar", "actividad.guardar": "cargar", "actividad-provisional": "cargar",
  // I8: anotar un gasto provisional; corregir también es anotar (sustituye), retirar lo saca del seguimiento.
  "gasto.anotar": "guardar", "gasto.retirar": "retirar", "gasto.confirmar": "guardar",
  "cargar.ingerir": "cargar", "bandeja.cargar.guardar": "cargar", "ingesta-pdf": "cargar", ingesta: "cargar",
  "ordenar.mover": "ordenar", "ordenar-estados": "ordenar", "bandeja.ordenar.guardar": "ordenar",
  // I4 (recibo 0392): recibir copia a la bandeja; incorporar lleva a su carpeta y carga; el OCR carga.
  "estados.recibir": "guardar", "estados.guardar": "cargar", "estados.ocr.guardar": "cargar",
  "corregir.manual": "editar", "corregir.auto": "editar", "corregir.guardar": "editar", "corregir.auto.guardar": "editar",
  "corregir.borrador": "guardar", "corregir.pausar": "guardar", "corregir.descartar": "quitar", "corregir.cerrar": "quitar",
  "onboarding-modelo": "guardar", "documentos registrar": "guardar", "documentos leer": "verificar", "documentos retirar": "retirar",
  "verificar marcar": "verificar", "verificar retirar": "retirar",
  "onboarding-mantenimiento declarar": "guardar", "onboarding-mantenimiento marcar-pago": "marcar", "onboarding-mantenimiento retirar-pago": "retirar",
});

function accionDe(acto) {
  if (typeof acto !== "string") return "otro";
  if (Object.hasOwn(ACTOS, acto)) return ACTOS[acto];
  const m = acto.match(/^onboarding-mantenimiento (set|retirar|reactivar|quitar)-(tarjeta|prestamo|cuenta|ingreso|prestacion|gasto-fijo|evento|meta|seguro)$/);
  if (m) return m[1] === "set" ? "editar" : m[1];
  return "otro";
}

const slug = (v) => typeof v === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(v);
const conocido = (v, lista, otro = "sin-registro") => lista.includes(v) ? v : otro;

/** Un objeto NUEVO, de vocabularios cerrados; jamás propaga argv, rutas, huellas ni texto libre. */
function proyectar(r) {
  if (!r || typeof r !== "object" || Array.isArray(r)
    || typeof r.inicio !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(r.inicio)
    || !Number.isInteger(r.exit) || r.exit < 0 || r.exit > 255
    || (r.escrito !== undefined && typeof r.escrito !== "boolean")) return null;
  const fecha = new Date(r.inicio);
  if (!Number.isFinite(fecha.valueOf()) || fecha.toISOString().replace(".000Z", "Z") !== r.inicio.replace(".000Z", "Z")) return null;
  return {
    inicio: fecha.toISOString(),
    accion: accionDe(r.acto ?? r.comando),
    entidad: conocido(r.entidad, ENTIDADES_DE_HISTORIAL),
    quien: !slug(r.quien) ? "sin-registro" : esIdPersona(r.quien) ? r.quien : "otra",
    dispositivo: slug(r.dispositivo) ? conocido(r.dispositivo, DISPOSITIVOS_DE_HISTORIAL, "otro") : "sin-registro",
    via: conocido(r.via, VIAS_DE_HISTORIAL),
    resultado: r.escrito === undefined ? "sin-detalle" : r.escrito
      ? (r.exit === 0 ? "guardado" : "cambios-con-error") : (r.exit === 0 ? "sin-cambios" : "rechazado"),
  };
}

/** Lee también filas anteriores a A1, sin inventarles identidad ni confirmar que escribieron. */
export function componerHistorial(texto, pagina = "1") {
  if (typeof pagina !== "string" || !/^[1-9]\d{0,8}$/.test(pagina)) return { ok: false, motivo: "pagina-invalida" };
  const registros = [];
  let omitidos = 0;
  for (const linea of texto.split("\n")) {
    if (!linea.trim()) continue;
    let r;
    try { r = proyectar(JSON.parse(linea)); } catch { /* incompleta: se declara sin reproducirla */ }
    if (r) registros.push(r); else omitidos++;
  }
  // En empates de reloj, el último append es el más reciente.
  registros.reverse().sort((a, b) => b.inicio.localeCompare(a.inicio));
  const paginas = Math.max(1, Math.ceil(registros.length / REGISTROS_POR_PAGINA));
  const actual = Math.min(Number(pagina), paginas);
  return { ok: true, total: registros.length, omitidos, pagina: actual, paginas,
    registros: registros.slice((actual - 1) * REGISTROS_POR_PAGINA, actual * REGISTROS_POR_PAGINA) };
}
