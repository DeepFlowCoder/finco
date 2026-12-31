import { join } from 'node:path';
import { permisoDeLibro } from '../confinamiento.mjs';
import { retainedPath } from '../volumen-estado.mjs';
import { escribirPrivado, leerBytesPrivados } from '../sesiones-disco.mjs';

export const CFO_MODELS = Object.freeze(['default', 'sonnet', 'opus', 'haiku']);
/** What the CFO runs on until the person saves a choice in «Tu CFO» on the Mac (FC-Entry 116); a saved choice always wins. */
const INITIAL_CFO_MODEL = 'opus';
/** The model's name as the person reads it in the conversation. `default` is whatever their Claude Code uses. */
export const CFO_MODEL_NAMES = Object.freeze({ default: 'el de tu Claude Code', sonnet: 'Sonnet', opus: 'Opus', haiku: 'Haiku' });

function preferenceFile(directory) {
  const location = permisoDeLibro(retainedPath(directory));
  if (!location.ok) throw new Error('model-directory-unavailable');
  return join(location.resuelta, 'cfo-model');
}

export function readCfoModel(directory) {
  try {
    const bytes = leerBytesPrivados(preferenceFile(directory));
    if (bytes === null) return INITIAL_CFO_MODEL;
    const model = bytes.toString('utf8').trim();
    return CFO_MODELS.includes(model) ? model : null;
  } catch { return null; }
}

export function saveCfoModel(directory, model) {
  if (!CFO_MODELS.includes(model)) return false;
  escribirPrivado(preferenceFile(directory), `${model}\n`);
  return true;
}
