// I8 · Un gasto ANOTADO: movimiento declarado y provisional, fuera de `transaccion` y del cuadre.
// PURO. El registro es append-only: corregir es otra anotación que SUSTITUYE, retirar es un evento.
// Qué cuenta en el seguimiento lo decide UNA función (`estadoDeAnotacion`), jamás la pantalla.
import { normalizarEtiqueta } from './identidad-entidad.mjs';
import { cubiertaPorCorte, ventanaProvisional } from './actividad-provisional.mjs';
import { importeDeSaldo, fechaDeSaldoValida } from './saldo-hoy.mjs';

export const MEDIOS_DE_GASTO = Object.freeze(['tarjeta', 'cuenta', 'efectivo']);
/** Moneda del libro: otra moneda se conserva y se dice, jamás se convierte ni se suma. */
export const MONEDA_DEL_SEGUIMIENTO = 'MXN';
export const LARGO_CONCEPTO = 80;

/** Catálogo CERRADO de lo que le pasa a una anotación vigente. Sólo `cuenta` entra al seguimiento. */
export const ESTADOS_DE_ANOTACION = Object.freeze({
  cuenta: 'Cuenta una vez en tu seguimiento provisional',
  confirmada: 'Coincide con una compra del banco y cuenta una sola vez; se conserva tu anotación',
  'en-revision': 'Hay una posible coincidencia por revisar; tu anotación no se suma encima de la compra del banco',
  'no-encontrada': 'No se encontró en una ventana documental completa; se conserva para revisión',
  'cubierta-por-estado': 'El estado de cuenta ya cubre esa fecha: se conserva sin sumarse otra vez',
  'cubierta-por-actividad': 'La actividad del banco ya cubre esa fecha: se conserva sin sumarse otra vez',
  'fuera-de-ventana': 'Es de antes del mes en curso y sin estado que la acote: se conserva sin sumarse',
  efectivo: 'Efectivo: el retiro del cajero ya cuenta ese dinero; tu anotación dice en qué se fue, sin sumarlo otra vez',
  'otra-moneda': 'Otra moneda: se conserva sin convertirla ni sumarla',
  'sin-carpeta': 'Ese medio no tiene estados ligados: no se sabe qué cubre, se conserva sin sumarse',
});
export const GLOSAS_ANOTAR = Object.freeze({
  'anotacion-invalida': 'Revisa la fecha, el importe, el medio y el concepto de la anotación.',
  'medio-no-esta': 'Ese medio de pago ya no está disponible. Elige otro.',
  'categoria-no-esta': 'Esa categoría no existe. Elige otra o déjala sin asignar.',
  'no-vigente': 'Esa anotación ya se corrigió o se retiró. Vuelve a la lista.',
  'anotaciones-ilegibles': 'No se pudieron leer tus gastos anotados. Se conserva lo guardado.',
  'falta-segundo-si': 'Ya hay una anotación igual. Confirma que es otra compra para guardarla.',
  'simulacion-caducada': 'Cambió lo guardado o la base. Vuelve a revisar antes de guardar.',
});

const entero = Number.isSafeInteger;
const texto = (v, max = 160) => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\x00-\x1f\x7f]/.test(v);
const moneda = (v) => typeof v === 'string' && /^[A-Z]{3}$/.test(v);
const id = (v) => entero(v) && v > 0;

/**
 * Sólo los campos tipados llegan al registro. `medios` son las tarjetas y cuentas activas
 * (`{entidad, etiqueta}`); `categorias` los ids admitidos. Categoría y concepto son opcionales.
 */
export function capturaDeAnotacion(p, { medios = [], categorias = [], hoy } = {}) {
  const [entidad, ...resto] = String(p.medio ?? '').split('|');
  if (!MEDIOS_DE_GASTO.includes(entidad)) return { ok: false, motivo: 'anotacion-invalida' };
  let etiqueta = null;
  if (entidad !== 'efectivo') {
    const elegido = medios.find((m) => m.entidad === entidad && normalizarEtiqueta(m.etiqueta) === normalizarEtiqueta(resto.join('|')));
    if (!elegido) return { ok: false, motivo: 'medio-no-esta' };
    etiqueta = elegido.etiqueta;
  }
  const categoria = typeof p.categoria === 'string' && p.categoria ? p.categoria : null;
  if (categoria !== null && !categorias.includes(categoria)) return { ok: false, motivo: 'categoria-no-esta' };
  const concepto = typeof p.concepto === 'string' && p.concepto.trim() ? p.concepto.trim().replace(/\s+/g, ' ') : null;
  const sustituye = p.sustituye ? Number(p.sustituye) : null;
  const anotacion = { tipo: 'anotacion', medio: entidad, etiqueta, clave: etiqueta === null ? null : normalizarEtiqueta(etiqueta),
    fecha: p.fecha, moneda: typeof p.moneda === 'string' && p.moneda ? p.moneda.trim().toUpperCase() : MONEDA_DEL_SEGUIMIENTO,
    centavos: importeDeSaldo(p.importe), concepto, categoria, sustituye, canal: 'usuario', evidencia: 'declarado' };
  return validarAnotacion(anotacion, hoy) ? { ok: true, anotacion } : { ok: false, motivo: 'anotacion-invalida' };
}

