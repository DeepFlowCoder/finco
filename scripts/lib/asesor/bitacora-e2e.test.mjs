// El transmisor del asesor, de punta a punta, mirado desde la BITÁCORA (`§frontera-R5`) y el TOPE
// (`§frontera-D5`). Todo sobre un ledger y una bitácora sintéticos en un temporal.

import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crearLedgerSintetico, CRUDOS_SINTETICOS, HOY_SINTETICO, LLAMADAS_DE_PRUEBA, rutaEn } from "./ledger-sintetico.mjs";
import { hablarConServidor } from "./probar.mjs";
import { huellaDeSobre, lineaDeBitacora, marcaDeTiempo, TOPE_SOBRES_POR_MES } from "./bitacora.mjs";
import { NIVEL_DE_HERRAMIENTA } from "./herramientas.mjs";

function conTemporal(fn) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), "asesor-bitacora-"));
    try { await fn(dir, crearLedgerSintetico(rutaEn(dir))); }
    finally { rmSync(dir, { recursive: true, force: true }); }
  };
}

const llamadas = (respuestas) => respuestas.filter((r) => r.id >= 3).map((r) => r.result);
const leerLineas = (dirBit) => readFileSync(join(dirBit, "bitacora.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));

/** Toda hoja numérica de un sobre con magnitud ≥ 100: los candidatos a «una cifra que se coló». */
function cifras(valor, out = new Set()) {
  if (typeof valor === "number" && Math.abs(valor) >= 100) out.add(String(Math.abs(valor)));
  else if (Array.isArray(valor)) valor.forEach((v) => cifras(v, out));
  else if (valor && typeof valor === "object") Object.values(valor).forEach((v) => cifras(v, out));
  return out;
}

test("cada sobre que sale deja ANTES su línea: herramienta, nivel, HMAC y contador — y ni una cifra", conTemporal(async (dir, db) => {
  const bit = join(dir, "bitacora");
  const { codigo, respuestas } = await hablarConServidor({ dbPath: db, bitacora: bit, hoy: HOY_SINTETICO, llamadas: LLAMADAS_DE_PRUEBA });
  assert.equal(codigo, 0);
  const res = llamadas(respuestas);
  assert.equal(res.length, LLAMADAS_DE_PRUEBA.length);
  for (const r of res) assert.equal(r.isError, undefined, `una herramienta no salió: ${r.content?.[0]?.text}`);

  // LA REGLA DEL CAPITÁN: ni una cifra financiera en el archivo. Va PRIMERO: si una cifra se
  // coló, ésta es la aserción que tiene que decirlo, no una de forma que la tape.
  const clave = readFileSync(join(bit, "clave"), "utf8").trim();
  const crudo = readFileSync(join(bit, "bitacora.jsonl"), "utf8");
  const sinHuellas = crudo.replace(/hmac-sha256:[0-9a-f]{64}/g, "");
  const corridas = new Set(sinHuellas.match(/\d+/g) ?? []);
  const todas = new Set();
  for (const r of res) cifras(JSON.parse(r.content[0].text), todas);
  assert.ok(todas.size >= 3, "el sobre sintético no tiene cifras: la prueba no mediría nada");
  for (const c of todas) assert.equal(corridas.has(c), false, "una cifra de un sobre quedó en la bitácora");
  for (const r of res) {
    const t = r.content[0].text;
    assert.equal(crudo.includes(t), false, "un sobre entero quedó en la bitácora");
    assert.equal(crudo.includes(createHash("sha256").update(t).digest("hex")), false, "huella sin clave: invertible");
  }
  for (const c of CRUDOS_SINTETICOS) assert.equal(crudo.includes(c), false);
  assert.equal(crudo.includes(clave), false, "la clave no va en la bitácora");

  const lineas = leerLineas(bit);
  assert.equal(lineas.length, LLAMADAS_DE_PRUEBA.length);
  const mes = marcaDeTiempo(new Date()).slice(0, 7);
  lineas.forEach((l, i) => {
    const [nombre] = LLAMADAS_DE_PRUEBA[i];
    const texto = res[i].content[0].text;
    assert.deepEqual(Object.keys(l), ["ts", "herramienta", "nivel", "resultado", "motivo", "huella", "n_mes"]);
    assert.equal(l.herramienta, nombre);
    assert.equal(l.nivel, NIVEL_DE_HERRAMIENTA[nombre]);
    assert.equal(JSON.parse(texto).nivel, NIVEL_DE_HERRAMIENTA[nombre], "la tabla de niveles y el sobre discrepan");
    assert.equal(l.resultado, "emitido");
    assert.equal(l.huella, huellaDeSobre(texto, clave), "la huella no es la del texto que salió");
    assert.equal(l.n_mes, i + 1);
    assert.equal(l.ts.slice(0, 7), mes);
  });
}));

test("§D5 · con 59 sobres del mes, la 60 sale y la 61 se niega SIN datos, y la negativa se anota", conTemporal(async (dir, db) => {
  const bit = join(dir, "bitacora");
  mkdirSync(bit, { recursive: true, mode: 0o700 });
  const clave = "e".repeat(64);
  writeFileSync(join(bit, "clave"), `${clave}\n`, { mode: 0o600 });
  const ahora = new Date();
  const mesPasado = new Date(ahora.getFullYear(), ahora.getMonth() - 1, 15, 12, 0, 0);
  const sembradas = [
    ...Array.from({ length: 30 }, (_, i) => lineaDeBitacora({ ahora: mesPasado, herramienta: "deuda-total", resultado: "emitido", huella: huellaDeSobre(`p${i}`, clave), n_mes: i + 1 })),
    ...Array.from({ length: TOPE_SOBRES_POR_MES - 1 }, (_, i) => lineaDeBitacora({ ahora, herramienta: "deuda-total", resultado: "emitido", huella: huellaDeSobre(`a${i}`, clave), n_mes: i + 1 })),
    lineaDeBitacora({ ahora, herramienta: "deuda-total", resultado: "bloqueado", motivo: "salida-bloqueada", n_mes: TOPE_SOBRES_POR_MES - 1 }),
  ];
  writeFileSync(join(bit, "bitacora.jsonl"), sembradas.map((l) => JSON.stringify(l)).join("\n") + "\n", { mode: 0o600 });

  const { respuestas } = await hablarConServidor({
    dbPath: db, bitacora: bit, hoy: HOY_SINTETICO,
    llamadas: [["deuda-total", { metodo: "avalancha" }], ["deuda-total", { metodo: "avalancha" }], ["que-falta-verificar", {}]],
  });
  const [sesenta, sesentaYUno, sesentaYDos] = llamadas(respuestas);
  assert.equal(sesenta.isError, undefined, "la llamada 60 del mes tenía que salir");
  assert.equal(JSON.parse(sesenta.content[0].text).deuda_centavos, 200000);
  for (const negada of [sesentaYUno, sesentaYDos]) {
    assert.equal(negada.isError, true, "la llamada 61 del mes salió");
    assert.deepEqual(JSON.parse(negada.content[0].text), { error: "tope-de-sobres-del-mes", tope: 60 });
  }
  const lineas = leerLineas(bit).slice(sembradas.length);
  assert.deepEqual(lineas.map((l) => [l.resultado, l.n_mes, l.huella === null]), [
    ["emitido", 60, false], ["tope", 60, true], ["tope", 60, true],
  ]);
  assert.equal(lineas[2].nivel, "C", "la negativa anota el nivel declarado sin correr la herramienta");
}));

test("FAIL-CLOSED: una bitácora ilegible no deja salir nada", conTemporal(async (dir, db) => {
  const bit = join(dir, "bitacora");
  await hablarConServidor({ dbPath: db, bitacora: bit, llamadas: [["deuda-total", {}]] });
  appendFileSync(join(bit, "bitacora.jsonl"), "{esto no es una linea\n");
  const { respuestas } = await hablarConServidor({ dbPath: db, bitacora: bit, llamadas: [["deuda-total", {}]] });
  assert.deepEqual(llamadas(respuestas)[0], { isError: true, content: [{ type: "text", text: '{"error":"bitacora-ilegible"}' }] });
}));

test("R5 · si la línea no se puede escribir, el sobre NO sale", conTemporal(async (dir, db) => {
  const bit = join(dir, "bitacora");
  await hablarConServidor({ dbPath: db, bitacora: bit, llamadas: [["deuda-total", {}]] });
  const archivo = join(bit, "bitacora.jsonl");
  const antes = readFileSync(archivo, "utf8");
  chmodSync(archivo, 0o400);
  try {
    const { respuestas } = await hablarConServidor({ dbPath: db, bitacora: bit, llamadas: [["deuda-total", {}]] });
    assert.deepEqual(llamadas(respuestas)[0], { isError: true, content: [{ type: "text", text: '{"error":"bitacora-no-escrita"}' }] });
    assert.equal(JSON.stringify(respuestas).includes("200000"), false, "salió una cifra sin bitácora");
  } finally {
    chmodSync(archivo, 0o600);
  }
  assert.equal(readFileSync(archivo, "utf8"), antes);
}));

test("una bitácora fuera del árbol y del temporal se niega, y entonces no sale ningún sobre", conTemporal(async (dir, db) => {
  const fuera = "/var/empty/asesor-bitacora-que-no-existe";
  const { respuestas } = await hablarConServidor({ dbPath: db, bitacora: fuera, llamadas: [["deuda-total", {}]] });
  assert.deepEqual(llamadas(respuestas)[0], { isError: true, content: [{ type: "text", text: '{"error":"bitacora-no-disponible"}' }] });
  assert.equal(existsSync(fuera), false);
}));

test("un nombre de herramienta desconocido se niega y se anota SIN el nombre", conTemporal(async (dir, db) => {
  const bit = join(dir, "bitacora");
  const { respuestas } = await hablarConServidor({ dbPath: db, bitacora: bit, llamadas: [["alias-sintetico-alpha", {}]] });
  assert.equal(llamadas(respuestas)[0].isError, true);
  const [l] = leerLineas(bit);
  assert.deepEqual([l.herramienta, l.resultado, l.motivo, l.n_mes], [null, "rechazado", "herramienta-desconocida", 0]);
  assert.equal(readFileSync(join(bit, "bitacora.jsonl"), "utf8").includes("alias-sintetico-alpha"), false);
}));
