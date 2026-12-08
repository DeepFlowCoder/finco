// ROJOS Parte A del GO sin-perdida-silenciosa — guarda de materialización. Valores SINTÉTICOS.
// Deben fallar contra HEAD (API ausente) y pasar tras el fix.
// Correr: NODE_NO_WARNINGS=1 node --test scripts/lib/onboarding-guarda.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { proyectarEntidades, evaluarMaterializacion, totalEntidades, correspondenciaGuiaMapeo, ENTIDADES_FUERA_DE_GUIA } from "./onboarding-proyeccion.mjs";
import { readFileSync } from "node:fs";

// Guía v2 sintética mínima (alineada con MAPEO).
const GUIA = {
  version: 2,
  areas: [
    { id: "d", titulo: "D", preguntas: [
      { id: "t", texto: "t", slot: "tarjeta[]", tipo: "entidad", entidad: "tarjeta", requerido: false,
        subcampos: [{ campo: "saldo", tipo: "monto", requerido: true }, { campo: "limite", tipo: "monto", requerido: true }] },
    ] },
  ],
};

test("RA3 · proyectarEntidades separa `deprecados` (esperado) de `noMapeados` (ALARMA)", () => {
  const proy = proyectarEntidades({
    "tarjeta.saldo": "x", // slot escalar v1 → deprecado (esperado)
    "cosa[rara].campo": "y", // entidad desconocida → no-mapeado (ALARMA)
    "slot_suelto": "z", // slot suelto → no-mapeado (ALARMA)
    "tarjeta[oro].saldo": "1000.00", // válido
  });
  assert.deepEqual(proy.deprecados, ["tarjeta.saldo"]);
  assert.equal(proy.noMapeados.length, 2, `noMapeados: ${JSON.stringify(proy.noMapeados)}`);
  assert.ok(proy.noMapeados.includes("cosa[rara].campo"));
  assert.ok(proy.noMapeados.includes("slot_suelto"));
});

test("RA1 · proyección VACÍA sobre modelo poblado → guarda ABORTA (no borra)", () => {
  const g = evaluarMaterializacion({ actual: 7, nuevo: 0, noMapeados: 3 });
  assert.equal(g.ok, false);
  assert.ok(["proyeccion-vacia-borraria-modelo", "slots-no-mapeados"].includes(g.motivo));
});

test("RA1 · modelo vacío + proyección vacía → OK (no hay nada que borrar)", () => {
  assert.equal(evaluarMaterializacion({ actual: 0, nuevo: 0, noMapeados: 0 }).ok, true);
});

test("RA2 · caída drástica (5→1, 80%) sin --force → ABORTA; con --force → procede", () => {
  const sin = evaluarMaterializacion({ actual: 5, nuevo: 1, noMapeados: 0 });
  assert.equal(sin.ok, false);
  assert.equal(sin.motivo, "caida-drastica");
  const con = evaluarMaterializacion({ actual: 5, nuevo: 1, noMapeados: 0, force: true });
  assert.equal(con.ok, true);
});

test("RA2 · edición normal (5→4, 20%) NO dispara la guarda", () => {
  assert.equal(evaluarMaterializacion({ actual: 5, nuevo: 4, noMapeados: 0 }).ok, true);
});

test("C · no_mapeados sin encoger (3→3) → ALARMA pero PROCEDE (ya no bloquea aditivo/estable)", () => {
  const g = evaluarMaterializacion({ actual: 3, nuevo: 3, noMapeados: 1 });
  assert.equal(g.ok, true, "estable con no_mapeados no bloquea (FC-030/C)");
  assert.equal(g.alarma, true, "pero es ALARMA, se reporta");
});

// --- Parte C: bloqueo solo si la proyección ENCOGE -------------------------------
test("RC1 · modelo crece (0→16) con no_mapeados>0 → PROCEDE sin --force (aditivo, alarma)", () => {
  const g = evaluarMaterializacion({ actual: 0, nuevo: 16, noMapeados: 5 });
  assert.equal(g.ok, true, "operación aditiva no puede perder nada");
  assert.equal(g.alarma, true);
});

