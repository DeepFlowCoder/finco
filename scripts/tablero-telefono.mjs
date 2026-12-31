#!/usr/bin/env node
// tablero-telefono — la parte en node de `ops/tablero.sh` (SPEC-tablero§14-J, PR 2). Lo que un guion de shell
// no puede decidir sin mentir —leer JSON, abrir la ventana, revocar sobre el archivo de sesiones con
// su huella— vive acá; el guion sólo orquesta procesos y `launchctl`.
//
// Uso (lo invoca `ops/tablero.sh`; a mano, sólo para mirar):
//   node scripts/tablero-telefono.mjs enrolar  --ventana <ruta> --sesiones <ruta>
//       abre la VENTANA de 2 min, imprime el código (D-I: en la terminal de la Mac) y espera a que
//       se use: «enrolado: <dispositivo>», o que se cierre (tres fallos), o que venza.
//   node scripts/tablero-telefono.mjs sesiones --sesiones <ruta> [--conteo]
//       `n · dispositivo · creada · última vez · vence · estado`, sin cifras (o sólo cuántas viven).
//   node scripts/tablero-telefono.mjs revocar <n|todo> --sesiones <ruta>
//       marca `revocada_en` (no se borra) y lo COMPRUEBA releyendo el archivo.
//   node scripts/tablero-telefono.mjs serve --puerto <p>      (stdin: `tailscale serve status --json`)
//   node scripts/tablero-telefono.mjs huella --puerto <p>     (same input: the port's entry, equal only for an identical one)
//       `publicado<TAB>local<TAB>funnel`: si|no|? · si|no|- · si|no|?
//   node scripts/tablero-telefono.mjs tailnet                 (stdin: `tailscale status --json`)
//       `NOMBRE<TAB>CUENTA`, o sale 1 sin imprimir nada (fail-closed).
//   node scripts/tablero-telefono.mjs plist --raiz <dir> --path <PATH> --registro <ruta>
//       el plist del LaunchAgent desde `ops/com.finanzas-control.tablero.plist.plantilla`.
//   node scripts/tablero-telefono.mjs fallos --registro <ruta> --visto <ruta>
//       cuántos intentos fallidos hubo desde la última mirada, por clase (y anota la mirada).
//
// LEAK-SAFE: nada de acá abre el ledger. Lo que se imprime son fechas, nombres de dispositivo,
// conteos y sí/no; el código de enrolamiento sale UNA vez, en la terminal del capitán.

