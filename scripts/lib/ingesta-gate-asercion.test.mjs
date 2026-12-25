// Guards de FUENTE sobre scripts/ingesta-pdf.mjs para el gate PLAN-0087 ("el gate mira el
// RESULTADO"). No hay tests que EJECUTEN el CLI; estos leen la fuente y fijan dos invariantes
// que una edición futura podría romper en silencio:
//
//   3a — el predicado "¿produce aserción?" NO vive inline en el CLI: se importa de
//        lib/aserciones.mjs (asercionSeriaPosible). Una segunda copia puede divergir del
//        persister y devolver el bug de §B5 (el estado entra sin aserción, mudo).
//   4  — el gate nuevo es ABSOLUTO: su rama [sin-asercion-posible] NO consulta
//        args["sin-asercion"], y su mensaje NO menciona --sin-asercion. Ofrecer una salida
//        que no existe es la afordancia que invita a lo prohibido (lección 9ª).
//
// Fixtures = la fuente misma; no se toca data/, config/, output/ ni finanzas-datos/.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fuenteDeLaParte, fuenteDeLaFamilia } from "../../tests/herramientas/fuente-ingesta-pdf.mjs";

const RUTA_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "ingesta-pdf.mjs");

// La misma máquina de migrate-atomico.test.mjs:83 — la PROSA que documenta el gate (que sí
// nombra --sin-asercion y asercionSeriaPosible, a propósito) no cuenta; sólo el código.
function stripComentarios(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

test("3a — el predicado de aserción NO está inline en ingesta-pdf.mjs: se importa de lib/aserciones.mjs", () => {
  const src = stripComentarios(readFileSync(RUTA_CLI, "utf8"));
  // Se usa la función COMPARTIDA (positivo: si alguien la borra, el gate desaparece y esto cae).
  assert.match(src, /import\s*\{[^}]*\basercionSeriaPosible\b[^}]*\}\s*from\s*["']\.\/lib\/aserciones\.mjs["']/,
    "asercionSeriaPosible debe importarse de ./lib/aserciones.mjs (la única fuente del predicado)");
  assert.match(src, /\basercionSeriaPosible\s*\(/, "el gate debe LLAMAR a asercionSeriaPosible, no reimplementar el predicado");
  // El tell del inline: saldo_cierre es la clave portante del predicado y NO aparece en el CLI
  // (0 ocurrencias medidas). Si reaparece, alguien pegó los early-returns a mano ⇒ segunda copia.
  assert.ok(!/saldo_cierre/.test(stripComentarios(fuenteDeLaFamilia())),
    "el predicado quedó INLINE en el CLI (apareció 'saldo_cierre'): usá asercionSeriaPosible de lib/aserciones.mjs, no una segunda copia (§B5)");
});

test("4 — la rama [sin-asercion-posible] NO tiene puerta trasera: no consulta args[\"sin-asercion\"] ni menciona --sin-asercion", () => {
  const src = stripComentarios(readFileSync(RUTA_CLI, "utf8"));
  const iGate = src.indexOf("[sin-asercion-posible]");
  const iCall = src.lastIndexOf("asercionSeriaPosible", iGate);
  const iExit = src.indexOf("process.exit", iGate);
  // Defensa contra falso verde: si el gate no se encuentra, el test no está mirando nada.
  assert.ok(iGate >= 0 && iCall >= 0 && iCall < iGate && iExit > iGate,
    `no se ubicó el bloque del gate [sin-asercion-posible] en la fuente (iCall=${iCall} iGate=${iGate} iExit=${iExit})`);
  // Ventana = desde la llamada a asercionSeriaPosible hasta el process.exit de la rama. El CÓDIGO
  // de error [sin-asercion-posible] contiene "sin-asercion" pero NO el flag (--sin-asercion) ni la
  // clave de args ("sin-asercion"), así que estos patrones distinguen el flag del código.
  const ventana = src.slice(iCall, iExit);
  assert.ok(!/--sin-asercion/.test(ventana),
    "el mensaje del gate nuevo menciona --sin-asercion: ofrece una salida que NO existe (§4/lección 9ª). Nombrá el arreglo real: revisar --file o --perfil");
  assert.ok(!/["']sin-asercion["']/.test(ventana),
    "el gate [sin-asercion-posible] consulta args[\"sin-asercion\"]: es ABSOLUTO, --sin-asercion NO debe abrirlo (§0.4)");
});

// ── Auto-verificación del saldo: la decisión vive en la lib, y el CLI no la afloja ───────
//
// Mismo estilo que 3a/4: la lib ya está probada borde por borde (verificacion.test.mjs), así
// que lo único que falta cazar es que el CLI le mienta a la lib. Los dos tells que importan:
// pasarle un `lectura` fijo (mataría la guarda de OCR sin que ninguna prueba de la lib caiga)
// y reescribir lo observado al escribirlo (así entró el sello fechado HOY en el material
// rescatado: `{ ...autoVer.marca, verificado_en: <hoy> }`). Desde I6 lo que se escribe es una
// observación y su ✓ lo decide el resolvedor.

test("auto-verificación — el CLI DELEGA la decisión: importa observacionDeSaldoDesdeEstado y le pasa el CUADRE", () => {
  const src = stripComentarios(readFileSync(RUTA_CLI, "utf8"));
  assert.match(src, /import\s*\{[^}]*\bobservacionDeSaldoDesdeEstado\b[^}]*\}\s*from\s*["']\.\/lib\/verificacion\.mjs["']/,
    "observacionDeSaldoDesdeEstado debe importarse de ./lib/verificacion.mjs (una sola compuerta, no dos)");
  const i = src.indexOf("observacionDeSaldoDesdeEstado(");
  assert.ok(i > 0, "el CLI no llama a observacionDeSaldoDesdeEstado: la lectura automática del saldo desapareció");
  const llamada = src.slice(i, src.indexOf("});", i) + 3);
  assert.match(llamada, /\bcuadre\s*:/,
    "la llamada no pasa `cuadre`: sin el veredicto del cuadre la lib falla cerrada y la lectura automática deja de existir (o peor, alguien la afloja para que funcione)");
  assert.match(llamada, /\blectura\s*:/, "la llamada no declara `lectura`");
  assert.match(llamada, /\bhoy\s*:/, "la llamada no pasa `hoy`: la lib es pura, el reloj lo pone el CLI");
});

test("auto-verificación — `lectura` sale de --ocr, no de una constante (si no, la guarda de OCR muere muda)", () => {
  const src = stripComentarios(readFileSync(RUTA_CLI, "utf8"));
  const i = src.indexOf("observacionDeSaldoDesdeEstado(");
  const llamada = src.slice(i, src.indexOf("});", i) + 3);
  const m = /\blectura\s*:\s*([^,\n]+)/.exec(llamada);
  assert.ok(m, "no se encontró el argumento `lectura`");
  assert.match(m[1], /\bocr\b/,
    "`lectura` está fijo: tiene que derivarse de args.ocr para declarar por dónde entró el documento");
});

test("auto-verificación — la observación entra TAL CUAL y por la puerta del resolvedor (I6): sin sello suelto ni re-fecha", () => {
  const src = stripComentarios(readFileSync(RUTA_CLI, "utf8"));
  assert.ok(!/\bmarcarVerificacion\s*\(/.test(stripComentarios(fuenteDeLaFamilia())), "la ingesta vuelve a escribir un sello suelto: el ✓ sale de la resolución (`aplicarObservaciones`)");
  const i = src.indexOf("aplicarObservaciones(db, [{ ...autoVer.observacion");
  assert.ok(i > 0, "no se encontró la observación automática entrando por `aplicarObservaciones`");
  const linea = src.slice(i, src.indexOf("\n", i));
  assert.ok(!/efectivo_en|verificado_en|valor\s*:/.test(linea),
    "la observación se escribe modificada. Su fecha y su valor los fija la lib con el ESTADO; sobrescribirlos le regala a un documento viejo la frescura de hoy — el sello que miente.");
});

// ── El carril manual (§manual) y el gate absoluto ───────────────────────────────────────────
//
// El modo `sin-asercion` del carril manual NO es la bandera histórica `--sin-asercion`: aquélla
// CORRIGE una lectura (el capitán transcribe un componente impreso que el OCR no leyó) y vuelve a
// pasar por el predicado COMPARTIDO; ésta renuncia a la red de saldo entera. El test fija que el
// bloque `if (args.manual)` no consulta la bandera, y que re-pasa el predicado importando
// `simularConjuntoManual` (que llama a `asercionSeriaPosible`).

test("manual — completa el insumo y vuelve a pasar por el predicado compartido, sin consultar --sin-asercion", () => {
  const src = stripComentarios(readFileSync(RUTA_CLI, "utf8"));
  const carril = stripComentarios(fuenteDeLaParte("carril-manual"));
  assert.match(carril, /import\s*\{[^}]*\bsimularConjuntoManual\b[^}]*\}\s*from\s*["']\.\.\/correccion-manual\.mjs["']/,
    "el carril manual debe importar simularConjuntoManual, que re-pasa el predicado compartido asercionSeriaPosible");
  const iManual = src.indexOf("if (args.manual)");
  assert.ok(iManual > 0, "no se ubicó el bloque --manual");
  const iFin = src.indexOf("if (!r.ok)", iManual);
  const bloque = src.slice(iManual, iFin > iManual ? iFin : undefined) + carril;
  assert.ok(!/--sin-asercion/.test(bloque),
    "el carril manual menciona --sin-asercion: el modo sin-asercion NO es la bandera histórica, no debe nombrarla");
  assert.ok(!/args\["sin-asercion"\]/.test(bloque),
    "el carril manual consulta args[\"sin-asercion\"]: esa puerta sigue ABSOLUTA fuera del carril manual");
});
