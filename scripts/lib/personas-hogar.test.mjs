import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validarPersonas, personaDeLogin, permiteClase, juzgarPermisoHogar, idParaPersonaNueva, esIdPersona } from "./personas-hogar.mjs";
import { CLASES_POR_RUTA, claseDeRuta, EXCEPCIONES_DE_SESION } from "./rutas-hogar.mjs";
import { RUTAS, RUTAS_RETIRADAS } from "./app-local/contrato.mjs";
import { RUTAS_HTTP_APP } from "./app-local/app.mjs";

// Identidades inventadas; no se crea ni rellena ninguna lista operativa.
const personas = (rol = "lectura") => [
  { login: "capitan@example.invalid", persona: "titular", nombre: "Capitán sintético", rol: "capitan" },
  { login: "pareja@example.invalid", persona: "pareja", nombre: "Pareja sintética", rol },
];
const pedir = (ruta, { rol = "lectura", metodo = "GET", cuerpo, login = "pareja@example.invalid", lista = personas(rol), ...extra } = {}) =>
  juzgarPermisoHogar({ login, metodo, ruta, cuerpo, ...extra }, lista);

test("H3: lista cerrada, dos personas distintas; vacía no concede identidad", () => {
  assert.deepEqual(validarPersonas(personas()), []);
  assert.deepEqual(validarPersonas([]), []);
  assert.equal(personaDeLogin("pareja@example.invalid", []).ok, false);
  assert.deepEqual(personaDeLogin("pareja@example.invalid", personas()).persona, personas()[1]);
  for (const lista of [null, {}, [null], [personas()[0], personas()[0]],
    [personas()[0], { ...personas()[1], login: personas()[0].login }],
    [personas()[0], { ...personas()[1], persona: "titular" }],
    [...personas(), { ...personas()[1], login: "otra@example.invalid" }],
    [{ ...personas()[1], rol: "capitan" }], [{ ...personas()[0], rol: "escritura" }],
    [{ ...personas()[1], rol: undefined }], [{ ...personas()[1], rol: "admin" }],
    [{ ...personas()[1], nombre: "" }], [{ ...personas()[1], login: " pareja@example.invalid" }],
    [{ ...personas()[1], login: ["pareja@example.invalid"] }],
    [{ ...personas()[1], extra: true }]]) {
    assert.ok(validarPersonas(lista).length);
    assert.equal(personaDeLogin("pareja@example.invalid", lista).ok, false);
  }
});

test("H3: sin login, desconocido, tag o cabecera múltiple => 403 sin identidad reflejada", () => {
  for (const login of [undefined, null, "", "otra@example.invalid", "tag:servidor", "Pareja@example.invalid", " pareja@example.invalid", ["pareja@example.invalid"], {}]) {
    const r = juzgarPermisoHogar({ login, metodo: "GET", ruta: "/tablero" }, personas());
    assert.equal(r.ok, false);
    assert.equal(r.codigo, 403);
    assert.equal(Object.hasOwn(r, "persona"), false);
    assert.equal(JSON.stringify(r).includes("example.invalid"), false);
  }
});

test("H7: matriz completa de roles por clase; desconocidos siempre deniegan", () => {
  const clases = ["lectura", "cotidiana", "solo-capitan", "solo-mac"];
  for (const [rol, esperado] of [["lectura", [true, false, false, false]], ["escritura", [true, true, false, false]], ["capitan", [true, true, true, false]]]) {
    assert.deepEqual(clases.map((clase) => permiteClase(rol, clase)), esperado);
    assert.equal(permiteClase(rol, "inventada"), false);
  }
  for (const rol of [undefined, "admin", "toString", "__proto__", [], {}]) {
    for (const clase of clases) assert.equal(permiteClase(rol, clase), false);
  }
});

