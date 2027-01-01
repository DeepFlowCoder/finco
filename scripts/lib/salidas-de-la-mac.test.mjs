// tanda: lenta
// «Lo que sale de esta Mac» of Tu registro. Intent: the captain's ask (FINC-48 part privacidad-visible) — a read-only panel that lists every way
// data can leave, each with its real state read from the switches the app uses, what it carries and when it last happened, saying
// that nothing leaves when everything is off; its rows come from ONE registry of exits and not from typed text; it adds no exit and no switch.
// SYNTHETIC: the invented household in a temporary folder, a stand-in launchctl that knows no service, a stand-in door.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { registrarInstalacion } from "./instalaciones-hogar.mjs";
import { sembrarHogar, HOY } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { entornoConLaunchctlDeUtileria } from "../../tests/herramientas/launchctl-de-utileria.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { REGISTRO_DE_SALIDAS, filasDeSalidas, resumenDeSalidas } from "./app-local/salidas-de-la-mac.mjs";
import { abrirBitacora } from "./asesor/bitacora-disco.mjs";
import { lineaDeBitacora } from "./asesor/bitacora.mjs";
import { escribirSesiones } from "./sesiones-disco.mjs";
import { esReceptorDelTablero, estadoDeUnaPuerta, estadoDeServe } from "./tablero-siempre.mjs";
import { guardarPersonas, rutasDePersona } from "./hogar-disco.mjs";
import { redDeUtileria, serveDeUtileria } from "../../tests/herramientas/red-de-utileria.mjs";
import { horaLocal } from "./fecha-local.mjs";
import { bloqueDeSalidasPantalla } from "./app-local/pantallas/salidas.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const APAGADO = { agentes: [{ id: "junta", estado: "apagado" }], bitacora: [], oferta: { estado: "sin-consultar", leida_en: "2026-10-01T00:00:00Z" }, puerta: "apagada", puerta2: "apagada", tablero: "apagada", tableroUso: [], dispositivos: [] };

