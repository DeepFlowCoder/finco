// qr — generador de códigos QR (ISO/IEC 18004) en Node puro y sin dependencias.
//
// Sólo lo que la puerta del hogar necesita: modo BYTE (UTF-8), corrección de errores M y versiones
// 1–9 (hasta 180 bytes), con la máscara elegida por la penalización de la norma. Desde la versión 10
// el campo de longitud del modo byte pasa de 8 a 16 bits: aquí no se usa, y se rechaza. Una URL de
// emparejamiento cabe en la versión 5. Lo que no cabe se RECHAZA: jamás se trunca un QR que luego
// lleva a otra dirección. PURO: texto → matriz de módulos; `qrComoSvg` dibuja esa matriz.
//
// La prueba (`qr.test.mjs`) compara la matriz contra un vector de referencia producido por otro
// codificador (CoreImage de Apple), no por este código.

// Por versión (nivel M): [codewords de EC por bloque, [bloques, datos por bloque]…].
const BLOQUES_M = [
  null,
  [10, [1, 16]],
  [16, [1, 28]],
  [26, [1, 44]],
  [18, [2, 32]],
  [24, [2, 43]],
  [16, [4, 27]],
  [18, [4, 31]],
  [22, [2, 38], [2, 39]],
  [22, [3, 36], [2, 37]],
];
const ALINEACION = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46]];
export const VERSION_MAXIMA = 9;

/** Bytes de datos que caben en la versión `v` (nivel M, modo byte). */
function capacidadDatos(v) {
  const [, ...grupos] = BLOQUES_M[v];
  return grupos.reduce((n, [bloques, datos]) => n + bloques * datos, 0);
}
/** Bytes de texto que caben en la versión `v`: sin los 4 bits de modo y 8 de longitud. */
export const capacidadBytes = (v) => capacidadDatos(v) - 2;

// ── Aritmética de Reed–Solomon sobre GF(256), polinomio 0x11d ─────────────────────────────────
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

function generador(grado) {
  let p = [1];
  for (let i = 0; i < grado; i++) {
    const q = new Array(p.length + 1).fill(0);
    p.forEach((c, j) => { q[j] ^= c; if (c) q[j + 1] ^= EXP[LOG[c] + i]; });
    p = q;
  }
  return p;
}
/** Los `ec` codewords de corrección de un bloque de datos (se exporta para la prueba con el vector de ISO 18004). */
export function resto(datos, ec) {
  const g = generador(ec);
  const r = [...datos, ...new Array(ec).fill(0)];
  for (let i = 0; i < datos.length; i++) {
    const c = r[i];
    if (c) for (let j = 1; j < g.length; j++) if (g[j]) r[i + j] ^= EXP[LOG[g[j]] + LOG[c]];
  }
  return r.slice(datos.length);
}

// ── Codewords: datos, relleno, bloques y su entrelazado ──────────────────────────────────────
function codewordsDeDatos(bytes, v) {
  const total = capacidadDatos(v);
  const bits = [];
  const meter = (valor, n) => { for (let i = n - 1; i >= 0; i--) bits.push((valor >> i) & 1); };
  meter(0b0100, 4);
  meter(bytes.length, 8);
  for (const b of bytes) meter(b, 8);
  meter(0, Math.min(4, total * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0; out.length < total; pad++) out.push(pad % 2 ? 0x11 : 0xec);
  return out;
}

function entrelazar(datos, v) {
  const [ec, ...grupos] = BLOQUES_M[v];
  const bloques = [];
  let at = 0;
  for (const [n, largo] of grupos) for (let i = 0; i < n; i++) { bloques.push(datos.slice(at, at + largo)); at += largo; }
  const ecs = bloques.map((b) => resto(b, ec));
  const out = [];
  const maxLargo = Math.max(...bloques.map((b) => b.length));
  for (let i = 0; i < maxLargo; i++) for (const b of bloques) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ec; i++) for (const e of ecs) out.push(e[i]);
  return out;
}

// ── La matriz ────────────────────────────────────────────────────────────────────────────────
function bch(valor, bitsDatos, polinomio) {
  const grado = Math.floor(Math.log2(polinomio));
  let r = valor << grado;
  for (let i = bitsDatos + grado - 1; i >= grado; i--) if ((r >> i) & 1) r ^= polinomio << (i - grado);
  return (valor << grado) | r;
}

const MASCARAS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function armarBase(v) {
  const n = 17 + 4 * v;
  const m = Array.from({ length: n }, () => new Array(n).fill(0));
  const reservado = Array.from({ length: n }, () => new Array(n).fill(false));
  const poner = (r, c, oscuro) => { m[r][c] = oscuro ? 1 : 0; reservado[r][c] = true; };
  const buscador = (r0, c0) => {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const rr = r0 + r, cc = c0 + c;
      if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
      const borde = r === 0 || r === 6 || c === 0 || c === 6;
      const centro = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      poner(rr, cc, r >= 0 && r <= 6 && c >= 0 && c <= 6 && (borde || centro));
    }
  };
  buscador(0, 0); buscador(0, n - 7); buscador(n - 7, 0);
  const pos = ALINEACION[v];
  for (const r of pos) for (const c of pos) {
    if (reservado[r][c]) continue; // cae sobre un buscador
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      poner(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
  }
  for (let i = 8; i < n - 8; i++) { poner(6, i, i % 2 === 0); poner(i, 6, i % 2 === 0); }
  poner(n - 8, 8, true); // módulo oscuro fijo
  for (let i = 0; i < 9; i++) { reservado[8][i] = true; reservado[i][8] = true; }
  for (let i = 0; i < 8; i++) { reservado[8][n - 1 - i] = true; reservado[n - 1 - i][8] = true; }
  if (v >= 7) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { reservado[i][n - 11 + j] = true; reservado[n - 11 + j][i] = true; }
  return { n, m, reservado };
}

