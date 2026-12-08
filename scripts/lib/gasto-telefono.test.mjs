// Tests de «Tu gasto» en el TELÉFONO (D-GASTO 2026-11-11, respuesta 3): la composición B AGREGADA.
//   · el modelo del teléfono NO compone comercios jamás (recibo 0328 intacto): ni el hábito de
//     concentración ni el detalle existen acá, y los módulos ni siquiera nombran la maquinaria del
//     comercio (se mide sobre el FUENTE, no de memoria);
//   · la página dibuja la composición B (hábitos primero), sin JavaScript ni nada de afuera, y con
//     los montos apagados no sale NI UNA cifra;
//   · la ruta `/gasto` de la puerta: con sesión y `ctx.leerGasto` dibuja; sin sesión no lee nada;
//     sin `leerGasto` (la puerta por minutos de los arneses) es `ruta-inexistente`; modelo ilegible
//     es 500 nombrado sin cifras; y «Hoy» la enlaza cuando existe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { componerGastoTelefono, VERSION_GASTO_TELEFONO } from "./gasto-telefono.mjs";
import { paginaGastoTelefono } from "./gasto-telefono-pantalla.mjs";
import { manejarPagos, crearPuerta, RUTAS_PAGOS } from "./pagos-app.mjs";
import { construirModeloPagos } from "./pagos-modelo.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const TAX = JSON.parse(readFileSync(join(HERE, "..", "..", "taxonomy.json"), "utf8"));
const HOY = "2026-10-06";
let id = 0;
const fila = (fecha, descripcion, centavos, categoria = "gasto.restaurantes", extra = {}) => ({ id: ++id, fecha, descripcion, monto_centavos: -centavos, categoria, institucion: "banco-sint", ...extra });

/** Cuántos días de la semana (lunes = 0) caen entre dos fechas ISO, ambas incluidas. */
function fechasDeDiaEntre(desde, hasta, lunesCero) {
  let n = 0;
  for (let t = Date.parse(desde + "T00:00:00Z"); t <= Date.parse(hasta + "T00:00:00Z"); t += 86400000) if ((new Date(t).getUTCDay() + 6) % 7 === lunesCero) n++;
  return n;
}
/** Tres meses de gasto sintético con patrón (viernes caro; quincena el 15 y 30). */
function hogarSint() {
  const filas = [];
  for (const m of ["2026-07", "2026-08", "2026-09", "2026-10"]) {
    for (let d = 1; d <= 28; d++) {
      const fecha = `${m}-${String(d).padStart(2, "0")}`;
      const dow = new Date(fecha + "T00:00:00Z").getUTCDay();
      if (dow === 5) filas.push(fila(fecha, "VIERNESSINT", 40000, "gasto.restaurantes"));
      else if (dow === 2) filas.push(fila(fecha, "MARTESSINT", 10000, "gasto.compras", { institucion: "otro-sint" }));
    }
    filas.push(fila(`${m}-15`, "QUINCENASINT", 80000, "gasto.compras"));
    filas.push(fila(`${m}-02`, "0001 0002", 10000, "sin-categoria"));
  }
  const porMes = Object.fromEntries(["2026-07", "2026-08", "2026-09", "2026-10"].map((m) => [m, { n: filas.filter((x) => x.fecha.startsWith(m)).length }]));
  const ingresos = [{ periodicidad_pago: "quincenal", dia_pago: 15, dia_pago_2: 30 }];
  return { filas, porMes, ingresos };
}

