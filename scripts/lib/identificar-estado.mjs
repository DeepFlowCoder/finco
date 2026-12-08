// Identificación pura, común a texto y OCR. Sólo devuelve metadatos de archivo.
import { clasificar, detectarEmisor, detectarPorNombre, normalizar, rutaDeArchivo, MARCADORES } from "./clasificar-estado.mjs";
import { periodoDesdeNombre } from "./cobertura.mjs";
import { parseFechaBBVA } from "./pdf-estado.mjs";

/** Sólo fechas rotuladas: nunca la fecha de pago, una compra o una promoción. */
export function mesesDelEstado(texto) {
  const meses = [];
  const lineas = String(texto).split(/\r?\n/).map(normalizar).join("\n");
  for (const linea of lineas.split(/\n|(?=fecha de corte|mes del estado|periodo)/)) {
    const m = /^(?:fecha de corte|mes del estado|periodo)\s*:?\s*([^\n]*?)(?=fecha limite|pago|$)/.exec(linea);
    if (!m) continue;
    // Un periodo termina en «al/a …»; el mes inicial no es el mes de ese estado.
    const valor = linea.startsWith("periodo") ? m[1].split(/\b(?:al|a)\s+/).at(-1) : m[1];
    for (const f of valor.matchAll(/\b(\d{1,2})[\/-](\d{1,2})[\/-](20\d{2})\b/g)) {
      const [dia, mes, anio] = f.slice(1).map(Number);
      const fecha = new Date(Date.UTC(anio, mes - 1, dia));
      if (fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia) meses.push(`${anio}-${String(mes).padStart(2, "0")}`);
    }
    for (const token of valor.matchAll(/\b\d{1,2}-[a-z]{3}-20\d{2}\b/g)) {
      const fecha = parseFechaBBVA(token[0]);
      if (fecha && fecha.dia <= 31) meses.push(`${fecha.anio}-${String(fecha.mes).padStart(2, "0")}`);
    }
    for (const token of valor.replace(/\bde\b/g, " ").matchAll(/\b(?:20\d{2}-\d{2}|[a-z]+\s+20\d{2})\b/g)) {
      const mes = periodoDesdeNombre(token[0]);
      if (mes) meses.push(mes);
    }
  }
  return [...new Set(meses)];
}

export function periodoDelEstado(texto) {
  const meses = mesesDelEstado(texto);
  return meses.length === 1 ? meses[0] : null;
}

/** Lo único que puede guardarse del OCR: ningún texto ni identidad de tarjeta. */
export function observarEstado(texto, referenciasAmex) {
  return { clasificacion: clasificar({ texto, referenciasAmex }), banco: detectarEmisor(texto), meses: mesesDelEstado(texto) };
}

/** Una carpeta de contexto validada: jamás una ruta libre que pueda salir del árbol. */
export function cuentaDeContexto(cuenta) {
  if (typeof cuenta !== "string") return null;
  const segs = cuenta.split("/");
  const debito = segs[0] === "_cuentas";
  const [emisor, producto, ...resto] = debito ? segs.slice(1) : segs;
  if (!MARCADORES[emisor] || resto.length || (producto != null && !/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(producto))) return null;
  return { ok: true, emisor, tipo: debito ? "cuenta" : "tarjeta", tarjeta: debito ? null : producto ?? null, cuenta: debito ? producto ?? null : null, fuente: "cuenta" };
}

export function identificarEstado({ nombre, texto = "", referenciasAmex, imagen = false, cuenta = null, observacion = null } = {}) {
  const o = observacion ?? observarEstado(texto, referenciasAmex);
  const porNombre = detectarPorNombre(nombre);
  let d = o.clasificacion;
  if (o.banco.motivo === "ambiguo" || /ambigu|contradiccion|dos-carpetas/.test(d.motivo ?? "")) return d;
  if (porNombre.motivo === "ambiguo-producto") return porNombre;
  if (porNombre.ok) {
    if (o.banco.ok && o.banco.emisor !== porNombre.emisor) return { ok: false, motivo: "contradiccion", candidatos: [o.banco.emisor, porNombre.emisor] };
    if (d.ok && (d.tarjeta || d.cuenta) && rutaDeArchivo(d) !== rutaDeArchivo(porNombre)) return { ok: false, motivo: "contradiccion", candidatos: [rutaDeArchivo(d), rutaDeArchivo(porNombre)] };
    if (!d.ok || (!d.tarjeta && !d.cuenta)) d = { ...porNombre, fuente: o.banco.ok ? "texto+nombre" : "nombre" };
  }
  const contexto = cuentaDeContexto(cuenta);
  if (cuenta !== null && !contexto) return { ok: false, motivo: "cuenta-invalida" };
  if (contexto) {
    const banco = o.banco.ok ? o.banco.emisor : d.ok ? d.emisor : null;
    if ((banco && banco !== contexto.emisor) || (d.ok && (d.tarjeta || d.cuenta || d.tipo === "cuenta") && rutaDeArchivo(d) !== cuenta)) {
      return { ok: false, motivo: "cuenta-contradictoria", candidatos: [d.ok ? rutaDeArchivo(d) : banco, cuenta] };
    }
    d = contexto;
  }
  if (!d.ok) return d;
  // Santander tiene varios productos: reconocer sólo el banco no elige uno de ellos.
  if (imagen && !contexto && d.emisor === "santander" && !d.tarjeta && !d.cuenta) return { ok: false, motivo: "sin-producto" };
  const mesNombre = periodoDesdeNombre(nombre);
  if (o.meses.length > 1 || (mesNombre && o.meses.length && o.meses[0] !== mesNombre)) return { ok: false, motivo: "mes-contradictorio" };
  const periodo = o.meses[0] ?? mesNombre;
  return { ...d, destino: rutaDeArchivo(d), periodo, nombre: !mesNombre && periodo ? `${periodo}.pdf` : nombre, requiere_ocr: imagen };
}
