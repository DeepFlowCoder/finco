// Intención: «La app suma "Buscar versión nueva": consulta GitHub solo cuando la persona lo presiona, instala o
// vuelve a la anterior con un clic y una confirmación, guarda la versión anterior y nunca toca data/»
// (FIC-149, pieza versiones). Corre el motor REAL sobre un finco.app y una carpeta de uso en un temporal; sólo
// la red, el montaje del dmg y la firma son sustitutos, porque el CI no es una Mac.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// This file has its own lock root, so the real one stays untouched.
process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "paquete-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));
// `exigirAppCerrada` pregunta por el puerto de la app con `lsof`: aquí nada escucha.
const BIN_FALSO = mkdtempSync(join(tmpdir(), "paquete-bin-"));
writeFileSync(join(BIN_FALSO, "lsof"), "#!/bin/sh\nexit 1\n");
chmodSync(join(BIN_FALSO, "lsof"), 0o755);
process.env.PATH = `${BIN_FALSO}:${process.env.PATH}`;
after(() => rmSync(BIN_FALSO, { recursive: true, force: true }));

import { abrirLedgerLectura, exigirEscrituraSegura, openLedger, migrate } from "./ledger.mjs";
import { huellaDelLibro } from "./datos-hogar.mjs";
import { crearPunto, verificarPunto } from "./restauracion-disco.mjs";
import { tomarCandados } from "./candado-escritura.mjs";
import { autorDeEscritura } from "./escritura-real.mjs";
import { restaurarParaVersion } from "./version-restaurar.mjs";
import { historial, leerEstadoVersion, marcaHistorial, migraciones } from "./version-registro.mjs";
import { guardarOferta, leerOferta } from "./version-ofertas.mjs";
import { registrarInstalacion } from "./instalaciones-hogar.mjs";
import { cambiarPaquete, consultarOferta, fuenteDeVersiones, leerHuella, ofertas, SISTEMA } from "./actualizar-paquete.mjs";
import { conciliarRegistro, leerPaquete } from "./version-paquete-estado.mjs";
import { leerLlaves, leerRevocadas, rotaLlaves, verificarFirma } from "./firma-version.mjs";
import { idDeLlave, mensajeFirmado } from "./firma-formato.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const FUENTE = fuenteDeVersiones({});
const sha = (t) => createHash("sha256").update(t).digest("hex");
const commitDe = (v) => sha(`commit-${v}`).slice(0, 40);
const NOTAS = (v) => readFileSync(join(RAIZ, "releases/v1.3.md"), "utf8").replace(/v1\.3/g, v);

// Real P-256 keys, as the Secure Enclave and the recovery key produce: `maestra` is trusted by the app, `ajena` is not.
const nuevaLlave = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  return { privateKey, spki, id: idDeLlave(spki) };
};
const maestra = nuevaLlave(), recup = nuevaLlave(), ajena = nuevaLlave();
const archivoLlaves = join(mkdtempSync(join(tmpdir(), "paquete-llaves-")), "llaves-firma.json");
const llavesInstaladas = { formato: 1, llaves: [{ id: maestra.id, papel: "enclave", spki: maestra.spki }, { id: recup.id, papel: "recuperacion", spki: recup.spki }] };
writeFileSync(archivoLlaves, JSON.stringify(llavesInstaladas));
after(() => rmSync(dirname(archivoLlaves), { recursive: true, force: true }));
const firmaDe = (llave, v, contenidoFirmado) => JSON.stringify({ formato: 1, llave: llave.id,
  firma: sign("sha256", mensajeFirmado({ version: v, nombre: `finco-${v.slice(1)}-arm64.dmg`, sha256: sha(contenidoFirmado) }), { key: llave.privateKey, dsaEncoding: "der" }).toString("base64") });

/** Un finco.app con la forma del que arma `empaquetar.sh`: lo que lee el motor y el código que trae. */
function app(dir, version, migraciones) {
  const res = join(dir, "Contents/Resources");
  mkdirSync(join(res, "codigo/db/migrations"), { recursive: true });
  mkdirSync(join(res, "bin"), { recursive: true });
  writeFileSync(join(res, "version"), `${version}-${commitDe(version).slice(0, 7)}\n`);
  writeFileSync(join(res, "commit"), `${commitDe(version)}\n`);
  for (const m of migraciones) writeFileSync(join(res, "codigo/db/migrations", m), "-- fixture\n");
  return dir;
}
const migracionesReales = readdirSync(join(RAIZ, "db/migrations")).filter((f) => f.endsWith(".sql"));

/** Lo instalado: ~/finco con libro migrado y datos de prueba, y el finco.app en «Aplicaciones». */
function hogar(t, version = "v1.3") {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "finco-paquete-")));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const raiz = join(base, "finco");
  const paquete = join(base, "Aplicaciones", "finco.app");
  mkdirSync(join(raiz, "data/base_datos"), { recursive: true });
  cpSync(join(RAIZ, "db"), join(raiz, "db"), { recursive: true });
  const db = openLedger(join(raiz, "data/base_datos/ledger.sqlite"));
  migrate(db, join(raiz, "db/migrations"));
  db.close();
  mkdirSync(join(raiz, "data/estados_cuenta/cuenta-prueba"), { recursive: true });
  writeFileSync(join(raiz, "data/estados_cuenta/cuenta-prueba/estado.txt"), "dato de prueba\n");
  app(paquete, version, migracionesReales);
  return { base, raiz, paquete };
}
const huellaDeDatos = (raiz) => sha(readFileSync(join(raiz, "data/estados_cuenta/cuenta-prueba/estado.txt")));