test("el modelo del teléfono agrega y NUNCA compone comercios (recibo 0328 intacto)", () => {
  const { filas, porMes, ingresos } = hogarSint();
  const cobertura = { intervalos: ["banco-sint", "otro-sint"].map((institucion) => ({ institucion, desde: "2026-07-01", hasta: "2026-10-31" })) };
  const t = componerGastoTelefono({ hoy: HOY, filas, tax: TAX, porMes, ingresos, observacion: cobertura });
  assert.equal(t.ok, true);
  assert.equal(t.version, VERSION_GASTO_TELEFONO);
  const x = t.explorar;
  assert.equal(x.detalle, null, "sin detalle comercio → movimientos");
  assert.ok(!x.habitos.some((h) => h.clase === "concentracion-comercio"), "el hábito del comercio no se calcula");
  const diaCaro = x.habitos.find((h) => h.clase === "dia-caro");
  assert.ok(diaCaro, "con días observados, el día caro llega al teléfono");
  assert.equal(diaCaro.dia_mas, 4, "viernes (lunes = 0): el día de los 40 000 del fixture");
  assert.equal(diaCaro.dias_mas, fechasDeDiaEntre("2026-07-01", HOY, 4), "días viernes observados en la ventana, contados aparte");
  // Ni el nombre de un comercio del fixture puede colarse por ningún campo del modelo.
  const crudo = JSON.stringify(t);
  for (const nombre of ["VIERNESSINT", "MARTESSINT", "QUINCENASINT"]) assert.ok(!crudo.includes(nombre), nombre);
  const html = paginaGastoTelefono(t, { montos: true });
  for (const nombre of ["VIERNESSINT", "MARTESSINT", "QUINCENASINT"]) assert.ok(!html.includes(nombre), nombre);
});

