// The iPhone app's icon: the one drawing of scripts/lib/icono-finanzas.mjs as a single opaque 1024 px PNG without an
// alpha channel (App Store Connect refuses one, ITMS-90717). No image is committed: the build writes it into the asset
// catalog (`node scripts/icono-ios.mjs`), and the catalog's Contents.json files name it.
import { LADO_FUENTE, codificarPNGOpaco } from "./icono-base.mjs";
import { dibujarIcono } from "./icono-finanzas.mjs";

export const ARCHIVO_ICONO = "icon-1024.png";

/** The full-bleed drawing (iOS rounds the corners itself), as a PNG with no alpha. */
export function pngDelIconoIos() {
  return codificarPNGOpaco(LADO_FUENTE, dibujarIcono(LADO_FUENTE, { sangrado: true }));
}
