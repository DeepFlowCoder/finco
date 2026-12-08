// pantalla — la ÚNICA salida legal de un valor del modelo.
//
// POR QUÉ EXISTE. Para atestiguar la procedencia de un valor sin RE-TECLEARLO hay que
// mostrárselo al capitán: se confirma lo que se ve. Mostrárselo en SU terminal es correcto —el
// dato es suyo y nadie más está mirando—, pero ese texto tiene UNA sola salida legal. Si sale
// por stdout o por stderr, cualquier `> salida.log`, `2>&1`, `| tee`, historial o mensaje de
// estado se lo lleva, y el monto de alguien queda en un archivo para siempre.
//
// CÓMO SE SOSTIENE. No se escribe con `console.log`: se ABRE `/dev/tty` y se escribe ahí
// directo. `/dev/tty` es la terminal de control del proceso, y una redirección de shell NO la
// toca — por construcción, no por disciplina. Sin terminal de control (un cron, un `ssh -T`,
// un pipeline, un proceso detachado) la apertura FALLA, y acá se devuelve la negativa en vez
// de caer a stdout: un fallback sería exactamente el agujero que este módulo existe para
// cerrar, y encima confirmar un valor que no se pudo ver no es confirmar.
//
// `abrir` ES INYECTABLE, y sólo para el test. Es el mismo recurso que `conRedEnvenenada`
// (onboarding-privacy.mjs) usa para poder falsar su cobertura sin tocar los builtins reales:
// sin él, la propiedad "el texto va a la pantalla y NO a los chorros capturables" sólo se
// podría medir en una máquina con terminal, o sea, no se podría medir. Es un parámetro de
// función y NO una bandera de CLI: ningún camino de usuario puede redirigir el valor.

import { openSync, writeSync, closeSync } from "node:fs";

/** La pantalla del capitán. Es la terminal de CONTROL, no el stdout del proceso. */
export const DESTINO = "/dev/tty";

/**
 * Escribe `texto` en la pantalla y en ningún otro lado.
 *
 * Devuelve `{ok:true}` o `{ok:false, motivo:"sin-terminal"}`. NUNCA escribe por stdout ni por
 * stderr, ni siquiera para reportar el fallo: el mensaje de error lo pone el llamador, y es
 * una categoría, no el valor.
 *
 * @param abrir  cómo se abre la pantalla. Sólo el test le pasa otra cosa (ver cabecera).
 */
export function escribirEnPantalla(texto, abrir = () => openSync(DESTINO, "w")) {
  let fd;
  try {
    fd = abrir();
  } catch {
    return { ok: false, motivo: "sin-terminal" };
  }
  try {
    writeSync(fd, `${texto}\n`);
  } finally {
    closeSync(fd);
  }
  return { ok: true };
}