test("H7: cada petición usa la lista vigente, sin promoción por tiempo ni rol del cliente", () => {
  const peticion = { login: "pareja@example.invalid", metodo: "POST", ruta: "/pagos/guardar", rol: "capitan", persona: "titular", cuerpo: { rol: "capitan" } };
  const antes = JSON.stringify(peticion);
  assert.equal(juzgarPermisoHogar(peticion, personas()).ok, false);
  assert.equal(juzgarPermisoHogar(peticion, personas("escritura")).ok, true);
  assert.equal(juzgarPermisoHogar(peticion, personas()).ok, false);
  assert.equal(juzgarPermisoHogar(peticion, [personas()[0]]).ok, false);
  assert.equal(JSON.stringify(peticion), antes);
  const lista = personas();
  const r = personaDeLogin(peticion.login, lista);
  r.persona.rol = "capitan";
  assert.equal(juzgarPermisoHogar(peticion, lista).ok, false);
});

test("H6: ninguna combinación real de método y ruta sin clase, ni clases sobrantes", () => {
  const propias = ["GET /entrar", "POST /entrar", "GET /favicon.ico", "POST /salir"];
  assert.deepEqual(Object.keys(CLASES_POR_RUTA).sort(), [...RUTAS_HTTP_APP, ...propias].sort());
  const rutas = new Set(Object.keys(CLASES_POR_RUTA).map((k) => k.split(" ")[1]));
  for (const ruta of [...Object.values(RUTAS), ...Object.keys(RUTAS_RETIRADAS)]) assert.ok(rutas.has(ruta), ruta);
  for (const clase of Object.values(CLASES_POR_RUTA)) assert.ok(["lectura", "cotidiana", "solo-capitan", "solo-mac"].includes(clase));
  assert.ok(Object.isFrozen(CLASES_POR_RUTA));
  for (const ruta of ["/nueva", "/__proto__", "toString", "/tablero?rol=capitan", "/TABLERO"]) assert.equal(pedir(ruta).ok, false);
  for (const metodo of ["POST", "HEAD", "OPTIONS", "get", undefined]) assert.equal(claseDeRuta(metodo, "/tablero"), null);
});

test("H6: entrada y salida son excepciones de sesión nombradas, jamás de identidad o rol", () => {
  assert.deepEqual(EXCEPCIONES_DE_SESION, { "GET /entrar": "enrolar", "POST /entrar": "enrolar", "POST /salir": "salir", "POST /atajo/emparejar": "emparejar-atajo" });
  for (const [metodo, ruta] of [["GET", "/entrar"], ["POST", "/salir"]]) {
    assert.equal(pedir(ruta, { metodo }).ok, true);
    assert.equal(pedir(ruta, { metodo, login: "ajeno@example.invalid" }).ok, false);
  }
  assert.equal(pedir("/gasto.js").sesion, "exigida");
  assert.equal(pedir("/favicon.ico").sesion, "exigida");
  assert.equal(pedir("/graficas").sesion, "exigida");
});

test("H8: todo el catálogo aplica la matriz, incluso POST forjados", () => {
  for (const [clave, clase] of Object.entries(CLASES_POR_RUTA)) {
    const [metodo, ruta] = clave.split(" ");
    const cuerpo = ruta.startsWith("/registro/baja/") ? { accion: "quitar" } : {};
    for (const rol of ["lectura", "escritura", "capitan"]) {
      const lista = rol === "capitan" ? personas() : personas(rol);
      const login = rol === "capitan" ? lista[0].login : lista[1].login;
      assert.equal(pedir(ruta, { metodo, cuerpo, lista, login }).ok, permiteClase(rol, clase), `${clave} ${rol}`);
    }
  }
});