/** La red y el sistema falsos: dos versiones publicadas, v1.4 con los dos dmg y v1.5 sin el de este chip. */
function sistema({ chipsDeV15 = ["x86_64"], firma = "buena", llavesDelPaquete = "iguales", huellaMala = false, copiarFalla = false, publicadas, ensayar = async () => {}, abrir = async () => {} } = {}) {
  const llamadas = [];
  const dmg = (v, chip = "arm64") => `finco-${v.slice(1)}-${chip}.dmg`;
  const archivo = (v, chip = "arm64") => ({ name: dmg(v, chip), browser_download_url: `${FUENTE.descargas}/${v}/${dmg(v, chip)}` });
  const asset = (v, c, sufijo) => ({ name: `${dmg(v, c)}${sufijo}`, browser_download_url: `${FUENTE.descargas}/${v}/${dmg(v, c)}${sufijo}` });
  const release = (v, chips) => ({ tag_name: v, draft: false, prerelease: false, body: NOTAS(v),
    assets: chips.flatMap((c) => [archivo(v, c), asset(v, c, ".sha256"), ...(firma === "ausente" ? [] : [asset(v, c, ".sig")])]) });
  const lista = publicadas ?? [release("v1.5", chipsDeV15), release("v1.4", ["arm64", "x86_64"]), release("v1.3", ["arm64"])];
  const contenido = (v) => `contenido-del-dmg-${v}`;
  const fetchFn = async (url) => {
    llamadas.push(url);
    const json = (x) => new Response(JSON.stringify(x));
    if (url === `${FUENTE.api}/releases?per_page=30`) return json(lista);
    let m = /\/releases\/tags\/(v[\d.]+)$/.exec(url);
    if (m) return lista.find((r) => r.tag_name === m[1]) ? json(lista.find((r) => r.tag_name === m[1])) : new Response("", { status: 404 });
    m = /\/commits\/(v[\d.]+)$/.exec(url);
    if (m) return json({ sha: commitDe(m[1]) });
    m = /\/(v[\d.]+)\/(finco-[\d.]+-arm64\.dmg)\.sha256$/.exec(url);
    if (m) return new Response(`${huellaMala ? sha("otra cosa") : sha(contenido(m[1]))}  ${m[2]}\n`);
    m = /\/(v[\d.]+)\/finco-[\d.]+-arm64\.dmg\.sig$/.exec(url);
    if (m) return new Response(firma === "de-otra-llave" ? firmaDe(ajena, m[1], contenido(m[1]))
      : firma === "de-otro-paquete" ? firmaDe(maestra, m[1], "otro contenido")
      : firma === "de-recuperacion" ? firmaDe(recup, m[1], contenido(m[1])) : firmaDe(maestra, m[1], contenido(m[1])));
    return new Response("", { status: 404 });
  };
  return {
    llamadas,
    sistema: {
      fetchFn,
      async descargar(_f, url, destino) {
        const v = /\/(v[\d.]+)\//.exec(url)[1];
        writeFileSync(destino, contenido(v));
        return { sha256: sha(contenido(v)), bytes: contenido(v).length };
      },
      montar(dmg, punto) {
        const v = /contenido-del-dmg-(v[\d.]+)/.exec(readFileSync(dmg, "utf8"))[1];
        app(join(punto, "finco.app"), v, [...migracionesReales]);
        // The package's own keys file: the installed copy's, or another set with one more key.
        const otra = llavesDelPaquete === "iguales" ? llavesInstaladas : { ...llavesInstaladas, llaves: [...llavesInstaladas.llaves, { id: ajena.id, papel: "enclave", spki: ajena.spki }] };
        mkdirSync(join(punto, "finco.app/Contents/Resources/codigo/scripts/lib"), { recursive: true });
        writeFileSync(join(punto, "finco.app/Contents/Resources/codigo/scripts/lib/llaves-firma.json"), JSON.stringify(otra));
        return () => rmSync(join(punto, "finco.app"), { recursive: true, force: true });
      },
      copiar(de, a) { if (copiarFalla) throw Object.assign(new Error("x"), { codigo: "version-copia-fallo" }); cpSync(de, a, { recursive: true }); },
      verificarFirma: (datos) => verificarFirma({ ...datos, llaves: leerLlaves(archivoLlaves), revocadas: leerRevocadas(archivoLlaves) }),
      rotaLlaves: (app) => rotaLlaves(archivoLlaves, join(app, "Contents/Resources/codigo/scripts/lib/llaves-firma.json")),
      firma() {},
      chips: () => ["arm64"],
      probar() {},
      ensayar,
      abrir,
    },
  };
}
const quedaronRestos = (h) => readdirSync(join(h.base, "Aplicaciones")).filter((n) => n !== "finco.app");
const opciones = (h, extra = {}) => ({ raiz: h.raiz, paquete: h.paquete, fuente: FUENTE, chip: "arm64", ...extra });

test("leerPaquete lee la versión y el commit que dejó empaquetar.sh, y se niega a un paquete sin commit", (t) => {
  const h = hogar(t);
  assert.deepEqual(leerPaquete(h.paquete), { version: "v1.3", commit: commitDe("v1.3") });
  rmSync(join(h.paquete, "Contents/Resources/commit"));
  assert.throws(() => leerPaquete(h.paquete), { codigo: "version-paquete-invalido" });
});

test("fuenteDeVersiones: la fuente es el repo público, y sólo se puede mover a un puerto de esta misma Mac", () => {
  assert.equal(fuenteDeVersiones({}).api, "https://api.github.com/repos/DeepFlowCoder/finco");
  assert.equal(fuenteDeVersiones({ FC_VERSIONES_FUENTE: "http://127.0.0.1:8123" }).api, "http://127.0.0.1:8123/api");
  for (const ajeno of ["https://evil.example", "http://127.0.0.1.evil.example:80", "http://192.168.1.5:8000", "http://localhost:8000"]) {
    assert.equal(fuenteDeVersiones({ FC_VERSIONES_FUENTE: ajeno }).api, "https://api.github.com/repos/DeepFlowCoder/finco", ajeno);
  }
});

test("leerHuella: sólo vale la que nombra ESE dmg", () => {
  const h = sha("x");
  assert.equal(leerHuella(`${h}  finco-1.4-arm64.dmg\n`, "finco-1.4-arm64.dmg"), h);
  assert.throws(() => leerHuella(`${h}  finco-1.4-x86_64.dmg\n`, "finco-1.4-arm64.dmg"), { codigo: "version-huella-invalida" });
  assert.throws(() => leerHuella("no es una huella", "finco-1.4-arm64.dmg"), { codigo: "version-huella-invalida" });
});

test("conciliarRegistro: el registro dice lo que corre; una app arrastrada encima suelta la versión anterior guardada", (t) => {
  const h = hogar(t);
  const c = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete });
  assert.equal(c.registro.actual.version, "v1.3");
  assert.equal(c.registro.anterior, null);
  mkdirSync(join(h.raiz, ".versiones/anterior"), { recursive: true });
  rmSync(h.paquete, { recursive: true });
  app(h.paquete, "v1.4", migracionesReales);
  const d = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete });
  assert.equal(d.registro.actual.version, "v1.4");
  assert.equal(existsSync(join(h.raiz, ".versiones/anterior")), false);
  assert.equal(leerEstadoVersion(join(h.raiz, "data")).actual.commit, commitDe("v1.4"));
});

test("conciliarRegistro: a data folder it has to create is private (0700), like every household folder", (t) => {
  const h = hogar(t);
  rmSync(join(h.raiz, "data"), { recursive: true, force: true });
  conciliarRegistro({ raiz: h.raiz, paquete: h.paquete });
  assert.equal(statSync(join(h.raiz, "data")).mode & 0o777, 0o700);
  assert.equal(statSync(join(h.raiz, "data", "version-instalada.json")).mode & 0o777, 0o600);
});

test("consultarOferta: ofrece la más nueva que trae el dmg de este chip, con sus notas, y dice por qué omite la otra", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  const registro = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  const o = await consultarOferta({ registro, chip: "arm64", fetchFn: s.fetchFn, fuente: FUENTE, verificar: s.verificarFirma });
  assert.equal(o.estado, "lista");
  assert.equal(o.version, "v1.4");
  assert.equal(o.commit, commitDe("v1.4"));
  assert.deepEqual(o.omitidas, [{ version: "v1.5", motivo: "sin-paquete" }]);
  assert.equal(o.modo, "paquete");
});

// Intent: «an installed finco accepts an update only when it carries a signature made with a key that is not kept where the
// release is published» and «it keeps offering only later versions» (FINC-70, part actualizaciones-firmadas).
test("consultarOferta: una versión sin su firma no se ofrece y se dice por qué", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema({ firma: "ausente" });
  const registro = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  const o = await consultarOferta({ registro, chip: "arm64", fetchFn: s.fetchFn, fuente: FUENTE, verificar: s.verificarFirma });
  assert.equal(o.estado, "al-dia");
  assert.deepEqual(o.omitidas, [{ version: "v1.5", motivo: "sin-paquete" }, { version: "v1.4", motivo: "sin-firma" }]);
});

