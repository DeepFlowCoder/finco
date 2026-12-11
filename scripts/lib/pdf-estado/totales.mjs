// pdf-estado/totales — extraerTotales y verificarContraTotales.

import { extraerTotalesBBVA } from "./bbva.mjs";
import { GENERICO } from "./generico.mjs";
import { extraerTotalesHSBC } from "./hsbc.mjs";
import { agruparFilas } from "./paginas.mjs";
import { extraerTotalesSantanderCredito } from "./santander-credito-pie.mjs";
import { extraerTotalesSantanderDebito } from "./santander-debito.mjs";
import { formaToken, normalizarTexto, parseImporteACentavos } from "./tokens.mjs";

/**
 * SPEC-F2§B3a — modo TABLA-RESUMEN posicional. El resumen es una tabla horizontal: fila de
 * encabezados + fila de valores. Cada importe de la fila de valores se asigna al campo cuya
 * ETIQUETA de encabezado le queda ALINEADA por posición horizontal (|Δx| ≤ tol) — NO por orden.
 *
 * Regla de mapeo (leak-safe: sólo etiquetas y nombres de campo, jamás un valor):
 *  - la etiqueta de una columna = los tokens de encabezado dentro de `tol` de la x del importe;
 *  - la columna se asigna al ÚNICO campo cuyo regex matchea esa etiqueta; 0 matches ⇒ descartada
 *    (con nombre); >1 match ⇒ ALINEACIÓN AMBIGUA ⇒ NO-VERIFICABLE (jamás un mapeo adivinado).
 *
 * El sabotaje de §B3a (tol enorme ⇒ toda etiqueta matchea todo importe) cae acá: cada columna
 * queda con la etiqueta del encabezado COMPLETO ⇒ matchea >1 campo ⇒ ambigua ⇒ NO-VERIFICABLE,
 * y el fixture de columnas cruzadas deja de dar descuadre.
 * @returns {{verificable, motivo?, columnas?, ...campos}} `columnas` = diagnóstico para el recibo.
 */
export function extraerTotalesTabla(paginas, perfil) {
  const cfg = perfil.tablaResumen;
  for (const pg of paginas) {
    const filas = agruparFilas(pg.palabras);
    const h = filas.findIndex((f) => cfg.header.test(normalizarTexto(f.map((w) => w.texto).join(" "))));
    if (h < 0) continue;
    // tokens de encabezado: la fila que matchea + (headerFilas-1) filas de arriba
    const headerTokens = [];
    for (let k = 0; k < (cfg.headerFilas || 1); k++) {
      const row = filas[h - k];
      if (row) for (const w of row) if (formaToken(w.texto) === "TXT") headerTokens.push(w);
    }
    // fila de valores: la primera fila con ≥ minImportes importes dentro de una ventana bajo el header
    let valores = null;
    for (let i = h + 1; i < Math.min(h + 8, filas.length); i++) {
      const imps = (filas[i] || []).filter((w) => formaToken(w.texto) === "IMPORTE").sort((a, b) => a.x - b.x);
      if (imps.length >= cfg.minImportes) { valores = imps; break; }
    }
    if (!valores) return { verificable: false, motivo: "tabla-sin-fila-de-valores" };

    const columnas = [];
    const encontrados = {};
    for (const imp of valores) {
      const etiqueta = normalizarTexto(
        headerTokens.filter((w) => Math.abs(w.x - imp.x) <= cfg.tol).sort((a, b) => a.x - b.x).map((w) => w.texto).join(" "),
      );
      const matches = cfg.columnas.filter((c) => c.etiqueta.test(etiqueta));
      if (matches.length > 1) {
        return { verificable: false, motivo: "alineacion-ambigua", columnas };
      }
      if (matches.length === 0) { columnas.push({ etiqueta, campo: null, estado: "descartada" }); continue; }
      const col = matches[0];
      columnas.push({ etiqueta, campo: col.campo, nombre: col.nombre, estado: col.campo ? "mapeada" : "descartada" });
      if (col.campo) encontrados[col.campo] = parseImporteACentavos(imp.texto);
    }
    return { verificable: true, columnas, ...encontrados };
  }
  return { verificable: false, motivo: "tabla-sin-encabezados" };
}

export function extraerTotales(paginas, perfil = GENERICO) {
  if (perfil.formaTotales === "tabla") return extraerTotalesTabla(paginas, perfil);
  if (perfil.formaTotales === "bbva") return extraerTotalesBBVA(paginas);
  if (perfil.formaTotales === "santander-débito") return extraerTotalesSantanderDebito(paginas);
  if (perfil.formaTotales === "hsbc") return extraerTotalesHSBC(paginas);
  if (perfil.formaTotales === "santander-crédito") return extraerTotalesSantanderCredito(paginas);
  if (!perfil.etiquetasTotales) {
    return { verificable: false, motivo: "perfil-sin-etiquetas-de-totales" };
  }
  const encontrados = {};
  paginas.forEach((pg) => {
    agruparFilas(pg.palabras).forEach((fila) => {
      const tokens = fila.map((w) => w.texto);
      const texto = tokens.join(" ").toLowerCase();
      for (const [clave, re] of Object.entries(perfil.etiquetasTotales)) {
        if (encontrados[clave] != null) continue;
        if (!re.test(texto)) continue;
        for (let i = tokens.length - 1; i >= 0; i--) {
          const c = parseImporteACentavos(tokens[i]);
          if (c !== null) { encontrados[clave] = c; break; }
        }
      }
    });
  });
  const faltantes = Object.keys(perfil.etiquetasTotales).filter((k) => encontrados[k] == null);
  if (faltantes.length) return { verificable: false, motivo: "totales-incompletos", faltantes };
  return { verificable: true, ...encontrados };
}

/**
 * LA verificación que el CSV de actividad nunca da: la suma de lo extraído contra lo que el
 * documento DECLARA. Tres estados, igual que `reconciliar`: OK · descuadre · NO-VERIFICABLE.
 */
export function verificarContraTotales(filas, totales, tolerancia = 0) {
  if (!totales || !totales.verificable) {
    return { verificable: false, motivo: totales?.motivo || "sin-totales" };
  }
  const suma = filas.reduce((a, f) => a + f.monto_centavos, 0);
  const declarado = (totales.cargos ?? 0) * -1 + (totales.pagos ?? 0);
  const delta = suma - declarado;
  return {
    verificable: true,
    ok: Math.abs(delta) <= tolerancia,
    // dirección y magnitud relativa; el CLI decide si imprime el delta (opt-in --montos)
    direccion: delta === 0 ? "cuadra" : delta > 0 ? "sobra" : "falta",
    delta_centavos: delta,
    n: filas.length,
  };
}
