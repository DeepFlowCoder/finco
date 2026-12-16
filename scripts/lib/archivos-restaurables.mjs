// The files a restore point carries, in catalog order. It has no imports so that the household resolver
// (hogar-unidad.mjs), which every reader of data/ goes through, can name them without a dependency cycle.
export const ARCHIVOS_RESTAURABLES = Object.freeze([
  "base_datos/ledger.sqlite", "onboarding/sesiones.jsonl", "presupuesto.json",
  "categorizacion-local.json", "categorizacion-grupos.json", "categorizacion-aplicado.json",
  "reclasificaciones.json", "etiquetas.json", "pendientes.json", "caja-chica.json",
  "estados_cuenta/emisores.json",
  // Pending reviews of "Corregir un mes". They survive re-projection (they are not the model's) and come back with the
  // point. The catalog only ever grows at the end.
  "revisiones-documento.json",
  // Portal facts with their own scope; they are not materialized into the model.
  "saldos-hoy.json",
  // Recorded expenses, append-only; they come back with the point like the rest of the person's provisional data.
  "gastos-anotados.json",
  // "Escríbelo en una línea": what is still to review and the nicknames of payment methods, local and private.
  "lineas-por-revisar.json",
  "apodos-medios.json",
]);
