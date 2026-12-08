import { test } from "node:test";
import assert from "node:assert/strict";
import { componerPendientesDatos, claveDePendiente } from "./pendientes-datos.mjs";
import { componerPuestaAPunto, filtroDePersona, etapaDePendiente, viaDePendiente, agruparPorTarea, ETAPAS, VIAS, FILTROS_FIJOS, tokenDePersona } from "./puesta-a-punto.mjs";
import { ETAPAS_DE_PUESTA, VIAS_DE_PUESTA } from "./app-local/contrato.mjs";
import { juzgarPermisoHogar } from "./personas-hogar.mjs";
import { RUTAS } from "./app-local/contrato.mjs";

const hoy = "2026-11-19";
const participantes = [{ id: 1, nombre: "Persona alfa" }, { id: 2, nombre: "Persona beta" }];
const nombres = participantes.map((p) => p.nombre);
// Un hogar sintético: una tarjeta de alfa (sin día de pago firmado), un préstamo de beta sin día, una
// cuenta de los dos, una cuenta sin titular y una carpeta sin cosa.
const hogar = () => componerPendientesDatos({
  hoy, participantes, verificaciones: [], documentos: [],
  porEntidad: {
    tarjeta: [{ etiqueta: "Tarjeta alfa", institucion: "banco-a", participante_id: 1, titular: null }, { etiqueta: "Tarjeta gama", institucion: "banco-e", participante_id: 1, titular: null }],
    prestamo: [{ etiqueta: "Préstamo beta", institucion: "banco-b", participante_id: 2, titular: null, dia_pago: null }],
    cuenta: [{ etiqueta: "Cuenta común", institucion: "banco-c", titular: "mancomunada" }, { etiqueta: "Cuenta sola", institucion: "banco-d", titular: null }],
  },
  cobertura: { cuentas: [
    { cuenta: "banco-a", filas: [{ periodo: "2026-09", estado: "falta" }, { periodo: "2026-10", estado: "en-disco", legible: "texto" }] },
    { cuenta: "banco-e", filas: [{ periodo: "2026-09", estado: "cargado" }, { periodo: "2026-10", estado: "falta" }] },
    { cuenta: "banco-b", filas: [{ periodo: "2026-10", estado: "cargado" }] },
    { cuenta: "banco-c", filas: [{ periodo: "2026-10", estado: "cargado" }] },
    { cuenta: "banco-d", filas: [{ periodo: "2026-10", estado: "cargado" }] },
    { cuenta: "carpeta-x", filas: [{ periodo: "2026-10", estado: "cargado" }] },
  ] },
  requeridos: [{ entidad: "prestamo", etiqueta: "Préstamo beta", campo: "dia_pago", motivo: "sin-dia" }],
});
const requeridas = (p) => new Set([claveDePendiente("dato-por-confirmar", { entidad: "prestamo", etiqueta: "Préstamo beta" }, "dia_pago")].filter((k) => p.lista.some((x) => x.clave === k)));
const puesta = (de = null, extra = {}) => {
  const p = hogar();
  // Los nombres visibles, como los arma `ver` desde las fichas.
  const visibles = new Map(["Tarjeta alfa", "Préstamo beta", "Cuenta común", "Cuenta sola"].map((e, i) => [`${["tarjeta", "prestamo", "cuenta", "cuenta"][i]}|${e.toLowerCase()}`, e]));
  return componerPuestaAPunto(p, { participantes: nombres, requeridas: requeridas(p), nombres: visibles, filtro: filtroDePersona(de, nombres), ...extra });
};

test("0408: meses por tarjeta, sin mezclar años ni esconder el pendiente único", async () => {
  const { filaDeTarea, tareasDeFicha } = await import("./app-local/pantallas/registro.mjs");
  const p = hogar();
  const base = p.lista.find((t) => t.clase === "estado" && t.motivo === "falta-descargar");
  const lista = [
    { ...base, alcance: "2026-01", objeto: { ...base.objeto, etiqueta: "tarjeta alfa" } },
    { ...base, alcance: "2025-12", objeto: { ...base.objeto, etiqueta: "tarjeta alfa" }, clave: "p-" + "a".repeat(64) },
    { ...base, alcance: "2026-02", clave: "p-" + "b".repeat(64), objeto: { entidad: "tarjeta", etiqueta: "Tarjeta beta" } },
  ];
  const grupo = tareasDeFicha(lista)[0];
  const html = filaDeTarea(grupo);
  assert.match(html, /tarjeta alfa: dic 2025, ene 2026; Tarjeta beta: feb 2026/);
  assert.match(html, /href="\/estados"/);
  const uno = filaDeTarea(tareasDeFicha(lista.slice(2))[0], { enFicha: true });
  assert.match(uno, /1 estado de cuenta por bajar[^]*Tarjeta beta: feb 2026/);
  assert.doesNotMatch(uno, /dic 2025|ene 2026/);
});