test("the rows are the registry's: one per entry, in its order, and an entry added to the registry shows up with no change in the screen", () => {
  const extra = Object.freeze({ id: "prueba-inventada", nombre: "Una salida de prueba", hacia: "Ningún sitio", lleva: "Nada real", cambio: Object.freeze({ ruta: "/prueba", texto: "En ninguna parte" }), estadoDe: () => "encendida", ultimaDe: () => ({ cuando: null, legible: true }) });
  assert.deepEqual(filasDeSalidas(APAGADO, REGISTRO_DE_SALIDAS).map((f) => f.id), REGISTRO_DE_SALIDAS.map((s) => s.id));
  const ampliado = [...REGISTRO_DE_SALIDAS, extra];
  const filas = filasDeSalidas(APAGADO, ampliado);
  assert.deepEqual(filas.map((f) => f.id), ampliado.map((s) => s.id));
  const html = bloqueDeSalidasPantalla(filas);
  assert.deepEqual([...html.matchAll(/data-salida="([^"]+)"/g)].map((m) => m[1]), ampliado.map((s) => s.id));
  assert.match(html, /Una salida de prueba/);
  assert.match(html, /Nada real/);
  assert.match(html, /href="\/prueba"/);
  assert.equal([...bloqueDeSalidasPantalla(filasDeSalidas(APAGADO, [])).matchAll(/data-salida=/g)].length, 0);
});

test("the Vision: one exit toward an outside model, the advisor's envelope; the registry lists the seven ways data leaves", () => {
  const haciaUnModelo = REGISTRO_DE_SALIDAS.filter((s) => /Claude|modelo/i.test(s.hacia));
  assert.deepEqual(haciaUnModelo.map((s) => s.id), ["asesor"]);
  assert.deepEqual(REGISTRO_DE_SALIDAS.map((s) => s.id), ["asesor", "version", "exportar", "contador", "puerta-del-hogar", "puerta-del-hogar-2", "puerta-del-tablero"]);
});

test("each exit's state comes from its own switch; an open door is «disponible», never «encendida», and an unreadable one is never read as off", () => {
  const estado = (f, id) => filasDeSalidas(f, REGISTRO_DE_SALIDAS).find((x) => x.id === id).estado;
  assert.equal(estado({ ...APAGADO, agentes: [{ id: "junta", estado: "encendido" }] }, "asesor"), "encendida");
  assert.equal(estado(APAGADO, "asesor"), "a-peticion");
  assert.equal(estado({ ...APAGADO, agentes: [{ id: "junta", estado: "desconocido" }] }, "asesor"), "desconocida");
  assert.equal(estado({ ...APAGADO, agentes: null }, "asesor"), "desconocida");
  for (const id of ["puerta-del-hogar", "puerta-del-tablero"]) {
    const clave = id === "puerta-del-hogar" ? "puerta" : "tablero";
    assert.equal(estado({ ...APAGADO, [clave]: "encendida" }, id), "disponible", id);
    assert.equal(estado({ ...APAGADO, [clave]: "apagada" }, id), "apagada", id);
    assert.equal(estado({ ...APAGADO, [clave]: "desconocida" }, id), "desconocida", id);
  }
  assert.equal(estado(APAGADO, "version"), "a-peticion");
  for (const id of ["exportar", "contador"]) assert.equal(estado(APAGADO, id), "a-peticion", id);
});

test("the advisor row says the envelope is sent as soon as one junta on this Mac is known on, even when another one cannot be read", () => {
  const estado = (f) => filasDeSalidas(f, REGISTRO_DE_SALIDAS).find((x) => x.id === "asesor").estado;
  const propia = (e) => [{ id: "junta", estado: e }];
  assert.equal(estado({ ...APAGADO, agentes: propia("encendido"), juntasAjenas: ["desconocido"] }), "encendida");
  assert.equal(estado({ ...APAGADO, agentes: propia("desconocido"), juntasAjenas: ["encendido"] }), "encendida");
  assert.equal(estado({ ...APAGADO, agentes: propia("apagado"), juntasAjenas: ["desconocido"] }), "desconocida");
  assert.equal(estado({ ...APAGADO, agentes: propia("apagado"), juntasAjenas: ["apagado"] }), "a-peticion");
});

test("when it last happened: the latest send the log records, «nunca» when read and empty, unreadable when it could not be read, and no date when finco keeps none", () => {
  const ultima = (f, id) => filasDeSalidas(f, REGISTRO_DE_SALIDAS).find((x) => x.id === id).ultima;
  const bitacora = [{ ts: "2026-10-01T10:00:00Z", resultado: "emitido" }, { ts: "2026-10-05T10:00:00Z", resultado: "emitido" }, { ts: "2026-10-07T10:00:00Z", resultado: "rechazado" }];
  assert.deepEqual(ultima({ ...APAGADO, bitacora }, "asesor"), { cuando: "2026-10-05T10:00:00Z", legible: true });
  assert.deepEqual(ultima(APAGADO, "asesor"), { cuando: null, legible: true });
  assert.deepEqual(ultima({ ...APAGADO, bitacora: null }, "asesor"), { cuando: null, legible: false });
  assert.equal(ultima({ ...APAGADO, dispositivos: [{ ultima_vez: "2026-10-02T09:00:00Z" }, { ultima_vez: "2026-10-04T09:00:00Z" }] }, "puerta-del-hogar").cuando, "2026-10-04T09:00:00Z");
  assert.equal(ultima({ ...APAGADO, dispositivos: null }, "puerta-del-hogar").legible, false);
  // The offer file is a saved offer, not a history: with no search recorded the row has no date, and says so instead of «nunca».
  assert.equal(ultima(APAGADO, "version").sinComprobacion, true, "a state that never looked anywhere has no date");
  assert.equal(ultima({ ...APAGADO, oferta: null }, "version").sinComprobacion, true);
  assert.equal(ultima({ ...APAGADO, oferta: { estado: "al-dia", leida_en: "2026-10-03T08:00:00Z" } }, "version").cuando, "2026-10-03T08:00:00Z");
  const intento = ultima({ ...APAGADO, oferta: { estado: "no-leida", leida_en: "2026-10-04T08:00:00Z" } }, "version");
  assert.deepEqual([intento.cuando, intento.intento], ["2026-10-04T08:00:00Z", true], "a failed search keeps the date of the attempt and is marked as an attempt");
  for (const id of ["exportar", "contador"]) assert.equal(ultima(APAGADO, id).sinRegistro, true, id);
  assert.equal(ultima({ ...APAGADO, tableroUso: ["2026-10-02T09:00:00Z", "2026-10-04T09:00:00Z"] }, "puerta-del-tablero").cuando, "2026-10-04T09:00:00Z");
  assert.equal(ultima({ ...APAGADO, tableroUso: null }, "puerta-del-tablero").legible, false);
});

test("the summary says that nothing leaves only when every row was read and none is on or open", () => {
  const resumen = (f) => resumenDeSalidas(filasDeSalidas(f, REGISTRO_DE_SALIDAS));
  assert.equal(resumen(APAGADO), "nada");
  assert.equal(resumen({ ...APAGADO, agentes: [{ id: "junta", estado: "encendido" }] }), "algo");
  assert.equal(resumen({ ...APAGADO, puerta: "encendida" }), "puertas");
  assert.equal(resumen({ ...APAGADO, tablero: "encendida" }), "puertas");
  assert.equal(resumen({ ...APAGADO, tablero: "desconocida" }), "sin-saber");
  assert.equal(resumen({ ...APAGADO, agentes: null }), "sin-saber");
  const panel = (f) => bloqueDeSalidasPantalla(filasDeSalidas(f, REGISTRO_DE_SALIDAS));
  assert.match(panel(APAGADO), /Nada sale de esta Mac por su cuenta ahora/);
  assert.match(panel({ ...APAGADO, puerta: "encendida" }), /hay una puerta abierta/);
  assert.doesNotMatch(panel({ ...APAGADO, puerta: "encendida" }), /Nada sale de esta Mac por su cuenta ahora/);
});

test("the panel is read-only: no form, no button, no input; its only way out is a link to the screen that holds the switch", () => {
  const filas = filasDeSalidas({ ...APAGADO, puerta: "encendida" }, REGISTRO_DE_SALIDAS);
  const panel = bloqueDeSalidasPantalla(filas);
  assert.doesNotMatch(panel, /<(form|button|input|select|textarea)\b/);
  const enlaces = [...panel.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(enlaces, filas.map((s) => s.cambio.ruta).filter((r) => r !== null));
});

async function conRegistro(puerta, fn, { escuchaTablero = "nadie", escuchaHogar2 = "nadie", serve = "", junta = false, sembrar = () => {}, hogares = null, carpetaAjena = false, aparatos = {} } = {}) {
  // One parent holds the observed household, the other installation and the Mac's list as siblings, so one removal leaves nothing behind.
  const padre = mkdtempSync(join(tmpdir(), "salidas-"));
  const dir = join(padre, "hogar");
  mkdirSync(dir, { mode: 0o700 });
  const antes = process.env.FC_LISTA_INSTALACIONES;
  try {
    // `hogares`: the Mac's list for this case, `{ "yo": row of the window opened, "otra": row of the other installation }`.
    let otra = null;
    if (hogares) {
      otra = join(padre, "otra");
      mkdirSync(otra, { mode: 0o700 });
      const lista = join(padre, "lista", "instalaciones.json");
      mkdirSync(dirname(lista), { recursive: true, mode: 0o700 });
      registrarInstalacion(lista, { carpeta: dir, nombre: "Hogar uno", fila: hogares.yo });
      registrarInstalacion(lista, { carpeta: otra, nombre: "Hogar dos", fila: hogares.otra });
      process.env.FC_LISTA_INSTALACIONES = lista;
    }
    await sembrarHogar(join(dir, "l.sqlite"), { raiz: RAIZ, variante: "completo" });
    const entorno = entornoConLaunchctlDeUtileria(dir);
    if (junta) writeFileSync(join(dir, "bin-utileria", "launchctl"), '#!/bin/sh\ncase "$*" in "print gui/501/com.finanzas-control.cfo-junta") exit 0 ;; "print "*) exit 113 ;; *) exit 1 ;; esac\n');
    const ctx = {
      rutas: { db: join(dir, "l.sqlite"), local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
      raiz: dir, bitacora: join(dir, "asesor"), hoy: HOY, apagar() {},
      agentes: { home: entorno.HOME, carpeta: hogares ? dir : RAIZ, env: { PATH: entorno.PATH }, uid: 501, node: process.execPath, sitiosDeClaude: [], dirAsesor: join(dir, "asesor") },
      aparatos: { correr: redDeUtileria({ escuchaHogar: { encendida: "receptor", apagada: "nadie", ocupada: "otro", desconocida: "error" }[puerta], escuchaTablero, escuchaHogar2, serve, carpetas: otra ? { [hogares.otra === 2 ? 8194 : 8094]: carpetaAjena ? "/opt/otra-copia" : otra } : {} }), nombreTailnet: async () => ({ nombre: "mac-sint.ejemplo.invalid", motivo: null }), cuentaPropia: async () => null, ahora: () => new Date("2026-10-06T18:00:00Z"), ...aparatos },
    };
    sembrar(dir);
    await fn(await manejar({ metodo: "GET", ruta: RUTAS.registro, consulta: {}, cuerpo: {}, ctx }));
  } finally {
    if (antes === undefined) delete process.env.FC_LISTA_INSTALACIONES; else process.env.FC_LISTA_INSTALACIONES = antes;
    rmSync(padre, { recursive: true, force: true });
  }
}
const panelDe = (html) => /<div id="lo-que-sale">[\s\S]*?<\/section>\s*<\/div>|<div id="lo-que-sale">[\s\S]*?<\/div>/.exec(html)?.[0] ?? "";

test("Tu registro with everything off shows the panel with a row per exit and says that nothing leaves", async () => {
  await conRegistro("apagada", (r) => {
    assert.equal(r.codigo, 200, JSON.stringify(r.errores));
    assert.ok(r.cuerpo.indexOf("Lo que corre solo") < r.cuerpo.indexOf("Lo que sale de esta Mac"), "the panel sits after «Lo que corre solo»");
    const panel = panelDe(r.cuerpo);
    assert.deepEqual([...panel.matchAll(/data-salida="([^"]+)"/g)].map((m) => m[1]), REGISTRO_DE_SALIDAS.map((s) => s.id));
    assert.match(panel, /Nada sale de esta Mac por su cuenta/);
    assert.match(panel, /Todavía no hay registro de que haya salido nada por aquí/);
    assert.doesNotMatch(panel, /<(form|button|input)\b/);
    // «Va hacia: …» adds its own period: an entry that ends in one read «(Tailscale)..» on the screen.
    assert.doesNotMatch(panel.replace(/<[^>]+>/g, ""), /\.\./);
  });
});

test("Tu registro with the private door open says «hay una puerta abierta» (not that something leaves by itself) and names that row as open", async () => {
  await conRegistro("encendida", (r) => {
    const panel = panelDe(r.cuerpo);
    assert.match(panel, /hay una puerta abierta/);
    assert.doesNotMatch(panel, /Nada sale de esta Mac por su cuenta ahora/);
    assert.match(/data-salida="puerta-del-hogar"[\s\S]*?<\/li>/.exec(panel)?.[0] ?? "", /Abierta/);
  }, { serve: serveDeUtileria({ hogar: true }) });
});

test("when the door cannot be read the panel does not claim that nothing leaves", async () => {
  await conRegistro("desconocida", (r) => {
    const panel = panelDe(r.cuerpo);
    assert.match(panel, /No pude comprobar todo/);
    assert.doesNotMatch(panel, /Nada sale de esta Mac por su cuenta/);
  });
});

const sesionDeTelefono = (n, ultima) => ({ id: `s${n}`, hash_token: "a".repeat(63) + String(n), nodo_id: `nodo${n}`, nodo_nombre: `telefono-${n}`, ip: `100.64.0.${n}`, creada: "2026-09-01T10:00:00Z", ultima_vez: ultima, vence: "2026-12-01T10:00:00Z", whois_en: null, revocada_en: null, revocada_motivo: null, revisar_en: null });
const filaDe = (panel, id) => new RegExp(`data-salida="${id}"[\\s\\S]*?</li>`).exec(panel)?.[0] ?? "";

test("Tu registro with populated sources: each row shows the date its OWN source holds, and the rejected send and the older use do not count", async () => {
  const sembrar = (dir) => {
    const b = abrirBitacora({ dir: join(dir, "asesor") });
    const huella = `hmac-sha256:${"b".repeat(64)}`;
    b.anotar(lineaDeBitacora({ ahora: new Date("2026-10-01T16:00:00Z"), herramienta: null, resultado: "emitido", huella, n_mes: 1 }));
    b.anotar(lineaDeBitacora({ ahora: new Date("2026-10-05T16:00:00Z"), herramienta: null, resultado: "emitido", huella, n_mes: 2 }));
    b.anotar(lineaDeBitacora({ ahora: new Date("2026-10-07T16:00:00Z"), herramienta: null, resultado: "rechazado", motivo: "tope-de-sobres-del-mes", n_mes: 2 }));
    mkdirSync(join(dir, "data", "tablero"), { recursive: true });
    escribirSesiones(join(dir, "data", "tablero", "sesiones.json"), [sesionDeTelefono(1, "2026-10-02T09:00:00Z"), sesionDeTelefono(2, "2026-10-04T09:00:00Z")]);
  };
  await conRegistro("encendida", (r) => {
    const panel = panelDe(r.cuerpo);
    assert.match(filaDe(panel, "asesor"), new RegExp(`Último sobre registrado en esta instalación: ${horaLocal("2026-10-05T16:00:00Z")}`));
    assert.doesNotMatch(filaDe(panel, "asesor"), new RegExp(horaLocal("2026-10-07T16:00:00Z")));
    assert.match(filaDe(panel, "puerta-del-tablero"), new RegExp(`Último uso anotado en esta instalación: ${horaLocal("2026-10-04T09:00:00Z")}`));
    assert.match(filaDe(panel, "puerta-del-tablero"), /Abierta/);
    assert.match(filaDe(panel, "puerta-del-hogar"), /Abierta/);
    assert.match(panel, /hay una puerta abierta/);
  }, { escuchaTablero: "receptor", serve: serveDeUtileria({ hogar: true, tablero: true }), sembrar });
});

test("Tu registro with unreadable sources says it could not read them, and an unreadable offer is not dated", async () => {
  const sembrar = (dir) => {
    mkdirSync(join(dir, "asesor"), { recursive: true });
    writeFileSync(join(dir, "asesor", "bitacora.jsonl"), "esto no es una línea de bitácora\n");
    mkdirSync(join(dir, "data", "tablero"), { recursive: true });
    writeFileSync(join(dir, "data", "tablero", "sesiones.json"), "{no es json");
    writeFileSync(join(dir, "data", "version-oferta.json"), "{no es json");
  };
  await conRegistro("apagada", (r) => {
    const panel = panelDe(r.cuerpo);
    assert.match(filaDe(panel, "asesor"), /No pude leer cuándo fue la última vez/);
    assert.match(filaDe(panel, "puerta-del-tablero"), /No pude leer cuándo fue la última vez/);
    assert.match(filaDe(panel, "version"), /No hay una comprobación guardada que pueda leer/);
    assert.doesNotMatch(filaDe(panel, "version"), /finco no guarda cuándo ocurrió/);
  }, { sembrar });
});

test("a door is open only when OUR receiver listens AND Serve publishes the port only toward it with no Funnel; a question that failed or a foreign rule is never «apagada» or private", () => {
  const serve = (o, puerto = 8095) => estadoDeServe(serveDeUtileria(o), puerto);
  assert.equal(estadoDeUnaPuerta("si", serve({ tablero: true })), "encendida");
  assert.equal(estadoDeUnaPuerta("no", serve({})), "apagada");
  assert.equal(estadoDeUnaPuerta("si", serve({})), "apagada", "a listener nobody publishes is local");
  assert.equal(estadoDeUnaPuerta("no", serve({ tablero: true })), "desconocida", "a rule with nobody behind it is an alarm, not a closed door");
  assert.equal(estadoDeUnaPuerta("si", serve({ tablero: true, destinoTablero: "10.0.0.5:22" })), "desconocida", "a rule toward another destination is not asserted private");
  assert.equal(estadoDeUnaPuerta("si", serve({ tablero: true, funnel: true })), "desconocida", "Funnel on any entry: no private network is asserted");
  assert.equal(estadoDeUnaPuerta("otro", serve({ tablero: true })), "desconocida");
  assert.equal(estadoDeUnaPuerta("?", serve({})), "desconocida");
  assert.equal(estadoDeUnaPuerta("no", { publicado: "?", local: null, funnel: "?" }), "desconocida");
  assert.equal(estadoDeUnaPuerta("si", serve({ hogar: true }, 8094)), "encendida", "the same rule for the hogar port");
  // The receiver `scripts/tablero-siempre.sh` starts, as its command line reads:
  assert.equal(esReceptorDelTablero("node scripts/onboarding-formulario.mjs --tablero --puerto 8095 --db data/x.sqlite"), true);
  assert.equal(esReceptorDelTablero("node scripts/onboarding-formulario.mjs --hogar --puerto 8094"), false);
  assert.equal(esReceptorDelTablero("node scripts/tablero-telefono.mjs serve --puerto 8095"), false);
});

const estadoDeFila = (panel, id) => /sal-estado[^>]*>([^<]*)</.exec(filaDe(panel, id))?.[1];

test("both doors are read from their own listener and from what Serve says of their own port, through stand-in programs", async () => {
  const caso = async (puerta, red, esperado) => conRegistro(puerta, (r) => {
    const panel = panelDe(r.cuerpo);
    assert.deepEqual([estadoDeFila(panel, "puerta-del-hogar"), estadoDeFila(panel, "puerta-del-tablero")], esperado, JSON.stringify(red));
    if (esperado.includes(NO_SE)) assert.doesNotMatch(panel, /Nada sale de esta Mac por su cuenta/);
  }, red);
  const ABIERTA = "Abierta: los teléfonos pueden pedir; sale algo sólo cuando piden", APAGADA = "Apagada", NO_SE = "No pude comprobar si está encendida";
  await caso("encendida", { serve: serveDeUtileria({ hogar: true }) }, [ABIERTA, APAGADA]);
  await caso("apagada", { escuchaTablero: "receptor", serve: serveDeUtileria({ tablero: true }) }, [APAGADA, ABIERTA]);
  await caso("encendida", { serve: JSON.stringify({ TCP: { 8094: {} } }) }, [NO_SE, APAGADA]);
  await caso("encendida", { serve: serveDeUtileria({}) }, [APAGADA, APAGADA]);
  for (const malformed of [[], { unexpected: {} }, { TCP: [] }, { Web: false }, { Foreground: { one: null } }, { AllowFunnel: { site: "false" } }]) {
    await caso("encendida", { serve: JSON.stringify(malformed) }, [NO_SE, NO_SE]);
  }
  await caso("encendida", { serve: serveDeUtileria({ hogar: true, destinoHogar: "10.0.0.5:22" }) }, [NO_SE, APAGADA]);
  await caso("encendida", { escuchaTablero: "receptor", serve: serveDeUtileria({ hogar: true, tablero: true, funnel: true }) }, [NO_SE, NO_SE]);
  await caso("ocupada", { escuchaTablero: "otro", serve: serveDeUtileria({ hogar: true, tablero: true }) }, [NO_SE, NO_SE]);
  await caso("encendida", { escuchaTablero: "error", serve: null }, [NO_SE, NO_SE]);
});

test("the second household's door is read from its own port (8194): listener and Serve, never from the first door's", async () => {
  await conRegistro("apagada", (r) => {
    const panel = panelDe(r.cuerpo);
    assert.equal(estadoDeFila(panel, "puerta-del-hogar"), "Apagada");
    assert.equal(estadoDeFila(panel, "puerta-del-hogar-2"), "Abierta: los teléfonos pueden pedir; sale algo sólo cuando piden");
  }, { escuchaHogar2: "receptor", serve: serveDeUtileria({ hogar2: true }), hogares: { yo: 1, otra: 2 } });
  await conRegistro("encendida", (r) => {
    const panel = panelDe(r.cuerpo);
    assert.equal(estadoDeFila(panel, "puerta-del-hogar"), "Abierta: los teléfonos pueden pedir; sale algo sólo cuando piden");
    assert.equal(estadoDeFila(panel, "puerta-del-hogar-2"), "Apagada");
  }, { serve: serveDeUtileria({ hogar: true }) });
});

test("each window reads the OTHER door by the folder the Mac's list gives that row: a properly published door is never «desconocida» from the other window", async () => {
  const ABIERTA = "Abierta: los teléfonos pueden pedir; sale algo sólo cuando piden";
  // The window is row 1; row 2's receiver runs the script of its own folder.
  await conRegistro("encendida", (r) => {
    const panel = panelDe(r.cuerpo);
    assert.equal(estadoDeFila(panel, "puerta-del-hogar"), ABIERTA);
    assert.equal(estadoDeFila(panel, "puerta-del-hogar-2"), ABIERTA);
  }, { escuchaHogar2: "receptor", serve: serveDeUtileria({ hogar: true, hogar2: true }), hogares: { yo: 1, otra: 2 } });
  // The window is row 2; row 1's receiver runs the script of the other folder.
  await conRegistro("encendida", (r) => {
    const panel = panelDe(r.cuerpo);
    assert.equal(estadoDeFila(panel, "puerta-del-hogar-2"), ABIERTA);
    assert.equal(estadoDeFila(panel, "puerta-del-hogar"), ABIERTA);
  }, { escuchaHogar2: "receptor", serve: serveDeUtileria({ hogar: true, hogar2: true }), hogares: { yo: 2, otra: 1 } });
  // A receiver of the other row that runs from a folder the list does not name is a stranger's program, not that door.
  await conRegistro("apagada", (r) => {
    assert.notEqual(estadoDeFila(panelDe(r.cuerpo), "puerta-del-hogar-2"), ABIERTA);
  }, { escuchaHogar2: "receptor", serve: serveDeUtileria({ hogar2: true }), hogares: { yo: 1, otra: 2 }, carpetaAjena: true });
});

test("a phone of the hogar door and the version offers reach their rows with their own dates", async () => {
  const oferta = (dir, extra) => {
    mkdirSync(join(dir, "data"), { recursive: true });
    writeFileSync(join(dir, "data", "version-instalada.json"), JSON.stringify({ formato: 1, fase: "instalada", actual: { version: "v1.0.2", commit: "a".repeat(40) }, anterior: null, servicios: [], instalada_en: "2026-09-20T18:00:00Z" }), { mode: 0o600 });
    writeFileSync(join(dir, "data", "version-oferta.json"), JSON.stringify({ formato: 1, actual: { version: "v1.0.2", commit: "a".repeat(40) }, puede_volver: false, omitidas: [], modo: "paquete", ...extra }), { mode: 0o600 });
  };
  const sembrarTelefono = (dir) => {
    const hogar = join(dir, "data", "hogar");
    guardarPersonas(hogar, [{ login: "titular@ejemplo.invalid", persona: "titular", nombre: "Titular", rol: "capitan" }]);
    escribirSesiones(rutasDePersona(hogar, "titular").sesiones, [sesionDeTelefono(1, "2026-10-06T07:30:00Z")]);
  };
  await conRegistro("encendida", (r) => {
    const panel = panelDe(r.cuerpo);
    assert.match(filaDe(panel, "version"), new RegExp(`Última comprobación guardada[^:]*: ${horaLocal("2026-10-03T08:00:00Z")}`));
    assert.match(filaDe(panel, "puerta-del-hogar"), new RegExp(`Último uso de un teléfono: ${horaLocal("2026-10-06T07:30:00Z")}`));
  }, { serve: serveDeUtileria({ hogar: true }), sembrar: (dir) => { oferta(dir, { estado: "al-dia", leida_en: "2026-10-03T08:00:00Z" }); sembrarTelefono(dir); } });
  await conRegistro("apagada", (r) => {
    const fila = filaDe(panelDe(r.cuerpo), "version");
    assert.match(fila, new RegExp(`Último intento guardado: ${horaLocal("2026-10-04T08:00:00Z")}; no consta que haya llegado una respuesta`));
    assert.doesNotMatch(fila, /finco no guarda cuándo ocurrió/);
  }, { sembrar: (dir) => oferta(dir, { estado: "no-leida", leida_en: "2026-10-04T08:00:00Z" }) });
  await conRegistro("apagada", (r) => {
    assert.match(filaDe(panelDe(r.cuerpo), "version"), /No hay una comprobación guardada que pueda leer/);
  }, { sembrar: (dir) => oferta(dir, { estado: "sin-fuente", leida_en: "2026-10-04T08:00:00Z" }) });
});

// «Aparatos» asks Tailscale who of the household is on the network, and this Mac's own account while the captain is not on
// the list; the panel shows neither, so it reads only the door and the paired devices and never waits on that question.
test("the panel reads the door and the paired phones without asking Tailscale who is on the network", async () => {
  const preguntas = [];
  const aparatos = {
    cuentasEnLaRed: async () => { preguntas.push("cuentasEnLaRed"); return new Set(); },
    cuentaPropia: async () => { preguntas.push("cuentaPropia"); return null; },
  };
  // A sibling and no captain on the list: «Aparatos» would ask both questions.
  const sembrar = (dir) => {
    const hogar = join(dir, "data", "hogar");
    guardarPersonas(hogar, [{ login: "hermana@ejemplo.invalid", persona: "hermana", nombre: "Hermana", rol: "lectura" }]);
    escribirSesiones(rutasDePersona(hogar, "hermana").sesiones, [sesionDeTelefono(1, "2026-10-06T07:30:00Z")]);
  };
  await conRegistro("encendida", (r) => {
    const fila = filaDe(panelDe(r.cuerpo), "puerta-del-hogar");
    assert.match(fila, /Abierta/);
    assert.match(fila, new RegExp(`Último uso de un teléfono: ${horaLocal("2026-10-06T07:30:00Z")}`));
  }, { serve: serveDeUtileria({ hogar: true }), sembrar, aparatos });
  assert.deepEqual(preguntas, []);
});

// The panel reads the already-loaded junta through the same status request as the adjacent controls.
test("the advisor row reports a loaded junta", async () => {
  await conRegistro("apagada", r => assert.match(estadoDeFila(panelDe(r.cuerpo), "asesor"), /Encendida/), { junta: true });
});

test('board activity distinguishes an empty file, an undated use and a mixed history', async () => {
  const known = '2026-10-04T09:00:00Z';
  for (const [dates, expected] of [
    [[], 'Todavía no hay registro'],
    [['ilegible'], 'Hay actividad sin fecha legible'],
    [[known, '2026-02-30T09:00:00Z', '2026-10-04T08:30:00Z'], `Fecha más reciente que pude leer: ${horaLocal(known)}`],
  ]) {
    await conRegistro('apagada', r => {
      const row = filaDe(panelDe(r.cuerpo), 'puerta-del-tablero');
      assert.ok(row.includes(expected), expected);
      if (dates.length) {
        assert.ok(row.includes('Hay actividad sin fecha legible'));
        assert.doesNotMatch(row, /Todavía no hay registro|Último uso de un teléfono:/);
      }
    }, { sembrar(dir) {
      mkdirSync(join(dir, 'data', 'tablero'), { recursive: true });
      escribirSesiones(join(dir, 'data', 'tablero', 'sesiones.json'), dates.map((date, i) => sesionDeTelefono(i + 1, date)));
    } });
  }
});
