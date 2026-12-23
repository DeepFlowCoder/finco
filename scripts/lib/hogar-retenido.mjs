// Which entries of `data/` belong to THIS installation and never move with the household. It has no imports so that
// the write locks (candado-escritura.mjs) and the resolver (hogar-unidad.mjs) can share one rule without a cycle.
//
// Matching is by lowercase name: the Mac's default volume ignores case, so `Hogar` is the same entry as `hogar`.
// The temporaries of the version and offer writers (`.version-…`, `.oferta-…`) sit beside the files they replace.
const RETENIDOS = new Set(["hogar", "tablero", "asesor", "restauracion", "version-instalada.json", "version-oferta.json", "trabajos-pendientes.json", "ocultar-montos"]);
const HISTORIA = /^invocaciones-escritura[^/]*\.log$/;
const TEMPORAL = /^\.(version|oferta)-/;

/** Does this household path (`data/…`, with `/`) stay in place on this installation? Pure. */
export function esRetenido(rel) {
  const [carpeta, entrada] = rel.split("/").filter((p) => p && p !== ".");
  if (carpeta?.toLowerCase() !== "data" || entrada === undefined) return false;
  const e = entrada.toLowerCase();
  return RETENIDOS.has(e) || HISTORIA.test(e) || TEMPORAL.test(e);
}