test("consultarOferta: a newest release without its .sig does not hide an older signed one that is still newer than the installed", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  const sinFirma = (v) => ({ tag_name: v, draft: false, prerelease: false, body: NOTAS(v), assets: ["", ".sha256"].map((x) => ({ name: `finco-${v.slice(1)}-arm64.dmg${x}`, browser_download_url: `${FUENTE.descargas}/${v}/finco-${v.slice(1)}-arm64.dmg${x}` })) });
  const conFirma = (v) => ({ ...sinFirma(v), assets: ["", ".sha256", ".sig"].map((x) => ({ name: `finco-${v.slice(1)}-arm64.dmg${x}`, browser_download_url: `${FUENTE.descargas}/${v}/finco-${v.slice(1)}-arm64.dmg${x}` })) });
  const fetchFn = async (url, ...r) => (url === `${FUENTE.api}/releases?per_page=30` ? new Response(JSON.stringify([sinFirma("v1.6"), conFirma("v1.5"), conFirma("v1.4")])) : s.fetchFn(url, ...r));
  const registro = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  const o = await consultarOferta({ registro, chip: "arm64", fetchFn, fuente: FUENTE, verificar: s.verificarFirma });
  assert.equal(o.estado, "lista");
  assert.equal(o.version, "v1.5");
  assert.deepEqual(o.omitidas, [{ version: "v1.6", motivo: "sin-firma" }]);
});

// Intent: an offer is made only for a release whose signature the trusted keys accept over its published hash, and a release
// that fails is skipped without hiding a genuine lower one (FINC-212, part ofertas-firmadas).
const lanzamiento = (v) => ({ tag_name: v, draft: false, prerelease: false, body: NOTAS(v),
  assets: ["", ".sha256", ".sig"].map((x) => ({ name: `finco-${v.slice(1)}-arm64.dmg${x}`, browser_download_url: `${FUENTE.descargas}/${v}/finco-${v.slice(1)}-arm64.dmg${x}` })) });
/** The fake network of `sistema()` with the `.sig` (or any URL) of chosen versions replaced. */
const conRespuestas = (s, listas, cambios) => async (url, ...r) => {
  if (url === `${FUENTE.api}/releases?per_page=30`) return new Response(JSON.stringify(listas));
  const m = /\/(v[\d.]+)\/finco-[\d.]+-arm64\.dmg(\.sig|\.sha256)$/.exec(url);
  const cambio = m && cambios[`${m[1]}${m[2]}`];
  return cambio ? cambio() : s.fetchFn(url, ...r);
};
const flujoSinFin = (veces) => () => new Response(new ReadableStream({
  pull(c) { veces.n++; c.enqueue(new Uint8Array(16 * 1024).fill(97)); },
}));

test("consultarOferta: a release with a bad signature is refused at offer time with its own motivo, and the genuine lower one is offered", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  const contenido = (v) => `contenido-del-dmg-${v}`;
  const fetchFn = conRespuestas(s, [lanzamiento("v1.7"), lanzamiento("v1.6"), lanzamiento("v1.5"), lanzamiento("v1.4")], {
    "v1.7.sig": () => new Response("esto no es una firma"),
    "v1.6.sig": () => new Response(firmaDe(ajena, "v1.6", contenido("v1.6"))),
    "v1.5.sig": () => new Response(firmaDe(maestra, "v1.5", "otro contenido")),
  });
  const registro = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  const o = await consultarOferta({ registro, chip: "arm64", fetchFn, fuente: FUENTE, verificar: s.verificarFirma });
  assert.equal(o.estado, "lista");
  assert.equal(o.version, "v1.4");
  assert.deepEqual(o.omitidas, ["v1.7", "v1.6", "v1.5"].map((version) => ({ version, motivo: "firma-invalida" })));
});

test("consultarOferta: a copy with no trusted key offers nothing and says why, instead of offering what it cannot judge", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  const registro = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  const sinLlaves = (datos) => verificarFirma({ ...datos, llaves: [] });
  const o = await consultarOferta({ registro, chip: "arm64", fetchFn: conRespuestas(s, [lanzamiento("v1.4")], {}), fuente: FUENTE, verificar: sinLlaves });
  assert.equal(o.estado, "al-dia");
  assert.deepEqual(o.omitidas, [{ version: "v1.4", motivo: "sin-llaves" }]);
});

test("consultarOferta: a .sha256 that names another file rules the release out; a dropped connection reading it is not a verdict", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  const registro = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  const ajeno = await consultarOferta({ registro, chip: "arm64", fuente: FUENTE, verificar: s.verificarFirma,
    fetchFn: conRespuestas(s, [lanzamiento("v1.4")], { "v1.4.sha256": () => new Response(`${"a".repeat(64)}  otro.dmg\n`) }) });
  assert.deepEqual(ajeno.omitidas, [{ version: "v1.4", motivo: "firma-invalida" }]);
  const caido = await consultarOferta({ registro, chip: "arm64", fuente: FUENTE, verificar: s.verificarFirma,
    fetchFn: conRespuestas(s, [lanzamiento("v1.4")], { "v1.4.sha256": () => new Response("", { status: 503 }) }) });
  assert.equal(caido.estado, "no-leida");
});

// Intent: «cap every body leerTexto and leerJson read» — 64 KiB for the .sha256 and .sig (FINC-212, ofertas-firmadas).
test("an endless .sig or .sha256 is cut at 64 KiB while it streams: that release is skipped and nothing is read whole", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  const registro = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  for (const sufijo of [".sig", ".sha256"]) {
    const jalado = { n: 0 };
    const o = await consultarOferta({ registro, chip: "arm64", fuente: FUENTE, verificar: s.verificarFirma,
      fetchFn: conRespuestas(s, [lanzamiento("v1.4")], { [`v1.4${sufijo}`]: flujoSinFin(jalado) }) });
    assert.deepEqual(o.omitidas, [{ version: "v1.4", motivo: "firma-invalida" }], sufijo);
    assert.ok(jalado.n * 16 * 1024 <= 64 * 1024 + 4 * 16 * 1024, `${sufijo}: pulled ${jalado.n} chunks of 16 KiB`);
  }
});

test("a body that declares more than its cap is refused before it is read, even when what it carries is a valid signature", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  const registro = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  const firmaBuena = firmaDe(maestra, "v1.4", "contenido-del-dmg-v1.4");
  const declara = () => new Response(firmaBuena, { headers: { "content-length": String(64 * 1024 + 1) } });
  const o = await consultarOferta({ registro, chip: "arm64", fuente: FUENTE, verificar: s.verificarFirma,
    fetchFn: conRespuestas(s, [lanzamiento("v1.4")], { "v1.4.sig": declara }) });
  assert.deepEqual(o.omitidas, [{ version: "v1.4", motivo: "firma-invalida" }]);
});