export function validarAnotacion(a, hoy = null) {
  return a?.tipo === 'anotacion' && MEDIOS_DE_GASTO.includes(a.medio)
    && (a.medio === 'efectivo' ? a.etiqueta === null && a.clave === null : texto(a.etiqueta) && a.clave === normalizarEtiqueta(a.etiqueta))
    && fechaDeSaldoValida(a.fecha) && (!hoy || a.fecha <= hoy) && moneda(a.moneda)
    && entero(a.centavos) && a.centavos > 0
    && (a.concepto === null || texto(a.concepto, LARGO_CONCEPTO)) && (a.categoria === null || texto(a.categoria, 80))
    && (a.sustituye === null || id(a.sustituye)) && a.canal === 'usuario' && a.evidencia === 'declarado';
}

export const registroAnotacionesVacio = () => ({ formato: 1, eventos: [] });

export function validarRegistroAnotaciones(r) {
  if (r?.formato !== 1 || !Array.isArray(r.eventos)) return false;
  const anotaciones = new Set();
  return r.eventos.every((e, i) => {
    const comun = e?.id === i + 1 && texto(e.autor) && Number.isFinite(Date.parse(e.capturado_en));
    // Sólo se sustituye o retira algo que ya existía: el registro no apunta hacia adelante.
    const ok = comun && (e.tipo === 'retiro' ? Object.keys(e).length === 5 && anotaciones.has(e.retira)
      : validarAnotacion(e) && (e.sustituye === null || anotaciones.has(e.sustituye)));
    if (ok && e.tipo === 'anotacion') anotaciones.add(e.id);
    return ok;
  });
}

/** Lo vigente: anotaciones que nadie sustituyó ni retiró. Una corrección retirada no revive a la original. */
export function anotacionesVigentes(registro) {
  const fuera = new Set();
  for (const e of registro.eventos) {
    if (e.tipo === 'retiro') fuera.add(e.retira);
    else if (e.sustituye !== null) fuera.add(e.sustituye);
  }
  return registro.eventos.filter((e) => e.tipo === 'anotacion' && !fuera.has(e.id));
}

/**
 * La misma compra anotada dos veces —por la misma persona o por dos—: mismo medio, fecha, moneda
 * e importe. No se adivina cuál es la buena: se pregunta antes de guardar la segunda.
 */
export function posiblesDuplicados(vigentes, a) {
  return vigentes.filter((v) => v.id !== a.sustituye && v.medio === a.medio && v.clave === a.clave
    && v.fecha === a.fecha && v.moneda === a.moneda && v.centavos === a.centavos).map((v) => v.id);
}

/**
 * EL juez de qué hace una anotación vigente con el seguimiento. `ctx`:
 *   · `institucionDe(medio, clave)` → la carpeta de estados de esa tarjeta/cuenta, o null;
 *   · `cortes` → último corte ingerido por carpeta (`cortesProvisionales`);
 *   · `fotos` → última fecha de la actividad provisional por carpeta;
 *   · `hoy`.
 * El orden es la decisión: la prioridad de una misma compra es estado → export → anotación.
 */
export function estadoDeAnotacion(a, { institucionDe = () => null, cortes = {}, fotos = {}, hoy, juzgar }) {
  if (a.moneda !== MONEDA_DEL_SEGUIMIENTO) return 'otra-moneda';
  if (a.medio === 'efectivo') return 'efectivo';
  const inst = institucionDe(a.medio, a.clave);
  if (!inst) return 'sin-carpeta';
  if (juzgar) return juzgar(a);
  const corte = cortes[inst] ?? null;
  if (cubiertaPorCorte(a.fecha, corte)) return 'cubierta-por-estado';
  if (fotos[inst] && a.fecha <= fotos[inst]) return 'cubierta-por-actividad';
  const v = ventanaProvisional({ hoy, corte });
  return a.fecha > v.despues_de && a.fecha <= v.hasta ? 'cuenta' : 'fuera-de-ventana';
}

/**
 * Las filas que el seguimiento suma, con la forma de `leerActividadProvisional` + su categoría
 * declarada. `anotada:true` las aparta de la evidencia de observación: una compra anotada no
 * prueba que el resto de ese día esté visto. Sin categoría ⇒ `sinCategoria`, jamás repartida.
 */
export function movimientosDeAnotaciones(registro, ctx, { sinCategoria = 'sin-categoria' } = {}) {
  if (!registro) return [];
  return anotacionesVigentes(registro).filter((a) => estadoDeAnotacion(a, ctx) === 'cuenta').map((a) => ({
    id: `a:${a.id}`, linea_hash: `anotacion:${a.id}`, fecha: a.fecha, periodo: a.fecha.slice(0, 7),
    monto_centavos: -a.centavos, institucion: ctx.institucionDe(a.medio, a.clave), lado: 'cargo',
    descripcion: a.concepto ?? 'Gasto anotado', categoria: a.categoria ?? sinCategoria,
    origen: 'anotacion', regla: null, provisional: true, anotada: true,
  }));
}

/** El pedido del formulario que reabre una anotación para corregirla (cambio de medio incluido). */
export function pedidoDeAnotacion(a) {
  return { medio: a.medio === 'efectivo' ? 'efectivo' : `${a.medio}|${a.etiqueta}`, fecha: a.fecha, moneda: a.moneda,
    importe: `${Math.floor(a.centavos / 100)}.${String(a.centavos % 100).padStart(2, '0')}`,
    concepto: a.concepto ?? '', categoria: a.categoria ?? '', sustituye: String(a.id) };
}