test("I2: los vocabularios de la vista son los del contrato de la app", () => {
  assert.deepEqual([...ETAPAS], [...ETAPAS_DE_PUESTA]);
  assert.deepEqual([...VIAS], [...VIAS_DE_PUESTA]);
});

test("I2: la siguiente acción es lo que el tablero necesita hoy; después, el documento recibido", () => {
  const p = puesta();
  assert.equal(p.siguiente.etapa, "bloquea");
  assert.equal(p.siguiente.etiqueta, "Préstamo beta", "la ficha recibe el nombre exacto, no el normalizado");
  assert.deepEqual([p.siguiente.via, p.siguiente.campo], ["ficha", "dia_pago"]);
  const etapas = p.tareas.map((g) => g.primera.etapa);
  assert.deepEqual(etapas, [...etapas].sort((a, b) => ETAPAS.indexOf(a) - ETAPAS.indexOf(b)), "lo que más estorba primero");
  const bandeja = p.tareas.find((g) => g.via === "bandeja");
  assert.equal(bandeja.primera.etapa, "documento-recibido");
  assert.equal(bandeja.primera.etiqueta, "Tarjeta alfa");
  assert.ok(p.tareas.some((g) => g.via === "portal"), "el mes por bajar es OTRA tarea: se resuelve en otro sitio");
  assert.equal(p.n, hogar().n, "sin filtro la puesta muestra TODA la lista de I1");
});

test("I2: el filtro es por titular; compartida y por asignar no se confunden; lo del hogar sólo en todo", () => {
  const todo = puesta();
  const alfa = puesta(tokenDePersona(0));
  const beta = puesta(tokenDePersona(1));
  const dos = puesta("los-dos");
  const sin = puesta("por-asignar");
  assert.ok(alfa.tareas.every((g) => g.primera.titular.persona === "Persona alfa"));
  assert.ok(beta.tareas.every((g) => g.primera.titular.persona === "Persona beta"));
  assert.ok(dos.tareas.every((g) => g.primera.titular.estado === "compartida"));
  assert.ok(sin.tareas.every((g) => g.primera.titular.estado === "por-asignar"));
  assert.ok(sin.tareas.some((g) => g.primera.etiqueta === "Cuenta sola"));
  assert.ok(sin.tareas.some((g) => g.primera.entidad === "documental"), "una carpeta sin cosa es por asignar");
  for (const f of [todo, alfa, beta, dos, sin]) assert.equal(f.tareas.reduce((a, g) => a + g.n, 0), f.n, "las tareas suman lo filtrado");
  assert.equal(alfa.n + beta.n + dos.n + sin.n, todo.n, "cada pendiente cae en exactamente un filtro");
  assert.deepEqual(todo.opciones.map((o) => o.valor), ["todo", "persona-1", "persona-2", "los-dos", "por-asignar"]);
  assert.deepEqual(todo.opciones.map((o) => o.n), [todo.n, alfa.n, beta.n, dos.n, sin.n]);
  // Un gasto fijo sin persona es del hogar: no se vende como «titular por asignar».
  const p = componerPendientesDatos({ hoy, participantes, verificaciones: [], documentos: [], cobertura: { cuentas: [] },
    porEntidad: { gasto_fijo: [{ etiqueta: "Renta", monto_centavos: 1 }] }, requeridos: [{ entidad: "gasto_fijo", etiqueta: "Renta", campo: "monto", motivo: "campo-vacio" }] });
  const g = componerPuestaAPunto(p, { participantes: nombres, filtro: filtroDePersona("por-asignar", nombres) });
  assert.equal(g.n, 0);
  const t = componerPuestaAPunto(p, { participantes: nombres, filtro: filtroDePersona(null, nombres) });
  assert.equal(t.siguiente.titular.estado, "hogar");
  assert.equal(t.siguiente.via, "huecos", "sin ficha, el dato se confirma en Los Huecos");
});

