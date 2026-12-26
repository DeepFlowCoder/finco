import { join } from 'node:path';
import { permisoDeLibro } from '../confinamiento.mjs';
import { retainedPath } from '../volumen-estado.mjs';
import { escribirPrivado, leerBytesPrivados } from '../sesiones-disco.mjs';

export const CFO_MODELS = Object.freeze(['default', 'sonnet', 'opus', 'haiku']);

function preferenceFile(directory) {
  const location = permisoDeLibro(retainedPath(directory));
  if (!location.ok) throw new Error('model-directory-unavailable');
  return join(location.resuelta, 'cfo-model');
}

export function readCfoModel(directory) {
  try {
    const bytes = leerBytesPrivados(preferenceFile(directory));
    if (bytes === null) return 'default';
    const model = bytes.toString('utf8').trim();
    return CFO_MODELS.includes(model) ? model : null;
  } catch { return null; }
}

export function saveCfoModel(directory, model) {
  if (!CFO_MODELS.includes(model)) return false;
  escribirPrivado(preferenceFile(directory), `${model}\n`);
  return true;
}
