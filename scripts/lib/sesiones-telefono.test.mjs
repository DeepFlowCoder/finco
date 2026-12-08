// Tests del JUEZ DE SESIÓN de la puerta permanente (`lib/sesiones-telefono.mjs`, SPEC-tablero§14-J-3).
//
// PURO: todo en memoria, con el reloj, el token, el id y el `whois` inyectados. Cada motivo del
// vocabulario cerrado tiene su prueba, y cada guard su sabotaje en
// `tests/herramientas/falsar-sesiones-telefono.sh` (por el NOMBRE de la prueba que debe ponerse roja).
//
// Nodos, IPs y nombres SINTÉTICOS (100.64.0.0/10 es el rango de la tailnet; nada real).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  abrirVentana, ventanaVigente, enrolar, juzgarSesion, revocar, revocarPorToken, reemplazarPorToken, caducidad, estadoDeSesion,
  listarSesiones, validarArchivoSesiones, archivoDeSesiones, hashDe, hashesIguales, normalizarCodigo, leerCookie,
  sortearToken, sortearId,
  MOTIVOS_DE_SESION, MOTIVOS_DE_REVOCACION, VIDA_ABSOLUTA_DIAS, VIDA_SIN_USO_DIAS, VENTANA_SEGUNDOS,
  MAX_FALLOS_VENTANA, WHOIS_CADA_SEGUNDOS, COOKIE_TELEFONO,
} from "./sesiones-telefono.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FUENTE = readFileSync(join(HERE, "sesiones-telefono.mjs"), "utf8");

const T0 = Date.parse("2026-10-07T12:00:00.000Z");
const MIN = 60_000;
const HORA = 3_600_000;
const DIA = 86_400_000;
const CODIGO = "ABCDEFGH";
const TOKEN = "token-sintetico-del-telefono-0123456789abcdef";
const IP = "100.64.0.2";
const OTRA_IP = "100.64.0.9";
const NODO = { id: "nodo-telefono", nombre: "telefono-sint" };
const quienEs = (ip) => (ip === IP ? NODO : ip === OTRA_IP ? { id: "nodo-otro", nombre: "otro-sint" } : null);

/** Enrola UNA sesión limpia a T0 y devuelve la lista. */
function enrolada({ ahora = T0, token = TOKEN, id = "s1", sesiones = [] } = {}) {
  const ventana = abrirVentana({ codigo: CODIGO, ahora });
  const r = enrolar({ ventana, tecleado: CODIGO, ip: IP, quienEs, sesiones, ahora, token, id });
  assert.equal(r.ok, true, "el control positivo enrola");
  return r.sesiones;
}
const juzgar = (sesiones, extra = {}) => juzgarSesion({ sesiones, token: TOKEN, ip: IP, quienEs, ahora: T0 + MIN, ...extra });

// ─── 0 · el contrato ──────────────────────────────────────────────────────────────────────

test("§SESION-0 · el contrato del modo: 90 días absolutos, 30 sin uso, ventana de 2 min, 3 fallos, whois por hora (D-B)", () => {
  assert.equal(VIDA_ABSOLUTA_DIAS, 90);
  assert.equal(VIDA_SIN_USO_DIAS, 30);
  assert.equal(VENTANA_SEGUNDOS, 120);
  assert.equal(MAX_FALLOS_VENTANA, 3);
  assert.equal(WHOIS_CADA_SEGUNDOS, 3600);
  assert.equal(COOKIE_TELEFONO, "tablero_sesion");
});

