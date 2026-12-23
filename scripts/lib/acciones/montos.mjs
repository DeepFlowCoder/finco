// «Ocultar montos»: where the mode of the Mac window is kept. A presence file in the installation's own `data/` (it is of
// `hogar-retenido.mjs`: it stays with this installation, so importing another household does not turn the amounts back on
// and exporting one does not turn them off on another Mac), 0600 in a 0700 folder. The view (`app-local/montos-ocultos.mjs`) never touches disk.
import { lstatSync, rmSync } from "node:fs";
import { escribirArchivoPrivado } from "../permisos-hogar.mjs";

const CONTENIDO_DEL_ARCHIVO = "montos ocultos\n";

/** What the marker is: «presente», «ausente» (the file is not there) or «ilegible» (the look itself failed). */
function estadoDelMarcador(ruta) {
  try { lstatSync(ruta); return "presente"; } catch (e) { return e?.code === "ENOENT" ? "ausente" : "ilegible"; }
}

/**
 * Whether this Mac's window hides amounts. Phone receivers do not consult this setting. Only «the file is not there»
 * reads as «amounts shown»; any other failure to look (permissions, a broken folder) keeps them hidden, because showing
 * amounts the person asked to hide is the worse error.
 */
export function montosOcultos(ctx) {
  const ruta = ctx?.rutas?.ocultarMontos;
  if (ctx?.via === "hogar" || typeof ruta !== "string") return false;
  return estadoDelMarcador(ruta) !== "ausente";
}

/**
 * Turns the mode on or off and says whether the change is saved: true only when the marker was read back as asked. False when this
 * window has no place to keep it, or when the marker could not be written, removed or even looked at (then the mode stays as it
 * was, hidden on doubt). Turning it on is idempotent: a marker already there (whatever it is, even a link) is left alone, never
 * removed before the new one exists. Turning it off removes whatever is at the path, a link included, without following it.
 */
export function fijarMontosOcultos(ctx, ocultar) {
  const ruta = ctx?.rutas?.ocultarMontos;
  if (ctx?.via === "hogar" || typeof ruta !== "string") return false;
  try {
    const antes = estadoDelMarcador(ruta);
    if (ocultar && antes === "presente") return true;
    if (antes === "ilegible") return false;
    if (ocultar) escribirArchivoPrivado(ruta, CONTENIDO_DEL_ARCHIVO); else rmSync(ruta, { force: true });
    return estadoDelMarcador(ruta) === (ocultar ? "presente" : "ausente");
  } catch { return false; }
}