import { existsSync, readFileSync, statSync, openSync, readSync, closeSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { horaLocal } from "./lib/fecha-local.mjs";
import { instalacionDe } from "./lib/instalaciones-hogar.mjs";
import { abrirVentana, listarSesiones, revocar, estadoDeSesion, VENTANA_SEGUNDOS } from "./lib/sesiones-telefono.mjs";
import { leerSesiones, leerVentana, escribirVentana, borrarVentana, actualizarSesiones } from "./lib/sesiones-disco.mjs";
import { sortearCodigo, codigoParaLeer } from "./lib/pagos-app.mjs";
import {
  datosDeTailnet, estadoDeServe, huellaDeServe, plistDeTablero, fallosEnRegistro, ENTORNO_DE_PRUEBA,
} from "./lib/tablero-siempre.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PLANTILLA = join(HERE, "..", "ops", "com.finanzas-control.tablero.plist.plantilla");
const NOMBRE = "tablero-telefono";
const BANDERAS = new Set(["ventana", "sesiones", "conteo", "puerto", "raiz", "path", "registro", "visto"]);
const BOOLEANAS = new Set(["conteo"]);

const args = parseArgsCLI(NOMBRE, process.argv.slice(2), BOOLEANAS, BANDERAS);
const [sub, ...resto] = args._;

function falta(bandera) {
  console.error(`${NOMBRE}: ${sub} necesita --${bandera}`);
  process.exit(2);
}
const exigir = (b) => (args[b] == null || String(args[b]).trim() === "" ? falta(b) : String(args[b]));

function leerEntrada() {
  try { return readFileSync(0, "utf8"); } catch { return ""; }
}
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
// El archivo guarda marcas UTC (con su `Z`, para ordenar y comparar); al capitán se le muestran en SU
// hora (recibo 0309): «01:34» de UTC son las 19:34 de la víspera en la Ciudad de México.
const dia = (iso) => horaLocal(iso);

async function enrolar() {
  const rutaVentana = exigir("ventana");
  const rutaSesiones = exigir("sesiones");
  // El archivo de sesiones tiene que ser legible ANTES de abrir nada: si no lo es, el receptor
  // contestaría 500 al enrolar y el código se gastaría para nada.
  const antes = leerSesiones(rutaSesiones).sesiones.length;
  const codigo = sortearCodigo();
  const ventana = abrirVentana({ codigo, ahora: new Date() });
  escribirVentana(rutaVentana, ventana);
  console.log("");
  console.log(`CÓDIGO DE ENROLAMIENTO:  ${codigoParaLeer(codigo)}`);
  console.log(`vale ${VENTANA_SEGUNDOS / 60} minutos y UNA vez. Tecléalo en el`);
  console.log("teléfono: enrola ESE dispositivo.");
  console.log("(tres códigos errados cierran la ventana)");
  console.log("");
  const vence = Date.parse(ventana.vence);
  while (Date.now() < vence + 1000) {
    await dormir(500);
    const v = leerVentana(rutaVentana);
    if (v !== null && v.hash_codigo === ventana.hash_codigo) continue;
    if (v !== null) {
      console.log("otra ventana reemplazó a ésta (¿un segundo `enrolar`?).");
      return 1;
    }
    const { sesiones } = leerSesiones(rutaSesiones);
    const nueva = sesiones.slice(antes).find((s) => Date.parse(s.creada) >= Date.parse(ventana.abierta));
    if (nueva) {
      console.log(`enrolado: ${nueva.nodo_nombre ?? nueva.nodo_id}`);
      console.log("mira sus sesiones con: sh ops/tablero.sh sesiones");
      return 0;
    }
    console.log("la ventana se CERRÓ: tres códigos errados.");
    console.log("ábrela otra vez: sh ops/tablero.sh enrolar");
    return 1;
  }
  // Vencida y sin usar: se borra (ya no abría nada, pero un archivo muerto confunde a `estado`).
  const v = leerVentana(rutaVentana);
  if (v !== null && v.hash_codigo === ventana.hash_codigo) borrarVentana(rutaVentana);
  console.log("la ventana VENCIÓ sin usarse.");
  return 1;
}

function sesiones() {
  const filas = listarSesiones(leerSesiones(exigir("sesiones")).sesiones, new Date());
  if (args.conteo === true) {
    console.log(String(filas.filter((f) => f.estado === "viva").length));
    return 0;
  }
  if (filas.length === 0) {
    console.log("no hay sesiones. Enrola el teléfono con: sh ops/tablero.sh enrolar");
    return 0;
  }
  console.log("n · dispositivo · creada · última vez · vence · estado");
  for (const f of filas) {
    console.log(`${f.n} · ${f.dispositivo} · ${dia(f.creada)} · ${dia(f.ultima_vez)} · ${dia(f.vence)} · ${f.estado}${f.revisar ? " · ⚠ pidió desde OTRA IP" : ""}`);
  }
  return 0;
}

function revocarCli() {
  const ruta = exigir("sesiones");
  const cual = resto[0];
  if (cual == null || !(cual === "todo" || /^[1-9]\d*$/.test(cual))) {
    console.error(`${NOMBRE}: revocar <n|todo> (el número sale de: sh ops/tablero.sh sesiones)`);
    return 2;
  }
  const ahora = new Date();
  let id = "todo";
  if (cual !== "todo") {
    const fila = listarSesiones(leerSesiones(ruta).sesiones, ahora)[Number(cual) - 1];
    if (!fila) { console.error(`${NOMBRE}: no hay una sesión ${cual}`); return 2; }
    id = fila.id;
  }
  const r = actualizarSesiones(ruta, (lista) => {
    const x = revocar({ sesiones: lista, cual: id, motivo: "revocar", ahora });
    return { ...x, cambio: x.revocadas > 0 };
  });
  // COMPROBADO: se relee el archivo y se mira el estado, no lo que la escritura dijo.
  const despues = leerSesiones(ruta).sesiones;
  const vivas = despues.filter((s) => (id === "todo" || s.id === id) && estadoDeSesion(s, new Date()) === "viva");
  if (vivas.length > 0) { console.error(`${NOMBRE}: NO SE REVOCÓ: ${vivas.length} sesión(es) siguen vivas.`); return 1; }
  console.log(r.revocadas > 0 ? `revocada(s): ${r.revocadas}. La cookie deja de abrir en la petición siguiente.` : "nada que revocar (ya estaba revocada o caducada).");
  return 0;
}

function serve() {
  const puerto = exigir("puerto");
  const e = estadoDeServe(leerEntrada(), puerto);
  console.log([e.publicado, e.local === null ? "-" : e.local ? "si" : "no", e.funnel].join("\t"));
  return 0;
}

function huella() {
  const h = huellaDeServe(leerEntrada(), exigir("puerto"));
  if (h === null) return 1;
  process.stdout.write(h);
  return 0;
}

function tailnet() {
  const d = datosDeTailnet(leerEntrada());
  if (!d.ok) return 1;
  process.stdout.write(`${d.nombre}\t${d.cuenta}`);
  return 0;
}

function plist() {
  const raiz = resolve(exigir("raiz"));
  const registro = resolve(raiz, exigir("registro"));
  const entorno = Object.fromEntries(ENTORNO_DE_PRUEBA.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  process.stdout.write(plistDeTablero({ plantilla: readFileSync(PLANTILLA, "utf8"), raiz, path: exigir("path"), registro, entorno, etiqueta: instalacionDe(raiz).etiquetas.tablero }));
  return 0;
}

function fallos() {
  const registro = exigir("registro");
  const visto = exigir("visto");
  if (!existsSync(registro)) { console.log("0\t0\t0"); return 0; }
  const largo = statSync(registro).size;
  let desde = 0;
  try { desde = Number(readFileSync(visto, "utf8").trim()) || 0; } catch { /* nunca se miró */ }
  if (desde > largo) desde = 0;   // el registro se recortó: se cuenta desde el principio
  const fd = openSync(registro, "r");
  const buf = Buffer.alloc(largo - desde);
  try { readSync(fd, buf, 0, buf.length, desde); } finally { closeSync(fd); }
  const c = fallosEnRegistro(buf.toString("utf8"));
  mkdirSync(dirname(visto), { recursive: true, mode: 0o700 });
  writeFileSync(visto, `${largo}\n`, { mode: 0o600 });
  console.log(`${c.codigo}\t${c.forastero}\t${c.dispositivo}`);
  return 0;
}

const SUBCOMANDOS = { enrolar, sesiones, revocar: revocarCli, serve, huella, tailnet, plist, fallos };
if (!Object.hasOwn(SUBCOMANDOS, sub ?? "")) {
  console.error(`uso: node scripts/tablero-telefono.mjs <${Object.keys(SUBCOMANDOS).join("|")}> …`);
  process.exit(2);
}
try {
  process.exitCode = await SUBCOMANDOS[sub]();
} catch (e) {
  // Un archivo de sesiones ilegible (permisos abiertos, un enlace, fuera de contrato) se NOMBRA y
  // no se toca: reescribirlo borraría sus revocaciones.
  console.error(`${NOMBRE}: RECHAZADO — [${e?.motivo ?? e?.code ?? "fallo"}] ${e?.message ?? e}`);
  process.exitCode = 1;
}