test("I2: el filtro es fail-closed y jamás un nombre: lo desconocido cae en todo y se dice", () => {
  assert.deepEqual(filtroDePersona(null, nombres), { valor: "todo", persona: null, valido: true });
  assert.deepEqual(filtroDePersona("persona-2", nombres), { valor: "persona-2", persona: "Persona beta", valido: true });
  for (const malo of ["Persona alfa", "persona-3", "persona-0", "titular", "pareja", "<x>", "todo ", "x".repeat(500)]) {
    assert.equal(filtroDePersona(malo, nombres).valor, "todo", malo);
    assert.equal(filtroDePersona(malo, nombres).valido, false, malo);
  }
  for (const f of FILTROS_FIJOS) assert.equal(filtroDePersona(f, nombres).valido, true);
});

test("I2: filtrar no cambia sesión ni autorización: el permiso sale del login y la ruta, nunca del filtro", () => {
  const personas = [{ login: "capitan@sint", persona: "titular", nombre: "Capitán sint", rol: "capitan" },
    { login: "pareja@sint", persona: "pareja", nombre: "Pareja sint", rol: "lectura" }];
  for (const login of ["capitan@sint", "pareja@sint"]) {
    const sin = juzgarPermisoHogar({ login, metodo: "GET", ruta: RUTAS.registro, cuerpo: {} }, personas);
    for (const de of ["persona-1", "persona-2", "los-dos", "por-asignar", "titular", "pareja"]) {
      const con = juzgarPermisoHogar({ login, metodo: "GET", ruta: RUTAS.registro, cuerpo: { de } }, personas);
      assert.deepEqual(con, sin, `${login} · de=${de}`);
    }
    // Abrir la ficha desde la puesta a punto: la MISMA clase con o sin la vuelta.
    const ficha = { entidad: "prestamo", modo: "editar", etiqueta: "Préstamo beta", campo: "dia_pago" };
    assert.deepEqual(juzgarPermisoHogar({ login, metodo: "POST", ruta: RUTAS.registroFicha, cuerpo: { ...ficha, de: "persona-1", pendiente: "p-" + "a".repeat(64) } }, personas),
      juzgarPermisoHogar({ login, metodo: "POST", ruta: RUTAS.registroFicha, cuerpo: ficha }, personas));
  }
  // Ni la lectura cambia de persona: la identidad es la del login, y el filtro no aparece en el juez.
  const r = juzgarPermisoHogar({ login: "pareja@sint", metodo: "GET", ruta: RUTAS.registro, cuerpo: { de: "persona-1" } }, personas);
  assert.match(JSON.stringify(r), /pareja/);
  assert.doesNotMatch(JSON.stringify(r), /persona-1|titular/);
});

test("I2: volver al MISMO pendiente: sigue con su acción, o ya no está; una clave sin forma se ignora", () => {
  const antes = puesta();
  const clave = antes.siguiente.clave;
  const sigue = puesta(null, { foco: clave });
  assert.equal(sigue.foco.clave, clave);
  assert.equal(sigue.foco.sigue.clave, clave);
  // Resuelto: el préstamo ya tiene su día.
  const p = componerPendientesDatos({ ...structuredClone({ hoy, participantes, verificaciones: [], documentos: [], cobertura: { cuentas: [] } }),
    porEntidad: { prestamo: [{ etiqueta: "Préstamo beta", institucion: "banco-b", participante_id: 2, dia_pago: 12 }] } });
  const resuelto = componerPuestaAPunto(p, { participantes: nombres, filtro: filtroDePersona(null, nombres), foco: clave });
  assert.deepEqual(resuelto.foco, { clave, sigue: null, decidible: true });
  // Si el registro no se pudo leer, su ausencia no decide nada.
  const ciego = componerPuestaAPunto({ ...p, desconocidas: ["registro"], estado: "desconocido", n: null }, { participantes: nombres, filtro: filtroDePersona(null, nombres), foco: clave });
  assert.equal(ciego.foco.decidible, false);
  // El foco busca en TODA la lista: filtrado fuera no es «resuelto».
  const filtrado = puesta(tokenDePersona(0), { foco: clave });
  assert.equal(filtrado.foco.sigue.clave, clave);
  assert.equal(puesta(null, { foco: "p-zz" }).foco, null);
  assert.equal(puesta(null, { foco: "<script>" }).foco, null);
});