test("a list of releases past 4 MiB reads as «no-leida» and an install refuses an oversize .sha256 with its own code", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  const registro = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  const jalado = { n: 0 };
  const lista = await consultarOferta({ registro, chip: "arm64", fuente: FUENTE, verificar: s.verificarFirma,
    fetchFn: async (url) => (url === `${FUENTE.api}/releases?per_page=30` ? flujoSinFin(jalado)() : s.fetchFn(url)) });
  assert.equal(lista.estado, "no-leida");
  assert.ok(jalado.n * 16 * 1024 <= 4 * 1024 * 1024 + 4 * 16 * 1024);
  const original = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  await assert.rejects(cambiarPaquete({ ...opciones(h), version: "v1.4",
    sistema: { ...s, fetchFn: conRespuestas(s, [lanzamiento("v1.4")], { "v1.4.sha256": flujoSinFin({ n: 0 }) }) } }), { codigo: "version-respuesta-excede-tope" });
  assert.deepEqual(leerEstadoVersion(join(h.raiz, "data")), original);
  assert.deepEqual(quedaronRestos(h), []);
});

// Intent: a package that replaces the installed one without the engine is recorded as such, and the mark survives going back (FINC-212, part ofertas-firmadas).
test("conciliarRegistro: a package dragged over an installed one is recorded as outside the engine; the first record and an engine install are not", async (t) => {
  const h = hogar(t);
  const primero = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  assert.equal(Object.hasOwn(primero, "fuera_del_motor"), false, "nothing signed came before the first record");
  rmSync(h.paquete, { recursive: true });
  app(h.paquete, "v7.0", migracionesReales);
  const arrastrado = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  assert.equal(arrastrado.actual.version, "v7.0");
  assert.equal(arrastrado.fuera_del_motor, true);
  assert.equal(leerEstadoVersion(join(h.raiz, "data")).fuera_del_motor, true, "the flag survives a reread");
  assert.equal(conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro.fuera_del_motor, true, "and a second reconcile of the same package");
  const { sistema: s } = sistema({ publicadas: [lanzamiento("v7.1")] });
  await cambiarPaquete({ ...opciones(h), version: "v7.1", sistema: { ...s, fetchFn: conRespuestas(s, [lanzamiento("v7.1")], {}) } });
  const tras = leerEstadoVersion(join(h.raiz, "data"));
  assert.equal(Object.hasOwn(tras, "fuera_del_motor"), false, "an engine install writes an unflagged record");
  assert.equal(tras.anterior.fuera_del_motor, true, "the saved copy keeps the mark of the package it was");
  await cambiarPaquete({ ...opciones(h), volver: true, confirmar: async () => true, sistema: s });
  const vuelto = leerEstadoVersion(join(h.raiz, "data"));
  assert.equal(vuelto.actual.version, "v7.0");
  assert.equal(vuelto.fuera_del_motor, true, "going back to a package nobody checked does not read as a clean install");
});

test("a record whose fuera_del_motor is anything but true is unreadable", (t) => {
  const h = hogar(t);
  conciliarRegistro({ raiz: h.raiz, paquete: h.paquete });
  const ruta = join(h.raiz, "data/version-instalada.json");
  const r = JSON.parse(readFileSync(ruta, "utf8"));
  writeFileSync(ruta, JSON.stringify({ ...r, fuera_del_motor: false }));
  assert.throws(() => leerEstadoVersion(join(h.raiz, "data")), { codigo: "version-estado-invalido" });
});

// Intent: the folder the new app is copied into is emptied first, and the install refuses if it cannot be (FINC-212, part ofertas-firmadas).
/** A copy that keeps what the target folder already holds, as the system copy does. */
const copiarComoDitto = (de, a) => cpSync(de, a, { recursive: true });
test("a leftover .finco-nuevo-<pid> with a stale file never reaches the installed app, on install and on go-back", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  const sobrante = join(h.base, "Aplicaciones", `.finco-nuevo-${process.pid}`);
  const sembrar = () => { mkdirSync(join(sobrante, "Contents/Resources/codigo/scripts"), { recursive: true }); writeFileSync(join(sobrante, "Contents/Resources/codigo/scripts/viejo.mjs"), "stale\n"); };
  const confirmar = async () => true;
  sembrar();
  await cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: { ...s, copiar: copiarComoDitto } });
  assert.equal(leerPaquete(h.paquete).version, "v1.4");
  assert.equal(existsSync(join(h.paquete, "Contents/Resources/codigo/scripts/viejo.mjs")), false, "install");
  sembrar();
  await cambiarPaquete({ ...opciones(h), volver: true, confirmar, sistema: { ...s, copiar: copiarComoDitto } });
  assert.equal(leerPaquete(h.paquete).version, "v1.3");
  assert.equal(existsSync(join(h.paquete, "Contents/Resources/codigo/scripts/viejo.mjs")), false, "go-back");
});

test("a leftover that cannot be removed refuses the install before the copy and changes nothing", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  const sobrante = join(h.base, "Aplicaciones", `.finco-nuevo-${process.pid}`);
  const dentro = join(sobrante, "dentro");
  mkdirSync(dentro, { recursive: true });
  writeFileSync(join(dentro, "viejo"), "stale\n");
  chmodSync(dentro, 0o555);
  const original = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  let copio = false;
  try {
    const intento = cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: { ...s, copiar: (...a) => { copio = true; return copiarComoDitto(...a); } } });
    if (process.getuid?.() === 0) { await intento.catch(() => {}); t.skip("root ignores folder modes"); return; }
    await assert.rejects(intento, { codigo: "version-copia-fallo" });
  } finally { chmodSync(dentro, 0o755); }
  assert.equal(copio, false);
  assert.equal(leerPaquete(h.paquete).version, "v1.3");
  assert.deepEqual(leerEstadoVersion(join(h.raiz, "data")), original);
});

for (const [firma, codigo] of [["ausente", "version-sin-firma"], ["de-otra-llave", "version-firma-desconocida"], ["de-otro-paquete", "version-firma-no-coincide"]]) {
  test(`instalar con la firma «${firma}»: se niega con ${codigo}, antes de montar nada y sin tocar NADA`, async (t) => {
    const h = hogar(t);
    const { sistema: s, llamadas } = sistema({ firma });
    let montado = false;
    const original = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
    await assert.rejects(cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: { ...s, montar: (...a) => { montado = true; return s.montar(...a); } } }), { codigo });
    assert.equal(montado, false, "nothing is mounted before the signature holds");
    assert.equal(leerPaquete(h.paquete).version, "v1.3");
    assert.deepEqual(leerEstadoVersion(join(h.raiz, "data")), original);
    assert.deepEqual(quedaronRestos(h), []);
    assert.equal(existsSync(join(h.raiz, "data/restauracion")), false);
    assert.ok(llamadas.length > 0);
  });
}

// Intent: the recovery key may sign only a release that rotates scripts/lib/llaves-firma.json (FINC-212, part firma-mas-estricta).
test("a package signed by the recovery key with the same keys file is refused before anything is installed", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema({ firma: "de-recuperacion", llavesDelPaquete: "iguales" });
  await assert.rejects(cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: s }), { codigo: "version-recuperacion-sin-rotacion" });
  assert.equal(leerPaquete(h.paquete).version, "v1.3");
  assert.deepEqual(quedaronRestos(h), []);
});

