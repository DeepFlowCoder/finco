// recorrido-pasos — the steps of the household journey, written once for the two places that run them: the slow batch on
// Linux (`scripts/lib/recorrido-hogar.test.mjs`, the code tree copied under the system temp folder) and the Mac of
// GitHub's runner (`ops/dev/publicacion/recorrido-mac.mjs`, the dmg's finco.app installed into an empty usage folder).
// What differs between them is how an install is opened (`abrir`) and whether the statement that only OCR can read is
// part of the journey (`conOcr`); every step below is the same code in both.
//
// An install, whichever way it was opened, offers: `arbol` (the folder whose code runs), `datos`, `libro`, `dir`, `web`
// (HTTP client with a cookie), `nodo(script, ...args)` (a Node child of the install, with the same environment as the
// app), `intentosDeRed()` and `llamadasAlAsesor()`. The modules the steps call in-process (the household files, the phone
// door) are imported from the install's own `arbol`, so the Mac run exercises the packaged code and not the checkout.
//
// Material is invented; no step reads `data/` of anyone.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { altaDeFicha, altaDeIngresoDesdeElInicio, formularios, incorporarEstado, incorporarEstadoOcr, textoVisible } from "./recorrido-hogar.mjs";
import { MARCAS, estadoAmex, estadoDeFixture, estadoDeImagen } from "./recorrido-estados.mjs";

const cargar = (arbol, ruta) => import(pathToFileURL(join(arbol, ruta)).href);
async function modulosDe(arbol) {
  const [datos, disco, receptor, unidad, nombres] = await Promise.all(["scripts/lib/datos-hogar.mjs", "scripts/lib/hogar-disco.mjs", "scripts/lib/hogar-receptor.mjs", "scripts/lib/hogar-unidad.mjs", "scripts/lib/nombres-del-hogar.mjs"].map((r) => cargar(arbol, r)));
  return { LIBRO: datos.LIBRO, DIFERENCIA_EXPLICADA: nombres.DIFERENCIA_EXPLICADA, ...disco, ...receptor, ...unidad };
}

const HOY_DIA = "2026-02-03";

const leer = (libro, sql) => {
  const h = new DatabaseSync(libro, { readOnly: true });
  try { return h.prepare(sql).all().map((x) => ({ ...x })); } finally { h.close(); }
};
const sha = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");
// Importar arma el hogar en una generación nueva y mueve el puntero: el libro vivo ya no está en la ruta del arranque.
const libroDe = (instalacion, m) => m.rutaHogar(m.LIBRO, instalacion.arbol);
const PAREJA = "pareja@ejemplo.invalid";
const NOMBRE_TAILNET = "casa.ejemplo.invalid";
const ultimoJson = (r) => JSON.parse(r.stdout.trim().split("\n").at(-1));

/** Lo que el hogar guarda y la segunda instalación debe reconocer como suyo. */
const huella = (libro) => ({
  movimientos: leer(libro, "SELECT fecha, descripcion, monto_centavos FROM transaccion ORDER BY fecha, descripcion, monto_centavos"),
  tarjetas: leer(libro, "SELECT etiqueta, institucion, limite_centavos, corte, pago FROM tarjeta ORDER BY etiqueta"),
  estados: leer(libro, "SELECT institucion, periodo, archivo, filas FROM estado_cuenta ORDER BY institucion, periodo"),
  aserciones: leer(libro, "SELECT institucion, periodo, saldo_cierre_centavos FROM asercion_saldo ORDER BY institucion, periodo"),
  aprendizaje: leer(libro, "SELECT fila_ref, modo_fallo, campo_asercion FROM aprendizaje_ingesta ORDER BY id"),
});


// Un reloj fijo: el registro de un dato de portal lleva la fecha de HOY, y «hoy» no puede moverse entre corridas.
export const HOY = "2026-02-03T18:00:00Z";

/**
 * Carries one invented household through the journey. Leaves every install it opened OPEN: the caller closes them.
 * @param {import("node:test").TestContext} t
 * @param {{ abrir: (opciones: { hoy: string }) => Promise<any>, conOcr?: boolean, alPaso?: (nombre: string) => void }} contexto  `alPaso` hears the name of each step as it starts (the Mac run names its screenshots with it).
 */
