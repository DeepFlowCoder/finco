// icono-base — lo COMÚN de un icono dibujado desde su fuente: el lado del maestro, los diez tamaños
// del `.iconset`, el rasterizador con suavizado y el codec PNG. PURO: sólo `node:zlib`.
//
// Lo usa el icono de «finco» (`icono-finanzas.mjs`). Nació dentro del de «Los Huecos»
// (`icono-huecos.mjs`, recibo 0298), que el recibo 0319 dejó de construir: «Los Huecos» es una
// pantalla de finco. El suavizado se MIDE: cada pixel toma MUESTRAS² puntos y su alfa es la
// FRACCIÓN cubierta; el color se promedia SÓLO entre las muestras que cayeron dentro.
import zlib from "node:zlib";

/** El lado del maestro. Los diez tamaños del `.iconset` se derivan de acá con `sips -z`. */
export const LADO_FUENTE = 1024;

const MUESTRAS = 4; // por eje ⇒ 16 puntos por pixel

/**
 * Los diez tamaños que `iconutil` exige en un `.iconset`. La lista es CERRADA: falta uno y
 * `iconutil` aborta, sobra uno y también. Vive acá para que el guion de instalación no la
 * escriba a mano.
 */
export const TAMANOS_ICONSET = Object.freeze([
  ["icon_16x16.png", 16],
  ["icon_16x16@2x.png", 32],
  ["icon_32x32.png", 32],
  ["icon_32x32@2x.png", 64],
  ["icon_128x128.png", 128],
  ["icon_128x128@2x.png", 256],
  ["icon_256x256.png", 256],
  ["icon_256x256@2x.png", 512],
  ["icon_512x512.png", 512],
  ["icon_512x512@2x.png", 1024],
]);

/** ¿Cae (x,y) dentro del cuadrado redondeado [x0,x1]² con radio de esquina r? */
export function enCuadradoRedondeado(x, y, x0, x1, r) {
  const dx = Math.max(x0 + r - x, 0, x - (x1 - r));
  const dy = Math.max(x0 + r - y, 0, y - (x1 - r));
  return dx * dx + dy * dy <= r * r;
}

/**
 * EL RASTERIZADOR:
 * `pintar(x, y, lado)` dice el color [r,g,b] del punto, o `null` si cae fuera de la figura. Cada
 * pixel toma MUESTRAS² puntos; su alfa es la fracción cubierta y su color el promedio SÓLO de las
 * muestras que cayeron dentro.
 */
export function rasterizar(lado, pintar) {
  if (!Number.isInteger(lado) || lado < 8) throw new Error(`lado inválido: ${lado}`);
  const px = new Uint8Array(lado * lado * 4);
  const total = MUESTRAS * MUESTRAS;
  for (let y = 0; y < lado; y++) {
    for (let x = 0; x < lado; x++) {
      let r = 0, g = 0, b = 0, dentro = 0;
      for (let sy = 0; sy < MUESTRAS; sy++) {
        for (let sx = 0; sx < MUESTRAS; sx++) {
          const col = pintar(x + (sx + 0.5) / MUESTRAS, y + (sy + 0.5) / MUESTRAS, lado);
          if (!col) continue;
          r += col[0]; g += col[1]; b += col[2];
          dentro++;
        }
      }
      const i = (y * lado + x) * 4;
      if (dentro > 0) {
        px[i] = Math.round(r / dentro);
        px[i + 1] = Math.round(g / dentro);
        px[i + 2] = Math.round(b / dentro);
      }
      px[i + 3] = Math.round((255 * dentro) / total);
    }
  }
  return px;
}

// ── PNG ───────────────────────────────────────────────────────────────────────────────────
// Un PNG mínimo son tres trozos (IHDR · IDAT · IEND) con su CRC32. No hace falta una librería
// y no se agrega una: este repo no tiene ni una dependencia externa y esto no la va a estrenar.

const TABLA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = TABLA_CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function trozo(tipo, datos) {
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length);
  const cuerpo = Buffer.concat([Buffer.from(tipo, "latin1"), datos]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(cuerpo));
  return Buffer.concat([largo, cuerpo, crc]);
}

export const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** RGBA → PNG de 8 bits con canal alfa (color type 6), sin entrelazar y con filtro 0. */
export function codificarPNG(lado, rgba) {
  if (rgba.length !== lado * lado * 4) throw new Error("el RGBA no mide lado × lado × 4");
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(lado, 0);
  ihdr.writeUInt32BE(lado, 4);
  ihdr[8] = 8;   // bits por canal
  ihdr[9] = 6;   // RGBA
  ihdr[10] = 0;  // compresión deflate
  ihdr[11] = 0;  // filtro adaptativo
  ihdr[12] = 0;  // sin entrelazar

  // Cada renglón lleva adelante su byte de FILTRO. Va en 0 (ninguno): el dibujo son planos de
  // color, así que un filtro más listo no compraría nada y sí una forma más de equivocarse.
  const crudo = Buffer.alloc(lado * (lado * 4 + 1));
  for (let y = 0; y < lado; y++) {
    const destino = y * (lado * 4 + 1);
    crudo[destino] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * lado * 4, lado * 4).copy(crudo, destino + 1);
  }

  return Buffer.concat([
    FIRMA_PNG,
    trozo("IHDR", ihdr),
    trozo("IDAT", zlib.deflateSync(crudo, { level: 9 })),
    trozo("IEND", Buffer.alloc(0)),
  ]);
}

/** RGBA → PNG de 8 bits SIN canal alfa (color type 2): App Store Connect rechaza un icono con alfa, aunque sea opaco. */
export function codificarPNGOpaco(lado, rgba) {
  if (rgba.length !== lado * lado * 4) throw new Error("el RGBA no mide lado × lado × 4");
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(lado, 0);
  ihdr.writeUInt32BE(lado, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  const crudo = Buffer.alloc(lado * (lado * 3 + 1));
  for (let y = 0; y < lado; y++) {
    const destino = y * (lado * 3 + 1);
    for (let x = 0; x < lado; x++) {
      if (rgba[(y * lado + x) * 4 + 3] !== 255) throw new Error(`el pixel ${x},${y} no es opaco`);
      crudo[destino + 1 + x * 3] = rgba[(y * lado + x) * 4];
      crudo[destino + 2 + x * 3] = rgba[(y * lado + x) * 4 + 1];
      crudo[destino + 3 + x * 3] = rgba[(y * lado + x) * 4 + 2];
    }
  }
  return Buffer.concat([
    FIRMA_PNG,
    trozo("IHDR", ihdr),
    trozo("IDAT", zlib.deflateSync(crudo, { level: 9 })),
    trozo("IEND", Buffer.alloc(0)),
  ]);
}
