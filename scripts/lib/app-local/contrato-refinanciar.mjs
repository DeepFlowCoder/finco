// Part of `contrato.mjs`: the state of «Registrar un refinanciamiento».
// `contrato.mjs` re-exports what callers import; this part imports only `contrato-comun.mjs`.

import { erroresDeHuecos, errorDeToken } from "./contrato-comun.mjs";

/** Un monto que se muestra: centavos enteros o `null` (un hueco no es cero). */
const centavosONull = (c) => c === null || Number.isInteger(c);

/** La foto de un refinanciamiento (antes o después): deudas por cuenta y por clase, lo exigido y lo que queda. */
function errorDeFotoDeCambio(f, donde) {
  if (!f || typeof f !== "object") return `${donde}:sin-foto`;
  if (!Array.isArray(f.tarjetas) || !f.tarjetas.every((t) => typeof t?.etiqueta === "string" && centavosONull(t.deuda_centavos))) return `${donde}:tarjetas-sin-forma`;
  if (f.prestamo !== null && (typeof f.prestamo?.etiqueta !== "string" || !centavosONull(f.prestamo.deuda_centavos) || !centavosONull(f.prestamo.mensualidad_centavos))) return `${donde}:prestamo-sin-forma`;
  for (const k of ["deuda_tarjetas_centavos", "deuda_prestamos_centavos", "deuda_total_centavos", "exigido_mes_centavos", "queda_mes_centavos"]) if (!centavosONull(f[k])) return `${donde}:${k}-sin-forma`;
  return null;
}

/** Los errores de una simulación que se negó: cada uno con su glosa legible. */
function erroresDeRechazo(s, donde) {
  if (!Array.isArray(s.errores) || !s.errores.length) return [`${donde}:rechazo-sin-errores`];
  return s.errores.flatMap((x, i) => (typeof x?.glosa !== "string" || x.glosa.length < 8 ? [`${donde}:error#${i}:sin-glosa`] : []));
}

/**
 * «Registrar un refinanciamiento» (recibo 0402): las tarjetas vivas con su deuda, los
 * refinanciamientos registrados (agrupados por préstamo), lo tecleado y las dos simulaciones
 * (registrar · deshacer), cada una con su token y su antes/después, o sus errores glosados.
 */
export function erroresDeRefinanciar(estado) {
  const e = [];
  if (!Array.isArray(estado.tarjetas) || !estado.tarjetas.every((t) => typeof t?.etiqueta === "string" && t.etiqueta && centavosONull(t.deuda_centavos))) e.push("refinanciar:tarjetas-sin-forma");
  if (!Array.isArray(estado.refinanciamientos)) e.push("refinanciar:refinanciamientos-no-lista");
  else estado.refinanciamientos.forEach((g, i) => {
    if (typeof g?.prestamo !== "string" || !g.prestamo || typeof g.vivo !== "boolean" || !Array.isArray(g.fechas) || !Number.isInteger(g.liquidado_centavos)
      || !Array.isArray(g.tarjetas) || !g.tarjetas.length || !g.tarjetas.every((t) => typeof t?.etiqueta === "string" && centavosONull(t.centavos) && typeof t.glosa === "string")) e.push(`refinanciar:refinanciamiento#${i}:sin-forma`);
  });
  if (estado.formulario != null && (typeof estado.formulario !== "object" || typeof estado.formulario.prestamo !== "object" || !Array.isArray(estado.formulario.tarjetas))) e.push("refinanciar:formulario-sin-forma");
  for (const k of ["simulacion", "deshacer"]) {
    const s = estado[k];
    if (s == null) continue;
    const donde = `refinanciar.${k}`;
    e.push(...erroresDeHuecos(s.huecos ?? [], donde));
    if (s.ok === true) {
      const t = errorDeToken(s.token, donde); if (t) e.push(t);
      if (typeof s.etiqueta !== "string" || !s.etiqueta) e.push(`${donde}:sin-etiqueta`);
      for (const f of ["antes", "despues"]) { const x = errorDeFotoDeCambio(s[f], `${donde}.${f}`); if (x) e.push(x); }
      if (k === "simulacion" && (!Array.isArray(s.liquidaciones) || !s.liquidaciones.length || !s.liquidaciones.every((l) => typeof l?.etiqueta === "string" && Number.isInteger(l.centavos))
        || !Number.isInteger(s.liquidado_centavos) || !Number.isInteger(s.resto_centavos))) e.push(`${donde}:liquidaciones-sin-forma`);
    } else if (s.ok === false) e.push(...erroresDeRechazo(s, donde));
    else e.push(`${donde}:sin-ok`);
  }
  return e;
}