export async function recorrerHogarNuevo(t, { abrir, conOcr = false, alPaso = () => {} }) {
  const paso = (nombre, paso) => { alPaso(nombre); return t.test(nombre, paso); };
  const A = await abrir({ hoy: HOY });
  let B = null;
  const m = await modulosDe(A.arbol);
  await paso("1 · el arranque guiado de un hogar vacío ofrece los tres pasos", async () => {
    const r = await A.web.get("/registro");
    assert.equal(r.codigo, 200);
    const texto = textoVisible(r.cuerpo);
    assert.match(texto, /Tu tablero se arma con tres cosas/);
    for (const paso of ["Paso 1 de 3 Tu ingreso", "Paso 2 de 3 Tus cuentas, tarjetas y préstamos", "Paso 3 de 3 Tu primer estado de cuenta"]) assert.ok(texto.includes(paso), `falta «${paso}»`);
    assert.equal(leer(A.libro, "SELECT COUNT(*) AS n FROM transaccion")[0].n, 0, "el hogar nuevo empieza sin movimientos");
  });

  await paso("el ingreso y la tarjeta Amex se dan de alta por sus formularios", async () => {
    const ingreso = await altaDeIngresoDesdeElInicio(A.web, { etiqueta: "Ingreso inventado", modalidad: "observado", neto: "30000", "periodicidad-pago": "mensual", "dia-pago": "15", fuente: "declarado" });
    assert.ok(ingreso.ok, ingreso.paso);
    // Saved from the guided start, it lands back on the board's guided start with step 2 next, not on an empty form.
    const texto = textoVisible(ingreso.respuesta.cuerpo);
    assert.match(texto, /✓ Guardaste el ingreso de Ingreso inventado\. Sigue con tus tarjetas, cuentas y préstamos\./);
    assert.ok(texto.includes("1 de 3"), "the progress reads 1 de 3");
    assert.match(texto, /Paso 1 de 3 Tu ingreso .*✓ Listo · Agregar otro ingreso/);
    assert.ok(!texto.includes("Guardar ingreso"), "the empty income form is not drawn again");
    assert.match(ingreso.respuesta.cuerpo, /data-paso="1" data-estado="hecho"/);
    assert.match(ingreso.respuesta.cuerpo, /data-paso="2" data-estado="siguiente"[\s\S]*?<button class="k-boton is-filled" type="submit">Agregar una cuenta<\/button>/);
    // The minimum comes from the portal, so after its statement the card lacks only the balance at the cut-off (step 2 opens that page).
    const amex = await altaDeFicha(A.web, { entidad: "tarjeta", modo: "alta", etiqueta: "Tarjeta Amex", interes: "cobra", "v.institucion": "amex", "v.limite": "50000", "f.limite": "portal", "v.corte": "16", "f.corte": "portal", "v.pago": "8", "f.pago": "portal", "v.tasa": "40", "f.tasa": "portal", "v.pago-minimo": "400", "f.pago-minimo": "portal", "fecha.portal": HOY_DIA, fuente_comun: "portal" });
    assert.ok(amex.ok, amex.paso);
    assert.deepEqual(leer(A.libro, "SELECT etiqueta, institucion FROM tarjeta"), [{ etiqueta: "Tarjeta Amex", institucion: "amex" }]);
  });

  let traerAmex = null;
  const entra = (r, n) => assert.match(r.resultado, new RegExp(`✓ Entró al libro \\(${n} movimientos nuevos\\)`), r.resultado.slice(0, 400));

  await paso("2 · un estado por cada emisor entra por las rutas de la app y cuadra", async () => {
    const bbva = await incorporarEstado(A.web, { nombre: "bbva-2026-01.pdf", bytes: estadoDeFixture("estado-bbva-sintetico.xhtml", MARCAS.bbva) });
    entra(bbva, 3);
    const hsbc = await incorporarEstado(A.web, { nombre: "hsbc-2026-01.pdf", bytes: estadoDeFixture("estado-hsbc-sintetico.xhtml", MARCAS.hsbc) });
    assert.match(hsbc.resultado, /✓ Entró al libro/, hsbc.resultado.slice(0, 400));
    const santander = await incorporarEstado(A.web, { nombre: "santander-2026-01.pdf", bytes: estadoDeFixture("estado-santander-credito-sintetico.xhtml", MARCAS["santander-credito"]) });
    assert.match(santander.resultado, /✓ Entró al libro/, santander.resultado.slice(0, 400));

    // El primer estado de Amex de un hogar vacío no se reconoce solo: entra desde «Traer el estado» de la cuenta ya dada de alta.
    const registro = await A.web.get("/registro?de=todo");
    const traer = registro.cuerpo.match(/href="(\/estados\?cuenta=[^"]+)"/)?.[1].replace(/&amp;/g, "&");
    assert.ok(traer, "«Traer el estado» no llevó a la cuenta");
    traerAmex = traer.slice(traer.indexOf("?"));
    const amex = await incorporarEstado(A.web, { nombre: "amex-2026-01.pdf", bytes: estadoAmex(), consulta: traerAmex });
    entra(amex, 3);
    assert.ok(!amex.resultado.includes(m.DIFERENCIA_EXPLICADA), "an exact statement is not told as a difference");
    const pagina = await A.web.get(traer);
    assert.equal(pagina.codigo, 200, "the card's Estados page opens after its statement");
    assert.match(textoVisible(pagina.cuerpo), /Tu estado de ene 2026 ya está\. Falta el saldo al corte: la lectura de tu estado no lo pudo confirmar\. .* Anotar el saldo al corte desde la app/);

    assert.deepEqual(leer(A.libro, "SELECT institucion, periodo FROM estado_cuenta ORDER BY institucion").map((x) => `${x.institucion}:${x.periodo}`),
      ["amex:2026-01", "bbva:2026-01", "hsbc:2026-01", "santander/likeu:2026-01"]);
    assert.deepEqual(leer(A.libro, "SELECT institucion, periodo FROM asercion_saldo ORDER BY institucion").map((x) => `${x.institucion}:${x.periodo}`),
      ["amex:2026-01", "bbva:2026-01", "hsbc:2026-01", "santander/likeu:2026-01"], "cada estado que entró dejó su aserción de saldo");
  });

  await paso("2 · an Amex statement off by two cents enters typed as an explained difference, and the app says so", async () => {
    // Two cents fit inside Amex's rounding tolerance: the statement enters, and never as a plain match.
    const [enero] = leer(A.libro, "SELECT saldo_cierre_centavos AS cierre FROM asercion_saldo WHERE institucion = 'amex' AND periodo = '2026-01'");
    const amex = await incorporarEstado(A.web, { nombre: "amex-2026-02.pdf", bytes: estadoAmex({ centavosDeMas: 2, anterior: enero.cierre }), consulta: traerAmex });
    entra(amex, 3);
    assert.ok(amex.resultado.includes(m.DIFERENCIA_EXPLICADA), amex.resultado.slice(0, 400));
    assert.deepEqual(leer(A.libro, "SELECT periodo, veredicto_tipo, residual_centavos FROM asercion_saldo WHERE institucion = 'amex' ORDER BY periodo"), [
      { periodo: "2026-01", veredicto_tipo: null, residual_centavos: null },
      { periodo: "2026-02", veredicto_tipo: "descuadre-explicable", residual_centavos: 2 },
    ]);
    const estados = textoVisible((await A.web.get("/estados")).cuerpo);
    assert.match(estados, /amex · feb 2026 ◌ Diferencia explicada ◌ Diferencia explicada ✓ Cuadra/, "«Cuadre y continuidad» marks the month and chains it to January");
    assert.match(estados, /amex · ene 2026 ✓ Cuadra/);
  });

  await paso("2 · un estado cuyo pie y resumen no concuerdan no entra al libro", async () => {
    const antes = leer(A.libro, "SELECT COUNT(*) AS n FROM transaccion")[0].n;
    const r = await incorporarEstado(A.web, { nombre: "bbva-2026-02.pdf", bytes: estadoDeFixture("estado-bbva-pie-y-resumen-no-concuerdan.xhtml", MARCAS.bbva) });
    assert.match(r.resultado, /✗ No entró\. Los movimientos que leímos no suman el total que dice el estado/, r.resultado.slice(0, 400));
    assert.equal(leer(A.libro, "SELECT COUNT(*) AS n FROM transaccion")[0].n, antes, "el rechazado no dejó movimientos");
    assert.equal(leer(A.libro, "SELECT COUNT(*) AS n FROM estado_cuenta WHERE institucion = 'bbva' AND periodo = '2026-02'")[0].n, 0);
    // The announcement is a warning (never the green box), says which statement, why and what next, and carries the action,
    // all before the first panel of the page.
    const caja = r.cuerpo.match(/<div class="acuse acuse-ojo"[^>]*>[\s\S]*?<\/div>/)?.[0];
    assert.ok(caja, "a statement that did not enter is not announced in the warning tone");
    assert.doesNotMatch(r.cuerpo, /<div class="acuse">/, "the green success box is still drawn");
    const dicho = textoVisible(caja);
    assert.match(dicho, /^⚠ Tu estado de feb 2026 no entró: 0 de 1 /, dicho);
    assert.match(dicho, /Los movimientos que leímos no suman el total que dice el estado/);
    assert.match(dicho, /bbva-2026-02\.pdf/);
    assert.match(dicho, /Queda en su carpeta, en espera/);
    assert.match(caja, /<a class="es-enlace" href="\/corregir\?institucion=bbva&amp;periodo=2026-02">Ayudar a revisar la lectura →<\/a>/);
    assert.ok(r.cuerpo.indexOf(caja) < r.cuerpo.indexOf('class="es-hoja"'), "the warning is not above the page's first panel");
  });

  await paso("3 · the board's first action names the debt, the amount to pay and who says it", async () => {
    // The Santander credit statement that entered in step 2 closes on the total debt and prints its deferred balance
    // (12,000.00 and 2,500.00), so the amount to avoid interest exists: 9,500. The card declares its balance from the
    // portal because it is created after that statement, which therefore observed no balance for it.
    const santander = await altaDeFicha(A.web, { entidad: "tarjeta", modo: "alta", etiqueta: "Tarjeta Santander", interes: "cobra", "v.institucion": "santander/likeu", "v.saldo": "12000", "f.saldo": "portal", "v.limite": "40000", "f.limite": "portal", "v.corte": "16", "f.corte": "portal", "v.pago": "5", "f.pago": "portal", "v.tasa": "45", "f.tasa": "portal", "v.pago-minimo": "620", "f.pago-minimo": "portal", "fecha.portal": HOY_DIA, fuente_comun: "portal" });
    assert.ok(santander.ok, santander.paso);
    const tablero = await A.web.get("/tablero");
    assert.equal(tablero.codigo, 200);
    const primera = tablero.cuerpo.match(/<article class="pd-tarjeta"[^>]*>[\s\S]*?<\/article>/)?.[0];
    assert.ok(primera, "the board brings no «Por decidir» row");
    assert.equal(textoVisible(primera), "5 feb Paga Tarjeta Santander fecha límite · para no pagar intereses · del estado de cuenta de ene 2026 $9,500 mín. $620 Ya lo pagué");
    assert.match(primera, /href="\/pagos#pago-tarjeta-tarjeta-santander"/, "«Ya lo pagué» leads to that debt");
  });

  await paso("3 · a BBVA month without deferred debt shows its amount to pay", async () => {
    // The BBVA statement of step 2 prints no «saldo cargo a meses» line, and its flow block closes with «saldo cargos»
    // equal to «saldo deudor total» (1,100.00): the reader measures the deferred balance at zero (FC-Entry 112), so the
    // amount to avoid interest is the whole debt. Its due day falls after Santander's so the row comes second.
    const bbva = await altaDeFicha(A.web, { entidad: "tarjeta", modo: "alta", etiqueta: "Tarjeta BBVA", interes: "cobra", "v.institucion": "bbva", "v.saldo": "1100", "f.saldo": "portal", "v.limite": "30000", "f.limite": "portal", "v.corte": "16", "f.corte": "portal", "v.pago": "6", "f.pago": "portal", "v.tasa": "50", "f.tasa": "portal", "v.pago-minimo": "300", "f.pago-minimo": "portal", "fecha.portal": HOY_DIA, fuente_comun: "portal" });
    assert.ok(bbva.ok, bbva.paso);
    const filas = (await A.web.get("/tablero")).cuerpo.match(/<article class="pd-tarjeta"[^>]*>[\s\S]*?<\/article>/g) ?? [];
    assert.equal(textoVisible(filas[1] ?? ""), "6 feb Paga Tarjeta BBVA fecha límite · para no pagar intereses · del estado de cuenta de ene 2026 $1,100 mín. $300 Ya lo pagué");
  });

  await paso("4 · una fila corregida desde «Corregir» se vuelve a juzgar por el cuadre", async () => {
    const r = await incorporarEstado(A.web, { nombre: "santander-2026-01.pdf", bytes: estadoDeFixture("estado-santander-debito-manual-importe.xhtml", MARCAS["santander-debito"]) });
    assert.match(r.resultado, /✗ No entró/, "el importe mal leído no cuadra solo");
    const enlace = r.enlaces.find((h) => h.startsWith("/corregir?"));
    assert.ok(enlace, "el resultado no ofrece «Ayudar a revisar la lectura»");
    const mes = await A.web.get(enlace);
    const elegir = formularios(mes.cuerpo).find((f) => f.action === "/corregir/elegir" && f.botones.includes("Corregir línea 4 de la página 2"));
    assert.ok(elegir, "el renglón del traspaso no se ofrece");
    let p = await A.web.enviar(elegir, { ref: "p2:4" });
    p = await A.web.enviar(formularios(p.cuerpo).find((f) => f.action === "/corregir/causa"), { modo: "importe-mal-leido" });
    p = await A.web.enviar(formularios(p.cuerpo).find((f) => f.action === "/corregir/simular"), { importe: "2300.00" });
    const guardar = formularios(p.cuerpo).find((f) => f.action === "/corregir/guardar");
    assert.ok(guardar, "la corrección que cuadra no ofreció escribir");
    const sinGuardar = leer(A.libro, "SELECT COUNT(*) AS n FROM transaccion WHERE descripcion = 'TRASPASO A TARJETA'")[0].n;
    assert.equal(sinGuardar, 0, "simular no escribe");
    await A.web.enviar(guardar);
    assert.deepEqual(leer(A.libro, "SELECT fecha, monto_centavos FROM transaccion WHERE descripcion = 'TRASPASO A TARJETA'"), [{ fecha: "2026-01-15", monto_centavos: -230000 }]);
    assert.deepEqual(leer(A.libro, "SELECT fila_ref, modo_fallo FROM aprendizaje_ingesta"), [{ fila_ref: "p2:4", modo_fallo: "importe-mal-leido" }]);
  });

  if (conOcr) {
    await paso("2 · un estado que es sólo imagen entra por el OCR del paquete y cuadra", async () => {
      const antes = leer(A.libro, "SELECT COUNT(*) AS n FROM estado_cuenta")[0].n;
      const r = await incorporarEstadoOcr(A.web, { nombre: "captacion-2026-03.pdf", bytes: estadoDeImagen("estado-santander-debito-sintetico.xhtml") });
      assert.equal(r.etapa, "listo", `el carril del OCR se detuvo en «${r.etapa}»: ${r.texto.slice(0, 400)}`);
      assert.match(r.texto, /✓ Entró al libro/, r.texto.slice(0, 400));
      assert.equal(leer(A.libro, "SELECT COUNT(*) AS n FROM estado_cuenta")[0].n, antes + 1, "el estado de imagen dejó su registro");
    });
  }

  const antesDeExportar = huella(A.libro);

  await paso("5 y 6 · exportar de «Tus datos», importar en otra instalación y cancelar sobre un hogar con datos", async () => {
    const zip = join(A.dir, "hogar.zip");
    const exportado = A.nodo("scripts/datos.mjs", "exportar", zip, "-");
    assert.equal(exportado.status, 0, exportado.stderr);
    assert.ok(existsSync(zip));

    B = await abrir({ hoy: HOY });
    const visto = ultimoJson(B.nodo("scripts/datos.mjs", "inspeccionar", zip));
    assert.equal(visto.resumen.enUso.vacio, true, "la otra instalación está vacía");
    const hecho = ultimoJson(B.nodo("scripts/datos.mjs", "importar", zip, visto.resumen.sello));
    assert.equal(hecho.ok, true, JSON.stringify(hecho));
    assert.deepEqual(huella(libroDe(B, m)), antesDeExportar, "la otra instalación trae las mismas filas, cuentas y corrección");

    // Cancelar: sobre un hogar con datos, ver el resumen no cambia nada; un sello que ya no es el visto se rechaza.
    const libroAntes = sha(libroDe(B, m));
    const sobre = ultimoJson(B.nodo("scripts/datos.mjs", "inspeccionar", zip));
    assert.equal(sobre.resumen.enUso.vacio, false, "ahora el hogar B está en uso");
    assert.equal(sha(libroDe(B, m)), libroAntes, "inspeccionar no escribe");
    const rechazado = B.nodo("scripts/datos.mjs", "importar", zip, "0".repeat(64));
    assert.notEqual(rechazado.status, 0, "un sello que no es el visto no importa nada");
    assert.equal(sha(libroDe(B, m)), libroAntes, "el import rechazado deja el hogar B igual");
    assert.deepEqual(huella(libroDe(B, m)), antesDeExportar);
  });

  await paso("7 · la segunda persona ve el hogar por «¿Quién eres?» y por la puerta del teléfono, y no puede restaurar ni incorporar", async () => {
    const estadosAntes = huella(A.libro).estados;
    const dirHogar = join(A.datos, "hogar");
    m.guardarPersonas(dirHogar, [{ login: "capitan@ejemplo.invalid", persona: "titular", nombre: "Capitán inventado", rol: "capitan" },
      { login: PAREJA, persona: "pareja", nombre: "Pareja inventada", rol: "lectura" }]);

    // En la Mac: con la pareja en la lista, nada se dibuja antes de saber quién mira.
    const desvio = await A.web.get("/tablero");
    assert.equal(desvio.codigo, 303);
    assert.match(desvio.cabeceras.location, /^\/quien/);
    const pregunta = await A.web.get(desvio.cabeceras.location);
    assert.equal(pregunta.codigo, 200);
    assert.match(textoVisible(pregunta.cuerpo), /¿Quién eres\?.*Capitán inventado.*Pareja inventada/);
    const eleccion = formularios(pregunta.cuerpo).find((f) => f.action === "/quien" && f.ocultos.persona === "pareja");
    assert.ok(eleccion, "no hay botón para la pareja");
    assert.equal((await A.web.enviar(eleccion)).codigo, 303);
    const tablero = await A.web.get("/tablero");
    assert.equal(tablero.codigo, 200);
    assert.match(textoVisible(tablero.cuerpo), /Tablero del hogar/);
    for (const [metodo, ruta] of [["GET", "/aparatos"], ["GET", "/corregir"], ["POST", "/estados/guardar"], ["POST", "/estados/recibir"]]) {
      const r = metodo === "GET" ? await A.web.get(ruta) : ruta === "/estados/recibir"
        ? await A.web.subir(ruta, [{ nombre: "amex-2026-02.pdf", bytes: estadoAmex({ dia: "17" }) }]) : await A.web.post(ruta, {});
      assert.equal(r.codigo, 403, `${metodo} ${ruta} en la Mac con la pareja`);
    }

    assert.deepEqual(huella(A.libro).estados, estadosAntes, "la pareja no incorporó ningún estado");

    // En el teléfono: la puerta del hogar con su propio juez; sólo la identidad del aparato de la red privada se inventa.
    const config = m.configuracionHogar({ hogar: true, raiz: A.arbol, "tailnet-host": NOMBRE_TAILNET });
    const ahora = new Date(HOY);
    const puerta = m.crearManejadorHogar({ config, apagar() {}, reloj: () => ahora, version() {}, quienEs: () => ({ id: "telefono-inventado", login: PAREJA }) });
    const cabeceras = { host: `${NOMBRE_TAILNET}:8094`, origin: `http://${NOMBRE_TAILNET}:8094`, "tailscale-user-login": PAREJA, "x-forwarded-for": "100.64.0.2" };
    const pedir = (extra) => puerta({ metodo: "GET", ruta: "/tablero", remoto: "127.0.0.1", cabeceras, ...extra });
    assert.equal((await pedir()).codigo, 403, "sin enrolar la puerta no enseña el hogar");
    m.abrirEnrolamiento(config.dir, "pareja", "CODIGO-INVENTADO", ahora);
    const entrada = await pedir({ metodo: "POST", ruta: "/entrar", cuerpo: { codigo: "CODIGO-INVENTADO" } });
    assert.equal(entrada.codigo, 303);
    cabeceras.cookie = entrada.cabeceras["set-cookie"].split(";")[0];
    const vista = await pedir();
    assert.equal(vista.codigo, 200);
    assert.match(textoVisible(vista.cuerpo), /Tablero del hogar/);
    for (const [metodo, ruta] of [["GET", "/aparatos"], ["POST", "/estados/guardar"], ["POST", "/estados/recibir"], ["POST", "/registro/baja/guardar"]]) {
      assert.equal((await pedir({ metodo, ruta, cuerpo: {} })).codigo, 403, `${metodo} ${ruta} desde el teléfono`);
    }
    assert.deepEqual(huella(A.libro).estados, estadosAntes, "desde el teléfono tampoco entró ningún estado");
  });

  await paso("8 · todo el recorrido corrió sin red hacia afuera y sin asesor", () => {
    for (const i of [A, B]) {
      assert.deepEqual(i.intentosDeRed(), [], "alguien intentó salir de la máquina");
      assert.deepEqual(i.llamadasAlAsesor(), [], "el asesor estaba apagado y alguien lo llamó");
    }
  });
}
