// tanda: rapida
// El agente de launchd del CFO (FIC-91, §1-D2): lo instala y quita el capitán; no corre nada al instalar.
// launchctl y plutil son de descarte y el HOME también: el LaunchAgents real jamás se toca, y el
// mismo guion que corre el capitán es el que se prueba.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, readFileSync, existsSync, rmSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { lectorDePlistDeUtileria, paqueteDeUtileria } from '../../tests/herramientas/launchctl-de-utileria.mjs';

const RAIZ = fileURLToPath(new URL('../../', import.meta.url));

/** Un HOME y un PATH de descarte; `launchctl` anota cada llamada y «cargado» = existe el archivo de estado. */
function entorno() {
  const t = realpathSync(mkdtempSync(join(tmpdir(), 'cfo-agente-')));
  const home = join(t, 'home'), bin = join(t, 'bin'), estado = join(t, 'estado'), llamadas = join(t, 'llamadas.log');
  mkdirSync(join(home, 'Library/LaunchAgents'), { recursive: true });
  mkdirSync(bin); mkdirSync(estado);
  const paquete = paqueteDeUtileria(t);
  writeFileSync(join(bin, 'launchctl'), `#!/bin/sh
echo "$*" >> "${llamadas}"
case "$1" in
  print) [ -f "${estado}/\${2##*/}" ] || exit 113; tr '<>' '\n\n' < "${estado}/\${2##*/}" ;;
  bootstrap) cp "$3" "${estado}/$(basename "$3" .plist)" ;;
  bootout) rm -f "${estado}/\${2##*/}" ;;
  *) exit 1 ;;
esac
`);
  writeFileSync(join(bin, 'plutil'), '#!/bin/sh\nexit 0\n');
  for (const b of ['launchctl', 'plutil']) chmodSync(join(bin, b), 0o755);
  const sh = (...a) => spawnSync('sh', [join(RAIZ, 'ops/cfo.sh'), ...a], { encoding: 'utf8', env: { ...process.env, HOME: home, PATH: `${paquete}:${bin}:${process.env.PATH}`, FINCO_PLUTIL: lectorDePlistDeUtileria(t) } });
  return { t, sh, plist: join(home, 'Library/LaunchAgents/com.finanzas-control.cfo.plist'), llamadas: () => (existsSync(llamadas) ? readFileSync(llamadas, 'utf8') : '') };
}

test('plantilla: diaria, corre «correr --notificar», sin corrida al instalar ni KeepAlive', () => {
  const t = readFileSync(join(RAIZ, 'ops/com.finanzas-control.cfo.plist.plantilla'), 'utf8');
  assert.match(t, /StartCalendarInterval/);
  assert.match(t, /<key>RunAtLoad<\/key>\s*<false\/>/);
  assert.match(t, /scripts\/cfo\.mjs<\/string><string>correr<\/string><string>--notificar<\/string>/);
  assert.doesNotMatch(t, /KeepAlive|ledger|estado_cuenta/);
});

test('instalar escribe el plist, lo carga en launchd, se niega a instalar dos veces y quitar lo descarga y borra', () => {
  const e = entorno();
  try {
    const a = e.sh('instalar');
    assert.equal(a.status, 0, a.stderr);
    const texto = readFileSync(e.plist, 'utf8');
    assert.ok(texto.includes(`${RAIZ.replace(/\/$/, '')}/scripts/cfo.mjs`), 'el plist apunta a la raíz del código');
    assert.doesNotMatch(texto, /@@/);
    assert.match(e.llamadas(), new RegExp(`bootstrap gui/\\d+ ${e.plist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), 'launchd recibió el plist');
    assert.equal(e.sh('instalar').status, 1, 'una segunda instalación se niega');
    assert.match(e.sh('estado').stdout, /plantilla instalada[\s\S]*launchd: cargado/);
    assert.equal(e.sh('quitar').status, 0);
    assert.match(e.llamadas(), /bootout gui\/\d+\/com\.finanzas-control\.cfo/);
    assert.equal(existsSync(e.plist), false);
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});

test('no existe un comando que corra el acto al instalar: «correr» y argumentos de más se rechazan', () => {
  const e = entorno();
  try {
    assert.equal(e.sh('correr').status, 2);
    assert.equal(e.sh('instalar', 'ahora').status, 2);
    assert.equal(existsSync(e.plist), false);
    assert.equal(e.llamadas(), '');
  } finally { rmSync(e.t, { recursive: true, force: true }); }
});