test("a package signed by the recovery key installs when its keys file rotates, and the Secure Enclave key needs no rotation", async (t) => {
  for (const [firma, llavesDelPaquete] of [["de-recuperacion", "rotadas"], ["buena", "iguales"]]) {
    const h = hogar(t);
    const { sistema: s } = sistema({ firma, llavesDelPaquete });
    await cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: s });
    assert.equal(leerPaquete(h.paquete).version, "v1.4", `${firma} / ${llavesDelPaquete}`);
  }
});

test("the shipped updater compares the package's keys file with this copy's own", () => {
  const app = mkdtempSync(join(tmpdir(), "paquete-llaves-app-"));
  const ruta = join(app, "Contents/Resources/codigo/scripts/lib");
  mkdirSync(ruta, { recursive: true });
  const propio = readFileSync(join(RAIZ, "scripts/lib/llaves-firma.json"), "utf8");
  writeFileSync(join(ruta, "llaves-firma.json"), propio);
  assert.equal(SISTEMA.rotaLlaves(app), false);
  writeFileSync(join(ruta, "llaves-firma.json"), JSON.stringify({ formato: 1, llaves: [] }));
  assert.equal(SISTEMA.rotaLlaves(app), true);
  rmSync(app, { recursive: true, force: true });
});

test("a copy that trusts no key installs nothing, with the reason said", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  const vacio = join(dirname(archivoLlaves), "vacio.json");
  writeFileSync(vacio, JSON.stringify({ formato: 1, llaves: [] }));
  await assert.rejects(cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: { ...s, verificarFirma: (d) => verificarFirma({ ...d, llaves: leerLlaves(vacio) }) } }), { codigo: "version-sin-llaves" });
  assert.equal(leerPaquete(h.paquete).version, "v1.3");
});

test("the signature of an older release does not pass as a newer version", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  const vieja = firmaDe(maestra, "v1.3", "contenido-del-dmg-v1.4");
  const fetchFn = async (url, ...r) => (/\.dmg\.sig$/.test(url) ? new Response(vieja) : s.fetchFn(url, ...r));
  await assert.rejects(cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: { ...s, fetchFn } }), { codigo: "version-firma-no-coincide" });
});

test("consultarOferta: sin versión más nueva está al día; sin conexión no inventa nada", async (t) => {
  const h = hogar(t, "v1.5");
  const registro = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  const { sistema: s } = sistema();
  assert.equal((await consultarOferta({ registro, chip: "arm64", fetchFn: s.fetchFn, fuente: FUENTE })).estado, "al-dia");
  const caida = async () => { throw new Error("sin red"); };
  const o = await consultarOferta({ registro, chip: "arm64", fetchFn: caida, fuente: FUENTE });
  assert.equal(o.estado, "no-leida");
  assert.equal(o.version, undefined);
});

test("ofertas sin --consultar NO abre red; con él guarda la oferta que «Novedades» lee", async (t) => {
  const h = hogar(t);
  const { sistema: s, llamadas } = sistema();
  const antes = await ofertas({ raiz: h.raiz, paquete: h.paquete, sistema: s, fuente: FUENTE, chip: "arm64" });
  assert.equal(antes.estado, "sin-consultar");
  assert.deepEqual(llamadas, []);
  assert.equal(leerOferta(h.raiz).estado, "sin-consultar");
  const despues = await ofertas({ raiz: h.raiz, paquete: h.paquete, consultar: true, sistema: s, fuente: FUENTE, chip: "arm64" });
  assert.equal(despues.estado, "lista");
  assert.ok(llamadas.length > 0);
  const o = leerOferta(h.raiz);
  assert.equal(o.version, "v1.4");
  assert.ok(o.notas.nuevos.length > 0);
  const n = llamadas.length;
  // Abrir otra vez la ventana lee lo guardado: no vuelve a preguntar.
  assert.equal((await ofertas({ raiz: h.raiz, paquete: h.paquete, sistema: s, fuente: FUENTE, chip: "arm64" })).estado, "lista");
  assert.equal(llamadas.length, n);
});

test("instalar: cambia el paquete, guarda el anterior y el punto de restauración, y no toca data/", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  const antes = huellaDeDatos(h.raiz);
  await cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: s, });
  assert.equal(leerPaquete(h.paquete).version, "v1.4");
  assert.equal(leerPaquete(join(h.raiz, ".versiones/anterior/finco.app")).version, "v1.3");
  const r = leerEstadoVersion(join(h.raiz, "data"));
  assert.equal(r.fase, "instalada");
  assert.equal(r.actual.commit, commitDe("v1.4"));
  assert.equal(r.anterior.version, "v1.3");
  assert.ok(existsSync(join(h.raiz, "data/restauracion", r.anterior.punto)));
  assert.equal(huellaDeDatos(h.raiz), antes);
  assert.deepEqual(quedaronRestos(h), []);
  assert.deepEqual(readdirSync(join(h.raiz, ".versiones")), ["anterior"]);
});

test("instalar con una huella que no coincide: no cambia NADA y no deja restos", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema({ huellaMala: true });
  const original = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  await assert.rejects(cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: s }), { codigo: "version-huella-no-coincide" });
  assert.equal(leerPaquete(h.paquete).version, "v1.3");
  assert.deepEqual(leerEstadoVersion(join(h.raiz, "data")), original);
  assert.deepEqual(quedaronRestos(h), []);
  assert.equal(existsSync(join(h.raiz, ".versiones/anterior")), false);
  assert.equal(existsSync(join(h.raiz, "data/restauracion")), false);
});

// Intent: «before swapping the package, the new version rehearses its migrations on a copy of the ledger and starts its
// server against that rehearsal; when that fails nothing changed» and «a version counts as installed only after it
// opened the household» (FINC-49, part volver-siempre).
test("instalar: la prueba previa corre ANTES de tocar nada y, si falla, no cambia NADA", async (t) => {
  const h = hogar(t);
  const original = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  const libro = join(h.raiz, "data/base_datos/ledger.sqlite");
  const antesLibro = sha(readFileSync(libro));
  const vistas = [];
  const ensayar = async (o) => {
    vistas.push({ version: leerPaquete(o.app).version, libro: o.libro, instalada: leerPaquete(h.paquete).version, puntos: existsSync(join(h.raiz, "data/restauracion")) });
    throw Object.assign(new Error("x"), { codigo: "version-ensayo-migracion" });
  };
  await assert.rejects(cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: sistema({ ensayar }).sistema }), { codigo: "version-ensayo-migracion" });
  assert.deepEqual(vistas, [{ version: "v1.4", libro, instalada: "v1.3", puntos: false }]);
  assert.equal(leerPaquete(h.paquete).version, "v1.3");
  assert.deepEqual(leerEstadoVersion(join(h.raiz, "data")), original);
  assert.equal(sha(readFileSync(libro)), antesLibro);
  assert.deepEqual(quedaronRestos(h), []);
  assert.equal(existsSync(join(h.raiz, ".versiones/anterior")), false);
  assert.equal(existsSync(join(h.raiz, ".versiones/anterior-nuevo")), false);
  assert.equal(existsSync(join(h.raiz, "data/restauracion")), false);
});