test("H8: las operaciones cotidianas permitidas; papel y recorte sólo en Mac", () => {
  for (const ruta of ["/grupos/guardar", "/cola/guardar", "/etiquetas/guardar", "/reglas/guardar", "/reglas/quitar/guardar", "/pagos/guardar", "/pagos/retirar/guardar", "/registro/guardar", "/tablero/nivel/guardar", "/escenario/guardar", "/semana/guardar", "/actividad/guardar", "/huecos/guardar", "/aplicar/guardar"]) {
    assert.equal(pedir(ruta, { metodo: "POST", rol: "escritura" }).ok, true, ruta);
    assert.equal(pedir(ruta, { metodo: "POST" }).ok, false, ruta);
  }
  for (const ruta of ["/estados/ordenar/guardar", "/estados/cargar/guardar", "/corregir/guardar"]) {
    assert.equal(pedir(ruta, { metodo: "POST", login: personas()[0].login }).ok, false, ruta);
  }
  assert.equal(pedir("/recorte", { login: personas()[0].login }).ok, false);
  // FIC-99: la lista de la bandeja vive en «Tus estados de cuenta»; quien alcanzaba GET /bandeja alcanza GET /estados.
  for (const ruta of ["/bandeja", "/estados"]) assert.equal(pedir(ruta).ok, true, ruta);
  assert.equal(pedir("/asesor/propuestas").ok, true);
  assert.equal(pedir("/asesor/propuestas/aplicar", { metodo: "POST", rol: "escritura" }).ok, false);
  assert.equal(pedir("/apagar", { metodo: "POST", rol: "escritura" }).ok, false);
  for (const ruta of ["/gasto", "/historial", "/presupuesto"]) assert.equal(pedir(ruta).ok, true);
  for (const ruta of ["/cola", "/etiquetas", "/registro/ficha", "/escenario", "/huecos/documento", "/huecos/candidatos"]) assert.equal(pedir(ruta, { metodo: "POST" }).ok, true);
});

// Elección «juntar» del plan de FIC-48 (FIC-99, que precisa I4 del recibo 0392): «Tus estados de cuenta» junta la
// lista de la bandeja con elegir PDF. Por la puerta del hogar nadie alcanza más ni menos que antes de juntarlas.
test("FIC-99: por persona, abrir «Tus estados de cuenta» es lectura y cada acto de estados y de bandeja conserva su clase", () => {
  const sinAlcance = ["POST /estados/ordenar/simular", "POST /estados/ordenar/guardar", "POST /estados/cargar/simular", "POST /estados/cargar/guardar",
    "POST /estados/simular", "POST /estados/guardar", "POST /estados/ocr/simular", "POST /estados/ocr/guardar"];
  const personasYAlcance = [
    ["capitán", "capitan", personas()[0].login, "POST /estados/recibir"],
    ["pareja con escritura", "escritura", personas()[1].login, null],
    ["pareja en lectura", "lectura", personas()[1].login, null],
  ];
  for (const [nombre, rol, login, recibe] of personasYAlcance) {
    const lista = rol === "capitan" ? personas() : personas(rol);
    const puede = (clave) => { const [metodo, ruta] = clave.split(" "); return pedir(ruta, { metodo, lista, login }).ok; };
    assert.equal(puede("GET /estados"), true, `${nombre}: la lista de la bandeja es lectura, como GET /bandeja`);
    assert.equal(puede("GET /bandeja"), true, `${nombre}: la ruta retirada sigue admitida para que redirija`);
    assert.equal(puede("POST /estados/recibir"), recibe !== null, `${nombre}: sólo el capitán manda un PDF`);
    for (const clave of sinAlcance) assert.equal(puede(clave), false, `${nombre}: ${clave} es sólo de la Mac`);
  }
  for (const clave of ["POST /bandeja/ordenar/guardar", "POST /bandeja/cargar/guardar"]) assert.equal(claseDeRuta("POST", clave.split(" ")[1]), null, `${clave} ya no existe`);
});

test("H8: baja mixta, retirar/reactivar cotidianas, quitar sólo capitán, desconocida denegada", () => {
  for (const ruta of ["/registro/baja/simular", "/registro/baja/guardar"]) {
    for (const accion of ["retirar", "reactivar", "quitar", "inventada", undefined, ["retirar"]]) {
      const r = pedir(ruta, { metodo: "POST", rol: "escritura", cuerpo: { accion } });
      assert.equal(r.ok, ["retirar", "reactivar"].includes(accion));
      assert.equal(pedir(ruta, { metodo: "POST", cuerpo: { accion } }).ok, false);
    }
    assert.equal(pedir(ruta, { metodo: "POST", cuerpo: { accion: "quitar" }, login: personas()[0].login }).ok, true);
  }
});

