// Sólo metadatos SINTÉTICOS. Los campos adicionales son centinelas de privacidad.
export const CENTINELA_HISTORIAL = "TEXTO-PRIVADO-SINTETICO";
export const filaHistorial = (extra = {}) => ({
  comando: "onboarding-mantenimiento set-tarjeta", acto: "onboarding-mantenimiento set-tarjeta",
  inicio: "2026-10-07T01:34:00.000Z", quien: "titular", dispositivo: "mac", via: "terminal",
  entidad: "tarjeta", exit: 0, escrito: true,
  descripcion: CENTINELA_HISTORIAL, etiqueta: CENTINELA_HISTORIAL, monto_centavos: CENTINELA_HISTORIAL,
  recursos: [CENTINELA_HISTORIAL], ...extra,
});
export const textoHistorial = (filas) => filas.map((r) => JSON.stringify(r)).join("\n") + "\n";