test("instalar: cuenta como instalada sólo después de que la versión nueva abrió el hogar", async (t) => {
  const h = hogar(t);
  const registros = [];
  const abrir = async (o) => { registros.push({ app: leerPaquete(o.app).version, carpeta: o.carpeta, fase: leerEstadoVersion(join(h.raiz, "data")).fase }); };
  await cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: sistema({ abrir }).sistema });
  assert.deepEqual(registros, [{ app: "v1.4", carpeta: h.raiz, fase: "instalando" }]);
  assert.equal(leerEstadoVersion(join(h.raiz, "data")).fase, "instalada");
});

test("instalar: el ensayo previo y la apertura reciben la carpeta de trabajo del hogar, la del sistema cuando no hay volumen", async (t) => {
  // Intent: FINC-71 part volumen-cifrado, (4): with an active volume `trabajo` is the volume (volumeWorkRoot, measured in volumen-mac.test.mjs).
  const h = hogar(t);
  const trabajos = [];
  const ensayar = async (o) => { trabajos.push(["ensayar", o.trabajo]); };
  const abrir = async (o) => { trabajos.push(["abrir", o.trabajo]); };
  await cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: sistema({ ensayar, abrir }).sistema });
  assert.deepEqual(trabajos, [["ensayar", tmpdir()], ["abrir", tmpdir()]]);
});

test("instalar: si la versión nueva no abre el hogar, vuelve la anterior y el registro nunca dice que la nueva quedó instalada", async (t) => {
  const h = hogar(t);
  const original = conciliarRegistro({ raiz: h.raiz, paquete: h.paquete }).registro;
  const libro = join(h.raiz, "data/base_datos/ledger.sqlite");
  const antesLibro = sha(readFileSync(libro));
  const llamadas = [];
  const abrir = async (o) => { llamadas.push(leerPaquete(o.app).version); if (llamadas.length === 1) throw Object.assign(new Error("x"), { codigo: "version-no-abrio-hogar" }); };
  await assert.rejects(cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: sistema({ abrir }).sistema }), { codigo: "version-no-abrio-hogar" });
  // The failed open left the new code in the folder of use: the restored package copies its own back.
  assert.deepEqual(llamadas, ["v1.4", "v1.3"]);
  assert.equal(leerPaquete(h.paquete).version, "v1.3");
  assert.deepEqual(leerEstadoVersion(join(h.raiz, "data")), original);
  assert.equal(sha(readFileSync(libro)), antesLibro);
  assert.deepEqual(quedaronRestos(h), []);
  assert.equal(existsSync(join(h.raiz, ".versiones/anterior-nuevo")), false);
});

test("volver no depende de que la versión nueva abra: no pide la comprobación de apertura", async (t) => {
  const h = hogar(t);
  await cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: sistema().sistema });
  let abierto = 0;
  const abrir = async () => { abierto++; throw Object.assign(new Error("x"), { codigo: "version-no-abrio-hogar" }); };
  await cambiarPaquete({ ...opciones(h), volver: true, confirmar: async () => true, sistema: sistema({ abrir }).sistema });
  assert.equal(abierto, 0);
  assert.equal(leerPaquete(h.paquete).version, "v1.3");
});

test("instalar una versión que no trae el dmg de este chip se niega; un paquete que no copia deja todo como estaba", async (t) => {
  const h = hogar(t);
  await assert.rejects(cambiarPaquete({ ...opciones(h), version: "v1.5", sistema: sistema().sistema }), { codigo: "version-sin-paquete" });
  await assert.rejects(cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: sistema({ copiarFalla: true }).sistema }), { codigo: "version-copia-fallo" });
  assert.equal(leerPaquete(h.paquete).version, "v1.3");
  assert.deepEqual(quedaronRestos(h), []);
  await assert.rejects(cambiarPaquete({ ...opciones(h), version: "v1.3", sistema: sistema().sistema }), { codigo: "version-ya-instalada" });
});

test("volver: regresa el paquete anterior con una confirmación cuando el libro no cambió de esquema", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  await cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: s });
  const preguntas = [];
  await cambiarPaquete({ ...opciones(h), volver: true, sistema: s, confirmar: async (p) => { preguntas.push(p); return true; } });
  assert.equal(preguntas.length, 1);
  assert.equal(leerPaquete(h.paquete).version, "v1.3");
  const r = leerEstadoVersion(join(h.raiz, "data"));
  assert.equal(r.actual.version, "v1.3");
  assert.equal(r.anterior, null);
  assert.equal(existsSync(join(h.raiz, ".versiones/anterior")), false);
  assert.deepEqual(quedaronRestos(h), []);
});

test("volver tras una migración nueva: pide DOS sí, restaura el libro anterior y conserva los estados de cuenta", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  const libro = join(h.raiz, "data/base_datos/ledger.sqlite");
  await cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: s });
  const db = openLedger(libro);
  db.prepare("INSERT INTO _migraciones VALUES (?, ?)").run("9999_futuro.sql", "sintetico");
  db.close();
  const nombres = () => migraciones(libro);
  assert.ok(nombres().includes("9999_futuro.sql"));
  const antes = huellaDeDatos(h.raiz);

  // Un «no» al segundo sí no cambia nada.
  let n = 0;
  await assert.rejects(cambiarPaquete({ ...opciones(h), volver: true, sistema: s, confirmar: async () => ++n < 2 }), { codigo: "version-cancelada" });
  assert.equal(leerPaquete(h.paquete).version, "v1.4");
  assert.ok(nombres().includes("9999_futuro.sql"));

  const preguntas = [];
  await cambiarPaquete({ ...opciones(h), volver: true, sistema: s, confirmar: async (p) => { preguntas.push(p); return true; } });
  assert.equal(preguntas.length, 2);
  assert.equal(leerPaquete(h.paquete).version, "v1.3");
  assert.equal(nombres().includes("9999_futuro.sql"), false);
  assert.equal(huellaDeDatos(h.raiz), antes);
});

test("with both households registered, the second refuses to install or go back to a package from before the rows while the first does both", async (t) => {
  const a = hogar(t), b = hogar(t);
  const ensayados = [];
  const { sistema: s } = sistema({ chipsDeV15: ["arm64"], ensayar: async ({ app }) => { ensayados.push(app); } });
  const lista = join(a.base, "mac", "instalaciones.json");
  mkdirSync(dirname(lista), { mode: 0o700 });
  const antes = process.env.FC_LISTA_INSTALACIONES;
  process.env.FC_LISTA_INSTALACIONES = lista;
  t.after(() => { if (antes === undefined) delete process.env.FC_LISTA_INSTALACIONES; else process.env.FC_LISTA_INSTALACIONES = antes; });
  // Before the list names anybody every folder is row 1: both households take v1.4 and so have a version to go back to.
  await cambiarPaquete({ ...opciones(a), version: "v1.4", sistema: s });
  await cambiarPaquete({ ...opciones(b), version: "v1.4", sistema: s });
  registrarInstalacion(lista, { carpeta: a.raiz, nombre: "Casa sintética", fila: 1 });
  registrarInstalacion(lista, { carpeta: b.raiz, nombre: "Hogar sintético", fila: 2 });
  const guardada = readFileSync(lista, "utf8");
  const confirmar = async () => true;
  const sinCambio = (h, version, que) => {
    assert.equal(leerPaquete(h.paquete).version, version, que);
    assert.equal(readFileSync(lista, "utf8"), guardada, "the list is the same after every operation");
  };
  await assert.rejects(cambiarPaquete({ ...opciones(b), version: "v1.5", sistema: s }), { codigo: "version-sin-formato-hogar" });
  sinCambio(b, "v1.4", "the second household installs no package from before the rows");
  assert.equal(ensayados.length, 2, "only the two installs before the list ran the candidate: the refused one never started");
  await assert.rejects(cambiarPaquete({ ...opciones(b), volver: true, sistema: s, confirmar }), { codigo: "version-sin-formato-hogar" });
  sinCambio(b, "v1.4", "the second household goes back to no package from before the rows");
  await cambiarPaquete({ ...opciones(a), volver: true, sistema: s, confirmar });
  sinCambio(a, "v1.3", "the first household goes back");
  sinCambio(b, "v1.4", "and the second one is untouched");
  await cambiarPaquete({ ...opciones(a), version: "v1.5", sistema: s });
  sinCambio(a, "v1.5", "the first household installs");
  sinCambio(b, "v1.4", "and the second one is still untouched");
});

