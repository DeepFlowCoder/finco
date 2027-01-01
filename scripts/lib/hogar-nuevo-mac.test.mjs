// The new household's making on a real Mac: a real encrypted sparse bundle made with `diskutil image` and attached with
// `hdiutil attach`, the chip replaced by a stand-in (no touch is asked here). FINC-379, part hogar-nuevo-en-tu-mac: the household's
// own code makes its volume with its own recovery code shown once, puts the household, its administrator and a shared book's
// people inside that volume, and a making that stopped is finished by running it again. Skipped off macOS; the household is
// invented and lives in a temporary folder.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cerrarVolumen } from "./volumen-hogar.mjs";
import { estaMontado, leerEstadoVolumen, rutasDelVolumen } from "./volumen-estado.mjs";
import { codigoNuevo, codigoParaMostrar } from "./volumen-codigo.mjs";
import { ARCHIVO_PUNTERO, raizHogar } from "./hogar-unidad.mjs";
import { leerPersonas } from "./hogar-disco.mjs";
import { contextoDelHogar, leerLibro } from "./libro-disco.mjs";
import { registrarInstalacion } from "./instalaciones-hogar.mjs";
import { MARCA_HOGAR_NUEVO } from "./hogares-mac.mjs";
import { terminarDentro } from "./hogar-nuevo.mjs";
import { chipFalso } from "../../tests/herramientas/volumen-falso.mjs";

const enMac = process.platform === "darwin" && !spawnSync("diskutil", ["image"]).error;
const AZAR = () => Buffer.alloc(20, 0x5a);
const CODIGO = codigoParaMostrar(codigoNuevo(AZAR));
const TITULAR = { login: "capitan@ejemplo.invalid", nombre: "Capitán sintético" };
const PERSONAS = [{ nombre: "Mamá sint", peso: 2, yo: false }, { nombre: "Yo sint", peso: 1, yo: true }];

let base, raiz;
before(() => {
  if (!enMac) return;
  base = mkdtempSync(join(tmpdir(), "hogar-nuevo-mac-"));
  process.env.FC_CANDADOS_RAIZ = join(base, "candados");
  process.env.FC_LISTA_INSTALACIONES = join(base, "lista", "instalaciones.json");
  raiz = join(base, "finco-casa-padres-sint");
  mkdirSync(raiz, { mode: 0o700 });
});
after(() => {
  if (!base) return;
  if (estaMontado(raiz)) cerrarVolumen({ raiz });
  assert.equal(estaMontado(raiz), false, "never remove a mounted tree");
  rmSync(base, { recursive: true, force: true });
});

test("the new household's own code makes its volume, puts the household, its administrator and the book's people inside it, and finishes a making that stopped", { skip: !enMac, timeout: 180000 }, () => {
  registrarInstalacion(process.env.FC_LISTA_INSTALACIONES, { carpeta: raiz, nombre: "Casa padres sint", fila: 2 });
  writeFileSync(join(raiz, MARCA_HOGAR_NUEVO), JSON.stringify({ formato: 1, tipo: "libro" }) + "\n");
  const chip = chipFalso();
  const mostrados = [];
  const entrada = JSON.stringify({ formato: 1, titular: TITULAR, personas: PERSONAS });
  const volumen = { tamano: "64m", azar: AZAR, mostrarCodigo: (t) => mostrados.push(t), pedirCodigo: () => CODIGO, opcionesLlave: chip.opcionesLlave };
  terminarDentro({ raiz, entrada, volumen });

  assert.deepEqual(mostrados, [CODIGO], "its own recovery code, shown once");
  const desenvolver = chip.llamadas.find((l) => l.args[0] === "desenvolver");
  assert.equal(desenvolver.args[desenvolver.args.indexOf("--razon") + 1], "abrir el hogar «Casa padres sint» de finco");
  assert.deepEqual(leerEstadoVolumen(raiz), { formato: 1, activo: true });
  const { punto } = rutasDelVolumen(raiz);
  const id = readFileSync(join(raiz, ARCHIVO_PUNTERO), "utf8").trim();
  assert.equal(raizHogar(raiz), join(punto, id), "the household lives in the volume");
  assert.deepEqual(leerPersonas(join(raiz, "data", "hogar")).map(({ login, persona, nombre, rol }) => ({ login, persona, nombre, rol })), [{ ...TITULAR, persona: "titular", rol: "capitan" }]);
  assert.equal(existsSync(join(raiz, "data", "hogar", "personas.json")), false, "the administrator is never written in clear beside the volume");
  const admin = { persona: "titular", via: "mac" };
  const personas = () => leerLibro(contextoDelHogar(raiz), admin).personas.map(({ nombre, peso, persona_hogar }) => ({ nombre, peso, persona_hogar }));
  assert.deepEqual(personas(), [{ nombre: "Mamá sint", peso: 2, persona_hogar: null }, { nombre: "Yo sint", peso: 1, persona_hogar: `titular:${TITULAR.login}` }]);
  assert.equal(existsSync(join(raiz, MARCA_HOGAR_NUEVO)), false, "the mark goes last");

  // A making that stopped after the people were added, before the mark went: running it again adds nobody twice.
  writeFileSync(join(raiz, MARCA_HOGAR_NUEVO), JSON.stringify({ formato: 1, tipo: "libro" }) + "\n");
  terminarDentro({ raiz, entrada, volumen });
  assert.equal(mostrados.length, 1, "no second volume, no second code");
  assert.equal(personas().length, PERSONAS.length);
  assert.equal(existsSync(join(raiz, MARCA_HOGAR_NUEVO)), false);

  cerrarVolumen({ raiz });
  assert.equal(estaMontado(raiz), false);
  assert.throws(() => leerPersonas(join(raiz, "data", "hogar")), { codigo: "hogar-cerrado" }, "closed, its people cannot be read");
});
