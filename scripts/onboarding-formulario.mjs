#!/usr/bin/env node
// onboarding-formulario — el RECEPTOR del repo: el formulario de ingreso (SPEC-PL§N1, enmendada
// 2026-09-05, el default), la app local (`--app`) y las puertas del teléfono (`--pagos`, `--tablero`).
//
// ═══ ESTE ES EL ÚNICO ARCHIVO DEL REPO QUE ESCUCHA ═══════════════════════════════════════
//
// Recibir un envío pide un proceso escuchando, y eso es red. El diseño entero está puesto
// para que ese proceso NO se quede vivo:
//
//   · escucha en 127.0.0.1 y NUNCA en 0.0.0.0 — a la tailnet se publica con
//     `tailscale serve`, que es reversible y no abre la máquina a la red local;
//   · DE UN SOLO USO: en cuanto un envío se guarda, deja de escuchar y el proceso termina.
//     Un formulario que recoge el sueldo de alguien no se queda oyendo toda la tarde;
//   · con RELOJ de INACTIVIDAD: se apaga solo tras `--espera` segundos SIN señales de vida
//     (1 h por default), y con un TECHO de 2 h desde el encendido que la actividad no corre;
//   · lo enciende y lo apaga el capitán, jamás un demonio. No hay plist, no hay launchd;
//   · dice a gritos cuándo está encendido y cuándo no, con su PID y su puerto, para que
//     apagarlo por PID del puerto sea trivial (`ops/formulario.sh` lo hace).
//
// POR QUÉ ESTÁ EXENTO DE LA AUDITORÍA (b) DE SPEC-privacy-onboarding§1b. La auditoría estática
// prohíbe `node:http` en `onboarding-*.mjs`, y con razón: el carril de onboarding no transmite.
// Este archivo se llama `onboarding-formulario.mjs` A PROPÓSITO —entra en el glob auditado, no
// se esconde de él— y aparece NOMBRADO en `RECEPTOR_EXENTO` (onboarding-privacy.mjs), que el
// harness IMPRIME. La regla que lo reemplaza es más fuerte que la exención: un test afirma que
// exactamente UN archivo del repo importa `node:http`, y que es éste. Renombrarlo, copiarlo o
// abrir un segundo listener pone el test en rojo.
//
// ESTE PROCESO RECIBE, NO TRANSMITE: no hay una sola llamada saliente acá. `node:http` entra
// por `createServer`, y nada más.
//
// NO ES UN CARRIL NUEVO. Lo que llega se traduce a invocaciones de
// `scripts/onboarding-mantenimiento.mjs` (`planDeEnvio`, puro) y se ejecuta por ahí: mismos
// guards, mismos vocabularios cerrados, misma verificación atada al valor, mismo store
// on-device gitignored. Acá no se escribe una fila a mano.
//
// LEAK-SAFE: lo que esta terminal imprime son entidades, etiquetas y NOMBRES de campo, más lo
// que el CLI de mantenimiento imprima (que ya es leak-safe por contrato). Ni un peso.
//
// EL BORRADOR (enmienda 2026-09-05 (3)). Un envío entero es lo que ENTRA al modelo, pero ya no
// es lo único que se guarda: cada POST deja lo tecleado en un borrador on-device, y `/borrador`
// existe para guardarlo SIN enviar. Lo que ella escribió sobrevive a que el receptor se apague,
// a un rechazo de los guards y a irse a preguntarle un dato a alguien más. Dónde vive, con qué
// permisos y cuándo se borra: ver la cabecera de `lib/formulario-nomina.mjs` §EL BORRADOR.
//
// ═══ LA SEGUNDA Y LA TERCERA, RETIRADAS (recibo 0319) ═══════════════════════════════════
//
// La página de huecos del verificador (`--verificar`, 2026-09-06) y «Los Huecos» en su puerto
// (`--huecos-app`, 2026-09-20) se fundieron en UNA superficie por decisión del capitán (D-8,
// 2026-10-08): la pantalla `/huecos` de la app local (`lib/acciones/huecos.mjs`). Las dos banderas
// se NIEGAN por nombre y dicen a dónde se fue.
//
// ═══ LA CUARTA SUPERFICIE: `--pagos` — puerta HISTÓRICA, sólo arneses (retirada) ══════════
//
// La pantalla de sesión del capitán, mirada desde SU teléfono por SU tailnet (SPEC-tablero§14-G,
// D1 = b′; recibo 0255). Mismo archivo, mismo `listen` en 127.0.0.1, mismo reloj, mismo apagado
// que se anuncia: una superficie de red sigue siendo UN archivo. Toda la puerta —portero con el
// nombre de la tailnet, identidad de Tailscale Serve, código de un solo uso, rutas— vive en
// `lib/pagos-app.mjs`, sin socket; acá sólo se lee el cuerpo, se escribe la respuesta y se corre
// el reloj. Lo que la distingue de las otras tres, todo más estricto:
//   · SÓLO LECTURA: el libro se abre `readOnly` (`leerModeloPagos`, el MISMO armado que
//     `scripts/pagos.mjs`); ninguna ruta escribe nada, ni en el ledger ni en disco.
//   · ANTES DEL CÓDIGO NO RINDE NADA, ni enmascarado. El código se imprime acá, en la terminal de
//     la Mac, y se teclea UNA vez; tres fallos apagan la puerta.
//   · EL RELOJ ES DEL MODO: 10 min sin señales de vida, techo de 60 (`ESPERA_PAGOS`/`TECHO_PAGOS`).
//     Una petición sin sesión no es señal de vida.
//   · LOS MONTOS sólo salen con `--montos`; sin eso la pantalla es la cara enmascarada aun con
//     el código bueno.
//   · NO publica nada por su cuenta y ya no tiene envoltorio que la publique: PR 3 de §14-J
//     retiró `ops/pagos.sh abrir`/`estado`/`cerrar` y el puerto 8097. El modo queda para probar la
//     interfaz compartida con `--tablero`, no como puerta operativa.
//
// ═══ LA QUINTA SUPERFICIE: `--app` — la APP LOCAL del capitán (SPEC-app-local, 2026-10-06) ═══
//
// La misma máquina una vez más (D1: un cuarto modo, no un cuarto servidor), y ésta ESCRIBE: las
// pantallas de las tareas que hoy se teclean (P1: categorizar). Toda su lógica vive en
// `lib/app-local/` (contrato, portero, despacho y vistas, sin red); acá sólo el socket, el reloj y el
// apagado. Lo que la distingue:
//   · EL PORTERO TIENE TRES PREGUNTAS (§6): `Host` fijado y `Origin` foráneo negado (los de «Los
//     Huecos», sin cambios) y la COOKIE DE SESIÓN sembrada por una URL de UN SOLO USO. La entrada
//     la acuña este proceso al escuchar y la deja en `--entrada <archivo>` (0600, dentro de un
//     directorio 0700 del capitán) para que `ops/app.sh` la lea, la borre y abra el navegador. JAMÁS
//     se imprime en esta terminal. `SIGUSR2` acuña otra (el segundo `abrir`). Sin cookie, 403 en
//     toda ruta —también la portada— y cero bytes del modelo.
//   · LOS MONTOS SE DIBUJAN (D2): la cookie hace lo que en «Los Huecos» hacían los dos permisos. No
//     hay `?montos=1` ni API JSON: sólo formularios HTML, y un POST que no es un formulario se niega.
//   · SÓLO 127.0.0.1 y SIN TAILNET: esta superficie no se publica, y esta terminal no lo sugiere.
//     La app local vive en el 8096, que ninguna superficie publica; el 8097 histórico ya no tiene
//     publicador y la puerta permanente reserva 8095.
//   · RELOJ PROPIO (D7): 60 min sin señales de vida, techo de 4 h desde el encendido.
//   · `--app --html` SE NIEGA: la página lleva los montos del capitán.
//
// ═══ LA SEXTA SUPERFICIE: `--tablero` — la PUERTA PERMANENTE del teléfono (SPEC-tablero§14-J) ═══
//
// La misma puerta que `--pagos` (portero, identidad de Serve, rutas: `lib/pagos-app.mjs`), con OTRO
// JUEZ de sesión: el permanente (`lib/sesiones-disco.mjs`, PR 1). Lo que cambia respecto de `--pagos`:
//   · SIN RELOJ DE PROCESO (§14-J-2 guard 7): no se apaga sola; la levanta `launchd` por medio de
//     `scripts/tablero-siempre.sh`, que también publica y despublica la regla de `tailscale serve`.
//     `--espera` se NIEGA: aceptarlo diría que hay un reloj que no existe.
//   · EL CÓDIGO ENROLA UN DISPOSITIVO: no se imprime acá. Lo abre la Mac (`sh ops/tablero.sh
//     enrolar`) en `--enrolar <archivo>` y la sesión vive en `--sesiones <archivo>` (sólo hashes,
//     0600). Cada petición relee los dos: revocar desde la Mac surte efecto en la siguiente.
//   · QUÉ APARATO PREGUNTA lo dice `tailscale whois --json <ip>` sobre `X-Forwarded-For`
//     (`ctx.quienEs`, `crearQuienEs` en `lib/tablero-siempre.mjs`): ésa es la ÚNICA invocación de
//     `tailscale` de este archivo, con la IP validada antes, y la prueba la resuelve con un
//     `tailscale` de descarte primero en el PATH.
//   · TRES FALLOS CIERRAN LA VENTANA, JAMÁS APAGAN: aunque un juez pidiera apagar, este modo no lo
//     hace. `/apagar` no existe; `/salir` revoca la sesión de ESE teléfono.
//   · LOS MONTOS son del MODO (D-C): visibles con sesión. `--montos` se NIEGA (no hay permiso de
//     proceso que dar).
//   · UN MODELO ILEGIBLE NO TUMBA EL SERVICIO: al arrancar se dice, y cada petición con sesión
//     contesta `modelo-ilegible` (una migración pendiente no es motivo para que launchd lo relance
//     en bucle). La terminal es `_audit/tablero.log`: cada línea lleva su hora, y ni una cifra.
//
// Uso:
//   node scripts/onboarding-formulario.mjs --etiqueta Luna [--puerto 8099] [--espera 3600]
//                                          [--prestaciones 4] [--tarjetas 3] [--gastos 6] [--eventos 3]
//                                          [--sin-participante] [--db <ruta>] [--store <ruta>]
//                                          [--borrador <ruta>] [--taxonomia <ruta>]
//   node scripts/onboarding-formulario.mjs --etiqueta Luna --comprobar   (cruza la etiqueta y sale)
//   node scripts/onboarding-formulario.mjs --etiqueta Luna --borrar-borrador  (lo borra y sale)
//   node scripts/onboarding-formulario.mjs --html <ruta>       (escribe la página, no escucha)
//   node scripts/onboarding-formulario.mjs --plantilla <ruta>  (regenera el papel, no escucha)
//   node scripts/onboarding-formulario.mjs --app --entrada <archivo> [--puerto 8096] [--espera 3600]
//                                          [--db <ruta>] [--local <ruta>] [--reclasificaciones <ruta>]
//                                          [--etiquetas <ruta>]
//                                          [--sesion <ruta>] [--aplicado <ruta>] [--taxonomia <ruta>]
//   (lo corre `sh ops/app.sh abrir`; a mano no hay forma de entrar sin leer el archivo de entrada)
//   node scripts/onboarding-formulario.mjs --tablero --tailnet-host <nombre> --tailnet-usuario <login>
//                                          [--puerto 8095] [--db <ruta>] [--raiz <dir>]
//                                          [--sesiones <ruta>] [--enrolar <ruta>]
//   (lo corre `scripts/tablero-siempre.sh`, que lo lanza `launchd`: `sh ops/tablero.sh instalar`)

