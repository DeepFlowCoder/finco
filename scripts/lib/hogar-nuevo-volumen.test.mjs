// The new household's encrypted volume: FINC-379, part hogar-nuevo-en-tu-mac. Intents, from that approved plan:
//   · the Touch ID prompt names the household once the Mac-level list names it (an unnamed one keeps today's words);
//   · the household's own code makes its volume through today's volume flow, and refuses what it cannot finish before any
//     volume exists, so a refusal never leaves a volume whose code nobody saw.
// The chip and the disk are stand-ins that record their calls (tests/herramientas/volumen-falso.mjs); the whole making on a real
// volume runs on a Mac (hogar-nuevo-mac.test.mjs). Every household is invented.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { abrirVolumen, crearVolumen } from "./volumen-hogar.mjs";
import { codigoNuevo, codigoParaMostrar } from "./volumen-codigo.mjs";
import { registrarInstalacion } from "./instalaciones-hogar.mjs";
import { MARCA_HOGAR_NUEVO } from "./hogares-mac.mjs";
import { terminarDentro } from "./hogar-nuevo.mjs";
import { chipFalso, diskutilFalso } from "../../tests/herramientas/volumen-falso.mjs";

const TMP = mkdtempSync(join(tmpdir(), "hogar-nuevo-volumen-"));
process.env.FC_CANDADOS_RAIZ = join(TMP, "candados");
after(() => rmSync(TMP, { recursive: true, force: true }));
const AZAR = () => Buffer.from("0123456789abcdefghij");
const CODIGO = codigoParaMostrar(codigoNuevo(AZAR));
const TITULAR = { login: "capitan@ejemplo.invalid", nombre: "Capitán sintético" };
let n = 0;
const hogar = () => { const d = join(TMP, `hogar-${++n}`); mkdirSync(d, { mode: 0o700 }); return d; };
const razonDe = (chip) => { const l = chip.llamadas.find((x) => x.args[0] === "desenvolver"); return l.args[l.args.indexOf("--razon") + 1]; };

test("the Touch ID prompt names the household once the Mac-level list names it, and keeps today's words before", () => {
  const lista = join(TMP, "lista-razon", "instalaciones.json");
  process.env.FC_LISTA_INSTALACIONES = lista;
  const propia = hogar(), padres = hogar();
  registrarInstalacion(lista, { carpeta: padres, nombre: "Casa padres sint", fila: 2 });
  const razones = [propia, padres].map((raiz) => {
    const chip = chipFalso(), disco = diskutilFalso();
    crearVolumen({ raiz, mostrarCodigo: () => {}, pedirCodigo: () => CODIGO, ejecutar: disco.ejecutar, azar: AZAR, ...chip });
    abrirVolumen({ raiz, ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, ...chip });
    return razonDe(chip);
  });
  assert.deepEqual(razones, ["abrir tu hogar de finco", "abrir el hogar «Casa padres sint» de finco"]);
});

test("the new household's own code refuses before any volume exists: no mark, a book with no administrator, a request it cannot read, a person's weight", () => {
  process.env.FC_LISTA_INSTALACIONES = join(TMP, "lista-rechazos", "instalaciones.json");
  const casos = [
    [null, JSON.stringify({ formato: 1, titular: TITULAR, personas: [] }), "hogar-no-esta-por-crear"],
    ["libro", JSON.stringify({ formato: 1, titular: null, personas: [{ nombre: "Mamá sint", peso: 1 }] }), "libro-sin-administrador"],
    ["hogar", "{no es json", "entrada-ilegible"],
    ["libro", JSON.stringify({ formato: 1, titular: TITULAR, personas: [{ nombre: "Mamá sint", peso: 0 }] }), "libro-peso-invalido"],
  ];
  for (const [tipo, entrada, motivo] of casos) {
    const raiz = hogar(), chip = chipFalso(), disco = diskutilFalso();
    if (tipo) writeFileSync(join(raiz, MARCA_HOGAR_NUEVO), JSON.stringify({ formato: 1, tipo }) + "\n");
    const mostrados = [];
    const volumen = { ejecutar: disco.ejecutar, montado: disco.montado, identidad: disco.identidad, azar: AZAR, mostrarCodigo: (t) => mostrados.push(t), pedirCodigo: () => CODIGO, ...chip };
    assert.throws(() => terminarDentro({ raiz, entrada, volumen }), { motivo }, motivo);
    assert.deepEqual([mostrados, disco.llamadas, chip.llamadas], [[], [], []], motivo);
    assert.equal(existsSync(join(raiz, "volumen")), false, motivo);
    assert.equal(existsSync(join(raiz, MARCA_HOGAR_NUEVO)), Boolean(tipo), `${motivo}: the mark stays, so «Terminar de crear» can finish it`);
  }
});
