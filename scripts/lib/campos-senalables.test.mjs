// Tests de campos-senalables — UNA definición de qué se lee de un estado de cuenta.
// Fixtures 100% SINTÉTICOS. Cero PDFs, cero datos reales.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LECTURA_POR_CAMPO, senalablesPorEntidad, tipoDeCampoSenalable } from "./campos-senalables.mjs";
import { CAMPOS_SENALABLES } from "./plan-verificacion.mjs";
import { CAMPOS } from "./verificacion.mjs";
import { CAMPOS_PERFIL } from "./perfiles.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

test("todo campo señalable declara tipo, entidad, pregunta y bandera", () => {
  for (const [campo, cfg] of Object.entries(LECTURA_POR_CAMPO)) {
    assert.ok(["PORCENTAJE", "FECHA", "IMPORTE"].includes(cfg.tipo), `${campo}: tipo de token válido`);
    assert.ok(typeof cfg.entidad === "string" && cfg.entidad, `${campo}: entidad`);
    assert.ok(typeof cfg.pregunta === "string" && cfg.pregunta.includes("?"), `${campo}: pregunta al capitán`);
    assert.equal(cfg.flag, `--${campo.replace(/_/g, "-")}`, `${campo}: la bandera se deriva del nombre`);
  }
});

test("un campo señalable EXISTE en el modelo de verificación, con su entidad", () => {
  // Un campo que el lector sabe leer y que el modelo no conoce se aprende, se escribe y
  // no lo verifica nadie: el valor entra sin que ninguna vista pueda decir de dónde salió.
  for (const [campo, cfg] of Object.entries(LECTURA_POR_CAMPO)) {
    assert.ok(CAMPOS[cfg.entidad]?.[campo], `${cfg.entidad}.${campo} tiene que estar en CAMPOS (verificacion.mjs)`);
  }
});

test("`CAMPOS_SENALABLES` de plan-verificacion se DERIVA, no se escribe aparte", () => {
  // Era una lista a mano cuyo comentario prometía ser «exactamente la lista CAMPOS de
  // señalar». Dos listas del mismo hecho se separan, y la que se queda atrás manda a
  // TECLEAR un dato que el documento podía dar solo.
  assert.deepEqual(CAMPOS_SENALABLES, senalablesPorEntidad());
  // La forma sigue siendo por ENTIDAD: `cuenta.saldo` se señala, `tarjeta.saldo` no.
  assert.ok(CAMPOS_SENALABLES.cuenta.includes("saldo"));
  assert.ok(!(CAMPOS_SENALABLES.tarjeta || []).includes("saldo"));
});

test("`señalar.mjs` NO vuelve a declarar su propia tabla de campos", () => {
  // Control por SINTAXIS: el defecto que esto caza es que alguien re-escriba el objeto en
  // el CLI «para no importar nada», y entonces el CLI ofrezca un campo que el plan de
  // huecos no sabe que es señalable.
  const src = readFileSync(join(HERE, "..", "señalar.mjs"), "utf8");
  assert.ok(src.includes("campos-senalables.mjs"), "señalar importa la tabla compartida");
  assert.ok(!/const CAMPOS = \{/.test(src), "señalar no declara un objeto CAMPOS propio");
});

test("los campos de PERFIL son los señalables de TARJETA, ni más ni menos", () => {
  // `CAMPOS_PERFIL` es lo que la matriz de calibración mide. Si un campo de tarjeta se
  // pudiera señalar y no estuviera acá, su celda no existiría y la matriz diría COMPLETO
  // con un lector menos. Al revés, mediría un campo que nadie puede aprender.
  assert.deepEqual([...CAMPOS_PERFIL].sort(), [...senalablesPorEntidad().tarjeta].sort());
});

test("tipoDeCampoSenalable devuelve null para lo que el lector NO sabe leer", () => {
  assert.equal(tipoDeCampoSenalable("tasa"), "PORCENTAJE");
  assert.equal(tipoDeCampoSenalable("corte"), "FECHA");
  assert.equal(tipoDeCampoSenalable("limite"), null, "el límite no se señala hoy");
  assert.equal(tipoDeCampoSenalable(undefined), null);
});
