// tanda: rapida
/**
 * scripts/lib/origen-local.test.mjs — el portero de «Los Huecos».
 *
 * Dos alcances, a propósito: el JUEZ se prueba acá (puro, sin puerto) y el CABLEADO por
 * SINTAXIS sobre el receptor — que es un CLI con un `createServer` dentro y no se puede
 * importar sin escuchar. La medición EN VIVO (Host forjado y Origin foráneo contra el puerto
 * de verdad) vive en `tests/herramientas/falsar-ops-huecos.sh`, bloque (10).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { peticionEsLocal, identidadDeServe, MOTIVOS_DE_ORIGEN, MOTIVOS_DE_IDENTIDAD } from "./origen-local.mjs";
import { auditarImports } from "./onboarding-privacy.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FUENTE = readFileSync(join(HERE, "origen-local.mjs"), "utf8");
const RECEPTOR = readFileSync(join(HERE, "..", "onboarding-formulario.mjs"), "utf8");
const P = 8098;

// ─── el HOST: ¿a qué nombre le habló el navegador? ───────────────────────────────────────

test("§ORIGEN-1 · las tres formas de nombrar esta máquina pasan, y el caso no importa", () => {
  for (const host of ["127.0.0.1", "localhost", "LOCALHOST", "[::1]"]) {
    assert.deepEqual(peticionEsLocal({ host: `${host}:${P}` }, { puerto: P }), { ok: true, motivo: null }, host);
  }
});

test("§ORIGEN-2 · un Host FORJADO se niega aunque traiga el puerto bueno (DNS rebinding)", () => {
  // Es el ANTES medido en vivo: con este Host la app servía la pantalla entera, montos dentro.
  const v = peticionEsLocal({ host: `evil.example:${P}` }, { puerto: P });
  assert.equal(v.ok, false);
  assert.equal(v.motivo, "host-no-local");
});

test("§ORIGEN-3 · sin Host se NIEGA — fail-closed, no se supone el nuestro", () => {
  for (const host of [undefined, null, "", "   "]) {
    assert.equal(peticionEsLocal({ host }, { puerto: P }).motivo, "host-ausente", String(host));
  }
});

test("§ORIGEN-4 · un Host local SIN puerto no se lee como el nuestro", () => {
  // Sin puerto el navegador habló al 80. Suponerle el nuestro le regala el guard a cualquiera
  // que omita el puerto.
  assert.equal(peticionEsLocal({ host: "127.0.0.1" }, { puerto: P }).motivo, "host-no-local");
});

test("§ORIGEN-5 · el puerto se compara: otro puerto local no es esta pantalla", () => {
  assert.equal(peticionEsLocal({ host: "127.0.0.1:9999" }, { puerto: P }).motivo, "host-no-local");
});

test("§ORIGEN-6 · un puerto que no es un número no se parsea a medias", () => {
  // `127.0.0.1:8098.evil.example` NO puede leerse como «nombre 127.0.0.1».
  for (const host of ["127.0.0.1:8098.evil.example", "127.0.0.1:", "127.0.0.1:ocho"]) {
    assert.equal(peticionEsLocal({ host }, { puerto: P }).motivo, "host-no-local", host);
  }
});

// ─── el ORIGIN: ¿desde qué página se disparó? ────────────────────────────────────────────

test("§ORIGEN-7 · sin Origin se ADMITE, y está declarado por qué", () => {
  // `curl` no lo manda — incluida la línea de apagado que el propio receptor imprime.
  assert.equal(peticionEsLocal({ host: `127.0.0.1:${P}` }, { puerto: P }).ok, true);
  assert.equal(peticionEsLocal({ host: `127.0.0.1:${P}`, origin: "" }, { puerto: P }).ok, true);
  assert.match(FUENTE, /sin `Origin` se ADMITE/);
});

test("§ORIGEN-8 · el Origin de la propia pantalla pasa, en sus tres nombres", () => {
  for (const o of [`http://127.0.0.1:${P}`, `http://localhost:${P}`, `http://[::1]:${P}`]) {
    assert.equal(peticionEsLocal({ host: `127.0.0.1:${P}`, origin: o }, { puerto: P }).ok, true, o);
  }
});

test("§ORIGEN-9 · un Origin FORÁNEO se niega — el CSRF medido en vivo", () => {
  const v = peticionEsLocal({ host: `127.0.0.1:${P}`, origin: "https://evil.example" }, { puerto: P });
  assert.equal(v.ok, false);
  assert.equal(v.motivo, "origen-foraneo");
});

test("§ORIGEN-10 · `null` (iframe con sandbox) NO es uno de nuestros nombres", () => {
  assert.equal(peticionEsLocal({ host: `127.0.0.1:${P}`, origin: "null" }, { puerto: P }).motivo, "origen-foraneo");
});

test("§ORIGEN-11 · mismo host, otro ESQUEMA u otro PUERTO, son otro origen", () => {
  for (const o of [`https://127.0.0.1:${P}`, `http://127.0.0.1:9999`, `http://127.0.0.1`]) {
    assert.equal(peticionEsLocal({ host: `127.0.0.1:${P}`, origin: o }, { puerto: P }).motivo,
      "origen-foraneo", o);
  }
});

// ─── la forma del veredicto ──────────────────────────────────────────────────────────────

test("§ORIGEN-12 · el HOST se juzga PRIMERO: lo específico manda sobre lo secundario", () => {
  // Con las dos cabeceras mal, decirle «tu Origin es foráneo» manda a mirar lo que no descalifica.
  const v = peticionEsLocal({ host: "evil.example:80", origin: "https://evil.example" }, { puerto: P });
  assert.equal(v.motivo, "host-no-local");
});

test("§ORIGEN-13 · todo motivo emitido vive en el vocabulario CERRADO, con glosa", () => {
  const casos = [
    { host: undefined }, { host: "evil.example:8098" },
    { host: `127.0.0.1:${P}`, origin: "https://evil.example" },
  ];
  for (const c of casos) {
    const v = peticionEsLocal(c, { puerto: P });
    assert.equal(v.ok, false);
    assert.ok(Object.hasOwn(MOTIVOS_DE_ORIGEN, v.motivo), `sin glosa: ${v.motivo}`);
    assert.ok(MOTIVOS_DE_ORIGEN[v.motivo].length > 10);
  }
  assert.equal(Object.keys(MOTIVOS_DE_ORIGEN).length, 3);
});

test("§ORIGEN-14 · el juez es PURO: sin red, sin reloj, sin disco", () => {
  assert.deepEqual(auditarImports(FUENTE), { ok: true, violaciones: [] });
  assert.doesNotMatch(FUENTE, /\bnew Date\b|Date\.now|from "node:fs"|from "node:child_process"/);
});

// ─── el CABLEADO en el receptor ──────────────────────────────────────────────────────────

// El portero del receptor lo usaba la «Los Huecos» de su puerto (`--huecos-app`), retirada en el
// recibo 0319: hoy lo ejercen la app local (`app-local/portero.mjs`, su orden portero → corte → reloj
// → despacho lo mide `ops-app.test` §APP-RX-1) y las puertas. Lo que estas pruebas afirmaban de la
// NEGATIVA se sigue afirmando, sobre la negativa de la app.
const cuerpoDe = (nombre) => {
  const f = RECEPTOR.slice(RECEPTOR.indexOf(`function ${nombre}`));
  return f.slice(0, f.indexOf("\n}\n") + 2);
};

test("§ORIGEN-17 · la negativa del portero de la app es 403 y no lleva ni un dato del modelo", () => {
  const cuerpo = cuerpoDe("rechazarEnLaPuerta");
  assert.match(cuerpo, /responder\(res,\s*403/);
  assert.doesNotMatch(cuerpo, /estadoDelModelo|manejarAppLocal|leerInsumos|modelo\(/);
});

test("§ORIGEN-18 · a la terminal va el MOTIVO, jamás el valor de la cabecera", () => {
  // Lo escribe quien ataca: pegarlo en la terminal del capitán es texto ajeno en su pantalla.
  const cuerpo = cuerpoDe("rechazarEnLaPuerta");
  const log = cuerpo.slice(cuerpo.indexOf("console.error"), cuerpo.indexOf("\n", cuerpo.indexOf("console.error")));
  assert.match(log, /\$\{motivo\}/);
  assert.doesNotMatch(cuerpo, /req\.headers|\bhost\b|origin/i);
});

// ─── EL SEGUNDO NOMBRE: la máquina en la tailnet (SPEC-tablero§14-G, recibo 0255) ─────────
//
// Nombres SINTÉTICOS: ni el de la máquina del capitán ni su cuenta aparecen en el repo.
const TN = { esquema: "http", nombre: "maquina-sint.tail0000.ts.net", puerto: P };
const NP = { puerto: P, nombresPermitidos: [TN] };

test("§ORIGEN-20 · el nombre de la tailnet pasa con su puerto, sin mayúsculas y con o sin punto final", () => {
  for (const host of [`maquina-sint.tail0000.ts.net:${P}`, `MAQUINA-SINT.tail0000.TS.NET:${P}`, `maquina-sint.tail0000.ts.net.:${P}`]) {
    assert.deepEqual(peticionEsLocal({ host }, NP), { ok: true, motivo: null }, host);
  }
  // Y los nombres locales siguen pasando: el parámetro AGREGA un nombre, no reemplaza los de siempre.
  assert.equal(peticionEsLocal({ host: `127.0.0.1:${P}` }, NP).ok, true);
});

test("§ORIGEN-21 · sin el parámetro, el nombre de la tailnet es un Host FORJADO como cualquier otro", () => {
  // «Los Huecos» no lo pasa, y para ella ese nombre sigue siendo `host-no-local`.
  assert.equal(peticionEsLocal({ host: `maquina-sint.tail0000.ts.net:${P}` }, { puerto: P }).motivo, "host-no-local");
});

test("§ORIGEN-22 · el nombre permitido se compara ENTERO: otro puerto, otro nombre o un sufijo no pasan", () => {
  for (const host of [
    "maquina-sint.tail0000.ts.net:9999",            // otro puerto
    "maquina-sint.tail0000.ts.net",                 // sin puerto: por http es el 80
    `otra.tail0000.ts.net:${P}`,                     // otra máquina de la misma tailnet
    `maquina-sint.tail0000.ts.net.evil.example:${P}`, // el nombre como PREFIJO de uno ajeno
    `evil.maquina-sint.tail0000.ts.net:${P}`,       // el nombre como SUFIJO
  ]) {
    assert.equal(peticionEsLocal({ host }, NP).motivo, "host-no-local", host);
  }
});

test("§ORIGEN-23 · por HTTPS el 443 se omite: el nombre SIN puerto es el del esquema", () => {
  const https = { puerto: P, nombresPermitidos: [{ esquema: "https", nombre: TN.nombre, puerto: 443 }] };
  assert.equal(peticionEsLocal({ host: TN.nombre }, https).ok, true);
  assert.equal(peticionEsLocal({ host: `${TN.nombre}:443` }, https).ok, true);
  assert.equal(peticionEsLocal({ host: `${TN.nombre}:80` }, https).motivo, "host-no-local");
});

test("§ORIGEN-24 · el Origin del teléfono pasa sólo con su ESQUEMA, su nombre y su puerto", () => {
  const h = `maquina-sint.tail0000.ts.net:${P}`;
  assert.equal(peticionEsLocal({ host: h, origin: `http://maquina-sint.tail0000.ts.net:${P}` }, NP).ok, true);
  for (const o of [`https://maquina-sint.tail0000.ts.net:${P}`, "http://maquina-sint.tail0000.ts.net:9999",
    `http://otra.tail0000.ts.net:${P}`, "https://evil.example", "null"]) {
    assert.equal(peticionEsLocal({ host: h, origin: o }, NP).motivo, "origen-foraneo", o);
  }
});

test("§ORIGEN-25 · un nombre permitido mal formado no abre nada (fail-closed)", () => {
  for (const n of [{}, { esquema: "ftp", nombre: TN.nombre, puerto: P }, { esquema: "http", nombre: "", puerto: P },
    { esquema: "http", nombre: TN.nombre, puerto: String(P) }, null]) {
    assert.equal(peticionEsLocal({ host: `${TN.nombre}:${P}` }, { puerto: P, nombresPermitidos: [n] }).motivo,
      "host-no-local", JSON.stringify(n));
  }
});

// ─── LA TERCERA PREGUNTA: ¿QUIÉN? ────────────────────────────────────────────────────────
const CAP = "capitan@ejemplo.invalid";
const ID = { nombresPermitidos: [TN], usuario: CAP };
const HT = `maquina-sint.tail0000.ts.net:${P}`;

test("§IDENT-1 · por la tailnet, la identidad del capitán pasa — y se dice por dónde llegó", () => {
  assert.deepEqual(identidadDeServe({ host: HT, login: CAP, reenviadoPor: "100.64.0.9" }, ID),
    { ok: true, motivo: null, via: "tailnet" });
});

test("§IDENT-2 · por la tailnet SIN identidad se NIEGA — el rojo-antes-de-verde de §14-G", () => {
  for (const login of [undefined, null, "", "  "]) {
    assert.equal(identidadDeServe({ host: HT, login }, ID).motivo, "identidad-ausente", String(login));
  }
});

test("§IDENT-3 · por la tailnet con OTRA cuenta se NIEGA, aunque se le parezca", () => {
  for (const login of ["otra@ejemplo.invalid", "CAPITAN@ejemplo.invalid", "capitan@ejemplo.invalid.evil"]) {
    assert.equal(identidadDeServe({ host: HT, login }, ID).motivo, "identidad-ajena", login);
  }
});

test("§IDENT-4 · sin el usuario del capitán configurado, NADA por la tailnet pasa", () => {
  for (const usuario of [null, undefined, ""]) {
    assert.equal(identidadDeServe({ host: HT, login: CAP }, { nombresPermitidos: [TN], usuario }).ok, false);
  }
});

test("§IDENT-5 · la Mac misma (Host local, sin marcas del proxy) no necesita identidad", () => {
  assert.deepEqual(identidadDeServe({ host: `127.0.0.1:${P}` }, ID), { ok: true, motivo: null, via: "local" });
});

test("§IDENT-6 · Host local CON marcas del proxy se NIEGA: el día que Serve reescriba el Host, grita", () => {
  // Hoy inalcanzable por la tailnet (Serve contesta 404 a un Host que no es el suyo, MEDIDO en el
  // recibo 0255). El guard convierte esa medición en una condición: si deja de valer, rojo.
  assert.equal(identidadDeServe({ host: `127.0.0.1:${P}`, login: CAP }, ID).motivo, "proxy-sin-nombre");
  assert.equal(identidadDeServe({ host: `127.0.0.1:${P}`, reenviadoPor: "100.64.0.9" }, ID).motivo, "proxy-sin-nombre");
});

test("§IDENT-7 · todo motivo emitido vive en su vocabulario CERRADO, con glosa, y es OTRO que el de origen", () => {
  for (const c of [{ host: HT }, { host: HT, login: "otra@ejemplo.invalid" }, { host: `127.0.0.1:${P}`, login: CAP }]) {
    const v = identidadDeServe(c, ID);
    assert.ok(Object.hasOwn(MOTIVOS_DE_IDENTIDAD, v.motivo), v.motivo);
    assert.ok(!Object.hasOwn(MOTIVOS_DE_ORIGEN, v.motivo), "dos preguntas, dos vocabularios");
  }
  assert.equal(Object.keys(MOTIVOS_DE_IDENTIDAD).length, 3);
});