import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { randomUUID, randomBytes } from "node:crypto";
import { apretarAlArrancar, MODO_CARPETA as MODO_DIR, MODO_ARCHIVO } from "./lib/permisos-hogar.mjs";
import { writeFileSync, readFileSync, existsSync, mkdirSync, chmodSync, rmSync, statSync, lstatSync, renameSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  paginaFormulario, paginaAcuse, paginaRechazo, paginaParcial, plantillaMarkdown, planDeEnvio,
  resumenDePlan, horaDeReloj, selloDeReloj, borradorDeCuerpo, valoresDeBorrador,
  bloquesQueExigeElBorrador, resumenDeBorrador, archivoDeBorrador, borradoresCaducados,
  SECCIONES, DIR_BORRADORES, BORRADOR_CADUCA_DIAS,
} from "./lib/formulario-nomina.mjs";
import { recordatorioDeGastos } from "./lib/recordatorio-gastos.mjs";
import { abrirLedgerLectura, leerCuentas, leerParticipantes } from "./lib/ledger.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { exigirDbStoreParejos } from "./lib/escritura-real.mjs";
// Los hijos que la app lanza (los `set-*`, `verificar marcar`, `señalar`) viven en este registro, y
// `apagar` los cancela; la raíz de los estados de cuenta es la de «Los Huecos» de la app.
import { cancelarEjecuciones, raizEstados } from "./lib/verificar-receptor.mjs";
import { REFERENTE_DE_PORTERO } from "./lib/pagina-local.mjs";
// LA CUARTA. La puerta entera vive allá, sin socket.
import {
  manejarPagos, crearPuerta, codigoParaLeer, RUTAS_PAGOS, ESPERA_PAGOS, TECHO_PAGOS, CSP_PAGOS,
} from "./lib/pagos-app.mjs";
import { leerTableroHogar } from "./lib/tablero-hogar-disco.mjs";
// «TU GASTO» AGREGADO para la permanente (D-GASTO 2026-11-11, respuesta 3; jamás comercios).
import { leerGastoTelefono } from "./lib/gasto-telefono-disco.mjs";
// LA SEXTA: el juez permanente (PR 1) y el resolvedor del nodo, con su ejecutor inyectado acá.
import { crearJuezPermanente } from "./lib/sesiones-disco.mjs";
import { crearQuienEs, PUERTO_TABLERO, RUTAS_TABLERO, TOPE_WHOIS_MS } from "./lib/tablero-siempre.mjs";
// LA QUINTA: la app local. El despacho, el portero (juez PURO) y la lectura de insumos viven allá.
import { manejar as manejarAppLocal } from "./lib/app-local/app.mjs";
import { juzgar as juzgarAppLocal, cabeceraDeSesion, MOTIVOS_DE_PORTERO, VIGENCIA_ENTRADA_MS, MAX_SESIONES } from "./lib/app-local/portero.mjs";
import { PUERTO_APP, RUTA_DE_ENTRADA, CSP_APP_LOCAL, RUTAS as RUTAS_APP, RUTAS_CSV_ACTIVIDAD } from "./lib/app-local/contrato.mjs";
import { TOPE_DEL_CUERPO as TOPE_RECEPCION_PDF } from "./lib/recepcion-pdf.mjs";
import { leerInsumos as leerInsumosAppLocal, destinoDeEntrada } from "./lib/app-local/insumos.mjs";
// «¿Quién eres?» en la Mac (recibo 0396): la lista de P1, un juez PURO y su pantalla.
import { juzgarQuienMac, eleccionesDeLaMac, quienDeLaMac, MOTIVOS_DE_QUIEN } from "./lib/app-local/quien-mac.mjs";
import { paginaQuienEres, caraEnLaMac } from "./lib/app-local/pantallas/quien.mjs";
import { leerPersonas } from "./lib/hogar-disco.mjs";
import { RUTA_LOCAL } from "./lib/categorizacion-local.mjs";
import { RUTA_APLICADO } from "./lib/categorizacion-aplicado.mjs";
import { RUTA_SESION } from "./lib/grupos-residuo.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { hogarCerrado, rutaHogar } from "./lib/hogar-unidad.mjs";
import { paginaCerrado, CABECERAS_CERRADO, servirCerrado } from "./lib/hogar-cerrado.mjs";
import { PUERTO_HOGAR } from "./lib/hogar-disco.mjs";
import { escribirBorrador } from "./lib/borrador-disco.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI_MANTENIMIENTO = join(HERE, "onboarding-mantenimiento.mjs");
const dbDefault = () => rutaHogar("data/base_datos/ledger.sqlite"), storeDefault = () => rutaHogar("data/onboarding/sesiones.jsonl");
// El borrador guarda dinero, así que nace con los permisos de un archivo de dinero: carpeta
// 0700 y archivo 0600. Se aplican con `chmod` DESPUÉS de crear porque el `mode` de `mkdir`/
// `writeFile` lo recorta el umask del capitán y sólo aplica al crear — un archivo reescrito
// conservaría los permisos que ya tenía.

const PUERTO_DEFAULT = 8099;   // fuera del bloque 8080-8086 que ya usan las landings
// EL RELOJ, corregido el 2026-09-05. Eran 900s (15 min) contados DESDE EL ENCENDIDO, y eso
// perdió el trabajo del capitán una vez: lo llenó, envió, y del otro lado ya no había nadie.
// Dos cosas estaban mal, y las dos se arreglan acá:
//   · el número — 15 minutos alcanzan para repetir un formulario que ya conocés, no para
//     llenarlo por primera vez en un teléfono, buscando el recibo de nómina a mitad;
//   · lo que medía — "desde que se encendió" es el reloj equivocado. Lo que importa es el
//     tiempo SIN SEÑALES DE VIDA: si la página se acaba de abrir, hay alguien del otro lado.
const ESPERA_DEFAULT = 3600;   // 1 h SIN actividad (cargar la página cuenta como actividad)
// El techo que la actividad NO puede correr. Sin él, "de un solo uso y con reloj" dejaría de
// ser cierto: una pestaña olvidada recargando mantendría vivo el receptor toda la tarde, que es
// exactamente lo que la enmienda de SPEC-PL§N1 prohíbe.
const TECHO_SEGUNDOS = 7200;   // 2 h desde el encendido, pase lo que pase
// La app local tiene el SUYO (D7, SPEC-app-local§6.8): ahí alguien teclea y lee papel, y una sesión
// de corrección con OCR pasa de las dos horas. Es del modo, no la constante global.
const TECHO_SEGUNDOS_APP_LOCAL = 14400; // 4 h
const CUERPO_MAX = 64 * 1024;  // un formulario de ~40 campos no llega ni a 4 KB; el resto se corta

