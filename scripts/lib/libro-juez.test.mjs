// Intent: the judge table approved on card diseno-libro-compartido (FINC-379, part libro-compartido): one judge, each
// refusal a closed reason. The falsifier at the end breaks each control in a copy of the judge and asks that its refusal
// disappear, so a refusal test that cannot fail is caught in the same commit.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { juzgar } from "./libro-juez.mjs";

const ADMIN = { persona: "titular", rol: "capitan" }, HERMANA = { persona: "hermana", rol: "escritura" };
const HERMANO = { persona: "hermano", rol: "escritura" }, VE = { persona: "hermana", rol: "lectura" };
const P = (id, persona_hogar) => ({ id, nombre: `P${id}`, peso: 1, persona_hogar, retirada_en: null });
const PARTES = [1, 2, 3].map((persona_id) => ({ persona_id, peso: 1 }));
const ESTADO = {
  tipo: "libro-compartido", listaHogar: ["titular", "hermana", "hermano"], personas: [P(1, "titular"), P(2, "hermana"), P(3, "hermano")],
  gastos: [{ id: 1, pagador_id: 2, centavos: 3000, estado: "anotado", autor: "hermana", partes: PARTES },
    { id: 2, pagador_id: 2, centavos: 3000, estado: "en-duda", autor: "hermana", partes: PARTES }],
  pagos: [{ id: 1, de_id: 2, a_id: 3, centavos: 500, estado: "dicho", autor: "hermana" },
    { id: 2, de_id: 2, a_id: 3, centavos: 500, estado: "confirmado", autor: "hermana" }],
  plantillas: [{ id: 1, estado: "activa", autor: "hermana", partes: PARTES }],
};
const GASTO = { fecha: "2026-12-01", concepto: "Predial", categoria: "gasto.vivienda", centavos: 1000, pagador_id: 1, prueba: "dicho", reparto: [1, 2, 3] };

/** Each refusal: [name, judge's state, actor, act, closed reason]. */
const RECHAZOS = [
  ["lectura writes nothing", ESTADO, VE, { acto: "gasto-anotar", ...GASTO }, "rol-sin-permiso"],
  ["another kind of household", { ...ESTADO, tipo: "finanzas" }, ADMIN, { acto: "gasto-anotar", ...GASTO }, "hogar-sin-libro"],
  ["unknown act", ESTADO, ADMIN, { acto: "borrar-todo" }, "acto-desconocido"],
  ["a writer adds a person", ESTADO, HERMANA, { acto: "persona-anadir", nombre: "Eva" }, "solo-administra"],
  ["a payment confirmed by someone who is not the receiver", ESTADO, HERMANA, { acto: "pago-confirmar", id: 1 }, "solo-quien-recibe"],
  ["no lo ve by someone who is not the receiver", ESTADO, ADMIN, { acto: "pago-no-lo-ve", id: 1 }, "solo-quien-recibe"],
  ["a confirmed payment cannot be confirmed again", ESTADO, HERMANO, { acto: "pago-confirmar", id: 2 }, "estado-no-permite"],
  ["a payment noted by someone else", ESTADO, HERMANO, { acto: "pago-anotar", de_id: 2, a_id: 1, centavos: 100, fecha: "2026-12-01" }, "solo-quien-paga"],
  ["a payment to oneself", ESTADO, ADMIN, { acto: "pago-anotar", de_id: 1, a_id: 1, centavos: 100, fecha: "2026-12-01" }, "personas-invalidas"],
  ["clarify by someone who is not the author", ESTADO, HERMANO, { acto: "gasto-aclarar", id: 2 }, "solo-autor-o-administra"],
  ["correct by someone who is not the author", ESTADO, HERMANO, { acto: "gasto-corregir", id: 1, ...GASTO }, "solo-autor-o-administra"],
  ["withdraw by someone who is not the author", ESTADO, HERMANO, { acto: "gasto-retirar", id: 1 }, "solo-autor-o-administra"],
  ["a confirmed payment is withdrawn, never corrected", ESTADO, HERMANA, { acto: "pago-corregir", id: 2, centavos: 600, fecha: "2026-12-01" }, "estado-no-permite"],
  ["doubting an expense already in doubt", ESTADO, HERMANO, { acto: "gasto-dudar", id: 2 }, "estado-no-permite"],
  ["a fractional amount", ESTADO, ADMIN, { acto: "gasto-anotar", ...GASTO, centavos: 10.5 }, "monto-invalido"],
  ["a zero amount", ESTADO, ADMIN, { acto: "gasto-anotar", ...GASTO, centavos: 0 }, "monto-invalido"],
  ["an impossible date", ESTADO, ADMIN, { acto: "gasto-anotar", ...GASTO, fecha: "2026-02-31" }, "campos-invalidos"],
  ["a receipt without the proof «con recibo»", ESTADO, ADMIN, { acto: "gasto-anotar", ...GASTO, recibo: { sha256: "a".repeat(64), ruta: "libro/recibos/x.pdf" } }, "recibo-invalido"],
  ["a split among nobody", ESTADO, ADMIN, { acto: "gasto-anotar", ...GASTO, reparto: [] }, "reparto-invalido"],
  ["a template with an unknown cadence", ESTADO, ADMIN, { acto: "plantilla-crear", concepto: "Luz", categoria: "gasto.servicios", centavos: 100, cadencia: "diaria", reparto: [1] }, "cadencia-invalida"],
  ["a template paused by someone who is not the author", ESTADO, HERMANO, { acto: "plantilla-pausar", id: 1 }, "solo-autor-o-administra"],
];