test("I2: cada pendiente lleva a un acto que YA existe; nada de cifras", () => {
  const vias = new Set();
  for (const p of hogar().lista) {
    const v = viaDePendiente(p);
    assert.ok(VIAS.includes(v.via), v.via);
    vias.add(v.via);
    assert.ok(ETAPAS.includes(etapaDePendiente(p)));
  }
  assert.ok(vias.has("ficha") && vias.has("bandeja") && vias.has("portal") && vias.has("alta"));
  assert.doesNotMatch(JSON.stringify(puesta()), /centavos|_centavos|monto/);
});

test("0399 + PP1: las tareas conservan todos los pendientes de datos, sin clasificación", () => {
  const p = hogar();
  const r = componerPuestaAPunto(p, { participantes: nombres, filtro: filtroDePersona(null, nombres) });
  const sin = r.tareas.filter((g) => g.clase === "clasificacion");
  assert.equal(sin.length, 0);
  assert.ok(!VIAS.includes("grupos"));
  assert.throws(() => viaDePendiente({ clase: "clasificacion", objeto: { entidad: "tarjeta" } }), /clase-de-pendiente-desconocida/);
  // Ninguna clave se pierde ni se duplica; cada tarea es UNA clase en UNA vía.
  assert.equal(r.tareas.reduce((a, g) => a + g.n, 0), p.lista.length);
  assert.equal(new Set(r.tareas.map((g) => `${g.clase}|${g.via}`)).size, r.tareas.length);
  for (const g of r.tareas) assert.deepEqual([g.primera.clase, g.primera.via], [g.clase, g.via]);
  // El dato que el tablero necesita hoy se cuenta dentro de su tarea.
  const req = new Set(p.lista.filter((x) => x.clase === "dato" && x.alcance === "dia_pago").map((x) => x.clave));
  const conReq = componerPuestaAPunto(p, { participantes: nombres, requeridas: req, filtro: filtroDePersona(null, nombres) });
  assert.equal(conReq.tareas[0].bloquean, req.size);
  assert.deepEqual(agruparPorTarea([]), []);
});

test("0399: la caja de la ficha es por TAREA: una fila con su conteo y su botón; sin «Responsable por asignar»", async () => {
  const { filaDeTarea, tareasDeFicha, queCuentaLaTarea } = await import("./app-local/pantallas/registro.mjs");
  const p = componerPendientesDatos({ hoy, participantes, verificaciones: [], documentos: [],
    cobertura: { cuentas: [{ cuenta: "banco-a", filas: [{ periodo: "2026-09", estado: "falta" }, { periodo: "2026-10", estado: "falta" }] }] },
    porEntidad: { tarjeta: [{ etiqueta: "Tarjeta alfa", institucion: "banco-a", participante_id: 1, titular: null }] } });
  const tareas = tareasDeFicha(p.lista.filter((x) => x.objeto.etiqueta === "tarjeta alfa"));
  const html = tareas.map((g) => filaDeTarea(g, { enFicha: true })).join("");
  const filas = [...html.matchAll(/<li class="reg-fila" data-tarea="([^"]+)"/g)].map((m) => m[1]);
  // FIC-17 pieza 2: sólo el ÚLTIMO estado de cada cuenta es pendiente; sep queda como historia opcional.
  assert.doesNotMatch(html, /sep 2026/);
  assert.ok(!filas.includes("clasificacion|grupos"));
  assert.doesNotMatch(html, /sin categoría|href="\/grupos"/);
  assert.match(html, /<span class="reg-nombre">1 estado de cuenta por bajar del portal de tu banco · tarjeta alfa: oct 2026<\/span>[\s\S]*?href="\/estados"/);
  assert.match(html, /tarjeta alfa: oct 2026/);
  const puesta = componerPuestaAPunto(p, { participantes: nombres });
  const portal = puesta.tareas.find((g) => g.via === "portal");
  assert.match(filaDeTarea(portal), /tarjeta alfa: oct 2026/);
  const { resumenDeTareas } = await import("./app-local/pantallas/registro.mjs");
  assert.match(resumenDeTareas(tareas), /tarjeta alfa: oct 2026/);
  // Lo de la ficha se resuelve ahí mismo: sin botón a sí misma.
  assert.match(html, /data-tarea="dato\|ficha"[^]*?aquí abajo, en esta ficha<\/span><\/span><\/li>/);
  assert.doesNotMatch(html, /Responsable|responsable/);
  // Un responsable ASIGNADO sí se dice.
  const conResp = tareas.map((g) => ({ ...g, primera: { ...g.primera, responsable: "Persona beta" } }));
  assert.match(filaDeTarea(conResp[0], { enFicha: true }), /le toca a Persona beta/);
  for (const g of tareas) assert.match(queCuentaLaTarea(g), /^\d+ \p{L}/u);
  assert.match(html, /<span class="reg-nombre">\d+ datos? por completar o confirmar<\/span>/, "dentro de la ficha, sus datos son de ella");
  assert.ok(filas.includes("estado|portal"));
});