// LISTA BLANCA de banderas (regla dura del repo, recibo 0099). Una bandera desconocida cae al
// default y sale con exit 0 y aspecto normal — el instrumento mintiendo en la dirección que
// tranquiliza. Acá sería peor: `--puertoo 9000` dejaría al capitán mirando un puerto que nadie
// sirve mientras el receptor escucha en otro.
const BANDERAS = new Set([
  "etiqueta", "puerto", "espera", "prestaciones", "tarjetas", "gastos", "eventos",
  "db", "store", "html", "plantilla", "taxonomia",
  "comprobar", "sin-participante", "borrador", "borrar-borrador",
  // Las dos superficies de huecos RETIRADAS (recibo 0319): se reconocen sólo para negarse por nombre.
  "verificar", "huecos-app",
  // La raíz de los estados de cuenta y los perfiles de `señalar`: los usa «Los Huecos» de la app.
  "estados", "perfiles",
  // El permiso de montos del proceso de la puerta histórica de pagos (sólo arneses).
  "montos",
  // La cuarta: la puerta de «Pagos y deuda». El nombre y la cuenta de la tailnet van JUNTOS o no
  // van; `--raiz` es la raíz de la cobertura (las pruebas no leen `data/`, como `pagos --raiz`).
  "pagos", "tailnet-host", "tailnet-usuario", "raiz",
  // La quinta: la app local. `--entrada` es dónde deja la URL de un solo uso; las otras tres son
  // los archivos del capitán que la categorización escribe (los mismos nombres que en los CLI).
  "app", "entrada", "local", "reclasificaciones", "sesion", "bitacora",
  // …y el registro de lo aplicado al libro (D9, recibo 0335), que escribe `categorizar --aplicado`.
  "aplicado",
  // …y el store de las ETIQUETAS (recibo 0346), el cuarto archivo que la categorización escribe.
  "etiquetas",
  // La sexta: la puerta permanente. `--sesiones` y `--enrolar` son los dos archivos del juez
  // (el de las sesiones y el de la ventana); el nombre y la cuenta de la tailnet, los de `--pagos`.
  "tablero", "sesiones", "enrolar", "hogar", "hogar-dir",
]);
// Banderas SIN valor. Sin esta lista se comerían el siguiente token como si fuera su valor y el
// argumento de atrás desaparecería en silencio (mismo criterio que `onboarding-mantenimiento`).
const BOOLEANAS = new Set(["comprobar", "sin-participante", "borrar-borrador", "verificar", "huecos-app", "montos", "pagos", "app", "tablero", "hogar"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { console.error(`onboarding-formulario: argumento no reconocido: ${a}`); process.exit(2); }
    const k = a.slice(2);
    if (!BANDERAS.has(k)) { console.error(`onboarding-formulario: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
    out[k] = BOOLEANAS.has(k) ? true : argv[++i];
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));

// P2: otro portero, mismo receptor y despacho. Salir aquí impide ejecutar
// prelecturas, borradores o relojes de las demás superficies.
// Closed household (its volume is not mounted): the phone doors and the app listen and answer only «cerrado», instead
// of refusing to start and being relaunched by their supervisor every few seconds.
if ((args.hogar === true || args.tablero === true || args.app === true)
  && hogarCerrado(resolve(args.raiz ?? join(HERE, "..")))) {
  const modo = args.hogar === true ? { puerto: PUERTO_HOGAR, pantalla: "finco" } : args.tablero === true ? { puerto: Number(args.puerto ?? PUERTO_TABLERO), pantalla: "finco" } : { puerto: Number(args.puerto ?? PUERTO_APP), pantalla: "Tu registro" };
  process.exit(await servirCerrado({ crearServidor: createServer, raiz: resolve(args.raiz ?? join(HERE, "..")), ...modo }));
}
if (args.hogar === true) {
  try {
    const { iniciarHogar } = await import("./lib/hogar-receptor.mjs");
    process.exit(await iniciarHogar({ args, crearServidor: createServer }));
  } catch (e) {
    console.error(`hogar: RECHAZADO [${e.motivo ?? "configuracion-invalida"}]`);
    process.exit(2);
  }
}
if (args["hogar-dir"] != null) {
  console.error("onboarding-formulario: --hogar-dir requiere --hogar");
  process.exit(2);
}

// --- Los dos modos que NO escuchan --------------------------------------------
// Existen para poder mirar y probar la página sin encender un receptor: la superficie de red
// es lo caro, y no hace falta pagarla para revisar el HTML ni para regenerar el papel.

// LA LISTA QUE IMPIDE OLVIDAR sale de `taxonomy.json` — las 25 categorías que el capitán
// construyó contra su gasto REAL— y no de un catálogo escrito acá. Si el archivo no se puede
// leer, la lista va VACÍA y se DICE: caer a una lista genérica de "gastos comunes" sería
// inventarle una vida, que es exactamente lo que el encargo prohibía. El archivo está
// trackeado y no lleva un solo monto (su propio `_nota` lo declara), así que leerlo acá no
// mueve la frontera de privacidad.
const TAXONOMIA_DEFAULT = join(HERE, "..", "taxonomy.json");
function leerRecordatorio() {
  const ruta = args.taxonomia || TAXONOMIA_DEFAULT;
  try {
    const r = recordatorioDeGastos(JSON.parse(readFileSync(ruta, "utf8")));
    if (!r.items.length) console.log(`  ⚠ el recordatorio va VACÍO: ${ruta} no declaró ninguna categoría sugerible.`);
    return r.items;
  } catch {
    console.log(`  ⚠ el recordatorio va VACÍO: no se pudo leer ${ruta}. El formulario funciona igual, pero sin la lista contra el olvido.`);
    return [];
  }
}

if (args.plantilla) {
  writeFileSync(args.plantilla, plantillaMarkdown({ recordatorio: leerRecordatorio() }));
  console.log(`onboarding-formulario: plantilla ESCRITA — ${args.plantilla} (sin datos, por contrato)`);
  process.exit(0);
}

// ── LA SEGUNDA Y LA TERCERA, RETIRADAS (recibo 0319, D-8 del capitán 2026-10-08) ─────────────
// La página de huecos del verificador (`--verificar`, la que `ops/formulario.sh huecos` publicaba en
// la tailnet) y «Los Huecos» en su puerto (`--huecos-app`) son hoy UNA superficie: la pantalla
// `/huecos` de la app local. Se NIEGAN por nombre, con la puerta nueva: una bandera que desapareciera
// del vocabulario contestaría «bandera desconocida», que no dice a dónde se fue.
if (args.verificar === true || args["huecos-app"] === true) {
  console.error("onboarding-formulario: RECHAZADO — [superficie-retirada] --verificar y --huecos-app se retiraron (recibo 0319): confirmar un dato es un paso de Tu registro en la app local.");
  console.error("  Ábrela con: sh ops/huecos.sh abrir");
  process.exit(2);
}
// ── LA CUARTA ────────────────────────────────────────────────────────────────────────────
const MODO_PAGOS = args.pagos === true;
// ── LA QUINTA: la app local (SPEC-app-local).
const MODO_APP_LOCAL = args.app === true;
// ── LA SEXTA: la puerta permanente (SPEC-tablero§14-J). Comparte con la cuarta la PUERTA (portero,
// identidad, rutas, sólo lectura): `MODO_PUERTA` nombra eso una vez; lo que es sólo de una de las
// dos (el reloj y el código en RAM de `--pagos`; el juez en disco de `--tablero`) se pregunta aparte.
const MODO_TABLERO = args.tablero === true;
const MODO_PUERTA = MODO_PAGOS || MODO_TABLERO;

const SIN_FORMULARIO = MODO_PUERTA || MODO_APP_LOCAL;

// LA APP LOCAL NO SE MEZCLA CON NINGUNA: escribe por otras puertas, con otro portero y otro reloj,
// y jamás sale de 127.0.0.1 (la puerta de pagos sí se publica en la tailnet).
if (MODO_APP_LOCAL && MODO_PUERTA) {
  console.error("onboarding-formulario: RECHAZADO — [dos-superficies] --app es una superficie aparte: no va con --pagos ni --tablero.");
  process.exit(2);
}
// `--app --html` SE NIEGA: la página lleva los montos del
// capitán (D2), y volcarla a un archivo es la fuga hecha por la herramienta (SPEC-app-local§6.10).
if (MODO_APP_LOCAL && args.html) {
  console.error("onboarding-formulario: RECHAZADO — [app-local-a-archivo] --app no se puede volcar con --html.");
  console.error("  Esa página LLEVA tus montos: vive en RAM y se arma por petición. Ábrela con: sh ops/app.sh abrir");
  process.exit(2);
}
// Sus banderas son SUYAS, como las de la tailnet son de --pagos: en otra superficie no significan
// nada, y aceptarlas en silencio dejaría creer que un `--entrada` hace algo donde no hace nada.
if (!MODO_APP_LOCAL && ["entrada", "local", "reclasificaciones", "sesion", "aplicado", "bitacora", "etiquetas"].some((b) => args[b] != null)) {
  console.error("onboarding-formulario: RECHAZADO — [bandera-de-app] --entrada, --local, --reclasificaciones, --sesion, --aplicado, --bitacora y --etiquetas son de --app.");
  process.exit(2);
}

// Y NO SE VUELCA desde acá: la página con cifras sólo se escribe por `scripts/pagos.mjs --html`, que
// la juzga con `permisoDeSalida` (D8). Este proceso la arma en RAM y en ningún disco.
if (MODO_PAGOS && args.html) {
  console.error("onboarding-formulario: RECHAZADO — [pagos-a-archivo] --pagos no escribe la página; el volcado opt-in es `node scripts/pagos.mjs --html <ruta>`.");
  process.exit(2);
}
// LA PUERTA PERMANENTE TAMPOCO SE MEZCLA (ni con la de minutos: son dos jueces del mismo canal y
// D-A dice que la permanente REEMPLAZA a la otra), ni se vuelca, ni acepta lo que no tiene: un
// reloj (`--espera`) o un permiso de montos del proceso (`--montos`, D-C: es del modo).
if (MODO_TABLERO && MODO_PAGOS) {
  console.error("onboarding-formulario: RECHAZADO — [dos-superficies] --tablero va solo: no con --pagos.");
  process.exit(2);
}
if (MODO_TABLERO && args.html) {
  console.error("onboarding-formulario: RECHAZADO — [tablero-a-archivo] --tablero no escribe la página: vive en RAM y se arma por petición.");
  process.exit(2);
}
if (MODO_TABLERO && (args.espera != null || args.montos === true)) {
  console.error("onboarding-formulario: RECHAZADO — [bandera-sin-sentido] --tablero no tiene reloj (--espera) ni permiso de montos del proceso (--montos): con sesión, se ven (D-C).");
  process.exit(2);
}
if (!MODO_TABLERO && (args.sesiones != null || args.enrolar != null)) {
  console.error("onboarding-formulario: RECHAZADO — [bandera-de-tablero] --sesiones y --enrolar son de --tablero.");
  process.exit(2);
}
// EL NOMBRE Y LA CUENTA DE LA TAILNET, JUNTOS O NINGUNO. Con uno solo la puerta quedaría a medias:
// un nombre sin cuenta negaría todo por la tailnet sin decir por qué, y una cuenta sin nombre no
// tiene a quién aplicarse. Sin los dos, la puerta contesta sólo a 127.0.0.1 (nadie la publicó).
const TAILNET_HOST = args["tailnet-host"] == null ? null : String(args["tailnet-host"]).trim().replace(/\.$/, "");
const TAILNET_USUARIO = args["tailnet-usuario"] == null ? null : String(args["tailnet-usuario"]).trim();
// `--raiz` es también de `--app` (recibo 0338): la raíz de la cobertura y de los estados que
// «Corregir un mes» resuelve por el plan (`cargar plan-item --raiz`); las pruebas no leen `data/`.
if (!MODO_PUERTA && (TAILNET_HOST !== null || TAILNET_USUARIO !== null || (args.raiz != null && !MODO_APP_LOCAL))) {
  console.error("onboarding-formulario: RECHAZADO — [bandera-de-pagos] --tailnet-host y --tailnet-usuario son de --pagos y --tablero; --raiz, de ésas y de --app.");
  process.exit(2);
}
if (MODO_PUERTA && ((TAILNET_HOST === null) !== (TAILNET_USUARIO === null))) {
  console.error("onboarding-formulario: RECHAZADO — [tailnet-a-medias] --tailnet-host y --tailnet-usuario van juntos.");
  process.exit(2);
}
if (MODO_PUERTA && TAILNET_HOST !== null && (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(TAILNET_HOST) || TAILNET_USUARIO === "")) {
  console.error("onboarding-formulario: RECHAZADO — [tailnet-mal-formada] el nombre tiene que ser un FQDN y la cuenta no puede ir vacía.");
  process.exit(2);
}
// La permanente EXISTE para la tailnet: sin nombre y cuenta nadie podría enrolar un teléfono (una
// petición local no enrola, §14-J-3), y un servicio que no puede servir a nadie se dice ACÁ.
if (MODO_TABLERO && TAILNET_HOST === null) {
  console.error("onboarding-formulario: RECHAZADO — [tablero-sin-tailnet] --tablero pide --tailnet-host y --tailnet-usuario (los pasa scripts/tablero-siempre.sh).");
  process.exit(2);
}

const etiqueta = args.etiqueta;
if (!SIN_FORMULARIO && (!etiqueta || String(etiqueta).trim() === "")) {
  console.error("onboarding-formulario: falta --etiqueta <id> (la etiqueta del ingreso: 'pareja', 'titular'…).");
  console.error("  La fija el capitán al encender, no quien llena el formulario: así ella nunca teclea un id del modelo.");
  process.exit(2);
}

const dbPath = args.db || dbDefault(), storePath = args.store || storeDefault();
// Las banderas de conteo y sus defaults salen de las SECCIONES, no de una lista escrita a mano
// acá: una sección repetible nueva trae su bandera sola, y el default que se imprime en el
// error es SIEMPRE el que el render va a usar. Dos números escritos aparte se separan un día.
const bloques = {};
for (const s of SECCIONES.filter((x) => x.repetible)) {
  if (args[s.parametro] == null) continue;
  const n = Number(args[s.parametro]);
  if (!Number.isInteger(n) || n < 1 || n > 9) {
    console.error(`onboarding-formulario: --${s.parametro} acepta un entero de 1 a 9 (default ${s.bloques}).`);
    process.exit(2);
  }
  bloques[s.parametro] = n;
}

// --- El borrador on-device -----------------------------------------------------
// Lo único de este archivo que escribe valores a disco. Todo lo demás pasa por el CLI de
// mantenimiento. Ni una de estas funciones IMPRIME un valor: sólo nombres de control y conteos.

/**
 * La ruta del borrador. Por default se deriva de la etiqueta con el saneo de
 * `archivoDeBorrador` (que RECHAZA lo que no produce un nombre seguro, en vez de caer a un
 * default que mezclaría dos personas en un archivo). `--borrador <ruta>` existe para poder
 * falsarlo contra `/tmp` sin tocar `data/`.
 */
function rutaDeBorrador() {
  if (args.borrador) return args.borrador;
  try {
    return rutaHogar(join(DIR_BORRADORES, archivoDeBorrador(etiqueta)));
  } catch {
    console.error(`onboarding-formulario: la etiqueta '${etiqueta}' no produce un nombre de archivo seguro para el borrador.`);
    console.error("  usa una etiqueta con letras, números, guión o guión bajo (o pasa --borrador <ruta>).");
    process.exit(2);
  }
}
// `null` en la página de huecos: ahí NO hay borrador, y la ausencia es la decisión (ver la
// cabecera). Todo lo que lo toca comprueba primero, para que no exista un camino en el que un
// `null` se convierta en una ruta plausible.
let BORRADOR = SIN_FORMULARIO ? null : rutaDeBorrador(); // resolved again by each operation: the household may have moved
const refrescarBorrador = () => (BORRADOR = SIN_FORMULARIO ? null : rutaDeBorrador());

/** Borra el borrador si existe, y lo DICE. Devuelve si había algo que borrar. */
function borrarBorrador(motivo) {
  if (!refrescarBorrador() || !existsSync(BORRADOR)) return false;
  rmSync(BORRADOR, { force: true });
  console.log(`  ▁ borrador BORRADO — ${motivo} · ${BORRADOR}`);
  return true;
}

/**
 * Lee el borrador de disco, si lo hay. Tres formas de devolver `null`, las tres DICHAS:
 *   · caducado (más de `BORRADOR_CADUCA_DIAS` días) ⇒ se BORRA acá mismo. La regla de borrado
 *     no puede depender sólo de que alguien vuelva a abrir el formulario, pero cuando alguien
 *     lo abre es el primer momento en que se puede cumplir;
 *   · de OTRA etiqueta ⇒ no se carga (el saneo del nombre puede colapsar dos etiquetas en un
 *     archivo, y el sueldo de una persona no puede aparecer en el formulario de otra);
 *   · ilegible ⇒ tampoco se carga, y se dice. Un JSON roto no se repara adivinando.
 */
function leerBorrador() {
  if (!refrescarBorrador() || !existsSync(BORRADOR)) return null;
  let edadMs;
  try {
    const st = statSync(BORRADOR);
    edadMs = Date.now() - st.mtimeMs;
    const { caducados } = borradoresCaducados([{ archivo: BORRADOR, modificado_en: st.mtimeMs }], Date.now());
    if (caducados.length) {
      borrarBorrador(`caducó — más de ${BORRADOR_CADUCA_DIAS} días sin tocarse`);
      return null;
    }
  } catch {
    return null;
  }
  let crudo;
  try {
    crudo = JSON.parse(readFileSync(BORRADOR, "utf8"));
  } catch {
    console.log(`  ⚠ borrador ILEGIBLE (JSON roto) — no se carga y no se borra: ${BORRADOR}`);
    return null;
  }
  if (crudo?.etiqueta !== etiqueta) {
    console.log(`  ⚠ borrador de OTRA etiqueta ('${crudo?.etiqueta ?? "(ninguna)"}') — no se carga. Es de otra persona, o el nombre de archivo colapsó dos etiquetas.`);
    return null;
  }
  const { valores, descartados } = valoresDeBorrador(crudo.valores);
  if (descartados.length) console.log(`  ⚠ borrador con ${descartados.length} campo(s) DESCARTADOS por forma: [${descartados.join(", ")}]`);
  if (!Object.keys(valores).length) return null;
  return { valores, guardadoEn: crudo.guardado_en ?? null, edadMs };
}

/**
 * Guarda lo tecleado SIN tocar el modelo. Se llama en los DOS POST: en `/borrador` porque es lo
 * que se pidió, y en `/enviar` ANTES de armar el plan porque un envío que los guards rechazan
 * no puede costarle el formulario entero.
 */
function guardarBorrador(cuerpo) {
  const b = borradorDeCuerpo(cuerpo, bloques);
  if (b.fuera.length) console.log(`  ⚠ ${b.fuera.length} control(es) fuera de los bloques dibujados, NO guardados: [${b.fuera.join(", ")}]`);
  if (b.descartados.length) console.log(`  ⚠ ${b.descartados.length} control(es) descartados por forma: [${b.descartados.join(", ")}]`);
  // UN ENVÍO VACÍO NO BORRA. Guardar un formulario en blanco es lo que pasa al tocar el botón
  // sin querer, y borrar lo que ya había por eso sería la cuarta forma de borrado — accidental,
  // y la única que nadie pidió. El borrado tiene TRES momentos, y todos son deliberados.
  if (!b.campos.length) { console.log("  ◇ el envío llegó vacío: no hay nada que guardar (lo que ya había sigue en pie)"); return b; }
  escribirBorrador(refrescarBorrador(), `${JSON.stringify({ etiqueta, guardado_en: new Date().toISOString(), valores: b.valores }, null, 2)}\n`, { modoDir: MODO_DIR, modoArchivo: MODO_ARCHIVO });
  return b;
}

/**
 * Las etiquetas de las cuentas que EXISTEN. `validarPrestacion` es fail-closed contra ellas, así
 * que ofrecerlas como lista evita un callejón sin salida en su teléfono. Son ETIQUETAS —la misma
 * frontera de `ops/perfil.sh ver`—, ni un peso. Sin base todavía, la lista va vacía y el campo
 * queda sin opciones, que es la respuesta honesta.
 */
function etiquetasDeCuentas() {
  if (!existsSync(dbPath)) return [];
  try {
    return leerCuentas(abrirLedgerLectura(dbPath)).map((c) => c.etiqueta);
  } catch {
    return []; // base sin migrar todavía: no hay cuentas que ofrecer, y no es un error
  }
}

/**
 * LA ETIQUETA SE CAZA ANTES DE ABRIR NADA. Enmienda 2026-09-05, y costó una sesión entera.
 *
 * `tarjeta.titular` y `prestamo.titular` NO se guardan como texto: `persistirModelo` los
 * resuelve contra las etiquetas de `participante`, y lo que no encuentra cae a
 * `participante_id = NULL` ("mancomunada/desconocido"). El CLI reporta `campos=[…,titular,…]`
 * igual, así que una etiqueta que no corresponde a un participante deja las tarjetas de ella
 * SIN dueño, con salida de aspecto normal.
 *
 * Esto YA se avisaba — pero el aviso salía DESPUÉS del banner de encendido, se lo llevaba el
 * scroll, y nadie lo leyó hasta que el formulario ya estaba lleno y enviado con la etiqueta
 * equivocada. **Un aviso que llega cuando el error ya no se puede corregir no es un aviso: es
 * un registro.** Ahora es un RECHAZO, y ocurre antes de escuchar, antes de publicar en la
 * tailnet y antes de que el teléfono cambie de manos — que es el único momento en que
 * corregirlo cuesta teclear otra palabra.
 *
 * La salida está NOMBRADA (`--sin-participante`), no cerrada: un ingreso cuyo titular no es
 * participante del modelo es legítimo (alguien sin tarjetas propias que atribuir). Lo que no
 * puede pasar es que sea el DEFAULT silencioso.
 *
 * @returns {{ok:boolean, motivo:string|null, participantes:string[]}} — leak-safe: nombres del
 *   modelo, que es la misma frontera de `ops/perfil.sh ver`.
 */
function comprobarEtiqueta() {
  if (!existsSync(dbPath)) return { ok: true, motivo: "sin-base", participantes: [] };
  let nombres = [];
  try {
    nombres = leerParticipantes(abrirLedgerLectura(dbPath)).map((p) => p.nombre);
  } catch {
    return { ok: true, motivo: "base-sin-migrar", participantes: [] }; // no hay nada que cruzar
  }
  if (!nombres.length) return { ok: true, motivo: "modelo-sin-participantes", participantes: [] };
  if (nombres.includes(etiqueta)) return { ok: true, motivo: null, participantes: nombres };
  return { ok: false, motivo: "etiqueta-no-es-participante", participantes: nombres };
}

/** Imprime el veredicto y, si es rechazo, ABORTA (salvo `--sin-participante`). */
function exigirEtiquetaValida() {
  const r = comprobarEtiqueta();
  if (r.ok && r.motivo == null) {
    console.log(`onboarding-formulario: etiqueta OK — '${etiqueta}' es participante del modelo.`);
    return r;
  }
  if (r.ok) {
    console.log(`onboarding-formulario: etiqueta '${etiqueta}' sin cruzar — ${r.motivo} (no hay contra qué compararla todavía).`);
    return r;
  }
  const linea = (s) => (args["sin-participante"] ? console.log(s) : console.error(s));
  linea("");
  linea(`  ✗ ETIQUETA RECHAZADA — '${etiqueta}' no es un participante del modelo.`);
  linea(`      participantes que existen: ${r.participantes.join(", ")}`);
  linea("      el INGRESO entraría bien (se llavea por su propia etiqueta), pero las TARJETAS");
  linea("      quedarían SIN dueño: `titular` se resuelve contra participante y lo que no");
  linea("      coincide cae a NULL, sin ruido.");
  linea("");
  if (args["sin-participante"]) {
    console.log("      --sin-participante: sigues bajo tu propio riesgo, y queda dicho acá arriba.");
    return r;
  }
  console.error(`      arreglo: vuelve a abrirlo con una de esas etiquetas, p.ej.`);
  console.error(`        ops/formulario.sh abrir ${r.participantes[0]}`);
  console.error("      si de verdad quieres un ingreso que NO es de ningún participante:");
  console.error("        agrega --sin-participante (y sus tarjetas quedarán sin dueño).");
  process.exit(2);
}

// --- El tercer modo que NO escucha: comprobar la etiqueta y nada más ------------
// Existe para que `ops/formulario.sh` pueda cazar la etiqueta equivocada ANTES de publicar en
// la tailnet e imprimir "ABRÍ ESTO EN SU TELÉFONO". Un solo juez (esta función), usado dos
// veces; el guion de ops no reimplementa el cruce.
if (args.comprobar) {
  exigirEtiquetaValida();
  process.exit(0);
}

// --- El cuarto modo que NO escucha: olvidar el borrador -------------------------
// La tercera de las tres formas de borrado (las otras dos —el envío completo y la caducidad—
// ocurren solas). Es lo que `ops/formulario.sh borrar` invoca: el saneo del nombre de archivo
// vive acá, así que el guion de ops no lo reimplementa.
if (args["borrar-borrador"]) {
  if (!borrarBorrador("a mano")) console.log(`onboarding-formulario: no había borrador que borrar — ${BORRADOR}`);
  process.exit(0);
}

// EL BORRADOR SE LEE ANTES DE DIBUJAR NADA. `--html` queda fuera a propósito: esa salida es
// para MIRAR la página, y una copia del sueldo de alguien escrita a un archivo que el capitán
// puede compartir no es lo que ese modo promete. La página, ahí, nace vacía.
let borradorVivo = args.html || SIN_FORMULARIO ? null : leerBorrador();
if (borradorVivo) {
  // Los bloques repetibles se ENSANCHAN a lo que el borrador exige. Si ella llenó seis
  // prestaciones y hoy se abre con el default de cuatro, dos bloques suyos no tendrían dónde
  // dibujarse y desaparecerían callados — el defecto de `bloquesDeSeccion`, atravesando el disco.
  const exige = bloquesQueExigeElBorrador(borradorVivo.valores);
  for (const [k, n] of Object.entries(exige)) {
    if (n > (bloques[k] ?? 0)) { bloques[k] = n; console.log(`  ◇ bloques de '${k}' ensanchados a ${n}: es lo que el borrador exige para caber entero.`); }
  }
  const sello = borradorVivo.guardadoEn ? selloDeReloj(borradorVivo.guardadoEn) : "(sin fecha)";
  const dias = Math.max(0, BORRADOR_CADUCA_DIAS - Math.floor(borradorVivo.edadMs / 86400000));
  console.log(`  ◇ BORRADOR recuperado — ${resumenDeBorrador(Object.keys(borradorVivo.valores))}`);
  console.log(`      guardado el ${sello} · ${BORRADOR} · se borra solo en ${dias} día(s) si nadie lo toca`);
}

const RECORDATORIO = leerRecordatorio();

const html = (limite = null) => paginaFormulario({
  etiqueta, cuentas: etiquetasDeCuentas(), limite, recordatorio: RECORDATORIO, ...bloques,
  valores: borradorVivo?.valores ?? {},
  borrador: borradorVivo ? { tipo: "recuperado", sello: selloDeReloj(borradorVivo.guardadoEn ?? Date.now()) } : null,
});

if (args.html) {
  writeFileSync(args.html, html());
  console.log(`onboarding-formulario: página ESCRITA — ${args.html} (no se abrió ningún puerto, y sin borrador: nace vacía)`);
  process.exit(0);
}

// D3 (a) — los modos que ESCRIBEN por `set-*` (el formulario de nómina y la app local: la ficha de
// «Tu registro», recibo 0312, y «Los Huecos», recibo 0319) re-proyectan con
// `--db`/`--store`, así que el par viaja junto (recibo 0277). Las dos puertas (`--pagos`,
// `--tablero`) son sólo lectura: a ésas no se les pide un `--store` que no usan.
if (!MODO_PUERTA) exigirDbStoreParejos(args, { quien: "onboarding-formulario" });

// --- El receptor ---------------------------------------------------------------

const puerto = Number(args.puerto ?? (MODO_APP_LOCAL ? PUERTO_APP : MODO_TABLERO ? PUERTO_TABLERO : PUERTO_DEFAULT));
// EL RELOJ ES DEL MODO (SPEC-tablero§14-G punto 7): la puerta de pagos tiene el suyo, más corto,
// declarado en `lib/pagos-app.mjs`. Ahí `--espera` sólo puede ACORTAR los 10 minutos, nunca
// estirarlos: el que necesita más tiempo vuelve a encenderla y teclea el código nuevo. La app local
// también tiene el suyo (D7): el techo de 4 h (`TECHO_SEGUNDOS_APP_LOCAL`).
const ESPERA_DEL_MODO = MODO_PAGOS ? ESPERA_PAGOS : ESPERA_DEFAULT;
const ESPERA_MAXIMA = MODO_PAGOS ? ESPERA_PAGOS : 7200;
const TECHO_DEL_MODO = MODO_PAGOS ? TECHO_PAGOS : MODO_APP_LOCAL ? TECHO_SEGUNDOS_APP_LOCAL : TECHO_SEGUNDOS;
const espera = Number(args.espera ?? ESPERA_DEL_MODO);
if (!Number.isInteger(puerto) || puerto < 1024 || puerto > 65535) {
  console.error("onboarding-formulario: --puerto acepta un entero de 1024 a 65535.");
  process.exit(2);
}
if (!Number.isInteger(espera) || espera < 30 || espera > ESPERA_MAXIMA) {
  console.error(`onboarding-formulario: --espera acepta segundos, de 30 a ${ESPERA_MAXIMA} (${MODO_PAGOS ? "10 min de inactividad es el máximo de la puerta de pagos" : "2 h es el techo a propósito"}).`);
  process.exit(2);
}

// EL MODELO, ANTES DE ABRIR EL PUERTO, por el mismo motivo que la etiqueta de abajo: un ledger
// sin el modelo del hogar no tiene huecos que cerrar, y descubrirlo en la primera petición
// dejaría al capitán mirando una página rota en vez de un error que todavía se puede arreglar.
/**
 * El modelo de pagos, armado por el MISMO `leerModeloPagos` que `scripts/pagos.mjs` (sólo lectura,
 * con la guarda de confinamiento): dos superficies, un modelo. Se llama en CADA petición con
 * sesión, porque entre dos miradas pudo entrar un estado de cuenta. Una excepción (un libro fuera
 * del árbol, una base ilegible) se vuelve un motivo: la puerta contesta 500 sin una cifra.
 * `nivel` es el `?nivel=` de «/» (PR 6, D2, recibo 0362): mirar otro nivel NO escribe; el armado
 * decide si lo conoce.
 */
function leerModeloDePagos(nivel = null) {
  try {
    // El MISMO modelo de siempre, más el Tablero del hogar armado encima en la MISMA apertura del
    // libro (`leerTableroHogar`): la puerta ES su versión compacta. Sin el asesor: el teléfono
    // no muestra «lo que espera de ti».
    return leerTableroHogar({
      dbPath, raiz: args.raiz || join(HERE, ".."), hoy: hoyLocal(), nivel,
      quien: MODO_TABLERO ? "onboarding-formulario --tablero" : "onboarding-formulario --pagos", asesor: false,
    });
  } catch (e) {
    return { ok: false, motivo: e?.codigo || "modelo-ilegible" };
  }
}

// La puerta de pagos lee SU modelo, en sólo lectura: `estadoDelModelo` es el de los huecos, y
// abrirle el libro con él no es lo que esta superficie promete.
if (MODO_PAGOS) {
  const r = leerModeloDePagos();
  if (!r.ok) {
    console.error(`onboarding-formulario: RECHAZADO — [${r.motivo}] el modelo de pagos no se puede dibujar.`);
    console.error(`  base: ${dbPath}`);
    process.exit(2);
  }
  console.log(`onboarding-formulario: modelo de pagos OK — ${r.modelo.fichas.length} ficha(s) · cumple el contrato v${r.modelo.version}.`);
}
// La permanente lo DICE y sigue (§14-J-4): con un modelo ilegible (una migración que todavía no
// aplicó un CLI escritor) cada petición con sesión contesta `modelo-ilegible`. Salir acá haría que
// launchd la relanzara en bucle sin que nadie viera por qué.
if (MODO_TABLERO) {
  const r = leerModeloDePagos();
  if (r.ok) console.log(`onboarding-formulario: modelo de pagos OK — ${r.modelo.fichas.length} ficha(s) · cumple el contrato v${r.modelo.version}.`);
  else console.error(`onboarding-formulario: ⚠ [${r.motivo}] el modelo de pagos no se puede dibujar: la puerta escucha y contesta modelo-ilegible con sesión.`);
}
// LA APP LOCAL, ANTES DE ABRIR EL PUERTO, por el mismo motivo: un archivo del capitán ilegible o
// un ledger sin movimientos se dicen ACÁ, donde todavía se pueden arreglar. Y la ENTRADA: el
// archivo donde se deja la URL de un solo uso tiene que vivir en un directorio 0700 del capitán
// (fail-closed: en uno ajeno o abierto, otro usuario la leería y entraría).
// La raíz de la cobertura y de los estados que la app resuelve por el plan (`cargar --raiz`).
const RAIZ_COBERTURA_APP = args.raiz || join(HERE, "..");
const ADELANTO_APP = MODO_APP_LOCAL ? (await import("./lib/version-adelanto.mjs")).medirAdelanto({ codigo: join(HERE, ".."), datos: RAIZ_COBERTURA_APP }) : null; // una vez, aquí: el receptor no corre git
const RUTAS_APP_LOCAL = MODO_APP_LOCAL ? {
  db: dbPath,
  local: rutaHogar(args.local || RUTA_LOCAL),
  store: args.reclasificaciones || rutaHogar("data/reclasificaciones.json"),
  // Las ETIQUETAS (recibo 0346): beneficiario y atribución manuales, ortogonales a la categoría.
  etiquetas: args.etiquetas || rutaHogar("data/etiquetas.json"),
  // Las DECISIONES sobre lo que se cobra solo (`SPEC-app-local§suscripciones`, PR 6), hermano de las
  // etiquetas: va en las rutas para que el candado de la escritura lo cubra.
  recurrentes: rutaHogar(join("data", "recurrentes.json"), RAIZ_COBERTURA_APP),
  sesion: rutaHogar(args.sesion || RUTA_SESION),
  taxonomia: args.taxonomia || TAXONOMIA_DEFAULT,
  // El registro de lo aplicado al libro (D9): lo escribe `categorizar --aplicado`, lo lee la portada.
  aplicado: rutaHogar(args.aplicado || RUTA_APLICADO),
  // El store de SESIONES del modelo: la ficha de «Tu registro» escribe por `set-*` con el par.
  sesiones: storePath,
  // «Los Huecos» (recibo 0319): dónde buscar el documento de un dato y la bolsa de reglas de `señalar`.
  estados: args.estados || raizEstados(),
  perfiles: args.perfiles || null,
  // P2 (recibo 0338): la caché de GEOMETRÍA de los recortes (sólo ref/página/tope/paso, sin texto ni
  // cifras), bajo la raíz de la cobertura: con `--raiz` de descarte, nada cae en el `data/` real.
  geometria: rutaHogar(join("data", "cache", "geometria-filas"), RAIZ_COBERTURA_APP),
  // I3 (recibo 0389): las revisiones en espera de «Corregir un mes» (lo tecleado contra el papel, 0600),
  // bajo la misma raíz: con `--raiz` de descarte, nada cae en el `data/` real.
  revisiones: rutaHogar(join("data", "revisiones-documento.json"), RAIZ_COBERTURA_APP), actividadAllowlist: rutaHogar("config/oraculo-cuentas.json", RAIZ_COBERTURA_APP),
} : null;
const ARCHIVO_ENTRADA = MODO_APP_LOCAL ? args.entrada : null;
if (MODO_APP_LOCAL) {
  const negar = (motivo, glosa) => {
    console.error(`onboarding-formulario: RECHAZADO — [${motivo}] ${glosa}`);
    process.exit(2);
  };
  if (!ARCHIVO_ENTRADA) negar("app-sin-entrada", "--app pide --entrada <archivo> (lo pasa `sh ops/app.sh abrir`): sin ella nadie podría entrar.");
  let dir;
  try { dir = statSync(dirname(ARCHIVO_ENTRADA)); } catch { negar("entrada-sin-directorio", "el directorio de --entrada no existe."); }
  if (!dir.isDirectory()) negar("entrada-sin-directorio", "el directorio de --entrada no es un directorio.");
  if (typeof process.getuid === "function" && dir.uid !== process.getuid()) negar("entrada-directorio-ajeno", "el directorio de --entrada no es tuyo.");
  if ((dir.mode & 0o077) !== 0) negar("entrada-directorio-abierto", "el directorio de --entrada tiene que ser 0700: otro usuario podría leer la entrada.");
  try {
    if (lstatSync(ARCHIVO_ENTRADA).isSymbolicLink()) negar("entrada-es-enlace", "--entrada es un enlace simbólico: no se escribe a través de uno.");
  } catch { /* no existe: es lo esperado */ }
  const li = leerInsumosAppLocal(RUTAS_APP_LOCAL, { hoy: hoyLocal() });
  if (!li.ok) negar(li.motivo, `no se pueden leer los insumos de la app${li.errores ? `: [${li.errores.join(", ")}]` : ""}.`);
  // Leak-safe: un CONTEO, ni una descripción ni un importe.
  console.log(`onboarding-formulario: app local OK — ${li.insumos.ledger.texto.length} movimiento(s) en el ledger · ${li.insumos.reglasLocales.length} regla(s) local(es).`);
}

// LA ETIQUETA, ANTES DE ABRIR EL PUERTO. Va acá y no en el callback de `listen` a propósito:
// después de escuchar, el error ya no se puede corregir sin volver a empezar. La página de
// huecos no tiene etiqueta: sus filas ya existen en el modelo y se llavean solas.
// (El guard del modelo va ARRIBA y no acá abajo para que esta llamada siga pegada al bloque
// del reloj: `formulario-nomina.test.mjs` ancla en esa vecindad para afirmar que el cruce
// ocurre antes de `listen()`, y separarlos volvería ciega esa afirmación.)
if (!SIN_FORMULARIO) exigirEtiquetaValida();

// --- El reloj -------------------------------------------------------------------
// Mide INACTIVIDAD, no tiempo desde el encendido, y tiene un techo que la actividad no corre.
const NACIDO = Date.now();
const TECHO = NACIDO + TECHO_DEL_MODO * 1000;
let visitada = false;      // ¿alguien llegó a abrir la página? — es lo que el capitán necesita saber
let reloj = null;

// LA PUERTA DE PAGOS: su estado (el código, sus fallos, el token de la sesión) vive en la RAM de
// este proceso y muere con él. El nombre de la tailnet entra por HTTP (`tailscale serve --http`),
// el esquema que se midió en vivo en el recibo 0255.
const PUERTA = MODO_PAGOS ? crearPuerta() : null;
const NOMBRES_TAILNET = TAILNET_HOST ? [{ esquema: "http", nombre: TAILNET_HOST, puerto }] : [];

// LA PUERTA PERMANENTE: su estado NO vive acá. El juez (PR 1) relee los dos archivos en cada
// petición, y el nodo lo resuelve `tailscale whois --json <ip>` — la ÚNICA invocación de tailscale
// de este archivo: argv fijo (`argumentosDeWhois`), IP validada antes (`ipDeTailnet`), sin shell,
// con tope de tiempo. Un `whois` que falla o tarda es `null`, y el juez sabe qué hacer con eso.
const JUEZ_TABLERO = MODO_TABLERO ? crearJuezPermanente({
  rutaSesiones: args.sesiones || RUTAS_TABLERO.sesiones,
  rutaVentana: args.enrolar || RUTAS_TABLERO.ventana,
  quienEs: crearQuienEs((argv) => execFileSync("tailscale", argv, {
    encoding: "utf8", timeout: TOPE_WHOIS_MS, stdio: ["ignore", "pipe", "ignore"],
  })),
}) : null;

/** El instante en que se apagaría si nadie hace nada más. Nunca pasa del techo. */
function proximoApagado() {
  return Math.min(Date.now() + espera * 1000, TECHO);
}

/**
 * Reinicia la cuenta de inactividad. Se llama cuando hay SEÑAL DE VIDA (la página se cargó, o
 * llegó un envío que los guards rechazaron y ella va a corregir): si hay alguien del otro lado,
 * apagarse es tirar su trabajo. El techo sigue mandando, así que esto no vuelve inmortal al
 * receptor — sólo deja de castigar a quien está escribiendo.
 */
function reiniciarReloj() {
  // LA PUERTA PERMANENTE NO TIENE RELOJ (§14-J-2 guard 7): lo que caduca es la SESIÓN, no el proceso.
  if (MODO_TABLERO) return null;
  if (reloj) clearTimeout(reloj);
  const cuando = proximoApagado();
  reloj = setTimeout(() => {
    if (Date.now() >= TECHO - 1000) return apagar(`se cumplió el techo de ${TECHO_DEL_MODO}s desde que se encendió`, 3);
    if (MODO_PAGOS) return apagar(`${espera}s sin señales de vida${visitada ? "" : " — nadie tecleó el código"}`, 3);
    return apagar(visitada
      ? `la página SE ABRIÓ pero el envío no llegó: ${espera}s sin señales de vida`
      : `no llegó ningún envío y la página nunca se abrió en ${espera}s`, 3);
  }, Math.max(0, cuando - Date.now()));
  return cuando;
}

/** Apagar es un acto, y se dice. Un candado que no se ve cerrarse no es un candado. */
function apagar(motivo, codigo) {
  console.log("");
  console.log(`  ▁▁▁ APAGADO — ${motivo}`);
  console.log(`      el puerto ${puerto} queda cerrado; esta página ya no responde.`);
  // Apagarse ya no es sinónimo de perder el trabajo, y hay que DECIRLO: el motivo por el que
  // el capitán perdió el formulario dos veces fue creer que sí. Si quedó borrador, se nombra
  // dónde está y cuándo deja de estar.
  if (BORRADOR && existsSync(BORRADOR)) {
    console.log(`      lo tecleado NO se perdió: quedó en ${BORRADOR} (caduca a los ${BORRADOR_CADUCA_DIAS} días).`);
    console.log(`      vuelve solo al reabrir con la misma etiqueta; bórralo ya con: ops/formulario.sh borrar ${etiqueta}`);
  }
  // La app local no se publica jamás (SPEC-app-local§6.1): esta terminal no lo sugiere. Y la
  // entrada que nadie usó se borra al apagar: muere con el proceso, como la cookie.
  if (MODO_APP_LOCAL) {
    try { rmSync(ARCHIVO_ENTRADA, { force: true }); } catch { /* ya no estaba */ }
  } else if (MODO_TABLERO) {
    // La regla de serve la puso el envoltorio y la quita su `trap` (§14-J-4); si este proceso cayó
    // solo, launchd lo relanza. Apagarla de verdad es `sh ops/tablero.sh apagar`.
    console.log("      la regla de serve la quita scripts/tablero-siempre.sh; apagar de verdad: sh ops/tablero.sh apagar");
  } else {
    console.log(`      publica/despublica la tailnet con: tailscale serve --http=${puerto} off`);
  }
  // Los extractores y escritores de la página de huecos son asíncronos: al apagar, se mata
  // únicamente lo que este receptor arrancó. Un hijo colgado no sobrevive como proceso huérfano.
  cancelarEjecuciones();
  try { servidor.close(); } catch { /* ya cerrado */ }
  process.exit(codigo);
}

// `no-referrer` en todas las superficies salvo las cuyo portero juzga el `Origin` (la app local y
// las puertas), que usan `same-origin` — la razón está medida en
// `REFERENTE_DE_PORTERO` (`lib/pagina-local.mjs`): con `no-referrer` el navegador manda
// `Origin: null` en los POST de sus propios formularios y el portero los negaría. La condición es
// UNA y nombra el hecho («este modo juzga el Origin»), no una lista de excepciones por superficie.
const JUZGA_EL_ORIGEN = MODO_APP_LOCAL || MODO_PUERTA;
const POLITICA_DE_REFERENTE = JUZGA_EL_ORIGEN ? REFERENTE_DE_PORTERO : "no-referrer";

function responder(res, codigo, cuerpo, tipo = "text/html; charset=utf-8", extra = {}) {
  res.writeHead(codigo, {
    "content-type": tipo,
    // La página no carga nada externo (no hay `<link>`, `<script>` ni `src=`); esta cabecera
    // lo hace CUMPLIDO por el navegador, no sólo cierto por inspección. `form-action 'self'`
    // ata el envío a este mismo receptor.
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'",
    "referrer-policy": POLITICA_DE_REFERENTE,
    "cache-control": "no-store",
    // Lo propio de una superficie se SUMA después: la puerta de pagos lo usa para su CSP más
    // estricta (`frame-ancestors 'none'`), su cookie de sesión y su redirección. Nada más.
    ...extra,
  });
  res.end(cuerpo);
}

/**
 * Ejecuta el plan por el carril auditado. Un paso por invocación, en orden (la prestación y la
 * tarjeta cuelgan del ingreso, que tiene que existir antes).
 *
 * NUNCA imprime `paso.args`: ahí van los montos. Lo que sale es lo que devuelve el CLI, que ya
 * es leak-safe por contrato, más el resumen por nombres de campo.
 */
function ejecutar(plan) {
  const guardados = [];
  const fallidos = [];
  for (const paso of plan.pasos) {
    try {
      const salida = execFileSync(process.execPath, [CLI_MANTENIMIENTO, ...paso.args], {
        encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
      });
      process.stdout.write(salida);
      guardados.push(`${paso.entidad}/${paso.etiqueta}`);
    } catch (e) {
      // El CLI de mantenimiento rechaza con categorías + el arreglo concreto, ambos leak-safe.
      process.stderr.write(String(e.stderr ?? ""));
      fallidos.push(`${paso.entidad}/${paso.etiqueta}`);
    }
  }
  return { guardados, fallidos };
}

/**
 * EL DESPACHO DE LA PUERTA DE PAGOS. Sólo TRANSPORTE: lee un cuerpo
 * chico, se lo pasa a `manejarPagos` (`lib/pagos-app.mjs`, sin red) con las cabeceras tal cual, y
 * escribe lo que devuelva. El reloj se reinicia SÓLO si la app dice que hubo señal de vida (una
 * petición con sesión): un forastero, o alguien tecleando códigos, no mantiene viva la puerta.
 *
 * A la terminal van método, ruta, código y MOTIVO. Jamás una cabecera (las escribe quien pregunta,
 * y la cuenta de la tailnet es del capitán), jamás el cuerpo, y de una ficha sólo que fue una ficha.
 */
function despacharPagos(req, res, ruta) {
  const trozos = [];
  let bytes = 0;
  req.on("data", (t) => {
    bytes += t.length;
    if (bytes > 4096) { req.destroy(); return; }   // un código no llega ni a 64 bytes
    trozos.push(t);
  });
  req.on("end", () => {
    const esFormulario = /^application\/x-www-form-urlencoded/i.test(req.headers["content-type"] || "");
    const cuerpo = esFormulario ? Object.fromEntries(new URLSearchParams(Buffer.concat(trozos).toString("utf8"))) : null;
    let r;
    try {
      r = manejarPagos({
        metodo: req.method, ruta, consulta: Object.fromEntries(new URLSearchParams((req.url || "").split("?")[1] || "")), cabeceras: req.headers, cuerpo, puerta: PUERTA,
        ctx: {
          puerto, nombresPermitidos: NOMBRES_TAILNET, usuario: TAILNET_USUARIO, esquema: "http",
          montos: args.montos === true, leerModelo: leerModeloDePagos,
          // LA SEXTA: el juez en disco (la cookie atada al nodo) y los montos del MODO (D-C).
          // Y «TU GASTO» AGREGADO (D-GASTO 2026-11-11, respuesta 3): sólo la permanente lo sirve;
          // se compone por petición, tras la sesión, JAMÁS con comercios (recibo 0328 intacto).
          ...(MODO_TABLERO ? { juez: JUEZ_TABLERO, montos: true, leerGasto: (entrada) => leerGastoTelefono({ dbPath, raiz: args.raiz || join(HERE, ".."), hoy: hoyLocal(), entrada }) } : {}),
        },
      });
    } catch (e) {
      return falloDelReceptor(res, e);
    }
    if (r.vida) {
      const cuando = reiniciarReloj();
      if (!visitada && !MODO_TABLERO) { visitada = true; console.log(`  ◇ la pantalla se ABRIÓ con sesión · el reloj corre hasta las ${horaDeReloj(cuando)}`); }
    }
    const rutaLog = ruta.startsWith(RUTAS_PAGOS.ficha) ? `${RUTAS_PAGOS.ficha}…` : ruta;
    // En la permanente, la «terminal» es `_audit/tablero.log`, que vive meses: cada línea lleva su hora.
    const sello = MODO_TABLERO ? `${new Date().toISOString().slice(0, 19)}Z` : "";
    const linea = `${sello}  ${r.codigo >= 400 ? "✗" : "·"} ${req.method} ${rutaLog} → ${r.codigo}${r.motivo ? ` [${r.motivo}]` : ""}`;
    if (r.codigo >= 400) console.error(linea); else console.log(linea);
    responder(res, r.codigo, r.cuerpo, r.tipo, { "content-security-policy": CSP_PAGOS, ...(r.cabeceras || {}) });
    // Apagarse es lo ÚLTIMO, después de que la respuesta salió (el acuse llega al teléfono).
    // 0 = la apagó el capitán · 3 = se apagó sola (igual que el reloj): tres códigos fallidos.
    // LA PERMANENTE NO SE APAGA DESDE AFUERA, pida lo que pida un juez (§14-J-2 guard 4): tres
    // fallos cierran la VENTANA; el listener sigue.
    if (r.apagar && !MODO_TABLERO) res.on("finish", () => apagar(r.apagar, r.motivo === "tres-fallos" ? 3 : 0));
    return undefined;
  });
}

// ═══ LA APP LOCAL: su portero, su entrada de un solo uso y su despacho ═══════════════════
//
// EL ESTADO DE LA PUERTA vive en RAM y muere con el proceso: la ENTRADA vigente (un aleatorio con
// vencimiento, UNA a la vez) y las SESIONES abiertas. Es lo único que esta superficie guarda en
// memoria (SPEC-app-local§1); todo lo demás se relee del disco en cada petición.
let ENTRADA = null;
// sesión → persona elegida en «¿Quién eres?» (`null` hasta elegir; recibo 0396). Muere con la cookie.
const SESIONES = new Map();
// La lista de personas de P1, la MISMA de --hogar; con `--raiz` de descarte, la de descarte.
const DIR_PERSONAS_MAC = join(RAIZ_COBERTURA_APP, "data", "hogar");
// Toda respuesta de la app lleva `nosniff` además de las cabeceras de siempre (§6.7).
// Y SU CSP, la del receptor más `img-src 'self'` (D4, §6.5): el recorte del renglón del PDF se sirve
// desde este mismo origen. SÓLO en este modo; las demás superficies siguen sin cargar nada.
const CABECERAS_APP_LOCAL = Object.freeze({ "x-content-type-options": "nosniff", "content-security-policy": CSP_APP_LOCAL });

/**
 * Acuña una ENTRADA y la deja en `--entrada` (0600, reemplazo atómico) para que `ops/app.sh` la
 * lea, la BORRE y abra el navegador. Una entrada nueva invalida la anterior. JAMÁS se imprime: esta
 * terminal la lee el agente, y quien tiene la entrada tiene la sesión.
 */
function acunarEntrada() {
  const token = randomBytes(32).toString("hex");
  ENTRADA = { token, vence: Date.now() + VIGENCIA_ENTRADA_MS };
  const tmp = `${ARCHIVO_ENTRADA}.tmp-${process.pid}`;
  rmSync(tmp, { force: true });
  writeFileSync(tmp, `${token}\n`, { mode: 0o600, flag: "wx" });
  renameSync(tmp, ARCHIVO_ENTRADA);
}

/** `/entrar` consume la entrada y redirige a una ruta de `RUTAS_DE_ENTRADA` (si no, al tablero); con el libro recién creado, a «Tu registro» (`destinoDeEntrada`). */
function entrarAppLocal(res, destino = RUTA_DE_ENTRADA) {
  ENTRADA = null; // un solo uso: la segunda vez es 403 `entrada-invalida`
  const sesion = randomBytes(32).toString("hex");
  SESIONES.set(sesion, null);
  while (SESIONES.size > MAX_SESIONES) SESIONES.delete(SESIONES.keys().next().value);
  console.log("  · GET /entrar → 303 (sesión abierta)");
  res.writeHead(303, {
    ...CABECERAS_APP_LOCAL,
    location: destinoDeEntrada(destino, RUTAS_APP_LOCAL.db),
    "set-cookie": cabeceraDeSesion(sesion),
    "referrer-policy": POLITICA_DE_REFERENTE,
    "cache-control": "no-store",
  });
  res.end();
}

/**
 * NIEGA en la puerta. 403 y la glosa del motivo: ni un dato del modelo, ni la forma de la app. A la
 * terminal va el MOTIVO, jamás el valor de una cabecera ni de la consulta (los escribe quien pide).
 */
function rechazarEnLaPuerta(res, metodo, ruta, motivo) {
  console.error(`  ✗ ${metodo} ${ruta} → 403 [${motivo}]`);
  return responder(res, 403,
    `<!doctype html><meta charset=utf-8><title>403</title><h1>No es esta pantalla</h1>` +
    `<p>${MOTIVOS_DE_PORTERO[motivo]} (<code>${motivo}</code>).</p>`,
    "text/html; charset=utf-8", CABECERAS_APP_LOCAL);
}

/**
 * EL DESPACHO de la app local: SÓLO transporte. Lee el cuerpo (sólo formularios: no hay API JSON,
 * D2), se lo pasa a `manejar` (`lib/app-local/app.mjs`, sin red) y escribe lo que devuelva. A la
 * terminal va `método ruta → código`: ni el cuerpo de la petición ni el de la respuesta, que llevan
 * los valores del capitán.
 */
function despacharAppLocal(req, res, ruta, consulta, sesion) {
  const trozos = [];
  // I4 (recibo 0392): la recepción de PDF es la ÚNICA ruta multipart, con el techo del lote. Pasado el
  // techo no se guarda un byte más; se drena hasta 4× para poder CONTESTAR 413 dicho, y más allá se corta.
  const esRecepcion = ruta === RUTAS_APP.estadosRecibirGuardar && req.method === "POST";
  const limite = esRecepcion ? TOPE_RECEPCION_PDF
    : RUTAS_CSV_ACTIVIDAD.includes(ruta) ? 3 * 1024 * 1024 + CUERPO_MAX : CUERPO_MAX;
  let bytes = 0;
  let excedido = false;
  req.on("data", (t) => {
    bytes += t.length;
    if (bytes > limite) {
      excedido = true;
      if (!esRecepcion || bytes > 4 * limite) req.destroy();
      return;
    }
    trozos.push(t);
  });
  req.on("end", () => {
    const tipo = req.headers["content-type"] || "";
    if (esRecepcion) {
      if (!/^multipart\/form-data\s*;/i.test(tipo)) {
        console.error(`  ✗ ${req.method} ${ruta} → 415 [solo-formularios]`);
        return responder(res, 415, "<!doctype html><meta charset=utf-8><title>415</title><h1>Sólo formularios</h1><p>Esta app no tiene API: se usa desde su pantalla.</p>",
          "text/html; charset=utf-8", CABECERAS_APP_LOCAL);
      }
      return entregarAppLocal(res, req.method, ruta, consulta, {}, { tipo, cuerpo: excedido ? null : Buffer.concat(trozos), excedido }, sesion);
    }
    const crudo = Buffer.concat(trozos).toString("utf8");
    const esFormulario = /^application\/x-www-form-urlencoded/i.test(tipo);
    if (crudo.trim() !== "" && !esFormulario) {
      console.error(`  ✗ ${req.method} ${ruta} → 415 [solo-formularios]`);
      return responder(res, 415, "<!doctype html><meta charset=utf-8><title>415</title><h1>Sólo formularios</h1><p>Esta app no tiene API: se usa desde su pantalla.</p>",
        "text/html; charset=utf-8", CABECERAS_APP_LOCAL);
    }
    const cuerpo = esFormulario ? Object.fromEntries(new URLSearchParams(crudo)) : {};
    return entregarAppLocal(res, req.method, ruta, consulta, cuerpo, null, sesion);
  });
}

/**
 * Le pasa la petición ya leída a la app y escribe lo que devuelva. `archivos` sólo existe en la
 * recepción de PDF (`{tipo, cuerpo, excedido}`); su contenido jamás llega a la terminal.
 */
function entregarAppLocal(res, metodo, ruta, consulta, cuerpo, archivos, sesion) {
  // «¿QUIÉN ERES?» (recibo 0396), ANTES de leer el libro: la lista se relee en cada petición y la
  // persona sale de la SESIÓN, jamás del formulario del acto. Ilegible ⇒ `null` (sólo el capitán).
  let personas;
  try { personas = leerPersonas(DIR_PERSONAS_MAC); } catch { personas = null; }
  const elecciones = eleccionesDeLaMac(personas);
  const q = juzgarQuienMac({ metodo, ruta, consulta, cuerpo, elegida: SESIONES.get(sesion) ?? null }, elecciones);
  if (q.accion === "preguntar") {
    console.log(`  · ${metodo} ${ruta} → 200 (¿quién eres?)`);
    return responder(res, 200, paginaQuienEres({ elecciones, destino: q.destino, motivo: q.aviso }), "text/html; charset=utf-8", CABECERAS_APP_LOCAL);
  }
  if (q.accion === "elegir" || q.accion === "redirigir") {
    if (q.accion === "elegir") SESIONES.set(sesion, q.persona.persona);
    // A la terminal, el MOTIVO: jamás el nombre de quien eligió.
    console.log(`  · ${metodo} ${ruta} → 303 (${q.accion === "elegir" ? "persona elegida" : "falta elegir"})`);
    return responder(res, 303, "", "text/html; charset=utf-8", { ...CABECERAS_APP_LOCAL, location: q.location });
  }
  if (q.accion === "negar") {
    console.error(`  ✗ ${metodo} ${ruta} → ${q.codigo} [${q.motivo}]`);
    return responder(res, q.codigo, `<!doctype html><meta charset=utf-8><title>${q.codigo}</title><h1>No desde esta persona</h1>`
      + `<p>${MOTIVOS_DE_QUIEN[q.motivo]} (<code>${q.motivo}</code>). <a href="/quien">¿Quién eres?</a></p>`, "text/html; charset=utf-8", CABECERAS_APP_LOCAL);
  }
  const persona = q.persona;
  // Un acto que escribe por un CLI HIJO (P6, «ya lo pagué») devuelve una PROMESA: el hijo corre
  // con su techo (`correr`) sin bloquear el receptor. Los demás devuelven el resultado ya hecho.
  let r;
  try {
    r = manejarAppLocal({
      metodo, ruta, consulta, cuerpo, archivos,
      ctx: { rutas: RUTAS_APP_LOCAL, bitacora: args.bitacora, raiz: RAIZ_COBERTURA_APP, adelanto: ADELANTO_APP, apagar: (motivo) => apagar(motivo, 0), agentes: { via: "app-local" }, disco: {},
        ...(persona ? { quien: quienDeLaMac(persona), persona: { persona: persona.persona, nombre: persona.nombre, rol: persona.rol } } : {}) },
    });
  } catch (e) {
    return falloDelReceptor(res, e);
  }
  Promise.resolve(r).then((x) => {
    console.log(`  · ${metodo} ${ruta} → ${x.codigo}`);
    // `cabeceras`: sólo el `location` del 303 de una ruta RETIRADA (`RUTAS_RETIRADAS`, recibo 0318).
    // Con persona elegida, la página gana su cara: el capitán su nombre, la pareja además sin los
    // botones que el servidor le negaría (el 403 de arriba sigue siendo la cerradura).
    const html = persona && typeof x.cuerpo === "string" && String(x.tipo ?? "text/html").startsWith("text/html");
    responder(res, x.codigo, html ? caraEnLaMac(x.cuerpo, persona) : x.cuerpo, x.tipo, { ...CABECERAS_APP_LOCAL, ...(x.cabeceras || {}) });
    if (typeof x.despues === "function") res.on("finish", x.despues);
  }, (e) => falloDelReceptor(res, e));
  return undefined;
}

const servidor = createServer((req, res) => {
  const ruta = (req.url || "/").split("?")[0];

  // LA CUARTA SUPERFICIE: la puerta de pagos. Va PRIMERO y sale sin tocar nada más. Su portero,
  // su identidad y su código viven en `manejarPagos`, y corren ANTES de leer un byte del modelo.
  if (MODO_PUERTA) {
    despacharPagos(req, res, ruta);
    return undefined;
  }

  // LA QUINTA SUPERFICIE, la app local. Va PRIMERO y sale sin tocar nada más.
  if (MODO_APP_LOCAL) {
    // EL PORTERO, ANTES DE TODO —antes del reloj, a propósito: una petición que no vino de la
    // pantalla del capitán NO es una señal de vida—. El juez es PURO (`lib/app-local/portero.mjs`):
    // Host fijado, Origin foráneo negado y la cookie de sesión; acá sólo se escribe el 403.
    const consulta = Object.fromEntries(new URLSearchParams((req.url || "").split("?")[1] || ""));
    const veredicto = juzgarAppLocal(
      { metodo: req.method, ruta, consulta, host: req.headers.host, origin: req.headers.origin, cookie: req.headers.cookie },
      { puerto, entrada: ENTRADA, sesiones: new Set(SESIONES.keys()), ahora: Date.now() },
    );
    if (!veredicto.ok) return rechazarEnLaPuerta(res, req.method, ruta, veredicto.motivo);
    const cuando = reiniciarReloj();
    if (!visitada) { visitada = true; console.log(`  ◇ la app se ABRIÓ · el reloj corre hasta las ${horaDeReloj(cuando)}`); }
    if (veredicto.accion === "entrar") return entrarAppLocal(res, consulta.ruta);
    if (req.method === "GET" && ruta === "/favicon.ico") { res.writeHead(204, CABECERAS_APP_LOCAL); return res.end(); }
    // The household closed while the app was open (idle close): say so instead of failing on a missing ledger.
    if (hogarCerrado(RAIZ_COBERTURA_APP)) {
      console.log(`  · ${req.method} ${ruta} → 503 (cerrado)`);
      res.writeHead(503, { ...CABECERAS_APP_LOCAL, ...CABECERAS_CERRADO });
      return res.end(paginaCerrado(ruta === "/registro" ? "Tu registro" : "finco"));
    }
    despacharAppLocal(req, res, ruta, consulta, veredicto.sesion);
    return undefined;
  }

  if (req.method === "GET" && ruta === "/") {
    // SEÑAL DE VIDA: alguien tiene el formulario delante. El reloj se reinicia ANTES de armar la
    // página, para que la hora límite impresa sea la de ESTA visita y no la de la anterior.
    const cuando = reiniciarReloj();
    if (!visitada) { visitada = true; console.log(`  ◇ la página se ABRIÓ · el reloj corre hasta las ${horaDeReloj(cuando)}`); }
    return responder(res, 200, html(horaDeReloj(cuando)));
  }
  // Sin `<link rel=icon>` el navegador pide /favicon.ico igual — al MISMO origen. Se contesta
  // 204 para que no quede un 404 en el log pareciendo un recurso externo que falló.
  if (req.method === "GET" && ruta === "/favicon.ico") { res.writeHead(204); return res.end(); }

  if (req.method === "POST" && (ruta === "/enviar" || ruta === "/borrador")) {
    const esBorrador = ruta === "/borrador";
    const trozos = [];
    let bytes = 0;
    req.on("data", (t) => {
      bytes += t.length;
      if (bytes > CUERPO_MAX) { req.destroy(); return; }
      trozos.push(t);
    });
    req.on("end", () => {
      // Un envío es la señal de vida más fuerte que hay: si se rechaza, ella va a corregir y
      // reenviar, y el reloj no puede vencer mientras lo hace. Guardar cuenta igual.
      const cuando = reiniciarReloj();
      const cuerpo = Object.fromEntries(new URLSearchParams(Buffer.concat(trozos).toString("utf8")));

      // LO TECLEADO SE GUARDA ANTES DE JUZGARLO, en los dos caminos. Éste es el arreglo entero:
      // hasta hoy nada se guardaba hasta que TODO pasaba, así que una interrupción —el reloj, un
      // campo que no admitía su respuesta, un dato que había que ir a preguntar— costaba el
      // formulario completo. Pasó dos veces el 2026-09-05. Escribir primero también hace que un
      // rechazo de los guards no le cueste nada: el borrador ya tiene lo suyo.
      let b;
      try { b = guardarBorrador(cuerpo); } catch (e) { // a moved household or a held lock: say it was NOT saved, keep what was typed
        console.log(`  ⚠ borrador NO guardado — [${e.codigo ?? "fallo"}]`);
        return responder(res, 409, paginaFormulario({ etiqueta, cuentas: etiquetasDeCuentas(), limite: horaDeReloj(cuando), recordatorio: RECORDATORIO, ...bloques, valores: borradorDeCuerpo(cuerpo, bloques).valores, borrador: { tipo: "no-guardado" } }));
      }
      // El borrador es la memoria viva de esta página: si el receptor sigue vivo, lo que ella
      // acaba de escribir tiene que volver aunque recargue. Un envío vacío no lo pisa, por la
      // misma razón por la que no borra el archivo.
      if (b.campos.length) borradorVivo = { valores: b.valores, guardadoEn: new Date().toISOString(), edadMs: 0 };

      if (esBorrador) {
        // NADA ENTRA AL MODELO. Se le devuelve el MISMO formulario, con todo puesto, para que
        // siga donde estaba en vez de volver a buscar el renglón. El receptor sigue encendido.
        // Lo que se re-dibuja es el borrador VIVO, no el cuerpo de este POST: en el envío vacío
        // son distintos, y devolverle la página en blanco le diría que perdió lo que no perdió.
        console.log(`  ◇ BORRADOR guardado — ${resumenDeBorrador(b.campos)} · nada entró al modelo · sigue escuchando`);
        return responder(res, 200, paginaFormulario({
          etiqueta, cuentas: etiquetasDeCuentas(), limite: horaDeReloj(cuando),
          recordatorio: RECORDATORIO, ...bloques,
          valores: borradorVivo?.valores ?? {},
          borrador: borradorVivo
            ? { tipo: b.campos.length ? "guardado" : "recuperado", sello: selloDeReloj(borradorVivo.guardadoEn) }
            : null,   // sin nada tecleado y sin nada guardado antes, no se inventa un aviso
        }));
      }

      // Los MISMOS conteos de bloque con los que se dibujó la página: leer menos bloques de los
      // que se dibujaron perdería en silencio lo que ella escribió en el último.
      const plan = planDeEnvio(cuerpo, { etiqueta, db: dbPath, store: storePath, ...bloques });

      if (!plan.ok) {
        // Al modelo no entró nada: sigue escuchando para que ella corrija y reenvíe. Un rechazo
        // que apagara el receptor la dejaría con el formulario roto y sin a quién reenviar. Y lo
        // tecleado quedó en el borrador, así que volver a `/` se lo devuelve entero.
        console.log(`  ✗ envío RECHAZADO — [${plan.errores.join(",")}] · nada entró al modelo · lo tecleado quedó en el borrador · sigue escuchando`);
        return responder(res, 400, paginaRechazo(plan.errores));
      }

      console.log("");
      console.log("  ◆ envío RECIBIDO — escribiendo por el carril de mantenimiento:");
      for (const l of resumenDePlan(plan)) console.log(`      ${l}`);
      console.log("");
      const { guardados, fallidos } = ejecutar(plan);

      if (fallidos.length) {
        // A MEDIAS, y se dice. Los pasos anteriores YA escribieron: contestarle "no se guardó
        // nada" sería el instrumento mintiendo en la dirección que tranquiliza, y ella
        // volvería a llenar todo creyendo que no quedó nada. Medido en la falsación del
        // recibo 0104. No se deshace lo escrito: `set-*` es idempotente, reenviar lo pisa.
        // El borrador NO se borra: lo rechazado sigue siendo lo único que ella tecleó.
        console.log(`  ⚠ envío A MEDIAS — guardados: [${guardados.join(", ") || "ninguno"}] · rechazados por los guards: [${fallidos.join(", ")}] · el borrador sigue en pie · sigue escuchando`);
        return responder(res, 400, paginaParcial(guardados, fallidos));
      }

      // TODO ENTRÓ AL MODELO ⇒ el borrador SOBRA, y se borra. Es la primera de las tres formas
      // de borrado, y la única que no depende de que pase el tiempo: el dato ya está en el
      // ledger, así que una segunda copia en claro es superficie de más sin nada a cambio.
      const habia = borrarBorrador("el envío completo entró al modelo");
      // DE UN SOLO USO. `close()` deja de aceptar en el acto; el proceso termina cuando la
      // respuesta terminó de salir, para que ella alcance a ver el acuse.
      servidor.close();
      responder(res, 200, paginaAcuse(plan, { borradorBorrado: habia }));
      res.on("finish", () => apagar("el envío llegó y se guardó", 0));
    });
    return undefined;
  }

  return responder(res, 404, "<!doctype html><meta charset=utf-8><p>No hay nada acá.</p>");
});

/** Un fallo inesperado no mata el proceso dejando al wrapper vivo y el navegador esperando. */
function falloDelReceptor(res, e) {
  console.error(`  ✗ receptor RECHAZÓ la petición — [fallo-interno] ${e?.code || e?.name || "Error"}`);
  if (!res.headersSent) return responder(res, 500, "<!doctype html><meta charset=utf-8><h1>No se pudo completar</h1><p>El receptor sigue encendido. Recarga la página para volver a leer el modelo.</p>");
  try { res.end(); } catch { /* la conexión ya terminó */ }
}

// 127.0.0.1 EXPLÍCITO. Nunca 0.0.0.0: servir sin ruta ni interfaz ya publicó `data/`, `state/`,
// `config/` y `.git` en la red privada del capitán una vez. Lo que sale a la tailnet lo decide
// `tailscale serve`, que es reversible y se ve en `tailscale serve status`.
apretarAlArrancar(RAIZ_COBERTURA_APP); // before the first request: modes wider than 0700/0600 are closed (FINC-50)
servidor.listen(puerto, "127.0.0.1", () => {
  const cuando = reiniciarReloj();
  console.log("");
  console.log("  ███ ENCENDIDO — el receptor está escuchando");
  const quien = MODO_TABLERO ? "el TABLERO del teléfono (puerta permanente)" : MODO_PAGOS ? "«Pagos y deuda» (pantalla de sesión)" : MODO_APP_LOCAL ? "la APP LOCAL" : `ingreso '${etiqueta}'`;
  console.log(`      127.0.0.1:${puerto}  ·  PID ${process.pid}  ·  ${quien}`);
  if (MODO_TABLERO) {
    // Sin reloj, sin código impreso (lo abre `ops/tablero.sh enrolar`), sin la cuenta de la tailnet
    // (esta salida va a `_audit/tablero.log`). Sólo lo que el capitán necesita para ubicarse.
    console.log(`      ${new Date().toISOString().slice(0, 19)}Z · SIN reloj: la levanta launchd y la apaga sh ops/tablero.sh apagar.`);
    console.log("      enrolar un teléfono: sh ops/tablero.sh enrolar (el código sale en ESA terminal).");
    console.log("      sólo lectura; montos visibles con sesión; el registro ve métodos, rutas, códigos y motivos.");
    console.log("");
    return;
  }
  if (MODO_PAGOS) {
    console.log(`      se apaga SOLA tras ${espera}s SIN señales de vida (techo: ${TECHO_DEL_MODO}s desde ahora),`);
    console.log("      o al tercer código fallido. Una petición sin sesión no la mantiene viva.");
    if (TAILNET_HOST) console.log(`      EN TU TELÉFONO (misma tailnet):  http://${TAILNET_HOST}:${puerto}/`);
    console.log(`      en esta Mac:                     http://127.0.0.1:${puerto}/`);
    console.log("");
    console.log(`      CÓDIGO DE SESIÓN:  ${codigoParaLeer(PUERTA.codigo)}`);
    console.log("      se teclea UNA vez, en la pantalla; después ya no abre nada.");
    console.log("");
    console.log(`      montos: ${args.montos === true ? "VISIBLES tras el código" : "OCULTOS (·····) en este modo histórico de prueba"}`);
    console.log("      sólo lectura: ninguna ruta escribe el ledger, y la página no se guarda en disco.");
    console.log("      esta terminal ve métodos, rutas, códigos y motivos — ni una cifra.");
    console.log("      apagar: Ctrl-C acá o el botón de la pantalla; ops/pagos.sh cerrar fue retirado.");
    console.log("");
    return;
  }
  console.log(`      se apaga SOLO ${MODO_APP_LOCAL ? "cuando se lo pides" : "con el primer envío"}, o tras ${espera}s SIN señales de vida.`);
  console.log(`      el reloj se reinicia cada vez que la página se abre (techo: ${TECHO_DEL_MODO}s desde ahora).`);
  console.log(`      si nadie la abre, se apaga a las ${horaDeReloj(cuando)}.`);
  if (MODO_APP_LOCAL) {
    // La ENTRADA se acuña recién ahora, ESCUCHANDO: `ops/app.sh` espera a que aparezca el archivo
    // para abrir el navegador, así que no puede abrirlo contra un puerto que todavía no contesta.
    acunarEntrada();
    console.log("      se entra SÓLO por la URL de un solo uso que abre `sh ops/app.sh abrir`;");
    console.log("      sin la cookie que deja, toda ruta contesta 403 (también la portada).");
    console.log("      esta terminal ve método · ruta · código y motivos — ni un monto, ni una descripción.");
    console.log("      NO se publica en ningún lado: sólo 127.0.0.1, sólo esta Mac.");
    console.log("      apagar: el botón de la pantalla, Ctrl-C acá, o sh ops/app.sh cerrar");
    console.log("");
    return;
  }
  console.log(`      apagarse ya NO tira su trabajo: "Guardar y seguir después" deja lo tecleado`);
  console.log(`      en ${BORRADOR} (0600, caduca a los ${BORRADOR_CADUCA_DIAS} días) y vuelve al reabrir.`);
  console.log("");
  console.log("      publicar en la tailnet (desde otra terminal, o usa ops/formulario.sh):");
  console.log(`        tailscale serve --bg --http=${puerto} http://127.0.0.1:${puerto}`);
  console.log("      apagar a mano:");
  console.log("        sh ops/formulario.sh cerrar");
  console.log("");
});

servidor.on("error", (e) => {
  console.error(`onboarding-formulario: no se pudo escuchar en 127.0.0.1:${puerto} — ${e.code}`);
  if (e.code === "EADDRINUSE") console.error(`  ese puerto ya está ocupado. Mira quién con: lsof -nP -tiTCP:${puerto} -sTCP:LISTEN`);
  process.exit(1);
});

// Los hijos de la app (los CLI que escribe) no bloquean el hilo: estas señales siempre llegan a `apagar`,
// que cancela exactamente esos hijos antes de cerrar el listener.
process.on("SIGINT", () => apagar("Ctrl-C del capitán", 0));
process.on("SIGTERM", () => apagar("SIGTERM", 0));
// El SEGUNDO `abrir` (la app ya encendida): `ops/app.sh` pide una entrada nueva con SIGUSR2 en vez
// de levantar otro servidor. (SIGUSR1 es del inspector de node y SIGHUP llega al cerrar la terminal.)
if (MODO_APP_LOCAL) {
  process.on("SIGUSR2", () => {
    acunarEntrada();
    console.log("  · entrada nueva acuñada (otro `sh ops/app.sh abrir`)");
  });
}
