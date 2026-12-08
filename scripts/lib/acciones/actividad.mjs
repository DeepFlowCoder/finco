// SPEC-finanzas§revision-semanal-RS5. CSV sólo en RAM y stdin; acuse sólo de conteos.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { correr } from '../verificar-receptor.mjs';
import { armarPlan, negativa } from './comun.mjs';
import { shaDeTexto, shaDeArchivo } from './json-privado.mjs';
const CLI = join(dirname(fileURLToPath(import.meta.url)), '../../actividad-provisional.mjs');
export const MAX_CSV_ACTIVIDAD = 1024 * 1024;
const argumentos = (entrada, seco) => [CLI, '--file', '-', '--db', entrada.db, '--hoy', entrada.hoy, '--allowlist', entrada.allowlist, '--json', ...(seco ? ['--dry-run'] : [])];
const huellas = (e) => ({ ledger: shaDeArchivo(e.db), allowlist: shaDeArchivo(e.allowlist) });
function acuse(r) {
  if (r?.motivo === 'tiempo-agotado') return negativa('tiempo-agotado');
  let a;
  try { a = JSON.parse(r.stdout); } catch { return negativa('actividad-rechazo'); }
  if (r.codigo !== 0 || a?.ok !== true) return negativa('actividad-rechazo', { causa: /^[a-z][a-z0-9-]*$/.test(a?.motivo ?? '') ? a.motivo : 'export-invalido' });
  if (!Number.isInteger(a.filas) || a.filas < 0 || !Number.isInteger(a.tarjetas) || a.tarjetas < 1) return negativa('acuse-ilegible');
  return { ok: true, filas: a.filas, tarjetas: a.tarjetas };
}
export function ver() { return { ok: true, max_bytes: MAX_CSV_ACTIVIDAD }; }
export async function simular(entrada, { csv } = {}, ejecutar = correr) {
  if (typeof csv !== 'string' || !csv.trim() || Buffer.byteLength(csv) > MAX_CSV_ACTIVIDAD) return negativa('export-invalido');
  if (!entrada?.db || !entrada?.hoy || !entrada?.allowlist) return negativa('peticion-incompleta');
  const h = huellas(entrada);
  const a = acuse(await ejecutar(argumentos(entrada, true), { entrada: csv, esperaMs: 120000 }));
  if (!a.ok) return a;
  const ahora = huellas(entrada);
  if (h.ledger !== ahora.ledger || h.allowlist !== ahora.allowlist) return negativa('simulacion-caducada');
  return armarPlan({ accion: 'actividad.cargar', firma: { entrada, csv: shaDeTexto(csv), ...h, acuse: a }, entrada, csv, huellas: h, acuse: a });
}
let enCurso = false;
export async function aplicar(plan, { token } = {}, ejecutar = correr) {
  if (!plan?.ok || plan.accion !== 'actividad.cargar') return negativa('plan-invalido');
  if (plan.token !== token) return negativa('simulacion-caducada');
  const h = huellas(plan.entrada);
  if (h.ledger !== plan.huellas.ledger || h.allowlist !== plan.huellas.allowlist) return negativa('simulacion-caducada');
  if (enCurso) return negativa('carga-en-curso');
  enCurso = true;
  try { return acuse(await ejecutar(argumentos(plan.entrada, false), { entrada: plan.csv, esperaMs: 120000 })); }
  finally { enCurso = false; }
}
export const actividad = Object.freeze({ ver, simular, aplicar });
