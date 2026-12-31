// stubs-tablero — los DESCARTES con que se prueba la puerta permanente (SPEC-tablero§14-J, PR 2):
// un `tailscale`, un `launchctl` y un `caffeinate` falsos, primero en el PATH, y un ledger
// SINTÉTICO con un centinela. Lo usan `scripts/lib/ops-tablero.test.mjs` y
// `tests/herramientas/falsar-tablero-siempre.sh`: UNA definición de los descartes, no dos.
//
// NINGUNO toca nada real:
//   · `tailscale` anota cada invocación en `<dir>/tailscale.log`, finge la tailnet con un nombre y
//     una cuenta SINTÉTICOS, lleva la «publicación» en `<dir>/publicado` (y el destino en
//     `<dir>/destino`), y contesta `whois` con un nodo por IP. Sus perillas son ARCHIVOS en
//     `<dir>/perillas/` (no variables de entorno): el envoltorio lo lanza «launchd», que no hereda
//     el entorno de la prueba, y una perilla en una variable no llegaría.
//   · `launchctl` simula `bootstrap`/`bootout`/`print`/`kickstart` sobre `<dir>/launchd/`: lee el
//     plist que `instalar` generó y lanza su `ProgramArguments` con SU `EnvironmentVariables` (y
//     nada del entorno de la prueba salvo HOME/USER/TMPDIR, como launchd), con la salida al
//     `StandardOutPath`. Jamás llama al launchctl real ni escribe en ~/Library.
//   · `caffeinate` anota sus argumentos y sale: no toma ningún candado de energía.
//
// Uso desde sh:  node tests/herramientas/stubs-tablero.mjs <dir>          → imprime la carpeta bin
//                node tests/herramientas/stubs-tablero.mjs <dir> sembrar <ruta-del-ledger>

import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { hoyLocal } from "../../scripts/lib/fecha-local.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const RAIZ = resolve(HERE, "..", "..");
export const NOMBRE_SINT = "maquina-sint.tail0000.ts.net";
export const CUENTA_SINT = "capitan@ejemplo.invalid";
/** El saldo CENTINELA de la tarjeta sintética, tal como lo dibuja la página con montos. */
export const CENTINELA = "98,765.43";
/** Lo que tarda `whois` con la perilla `whois-lento`: más que el tope de 3 s que rebasó con la Mac cargada. */
export const WHOIS_LENTO_S = 4;

const comillas = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

/**
 * Escribe los tres descartes en `<dir>/bin` y devuelve sus rutas.
 * @returns {{bin:string, log:string, pub:string, destino:string, perillas:string, launchd:string, caff:string}}
 */