test("la página es la composición B (hábitos primero), sin JavaScript ni nada de afuera", () => {
  const { filas, porMes, ingresos } = hogarSint();
  const t = componerGastoTelefono({ hoy: HOY, filas, tax: TAX, porMes, ingresos });
  const h = paginaGastoTelefono(t, { montos: true, rutas: { inicio: "/" } });
  const bloques = [...h.matchAll(/data-bloque="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(bloques, ["controles", "habitos", "resumen", "categorias", "tendencia", "bancos", "ritmo"], "los hábitos mandan: primero");
  for (const prohibido of [/<script/i, /<link/i, /\bsrc=/i, /url\(/i, /:\/\//, /\son[a-z]+=/i]) assert.doesNotMatch(h, prohibido, String(prohibido));
  assert.match(h, /AGREGADOS/, "se dice que los comercios se quedan en la Mac");
  assert.match(h, /href="\/">← Tablero</, "la vuelta al tablero (PR 6, D2: «/» ES el tablero)");
});

test("sin montos no sale NI UNA cifra (la máscara es por construcción)", () => {
  const { filas, porMes, ingresos } = hogarSint();
  const t = componerGastoTelefono({ hoy: HOY, filas, tax: TAX, porMes, ingresos });
  const h = paginaGastoTelefono(t, { montos: false, rutas: { inicio: "/" } });
  const cuerpo = h.split("</style>").at(-1);
  assert.doesNotMatch(cuerpo, /\$\s?\d/, "ni un peso");
  assert.match(cuerpo, /·····/, "la máscara está");
  assert.match(cuerpo, /Montos OCULTOS/);
});

// ── la ruta de la puerta ────────────────────────────────────────────────────────────────────────

const P = 8097, TN = "maquina-sint.tail0000.ts.net", CAP = "capitan@ejemplo.invalid";
const LOCAL = { host: `127.0.0.1:${P}` };
const INSUMOS_PAGOS = JSON.parse(readFileSync(join(HERE, "..", "..", "tests", "fixtures", "pagos", "insumos-denso.json"), "utf8"));
const MODELO_PAGOS = construirModeloPagos(INSUMOS_PAGOS, { hoy: INSUMOS_PAGOS._hoy });
function contextoGasto() {
  const { filas, porMes, ingresos } = hogarSint();
  const modelo = componerGastoTelefono({ hoy: HOY, filas, tax: TAX, porMes, ingresos });
  const c = {
    puerto: P, nombresPermitidos: [{ esquema: "http", nombre: TN, puerto: P }], usuario: CAP, esquema: "http",
    montos: true, lecturasGasto: 0,
    leerModelo: () => ({ ok: true, modelo: MODELO_PAGOS }),
  };
  c.leerGasto = () => { c.lecturasGasto += 1; return modelo; };
  return c;
}
const pedir = (puerta, ctx, { metodo = "GET", ruta = "/", cab = LOCAL, cuerpo = null, cookie = null } = {}) =>
  manejarPagos({ metodo, ruta, cabeceras: cookie ? { ...cab, cookie } : cab, cuerpo, puerta, ctx });
function abrirSesion(puerta, ctx) {
  const r = manejarPagos({ metodo: "POST", ruta: RUTAS_PAGOS.codigo, cabeceras: LOCAL, cuerpo: { codigo: puerta.codigo }, puerta, ctx });
  return r.cabeceras["set-cookie"].split(";")[0];
}

test("/gasto: con sesión dibuja; sin sesión NO lee el modelo; sin leerGasto es ruta-inexistente; y «Hoy» la enlaza", () => {
  const puerta = crearPuerta(); const ctx = contextoGasto();
  const cookie = abrirSesion(puerta, ctx);
  // Sin sesión: 403 y cero lecturas (cero bytes del centinela también acá).
  const fuera = pedir(puerta, ctx, { ruta: RUTAS_PAGOS.gasto });
  assert.equal(fuera.codigo, 403);
  assert.equal(ctx.lecturasGasto, 0, "sin sesión no se lee nada");
  // Con sesión: la página agregada.
  const r = pedir(puerta, ctx, { ruta: RUTAS_PAGOS.gasto, cookie });
  assert.equal(r.codigo, 200, r.motivo);
  assert.match(r.cuerpo, /data-bloque="habitos"/);
  assert.doesNotMatch(r.cuerpo, /VIERNESSINT|QUINCENASINT/, "ni un comercio en la respuesta");
  assert.equal(ctx.lecturasGasto, 1, "se lee por petición, tras la sesión");
  // «Hoy» la enlaza (y sin leerGasto ni la ruta ni el enlace existen).
  const inicio = pedir(puerta, ctx, { cookie });
  assert.match(inicio.cuerpo, new RegExp(`href="${RUTAS_PAGOS.gasto}"`), "«Hoy» enlaza «Tu gasto»");
  const ctxSin = contextoGasto(); delete ctxSin.leerGasto;
  const puerta2 = crearPuerta(); const cookie2 = abrirSesion(puerta2, ctxSin);
  const cuatro = pedir(puerta2, ctxSin, { ruta: RUTAS_PAGOS.gasto, cookie: cookie2 });
  assert.equal(cuatro.codigo, 404);
  assert.equal(cuatro.motivo, "ruta-inexistente");
  assert.doesNotMatch(pedir(puerta2, ctxSin, { cookie: cookie2 }).cuerpo, /Tu gasto</, "sin la ruta, el enlace tampoco");
});

test("/gasto: modelo ilegible es 500 nombrado, sin una cifra", () => {
  const puerta = crearPuerta(); const ctx = contextoGasto();
  ctx.leerGasto = () => ({ ok: false, motivo: "gasto-no-medido" });
  const cookie = abrirSesion(puerta, ctx);
  const r = pedir(puerta, ctx, { ruta: RUTAS_PAGOS.gasto, cookie });
  assert.equal(r.codigo, 500);
  assert.equal(r.motivo, "modelo-ilegible");
  assert.doesNotMatch(r.cuerpo, /\$\s?\d/);
});

test("G2: el receptor conserva periodo/banco/categoría GET sólo después de la sesión", () => {
 const puerta=crearPuerta(), ctx=contextoGasto(); let recibida=null;
 const leer=ctx.leerGasto;
 ctx.leerGasto=(consulta)=>{recibida=consulta;return leer();};
 const consulta={p:"semana",sem:"2026-09-07",banco:"banco-sint",cat:"gasto.restaurantes"};
 manejarPagos({metodo:"GET",ruta:"/gasto",consulta,cabeceras:LOCAL,puerta,ctx});
 assert.equal(recibida,null);
 const cookie=abrirSesion(puerta,ctx);
 const r=manejarPagos({metodo:"GET",ruta:"/gasto",consulta,cabeceras:{...LOCAL,cookie},puerta,ctx});
 assert.equal(r.codigo,200);assert.deepEqual(recibida,consulta);
});