test("a list that stops being readable between checking the app and swapping the package stops the change before anything is swapped", async (t) => {
  const h = hogar(t);
  const lista = join(h.base, "mac", "instalaciones.json");
  mkdirSync(dirname(lista), { mode: 0o700 });
  const antes = process.env.FC_LISTA_INSTALACIONES;
  process.env.FC_LISTA_INSTALACIONES = lista;
  t.after(() => { if (antes === undefined) delete process.env.FC_LISTA_INSTALACIONES; else process.env.FC_LISTA_INSTALACIONES = antes; });
  // The new package does carry the program that knows rows, so only the unreadable list can stop it.
  const { sistema: rota } = sistema({ ensayar: async ({ app }) => {
    mkdirSync(join(app, "Contents/Resources/codigo/scripts"), { recursive: true });
    writeFileSync(join(app, "Contents/Resources/codigo/scripts/instalacion.mjs"), "// stand-in\n");
    writeFileSync(lista, "{no es json", { mode: 0o600 });
  } });
  await assert.rejects(cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: rota }), { codigo: "version-sin-formato-hogar" });
  assert.equal(leerPaquete(h.paquete).version, "v1.3");
});

test("volver sin versión anterior se niega; sin permiso para escribir donde está la app, también", async (t) => {
  const h = hogar(t);
  await assert.rejects(cambiarPaquete({ ...opciones(h), volver: true, sistema: sistema().sistema }), { codigo: "version-sin-anterior" });
  if (process.getuid() === 0) return;
  chmodSync(join(h.base, "Aplicaciones"), 0o555);
  try { await assert.rejects(cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: sistema().sistema }), { codigo: "version-sin-permiso" }); }
  finally { chmodSync(join(h.base, "Aplicaciones"), 0o755); }
});

// The four promises below were pinned twice, by the folder-of-use engine and by this one. They stay here,
// on the one engine that is left: a write lock refuses, an interrupted install is declared and go-back resumes it,
// a restore point the record names survives newer backups, and a failed restore runs its inverse steps.
test("a write lock held by someone else refuses install and go-back, and changes neither the package nor the record", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  await cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: s });
  const registro = leerEstadoVersion(join(h.raiz, "data"));
  const candado = tomarCandados([join(h.raiz, "data/base_datos/ledger.sqlite")], autorDeEscritura({ acto: "fixture" }), []);
  try {
    await assert.rejects(cambiarPaquete({ ...opciones(h), version: "v1.5", sistema: s }), { codigo: "escritura-en-curso" });
    await assert.rejects(cambiarPaquete({ ...opciones(h), volver: true, sistema: s, confirmar: async () => true }), { codigo: "escritura-en-curso" });
  } finally { candado.liberar(); }
  assert.equal(leerPaquete(h.paquete).version, "v1.4");
  assert.deepEqual(leerEstadoVersion(join(h.raiz, "data")), registro);
});

function ledgerDigest(path) {
  const db = abrirLedgerLectura(path);
  try { return huellaDelLibro(db); } finally { db.close(); }
}

async function instalacionCortada(t) {
  const h = hogar(t);
  const { sistema: s } = sistema();
  await cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: s });
  const datos = join(h.raiz, "data"), carpeta = join(h.raiz, ".versiones");
  const db = openLedger(join(datos, "base_datos/ledger.sqlite"));
  try {
    exigirEscrituraSegura(db);
    // A household row distinguishes restoration from fresh migrations of the same schema.
    db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?, ?)").run("Persona de prueba", "restoration-fixture");
  } finally { db.close(); }
  const punto = await crearPunto({ raizDatos: datos, motivo: "instalar" });
  // The first install left its v1.3 copy in `anterior`; the engine drops it only when the v1.5 install swaps in,
  // so the cut state keeps it, as the engine really leaves it.
  const estado = leerEstadoVersion(datos);
  // v1.4 is the app that runs; a v1.5 install was about to replace it.
  rmSync(join(carpeta, "anterior-nuevo"), { recursive: true, force: true });
  mkdirSync(join(carpeta, "anterior-nuevo"), { recursive: true });
  cpSync(h.paquete, join(carpeta, "anterior-nuevo", "finco.app"), { recursive: true });
  const pendiente = { ...estado, fase: "instalando", actual: { version: "v1.5", commit: commitDe("v1.5") },
    anterior: { version: "v1.4", commit: commitDe("v1.4"), punto: punto.id, historial: marcaHistorial(historial(datos)) }, restaurar: false };
  writeFileSync(join(datos, "version-instalada.json"), JSON.stringify(pendiente));
  return { h, s, datos, carpeta, pendiente };
}

test("a cut after the journal and before the swap: install refuses, and go-back returns the copy kept beside the app", async (t) => {
  const c = await instalacionCortada(t);
  await assert.rejects(cambiarPaquete({ ...opciones(c.h), version: "v1.5", sistema: c.s }), { codigo: "version-recuperacion-pendiente" });
  // A prior check on the same release can leave a valid cached offer even though the next change was interrupted.
  const { sistema: offline, llamadas } = sistema();
  guardarOferta(c.h.raiz, { formato: 1, modo: "paquete", estado: "al-dia", leida_en: c.pendiente.instalada_en,
    actual: c.pendiente.actual, puede_volver: false, omitidas: [] });
  const o = await ofertas({ ...opciones(c.h), sistema: offline });
  assert.deepEqual(llamadas, []);
  assert.equal(o.estado, "a-medias");
  assert.equal(o.puede_volver, true);
  await cambiarPaquete({ ...opciones(c.h), volver: true, sistema: c.s, confirmar: async () => true });
  assert.equal(leerPaquete(c.h.paquete).version, "v1.4");
  const r = leerEstadoVersion(c.datos);
  assert.equal(r.fase, "instalada");
  assert.equal(r.actual.version, "v1.4");
  assert.equal(r.anterior, null);
  assert.equal(existsSync(join(c.carpeta, "anterior")), false);
  assert.equal(existsSync(join(c.carpeta, "anterior-nuevo")), false);
});

