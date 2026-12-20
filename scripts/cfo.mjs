#!/usr/bin/env node
// cfo — el CFO de finco: hace SOLO dos actos reversibles y los anota (SPEC-finanzas§1-D2, FC-Entry 064).
//   correr             una pasada: carga lo que cuadra exacto y vuelve regla lo confirmado cinco veces
//   deshacer <número>  retira el estado o quita la regla que el CFO hizo (el número lo da «Tu semana»)
//   estado             lo hecho y su estado, sin cifras
// Lo instala y quita el capitán con `sh ops/cfo.sh`. Salida LEAK-SAFE: conteos y motivos en kebab.
import { execFileSync } from 'node:child_process';
import { parseArgsCLI } from './lib/cli-args.mjs';
import { AVISO_CFO_ACTUO, textoDeAvisoSeguro } from './lib/avisos.mjs';
import { salirSiCerrado } from './lib/hogar-cerrado.mjs';
import { RAIZ_DEL_ARBOL } from './lib/confinamiento.mjs';
import { correrCfo, deshacerCfo, leerCfoParaTablero } from './lib/cfo-disco.mjs';

const BANDERAS = new Set(['db', 'raiz', 'local', 'store', 'sesion', 'etiquetas', 'taxonomia', 'historial', 'hoy', 'notificar']);
const a = parseArgsCLI('cfo', process.argv.slice(2), new Set(['notificar']), BANDERAS);
const [sub, numero, ...sobra] = a._;
const uso = () => { console.error('cfo: uso: correr | deshacer <número> | estado  [--db r] [--raiz r] [--local r] [--store r] [--sesion r] [--etiquetas r] [--taxonomia r] [--historial r] [--hoy AAAA-MM-DD] [--notificar]'); process.exit(2); };
if (a.hoy && !/^\d{4}-\d{2}-\d{2}$/.test(a.hoy)) uso();
const { hoy, notificar, ...rutas } = Object.fromEntries(Object.entries(a).filter(([k]) => k !== '_'));
const lista = (m) => Object.entries(m).map(([k, n]) => `${k}=${n}`).join(' ') || 'ninguno';

if (notificar && sub !== 'correr') uso();
if (sub === 'correr' && numero === undefined) {
  // With an explicit --db the caller named its own ledger: the household is not in play.
  if (rutas.db == null) salirSiCerrado('cfo', { raiz: rutas.raiz ?? RAIZ_DEL_ARBOL, hoy });
  const r = correrCfo({ ...rutas, hoy });
  if (!r.ok) { console.error(`cfo: RECHAZADO — [${r.motivo}] no hice nada.`); process.exit(1); }
  console.log(`cfo: cargué ${r.cargas.hechas} estado(s); esperan al capitán: ${lista(r.cargas.esperan)}${r.cargas.error ? ` [${r.cargas.error}]` : ''}`);
  console.log(`cfo: volví regla ${r.reglas.hechas} categoría(s); esperan al capitán: ${lista(r.reglas.esperan)}${r.reglas.error ? ` [${r.reglas.error}]` : ''}`);
  // Sólo el capitán instala el agente que pasa --notificar; las pruebas jamás disparan el efecto.
  if (notificar && r.cargas.hechas + r.reglas.hechas > 0) {
    try { execFileSync('osascript', ['-e', 'on run argv\ndisplay notification (item 1 of argv) with title "finco"\nend run', textoDeAvisoSeguro(AVISO_CFO_ACTUO)], { stdio: 'ignore', timeout: 10000 }); } catch { /* el aviso no deshace lo hecho */ }
  }
} else if (sub === 'deshacer' && /^[1-9]\d{0,8}$/.test(numero ?? '') && !sobra.length) {
  const r = deshacerCfo(Number(numero), { ...rutas, hoy });
  if (!r.ok) { console.error(`cfo: RECHAZADO — [${r.motivo}] cero cambios.`); process.exit(1); }
  console.log(`cfo: deshecho el acto ${numero} (${r.acto}).`);
} else if (sub === 'estado' && numero === undefined) {
  const r = leerCfoParaTablero(rutas);
  if (!r.ok) { console.error(`cfo: RECHAZADO — [${r.motivo}]`); process.exit(1); }
  for (const x of r.actos) console.log(`${x.n}\t${x.acto}\t${x.estado}`);
  console.log(`cfo: ${r.actos.length} acto(s)`);
} else uso();
