// «Escríbelo en una línea» · el LECTOR de una línea de texto libre («230 tacos amex ayer»). PURO.
// Devuelve el pedido que `capturaDeAnotacion` ya sabe juzgar, o un motivo CERRADO de duda: jamás
// adivina. Quien guarda es `acciones/anotar.mjs`; este módulo no abre disco ni mira el reloj
// (`hoy` entra como argumento, de `hoyLocal`). Es reglas, sin modelo: lo que no se lee completo
// se queda en «Por revisar» diciendo qué falta (SPEC-onboarding§linea-de-gasto).
import { normalizarEtiqueta } from './identidad-entidad.mjs';
import { LARGO_CONCEPTO } from './gasto-anotado.mjs';

/** Catálogo CERRADO de lo que puede faltar o dudarse. El lector produce todos menos `posible-duplicado` y `no-valida`, que juzga quien guarda. */
export const MOTIVOS_DE_LINEA = Object.freeze({
  'sin-importe': 'No dice cuánto fue.',
  'dos-importes': 'Trae más de un importe: no se sabe cuál es.',
  'importe-ambiguo': 'El importe se puede leer de dos maneras (por ejemplo «1.250»).',
  'sin-medio': 'No dice con qué pagaste.',
  'medio-desconocido': 'Nombra un medio de pago que no está entre tus tarjetas y cuentas.',
  'medio-ambiguo': 'El medio de pago puede ser más de uno.',
  'fecha-futura': 'La fecha es posterior a hoy.',
  'fecha-ambigua': 'La fecha se puede leer de más de una manera.',
  'muy-larga': 'La línea es demasiado larga para leerla bien.',
  'no-valida': 'Lo leído no forma una anotación válida: revisa la fecha, el importe y el medio.',
  'posible-duplicado': 'Ya hay una anotación igual: mismo medio, fecha e importe.',
  'espero-en-el-iphone': 'La línea esperó más de una semana en el iPhone: confirma el día en que la dictaste.',
});

export const LARGO_MAXIMO_DE_LINEA = 200;
export const MAXIMO_DE_LINEAS = 20;
const LARGO_MAXIMO_DEL_TEXTO = 2000;

const plegar = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const dos = (n) => String(n).padStart(2, '0');

const MESES = Object.freeze({ ene: 1, enero: 1, feb: 2, febrero: 2, mar: 3, marzo: 3, abr: 4, abril: 4, may: 5, mayo: 5, jun: 6, junio: 6,
  jul: 7, julio: 7, ago: 8, agosto: 8, sep: 9, sept: 9, set: 9, septiembre: 9, oct: 10, octubre: 10, nov: 11, noviembre: 11, dic: 12, diciembre: 12 });
// getUTCDay: 0 = domingo.
const DIAS = Object.freeze({ domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 });
const RELATIVAS = Object.freeze({ hoy: 0, ayer: -1, antier: -2, anteayer: -2 });
/** Palabras que acompañan a una fecha y no son el concepto («el lunes pasado», «3 de dic»). */
const ACOMPANAN_FECHA = new Set(['el', 'este', 'pasado', 'de', 'del']);
/** Palabras de un medio que no lo distinguen de otro. */
const GENERICAS = new Set(['tarjeta', 'cuenta', 'de', 'del', 'la', 'el', 'y', 'con', 'en', 'tdc', 'tdd', 'credito', 'debito']);
/** Marcas de banco o tarjeta de uso común: si aparecen y no son un medio activo, la duda es el medio. */
const PALABRAS_DE_MEDIO = new Set(['visa', 'mastercard', 'master', 'amex', 'american', 'nu', 'nubank', 'bbva', 'banamex', 'citibanamex', 'santander', 'hsbc',
  'banorte', 'inbursa', 'scotiabank', 'afirme', 'azteca', 'liverpool', 'coppel', 'mercadopago', 'klar', 'stori', 'rappi', 'tarjeta', 'cuenta', 'tdc', 'tdd', 'debito', 'credito']);
const BORDES = new Set(['con', 'en', 'de', 'el', 'la', 'por', 'del', 'a']);
const MONEDA_DE_PALABRA = Object.freeze({ usd: 'USD', dlls: 'USD', dls: 'USD', dolares: 'USD', dolar: 'USD', 'us$': 'USD', mxn: 'MXN', pesos: 'MXN', peso: 'MXN' });