test("0399: el contrato de la puesta exige tareas que SUMAN lo filtrado y cuya acción es de su tarea", async () => {
  const { validarEstado, VERSION_APP } = await import("./app-local/contrato.mjs");
  const conteo = { papel: 0, palabra: 0, sin_papel: 1, falta: 0, total: 1 };
  const p = puesta();
  const reg = (puestaX) => ({ version: VERSION_APP, pagina: "registro", huecos: [], fichas: { tarjeta: [], prestamo: [], cuenta: [] }, resumen: conteo, pide: [], retiradas: { tarjeta: [], prestamo: [] },
    puesta: { ...puestaX, filtro_invalido: false } });
  const errores = (x) => validarEstado(reg(x)).filter((e) => e.startsWith("registro.puesta"));
  assert.deepEqual(errores(p), []);
  const [g0, ...resto] = p.tareas;
  assert.ok(errores({ ...p, tareas: [{ ...g0, n: g0.n + 1 }, ...resto] }).includes("registro.puesta:tareas-no-suman"));
  assert.ok(errores({ ...p, tareas: resto }).includes("registro.puesta:tareas-no-suman"), "una tarea perdida se nota");
  assert.ok(errores({ ...p, tareas: [{ ...g0, via: g0.via === "ficha" ? "bandeja" : "ficha" }, ...resto] }).includes("registro.puesta.tarea#0:primera-ajena"));
  assert.ok(errores({ ...p, desconocidas: ["clasificacion"] }).includes("registro.puesta:fuentes-desconocidas-sin-forma"));
  assert.ok(errores({ ...p, tareas: [{ ...g0, cosas: g0.n + 1 }, ...resto] }).includes("registro.puesta.tarea#0:sin-conteo"));
  assert.ok(errores({ ...p, tareas: undefined }).includes("registro.puesta:tareas-no-lista"));
});

test("0399 + I5: la diferencia entre tu respuesta y un documento es SU tarea (se elige), no un dato por completar", async () => {
  const { filaDeTarea } = await import("./app-local/pantallas/registro.mjs");
  const base = { objeto: { entidad: "prestamo", etiqueta: "préstamo beta" }, titular: { estado: "persona", persona: "Persona beta" }, responsable: null };
  const lista = [
    { ...base, clave: "p-" + "a".repeat(64), clase: "dato", causa: "diferencia-de-fuentes", alcance: "tasa", motivo: "documento-discrepa" },
    { ...base, clave: "p-" + "b".repeat(64), clase: "dato", causa: "diferencia-de-fuentes", alcance: "plazo", motivo: "documento-discrepa" },
    { ...base, clave: "p-" + "c".repeat(64), clase: "dato", causa: "dato-por-confirmar", alcance: "dia_pago", motivo: "campo-vacio" },
  ].map((p) => ({ ...p, entidad: p.objeto.entidad, etiqueta: "Préstamo beta", etapa: etapaDePendiente(p), ...viaDePendiente(p) }));
  const tareas = agruparPorTarea(lista);
  assert.deepEqual(tareas.map((g) => [g.tarea, g.n]), [["diferencia|ficha", 2], ["dato|ficha", 1]]);
  assert.equal(tareas.reduce((a, g) => a + g.n, 0), lista.length);
  assert.match(filaDeTarea(tareas[0]), /2 datos donde el documento dice otra cosa que tu respuesta: elige cuál usar/);
  assert.match(filaDeTarea(tareas[0], { enFicha: true }), /2 datos donde el documento dice otra cosa: elige cuál usar[\s\S]*aquí abajo, en esta ficha/);
});

test("ROJO→VERDE P8: el ingreso que falta se da de alta en la Mac (vía perfil) y es un dato que falta", () => {
  const p = { clave: "p-" + "a".repeat(64), clase: "dato", causa: "objeto-faltante", objeto: { entidad: "ingreso", etiqueta: "ingreso del hogar" }, alcance: "existencia", motivo: "sin-ingreso" };
  assert.deepEqual(viaDePendiente(p), { via: "perfil" });
  assert.equal(etapaDePendiente(p), "dato-necesario");
  assert.ok(VIAS.includes("perfil"));
});
