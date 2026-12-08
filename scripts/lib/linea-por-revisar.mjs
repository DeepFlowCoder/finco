// «Por revisar» de «Escríbelo en una línea» · lo que una línea no dejó leer completo. PURO.
// Un registro propio, append-only, FUERA de `gastos-anotados.json`: una línea por revisar no es una
// anotación, no cuenta en el seguimiento ni entra al casado. «Descartar» es un evento; «completar»
// termina cuando la anotación del formulario se guarda (`resuelta`). Los apodos de los medios
// viven en su propio archivo local, nunca en el libro.
import { MOTIVOS_DE_LINEA } from './linea-de-gasto.mjs';

export const registroLineasVacio = () => ({ formato: 1, eventos: [] });
export const apodosVacios = () => ({ formato: 1, apodos: {} });

const texto = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\x00-\x1f\x7f]/.test(v);
const CAMPOS_PARCIALES = ['importe', 'medio', 'fecha', 'concepto', 'categoria', 'moneda'];

const parcialValido = (p) => p !== null && typeof p === 'object' && !Array.isArray(p)
  && Object.entries(p).every(([k, v]) => CAMPOS_PARCIALES.includes(k) && texto(v, 200));

export function validarRegistroLineas(r) {
  if (r?.formato !== 1 || !Array.isArray(r.eventos)) return false;
  const lineas = new Set();
  const cerradas = new Set();
  return r.eventos.every((e, i) => {
    const comun = e?.id === i + 1 && texto(e.autor, 160) && Number.isFinite(Date.parse(e.capturado_en));
    let ok = false;
    if (comun && e.tipo === 'linea') {
      ok = Object.keys(e).length === 7 && texto(e.texto, 2000) && Array.isArray(e.motivos) && e.motivos.every((m) => Object.hasOwn(MOTIVOS_DE_LINEA, m)) && parcialValido(e.parcial);
      if (ok) lineas.add(e.id);
    } else if (comun && (e.tipo === 'descarte' || e.tipo === 'resuelta')) {
      ok = lineas.has(e.retira) && !cerradas.has(e.retira) && Object.keys(e).length === (e.tipo === 'resuelta' ? 6 : 5)
        && (e.tipo === 'descarte' || Number.isSafeInteger(e.anotacion) && e.anotacion > 0);
      if (ok) cerradas.add(e.retira);
    }
    return ok;
  });
}

/** Lo que sigue por revisar: las líneas que nadie descartó ni completó. */
export function lineasPorRevisar(registro) {
  const cerradas = new Set(registro.eventos.filter((e) => e.tipo !== 'linea').map((e) => e.retira));
  return registro.eventos.filter((e) => e.tipo === 'linea' && !cerradas.has(e.id));
}

/** El pedido que «Completar» pone en el formulario: lo leído, y lo que falta queda vacío. */
export function pedidoDeLinea(l, hoy) {
  return { medio: '', fecha: hoy, importe: '', moneda: 'MXN', concepto: '', categoria: '', sustituye: '', ...l.parcial, linea: String(l.id) };
}

/** `{apodo: 'tarjeta|Etiqueta'}`: un apodo nombra UN medio. Lo que no cumple la forma invalida el archivo entero. */
export function validarApodos(a) {
  return a?.formato === 1 && a.apodos !== null && typeof a.apodos === 'object' && !Array.isArray(a.apodos) && Object.keys(a).length === 2
    && Object.entries(a.apodos).every(([apodo, destino]) => texto(apodo, 40) && /^(tarjeta|cuenta)\|.+$/.test(destino) && texto(destino, 160));
}
