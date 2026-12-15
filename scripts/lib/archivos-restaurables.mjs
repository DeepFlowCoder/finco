// The files a restore point carries, in catalog order. It has no imports so that the household resolver
// (hogar-unidad.mjs), which every reader of data/ goes through, can name them without a dependency cycle.
export const ARCHIVOS_RESTAURABLES = Object.freeze([
  "base_datos/ledger.sqlite", "onboarding/sesiones.jsonl", "presupuesto.json",
  "categorizacion-local.json", "categorizacion-grupos.json", "categorizacion-aplicado.json",
  "reclasificaciones.json", "etiquetas.json", "pendientes.json", "caja-chica.json",
  "estados_cuenta/emisores.json",
  // I3 (recibo 0389): las revisiones en espera de «Corregir un mes». Sobreviven a la re-proyección
  // (no son del modelo) y vuelven con el punto. El catálogo SÓLO crece por el final.
  "revisiones-documento.json",
  // I7: hechos de portal con alcance propio; no se materializan en el modelo.
  "saldos-hoy.json",
  // I8: gastos anotados, append-only; vuelven con el punto como el resto de lo provisional propio.
  "gastos-anotados.json",
  // «Escríbelo en una línea»: lo por revisar y los apodos de los medios, locales y privados.
  "lineas-por-revisar.json",
  "apodos-medios.json",
]);