test("a cut while the ledger is being restored, with the ledger missing: go-back restores it from the restore point", async (t) => {
  const c = await instalacionCortada(t);
  // A real go-back state: the v1.5 app is running (the install finished its swap), and the record says `volviendo`
  // toward v1.4 with the restore flag set.
  const ledger = join(c.datos, "base_datos/ledger.sqlite");
  const saved = ledgerDigest(ledger);
  rmSync(c.h.paquete, { recursive: true, force: true });
  app(c.h.paquete, "v1.5", migracionesReales);
  writeFileSync(join(c.datos, "version-instalada.json"), JSON.stringify({ ...c.pendiente, fase: "volviendo", restaurar: true,
    actual: { version: "v1.4", commit: commitDe("v1.4") } }));
  rmSync(ledger, { force: true });
  assert.equal(leerPaquete(c.h.paquete).version, "v1.5");
  const preguntas = [];
  await cambiarPaquete({ ...opciones(c.h), volver: true, sistema: c.s, confirmar: async (p) => { preguntas.push(p); return true; } });
  assert.equal(preguntas.length, 2);
  assert.equal(ledgerDigest(ledger), saved, "go-back preserves every table’s saved rows");
  assert.equal(leerPaquete(c.h.paquete).version, "v1.4");
  assert.equal(leerEstadoVersion(c.datos).fase, "instalada");
});

test("a cut after the copy is promoted to `anterior` and before the final record: go-back finds it under that name", async (t) => {
  const c = await instalacionCortada(t);
  // The swap is done: the package is the new v1.5 app and the v1.4 copy has been promoted to `anterior`.
  rmSync(c.h.paquete, { recursive: true, force: true });
  app(c.h.paquete, "v1.5", migracionesReales);
  rmSync(join(c.carpeta, "anterior"), { recursive: true, force: true });
  renameSync(join(c.carpeta, "anterior-nuevo"), join(c.carpeta, "anterior"));
  assert.equal(leerPaquete(c.h.paquete).version, "v1.5");
  await cambiarPaquete({ ...opciones(c.h), volver: true, sistema: c.s, confirmar: async () => true });
  assert.equal(leerPaquete(c.h.paquete).version, "v1.4");
  assert.equal(leerEstadoVersion(c.datos).fase, "instalada");
});

test("a cut after the go-back swap and before the final record: a second go-back still finds its copy", async (t) => {
  const c = await instalacionCortada(t);
  // After the go-back copied v1.4 into place the package is v1.4, and `anterior` still holds that copy.
  rmSync(c.h.paquete, { recursive: true, force: true });
  rmSync(join(c.carpeta, "anterior-nuevo"), { recursive: true, force: true });
  mkdirSync(join(c.carpeta, "anterior"), { recursive: true });
  app(join(c.carpeta, "anterior", "finco.app"), "v1.4", migracionesReales);
  app(c.h.paquete, "v1.4", migracionesReales);
  writeFileSync(join(c.datos, "version-instalada.json"), JSON.stringify({ ...c.pendiente, fase: "volviendo",
    actual: { version: "v1.4", commit: commitDe("v1.4") }, anterior: c.pendiente.anterior }));
  await cambiarPaquete({ ...opciones(c.h), volver: true, sistema: c.s, confirmar: async () => true });
  assert.equal(leerPaquete(c.h.paquete).version, "v1.4");
  assert.equal(leerEstadoVersion(c.datos).fase, "instalada");
});

test("a cleanup that fails after the final record does not undo the go-back: the record and the app stay final", async (t) => {
  const c = await instalacionCortada(t);
  // Leftover copies can't be removed after the final record is written: that is residue, not a failed go-back.
  try {
    await cambiarPaquete({ ...opciones(c.h), volver: true, sistema: c.s, confirmar: async () => { chmodSync(c.carpeta, 0o500); return true; } });
  } finally { chmodSync(c.carpeta, 0o700); }
  assert.equal(leerPaquete(c.h.paquete).version, "v1.4");
  const r = leerEstadoVersion(c.datos);
  assert.equal(r.fase, "instalada");
  assert.equal(r.actual.version, "v1.4");
});

test("a cut between the two renames of the swap: no finco.app is left, go-back refuses and deletes neither copy", async (t) => {
  const c = await instalacionCortada(t);
  // The first rename happened: the running v1.4 app moved aside, and the new v1.5 app waits under its temporary name.
  const viejo = join(dirname(c.h.paquete), ".finco-viejo-fixture");
  const nuevo = join(dirname(c.h.paquete), ".finco-nuevo-fixture");
  renameSync(c.h.paquete, viejo);
  app(nuevo, "v1.5", migracionesReales);
  const antes = readFileSync(join(c.datos, "version-instalada.json"), "utf8");
  await assert.rejects(cambiarPaquete({ ...opciones(c.h), volver: true, sistema: c.s, confirmar: async () => true }), { codigo: "version-paquete-invalido" });
  assert.equal(existsSync(c.h.paquete), false);
  assert.equal(leerPaquete(viejo).version, "v1.4");
  assert.equal(leerPaquete(nuevo).version, "v1.5");
  assert.equal(leerPaquete(join(c.carpeta, "anterior", "finco.app")).version, "v1.3");
  assert.equal(leerPaquete(join(c.carpeta, "anterior-nuevo", "finco.app")).version, "v1.4");
  assert.equal(readFileSync(join(c.datos, "version-instalada.json"), "utf8"), antes);
});

test("an interrupted install refuses to install again", async (t) => {
  const c = await instalacionCortada(t);
  await assert.rejects(cambiarPaquete({ ...opciones(c.h), version: "v1.5", sistema: c.s }), { codigo: "version-recuperacion-pendiente" });
  assert.equal(leerEstadoVersion(c.datos).fase, "instalando");
});

test("retention keeps the restore point the record names, even after newer restore points", async (t) => {
  const h = hogar(t);
  const { sistema: s } = sistema();
  await cambiarPaquete({ ...opciones(h), version: "v1.4", sistema: s });
  const datos = join(h.raiz, "data");
  const id = leerEstadoVersion(datos).anterior.punto;
  await crearPunto({ raizDatos: datos, retener: 1 });
  await crearPunto({ raizDatos: datos, retener: 1 });
  verificarPunto({ raizDatos: datos, id });
  await cambiarPaquete({ ...opciones(h), volver: true, sistema: s, confirmar: async () => true });
  assert.equal(leerPaquete(h.paquete).version, "v1.3");
});

test("a restore that fails midway runs its inverse steps and leaves every live datum as it was", async (t) => {
  const h = hogar(t);
  const datos = join(h.raiz, "data");
  writeFileSync(join(datos, "presupuesto.json"), "antes-sintetico");
  const punto = await crearPunto({ raizDatos: datos });
  writeFileSync(join(datos, "presupuesto.json"), "despues-sintetico");
  const libro = readFileSync(join(datos, "base_datos/ledger.sqlite"));
  let pasos = 0;
  assert.throws(() => restaurarParaVersion(datos, punto.id, { renombrar: (a, b) => {
    if (++pasos === 4) throw new Error("fallo-sintetico");
    renameSync(a, b);
  } }), /fallo-sintetico/);
  assert.deepEqual(readFileSync(join(datos, "base_datos/ledger.sqlite")), libro);
  assert.equal(readFileSync(join(datos, "presupuesto.json"), "utf8"), "despues-sintetico");
  verificarPunto({ raizDatos: datos, id: punto.id });
});
