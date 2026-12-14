#!/usr/bin/env node
// cfo-junta — la junta semanal del CFO, hecha solo (SPEC-finanzas§asesor-A9, FC-Entry 080).
//   correr    run a meeting with the same launcher as «Tu CFO»; keep only the latest in data/asesor/
//   estado    la última junta guardada: fecha, si salió y sobres; nunca el texto
// Lo instala y quita el capitán con `sh ops/cfo-junta.sh`. Salida LEAK-SAFE: conteos y motivos en kebab.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { parseArgsCLI } from './lib/cli-args.mjs';
import { AVISO_JUNTA_LISTA, textoDeAvisoSeguro } from './lib/avisos.mjs';
import { RAIZ_DEL_ARBOL } from './lib/confinamiento.mjs';
import { DIR_BITACORA_DEFAULT } from './lib/asesor/bitacora-disco.mjs';
import { leerJunta } from './lib/asesor/junta-guardada.mjs';
import { correrJuntaSola } from './lib/asesor/junta-sola.mjs';
import { salirSiCerrado } from './lib/hogar-cerrado.mjs';
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const BANDERAS = new Set(['db', 'bitacora', 'hoy', 'notificar']);
const a = parseArgsCLI('cfo-junta', process.argv.slice(2), new Set(['notificar']), BANDERAS);
const [sub, ...sobra] = a._;
const uso = () => { console.error('cfo-junta: uso: correr | estado  [--db r] [--bitacora r] [--hoy AAAA-MM-DD] [--notificar]'); process.exit(2); };
if (a.hoy && !/^\d{4}-\d{2}-\d{2}$/.test(a.hoy)) uso();
if (sobra.length || (a.notificar && sub !== 'correr')) uso();
const bitacora = a.bitacora ?? DIR_BITACORA_DEFAULT;

const countText = n => n === null ? 'detalle de sobres no disponible' : `${n} sobre(s)`;

if (sub === 'correr') {
  if (a.db == null) salirSiCerrado('cfo-junta', { raiz: RAIZ_DEL_ARBOL, hoy: a.hoy });
  const db = a.db ?? rutaHogar('data/base_datos/ledger.sqlite', RAIZ_DEL_ARBOL);
  let r;
  try { r = await correrJuntaSola({ db, bitacora, hoy: a.hoy }); }
  catch (e) { console.error(`cfo-junta: RECHAZADO — [${e.code ?? 'junta-no-guardada'}] no guardé nada.`); process.exit(1); }
  const g = r.registro;
  console.log(`cfo-junta: ${r.ok ? 'junta lista' : `no salió [${r.motivo}]`}; ${countText(g.sobres)}${g.herramientas === null ? '' : `: ${g.herramientas.join(' ') || 'ninguna herramienta'}`}`);
  // Sólo el capitán instala el agente que pasa --notificar; las pruebas jamás disparan el efecto.
  if (a.notificar && r.ok) {
    try { execFileSync('osascript', ['-e', 'on run argv\ndisplay notification (item 1 of argv) with title "finco"\nend run', textoDeAvisoSeguro(AVISO_JUNTA_LISTA)], { stdio: 'ignore', timeout: 10000 }); } catch { /* el aviso no deshace la junta */ }
  }
  if (!r.ok) process.exit(1);
} else if (sub === 'estado') {
  const j = leerJunta(bitacora);
  if (!j.existe) console.log('cfo-junta: ninguna junta guardada');
  else if (!j.ok) { console.error(`cfo-junta: RECHAZADO — [${j.motivo}]`); process.exit(1); }
  else console.log(`cfo-junta: ${j.junta.fecha} ${j.junta.ok ? 'lista' : `no salió [${j.junta.motivo}]`}; ${countText(j.junta.sobres)}`);
} else uso();