const fechaDe = (a, m, d) => {
  const t = new Date(Date.UTC(a, m - 1, d));
  return t.getUTCFullYear() === a && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${a}-${dos(m)}-${dos(d)}` : null;
};
const sumarDias = (iso, n) => {
  const t = new Date(`${iso}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return `${t.getUTCFullYear()}-${dos(t.getUTCMonth() + 1)}-${dos(t.getUTCDate())}`;
};

const RE_DINERO = /^(?:us)?\$?(\d[\d.,]*)(usd|mxn)?$/;

/**
 * El importe de un token numérico, en pesos con dos decimales («230.00»), o su duda.
 * Un solo separador seguido de EXACTAMENTE tres dígitos («1.250», «1,250») es ambiguo: miles o decimales.
 */
function importeDeToken(num) {
  const ambiguo = { duda: 'importe-ambiguo' };
  const grupos = num.split(/[.,]/);
  if (grupos.includes('')) return ambiguo;
  if (grupos.length === 1) return { importe: `${Number(num)}.00` };
  const separadores = num.match(/[.,]/g);
  const decimal = (g) => g.length >= 1 && g.length <= 2;
  const miles = (gs) => gs[0].length <= 3 && gs.slice(1).every((g) => g.length === 3);
  const dos = new Set(separadores).size === 2;
  if (!dos && separadores.length === 1) return decimal(grupos[1]) ? { importe: `${Number(grupos[0])}.${grupos[1].padEnd(2, '0')}` } : ambiguo;
  if (!dos) return miles(grupos) ? { importe: `${Number(grupos.join(''))}.00` } : ambiguo;
  // Con los dos separadores, el último es el decimal y el otro agrupa miles.
  const cola = grupos.at(-1);
  const resto = num.slice(0, num.length - cola.length - 1);
  const sepDecimal = num.at(-cola.length - 1);
  if (!decimal(cola) || resto.includes(sepDecimal) || !miles(resto.split(/[.,]/))) return ambiguo;
  return { importe: `${Number(resto.replace(/[.,]/g, ''))}.${cola.padEnd(2, '0')}` };
}

/** Una fecha escrita con números: `2026-12-03`, `3/12`, `03/12/2026`. `null` si el token no es de fecha. */
function fechaNumerica(t, hoy) {
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return { fecha: fechaDe(+iso[1], +iso[2], +iso[3]) ?? undefined, ambigua: false };
  const dm = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
  if (!dm) return null;
  const anio = dm[3] ? Number(dm[3]) : Number(hoy.slice(0, 4));
  const a = Number(dm[1]);
  const b = Number(dm[2]);
  // Día/mes es la lectura del hogar; si el mes-día también es una fecha distinta, no se elige.
  const diaMes = fechaDe(anio, b, a);
  const mesDia = fechaDe(anio, a, b);
  return { fecha: diaMes ?? undefined, ambigua: Boolean(diaMes && mesDia && diaMes !== mesDia) };
}

/** Los medios que una palabra o frase puede nombrar: apodo (explícito) o etiqueta/institución. */
function indiceDeMedios(medios, apodos) {
  const entradas = [];
  const clave = (m) => `${m.entidad}|${normalizarEtiqueta(m.etiqueta)}`;
  for (const m of medios) {
    for (const [apodo, destino] of Object.entries(apodos ?? {})) {
      const [entidad, ...resto] = String(destino).split('|');
      if (entidad === m.entidad && normalizarEtiqueta(resto.join('|')) === normalizarEtiqueta(m.etiqueta)) entradas.push({ frase: plegar(apodo).split(/\s+/), tier: 0, medio: m, clave: clave(m) });
    }
    const etiqueta = plegar(m.etiqueta).split(/\s+/);
    entradas.push({ frase: etiqueta, tier: 1, medio: m, clave: clave(m) });
    for (const p of etiqueta) if (p.length >= 2 && !GENERICAS.has(p)) entradas.push({ frase: [p], tier: 1, medio: m, clave: clave(m) });
    if (m.institucion) {
      const inst = plegar(m.institucion);
      entradas.push({ frase: [inst], tier: 1, medio: m, clave: clave(m) });
      for (const p of inst.split(/[-\s]+/)) if (p.length >= 2 && !GENERICAS.has(p) && p !== 'banco') entradas.push({ frase: [p], tier: 1, medio: m, clave: clave(m) });
    }
  }
  return entradas;
}