function colocarDatos(base, codewords) {
  const { n, m, reservado } = base;
  const bits = [];
  for (const cw of codewords) for (let i = 7; i >= 0; i--) bits.push((cw >> i) & 1);
  let k = 0;
  let arriba = true;
  // Pares de columnas de derecha a izquierda en zigzag; la columna 6 (temporización) se salta.
  for (let c = n - 1; c > 0; c -= 2) {
    if (c === 6) c--;
    for (let i = 0; i < n; i++) {
      const r = arriba ? n - 1 - i : i;
      for (const cc of [c, c - 1]) {
        if (reservado[r][cc]) continue;
        m[r][cc] = k < bits.length ? bits[k++] : 0;
      }
    }
    arriba = !arriba;
  }
}

function conMascaraYFormato(base, mascara, v) {
  const { n, m, reservado } = base;
  const o = m.map((fila) => fila.slice());
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (!reservado[r][c] && MASCARAS[mascara](r, c)) o[r][c] ^= 1;
  // Formato: nivel M = 00, máscara en 3 bits, BCH(15,5) y máscara 0x5412.
  const formato = bch(0b00000 | mascara, 5, 0x537) ^ 0x5412;
  const bit = (i) => (formato >> i) & 1;
  for (let i = 0; i <= 5; i++) o[i][8] = bit(i);
  o[7][8] = bit(6); o[8][8] = bit(7); o[8][7] = bit(8);
  for (let i = 9; i < 15; i++) o[8][14 - i] = bit(i);
  for (let i = 0; i < 8; i++) o[8][n - 1 - i] = bit(i);
  for (let i = 8; i < 15; i++) o[n - 15 + i][8] = bit(i);
  o[n - 8][8] = 1;
  if (v >= 7) {
    const info = bch(v, 6, 0x1f25);
    for (let i = 0; i < 18; i++) { const b = (info >> i) & 1; o[Math.floor(i / 3)][n - 11 + (i % 3)] = b; o[n - 11 + (i % 3)][Math.floor(i / 3)] = b; }
  }
  return o;
}

function penalizacion(m) {
  const n = m.length;
  let p = 0;
  const corrida = (linea) => {
    let s = 0, run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && linea[i] === linea[i - 1]) run++;
      else { if (run >= 5) s += 3 + (run - 5); run = 1; }
    }
    return s;
  };
  for (let i = 0; i < n; i++) { p += corrida(m[i]); p += corrida(m.map((f) => f[i])); }
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
    const x = m[r][c];
    if (x === m[r][c + 1] && x === m[r + 1][c] && x === m[r + 1][c + 1]) p += 3;
  }
  const patron = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const inverso = [...patron].reverse();
  const casa = (linea, i, pt) => pt.every((b, k) => linea[i + k] === b);
  for (let i = 0; i < n; i++) {
    const col = m.map((f) => f[i]);
    for (let j = 0; j + 11 <= n; j++) {
      for (const pt of [patron, inverso]) {
        if (casa(m[i], j, pt)) p += 40;
        if (casa(col, j, pt)) p += 40;
      }
    }
  }
  const oscuros = m.flat().reduce((a, b) => a + b, 0);
  const pct = (oscuros * 100) / (n * n);
  p += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return p;
}

/**
 * Texto → matriz de módulos (`true` = oscuro), cuadrada, sin zona de silencio.
 * Lanza `qr-demasiado-largo` si no cabe en la versión 9 en vez de truncar.
 */
export function crearQR(texto) {
  const bytes = [...Buffer.from(String(texto), "utf8")];
  let v = 1;
  while (v <= VERSION_MAXIMA && bytes.length > capacidadBytes(v)) v++;
  if (v > VERSION_MAXIMA) throw Object.assign(new Error("qr-demasiado-largo"), { motivo: "qr-demasiado-largo" });
  const base = armarBase(v);
  colocarDatos(base, entrelazar(codewordsDeDatos(bytes, v), v));
  let mejor = null;
  for (let mascara = 0; mascara < 8; mascara++) {
    const m = conMascaraYFormato(base, mascara, v);
    const p = penalizacion(m);
    if (!mejor || p < mejor.p) mejor = { m, p, mascara };
  }
  return { version: v, mascara: mejor.mascara, modulos: mejor.m.map((f) => f.map((x) => x === 1)) };
}

/** La matriz como SVG autónomo (zona de silencio de 4 módulos), un solo `<path>`, sin recursos externos. */
export function qrComoSvg({ modulos }, { etiqueta = "Código QR" } = {}) {
  const n = modulos.length, margen = 4, lado = n + margen * 2;
  let d = "";
  modulos.forEach((fila, r) => {
    let c = 0;
    while (c < n) {
      if (!fila[c]) { c++; continue; }
      let fin = c;
      while (fin < n && fila[fin]) fin++;
      d += `M${c + margen} ${r + margen}h${fin - c}v1h-${fin - c}z`;
      c = fin;
    }
  });
  const t = String(etiqueta).replace(/[&<>"]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[x]);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" role="img" aria-label="${t}" shape-rendering="crispEdges"><rect width="${lado}" height="${lado}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
