import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  TOPE_SOBRES_POR_MES, RESULTADOS, marcaDeTiempo, mesDeMarca, huellaDeSobre, validarLinea,
  lineaDeBitacora, parsearBitacora, contarDelMes, decidirSalida,
} from "./bitacora.mjs";
import { NOMBRES_DE_HERRAMIENTA, NIVEL_DE_HERRAMIENTA } from "./herramientas.mjs";

const RAIZ = resolve(import.meta.dirname, "../../..");
const CLAVE = "c".repeat(64);
const AHORA = new Date(2031, 3, 10, 12, 30, 5);

const emitida = (fecha, n) => lineaDeBitacora({
  ahora: fecha, herramienta: "deuda-total", resultado: "emitido",
  huella: huellaDeSobre(`sobre-${n}`, CLAVE), n_mes: n,
});

test("§D5 · el tope es 60 por mes y se declara UNA sola vez", () => {
  assert.equal(TOPE_SOBRES_POR_MES, 60);
  // Ni el servidor ni otro módulo del asesor lo escriben como literal: lo importan.
  const dir = join(RAIZ, "scripts/lib/asesor");
  const fuentes = [join(RAIZ, "scripts/asesor-mcp.mjs"), join(RAIZ, "scripts/asesor.mjs"),
    ...readdirSync(dir).filter((f) => f.endsWith(".mjs") && !f.includes(".test.")).map((f) => join(dir, f))];
  const declaraciones = fuentes.filter((f) => /TOPE_SOBRES_POR_MES\s*=/.test(readFileSync(f, "utf8")));
  assert.deepEqual(declaraciones, [join(dir, "bitacora.mjs")]);
  for (const f of fuentes) {
    if (f.endsWith("bitacora.mjs")) continue;
    assert.doesNotMatch(readFileSync(f, "utf8").replace(/^\s*\/\/.*$/gm, ""), /(?<![\w.])60(?![\w.])/, `literal 60 en ${f}`);
  }
});

test("el nivel de cada herramienta está declarado para todas", () => {
  assert.deepEqual(Object.keys(NIVEL_DE_HERRAMIENTA).sort(), [...NOMBRES_DE_HERRAMIENTA].sort());
  assert.equal(NIVEL_DE_HERRAMIENTA["que-falta-verificar"], "C");
});

test("la marca de tiempo es LOCAL con desplazamiento y el mes sale de ella", () => {
  const ts = marcaDeTiempo(AHORA);
  assert.match(ts, /^2031-04-10T12:30:05[+-]\d{2}:\d{2}$/);
  assert.equal(mesDeMarca(ts), "2031-04");
});

test("una línea tiene EXACTAMENTE las siete claves cerradas, y ninguna es una cifra del sobre", () => {
  const l = emitida(AHORA, 1);
  assert.deepEqual(Object.keys(l), ["ts", "herramienta", "nivel", "resultado", "motivo", "huella", "n_mes"]);
  assert.equal(l.nivel, "B+C");
  assert.equal(validarLinea(l), null);
});

test("FAIL-CLOSED: una clave de más (un total) invalida la línea", () => {
  for (const extra of ["total", "deuda_centavos", "sobre", "descripcion"]) {
    assert.equal(validarLinea({ ...emitida(AHORA, 1), [extra]: 123456 }), "clave-no-autorizada");
  }
  assert.throws(() => lineaDeBitacora({ ahora: AHORA, herramienta: "deuda-total", resultado: "emitido", huella: "{\"deuda_centavos\":1}", n_mes: 1 }),
    /huella-invalida/);
  assert.throws(() => lineaDeBitacora({ ahora: AHORA, herramienta: "deuda-total", resultado: "tope", motivo: "texto libre", n_mes: 1 }),
    /motivo-invalido/);
});

test("un nombre de herramienta desconocido no se anota: es texto del cliente", () => {
  const l = lineaDeBitacora({ ahora: AHORA, herramienta: "tarjeta de alguien", resultado: "rechazado", motivo: "herramienta-desconocida", n_mes: 0 });
  assert.equal(l.herramienta, null);
  assert.equal(l.nivel, null);
});

