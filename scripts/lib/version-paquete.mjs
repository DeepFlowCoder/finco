// version-paquete — qué versión declara el Info.plist de finco.app: la INSTALADA que dice el
// registro (`data/version-instalada.json`, lo escribe `ops/version.sh`), no un «1.0» fijo.
// Lo llama `ops/instalar-icono.sh` con la carpeta `data/` del repo (`FC_DATOS` solo para el falsador).
// Es lectura pura: no abre el libro ni toca el registro.
import { pathToFileURL } from "node:url";
import { leerEstadoVersion } from "./instalar-version.mjs";

/** Sin registro, o con código sin etiqueta, el paquete dice 0.0.0: no inventa una versión. */
export const SIN_VERSION = "0.0.0";

/**
 * `corta` va en CFBundleShortVersionString («1.0.4», sin la v) y `compilacion` en CFBundleVersion
 * (el commit registrado, 7 caracteres, o «0» si no hay registro).
 */
export function versionDelPaquete(raizDatos) {
  const e = leerEstadoVersion(raizDatos);
  if (!e) return { corta: SIN_VERSION, compilacion: "0", etiqueta: null };
  const etiqueta = e.actual.version;
  return {
    corta: etiqueta ? etiqueta.slice(1) : SIN_VERSION,
    compilacion: e.actual.commit.slice(0, 7),
    etiqueta,
  };
}

// pathToFileURL: la ruta del repo puede llevar espacios, que `import.meta.url` escribe como %20.
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Salida: «corta compilacion», para que el instalador la lea sin `jq`. Un registro ilegible no
  // detiene la instalación: se declara SIN_VERSION y el aviso va por la salida de error.
  const raizDatos = process.argv[2];
  try {
    const v = versionDelPaquete(raizDatos);
    console.log(`${v.corta} ${v.compilacion}`);
  } catch {
    console.error("el registro de versión no se pudo leer: el paquete declara 0.0.0.");
    console.log(`${SIN_VERSION} 0`);
  }
}