export function crearStubs(dir) {
  const bin = join(dir, "bin");
  const perillas = join(dir, "perillas");
  const launchd = join(dir, "launchd");
  for (const d of [bin, perillas, launchd]) mkdirSync(d, { recursive: true });
  const r = {
    bin, perillas, launchd,
    log: join(dir, "tailscale.log"),
    pub: join(dir, "publicado"),
    destino: join(dir, "destino"),
    caff: join(dir, "caffeinate.log"),
    launchctlLog: join(dir, "launchctl.log"),
  };
  const P = (n) => comillas(join(perillas, n));

  writeFileSync(join(bin, "tailscale"), `#!/bin/sh
# tailscale DE DESCARTE (stubs-tablero.mjs). Jamás el real.
echo "$*" >> ${comillas(r.log)}
case "$1" in
  status)
    [ -f ${P("status-falla")} ] && exit 1
    estado=Running; [ -f ${P("status-parado")} ] && estado=Stopped
    printf '{"BackendState":"%s","Self":{"DNSName":"${NOMBRE_SINT}.","UserID":7},"User":{"7":{"LoginName":"${CUENTA_SINT}"}}}' "$estado"
    ;;
  whois)
    [ -f ${P("whois-falla")} ] && exit 1
    [ -f ${P("whois-lento")} ] && sleep ${WHOIS_LENTO_S}
    ip="$3"
    id="nodo-$(printf '%s' "$ip" | tr '.:' '--')"
    printf '{"Node":{"ID":7,"StableID":"%s","Name":"telefono-%s.tail0000.ts.net.","ComputedName":"telefono-%s"},"UserProfile":{"LoginName":"${CUENTA_SINT}"}}' "$id" "$id" "$id"
    ;;
  serve|funnel)
    modo="$1"; shift
    case "$*" in
      "status --json")
        [ -f ${P("serve-status-falla")} ] && exit 1
        if [ -f ${comillas(r.pub)} ]; then
          p="$(cat ${comillas(r.pub)})"; d="$(cat ${comillas(r.destino)} 2>/dev/null)"
          f=""; [ -f ${P("funnel")} ] && f=',"AllowFunnel":{"${NOMBRE_SINT}:443":true}'
          printf '{"TCP":{"%s":{"HTTP":true}},"Web":{"${NOMBRE_SINT}:%s":{"Handlers":{"/":{"Proxy":"%s"}}}}%s}' "$p" "$p" "$d" "$f"
        else
          f=""; [ -f ${P("funnel")} ] && f='"AllowFunnel":{"${NOMBRE_SINT}:443":true}'
          printf '{%s}' "$f"
        fi
        ;;
      *" off") [ -f ${P("off-falla")} ] && exit 1; rm -f ${comillas(r.pub)} ${comillas(r.destino)} ;;
      --http=*)
        # Foreground session (no --bg): the access lasts as long as this process and only this process closes it, as with the real
        # Tailscale; a rule that another session put in its place (a different owner) is not removed by this one's end.
        printf '%s\\n' "$@" | sed -n 's/^--http=//p' > ${comillas(r.pub)}
        for a in "$@"; do d="$a"; done
        printf '%s' "$d" > ${comillas(r.destino)}
        printf '%s' "$$" > ${comillas(r.pub + ".dueno")}
        trap '[ "$(cat ${comillas(r.pub + ".dueno")} 2>/dev/null)" = "$$" ] && rm -f ${comillas(r.pub)} ${comillas(r.destino)} ${comillas(r.pub + ".dueno")}; exit 0' TERM INT HUP
        while :; do sleep 0.1; done
        ;;
      --bg*)
        printf '%s\\n' "$@" | sed -n 's/^--http=//p' > ${comillas(r.pub)}
        for a in "$@"; do d="$a"; done
        printf '%s' "$d" > ${comillas(r.destino)}
        [ "$modo" = funnel ] && : > ${P("funnel")}
        ;;
    esac
    ;;
esac
exit 0
`);

  writeFileSync(join(bin, "caffeinate"), `#!/bin/sh
# caffeinate DE DESCARTE: anota y sale, sin tomar ningún candado de energía.
echo "$*" >> ${comillas(r.caff)}
exit 0
`);

  writeFileSync(join(bin, "launchctl"), `#!/usr/bin/env node
// launchctl DE DESCARTE (stubs-tablero.mjs). Jamás el real, jamás ~/Library.
const fs = require("node:fs"), path = require("node:path"), { spawn } = require("node:child_process");
const ESTADO = ${JSON.stringify(launchd)};
fs.appendFileSync(${JSON.stringify(r.launchctlLog)}, process.argv.slice(2).join(" ") + "\\n");
const [sub, ...a] = process.argv.slice(2);
const etiquetaDe = (s) => String(s || "").split("/").pop();
const archivo = (e, x) => path.join(ESTADO, e + "." + x);
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
function plist(ruta) {
  const t = fs.readFileSync(ruta, "utf8");
  const bloque = (k) => (new RegExp("<key>" + k + "</key>\\\\s*<(array|dict)>([\\\\s\\\\S]*?)</\\\\1>").exec(t) || [])[2] || "";
  const cadena = (k) => (new RegExp("<key>" + k + "</key>\\\\s*<string>([^<]*)</string>").exec(t) || [])[1];
  const des = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  const args = [...bloque("ProgramArguments").matchAll(/<string>([^<]*)<\\/string>/g)].map((m) => des(m[1]));
  const env = {};
  for (const m of bloque("EnvironmentVariables").matchAll(/<key>([^<]+)<\\/key><string>([^<]*)<\\/string>/g)) env[m[1]] = des(m[2]);
  return { etiqueta: cadena("Label"), args, env, cwd: des(cadena("WorkingDirectory") || "/"), salida: des(cadena("StandardOutPath") || "/dev/null") };
}
function lanzar(p) {
  const fd = fs.openSync(p.salida, "a");
  const base = {}; for (const k of ["HOME", "USER", "TMPDIR", "LOGNAME"]) if (process.env[k]) base[k] = process.env[k];
  // La costura de candados SÍ cruza al "launchd" de descarte: modela que servicio y terminal
  // comparten UNA raíz (en producción los dos caen al default real; recibo 0404).
  if (process.env.FC_CANDADOS_RAIZ) base.FC_CANDADOS_RAIZ = process.env.FC_CANDADOS_RAIZ;
  // So do the test's Tailscale places (instalador/tailscale.sh): with the package's bin first on the service's PATH,
  // a service without them would run the Tailscale installed on this computer, the real one.
  if (process.env.FC_TAILSCALE_CANDIDATES) base.FC_TAILSCALE_CANDIDATES = process.env.FC_TAILSCALE_CANDIDATES;
  const h = spawn(p.args[0], p.args.slice(1), { cwd: p.cwd, env: { ...base, ...p.env }, detached: true, stdio: ["ignore", fd, fd] });
  h.unref();
  fs.writeFileSync(archivo(p.etiqueta, "pid"), String(h.pid));
}
function detener(e) {
  let pid = 0; try { pid = Number(fs.readFileSync(archivo(e, "pid"), "utf8")); } catch {}
  if (pid && vivo(pid)) {
    process.kill(pid, "SIGTERM");
    const hasta = Date.now() + 10000;
    while (vivo(pid) && Date.now() < hasta) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    if (vivo(pid)) process.kill(pid, "SIGKILL");
  }
  fs.rmSync(archivo(e, "pid"), { force: true });
}
if (sub === "print") process.exit(fs.existsSync(archivo(etiquetaDe(a[0]), "plist")) ? 0 : 113);
if (sub === "bootstrap") {
  const p = plist(a[1]);
  if (fs.existsSync(archivo(p.etiqueta, "plist"))) { console.error("Bootstrap failed: 5: Input/output error"); process.exit(5); }
  fs.copyFileSync(a[1], archivo(p.etiqueta, "plist"));
  lanzar(p);
  process.exit(0);
}
if (sub === "bootout") {
  const e = etiquetaDe(a[0]);
  if (!fs.existsSync(archivo(e, "plist"))) { console.error("Boot-out failed: 3: No such process"); process.exit(3); }
  detener(e);
  fs.rmSync(archivo(e, "plist"), { force: true });
  process.exit(0);
}
if (sub === "kickstart") {
  const e = etiquetaDe(a[a.length - 1]);
  if (!fs.existsSync(archivo(e, "plist"))) process.exit(113);
  if (a.includes("-k")) detener(e);
  lanzar(plist(archivo(e, "plist")));
  process.exit(0);
}
console.error("launchctl de descarte: subcomando no simulado: " + sub);
process.exit(64);
`);
  for (const n of ["tailscale", "caffeinate", "launchctl"]) chmodSync(join(bin, n), 0o755);
  return r;
}

