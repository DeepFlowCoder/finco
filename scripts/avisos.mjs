#!/usr/bin/env node
// Sólo el capitán ejecuta --notificar. Pruebas: generador puro y plantilla, jamás el efecto.
import { execFileSync } from 'node:child_process';
import { parseArgsCLI } from './lib/cli-args.mjs';
import { leerModeloPagos } from './lib/pagos-disco.mjs';
import { hoyLocal } from './lib/fecha-local.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { textosDeAviso, textoDeAvisoSeguro, esLunes } from './lib/avisos.mjs';
import { semana } from './lib/acciones/semana.mjs';
import { abiertos } from './lib/asuntos-cfo.mjs';
import { RUTA_LOCAL } from './lib/categorizacion-local.mjs';
import { RUTA_ETIQUETAS, RUTA_RECURRENTES } from './lib/recurrentes-disco.mjs';
import { salirSiCerrado } from './lib/hogar-cerrado.mjs';
import { rutaHogar } from "./lib/hogar-unidad.mjs";
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const BANDERAS = new Set(['db', 'dias', 'hoy', 'notificar']);
const a = parseArgsCLI('avisos', process.argv.slice(2), new Set(['notificar']), BANDERAS);
const dias = a.dias == null ? 3 : Number(a.dias);
if (a._.length || !Number.isInteger(dias) || dias < 1 || dias > 14 || (a.hoy && !/^\d{4}-\d{2}-\d{2}$/.test(a.hoy))) {
  console.error('avisos: uso: [--dias 1..14] [--db ruta] [--hoy AAAA-MM-DD] [--notificar]');
  process.exit(2);
}
// Closed household: say so, leave the marker and end; the catch below must not turn it into «0 avisos».
if (a.db == null) salirSiCerrado('avisos', { raiz: RAIZ, hoy: a.hoy });
let modelo = null;
try {
  const r = leerModeloPagos({ dbPath: a.db ?? rutaHogar('data/base_datos/ledger.sqlite'), hoy: a.hoy ?? hoyLocal(), ventanaDias: 14, quien: 'avisos' });
  if (r.ok) modelo = r.modelo;
} catch { /* Ningún error del libro puede llegar a la notificación ni al log. */ }
const hoy = a.hoy ?? hoyLocal();
// Sólo el lunes se mira el tablero del CFO; si no se pudo leer, no hay aviso (jamás uno inventado).
let cfo = false;
if (esLunes(hoy)) {
  try {
    const est = semana.ver({ db: a.db ?? rutaHogar('data/base_datos/ledger.sqlite'), taxonomia: join(RAIZ, 'taxonomy.json'), local: rutaHogar(RUTA_LOCAL), store: rutaHogar('data/reclasificaciones.json'),
      etiquetas: rutaHogar(RUTA_ETIQUETAS), recurrentes: rutaHogar(RUTA_RECURRENTES), raiz: RAIZ }, { hoy, raiz: RAIZ });
    cfo = est.ok && abiertos(est.asuntos).length > 0;
  } catch { /* Ningún error del libro puede llegar a la notificación ni al log. */ }
}
const textos = textosDeAviso(modelo, { dias, cfo });
if (a.notificar) {
  for (const texto of textos) {
    // Argumento, jamás interpolación en AppleScript; segunda compuerta en el punto de salida.
    execFileSync('osascript', ['-e', 'on run argv\ndisplay notification (item 1 of argv) with title "finco"\nend run', textoDeAvisoSeguro(texto)], { stdio: 'ignore', timeout: 10000 });
  }
}
console.log(`avisos: ${textos.length} aviso(s)${a.notificar ? ' enviados' : ' previstos; sin notificar'}`);