test("emitido exige huella; una negativa no puede llevar huella", () => {
  assert.equal(validarLinea({ ...emitida(AHORA, 1), huella: null }), "emitido-sin-huella");
  assert.equal(validarLinea({ ...emitida(AHORA, 1), resultado: "tope", motivo: "tope-de-sobres-del-mes" }), "negativa-con-huella");
  assert.deepEqual(RESULTADOS, ["emitido", "tope", "bloqueado", "rechazado"]);
});

test("LA HUELLA ES UN HMAC: un sha256 pelado de un sobre se invierte enumerando montos", () => {
  // Un sobre de baja entropía: la forma es fija y varía un número.
  const sobre = (c) => JSON.stringify({ herramienta: "deuda-total", deuda_centavos: c });
  const secreto = 4321_00;
  const huella = huellaDeSobre(sobre(secreto), CLAVE);
  const sha = (t) => `hmac-sha256:${createHash("sha256").update(t).digest("hex")}`;
  // Con sha256 pelado la enumeración encuentra el monto; con el HMAC, no.
  const invertir = (h) => {
    for (let c = 4300_00; c <= 4350_00; c++) if (sha(sobre(c)) === h) return c;
    return null;
  };
  assert.equal(invertir(sha(sobre(secreto))), secreto, "control: la enumeración sí invierte un sha256 pelado");
  assert.equal(invertir(huella), null, "la huella se invirtió enumerando: no es un HMAC con clave");
  assert.equal(huellaDeSobre(sobre(secreto), CLAVE), huella, "determinista con la misma clave");
  assert.notEqual(huellaDeSobre(sobre(secreto), "d".repeat(64)), huella, "depende de la clave");
  assert.throws(() => huellaDeSobre("x", "corta"), /clave-de-bitacora-invalida/);
});

test("parsear es fail-closed: un renglón ilegible o inválido no deja contar nada", () => {
  const buena = JSON.stringify(emitida(AHORA, 1));
  assert.deepEqual(parsearBitacora(`${buena}\n`).lineas.length, 1);
  assert.equal(parsearBitacora("").ok, true);
  assert.deepEqual(parsearBitacora(`${buena}\n{roto\n`), { ok: false, motivo: "renglon-ilegible", renglon: 2 });
  assert.equal(parsearBitacora(`${JSON.stringify({ ...emitida(AHORA, 1), total: 5 })}\n`).ok, false);
});

test("el contador cuenta SÓLO lo emitido del mes; las negativas y otros meses no", () => {
  const otroMes = new Date(2031, 2, 28, 9, 0, 0);
  const lineas = [
    ...Array.from({ length: 5 }, (_, i) => emitida(otroMes, i + 1)),
    ...Array.from({ length: 3 }, (_, i) => emitida(AHORA, i + 1)),
    lineaDeBitacora({ ahora: AHORA, herramienta: "deuda-total", resultado: "bloqueado", motivo: "salida-bloqueada", n_mes: 3 }),
  ];
  assert.equal(contarDelMes(lineas, "2031-04"), 3);
  assert.equal(contarDelMes(lineas, "2031-03"), 5);
});

test("§D5 · la 60 sale; la 61 se niega", () => {
  const cincuentaYNueve = Array.from({ length: 59 }, (_, i) => emitida(AHORA, i + 1));
  assert.deepEqual(decidirSalida(cincuentaYNueve, AHORA), { mes: "2031-04", n_mes: 59, permitido: true, tope: 60 });
  const sesenta = [...cincuentaYNueve, emitida(AHORA, 60)];
  assert.deepEqual(decidirSalida(sesenta, AHORA), { mes: "2031-04", n_mes: 60, permitido: false, tope: 60 });
  // El mes siguiente vuelve a empezar.
  assert.equal(decidirSalida(sesenta, new Date(2031, 4, 1, 0, 0, 1)).permitido, true);
});