/** Prende o apaga una perilla del `tailscale` de descarte. */
export function perilla(stubs, nombre, prendida = true) {
  const f = join(stubs.perillas, nombre);
  if (prendida) writeFileSync(f, "");
  else rmSync(f, { force: true });
}

/**
 * Un ledger SINTÉTICO con UNA tarjeta cuyo saldo es el CENTINELA, verificada y vigente (la misma
 * siembra que la puerta por minutos: `ops-pagos.test.mjs`).
 */
export async function sembrarLedger(ruta) {
  const { openLedger, migrate } = await import(pathToFileURL(join(RAIZ, "scripts", "lib", "ledger.mjs")).href);
  const db = openLedger(ruta);
  migrate(db, join(RAIZ, "db", "migrations"));
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES ('Uno','s1')").run();
  db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES ('Azul',1,9876543,90000000,'45.5',19,10,'bbva','s1')").run();
  const hoy = hoyLocal();
  const m = db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES ('tarjeta','Azul',?,?,?)");
  for (const c of ["saldo", "tasa", "corte", "pago"]) m.run(c, "estado-de-cuenta", hoy);
  db.close();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, sub, ruta] = process.argv.slice(2);
  if (!dir) { console.error("uso: node tests/herramientas/stubs-tablero.mjs <dir> [sembrar <ledger>]"); process.exit(2); }
  if (sub === "sembrar") await sembrarLedger(ruta);
  else process.stdout.write(crearStubs(dir).bin);
}
