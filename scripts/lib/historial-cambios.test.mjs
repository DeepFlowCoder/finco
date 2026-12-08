import { test } from "node:test";
import assert from "node:assert/strict";
import { componerHistorial, REGISTROS_POR_PAGINA, ACCIONES_DE_HISTORIAL, ENTIDADES_DE_HISTORIAL, PERSONAS_DE_HISTORIAL, DISPOSITIVOS_DE_HISTORIAL, VIAS_DE_HISTORIAL, RESULTADOS_DE_HISTORIAL } from "./historial-cambios.mjs";
import { CAMPOS_DE_HISTORIAL, validarEstado, VERSION_APP } from "./app-local/contrato.mjs";
import { NOMBRES_DEL_HISTORIAL, nombreDeHistorial } from "./nombres-del-hogar.mjs";
import { filaHistorial, textoHistorial, CENTINELA_HISTORIAL } from "../../tests/fixtures/historial/registro.mjs";

const componer = (...filas) => componerHistorial(textoHistorial(filas));
const estado = (historial) => ({ version: VERSION_APP, pagina: "historial", huecos: [], historial: { estado: "disponible", ...historial } });

test("A2 proyecta sólo campos cerrados; ni nombres, cifras, rutas, hashes ni texto libre", () => {
  const h = componer(filaHistorial());
  assert.deepEqual(h.registros[0], { inicio: "2026-10-07T01:34:00.000Z", accion: "editar", entidad: "tarjeta", quien: "titular", dispositivo: "mac", via: "terminal", resultado: "guardado" });
  assert.ok(!JSON.stringify(h).includes(CENTINELA_HISTORIAL));
  const hostil = componer(filaHistorial({ acto: CENTINELA_HISTORIAL, entidad: CENTINELA_HISTORIAL, quien: CENTINELA_HISTORIAL, dispositivo: CENTINELA_HISTORIAL, via: CENTINELA_HISTORIAL }));
  assert.ok(!JSON.stringify(hostil).includes(CENTINELA_HISTORIAL));
  for (const acto of ["__proto__", "constructor", "toString", "set-tarjeta --saldo", null]) assert.equal(componer(filaHistorial({ acto, comando: acto })).registros[0].accion, "otro");
});

test("A2 distingue guardado, no-op, error sin cambio y cambio seguido de error", () => {
  for (const [escrito, exit, resultado] of [[true, 0, "guardado"], [false, 0, "sin-cambios"], [false, 1, "rechazado"], [true, 1, "cambios-con-error"]]) {
    assert.equal(componer(filaHistorial({ escrito, exit })).registros[0].resultado, resultado);
  }
});

test("A2 conserva registros anteriores sin inventar autor, entidad ni resultado de escritura", () => {
  const r = componer({ inicio: "2026-10-06T01:00:00Z", comando: "onboarding-modelo", exit: 0 }).registros[0];
  assert.equal(r.quien, "sin-registro");
  assert.equal(r.dispositivo, "sin-registro");
  assert.equal(r.entidad, "sin-registro");
  assert.equal(r.via, "sin-registro");
  assert.equal(r.resultado, "sin-detalle");
  assert.equal(r.accion, "guardar");
});

test("A2 declara filas ilegibles y un append parcial; una fila mala no oculta las siguientes", () => {
  const malas = [null, [], {}, filaHistorial({ inicio: "2026-02-30T01:00:00.000Z" }), filaHistorial({ inicio: "ayer" }), filaHistorial({ exit: "0" }), filaHistorial({ escrito: "sí" })];
  const texto = textoHistorial(malas) + "{incompleta\n" + textoHistorial([filaHistorial()]);
  const h = componerHistorial(texto);
  assert.equal(h.omitidos, malas.length + 1);
  assert.equal(h.total, 1);
  assert.equal(componerHistorial("  \n\n").omitidos, 0);
});

test("A2 ordena por instante y último append; página completa, siguiente, última y sin solapamientos", () => {
  const filas = Array.from({ length: REGISTROS_POR_PAGINA + 1 }, (_, i) => filaHistorial({ inicio: new Date(Date.UTC(2026, 9, 7, 1, i)).toISOString() }));
  const texto = textoHistorial(filas);
  const uno = componerHistorial(texto);
  const dos = componerHistorial(texto, "2");
  assert.equal(uno.registros.length, REGISTROS_POR_PAGINA);
  assert.equal(dos.registros.length, 1);
  assert.equal(uno.registros[0].inicio, filas.at(-1).inicio);
  assert.equal(dos.registros[0].inicio, filas[0].inicio);
  assert.deepEqual(componerHistorial(texto, "999"), dos);
  assert.equal(new Set([...uno.registros, ...dos.registros].map((r) => r.inicio)).size, filas.length);
  assert.equal(componer(filaHistorial(), filaHistorial({ quien: "pareja" })).registros[0].quien, "pareja");
});

test("A2 valida la página sin aceptar rutas, exponentes ni parámetros repetidos", () => {
  for (const pagina of ["0", "-1", "1.5", "1e2", "../registro", "", [], ["1", "2"], null, 1]) assert.equal(componerHistorial("", pagina).motivo, "pagina-invalida");
});

test("A2 contrato y nombres cubren los mismos vocabularios cerrados", () => {
  const listas = { accion: ACCIONES_DE_HISTORIAL, entidad: ENTIDADES_DE_HISTORIAL, quien: PERSONAS_DE_HISTORIAL, dispositivo: DISPOSITIVOS_DE_HISTORIAL, via: VIAS_DE_HISTORIAL, resultado: RESULTADOS_DE_HISTORIAL };
  for (const [campo, lista] of Object.entries(listas)) {
    assert.deepEqual(CAMPOS_DE_HISTORIAL[campo], lista);
    assert.deepEqual(Object.keys(NOMBRES_DEL_HISTORIAL[campo]).sort(), [...lista].sort());
    for (const id of lista) assert.ok(nombreDeHistorial(campo, id).length > 2);
  }
  assert.equal(nombreDeHistorial("accion", CENTINELA_HISTORIAL), "Sin detalle");
  assert.equal(nombreDeHistorial("__proto__", "constructor"), "Sin detalle");
});

test("A2 contrato fail-closed: página inválida, metadato libre y campo adicional se niegan", () => {
  const h = componer(filaHistorial());
  assert.deepEqual(validarEstado(estado(h)), []);
  for (const cambio of [{ pagina: 0 }, { paginas: 2 }, { total: -1 }, { registros: null }, { estado: "ausente" }]) assert.ok(validarEstado(estado({ ...h, ...cambio })).length);
  for (const cambio of [{ quien: CENTINELA_HISTORIAL }, { accion: CENTINELA_HISTORIAL }, { descripcion: CENTINELA_HISTORIAL }, { inicio: CENTINELA_HISTORIAL }]) {
    assert.ok(validarEstado(estado({ ...h, registros: [{ ...h.registros[0], ...cambio }] })).length);
  }
});
