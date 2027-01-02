// icono-finanzas — el ICONO de la app local «finco», DIBUJADO desde su fuente.
//
// No es un PNG en el repo: la fuente es este archivo, la imagen se genera con
// `node scripts/icono-finanzas.mjs`, y el rasterizado + el codec PNG son los de `icono-base.mjs`.
//
// POR QUÉ OTRO DIBUJO. El capitán confundía el icono de «Los Huecos» con la app: son dos apps en
// dos puertos, y un icono que se le parece al otro es la misma confusión con otro nombre. Así que
// se distinguen en las DOS cosas que se ven a 16 px: el COLOR del fondo (huecos es pizarra
// oscura, finco es el verde jade del sistema de diseño aprobado) y la FORMA (huecos es un
// anillo, finco son tres barras que suben).
//
// LA IDENTIDAD sale del sistema de diseño del tablero del hogar (`tokens.json` del diseño v2):
// fondo = `acento` claro (#0f7a5c, «el único color de marca»), figura = `papel` claro (#f3f5f4).
// Sin logotipo: el sistema no tiene uno y un icono no es el lugar para estrenarlo. Las barras
// no cargan dato ninguno (no son cifras del capitán): son la forma de «finanzas», nada más.
//
// ES PURO: sólo importa el rasterizador y el codec de `icono-base.mjs` (que a su vez sólo
// importa `node:zlib`). Quien escribe el archivo es el CLI.
import { LADO_FUENTE, TAMANOS_ICONSET, codificarPNG, enCuadradoRedondeado, rasterizar } from "./icono-base.mjs";

export { LADO_FUENTE, TAMANOS_ICONSET };

/**
 * Fracciones del lado. El cuadrado y su esquina son los MISMOS que los de huecos (los dos
 * iconos se sientan igual en el Dock); lo que cambia es lo de adentro.
 */
export const FORMA = Object.freeze({
  margen: 0.075,
  radioEsquina: 0.225,
  anchoBarra: 0.13,
  separacion: 0.065,
  base: 0.725,            // dónde se apoyan las tres barras (desde arriba)
  // Alturas de izquierda a derecha: suben. Tres y no cinco: a 16 px cada barra mide 2 px y
  // cinco serían una mancha.
  alturas: Object.freeze([0.2, 0.31, 0.42]),
});

export const PALETA = Object.freeze({
  fondo: Object.freeze([0x0f, 0x7a, 0x5c]),   // acento (tema claro)
  figura: Object.freeze([0xf3, 0xf5, 0xf4]),  // papel (tema claro)
});

/** Los rectángulos de las barras, en fracciones del lado: [x0, y0, x1, y1]. */
export function barras() {
  const n = FORMA.alturas.length;
  const ancho = n * FORMA.anchoBarra + (n - 1) * FORMA.separacion;
  const inicio = 0.5 - ancho / 2;
  return FORMA.alturas.map((h, i) => {
    const x0 = inicio + i * (FORMA.anchoBarra + FORMA.separacion);
    return [x0, FORMA.base - h, x0 + FORMA.anchoBarra, FORMA.base];
  });
}

/**
 * RGBA sin comprimir (`lado * lado * 4` bytes). PURA y determinista. Con `sangrado` el fondo llena
 * todo el lienzo, sin esquinas transparentes: iOS recorta él mismo el icono de la pantalla de inicio
 * y pinta de negro lo que le llegue transparente.
 */
export function dibujarIcono(lado, { sangrado = false } = {}) {
  const rects = barras();
  return rasterizar(lado, (mx, my) => {
    const x0 = lado * FORMA.margen;
    const x1 = lado - x0;
    if (!sangrado && !enCuadradoRedondeado(mx, my, x0, x1, (x1 - x0) * FORMA.radioEsquina)) return null;
    const fx = mx / lado;
    const fy = my / lado;
    const enBarra = rects.some(([a, b, c, d]) => fx >= a && fx <= c && fy >= b && fy <= d);
    return enBarra ? PALETA.figura : PALETA.fondo;
  });
}

/** El maestro, listo para escribir a disco. */
export function pngDelIcono(lado = LADO_FUENTE, opciones) {
  return codificarPNG(lado, dibujarIcono(lado, opciones), { alfa: opciones?.alfa });
}