for (const [nombre, estado, actor, acto, motivo] of RECHAZOS) {
  test(`refuses: ${nombre}`, () => assert.deepEqual(juzgar(estado, actor, acto), { ok: false, motivo }));
}

test("a lectura role is refused every act of the table", () => {
  for (const [, estado, , acto] of RECHAZOS.filter((r) => r[3].acto !== "borrar-todo")) {
    assert.equal(juzgar({ ...estado, tipo: "libro-compartido" }, VE, acto).motivo, "rol-sin-permiso", acto.acto);
  }
});

test("the token is the same for the same act and changes with its effect", () => {
  const a = juzgar(ESTADO, ADMIN, { acto: "gasto-anotar", ...GASTO }), b = juzgar(ESTADO, ADMIN, { acto: "gasto-anotar", ...GASTO });
  const c = juzgar(ESTADO, ADMIN, { acto: "gasto-anotar", ...GASTO, centavos: 1001 });
  assert.equal(a.token, b.token);
  assert.notEqual(a.token, c.token);
});

// Falsifier: each control is removed from a COPY of the judge; the act its refusal stops must then pass.
const CONTROLES = [
  ["role lectura", /if \(!puedeEscribir\(actor\)\) return no\("rol-sin-permiso"\);/, RECHAZOS[0]],
  ["household kind", /if \(e\.tipo !== TIPO_LIBRO\) return no\("hogar-sin-libro"\);/, RECHAZOS[1]],
  ["only the receiver answers", /if \(recibe\?\.persona_hogar !== actor\.persona && !porAdministra\) return no\("solo-quien-recibe"\);/, RECHAZOS[4]],
  ["only the payer notes a payment", /if \(!esAdmin\(actor\) && de\.persona_hogar !== actor\.persona\) return no\("solo-quien-paga"\);/, RECHAZOS[7]],
  ["only the author or administrator", /if \(!esAutorOAdmin\(actor, g\)\) return no\("solo-autor-o-administra"\);/g, RECHAZOS[11]],
  ["only the administrator manages people", /if \(!esAdmin\(actor\)\) return no\("solo-administra"\);/g, RECHAZOS[3]],
  ["a confirmed payment is never corrected", /if \(!\["dicho", "no-lo-ve"\]\.includes\(p\.estado\)\) return no\("estado-no-permite"\);/, RECHAZOS[12]],
];
for (const [nombre, patron, [, estado, actor, acto, motivo]] of CONTROLES) {
  test(`falsifier: without «${nombre}» the refusal «${motivo}» disappears`, async () => {
    const dir = mkdtempSync(join(tmpdir(), "libro-falsador-"));
    try {
      const fuente = readFileSync(new URL("./libro-juez.mjs", import.meta.url), "utf8");
      const roto = fuente.replace(patron, "");
      assert.notEqual(roto, fuente, "the control's text was not found: the falsifier would prove nothing");
      copyFileSync(new URL("./libro-cuentas.mjs", import.meta.url), join(dir, "libro-cuentas.mjs"));
      writeFileSync(join(dir, "libro-juez.mjs"), roto);
      const { juzgar: juzgarRoto } = await import(pathToFileURL(join(dir, "libro-juez.mjs")).href);
      assert.notEqual(juzgarRoto(estado, actor, acto).motivo, motivo);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}
