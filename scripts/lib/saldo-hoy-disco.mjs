// El registro de hechos de portal comparte la escritura privada y el catálogo V2.
import { basename, dirname, join } from 'node:path';
import { leerJsonPrivado } from './acciones/json-privado.mjs';
import { validarRegistroSaldos, registroSaldosVacio } from './saldo-hoy.mjs';
export const rutaDeSaldos = (rutas) => rutas.saldosHoy ?? join(dirname(rutas.db), basename(dirname(rutas.db)) === 'base_datos' ? '..' : '.', 'saldos-hoy.json');
export function leerSaldos(ruta) {
  try {
    const l = leerJsonPrivado(ruta);
    if (!l.existe) return { ok: true, registro: registroSaldosVacio(), sha: null };
    return l.ok && validarRegistroSaldos(l.valor) ? { ok: true, registro: l.valor, sha: l.sha } : { ok: false, motivo: 'saldo-ilegible' };
  } catch { return { ok: false, motivo: 'saldo-ilegible' }; }
}