function categoriaDe(tokens, categorias) {
  const plano = tokens.map(plegar);
  const hallados = new Set();
  for (const c of categorias) {
    const frase = plegar(c.nombre).split(/\s+/);
    for (let i = 0; i + frase.length <= plano.length; i++) if (frase.every((p, k) => plano[i + k] === p)) hallados.add(c.id);
  }
  return hallados.size === 1 ? [...hallados][0] : null;
}

/**
 * Lee UNA línea. `medios`: tarjetas y cuentas activas `{entidad, etiqueta, institucion?}`; `categorias`:
 * `{id, nombre}` del hogar; `apodos`: `{apodo: 'tarjeta|Etiqueta'}`. Devuelve
 * `{ok: true, pedido}` o `{ok: false, motivo, motivos, parcial}` (el primer motivo y todos), con
 * lo que sí se leyó en `parcial` para que «Completar» abra el formulario ya llenado.
 */
export function leerLinea(texto, { hoy, medios = [], categorias = [], apodos = {} } = {}) {
  const crudo = typeof texto === 'string' ? texto.trim() : '';
  if (!crudo) return { ok: false, motivo: 'sin-importe', motivos: ['sin-importe', 'sin-medio'], parcial: {} };
  if (crudo.length > LARGO_MAXIMO_DE_LINEA) return { ok: false, motivo: 'muy-larga', motivos: ['muy-larga'], parcial: {} };
  const tokens = crudo.split(/\s+/);
  const plano = tokens.map(plegar);
  const usado = new Array(tokens.length).fill(false);
  const motivos = [];
  const duda = (m) => { if (!motivos.includes(m)) motivos.push(m); };

  // Fecha: numérica, «d mes [año]», relativa o día de la semana. Más de una es ambigua.
  const fechas = [];
  const fechaUsada = new Set();
  for (let i = 0; i < tokens.length; i++) {
    const t = plano[i];
    const num = fechaNumerica(t, hoy);
    if (num) { fechas.push(num); fechaUsada.add(i); continue; }
    if (Object.hasOwn(RELATIVAS, t)) { fechas.push({ fecha: sumarDias(hoy, RELATIVAS[t]), ambigua: false }); fechaUsada.add(i); continue; }
    if (Object.hasOwn(DIAS, t)) {
      const hoyDia = new Date(`${hoy}T00:00:00Z`).getUTCDay();
      const atras = (hoyDia - DIAS[t] + 7) % 7;
      // Decir el día de hoy («lunes» un lunes) puede ser hoy o hace una semana: no se elige.
      fechas.push(atras === 0 ? { fecha: undefined, ambigua: true } : { fecha: sumarDias(hoy, -atras), ambigua: false });
      fechaUsada.add(i);
      continue;
    }
    if (/^\d{1,2}$/.test(t)) {
      let j = i + 1;
      if (plano[j] === 'de') j++;
      if (Object.hasOwn(MESES, plano[j] ?? '')) {
        const mes = MESES[plano[j]];
        const conAnio = /^\d{4}$/.test(plano[j + 1] ?? '');
        const anio = conAnio ? Number(plano[j + 1]) : Number(hoy.slice(0, 4));
        fechas.push({ fecha: fechaDe(anio, mes, Number(t)) ?? undefined, ambigua: false });
        for (let k = i; k <= (conAnio ? j + 1 : j); k++) fechaUsada.add(k);
        i = conAnio ? j + 1 : j;
      }
    }
  }
  for (const i of fechaUsada) usado[i] = true;
  tokens.forEach((_, i) => { if (ACOMPANAN_FECHA.has(plano[i]) && fechas.length && (plano[i - 1] && usado[i - 1] || plano[i + 1] && usado[i + 1] || plano[i + 1] === 'pasado')) usado[i] = true; });
  let fecha = hoy;
  if (fechas.length > 1) duda('fecha-ambigua');
  else if (fechas.length === 1) {
    const f = fechas[0];
    if (f.ambigua || f.fecha === undefined) duda('fecha-ambigua');
    else if (f.fecha > hoy) { duda('fecha-futura'); fecha = f.fecha; } else fecha = f.fecha;
  }

  // Importe(s) y moneda.
  const importes = [];
  let moneda = null;
  let monedaEnConflicto = false;
  const ponerMoneda = (m) => { if (moneda && moneda !== m) monedaEnConflicto = true; moneda = m; };
  tokens.forEach((_, i) => {
    if (usado[i]) return;
    const t = plano[i];
    if (Object.hasOwn(MONEDA_DE_PALABRA, t)) { ponerMoneda(MONEDA_DE_PALABRA[t]); usado[i] = true; return; }
    const m = t.match(RE_DINERO);
    if (!m) return;
    usado[i] = true;
    if (m[2]) ponerMoneda(m[2].toUpperCase());
    if (t.startsWith('us')) ponerMoneda('USD');
    importes.push(importeDeToken(m[1]));
  });
  if (importes.length === 0) duda('sin-importe');
  else if (importes.length > 1) duda('dos-importes');
  else if (importes[0].duda) duda(importes[0].duda);
  else if (Number(importes[0].importe) <= 0) duda('sin-importe');
  if (monedaEnConflicto) duda('importe-ambiguo');

  // Medio: «efectivo», o una palabra que nombra a UNA sola tarjeta o cuenta activa.
  const hallados = new Map();
  const indice = indiceDeMedios(medios, apodos);
  let nombrado = false;
  for (let i = 0; i < tokens.length; i++) {
    if (usado[i]) continue;
    if (plano[i] === 'efectivo') { hallados.set('efectivo', true); usado[i] = true; continue; }
    const aqui = indice.filter((e) => e.frase.every((p, k) => plano[i + k] === p && !usado[i + k]));
    if (aqui.length) {
      const mejor = Math.min(...aqui.map((e) => e.tier));
      const largo = Math.max(...aqui.filter((e) => e.tier === mejor).map((e) => e.frase.length));
      const elegidos = aqui.filter((e) => e.tier === mejor && e.frase.length === largo);
      for (const e of elegidos) hallados.set(e.clave, { tier: e.tier, medio: e.medio });
      for (let k = 0; k < largo; k++) usado[i + k] = true;
      i += largo - 1;
    } else if (PALABRAS_DE_MEDIO.has(plano[i])) nombrado = true;
  }
  let medio = '';
  const efectivo = hallados.delete('efectivo');
  const tarjetas = [...hallados.values()];
  // Un apodo es explícito: gana a una palabra de etiqueta o institución que otro medio comparte.
  const apodados = tarjetas.filter((h) => h.tier === 0);
  const candidatos = [...(apodados.length ? apodados : tarjetas).map((h) => `${h.medio.entidad}|${h.medio.etiqueta}`), ...(efectivo ? ['efectivo'] : [])];
  if (candidatos.length === 1) medio = candidatos[0];
  else if (candidatos.length > 1) duda('medio-ambiguo');
  else if (nombrado) duda('medio-desconocido');
  else duda('sin-medio');

  // Concepto: lo que quedó, sin conectores en los bordes. Una categoría se reconoce sólo por su nombre.
  const resto = tokens.filter((_, i) => !usado[i]);
  while (resto.length && BORDES.has(plegar(resto[0]))) resto.shift();
  while (resto.length && BORDES.has(plegar(resto.at(-1)))) resto.pop();
  const concepto = resto.join(' ');
  if (concepto.length > LARGO_CONCEPTO) duda('muy-larga');
  const categoria = categoriaDe(resto, categorias);

  const parcial = {};
  if (importes.length === 1 && importes[0].importe) parcial.importe = importes[0].importe;
  if (medio) parcial.medio = medio;
  if (!motivos.includes('fecha-ambigua')) parcial.fecha = fecha;
  if (concepto && concepto.length <= LARGO_CONCEPTO) parcial.concepto = concepto;
  if (categoria) parcial.categoria = categoria;
  parcial.moneda = moneda ?? 'MXN';
  if (motivos.length) return { ok: false, motivo: motivos[0], motivos, parcial };
  return { ok: true, pedido: { medio, fecha, importe: parcial.importe, moneda: parcial.moneda, concepto: concepto || '', categoria: categoria ?? '', sustituye: '' } };
}

/**
 * Varias líneas, varios gastos: una lectura por línea no vacía, con su texto. Un texto o un número
 * de líneas desmedidos se rechazan enteros (`muy-larga`) en vez de leerse a medias.
 */
export function leerLineas(texto, ctx) {
  const crudo = typeof texto === 'string' ? texto : '';
  const lineas = crudo.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (crudo.length > LARGO_MAXIMO_DEL_TEXTO || lineas.length > MAXIMO_DE_LINEAS) {
    return [{ texto: crudo.trim().slice(0, LARGO_MAXIMO_DE_LINEA), ok: false, motivo: 'muy-larga', motivos: ['muy-larga'], parcial: {} }];
  }
  return lineas.map((l) => ({ texto: l, ...leerLinea(l, ctx) }));
}