test("H8: todas las rutas reservadas conservan su clase, incluidos simulación y elección", () => {
  const mac = ["GET /corregir", "POST /corregir/elegir", "POST /corregir/causa", "POST /corregir/simular", "POST /corregir/pausar", "POST /corregir/descartar", "POST /corregir/guardar", "POST /corregir/auto/simular", "POST /corregir/auto/guardar", "POST /corregir/csv/simular", "POST /corregir/csv/guardar", "POST /corregir/sin-cuadrar/simular", "POST /corregir/sin-cuadrar/guardar", "GET /recorte", "POST /estados/ordenar/simular", "POST /estados/ordenar/guardar", "POST /estados/cargar/simular", "POST /estados/cargar/guardar",
    // I4 (recibo 0392): incorporar y OCR siguen en la Mac; ver y recibir pasan al capitán (FIC-83, abajo).
    "POST /estados/simular", "POST /estados/guardar", "POST /estados/ocr/simular", "POST /estados/ocr/guardar",
    // FIC-17 pieza 2: agregar un ingreso desde la app es de la Mac, como la ficha.
    "GET /registro/ingreso", "POST /registro/ingreso/simular", "POST /registro/ingreso/guardar",
    // The accountant's package reads a whole year of one person and is saved only from the finco window (FC-Entry 100).
    "GET /registro/contador",
    // FIC-38: «Aparatos» (emparejar con QR, revocar) es de la Mac y del capitán.
    "GET /aparatos", "POST /aparatos/emparejar", "POST /aparatos/emparejar-atajo", "POST /aparatos/revocar",
    // FIC-128: encender la puerta desde «Aparatos» también es de la Mac y del capitán.
    "POST /aparatos/encender",
    // Adding people and the partner's role from «Aparatos»: the same list as `ops/hogar.sh persona|rol`, from the Mac only.
    "POST /aparatos/persona", "POST /aparatos/rol",
    // «Lo que corre solo»: turning avisos, CFO and junta on or off changes this Mac, so it belongs to the Mac and its captain.
    "POST /registro/agentes/encender", "POST /registro/agentes/apagar",
    // «Ocultar montos» is a setting of the Mac window, not of a phone.
    "POST /montos",
    // §asesor-A9: the CFO's tab and its model choice are the Mac's; the phone asks through the message box (below).
    "GET /cfo", "POST /cfo/model", "POST /asesor/propuestas",
    // Another household on this Mac (plan of the two-households work): its folder, its row and its recovery code are the Mac's.
    "POST /hogares/crear"];
  const capitan = ["POST /asesor/propuestas/simular", "POST /asesor/propuestas/aplicar", "POST /registro/baja/simular", "POST /registro/baja/guardar", "POST /apagar",
    // «Suscripciones y comisiones» (PR 6, recibo 0397): decidir no está en la lista cotidiana de D2.
    "POST /suscripciones/simular", "POST /suscripciones/guardar",
    "POST /tarjetas/preparado/abrir", "POST /tarjetas/preparado/descartar",
    // FIC-94: deshacer un acto del CFO lo decide el capitán.
    "POST /semana/deshacer",
    // FC-Entry 115: asking the CFO sends totals to Anthropic; from the phone only whoever administers asks (cfo_telefono = capitan of FINC-369).
    "POST /semana/preguntar",
    // FIC-83: desde su teléfono el capitán sólo manda el PDF a la bandeja; la pareja no lo recibe (FC-Entry 047 D2).
    "POST /estados/recibir",
    // FC-Entry 153: the bridge to the parents' shared book is only for whoever administers this household and that book.
    "POST /tarjetas/puente/mandar", "POST /tarjetas/puente/pago", "POST /tarjetas/puente/no-es-pago", "POST /tarjetas/puente/parte"];
  for (const [clase, esperadas] of [["solo-mac", mac], ["solo-capitan", capitan]]) {
    assert.deepEqual(Object.keys(CLASES_POR_RUTA).filter((k) => CLASES_POR_RUTA[k] === clase).sort(), esperadas.sort());
  }
  for (const ruta of ["/personas", "/personas/rol", "/sesiones/revocar", "/restauracion", "/version/instalar"]) {
    assert.equal(pedir(ruta, { metodo: "POST", login: personas()[0].login }).ok, false);
  }
});

