// OCR mínimo por huella. El caché privado sólo conserva el veredicto, nunca palabras.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { extraerPaginas } from "./extraer-paginas.mjs";
import { agruparFilas } from "./pdf-estado.mjs";
import { observarEstado, cuentaDeContexto } from "./identificar-estado.mjs";
import { rutaDeArchivo } from "./clasificar-estado.mjs";
import { UMBRAL_DUDA } from "./ocr-tsv.mjs";

const VERSION = 1;

/** Sin espera ni OCR paralelo entre procesos: si otro identifica, se explica y queda en bandeja. */
function tomarTurno(lock) {
  try { mkdirSync(lock, { mode: 0o700 }); }
  catch (e) {
    if (e.code !== "EEXIST") return false;
    // Un proceso muerto no deja la identificación bloqueada para siempre.
    const recuperacion = `${lock}.recuperar`;
    try { mkdirSync(recuperacion, { mode: 0o700 }); } catch { return false; }
    try {
      const pid = Number(readFileSync(join(lock, "pid"), "utf8"));
      if (!Number.isSafeInteger(pid) || pid <= 0) return false;
      try { process.kill(pid, 0); return false; } catch (err) { if (err.code !== "ESRCH") return false; }
      rmSync(lock, { recursive: true });
      mkdirSync(lock, { mode: 0o700 });
    } catch { return false; }
    finally { rmSync(recuperacion, { recursive: true, force: true }); }
  }
  writeFileSync(join(lock, "pid"), String(process.pid), { mode: 0o600 });
  return true;
}

export function identificarPorOcr(file, bandeja, referenciasAmex, extraer = extraerPaginas) {
  const lock = join(tmpdir(), "fc-identificacion-ocr.lock");
  let sha;
  try {
    if (statSync(file).size > 25 * 1024 * 1024) return { error: "ocr-identificacion-grande" };
    sha = createHash("sha256").update(readFileSync(file)).digest("hex");
  } catch { return { error: "ocr-identificacion-fallo" }; }
  const cache = join(bandeja, ".identificacion");
  const ruta = join(cache, `${sha}.json`);
  const leer = () => {
    try {
      const d = JSON.parse(readFileSync(ruta, "utf8"));
      const o = d.observacion;
      if (d.version === VERSION && d.sha === sha && o?.clasificacion && o?.banco &&
          Array.isArray(o.meses) && o.meses.every((m) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(m)) &&
          (!o.clasificacion.ok || cuentaDeContexto(rutaDeArchivo(o.clasificacion)))) return d;
    } catch { /* ausente o inválido: se mide */ }
    return null;
  };
  const previo = leer();
  if (previo) return previo;
  try { if (!tomarTurno(lock)) return { error: "ocr-identificacion-ocupada" }; }
  catch { return { error: "ocr-identificacion-fallo" }; }
  let observacion;
  try {
    const repetido = leer();
    if (repetido) return repetido;
    let error = null;
    try {
      const paginas = extraer(file, { ocr: true, identificacion: true, dpi: 150, lectura: { psm: "6" } });
      // La página escalada sólo identifica: estas coordenadas nunca alimentan datos financieros.
      const texto = agruparFilas(paginas[0]?.palabras ?? []).map((fila) => fila.map((w) =>
        w.conf != null && w.conf >= UMBRAL_DUDA ? w.texto : "�").join(" ")).join("\n");
      observacion = observarEstado(texto, referenciasAmex);
    } catch (e) {
      error = e.codigo === "ocr-tiempo-agotado" ? e.codigo : "ocr-identificacion-fallo";
      observacion = observarEstado("");
    }
    const d = { version: VERSION, sha, observacion, error };
    mkdirSync(cache, { recursive: true, mode: 0o700 });
    writeFileSync(ruta, JSON.stringify(d), { mode: 0o600 });
    if (readFileSync(ruta, "utf8") !== JSON.stringify(d)) return { error: "ocr-identificacion-fallo", observacion };
    return d;
  } catch { return { error: "ocr-identificacion-fallo", observacion }; }
  finally { rmSync(lock, { recursive: true, force: true }); }
}
