import { test } from "node:test";
import assert from "node:assert/strict";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";

test("§COMENTAR-RETIRADO · las cuatro rutas de «Comentar» (FIC-17 pieza 1) llevan al tablero por GET y no aceptan POST", () => {
  const ctx = { rutas: { db: "/no/existe.sqlite", local: "/no", store: "/no", sesion: "/no", taxonomia: "/no" }, apagar() {} };
  for (const ruta of ["/comentarios", "/comentarios/nuevo", "/comentarios/simular", "/comentarios/guardar"]) {
    const r = manejar({ metodo: "GET", ruta, ctx });
    assert.equal(r.codigo, 303, ruta);
    assert.deepEqual(r.cabeceras, { location: RUTAS.tablero }, ruta);
    assert.equal(manejar({ metodo: "POST", ruta, cuerpo: {}, ctx }).codigo, 405, ruta);
  }
});