test("§SESION-0b · el vocabulario es CERRADO: los ocho de §14-J-3 + `nodo-desconocido` (aclaración 2026-10-07) + `otro-nodo` (FIC-128, ventana de un nodo)", () => {
  assert.deepEqual(Object.keys(MOTIVOS_DE_SESION).sort(), [
    "codigo-incorrecto", "dispositivo-distinto", "nodo-cambio", "nodo-desconocido", "otro-nodo", "sesion-caducada",
    "sesion-revocada", "sin-sesion", "sin-ventana", "ventana-cerrada",
  ]);
  for (const [k, v] of Object.entries(MOTIVOS_DE_SESION)) assert.ok(v.length > 10, k);
  assert.ok(Object.isFrozen(MOTIVOS_DE_SESION));
  assert.deepEqual(Object.keys(MOTIVOS_DE_REVOCACION).sort(), ["nodo-cambio", "reemplazada", "revocar", "salir"]);
  // Todo motivo que el JUEZ devuelve está en el vocabulario (por sintaxis; la validación del
  // archivo, al final, tiene los suyos: lanzan, no se le muestran al teléfono).
  const JUEZ = FUENTE.slice(0, FUENTE.indexOf("// ── El archivo"));
  const devueltos = new Set([...JUEZ.matchAll(/motivo: "([a-z-]+)"/g), ...JUEZ.matchAll(/no\("([a-z-]+)"/g)].map((m) => m[1]));
  for (const m of devueltos) {
    assert.ok(Object.hasOwn(MOTIVOS_DE_SESION, m) || Object.hasOwn(MOTIVOS_DE_REVOCACION, m), `motivo fuera del vocabulario: ${m}`);
  }
});

test("§SESION-0c · PURO: no importa disco, red ni procesos; sólo `node:crypto`", () => {
  const imports = [...FUENTE.matchAll(/^import [^;]*? from "([^"]+)";/gms)].map((m) => m[1]);
  assert.deepEqual(imports, ["node:crypto"]);
  assert.doesNotMatch(FUENTE, /Date\.now\(\)|new Date\(\)/, "el reloj entra inyectado (`ahora`), jamás se lee acá");
  assert.throws(() => juzgarSesion({ sesiones: [], token: TOKEN, ip: IP }), /ahora/);
});

// ─── 1 · la ventana y el enrolamiento ─────────────────────────────────────────────────────

test("§SESION-1 · la ventana guarda el HASH del código, vence a los 2 minutos y no vale vencida", () => {
  const v = abrirVentana({ codigo: "abcd-efgh", ahora: T0 });
  assert.equal(v.hash_codigo, hashDe(CODIGO));
  assert.ok(!JSON.stringify(v).includes(CODIGO), "el código en claro no se guarda");
  assert.equal(v.fallos, 0);
  assert.equal(ventanaVigente(v, T0 + VENTANA_SEGUNDOS * 1000 - 1), true);
  assert.equal(ventanaVigente(v, T0 + VENTANA_SEGUNDOS * 1000), false);
  assert.equal(ventanaVigente(null, T0), false);
  assert.equal(ventanaVigente({ ...v, hash_codigo: "no-es-un-hash" }, T0), false);
  assert.throws(() => abrirVentana({ codigo: " - ", ahora: T0 }));
});

test("§SESION-2 · ENROLAR: el código bueno consume la ventana y crea la sesión ATADA al nodo y a su IP", () => {
  const ventana = abrirVentana({ codigo: CODIGO, ahora: T0 });
  const r = enrolar({ ventana, tecleado: "abcd efgh", ip: IP, quienEs, sesiones: [], ahora: T0, token: TOKEN, id: "s1" });
  assert.equal(r.ok, true);
  assert.equal(r.ventana, null, "la ventana se CONSUME: es de un solo uso");
  assert.equal(r.token, TOKEN);
  assert.equal(r.sesiones.length, 1);
  const s = r.sesion;
  assert.equal(s.nodo_id, NODO.id);
  assert.equal(s.nodo_nombre, NODO.nombre);
  assert.equal(s.ip, IP);
  assert.equal(s.creada, new Date(T0).toISOString());
  assert.equal(s.vence, new Date(T0 + 90 * DIA).toISOString());
  assert.equal(s.revocada_en, null);
});

test("§SESION-3 · EN CLARO JAMÁS: la sesión guarda el sha256 del token y ningún campo lo lleva en claro", () => {
  const [s] = enrolada();
  assert.equal(s.hash_token, hashDe(TOKEN));
  for (const [k, v] of Object.entries(s)) assert.ok(!String(v).includes(TOKEN), `el campo ${k} lleva el token en claro`);
  assert.ok(!JSON.stringify(archivoDeSesiones([s])).includes(TOKEN));
  assert.deepEqual(validarArchivoSesiones(archivoDeSesiones([s])), { ok: true, sesiones: [s] });
  // Un archivo con el token en claro (un campo fuera del contrato) no se acepta.
  assert.equal(validarArchivoSesiones(archivoDeSesiones([{ ...s, token: TOKEN }])).ok, false);
});

test("§SESION-4 · `sin-ventana`: sin ventana, o vencida, no se enrola NI cuenta como fallo", () => {
  const sin = enrolar({ ventana: null, tecleado: CODIGO, ip: IP, quienEs, sesiones: [], ahora: T0 });
  assert.deepEqual([sin.ok, sin.motivo, sin.ventana], [false, "sin-ventana", null]);
  const ventana = abrirVentana({ codigo: CODIGO, ahora: T0 });
  const vencida = enrolar({ ventana, tecleado: CODIGO, ip: IP, quienEs, sesiones: [], ahora: T0 + 3 * MIN });
  assert.deepEqual([vencida.ok, vencida.motivo, vencida.ventana], [false, "sin-ventana", null]);
  assert.equal(vencida.sesiones.length, 0);
});

test("§SESION-5 · DE UN SOLO USO: con la ventana consumida, el mismo código no enrola un segundo dispositivo", () => {
  const ventana = abrirVentana({ codigo: CODIGO, ahora: T0 });
  const r1 = enrolar({ ventana, tecleado: CODIGO, ip: IP, quienEs, sesiones: [], ahora: T0, token: TOKEN });
  const r2 = enrolar({ ventana: r1.ventana, tecleado: CODIGO, ip: OTRA_IP, quienEs, sesiones: r1.sesiones, ahora: T0 + 1000 });
  assert.deepEqual([r2.ok, r2.motivo], [false, "sin-ventana"]);
  assert.equal(r2.sesiones.length, 1);
});

test("§SESION-6 · TRES FALLOS CIERRAN LA VENTANA: `codigo-incorrecto` ×2 (con cuántos quedan) y al tercero `ventana-cerrada`", () => {
  let ventana = abrirVentana({ codigo: CODIGO, ahora: T0 });
  const a = enrolar({ ventana, tecleado: "ZZZZZZZZ", ip: IP, quienEs, sesiones: [], ahora: T0 });
  assert.deepEqual([a.motivo, a.quedan, a.ventana.fallos], ["codigo-incorrecto", 2, 1]);
  ventana = a.ventana;
  const b = enrolar({ ventana, tecleado: "ZZZZZZZZ", ip: IP, quienEs, sesiones: [], ahora: T0 });
  assert.deepEqual([b.motivo, b.quedan, b.ventana.fallos], ["codigo-incorrecto", 1, 2]);
  const c = enrolar({ ventana: b.ventana, tecleado: "ZZZZZZZZ", ip: IP, quienEs, sesiones: [], ahora: T0 });
  assert.deepEqual([c.ok, c.motivo, c.ventana], [false, "ventana-cerrada", null], "el tercero CIERRA la ventana");
  assert.equal(c.apagar, undefined, "cerrar la ventana no apaga nada");
  // Y ni el código bueno la reabre: sin ventana no hay a qué teclearle.
  const d = enrolar({ ventana: c.ventana, tecleado: CODIGO, ip: IP, quienEs, sesiones: [], ahora: T0 });
  assert.equal(d.motivo, "sin-ventana");
  // Una ventana que alguien dejara en disco con 3 fallos tampoco vale.
  assert.equal(ventanaVigente({ ...ventana, fallos: MAX_FALLOS_VENTANA }, T0), false);
});

test("§SESION-7 · `nodo-desconocido` al ENROLAR: sin IP o sin whois, 403 sin consumir la ventana ni contar un fallo", () => {
  const ventana = abrirVentana({ codigo: CODIGO, ahora: T0 });
  let llamadas = 0;
  const contador = (ip) => { llamadas += 1; return quienEs(ip); };
  for (const [ip, qe] of [[null, contador], ["", contador], ["100.64.0.77", contador], [IP, undefined], [IP, () => ({ nombre: "sin-id" })]]) {
    const r = enrolar({ ventana, tecleado: CODIGO, ip, quienEs: qe, sesiones: [], ahora: T0 });
    assert.deepEqual([r.ok, r.motivo], [false, "nodo-desconocido"], `ip=${ip}`);
    assert.equal(r.ventana, ventana, "la ventana queda COMO ESTABA (ni consumida ni con un fallo más)");
    assert.equal(r.sesiones.length, 0);
  }
  // whois se pregunta sólo DESPUÉS de que el código es bueno (y nunca sin IP).
  const malo = enrolar({ ventana, tecleado: "ZZZZZZZZ", ip: IP, quienEs: contador, sesiones: [], ahora: T0 });
  assert.equal(malo.motivo, "codigo-incorrecto");
  assert.equal(llamadas, 1, "sólo la IP desconocida con código bueno llegó a preguntar");
});

// ─── 2 · juzgar una petición ──────────────────────────────────────────────────────────────

test("§SESION-8 · CONTROL POSITIVO: el token del dispositivo, desde su IP, abre; y se anota la última vez", () => {
  const sesiones = enrolada();
  const r = juzgar(sesiones);
  assert.deepEqual([r.ok, r.motivo, r.cambio], [true, null, true]);
  assert.equal(r.sesiones[0].ultima_vez, new Date(T0 + MIN).toISOString());
  assert.equal(r.sesiones[0].creada, sesiones[0].creada, "lo demás no se toca");
});

test("§SESION-9 · `sin-sesion`: sin cookie, vacía, o con un token que no es de nadie", () => {
  const sesiones = enrolada();
  for (const token of [null, undefined, "", "otro-token", hashDe(TOKEN)]) {
    const r = juzgar(sesiones, { token });
    assert.deepEqual([r.ok, r.motivo, r.cambio], [false, "sin-sesion", false], String(token));
  }
  assert.equal(juzgar([], {}).motivo, "sin-sesion");
});

test("§SESION-10 · DISPOSITIVO DISTINTO: la misma cookie desde OTRA IP ⇒ `dispositivo-distinto` y la sesión se marca para revisar", () => {
  const sesiones = enrolada();
  const r = juzgar(sesiones, { ip: OTRA_IP });
  assert.deepEqual([r.ok, r.motivo, r.cambio], [false, "dispositivo-distinto", true]);
  assert.equal(r.sesiones[0].revisar_en, new Date(T0 + MIN).toISOString());
  assert.equal(r.sesiones[0].revocada_en, null, "se marca, no se revoca");
  assert.equal(r.sesiones[0].ultima_vez, sesiones[0].ultima_vez, "la petición ajena no cuenta como uso");
  assert.equal(listarSesiones(r.sesiones, T0 + MIN)[0].revisar, true);
});

test("§SESION-11 · `nodo-desconocido` con sesión: sin IP (una petición local) no usa la sesión, y no se marca nada", () => {
  const sesiones = enrolada();
  for (const ip of [null, undefined, " "]) {
    const r = juzgar(sesiones, { ip });
    assert.deepEqual([r.ok, r.motivo, r.cambio], [false, "nodo-desconocido", false]);
  }
});

test("§SESION-12 · CADUCIDAD ABSOLUTA: a los 90 días del enrolamiento, aunque se use todos los días", () => {
  let sesiones = enrolada();
  // Se usa cada 10 días: el reloj sin uso nunca la mata, el absoluto sí.
  for (let d = 10; d < 90; d += 10) {
    const r = juzgar(sesiones, { ahora: T0 + d * DIA, quienEs });
    assert.equal(r.ok, true, `día ${d}`);
    sesiones = r.sesiones;
  }
  const antes = juzgar(sesiones, { ahora: T0 + 90 * DIA - 1 });
  assert.equal(antes.ok, true);
  const r = juzgar(antes.sesiones, { ahora: T0 + 90 * DIA });
  assert.deepEqual([r.ok, r.motivo, r.cual], [false, "sesion-caducada", "absoluta"]);
  assert.equal(caducidad(antes.sesiones[0], T0 + 90 * DIA).cual, "absoluta");
});

test("§SESION-13 · CADUCIDAD SIN USO: 30 días sin una petición aceptada la matan, aunque falten 60 para la absoluta", () => {
  const sesiones = enrolada();
  assert.equal(juzgar(sesiones, { ahora: T0 + 30 * DIA - 1 }).ok, true);
  const r = juzgar(sesiones, { ahora: T0 + 30 * DIA });
  assert.deepEqual([r.ok, r.motivo, r.cual], [false, "sesion-caducada", "sin-uso"]);
  // Una fecha ilegible caduca (fail-closed).
  assert.equal(caducidad({ ...sesiones[0], ultima_vez: "ayer" }, T0).caducada, true);
  assert.equal(estadoDeSesion(sesiones[0], T0 + 30 * DIA), "caducada");
});

test("§SESION-14 · `sesion-revocada`: una sesión revocada no abre, y se dice ANTES que el dispositivo o la caducidad", () => {
  const sesiones = enrolada();
  const { sesiones: revocadas, revocadas: n } = revocar({ sesiones, cual: "s1", motivo: "revocar", ahora: T0 + 1000 });
  assert.equal(n, 1);
  for (const extra of [{}, { ip: OTRA_IP }, { ahora: T0 + 200 * DIA }]) {
    assert.equal(juzgar(revocadas, extra).motivo, "sesion-revocada");
  }
});

test("§SESION-15 · `nodo-cambio`: si whois dice que esa IP ya es OTRO nodo, la sesión se REVOCA", () => {
  const sesiones = enrolada();
  const traidor = (ip) => (ip === IP ? { id: "nodo-impostor", nombre: "x" } : null);
  const r = juzgar(sesiones, { quienEs: traidor, ahora: T0 + HORA });
  assert.deepEqual([r.ok, r.motivo, r.cambio], [false, "nodo-cambio", true]);
  assert.equal(r.sesiones[0].revocada_motivo, "nodo-cambio");
  assert.equal(juzgar(r.sesiones, { ahora: T0 + HORA + 1 }).motivo, "sesion-revocada");
});

test("§SESION-16 · WHOIS una vez por hora: antes de la hora no se pregunta; a la hora sí, y se anota", () => {
  const sesiones = enrolada();
  let llamadas = 0;
  const contador = (ip) => { llamadas += 1; return quienEs(ip); };
  const a = juzgar(sesiones, { quienEs: contador, ahora: T0 + HORA - 1 });
  assert.equal(a.ok, true);
  assert.equal(llamadas, 0, "dentro de la hora no se repite whois");
  const b = juzgar(a.sesiones, { quienEs: contador, ahora: T0 + HORA });
  assert.equal(b.ok, true);
  assert.equal(llamadas, 1);
  assert.equal(b.sesiones[0].whois_en, new Date(T0 + HORA).toISOString());
});

test("§SESION-17 · `nodo-desconocido` al RECONFIRMAR: whois sin respuesta niega ESA petición, NO revoca, y reintenta en la siguiente", () => {
  const sesiones = enrolada();
  const caido = () => null;
  const r = juzgar(sesiones, { quienEs: caido, ahora: T0 + HORA });
  assert.deepEqual([r.ok, r.motivo, r.cambio], [false, "nodo-desconocido", false]);
  assert.equal(r.sesiones[0].revocada_en, null);
  // Sin resolvedor tampoco se le cree (fail-closed).
  assert.equal(juzgar(sesiones, { quienEs: undefined, ahora: T0 + HORA }).motivo, "nodo-desconocido");
  // La siguiente, con whois de vuelta, abre.
  assert.equal(juzgar(r.sesiones, { ahora: T0 + HORA + 1 }).ok, true);
});

// ─── 3 · revocar ──────────────────────────────────────────────────────────────────────────

test("§SESION-18 · REVOCAR no borra: marca fecha y motivo; `todo` revoca las vivas y respeta las ya revocadas", () => {
  let sesiones = enrolada();
  sesiones = enrolada({ sesiones, token: "token-dos", id: "s2" });
  const r1 = revocar({ sesiones, cual: "s1", motivo: "revocar", ahora: T0 + 1000 });
  assert.equal(r1.sesiones.length, 2, "no se borra");
  assert.equal(r1.sesiones[0].revocada_motivo, "revocar");
  assert.equal(r1.sesiones[1].revocada_en, null);
  const r2 = revocar({ sesiones: r1.sesiones, cual: "todo", motivo: "revocar", ahora: T0 + 2000 });
  assert.equal(r2.revocadas, 1);
  assert.equal(r2.sesiones[0].revocada_en, new Date(T0 + 1000).toISOString(), "lo ya revocado conserva su fecha");
  assert.throws(() => revocar({ sesiones, cual: "s1", motivo: "porque-si", ahora: T0 }), /motivo/);
  assert.throws(() => revocar({ sesiones, cual: "", motivo: "revocar", ahora: T0 }));
  assert.deepEqual(listarSesiones(r2.sesiones, T0).map((f) => f.estado), ["revocada", "revocada"]);
});

test("§SESION-19 · SALIR revoca la sesión de ESE token (motivo `salir`) y sólo esa", () => {
  let sesiones = enrolada();
  sesiones = enrolada({ sesiones, token: "token-dos", id: "s2" });
  const r = revocarPorToken({ sesiones, token: TOKEN, ahora: T0 + 1000 });
  assert.equal(r.revocadas, 1);
  assert.equal(r.sesiones[0].revocada_motivo, "salir");
  assert.equal(r.sesiones[1].revocada_en, null);
  assert.equal(revocarPorToken({ sesiones, token: "de-nadie", ahora: T0 }).revocadas, 0);
});

test("§SESION-19b · RE-EMPAREJAR reemplaza la sesión de ESE token, sólo si es del MISMO nodo", () => {
  let sesiones = enrolada();
  sesiones = enrolada({ sesiones, token: "token-dos", id: "s2" });
  const r = reemplazarPorToken({ sesiones, token: TOKEN, nodo_id: NODO.id, ahora: T0 + 1000 });
  assert.equal(r.revocadas, 1);
  assert.equal(r.sesiones[0].revocada_motivo, "reemplazada");
  assert.equal(r.sesiones[1].revocada_en, null, "la cookie del otro navegador del mismo nodo sigue viva");
  assert.deepEqual(listarSesiones(r.sesiones, T0 + 1000).map((f) => f.motivo), ["reemplazada", null]);
  assert.equal(reemplazarPorToken({ sesiones, token: TOKEN, nodo_id: "nodo-otro", ahora: T0 }).revocadas, 0, "de otro nodo no se toca");
  assert.equal(reemplazarPorToken({ sesiones, token: null, nodo_id: NODO.id, ahora: T0 }).revocadas, 0, "sin cookie no hay nada que reemplazar");
  assert.equal(reemplazarPorToken({ sesiones, token: "de-nadie", nodo_id: NODO.id, ahora: T0 }).revocadas, 0);
  const otra = reemplazarPorToken({ sesiones: r.sesiones, token: TOKEN, nodo_id: NODO.id, ahora: T0 + 2000 });
  assert.equal(otra.revocadas, 0);
  assert.equal(otra.sesiones[0].revocada_en, new Date(T0 + 1000).toISOString(), "lo ya revocado conserva su fecha");
  // Ya vencida, sigue siendo el mismo navegador: se marca para que la lista no la repita.
  assert.equal(reemplazarPorToken({ sesiones, token: TOKEN, nodo_id: NODO.id, ahora: T0 + 31 * DIA }).revocadas, 1);
});

// ─── 4 · utilidades ───────────────────────────────────────────────────────────────────────

test("§SESION-20 · tiempo constante: los hashes se comparan con `timingSafeEqual` y algo que no es hash no iguala", () => {
  assert.match(FUENTE, /timingSafeEqual\(Buffer\.from\(a, "hex"\), Buffer\.from\(b, "hex"\)\)/);
  assert.equal(hashesIguales(hashDe("x"), hashDe("x")), true);
  assert.equal(hashesIguales(hashDe("x"), hashDe("y")), false);
  assert.equal(hashesIguales("x", "x"), false);
  assert.equal(normalizarCodigo(" ab-cd efgh "), "ABCDEFGH");
  assert.equal(leerCookie(`a=1; ${COOKIE_TELEFONO}=xyz`, COOKIE_TELEFONO), "xyz");
  assert.notEqual(sortearToken(), sortearToken());
  assert.match(sortearId(), /^[0-9a-f]{12}$/);
});

test("§SESION-21 · el archivo: versión, ids únicos, hash de 64 hex, nodo e IP; lo demás se rechaza", () => {
  const [s] = enrolada();
  assert.equal(validarArchivoSesiones(null).ok, false);
  assert.equal(validarArchivoSesiones({ version: 99, sesiones: [] }).ok, false);
  assert.equal(validarArchivoSesiones(archivoDeSesiones([s, s])).ok, false, "id repetido");
  assert.equal(validarArchivoSesiones(archivoDeSesiones([{ ...s, hash_token: TOKEN }])).ok, false);
  assert.equal(validarArchivoSesiones(archivoDeSesiones([{ ...s, ip: "" }])).ok, false);
  assert.equal(validarArchivoSesiones(archivoDeSesiones([])).ok, true);
});