test("P1: jueces puros; sin disco, red, reloj, entorno ni integración anticipada del receptor", () => {
  for (const archivo of ["personas-hogar.mjs", "rutas-hogar.mjs"]) {
    const fuente = readFileSync(new URL(archivo, import.meta.url), "utf8");
    assert.doesNotMatch(fuente, /from ["']node:|process\.|Date\.|new Date|fetch\(|import\(/);
  }
});

// FINC-369 part varias-personas: the captain asked that a household hold more than two people.
const integrante = (persona, rol, login = `${persona}@example.invalid`) => ({ login, persona, nombre: `Integrante ${persona}`, rol });
const hogarDeCuatro = () => [personas()[0], personas("escritura")[1], integrante("hermana", "lectura"), integrante("hermano", "escritura")];

test("varias-personas: más de dos personas, un solo administrador, cada una con su rol", () => {
  const lista = hogarDeCuatro();
  assert.deepEqual(validarPersonas(lista), []);
  assert.equal(juzgarPermisoHogar({ login: "hermana@example.invalid", metodo: "POST", ruta: "/pagos/guardar" }, lista).ok, false);
  assert.equal(juzgarPermisoHogar({ login: "hermano@example.invalid", metodo: "POST", ruta: "/pagos/guardar" }, lista).ok, true);
  assert.equal(juzgarPermisoHogar({ login: "hermana@example.invalid", metodo: "GET", ruta: "/tablero" }, lista).ok, true);
  assert.equal(juzgarPermisoHogar({ login: "hermano@example.invalid", metodo: "POST", ruta: "/aparatos/persona" }, lista).ok, false);
  assert.equal(juzgarPermisoHogar({ login: "titular@example.invalid", metodo: "POST", ruta: "/aparatos/persona" }, lista).ok, false);
});

test("varias-personas: falsador del juez de quién entra: dos administradores, ninguno o ids peligrosos dejan a todos fuera", () => {
  const [capitan, ...resto] = hogarDeCuatro();
  for (const lista of [
    [capitan, { ...resto[0], rol: "capitan" }],
    [{ ...capitan, persona: "otro-admin" }, ...resto],
    [capitan, integrante("../hogar", "lectura")],
    [capitan, integrante("__proto__", "lectura")],
    [capitan, integrante("Hermana", "lectura")],
    [capitan, integrante("", "lectura")],
    [capitan, integrante("a".repeat(33), "lectura")],
    [capitan, ...Array.from({ length: 12 }, (_, i) => integrante(`p${i}`, "lectura"))],
    // FINC-382: ids the code gives an author that is not a person; the history and the save notice would name that person for it.
    // And «Aparatos»'s word for adding a person, which would leave that person impossible to edit there.
    ...["cfo", "hogar", "desconocido", "otra", "sin-registro", "nueva"].map((id) => [capitan, integrante(id, "lectura")]),
  ]) {
    assert.ok(validarPersonas(lista).length, JSON.stringify(lista.map((p) => p.persona)));
    assert.equal(personaDeLogin("hermana@example.invalid", lista).ok, false);
    assert.equal(personaDeLogin(capitan.login, lista).ok, false);
  }
  assert.deepEqual(validarPersonas([capitan, ...Array.from({ length: 11 }, (_, i) => integrante(`p${i}`, "lectura"))]), []);
});

test("varias-personas: una lista de dos personas de antes sigue válida con los mismos ids", () => {
  const deAntes = personas("escritura");
  assert.deepEqual(validarPersonas(deAntes), []);
  assert.deepEqual(deAntes.map((p) => p.persona), ["titular", "pareja"]);
});

test("varias-personas: el id de una persona nueva sale de su nombre, nunca choca ni toma el del administrador", () => {
  const lista = hogarDeCuatro();
  assert.equal(idParaPersonaNueva("María José", lista), "maria-jose");
  assert.equal(idParaPersonaNueva("Hermana", lista), "hermana-2");
  assert.equal(idParaPersonaNueva("Titular", lista), "titular-2");
  assert.equal(idParaPersonaNueva("Nueva", lista), "nueva-2");
  assert.equal(idParaPersonaNueva("CFO", lista), "cfo-2");
  assert.equal(idParaPersonaNueva("Sin registro", lista), "sin-registro-2");
  assert.equal(idParaPersonaNueva("123", lista), "persona-123");
  assert.equal(idParaPersonaNueva("😀", lista), "persona");
  for (const n of ["María José", "Hermana", "123", "😀", "x".repeat(200)]) assert.ok(esIdPersona(idParaPersonaNueva(n, lista)));
});
