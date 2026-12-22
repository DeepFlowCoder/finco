// The words «Ya lo pagué» uses for a payment mark, its state, its kind and the month's verdict. One
// table, read by the screen (`app-local/pantallas/pagos.mjs`) and by the route that words its receipts
// (`app-local/rutas/pagos.mjs`), so a state never has two names. The phone's list of marks
// (`pagos-pantalla.mjs`) and the terminal's (`scripts/pagos.mjs --pagos-hechos`) read `efectoQueAgrega`, so a mark's
// sentence is said once on every screen.
import { nombreDeCifra } from "./nombres-del-hogar.mjs";

/** Glyph and word of each mark state (the closed vocabulary of the contract). */
export const CARA_DE_MARCA = Object.freeze({
  declarado: "~ declarado",
  confirmado: "✓ confirmado",
  "monto-distinto": "⚠ monto distinto",
  "no-encontrado": "⚠ no encontrado",
  ambiguo: "⚠ ambiguo",
  "sin-carril": "· sin documento que lo vea",
  retirado: "✗ retirado",
});
export const TIPO_DE_PAGO = Object.freeze({ minimo: "el mínimo", pngi: "el total, para no generar intereses", previsto: "lo previsto", otro: "otro monto" });
export const BOTON_DE_PAGO = Object.freeze({ pngi: "Pagué el total", minimo: "El mínimo", previsto: "Pagué lo previsto" });
export const MOTIVO_DE_RETIRO = Object.freeze({ "error-de-captura": "error de captura", duplicado: "duplicado", "no-se-hizo": "no se hizo" });
export const POR_DE_MARCA = Object.freeze({ "estado-de-cuenta": "por tu estado de cuenta", "actividad-provisional": "por tu actividad reciente" });

/** The month's verdict in plain words: what it says and, when it cannot say, the real reason (`veredicto.motivo`). */
export function veredictoEnPalabras({ cabe, motivo }) {
  if (cabe === true) return { valor: "✓ Sí cabe", base: "con lo que tienes registrado" };
  if (cabe === false) return { valor: "⚠ No cabe", base: "con lo que tienes registrado" };
  if (motivo === "exigido-incompleto") return { valor: "· Aún no se sabe", base: "falta el monto de algún corte" };
  if (motivo === "sin-disponible-declarado") return { valor: "· Aún no se sabe", base: `falta declarar «${nombreDeCifra("pagos-mes")}»` };
  return { valor: "· Aún no se sabe", base: "no hay con qué juzgarlo" };
}

/**
 * The sentence a mark's effect adds under its state's, or null. A mark that moves no figure (retired, or contradicted by
 * its statement) carries its state's own sentence as its effect's (`MOTIVOS_DE_PAGO_HECHO` reuses `GLOSA_DE_ESTADO`),
 * so drawing both would say it twice.
 */
export function efectoQueAgrega({ glosa, efecto_glosa }) {
  return efecto_glosa && efecto_glosa !== glosa ? efecto_glosa : null;
}