test("RC2 · modelo poblado → proyección 0 (17→0) → SIGUE ABORTANDO", () => {
  const g = evaluarMaterializacion({ actual: 17, nuevo: 0, noMapeados: 0 });
  assert.equal(g.ok, false);
  assert.equal(g.motivo, "proyeccion-vacia-borraria-modelo");
});

test("RC3 · caída ≥50% (10→4) SIGUE ABORTANDO", () => {
  const g = evaluarMaterializacion({ actual: 10, nuevo: 4, noMapeados: 0 });
  assert.equal(g.ok, false);
  assert.equal(g.motivo, "caida-drastica");
});

test("C · no_mapeados CON encogimiento leve (5→4) → BLOQUEA [slots-no-mapeados-con-perdida]", () => {
  const g = evaluarMaterializacion({ actual: 5, nuevo: 4, noMapeados: 1 });
  assert.equal(g.ok, false);
  assert.equal(g.motivo, "slots-no-mapeados-con-perdida");
});

test("cross-check guia↔MAPEO: subcampo declarado SIN entrada en MAPEO → falla CERRADO (throw)", () => {
  const guiaMala = {
    version: 2,
    areas: [{ id: "d", titulo: "D", preguntas: [
      { id: "t", texto: "t", slot: "tarjeta[]", tipo: "entidad", entidad: "tarjeta", requerido: false,
        subcampos: [{ campo: "campo_inexistente_en_mapeo", tipo: "texto", requerido: false }] },
    ] }],
  };
  assert.throws(() => proyectarEntidades({}, guiaMala), /mapeo|divergencia|no-mapeado/i);
});

test("totalEntidades suma las instancias de todas las entidades", () => {
  const proy = proyectarEntidades({
    "participante[a].laboral": "x", "tarjeta[oro].saldo": "1000.00", "tarjeta[oro].limite": "5000.00",
    "meta[em].descripcion": "y",
  });
  assert.equal(totalEntidades(proy), 3); // 1 participante + 1 tarjeta + 1 meta
});

test("proyectarEntidades con la guía real NO lanza (guía → MAPEO ok)", () => {
  const guia = JSON.parse(readFileSync(new URL("../../onboarding/guia.json", import.meta.url), "utf8"));
  assert.doesNotThrow(() => proyectarEntidades({ "tarjeta[oro].saldo": "1000.00" }, guia));
});

test("correspondencia BIDIRECCIONAL guía real ↔ MAPEO es EXACTA (y viceversa)", () => {
  const guia = JSON.parse(readFileSync(new URL("../../onboarding/guia.json", import.meta.url), "utf8"));
  const c = correspondenciaGuiaMapeo(guia);
  assert.ok(c.ok, `divergencia: solo-guia=[${c.soloGuia}] solo-mapeo=[${c.soloMapeo}]`);
});

test("SPEC-PL§E1 + §documentos-5 · la exención guía↔MAPEO es EXACTAMENTE las tres entidades del carril auditado", () => {
  assert.deepEqual([...ENTIDADES_FUERA_DE_GUIA].sort(), ["ingreso", "prestacion", "seguro"]);
});

test("SPEC-PL§E1 · la exención NO apaga la dirección huérfana: una entidad NO exenta ausente de la guía se REPORTA", () => {
  // Guía sintética que sólo pregunta por tarjeta: todo lo demás que MAPEO proyecta queda
  // huérfano y tiene que salir en `soloMapeo` — salvo las dos exentas, que entran por
  // `set-ingreso`/`set-prestacion` a propósito.
  const c = correspondenciaGuiaMapeo(GUIA);
  assert.ok(c.soloMapeo.includes("evento.deadline"), `una entidad no exenta debe reportarse: ${c.soloMapeo.join(",")}`);
  assert.ok(!c.soloMapeo.some((x) => x.startsWith("ingreso.") || x.startsWith("prestacion.")),
    `las exentas NO se reportan como huérfanas: ${c.soloMapeo.join(",")}`);
});
