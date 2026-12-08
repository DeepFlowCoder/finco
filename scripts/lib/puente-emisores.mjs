// Puente entre el inventario local de emisores y la institución que declara cada tarjeta.
//
// El mapa es sólo una ENTRADA de conciliación: la relación autoritativa queda en los slots
// append-only del onboarding y su materialización `tarjeta.institucion`. Los consumidores no
// vuelven a leer este archivo; así una edición posterior del mapa no cambia el modelo a sus
// espaldas. Todo el juicio vive acá, puro; el CLI se limita a leer, proponer y, con confirmación,
// escribir las propuestas.

const esObjeto = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const META = new Set(["comentario", "comment", "nota", "version"]);

/**
 * Parsea `data/estados_cuenta/emisores.json` sin inventar una tarjeta ni un emisor.
 * Las claves de comentario (`_…`, `comentario`, `nota`) no son entradas del mapa.
 */
export function mapaDeEmisores(texto) {
  let json;
  try { json = JSON.parse(texto); }
  catch { return { ok: false, motivo: "mapa-ilegible", mapa: null }; }
  if (!esObjeto(json)) return { ok: false, motivo: "mapa-malformado", mapa: null };

  const mapa = {};
  for (const [etiqueta, emisor] of Object.entries(json)) {
    if (etiqueta.startsWith("_") || META.has(etiqueta.toLowerCase())) continue;
    if (typeof emisor !== "string" || emisor.trim() === "") {
      return { ok: false, motivo: "mapa-malformado", mapa: null, etiqueta };
    }
    mapa[etiqueta] = emisor.trim();
  }
  return { ok: true, motivo: null, mapa };
}

/**
 * Propone únicamente huecos cubiertos por coincidencia EXACTA de etiqueta.
 * Una institución ya declarada gana siempre: el puente nunca la pisa ni intenta reconciliarla.
 */
export function planDeInstituciones(tarjetas, mapa) {
  const propuestas = [];
  const sinCobertura = [];
  const yaDeclaradas = [];

  for (const tarjeta of [...(tarjetas || [])].sort((a, b) => String(a.etiqueta).localeCompare(String(b.etiqueta)))) {
    const etiqueta = String(tarjeta.etiqueta ?? "");
    if (typeof tarjeta.institucion === "string" && tarjeta.institucion.trim() !== "") {
      yaDeclaradas.push({ etiqueta, institucion: tarjeta.institucion });
    } else if (Object.hasOwn(mapa || {}, etiqueta)) {
      propuestas.push({ etiqueta, institucion: mapa[etiqueta] });
    } else {
      sinCobertura.push({ etiqueta, motivo: "sin-cobertura-en-mapa" });
    }
  }

  return { propuestas, sinCobertura, yaDeclaradas };
}
