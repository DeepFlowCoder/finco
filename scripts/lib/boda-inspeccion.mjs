// boda-inspeccion — perfila un CSV de la tabla de boda SIN leer sus valores.
//
// La tabla de gastos de boda vive en Google Sheets y baja como CSV a `data/boda/`
// (clase RAW-DATA del .gitignore). Muchos pagos son en EFECTIVO: el ledger nunca los
// va a ver, así que esta tabla es la FUENTE DE VERDAD de la boda — no la categoría.
//
// LEAK RULE (misma clase que `--inspeccionar` de ingesta-pdf y `anclaEsSegura`):
// la salida son FORMAS y CONTEOS — cuántas filas, cuántas columnas, y por columna
// cuántas celdas parecen fecha/número/texto/vacío. Los ENCABEZADOS se imprimen sólo
// si pasan `encabezadoEsSeguro`: un encabezado que PARECE un dato (un monto, una
// fecha) se enmascara. Leak-safe por construcción, no por disciplina.
//
// Funciones puras → node-testable. Este módulo no imprime ni lee disco; eso es del CLI.

/** Clasifica UNA celda por forma. No devuelve el valor: sólo su clase. */
export function clasificarCelda(v) {
  const s = String(v ?? "").trim();
  if (s === "") return "vacio";
  // fecha: ISO (2026-08-01), dd/mm/aaaa, dd-mm-aaaa, con año de 2 o 4 dígitos
  if (/^\d{4}-\d{1,2}(-\d{1,2})?$/.test(s)) return "fecha";
  if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(s)) return "fecha";
  // número/monto: $ opcional, separadores de miles, decimales, negativo o entre paréntesis
  if (/^\(?\s*-?\s*\$?\s*\d{1,3}(,\d{3})*(\.\d+)?\s*\)?$/.test(s)) return "numero";
  if (/^\(?\s*-?\s*\$?\s*\d+(\.\d+)?\s*\)?$/.test(s)) return "numero";
  return "texto";
}

/**
 * ¿Se puede IMPRIMIR este encabezado? Sólo si es claramente una etiqueta:
 * clase `texto`, no vacío, y de largo razonable. Un encabezado que parece un
 * monto o una fecha es probablemente una fila de datos donde debía ir el header
 * (o un header corrido) — se enmascara, no se imprime.
 */
export function encabezadoEsSeguro(etiqueta) {
  const s = String(etiqueta ?? "").trim();
  if (s === "") return false;
  if (s.length > 60) return false; // una "etiqueta" de 200 chars es una descripción
  return clasificarCelda(s) === "texto";
}

/**
 * Perfila registros ya parseados (parseCsv). Primer registro = encabezados.
 * @param {string[][]} registros
 * @returns {{ filas:number, columnas:number, desparejas:number,
 *             encabezados: Array<{etiqueta:string|null, seguro:boolean}>,
 *             columnasPerfil: Array<{fecha:number, numero:number, texto:number, vacio:number}> }}
 */
export function perfilarRegistros(registros) {
  if (!Array.isArray(registros) || registros.length === 0) {
    return { filas: 0, columnas: 0, desparejas: 0, encabezados: [], columnasPerfil: [] };
  }
  const [cab, ...datos] = registros;
  const columnas = Math.max(cab.length, ...datos.map((r) => r.length), 0);
  const desparejas = datos.filter((r) => r.length !== cab.length).length;

  const encabezados = [];
  for (let c = 0; c < columnas; c++) {
    const et = cab[c] ?? "";
    const seguro = encabezadoEsSeguro(et);
    encabezados.push({ etiqueta: seguro ? String(et).trim() : null, seguro });
  }

  const columnasPerfil = [];
  for (let c = 0; c < columnas; c++) {
    const p = { fecha: 0, numero: 0, texto: 0, vacio: 0 };
    for (const r of datos) p[clasificarCelda(r[c])]++;
    columnasPerfil.push(p);
  }
  return { filas: datos.length, columnas, desparejas, encabezados, columnasPerfil };
}
